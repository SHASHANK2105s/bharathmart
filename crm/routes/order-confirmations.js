'use strict';
/**
 * Order confirmation (1 Dec 2026, services/order-confirmation.js).
 * Staff (signed in):
 *   GET  /api/order-confirmations/:orderId          every version sent for the order (status, fingerprint, answer)
 *   POST /api/order-confirmations/:orderId/send     send now / resend { reason } (a resend is a new version)
 *   GET  /api/order-confirmations/file/:id          the PDF that was sent
 * Customer (public, by token; mounted at /oc):
 *   GET  /oc/:token          the confirmation page: summary, PDF, "I confirm" / "Something is not right"
 *   GET  /oc/:token/pdf      the PDF
 *   POST /oc/:token/respond  { decision: 'confirm'|'dispute', name, note }
 */
const express = require('express');
const fs = require('fs');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const oc = require('../services/order-confirmation');

const SEND_TIERS = new Set(['super_admin', 'sales_head', 'sales_director', 'state_head', 'branch_head', 'sales_manager', 'sales_engineer', 'accounts']);
function orderFor(req, res) {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.orderId);
  if (!order) { res.status(404).json({ error: 'Order not found' }); return null; }
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(order.lead_id);
  const { isLeadVisible } = require('./leads');
  if (!lead || !(req.user.role === 'admin' || req.user.tier === 'accounts' || isLeadVisible(lead, req.user))) { res.status(403).json({ error: 'This order is outside your access scope' }); return null; }
  return order;
}

const staff = express.Router();
staff.use(requireAuth);
staff.get('/file/:id', (req, res) => {
  oc.ensureSchema();
  const row = db.prepare('SELECT * FROM order_confirmations WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Not found' });
  req.params.orderId = row.order_id; if (!orderFor(req, res)) return;
  const p = oc.pdfPath(row); if (!fs.existsSync(p)) return res.status(404).json({ error: 'The PDF file is missing' });
  res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', `inline; filename="${row.id}.pdf"`);
  fs.createReadStream(p).pipe(res);
});
staff.get('/:orderId', (req, res) => {
  const order = orderFor(req, res); if (!order) return;
  res.json({ order_id: order.id, confirmations: oc.listFor(order.id), dispute_days: oc.DISPUTE_DAYS });
});
staff.post('/:orderId/send', async (req, res) => {
  if (!(req.user.role === 'admin' || SEND_TIERS.has(req.user.tier))) return res.status(403).json({ error: 'Your role cannot send order confirmations' });
  const order = orderFor(req, res); if (!order) return;
  const paid = db.prepare('SELECT COUNT(*) AS n FROM order_payments WHERE order_id = ?').get(order.id).n;
  if (!paid) return res.status(409).json({ error: 'No verified payment on this order yet: the confirmation goes once Accounts verifies the payment.', code: 'NO_VERIFIED_PAYMENT' });
  const exists = oc.listFor(order.id).length > 0;
  const reason = String((req.body || {}).reason || '').trim();
  if (exists && reason.length < 5) return res.status(400).json({ error: 'A confirmation was already sent: write why you are sending a new version (e.g. delivery date changed).', code: 'REASON_REQUIRED' });
  try {
    const r = await oc.send(order.id, req.user, { trigger: exists ? `resend: ${reason.slice(0, 200)}` : 'manual', force: true });
    res.status(r.status).json(r.body);
  } catch (e) { res.status(500).json({ error: e.message || 'Could not send the order confirmation' }); }
});

