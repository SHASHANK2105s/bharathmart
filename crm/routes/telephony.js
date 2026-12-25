// Technopac CRM — Internal Cloud Telephony Routes
// Provides provider-agnostic internal API contracts for CRM frontend, simulation engine, and provider webhooks

const express = require('express');
const db = require('../db');
const { requireAuth, requireTier } = require('../middleware/auth');
const telephonyService = require('../services/telephony');
const telephonyConfig = require('../config/telephony');
const { isLeadVisible, WORKFORCE_HUB_TIERS } = require('./leads');
const { complaintVisible, complaintMutable } = require('./service-complaints');

const router = express.Router();

function requireCallingPermission(req, res, next) {
  if (!require('../services/calling-policy').canPlaceCalls(req.user)) {
    return res.status(403).json({ success: false, code: 'CALLING_NOT_PERMITTED', error: `Only ${require('../services/calling-policy').CALLING_ROLE_LABEL} can control customer calls.` });
  }
  return next();
}

function requireCallOperationsPermission(req, res, next) {
  if (!require('../services/calling-policy').canPlaceCalls(req.user)) {
    return res.status(403).json({ success: false, code: 'CALLING_NOT_PERMITTED', error: 'This role can monitor calls but cannot change call records.' });
  }
  return next();
}

function requireCallHistoryPermission(req, res, next) {
  if (req.user.tier === 'state_head' && !require('../services/rbac-discount-engine').checkModulePermission(req.user, 'calls_whatsapp_followups', 'V')) {
    return res.status(403).json({ error: 'Call history is not enabled for this account' });
  }
  return next();
}

// A call record is visible to a user when any of the resources it hangs off is visible to
// them, reusing the same helpers the rest of the CRM uses rather than inventing a fourth
// variant of "may this user act on something in `state`":
//   - their own call (salesperson_id), which is the common case for a rep;
//   - a call attached to a lead they can see (isLeadVisible);
//   - a call attached to a service complaint they can see (complaintVisible);
//   - management tiers, who need the cross-department oversight view.
// A call with none of those anchors is visible to management only.
function callVisible(call, user) {
  if (!call) return false;
  if (user.tier === 'state_head') {
    if (call.lead_id) {
      const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(call.lead_id);
      return Boolean(lead && isLeadVisible(lead, user));
    }
    if (call.service_complaint_id) {
      const complaint = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(call.service_complaint_id);
      return Boolean(complaint && complaintVisible(complaint, user));
    }
    const owner = db.prepare('SELECT state FROM users WHERE id = ?').get(call.salesperson_id);
    return Boolean(owner && user.state && String(owner.state).trim().toLowerCase() === String(user.state).trim().toLowerCase());
  }
  if (call.salesperson_id && call.salesperson_id === user.id) return true;
  if (call.lead_id) {
    const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(call.lead_id);
    if (lead && isLeadVisible(lead, user)) return true;
  }
  if (call.service_complaint_id) {
    const complaint = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(call.service_complaint_id);
    if (complaint && complaintVisible(complaint, user)) return true;
  }
  return user.role === 'admin' || WORKFORCE_HUB_TIERS.includes(user.tier);
}

