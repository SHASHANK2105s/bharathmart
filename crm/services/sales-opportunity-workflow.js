'use strict';

// Controlled, auditable hand-offs for governed leads. Legacy leads are unaffected until an
// authorised Sales Engineer submits them for State Head review.
const db = require('../db');
const { checkModulePermission } = require('./rbac-discount-engine');
const { isLeadVisible } = require('../routes/leads');

const SUPER = (u) => !!u && (u.role === 'admin' || u.tier === 'super_admin');
const STAGES = Object.freeze({
  qualification: 'Qualification', state_head_review: 'Awaiting State Head Review', state_head_visit: 'State Head Visit',
  technical_evaluation: 'Awaiting Technical Evaluation', technical_in_progress: 'Technical Evaluation in Progress',
  sales_manager_review: 'Awaiting Sales Manager Review', quotation_preparation: 'Approved for Quotation',
  quotation_approval: 'Quotation Awaiting Approval', customer_negotiation: 'Customer Negotiation',
  awaiting_customer_po: 'Awaiting Customer PO', accounts_verification: 'Awaiting Accounts Verification',
  order_confirmation: 'Awaiting Order Confirmation', production_handover: 'Order Confirmed / Production Handover',
  technical_not_feasible: 'Technically Not Feasible', held: 'On Hold', rejected: 'Closed',
});
const fail = (status, message, code) => { const e = new Error(message); e.status = status; e.code = code; throw e; };
const parse = (v, d = null) => { try { return v ? JSON.parse(v) : d; } catch (_) { return d; } };
const clean = (v, max = 2000) => String(v == null ? '' : v).trim().slice(0, max);

