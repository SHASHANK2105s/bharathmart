/**
 * routes/quote-portal.js
 *
 * Public Client-Facing Quotation Portal & Tokenized View Tracker:
 * - Mounted at `/q` and `/api/quotations/view` (unauthenticated customer access).
 * - Tracks 'viewed' / 'opened' status automatically upon page load.
 * - Updates outbound message log to 'read'.
 * - Records timeline activity on the lead.
 * - Allows customer to interactively Accept or Decline the proposal online.
 */

const express = require('express');
const db = require('../db');
const { recordLeadActivity } = require('../services/lead-activity');
const { notifyQuotationEvent } = require('./notifications');
const { generateQuotationPdf } = require('../services/pdf-generator');
const { recordCustomerResponse } = require('../services/client-reminders');
const { customerFacingBlockReason } = require('./quotations');
const { audit } = require('./audit-log');

const router = express.Router();

// The portal always serves the current revision of the quotation the token belongs to; it never
// lets the caller pick an archived one.
function rejectRevisionParam(req, res) {
  if (req.query.revision === undefined) return false;
  res.status(400).json({ error: 'The revision parameter is not supported on shared quotation links' });
  return true;
}

// Same approval gate as share-link (routes/quotations.js). Refuses with the same 409 message
// and never includes quotation content in the refusal.
function refuseIfNotShareable(res, q, { html = false } = {}) {
  const reason = customerFacingBlockReason(q, 'share');
  if (!reason) return false;
  if (html) {
    res.status(409).send(`<!DOCTYPE html><html><head><title>Quotation Unavailable — Technopac Automation</title><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="font-family:system-ui,-apple-system,sans-serif;background:#f8fafc;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:20px;">
<div style="background:#fff;max-width:480px;padding:36px;border-radius:12px;box-shadow:0 4px 20px rgba(0,0,0,0.08);text-align:center;">
<h2 style="margin:0 0 8px;color:#1e293b;">Quotation Unavailable</h2>
<p style="color:#64748b;line-height:1.5;margin-bottom:20px;">${escapeHtml(reason)}. Please contact Technopac Automation for an updated copy.</p>
</div></body></html>`);
  } else {
    res.status(409).json({ error: reason });
  }
  return true;
}

/**
 * GET /q/:token or /api/quotations/view/:token
 * Public quotation proposal view with automatic read-receipt tracking
 */
