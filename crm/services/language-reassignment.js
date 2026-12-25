'use strict';

// WHY: Assigns Language Barrier calls to an available, language-qualified Sales Engineer without changing lead stage (10 Dec 2026).
const db = require('../db');
const languages = require('../config/languages');
const leads = require('../routes/leads');
const assignment = require('./lead-assignment');

function coversProduct(user, product) {
  const list = String(user.assigned_products || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  return !list.length || !product || list.includes(product.trim().toLowerCase());
}
function candidates(lead, language) {
  const eligibleIds = new Set(require('../routes/leads').stateSalesStaffIds(lead.state, lead.city, lead.product));
  const users = db.prepare(`SELECT id,name,state,branch,branch_id,languages,assigned_products FROM users
    WHERE role='staff' AND tier='sales_engineer' AND is_active=1`).all()
    .filter((u) => eligibleIds.has(Number(u.id)) && languages.speaks(u, language) && (require('./assignment-policy').machineKind(lead.product) !== 'specific' || coversProduct(u, lead.product)) && Number(u.id) !== Number(lead.owner_id));
  // 23 Dec 2026 (Inside Sales audit DEF-IS-16): eligibility already follows each engineer's structured coverage (every
  // state / city / product they cover, services/assignment-policy). The extra "home state = enquiry state" filter dropped
  // engineers who cover the enquiry's state from another base, so it is gone; the same branch is still tried first.
  const branchId = Number(lead.branch_id) || null; const branch = String(lead.branch || '').trim().toLowerCase();
  const sameBranch = users.filter((u) => branchId && Number(u.branch_id) === branchId || !branchId && branch && String(u.branch || '').trim().toLowerCase() === branch);
  return { sameBranch, covering: users };
}
function selectEmployee(lead, language) {
  const { sameBranch, covering } = candidates(lead, language);
  const place = { city: lead.city, state: lead.state, pincode: lead.pincode, lat: lead.geo_lat, lng: lead.geo_lng };
  // pickLeastLoadedStaff applies availability (checked in, not on break or leave), workload and rotation.
  const from = (pool) => pool.length ? leads.pickLeastLoadedStaff(lead.owner_id, pool.map((u) => u.id), { place }) : null;
  return from(sameBranch) || from(covering) || null;
}
function notifyPending(lead, language, handoffId) {
  // 23 Dec 2026 (DEF-IS-16): a language queue is a business matter - the Super Admin, the state's State Head and Sales
  // Manager and Inside Sales are told; the IT Administrator (system work only) is not.
  const candidates = db.prepare(`SELECT id,tier,state,access_scope FROM users WHERE is_active=1 AND tier IN ('inside_sales','super_admin','state_head','sales_manager')`).all();
  const users = candidates.filter((u) => u.tier === 'super_admin' ||
    (['state_head', 'sales_manager'].includes(u.tier) && String(u.state || '').trim().toLowerCase() === String(lead.state || '').trim().toLowerCase()) ||
    (u.tier === 'inside_sales' && (u.access_scope === 'all_india' || String(u.state || '').trim().toLowerCase() === String(lead.state || '').trim().toLowerCase())));
  for (const u of users) {
    try { require('../routes/notifications').insertNotification('language_reassignment_pending', 0, { entity_id: `language-pending:${handoffId}:${u.id}`, lead_id: lead.id, user_id: u.id, due_at: Date.now(),
      title: `${language} language reassignment needs help: ${lead.name || lead.id}`, message: `No available Sales Engineer matched ${language}. The enquiry remains with its current owner until an eligible employee is available.` }); } catch (_) { /* pending row remains the source of truth */ }
  }
}
function complete(handoff, lead, employee, actorId) {
  const now = Date.now(); const previous = lead.owner_id;
  let taskId = null;
  const transaction = db.transaction(() => {
    const freshHandoff = db.prepare("SELECT * FROM lead_language_handoffs WHERE id=? AND status='pending'").get(handoff.id);
    const freshLead = db.prepare("SELECT * FROM leads WHERE id=? AND status NOT IN ('won','lost','closed','converted')").get(lead.id);
    const currentEmployee = freshLead && assignment.target(freshLead, employee.id);
    if (!freshHandoff || !freshLead || !currentEmployee || !languages.speaks(db.prepare('SELECT id,languages FROM users WHERE id=?').get(employee.id), handoff.language)) return false;
    taskId = db.prepare("SELECT id FROM tasks WHERE lead_id=? AND type='Follow-up Call' AND status IN ('open','scheduled','overdue') ORDER BY COALESCE(updated_at,created_at) DESC LIMIT 1").get(lead.id)?.id || null;
    // Preserve lead status/qualification and all prior customer records; only the assigned owner and next callback change.
    const assigned = assignment.applyInTransaction(freshLead, currentEmployee, { now, expectedOwnerId: freshLead.owner_id,
      method: 'auto', actorId: actorId || null, historyReason: 'language_handover', detail: `Customer speaks ${handoff.language}`,
      reassignmentType: 'LANGUAGE_HANDOVER', keepSla: true, status: freshLead.status });
    if (!assigned.assigned) return false;
    db.prepare('UPDATE leads SET preferred_language=?,callback_at=? WHERE id=?').run(handoff.language, now, lead.id);
    db.prepare("UPDATE tasks SET owner_id=?,updated_at=? WHERE lead_id=? AND status IN ('open','scheduled','overdue')").run(employee.id, now, lead.id);
    const dueDate = new Date(now + 5.5 * 3600000).toISOString().slice(0,10);
    if (taskId) db.prepare("UPDATE tasks SET due_date=?,due_at=?,owner_id=?,notes=?,status='scheduled',updated_at=? WHERE id=?")
      .run(dueDate, now, employee.id, `Follow up: call in ${handoff.language}`, now, taskId);
    else {
      const id = db.nextSequentialId('tasks', 'TSK-');
      db.prepare(`INSERT INTO tasks (id,lead_id,type,owner_id,due_date,due_at,notes,next_action,status,created_at,updated_at)
        VALUES (?,?,'Follow-up Call',?,?,?,?,'Call customer in preferred language','scheduled',?,?)`).run(id, lead.id, employee.id, dueDate, now, `Follow up: call in ${handoff.language}`, now, now);
    }
    const handoffUpdated = db.prepare("UPDATE lead_language_handoffs SET status='reassigned',new_owner_id=?,resolved_at=? WHERE id=? AND status='pending'").run(employee.id, now, handoff.id);
    if (!handoffUpdated.changes) return false;
    db.prepare('INSERT INTO lead_actions (lead_id,user_id,type,notes,created_at,disposition) VALUES (?,?,?,?,?,?)')
      .run(lead.id, actorId || handoff.requested_by || employee.id, 'note', `Language barrier: customer speaks ${handoff.language}. Handed to ${employee.name || 'another Sales Engineer'}.${handoff.reason ? ` Note: ${handoff.reason}` : ''}`, now + 1, 'language_barrier');
    return true;
  }).immediate();
  if (!transaction) return { ok: false, status: 'pending', message: 'The lead or employee changed before the handover could be saved.' };
  try { require('../routes/notifications').insertNotification('language_handover', 0, { entity_id: `${lead.id}:${employee.id}`, lead_id: lead.id, user_id: employee.id, due_at: now,
    title: `Call in ${handoff.language}: ${lead.name || lead.id}`, message: `You are now responsible for enquiry ${lead.id}${lead.company ? ` (${lead.company})` : ''}. The customer speaks ${handoff.language}; call-back due now.${handoff.reason ? ` Note: ${handoff.reason}` : ''}` }); } catch (_) { /* assignment remains authoritative */ }
  try { require('../routes/audit-log').audit(actorId || handoff.requested_by || employee.id, 'language_handover', 'lead', lead.id, { language: handoff.language, from: previous, to: employee.id, task_id: taskId || null, method: 'automatic' }); } catch (_) {}
  const followup = db.prepare("SELECT id FROM tasks WHERE lead_id=? AND type='Follow-up Call' AND status IN ('open','scheduled','overdue') ORDER BY COALESCE(updated_at,created_at) DESC LIMIT 1").get(lead.id);
  return { ok: true, language: handoff.language, handed_to: employee.id, handed_to_name: employee.name || null, task_id: followup?.id || null, status: 'reassigned' };
}
function request(user, leadId, language, note) {
  const lead = db.prepare('SELECT * FROM leads WHERE id=?').get(String(leadId));
  if (!lead) return { status: 404, error: 'Lead not found' };
  if (!leads.isLeadVisible || !leads.isLeadVisible(lead, user)) return { status: 403, error: 'This lead is outside your access scope' };
  if (['won','lost'].includes(lead.status)) return { status: 409, error: 'This enquiry is closed.' };
  const canonical = languages.canonicalLanguage(language);
  if (!canonical) return { status: 400, error: 'Choose the language the customer speaks.' };
  const pending = db.prepare("SELECT * FROM lead_language_handoffs WHERE lead_id=? AND status='pending'").get(lead.id);
  if (pending) return { status: 202, pending: true, language: pending.language, message: `This enquiry is already waiting for a ${pending.language}-speaking Sales Engineer.` };
  const current = db.prepare('SELECT id,name,languages FROM users WHERE id=?').get(lead.owner_id);
  if (current && languages.speaks(current, canonical)) return { status: 200, already_assigned: true, language: canonical, handed_to: current.id, handed_to_name: current.name, message: `The current Sales Engineer already speaks ${canonical}.` };
  const why = String(note || '').trim().replace(/[<>]/g, '').slice(0, 300); const now = Date.now();
  const employee = selectEmployee(lead, canonical);
  if (!employee) {
    const info = db.prepare(`INSERT INTO lead_language_handoffs (lead_id,language,status,requested_by,previous_owner_id,reason,requested_at)
      VALUES (?,?,'pending',?,?,?,?)`).run(lead.id, canonical, user.id, lead.owner_id || null, why || null, now);
    db.prepare('UPDATE leads SET preferred_language=? WHERE id=?').run(canonical, lead.id);
    notifyPending(lead, canonical, Number(info.lastInsertRowid));
    try { require('../routes/audit-log').audit(user.id, 'language_reassignment_pending', 'lead', lead.id, { language: canonical, reason: why || null }); } catch (_) {}
    return { status: 202, pending: true, language: canonical, message: `No available Sales Engineer speaks ${canonical}. The enquiry is in the reassignment queue; it has not changed owner or sales stage.` };
  }
  const info = db.prepare(`INSERT INTO lead_language_handoffs (lead_id,language,status,requested_by,previous_owner_id,reason,requested_at)
    VALUES (?,?,'pending',?,?,?,?)`).run(lead.id, canonical, user.id, lead.owner_id || null, why || null, now);
  db.prepare('UPDATE leads SET preferred_language=? WHERE id=?').run(canonical, lead.id);
  const result = complete({ id: Number(info.lastInsertRowid), language: canonical, requested_by: user.id, reason: why }, lead, employee, user.id);
  return { ...result, status: 200 };
}
function retryPending() {
  const rows = db.prepare("SELECT * FROM lead_language_handoffs WHERE status='pending' ORDER BY requested_at LIMIT 200").all(); let reassigned = 0;
  for (const h of rows) {
    const lead = db.prepare('SELECT * FROM leads WHERE id=? AND status NOT IN (\'won\',\'lost\')').get(h.lead_id); if (!lead) continue;
    const employee = selectEmployee(lead, h.language); if (!employee) continue;
    const result = complete(h, lead, employee, null); if (result.ok) reassigned++;
  }
  return reassigned;
}
function listPending(user) {
  const leadsVisible = require('../routes/leads').isLeadVisible;
  return db.prepare(`SELECT h.*,l.name,l.company,l.phone,l.city,l.state,l.branch,l.product,u.name AS owner_name,actor.name AS requested_by_name
    FROM lead_language_handoffs h JOIN leads l ON l.id=h.lead_id LEFT JOIN users u ON u.id=l.owner_id LEFT JOIN users actor ON actor.id=h.requested_by
    WHERE h.status='pending' ORDER BY h.requested_at`).all().filter((r) => leadsVisible(r, user));
}
module.exports = { request, retryPending, listPending, selectEmployee, complete };