function canSeeLead(user, lead) {
  if (!lead) return false;
  if (SUPER(user) || isLeadVisible(lead, user)) return true;
  if (user?.tier === 'sales_opportunity') {
    const row = db.prepare('SELECT submitted_snapshot_json FROM sales_workflow_cases WHERE lead_id=?').get(lead.id);
    const snapshot = parse(row?.submitted_snapshot_json, {});
    if (Number(snapshot?.submitted_by) === Number(user.id) && Number(snapshot?.lead?.owner_id) === Number(user.id)) return true;
  }
  return !!(db.prepare(`SELECT 1 FROM sales_workflow_cases WHERE lead_id=? AND technical_owner_id=? AND stage IN ('technical_evaluation','technical_in_progress')`).get(lead.id, user.id)
    && (checkModulePermission(user, 'technical_data', 'V') || checkModulePermission(user, 'technical_data', 'E')));
}
function leadFor(user, leadId) {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(String(leadId || ''));
  if (!canSeeLead(user, lead)) fail(404, 'Enquiry not found');
  return lead;
}
function getCase(leadId) {
  const row = db.prepare(`SELECT c.*, l.name AS customer_name, l.company AS customer_company, l.phone, l.email,
    l.city, l.state, l.branch, l.branch_id, l.owner_id AS sales_engineer_id, u.name AS stage_owner_name,
    te.name AS technical_owner_name FROM sales_workflow_cases c JOIN leads l ON l.id=c.lead_id
    LEFT JOIN users u ON u.id=c.stage_owner_id LEFT JOIN users te ON te.id=c.technical_owner_id WHERE c.lead_id=?`).get(String(leadId));
  if (!row) return null;
  for (const k of ['qualification_json', 'submitted_snapshot_json', 'state_review_json', 'visit_json', 'technical_evaluation_json', 'commercial_review_json', 'customer_po_json', 'accounts_review_json']) {
    row[k.replace('_json', '')] = parse(row[k]); delete row[k];
  }
  row.stage_label = STAGES[row.stage] || row.stage;
  row.history = db.prepare(`SELECT e.*,u.name AS actor_name FROM sales_workflow_events e JOIN users u ON u.id=e.actor_id
    WHERE e.lead_id=? ORDER BY e.created_at,e.id`).all(row.lead_id).map((e) => ({ ...e, data: parse(e.data_json), data_json: undefined }));
  return row;
}
function event(user, leadId, action, from, to, reason, data = null) {
  const now = Date.now();
  db.prepare(`INSERT INTO sales_workflow_events (lead_id,actor_id,action,previous_stage,new_stage,reason,data_json,created_at)
    VALUES (?,?,?,?,?,?,?,?)`).run(leadId, user.id, action, from || null, to || null, clean(reason, 500) || null, data ? JSON.stringify(data) : null, now);
  try { require('../routes/audit-log').audit(user.id, `sales_workflow_${action}`, 'lead', leadId, { previous_stage: from || null, new_stage: to || null, reason: clean(reason, 500) || null }); } catch (_) { /* event row remains authoritative */ }
}
function notify(userId, leadId, title, message, entityId) {
  if (!userId) return;
  try { require('../routes/notifications').insertNotification('lead_customer_responded', 0, { entity_id: String(entityId || leadId), lead_id: leadId, user_id: userId, title, message }); } catch (_) { /* notifications never roll back the hand-off */ }
}
function ensureCase(lead, user) {
  let c = db.prepare('SELECT * FROM sales_workflow_cases WHERE lead_id=?').get(lead.id);
  if (!c) {
    const now = Date.now();
    db.prepare(`INSERT OR IGNORE INTO sales_workflow_cases (lead_id,stage,stage_owner_id,created_at,updated_at) VALUES (?,'qualification',?,?,?)`).run(lead.id, lead.owner_id || user.id, now, now);
    c = db.prepare('SELECT * FROM sales_workflow_cases WHERE lead_id=?').get(lead.id);
  }
  return c;
}
function requireRight(user, module, right) {
  if (!checkModulePermission(user, module, right)) fail(403, `Your account does not have ${right} permission for ${module}`);
}
function requireOwnerOrAdmin(user, lead) {
  if (SUPER(user)) return;
  const allowedTier = ['sales_engineer','sales_opportunity'].includes(user.tier);
  if (!allowedTier || Number(lead.owner_id) !== Number(user.id)) fail(403, 'Only the assigned Sales Engineer or Sales Opportunity employee can update this qualification');
  // The new demo role uses this dedicated workflow endpoint; it does not receive broad lead-edit rights.
  if (user.tier === 'sales_opportunity') return;
  requireRight(user, 'enquiries_leads', 'E');
}
function caseOrFail(user, leadId) {
  const lead = leadFor(user, leadId); const c = db.prepare('SELECT * FROM sales_workflow_cases WHERE lead_id=?').get(lead.id);
  if (!c) fail(404, 'This enquiry has not entered the governed sales workflow');
  return { lead, c };
}
function dataFields(body) {
  const b = body || {};
  return {
    product_application: clean(b.product_application, 300), product: clean(b.product, 200), packaging_type: clean(b.packaging_type, 200),
    capacity: clean(b.capacity, 200), production_requirement: clean(b.production_requirement, 300), automation: clean(b.automation, 100), machine_configuration: clean(b.machine_configuration, 500),
    power_phase: clean(b.power_phase, 80), packaging_details: clean(b.packaging_details, 500), current_process: clean(b.current_process, 500), current_machine: clean(b.current_machine, 300),
    special_requirements: clean(b.special_requirements, 1000), budget: clean(b.budget, 100),
    purchase_timeline: clean(b.purchase_timeline, 200), comparing_suppliers: clean(b.comparing_suppliers, 100),
    purchasing_authority: clean(b.purchasing_authority, 100), decision_maker_contacted: clean(b.decision_maker_contacted, 100),
    technical_meeting_willing: clean(b.technical_meeting_willing, 100), customer_interest: clean(b.customer_interest, 100),
    contact_level: clean(b.contact_level, 200), engagement_summary: clean(b.engagement_summary, 1500), objections: clean(b.objections, 1000),
    next_action: clean(b.next_action, 300), technical_collection_plan: clean(b.technical_collection_plan, 800), reason_hot: clean(b.reason_hot, 1200),
    quotation_status: clean(b.quotation_status, 300), field_visit_status: clean(b.field_visit_status, 300), supporting_documents: clean(b.supporting_documents, 1000),
  };
}
function requirementFor(leadId) {
  // technical_data uses requirement_form in the base schema; newer workflow builds may also
  // carry a JSON machine_requirement column. Read the stable columns here so older databases
  // can still submit a handover without a runtime SQL error.
  const row = db.prepare('SELECT requirement_form,technical_input,capacity_requirement,product_sample_details FROM technical_data WHERE lead_id=? ORDER BY created_at DESC LIMIT 1').get(leadId);
  const machine = parse(row && row.requirement_form, null);
  return { machine, tids: row ? { technical_input: row.technical_input, capacity_requirement: row.capacity_requirement, product_sample_details: row.product_sample_details } : null };
}
function saveQualification(user, leadId, body = {}) {
  const lead = leadFor(user, leadId); const c = ensureCase(lead, user);
  const stateHeadEdit = user?.tier === 'state_head';
  if (stateHeadEdit) {
    if (String(user.state || '').trim().toLowerCase() !== String(lead.state || '').trim().toLowerCase() || Number(c.stage_owner_id) !== Number(user.id)) fail(403, 'Only the State Head responsible for this opportunity can update its requirements');
    if (!['state_head_review','state_head_visit'].includes(c.stage)) fail(409, 'Requirements can only be confirmed while the State Head is reviewing this opportunity');
  } else {
    requireOwnerOrAdmin(user, lead);
    if (c.stage !== 'qualification') fail(409, 'This qualification has been submitted and is locked. Ask the State Head to return it before making changes.');
  }
  const prior = parse(c.qualification_json, {}) || {};
  const q = dataFields(stateHeadEdit ? { ...prior, ...body } : body); const now = Date.now();
  db.prepare('UPDATE sales_workflow_cases SET qualification_json=?,updated_at=?,version=version+1 WHERE lead_id=?').run(JSON.stringify(q), now, lead.id);
  event(user, lead.id, stateHeadEdit ? 'state_head_requirements_confirmed' : 'qualification_saved', c.stage, c.stage, body.reason, { fields_saved: Object.keys(q).filter((k) => q[k] !== '') });
  return getCase(lead.id);
}
function stateHeadFor(lead) {
  return db.prepare(`SELECT id,name FROM users WHERE is_active=1 AND tier='state_head' AND lower(trim(COALESCE(state,'')))=lower(trim(?)) ORDER BY id LIMIT 1`).get(lead.state || '');
}
function submitHot(user, leadId, body = {}) {
  const lead = leadFor(user, leadId); requireOwnerOrAdmin(user, lead);
  const existing = db.prepare('SELECT * FROM sales_workflow_cases WHERE lead_id=?').get(lead.id);
  if (existing && existing.stage !== 'qualification') fail(409, `This lead is already ${STAGES[existing.stage] || existing.stage}`);
  const q = dataFields({ ...(parse(existing && existing.qualification_json, {}) || {}), ...body });
  const req = requirementFor(lead.id); const product = q.product_application || req.machine?.product_name || lead.product || '';
  const timeline = q.purchase_timeline;
  const willingness = ['yes', 'ready', 'willing', 'agreed'].includes(q.technical_meeting_willing.toLowerCase());
  const purchaseIntent = ['interested', 'warm', 'hot', 'ready'].includes(q.customer_interest.toLowerCase());
  const technicalPlan = !!req.machine || !!req.tids?.technical_input || !!q.technical_collection_plan;
  const missing = [];
  if (!product) missing.push('product or application');
  if (!purchaseIntent) missing.push('genuine customer purchase interest');
  if (!timeline) missing.push('expected purchase timeline');
  if (!technicalPlan) missing.push('technical information or a plan to collect it');
  if (!willingness) missing.push('customer willingness for a technical discussion or visit');
  if (q.reason_hot.length < 10) missing.push('a clear reason for marking this lead HOT');
  if (missing.length) fail(400, `Cannot submit HOT lead. Complete: ${missing.join(', ')}.`, 'HOT_QUALIFICATION_INCOMPLETE');
  const head = stateHeadFor(lead);
  if (!head) fail(409, `No active State Head is assigned to ${lead.state || 'this state'}. Ask Super Admin to assign one before submitting.`, 'STATE_HEAD_UNASSIGNED');
  const snapshot = { ...q, product_application: product, technical_requirement: req, submitted_by: user.id, submitted_at: Date.now(), lead: { id: lead.id, name: lead.name, company: lead.company, state: lead.state, city: lead.city, owner_id: lead.owner_id } };
  const now = Date.now();
  db.transaction(() => {
    db.prepare(`INSERT INTO sales_workflow_cases (lead_id,stage,stage_owner_id,qualification_json,submitted_snapshot_json,created_at,updated_at)
      VALUES (?,'state_head_review',?,?,?,?,?) ON CONFLICT(lead_id) DO UPDATE SET stage='state_head_review',stage_owner_id=excluded.stage_owner_id,
      qualification_json=excluded.qualification_json,submitted_snapshot_json=excluded.submitted_snapshot_json,updated_at=excluded.updated_at,version=sales_workflow_cases.version+1`)
      .run(lead.id, head.id, JSON.stringify(q), JSON.stringify(snapshot), existing?.created_at || now, now);
    event(user, lead.id, 'hot_submitted', existing?.stage || 'qualification', 'state_head_review', body.reason_hot, { snapshot_version: existing?.version ? existing.version + 1 : 1 });
  })();
  notify(head.id, lead.id, `HOT lead awaiting review: ${lead.company || lead.name}`, `${user.name || 'Sales Engineer'} submitted a qualified lead for State Head review.`, `workflow:${lead.id}:hot:${now}`);
  return getCase(lead.id);
}