// -------------------------------------------------------------
// POST /api/telephony/click-to-call
// Initiates a call bridging staff mobile to customer (Sales or Service)
// -------------------------------------------------------------
router.post('/click-to-call', requireAuth, require('../middleware/sales-engineer-presence').requireSalesEngineerCheckedIn, async (req, res) => {
  const { lead_id, customer_id, recipient_number, department } = req.body || {};

  // Only the calling roles place customer calls (services/calling-policy.js); other roles oversee call history only.
  if (!require('../services/calling-policy').canPlaceCalls(req.user)) {
    return res.status(403).json({
      success: false,
      code: 'CALLING_NOT_PERMITTED',
      error: `Customer calls are placed by ${require('../services/calling-policy').CALLING_ROLE_LABEL}. Your role can view call history and reports.`,
    });
  }

  if (!recipient_number) {
    return res.status(400).json({
      success: false,
      code: 'MISSING_RECIPIENT_NUMBER',
      error: 'Recipient phone number is required to place a call.',
    });
  }

  // 13 Dec 2026 (SE corrections D4): dialling the number directly (without the enquiry) is refused too while that number is
  // with Inside Sales to verify.
  if (!lead_id) {
    const digits = String(recipient_number).replace(/\D/g, '').slice(-10);
    const flagged = digits.length >= 7 && db.prepare("SELECT id, phone FROM leads WHERE disposition = 'wrong_number'").all().find((l) => String(l.phone || '').replace(/\D/g, '').slice(-10) === digits);
    if (flagged) return res.status(409).json({ success: false, code: 'NUMBER_TO_VERIFY', error: `This number is marked wrong on enquiry ${flagged.id} and is with Inside Sales to verify.` });
  }

  // Security: If calling against a lead, enforce RBAC visibility
  if (lead_id) {
    const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(lead_id);
    if (!lead) {
      return res.status(404).json({ success: false, code: 'LEAD_NOT_FOUND', error: 'Lead not found' });
    }
    if (!isLeadVisible(lead, req.user)) {
      return res.status(403).json({
        success: false,
        code: 'ACCESS_DENIED',
        error: 'You do not have permission to place calls on this lead.',
      });
    }
    // Final completion (11 Dec 2026, decision 3.2): a number marked wrong is with Inside Sales to verify; no repeat calls.
    if (lead.disposition === 'wrong_number') {
      return res.status(409).json({ success: false, code: 'NUMBER_TO_VERIFY', error: 'This number is marked wrong and is with Inside Sales to verify. Calling resumes when they confirm or correct it.' });
    }
  }

  try {
    const result = await telephonyService.initiateClickToCall({
      leadId: lead_id || null,
      customerId: customer_id || null,
      recipientNumber: recipient_number,
      salespersonId: req.user.id,
      department: department || 'sales',
    });

    if (!result.success) {
      const status = result.code === 'TELEPHONY_NOT_CONFIGURED' ? 503 : 422;
      return res.status(status).json({
        success: false,
        code: result.code,
        message: result.message,
      });
    }

    return res.status(201).json({
      success: true,
      call_id: result.callId,
      provider_call_id: result.providerCallId,
      status: result.status,
      department: result.department,
      mode: result.mode,
      message: result.message,
    });
  } catch (err) {
    console.error('[Telephony API Error]', err);
    return res.status(500).json({
      success: false,
      code: 'INTERNAL_ERROR',
      error: 'Failed to initiate telephony request.',
    });
  }
});

// -------------------------------------------------------------
// POST /api/telephony/simulate-inbound
// Testing endpoint to simulate an inbound customer call to Sales or Service
//
// This fabricates a call that then flows through the real inbound routing path, creating a
// lead and queueing follow-up work, so it is a data-writing test/demo tool, not something a
// working rep should be able to trigger. It previously accepted any authenticated user.
// Restricted to management tiers; the UI's simulation control is inside the telephony panel.
// -------------------------------------------------------------
router.post('/simulate-inbound', requireAuth, requireTier(...WORKFORCE_HUB_TIERS), async (req, res) => {
  const { caller_number, dialed_number, department, simulate_outcome, duration_seconds } = req.body || {};

  if (!caller_number) {
    return res.status(400).json({
      success: false,
      error: 'caller_number is required for simulated inbound call.',
    });
  }

  try {
    const result = await telephonyService.routeInboundCall({
      callerNumber: caller_number,
      dialedNumber: dialed_number,
      department: department,
      simulateOutcome: simulate_outcome || 'completed',
      durationSeconds: duration_seconds !== undefined ? Number(duration_seconds) : 45,
    });

    return res.status(201).json(result);
  } catch (err) {
    console.error('[Telephony Simulate Inbound Error]', err);
    return res.status(500).json({
      success: false,
      error: 'Failed to route simulated inbound call.',
    });
  }
});

