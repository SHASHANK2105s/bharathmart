'use strict';

/**
 * HR panel performance check (12 Dec 2026 brief, section 22). Isolated database and server, fictional data only:
 * 400 employees, 31 days of attendance (about 10,600 rows), shifts, holidays, leave and corrections. Measures the HR
 * endpoints (median and worst of 5 runs) and 20 concurrent dashboard requests. Prints a JSON summary.
 * Run: node test/hr-performance-check.js   (HR_PERF_EMPLOYEES=800 for a bigger run)
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'hr-perf', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

const N = Number(process.env.HR_PERF_EMPLOYEES || 400); const DAYS = 31;
const IST = 5.5 * 3600000; const DAY = 86400000;
const day = (n) => new Date(Date.now() + IST + n * DAY).toISOString().slice(0, 10);
const at = (date, hm) => { const [h, m] = hm.split(':').map(Number); return Date.parse(`${date}T00:00:00Z`) - IST + (h * 60 + m) * 60000; };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };

async function run() {
  const t0 = Date.now();
  const now = Date.now();
  const HR = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at, availability_status, employee_code, department) VALUES ('Perf HR','perf.hr@sample.test','x','staff','hr_admin','all_india','Karnataka','Bengaluru',1,0,?,'Active','TP-5000','HR')").run(now).lastInsertRowid;
  const depts = ['Sales', 'Service', 'Production', 'Purchase', 'Accounts', 'Operations', 'Marketing'];
  const branches = [['Karnataka', 'Bengaluru'], ['Karnataka', 'Mysuru'], ['Tamil Nadu', 'Chennai'], ['Telangana', 'Hyderabad'], ['Maharashtra', 'Pune'], ['Kerala', 'Kochi']];
  const ins = db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at, availability_status, employee_code, department, designation, joining_date, manager_id)
    VALUES (?,?,'x','staff','production','self_leads_only',?,?,1,0,?,'Active',?,?,'Executive','2024-01-01',?)`);
  const ids = [];
  db.transaction(() => { for (let i = 0; i < N; i++) { const [stt, br] = branches[i % branches.length]; ids.push(ins.run(`Perf Employee ${i}`, `perf${i}@sample.test`, stt, br, now, `TP-${6000 + i}`, depts[i % depts.length], i > 10 ? ids[i % 10] : null).lastInsertRowid); } })();
  const svc = require('../services/hr-panel'); svc.ensure();
  db.prepare("INSERT INTO hr_shifts (name, kind, start_min, end_min, break_minutes, grace_minutes, weekly_off, status, created_by, created_at) VALUES ('General','general',570,1110,30,10,'[0]','active',?,?)").run(HR, now);
  const shiftId = db.prepare("SELECT id FROM hr_shifts WHERE name = 'General'").get().id;
  const sa = db.prepare('INSERT INTO hr_shift_assignments (user_id, shift_id, effective_from, reason, changed_by, changed_at) VALUES (?,?,?,?,?,?)');
  db.transaction(() => { for (const id of ids.slice(0, Math.floor(N * 0.8))) sa.run(id, shiftId, day(-60), 'Perf', HR, now); })();
  const attCols = db.prepare('PRAGMA table_info(attendance)').all().map((c) => c.name);
  for (const c of ['check_in_lat', 'check_in_lng', 'check_in_accuracy_m']) if (!attCols.includes(c)) db.exec(`ALTER TABLE attendance ADD COLUMN ${c} REAL`);
  const att = db.prepare("INSERT OR IGNORE INTO attendance (user_id, work_date, check_in_at, check_out_at, status, breaks, created_at, check_in_lat, check_in_lng, check_in_accuracy_m) VALUES (?,?,?,?,?,'[]',?,?,?,?)");
  let rows = 0;
  db.transaction(() => {
    for (let d = DAYS - 1; d >= 0; d--) {
      const date = day(-d); if (new Date(`${date}T00:00:00Z`).getUTCDay() === 0) continue;
      for (const [k, id] of ids.entries()) {
        if ((k + d) % 11 === 0) continue; // absent now and then
        const late = (k + d) % 7 === 0; const open = d === 0 || (k + d) % 29 === 0;
        att.run(id, date, at(date, late ? '10:05' : '09:25'), open ? null : at(date, (k + d) % 13 === 0 ? '17:00' : '18:35'), open ? 'checked_in' : 'checked_out', now, 12.97 + (k % 5) * 0.01, 77.59, (k % 9 === 0) ? 300 : 20);
        rows++;
      }
    }
  })();
  const lv = db.prepare("INSERT INTO employee_leaves (user_id, leave_type, start_date, end_date, days_count, reason, status, applied_at) VALUES (?, 'CL', ?, ?, 1, 'Perf leave', ?, ?)");
  db.transaction(() => { for (const [k, id] of ids.entries()) if (k % 6 === 0) lv.run(id, day(-(k % 20)), day(-(k % 20)), k % 12 === 0 ? 'approved' : 'pending', now); })();
  const seedMs = Date.now() - t0;
  const server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const cookie = `tp_token=${tokenFor(HR)}`;
  const get = async (p) => { const s = process.hrtime.bigint(); const r = await fetch(`${server.baseUrl}/api${p}`, { headers: { Cookie: cookie } }); const b = await r.text(); return { ms: Number(process.hrtime.bigint() - s) / 1e6, status: r.status, bytes: b.length }; };
  // settings for GPS evaluation
  await fetch(`${server.baseUrl}/api/hr/settings`, { method: 'PUT', headers: { Cookie: cookie, 'content-type': 'application/json' }, body: JSON.stringify({ reason: 'Performance check', gps_required: true, work_locations: [{ name: 'Bengaluru office', kind: 'office', lat: 12.9716, lng: 77.5946, radius_m: 300 }] }) });
  const month = `${day(0).slice(0, 7)}-01`;
  const endpoints = [
    ['Dashboard (today)', '/hr/dashboard'], ['Dashboard (this month)', '/hr/dashboard?period=month'], ['Employees page 1 (50)', '/hr/employees?page=1&size=50'], ['Employee search', '/hr/employees?search=Employee%2012&size=50'],
    ['Attendance today', `/hr/attendance?from=${day(0)}&to=${day(0)}`], ['Attendance 7 days', `/hr/attendance?from=${day(-6)}&to=${day(0)}`], ['Attendance 7 days, page 1 of 100 (screen)', `/hr/attendance?from=${day(-6)}&to=${day(0)}&page=1&size=100`], ['Exceptions 7 days', `/hr/exceptions?from=${day(-6)}&to=${day(0)}`],
    ['GPS page today', '/hr/gps'], ['Monthly report', `/hr/reports?kind=monthly&from=${month}&to=${day(0)}`], ['Daily report', `/hr/reports?kind=daily&from=${day(0)}&to=${day(0)}`],
    ['Leave requests', '/hr/leave'], ['Onboarding list', '/hr/onboarding'], ['Exit desk', '/hr/exit-desk'], ['Documents', '/hr/documents'], ['Notifications', '/hr/notifications'],
  ];
  const out = [];
  for (const [label, p] of endpoints) {
    await get(p); // warm
    const runs = []; let status = 0; let bytes = 0;
    for (let i = 0; i < 5; i++) { const r = await get(p); runs.push(r.ms); status = r.status; bytes = r.bytes; }
    runs.sort((a, b) => a - b);
    out.push({ endpoint: label, path: p.split('?')[0], status, median_ms: Math.round(runs[2]), worst_ms: Math.round(runs[4]), kb: Math.round(bytes / 1024) });
  }
  const s = process.hrtime.bigint(); const conc = await Promise.all(Array.from({ length: 20 }, () => get('/hr/dashboard')));
  const concMs = Number(process.hrtime.bigint() - s) / 1e6;
  const idx = db.prepare("SELECT name, tbl_name FROM sqlite_master WHERE type = 'index' AND tbl_name IN ('attendance','employee_leaves','attendance_corrections','hr_documents','hr_shift_assignments','hr_account_requests','hr_holidays','notifications') ORDER BY tbl_name, name").all();
  const summary = { at: new Date().toISOString(), node: process.version, employees: N, attendance_rows: rows, leave_rows: db.prepare('SELECT COUNT(*) n FROM employee_leaves').get().n, seed_ms: seedMs, results: out,
    concurrent: { requests: 20, endpoint: '/hr/dashboard', total_ms: Math.round(concMs), all_ok: conc.every((r) => r.status === 200), slowest_ms: Math.round(Math.max(...conc.map((r) => r.ms))) },
    indexes: idx.map((i) => `${i.tbl_name}.${i.name}`) };
  console.log(JSON.stringify(summary, null, 1));
  if (process.env.HR_PERF_JSON) require('fs').writeFileSync(process.env.HR_PERF_JSON, JSON.stringify(summary, null, 1));
  await tb.stopChild(server.child);
  const bad = out.filter((r) => r.status !== 200);
  console.log(`TOTAL: ${out.length + 1} | PASSED: ${out.length - bad.length + (summary.concurrent.all_ok ? 1 : 0)} | FAILED: ${bad.length + (summary.concurrent.all_ok ? 0 : 1)}`);
  process.exitCode = bad.length || !summary.concurrent.all_ok ? 1 : 0;
}
run().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => { try { db.close(); } catch (_) {} });
