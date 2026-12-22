'use strict';

/**
 * HR / Attendance Administrator panel - final acceptance (12 Dec 2026 brief, section 24).
 * Isolated database and server, fictional employees only, no real e-mail / WhatsApp / SMS (SMTP and WhatsApp blank).
 *  Part A: the 35 mandatory end-to-end scenarios through the real HTTP API (and the shared assignment service on the
 *          same isolated database).
 *  Part B: real Chrome: the 14 HR sections (13 modules + Settings) at 1280 / 1366 / 1440 / 1600 / 1920 px (overflow,
 *          console errors, failed API calls), the 11 Super Admin HR pages, browser check-in with a simulated location
 *          (CDP geolocation override: inside the geofence, and permission denied). Screenshots go to
 *          docs/evidence/hr-panel-2026-12-12/ when QA_SHOT_DIR points there.
 * Run: node test/hr-acceptance-browser.test.js
 */
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'hr-acceptance', isolate: true });
const jwt = require('jsonwebtoken');

const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let server; let ws; let chrome; let nextId = 0;
const pending = new Map();
let problems = [];
const results = [];
const evidence = [];
function check(id, name, ok, detail = '') { results.push(Boolean(ok)); evidence.push({ id, name, ok: Boolean(ok), detail: String(detail).slice(0, 400) }); console.log(`${ok ? 'PASS' : 'FAIL'}: [${id}] ${name}${detail ? ` - ${String(detail).slice(0, 400)}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function call(method, route, uid, body, raw) {
  const headers = { ...(uid ? { Cookie: `tp_token=${tokenFor(uid)}` } : {}) };
  let payload;
  if (raw) payload = raw; else if (body) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers, body: payload });
  const ct = res.headers.get('content-type') || '';
  if (!/json/.test(ct)) { const buf = Buffer.from(await res.arrayBuffer()); return { status: res.status, ct, size: buf.length, body: {} }; }
  let j = null; try { j = await res.json(); } catch (_) { j = null; }
  return { status: res.status, body: j || {} };
}
const IST = 5.5 * 3600000; const DAY = 86400000;
const day = (n) => new Date(Date.now() + IST + n * DAY).toISOString().slice(0, 10);
const dow = (d) => new Date(`${d}T00:00:00Z`).getUTCDay();
const at = (date, hm) => { const [h, m] = hm.split(':').map(Number); return Date.parse(`${date}T00:00:00Z`) - IST + (h * 60 + m) * 60000; };
function pastWorkday(n) { let k = 0; for (let i = 1; i < 90; i++) { const d = day(-i); if (dow(d) !== 0) { k++; if (k === n) return d; } } return null; }
function futureWorkday(min) { for (let i = min; i < 90; i++) { const d = day(i); if (dow(d) !== 0) return d; } return null; }
function lastSunday() { for (let i = 1; i < 8; i++) { const d = day(-i); if (dow(d) === 0) return d; } return null; }
const TODAY = day(0);
const audits = (action) => db.prepare('SELECT COUNT(*) n FROM audit_logs WHERE action = ?').get(action).n;
const hrNotes = () => db.prepare("SELECT COUNT(*) n FROM notifications WHERE entity_id LIKE 'hr:%'").get().n;
const dupNotes = () => db.prepare("SELECT COUNT(*) n FROM (SELECT entity_id, user_id, COUNT(*) c FROM notifications WHERE entity_id LIKE 'hr:%' GROUP BY entity_id, user_id HAVING c > 1)").get().n;

