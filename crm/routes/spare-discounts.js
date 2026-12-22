'use strict';

const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { audit } = require('./audit-log');
const { isLeadVisible } = require('./leads');
const serviceComplaints = require('./service-complaints');
const spareDiscounts = require('../services/spare-discounts');

const router = express.Router();
router.use(requireAuth);
spareDiscounts.ensureSchema();

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const pct = (n) => Number.isFinite(Number(n)) && Number(n) >= 0 && Number(n) <= 100;
const sameState = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const isSuperAdmin = (user) => !!user && user.tier === 'super_admin';

function statusCode(err) {
  return Number.isInteger(err && err.status) ? err.status : 500;
}

function loadRequest(id) {
  const row = db.prepare(`SELECT r.*, p.name AS part_name, p.sku, p.unit, p.demo_only,
      l.name AS lead_name, l.company AS lead_company,
      requester.name AS requester_name, requester.state AS requester_state,
      state_decider.name AS state_head_name, admin_decider.name AS super_admin_name
    FROM spare_discount_requests r
    LEFT JOIN spare_parts p ON p.id = r.part_id
    LEFT JOIN leads l ON l.id = r.lead_id
    LEFT JOIN users requester ON requester.id = r.requested_by
    LEFT JOIN users state_decider ON state_decider.id = r.state_head_decision_by
    LEFT JOIN users admin_decider ON admin_decider.id = r.super_admin_decision_by
    WHERE r.id = ?`).get(id);
  if (!row) return null;
  const events = db.prepare(`SELECT e.id, e.event_type, e.from_status, e.to_status, e.discount_pct, e.note, e.created_at, u.name AS actor_name
    FROM spare_discount_request_events e LEFT JOIN users u ON u.id = e.actor_id
    WHERE e.request_id = ? ORDER BY e.id`).all(id);
  return {
    ...row,
    customer_name: row.lead_company || row.lead_name || 'Customer',
    demo_only: Boolean(row.demo_only),
    list_total: round2(row.list_unit_price * row.qty),
    requested_unit_price: round2(row.list_unit_price * (1 - row.requested_discount_pct / 100)),
    requested_total: round2(row.list_unit_price * row.qty * (1 - row.requested_discount_pct / 100)),
    offered_unit_price: row.offered_discount_pct == null ? null : round2(row.list_unit_price * (1 - row.offered_discount_pct / 100)),
    offered_total: row.offered_discount_pct == null ? null : round2(row.list_unit_price * row.qty * (1 - row.offered_discount_pct / 100)),
    events,
  };
}

