'use strict';

const express = require('express');
const PDFDocument = require('pdfkit');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { audit } = require('./audit-log');
const { checkModulePermission } = require('../services/rbac-discount-engine');
const { calculateRepairEstimate } = require('../services/workflow-calculations');
const serviceComplaints = require('./service-complaints');

const router = express.Router();
router.use(requireAuth);
const REVIEW_TIERS = new Set(['service_manager', 'branch_head', 'state_head', 'sales_head', 'sales_director', 'super_admin']);

// 20 Dec 2026 (audit F13): coordinators take the complaint and tell the customer the status. They never write, approve or
// answer an estimate and do not see the amounts; prices are for the engineer, the managers and Accounts.
const NO_PRICES = new Set(['support', 'amc_coordinator']);
const noPrices = (user) => user.role !== 'admin' && NO_PRICES.has(user.tier);
const forUser = (estimate, user) => (estimate && noPrices(user)
  ? { id: estimate.id, complaint_id: estimate.complaint_id, status: estimate.status, created_at: estimate.created_at, updated_at: estimate.updated_at, creator_name: estimate.creator_name, reviewer_name: estimate.reviewer_name, items: [], amounts_hidden: true }
  : estimate);
const core = () => require('../services/service-ops-core');
function ringFor(estimate, ids, title, text, actorId) { try { core().ring([...new Set(ids.map(Number))].filter((x) => x && x !== Number(actorId)), `est:${estimate.id}:${estimate.status}`, title, text); } catch (_) { /* never blocks */ } }

function canReview(user) { return user.role === 'admin' || REVIEW_TIERS.has(user.tier); }
function getEstimate(id) {
  core().ensureSchema();
  const estimate = db.prepare(`SELECT e.*, c.name AS customer_name, c.company, c.phone, c.email,
      c.state, c.city, c.product, c.machine_serial_number, c.complaint, u.name AS creator_name,
      r.name AS reviewer_name
    FROM service_repair_estimates e
    JOIN service_complaints c ON c.id=e.complaint_id
    JOIN users u ON u.id=e.created_by
    LEFT JOIN users r ON r.id=e.reviewer_id
    WHERE e.id=?`).get(id);
  if (!estimate) return null;
  estimate.items = db.prepare('SELECT id, item_type, description, quantity, unit_price, line_total FROM service_repair_estimate_items WHERE estimate_id=? ORDER BY id').all(id);
  return estimate;
}
function visible(estimate, user) {
  const complaint = db.prepare('SELECT * FROM service_complaints WHERE id=?').get(estimate.complaint_id);
  return !!complaint && serviceComplaints.complaintVisible(complaint, user);
}

router.get('/', (req, res) => {
  const complaintId = String(req.query.complaint_id || '').trim();
  if (!complaintId) return res.status(400).json({ error: 'complaint_id is required' });
  const complaint = db.prepare('SELECT * FROM service_complaints WHERE id=?').get(complaintId);
  if (!complaint) return res.status(404).json({ error: 'Service complaint not found' });
  if (!serviceComplaints.complaintVisible(complaint, req.user)) return res.status(403).json({ error: 'Complaint outside your access scope' });
  const rows = db.prepare('SELECT id FROM service_repair_estimates WHERE complaint_id=? ORDER BY created_at DESC').all(complaintId);
  return res.json(rows.map((row) => forUser(getEstimate(row.id), req.user)));
});

