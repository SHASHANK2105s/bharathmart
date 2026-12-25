/**
 * Permission matrix enforcement (RBAC doc sections 1, 4, 9: "configure permissions without
 * changing code"). Edits made through PUT /api/settings/rbac-matrix must take effect on the
 * module's real endpoints, and CRM Admin must not be able to grant commercial authority.
 *
 * Each check revokes one action for one role through the API, calls the real endpoint, then
 * restores the original value and calls it again. A matrix denial is a 403 whose body names the
 * module, so it can be told apart from an ordinary scope 403. List endpoints that the CRM loads
 * on every page (GET /api/leads, GET /api/tasks) return an empty list instead of 403, so
 * revoking View hides the data without breaking the app shell.
 */

const tb = require('./_bootstrap');
tb.setup({ name: 'permission-matrix-enforcement', isolate: true });

const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const { DEFAULT_PERMISSION_MATRIX, getEffectiveDiscountPolicy } = require('../services/rbac-discount-engine');

const results = [];
let server;
function check(name, ok, detail = '') {
  results.push(Boolean(ok));
  console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`);
}

const row = (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(id);
const tokenFor = (u) => jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' });

async function call(method, route, body, user) {
  const res = await fetch(`${server.baseUrl}${route}`, {
    method,
    headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(user)}` },
    body: body == null ? undefined : JSON.stringify(body),
  });
  let data = null; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}

const matrixDenied = (r, mod) => r.status === 403 && r.body && r.body.module === mod;

async function withRevoked(admin, tier, mod, remove, fn) {
  const current = (await call('GET', '/api/settings/rbac-matrix', null, admin)).body.matrix[tier][mod] || [];
  const reduced = current.filter((a) => !remove.includes(a));
  const put = await call('PUT', '/api/settings/rbac-matrix', { matrix: { [tier]: { [mod]: reduced } } }, admin);
  if (put.status !== 200) throw new Error(`revoke PUT failed ${put.status} ${JSON.stringify(put.body)}`);
  try { return await fn(); } finally {
    await call('PUT', '/api/settings/rbac-matrix', { matrix: { [tier]: { [mod]: current } } }, admin);
  }
}