function scopedCase(user, leadId) { const { lead, c } = caseOrFail(user, leadId); return { lead, c }; }
function updateCase(user, leadId, action, body = {}) {
  const { lead, c } = scopedCase(user, leadId); const now = Date.now(); const reason = clean(body.reason, 500);
  const set = (sql, ...args) => db.prepare(sql).run(...args);
  const move = (stage, ownerId, field, data, ownershipChange = null) => {
    db.transaction(() => {
      set(`UPDATE sales_workflow_cases SET stage=?,stage_owner_id=?,${field ? `${field}=?,` : ''}updated_at=?,version=version+1 WHERE lead_id=?`,
        ...(field ? [stage, ownerId || null, JSON.stringify(data), now, lead.id] : [stage, ownerId || null, now, lead.id]));
      if (ownershipChange) ownershipChange();
      event(user, lead.id, action, c.stage, stage, reason, data);
    })();
  };
  const submitted = parse(c.submitted_snapshot_json, {});
  const supportId = Number(submitted?.lead?.owner_id || 0);
  const supportUser = supportId ? db.prepare('SELECT id,tier,is_active FROM users WHERE id=?').get(supportId) : null;
  const demoSupport = supportUser?.tier === 'sales_opportunity' && Number(submitted?.submitted_by) === supportId;
  const transferPrimaryToStateHead = () => {
    if (!demoSupport || Number(lead.owner_id) === Number(user.id)) return;
    const oldOwner = lead.owner_id;
    db.prepare('UPDATE leads SET previous_owner_id=owner_id,owner_id=?,assigned_at=? WHERE id=?').run(user.id, now, lead.id);
    try { require('../routes/leads').recordAssignment(lead.id, oldOwner, user.id, lead.state, reason || 'State Head accepted HOT lead', 'hot_lead_handover', user.id, 'Sales Opportunity support retained'); } catch (_) {}
    try { require('../routes/audit-log').audit(user.id, 'sales_opportunity_primary_owner_changed', 'lead', lead.id, { previous_owner_id: oldOwner, new_owner_id: user.id, supporting_employee_id: supportId, reason }); } catch (_) {}
  };
  const restoreDemoSupport = () => {
    if (!demoSupport || Number(lead.owner_id) === supportId) return;
    if (!supportUser || Number(supportUser.is_active) !== 1) fail(409, 'The original Sales Opportunity employee is inactive. Reassign the opportunity before returning it.');
    const oldOwner = lead.owner_id;
    db.prepare('UPDATE leads SET previous_owner_id=owner_id,owner_id=?,assigned_at=? WHERE id=?').run(supportId, now, lead.id);
    try { require('../routes/leads').recordAssignment(lead.id, oldOwner, supportId, lead.state, reason || 'Returned for clarification', 'hot_lead_return', user.id, 'Sales Opportunity employee resumed ownership'); } catch (_) {}
    try { require('../routes/audit-log').audit(user.id, 'sales_opportunity_primary_owner_restored', 'lead', lead.id, { previous_owner_id: oldOwner, new_owner_id: supportId, reason }); } catch (_) {}
  };
  const notifyRoles = (tier, title, message) => db.prepare('SELECT id FROM users WHERE is_active=1 AND tier=? AND lower(trim(COALESCE(state,\'\')))=lower(trim(?))').all(tier, lead.state || '').forEach((u) => notify(u.id, lead.id, title, message, `workflow:${lead.id}:${action}:${now}:${u.id}`));

  if (action === 'accept_state_review' || action === 'return_to_sales_engineer' || action === 'schedule_visit' || action === 'request_more_information' || action === 'send_to_technical') {
    if (user.tier !== 'state_head' && !SUPER(user)) fail(403, 'Only the State Head for this lead or Super Admin can take this review action');
    if (!SUPER(user) && String(user.state || '').toLowerCase() !== String(lead.state || '').toLowerCase()) fail(403, 'This enquiry is outside your state');
    if (!SUPER(user) && Number(c.stage_owner_id) !== Number(user.id)) fail(403, 'This lead is assigned to another State Head');
    requireRight(user, 'enquiries_leads', 'V');
    if (!['state_head_review', 'state_head_visit'].includes(c.stage)) fail(409, `This action is not available while the lead is ${STAGES[c.stage] || c.stage}`);
    if (action === 'return_to_sales_engineer') {
      if (reason.length < 5) fail(400, 'Explain what information the Sales Engineer should provide');
      const nextOwner = demoSupport ? supportId : lead.owner_id;
      move('qualification', nextOwner, 'state_review_json', { decision: 'returned', reason, reviewed_by: user.id, reviewed_at: now }, restoreDemoSupport);
      notify(nextOwner, lead.id, `Lead returned for more information: ${lead.company || lead.name}`, reason, `workflow:${lead.id}:returned:${now}`);
    } else if (action === 'accept_state_review') {
      if (reason.length < 3) fail(400, 'Add a short review note');
      move(demoSupport ? 'state_head_visit' : c.stage, user.id, 'state_review_json', { decision: 'accepted_for_review', reason, reviewed_by: user.id, reviewed_at: now }, transferPrimaryToStateHead);
      notify(demoSupport ? supportId : lead.owner_id, lead.id, `HOT lead accepted for review: ${lead.company || lead.name}`, 'The State Head accepted the lead. The next action is a customer visit or technical-information request.', `workflow:${lead.id}:accepted:${now}`);
    } else if (action === 'schedule_visit') {
      const date = clean(body.date, 20); const time = clean(body.time, 10); const location = clean(body.location, 500); const purpose = clean(body.purpose, 300);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time) || location.length < 3 || purpose.length < 3) fail(400, 'Enter visit date, time, location and purpose');
      const id = `SV-${Date.now()}-${Math.floor(Math.random()*10000)}`;
      db.prepare(`INSERT INTO service_visits (id,lead_id,item,scheduled_date,owner_id,status,diagnosis_notes,created_at,updated_at)
        VALUES (?,?,?, ?,?,'upcoming',?,?,?)`).run(id, lead.id, 'Pre-sales customer visit', date, user.id, JSON.stringify({ time, location, purpose, visit_role: 'state_head' }), now, now);
      const data = { visit_id: id, date, time, location, purpose, scheduled_by: user.id, scheduled_at: now };
      move('state_head_visit', user.id, 'visit_json', data);
      notify(lead.owner_id, lead.id, `Customer visit scheduled: ${lead.company || lead.name}`, `${date} at ${time}. ${location}.`, `workflow:${lead.id}:visit:${now}`);
    } else if (action === 'request_more_information') {
      if (reason.length < 5) fail(400, 'Describe what information is needed');
      const data = { decision: 'more_information_required', reason, requested_by: user.id, requested_at: now };
      const nextOwner = demoSupport ? supportId : lead.owner_id;
      move('qualification', nextOwner, 'state_review_json', data, restoreDemoSupport); notify(nextOwner, lead.id, `More information needed: ${lead.company || lead.name}`, reason, `workflow:${lead.id}:info:${now}`);
    } else {
      const visit = parse(c.visit_json, null);
      if (!visit || visit.outcome !== 'ready_for_technical_evaluation') fail(409, 'Record a State Head visit with the outcome Ready for Technical Evaluation first.', 'VISIT_REVIEW_REQUIRED');
      const ev = c.technical_owner_id || getConfig().technical_evaluator_id;
      if (!ev) fail(409, 'No technical evaluator is configured. Ask Super Admin to choose an authorised technical evaluator.', 'TECHNICAL_EVALUATOR_UNCONFIGURED');
      const evaluator = db.prepare('SELECT id,name,is_active FROM users WHERE id=?').get(ev);
      if (!evaluator || evaluator.is_active !== 1 || !checkModulePermission({ ...evaluator, role: 'staff' }, 'technical_data', 'E')) fail(409, 'The configured technical evaluator is inactive or lacks Technical Data edit permission. Ask Super Admin to update the assignment.');
      const data = { assigned_to: evaluator.id, assigned_by: user.id, assigned_at: now };
      set(`UPDATE sales_workflow_cases SET stage='technical_evaluation',stage_owner_id=?,technical_owner_id=?,state_review_json=?,updated_at=?,version=version+1 WHERE lead_id=?`, evaluator.id, evaluator.id, JSON.stringify(c.state_review_json ? parse(c.state_review_json) : { decision: 'forwarded_for_technical' }), now, lead.id);
      event(user, lead.id, action, c.stage, 'technical_evaluation', reason || 'State Head visit/review is ready', data);
      notify(evaluator.id, lead.id, `Technical evaluation assigned: ${lead.company || lead.name}`, 'Review the customer requirement, visit details and attachments.', `workflow:${lead.id}:tech:${now}`);
      notify(lead.owner_id, lead.id, `Lead sent for technical evaluation: ${lead.company || lead.name}`, 'The State Head forwarded this opportunity to the technical evaluator.', `workflow:${lead.id}:tech-owner:${now}`);
    }
  } else if (action === 'record_visit') {
    if (user.tier !== 'state_head' && !SUPER(user)) fail(403, 'Only the State Head can record this review visit');
    if (!SUPER(user) && String(user.state || '').toLowerCase() !== String(lead.state || '').toLowerCase()) fail(403, 'This enquiry is outside your state');
    if (!['state_head_visit', 'state_head_review'].includes(c.stage)) fail(409, 'This lead is not awaiting a State Head visit');
    const outcome = clean(body.outcome, 80); const summary = clean(body.summary, 1800);
    const allowed = ['ready_for_technical_evaluation', 'more_information_required', 'additional_meeting_required', 'customer_needs_time', 'customer_not_ready', 'requirement_unclear', 'customer_not_interested'];
    if (!allowed.includes(outcome) || summary.length < 10) fail(400, 'Choose a visit outcome and enter a useful visit summary');
    const data = { ...body, outcome, summary, recorded_by: user.id, recorded_at: now };
    const to = outcome === 'ready_for_technical_evaluation' ? 'state_head_visit' : outcome === 'customer_not_interested' ? 'rejected' : 'state_head_review';
    move(to, user.id, 'visit_json', data);
    const previousVisit = parse(c.visit_json, null);
    if (previousVisit?.visit_id) db.prepare("UPDATE service_visits SET status='completed',diagnosis_notes=?,check_out_at=?,updated_at=? WHERE id=? AND lead_id=?").run(JSON.stringify(data), now, now, previousVisit.visit_id, lead.id);
    if (to === 'rejected') notify(lead.owner_id, lead.id, `Visit marked not interested: ${lead.company || lead.name}`, summary, `workflow:${lead.id}:visit-not-interested:${now}`);
  } else if (action === 'technical_evaluation') {
    if (!SUPER(user) && (Number(user.id) !== Number(c.technical_owner_id) || !checkModulePermission(user, 'technical_data', 'E'))) fail(403, 'Only the assigned technical evaluator can save this evaluation');
    if (c.stage !== 'technical_evaluation' && c.stage !== 'technical_in_progress') fail(409, `This lead is ${STAGES[c.stage] || c.stage}`);
    const outcome = clean(body.outcome, 80); const summary = clean(body.summary, 1500); const model = clean(body.machine_family_model, 200);
    const allowed = ['existing_machine_suitable', 'existing_with_modifications', 'custom_machine_required', 'more_information_required', 'site_assessment_required', 'technical_clarification_required', 'technically_not_feasible'];
    if (!allowed.includes(outcome)) fail(400, 'Choose a technical evaluation outcome');
    if (!['more_information_required', 'site_assessment_required', 'technical_clarification_required'].includes(outcome) && (!model || summary.length < 10)) fail(400, 'Enter the recommended machine/model and technical evaluation remarks');
    const data = { ...body, outcome, machine_family_model: model, summary, evaluator_id: user.id, evaluated_at: now, evaluation_version: Number(c.version || 0) + 1 };
    const next = outcome === 'technically_not_feasible' ? 'technical_not_feasible' : ['more_information_required', 'site_assessment_required', 'technical_clarification_required'].includes(outcome) ? 'qualification' : 'sales_manager_review';
    const owner = next === 'sales_manager_review' ? findManager(lead) : lead.owner_id;
    if (next === 'sales_manager_review' && !owner) fail(409, `No active Sales Manager is assigned to ${lead.state || 'this territory'}. Ask Super Admin to assign one.`);
    move(next, owner, 'technical_evaluation_json', data);
    if (next === 'sales_manager_review') notify(owner, lead.id, `Technical evaluation ready for commercial review: ${lead.company || lead.name}`, `${model}: ${STAGES[next]}.`, `workflow:${lead.id}:commercial:${now}`);
    else if (next === 'qualification') notify(lead.owner_id, lead.id, `Technical information needed: ${lead.company || lead.name}`, summary || outcome, `workflow:${lead.id}:tech-return:${now}`);
  } else if (action === 'commercial_review') {
    if (!SUPER(user) && user.tier !== 'sales_manager') fail(403, 'Only the assigned Sales Manager can review commercial readiness');
    if (!SUPER(user) && !checkModulePermission(user, 'quotations', 'V')) fail(403, 'Your role cannot review quotations');
    if (c.stage !== 'sales_manager_review' && c.stage !== 'held') fail(409, `This lead is ${STAGES[c.stage] || c.stage}`);
    const decision = clean(body.decision, 50); const note = clean(body.note, 1200);
    const allowed = ['approve_for_quotation', 'return_to_technical', 'return_to_state_head', 'request_customer_information', 'request_commercial_clarification', 'hold', 'reject'];
    if (!allowed.includes(decision) || note.length < 3) fail(400, 'Choose a commercial review decision and give a reason');
    const next = decision === 'approve_for_quotation' ? 'quotation_preparation' : decision === 'hold' ? 'held' : decision === 'reject' ? 'rejected' : decision === 'return_to_technical' ? 'technical_evaluation' : decision === 'return_to_state_head' ? 'state_head_review' : 'qualification';
    const owner = next === 'quotation_preparation' ? lead.owner_id : next === 'technical_evaluation' ? c.technical_owner_id : next === 'state_head_review' ? (stateHeadFor(lead)?.id || null) : next === 'held' ? user.id : lead.owner_id;
    const data = { decision, note, reviewed_by: user.id, reviewed_at: now, previous_snapshot: parse(c.commercial_review_json) };
    move(next, owner, 'commercial_review_json', data);
    if (owner && owner !== user.id) notify(owner, lead.id, `Commercial review: ${lead.company || lead.name}`, `${STAGES[next]} — ${note}`, `workflow:${lead.id}:commercial-decision:${now}`);
  } else if (action === 'customer_response') {
    if (!SUPER(user) && (Number(lead.owner_id) !== Number(user.id) || user.tier !== 'sales_engineer')) fail(403, 'Only the assigned Sales Engineer can record the customer response');
    if (!['quotation_preparation', 'quotation_approval', 'customer_negotiation', 'awaiting_customer_po'].includes(c.stage)) fail(409, `This lead is ${STAGES[c.stage] || c.stage}`);
    const response = clean(body.response, 60); const note = clean(body.note, 1200);
    const map = { interested: 'customer_negotiation', price_too_high: 'customer_negotiation', technical_clarification_required: 'technical_evaluation', configuration_change_required: 'technical_evaluation', delivery_timeline_concern: 'customer_negotiation', waiting_management_approval: 'customer_negotiation', waiting_finance: 'customer_negotiation', negotiation_in_progress: 'customer_negotiation', accepted: 'awaiting_customer_po', rejected: 'rejected', no_response: 'customer_negotiation' };
    if (!map[response] || note.length < 3) fail(400, 'Choose the customer response and record the detail');
    const next = map[response]; const data = { response, note, follow_up_at: body.follow_up_at || null, quotation_id: body.quotation_id || null, recorded_by: user.id, recorded_at: now };
    move(next, next === 'technical_evaluation' ? c.technical_owner_id : lead.owner_id, null, data);
  } else if (action === 'accounts_review') {
    if (!SUPER(user) && (user.tier !== 'accounts' || !checkModulePermission(user, 'financial_clearance', 'A'))) fail(403, 'Only Accounts with Financial clearance approval permission can review this order');
    if (c.stage !== 'accounts_verification') fail(409, `This lead is ${STAGES[c.stage] || c.stage}`);
    const decision = clean(body.decision, 50); const note = clean(body.note, 1200);
    if (!['payment_pending', 'documents_missing', 'mismatch_found', 'return_for_clarification'].includes(decision) || note.length < 3) fail(400, 'Choose a pending Accounts outcome and add a review note. Verification itself is recorded only through the existing bank/financial-clearance workflow.');
    const next = 'accounts_verification';
    move(next, user.id, 'accounts_review_json', { decision, note, reviewed_by: user.id, reviewed_at: now });
    notify(lead.owner_id, lead.id, `Accounts review: ${lead.company || lead.name}`, `${STAGES[next]} — ${note}`, `workflow:${lead.id}:accounts:${now}`);
  } else fail(400, 'Unknown sales workflow action');
  return getCase(lead.id);
}
function findManager(lead) {
  return db.prepare(`SELECT id FROM users WHERE is_active=1 AND tier='sales_manager' AND
    (lower(trim(COALESCE(state,'')))=lower(trim(?)) OR access_scope='all_india') ORDER BY CASE WHEN lower(trim(COALESCE(state,'')))=lower(trim(?)) THEN 0 ELSE 1 END,id LIMIT 1`).get(lead.state || '', lead.state || '')?.id || null;
}
function getConfig() {
  const rows = db.prepare('SELECT setting_key,setting_value FROM sales_workflow_settings').all();
  const out = { technical_evaluator_id: null, updated_at: null };
  rows.forEach((r) => { if (r.setting_key === 'technical_evaluator_id') out.technical_evaluator_id = Number(r.setting_value) || null; if (r.setting_key === 'updated_at') out.updated_at = Number(r.setting_value) || null; });
  return out;
}
function evaluatorOptions() {
  return db.prepare(`SELECT id,name,tier,state,branch FROM users WHERE is_active=1 ORDER BY name`).all()
    .filter((u) => checkModulePermission(u, 'technical_data', 'E'))
    .map(({ id, name, tier, state, branch }) => ({ id, name, tier, state, branch }));
}
function saveConfig(user, body = {}) {
  if (!SUPER(user)) fail(403, 'Only Super Admin can configure the technical evaluator');
  const id = body.technical_evaluator_id == null || body.technical_evaluator_id === '' ? null : Number(body.technical_evaluator_id);
  if (id != null) {
    const evaluator = db.prepare('SELECT * FROM users WHERE id=? AND is_active=1').get(id);
    if (!evaluator || !checkModulePermission(evaluator, 'technical_data', 'E')) fail(400, 'Choose an active employee with Technical Data edit permission');
  }
  const reason = clean(body.reason, 500); if (reason.length < 5) fail(400, 'Give a reason for changing workflow settings');
  const now = Date.now();
  db.transaction(() => {
    const prev = getConfig();
    const set = db.prepare(`INSERT INTO sales_workflow_settings (setting_key,setting_value,updated_by,updated_at) VALUES (?,?,?,?)
      ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value,updated_by=excluded.updated_by,updated_at=excluded.updated_at`);
    set.run('technical_evaluator_id', id == null ? '' : String(id), user.id, now); set.run('updated_at', String(now), user.id, now);
    try { require('../routes/audit-log').audit(user.id, 'sales_workflow_settings_updated', 'sales_workflow_settings', 'technical_evaluator_id', { previous: prev.technical_evaluator_id, next: id, reason }); } catch (_) {}
  })();
  return getConfig();
}
function queue(user) {
  if (SUPER(user)) { /* full scope is an existing Super Admin capability */ }
  else if (['sales_engineer', 'state_head', 'branch_head'].includes(user.tier)) requireRight(user, 'enquiries_leads', 'V');
  else if (user.tier === 'sales_manager') requireRight(user, 'quotations', 'V');
  else if (user.tier === 'accounts') requireRight(user, 'financial_clearance', 'A');
  else if (user.tier !== 'technical_evaluator' && !checkModulePermission(user, 'technical_data', 'V') && !checkModulePermission(user, 'technical_data', 'E')) fail(403, 'You do not have permission to view a sales workflow queue');
  const rows = db.prepare(`SELECT c.lead_id,c.stage,c.stage_owner_id,c.technical_owner_id,c.due_at,c.updated_at,c.linked_quote_id,c.linked_order_id,
    l.name,l.company,l.state,l.city,l.owner_id,u.name AS owner_name,te.name AS technical_owner_name FROM sales_workflow_cases c JOIN leads l ON l.id=c.lead_id
    LEFT JOIN users u ON u.id=l.owner_id LEFT JOIN users te ON te.id=c.technical_owner_id ORDER BY c.updated_at DESC LIMIT 1000`).all();
  const allowed = rows.filter((r) => canSeeLead(user, db.prepare('SELECT * FROM leads WHERE id=?').get(r.lead_id))).filter((r) => {
    if (SUPER(user)) return true;
    if (['sales_engineer','sales_opportunity'].includes(user.tier)) {
      if (Number(r.owner_id) === Number(user.id)) return true;
      if (user.tier === 'sales_opportunity') {
        const snap = parse(db.prepare('SELECT submitted_snapshot_json FROM sales_workflow_cases WHERE lead_id=?').get(r.lead_id)?.submitted_snapshot_json, {});
        return Number(snap?.submitted_by) === Number(user.id) && Number(snap?.lead?.owner_id) === Number(user.id);
      }
      return false;
    }
    if (user.tier === 'state_head') return ['state_head_review', 'state_head_visit'].includes(r.stage) && Number(r.stage_owner_id) === Number(user.id) && String(user.state || '').toLowerCase() === String(r.state || '').toLowerCase();
    if (user.tier === 'branch_head') return ['state_head_review', 'state_head_visit', 'technical_evaluation', 'technical_in_progress', 'sales_manager_review', 'quotation_preparation', 'customer_negotiation', 'awaiting_customer_po', 'accounts_verification', 'order_confirmation', 'production_handover'].includes(r.stage);
    if (user.tier === 'sales_manager') return ['sales_manager_review', 'quotation_preparation', 'quotation_approval', 'customer_negotiation', 'awaiting_customer_po'].includes(r.stage);
    if (user.tier === 'accounts') return ['accounts_verification', 'order_confirmation'].includes(r.stage);
    if (Number(r.technical_owner_id) === Number(user.id)) return ['technical_evaluation', 'technical_in_progress'].includes(r.stage);
    return false;
  }).map((r) => ({ ...r, stage_label: STAGES[r.stage] || r.stage }));
  let eligible = [];
  if (['sales_engineer','sales_opportunity'].includes(user.tier) && checkModulePermission(user, 'enquiries_leads', 'V')) {
    eligible = db.prepare(`SELECT l.id AS lead_id,l.name,l.company,l.state,l.city,l.owner_id,u.name AS owner_name FROM leads l
      LEFT JOIN users u ON u.id=l.owner_id WHERE l.owner_id=? AND l.status NOT IN ('won','lost')
      AND NOT EXISTS (SELECT 1 FROM sales_workflow_cases c WHERE c.lead_id=l.id) ORDER BY l.created_at DESC LIMIT 100`).all(user.id)
      .filter((r) => isLeadVisible(db.prepare('SELECT * FROM leads WHERE id=?').get(r.lead_id), user)).map((r) => ({ ...r, stage: 'qualification', stage_label: STAGES.qualification, eligible_to_qualify: true }));
  }
  return { cases: allowed, eligible };
}
function detail(user, leadId) { const lead = leadFor(user, leadId); const c = getCase(lead.id); if (!c) fail(404, 'This enquiry has not entered the governed sales workflow'); return { case: c }; }
function saveQualificationAndSubmit(user, leadId, body = {}) { saveQualification(user, leadId, body); return submitHot(user, leadId, body); }