router.post('/', (req, res) => {
  if (noPrices(req.user)) return res.status(403).json({ error: 'The Service Engineer or the Service Manager prepares the estimate. Please ask the Service Manager.', code: 'ESTIMATE_NOT_ALLOWED' });
  if (!checkModulePermission(req.user, 'service_tickets', 'C')) return res.status(403).json({ error: 'Your role cannot create service estimates' });
  const complaintId = String(req.body.complaint_id || '').trim();
  const complaint = db.prepare('SELECT * FROM service_complaints WHERE id=?').get(complaintId);
  if (!complaint) return res.status(404).json({ error: 'Service complaint not found' });
  if (!serviceComplaints.complaintVisible(complaint, req.user) || !serviceComplaints.complaintMutable(complaint, req.user)) {
    return res.status(403).json({ error: 'You cannot prepare an estimate for this complaint' });
  }
  const covered = require('../services/service-policy').machineCoverage(complaint).coverage;
  if (covered.key === 'warranty') {
    return res.status(409).json({ error: 'This machine has an active warranty. A chargeable repair estimate cannot be issued for this complaint.' });
  }
  let totals;
  try { totals = calculateRepairEstimate(req.body.items, { taxRate: req.body.tax_rate, discountPct: req.body.discount_pct }); }
  catch (err) { return res.status(400).json({ error: err.message }); }
  const now = Date.now();
  const id = db.nextSequentialId('service_repair_estimates', 'SE-');
  const createEstimate = db.transaction(() => {
    db.prepare(`INSERT INTO service_repair_estimates
      (id,complaint_id,created_by,status,tax_rate,discount_pct,discount_amount,parts_subtotal,labour_subtotal,taxable_amount,tax_amount,total_amount,customer_note,created_at,updated_at)
      VALUES (?,?,?,'pending_approval',?,?,?,?,?,?,?,?,?,?,?)`)
      .run(id, complaintId, req.user.id, totals.tax_rate, totals.discount_pct, totals.discount_amount, totals.parts_subtotal, totals.labour_subtotal,
        totals.taxable_amount, totals.tax_amount, totals.total_amount, String(req.body.customer_note || '').trim().slice(0, 2000) || null, now, now);
    const insertItem = db.prepare(`INSERT INTO service_repair_estimate_items
      (estimate_id,item_type,description,quantity,unit_price,line_total) VALUES (?,?,?,?,?,?)`);
    totals.items.forEach((item) => insertItem.run(id, item.item_type, item.description, item.quantity, item.unit_price, item.line_total));
  });
  try {
    createEstimate();
    audit(req.user.id, 'service_repair_estimate_created', 'service_repair_estimate', id, { complaint_id: complaintId, total_amount: totals.total_amount, discount_pct: totals.discount_pct });
    const made = getEstimate(id);
    ringFor(made, core().managersFor(complaint.state), `Service estimate to approve: ${id}`, `${complaint.company || complaint.name}, ticket ${complaint.id}.${covered.key === 'unknown' ? ' Warranty / AMC is not verified yet.' : ''}`, req.user.id);
    return res.status(201).json(made);
  } catch (err) { return res.status(500).json({ error: 'Could not save the estimate.' }); }
});

