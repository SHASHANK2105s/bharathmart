'use strict';
/**
 * Owner decisions, 5 Dec 2026 (isolated DB / server).
 *   1  Export: viewing never means downloading - Excel / CSV / PDF need the Export right (matrix X or the employee's own
 *      allow / deny); scheduled delivery is its own right; downloads are audited.
 *   2  Sessions: the Super Admin sets idle and maximum times for normal and privileged accounts, the warning time and
 *      sign-in again after a role change - within fixed limits; nobody can switch them off.
 *   3  Incentives -> payroll: calculated, manager review, authorised approval (four eyes), HR / Payroll verification;
 *      never paid by the CRM; history kept; duplicates refused.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'owner-decisions-2026-12-05', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { db, users, password } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state }, SECRET, { expiresIn: '1h' }); };
async function req(method, route, auth, body) {
  const cookie = typeof auth === 'string' ? auth : `tp_token=${tokenFor(auth)}`;
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, redirect: 'manual', headers: { Cookie: cookie, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text(); let data = {}; try { data = JSON.parse(text); } catch (_) { data = { _text: text }; }
  return { status: res.status, body: data, headers: res.headers };
}
async function login(email) {
  const res = await fetch(`${server.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) });
  const m = /tp_token=([^;]+)/.exec(res.headers.get('set-cookie') || '');
  return m ? `tp_token=${m[1]}` : null;
}
const sidOf = (cookie) => { try { return jwt.decode(cookie.replace('tp_token=', '')).sid; } catch (_) { return null; } };
const emailOf = (id) => db.prepare('SELECT email FROM users WHERE id = ?').get(id).email;
const addUser = (name, email, tier, state = null) => {
  const ex = db.prepare('SELECT id FROM users WHERE email = ?').get(email); if (ex) return ex.id;
  return Number(db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, availability_status, created_at) VALUES (?, ?, ?, 'staff', ?, 'all_india', ?, NULL, 1, 0, 'Active', ?)")
    .run(name, email, bcrypt.hashSync(password, 10), tier, state, Date.now()).lastInsertRowid);
};
const IST = 5.5 * 3600000;
const thisMonth = new Date(Date.now() + IST).toISOString().slice(0, 7);
const lastMonth = (() => { const [y, m] = thisMonth.split('-').map(Number); return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7); })();
const midOf = (month) => { const [y, m] = month.split('-').map(Number); return Date.UTC(y, m - 1, 15, 6); };

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const { admin: SA, rajesh: SE, priya: SE_TN, shKA: SH, shTN: SH_TN, accounts: ACC, salesDirector: SD } = users;
  const HR = addUser('Test HR Admin', 'hr.test@technopac.com', 'hr_admin');
  const SHEAD = addUser('Test Sales Head', 'sales.head.test@technopac.com', 'sales_head');
  const MM = addUser('Test Marketing Manager', 'mm.test@technopac.com', 'marketing_manager');
  const SUB = addUser('Test Sub Marketer', 'sub.test@technopac.com', 'sub_marketer');

  // A saved matrix from before the change: the State Head has View on Enquiries without Export; another edit must survive.
  // Earlier one-time migrations count as done (a real database has run them), so only the Export step runs here.
  for (const k of ['sh_assign_default_v1', 'bh_assign_default_v1', 'sh_defaults_v2', 'sm_defaults_v1', 'shbh_reassign_v3', 'sh_sm_swap_v1', 'sh_sm_ops_back_v1', 'accounts_order_split_v1']) db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES (?, '1', ?)").run(k, Date.now());
  db.prepare("DELETE FROM app_settings WHERE key = 'export_rights_v1'").run();
  db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('rbac_permission_matrix', ?, ?)")
    .run(JSON.stringify({ state_head: { enquiries_leads: ['V', 'E'], dashboards_reports: ['V'] }, accounts: { hr_attendance: ['V'] } }), Date.now());

  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });

  // ================================================================ 1. Export
  const rbac = require('../services/rbac-discount-engine');
  const M = rbac.DEFAULT_PERMISSION_MATRIX;
  const keys = rbac.CRM_MODULES.map((m) => m.key);
  check('1.1 permission table lists the new rights (scheduled delivery, incentive review / approval, payroll verification)',
    ['scheduled_reports', 'incentive_review', 'incentive_approval', 'payroll_verification'].every((k) => keys.includes(k)) && keys.length === 32, `${keys.length} modules`);
  check('1.2 defaults: State Head / Branch Head keep Export on Enquiries (Reports stay View only, owner 4 Dec); Sales Engineers have no Export',
    M.state_head.enquiries_leads.includes('X') && M.branch_head.enquiries_leads.includes('X') && !M.state_head.dashboards_reports.includes('X') && !Object.values(M.sales_engineer).some((v) => (v || []).includes('X')), '');
  const before = await req('GET', '/settings/my-permissions', SH); // runs the migration
  const saved = JSON.parse(db.prepare("SELECT value FROM app_settings WHERE key = 'rbac_permission_matrix'").get().value);
  check('1.3 saved-matrix migration: the State Head gets Export where they can view; other saved edits untouched',
    JSON.stringify(saved.state_head.enquiries_leads) === '["V","E","X"]' && JSON.stringify(saved.state_head.dashboards_reports) === '["V"]' && JSON.stringify(saved.accounts.hr_attendance) === '["V"]' && before.status === 200, JSON.stringify(saved.state_head));

  let r = await req('GET', '/export/leads.csv', SE);
  check('1.4 a Sales Engineer who can view enquiries cannot download them (403 EXPORT_NOT_ALLOWED, names the right)', r.status === 403 && r.body.code === 'EXPORT_NOT_ALLOWED' && /Export right/.test(r.body.error), JSON.stringify(r.body));
  r = await req('GET', '/export/daily-tracker.csv', SE);
  check('1.5 the daily tracker (customer phone numbers) needs Export too', r.status === 403 && r.body.code === 'EXPORT_NOT_ALLOWED', `${r.status}`);
  const accLeads = await req('GET', '/export/leads.csv', ACC);
  const accPay = await req('GET', '/export/payments.csv', ACC);
  check('1.6 no role list any more: Accounts downloads payments (its Export) but not the enquiry list', accLeads.status === 403 && accPay.status === 200, `${accLeads.status} ${accPay.status}`);
  db.prepare('UPDATE users SET export_allowed = 1 WHERE id = ?').run(SE);
  r = await req('GET', '/export/leads.csv', SE);
  const perSE = await req('GET', '/settings/my-permissions', SE);
  check('1.7 Super Admin per-employee grant: that Sales Engineer may now download, and the screen sees Export', r.status === 200 && (perSE.body.modules.enquiries_leads || []).includes('X'), `${r.status}`);
  db.prepare('UPDATE users SET export_allowed = 0 WHERE id = ?').run(SD);
  r = await req('GET', '/export/leads.csv', SD);
  const perSD = await req('GET', '/settings/my-permissions', SD);
  check('1.8 per-employee deny beats the role: the Sales Director (role has Export) is refused; no X anywhere on screen',
    r.status === 403 && /disabled for your account/.test(r.body.error) && !Object.values(perSD.body.modules).some((v) => v.includes('X')), `${r.status}`);
  db.prepare('UPDATE users SET export_allowed = NULL WHERE id = ?').run(SD);
  const shXlsx = await req('GET', '/state-head/lists/reports-all.xlsx', SH);
  const shCsv = await req('GET', '/state-head/enquiries/export.csv', SH);
  const sheet = await req('GET', '/reports/sales-sheet.xlsx', SHEAD);
  check('1.9 roles with Export keep their downloads (State Head enquiry CSV, Sales Head sales report); the State Head reports workbook needs Reports Export (off by default)', shXlsx.status === 403 && shCsv.status === 200 && sheet.status === 200, `${shXlsx.status} ${shCsv.status} ${sheet.status}`);
  const m2 = JSON.parse(db.prepare("SELECT value FROM app_settings WHERE key = 'rbac_permission_matrix'").get().value);
  m2.state_head.dashboards_reports = ['V', 'X']; m2.sales_head = { ...(m2.sales_head || M.sales_head), dashboards_reports: ['V'] };
  db.prepare("UPDATE app_settings SET value = ? WHERE key = 'rbac_permission_matrix'").run(JSON.stringify(m2));
  const shX2 = await req('GET', '/state-head/lists/reports-all.xlsx', SH);
  const sheet2 = await req('GET', '/reports/sales-sheet.xlsx', SHEAD);
  const pipe2 = await req('GET', '/reports/pipeline-control.xlsx', SHEAD);
  const view2 = await req('GET', '/reports/sales-sheet', SHEAD);
  check('1.10 Roles & access decides: granting Reports Export opens the State Head workbook; taking it from the Sales Head refuses the workbooks, the screens still open',
    shX2.status === 200 && sheet2.status === 403 && pipe2.status === 403 && view2.status === 200, `${shX2.status} ${sheet2.status} ${pipe2.status} ${view2.status}`);
  const auditDl = db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'report_downloaded' AND actor_id = ?").get(SH).n;
  check('1.11 every allowed download is in the audit log (who, module, report)', auditDl >= 2, `${auditDl}`);
  const logNo = await req('POST', '/settings/export-log', SE_TN, { module: 'enquiries_leads', report: 'bulkExportSelectedLeads' });
  const logYes = await req('POST', '/settings/export-log', SHEAD, { module: 'enquiries_leads', report: 'bulkExportSelectedLeads' });
  check('1.12 a CSV built on screen asks the server first: refused without Export, recorded with it',
    logNo.status === 403 && logYes.status === 200 && !!db.prepare("SELECT 1 FROM audit_logs WHERE action = 'report_downloaded' AND actor_id = ? AND details LIKE '%screen%'").get(SHEAD), `${logNo.status} ${logYes.status}`);
  const otherDownloads = await Promise.all([['/accounts-panel/reports/gst.csv', SE], ['/hr/reports/export', SE], ['/purchase-panel/reports/export', SE], ['/service-manager/reports/export', SE], ['/finance/reports/export', SE]].map(([u, who]) => req('GET', u, who)));
  check('1.13 other report downloads (Accounts GST, HR, Purchase, Service Manager, Finance) refuse a role without Export', otherDownloads.every((x) => x.status === 403), otherDownloads.map((x) => x.status).join(' '));

  // scheduled delivery
  const mmSched = await req('POST', '/marketing-panel/reports/schedules', MM, { frequency: 'weekly', run_day: 1, format: 'csv' });
  const subSched = await req('POST', '/marketing-panel/reports/schedules', SUB, { frequency: 'weekly', run_day: 1, format: 'csv' });
  check('1.14 scheduled delivery is its own right: the Marketing Manager may schedule; the Sub-marketer (can create content) may not',
    mmSched.status === 200 && subSched.status === 403 && M.sub_marketer.digital_marketing.includes('C') && !(M.sub_marketer.scheduled_reports || []).includes('C'), `${mmSched.status} ${subSched.status}`);
  const scheduler = require('../services/marketing-report-scheduler');
  scheduler.ensureSchema();
  db.prepare("INSERT INTO marketing_report_schedules (id, owner_id, frequency, run_day, format, email_enabled, active, next_run_at, created_at, updated_at) VALUES ('MRS-T1', ?, 'weekly', 1, 'csv', 0, 1, ?, ?, ?)").run(SUB, Date.now() - 1000, Date.now(), Date.now());
  const due = await scheduler.runDue(Date.now());
  const paused = db.prepare("SELECT active FROM marketing_report_schedules WHERE id = 'MRS-T1'").get();
  check('1.15 a schedule whose owner lacks the delivery right pauses (nothing generated or sent) and is audited',
    paused.active === 0 && !db.prepare("SELECT 1 FROM marketing_report_runs WHERE schedule_id = 'MRS-T1'").get() && !!db.prepare("SELECT 1 FROM audit_logs WHERE action = 'marketing_report_schedule_paused' AND entity_id = 'MRS-T1'").get(), JSON.stringify(due.results.map((x) => x.reason || x.status)));

  // ================================================================ 2. Sessions
  let p = await req('GET', '/auth/security/policy', SA);
  check('2.1 policy: separate privileged limits (30 min / 8 h), a 2-minute warning, sign-in again after a role change; fixed limits shown',
    p.status === 200 && p.body.policy.privileged_idle_minutes === 30 && p.body.policy.privileged_absolute_hours === 8 && p.body.policy.warn_minutes === 2 && p.body.policy.relogin_on_role_change === true && p.body.limits.idle_minutes[0] === 5, JSON.stringify(p.body.policy));
  const bad1 = await req('PUT', '/auth/security/policy', SA, { idle_minutes: 0 });
  const bad2 = await req('PUT', '/auth/security/policy', SA, { idle_minutes: 60, privileged_idle_minutes: 90 });
  const bad3 = await req('PUT', '/auth/security/policy', SA, { privileged_idle_minutes: 5, warn_minutes: 6 });
  const bad4 = await req('PUT', '/auth/security/policy', SA, { absolute_hours: 500 });
  check('2.2 timeouts cannot be switched off or set outside the limits; privileged never longer than normal; warning before sign-out',
    bad1.status === 400 && bad1.body.code === 'OUT_OF_RANGE' && bad2.body.code === 'PRIVILEGED_LONGER' && bad3.body.code === 'WARN_TOO_LONG' && bad4.body.code === 'OUT_OF_RANGE', [bad1.body.code, bad2.body.code, bad3.body.code, bad4.body.code].join(' '));
  const shPut = await req('PUT', '/auth/security/policy', SH, { idle_minutes: 480 });
  const sePut = await req('PUT', '/auth/security/policy', SE, { idle_minutes: 480 });
  check('2.3 only the Super Admin changes them (State Head and the user themself: 403)', shPut.status === 403 && sePut.status === 403, `${shPut.status} ${sePut.status}`);
  const ok = await req('PUT', '/auth/security/policy', SA, { idle_minutes: 45, absolute_hours: 10, privileged_idle_minutes: 20, privileged_absolute_hours: 6, warn_minutes: 3 });
  check('2.4 the Super Admin saves new limits; the change is audited', ok.status === 200 && ok.body.policy.privileged_idle_minutes === 20 && !!db.prepare("SELECT 1 FROM audit_logs WHERE action = 'security_policy_updated' AND actor_id = ?").get(SA), JSON.stringify(ok.body));
  const ckSE = await login(emailOf(SE)); const ckSA = await login(emailOf(SHEAD));
  const meSE = await req('GET', '/auth/me', ckSE); const meSA = await req('GET', '/auth/me', ckSA);
  const hours = (me) => (me.body.session.expires_at - Date.now()) / 3600000;
  check('2.5 normal account: 45 min idle, 10 h maximum, 3-min warning; privileged (Sales Head): 20 min, 6 h',
    meSE.body.session.idle_minutes === 45 && meSE.body.session.privileged === false && Math.abs(hours(meSE) - 10) < 0.1 && meSE.body.session.warn_minutes === 3
    && meSA.body.session.idle_minutes === 20 && meSA.body.session.privileged === true && Math.abs(hours(meSA) - 6) < 0.1, JSON.stringify({ se: meSE.body.session, sa: meSA.body.session }));
  db.prepare('UPDATE user_sessions SET last_seen_at = ? WHERE id IN (?, ?)').run(Date.now() - 25 * 60000, sidOf(ckSE), sidOf(ckSA));
  const idleSE = await req('GET', '/auth/me', ckSE); const idleSA = await req('GET', '/auth/me', ckSA);
  check('2.6 after 25 minutes without use the privileged account is signed out, the normal one is not', idleSA.status === 401 && idleSA.body.code === 'SESSION_IDLE' && idleSE.status === 200, `${idleSA.status} ${idleSE.status}`);
  const short = await req('PUT', '/auth/security/policy', SA, { absolute_hours: 4, privileged_absolute_hours: 4 });
  const sExp = db.prepare('SELECT created_at, expires_at FROM user_sessions WHERE id = ?').get(sidOf(ckSE));
  check('2.7 a shorter maximum applies to sessions already open (sign in again sooner)', short.status === 200 && short.body.sessions_shortened >= 1 && sExp.expires_at - sExp.created_at <= 4 * 3600000 + 1000, `${short.body.sessions_shortened}`);
  const ckSE2 = await login(emailOf(SE_TN));
  const roleCh = await req('PATCH', `/auth/users/${SE_TN}`, SA, { tier: 'inside_sales', role: 'staff' });
  const afterRole = await req('GET', '/auth/me', ckSE2);
  check('2.8 a role change signs the person out; they sign in again with the new role', roleCh.status === 200 && afterRole.status === 401 && afterRole.body.code === 'SESSION_ROLE_CHANGED', `${roleCh.status} ${afterRole.status} ${afterRole.body.code}`);
  await req('PUT', '/auth/security/policy', SA, { relogin_on_role_change: false });
  const ckSE3 = await login(emailOf(SE_TN));
  await req('PATCH', `/auth/users/${SE_TN}`, SA, { tier: 'sales_engineer', role: 'staff' });
  const afterRole2 = await req('GET', '/auth/me', ckSE3);
  check('2.9 with the setting off, a role change keeps the session (the new role applies at once)', afterRole2.status === 200 && afterRole2.body.user && afterRole2.body.user.tier === 'sales_engineer', `${afterRole2.status}`);
  await req('PUT', '/auth/security/policy', SA, { relogin_on_role_change: true, idle_minutes: 60, absolute_hours: 12, privileged_idle_minutes: 30, privileged_absolute_hours: 8, warn_minutes: 2 });

  // ================================================================ 3. Incentives -> payroll
  const svc = require('../services/incentive-payroll');
  svc.ensure();
  const now = Date.now();
  db.prepare("INSERT INTO team_incentives (user_id, month, basis, amount, target_inr, note, set_by, set_by_tier, created_at, updated_at) VALUES (?, ?, 'per_order', 1000, NULL, 'per order', ?, 'state_head', ?, ?)").run(SE, lastMonth, SH, now, now);
  db.prepare("INSERT INTO team_incentives (user_id, month, basis, amount, target_inr, note, set_by, set_by_tier, created_at, updated_at) VALUES (?, ?, 'percent_of_sales', 2, 100000, '2% over target', ?, 'super_admin', ?, ?)").run(SE_TN, lastMonth, SA, now, now);
  const lead = (id, owner) => db.prepare("INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, owner_id, created_at) VALUES (?, 'Buyer', 'Co', '9800000000', 'Karnataka', 'Mysuru', 'Karnataka', 'Website', 'Pouch', 'won', ?, ?)").run(id, owner, now);
  const order = (id, leadId, net, status, at) => db.prepare("INSERT INTO orders (id, lead_id, item, amount, net_amount, order_date, confirmation_status, confirmed_at, stage) VALUES (?, ?, 'Machine', ?, ?, ?, ?, ?, 'Order Received')").run(id, leadId, String(net), net, at, status, status === 'confirmed' ? at : null);
  lead('ENQ-INC-1', SE); lead('ENQ-INC-2', SE); lead('ENQ-INC-3', SE); lead('ENQ-INC-4', SE); lead('ENQ-INC-5', SE_TN);
  order('ORD-INC-1', 'ENQ-INC-1', 300000, 'confirmed', midOf(lastMonth));
  order('ORD-INC-2', 'ENQ-INC-2', 200000, 'confirmed', midOf(lastMonth) + 3600000);
  order('ORD-INC-3', 'ENQ-INC-3', 900000, 'pending', midOf(lastMonth));      // not confirmed: not counted
  order('ORD-INC-4', 'ENQ-INC-4', 700000, 'confirmed', Date.now());         // this month: not counted
  order('ORD-INC-5', 'ENQ-INC-5', 50000, 'confirmed', midOf(lastMonth));     // below the 1,00,000 target

  r = await req('POST', '/incentive-payouts/calculate', SE, { month: lastMonth });
  const early = await req('POST', '/incentive-payouts/calculate', SH, { month: thisMonth });
  check('3.1 calculating needs the review right (Sales Engineer 403) and waits for the month to end', r.status === 403 && early.status === 400 && early.body.code === 'MONTH_NOT_ENDED', `${r.status} ${early.status}`);
  const calcSH = await req('POST', '/incentive-payouts/calculate', SH, { month: lastMonth });
  const lineSE = db.prepare('SELECT * FROM incentive_payouts WHERE user_id = ? AND month = ?').get(SE, lastMonth);
  check('3.2 Step 1 - calculated from the scheme and CONFIRMED orders of the month only (2 orders, ₹5,00,000 -> ₹2,000); the State Head calculates only the own state',
    calcSH.status === 200 && calcSH.body.created === 1 && lineSE && lineSE.status === 'calculated' && lineSE.orders_won === 2 && lineSE.sales_inr === 500000 && lineSE.calculated_inr === 2000 && !db.prepare('SELECT 1 FROM incentive_payouts WHERE user_id = ?').get(SE_TN), JSON.stringify(calcSH.body));
  const calcSD = await req('POST', '/incentive-payouts/calculate', SD, { month: lastMonth });
  const lineTN = db.prepare('SELECT * FROM incentive_payouts WHERE user_id = ? AND month = ?').get(SE_TN, lastMonth);
  check('3.3 a target that is not met gives ₹0 (% of sales below the ₹1,00,000 target)', calcSD.status === 200 && lineTN && lineTN.calculated_inr === 0 && lineTN.sales_inr === 50000, JSON.stringify(lineTN && { c: lineTN.calculated_inr, s: lineTN.sales_inr }));
  const again = await req('POST', '/incentive-payouts/calculate', SD, { month: lastMonth });
  check('3.4 calculating again never creates a second line for the same person and month (unchanged lines untouched)', again.status === 200 && again.body.created === 0 && again.body.unchanged === 2 && db.prepare('SELECT COUNT(*) n FROM incentive_payouts WHERE user_id = ? AND month = ?').get(SE, lastMonth).n === 1, JSON.stringify(again.body));

  const outScope = await req('POST', `/incentive-payouts/${lineSE.id}/review`, SH_TN, { eligible: true });
  const above = await req('POST', `/incentive-payouts/${lineSE.id}/review`, SH, { eligible: true, final_inr: 5000 });
  const noNote = await req('POST', `/incentive-payouts/${lineSE.id}/review`, SH, { eligible: true, final_inr: 1500 });
  const reviewed = await req('POST', `/incentive-payouts/${lineSE.id}/review`, SH, { eligible: true, final_inr: 1500, note: 'One order needs a re-install visit' });
  check('3.5 Step 2 - the manager reviews eligibility: other state 403; cannot raise the amount; a reduction needs a note; then reviewed',
    outScope.status === 403 && above.status === 400 && noNote.status === 400 && noNote.body.code === 'REASON_REQUIRED' && reviewed.status === 200 && reviewed.body.status === 'reviewed' && reviewed.body.final_inr === 1500, [outScope.status, above.status, noNote.status, reviewed.status].join(' '));
  const shApprove = await req('POST', `/incentive-payouts/${lineSE.id}/approve`, SH, {});
  const ownApprove = await req('POST', `/incentive-payouts/${lineSE.id}/approve`, SE, {});
  check('3.6 the reviewing manager (no approval right) and the employee cannot approve', shApprove.status === 403 && ownApprove.status === 403, `${shApprove.status} ${ownApprove.status}`);
  const approved = await req('POST', `/incentive-payouts/${lineSE.id}/approve`, SD, { note: 'OK' });
  check('3.7 Step 3 - an authorised person approves; it passes to the payroll calculation (PAYROLL-month); the employee and HR are told; nothing is paid',
    approved.status === 200 && approved.body.status === 'approved' && approved.body.payroll_ref === `PAYROLL-${lastMonth}`
    && !!db.prepare("SELECT 1 FROM notifications WHERE user_id = ? AND title LIKE 'Incentive for%approved%'").get(SE) && !!db.prepare("SELECT 1 FROM notifications WHERE user_id = ? AND title = 'Incentive to verify for payroll'").get(HR)
    && !Object.keys(svc.STATUS).some((k) => /^paid$|_paid$/.test(k)), JSON.stringify(approved.body));
  const sdReview = await req('POST', `/incentive-payouts/${lineTN.id}/review`, SD, { eligible: true });
  const sdApprove = await req('POST', `/incentive-payouts/${lineTN.id}/approve`, SD, {});
  check('3.8 four eyes: the person who reviewed cannot also approve (403 SAME_REVIEWER)', sdReview.status === 200 && sdApprove.status === 403 && sdApprove.body.code === 'SAME_REVIEWER', `${sdReview.status} ${sdApprove.status}`);
  const back = await req('POST', `/incentive-payouts/${lineTN.id}/send-back`, SHEAD, { reason: 'Check the Chennai order date' });
  const recalc = await req('POST', '/incentive-payouts/calculate', SD, { month: lastMonth, user_id: SE_TN });
  check('3.9 the approver can send a line back with a reason; it is recalculated and goes through review again',
    back.status === 200 && back.body.status === 'returned' && recalc.body.recalculated === 1 && db.prepare('SELECT status FROM incentive_payouts WHERE id = ?').get(lineTN.id).status === 'calculated', `${back.status} ${JSON.stringify(recalc.body)}`);

  const lockedCalc = await req('POST', '/incentive-payouts/calculate', SH, { month: lastMonth, user_id: SE });
  let trig = ''; try { db.prepare('UPDATE incentive_payouts SET final_inr = 99999 WHERE id = ?').run(lineSE.id); } catch (e) { trig = e.message; }
  check('3.10 once approved the amount is locked: recalculation leaves it alone and a direct database change is refused',
    lockedCalc.body.locked === 1 && /INCENTIVE_LOCKED/.test(trig) && db.prepare('SELECT final_inr FROM incentive_payouts WHERE id = ?').get(lineSE.id).final_inr === 1500, trig);
  const accList = await req('GET', `/incentive-payouts?month=${lastMonth}`, ACC);
  const accVerify = await req('POST', `/incentive-payouts/${lineSE.id}/verify`, ACC, {});
  const shVerify = await req('POST', `/incentive-payouts/${lineSE.id}/verify`, SH, {});
  check('3.11 HR / Payroll verifies: Accounts can see the list but not verify; the State Head cannot verify', accList.status === 200 && accVerify.status === 403 && shVerify.status === 403, `${accList.status} ${accVerify.status} ${shVerify.status}`);
  const csv0 = await req('GET', `/incentive-payouts/payroll.csv?month=${lastMonth}`, HR);
  const verified = await req('POST', `/incentive-payouts/${lineSE.id}/verify`, HR, { note: 'Matches the order register' });
  const csv1 = await req('GET', `/incentive-payouts/payroll.csv?month=${lastMonth}`, HR);
  const accCsv = await req('GET', `/incentive-payouts/payroll.csv?month=${lastMonth}`, ACC);
  check('3.12 Step 4 - verified by HR / Payroll; only verified lines go into the payroll file (Export right needed)',
    verified.status === 200 && verified.body.status === 'payroll_verified' && !String(csv0.body._text || '').includes('Rajesh') && String(csv1.body._text || '').includes('Rajesh') && String(csv1.body._text || '').includes('1500') && accCsv.status === 403, `${verified.status} ${accCsv.status}`);
  const twice = await req('POST', `/incentive-payouts/${lineSE.id}/verify`, HR, {});
  const backAfter = await req('POST', `/incentive-payouts/${lineSE.id}/send-back`, HR, { reason: 'try to reopen it' });
  let trig2 = ''; try { db.prepare("UPDATE incentive_payouts SET status = 'approved' WHERE id = ?").run(lineSE.id); } catch (e) { trig2 = e.message; }
  check('3.13 no duplicate payment: a verified line cannot be verified again, reopened or changed in the database', twice.status === 409 && backAfter.status === 409 && /INCENTIVE_LOCKED/.test(trig2), `${twice.status} ${backAfter.status}`);
  const mine = await req('GET', '/incentive-payouts/mine', SE);
  const seList = await req('GET', '/incentive-payouts', SE);
  const hist = JSON.parse(db.prepare('SELECT history FROM incentive_payouts WHERE id = ?').get(lineSE.id).history).map((h) => h.step).join('>');
  check('3.14 history: the employee sees their own line and its step; the line keeps every step; others\' lines stay private',
    mine.status === 200 && mine.body.items.length === 1 && mine.body.items[0].status === 'payroll_verified' && seList.status === 403 && hist === 'calculated>reviewed>approved>payroll_verified', `${hist} ${seList.status}`);
  const acts = ['incentive_calculated', 'incentive_reviewed', 'incentive_approved', 'incentive_payroll_verified', 'incentive_payroll_file_exported'].map((a) => db.prepare('SELECT actor_id FROM incentive_payouts p JOIN audit_logs l ON 1=1 WHERE l.action = ? ORDER BY l.id DESC LIMIT 1').get(a));
  check('3.15 audit log: calculation, review, approval, payroll verification and the payroll file, each by the right person',
    acts.every(Boolean) && db.prepare("SELECT actor_id FROM audit_logs WHERE action = 'incentive_reviewed' AND entity_id = ?").get(lineSE.id).actor_id === SH
    && db.prepare("SELECT actor_id FROM audit_logs WHERE action = 'incentive_approved' AND entity_id = ?").get(lineSE.id).actor_id === SD
    && db.prepare("SELECT actor_id FROM audit_logs WHERE action = 'incentive_payroll_verified' AND entity_id = ?").get(lineSE.id).actor_id === HR, '');
  check('3.16 defaults: State Head / Branch Head review; Sales Head / Director approve; HR verifies + payroll file; Accounts sees; all editable in Roles & access',
    M.state_head.incentive_review.includes('A') && !M.state_head.incentive_approval.includes('A') && M.sales_director.incentive_approval.includes('A') && M.hr_admin.payroll_verification.includes('A') && M.hr_admin.payroll_verification.includes('X') && JSON.stringify(M.accounts.payroll_verification) === '["V"]', '');
  const notElig = await req('POST', `/incentive-payouts/${lineTN.id}/review`, SHEAD, { eligible: false });
  const notElig2 = await req('POST', `/incentive-payouts/${lineTN.id}/review`, SHEAD, { eligible: false, note: 'Customer cancelled after month end' });
  check('3.17 not eligible needs a reason and closes the line at ₹0', notElig.status === 400 && notElig2.status === 200 && db.prepare('SELECT status, final_inr FROM incentive_payouts WHERE id = ?').get(lineTN.id).final_inr === 0, `${notElig.status} ${notElig2.status}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