// -------------------------------------------------------------
// POST /api/telephony/calls/:id/link-complaint
// Connects an existing call record to a Service Complaint ticket
// -------------------------------------------------------------
// This is a write that joins two records together, so it previously let any authenticated
// user link ANY call to ANY complaint. Both sides are now checked: the caller must be able
// to see the call (callVisible) and must be allowed to mutate the complaint
// (complaintMutable — assigned engineer, in-scope support, or in-scope management).
router.post('/calls/:id/link-complaint', requireAuth, requireCallOperationsPermission, (req, res) => {
  const { service_complaint_id } = req.body || {};
  if (!service_complaint_id) {
    return res.status(400).json({ success: false, error: 'service_complaint_id is required' });
  }

  const call = telephonyService.getCallById(req.params.id);
  if (!call) {
    return res.status(404).json({ success: false, error: 'Call record not found' });
  }
  if (!callVisible(call, req.user)) {
    return res.status(403).json({ success: false, error: 'Access denied to this call record' });
  }

  const complaint = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(service_complaint_id);
  if (!complaint) {
    return res.status(404).json({ success: false, error: 'Service complaint not found' });
  }
  if (!complaintVisible(complaint, req.user)) {
    return res.status(403).json({ success: false, error: 'Access denied to this service complaint' });
  }
  if (!complaintMutable(complaint, req.user)) {
    return res.status(403).json({ success: false, error: 'You are not permitted to modify this service complaint' });
  }

  const linked = telephonyService.linkServiceComplaint(req.params.id, service_complaint_id);
  if (!linked) {
    return res.status(500).json({ success: false, error: 'Failed to link complaint to call' });
  }

  res.json({ success: true, call_id: req.params.id, service_complaint_id });
});

// -------------------------------------------------------------
// GET /api/telephony/calls/recent
// Fetches recent calls across departments with staff and lead context
//
// Every row carries customer phone numbers (caller/recipient/business), the customer
// company name, free-text notes and a recording URL for the audio of the conversation.
// It previously ran with no filter at all, so any authenticated user — including an
// individual contributor — could read the whole company's call history and recordings.
//
// This backs "Recent Phone Call Activity" in the call-logging modal, which a rep opens to
// log THEIR OWN call, so an individual contributor legitimately needs their own history.
// Rather than a blanket tier gate (which would strip every rep of the feature they are
// actually using), management tiers keep the cross-department oversight view and
// individual contributors are scoped to their own calls. See getRecentCalls' salespersonId.
// -------------------------------------------------------------
router.get('/calls/recent', requireAuth, requireCallHistoryPermission, (req, res) => {
  const limit = Math.min(parseInt(req.query.limit, 10) || 25, 100);
  if (req.user.tier === 'state_head') {
    const state = String(req.user.state || '').trim();
    if (!state) return res.status(403).json({ error: 'No state is assigned to this account' });
    const calls = db.prepare(`
      SELECT c.*, u.name AS staff_name, u.tier AS staff_tier,
        l.name AS lead_name, l.company AS lead_company, sc.complaint AS complaint_desc
      FROM telephony_calls c
      LEFT JOIN users u ON u.id = c.salesperson_id
      LEFT JOIN leads l ON l.id = c.lead_id
      LEFT JOIN service_complaints sc ON sc.id = c.service_complaint_id
      WHERE lower(trim(COALESCE(NULLIF(l.state, ''), NULLIF(sc.state, ''), u.state, ''))) = lower(trim(?))
      ORDER BY c.created_at DESC LIMIT ?
    `).all(state, limit);
    return res.json({ success: true, calls, scope: 'state' });
  }
  const seesCompanyWideCalls = req.user.role === 'admin' || WORKFORCE_HUB_TIERS.includes(req.user.tier);
  const calls = seesCompanyWideCalls
    ? telephonyService.getRecentCalls(limit)
    : telephonyService.getRecentCalls(limit, req.user.id);
  res.json({ success: true, calls, scope: seesCompanyWideCalls ? 'company' : 'own' });
});

// -------------------------------------------------------------
// GET /api/telephony/calls/:id
// Fetches a single call record and recording state
//
// getCallById selects c.*, which includes the customer phone numbers, notes and
// recording_url. It previously had no ownership check, so any authenticated user could
// read any call in the system just by id. Scoped with callVisible (own call / visible
// lead / visible complaint / management).
// -------------------------------------------------------------
router.get('/calls/:id', requireAuth, requireCallHistoryPermission, (req, res) => {
  const call = telephonyService.getCallById(req.params.id);
  if (!call) {
    return res.status(404).json({ success: false, error: 'Call record not found' });
  }
  if (!callVisible(call, req.user)) {
    return res.status(403).json({ success: false, error: 'Access denied to this call record' });
  }

  res.json({ success: true, call });
});

