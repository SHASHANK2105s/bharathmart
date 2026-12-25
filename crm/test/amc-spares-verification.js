'use strict';
/**
 * AMC & spares for the salesman (1 Dec 2026, owner: "an option to log both the AMC and spares so both can be recorded
 * and maintained"). Isolated DB / server.
 * Proves: a won order without an AMC is listed as "needs an AMC" with the 8-12% value hint; the salesman records the AMC
 * with coverage, annual value and billing (visits scheduled, Super Admin told); it then shows as active with visits;
 * near expiry it shows as renewal due and he renews it with a new value (old one kept as renewed); another salesman sees
 * nothing; a spare-part request for his customer's order goes to Stores and shows in his list.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'amc-spares', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };
async function json(method, route, body, uid) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {} return { status: res.status, body: data };
}
const iso = (days) => new Date(Date.now() + days * 86400000 + 5.5 * 3600000).toISOString().slice(0, 10);

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const se = users.rajesh; const other = users.seKA; const now = Date.now();
  const sa = db.prepare("SELECT id FROM users WHERE tier = 'super_admin' AND is_active = 1 LIMIT 1").get();
  const SA = sa ? sa.id : db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at) VALUES ('Owner','owner@amc.test','x','admin','super_admin','all_india','Karnataka','Karnataka',1,0,?)").run(now).lastInsertRowid;
  db.prepare("INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at) VALUES ('ENQ-AMC-1','Ravi','AMC Foods','9876594401','Karnataka','Bengaluru','Karnataka','Website','Packing Machine','won',?,?)").run(se, now);
  db.prepare("INSERT INTO orders (id, lead_id, item, order_date, net_amount, total_amount, stage) VALUES ('ORD-AMC-1','ENQ-AMC-1','VFFS Machine',?,500000,590000,'Installed')").run(now);
  const part = db.prepare("SELECT id FROM spare_parts LIMIT 1").get() || { id: db.prepare("INSERT INTO spare_parts (id, name, sku, unit, stock_qty, reorder_level, created_at) VALUES ('SP-T1','Seal kit','SK-1','pcs',5,1,?)").run(now) && 'SP-T1' };
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  let ov = await json('GET', '/amc/mine-overview', null, se);
  const need = (ov.body.need || []).find((x) => x.order_id === 'ORD-AMC-1');
  check('a won order without an AMC is listed as "needs an AMC" with the 8-12% hint (40,000 - 60,000)', ov.status === 200 && need && need.suggested_low === 40000 && need.suggested_high === 60000, JSON.stringify(need));
  const otherOv = await json('GET', '/amc/mine-overview', null, other);
  check('another salesman does not see it', otherOv.status === 200 && !(otherOv.body.need || []).some((x) => x.order_id === 'ORD-AMC-1'));

  const terms = { order_id: 'ORD-AMC-1', start_date: iso(0), duration_months: 12, visits_per_year: 4, amc_value: 50000, coverage: 'comprehensive', billing: 'half_yearly', notes: 'Includes training' };
  // 21 Dec 2026 (owner decision D8): the salesman's "new AMC" is a request; only an approver, with the customer's acceptance, activates it.
  const ask = await json('POST', '/amc', terms, se);
  const askRow = db.prepare("SELECT * FROM amc_requests WHERE order_id = 'ORD-AMC-1'").get() || {};
  check('the salesman cannot activate an AMC: it becomes a request for the AMC desk with his terms', ask.status === 202 && ask.body.stage === 'requested' && !db.prepare("SELECT 1 FROM amc WHERE order_id = 'ORD-AMC-1'").get()
    && askRow.status === 'pending' && askRow.amc_value === 50000 && askRow.coverage === 'comprehensive' && /half_yearly/.test(askRow.terms_json || ''), `${ask.status} ${JSON.stringify(ask.body).slice(0, 160)}`);
  const noAcc = await json('POST', '/amc', terms, SA);
  check('an approver cannot activate it either without the customer\'s acceptance', noAcc.status === 400 && noAcc.body.code === 'AMC_ACCEPTANCE_REQUIRED' && !db.prepare("SELECT 1 FROM amc WHERE order_id = 'ORD-AMC-1'").get(), `${noAcc.status} ${noAcc.body.error}`);
  const cr = await json('POST', '/amc', { ...terms, accepted_how: 'signed_copy', accepted_ref: 'SIGNED-1' }, SA);
  const amc = db.prepare("SELECT * FROM amc WHERE order_id = 'ORD-AMC-1'").get() || {};
  check('the approver records the signed AMC: coverage, value, billing, approval and acceptance kept, the open request answered', cr.status === 201 && amc.accepted_ref === 'SIGNED-1' && Number(amc.approved_by) === Number(SA) && (db.prepare("SELECT status s FROM amc_requests WHERE order_id = 'ORD-AMC-1'").get() || {}).s === 'converted' && amc.amc_value === 50000 && amc.coverage === 'comprehensive' && amc.billing === 'half_yearly' && amc.amc_notes === 'Includes training', `${cr.status} ${JSON.stringify(cr.body)} ${JSON.stringify({ v: amc.amc_value, c: amc.coverage })}`);
  const visits = db.prepare('SELECT COUNT(*) n FROM service_visits WHERE amc_id = ?').get(amc.id).n;
  check('the service visits are scheduled (4 a year)', visits === 4, String(visits));
  const bell = db.prepare("SELECT * FROM notifications WHERE type = 'amc_recorded' AND user_id = ?").get(SA);
  check('the Super Admin is told, with the value', !!bell && /50,000/.test(bell.message) && /Comprehensive/.test(bell.message), bell && bell.message);
  ov = await json('GET', '/amc/mine-overview', null, se);
  let c = (ov.body.contracts || []).find((x) => x.id === amc.id) || {};
  check('it shows as active: 0 of 4 visits done, value and coverage', c.state === 'active' && c.visits_total === 4 && c.visits_done === 0 && c.value === 50000 && c.coverage === 'comprehensive' && !(ov.body.need || []).some((x) => x.order_id === 'ORD-AMC-1'), JSON.stringify(c));

  db.prepare('UPDATE amc SET expiry_date = ? WHERE id = ?').run(now + 20 * 86400000, amc.id);
  ov = await json('GET', '/amc/mine-overview', null, se);
  c = (ov.body.contracts || []).find((x) => x.id === amc.id) || {};
  check('20 days before expiry it is "renewal due"', c.state === 'renewal_due' && ov.body.counts.renewal_due === 1, JSON.stringify({ s: c.state, d: c.days_left }));
  const call = await json('PATCH', `/amc/${amc.id}/renewal-disposition`, { disposition: 'interested', remarks: 'Will renew next week' }, se);
  check('he logs the renewal call', call.status === 200, `${call.status} ${JSON.stringify(call.body)}`);
  const otherRenew = await json('POST', `/amc/${amc.id}/renew`, {}, other);
  check('another salesman cannot renew it', otherRenew.status === 403, String(otherRenew.status));
  const rn = await json('POST', `/amc/${amc.id}/renew`, { amc_value: 55000 }, se);
  const ren = db.prepare('SELECT * FROM amc_renewals WHERE amc_id = ?').get(amc.id) || {};
  check('he asks for the renewal at 55,000: a request for the AMC desk, nothing renewed', rn.status === 202 && rn.body.stage === 'requested' && ren.status === 'proposal_requested' && /55000/.test(ren.request_note) && db.prepare('SELECT status FROM amc WHERE id = ?').get(amc.id).status === 'active', `${rn.status} ${JSON.stringify(rn.body)} ${ren.request_note}`);
  const sm = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at, availability_status) VALUES ('AMC Approver','amc-sm@t.test','x','staff','service_manager','all_india','Karnataka','Karnataka',1,0,?,'Active')").run(now).lastInsertRowid;
  const p1 = await json('POST', `/amc/${amc.id}/renew`, { amc_value: 55000, note: 'Agreed with the customer' }, SA);
  const p2 = await json('POST', `/amc-coordinator/proposals/${ren.id}/decision`, { decision: 'approve' }, sm);
  const p3 = await json('POST', `/amc-coordinator/proposals/${ren.id}/customer`, { decision: 'accepted', accepted_how: 'email', accepted_ref: 'Mail 1' }, SA);
  const fresh = db.prepare('SELECT * FROM amc WHERE id = ?').get(p3.body.new_amc_id || '') || {};
  check('prepared, approved and accepted: renewed at 55,000 (coverage and billing carried over); the old contract is marked renewed', p1.status === 202 && p2.status === 200 && p3.status === 200 && fresh.amc_value === 55000 && fresh.coverage === 'comprehensive' && fresh.billing === 'half_yearly'
    && db.prepare('SELECT status FROM amc WHERE id = ?').get(amc.id).status === 'renewed', `${p1.status}/${p2.status}/${p3.status} ${JSON.stringify(p3.body)}`);

  const sp = await json('POST', '/spares/requests', { part_id: part.id, qty: 2, order_id: 'ORD-AMC-1', notes: 'URGENT: machine stopped' }, se);
  const list = await json('GET', '/spares/requests', null, se);
  check('a spare-part request for his customer\'s order goes to Stores and shows in his list as pending', sp.status === 201 && (list.body || []).some((r) => r.order_id === 'ORD-AMC-1' && r.status === 'pending' && r.qty === 2), `${sp.status} ${JSON.stringify(sp.body)}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