router.post('/:id/decision', (req, res) => {
  if (!canReview(req.user)) return res.status(403).json({ error: 'Only an authorized service or business manager can review estimates' });
  const estimate = getEstimate(req.params.id);
  if (!estimate) return res.status(404).json({ error: 'Estimate not found' });
  if (!visible(estimate, req.user)) return res.status(403).json({ error: 'Estimate outside your access scope' });
  if (estimate.status !== 'pending_approval') return res.status(409).json({ error: 'Only pending estimates can be reviewed' });
  if (Number(estimate.created_by) === Number(req.user.id)) return res.status(403).json({ error: 'You cannot approve an estimate you created' });
  const decision = String(req.body.decision || '').toLowerCase();
  if (decision === 'approved' && req.user.financial_approval_limit != null) {
    const limit = Number(req.user.financial_approval_limit);
    if (!Number.isFinite(limit) || Number(estimate.total_amount) > limit) {
      return res.status(403).json({
        error: 'This estimate exceeds your configured financial approval limit. Escalate it to an authorized approver.',
        code: 'FINANCIAL_APPROVAL_LIMIT_EXCEEDED',
        financial_approval_limit: Number.isFinite(limit) ? limit : null,
        estimate_total: Number(estimate.total_amount),
      });
    }
  }
  // 3 Dec 2026 (spec 2.8): the Service Manager approves within the limits set in the service rules (Super Admin):
  // estimate total and discount %. Above them the estimate goes up to the State Head / Super Admin (escalate).
  if (decision === 'approved' && req.user.tier === 'service_manager') {
    const rules = require('../services/service-ops-core').getRules();
    const over = Number(estimate.total_amount) > Number(rules.sm_estimate_limit) ? 'total' : Number(estimate.discount_pct || 0) > Number(rules.sm_discount_limit_pct) ? 'discount' : null;
    if (over) {
      return res.status(403).json({
        error: over === 'total' ? `This estimate is above your approval limit (Rs ${Number(rules.sm_estimate_limit).toLocaleString('en-IN')}). Escalate it to the next approver.` : `The discount is above your limit (${rules.sm_discount_limit_pct}%). Escalate it to the next approver.`,
        code: 'SERVICE_MANAGER_LIMIT_EXCEEDED', limit: over === 'total' ? Number(rules.sm_estimate_limit) : Number(rules.sm_discount_limit_pct), over,
      });
    }
  }
  const notes = String(req.body.notes || '').trim().slice(0, 2000);
  if (!['approved', 'rejected'].includes(decision)) return res.status(400).json({ error: 'Decision must be approved or rejected' });
  // Nobody is charged on missing papers: an unknown warranty / AMC is checked, or the manager writes what was checked.
  if (decision === 'approved') {
    const ticket = db.prepare('SELECT * FROM service_complaints WHERE id=?').get(estimate.complaint_id);
    const cover = require('../services/service-policy').machineCoverage(ticket).coverage;
    if (cover.key === 'unknown' && (!req.body.coverage_confirmed || notes.length < 5)) {
      return res.status(409).json({ error: `Warranty / AMC is not verified: ${cover.reason}. Let the coordinator check it, or confirm it and write what you checked.`, code: 'COVERAGE_NOT_VERIFIED', coverage: cover });
    }
    if (cover.key === 'amc' && (!req.body.coverage_confirmed || notes.length < 5)) {
      return res.status(409).json({ error: `${cover.reason}. Approve a charge only for work the contract does not include, and write what is not included.`, code: 'ACTIVE_AMC', coverage: cover });
    }
    if (cover.key === 'warranty') return res.status(409).json({ error: `${cover.reason}. A chargeable estimate cannot be approved.`, code: 'UNDER_WARRANTY' });
  }
  const terms = String(req.body.payment_terms || 'after_work');
  if (decision === 'approved' && !['after_work', 'advance'].includes(terms)) return res.status(400).json({ error: 'Payment terms must be "after the work" or "advance"' });
  if (decision === 'rejected' && notes.length < 4) return res.status(400).json({ error: 'Add a short reason when rejecting an estimate' });
  const saved = db.prepare(`UPDATE service_repair_estimates SET status=?, reviewer_id=?, reviewed_at=?, approval_notes=?, payment_terms=?, updated_at=? WHERE id=? AND status='pending_approval'`)
    .run(decision, req.user.id, Date.now(), notes || null, terms, Date.now(), estimate.id);
  if (saved.changes !== 1) return res.status(409).json({ error: 'Someone else decided this estimate just now' });
  audit(req.user.id, `service_repair_estimate_${decision}`, 'service_repair_estimate', estimate.id, { complaint_id: estimate.complaint_id, notes, ...(decision === 'approved' ? { payment_terms: terms } : {}) });
  const decided = getEstimate(estimate.id);
  ringFor(decided, [estimate.created_by, ...core().coordinatorsFor(estimate.state)], `Service estimate ${decision}: ${estimate.id}`, `${estimate.company || estimate.customer_name}, ticket ${estimate.complaint_id}.${decision === 'approved' ? ' It can be sent to the customer now.' : ` ${notes}`}`.slice(0, 240), req.user.id);
  return res.json(decided);
});

router.patch('/:id/status', (req, res) => {
  const estimate = getEstimate(req.params.id);
  if (!estimate) return res.status(404).json({ error: 'Estimate not found' });
  if (!visible(estimate, req.user)) return res.status(403).json({ error: 'Estimate outside your access scope' });
  if (noPrices(req.user)) return res.status(403).json({ error: 'The Service Manager or the engineer records the customer\'s answer to the estimate.', code: 'ESTIMATE_NOT_ALLOWED' });
  if (Number(estimate.created_by) !== Number(req.user.id) && !canReview(req.user)) return res.status(403).json({ error: 'Only the estimate owner or an authorized manager can update its status' });
  const status = String(req.body.status || '').toLowerCase();
  if (!['sent', 'accepted', 'declined'].includes(status)) return res.status(400).json({ error: 'Status must be sent, accepted or declined' });
  const transitions = { approved: ['sent'], sent: ['accepted', 'declined'] };
  if (!(transitions[estimate.status] || []).includes(status)) {
    return res.status(409).json({ error: `Cannot move an estimate from ${estimate.status} to ${status}` });
  }
  db.prepare('UPDATE service_repair_estimates SET status=?, updated_at=? WHERE id=?').run(status, Date.now(), estimate.id);
  audit(req.user.id, `service_repair_estimate_${status}`, 'service_repair_estimate', estimate.id, { complaint_id: estimate.complaint_id });
  const now = getEstimate(estimate.id);
  // The customer accepted: Accounts gets the payment to check; only approved "advance" terms hold the visit.
  if (status === 'accepted') require('../services/service-support').estimateAccepted(now, req.user);
  if (['accepted', 'declined'].includes(status)) ringFor(now, [estimate.created_by, ...core().managersFor(estimate.state), ...core().coordinatorsFor(estimate.state)], `Customer ${status} the service estimate: ${estimate.id}`, `${estimate.company || estimate.customer_name}, ticket ${estimate.complaint_id}.`, req.user.id);
  return res.json(now);
});

