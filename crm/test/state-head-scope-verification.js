'use strict';

/**
 * State Head data scope (3 Dec 2026, State Head panel spec 2: "the State Head must only access data belonging to their
 * assigned state ... do not give access to other states or unrestricted company-wide data"). Isolated DB / server.
 * Tamil Nadu records carry the marker TNSECRET (lead, company, quotation, order, follow-up, call note, expense claim,
 * service ticket, attendance, an employee's name); Karnataka records carry KAVISIBLE. The Karnataka State Head calls
 * every list / dashboard endpoint the panel uses - also with ?state=Tamil Nadu - and no response may contain TNSECRET;
 * the Karnataka data must be visible on the main screens. Direct record reads of Tamil Nadu ids are refused.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'state-head-scope', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function get(route, uid) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { headers: { Cookie: `tp_token=${tokenFor(uid)}` } });
  return { status: res.status, text: await res.text() };
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now(); const day = new Date().toISOString().slice(0, 10);
  const SH = users.shKA; const SE_KA = users.seKA;
  const TN_SE = db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at)
    VALUES ('TNSECRET Engineer', 'tnsecret@scope.test', 'x', 'staff', 'sales_engineer', 'self_leads_only', 'Tamil Nadu', 'Tamil Nadu', 1, 0, ?)`).run(now).lastInsertRowid;
  const L = db.prepare("INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at) VALUES (?,?,?,?,?,?,?,'Website','Pouch Packing Machine',?,?,?)");
  L.run('ENQ-TN-SC1', 'TNSECRET Buyer', 'TNSECRET Foods', '9800000001', 'Tamil Nadu', 'Chennai', 'Tamil Nadu', 'quoted', TN_SE, now);
  L.run('ENQ-TN-SC2', 'TNSECRET Second', 'TNSECRET Spices', '9800000002', 'Tamil Nadu', 'Madurai', 'Tamil Nadu', 'won', TN_SE, now);
  L.run('ENQ-KA-SC1', 'KAVISIBLE Buyer', 'KAVISIBLE Foods', '9800000003', 'Karnataka', 'Mysuru', 'Karnataka', 'quoted', SE_KA, now);
  const Q = db.prepare("INSERT INTO quotations (id, lead_id, item, amount, total_amount, status, approval_status, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)");
  Q.run('QT-TN-SC1', 'ENQ-TN-SC1', 'TNSECRET machine', '500000', 590000, 'sent', 'pending', TN_SE, now);
  Q.run('QT-KA-SC1', 'ENQ-KA-SC1', 'KAVISIBLE machine', '400000', 472000, 'sent', 'pending', SE_KA, now);
  db.prepare("INSERT INTO orders (id, lead_id, item, amount, stage, order_date, total_amount) VALUES ('ORD-TN-SC1','ENQ-TN-SC2','TNSECRET order','700000','Order Received',?,700000)").run(now);
  db.prepare("INSERT INTO tasks (id, lead_id, type, status, owner_id, due_date, notes, created_at) VALUES ('TSK-TN-SC1','ENQ-TN-SC1','follow-up','open',?,?,'TNSECRET call back',?)").run(TN_SE, day, now);
  db.prepare("INSERT INTO lead_actions (lead_id, user_id, type, notes, created_at) VALUES ('ENQ-TN-SC1', ?, 'call', 'TNSECRET spoke to buyer', ?)").run(TN_SE, now);
  db.prepare("INSERT INTO field_expenses (id, user_id, visit_date, category, amount, notes, status, created_at) VALUES ('EXP-TN-SC1', ?, ?, 'Travel', 999, 'TNSECRET bus', 'pending', ?)").run(TN_SE, day, now);
  db.prepare("INSERT INTO service_complaints (id, name, state, city, complaint, status, logged_by, created_at, updated_at) VALUES ('SC-TN-SC1','TNSECRET Plant','Tamil Nadu','Chennai','TNSECRET leak','new',?,?,?)").run(TN_SE, now, now);
  db.prepare("INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at) VALUES (?, ?, ?, 'checked_in', ?)").run(TN_SE, day, now, now);
  const A = db.prepare('INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details, created_at) VALUES (?,?,?,?,?,?)');
  A.run(TN_SE, 'lead_status_changed', 'lead', 'ENQ-TN-SC1', JSON.stringify({ note: 'TNSECRET moved' }), now);
  A.run(users.admin, 'quotation_approved', 'quotation', 'QT-TN-SC1', JSON.stringify({ note: 'TNSECRET approved by SA' }), now);
  A.run(SE_KA, 'lead_status_changed', 'lead', 'ENQ-KA-SC1', JSON.stringify({ note: 'KAVISIBLE moved' }), now);
  const D = db.prepare('INSERT INTO lead_documents (lead_id, category, original_name, file_path, uploaded_by, created_at) VALUES (?,?,?,?,?,?)');
  D.run('ENQ-TN-SC1', 'Drawing', 'TNSECRET-drawing.pdf', 'uploads/lead-documents/x.pdf', TN_SE, now);
  D.run('ENQ-KA-SC1', 'Drawing', 'KAVISIBLE-drawing.pdf', 'uploads/lead-documents/y.pdf', SE_KA, now);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  const routes = [
    '/state-head/dashboard', '/state-head/enquiries', '/state-head/tracker', '/state-head/lists/history', '/state-head/lists/documents',
    ...['customers', 'orders', 'followups', 'visits', 'targets', 'team'].map((k) => `/state-head/lists/${k}`),
    ...['sales', 'performance', 'response', 'lost', 'source', 'product', 'revenue', 'forecast'].map((k) => `/state-head/lists/reports?key=${k}`),
    ...['all', 'overview', 'sales-overview', 'workload', 'alerts', 'pending', 'team', 'pipeline', 'workforce', 'quotations', 'orders', 'pre-sales', 'activity', 'response',
      'reminders', 'amc', 'technical-approvals', 'notifications', 'attendance', 'outcomes', 'sources', 'communication', 'rewards', 'escalations', 'call-activity'].map((k) => `/state-panel/${k}`),
    '/leads', '/quotations', '/orders', '/expenses', '/attendance', '/tasks', '/quotations/customer-pos', '/po-issues?status=all', '/quotation-approvals', '/dealers',
    '/reports/summary', '/reports/alerts', '/service-complaints', '/amc', '/expenses/monthly-summary', '/expenses/budgets', '/customers',
  ];
  const leaks = []; const errors = []; let ok200 = 0;
  for (const r of routes) {
    for (const suffix of ['', `${r.includes('?') ? '&' : '?'}state=Tamil%20Nadu`]) {
      const res = await get(r + suffix, SH);
      if (res.status >= 500) errors.push(`${res.status} ${r}${suffix}`);
      if (res.status === 200) ok200 += 1;
      if (res.text.includes('TNSECRET')) leaks.push(`${r}${suffix}`);
    }
  }
  check(`no State Head endpoint returns Tamil Nadu data (${routes.length} endpoints, with and without ?state=Tamil Nadu)`, leaks.length === 0, JSON.stringify(leaks));
  check('no endpoint fails with a server error', errors.length === 0, JSON.stringify(errors));
  check('the endpoints answer (most with data, the rest refused, never an error)', ok200 >= routes.length, `${ok200} OK answers`);
  const home = await get('/state-head/enquiries', SH);
  check('the Karnataka data is visible on the State Head Enquiries screen', home.status === 200 && home.text.includes('KAVISIBLE'), String(home.status));
  const hist = await get('/state-head/lists/history?per_page=50', SH); const docs = await get('/state-head/lists/documents?per_page=50', SH);
  check('Activity history and Documents show the Karnataka records (and, above, never the Tamil Nadu ones)', hist.status === 200 && hist.text.includes('KAVISIBLE moved') && docs.status === 200 && docs.text.includes('KAVISIBLE-drawing.pdf') && docs.text.includes('QT-KA-SC1'), `${hist.status} ${docs.status}`);
  const seHist = await get('/state-head/lists/history', users.seKA);
  check('a Sales Engineer cannot open the State Head activity history', [403, 400].includes(seHist.status), String(seHist.status));
  const direct = await Promise.all(['/leads/ENQ-TN-SC1', '/quotations/QT-TN-SC1', '/orders/ORD-TN-SC1', '/service-complaints/SC-TN-SC1', '/expenses/EXP-TN-SC1'].map((r) => get(r, SH)));
  check('opening a Tamil Nadu enquiry / quotation / order / ticket / expense directly is refused', direct.every((d) => [403, 404].includes(d.status) && !d.text.includes('TNSECRET')), JSON.stringify(direct.map((d) => d.status)));
  const sa = await get('/leads', users.admin);
  check('control: the Super Admin does see the Tamil Nadu enquiry (the marker is real)', sa.status === 200 && sa.text.includes('TNSECRET'));
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
