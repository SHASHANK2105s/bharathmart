'use strict';

/**
 * Factory visit (1 Dec 2026, owner: "whether the customer wants to visit the factory or the sales engineer visits him").
 * Isolated DB / server. A factory visit is its own record (FV-0001...): date, time, purpose, people, names, sample; the
 * Super Admin gets a bell notice; the host salesman gets a "confirm the visit" call-back the day before (not when a
 * call-back is already set); a past date is refused; a salesman who cannot see the enquiry cannot book one; the
 * salesman sees the factory address (public) from the letterhead.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'factory-visit', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };
async function json(method, route, body, uid) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) { }
  return { status: res.status, body: data };
}
const iso = (days) => { const d = new Date(Date.now() + days * 86400000 + 5.5 * 3600000); return d.toISOString().slice(0, 10); };

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const se = users.rajesh; const now = Date.now();
  const sa = db.prepare("SELECT id FROM users WHERE tier = 'super_admin' AND is_active = 1 LIMIT 1").get();
  const SA = sa ? sa.id : db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at) VALUES ('Owner','owner@fv.test','x','admin','super_admin','all_india','Karnataka','Karnataka',1,0,?)").run(now).lastInsertRowid;
  const other = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at) VALUES ('Other SE','other@fv.test','x','staff','sales_engineer','self_leads_only','Karnataka','Karnataka',1,0,?)").run(now).lastInsertRowid;
  const L = db.prepare("INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at) VALUES (?,?,?,?,'Karnataka','Bengaluru','Karnataka','Website','Packing Machine','assigned',?,?)");
  L.run('ENQ-FV-1', 'Ravi', 'FV Foods', '9876573001', se, now); L.run('ENQ-FV-2', 'Sunil', 'FV Two', '9876573002', se, now);
  // A visit needs the customer's requirement first (rule of Dec 2026), so the test customers have one.
  for (const l of db.prepare("SELECT id FROM leads WHERE id LIKE 'ENQ-FV-%'").all()) db.prepare("INSERT INTO technical_data (lead_id, product_sample_details, filling_range, status, created_at) VALUES (?, 'Rice powder', '500 g per pack', 'draft', ?)").run(l.id, Date.now());
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  const past = await json('POST', '/leads/ENQ-FV-1/factory-visit', { visit_date: iso(-1) }, se);
  check('a past date is refused', past.status === 400, String(past.status));
  const out = await json('POST', '/leads/ENQ-FV-1/factory-visit', { visit_date: iso(3) }, other);
  check('a salesman who cannot see the enquiry cannot book it', out.status === 403, String(out.status));

  const day = iso(3);
  const r = await json('POST', '/leads/ENQ-FV-1/factory-visit', { visit_date: day, visit_time: '11:30', purpose: 'Trial with their product', visitors_count: 3, visitor_names: 'Mr Rao <b>owner</b>', bring_sample: true }, se);
  const v = (r.body && r.body.visit) || {};
  check('booked as FV-0001 with date, time, purpose, 3 people, names (no markup) and the sample', r.status === 201 && v.id === 'FV-0001' && v.visit_date === day && v.visit_time === '11:30' && v.purpose === 'Trial with their product'
    && v.visitors_count === 3 && v.bring_sample === 1 && !/[<>]/.test(v.visitor_names || ''), JSON.stringify(r.body));
  const lead = db.prepare('SELECT callback_at FROM leads WHERE id = ?').get('ENQ-FV-1');
  const expect = new Date(`${day}T10:00:00+05:30`).getTime() - 86400000;
  check('a "confirm the visit" call-back is set for 10 am the day before', Number(lead.callback_at) === expect && r.body.reminder_at === expect, `${lead.callback_at} vs ${expect}`);
  const bell = db.prepare("SELECT * FROM notifications WHERE type = 'factory_visit_booked' AND user_id = ?").get(SA);
  check('the Super Admin gets a bell notice with the visit', !!bell && /FV-0001/.test(bell.title) && /3 people/.test(bell.message) && /product sample/.test(bell.message), bell && `${bell.title} | ${bell.message}`);
  const note = db.prepare("SELECT notes FROM lead_actions WHERE lead_id = 'ENQ-FV-1' AND type = 'note' AND notes LIKE 'Factory visit%'").get();
  check('the enquiry history records it', !!note && /FV-0001/.test(note.notes), note && note.notes);

  // a call-back already set is kept
  const set = now + 2 * 3600000; db.prepare('UPDATE leads SET callback_at = ? WHERE id = ?').run(set, 'ENQ-FV-2');
  const r2 = await json('POST', '/leads/ENQ-FV-2/factory-visit', { visit_date: iso(5), purpose: 'Factory tour' }, se);
  const l2 = db.prepare('SELECT callback_at FROM leads WHERE id = ?').get('ENQ-FV-2');
  check('a call-back the salesman already set is not replaced', r2.status === 201 && Number(l2.callback_at) === set && r2.body.reminder_at === null, `${r2.status} ${l2.callback_at}`);
  const list = await json('GET', '/leads/ENQ-FV-1/factory-visits', null, se);
  check('the enquiry lists its factory visits with the host', list.status === 200 && list.body.visits.length === 1 && list.body.visits[0].host_name, JSON.stringify(list.body));
  // Office / branch visit (1 Dec 2026)
  const br = await json('GET', '/leads/visit-branches', null, se);
  const ka = (br.body.branches || []).find((b) => /karnataka/i.test(b.state || b.name));
  check('the offices / branches a customer can visit are listed with a map pin', br.status === 200 && ka && /maps/.test(ka.map || ''), JSON.stringify(ka));
  // Nearest office to the customer (1 Dec 2026): a Bengaluru customer -> the Karnataka office first, with the distance.
  const nb = await json('GET', '/leads/visit-branches?lead_id=ENQ-FV-1', null, se);
  check('with the customer, the offices come nearest first: Karnataka for a Bengaluru customer, with the distance', nb.status === 200 && nb.body.branches[0].nearest === true && /karnataka/i.test(nb.body.branches[0].state || nb.body.branches[0].name)
    && nb.body.branches[0].km < 50 && nb.body.branches[1].km > nb.body.branches[0].km && nb.body.customer, JSON.stringify(nb.body.branches.slice(0, 3).map((b) => [b.name, b.km])));
  const noBranch = await json('POST', '/leads/ENQ-FV-2/factory-visit', { visit_date: iso(4), place: 'branch' }, se);
  check('an office visit needs the branch', noBranch.status === 400 && /office \/ branch/.test(noBranch.body.error));
  const bv = await json('POST', '/leads/ENQ-FV-2/factory-visit', { visit_date: iso(4), visit_time: '15:00', place: 'branch', branch_id: ka.id, purpose: 'Meet the manager', visitors_count: 2 }, se);
  const bell2 = db.prepare("SELECT * FROM notifications WHERE type = 'factory_visit_booked' AND user_id = ? AND title LIKE 'Office visit%'").get(SA);
  check('an office visit is booked at the branch, with an office purpose; the Super Admin is told', bv.status === 201 && bv.body.visit.place === 'branch' && bv.body.visit.branch_name === ka.name && bv.body.visit.purpose === 'Meet the manager'
    && !!bell2 && new RegExp(`our ${ka.name} office`).test(bell2.message), JSON.stringify(bv.body.visit));
  const lh = await json('GET', '/settings/quotation-letterhead', null, se);
  check('the salesman sees the factory address (public), not the rest of the letterhead', lh.status === 200 && 'factory_address' in lh.body && !lh.body.value, JSON.stringify(lh.body).slice(0, 200));
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