function assertQuotationAllowed(leadId, action = 'create') {
  const c = db.prepare('SELECT stage FROM sales_workflow_cases WHERE lead_id=?').get(String(leadId || ''));
  if (!c) return null; // Preserve the existing workflow for legacy opportunities.
  const ok = action === 'create' ? c.stage === 'quotation_preparation'
    : ['quotation_preparation', 'quotation_approval'].includes(c.stage);
  if (!ok) fail(409, `This opportunity is ${STAGES[c.stage] || c.stage}. A Sales Manager must approve it for quotation preparation first.`, 'SALES_WORKFLOW_STAGE_BLOCK');
  return c;
}
function quotationCreated(user, leadId, quotationId) {
  const c = db.prepare('SELECT * FROM sales_workflow_cases WHERE lead_id=?').get(String(leadId || ''));
  if (!c) return;
  const q = db.prepare('SELECT approval_status FROM quotations WHERE id=? AND lead_id=?').get(quotationId, leadId);
  if (!q) return;
  const next = q.approval_status === 'pending' ? 'quotation_approval' : 'quotation_preparation';
  const now = Date.now();
  db.prepare('UPDATE sales_workflow_cases SET stage=?,stage_owner_id=?,linked_quote_id=?,updated_at=?,version=version+1 WHERE lead_id=?').run(next, leadId ? db.prepare('SELECT owner_id FROM leads WHERE id=?').get(leadId)?.owner_id : null, quotationId, now, leadId);
  event(user, leadId, 'quotation_created', c.stage, next, null, { quotation_id: quotationId, approval_status: q.approval_status });
}
function quotationSent(user, quotationId) {
  const q = db.prepare('SELECT id,lead_id,approval_status FROM quotations WHERE id=?').get(quotationId); if (!q) return;
  const c = db.prepare('SELECT * FROM sales_workflow_cases WHERE lead_id=?').get(q.lead_id); if (!c) return;
  if (!['quotation_preparation', 'quotation_approval'].includes(c.stage)) fail(409, `This opportunity is ${STAGES[c.stage] || c.stage} and cannot send a quotation at this stage.`, 'SALES_WORKFLOW_STAGE_BLOCK');
  if (['pending', 'rejected', 'clarification_requested'].includes(q.approval_status)) fail(409, 'Quotation approval is still pending.', 'QUOTATION_APPROVAL_REQUIRED');
  const now = Date.now(); const owner = db.prepare('SELECT owner_id FROM leads WHERE id=?').get(q.lead_id)?.owner_id || user.id;
  db.prepare("UPDATE sales_workflow_cases SET stage='customer_negotiation',stage_owner_id=?,linked_quote_id=?,updated_at=?,version=version+1 WHERE lead_id=?").run(owner, q.id, now, q.lead_id);
  event(user, q.lead_id, 'quotation_sent', c.stage, 'customer_negotiation', null, { quotation_id: q.id });
}
function customerResponseSaved(user, quotationId, response) {
  const q = db.prepare('SELECT id,lead_id,status FROM quotations WHERE id=?').get(quotationId); if (!q) return;
  const c = db.prepare('SELECT * FROM sales_workflow_cases WHERE lead_id=?').get(q.lead_id); if (!c) return;
  const raw = String(response || '').toLowerCase().replace(/[ -]/g, '_');
  const next = raw === 'accepted' || q.status === 'accepted' ? 'awaiting_customer_po' : raw === 'rejected' || q.status === 'rejected' ? 'rejected' : 'customer_negotiation';
  const now = Date.now(); const owner = db.prepare('SELECT owner_id FROM leads WHERE id=?').get(q.lead_id)?.owner_id || user.id;
  db.prepare('UPDATE sales_workflow_cases SET stage=?,stage_owner_id=?,linked_quote_id=?,updated_at=?,version=version+1 WHERE lead_id=?').run(next, owner, q.id, now, q.lead_id);
  event(user, q.lead_id, 'customer_response', c.stage, next, null, { quotation_id: q.id, response: raw });
}
function assertOrderCanBeCreated(quotationId, body, file, files) {
  const q = db.prepare('SELECT * FROM quotations WHERE id=?').get(quotationId); if (!q) return null;
  const c = db.prepare('SELECT * FROM sales_workflow_cases WHERE lead_id=?').get(q.lead_id); if (!c) return null;
  if (c.stage !== 'awaiting_customer_po') fail(409, `This opportunity is ${STAGES[c.stage] || c.stage}; an accepted quotation and customer PO are required first.`, 'SALES_WORKFLOW_STAGE_BLOCK');
  const poDate = body?.customer_po_date; const uploaded = file || (files && files[0]);
  if (!clean(body?.customer_po_number, 80) || !poDate || !uploaded) fail(400, 'For this governed opportunity, enter the customer PO number and date and attach the PO document before creating the order.', 'CUSTOMER_PO_REQUIRED');
  return c;
}
function orderCreated(user, leadId, orderId) {
  const c = db.prepare('SELECT * FROM sales_workflow_cases WHERE lead_id=?').get(leadId); if (!c) return;
  if (c.stage === 'accounts_verification' && c.linked_order_id === orderId) return;
  if (c.stage !== 'awaiting_customer_po') fail(409, `This opportunity is ${STAGES[c.stage] || c.stage}; customer PO hand-off is not ready.`, 'SALES_WORKFLOW_STAGE_BLOCK');
  const now = Date.now(); db.prepare("UPDATE sales_workflow_cases SET stage='accounts_verification',stage_owner_id=NULL,linked_order_id=?,updated_at=?,version=version+1 WHERE lead_id=?").run(orderId, now, leadId);
  event(user, leadId, 'customer_po_received', c.stage, 'accounts_verification', null, { order_id: orderId });
  const accounts = db.prepare("SELECT id FROM users WHERE is_active=1 AND tier='accounts'").all();
  accounts.forEach((a) => notify(a.id, leadId, 'Order awaiting Accounts verification', `Order ${orderId} needs financial/document verification.`, `workflow:${leadId}:accounts:${now}:${a.id}`));
}
function orderFinanciallyCleared(user, orderId) {
  const o = db.prepare('SELECT id,lead_id FROM orders WHERE id=?').get(orderId); if (!o) return;
  const c = db.prepare('SELECT * FROM sales_workflow_cases WHERE lead_id=?').get(o.lead_id); if (!c) return;
  if (c.stage !== 'accounts_verification') return;
  const now = Date.now(); const owner = db.prepare('SELECT owner_id FROM leads WHERE id=?').get(o.lead_id)?.owner_id || null;
  db.prepare("UPDATE sales_workflow_cases SET stage='order_confirmation',stage_owner_id=?,accounts_review_json=?,updated_at=?,version=version+1 WHERE lead_id=?").run(owner, JSON.stringify({ decision: 'verified', reviewed_by: user.id, reviewed_at: now, note: 'Financial clearance verified in existing Accounts workflow.' }), now, o.lead_id);
  event(user, o.lead_id, 'accounts_verified', c.stage, 'order_confirmation', null, { order_id: o.id });
}
function orderClearanceWithdrawn(user, orderId, reason) {
  const o = db.prepare('SELECT id,lead_id FROM orders WHERE id=?').get(orderId); if (!o) return;
  const c = db.prepare('SELECT * FROM sales_workflow_cases WHERE lead_id=?').get(o.lead_id); if (!c || c.stage !== 'order_confirmation') return;
  const now = Date.now();
  db.prepare("UPDATE sales_workflow_cases SET stage='accounts_verification',stage_owner_id=NULL,accounts_review_json=?,updated_at=?,version=version+1 WHERE lead_id=?").run(JSON.stringify({ decision: 'clearance_withdrawn', reason: clean(reason, 500), changed_by: user.id, changed_at: now }), now, o.lead_id);
  event(user, o.lead_id, 'accounts_clearance_withdrawn', c.stage, 'accounts_verification', reason, { order_id: o.id });
}
function assertOrderConfirmation(order) {
  const c = order && db.prepare('SELECT stage FROM sales_workflow_cases WHERE lead_id=?').get(order.lead_id);
  if (!c) return; // existing orders continue through the current order-release policy.
  if (c.stage !== 'order_confirmation') fail(409, `The opportunity is ${STAGES[c.stage] || c.stage}. Accounts verification must be complete before order confirmation.`, 'SALES_WORKFLOW_STAGE_BLOCK');
}
function orderConfirmed(user, order) {
  const c = db.prepare('SELECT * FROM sales_workflow_cases WHERE lead_id=?').get(order.lead_id); if (!c) return;
  const now = Date.now(); db.prepare("UPDATE sales_workflow_cases SET stage='production_handover',stage_owner_id=NULL,updated_at=?,version=version+1 WHERE lead_id=?").run(now, order.lead_id);
  event(user, order.lead_id, 'order_confirmed_handover', c.stage, 'production_handover', null, { order_id: order.id });
}

module.exports = { STAGES, getCase, getConfig, queue, detail, saveQualification, submitHot, updateCase, saveConfig, saveQualificationAndSubmit,
  evaluatorOptions, assertQuotationAllowed, quotationCreated, quotationSent, customerResponseSaved, assertOrderCanBeCreated, orderCreated, orderFinanciallyCleared,
  orderClearanceWithdrawn, assertOrderConfirmation, orderConfirmed };
