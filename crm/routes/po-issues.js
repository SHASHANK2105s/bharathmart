'use strict';
/**
 * Customer PO issues (1 Dec 2026, owner: "if the company PO and the customer PO do not match, raise an issue that reaches
 * both the Super Admin and the State Head"). Usual order-discrepancy handling in ERPs: say WHAT differs (amount, quantity,
 * machine / specs, payment terms, delivery, GST / billing details), our value against the PO's value, assign it to the
 * deciders, keep an audit trail and hold the order until it is decided.
 *   - Raised from Customer POs by whoever may see the quotation (salesman, Inside Sales, Accounts, managers).
 *   - Every active Super Admin and the State Head(s) of the customer's state get a bell notice.
 *   - The Super Admin or that State Head decides: ask the customer for a corrected PO / accept the customer's PO (we
 *     revise our side) / revise the quotation / other - with a note. The raiser and the salesman are told.
 *   - While an issue is open the order shows "PO issue open - hold production".
 *
 *   GET  /api/po-issues?status=open|resolved|all      Super Admin: all; State Head: their state; others: theirs
 *   POST /api/po-issues                               { quotation_id, types[], description, our_value?, po_value? }
 *   POST /api/po-issues/:id/resolve                    Super Admin / State Head of the state: { resolution, note }
 *   POST /api/po-issues/:id/withdraw                   the raiser: { note }
 */
const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { audit } = require('./audit-log');

const router = express.Router();
router.use(requireAuth);

const TYPES = { amount: 'Amount / price', quantity: 'Quantity', machine: 'Machine / model / specifications', payment_terms: 'Payment terms', delivery: 'Delivery date / place', tax_billing: 'GST / billing details', other: 'Other' };
const RESOLUTIONS = { revised_po: 'Customer to send a corrected PO', accept_po: 'Accept the customer\'s PO (we revise our side)', revise_quote: 'Revise the quotation', other: 'Other' };

let ready = false;
function ensure() {
  if (ready) return;
  db.exec(`CREATE TABLE IF NOT EXISTS po_issues (
    id TEXT PRIMARY KEY, quotation_id TEXT NOT NULL, order_id TEXT, lead_id TEXT, state TEXT,
    types TEXT NOT NULL, description TEXT NOT NULL, our_value TEXT, po_value TEXT, po_number TEXT,
    status TEXT NOT NULL DEFAULT 'open', resolution TEXT, resolution_note TEXT,
    raised_by INTEGER, raised_at INTEGER NOT NULL, resolved_by INTEGER, resolved_at INTEGER);
  CREATE INDEX IF NOT EXISTS idx_po_issues_quote ON po_issues(quotation_id);
  CREATE INDEX IF NOT EXISTS idx_po_issues_status ON po_issues(status);`);
  ready = true;
}
const qv = () => require('./quotations').quotationVisible;
const nextId = () => { const r = db.prepare("SELECT id FROM po_issues WHERE id LIKE 'PI-%' ORDER BY CAST(SUBSTR(id, 4) AS INTEGER) DESC LIMIT 1").get(); return `PI-${String((r ? Number(r.id.slice(3)) : 0) + 1).padStart(4, '0')}`; };
const sameState = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const isSA = (u) => !!u && (u.role === 'admin' || u.tier === 'super_admin');
function canDecide(u, issue) {
  if (isSA(u)) return true;
  if (u.tier !== 'state_head') return false;
  const lead = issue.lead_id ? db.prepare('SELECT * FROM leads WHERE id = ?').get(issue.lead_id) : null;
  return lead ? qv()(lead, u) : (u.access_scope === 'all_india' || sameState(u.state, issue.state));
}
function deciders(lead, state) {
  const sa = db.prepare("SELECT id FROM users WHERE is_active = 1 AND (tier = 'super_admin' OR role = 'admin')").all().map((r) => r.id);
  const sh = db.prepare("SELECT * FROM users WHERE is_active = 1 AND tier = 'state_head'").all()
    .filter((u) => (lead ? qv()(lead, u) : sameState(u.state, state))).map((u) => u.id);
  return { sa, sh };
}
function ring(uids, type, key, title, message, leadId) {
  try {
    const { insertNotification } = require('./notifications');
    const stamp = Date.now();
    [...new Set(uids)].forEach((uid) => insertNotification(type, 0, { entity_id: `${key}:${uid}:${stamp}`, user_id: uid, lead_id: leadId || null, title, message }));
  } catch (_) { /* best effort */ }
}
const shape = (r) => {
  if (!r) return null;
  let types = []; try { types = JSON.parse(r.types || '[]'); } catch (_) { types = []; }
  const name = (id) => (id ? (db.prepare('SELECT name FROM users WHERE id = ?').get(id) || {}).name || '' : '');
  return { ...r, types, type_labels: types.map((t) => TYPES[t] || t), resolution_label: r.resolution ? RESOLUTIONS[r.resolution] || r.resolution : null, raised_by_name: name(r.raised_by), resolved_by_name: name(r.resolved_by) };
};
/** Open / latest issue per quotation, for the Customer POs list. */
function issuesFor(quotationIds) {
  ensure();
  if (!quotationIds.length) return {};
  const rows = db.prepare(`SELECT * FROM po_issues WHERE quotation_id IN (${quotationIds.map(() => '?').join(',')}) ORDER BY raised_at DESC`).all(...quotationIds);
  const out = {};
  for (const r of rows) { if (!out[r.quotation_id] || (r.status === 'open' && out[r.quotation_id].status !== 'open')) out[r.quotation_id] = shape(r); }
  return out;
}