// -------------------------------------------------------------
// GET /api/telephony/active-call
// Returns live ringing or connected call for the current user
// -------------------------------------------------------------
router.get('/active-call', requireAuth, (req, res) => {
  const row = db.prepare(`
    SELECT * FROM telephony_calls
    WHERE salesperson_id = ? AND status IN ('ringing', 'in-progress', 'connected')
    ORDER BY created_at DESC LIMIT 1
  `).get(req.user.id);

  if (!row) {
    return res.json({ active: false });
  }

  let lead = null;
  if (row.lead_id) {
    lead = db.prepare('SELECT id, name, phone, email, company, product, state, city, status, owner_id FROM leads WHERE id = ?').get(row.lead_id);
  } else if (row.caller_number) {
    const digits = String(row.caller_number).replace(/\D/g, '');
    if (digits.length >= 7) {
      lead = db.prepare("SELECT id, name, phone, email, company, product, state, city, status, owner_id FROM leads WHERE phone LIKE ? OR phone = ? ORDER BY created_at DESC LIMIT 1")
        .get(`%${digits.slice(-10)}%`, row.caller_number);
    }
  }

  res.json({
    active: true,
    call: row,
    lead: lead || null,
  });
});

// -------------------------------------------------------------
// POST /api/telephony/calls/:id/answer
// Agent answers the ringing call
// -------------------------------------------------------------
router.post('/calls/:id/answer', requireAuth, requireCallingPermission, (req, res) => {
  const call = db.prepare('SELECT * FROM telephony_calls WHERE id = ?').get(req.params.id);
  if (!call) return res.status(404).json({ error: 'Call not found' });
  if (req.user.role !== 'admin' && call.salesperson_id !== req.user.id) {
    return res.status(403).json({ error: 'Not authorized to answer this call' });
  }

  const now = Date.now();
  db.prepare("UPDATE telephony_calls SET status = 'in-progress', answered_at = ?, updated_at = ? WHERE id = ?")
    .run(now, now, call.id);

  const updated = db.prepare('SELECT * FROM telephony_calls WHERE id = ?').get(call.id);
  res.json({ success: true, call: updated });
});

// -------------------------------------------------------------
// POST /api/telephony/calls/:id/decline
// Agent declines or dismisses the call
// -------------------------------------------------------------
router.post('/calls/:id/decline', requireAuth, requireCallingPermission, (req, res) => {
  const call = db.prepare('SELECT * FROM telephony_calls WHERE id = ?').get(req.params.id);
  if (!call) return res.status(404).json({ error: 'Call not found' });
  if (req.user.role !== 'admin' && call.salesperson_id !== req.user.id) {
    return res.status(403).json({ error: 'Not authorized to decline this call' });
  }

  const now = Date.now();
  db.prepare("UPDATE telephony_calls SET status = 'declined', ended_at = ?, updated_at = ? WHERE id = ?")
    .run(now, now, call.id);

  res.json({ success: true });
});

