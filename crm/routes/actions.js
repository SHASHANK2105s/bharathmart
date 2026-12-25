const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const db = require('../db');
const customerRequirement = require('../services/customer-requirement');
const { audit } = require('./audit-log');
const { requireAuth } = require('../middleware/auth');
const { isLeadVisible, upsertFollowUpTask } = require('./leads');
const { requireControlCentreContext } = require('../services/rbac-discount-engine');
const { recordLeadActivity } = require('../services/lead-activity');
const { notifyFollowup } = require('./notifications');
const { RESPONSES, OBJECTION_CATEGORIES, RESPONSE_STATUSES } = require('../services/customer-response');

const router = express.Router({ mergeParams: true });
router.use(requireAuth);
router.use((req, res, next) => require('../services/inside-sales-policy').blockInsideSalesSalesActivity(req, res, next));
router.use(requireControlCentreContext({ calls_whatsapp_followups: 'sales.followups' }));
const { requireModulePermission } = require('../services/rbac-discount-engine');

const uploadPaths = require('../config/uploads');
const UPLOAD_ROOT = uploadPaths.uploadPath('lead-actions');
const ACTION_TYPES = ['call', 'whatsapp', 'email', 'meeting', 'online_meeting', 'visit', 'other', 'note'];

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const dir = path.join(UPLOAD_ROOT, req.params.leadId);
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (req, file, cb) => {
      cb(null, `${Date.now()}-${file.originalname.replace(/[^a-zA-Z0-9.\-_]/g, '_')}`);
    },
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
});

function withUserName(action) {
  const user = db.prepare('SELECT name FROM users WHERE id = ?').get(action.user_id);
  return { ...action, user_name: user ? user.name : null };
}

// GET /api/leads/:leadId/actions — the action timeline for a lead, newest first
router.get('/', (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.leadId);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This lead is outside your access scope' });
  const rows = db.prepare(`SELECT a.*, u.name AS response_assignee_name FROM lead_actions a
    LEFT JOIN users u ON u.id = a.response_assignee_id WHERE a.lead_id = ?
    ORDER BY COALESCE(a.communication_at, a.created_at) DESC, a.id DESC`).all(req.params.leadId);
  res.json(rows.map(withUserName));
});

function responseTaskType(response) {
  const definition = RESPONSES[response];
  return definition && definition.task;
}

const { getTodayKolkataISO } = require('../services/hrms-geo');