/** Release gate view for an order. Used only to distinguish an unresolved issue from an authorised exception. */
function releaseStatus(orderId) {
  ensure();
  const row = db.prepare('SELECT id, status, resolution FROM po_issues WHERE order_id = ? ORDER BY raised_at DESC LIMIT 1').get(String(orderId || ''));
  return row ? { id: row.id, open: row.status === 'open', resolution: row.status === 'resolved' ? row.resolution : null } : null;
}

router.get('/', (req, res) => {
  ensure();
  const status = ['open', 'resolved', 'withdrawn', 'all'].includes(req.query.status) ? req.query.status : 'open';
  const rows = db.prepare(`SELECT * FROM po_issues ${status === 'all' ? '' : 'WHERE status = ?'} ORDER BY raised_at DESC LIMIT 300`).all(...(status === 'all' ? [] : [status]));
  const u = req.user;
  const visible = rows.filter((r) => {
    if (isSA(u)) return true;
    if (Number(r.raised_by) === Number(u.id)) return true;
    const lead = r.lead_id ? db.prepare('SELECT * FROM leads WHERE id = ?').get(r.lead_id) : null;
    return !!lead && qv()(lead, u);
  }).map((r) => ({ ...shape(r), can_decide: r.status === 'open' && canDecide(u, r) }));
  res.json({ issues: visible, types: TYPES, resolutions: RESOLUTIONS });
});

router.post('/', (req, res) => {
  ensure();
  const b = req.body || {};
  if (['service_engineer', 'support', 'production', 'purchase_stores', 'dealer', 'dealer_partner'].includes(req.user.tier)) return res.status(403).json({ error: 'Your role does not handle customer POs' });
  const q = db.prepare('SELECT * FROM quotations WHERE id = ?').get(String(b.quotation_id || ''));
  if (!q) return res.status(404).json({ error: 'Quotation not found' });
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(q.lead_id);
  if (!lead || !qv()(lead, req.user)) return res.status(403).json({ error: 'This quotation is outside your access scope' });
  const order = db.prepare('SELECT * FROM orders WHERE quote_id = ?').get(q.id) || null;
  if (!order || !(order.customer_po_number || order.customer_po_file)) return res.status(409).json({ error: 'Record the customer\'s PO first, then raise the issue' });
  if (db.prepare("SELECT 1 FROM po_issues WHERE quotation_id = ? AND status = 'open'").get(q.id)) return res.status(409).json({ error: 'An issue is already open for this PO' });
  const types = (Array.isArray(b.types) ? b.types : []).filter((t) => TYPES[t]);
  if (!types.length) return res.status(400).json({ error: 'Tick what does not match' });
  const description = String(b.description || '').trim();
  if (description.length < 10) return res.status(400).json({ error: 'Describe the difference (at least a short sentence)' });
  const inr = (n) => `Rs ${Number(n).toLocaleString('en-IN')}`;
  const our = String(b.our_value || (types.includes('amount') && q.total_amount != null ? `${inr(q.total_amount)} incl. GST` : '')).trim().slice(0, 200) || null;
  const theirs = String(b.po_value || (types.includes('amount') && order.customer_po_amount != null ? inr(order.customer_po_amount) : '')).trim().slice(0, 200) || null;
  const id = nextId(); const now = Date.now();
  db.prepare(`INSERT INTO po_issues (id, quotation_id, order_id, lead_id, state, types, description, our_value, po_value, po_number, status, raised_by, raised_at)
    VALUES (?,?,?,?,?,?,?,?,?,?, 'open', ?, ?)`).run(id, q.id, order.id, lead.id, lead.state || null, JSON.stringify(types), description.slice(0, 1000), our, theirs, order.customer_po_number || null, req.user.id, now);
  audit(req.user.id, 'po_issue_raised', 'quotation', q.id, { id, order_id: order.id, types, our_value: our, po_value: theirs });
  const { sa, sh } = deciders(lead, lead.state);
  const what = types.map((t) => TYPES[t]).join(', ');
  ring([...sa, ...sh].filter((x) => Number(x) !== Number(req.user.id)), 'po_issue_raised', id, `PO issue ${id}: ${lead.name || 'customer'} - ${what}`,
    `${req.user.name || 'A colleague'} raised a PO mismatch on ${q.id} / order ${order.id} (PO ${order.customer_po_number || '-'}): ${description.slice(0, 220)}${our || theirs ? ` · ours ${our || '-'} vs PO ${theirs || '-'}` : ''}. Hold production until decided.`, lead.id);
  res.status(201).json({ ok: true, issue: shape(db.prepare('SELECT * FROM po_issues WHERE id = ?').get(id)), sent_to: { super_admin: sa.length, state_head: sh.length } });
});

