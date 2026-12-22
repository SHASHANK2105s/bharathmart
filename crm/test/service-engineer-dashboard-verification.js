'use strict';

/**
 * Service Engineer dashboard + job sheet, against the Service Engineer role sheet (1 Dec 2026). Isolated DB / server:
 *   1. The dashboard lists the engineer's own jobs (ticket + AMC visit + installation) with model, serial, installation
 *      date, warranty and AMC status, the next step, and counts; it carries no prices / margins; another engineer's
 *      ticket is not in it; a Sales Engineer cannot open it.
 *   2. Parts used are recorded on a ticket the engineer is working on (not before check-in, not by another engineer).
 *   3. Site photo, video and service report upload; another engineer cannot download them.
 *   4. A follow-up visit is recommended -> the Karnataka Service Manager is told.
 *   5. GPS check-out sets the time and the time on site.
 *   6. Manuals: the Service Manager publishes, the engineer reads and downloads, the engineer cannot publish.
 *   7. Restrictions: no Customer POs (quotation values), no unrelated sales lead, no approving own expense, closure needs
 *      the customer's confirmation (or a manager's review).
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'service-engineer-dashboard', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function api(method, route, body, uid, raw) {
  const opts = { method, headers: { Cookie: `tp_token=${tokenFor(uid)}` } };
  if (raw) opts.body = raw; else if (body) { opts.headers['content-type'] = 'application/json'; opts.body = JSON.stringify(body); }
  const res = await fetch(`${server.baseUrl}/api${route}`, opts);
  const type = res.headers.get('content-type') || '';
  let data = null; if (type.includes('json')) { try { data = await res.json(); } catch (_) { } } else { data = await res.arrayBuffer().catch(() => null); }
  return { status: res.status, body: data, type };
}
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now(); const ENG = users.serviceKA; const ENG2 = users.serviceTN; const SALES = users.rajesh;
  const SM = db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at)
    VALUES ('Service Manager KA', 'sm.ka@sed.test', 'x', 'staff', 'service_manager', 'state_wise', 'Karnataka', 'Karnataka', 1, 0, ?)`).run(now).lastInsertRowid;
  db.prepare("INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at) VALUES ('ENQ-SED-1','Ravi Foods','Ravi Foods Pvt','9876500201','Karnataka','Mysuru','Karnataka','Website','Pouch Packing Machine','won',?,?)").run(SALES, now);
  db.prepare("INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at) VALUES ('ENQ-SED-X','Other Lead','Other Co','9876500299','Karnataka','Mysuru','Karnataka','Website','Filling Machine','new',?,?)").run(SALES, now);
  db.prepare("INSERT INTO orders (id, lead_id, item, amount, stage, order_date, total_amount, installation_completed_at, installation_status) VALUES ('ORD-SED-1','ENQ-SED-1','Pouch Packing Machine','590000','Installed',?,590000,?, 'completed')").run(now - 200 * 864e5, now - 180 * 864e5);
  db.prepare("INSERT INTO machines (id, serial_number, model_name, customer_lead_id, order_id, created_at, updated_at) VALUES ('MCH-SED-1','TP-PK-SED-1','VFFS PK-300','ENQ-SED-1','ORD-SED-1',?,?)").run(now, now);
  db.prepare("INSERT INTO warranties (id, machine_id, start_date, end_date, status, created_at, updated_at) VALUES ('WAR-SED-1','MCH-SED-1',?,?,'Active',?,?)").run(now - 180 * 864e5, now + 185 * 864e5, now, now);
  db.prepare("INSERT INTO amc (id, order_id, lead_id, start_date, expiry_date, visits_per_year, status) VALUES ('AMC-SED-1','ORD-SED-1','ENQ-SED-1',?,?,4,'active')").run(now - 10 * 864e5, now + 355 * 864e5);
  const T = db.prepare(`INSERT INTO service_complaints (id, name, company, phone, state, city, product, complaint, status, priority, owner_id, lead_id, machine_id, machine_serial_number, visit_scheduled_date, visit_started_at, check_in_gps_lat, check_in_gps_lng, created_at, updated_at, logged_by)
    VALUES (?,?,?,?,'Karnataka','Mysuru','Pouch Packing Machine',?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  T.run('SC-SED-1', 'Ravi Foods', 'Ravi Foods Pvt', '9876500201', 'Sealing jaw not heating', 'in_progress', 'high', ENG, 'ENQ-SED-1', 'MCH-SED-1', 'TP-PK-SED-1', today, now - 3600e3, 12.3, 76.6, now, now, SM);
  T.run('SC-SED-2', 'Ravi Foods', 'Ravi Foods Pvt', '9876500201', 'Film tracking issue', 'visit_scheduled', 'normal', ENG, 'ENQ-SED-1', 'MCH-SED-1', 'TP-PK-SED-1', '2026-01-02', null, null, null, now, now, SM);
  T.run('SC-SED-OTHER', 'Someone', null, '9876500300', 'Other engineer job', 'in_progress', 'normal', ENG2, null, null, null, today, now, null, null, now, now, SM);
  db.prepare("INSERT INTO service_visits (id, lead_id, amc_id, scheduled_date, status, owner_id, created_at) VALUES ('SV-SED-1','ENQ-SED-1','AMC-SED-1',?,'scheduled',?,?)").run(today, ENG, now);
  db.prepare("INSERT INTO orders (id, lead_id, item, amount, stage, order_date, total_amount, installation_status, installation_scheduled_date, installation_engineer_id) VALUES ('ORD-SED-2','ENQ-SED-1','Labeling Machine','350000','Installation',?,350000,'scheduled',?,?)").run(now, now + 2 * 864e5, ENG);
  db.prepare("INSERT INTO spare_parts (id, name, sku, unit, stock_qty, reorder_level, created_at) VALUES ('SP-SED-1','Sealing jaw heater','SJH-1','pcs',5,1,?)").run(now);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // 1. dashboard
  const d = await api('GET', '/service-jobs/dashboard', null, ENG);
  const j1 = d.body && d.body.jobs.find((j) => j.id === 'SC-SED-1');
  check('1 the dashboard lists the engineer\'s ticket with model, serial, installation date, warranty and AMC', d.status === 200 && j1 && j1.machine.model === 'VFFS PK-300' && j1.machine.serial === 'TP-PK-SED-1'
    && !!j1.machine.installed_on && j1.machine.warranty.status === 'Active' && j1.machine.amc.status === 'Active', JSON.stringify(j1 && j1.machine));
  check('1b next steps: on site -> "Record the work done"; overdue planned ticket -> check in; AMC visit and installation are listed',
    j1 && j1.next.key === 'work' && d.body.jobs.find((j) => j.id === 'SC-SED-2').is_overdue && d.body.jobs.find((j) => j.id === 'SC-SED-2').next.key === 'start'
    && d.body.jobs.some((j) => j.kind === 'visit' && j.id === 'SV-SED-1' && j.machine.amc.status === 'Active') && d.body.jobs.some((j) => j.kind === 'installation'), JSON.stringify(d.body && d.body.counts));
  check('1c counts: pending, today, overdue', d.body.counts.pending >= 3 && d.body.counts.today >= 2 && d.body.counts.overdue === 1, JSON.stringify(d.body.counts));
  const text = JSON.stringify(d.body);
  check('1d no prices or margins and no other engineer\'s job in the dashboard', !/590000|total_amount|"amount"|margin|price/i.test(text) && !text.includes('SC-SED-OTHER'));
  const ds = await api('GET', '/service-jobs/dashboard', null, SALES);
  check('1e a Sales Engineer cannot open the service dashboard (403)', ds.status === 403, `${ds.status}`);

  // 2. parts used
  const p0 = await api('POST', '/service-jobs/tickets/SC-SED-2/parts-used', { parts: [{ name: 'Belt', qty: 1 }] }, ENG);
  const p1 = await api('POST', '/service-jobs/tickets/SC-SED-1/parts-used', { parts: [{ part_id: 'SP-SED-1', qty: 1 }, { name: 'Teflon tape', qty: 2 }] }, ENG);
  const p2 = await api('POST', '/service-jobs/tickets/SC-SED-1/parts-used', { parts: [{ name: 'x', qty: 1 }] }, ENG2);
  check('2 parts used are recorded after check-in (not before; not by another engineer)', p0.status === 409 && p1.status === 200 && p1.body.parts_used.length === 2 && p1.body.parts_used[0].name === 'Sealing jaw heater' && [403].includes(p2.status), `${p0.status} ${p1.status} ${p2.status}`);

  // 3. files
  const fd = new FormData();
  fd.append('files', new Blob([PNG], { type: 'image/png' }), 'site.png');
  fd.append('files', new Blob([Buffer.from('%PDF-1.4 test')], { type: 'application/pdf' }), 'report.pdf');
  fd.append('kind', 'photo');
  const up = await api('POST', '/service-jobs/tickets/SC-SED-1/files', null, ENG, fd);
  const list = await api('GET', '/service-jobs/tickets/SC-SED-1/files', null, ENG);
  const fid = up.body && up.body.files && up.body.files[0].id;
  const dl = await api('GET', `/service-jobs/files/${fid}`, null, ENG);
  const dlOther = await api('GET', `/service-jobs/files/${fid}`, null, ENG2);
  const bad = new FormData(); bad.append('files', new Blob(['MZ'], { type: 'application/x-msdownload' }), 'evil.exe');
  const upBad = await api('POST', '/service-jobs/tickets/SC-SED-1/files', null, ENG, bad);
  check('3 photos / reports upload and download for the engineer; another engineer cannot download; an .exe is refused',
    up.status === 201 && up.body.files.length === 2 && list.body.files.length >= 2 && dl.status === 200 && dlOther.status === 403 && upBad.status === 400, `${up.status} ${dl.status} ${dlOther.status} ${upBad.status}`);

  // 4. follow-up
  const fu = await api('POST', '/service-jobs/tickets/SC-SED-1/follow-up', { date: today, reason: 'Check the heater after a week of running' }, ENG);
  const bell = db.prepare("SELECT * FROM notifications WHERE user_id = ? AND type = 'service_follow_up_recommended'").all(SM);
  const fuBad = await api('POST', '/service-jobs/tickets/SC-SED-1/follow-up', { date: '2020-01-01', reason: 'too late' }, ENG);
  check('4 a follow-up visit is recommended and the Karnataka Service Manager is told; a past date is refused', fu.status === 200 && bell.length === 1 && fuBad.status === 400, `${fu.status} ${bell.length} ${fuBad.status}`);

  // 5. GPS check-out
  const co = await api('POST', '/service-jobs/tickets/SC-SED-1/check-out', { lat: 12.31, lng: 76.65 }, ENG);
  const row = db.prepare('SELECT check_out_at, check_out_gps_lat FROM service_complaints WHERE id = ?').get('SC-SED-1');
  check('5 GPS check-out saves the time, the location and the time on site', co.status === 200 && row.check_out_at && row.check_out_gps_lat === 12.31 && co.body.time_on_site_ms > 3000e3, `${co.status} ${JSON.stringify(co.body)}`);

  // 6. manuals
  const doc = new FormData(); doc.append('file', new Blob([Buffer.from('%PDF-1.4 manual')], { type: 'application/pdf' }), 'pk300.pdf');
  doc.append('title', 'PK-300 sealing jaw troubleshooting'); doc.append('kind', 'troubleshooting'); doc.append('machine_model', 'PK-300');
  const pub = await api('POST', '/service-jobs/documents', null, SM, doc);
  const doc2 = new FormData(); doc2.append('file', new Blob([Buffer.from('%PDF-1.4 x')], { type: 'application/pdf' }), 'x.pdf'); doc2.append('title', 'Engineer upload');
  const pubEng = await api('POST', '/service-jobs/documents', null, ENG, doc2);
  const docs = await api('GET', '/service-jobs/documents?model=VFFS%20PK-300', null, ENG);
  const get = docs.body && docs.body.documents[0] ? await api('GET', `/service-jobs/documents/${docs.body.documents[0].id}/file`, null, ENG) : { status: 0 };
  const salesDocs = await api('GET', '/service-jobs/documents', null, SALES);
  check('6 the Service Manager publishes a manual; the engineer finds it for the machine and opens it; the engineer cannot publish; sales cannot read',
    pub.status === 201 && pubEng.status === 403 && docs.status === 200 && docs.body.documents[0].matches === true && get.status === 200 && salesDocs.status === 403, `${pub.status} ${pubEng.status} ${get.status} ${salesDocs.status}`);

  // 7. restrictions
  const cpo = await api('GET', '/quotations/customer-pos', null, ENG);
  const lead = await api('GET', '/leads/ENQ-SED-X', null, ENG);
  const ex = db.prepare("INSERT INTO field_expenses (id, user_id, visit_date, category, amount, status, created_at) VALUES ('EXP-SED-1', ?, ?, 'Travel', 300, 'pending', ?)").run(ENG, today, now);
  const selfApprove = await api('PATCH', '/expenses/EXP-SED-1/status', { status: 'approved' }, ENG);
  db.prepare("UPDATE service_complaints SET status = 'resolved' WHERE id = 'SC-SED-1'").run();
  const close0 = await api('POST', '/service-complaints/SC-SED-1/close', { closure_notes: 'done' }, ENG);
  const close1 = await api('POST', '/service-complaints/SC-SED-1/close', { closure_notes: 'done', customer_confirmation: { name: 'Mr Ravi', method: 'phone' } }, ENG);
  check('7 restrictions: no Customer POs, no unrelated lead, cannot approve own expense; closing needs the customer\'s confirmation',
    cpo.status === 403 && [403, 404].includes(lead.status) && selfApprove.status === 403 && close0.status === 409 && close1.status === 200, `${cpo.status} ${lead.status} ${selfApprove.status} ${close0.status} ${close1.status}`);
  const d2 = await api('GET', '/service-jobs/dashboard', null, ENG);
  const done = d2.body.jobs.find((j) => j.id === 'SC-SED-1');
  check('7b the closed ticket moves to Completed with its parts, files and follow-up', done && done.bucket === 'completed' && done.parts_used.length === 2 && done.files >= 2 && !!done.follow_up && d2.body.counts.completed_month >= 1, JSON.stringify(done && { b: done.bucket, f: done.files }));
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