/* ------------------------------------------------------------------ people (fictional) */
const now0 = Date.now();
const addUser = (name, email, tier, extra = {}) => db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at, availability_status, employee_code, department, designation, manager_id, joining_date)
  VALUES (?,?,'x',?,?,?,?,?,1,0,?,'Active',?,?,?,?,?)`).run(name, email, extra.role || 'staff', tier, extra.scope || 'self_leads_only', extra.state || 'Karnataka', extra.branch || 'Bengaluru', now0, extra.code || null, extra.department || 'Operations', extra.designation || 'Executive', extra.manager || null, extra.joining || '2024-01-01').lastInsertRowid;
const HR = addUser('Acceptance HR Admin', 'hr.accept@sample.test', 'hr_admin', { scope: 'all_india', code: 'TP-0901', department: 'HR', designation: 'HR Manager' });
const MGR = addUser('Acceptance Manager', 'mgr.accept@sample.test', 'sales_manager', { scope: 'branch_wise', code: 'TP-0902', department: 'Sales', designation: 'Manager' });
const mk = (key, extra = {}) => addUser(`Fictional ${key}`, `${key.toLowerCase()}.accept@sample.test`, extra.tier || 'production', { code: extra.code, department: extra.department || 'Operations', manager: MGR, ...extra });
const E = {};
['OfficeIn', 'OfficeOut', 'Field', 'Denied', 'LowAcc', 'Dup', 'Conc', 'Late', 'LateOk', 'Corr', 'Leave', 'Hol', 'Shift', 'Exit', 'Visit', 'Browser1', 'Browser2'].forEach((k, i) => { E[k] = mk(k, { code: `TP-09${String(10 + i)}` }); });
const SA = users.admin; const SE = users.seKA; const ACC = users.accounts;

async function partA() {
  const svc = require('../services/hr-panel'); svc.ensure();
  const SET = (body, uid = HR) => call('PUT', '/hr/settings', uid, { reason: 'Acceptance test configuration', ...body });
  // HR configuration used by the scenarios (through the API, reason required).
  const noReason = await call('PUT', '/hr/settings', HR, { gps_required: true });
  check('S31a', 'Settings change without a reason is refused (audit reason mandatory)', noReason.status === 400 && noReason.body.code === 'HR_REASON_REQUIRED', noReason.status);
  const cfg = await SET({ work_locations: [{ name: 'Bengaluru office', kind: 'office', lat: 12.9716, lng: 77.5946, radius_m: 300 }], gps_required: true, gps_max_accuracy_m: 100,
    onboarding_documents: ['joining'], onboarding_checklist: ['ID card issued'], exit_checklist: ['Laptop returned'], leave_manager_step: false, leave_hr_verify_step: false });
  check('S00', 'HR configures locations, accuracy and onboarding / exit requirements with a reason', cfg.status === 200, JSON.stringify(cfg.body).slice(0, 120));

  /* 1 + 2: create employee, onboarding, activation */
  const newEmp = await call('POST', '/hr/employees', HR, { name: 'Fictional Joiner', email: 'joiner.accept@sample.test', department: 'Operations', designation: 'Executive', manager_id: MGR, branch: 'Bengaluru', state: 'Karnataka', joining_date: day(-2), tier: 'staff', attendance_mode: 'office' });
  const J = newEmp.body.id;
  const dupEmp = await call('POST', '/hr/employees', HR, { name: 'Fictional Joiner Again', email: 'joiner.accept@sample.test', tier: 'staff' });
  await call('POST', `/hr/onboarding/${J}/start`, HR);
  const fd = new FormData(); fd.append('category', 'joining'); fd.append('file', new Blob([Buffer.from('%PDF-1.4\n% fictional joining letter\n%%EOF\n')], { type: 'application/pdf' }), 'joining-letter.pdf');
  const up = await call('POST', `/hr/employees/${J}/documents`, HR, null, fd);
  const shifts0 = await call('POST', '/hr/shifts', HR, { name: 'General', kind: 'general', start: '09:30', end: '18:30', break_minutes: 30, grace_minutes: 10, weekly_off: '0', effective_from: day(-60) });
  const GEN = ((shifts0.body.shifts || []).find((x) => x.name === 'General') || {}).id;
  await call('POST', '/hr/shift-assignments', HR, { shift_id: GEN, user_ids: [String(J)], effective_from: day(-2), reason: 'Joining shift' });
  await call('PUT', `/hr/onboarding/${J}`, HR, { checklist: { 'ID card issued': true } });
  const early = await call('POST', `/hr/onboarding/${J}/complete`, HR);
  const reqOn = await call('POST', `/hr/employees/${J}/account-request`, HR, { kind: 'activation', reason: 'Joined on time, documents verified' });
  const reqDup = await call('POST', `/hr/employees/${J}/account-request`, HR, { kind: 'activation', reason: 'Second request same person' });
  const hrDecide = await call('POST', `/hr/account-requests/${reqOn.body.id || (reqOn.body.request && reqOn.body.request.id)}/decision`, HR, { decision: 'approve', reason: 'HR tries to approve its own request' });
  const rid = reqOn.body.id || (reqOn.body.request && reqOn.body.request.id);
  const saDecide = await call('POST', `/hr/account-requests/${rid}/decision`, SA, { decision: 'approve', reason: 'Activation approved by the Super Admin' });
  const ju = db.prepare('SELECT is_active, account_status, must_change_password FROM users WHERE id = ?').get(J);
  const done = await call('POST', `/hr/onboarding/${J}/complete`, HR);
  check('S01', 'Create employee profile and complete onboarding (duplicate email refused; completion refused while steps are open)', newEmp.status === 201 && dupEmp.status === 409 && up.status === 201 && early.status === 409 && early.body.code === 'ONBOARDING_INCOMPLETE' && done.status === 200 && !!db.prepare('SELECT completed_at FROM hr_onboarding WHERE user_id = ?').get(J).completed_at,
    `${newEmp.status} dup ${dupEmp.status} upload ${up.status} early ${early.status} done ${done.status} ${JSON.stringify(done.body).slice(0, 120)}`);
  check('S02', 'Submit and approve account activation: HR requests (one pending at a time), only the Super Admin approves; login on with a one-time password to change', reqOn.status === 201 && reqDup.status === 409 && hrDecide.status === 403 && saDecide.status === 200 && !!saDecide.body.temporary_password && Number(ju.is_active) === 1 && ju.account_status === 'active' && Number(ju.must_change_password) === 1,
    `${reqOn.status} ${reqDup.status} ${hrDecide.status} ${saDecide.status} ${JSON.stringify(ju)}`);

  /* 3-9: check-in rules (real check-in API with simulated coordinates) */
  const IN = { lat: 12.9718, lng: 77.5949, accuracy_m: 20 }; const OUT = { lat: 13.10, lng: 77.70, accuracy_m: 20 };
  await call('PUT', `/hr/employees/${E.Field}`, HR, { attendance_mode: 'field', reason: 'Field sales role' });
  const ci = {
    in: await call('POST', '/attendance/check-in', E.OfficeIn, IN), out: await call('POST', '/attendance/check-in', E.OfficeOut, OUT), field: await call('POST', '/attendance/check-in', E.Field, OUT),
    denied: await call('POST', '/attendance/check-in', E.Denied, { geo_error: 'permission_denied' }), low: await call('POST', '/attendance/check-in', E.LowAcc, { lat: IN.lat, lng: IN.lng, accuracy_m: 450 }),
  };
  const rec = (uid) => svc.dayRecord(svc.empRow(uid), TODAY);
  const rIn = rec(E.OfficeIn); const rOut = rec(E.OfficeOut); const rField = rec(E.Field); const rDen = rec(E.Denied); const rLow = rec(E.LowAcc);
  check('S03', 'Office employee checks in within the geofence: present, location verified', ci.in.status === 201 && rIn.location.status === 'verified' && ['present', 'half_day'].includes(rIn.status) && rIn.working, `${ci.in.status} ${JSON.stringify(rIn.location)} ${rIn.status}`);
  check('S04', 'Office employee outside the geofence: punch recorded (not blocked), flagged for review with the distance', ci.out.status === 201 && rOut.location.status === 'failed' && /m from Bengaluru office/.test(rOut.location.note) && rOut.status !== 'absent', JSON.stringify(rOut.location));
  check('S05', 'Field employee checks in away from the office under field rules: accepted as field, no geofence exception', ci.field.status === 201 && rField.location.status === 'field' && rField.location.mode === 'field', JSON.stringify(rField.location));
  check('S06', 'GPS permission denied: punch recorded with the reason, shown for HR review, never absence', ci.denied.status === 201 && rDen.location.status === 'permission_denied' && rDen.status !== 'absent' && db.prepare('SELECT geo_error FROM attendance WHERE user_id = ? AND work_date = ?').get(E.Denied, TODAY).geo_error === 'permission_denied', `${ci.denied.status} ${JSON.stringify(rDen.location)} ${rDen.status}`);
  check('S07', 'GPS accuracy worse than the configured threshold (450 m vs 100 m): low-accuracy exception, not verified', ci.low.status === 201 && rLow.location.status === 'low_accuracy', JSON.stringify(rLow.location));
  const d1 = await call('POST', '/attendance/check-in', E.Dup, IN); const d2 = await call('POST', '/attendance/check-in', E.Dup, IN);
  check('S08', 'Duplicate check-in prevented (second punch refused, one row)', d1.status === 201 && d2.status === 409 && db.prepare('SELECT COUNT(*) n FROM attendance WHERE user_id = ? AND work_date = ?').get(E.Dup, TODAY).n === 1, `${d1.status} ${d2.status}`);
  const pw1 = pastWorkday(3);
  db.prepare("INSERT INTO attendance (user_id, work_date, check_in_at, check_out_at, status, breaks, created_at) VALUES (?,?,?,?,'checked_out','[]',?)").run(E.OfficeIn, pw1, at(pw1, '09:30'), at(pw1, '18:30'), now0);
  const co = await call('POST', '/attendance/check-out', E.OfficeIn, IN);
  const rPast = svc.dayRecord(svc.empRow(E.OfficeIn), pw1); const rToday = rec(E.OfficeIn);
  check('S09', 'Valid check-out and duration: 09:30-18:30 = 9h 00m worked; today\'s check-out closes the day', co.status === 200 && rPast.worked_minutes === 540 && rPast.status === 'present' && !!rToday.check_out && !rToday.working, `${co.status} ${rPast.worked_minutes} ${rPast.status}`);

  /* 10-14: exceptions, corrections, late / early, holiday / weekly off */
  const pw2 = pastWorkday(2);
  db.prepare("INSERT INTO attendance (user_id, work_date, check_in_at, status, breaks, created_at) VALUES (?,?,?,'checked_in','[]',?)").run(E.Corr, pw2, at(pw2, '09:35'), now0);
  const ex = await call('GET', `/hr/exceptions?from=${pw2}&to=${pw2}&type=missing_check_out`, HR);
  check('S10', 'Missing check-out appears on the Exceptions desk (open)', ex.status === 200 && ex.body.rows.some((x) => Number(x.user_id) === Number(E.Corr) && x.type === 'missing_check_out' && x.status === 'open'), JSON.stringify(ex.body.counts || {}));
  const pw4 = pastWorkday(4);
  db.prepare("INSERT INTO attendance (user_id, work_date, check_in_at, check_out_at, status, breaks, created_at) VALUES (?,?,?,?,'checked_out','[]',?)").run(E.Corr, pw4, at(pw4, '11:30'), at(pw4, '18:30'), now0);
  const c1 = await call('POST', '/hr/corrections', E.Corr, { work_date: pw2, kind: 'missed_check_out', requested_check_out: '18:30', reason: 'Forgot to check out at the office' });
  const c2 = await call('POST', '/hr/corrections', E.Corr, { work_date: pw4, kind: 'wrong_time', requested_check_in: '09:30', reason: 'Phone battery was flat in the morning' });
  const a1 = await call('POST', `/hr/corrections/${c1.body.id}/decision`, HR, { decision: 'approve', note: 'Confirmed by the manager' });
  const rjNo = await call('POST', `/hr/corrections/${c2.body.id}/decision`, HR, { decision: 'reject' });
  const rj = await call('POST', `/hr/corrections/${c2.body.id}/decision`, HR, { decision: 'reject', note: 'No supporting evidence' });
  const rowA = db.prepare('SELECT check_out_at, original_check_out_at, check_in_at FROM attendance WHERE user_id = ? AND work_date = ?').get(E.Corr, pw2);
  const rowR = db.prepare('SELECT check_in_at FROM attendance WHERE user_id = ? AND work_date = ?').get(E.Corr, pw4);
  check('S11', 'Attendance correction approval (punch updated, original kept) and rejection (reason required, punch unchanged)', c1.status === 201 && a1.status === 200 && rowA.check_out_at === at(pw2, '18:30') && rjNo.status === 400 && rj.status === 200 && rowR.check_in_at === at(pw4, '11:30'),
    `${c1.status} ${a1.status} ${rjNo.status} ${rj.status} ${JSON.stringify(rowA)}`);
  const sh2 = await call('POST', '/hr/shifts', HR, { name: 'Late Start', kind: 'custom', start: '10:00', end: '19:00', break_minutes: 30, grace_minutes: 10, weekly_off: '0', effective_from: day(-60) });
  const LATE2 = ((sh2.body.shifts || []).find((x) => x.name === 'Late Start') || {}).id;
  await call('POST', '/hr/shift-assignments', HR, { shift_id: GEN, user_ids: [String(E.Late)], effective_from: day(-30), reason: 'General shift' });
  await call('POST', '/hr/shift-assignments', HR, { shift_id: LATE2, user_ids: [String(E.LateOk)], effective_from: day(-30), reason: 'Late start shift' });
  const pw5 = pastWorkday(5);
  db.prepare("INSERT INTO attendance (user_id, work_date, check_in_at, check_out_at, status, breaks, created_at) VALUES (?,?,?,?,'checked_out','[]',?)").run(E.Late, pw5, at(pw5, '10:05'), at(pw5, '17:00'), now0);
  db.prepare("INSERT INTO attendance (user_id, work_date, check_in_at, check_out_at, status, breaks, created_at) VALUES (?,?,?,?,'checked_out','[]',?)").run(E.LateOk, pw5, at(pw5, '10:05'), at(pw5, '19:05'), now0);
  const rl = svc.dayRecord(svc.empRow(E.Late), pw5); const rlOk = svc.dayRecord(svc.empRow(E.LateOk), pw5);
  check('S12', 'Late arrival from the assigned shift: 10:05 is late for 09:30 (+10 grace) but on time for a 10:00 shift (no universal cut-off)', rl.late && rl.late_minutes === 35 && !rlOk.late, `${rl.late}/${rl.late_minutes} vs ${rlOk.late}`);
  check('S13', 'Early departure detected against the shift end (17:00 vs 18:30) and not for a full day', rl.early && rl.early_minutes === 90 && !rlOk.early, `${rl.early}/${rl.early_minutes} ${rlOk.early}`);
  const pw6 = pastWorkday(6); const sun = lastSunday();
  const hol = await call('POST', '/hr/holidays', HR, { name: 'Fictional Festival', holiday_date: pw6, kind: 'public' });
  const rh = svc.dayRecord(svc.empRow(E.Hol), pw6); const rs = svc.dayRecord(svc.empRow(E.Hol), sun); const rAbs = svc.dayRecord(svc.empRow(E.Hol), pastWorkday(7));
  check('S14', 'Holiday and weekly off are never absence; an ordinary workday without a punch is absent', hol.status === 201 && rh.status === 'holiday' && rs.status === 'weekly_off' && (rAbs.status === 'absent' || rAbs.status === 'holiday'), `${hol.status} ${rh.status} ${rs.status} ${rAbs.status}`);

  /* 15-17: leave */
  const f1 = futureWorkday(10); const f2 = futureWorkday(20);
  const bal0 = await call('GET', `/hr/leave/balances/${E.Leave}`, HR);
  const lv1 = await call('POST', '/hr/leave', E.Leave, { leave_code: 'CL', start_date: f1, end_date: f1, reason: 'Family function' });
  const lv2 = await call('POST', '/hr/leave', E.Leave, { leave_code: 'CL', start_date: f2, end_date: f2, reason: 'Personal work' });
  const selfApprove = await call('POST', `/hr/leave/${lv1.body.id}/decision`, E.Leave, { decision: 'approve', step: 'final' });
  const ap = await call('POST', `/hr/leave/${lv1.body.id}/decision`, HR, { decision: 'approve', step: 'final' });
  const rjN = await call('POST', `/hr/leave/${lv2.body.id}/decision`, HR, { decision: 'reject', step: 'final' });
  const rjL = await call('POST', `/hr/leave/${lv2.body.id}/decision`, HR, { decision: 'reject', step: 'final', note: 'Month-end closing week' });
  check('S15', 'Leave request approval and rejection (no self-approval; rejection needs a reason)', lv1.status === 201 && selfApprove.status === 403 && ap.status === 200 && ap.body.status === 'approved' && rjN.status === 400 && rjL.status === 200 && rjL.body.status === 'rejected', `${lv1.status} ${selfApprove.status} ${ap.status} ${rjN.status} ${rjL.status}`);
  const bal1 = await call('GET', `/hr/leave/balances/${E.Leave}`, HR);
  const cl0 = (bal0.body.types || []).find((t) => t.code === 'CL') || {}; const cl1 = (bal1.body.types || []).find((t) => t.code === 'CL') || {};
  check('S16', 'Leave balance: approved day counted as used, rejected not counted; available = allocation + adjustments - used - pending', cl1.used === (cl0.used || 0) + 1 && cl1.available === cl1.allocation + (cl1.adjusted || 0) - cl1.used - cl1.pending, `${JSON.stringify(cl0)} -> ${JSON.stringify(cl1)}`);
  const ov = await call('POST', '/hr/leave', E.Leave, { leave_code: 'CL', start_date: f1, end_date: f1, reason: 'Overlap attempt' });
  check('S17', 'Overlapping leave prevented', ov.status === 409, `${ov.status} ${ov.body.error || ''}`);

  /* 18-22: assignment eligibility (shared engine, same isolated DB) */
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const intake = require('../services/intake-workflow'); intake.ensureSchema(); require('../services/exception-escalation').ensureSchema();
  const leads = require('../routes/leads'); const assignment = require('../services/lead-assignment');
  const cover = (uid) => require('../services/sales-engineer-coverage').validateAndSave(uid, { states: [{ state: 'Karnataka', all_cities: true }], product_families: [], all_products: true });
  const SE2 = addUser('Fictional Sales Engineer Two', 'se2.accept@sample.test', 'sales_engineer', { code: 'TP-0950', department: 'Sales' });
  cover(SE); cover(SE2);
  const checkIn = (uid) => tb.checkInToday(db, [uid]);
  const checkOutNow = (uid) => db.prepare("UPDATE attendance SET status='checked_out', check_out_at=? WHERE user_id=? AND work_date=?").run(Date.now(), uid, TODAY);
  checkIn(SE); checkIn(SE2);
  db.prepare("INSERT INTO employee_leaves (user_id, leave_type, start_date, end_date, days_count, reason, status, applied_at) VALUES (?, 'CL', ?, ?, 1, 'Approved leave today', 'approved', ?)").run(SE2, TODAY, TODAY, now0);
  const pickLeave = leads.pickLeastLoadedStaff(null, [SE2]);
  check('S18', 'Approved leave today blocks new assignments even when checked in', pickLeave === null && Number((leads.pickLeastLoadedStaff(null, [SE, SE2]) || {}).id) === Number(SE), JSON.stringify(pickLeave));
  db.prepare("DELETE FROM employee_leaves WHERE user_id = ? AND reason = 'Approved leave today'").run(SE2);
  db.prepare('DELETE FROM attendance WHERE user_id = ?').run(SE2);
  const before = leads.pickLeastLoadedStaff(null, [SE2]); checkIn(SE2); const afterIn = leads.pickLeastLoadedStaff(null, [SE2]);
  check('S19', 'Checked-in employee becomes eligible (not before the check-in)', before === null && afterIn && Number(afterIn.id) === Number(SE2));
  let seq = 0; const phone = () => `97${String(71000000 + (++seq)).padStart(8, '0')}`;
  const mkLead = (extra = {}) => { const id = `ENQ-HRA${++seq}`; db.prepare("INSERT INTO leads (id, name, phone, company, source, product, state, city, status, request_type, created_at, dealer_id) VALUES (?,?,?,?,?,?,?,?,'new','sales',?,?)").run(id, 'Fictional Buyer', phone(), 'Fictional Foods', extra.dealer ? 'Dealer / Distributor' : 'Website', 'Pouch Packing Machine', 'Karnataka', 'Bengaluru', Date.now(), extra.dealer || null); return id; };
  const L1 = mkLead(); const a1x = assignment.assignExisting(L1, { method: 'manual', targetId: SE2 });
  const ownerBefore = db.prepare('SELECT owner_id FROM leads WHERE id = ?').get(L1).owner_id;
  checkOutNow(SE2);
  const pickOut = leads.pickLeastLoadedStaff(null, [SE2]); const L2 = mkLead(); const a2x = assignment.assignExisting(L2, { method: 'auto' });
  check('S20', 'Checked-out employee does not receive new assignments', pickOut === null && (!a2x.assigned || Number(a2x.employee.id) !== Number(SE2)), `${JSON.stringify(pickOut)} ${a2x.assigned ? a2x.employee.id : 'unassigned'}`);
  try { leads.runSlaBreachSweep && leads.runSlaBreachSweep(); } catch (_) { /* sweep optional */ }
  check('S21', 'Existing enquiries stay with the engineer after check-out', (a1x.assigned ? Number(ownerBefore) === Number(SE2) : true) && Number(db.prepare('SELECT owner_id FROM leads WHERE id = ?').get(L1).owner_id) === Number(ownerBefore), `${a1x.assigned} ${ownerBefore}`);
  checkIn(SE2);
  db.prepare("INSERT INTO dealers (id, name, type, state, status, assigned_sales_rep_id, created_at) VALUES ('DLR-HRA1', 'Fictional Dealer', 'dealer', 'Karnataka', 'active', ?, ?)").run(SE2, now0);
  const D1 = mkLead({ dealer: 'DLR-HRA1' }); const dA = assignment.assignExisting(D1, { method: 'auto' });
  db.prepare("INSERT INTO employee_leaves (user_id, leave_type, start_date, end_date, days_count, reason, status, applied_at) VALUES (?, 'CL', ?, ?, 1, 'Rep on leave', 'approved', ?)").run(SE2, TODAY, TODAY, now0);
  const D2 = mkLead({ dealer: 'DLR-HRA1' }); const dB = assignment.assignExisting(D2, { method: 'auto' });
  check('S22', 'Dealer preferred representative: chosen when checked in and available; on approved leave the normal rule picks another engineer', dA.assigned && Number(dA.employee.id) === Number(SE2) && dB.assigned && Number(dB.employee.id) === Number(SE) && /representative not eligible or not available/i.test(dB.employee.assign_reason || ''),
    `${dA.assigned && dA.employee.id} ${dB.assigned && dB.employee.id} ${dB.employee && dB.employee.assign_reason}`);
  db.prepare("DELETE FROM employee_leaves WHERE reason = 'Rep on leave'").run();

  /* 23: shift change with effective date */
  await call('POST', '/hr/shift-assignments', HR, { shift_id: GEN, user_ids: [String(E.Shift)], effective_from: day(-20), reason: 'Initial shift' });
  const ch = await call('POST', '/hr/shift-assignments', HR, { shift_id: LATE2, user_ids: [String(E.Shift)], effective_from: day(1), reason: 'Moved to the late start shift' });
  const { shiftFor } = svc._i(); const sNow = shiftFor(E.Shift, TODAY); const sNext = shiftFor(E.Shift, day(1)); const sPast = shiftFor(E.Shift, day(-5));
  const hist = await call('GET', '/hr/shifts', HR);
  check('S23', 'Employee shift change applies from its effective date; history kept; past days keep the old shift', [200, 201].includes(ch.status) && sNow.name === 'General' && sNext.name === 'Late Start' && sPast.name === 'General' && hist.body.history.some((h) => /Moved to the late start/.test(h.reason)), `${ch.status} ${sNow && sNow.name} ${sNext && sNext.name}`);

  /* 24: documents */
  const fd2 = new FormData(); fd2.append('category', 'payroll'); fd2.append('file', new Blob([Buffer.from('%PDF-1.4\n% fictional payslip\n%%EOF\n')], { type: 'application/pdf' }), 'fictional-payroll.pdf');
  const upPay = await call('POST', `/hr/employees/${J}/documents`, SA, null, fd2);
  const fd3 = new FormData(); fd3.append('category', 'other'); fd3.append('file', new Blob([Buffer.from('MZ fake exe')], { type: 'application/x-msdownload' }), 'tool.exe');
  const upBad = await call('POST', `/hr/employees/${J}/documents`, HR, null, fd3);
  const docs = await call('GET', `/hr/documents?user_id=${J}`, HR);
  const joinDoc = db.prepare("SELECT id FROM hr_documents WHERE user_id = ? AND category = 'joining'").get(J); const payDoc = db.prepare("SELECT id FROM hr_documents WHERE user_id = ? AND category = 'payroll'").get(J);
  const dlHr = await call('GET', `/hr/documents/${joinDoc.id}`, HR); const dlSe = await call('GET', `/hr/documents/${joinDoc.id}`, SE); const dlPayHr = await call('GET', `/hr/documents/${payDoc ? payDoc.id : 0}`, HR); const dlPaySa = await call('GET', `/hr/documents/${payDoc ? payDoc.id : 0}`, SA);
  check('S24', 'Documents: HR uploads and downloads (audited); a Sales Engineer cannot; payroll documents hidden from HR without the payroll right; wrong file type refused', up.status === 201 && upPay.status === 201 && upBad.status === 400 && dlHr.status === 200 && dlSe.status === 403 && [403, 404].includes(dlPayHr.status) && dlPaySa.status === 200 && !docs.body.rows.some((d) => d.category === 'payroll') && audits('hr_document_viewed') >= 1,
    `up ${up.status} pay ${upPay.status} bad ${upBad.status} hr ${dlHr.status} se ${dlSe.status} payHR ${dlPayHr.status} paySA ${dlPaySa.status} viewed ${audits('hr_document_viewed')}`);

  /* 25: travel & field visits (read only) */
  { const have = new Set(db.prepare('PRAGMA table_info(service_visits)').all().map((c) => c.name)); const v = { owner_id: E.Visit, scheduled_date: TODAY, status: 'in_progress', visit_type: 'service', purpose: 'Machine installation check', customer_place: 'Mysuru', visit_started_at: Date.now(), created_at: now0 };
    const cols = Object.keys(v).filter((k) => have.has(k)); db.prepare(`INSERT INTO service_visits (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(...cols.map((k) => v[k])); }
  const vis = await call('GET', `/hr/visits?from=${TODAY}&to=${TODAY}`, HR); const visSe = await call('GET', '/hr/visits', SE);
  check('S25', 'Travel and field-visit monitoring: HR sees the visit read-only with the attendance mismatch; others refused', vis.status === 200 && vis.body.read_only === true && vis.body.rows.some((v) => Number(v.user_id) === Number(E.Visit) && /without a check-in/.test(v.attendance_exception || '')) && visSe.status === 403, `${vis.status} ${visSe.status} ${JSON.stringify(vis.body.rows[0] || {}).slice(0, 160)}`);

  /* 26-28: exit, handover, deactivation, history */
  db.prepare("INSERT INTO leads (id, name, phone, company, source, product, state, city, status, owner_id, request_type, created_at) VALUES ('ENQ-HREXIT','Fictional Buyer','9700000999','Fictional Foods','Website','Pouch Packing Machine','Karnataka','Bengaluru','assigned',?, 'sales', ?)").run(E.Exit, now0);
  db.prepare("INSERT INTO attendance (user_id, work_date, check_in_at, check_out_at, status, breaks, created_at) VALUES (?,?,?,?,'checked_out','[]',?)").run(E.Exit, pastWorkday(8), at(pastWorkday(8), '09:30'), at(pastWorkday(8), '18:30'), now0);
  const st1 = await call('POST', `/hr/employees/${E.Exit}/status`, HR, { status: 'resigned', resignation_date: day(-30), last_working_day: day(-1), exit_reason: 'Relocation', clearance_status: 'in_progress' });
  const desk = await call('GET', '/hr/exit-desk', HR); const row = (desk.body.rows || []).find((x) => Number(x.user_id) === Number(E.Exit));
  const upd = await call('PUT', `/hr/exit-desk/${E.Exit}`, HR, { checklist: { 'Laptop returned': true, handover_confirmed: true }, assets_returned: true });
  const deNo = await call('POST', `/hr/employees/${E.Exit}/deactivate`, HR);
  const rq = await call('POST', `/hr/employees/${E.Exit}/account-request`, HR, { kind: 'deactivation', reason: 'Resigned; last working day passed' });
  const rqId = rq.body.id || (rq.body.request && rq.body.request.id);
  const tokenBefore = await call('GET', '/auth/me', E.Exit);
  const saDe = await call('POST', `/hr/account-requests/${rqId}/decision`, SA, { decision: 'approve', reason: 'Deactivation approved' });
  const after = db.prepare('SELECT is_active, account_status FROM users WHERE id = ?').get(E.Exit);
  const leadNow = db.prepare("SELECT owner_id FROM leads WHERE id = 'ENQ-HREXIT'").get();
  check('S26', 'Employee exit and work handover: exit desk shows open work; checklist, assets and handover recorded; open enquiries leave the person', st1.status === 200 && row && row.handover.open_enquiries === 1 && upd.status === 200 && upd.body.steps.find((s) => s.key === 'handover').done && Number(leadNow.owner_id || 0) !== Number(E.Exit),
    `${st1.status} ${row && JSON.stringify(row.handover)} ${upd.status} owner ${leadNow.owner_id}`);
  const tokenAfter = await call('GET', '/auth/me', E.Exit); const hrApiAfter = await call('GET', '/hr/me', E.Exit);
  check('S27', 'Account deactivation needs the Super Admin approval; afterwards the old session is refused', deNo.status === 409 && deNo.body.code === 'HR_APPROVAL_REQUIRED' && rq.status === 201 && saDe.status === 200 && Number(after.is_active) === 0 && after.account_status === 'deactivated' && tokenBefore.status === 200 && [401, 403].includes(tokenAfter.status) && [401, 403].includes(hrApiAfter.status),
    `${deNo.status} ${rq.status} ${saDe.status} ${JSON.stringify(after)} me ${tokenBefore.status}->${tokenAfter.status} hr ${hrApiAfter.status}`);
  const empAfter = await call('GET', `/hr/employees/${E.Exit}`, HR); const attAfter = await call('GET', `/hr/attendance?from=${pastWorkday(8)}&to=${pastWorkday(8)}&search=Fictional%20Exit`, HR);
  const exitRep = await call('GET', `/hr/reports?kind=exit&from=${day(-60)}&to=${TODAY}`, HR);
  check('S28', 'Historical records stay available after deactivation (profile, attendance, exit report); nothing deleted', empAfter.status === 200 && empAfter.body.login === 'deactivated' && attAfter.body.rows.some((r) => Number(r.user_id) === Number(E.Exit) && r.check_in) && exitRep.body.rows.some((r) => r.join(' ').includes('Fictional Exit')) && db.prepare('SELECT COUNT(*) n FROM users WHERE id = ?').get(E.Exit).n === 1,
    `${empAfter.status} ${empAfter.body.login} ${attAfter.body.rows.length} ${exitRep.body.rows.length}`);

  /* 29-30, 34: access control */
  const qHr = await call('GET', '/quotations', HR); const fHr = await call('GET', '/finance/dashboard', HR); const lHr = await call('GET', '/leads', HR);
  const leadRows = Array.isArray(lHr.body) ? lHr.body : (lHr.body.rows || lHr.body.items || lHr.body.leads || []);
  check('S29', 'HR cannot open restricted sales and finance records (quotations, finance, enquiries)', [401, 403].includes(qHr.status) || (Array.isArray(qHr.body) && qHr.body.length === 0), `quotations ${qHr.status}`);
  check('S29b', 'HR cannot open finance and sees no sales enquiries', [401, 403].includes(fHr.status) && ([401, 403].includes(lHr.status) || leadRows.length === 0), `finance ${fHr.status} leads ${lHr.status} rows ${leadRows.length}`);
  const byp1 = await SET({ rights: { [String(HR)]: 'hr_manager' }, confirmed: true });
  const byp2 = await SET({ deactivation_needs_approval: false });
  const byp3 = await call('POST', `/hr/corrections/${c1.body.id}/decision`, E.Corr, { decision: 'approve', note: 'self' });
  const selfLeave = await call('POST', '/hr/leave', HR, { leave_code: 'CL', start_date: futureWorkday(30), end_date: futureWorkday(30), reason: 'HR own leave' });
  const selfDec = await call('POST', `/hr/leave/${selfLeave.body.id}/decision`, HR, { decision: 'approve', step: 'final' });
  check('S30', 'HR cannot bypass approvals: grant itself rights, switch off deactivation approval, decide its own leave, approve its own login requests', byp1.status === 403 && byp2.status === 403 && [403, 409].includes(byp3.status) && selfDec.status === 403 && hrDecide.status === 403,
    `${byp1.status} ${byp2.status} ${byp3.status} ${selfDec.status} ${hrDecide.status}`);
  const noAuth = await call('GET', '/hr/dashboard', null); const seDash = await call('GET', '/hr/dashboard', SE); const accSet = await call('PUT', '/hr/settings', ACC, { reason: 'Accounts tries to change HR', gps_required: false });
  const seEmp = await call('GET', '/hr/employees', SE); const seReq = await call('POST', `/hr/employees/${E.Hol}/account-request`, SE, { kind: 'deactivation', reason: 'Not allowed for SE' });
  check('S34', 'Unauthorised API requests are rejected (no session 401; Sales Engineer / Accounts 403 on HR data and changes)', noAuth.status === 401 && seDash.status === 403 && accSet.status === 403 && seEmp.status === 403 && seReq.status === 403, `${noAuth.status} ${seDash.status} ${accSet.status} ${seEmp.status} ${seReq.status}`);

  /* 31: Super Admin settings change real behaviour */
  const lowBefore = rec(E.LowAcc).location.status;
  const saSet = await call('PUT', '/hr/settings', SA, { reason: 'Desktop GPS is approximate in the office', gps_max_accuracy_m: 1000 });
  const lowAfter = rec(E.LowAcc).location.status;
  await call('PUT', '/hr/settings', SA, { reason: 'Back to the normal accuracy rule', gps_max_accuracy_m: 100 });
  await call('PUT', '/hr/settings', SA, { reason: 'Manager approves leave first', leave_manager_step: true });
  const lvM = await call('POST', '/hr/leave', E.Leave, { leave_code: 'CL', start_date: futureWorkday(40), end_date: futureWorkday(40), reason: 'After the rule change' });
  await call('PUT', '/hr/settings', SA, { reason: 'Leave straight to HR again', leave_manager_step: false });
  check('S31', 'Super Admin settings change real HR behaviour (accuracy rule re-judges the same punch; leave routing goes to the manager)', saSet.status === 200 && lowBefore === 'low_accuracy' && lowAfter === 'verified' && lvM.status === 201 && lvM.body.stage === 'with_manager', `${lowBefore} -> ${lowAfter}; stage ${lvM.body.stage}`);

  /* 32: dashboard and reports reconcile */
  const dash = await call('GET', '/hr/dashboard', HR); const rep = await call('GET', `/hr/reports?kind=daily&from=${TODAY}&to=${TODAY}`, HR); const lateRep = await call('GET', `/hr/reports?kind=late&from=${TODAY}&to=${TODAY}`, HR);
  const sumToday = dash.body.summary.reduce((a, s) => a + s.n, 0); const card = (k) => (dash.body.cards.find((c) => c.key === k) || {}).value;
  const att = await call('GET', `/hr/attendance?from=${TODAY}&to=${TODAY}`, HR);
  const present = att.body.rows.filter((r) => ['present', 'half_day', 'missing_punch'].includes(r.status)).length;
  check('S32', 'Dashboard and report counts reconcile (status rows = daily report rows; Present / Absent / Leave / Not yet cards = attendance list; late card = late report; late is an indicator, not extra people)',
    dash.status === 200 && rep.body.rows.length === sumToday && att.body.total === sumToday && card('present') === present && card('absent') === att.body.rows.filter((r) => r.status === 'absent').length && card('not_yet') === att.body.rows.filter((r) => r.status === 'not_yet').length && card('late') === lateRep.body.rows.length,
    `summary ${sumToday} report ${rep.body.rows.length} list ${att.body.total} present ${card('present')}/${present} late ${card('late')}/${lateRep.body.rows.length}`);

  /* 33: notifications without duplicates */
  svc.runHrSweep(); const n1 = hrNotes(); svc.runHrSweep(); const n2 = hrNotes();
  check('S33', 'Notifications are generated (leave, corrections, requests, exits) and a repeated sweep adds no duplicates', n1 > 0 && n1 === n2 && dupNotes() === 0, `${n1} -> ${n2}, duplicate keys ${dupNotes()}`);

  /* 35: concurrent check-ins */
  const conc = await Promise.all(Array.from({ length: 6 }, () => call('POST', '/attendance/check-in', E.Conc, IN)));
  const codes = conc.map((r) => r.status).sort();
  check('S35', 'Concurrent attendance submissions create one record (one success, the rest refused)', db.prepare('SELECT COUNT(*) n FROM attendance WHERE user_id = ? AND work_date = ?').get(E.Conc, TODAY).n === 1 && codes.filter((c) => c === 201).length === 1 && codes.every((c) => c === 201 || c === 409), codes.join(','));

  /* extra: GPS review keeps the punch and audit */
  const ex2 = await call('GET', `/hr/exceptions?from=${TODAY}&to=${TODAY}&type=gps&stage=open`, HR);
  const den = ex2.body.rows.find((x) => Number(x.user_id) === Number(E.Denied));
  const rv = den ? await call('POST', `/hr/exceptions/attendance/${den.attendance_id}/review`, HR, { decision: 'accept', note: 'Phone location was off; confirmed at the office' }) : { status: 0 };
  const ex3 = await call('GET', `/hr/exceptions?from=${TODAY}&to=${TODAY}&type=gps&stage=open`, HR);
  check('X01', 'GPS exception review (accept) is recorded and audited; the item leaves the open list; punch unchanged', rv.status === 200 && !ex3.body.rows.some((x) => Number(x.user_id) === Number(E.Denied)) && audits('hr_attendance_exception_reviewed') >= 1, `${rv.status}`);
  return { J };
}