router.post('/:id/resolve', (req, res) => {
  ensure();
  const r = db.prepare('SELECT * FROM po_issues WHERE id = ?').get(req.params.id);
  if (!r) return res.status(404).json({ error: 'Issue not found' });
  if (!canDecide(req.user, r)) return res.status(403).json({ error: 'Only the Super Admin or the State Head of this customer\'s state decides PO issues' });
  if (r.status !== 'open') return res.status(409).json({ error: 'This issue is already closed' });
  const resolution = RESOLUTIONS[(req.body || {}).resolution] ? req.body.resolution : null;
  const note = String((req.body || {}).note || '').trim();
  if (!resolution) return res.status(400).json({ error: 'Choose the decision' });
  if (note.length < 5) return res.status(400).json({ error: 'Write a short note for the team' });
  const now = Date.now();
  db.prepare("UPDATE po_issues SET status = 'resolved', resolution = ?, resolution_note = ?, resolved_by = ?, resolved_at = ? WHERE id = ?").run(resolution, note.slice(0, 500), req.user.id, now, r.id);
  audit(req.user.id, 'po_issue_resolved', 'quotation', r.quotation_id, { id: r.id, resolution, note });
  const lead = r.lead_id ? db.prepare('SELECT owner_id, name FROM leads WHERE id = ?').get(r.lead_id) : null;
  const { sa, sh } = deciders(r.lead_id ? db.prepare('SELECT * FROM leads WHERE id = ?').get(r.lead_id) : null, r.state);
  ring([r.raised_by, lead && lead.owner_id, ...sa, ...sh].filter((x) => x && Number(x) !== Number(req.user.id)), 'po_issue_resolved', r.id,
    `PO issue ${r.id} decided: ${RESOLUTIONS[resolution]}`, `${req.user.name || 'The approver'} on ${lead ? lead.name : r.quotation_id}: ${note.slice(0, 240)}`, r.lead_id);
  res.json({ ok: true, issue: shape(db.prepare('SELECT * FROM po_issues WHERE id = ?').get(r.id)) });
});

router.post('/:id/withdraw', (req, res) => {
  ensure();
  const r = db.prepare('SELECT * FROM po_issues WHERE id = ?').get(req.params.id);
  if (!r) return res.status(404).json({ error: 'Issue not found' });
  if (Number(r.raised_by) !== Number(req.user.id) && !isSA(req.user)) return res.status(403).json({ error: 'Only the person who raised it can withdraw it' });
  if (r.status !== 'open') return res.status(409).json({ error: 'This issue is already closed' });
  const note = String((req.body || {}).note || '').trim() || 'Withdrawn';
  db.prepare("UPDATE po_issues SET status = 'withdrawn', resolution_note = ?, resolved_by = ?, resolved_at = ? WHERE id = ?").run(note.slice(0, 500), req.user.id, Date.now(), r.id);
  audit(req.user.id, 'po_issue_withdrawn', 'quotation', r.quotation_id, { id: r.id, note });
  res.json({ ok: true });
});

module.exports = router;
module.exports.issuesFor = issuesFor;
module.exports.PO_ISSUE_TYPES = TYPES;
module.exports.releaseStatus = releaseStatus;