function addEvent(requestId, actorId, eventType, fromStatus, toStatus, discountPct, note, now = Date.now()) {
  const result = db.prepare(`INSERT INTO spare_discount_request_events
    (request_id, actor_id, event_type, from_status, to_status, discount_pct, note, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(requestId, actorId, eventType, fromStatus || null, toStatus, discountPct == null ? null : discountPct, note || null, now);
  return Number(result.lastInsertRowid);
}

function notifyUsers(userIds, eventId, requestId, leadId, title, message, now = Date.now()) {
  const uniqueIds = [...new Set(userIds.map(Number).filter((id) => Number.isInteger(id) && id > 0))];
  const insert = db.prepare(`INSERT OR IGNORE INTO notifications
    (type, entity_type, entity_id, day_offset, user_id, lead_id, title, message, status, sent_at)
    VALUES ('spare_discount', 'spare_discount_request', ?, 0, ?, ?, ?, ?, 'sent', ?)`);
  for (const userId of uniqueIds) {
    insert.run(`${requestId}:event${eventId}:${userId}`, userId, leadId || null, title, message, now);
  }
}

function stateHeadsFor(lead) {
  return require('../services/salesman-discount-rule').stateHeadsFor(lead)
    .filter((u) => sameState(u.state, lead.state))
    .sort((a, b) => Number(a.id) - Number(b.id));
}

function superAdminIds() {
  return db.prepare("SELECT id FROM users WHERE tier = 'super_admin' AND is_active = 1").all().map((u) => u.id);
}

router.get('/policy', (req, res) => {
  if (!['service_engineer', 'state_head', 'super_admin'].includes(req.user.tier)) {
    return res.status(403).json({ error: 'Your role cannot view spare discount limits' });
  }
  res.json(spareDiscounts.getPolicy());
});

router.put('/policy', (req, res) => {
  if (!isSuperAdmin(req.user)) return res.status(403).json({ error: 'Only a Super Admin can change spare discount limits' });
  try {
    const saved = db.transaction(() => {
      const result = spareDiscounts.savePolicy(req.user, req.body || {});
      audit(req.user.id, 'spare_discount_policy_updated', 'app_setting', spareDiscounts.POLICY_KEY, {
        before: result.current,
        after: result.next,
      });
      return result;
    }).immediate();
    res.json({ ...saved.next, updated_at: saved.updated_at });
  } catch (err) {
    res.status(statusCode(err)).json({ error: err.message || 'Could not save spare discount policy' });
  }
});

router.get('/catalog', (req, res) => {
  if (!['service_engineer', 'super_admin'].includes(req.user.tier)) {
    return res.status(403).json({ error: 'Only Service Engineers and Super Admins can view the demo spare discount catalog' });
  }
  const parts = db.prepare(`SELECT id, name, sku, unit, unit_price AS list_unit_price
    FROM spare_parts WHERE demo_only = 1 AND unit_price > 0 ORDER BY name`).all();
  res.json({ demo_only: true, notice: 'Illustrative local/demo prices only. Not approved for customer invoicing.', parts });
});

router.get('/requests', (req, res) => {
  let ids;
  if (req.user.tier === 'service_engineer') {
    ids = db.prepare('SELECT id FROM spare_discount_requests WHERE requested_by = ? ORDER BY created_at DESC LIMIT 100').all(req.user.id);
  } else if (req.user.tier === 'state_head') {
    if (!req.user.state) return res.json([]);
    ids = db.prepare(`SELECT id FROM spare_discount_requests
      WHERE status = 'pending_state_head' AND lower(trim(customer_state)) = lower(trim(?))
      ORDER BY created_at ASC LIMIT 100`).all(req.user.state);
  } else if (isSuperAdmin(req.user)) {
    ids = db.prepare(`SELECT id FROM spare_discount_requests
      WHERE status = 'pending_super_admin' ORDER BY updated_at ASC LIMIT 100`).all();
  } else {
    return res.status(403).json({ error: 'Your role cannot view spare discount requests' });
  }
  res.json(ids.map((row) => loadRequest(row.id)));
});

router.post('/requests', (req, res) => {
  if (req.user.tier !== 'service_engineer') {
    return res.status(403).json({ error: 'Only a Service Engineer can raise a spare-part customer discount request' });
  }
  const body = req.body || {};
  const complaintId = String(body.service_complaint_id || '').trim();
  const partId = String(body.part_id || '').trim();
  const qty = Number(body.qty);
  const requestedPct = Number(body.requested_discount_pct);
  const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 1000) : '';
  if (!complaintId || !partId) return res.status(400).json({ error: 'A service complaint and demo spare part are required' });
  if (!Number.isSafeInteger(qty) || qty < 1 || qty > 999) return res.status(400).json({ error: 'Quantity must be a whole number from 1 to 999' });
  if (!pct(requestedPct)) return res.status(400).json({ error: 'Requested discount must be between 0 and 100%' });
  if (reason.length < 5) return res.status(400).json({ error: 'Explain the customer request in at least 5 characters' });

  const complaint = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(complaintId);
  if (!complaint) return res.status(404).json({ error: 'Service complaint not found' });
  if (!serviceComplaints.complaintVisible(complaint, req.user) || !serviceComplaints.complaintMutable(complaint, req.user)) {
    return res.status(403).json({ error: 'You must be the assigned Service Engineer for this complaint' });
  }
  const leadId = complaint.lead_id || (complaint.machine_id
    ? (db.prepare('SELECT customer_lead_id FROM machines WHERE id = ?').get(complaint.machine_id) || {}).customer_lead_id
    : null);
  if (!leadId) return res.status(400).json({ error: 'This complaint must be linked to a customer before requesting a discount' });
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(leadId);
  if (!lead) return res.status(404).json({ error: 'Customer linked to this complaint was not found' });
  if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'Customer is outside your access scope' });

  const part = db.prepare(`SELECT id, name, unit_price, demo_only FROM spare_parts
    WHERE id = ? AND demo_only = 1 AND unit_price > 0`).get(partId);
  if (!part) return res.status(404).json({ error: 'Choose an available demo-priced spare part' });
  const policy = spareDiscounts.getPolicy();
  if (requestedPct > policy.super_admin_max_pct) {
    return res.status(400).json({ error: `Requested discount exceeds the current Super Admin limit of ${policy.super_admin_max_pct}%` });
  }

  const now = Date.now();
  const id = db.nextSequentialId('spare_discount_requests', 'SDR-');
  const stateHeads = stateHeadsFor(lead);
  const needsStateHead = requestedPct > policy.engineer_max_pct;
  const status = !needsStateHead
    ? 'engineer_offer'
    : stateHeads.length ? 'pending_state_head' : 'pending_super_admin';
  const eventType = status === 'engineer_offer' ? 'engineer_offer_created'
    : status === 'pending_state_head' ? 'state_head_review_requested' : 'super_admin_review_requested';

  try {
    db.transaction(() => {
      db.prepare(`INSERT INTO spare_discount_requests
        (id,service_complaint_id,lead_id,customer_state,part_id,qty,list_unit_price,requested_discount_pct,
         engineer_limit_pct,state_head_limit_pct,offered_discount_pct,status,requested_by,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(id, complaint.id, leadId, lead.state || null, part.id, qty, Number(part.unit_price), requestedPct,
          policy.engineer_max_pct, policy.state_head_max_pct, needsStateHead ? null : requestedPct,
          status, req.user.id, now, now);
      const eventId = addEvent(id, req.user.id, eventType, null, status, requestedPct, reason, now);
      if (status === 'pending_state_head') {
        notifyUsers(stateHeads.map((u) => u.id), eventId, id, leadId,
          `Spare discount approval: ${id}`,
          `${req.user.name} requests ${requestedPct}% for ${lead.company || lead.name}, ${part.name} × ${qty}.`);
      } else if (status === 'pending_super_admin') {
        notifyUsers(superAdminIds(), eventId, id, leadId,
          `Spare discount needs Super Admin: ${id}`,
          `${req.user.name} requests ${requestedPct}% for ${lead.company || lead.name}, ${part.name} × ${qty}; no State Head is assigned.`);
      }
      audit(req.user.id, 'spare_discount_requested', 'spare_discount_request', id, {
        lead_id: leadId, complaint_id: complaint.id, part_id: part.id, qty, requested_discount_pct: requestedPct, status,
      });
    }).immediate();
  } catch (err) {
    console.error('[spare-discounts] create request failed', err.message);
    return res.status(500).json({ error: 'Could not save the spare discount request' });
  }

  res.status(201).json(loadRequest(id));
});