// -------------------------------------------------------------
// POST /api/telephony/calls/:id/wrapup
// Post-call wrap-up: saves disposition, notes, updates lead and creates callback task
// -------------------------------------------------------------
router.post('/calls/:id/wrapup', requireAuth, requireCallingPermission, (req, res) => {
  const call = db.prepare('SELECT * FROM telephony_calls WHERE id = ?').get(req.params.id);
  if (!call) return res.status(404).json({ error: 'Call not found' });
  if (!callVisible(call, req.user)) return res.status(403).json({ error: 'Access denied: not authorized to manage this call' });

  const { disposition, notes, callback_at, lead_id } = req.body || {};
  const targetLeadId = lead_id || call.lead_id;
  const now = Date.now();
  const dur = call.answered_at ? Math.max(1, Math.floor((now - call.answered_at) / 1000)) : (call.duration_seconds || 0);

  db.prepare("UPDATE telephony_calls SET status = 'completed', duration_seconds = ?, notes = COALESCE(?, notes), updated_at = ? WHERE id = ?")
    .run(dur, notes || null, now, call.id);

  if (targetLeadId) {
    const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(targetLeadId);
    if (!lead) return res.status(404).json({ error: 'Lead not found' });
    if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This lead is outside your access scope' });

    const cbTime = callback_at ? (typeof callback_at === 'string' ? new Date(callback_at).getTime() : Number(callback_at)) : null;
      db.prepare(`
        UPDATE leads
        SET disposition = COALESCE(?, disposition),
            disposition_updated_at = ?,
            callback_at = COALESCE(?, callback_at),
            notes = CASE WHEN ? IS NOT NULL THEN (COALESCE(notes, '') || '\n[Call] ' || ?) ELSE notes END
        WHERE id = ?
      `).run(disposition || null, now, cbTime, notes || null, notes || null, lead.id);

      if (cbTime && cbTime > now) {
        const { upsertFollowUpTask } = require('./leads');
        try {
          upsertFollowUpTask(lead.id, req.user.id, cbTime, `Follow-up call (${disposition || 'Callback'})`);
        } catch (_) {}
      }
  }

  res.json({ success: true, duration_seconds: dur });
});

// -------------------------------------------------------------
// GET /api/telephony/calls/lead/:leadId
// Fetches all telephony calls associated with a lead
// -------------------------------------------------------------
router.get('/calls/lead/:leadId', requireAuth, requireCallHistoryPermission, (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.leadId);
  if (!lead) {
    return res.status(404).json({ success: false, error: 'Lead not found' });
  }
  if (!isLeadVisible(lead, req.user)) {
    return res.status(403).json({ success: false, error: 'Access denied to this lead history' });
  }

  const calls = telephonyService.getCallsByLeadId(req.params.leadId);
  res.json({ success: true, calls });
});

// -------------------------------------------------------------
// POST /api/telephony/webhook
// Provider webhook receiver for CDR status updates and call recordings
// -------------------------------------------------------------
// Exotel and most Indian providers post status callbacks as an HTML form (application/x-www-form-urlencoded), which the
// app-wide JSON parser does not read; parse forms here so their CallSid / Status arrive (30 Oct 2026).
router.post('/webhook', express.urlencoded({ extended: false, limit: '100kb' }), async (req, res) => {
  // 1. Signature / Secret verification if configured
  if (telephonyConfig.webhookSecret) {
    const providedSecret = req.headers['x-telephony-secret'] || req.query.token;
    if (!require('../services/secret-compare').safeEqual(providedSecret, telephonyConfig.webhookSecret)) { // 23 Dec 2026 (DEF-IS-18): constant time
      return res.status(401).json({ error: 'Invalid webhook secret' });
    }
  } else if (process.env.NODE_ENV === 'production') {
    // 20 Dec 2026: without a secret anybody could write call records, so a live site refuses like /route below.
    return res.status(503).json({ error: 'Set TELEPHONY_WEBHOOK_SECRET before connecting the phone provider' });
  }

  const body = req.body || {};
  // Extract normalized fields regardless of provider naming conventions
  const providerCallId = body.CallSid || body.call_id || body.CallSidLeg1 || body.provider_call_id;
  const status = (body.Status || body.status || body.CallStatus || '').toLowerCase();
  const durationSeconds = body.RecordingDuration || body.Duration || body.duration || 0;
  const recordingUrl = body.RecordingUrl || body.recording_url || null;
  const callerNumber = body.From || body.caller || null;
  const recipientNumber = body.To || body.recipient || null;
  const department = body.Department || body.department || null;
  const serviceComplaintId = body.ServiceComplaintId || body.service_complaint_id || null;

  if (!providerCallId) {
    return res.status(400).json({ error: 'Missing provider_call_id in webhook payload' });
  }

  try {
    const result = await telephonyService.processWebhookEvent({
      providerCallId,
      status: status || 'completed',
      durationSeconds: Number(durationSeconds) || 0,
      recordingUrl,
      rawPayload: body,
      callerNumber,
      recipientNumber,
      department,
      serviceComplaintId,
    });

    // 23 Dec 2026 (Inside Sales Batch D): an authenticated provider call event is the evidence for the telephony status.
    if (telephonyConfig.webhookSecret) { try { require('../services/integration-health').record('telephony', true, 'call event received from the provider'); } catch (_) { /* optional */ } }
    return res.json({ success: true, action: result.action, call_id: result.callId, status: result.status });
  } catch (err) {
    if (telephonyConfig.webhookSecret) { try { require('../services/integration-health').record('telephony', false, `call event not processed: ${err.message}`); } catch (_) { /* optional */ } }
    console.error('[Telephony Webhook Error]', err);
    return res.status(500).json({ error: 'Failed to process webhook event' });
  }
});