router.get('/:token', async (req, res) => {
  const token = req.params.token;
  if (!token) return res.status(400).json({ error: 'Token required' });
  if (rejectRevisionParam(req, res)) return;

  const q = db.prepare(`
    SELECT q.*, l.name as customer_name, l.company as customer_company, l.phone as customer_phone, l.email as customer_email, l.owner_id
    FROM quotations q
    JOIN leads l ON l.id = q.lead_id
    WHERE q.view_token = ?
  `).get(token);

  if (!q) {
    if (req.accepts('html') && !req.query.format) {
      return res.status(404).send(`
        <!DOCTYPE html>
        <html>
        <head><title>Quotation Not Found — Technopac Automation</title><meta name="viewport" content="width=device-width, initial-scale=1"></head>
        <body style="font-family:system-ui,-apple-system,sans-serif;background:#f8fafc;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:20px;">
          <div style="background:#fff;max-width:480px;padding:36px;border-radius:12px;box-shadow:0 4px 20px rgba(0,0,0,0.08);text-align:center;">
            <div style="font-size:40px;margin-bottom:12px;">⚠️</div>
            <h2 style="margin:0 0 8px;color:#1e293b;">Quotation Link Expired or Invalid</h2>
            <p style="color:#64748b;line-height:1.5;margin-bottom:20px;">The proposal you are looking for may have been updated or the link has expired. Please contact Technopac Automation for an updated copy.</p>
          </div>
        </body>
        </html>
      `);
    }
    return res.status(404).json({ error: 'Quotation not found or invalid token' });
  }

  // Gate before any view tracking, so a refused view is not recorded as a read.
  const wantsJson = req.query.format === 'json' || req.headers.accept?.includes('application/json');
  if (refuseIfNotShareable(res, q, { html: !wantsJson && req.accepts('html') })) return;

  const now = Date.now();
  const isFirstView = !q.viewed_at;
  const newCount = (q.view_count || 0) + 1;

  // 1. Advance Quotation status from 'sent' to 'viewed'
  const newStatus = q.status === 'sent' ? 'viewed' : q.status;
  db.prepare(`
    UPDATE quotations 
    SET status = ?, viewed_at = COALESCE(viewed_at, ?), view_count = view_count + 1, updated_at = ?
    WHERE id = ?
  `).run(newStatus, now, now, q.id);

  // 2. Update Outbound Message log to 'read'
  db.prepare(`
    UPDATE outbound_messages 
    SET status = 'read', read_at = COALESCE(read_at, ?) 
    WHERE (entity_type = 'quotation' AND entity_id = ?) OR token = ?
  `).run(now, q.id, token);

  // 3. Record Lead Activity Timeline Event (only if first view or milestone)
  if (isFirstView || newCount === 2 || newCount === 5) {
    recordLeadActivity({
      leadId: q.lead_id,
      eventType: 'quotation_viewed',
      userId: q.owner_id || 1,
      channel: 'Web',
      notes: `Customer viewed quotation proposal online (View count: ${newCount})`,
      metadata: { quotation_id: q.id, view_count: newCount, timestamp: now },
    });
  }

  // Load line items (sanitized — never expose confidential unit_cost or margin_pct to public portal)
  const rawItems = db.prepare(`
    SELECT line_number, product_code, item_name, description, product_category,
           quantity, unit_price, gross_amount, discount_pct, discount_amount,
           net_amount, gst_pct, gst_amount, total_amount
    FROM quotation_items
    WHERE quotation_id = ?
    ORDER BY line_number ASC, id ASC
  `).all(q.id);

  const grossAmt = Number(q.gross_amount) || Number(q.base_selling_price) || parseFloat(String(q.amount || '0').replace(/[^0-9.-]+/g, '')) || 0;
  const qty = Math.max(1, Number(q.quantity) || 1);
  const basePrice = Number(q.base_selling_price) || Math.round((grossAmt / qty) * 100) / 100;
  const discPct = Number(q.discount_pct) || 0;
  const discAmt = Number(q.discount_amount) || Math.round(grossAmt * (discPct / 100) * 100) / 100;
  const netAmt = Number(q.net_amount) || Math.round((grossAmt - discAmt) * 100) / 100;
  const gstPct = q.gst_pct !== undefined && q.gst_pct !== null ? Number(q.gst_pct) : 18;
  const gstAmt = Number(q.gst_amount) || Math.round(netAmt * (gstPct / 100) * 100) / 100;
  const totalAmt = Number(q.total_amount) || Math.round((netAmt + gstAmt) * 100) / 100;

  const portalItems = rawItems.length > 0 ? rawItems : [{
    line_number: 1,
    product_code: q.product_code || null,
    item_name: q.item || 'Packaging Automation Solution',
    description: q.technical_summary || null,
    product_category: q.product_category || null,
    quantity: qty,
    unit_price: basePrice,
    gross_amount: grossAmt,
    discount_pct: discPct,
    discount_amount: discAmt,
    net_amount: netAmt,
    gst_pct: gstPct,
    gst_amount: gstAmt,
    total_amount: totalAmt,
  }];

  // Support JSON API response
  if (req.query.format === 'json' || req.headers.accept?.includes('application/json')) {
    return res.json({
      id: q.id,
      lead_id: q.lead_id,
      customer_name: q.customer_name,
      customer_company: q.customer_company,
      item: q.item,
      amount: q.amount,
      base_selling_price: basePrice,
      quantity: qty,
      gross_amount: grossAmt,
      discount_pct: discPct,
      discount_amount: discAmt,
      net_amount: netAmt,
      gst_pct: gstPct,
      gst_amount: gstAmt,
      total_amount: totalAmt,
      items: portalItems,
      valid_till: q.valid_till,
      status: newStatus,
      viewed_at: q.viewed_at || now,
      view_count: newCount,
      customer_response: q.customer_response,
      pdf_url: `/q/${token}/pdf`,
    });
  }

  // Render Client-Facing Responsive Proposal Page
  const formattedTotal = Number(totalAmt || q.amount || 0).toLocaleString('en-IN');
  const formattedGross = Number(grossAmt || 0).toLocaleString('en-IN');
  const formattedDisc = Number(discAmt || 0).toLocaleString('en-IN');
  const formattedNet = Number(netAmt || 0).toLocaleString('en-IN');
  const formattedGst = Number(gstAmt || 0).toLocaleString('en-IN');
  const expiryNote = q.valid_till ? `<span style="color:#64748b;font-size:13px;">Valid till: <strong>${q.valid_till}</strong></span>` : '';
  const responseBadge = q.customer_response 
    ? `<div style="display:inline-block;padding:6px 14px;border-radius:20px;font-weight:700;font-size:13px;background:${q.customer_response === 'Accepted' ? '#dcfce7;color:#15803d;' : '#fee2e2;color:#b91c1c;'}">Proposal ${q.customer_response}</div>`
    : '';

  const itemsTableRowsHtml = portalItems.map((it, idx) => `
    <tr style="border-bottom:1px solid #e2e8f0;">
      <td style="padding:8px 6px;font-size:13px;color:#475569;">${it.line_number || (idx + 1)}</td>
      <td style="padding:8px 6px;font-size:13px;font-weight:600;color:#0f172a;">
        ${escapeHtml(it.item_name)}
        ${it.description ? `<div style="font-size:11px;font-weight:400;color:#64748b;">${escapeHtml(it.description)}</div>` : ''}
      </td>
      <td style="padding:8px 6px;font-size:13px;text-align:center;">${it.quantity}</td>
      <td style="padding:8px 6px;font-size:13px;text-align:right;">₹${Number(it.unit_price || 0).toLocaleString('en-IN')}</td>
      <td style="padding:8px 6px;font-size:13px;text-align:right;">${Number(it.discount_pct) > 0 ? `${it.discount_pct}%` : '-'}</td>
      <td style="padding:8px 6px;font-size:13px;font-weight:700;text-align:right;">₹${Number(it.net_amount || 0).toLocaleString('en-IN')}</td>
    </tr>
  `).join('');

  const html = `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <title>Technopac Quotation — ${q.id}</title>
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <style>
        * { box-sizing: border-box; }
        body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; background: #f1f5f9; margin: 0; padding: 24px 16px; color: #1e293b; }
        .quote-card { max-width: 680px; margin: 0 auto; background: #ffffff; border-radius: 12px; box-shadow: 0 10px 25px -5px rgba(0,0,0,0.07); overflow: hidden; border: 1px solid #e2e8f0; }
        .quote-header { background: #0f172a; color: #ffffff; padding: 24px 28px; display: flex; justify-content: space-between; align-items: center; }
        .quote-logo { font-size: 20px; font-weight: 800; letter-spacing: -0.5px; }
        .quote-id { background: rgba(255,255,255,0.15); padding: 4px 10px; border-radius: 6px; font-size: 13px; font-weight: 600; }
        .quote-body { padding: 28px; }
        .quote-meta-row { display: flex; justify-content: space-between; margin-bottom: 24px; padding-bottom: 20px; border-bottom: 1px solid #e2e8f0; }
        .quote-item-box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 20px; margin-bottom: 24px; }
        .quote-price { font-size: 30px; font-weight: 800; color: #0284c7; margin-top: 8px; }
        .btn-row { display: flex; gap: 12px; margin-top: 24px; flex-wrap: wrap; }
        .btn { flex: 1; min-width: 140px; padding: 12px 18px; border-radius: 8px; font-size: 14px; font-weight: 700; text-align: center; text-decoration: none; cursor: pointer; border: none; transition: background 0.15s; }
        .btn-accept { background: #16a34a; color: #fff; }
        .btn-accept:hover { background: #15803d; }
        .btn-pdf { background: #0284c7; color: #fff; }
        .btn-pdf:hover { background: #0369a1; }
        .btn-decline { background: #f1f5f9; color: #64748b; border: 1px solid #cbd5e1; }
        .btn-decline:hover { background: #e2e8f0; color: #334155; }
        .toast { display:none; padding:12px; margin-top:16px; border-radius:8px; font-size:14px; text-align:center; font-weight:600; }
      </style>
    </head>
    <body>
      <div class="quote-card">
        <div class="quote-header">
          <div class="quote-logo">TECHNOPAC<span style="color:#38bdf8;">.</span></div>
          <div class="quote-id">${q.id}</div>
        </div>
        <div class="quote-body">
          <div class="quote-meta-row">
            <div>
              <div style="font-size:12px;color:#64748b;font-weight:600;text-transform:uppercase;">Prepared For</div>
              <div style="font-size:16px;font-weight:700;margin-top:2px;">${escapeHtml(q.customer_company || q.customer_name)}</div>
              <div style="font-size:13px;color:#64748b;">${escapeHtml(q.customer_name)}</div>
            </div>
            <div style="text-align:right;">
              ${responseBadge || expiryNote}
            </div>
          </div>

          <div class="quote-item-box">
            <div style="font-size:12px;color:#64748b;font-weight:600;text-transform:uppercase;">Machinery &amp; Commercial Breakdown</div>
            <div style="font-size:17px;font-weight:700;color:#0f172a;margin-top:4px;margin-bottom:12px;">${escapeHtml(q.item || 'Packaging Automation Solution')}</div>
            <table style="width:100%;border-collapse:collapse;margin-bottom:14px;">
              <thead>
                <tr style="border-bottom:2px solid #cbd5e1;font-size:11px;color:#64748b;text-transform:uppercase;">
                  <th style="text-align:left;padding:6px;">#</th>
                  <th style="text-align:left;padding:6px;">Item</th>
                  <th style="text-align:center;padding:6px;">Qty</th>
                  <th style="text-align:right;padding:6px;">Unit Price</th>
                  <th style="text-align:right;padding:6px;">Disc</th>
                  <th style="text-align:right;padding:6px;">Taxable</th>
                </tr>
              </thead>
              <tbody>
                ${itemsTableRowsHtml}
              </tbody>
            </table>
            <div style="border-top:1px dashed #cbd5e1;padding-top:10px;font-size:13px;color:#475569;">
              <div style="display:flex;justify-content:space-between;margin-bottom:4px;"><span>Gross Sub-Total:</span><span>₹${formattedGross}</span></div>
              ${discAmt > 0 ? `<div style="display:flex;justify-content:space-between;margin-bottom:4px;color:#dc2626;"><span>Discount (${discPct}%):</span><span>- ₹${formattedDisc}</span></div>` : ''}
              <div style="display:flex;justify-content:space-between;margin-bottom:4px;font-weight:600;color:#0f172a;"><span>Taxable Net Value (Ex-GST):</span><span>₹${formattedNet}</span></div>
              <div style="display:flex;justify-content:space-between;margin-bottom:8px;"><span>GST (${gstPct}%):</span><span>₹${formattedGst}</span></div>
            </div>
            <div class="quote-price">₹${formattedTotal} <span style="font-size:13px;font-weight:600;color:#64748b;">(Incl. GST)</span></div>
            <div style="font-size:12px;color:#64748b;margin-top:4px;">Ex-factory Bangalore &bull; Standard Commercial Terms Apply</div>
          </div>

          ${!q.customer_response ? `
            <div class="btn-row">
              <a href="/q/${token}/pdf" target="_blank" class="btn btn-pdf">📄 Download Official PDF</a>
              <button onclick="submitResponse('accept')" class="btn btn-accept">✓ Accept Proposal</button>
              <button onclick="submitResponse('reject')" class="btn btn-decline">Decline</button>
            </div>
          ` : `
            <div class="btn-row">
              <a href="/q/${token}/pdf" target="_blank" class="btn btn-pdf" style="width:100%;">📄 Download Official PDF</a>
            </div>
          `}

          <div id="toastBox" class="toast"></div>
        </div>
      </div>

      <script>
        function escapeHtml(s){ return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
        async function submitResponse(action) {
          const toast = document.getElementById('toastBox');
          try {
            const res = await fetch('/q/${token}/respond', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ action })
            });
            const data = await res.json();
            if (res.ok) {
              toast.style.display = 'block';
              toast.style.background = action === 'accept' ? '#dcfce7' : '#f1f5f9';
              toast.style.color = action === 'accept' ? '#15803d' : '#475569';
              toast.textContent = action === 'accept' ? '✓ Thank you! Your acceptance has been submitted to Technopac.' : 'Thank you for your feedback.';
              setTimeout(() => location.reload(), 1500);
            } else {
              toast.style.display = 'block';
              toast.style.background = '#fee2e2';
              toast.style.color = '#b91c1c';
              toast.textContent = data.error || 'Failed to submit response';
            }
          } catch(e) {
            toast.style.display = 'block';
            toast.style.background = '#fee2e2';
            toast.style.color = '#b91c1c';
            toast.textContent = 'Connection error. Please try again.';
          }
        }
      </script>
    </body>
    </html>
  `;

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(html);
});