router.post('/requests/:id/state-head-decision', (req, res) => {
  if (req.user.tier !== 'state_head') return res.status(403).json({ error: 'Only the customer’s State Head can decide this offer' });
  const body = req.body || {};
  const decision = String(body.decision || '');
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 1000) : '';
  if (!['approve', 'reject'].includes(decision)) return res.status(400).json({ error: 'Decision must be approve or reject' });
  if (note.length < 5) return res.status(400).json({ error: 'Add a decision note of at least 5 characters' });
  const approvedPct = Number(body.approved_discount_pct);
  const result = db.transaction(() => {
    const request = db.prepare('SELECT * FROM spare_discount_requests WHERE id = ?').get(req.params.id);
    if (!request) return { code: 404, body: { error: 'Spare discount request not found' } };
    if (!sameState(request.customer_state, req.user.state)) return { code: 403, body: { error: 'This request is outside your State Head scope' } };
    if (request.status !== 'pending_state_head') return { code: 409, body: { error: 'This request is no longer waiting for a State Head decision' } };
    const policy = spareDiscounts.getPolicy();
    let status; let offer = null;
    if (decision === 'approve') {
      const stateHeadMax = Math.min(policy.state_head_max_pct, Number(request.state_head_limit_pct));
      if (!pct(approvedPct) || approvedPct > stateHeadMax || approvedPct > request.requested_discount_pct) {
        return { code: 400, body: { error: `Approved discount must be between 0 and ${Math.min(stateHeadMax, request.requested_discount_pct)}%` } };
      }
      status = 'state_head_approved'; offer = round2(approvedPct);
    } else {
      status = 'state_head_rejected';
    }
    const now = Date.now();
    db.prepare(`UPDATE spare_discount_requests SET status = ?, offered_discount_pct = ?, state_head_decision_by = ?,
      state_head_decided_at = ?, decision_note = ?, updated_at = ? WHERE id = ?`)
      .run(status, offer, req.user.id, now, note, now, request.id);
    const outcome = decision === 'approve' ? 'approved' : 'rejected';
    const eventId = addEvent(request.id, req.user.id, `state_head_${outcome}`, request.status, status, offer, note, now);
    notifyUsers([request.requested_by], eventId, request.id, request.lead_id,
      `Spare discount ${outcome}: ${request.id}`,
      `${req.user.name} ${outcome} the offer${offer == null ? '' : ` at ${offer}%`}. Share the decision with the customer.`);
    audit(req.user.id, `spare_discount_state_head_${outcome}`, 'spare_discount_request', request.id, { approved_discount_pct: offer, note });
    return { code: 200, body: loadRequest(request.id) };
  }).immediate();
  res.status(result.code).json(result.body);
});