// -------------------------------------------------------------
// GET|POST /api/telephony/route  (8 Nov 2026, services/telephony/call-routing.js)
// Live inbound routing for the provider's call flow (sticky agent + automatic call distribution). The provider asks
// whom to ring for an incoming call (CallSid, CallFrom / From, CallTo / To); the CRM answers with the numbers to try in
// order, comma-separated (text/plain), or JSON with ?format=json. The call is registered as ringing for the first
// person so their screen shows the caller. Protected by the same secret as the webhook (?token= or X-Telephony-Secret).
// -------------------------------------------------------------
router.all('/route', express.urlencoded({ extended: false, limit: '20kb' }), (req, res) => {
  if (telephonyConfig.webhookSecret) {
    const provided = req.headers['x-telephony-secret'] || req.query.token;
    if (!require('../services/secret-compare').safeEqual(provided, telephonyConfig.webhookSecret)) return res.status(401).json({ error: 'Invalid webhook secret' }); // 23 Dec 2026 (DEF-IS-18)
  } else if (process.env.NODE_ENV === 'production') {
    return res.status(503).json({ error: 'Set TELEPHONY_WEBHOOK_SECRET before connecting live routing' });
  }
  const p = { ...(req.query || {}), ...(req.body || {}) };
  const callerNumber = p.CallFrom || p.From || p.caller || '';
  const dialedNumber = p.CallTo || p.To || p.DialWhomNumber || p.dialed || '';
  const providerCallId = p.CallSid || p.call_id || null;
  const routing = require('../services/telephony/call-routing');
  const ranked = routing.rankInboundAgents({ callerNumber, dialedNumber, department: p.Department || p.department, limit: Math.min(Math.max(Number(p.limit) || 3, 1), 5) });
  routing.markTurn(ranked);
  let callId = null;
  try { callId = routing.registerRinging({ providerCallId, callerNumber, dialedNumber, ranked }); } catch (e) { console.error('[Telephony route register]', e.message); }
  const numbers = [...ranked.agents.map((a) => a.number), ...(ranked.fallback ? [ranked.fallback.number] : [])];
  if (String(p.format || '').toLowerCase() === 'json') {
    return res.json({ call_id: callId, department: ranked.department, lead_id: ranked.lead ? ranked.lead.id : null,
      destination: { numbers }, agents: ranked.agents.map(({ id, name, reason }) => ({ id, name, reason })), fallback: ranked.fallback ? { id: ranked.fallback.id, name: ranked.fallback.name } : null });
  }
  res.type('text/plain').send(numbers.join(','));
});