// ---- customer page --------------------------------------------------------------------------------------------
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
const portal = express.Router();
portal.get('/:token', (req, res) => {
  const row = oc.byToken(req.params.token);
  if (!row) return res.status(404).send('<p style="font-family:sans-serif">This link is not valid.</p>');
  if (!row.viewed_at) { try { db.prepare('UPDATE order_confirmations SET viewed_at = ? WHERE id = ?').run(Date.now(), row.id); } catch (_) {} }
  const latest = db.prepare('SELECT id FROM order_confirmations WHERE order_id = ? ORDER BY version DESC LIMIT 1').get(row.order_id).id === row.id;
  let c = {}; try { c = JSON.parse(row.content_json); } catch (_) { c = {}; }
  const answered = row.responded_at ? `<div class="done ${row.status}">${row.status === 'confirmed' ? '✓ Confirmed' : '! Difference reported'} by ${esc(row.responder_name)} on ${new Date(row.responded_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}${row.response_note ? `: “${esc(row.response_note)}”` : ''}. Thank you.</div>` : '';
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Order confirmation ${esc(row.id)}</title>
<style>body{margin:0;background:#f4f6fa;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#0f1b3d}main{max-width:760px;margin:0 auto;padding:16px}
.card{background:#fff;border-radius:12px;padding:18px;margin-bottom:12px;box-shadow:0 1px 3px rgba(0,0,0,.06)}h1{font-size:20px;margin:0 0 4px}h2{font-size:15px;margin:0 0 8px}
.muted{color:#5a6478;font-size:13px}table{width:100%;border-collapse:collapse;font-size:14px}td,th{padding:6px 4px;border-top:1px solid #eef2f7;text-align:left;vertical-align:top}th{color:#5a6478;font-weight:600}
.r{text-align:right}ul{margin:4px 0 0 18px;padding:0;color:#374151;font-size:13px}.btn{display:inline-block;padding:11px 16px;border-radius:9px;border:0;font-size:15px;font-weight:600;cursor:pointer;text-decoration:none}
.ok{background:#16a34a;color:#fff}.no{background:#fff;color:#b42318;border:1px solid #f3b4ae}.pdf{background:#1a6fe0;color:#fff}input,textarea{width:100%;box-sizing:border-box;padding:10px;border:1px solid #cbd5e1;border-radius:8px;font:inherit;margin:6px 0}
.done{padding:12px;border-radius:9px;font-weight:600}.done.confirmed{background:#ecfdf3;color:#067647}.done.disputed{background:#fef3f2;color:#b42318}.terms td:first-child{width:34%;font-weight:600}
.fp{font-family:monospace;font-size:11px;word-break:break-all;color:#5a6478}</style></head><body><main>
<div class="card"><p class="muted">${esc((c.seller || {}).company || '')}</p><h1>Order confirmation ${esc(row.id)}${row.version > 1 ? ` <span class="muted">(version ${row.version})</span>` : ''}</h1>
<p class="muted">Order ${esc(row.order_id)}${c.quotation ? ` · Quotation ${esc(c.quotation.id)}` : ''}${(c.order || {}).po_number ? ` · Your PO ${esc(c.order.po_number)}` : ''} · ${new Date(row.created_at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}</p>
${latest ? '' : '<div class="done disputed">A newer version of this confirmation was sent. Please open the latest message.</div>'}
<p><a class="btn pdf" href="/oc/${esc(row.token)}/pdf" target="_blank" rel="noopener">📄 Open the full PDF</a></p></div>
<div class="card"><h2>Machines and specifications</h2><table><tr><th>Machine</th><th class="r">Qty</th><th class="r">Amount</th></tr>
${(c.lines || []).map((l) => `<tr><td><b>${esc(l.name)}</b>${l.specs && l.specs.length ? `<ul>${l.specs.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}</td><td class="r">${esc(l.qty)}</td><td class="r">${inr(l.net)}<div class="muted">+ GST ${esc(l.gst_pct)}%</div></td></tr>`).join('')}
<tr><td><b>Total incl. GST</b></td><td></td><td class="r"><b>${inr((c.totals || {}).total)}</b></td></tr></table>
${c.requirement ? `<p class="muted">Your requirement as recorded: ${esc(c.requirement)}</p>` : ''}</div>
${c.payments ? `<div class="card"><h2>Payments</h2><table>${c.payments.ledger.map((p) => `<tr><td>${esc(new Date(String(p.date).length === 10 ? `${p.date}T00:00:00+05:30` : Number(p.date) || p.date).toLocaleDateString('en-IN'))}</td><td>${esc([p.method, p.ref ? `ref ${p.ref}` : ''].filter(Boolean).join(', '))}</td><td class="r">${inr(p.amount)}</td></tr>`).join('')}
<tr><td colspan="2"><b>Received</b></td><td class="r"><b>${inr(c.payments.received)}</b></td></tr><tr><td colspan="2">Balance</td><td class="r">${inr(c.payments.balance)}</td></tr></table></div>` : ''}
<div class="card"><h2>Terms and conditions agreed</h2><table class="terms">${(c.terms || []).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</table></div>
<div class="card" id="answer"><h2>Please check and confirm</h2><p class="muted">If anything differs from what was agreed, tell us within ${oc.DISPUTE_DAYS} days; otherwise these details stand as agreed.</p>
${answered || (latest ? `<input id="nm" maxlength="80" placeholder="Your name" autocomplete="name"><textarea id="nt" rows="3" maxlength="1000" placeholder="What is different? (only if something is not right)"></textarea>
<p><button class="btn ok" data-d="confirm">✓ I confirm these details</button> <button class="btn no" data-d="dispute">Something is not right</button></p><p id="msg" class="muted" role="status"></p>` : '')}
<p class="fp">Document fingerprint (SHA-256): ${esc(row.sha256)}</p></div>
</main><script>
document.querySelectorAll('[data-d]').forEach(function (b) { b.onclick = async function () {
  var m = document.getElementById('msg'); m.textContent = 'Saving…';
  try { var r = await fetch('/oc/${esc(row.token)}/respond', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ decision: b.dataset.d, name: document.getElementById('nm').value, note: document.getElementById('nt').value }) });
    var j = await r.json(); if (!r.ok) { m.textContent = j.error || 'Could not save.'; return; } location.reload(); } catch (e) { m.textContent = 'Could not save. Please try again.'; } }; });
</script></body></html>`);
});
portal.get('/:token/pdf', (req, res) => {
  const row = oc.byToken(req.params.token); if (!row) return res.status(404).send('Not found');
  const p = oc.pdfPath(row); if (!fs.existsSync(p)) return res.status(404).send('Not found');
  res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', `inline; filename="${row.id}.pdf"`);
  fs.createReadStream(p).pipe(res);
});
portal.post('/:token/respond', express.json({ limit: '10kb' }), (req, res) => {
  const r = oc.respond(req.params.token, req.body || {}, { ip: req.ip, agent: req.get('user-agent') });
  res.status(r.status).json(r.body);
});

module.exports = { staff, portal };
