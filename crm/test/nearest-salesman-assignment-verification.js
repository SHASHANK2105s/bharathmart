'use strict';

/**
 * Assignment policy regression (10 Dec 2026): structured coverage first, then workload.
 * Map coordinates and base city remain available for Maps; they never select or move owners.
 */

const tb = require('./_bootstrap');
tb.setup({ name: 'nearest-salesman', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const coverage = require('../services/sales-engineer-coverage');
coverage.ensureSchema(); // migrate the bootstrap accounts before creating new test employees
let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function api(method, route, body, uid) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) { }
  return { status: res.status, body: data };
}
let phoneN = 9600000100;
async function enquiry(city, extra = {}) {
  const r = await api('POST', '/leads', { name: `Buyer ${city}`, phone: String(phoneN++), source: 'Website', product: 'Pouch Packing Machine', state: 'Karnataka', city, ...extra }, users.admin);
  const lead = r.body && (r.body.id ? r.body : r.body.lead);
  const h = lead ? db.prepare('SELECT detail FROM assignment_history WHERE lead_id = ? ORDER BY id DESC LIMIT 1').get(lead.id) : null;
  return { status: r.status, owner: lead && lead.owner_id, detail: h && h.detail, id: lead && lead.id, raw: r.body };
}

async function run() {
  const now = Date.now();
  // Only our three Karnataka salesmen take part: switch the bootstrap's Karnataka Sales Engineers off.
  db.prepare("UPDATE users SET is_active = 0 WHERE tier = 'sales_engineer' AND state = 'Karnataka'").run();
  const mk = (name, base, cities) => {
    const id=db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, base_city, is_active, must_change_password, availability_status, created_at)
      VALUES (?, ?, 'x', 'staff', 'sales_engineer', 'self_leads_only', 'Karnataka', 'Karnataka', ?, 1, 0, 'Active', ?)`).run(name, `${name.toLowerCase().replace(/\s+/g, '.')}@technopac.test`, base, now).lastInsertRowid;
    const ac=db.prepare('INSERT INTO sales_engineer_state_coverage(user_id,state,city,all_cities,created_at) VALUES(?,?,?,0,?)');
    cities.forEach(city=>ac.run(id,'Karnataka',city,now));
    db.prepare('INSERT INTO sales_engineer_product_coverage(user_id,product_family,created_at) VALUES(?,?,?)').run(id,'Pouch Packing Machine',now);
    tb.checkInToday(db, id); // 11 Dec 2026: mandatory check-in (owner-approved)
    return id;
  };
  const MYS = mk('Mysuru Salesman', 'Mysuru', ['Mysuru']); const BLR = mk('Bengaluru Salesman', 'Bengaluru', ['Bengaluru','Dharwad']); const HBL = mk('Hubballi Salesman', 'Hubballi', ['Hubballi']);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  let e = await enquiry('Mysore');
  check('1 a Mysore enquiry goes to the Mysuru salesman', e.owner === MYS, `owner ${e.owner} (${JSON.stringify(e.raw).slice(0, 120)})`);
  check('2 the reason records workload-first assignment, not distance', /Lowest workload/.test(e.detail || '')&&!/nearest|GPS|km/i.test(e.detail||''), e.detail);
  e = await enquiry('Bangalore');
  check('1b a Bangalore enquiry goes to the Bengaluru salesman', e.owner === BLR, `owner ${e.owner} ${e.detail}`);
  e = await enquiry('Gokul Road', { pincode: '580030' });
  check('1c an unverified PIN locality is not broadened into Hubballi coverage', e.owner == null, `owner ${e.owner} ${e.detail}`);
  e = await enquiry('Nanjangud');
  check('1d a city outside the verified city list stays unassigned for review', e.owner == null, `owner ${e.owner} ${e.detail}`);

  // Tie: a second Mysuru salesman with no open enquiries gets the next Mysuru enquiry (the first one already has 2).
  const MYS2 = mk('Mysuru Salesman Two', 'Mysore', ['Mysuru']);
  e = await enquiry('Mysuru');
  check('3 two salesmen in the same city: the less busy one gets it', e.owner === MYS2, `owner ${e.owner} ${e.detail}`);

  // 10 Dec 2026: a map position is saved for directions only; it cannot override verified city coverage.
  e = await enquiry('Bangalore', { location: 'https://www.google.com/maps/place/Factory/@12.3051,76.6551,15z' }); // a Mysuru pin
  check('7 a map location cannot override verified Bengaluru coverage and is saved for directions', e.owner === BLR && /Lowest workload/.test(e.detail || '')
    && db.prepare('SELECT geo_source FROM leads WHERE id = ?').get(e.id).geo_source === 'link', `owner ${e.owner} ${e.detail}`);
  e = await enquiry('Bangalore');
  check('7b (setup) a Bangalore enquiry without a pin goes to Bengaluru', e.owner === BLR, `owner ${e.owner}`);
  const moved = await api('PUT', `/leads/${e.id}/location`, { location: '12.2958, 76.6394', source: 'link' }, users.admin);
  const nowOwner = db.prepare('SELECT owner_id FROM leads WHERE id = ?').get(e.id).owner_id;
  check('8 saving a map location does not silently reassign the enquiry',
    moved.status === 200 && !moved.body.reassigned && nowOwner===BLR && !db.prepare("SELECT 1 FROM assignment_history WHERE lead_id = ? AND reason = 'nearest_by_location'").get(e.id), JSON.stringify(moved.body.reassigned));
  const own = await api('PUT', `/leads/${e.id}/location`, { location: '12.9716, 77.5946', source: 'gps' }, nowOwner);
  check('9 the salesman saving the location himself is never moved off the enquiry', own.status === 200 && !own.body.reassigned && db.prepare('SELECT owner_id FROM leads WHERE id = ?').get(e.id).owner_id === nowOwner, JSON.stringify(own.body.reassigned));

  // GPS today: attendance makes all four employees available, but verified city coverage—not GPS—decides eligibility.
  const today = new Date(now + 5.5 * 3600e3).toISOString().slice(0, 10);
  const ci0 = db.prepare("INSERT INTO attendance (user_id, work_date, check_in_at, check_in_lat, check_in_lng, status, created_at) VALUES (?, ?, ?, ?, ?, 'checked_in', ?) ON CONFLICT(user_id, work_date) DO UPDATE SET check_in_lat = excluded.check_in_lat, check_in_lng = excluded.check_in_lng, status = 'checked_in'"); const ci = { run: (u, d, t, la, ln) => ci0.run(u, d, t, la, ln, t) };
  ci.run(MYS, today, now, 12.2958, 76.6394); ci.run(MYS2, today, now, 12.2958, 76.6394); ci.run(BLR, today, now, 15.3647, 75.1240); ci.run(HBL, today, now, 15.3647, 75.1240);
  db.prepare('UPDATE leads SET status = ? WHERE owner_id = ?').run('won', HBL); // Hubballi salesman's earlier enquiry closed
  const busy = db.prepare("INSERT INTO leads (id, name, phone, state, city, branch, source, product, status, owner_id, created_at) VALUES (?, 'Busy', ?, 'Karnataka', 'Hubli', 'Karnataka', 'Website', 'X', 'assigned', ?, ?)");
  busy.run('ENQ-NS-B1', '9600009001', HBL, now); busy.run('ENQ-NS-B2', '9600009002', HBL, now);
  e = await enquiry('Dharwad');
  check('4 checked-in staff are still selected by verified city coverage', e.owner === BLR && /Lowest workload/.test(e.detail || ''), `owner ${e.owner} ${e.detail}`);

  // Unknown city -> no broad territory fallback.
  e = await enquiry('Atlantis Nagar');
  check('5 an unknown city remains unassigned instead of falling back to a broad territory', e.owner == null, `owner ${e.owner} detail ${e.detail}`);

  // Settings
  let r = await api('PATCH', '/settings/assignment-rules', { assign_by: 'closest' }, users.admin);
  check('6 a wrong rule value is refused', r.status === 400, `${r.status}`);
  r = await api('PATCH', '/settings/assignment-rules', { nearest_tie_km: 500 }, users.admin);
  check('6b a tie distance over 200 km is refused', r.status === 400, `${r.status}`);
  r = await api('PATCH', '/settings/assignment-rules', { assign_by: 'least_busy' }, users.admin);
  check('6c Super Admin switches to "least busy"', r.status === 200 && r.body.assign_by === 'least_busy', JSON.stringify(r.body));
  e = await enquiry('Mysore');
  check('5b with "least busy", assignment remains coverage-first then workload-based', /Lowest workload/.test(e.detail || ''), `owner ${e.owner} detail ${e.detail}`);
  r = await api('PATCH', '/settings/assignment-rules', { assign_by: 'nearest', nearest_tie_km: 10 }, users.admin);
  check('6d a legacy nearest setting is safely saved as workload-first', r.status === 200 && r.body.assign_by === 'least_busy' && r.body.nearest_tie_km === 10);
  r = await api('PATCH', `/auth/users/${HBL}`, { base_city: 'Dharwad 580001' }, users.admin);
  const saved = db.prepare('SELECT base_city FROM users WHERE id = ?').get(HBL).base_city;
  check('6e the base city is saved through Team & users', r.status === 200 && saved === 'Dharwad 580001', `${r.status} ${saved} ${JSON.stringify(r.body).slice(0, 120)}`);
  const list = await api('GET', '/auth/users', null, users.admin);
  check('6f the user list returns the base city for the edit form', Array.isArray(list.body) && list.body.some((u) => u.id === HBL && u.base_city === 'Dharwad 580001'));
  check('6g changing the base city does not create or widen structured assignment coverage', !coverage.isEligible(HBL,'Karnataka','Dharwad',{product:'Pouch Packing Machine'}));
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