// -------------------------------------------------------------
// GET /api/telephony/analytics?from=YYYY-MM-DD&to=YYYY-MM-DD  (8 Nov 2026)
// Call report: per person (calls in / out, answered, missed, answer rate, talk time, average call), calls by hour, and
// missed incoming calls not yet called back. Same scope as the call history: own calls, the state for a State Head,
// the company for management.
// -------------------------------------------------------------
router.get('/analytics', requireAuth, requireCallHistoryPermission, (req, res) => {
  const ist = (ms) => new Date(ms + 5.5 * 3600000).toISOString().slice(0, 10);
  const today = ist(Date.now());
  const from = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.from || '')) ? req.query.from : ist(Date.now() - 29 * 86400000);
  const to = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.to || '')) ? req.query.to : today;
  if (from > to) return res.status(400).json({ error: 'The start date is after the end date.' });
  const start = Date.parse(`${from}T00:00:00+05:30`); const end = Date.parse(`${to}T23:59:59.999+05:30`);
  let scope = 'own'; const params = [start, end]; let where = 'c.created_at BETWEEN ? AND ?';
  if (req.user.tier === 'state_head') {
    scope = 'state'; where += " AND lower(trim(COALESCE(NULLIF(l.state, ''), u.state, ''))) = lower(trim(?))"; params.push(String(req.user.state || ''));
  } else if (req.user.role === 'admin' || WORKFORCE_HUB_TIERS.includes(req.user.tier)) scope = 'company';
  else { where += ' AND c.salesperson_id = ?'; params.push(req.user.id); }
  const rows = db.prepare(`SELECT c.id, c.direction, c.status, c.duration_seconds, c.created_at, c.salesperson_id, c.caller_number, c.lead_id,
      u.name AS staff_name, l.name AS lead_name, l.company AS lead_company
    FROM telephony_calls c LEFT JOIN users u ON u.id = c.salesperson_id LEFT JOIN leads l ON l.id = c.lead_id WHERE ${where}`).all(...params);
  const ANSWERED = new Set(['completed', 'answered']);
  const MISSED = require('../services/telephony/missed-calls').MISSED;
  const people = new Map(); const byHour = Array.from({ length: 24 }, (_, h) => ({ hour: h, calls: 0, missed: 0 }));
  const tot = { calls: 0, inbound: 0, outbound: 0, answered: 0, missed: 0, talk_seconds: 0 };
  for (const r of rows) {
    const p = people.get(r.salesperson_id) || { user_id: r.salesperson_id, name: r.staff_name || 'Unassigned', calls: 0, inbound: 0, outbound: 0, answered: 0, missed: 0, talk_seconds: 0 };
    const answered = ANSWERED.has(String(r.status).toLowerCase()); const missed = MISSED.has(String(r.status).toLowerCase());
    for (const o of [p, tot]) { o.calls++; o[r.direction === 'inbound' ? 'inbound' : 'outbound']++; if (answered) { o.answered++; o.talk_seconds += Number(r.duration_seconds) || 0; } if (missed) o.missed++; }
    people.set(r.salesperson_id, p);
    const h = new Date(r.created_at + 5.5 * 3600000).getUTCHours(); byHour[h].calls++; if (missed) byHour[h].missed++;
  }
  const finish = (o) => ({ ...o, answer_rate_pct: o.calls ? Math.round((o.answered / o.calls) * 100) : 0, avg_call_seconds: o.answered ? Math.round(o.talk_seconds / o.answered) : 0 });
  // Missed incoming calls with no later answered call to or from that number.
  const notCalledBack = rows.filter((r) => r.direction === 'inbound' && MISSED.has(String(r.status).toLowerCase())).filter((r) => {
    const d = String(r.caller_number || '').replace(/\D/g, '').slice(-10);
    if (d.length < 10) return true;
    return !db.prepare("SELECT 1 FROM telephony_calls WHERE created_at > ? AND status IN ('completed','answered') AND (caller_number LIKE ? OR recipient_number LIKE ?) LIMIT 1").get(r.created_at, `%${d}`, `%${d}`);
  }).sort((a, b) => b.created_at - a.created_at).slice(0, 50)
    .map((r) => ({ call_id: r.id, at: r.created_at, number: r.caller_number, lead_id: r.lead_id, customer: r.lead_company || r.lead_name || null, staff: r.staff_name || null }));
  res.json({ from, to, scope, totals: finish(tot), by_person: [...people.values()].map(finish).sort((a, b) => b.calls - a.calls), by_hour: byHour, missed_not_called_back: notCalledBack });
});

// -------------------------------------------------------------
// GET /api/telephony/status
// Returns the current telephony engine readiness status
// -------------------------------------------------------------
router.get('/status', requireAuth, (req, res) => {
  res.json({
    enabled: telephonyConfig.isEnabled,
    configured: telephonyConfig.isConfigured(),
    mode: telephonyConfig.mode,
    provider: telephonyConfig.provider,
    sales_number: telephonyConfig.salesNumber,
    service_number: telephonyConfig.serviceNumber,
    fallback_agent_id: telephonyConfig.fallbackAgentId,
    recordings_enabled: telephonyConfig.recordings.enabled,
  });
});

module.exports = router;