router.get('/:id/pdf', async (req, res) => {
  if (noPrices(req.user)) return res.status(403).json({ error: 'Prices are not shown to coordinators.', code: 'ESTIMATE_NOT_ALLOWED' });
  const estimate = getEstimate(req.params.id);
  if (!estimate) return res.status(404).json({ error: 'Estimate not found' });
  if (!visible(estimate, req.user)) return res.status(403).json({ error: 'Estimate outside your access scope' });
  if (!['approved', 'sent', 'accepted', 'declined'].includes(estimate.status)) return res.status(409).json({ error: 'Estimate PDF is available after approval' });
  try {
    const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Title: `Service Repair Estimate ${estimate.id}`, Author: 'Technopac' } });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${estimate.id}.pdf"`);
    doc.pipe(res);
    // Company identity from the Super Admin's letterhead (never written in code); marked DRAFT until it is complete.
    const lh = require('../services/quotation-letterhead'); const lhv = lh.get(); const lhDraft = lh.problems(lhv).length > 0;
    doc.fontSize(18).fillColor('#123a7a').text(lhv.company_name || 'Company details not configured');
    if (lhv.address_lines.length || lhv.gstin) doc.fontSize(9).fillColor('#475569').text([lhv.address_lines.join(', '), lhv.gstin ? `GSTIN: ${lhv.gstin}` : ''].filter(Boolean).join('  |  '));
    if (lhDraft) doc.fontSize(9).fillColor('#b91c1c').text('DRAFT - company details not configured (Setup > Quotation letterhead)');
    doc.moveDown(0.4).fontSize(15).fillColor('#111827').text('Service Repair Estimate');
    doc.fontSize(10).fillColor('#475569').text(`Estimate: ${estimate.id}    Complaint: ${estimate.complaint_id}`);
    doc.text(`Date: ${new Date(estimate.created_at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}`);
    doc.moveDown().fillColor('#111827').fontSize(11).text(`Customer: ${estimate.customer_name}${estimate.company ? ` · ${estimate.company}` : ''}`);
    doc.text(`Phone: ${estimate.phone || '—'}    Machine: ${estimate.product || '—'}    Serial: ${estimate.machine_serial_number || '—'}`);
    doc.moveDown(0.4).text(`Reported issue: ${estimate.complaint || '—'}`, { width: 500 });
    doc.moveDown().font('Helvetica-Bold').text('Description                                      Qty       Rate             Amount');
    const dividerY = doc.y + 4;
    doc.moveTo(48, dividerY).lineTo(547, dividerY).strokeColor('#cbd5e1').stroke();
    estimate.items.forEach((item) => doc.font('Helvetica').fontSize(10).text(`${item.item_type === 'part' ? 'Part' : 'Labour'} · ${item.description}     ${item.quantity}       ₹${Number(item.unit_price).toLocaleString('en-IN')}       ₹${Number(item.line_total).toLocaleString('en-IN')}`, { width: 500 }));
    doc.moveDown().font('Helvetica').text(`Parts: ₹${Number(estimate.parts_subtotal).toLocaleString('en-IN')}`);
    doc.text(`Labour: ₹${Number(estimate.labour_subtotal).toLocaleString('en-IN')}`);
    doc.text(`Discount (${Number(estimate.discount_pct)}%): ₹${Number(estimate.discount_amount).toLocaleString('en-IN')}`);
    doc.text(`Taxable amount: ₹${Number(estimate.taxable_amount).toLocaleString('en-IN')}`);
    doc.text(`GST (${Number(estimate.tax_rate)}%): ₹${Number(estimate.tax_amount).toLocaleString('en-IN')}`);
    doc.font('Helvetica-Bold').fontSize(13).text(`Total: ₹${Number(estimate.total_amount).toLocaleString('en-IN')}`);
    if (estimate.payment_terms === 'advance') doc.moveDown(0.5).font('Helvetica').fontSize(10).text('Payment: in advance, before the engineer starts the work.');
    if (estimate.customer_note) doc.moveDown().font('Helvetica').fontSize(10).text(`Notes: ${estimate.customer_note}`);
    doc.moveDown().fontSize(8).fillColor('#64748b').text('Estimate subject to customer confirmation and applicable service terms.');
    doc.end();
  } catch (_) { if (!res.headersSent) res.status(500).json({ error: 'Could not generate the estimate PDF' }); }
});

module.exports = router;