// POST /api/leads/:leadId/actions — log a customer interaction or note, optionally with a photo and next_followup_at
router.post('/', requireModulePermission('calls_whatsapp_followups', 'C'), upload.single('photo'), (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.leadId);
  if (!lead) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(404).json({ error: 'Lead not found' });
  }
  if (!isLeadVisible(lead, req.user)) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(403).json({ error: 'This lead is outside your access scope' });
  }

  if (req.user.tier === 'sales_engineer' && req.body && req.body.type === 'visit' && !customerRequirement.hasCustomerRequirement(lead.id)) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(409).json({ error: 'Record the customer’s technical requirement before logging a field visit.' });
  }

  const { type, notes, note, gps_lat, gps_lng, lat, lng, next_followup_at, visit_id, visit_status, purpose } = req.body;
  if (!ACTION_TYPES.includes(type)) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(400).json({ error: 'type must be one of: ' + ACTION_TYPES.join(', ') });
  }

  const resolvedLat = gps_lat != null && gps_lat !== '' ? parseFloat(gps_lat) : (lat != null && lat !== '' ? parseFloat(lat) : null);
  const resolvedLng = gps_lng != null && gps_lng !== '' ? parseFloat(gps_lng) : (lng != null && lng !== '' ? parseFloat(lng) : null);
  const cleanText = (v, max) => String(v == null ? '' : v).replace(/[<>]/g, '').trim().slice(0, max);
  const resolvedNotes = cleanText(notes || note, 1500);
  if (type !== 'note' && resolvedNotes.length < 3) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(400).json({ error: 'Write a short summary of what the customer said or what you discussed (at least 3 characters).' });
  }
  const direction = req.body.direction == null || req.body.direction === '' ? null : String(req.body.direction).toLowerCase();
  if (direction && !['incoming', 'outgoing'].includes(direction)) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(400).json({ error: 'Direction must be incoming or outgoing.' });
  }
  // 18 Dec 2026 (D4): no outgoing call or WhatsApp to a number Inside Sales is verifying; the customer's own message or
  // call (incoming) and e-mail can still be recorded.
  if (lead.disposition === 'wrong_number' && ['call', 'whatsapp'].includes(type) && direction !== 'incoming') {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(409).json({ error: 'This number is marked wrong and is with Inside Sales to verify. Calls and WhatsApp start again when they confirm or correct it. If the customer contacted you, choose Incoming.', code: 'NUMBER_TO_VERIFY' });
  }
  const occurredInput = req.body.communication_at || req.body.occurred_at;
  const communicationAt = occurredInput ? new Date(occurredInput).getTime() : Date.now();
  if (!Number.isFinite(communicationAt)) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(400).json({ error: 'Enter a valid date and time for the interaction.' });
  }
  const followupAt = next_followup_at ? new Date(next_followup_at).getTime() : null;
  if (next_followup_at && !Number.isFinite(followupAt)) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(400).json({ error: 'Enter a valid next follow-up date and time.' });
  }
  if (next_followup_at && followupAt <= Date.now()) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(400).json({ error: 'Choose a future date and time for the next follow-up.' });
  }
  const customerResponse = String(req.body.customer_response || '').trim();
  if (customerResponse && !Object.prototype.hasOwnProperty.call(RESPONSES, customerResponse)) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(400).json({ error: 'Choose a valid customer response.' });
  }
  const responseRemarks = cleanText(req.body.response_remarks, 1000);
  const responseNextAction = cleanText(req.body.response_next_action, 300) || (RESPONSES[customerResponse] && RESPONSES[customerResponse].action) || '';
  const objectionCategory = String(req.body.objection_category || (RESPONSES[customerResponse] && RESPONSES[customerResponse].objection) || '').trim();
  if (objectionCategory && !OBJECTION_CATEGORIES.includes(objectionCategory)) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(400).json({ error: 'Choose a valid objection category.' });
  }
  if (customerResponse === 'other' && responseRemarks.length < 3) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(400).json({ error: 'Add a short remark for the Other response.' });
  }
  if (customerResponse === 'not_interested' && responseRemarks.length < 3) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(400).json({ error: 'Record why the customer is not interested before closing the enquiry.' });
  }
  const responseDefinition = RESPONSES[customerResponse];
  if (responseDefinition && responseDefinition.requiredDate && !next_followup_at) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(400).json({ error: `Choose a follow-up date and time for “${responseDefinition.label}”.` });
  }
  if (customerResponse === 'technical_clarification' && responseRemarks.length < 3 && cleanText(req.body.customer_questions, 1000).length < 3) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(400).json({ error: 'Write the technical question before assigning it for clarification.' });
  }
  if (objectionCategory && cleanText(req.body.objections || responseRemarks || req.body.customer_questions, 1000).length < 3) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(400).json({ error: 'Describe the customer objection or concern.' });
  }
  let interactionData = null;
  if (req.body.interaction_data) {
    try { interactionData = JSON.stringify(typeof req.body.interaction_data === 'string' ? JSON.parse(req.body.interaction_data) : req.body.interaction_data); }
    catch (_) { if (req.file) fs.unlink(req.file.path, () => {}); return res.status(400).json({ error: 'Interaction details are invalid.' }); }
    if (interactionData.length > 12000) { if (req.file) fs.unlink(req.file.path, () => {}); return res.status(400).json({ error: 'Interaction details are too long.' }); }
  }
  const attachmentName = req.file ? cleanText(req.file.originalname, 200) : '';
  const responseStatus = !customerResponse || customerResponse === 'not_interested'
    ? (customerResponse ? 'resolved' : 'recorded')
    : (customerResponse === 'interested' && !followupAt ? 'recorded' : 'awaiting_action');

  const row = {
    lead_id: req.params.leadId,
    user_id: req.user.id,
    type,
    notes: resolvedNotes,
    direction,
    contact_name: cleanText(req.body.contact_name, 100) || null,
    communication_at: communicationAt,
    purpose: cleanText(purpose, 300) || null,
    customer_requirements: cleanText(req.body.customer_requirements, 1000) || null,
    customer_questions: cleanText(req.body.customer_questions, 1000) || null,
    objections: cleanText(req.body.objections, 1000) || null,
    agreed_next_steps: cleanText(req.body.agreed_next_steps, 1000) || null,
    attachment_name: attachmentName || null,
    interaction_data: interactionData,
    customer_response: customerResponse || null,
    response_remarks: responseRemarks || null,
    response_status: responseStatus,
    response_status_note: responseNextAction || null,
    response_assignee_id: customerResponse ? (lead.owner_id || req.user.id) : null,
    response_updated_at: customerResponse ? Date.now() : null,
    response_updated_by: customerResponse ? req.user.id : null,
    objection_category: objectionCategory || null,
    objection_status: objectionCategory ? 'open' : null,
    objection_resolution: null,
    photo_path: req.file ? req.file.filename : null,
    gps_lat: resolvedLat,
    gps_lng: resolvedLng,
    next_followup_at: followupAt ? new Date(followupAt).toISOString() : null,
    created_at: Date.now(),
  };
  const info = db.prepare(`INSERT INTO lead_actions
     (lead_id, user_id, type, notes, direction, contact_name, communication_at, purpose, customer_requirements, customer_questions,
      objections, agreed_next_steps, attachment_name, interaction_data, customer_response, response_remarks, response_status,
      response_status_note, response_assignee_id, response_updated_at, response_updated_by, objection_category, objection_status,
      objection_resolution, photo_path, gps_lat, gps_lng, next_followup_at, created_at)
     VALUES (@lead_id,@user_id,@type,@notes,@direction,@contact_name,@communication_at,@purpose,@customer_requirements,@customer_questions,
      @objections,@agreed_next_steps,@attachment_name,@interaction_data,@customer_response,@response_remarks,@response_status,
      @response_status_note,@response_assignee_id,@response_updated_at,@response_updated_by,@objection_category,@objection_status,
      @objection_resolution,@photo_path,@gps_lat,@gps_lng,@next_followup_at,@created_at)`).run(row);
  const actionId = Number(info.lastInsertRowid);
  // Recording a reaction in the interaction timeline must not bypass the established
  // call-disposition path, which applies the no-connect retry/rotation and loss rules.
  if (['call', 'whatsapp', 'email', 'meeting', 'online_meeting', 'other', 'visit'].includes(row.type)) {
    try {
      db.prepare('UPDATE leads SET first_contacted_at = COALESCE(first_contacted_at, ?) WHERE id = ?').run(row.created_at, row.lead_id);
    } catch (_) {}
    // A meeting/visit, or a recorded customer reaction, is a valid first contact; an unanswered call or a message sent is not.
    if (['meeting', 'online_meeting', 'visit'].includes(row.type) || (row.customer_response && row.customer_response !== 'no_response')) {
      require('../services/lead-first-contact-sla').markValidContact(row.lead_id, row.created_at);
    }
  }

  let syncedVisit = null;
  if (row.type === 'visit') {
    try {
      const todayIST = getTodayKolkataISO();
      const targetVisitStatus = ['scheduled', 'in_progress', 'completed'].includes(visit_status) ? visit_status : 'completed';
      const visitType = req.user.tier === 'service_engineer' ? 'service' : 'sales_field';
      const visitPurpose = (purpose || resolvedNotes || 'Customer Field Visit').trim();
      const visitItem = lead.item || lead.name || 'Customer Site Visit';

      // Reuse existing visit if visit_id is provided or if an open/recent visit exists for this lead + employee today
      let existingVisit = null;
      if (visit_id) {
        existingVisit = db.prepare('SELECT * FROM service_visits WHERE id = ? AND owner_id = ?').get(visit_id, req.user.id);
      }
      if (!existingVisit) {
        existingVisit = db.prepare(`
          SELECT * FROM service_visits
          WHERE lead_id = ? AND owner_id = ? AND scheduled_date = ?
            AND (status IN ('scheduled', 'in_progress', 'completed') OR created_at >= ?)
          ORDER BY created_at DESC LIMIT 1
        `).get(lead.id, req.user.id, todayIST, row.created_at - 30000);
      }

      if (existingVisit) {
        const nextSt = targetVisitStatus === 'completed' ? 'completed' : (existingVisit.status === 'completed' ? 'completed' : targetVisitStatus);
        const startedAt = existingVisit.visit_started_at || row.created_at;
        const endedAt = nextSt === 'completed' ? (existingVisit.check_out_at || row.created_at) : existingVisit.check_out_at;
        db.prepare(`
          UPDATE service_visits SET
            status = ?,
            visit_started_at = ?,
            check_out_at = ?,
            gps_lat = COALESCE(?, gps_lat),
            gps_lng = COALESCE(?, gps_lng),
            check_out_lat = CASE WHEN ? = 'completed' THEN COALESCE(?, check_out_lat) ELSE check_out_lat END,
            check_out_lng = CASE WHEN ? = 'completed' THEN COALESCE(?, check_out_lng) ELSE check_out_lng END,
            purpose = COALESCE(?, purpose),
            summary_notes = COALESCE(?, summary_notes),
            diagnosis_notes = COALESCE(?, diagnosis_notes),
            photo_path = COALESCE(?, photo_path),
            updated_at = ?
          WHERE id = ?
        `).run(
          nextSt, startedAt, endedAt,
          row.gps_lat, row.gps_lng,
          nextSt, row.gps_lat,
          nextSt, row.gps_lng,
          visitPurpose, row.notes || null, row.notes || null, row.photo_path,
          row.created_at, existingVisit.id
        );
        syncedVisit = db.prepare('SELECT * FROM service_visits WHERE id = ?').get(existingVisit.id);
      } else {
        const newVisitId = db.nextSequentialId('service_visits', 'SV-');
        const startedAt = targetVisitStatus === 'scheduled' ? null : row.created_at;
        const endedAt = targetVisitStatus === 'completed' ? row.created_at : null;
        db.prepare(`
          INSERT INTO service_visits (
            id, lead_id, item, scheduled_date, owner_id, status, visit_type, purpose,
            visit_started_at, check_out_at, gps_lat, gps_lng, check_out_lat, check_out_lng,
            summary_notes, diagnosis_notes, photo_path, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          newVisitId, lead.id, visitItem, todayIST, req.user.id, targetVisitStatus, visitType, visitPurpose,
          startedAt, endedAt, row.gps_lat, row.gps_lng,
          targetVisitStatus === 'completed' ? row.gps_lat : null,
          targetVisitStatus === 'completed' ? row.gps_lng : null,
          row.notes || null, row.notes || null, row.photo_path, row.created_at, row.created_at
        );
        syncedVisit = db.prepare('SELECT * FROM service_visits WHERE id = ?').get(newVisitId);
      }
    } catch (err) {
      console.warn('[Lead-Actions] Could not sync service_visit:', err.message);
    }
  }

  if (row.next_followup_at) {
    const callbackTs = new Date(row.next_followup_at).getTime();
    if (Number.isFinite(callbackTs) && callbackTs > Date.now()) {
      try {
        const actionLabel = row.type ? `${row.type.toUpperCase()} follow-up` : 'Follow-up';
        const responseType = responseTaskType(customerResponse);
        const taskType = responseType || 'Follow-up Call';
        const nextAction = responseNextAction || row.agreed_next_steps || null;
        const taskId = upsertFollowUpTask(lead.id, row.response_assignee_id || lead.owner_id || req.user.id, callbackTs,
          responseDefinition ? `${responseDefinition.label}: ${responseRemarks || resolvedNotes}` : actionLabel,
          taskType, nextAction, customerResponse ? actionId : null);
        if (customerResponse && taskId) {
          const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId);
          if (task) notifyFollowup(task, 'followup_scheduled');
          audit(req.user.id, 'followup_scheduled', 'task', taskId, { lead_id: lead.id, source_action_id: actionId, response: customerResponse, due_at: callbackTs });
          recordLeadActivity({ leadId: lead.id, eventType: 'follow_up_scheduled', userId: req.user.id, channel: taskType, notes: responseNextAction, metadata: { task_id: taskId, source_action_id: actionId, due_at: callbackTs } });
        }
      } catch (err) {
        console.warn('[Lead-Actions] Could not sync follow-up task:', err.message);
      }
    }
  }
  audit(req.user.id, 'lead_communication_recorded', 'lead_action', info.lastInsertRowid, {
    lead_id: row.lead_id, type: row.type, direction: row.direction, communication_at: row.communication_at,
    contact_name: row.contact_name, has_followup: !!row.next_followup_at, has_attachment: !!row.attachment_name,
  });
  if (customerResponse) {
    audit(req.user.id, 'customer_response_recorded', 'lead_action', actionId, { lead_id: lead.id, response: customerResponse, response_status: responseStatus, assignee_id: row.response_assignee_id, objection_category: objectionCategory || null });
    recordLeadActivity({ leadId: lead.id, eventType: customerResponse === 'unable_to_contact' ? 'contact_attempted' : 'customer_responded', userId: req.user.id, channel: type, notes: responseRemarks || resolvedNotes, metadata: { response: customerResponse, action_id: actionId, next_action: responseNextAction } });
  }
  const nextStep = customerResponse === 'wants_quotation'
    ? (customerRequirement.hasCustomerRequirement(lead.id) ? 'prepare_quotation' : 'complete_requirements')
    : ['wants_demo','wants_site_visit'].includes(customerResponse) ? 'schedule_visit'
      : customerResponse === 'price_too_high' ? 'continue_price_review' : null;
  res.status(201).json({ ...withUserName({
    ...row,
    id: info.lastInsertRowid,
    visit_id: syncedVisit ? syncedVisit.id : null,
    service_visit: syncedVisit,
    synced_visit: syncedVisit
  }), next_step: nextStep });
});

// Response and objection resolution is a separate, audited state from the immutable interaction.
router.patch('/:actionId/response-status', requireModulePermission('calls_whatsapp_followups', 'E'), (req, res) => {
  const action = db.prepare('SELECT * FROM lead_actions WHERE id = ? AND lead_id = ?').get(req.params.actionId, req.params.leadId);
  if (!action || !action.customer_response) return res.status(404).json({ error: 'Customer response not found.' });
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(action.lead_id);
  if (!lead || !isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This response is outside your access scope.' });
  const canManage = req.user.role === 'admin' || ['super_admin','sales_head','sales_director','state_head','branch_head','sales_manager'].includes(req.user.tier);
  if (!canManage && action.response_assignee_id !== req.user.id && lead.owner_id !== req.user.id) return res.status(403).json({ error: 'Only the assigned Sales Engineer or an authorised manager can update this response.' });
  const nextStatus = String(req.body && req.body.response_status || '').trim();
  const requestedObjectionStatus = String(req.body && req.body.objection_status || '').trim();
  const objectionStatus = requestedObjectionStatus || (action.objection_category && nextStatus ? nextStatus : '');
  if (nextStatus && !RESPONSE_STATUSES.includes(nextStatus)) return res.status(400).json({ error: 'Choose awaiting_action, in_progress or resolved.' });
  if (objectionStatus && !['open','in_progress','resolved'].includes(objectionStatus)) return res.status(400).json({ error: 'Choose open, in_progress or resolved for the objection.' });
  if (!nextStatus && !objectionStatus) return res.status(400).json({ error: 'Choose a response or objection status to update.' });
  const note = String(req.body && req.body.note || '').replace(/[<>]/g, '').trim().slice(0, 1000) || null;
  const now = Date.now();
  db.prepare(`UPDATE lead_actions SET
    response_status = COALESCE(?, response_status),
    objection_status = COALESCE(?, objection_status),
    response_status_note = COALESCE(?, response_status_note),
    objection_resolution = CASE WHEN ? = 'resolved' THEN COALESCE(?, objection_resolution) ELSE objection_resolution END,
    response_updated_at = ?, response_updated_by = ? WHERE id = ?`).run(nextStatus || null, objectionStatus || null, note,
      objectionStatus, note, now, req.user.id, action.id);
  if (nextStatus && nextStatus !== action.response_status) audit(req.user.id, 'customer_response_status_changed', 'lead_action', action.id, { lead_id: lead.id, previous_status: action.response_status, new_status: nextStatus, note });
  if (objectionStatus && objectionStatus !== action.objection_status) audit(req.user.id, 'customer_objection_status_changed', 'lead_action', action.id, { lead_id: lead.id, previous_status: action.objection_status, new_status: objectionStatus, note });
  res.json(db.prepare('SELECT * FROM lead_actions WHERE id = ?').get(action.id));
});

// GET /api/leads/:leadId/actions/:actionId/photo — view the photo attached to an action.
// sendFile (not download) so the browser renders it inline instead of forcing a save.
router.get('/:actionId/photo', (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.leadId);
  if (!lead || !isLeadVisible(lead, req.user)) return res.status(404).end();
  const row = db.prepare('SELECT * FROM lead_actions WHERE id = ? AND lead_id = ?').get(req.params.actionId, req.params.leadId);
  if (!row || !row.photo_path) return res.status(404).end();
  res.sendFile(uploadPaths.readPath('lead-actions', row.lead_id, row.photo_path));
});

module.exports = router;
