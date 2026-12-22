'use strict';

/**
 * Customer PIN code capture (20 Nov 2026), isolated DB / server. Karnataka Sales Engineers based in Mysuru and Hubballi.
 *   Website webhook: a PIN code alone gives state + city + the nearest salesman, and is saved; a PIN inside the address
 *     is used; a 6-digit number in the free-text message is NOT taken as a PIN; an invalid PIN is ignored.
 *   IndiaMART poll: SENDER_PINCODE and SENDER_ADDRESS are used (nearest salesman, address in the notes).
 *   CRM New Enquiry: PIN code fills a blank state / city; invalid PIN and PIN-in-another-state are refused.
 *   Complete details: a PIN code completes a held enquiry (city + state) and assigns the nearest salesman.
 */

const tb = require('./_bootstrap');
tb.setup({ name: 'pincode-capture', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const WEBHOOK = 'pin-test-secret-1234567890';
let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function api(method, route, body, uid, headers = {}) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { 'content-type': 'application/json', ...(uid ? { Cookie: `tp_token=${tokenFor(uid)}` } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) { }
  return { status: res.status, body: data };
}
const lead = (id) => db.prepare('SELECT * FROM leads WHERE id = ?').get(id);
let ph = 9700000100;
const hook = (body) => api('POST', '/leads/webhook', { name: 'Web Buyer', phone: String(ph++), product: 'Pouch Packing Machine', source: 'Website', ...body }, null, { 'X-Webhook-Secret': WEBHOOK });

async function run() {
  const now = Date.now();
  db.prepare("UPDATE users SET is_active = 0 WHERE tier = 'sales_engineer' AND state = 'Karnataka'").run();
  const mk = (name, base) => db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, base_city, is_active, must_change_password, availability_status, created_at)
    VALUES (?, ?, 'x', 'staff', 'sales_engineer', 'self_leads_only', 'Karnataka', 'Karnataka', ?, 1, 0, 'Active', ?)`).run(name, `${name.toLowerCase().replace(/\s+/g, '.')}@technopac.test`, base, now).lastInsertRowid;
  const MYS = mk('Pin Mysuru Salesman', 'Mysuru'); const HBL = mk('Pin Hubballi Salesman', 'Hubballi');
  // 10 Dec 2026 (Inside Sales Batch 1/5, agreed design): assignment no longer uses distance ("nearest salesman").
  // A PIN code still decides the engineer, through the city it resolves to and each engineer's verified city
  // coverage; among eligible engineers the lowest workload goes first. Real coverage for the two salesmen:
  const coverage = require('../services/sales-engineer-coverage');
  coverage.validateAndSave(MYS, { states: [{ state: 'Karnataka', cities: ['Mysuru'] }], product_families: [], all_products: true });
  coverage.validateAndSave(HBL, { states: [{ state: 'Karnataka', cities: ['Hubballi', 'Dharwad'] }], product_families: [], all_products: true });
  const istToday = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  [MYS, HBL].forEach((id) => db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')
    ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in'`).run(id, istToday, now, now));
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', LEAD_WEBHOOK_SECRET: WEBHOOK } });

  // ---- Website webhook
  let r = await hook({ pincode: '570 018' });
  let L = r.body && r.body.lead_id ? lead(r.body.lead_id) : null;
  check('website: a PIN code alone gives state Karnataka, city Mysore and the Mysuru salesman; PIN saved', r.status === 201 && L && L.state === 'Karnataka' && /mysore|mysuru/i.test(L.city || '') && L.pincode === '570018' && L.owner_id === MYS,
    `${r.status} ${L && JSON.stringify({ s: L.state, c: L.city, p: L.pincode, o: L.owner_id })} ${r.status !== 201 ? JSON.stringify(r.body).slice(0, 160) : ''}`);
  const h = L ? db.prepare('SELECT detail FROM assignment_history WHERE lead_id = ? ORDER BY id DESC LIMIT 1').get(L.id) : null;
  check('website: the reason states the agreed rule (lowest workload among covering engineers, not distance) and the notes show the customer location', h && /Lowest workload/.test(h.detail || '') && !/nearest/i.test(h.detail || '') && /\[Customer location\]\nPIN code: 570018/.test(L.notes || ''), `${h && h.detail} | ${(L && L.notes || '').slice(-80)}`);
  r = await hook({ address: 'Plot 12, Gokul Road Industrial Area, Hubballi 580030' });
  L = r.body && r.body.lead_id ? lead(r.body.lead_id) : null;
  check('website: a PIN code inside the address is used (Hubballi salesman), and the address goes to the notes', L && L.pincode === '580030' && L.owner_id === HBL && /Address: Plot 12/.test(L.notes || ''), L && JSON.stringify({ p: L.pincode, o: L.owner_id }));
  r = await hook({ state: 'Karnataka', city: 'Mysuru', remarks: 'Need 100000 pouches a month' });
  L = r.body && r.body.lead_id ? lead(r.body.lead_id) : null;
  check('website: a 6-digit number in the message is not taken as a PIN code', L && !L.pincode, L && `pincode=${L.pincode}`);
  r = await hook({ state: 'Karnataka', city: 'Hubli', pincode: '12345' });
  L = r.body && r.body.lead_id ? lead(r.body.lead_id) : null;
  check('website: an invalid PIN code is ignored and the enquiry is still created', r.status === 201 && L && !L.pincode && L.owner_id === HBL, `${r.status} ${L && L.pincode}`);

  // ---- IndiaMART poll (mock IndiaMART response)
  const im = await require('../routes/webhook').executeIndiaMartPoll({ apiKey: 'test-key', mockResponse: [{
    UNIQUE_QUERY_ID: 'IM-PIN-1', SENDER_NAME: 'IndiaMART Buyer', SENDER_MOBILE: '9700009999', SENDER_COMPANY: 'Dharwad Foods',
    SENDER_STATE: 'Karnataka', SENDER_CITY: 'Dharwad', SENDER_PINCODE: '580001', SENDER_ADDRESS: 'Near KCD Circle, Dharwad', QUERY_PRODUCT_NAME: 'Pouch Packing Machine', QUERY_MESSAGE: 'Need price',
  }] });
  const imLead = db.prepare("SELECT * FROM leads WHERE external_lead_id = 'IM-PIN-1' OR phone LIKE '%9700009999' ORDER BY created_at DESC LIMIT 1").get();
  check('IndiaMART: SENDER_PINCODE is saved and gives the salesman covering Dharwad (Hubballi-Dharwad); the address is in the notes', imLead && imLead.pincode === '580001' && imLead.owner_id === HBL && /Near KCD Circle/.test(imLead.notes || ''),
    `${JSON.stringify(im).slice(0, 120)} | ${imLead && JSON.stringify({ p: imLead.pincode, o: imLead.owner_id })}`);

  // ---- CRM New Enquiry form
  r = await api('POST', '/leads', { name: 'Form Buyer', phone: String(ph++), source: 'Website', product: 'Pouch Packing Machine', state: '', city: '', pincode: '570018' }, users.admin);
  const fl = r.body && (r.body.id ? r.body : r.body.lead);
  check('New Enquiry: PIN code alone fills state + city and assigns the Mysuru salesman', r.status === 201 && fl && fl.state === 'Karnataka' && fl.pincode === '570018' && fl.owner_id === MYS && !!fl.city, `${r.status} ${JSON.stringify(fl || r.body).slice(0, 200)}`);
  r = await api('POST', '/leads', { name: 'Form Buyer 2', phone: String(ph++), source: 'Website', product: 'X', state: 'Karnataka', city: 'Mysuru', pincode: '57001' }, users.admin);
  check('New Enquiry: an invalid PIN code is refused with a clear message', r.status === 400 && /6 digits/.test(r.body.error), r.body && r.body.error);
  r = await api('POST', '/leads', { name: 'Form Buyer 3', phone: String(ph++), source: 'Website', product: 'X', state: 'Tamil Nadu', city: 'Chennai', pincode: '570018' }, users.admin);
  check('New Enquiry: a PIN code from another state is refused (typo guard)', r.status === 400 && /is in Karnataka, not Tamil Nadu/.test(r.body.error), r.body && r.body.error);

  // ---- PIN lookup for the form (city + areas) and the area saved on the enquiry
  r = await api('GET', '/leads/pin-lookup/570016', null, users.admin);
  check('PIN lookup: 570016 gives Karnataka, Mysuru and its areas (Hebbal Layout, Metagalli)', r.status === 200 && r.body.state === 'Karnataka' && r.body.city === 'Mysuru' && r.body.areas.includes('Hebbal Layout') && r.body.areas.includes('Metagalli'), JSON.stringify(r.body));
  r = await api('GET', '/leads/pin-lookup/560001', null, users.admin);
  check('PIN lookup: old names become today\'s (Bangalore North -> Bengaluru)', r.status === 200 && r.body.city === 'Bengaluru', JSON.stringify(r.body && r.body.city));
  const nf = await api('GET', '/leads/pin-lookup/999999', null, users.admin); const bad = await api('GET', '/leads/pin-lookup/12ab', null, users.admin);
  check('PIN lookup: unknown PIN -> 404 "type the city yourself", invalid -> 400', nf.status === 404 && /type the city/i.test(nf.body.error) && bad.status === 400, `${nf.status} ${bad.status}`);
  r = await api('POST', '/leads', { name: 'Area Buyer', phone: String(ph++), source: 'Website', product: 'Pouch Packing Machine', state: 'Karnataka', city: 'Mysuru', pincode: '570016', area: 'Hebbal Layout' }, users.admin);
  const al = r.body && (r.body.id ? r.body : r.body.lead);
  check('New Enquiry: the chosen area is saved', r.status === 201 && al && al.area === 'Hebbal Layout' && al.pincode === '570016', `${r.status} ${al && al.area}`);
  r = await hook({ pincode: '682001', state: 'Kerala' });
  L = r.body && r.body.lead_id ? lead(r.body.lead_id) : null;
  check('website: a PIN with a single locality fills the area too (682001 -> Kochi)', L && L.area === 'Kochi' && L.city === 'Kochi', L && JSON.stringify({ c: L.city, a: L.area }));

  // ---- Complete details with a PIN code
  // 13 Dec 2026: a new enquiry without any place goes to Location Verification (not the old details hold).
  r = await hook({ name: 'No Place Buyer', product: 'Pouch Packing Machine' });
  const noPlace = r.body && r.body.lead_id ? lead(r.body.lead_id) : null;
  check('a new enquiry without any place is kept, not assigned, and waits for location verification', noPlace && !noPlace.owner_id && Number(noPlace.details_missing || 0) === 0 && /Location needs verification/.test(noPlace.assignment_failure_reason || ''), noPlace && noPlace.assignment_failure_reason);
  // An enquiry held under the old rule (before 13 Dec) can still be completed with a PIN code.
  db.prepare("INSERT INTO leads (id,name,phone,source,product,status,created_at) VALUES ('ENQ-OLDHOLD-1','Held Buyer','9876512345','Website','Pouch Packing Machine','new',?)").run(Date.now());
  require('../services/lead-details-intake').holdForDetails('ENQ-OLDHOLD-1');
  const held = lead('ENQ-OLDHOLD-1');
  check('setup: an enquiry held before 13 Dec for missing details', held && Number(held.details_missing) === 1 && !held.owner_id, held && JSON.stringify({ dm: held.details_missing, o: held.owner_id }));
  if (held) {
    r = await api('POST', `/leads/${held.id}/complete-details`, { pincode: '580030' }, users.admin);
    const after = lead(held.id);
    check('Complete details: a PIN code alone fills city + state and assigns the salesman covering that city', r.status === 200 && after.state === 'Karnataka' && !!after.city && after.pincode === '580030' && after.owner_id === HBL, `${r.status} ${JSON.stringify({ s: after.state, c: after.city, p: after.pincode, o: after.owner_id })} ${r.status !== 200 ? JSON.stringify(r.body) : ''}`);
  }
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