router.post('/requests/:id/customer-response', (req, res) => {
  if (req.user.tier !== 'service_engineer') return res.status(403).json({ error: 'Only the requesting Service Engineer can record the customer response' });
  const body = req.body || {};
  const response = String(body.response || '');
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 1000) : '';
  if (!['accepted', 'asks_more', 'declined'].includes(response)) return res.status(400).json({ error: 'Response must be accepted, asks_more or declined' });
  const wantedPct = Number(body.requested_discount_pct);
  const result = db.transaction(() => {
    const request = db.prepare('SELECT * FROM spare_discount_requests WHERE id = ?').get(req.params.id);
    if (!request) return { code: 404, body: { error: 'Spare discount request not found' } };
    if (Number(request.requested_by) !== Number(req.user.id)) return { code: 403, body: { error: 'Only the original requester can update this customer response' } };
    if (!['engineer_offer', 'state_head_approved', 'super_admin_approved'].includes(request.status)) {
      return { code: 409, body: { error: 'This request is not waiting for a customer response' } };
    }
    const now = Date.now();
    const previous = request.status;
    let nextStatus; let newPct = request.requested_discount_pct; let eventType;
    if (response === 'accepted') {
      nextStatus = 'customer_accepted'; eventType = 'customer_accepted';
    } else if (response === 'declined') {
      if (request.status !== 'super_admin_approved') return { code: 400, body: { error: 'If the customer needs a lower price, request a further discount for approval instead of closing the request' } };
      nextStatus = 'customer_declined'; eventType = 'customer_declined';
    } else {
      if (!pct(wantedPct) || wantedPct <= Number(request.offered_discount_pct || 0)) {
        return { code: 400, body: { error: 'The new customer request must be above the current approved offer and at most 100%' } };
      }
      if (note.length < 5) return { code: 400, body: { error: 'Explain why the customer needs a further discount (at least 5 characters)' } };
      const policy = spareDiscounts.getPolicy();
      if (wantedPct > policy.super_admin_max_pct) return { code: 400, body: { error: `Requested discount exceeds the current Super Admin limit of ${policy.super_admin_max_pct}%` } };
      if (request.status === 'super_admin_approved') return { code: 409, body: { error: 'The Super Admin decision is final; no further escalation is available' } };
      newPct = round2(wantedPct);
      if (request.status === 'state_head_approved') {
        nextStatus = 'pending_super_admin'; eventType = 'super_admin_escalation_requested';
      } else if (newPct <= policy.engineer_max_pct) {
        nextStatus = 'engineer_offer'; eventType = 'engineer_offer_updated';
      } else {
        const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(request.lead_id);
        const heads = stateHeadsFor(lead);
        if (heads.length) {
          nextStatus = 'pending_state_head'; eventType = 'state_head_escalation_requested';
        } else {
          nextStatus = 'pending_super_admin'; eventType = 'super_admin_escalation_requested';
        }
      }
    }
    db.prepare(`UPDATE spare_discount_requests SET status = ?, requested_discount_pct = ?, offered_discount_pct = ?,
      customer_response = ?, customer_response_note = ?, escalation_reason = ?, updated_at = ? WHERE id = ?`)
      .run(nextStatus, newPct, response === 'accepted' ? request.offered_discount_pct : (response === 'asks_more' && nextStatus === 'engineer_offer' ? newPct : request.offered_discount_pct),
        response, note || null, response === 'asks_more' ? note : request.escalation_reason, now, request.id);
    const eventId = addEvent(request.id, req.user.id, eventType, previous, nextStatus,
      response === 'asks_more' ? newPct : request.offered_discount_pct, note, now);
    if (nextStatus === 'pending_state_head') {
      const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(request.lead_id);
      const heads = stateHeadsFor(lead);
      notifyUsers(heads.map((u) => u.id), eventId, request.id, request.lead_id,
        `Further spare discount requested: ${request.id}`,
        `${req.user.name} reports the customer needs ${newPct}% for ${lead.company || lead.name}.`);
    } else if (nextStatus === 'pending_super_admin') {
      notifyUsers(superAdminIds(), eventId, request.id, request.lead_id,
        `Spare discount escalated: ${request.id}`,
        `${req.user.name} reports the customer needs ${newPct}% for ${request.part_id}; the State Head offer was not accepted.`);
    }
    audit(req.user.id, `spare_discount_${eventType}`, 'spare_discount_request', request.id, {
      response, requested_discount_pct: newPct, status: nextStatus, note,
    });
    return { code: 200, body: loadRequest(request.id) };
  }).immediate();
  res.status(result.code).json(result.body);
});