/**
 * POST /q/:token/respond or /q/:token/action
 * Client accepts or rejects proposal directly from tokenized link
 */
router.post(['/:token/respond', '/:token/action'], (req, res) => {
  const token = req.params.token;
  const { action, notes } = req.body || {};

  if (!token) return res.status(400).json({ error: 'Token required' });
  if (rejectRevisionParam(req, res)) return;
  if (!['accept', 'reject'].includes(action)) {
    return res.status(400).json({ error: "Action must be 'accept' or 'reject'" });
  }

  const q = db.prepare(`
    SELECT q.*, l.name as customer_name, l.owner_id 
    FROM quotations q
    JOIN leads l ON l.id = q.lead_id
    WHERE q.view_token = ?
  `).get(token);

  if (!q) return res.status(404).json({ error: 'Quotation not found' });
  // Gate before any write: a refused response changes no status and sends no notification.
  if (refuseIfNotShareable(res, q)) return;
  // A won quotation already has an order; same terminal rule as PATCH /api/quotations/:id/status.
  if (q.status === 'won') return res.status(409).json({ error: 'This quotation is already won and cannot change status' });

  const now = Date.now();
  const responseLabel = action === 'accept' ? 'Accepted' : 'Rejected';
  const newStatus = action === 'accept' ? 'accepted' : 'rejected';
  // Repeating the same response is a no-op: no new timestamps, activity or notifications.
  if (q.status === newStatus && q.customer_response === responseLabel) {
    return res.json({ ok: true, status: newStatus, customer_response: responseLabel, already_recorded: true });
  }

  db.prepare(`
    UPDATE quotations 
    SET customer_response = ?, customer_response_at = ?, status = ?, updated_at = ?,
        accepted_revision = COALESCE(?, accepted_revision)
    WHERE id = ?
  `).run(responseLabel, now, newStatus, now, action === 'accept' ? (Number(q.version_number) || 1) : null, q.id);

  // Record customer response to halt future reminder ladder steps
  recordCustomerResponse({
    lead_id: q.lead_id,
    quotation_id: q.id,
    text: notes || `Customer online response: ${responseLabel}`,
    channel: 'Web',
  });

  recordLeadActivity({
    leadId: q.lead_id,
    eventType: 'customer_responded',
    userId: q.owner_id || 1,
    channel: 'Web Portal',
    notes: `Customer responded to Quotation ${q.id}: ${responseLabel}${notes ? ` — "${notes}"` : ''}`,
    metadata: { quotation_id: q.id, outcome: responseLabel },
  });

  // Customer action, so no staff actor; recorded under the same action name as a response
  // logged by the sales engineer (routes/quotations.js customer-response).
  audit(null, 'quotation_customer_response', 'quotation', q.id, { outcome: responseLabel, channel: 'Web Portal', source: 'customer_portal' });

  if (q.owner_id) {
    notifyQuotationEvent({ ...q, customer_response: responseLabel }, 'customer_response', q.owner_id);
  }

  res.json({ ok: true, status: newStatus, customer_response: responseLabel });
});

/**
 * GET /q/:token/pdf
 * Public token-authenticated download of official PDF
 */
router.get('/:token/pdf', async (req, res) => {
  const token = req.params.token;
  if (rejectRevisionParam(req, res)) return;
  const q = db.prepare('SELECT * FROM quotations WHERE view_token = ?').get(token);
  if (!q) return res.status(404).json({ error: 'Quotation not found' });
  if (refuseIfNotShareable(res, q)) return;

  try {
    const pdfBuffer = await generateQuotationPdf(q.id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="Technopac_Quotation_${q.id}.pdf"`);
    res.send(pdfBuffer);
  } catch (err) {
    res.status(500).json({ error: 'PDF generation failed: ' + err.message });
  }
});

function escapeHtml(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

module.exports = router;
