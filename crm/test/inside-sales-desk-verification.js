'use strict';

/**
 * Enquiry Desk review (24 Nov 2026), isolated DB / server.
 * Assign suggestion (the Super Admin's rule, no write), machine type on desk rows + filter, Super Admin can use the desk,
 * a salesman cannot ask for suggestions.
 */
// 11 Dec 2026: fixtures are created up to an hour before "now" and the desk opens on today's IST date; pin the
// clock to midday of the same IST date when run just after midnight (assertions unchanged).
const CLOCK = require('./_test-clock').pinForFixtures('inside-sales-desk');
const tb = require('./_bootstrap');
tb.setup({ name: 'inside-sales-desk', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function api(method, route, uid, body) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) { }
  return { status: res.status, body: data };
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now();
  // an Inside Sales user for Karnataka
  const ins = db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, availability_status, created_at)
    VALUES ('Desk Person', 'desk@technopac.test', 'x', 'staff', 'inside_sales', 'state_wise', 'Karnataka', 'Karnataka', 1, 0, 'Active', ?)`).run(now).lastInsertRowid;
  const lead = (id, product, extra = {}) => { const row = { id, name: `DK ${id}`, phone: `95${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`, source: 'IndiaMART', product, state: 'Karnataka', city: 'Mysuru', status: 'new', owner_id: null, created_at: now - 3600e3, ...extra };
    const c = Object.keys(row); db.prepare(`INSERT INTO leads (${c.join(',')}) VALUES (${c.map(() => '?').join(',')})`).run(...c.map((k) => row[k])); };
  lead('ENQ-DK-1', 'Auto Pouch Packing Machine');
  lead('ENQ-DK-2', 'Band Sealer (SS 304)');
  lead('ENQ-DK-3', 'Filling Machine', { state: 'Tamil Nadu', city: 'Chennai' });
  // make the Karnataka salesmen Active today so the rule can pick one
  db.prepare("UPDATE users SET availability_status = 'Active' WHERE tier = 'sales_engineer'").run();
  // 11 Dec 2026 (mandatory check-in, owner-approved): Active alone is not enough; the Karnataka team checks in today.
  tb.checkInToday(db, db.prepare("SELECT id FROM users WHERE tier = 'sales_engineer' AND state = 'Karnataka'").all().map((u) => u.id), Date.now() + ((typeof CLOCK !== 'undefined' && CLOCK.offset) || 0));

  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', ...CLOCK.serverEnv } });
  const desk = await api('GET', '/enquiry-desk?queue=unassigned&per_page=50', ins);
  const row = (id) => (desk.body.items || []).find((r) => r.id === id) || {};
  check('desk rows carry the machine type (VFFS, CSM)', desk.status === 200 && row('ENQ-DK-1').machine_type === 'VFFS' && row('ENQ-DK-2').machine_type === 'CSM', JSON.stringify([row('ENQ-DK-1').machine_type, row('ENQ-DK-2').machine_type]));
  check('the machine types on offer are listed for the filter', (desk.body.options.machine_types || []).includes('VFFS') && desk.body.options.machine_types.includes('CSM'));
  const f = await api('GET', '/enquiry-desk?queue=unassigned&machine_type=csm', ins);
  check('the machine type filter narrows the queue', f.status === 200 && f.body.items.length === 1 && f.body.items[0].id === 'ENQ-DK-2', JSON.stringify(f.body.items.map((r) => r.id)));
  check('a Karnataka desk does not see the Tamil Nadu enquiry', !desk.body.items.some((r) => r.id === 'ENQ-DK-3'));

  const sug = await api('GET', '/leads/ENQ-DK-1/assign-suggestion', ins);
  const ka = db.prepare("SELECT id FROM users WHERE tier = 'sales_engineer' AND state = 'Karnataka'").all().map((u) => u.id);
  check('the Assign window gets a suggestion from the Karnataka team with a reason', sug.status === 200 && sug.body.suggestion && ka.includes(sug.body.suggestion.id) && /Lowest workload/.test(sug.body.reason), JSON.stringify(sug.body));
  check('asking for a suggestion does not assign anything', db.prepare("SELECT owner_id FROM leads WHERE id = 'ENQ-DK-1'").get().owner_id === null);
  const out = await api('GET', '/leads/ENQ-DK-3/assign-suggestion', ins);
  check('outside the desk\'s state: refused', out.status === 403, String(out.status));
  const se = await api('GET', '/leads/ENQ-DK-1/assign-suggestion', users.rajesh);
  check('a salesman cannot ask for assignment suggestions', se.status === 403, String(se.status));
  // 10 Dec 2026: with no suggestion, the reason names the real cause (it always said "Nobody in this state is Active",
  // even when engineers were free but none covered the city). Two extra enquiries: a verified but uncovered city, and
  // an unverified city. Karnataka coverage is narrowed to Mysuru for these checks and restored afterwards.
  lead('ENQ-DK-4', 'Auto Pouch Packing Machine', { city: 'Hubballi' });
  lead('ENQ-DK-5', 'Auto Pouch Packing Machine', { city: 'Mysoor' });
  const covBackup = db.prepare("SELECT * FROM sales_engineer_state_coverage WHERE state = 'Karnataka'").all();
  db.prepare("UPDATE sales_engineer_state_coverage SET all_cities = 0, city = 'Mysuru' WHERE state = 'Karnataka' AND all_cities = 1").run();
  const uncovered = await api('GET', '/leads/ENQ-DK-4/assign-suggestion', ins);
  check('no engineer covers the city: the reason says so (not "nobody Active")', uncovered.status === 200 && uncovered.body.suggestion === null && /No active Sales Engineer covers Hubballi, Karnataka/.test(uncovered.body.reason), JSON.stringify(uncovered.body));
  const unverified = await api('GET', '/leads/ENQ-DK-5/assign-suggestion', ins);
  check('unverified city: the reason asks to verify the location first', unverified.status === 200 && unverified.body.suggestion === null && /verify the location/.test(unverified.body.reason), JSON.stringify(unverified.body));
  db.prepare("DELETE FROM sales_engineer_state_coverage WHERE state = 'Karnataka'").run();
  for (const r of covBackup) { const c = Object.keys(r); db.prepare(`INSERT INTO sales_engineer_state_coverage (${c.join(',')}) VALUES (${c.map(() => '?').join(',')})`).run(...c.map((k) => r[k])); }
  db.prepare("UPDATE users SET availability_status = 'On Break' WHERE tier = 'sales_engineer' AND state = 'Karnataka'").run();
  const none = await api('GET', '/leads/ENQ-DK-1/assign-suggestion', ins);
  check('engineers cover the city but none is free: no suggestion and a plain reason', none.status === 200 && none.body.suggestion === null && /cover Mysuru, but none is checked in and free/.test(none.body.reason), JSON.stringify(none.body));

  const sa = await api('GET', '/enquiry-desk?queue=unassigned&per_page=50', users.admin);
  check('the Super Admin can open the desk (all states)', sa.status === 200 && sa.body.items.some((r) => r.id === 'ENQ-DK-3'));
  const seDesk = await api('GET', '/enquiry-desk', users.rajesh);
  check('a salesman cannot open the desk', seDesk.status === 403, String(seDesk.status));
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