router.post('/requests/:id/super-admin-decision', (req, res) => {
  if (!isSuperAdmin(req.user)) return res.status(403).json({ error: 'Only a Super Admin can give the final spare discount decision' });
  const body = req.body || {};
  const decision = String(body.decision || '');
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 1000) : '';
  if (!['approve', 'reject'].includes(decision)) return res.status(400).json({ error: 'Decision must be approve or reject' });
  if (note.length < 5) return res.status(400).json({ error: 'Add a decision note of at least 5 characters' });
  const approvedPct = Number(body.approved_discount_pct);
  const result = db.transaction(() => {
    const request = db.prepare('SELECT * FROM spare_discount_requests WHERE id = ?').get(req.params.id);
    if (!request) return { code: 404, body: { error: 'Spare discount request not found' } };
    if (request.status !== 'pending_super_admin') return { code: 409, body: { error: 'This request is not waiting for a Super Admin decision' } };
    const policy = spareDiscounts.getPolicy();
    let status; let offer = request.offered_discount_pct;
    if (decision === 'approve') {
      const floor = Number(request.offered_discount_pct) || 0;
      if (!pct(approvedPct) || approvedPct < floor || approvedPct > request.requested_discount_pct || approvedPct > policy.super_admin_max_pct) {
        return { code: 400, body: { error: `Approved discount must be between ${floor}% and ${Math.min(request.requested_discount_pct, policy.super_admin_max_pct)}%` } };
      }
      offer = round2(approvedPct); status = 'super_admin_approved';
    } else {
      status = 'super_admin_rejected';
    }
    const now = Date.now();
    db.prepare(`UPDATE spare_discount_requests SET status = ?, offered_discount_pct = ?, super_admin_decision_by = ?,
      super_admin_decided_at = ?, decision_note = ?, updated_at = ? WHERE id = ?`)
      .run(status, offer, req.user.id, now, note, now, request.id);
    const outcome = decision === 'approve' ? 'approved' : 'rejected';
    const eventId = addEvent(request.id, req.user.id, `super_admin_${outcome}`, request.status, status, offer, note, now);
    notifyUsers([request.requested_by], eventId, request.id, request.lead_id,
      `Super Admin ${outcome} spare discount: ${request.id}`,
      `${req.user.name} ${outcome} the customer’s request${offer == null ? '' : ` at ${offer}%`}.`);
    audit(req.user.id, `spare_discount_super_admin_${outcome}`, 'spare_discount_request', request.id, { approved_discount_pct: offer, note });
    return { code: 200, body: loadRequest(request.id) };
  }).immediate();
  res.status(result.code).json(result.body);
});

module.exports = router;