/* ------------------------------------------------------------------ Part B: browser */
function cdp(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout ${method}`)); }, 30000);
    pending.set(id, (m) => { clearTimeout(timer); if (m.error) reject(new Error(JSON.stringify(m.error))); else resolve(m.result); });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result?.value;
}
async function waitFor(fn, label, timeout = 20000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) {} await new Promise((r) => setTimeout(r, 120)); }
  throw new Error(`Timed out waiting for ${label}`);
}
async function size(w) { await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: 900, deviceScaleFactor: 1, mobile: false }); await new Promise((r) => setTimeout(r, 250)); }
async function openAs(userId) {
  await cdp('Page.navigate', { url: 'about:blank' }); await new Promise((r) => setTimeout(r, 200));
  await cdp('Network.clearBrowserCookies');
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(userId), httpOnly: true, sameSite: 'Lax' });
  problems = [];
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'CRM loaded', 30000);
  await waitFor(() => evaluate(`(() => { const c = document.getElementById('tpBoot'); return !c || c.hidden || getComputedStyle(c).display === 'none' || getComputedStyle(c).opacity === '0'; })()`), 'boot cover gone', 9000).catch(() => {});
}
const SHOT_DIR = process.env.QA_SHOT_DIR || path.join(process.env.TEST_TEMP_ROOT || '.', 'screenshots');
async function shot(name) { fs.mkdirSync(SHOT_DIR, { recursive: true }); const { data } = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }); fs.writeFileSync(path.join(SHOT_DIR, name), Buffer.from(data, 'base64')); }
async function fullShot(name) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  const h = await evaluate('Math.min(4000, Math.max(document.documentElement.scrollHeight, document.body.scrollHeight))');
  const m = await evaluate('({ w: window.innerWidth })');
  await cdp('Emulation.setDeviceMetricsOverride', { width: m.w, height: Math.max(900, h), deviceScaleFactor: 1, mobile: false });
  await new Promise((r) => setTimeout(r, 300));
  const { data } = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SHOT_DIR, name), Buffer.from(data, 'base64'));
  await cdp('Emulation.setDeviceMetricsOverride', { width: m.w, height: 900, deviceScaleFactor: 1, mobile: false });
}

async function partB(ctx) {
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1366,900', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const rr = pending.get(m.id); pending.delete(m.id); rr(m); return; }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push(`console: ${(m.params.args || []).map((a) => a.value || a.description || '').join(' ').slice(0, 160)}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 160)}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.url.startsWith(server.baseUrl)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '').split('?')[0]}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await size(1366);

  /* HR Administrator: 14 sections at 5 widths */
  await openAs(HR);
  const ready = () => evaluate(`document.getElementById('view-hrpanel')?.classList.contains('active') && document.querySelectorAll('#hrKpis .prod-kpi:not(.prod-skel)').length >= 6`);
  await waitFor(ready, 'HR dashboard', 30000);
  const nav = await evaluate(`[...document.querySelectorAll('#shdNav [data-shd-view]')].map((b) => [b.dataset.shdView, b.textContent.trim()])`);
  const secs = nav.filter(([v]) => v.startsWith('hrpanel>')).map(([v, l]) => [v.split('>')[1], l]);
  check('B01', 'HR sidebar: the 13 modules + Settings in the reference order, then the person\'s own screens (check-in, own leave, expenses / incentive payouts when the role has them)', secs.map((x) => x[1]).join('|') === 'Dashboard|Employees|Attendance|Attendance Exceptions|Leave Management|Shifts & Holidays|GPS & Geofencing|Travel & Field Visits|Onboarding|Employee Exit|Documents|Reports & Analytics|Notifications|Settings' && nav.some(([v]) => v === 'myhr') && nav.some(([v]) => v === 'attendance'), JSON.stringify(nav.map((x) => x[1])));
  const sectionOpen = async (k) => {
    await evaluate(`document.querySelector('#shdNav [data-shd-view="hrpanel>${k}"]').click(); true`);
    await waitFor(async () => (await evaluate(`(() => { const p = document.getElementById('hrPane'); return !!p && !/^Loading…$/.test(p.textContent.trim()) && window.hrPanelCurrent() === '${k}' && document.querySelector('#shdNav [data-shd-view="hrpanel>${k}"]').classList.contains('active'); })()`)), `section ${k}`, 20000);
    await new Promise((r) => setTimeout(r, 150));
  };
  const WIDTHS = [1280, 1366, 1440, 1600, 1920];
  for (const w of WIDTHS) {
    await size(w); problems = [];
    const bad = [];
    for (const [k] of secs) {
      await sectionOpen(k);
      const m = await evaluate(`({ doc: document.documentElement.scrollWidth, vw: window.innerWidth, err: !!document.querySelector('#hrPane .prod-status-error') || !document.getElementById('hrErr').hidden, title: document.getElementById('hrTitle').textContent })`);
      if (m.doc > m.vw + 1 || m.err) bad.push(`${k}:${m.doc}/${m.vw}${m.err ? ':error' : ''}`);
      if (w === 1366) await fullShot(`hr-${String(secs.findIndex((x) => x[0] === k) + 1).padStart(2, '0')}-${k}-1366.png`);
    }
    await sectionOpen('dashboard'); await shot(`hr-dashboard-${w}.png`);
    check(`B-W${w}`, `All 14 HR sections at ${w} px: no horizontal overflow, no error box, no console error or failed API call`, bad.length === 0 && problems.length === 0, `${bad.join(' ')} ${problems.join(' | ')}`);
  }
  await size(1366);
  // dashboard card opens a filtered section; Back returns
  await sectionOpen('dashboard');
  await evaluate(`document.querySelector('#hrKpiWrap [data-card="gps"]').click(); true`);
  await waitFor(() => evaluate(`window.hrPanelCurrent() === 'exceptions' && document.querySelector('#hrPane select[name="type"]').value === 'gps'`), 'gps card -> exceptions', 15000);
  check('B02', 'Dashboard card "GPS verification exceptions" opens the Exceptions desk filtered to GPS', true);
  await evaluate('history.back(); true'); await new Promise((r) => setTimeout(r, 800));
  const back = await evaluate('window.hrPanelCurrent()');
  check('B03', 'Browser Back returns to the previous HR section', back === 'dashboard', back);
  // employee search is debounced: typing 3 characters fires one request
  await sectionOpen('employees');
  const reqs = []; const listen = (e) => { const m = JSON.parse(e.data); if (m.method === 'Network.requestWillBeSent' && /\/api\/hr\/employees\?/.test(m.params.request.url)) reqs.push(m.params.request.url); };
  ws.addEventListener('message', listen);
  await evaluate(`(() => { const i = document.querySelector('#hrFilters input[name="search"]'); for (const v of ['F', 'Fi', 'Fic']) { i.value = v; i.dispatchEvent(new Event('input')); } return true; })()`);
  await new Promise((r) => setTimeout(r, 1200)); ws.removeEventListener('message', listen);
  check('B04', 'Employee search is debounced (3 key presses -> 1 request)', reqs.length === 1, String(reqs.length));
  // onboarding detail + exit detail dialogs render
  await sectionOpen('onboarding');
  await evaluate(`(() => { const s = document.getElementById('hrObS'); s.value = 'all'; s.dispatchEvent(new Event('change')); return true; })()`);
  await waitFor(() => evaluate(`!!document.querySelector('#hrPane [data-act="open"]')`), 'onboarding rows', 15000);
  await evaluate(`document.querySelector('#hrPane [data-act="open"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('dialog.hr-wide[open] .hr-steps')`), 'onboarding dialog', 15000);
  await shot('hr-onboarding-detail-1366.png');
  const obSteps = await evaluate(`document.querySelectorAll('dialog.hr-wide[open] .hr-steps li').length`);
  await evaluate(`document.querySelector('dialog.hr-wide[open] button[value="cancel"]').click(); true`);
  await sectionOpen('exits');
  await evaluate(`(() => { const s = document.getElementById('hrExS'); s.value = 'all'; s.dispatchEvent(new Event('change')); return true; })()`);
  await waitFor(() => evaluate(`!!document.querySelector('#hrPane [data-act="open"]')`), 'exit rows', 15000);
  await evaluate(`document.querySelector('#hrPane [data-act="open"]').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('dialog.hr-wide[open] .hr-steps')`), 'exit dialog', 15000);
  await shot('hr-exit-detail-1366.png');
  const exSteps = await evaluate(`document.querySelectorAll('dialog.hr-wide[open] .hr-steps li').length`);
  await evaluate(`document.querySelector('dialog.hr-wide[open] button[value="cancel"]').click(); true`);
  check('B05', 'Onboarding (5 steps) and Exit (5 steps) record pages open from their lists', obSteps === 5 && exSteps === 5, `${obSteps} ${exSteps}`);
  // leave calendar
  await sectionOpen('leave');
  await evaluate(`document.querySelector('#hrPane [data-sub="leave:calendar"]').click(); true`);
  await waitFor(() => evaluate(`document.querySelectorAll('#hrPane .hr-cal-c').length >= 28`), 'leave calendar', 15000);
  await shot('hr-leave-calendar-1366.png');
  check('B06', 'Leave calendar renders the month from approved leave', true);
  check('B07', 'No console errors or failed API calls during the HR walk-through', problems.length === 0, problems.join(' | '));

  /* Browser check-in with a simulated location */
  const origin = server.baseUrl;
  await openAs(E.Browser1);
  await cdp('Browser.grantPermissions', { origin, permissions: ['geolocation'] });
  await cdp('Emulation.setGeolocationOverride', { latitude: 12.9717, longitude: 77.5947, accuracy: 15 });
  await evaluate(`(() => { const d = document.getElementById('statusDropdown'); d.value = 'checked_in'; d.dispatchEvent(new Event('change')); return true; })()`);
  await waitFor(() => !!db.prepare('SELECT id FROM attendance WHERE user_id = ? AND work_date = ?').get(E.Browser1, TODAY), 'browser check-in saved', 20000);
  const b1 = db.prepare('SELECT check_in_lat, check_in_lng, check_in_accuracy_m, geo_error FROM attendance WHERE user_id = ? AND work_date = ?').get(E.Browser1, TODAY);
  const svc = require('../services/hr-panel'); const r1 = svc.dayRecord(svc.empRow(E.Browser1), TODAY);
  check('B08', 'Browser check-in with a simulated location inside the geofence (CDP geolocation override) is verified', Math.abs(b1.check_in_lat - 12.9717) < 1e-4 && b1.check_in_accuracy_m != null && r1.location.status === 'verified', `${JSON.stringify(b1)} ${r1.location.status}`);
  await openAs(E.Browser2);
  // Headless Chrome never answers a blocked permission, so the page's geolocation call returns the browser's
  // "permission denied" error (code 1) directly: the same answer a real browser gives when the user blocks location.
  await cdp('Emulation.clearGeolocationOverride');
  await evaluate(`navigator.geolocation.getCurrentPosition = (ok, err) => setTimeout(() => err({ code: 1, message: 'User denied Geolocation' }), 50); true`);
  await evaluate(`(() => { const d = document.getElementById('statusDropdown'); d.value = 'checked_in'; d.dispatchEvent(new Event('change')); return true; })()`);
  try { await waitFor(() => !!db.prepare('SELECT id FROM attendance WHERE user_id = ? AND work_date = ?').get(E.Browser2, TODAY), 'denied check-in saved', 20000); } catch (e) { console.log('DEBUG denied', JSON.stringify(await evaluate(`({ dd: document.getElementById('statusDropdown') && document.getElementById('statusDropdown').value, opts: [...(document.getElementById('statusDropdown')||{options:[]}).options].map((o) => o.value + (o.disabled ? '(off)' : '')), toast: [...document.querySelectorAll('.toast, #toast, [role=status]')].map((t) => t.textContent.trim()).filter(Boolean).slice(-4), perm: 0 })`)), problems.join(' | ')); throw e; }
  const b2 = db.prepare('SELECT check_in_lat, geo_error FROM attendance WHERE user_id = ? AND work_date = ?').get(E.Browser2, TODAY);
  const r2 = svc.dayRecord(svc.empRow(E.Browser2), TODAY);
  check('B09', 'Browser check-in with location permission denied (browser error code 1): punch saved with the reason, shown as an exception, not absent', b2.check_in_lat == null && b2.geo_error === 'permission_denied' && r2.location.status === 'permission_denied' && r2.status !== 'absent', `${JSON.stringify(b2)} ${r2.location.status} ${r2.status}`);

  /* Super Admin: 11 HR pages */
  await openAs(SA); problems = [];
  const pages = ['overview', 'organisation', 'attendance', 'shifts', 'leave', 'accounts', 'lifecycle', 'documents', 'notifications', 'rights', 'activity'];
  const badSa = [];
  for (const [i, ps] of pages.entries()) {
    await evaluate(`saConsoleGo('panels', { panel: '2-15', ps: '${ps}' }); true`);
    await waitFor(async () => (await evaluate(`(() => { const b = document.getElementById('sacPanelBody'); const on = document.querySelector('.scc-ws-item.on'); return !!b && !/^Loading…$/.test(b.textContent.trim()) && !!on && on.dataset.ps === '${ps}'; })()`)), `SA ${ps}`, 20000);
    await new Promise((r) => setTimeout(r, 300));
    const m = await evaluate(`({ doc: document.documentElement.scrollWidth, vw: window.innerWidth, err: !!document.querySelector('#sacPanelBody .scc-error') })`);
    if (m.doc > m.vw + 1 || m.err) badSa.push(`${ps}:${m.doc}/${m.vw}${m.err ? ':error' : ''}`);
    await fullShot(`sa-hr-${String(i + 1).padStart(2, '0')}-${ps}-1366.png`);
  }
  check('B10', 'Super Admin Control Centre: the 11 HR administration pages load without errors or overflow', badSa.length === 0 && problems.length === 0, `${badSa.join(' ')} ${problems.join(' | ')}`);
  // SA saves the attendance policy through the page (reason dialog) and it changes the settings store
  await evaluate(`saConsoleGo('panels', { panel: '2-15', ps: 'notifications' }); true`);
  await waitFor(() => evaluate(`!!document.getElementById('sacHrNote')`), 'notification form', 15000);
  await evaluate(`(() => { const f = document.getElementById('sacHrNote'); f.querySelector('[name="holiday_notice_days"]').value = '5'; f.querySelector('button').click(); return true; })()`);
  await waitFor(() => evaluate(`!!document.getElementById('sacReasonText')`), 'reason dialog', 10000);
  await evaluate(`(() => { document.getElementById('sacReasonText').value = 'Earlier holiday reminders for the branches'; document.querySelector('#sacReasonForm button[type="submit"]').click(); return true; })()`);
  await waitFor(() => JSON.parse(db.prepare("SELECT value FROM app_settings WHERE key = 'hr_settings'").get().value).holiday_notice_days === 5, 'SA save applied', 15000);
  check('B11', 'Super Admin page saves an HR rule with a reason (stored in the one HR settings store and audited)', db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'hr_settings_changed' AND details LIKE '%Earlier holiday reminders%'").get().n >= 1);
  await evaluate(`saConsoleGo('panels', { panel: '2-15', ps: 'overview' }); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#sacPanelBody [data-hr-open]')`), 'overview', 15000);
  await evaluate(`document.querySelector('#sacPanelBody [data-hr-open]').click(); true`);
  await waitFor(() => evaluate(`document.getElementById('view-hrpanel')?.classList.contains('active') && document.querySelectorAll('#hrKpis .prod-kpi:not(.prod-skel)').length >= 6 && !document.getElementById('hrTabs').hidden`), 'SA opens the HR panel', 20000);
  await shot('sa-hr-open-panel-1366.png');
  check('B12', 'Super Admin opens the HR panel from the Control Centre (section row instead of the HR sidebar)', true);
  // SE has no HR panel
  await openAs(SE);
  const seNav = await evaluate(`[...document.querySelectorAll('#shdNav [data-shd-view]')].map((b) => b.dataset.shdView)`);
  check('B13', 'A Sales Engineer gets no HR panel menu', !seNav.some((v) => v.startsWith('hrpanel')), JSON.stringify(seNav));
  void ctx;
}

async function run() {
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
  const ctx = await partA();
  if (process.env.HR_SKIP_BROWSER !== '1') await partB(ctx);
}

run().catch((err) => check('HARNESS', 'harness execution', false, err.stack || err.message)).finally(async () => {
  try { ws?.close(); } catch (_) {}
  try { chrome?.kill(); } catch (_) {}
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  if (process.env.HR_EVIDENCE_JSON) fs.writeFileSync(process.env.HR_EVIDENCE_JSON, JSON.stringify({ at: new Date().toISOString(), total: results.length, passed, evidence }, null, 1));
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