(async () => {
  try {
    const admin = row(users.admin);
    const se = row(users.rajesh);
    const bh = row(users.bhKA);
    const crmAdminId = Number(db.prepare(`INSERT INTO users (name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,created_at)
      VALUES ('PM CRM Admin','pm-crm-admin@example.invalid','x','staff','crm_admin','all_india',NULL,NULL,1,0,?)`).run(Date.now()).lastInsertRowid);
    const crmAdmin = row(crmAdminId);
    const leadId = 'ENQ-PM-0001';
    db.prepare(`INSERT INTO leads (id,name,company,phone,state,branch,source,product,status,owner_id,created_at)
      VALUES (?, 'PM Customer', 'PM Foods', '9876501111', 'Karnataka', 'Karnataka', 'Website', 'Packing Machine', 'assigned', ?, ?)`).run(leadId, se.id, Date.now());

    // The assignment check reassigns its lead, so it gets its own lead.
    const assignLeadId = 'ENQ-PM-0002';
    db.prepare(`INSERT INTO leads (id,name,company,phone,state,branch,source,product,status,owner_id,created_at)
      VALUES (?, 'PM Assign', 'PM Assign Co', '9876501112', 'Karnataka', 'Karnataka', 'Website', 'Packing Machine', 'new', NULL, ?)`).run(assignLeadId, Date.now());

    // Since 11 Dec 2026 the server refuses a Sales Engineer call log (423 SE_NOT_CHECKED_IN) before the permission
    // matrix is consulted; check the engineer in so the follow-up checks test the matrix (fixture only).
    tb.checkInToday(db, [users.rajesh]);
    server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

    // ------------------------------------------------------------- enquiries_leads
    await withRevoked(admin, 'sales_engineer', 'enquiries_leads', ['V'], async () => {
      const list = await call('GET', '/api/leads', null, se);
      const one = await call('GET', `/api/leads/${leadId}`, null, se);
      check('leads V revoked: list returns 200 with no rows (app shell keeps loading)', list.status === 200 && Array.isArray(list.body) && list.body.length === 0, `status=${list.status} rows=${Array.isArray(list.body) ? list.body.length : 'n/a'}`);
      check('leads V revoked: lead detail refused by the matrix', matrixDenied(one, 'enquiries_leads'), `status=${one.status} module=${one.body && one.body.module}`);
    });
    const listBack = await call('GET', '/api/leads', null, se);
    check('leads V restored: own lead visible again', listBack.status === 200 && listBack.body.some((l) => l.id === leadId), `rows=${listBack.body && listBack.body.length}`);

    await withRevoked(admin, 'sales_engineer', 'enquiries_leads', ['C'], async () => {
      const r = await call('POST', '/api/leads', { name: 'PM New', phone: '9876502222', company: 'PM New Co', state: 'Karnataka', source: 'Website', product: 'Packing Machine' }, se);
      check('leads C revoked: create refused by the matrix', matrixDenied(r, 'enquiries_leads'), `status=${r.status}`);
    });
    const createBack = await call('POST', '/api/leads', { name: 'PM New', phone: '9876503333', company: 'PM New Co', state: 'Karnataka', source: 'Website', product: 'Packing Machine' }, se);
    check('leads C restored: create not refused by the matrix', !matrixDenied(createBack, 'enquiries_leads'), `status=${createBack.status}`);

    await withRevoked(admin, 'sales_engineer', 'enquiries_leads', ['E'], async () => {
      const r = await call('PATCH', `/api/leads/${leadId}`, { notes: 'pm edit' }, se);
      check('leads E revoked: edit refused by the matrix', matrixDenied(r, 'enquiries_leads'), `status=${r.status}`);
    });
    const editBack = await call('PATCH', `/api/leads/${leadId}`, { notes: 'pm edit' }, se);
    check('leads E restored: edit not refused by the matrix', !matrixDenied(editBack, 'enquiries_leads'), `status=${editBack.status}`);

    // ------------------------------------------------------------- lead_assignment
    // 3 Dec 2026 (Branch Head spec): the Branch Head does not assign by default; the Super Admin grants it in the matrix
    // first, then the revoke / restore below proves the matrix is enforced both ways.
    // 4 Dec 2026 (owner's testing sheet: "reassign SE"): the Branch Head default is now View + Edit (reassign in scope).
    const byDefault = await call('POST', `/api/leads/${assignLeadId}/assign`, {}, bh);
    check('lead_assignment default: the Branch Head may reassign (View + Edit by default)', !matrixDenied(byDefault, 'lead_assignment') && JSON.stringify(DEFAULT_PERMISSION_MATRIX.branch_head.lead_assignment) === JSON.stringify(['V', 'E']), `status=${byDefault.status}`);
    const grant = await call('PUT', '/api/settings/rbac-matrix', { matrix: { branch_head: { lead_assignment: ['V', 'C', 'E', 'A'] } } }, admin);
    if (grant.status !== 200) throw new Error(`grant PUT failed ${grant.status}`);
    await withRevoked(admin, 'branch_head', 'lead_assignment', ['E', 'A', 'C'], async () => {
      const r = await call('POST', `/api/leads/${assignLeadId}/assign`, {}, bh);
      check('lead_assignment revoked: branch head assign refused by the matrix', matrixDenied(r, 'lead_assignment'), `status=${r.status}`);
    });
    const assignBack = await call('POST', `/api/leads/${assignLeadId}/assign`, {}, bh);
    check('lead_assignment restored: assign not refused by the matrix', !matrixDenied(assignBack, 'lead_assignment'), `status=${assignBack.status}`);
    await call('PUT', '/api/settings/rbac-matrix', { matrix: { branch_head: { lead_assignment: ['V', 'E'] } } }, admin); // back to the default

    // ------------------------------------------------------------- technical_data
    await withRevoked(admin, 'sales_engineer', 'technical_data', ['V', 'C', 'E'], async () => {
      const g = await call('GET', `/api/leads/${leadId}/technical-data`, null, se);
      const p = await call('POST', `/api/leads/${leadId}/technical-data`, { technical_input: 'pm spec' }, se);
      check('technical_data revoked: read and save refused by the matrix', matrixDenied(g, 'technical_data') && matrixDenied(p, 'technical_data'), `get=${g.status} post=${p.status}`);
    });
    const tdBack = await call('POST', `/api/leads/${leadId}/technical-data`, { technical_input: 'pm spec' }, se);
    check('technical_data restored: save not refused by the matrix', !matrixDenied(tdBack, 'technical_data'), `status=${tdBack.status}`);

    // ------------------------------------------------------------- calls_whatsapp_followups
    await withRevoked(admin, 'sales_engineer', 'calls_whatsapp_followups', ['V', 'C', 'E'], async () => {
      const callLog = await call('POST', `/api/leads/${leadId}/call-log`, { disposition: 'interested', remarks: 'pm' }, se);
      const tasksList = await call('GET', '/api/tasks', null, se);
      const taskNew = await call('POST', '/api/tasks', { lead_id: leadId, type: 'Follow-up Call', due_date: '2099-01-01', due_at: Date.now() + 86400000 }, se);
      const action = await call('POST', `/api/leads/${leadId}/actions`, { type: 'call', notes: 'pm' }, se);
      check('follow-ups revoked: call log, new task and action refused by the matrix',
        matrixDenied(callLog, 'calls_whatsapp_followups') && matrixDenied(taskNew, 'calls_whatsapp_followups') && matrixDenied(action, 'calls_whatsapp_followups'),
        `callLog=${callLog.status} task=${taskNew.status} action=${action.status}`);
      check('follow-ups V revoked: task list returns 200 with no rows', tasksList.status === 200 && Array.isArray(tasksList.body) && tasksList.body.length === 0, `status=${tasksList.status}`);
    });
    const taskBack = await call('POST', '/api/tasks', { lead_id: leadId, type: 'Follow-up Call', due_date: '2099-01-01', due_at: Date.now() + 86400000 }, se);
    check('follow-ups restored: task create not refused by the matrix', !matrixDenied(taskBack, 'calls_whatsapp_followups'), `status=${taskBack.status}`);

    // ------------------------------------------------------------- discount_approvals
    const seMax = Number(getEffectiveDiscountPolicy(se, { branch_or_state: 'Karnataka', transaction_type: 'machine_quotation' }).max_discount_pct) || 0;
    const q = await call('POST', '/api/quotations', { lead_id: leadId, item: 'PM-LINE', items: [{ item_name: 'PM-LINE', quantity: 1, unit_price: 100000 }], discount_pct: seMax + 1, discount_reason: 'pm test', valid_till: '2099-12-31' }, se);
    console.log(`[policy] sales_engineer max=${seMax}%; quote discount ${seMax + 1}% -> ${q.body && q.body.approval_status}/${q.body && q.body.required_approver_tier}`);
    await withRevoked(admin, 'branch_head', 'discount_approvals', ['A'], async () => {
      const r = await call('PATCH', `/api/quotations/${q.body.id}/approval`, { status: 'approved' }, bh);
      const after = db.prepare('SELECT approval_status FROM quotations WHERE id = ?').get(q.body.id);
      check('discount_approvals A revoked: branch head approval refused by the matrix, quote stays pending', matrixDenied(r, 'discount_approvals') && after.approval_status === 'pending', `status=${r.status} approval=${after.approval_status}`);
    });
    const apprBack = await call('PATCH', `/api/quotations/${q.body.id}/approval`, { status: 'approved' }, bh);
    check('discount_approvals A restored: branch head approves', apprBack.status === 200 && apprBack.body.approval_status === 'approved', `status=${apprBack.status}`);

    // ------------------------------------------------------------- CRM Admin limits + validation + audit
    const before = (await call('GET', '/api/settings/rbac-matrix', null, admin)).body.matrix;
    const crmGrant = await call('PUT', '/api/settings/rbac-matrix', { matrix: {
      sales_engineer: { discount_approvals: ['V', 'C', 'A'], price_list_margins: ['V', 'E'], accounts_payments: ['V', 'E'] },
      crm_admin: { quotations: ['V', 'A'] },
      super_admin: { enquiries_leads: [] },
    } }, crmAdmin);
    const afterCrm = (await call('GET', '/api/settings/rbac-matrix', null, admin)).body.matrix;
    check('CRM Admin cannot grant commercial modules (discount/price-margin/accounts) to any role',
      JSON.stringify(afterCrm.sales_engineer.discount_approvals) === JSON.stringify(before.sales_engineer.discount_approvals)
        && JSON.stringify(afterCrm.sales_engineer.price_list_margins) === JSON.stringify(before.sales_engineer.price_list_margins)
        && JSON.stringify(afterCrm.sales_engineer.accounts_payments) === JSON.stringify(before.sales_engineer.accounts_payments),
      `status=${crmGrant.status} se.discount=${afterCrm.sales_engineer.discount_approvals}`);
    check('CRM Admin cannot change its own row or Super Admin',
      JSON.stringify(afterCrm.crm_admin.quotations) === JSON.stringify(before.crm_admin.quotations)
        && JSON.stringify(afterCrm.super_admin.enquiries_leads) === JSON.stringify(before.super_admin.enquiries_leads),
      `crm_admin.quotations=${afterCrm.crm_admin.quotations}`);
    check('CRM Admin response lists what was ignored', crmGrant.status === 200 && Array.isArray(crmGrant.body.ignored) && crmGrant.body.ignored.length >= 5, `ignored=${JSON.stringify(crmGrant.body && crmGrant.body.ignored)}`);
    // 23 Dec 2026 (DEF-IS-05): IT may change only technical modules (user_role_management, scheduled_reports) for
    // other roles; a business module such as dealer_management is ignored.
    const dmBefore = before.inside_sales.dealer_management || [];
    const dmTarget = dmBefore.includes('X') ? dmBefore.filter((a) => a !== 'X') : [...dmBefore, 'X'];
    const srBefore = before.inside_sales.scheduled_reports || [];
    const srTarget = srBefore.includes('V') ? srBefore.filter((a) => a !== 'V') : [...srBefore, 'V'];
    const crmAllowed = await call('PUT', '/api/settings/rbac-matrix', { matrix: { inside_sales: { dealer_management: dmTarget, scheduled_reports: srTarget } } }, crmAdmin);
    const afterAllowed = (await call('GET', '/api/settings/rbac-matrix', null, admin)).body.matrix;
    check('CRM Admin can still change a technical module for another role', crmAllowed.status === 200 && JSON.stringify(afterAllowed.inside_sales.scheduled_reports) === JSON.stringify(srTarget), `status=${crmAllowed.status}`);
    check('CRM Admin cannot change a business module (dealer_management) for another role', JSON.stringify(afterAllowed.inside_sales.dealer_management || []) === JSON.stringify(dmBefore) && (crmAllowed.body.ignored || []).includes('inside_sales.dealer_management'), `ignored=${JSON.stringify(crmAllowed.body.ignored)}`);
    await call('PUT', '/api/settings/rbac-matrix', { matrix: { inside_sales: { scheduled_reports: srBefore } } }, admin);

    const seEdit = await call('PUT', '/api/settings/rbac-matrix', { matrix: { sales_engineer: { discount_approvals: ['V', 'A'] } } }, se);
    check('Sales Engineer cannot edit the matrix', seEdit.status === 403, `status=${seEdit.status}`);
    const badTier = await call('PUT', '/api/settings/rbac-matrix', { matrix: { not_a_role: { quotations: ['V'] } } }, admin);
    const badModule = await call('PUT', '/api/settings/rbac-matrix', { matrix: { sales_engineer: { not_a_module: ['V'] } } }, admin);
    check('unknown role or module is rejected (400), nothing saved', badTier.status === 400 && badModule.status === 400 && !(await call('GET', '/api/settings/rbac-matrix', null, admin)).body.matrix.not_a_role,
      `tier=${badTier.status} module=${badModule.status}`);

    const auditRow = db.prepare("SELECT actor_id, details FROM audit_logs WHERE action = 'rbac_permission_matrix_updated' AND actor_id = ? AND details LIKE '%scheduled_reports%' ORDER BY id DESC LIMIT 1").get(crmAdmin.id); // 23 Dec 2026: IT's allowed (technical) change
    const auditDetails = auditRow ? JSON.parse(auditRow.details || '{}') : {};
    check('audit records who changed what, with before and after per module',
      auditRow && auditRow.actor_id === crmAdmin.id && Array.isArray(auditDetails.changes) && auditDetails.changes.some((c) => c.tier === 'inside_sales' && c.module === 'scheduled_reports' && JSON.stringify(c.before) === JSON.stringify(srBefore) && JSON.stringify(c.after) === JSON.stringify(srTarget)),
      `details=${auditRow && auditRow.details}`);

    // Default matrix itself is untouched by this suite's restores.
    const finalMatrix = (await call('GET', '/api/settings/rbac-matrix', null, admin)).body.matrix;
    const drift = Object.keys(DEFAULT_PERMISSION_MATRIX).filter((t) => JSON.stringify(finalMatrix[t]) !== JSON.stringify(DEFAULT_PERMISSION_MATRIX[t]));
    check('every revoke was restored (effective matrix equals defaults at the end)', drift.length === 0, `drift=${drift.join(',') || 'none'}`);
  } catch (err) {
    check('harness execution', false, `${err.name}: ${err.message}`);
  } finally {
    if (server) await server.stop();
    try { db.close(); } catch (_) {}
    const passed = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
    process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
  }
})();
