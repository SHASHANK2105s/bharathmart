'use strict';

// Separate least-privilege demo workspace over the existing CRM leads, activities, tasks and hand-off service.
const db = require('../db');
const workflow = require('./sales-opportunity-workflow');
const leadsRoute = require('../routes/leads');
const { audit } = require('../routes/audit-log');

const SUPER = (u) => !!u && (u.role === 'admin' || u.tier === 'super_admin');
const fail = (status, message, code) => { const e = new Error(message); e.status = status; if (code) e.code = code; throw e; };
const clean = (v, n = 1000) => String(v == null ? '' : v).trim().slice(0, n);
const parse = (v, d = null) => { try { return v ? JSON.parse(v) : d; } catch (_) { return d; } };
const isoDay = (ms) => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
let ready = false;
function ensure() {
  if (ready) return;
  db.exec(`CREATE TABLE IF NOT EXISTS sales_opportunity_requests (
    id TEXT PRIMARY KEY, lead_id TEXT NOT NULL, request_type TEXT NOT NULL CHECK(request_type IN ('quotation','field_visit')),
    status TEXT NOT NULL DEFAULT 'pending', payload_json TEXT NOT NULL, created_by INTEGER NOT NULL, reviewed_by INTEGER,
    review_reason TEXT, linked_reference TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
    FOREIGN KEY(lead_id) REFERENCES leads(id), FOREIGN KEY(created_by) REFERENCES users(id), FOREIGN KEY(reviewed_by) REFERENCES users(id));
    CREATE INDEX IF NOT EXISTS idx_sales_opportunity_requests_lead ON sales_opportunity_requests(lead_id,request_type,created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sales_opportunity_requests_status ON sales_opportunity_requests(status,request_type,created_at DESC);`);
  ready = true;
}
function isStateHeadFor(user, lead) { return user?.tier === 'state_head' && String(user.state || '').trim().toLowerCase() === String(lead?.state || '').trim().toLowerCase(); }
function canReadLead(user, lead) {
  if (!lead) return false;
  if (SUPER(user)) return true;
  if (user?.tier === 'sales_opportunity') {
    if (Number(lead.owner_id) === Number(user.id)) return true;
    const c = db.prepare('SELECT submitted_snapshot_json FROM sales_workflow_cases WHERE lead_id=?').get(lead.id);
    const snapshot = parse(c?.submitted_snapshot_json, {});
    return Number(snapshot?.lead?.owner_id) === Number(user.id) && Number(snapshot?.submitted_by) === Number(user.id);
  }
  if (isStateHeadFor(user, lead)) return true;
  return false;
}
function leadFor(user, leadId, { ownerOnly = false } = {}) {
  const lead = db.prepare('SELECT * FROM leads WHERE id=?').get(String(leadId || ''));
  if (!canReadLead(user, lead) || (ownerOnly && Number(lead.owner_id) !== Number(user.id))) fail(404, 'Enquiry not found in your permitted work list');
  return lead;
}
function assertEmployee(user) { if (user?.tier !== 'sales_opportunity') fail(403, 'This action is for Sales Opportunity employees only'); }
function stateHeadFor(state) { return db.prepare(`SELECT id,name FROM users WHERE tier='state_head' AND is_active=1 AND lower(trim(COALESCE(state,'')))=lower(trim(?)) ORDER BY id LIMIT 1`).get(state || ''); }
function ensureCaseFor(lead, user) { return workflow.saveQualification(user, lead.id, {}); }
function caseRowsFor(user) {
  const rows = workflow.queue(user).cases;
  if (user.tier !== 'sales_opportunity') return rows;
  const eligible = workflow.queue(user).eligible;
  return [...eligible, ...rows];
}
function enquiries(user) {
  if (user.tier === 'sales_opportunity') {
    const rows = db.prepare(`SELECT l.*,u.name owner_name FROM leads l LEFT JOIN users u ON u.id=l.owner_id WHERE l.owner_id=? AND l.status NOT IN ('won','lost') ORDER BY COALESCE(l.callback_at,l.created_at) DESC`).all(user.id);
    const supported = db.prepare(`SELECT l.*,u.name owner_name FROM sales_workflow_cases c JOIN leads l ON l.id=c.lead_id LEFT JOIN users u ON u.id=l.owner_id WHERE json_extract(c.submitted_snapshot_json,'$.submitted_by')=? AND l.owner_id<>? ORDER BY c.updated_at DESC`).all(user.id, user.id);
    return [...rows, ...supported].map((lead) => ({ ...lead, workflow: workflow.getCase(lead.id) }));
  }
  if (user.tier === 'state_head') {
    return db.prepare(`SELECT l.*,u.name owner_name FROM sales_workflow_cases c JOIN leads l ON l.id=c.lead_id LEFT JOIN users u ON u.id=l.owner_id WHERE c.stage_owner_id=? AND lower(trim(COALESCE(l.state,'')))=lower(trim(?)) ORDER BY c.updated_at DESC`).all(user.id, user.state || '').map((lead) => ({ ...lead, workflow: workflow.getCase(lead.id) }));
  }
  if (SUPER(user)) return db.prepare(`SELECT l.*,u.name owner_name FROM sales_workflow_cases c JOIN leads l ON l.id=c.lead_id LEFT JOIN users u ON u.id=l.owner_id ORDER BY c.updated_at DESC LIMIT 500`).all().map((lead) => ({ ...lead, workflow: workflow.getCase(lead.id) }));
  fail(403, 'This panel is for Sales Opportunity employees, the State Head and Super Admin');
}
function tasksFor(user) {
  if (user.tier === 'sales_opportunity') return db.prepare(`SELECT t.*,l.name customer_name,l.company,l.city,l.state FROM tasks t JOIN leads l ON l.id=t.lead_id WHERE t.owner_id=? AND t.status IN ('open','scheduled','overdue') ORDER BY COALESCE(t.due_at,t.created_at)`).all(user.id);
  if (user.tier === 'state_head') return db.prepare(`SELECT t.*,l.name customer_name,l.company,l.city,l.state FROM tasks t JOIN leads l ON l.id=t.lead_id WHERE lower(trim(COALESCE(l.state,'')))=lower(trim(?)) AND t.status IN ('open','scheduled','overdue') ORDER BY COALESCE(t.due_at,t.created_at)`).all(user.state || '');
  if (SUPER(user)) return db.prepare(`SELECT t.*,l.name customer_name,l.company,l.city,l.state FROM tasks t JOIN leads l ON l.id=t.lead_id WHERE t.status IN ('open','scheduled','overdue') ORDER BY COALESCE(t.due_at,t.created_at) LIMIT 500`).all();
  return [];
}
function requestsFor(user) {
  ensure();
  const rows = db.prepare(`SELECT r.*,l.name customer_name,l.company,l.city,l.state,l.owner_id FROM sales_opportunity_requests r JOIN leads l ON l.id=r.lead_id ORDER BY r.created_at DESC LIMIT 1000`).all();
  return rows.filter((r) => {
    if (SUPER(user)) return true;
    if (user.tier === 'sales_opportunity') return Number(r.created_by) === Number(user.id) || (Number(r.owner_id) === Number(user.id));
    return isStateHeadFor(user, r) && ['pending','returned_for_clarification'].includes(r.status);
  }).map((r) => ({ ...r, payload: parse(r.payload_json, {}), payload_json: undefined }));
}
function dashboard(user) {
  const list = enquiries(user);
  const tasks = tasksFor(user); const reqs = requestsFor(user); const today = isoDay(Date.now());
  const mine = list.filter((x) => Number(x.owner_id) === Number(user.id));
  const classified = { hot: 0, warm: 0, cold: 0, follow_up_required: 0 };
  list.forEach((l) => { const c = workflow.getCase(l.id); const key = String(c?.qualification?.customer_interest || '').toLowerCase().replace(/[ -]/g, '_'); if (Object.hasOwn(classified,key)) classified[key]++; });
  const pendingHandover = list.filter((l) => ['state_head_review','state_head_visit'].includes(l.workflow?.stage)).length;
  return {
    my_assigned_enquiries: user.tier === 'sales_opportunity' ? mine.length : 0,
    new_enquiries: mine.filter((l) => l.status === 'new').length,
    followups_due_today: tasks.filter((t) => t.due_at && isoDay(Number(t.due_at)) === today).length,
    overdue_followups: tasks.filter((t) => Number(t.due_at) < Date.now() || t.status === 'overdue').length,
    classified,
    pending_quotation_requests: reqs.filter((r) => r.request_type === 'quotation' && ['pending','returned_for_clarification'].includes(r.status)).length,
    pending_field_visit_requests: reqs.filter((r) => r.request_type === 'field_visit' && ['pending','returned_for_clarification'].includes(r.status)).length,
    hot_leads_sent_to_state_head: pendingHandover,
    returned_for_clarification: list.filter((l) => l.workflow?.state_review?.decision === 'returned' || l.workflow?.state_review?.decision === 'more_information_required').length,
    accepted_by_state_head: list.filter((l) => l.workflow?.state_review?.decision === 'accepted_for_review').length,
  };
}
function createRequest(user, body = {}) {
  assertEmployee(user); ensure();
  const lead = leadFor(user, body.lead_id, { ownerOnly: true });
  const type = String(body.request_type || '');
  if (!['quotation','field_visit'].includes(type)) fail(400, 'Choose a quotation or field visit request');
  const payload = type === 'quotation' ? {
    machine_code: clean(body.machine_code, 80), custom_machine: body.custom_machine === true || body.custom_machine === 'true',
    requirements: clean(body.requirements, 1800), requested_by_customer: body.requested_by_customer === true || body.requested_by_customer === 'true',
  } : {
    reason: clean(body.reason, 500), location: clean(body.location, 400), preferred_date: clean(body.preferred_date, 20),
    purpose: clean(body.purpose, 300), requirements_to_check: clean(body.requirements_to_check, 1000), remarks: clean(body.remarks, 1000),
  };
  if (type === 'quotation' && !payload.custom_machine && payload.machine_code) {
    const item = db.prepare('SELECT product_code FROM product_price_list WHERE product_code=? AND is_active=1').get(payload.machine_code);
    if (!item) fail(400, 'Choose an active machine from the approved price list, or mark this as a custom-machine requirement');
  }
  if (type === 'quotation' && !payload.machine_code && !payload.custom_machine) fail(400, 'Choose a price-list machine or mark the request as custom');
  if (type === 'field_visit' && (!payload.reason || !payload.location || !/^\d{4}-\d{2}-\d{2}$/.test(payload.preferred_date) || !payload.purpose)) fail(400, 'Enter the visit reason, location, preferred date and purpose');
  if (type === 'quotation' && !payload.requested_by_customer) fail(400, 'Confirm that the customer requested a quotation');
  const id = `SOR-${Date.now()}-${Math.floor(Math.random()*10000)}`; const now = Date.now(); const head = stateHeadFor(lead.state);
  db.prepare(`INSERT INTO sales_opportunity_requests(id,lead_id,request_type,status,payload_json,created_by,created_at,updated_at) VALUES(?,?,?,'pending',?,?,?,?)`)
    .run(id, lead.id, type, JSON.stringify(payload), user.id, now, now);
  audit(user.id, `sales_opportunity_${type}_requested`, 'sales_opportunity_request', id, { lead_id: lead.id, request_type: type });
  if (head) require('../routes/notifications').insertNotification('lead_customer_responded', 0, { entity_id: id, lead_id: lead.id, user_id: head.id, title: `${type === 'quotation' ? 'Quotation' : 'Field visit'} request needs review`, message: `${lead.company || lead.name} · ${lead.city || ''}, ${lead.state || ''}` });
  return { id, status: 'pending', message: `Request sent for authorised review${head ? '' : '; no active State Head is configured for this state'}` };
}
function reviewRequest(user, requestId, body = {}) {
  ensure(); const row = db.prepare(`SELECT r.*,l.state,l.name,l.company,l.owner_id FROM sales_opportunity_requests r JOIN leads l ON l.id=r.lead_id WHERE r.id=?`).get(String(requestId));
  if (!row) fail(404, 'Request not found');
  if (!SUPER(user) && !isStateHeadFor(user, row)) fail(403, 'Only the State Head for this enquiry or Super Admin can review this request');
  if (!['pending','returned_for_clarification'].includes(row.status)) fail(409, 'This request has already been reviewed');
  const decision = String(body.decision || ''); const reason = clean(body.reason, 500); const now = Date.now(); let status;
  if (decision === 'return' && reason.length >= 5) status = 'returned_for_clarification';
  else if (decision === 'reject' && reason.length >= 5) status = 'rejected';
  else if (row.request_type === 'quotation' && decision === 'approve' && reason.length >= 3) status = 'approved_for_authorised_quote';
  else if (row.request_type === 'field_visit' && decision === 'schedule' && reason.length >= 3) status = 'scheduled';
  else fail(400, 'Choose a valid decision and give a reason');
  let linked = null;
  if (status === 'scheduled') {
    const payload = parse(row.payload_json, {}); const date = clean(body.date, 10); const time = clean(body.time, 5);
    const location = clean(body.location || payload.location, 400); const purpose = clean(body.purpose || payload.purpose, 300);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time) || !location || !purpose) fail(400, 'Enter the approved visit date, time, location and purpose');
    linked = `SV-${Date.now()}-${Math.floor(Math.random()*10000)}`;
    db.prepare(`INSERT INTO service_visits(id,lead_id,item,scheduled_date,owner_id,status,diagnosis_notes,created_at,updated_at) VALUES(?,?,? ,?,?,'upcoming',?,?,?)`)
      .run(linked, row.lead_id, 'Pre-sales customer visit', date, user.id, JSON.stringify({ time, location, purpose, request_id: row.id, visit_role: 'state_head' }), now, now);
  }
  db.prepare('UPDATE sales_opportunity_requests SET status=?,reviewed_by=?,review_reason=?,linked_reference=?,updated_at=? WHERE id=?')
    .run(status, user.id, reason, linked, now, row.id);
  audit(user.id, 'sales_opportunity_request_reviewed', 'sales_opportunity_request', row.id, { lead_id: row.lead_id, request_type: row.request_type, previous_status: row.status, new_status: status, reason, linked_reference: linked });
  if (row.created_by) require('../routes/notifications').insertNotification('lead_customer_responded', 0, { entity_id: row.id, lead_id: row.lead_id, user_id: row.created_by, title: 'Your request was reviewed', message: `${status.replace(/_/g,' ')}: ${reason}` });
  return { id: row.id, status, linked_reference: linked };
}
function assignDemoLead(user, body = {}) {
  if (!SUPER(user)) fail(403, 'Only Super Admin can assign a lead to this demo panel');
  const lead = db.prepare('SELECT * FROM leads WHERE id=?').get(String(body.lead_id || ''));
  if (!lead || ['won','lost'].includes(lead.status)) fail(404, 'Open enquiry not found');
  const employee = db.prepare(`SELECT id,name,tier,state,is_active FROM users WHERE id=?`).get(Number(body.employee_id));
  if (!employee || employee.tier !== 'sales_opportunity' || Number(employee.is_active) !== 1) fail(400, 'Choose an active Sales Opportunity employee');
  if (String(employee.state || '').toLowerCase() !== String(lead.state || '').toLowerCase()) fail(403, 'The employee and enquiry must be in the same state');
  const reason = clean(body.reason, 500); if (reason.length < 5) fail(400, 'Give a reason for assigning this enquiry');
  const previous = lead.owner_id; const now = Date.now();
  db.transaction(() => {
    db.prepare('UPDATE leads SET previous_owner_id=owner_id,owner_id=?,assigned_at=?,status=CASE WHEN status=\'new\' THEN \'assigned\' ELSE status END WHERE id=?').run(employee.id, now, lead.id);
    leadsRoute.recordAssignment(lead.id, previous, employee.id, lead.state, reason, 'manual_demo_panel', user.id, 'Sales Opportunity demo assignment');
    audit(user.id, 'sales_opportunity_lead_assigned', 'lead', lead.id, { previous_owner_id: previous, new_owner_id: employee.id, reason });
  })();
  return { lead_id: lead.id, owner_id: employee.id, owner_name: employee.name };
}
function detail(user, leadId) {
  const lead = leadFor(user, leadId); const c = workflow.getCase(lead.id);
  const activities = db.prepare(`SELECT id,event_type,channel,notes,metadata,created_at,user_id FROM lead_activity_events WHERE lead_id=? ORDER BY created_at DESC LIMIT 100`).all(lead.id);
  const tasks = db.prepare(`SELECT * FROM tasks WHERE lead_id=? ORDER BY COALESCE(due_at,created_at) DESC`).all(lead.id);
  const requests = requestsFor(user).filter((r) => r.lead_id === lead.id);
  const quote = c?.linked_quote_id ? db.prepare('SELECT id,status,approval_status,created_at,total_amount FROM quotations WHERE id=? AND lead_id=?').get(c.linked_quote_id, lead.id) : null;
  return { lead, workflow: c, activities, followups: tasks, requests, quotation: quote || null };
}
function saveClassification(user, leadId, body = {}) {
  assertEmployee(user); const lead = leadFor(user, leadId, { ownerOnly: true });
  const classification = String(body.classification || '').trim().toLowerCase().replace(/[ -]/g, '_');
  const allowed = ['hot','warm','cold','not_interested','follow_up_required']; const reason = clean(body.reason, 800);
  if (!allowed.includes(classification)) fail(400, 'Choose Hot, Warm, Cold, Not Interested or Follow-up Required');
  if (reason.length < 5) fail(400, 'Add a short reason for this lead classification');
  const old = db.prepare('SELECT qualification_json,stage FROM sales_workflow_cases WHERE lead_id=?').get(lead.id);
  if (old && old.stage !== 'qualification') fail(409, 'This lead is with the State Head; request a clarification before changing its classification');
  const qualification = parse(old?.qualification_json, {}) || {};
  qualification.customer_interest = classification;
  qualification.classification_reason = reason;
  if (classification === 'hot') qualification.reason_hot = reason;
  const now = Date.now();
  db.transaction(() => {
    db.prepare(`INSERT INTO sales_workflow_cases(lead_id,stage,stage_owner_id,qualification_json,created_at,updated_at)
      VALUES(?,'qualification',?,?,?,?) ON CONFLICT(lead_id) DO UPDATE SET qualification_json=excluded.qualification_json,updated_at=excluded.updated_at,version=sales_workflow_cases.version+1`)
      .run(lead.id, lead.owner_id || user.id, JSON.stringify(qualification), old ? now : now, now);
    db.prepare(`INSERT INTO sales_workflow_events(lead_id,actor_id,action,previous_stage,new_stage,reason,data_json,created_at) VALUES(?,?,?,?,?,?,?,?)`)
      .run(lead.id, user.id, 'lead_classified', old?.stage || 'qualification', old?.stage || 'qualification', reason, JSON.stringify({ classification }), now);
    if (classification === 'not_interested') {
      db.prepare(`UPDATE leads SET status='lost',loss_reason=? WHERE id=?`).run(reason, lead.id);
      if (lead.status !== 'lost') { leadsRoute.auditStage(user, lead, 'lost', reason, 'classification'); leadsRoute.closeOpenFollowUps(lead.id, user.id, 'Enquiry closed: not interested'); }
    }
    audit(user.id, 'sales_opportunity_lead_classified', 'lead', lead.id, { previous: parse(old?.qualification_json, {})?.customer_interest || null, classification, reason });
  })();
  return workflow.getCase(lead.id);
}
function assignableLeads(user) {
  if (!SUPER(user)) fail(403, 'Only Super Admin can view demo-panel assignment options');
  return db.prepare(`SELECT id,name,company,state,city,status,owner_id,source,product,created_at FROM leads WHERE status NOT IN ('won','lost') ORDER BY created_at DESC LIMIT 500`).all();
}
function assignableEmployees(user) {
  if (!SUPER(user)) fail(403, 'Only Super Admin can view Sales Opportunity employees');
  return db.prepare(`SELECT id,name,state,branch,is_active,availability_status FROM users WHERE tier='sales_opportunity' AND is_active=1 ORDER BY name`).all();
}
function activities(user) {
  let rows = db.prepare(`SELECT a.*,l.name customer_name,l.company,l.city,l.state,l.owner_id FROM lead_activity_events a JOIN leads l ON l.id=a.lead_id ORDER BY a.created_at DESC LIMIT 1000`).all();
  if (user.tier === 'sales_opportunity') rows = rows.filter((a) => canReadLead(user, { ...a, id: a.lead_id }));
  else if (user.tier === 'state_head') rows = rows.filter((a) => isStateHeadFor(user, a));
  else if (!SUPER(user)) fail(403, 'Activity history is not available for this role');
  return rows;
}
function productOptions(user) {
  if (!['sales_opportunity','state_head'].includes(user?.tier) && !SUPER(user)) fail(403, 'This list is not available for your role');
  return db.prepare(`SELECT product_code,product_name FROM product_price_list WHERE is_active=1 ORDER BY product_name LIMIT 500`).all();
}
module.exports = { ensure, enquiries, tasksFor, requestsFor, dashboard, detail, activities, saveClassification, createRequest, reviewRequest, assignDemoLead, assignableLeads, assignableEmployees, productOptions, canReadLead };
