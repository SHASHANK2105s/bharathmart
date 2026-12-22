'use strict';
/**
 * Duplicate enquiries vs returning customers (20 Nov 2026, found while the owner tested New Enquiry), isolated DB.
 *   D1 a phone whose enquiry in the last 30 days was CLOSED (lost) gets a new enquiry, linked by a note (form).
 *   D2 a phone with an OPEN enquiry of another salesman is refused (409) with who has it and since when, and the
 *      salesman is not shown the other enquiry's details.
 *   D3 the phone lookup tells the salesman about that open enquiry (owner and date only) so the form warns while typing.
 *   D4 "Proceed with new requirement" (allow_duplicate) still creates it.
 *   D5 website webhook: a returning customer (closed enquiry) gets a NEW enquiry instead of a note in the closed one;
 *      an open duplicate with the same product is held for duplicate review (11 Dec 2026, owner-approved; was: merged).
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'returning-customer', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const WEBHOOK = 'dup-test-secret-1234567890';
let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function api(method, route, body, uid, headers = {}) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { 'content-type': 'application/json', ...(uid ? { Cookie: `tp_token=${tokenFor(uid)}` } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) { }
  return { status: res.status, body: data };
}
(async () => {
  try {
    const now = Date.now(); const SE = users.rajesh; const OTHER = users.seKA;
    const L = db.prepare(`INSERT INTO leads (id, name, phone, email, product, state, city, branch, source, status, owner_id, created_at) VALUES (?, ?, ?, ?, 'Capping Machine', 'Karnataka', 'Mysuru', 'Karnataka', 'Website', ?, ?, ?)`);
    L.run('ENQ-RC-LOST', 'Returning Buyer', '9448700001', 'rb@example.test', 'lost', OTHER, now - 10 * 86400000);
    L.run('ENQ-RC-OPEN', 'Open Buyer', '9448700002', 'ob@example.test', 'assigned', OTHER, now - 3 * 86400000);
    L.run('ENQ-RC-WOPEN', 'Web Buyer', '9448700003', 'wb@example.test', 'assigned', OTHER, now - 2 * 86400000);
    L.run('ENQ-RC-WLOST', 'Web Lost', '9448700004', 'wl@example.test', 'lost', OTHER, now - 5 * 86400000);
    if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
    // 11 Dec 2026 (mandatory check-in, owner-approved): a Sales Engineer who records an enquiry for themself must be
    // checked in today (IST) and cover the state / city / product, like every other assignment.
    const istToday = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
    for (const uid of [SE, OTHER]) {
      require('../services/sales-engineer-coverage').validateAndSave(uid, { states: [{ state: 'Karnataka', all_cities: true }], product_families: [], all_products: true });
      db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]') ON CONFLICT(user_id, work_date) DO UPDATE SET status='checked_in', check_out_at=NULL`).run(uid, istToday, now, now);
      db.prepare("UPDATE users SET availability_status='Active' WHERE id=?").run(uid);
    }
    server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', LEAD_WEBHOOK_SECRET: WEBHOOK } });
    const form = (phone, extra = {}) => api('POST', '/leads', { name: 'Form Buyer', phone, source: 'Website', product: 'Capping Machine', state: 'Karnataka', city: 'Mysuru', ...extra }, SE);

    let r = await form('9448700001');
    const created = r.body && (r.body.id ? r.body : r.body.lead);
    check('D1 a returning customer (closed enquiry) gets a new enquiry, linked by a note', r.status === 201 && created && /Returning customer: previous enquiry ENQ-RC-LOST \(lost\)/.test(created.notes || ''), `${r.status} ${created && created.notes} ${JSON.stringify(r.body).slice(0,200)}`);

    r = await form('9448700002');
    check('D2 an open enquiry of another salesman is refused, naming who has it and since when', r.status === 409 && /open enquiry ENQ-RC-OPEN with .+ \(since \d{4}-\d{2}-\d{2}\)/.test(r.body.error), `${r.status} ${r.body && r.body.error}`);
    check('D2b the salesman is not shown the other enquiry\'s details (no phone / e-mail / notes)', r.body && r.body.existing_lead && r.body.existing_lead.visible === false && !r.body.existing_lead.email && !r.body.existing_lead.phone, JSON.stringify(r.body && r.body.existing_lead));

    r = await api('GET', '/leads/lookup-phone?phone=9448700002', null, SE);
    check('D3 the phone lookup warns about it while typing (owner and date only)', r.status === 200 && r.body.found === false && r.body.recent_duplicate === true && r.body.recent_lead && r.body.recent_lead.id === 'ENQ-RC-OPEN' && r.body.recent_lead.visible === false && !!r.body.recent_lead.owner_name && !r.body.recent_lead.email,
      JSON.stringify(r.body && r.body.recent_lead));

    r = await form('9448700002', { allow_duplicate: true });
    check('D4 "Proceed with new requirement" still creates it', r.status === 201, `${r.status}`);

    const hook = (phone) => api('POST', '/leads/webhook', { name: 'Web Customer', phone, email: `w${phone}@example.test`, product: 'Capping Machine', state: 'Karnataka', city: 'Mysuru', source: 'Website', notes: 'New requirement from the website' }, null, { 'X-Webhook-Secret': WEBHOOK });
    r = await hook('9448700004');
    const wl = r.body && r.body.lead_id ? db.prepare('SELECT * FROM leads WHERE id = ?').get(r.body.lead_id) : null;
    check('D5 website: a returning customer gets a NEW enquiry (not a note in the closed one)', r.status === 201 && wl && wl.id !== 'ENQ-RC-WLOST' && /Returning customer: previous enquiry ENQ-RC-WLOST/.test(wl.notes || ''), `${r.status} ${JSON.stringify(r.body).slice(0, 140)}`);
    r = await hook('9448700003');
    // 11 Dec 2026 (owner-approved duplicate review): an open duplicate with the same product is no longer merged into
    // the open enquiry's notes. It is kept as its own record and held for Inside Sales review before any assignment.
    const held = r.body && r.body.lead_id ? db.prepare('SELECT * FROM leads WHERE id = ?').get(r.body.lead_id) : null;
    check('D5b website: an open duplicate with the same product is held for duplicate review (own record, not assigned, open enquiry untouched)',
      r.status === 201 && r.body.held_for_duplicate_review === true && r.body.possible_duplicate_of === 'ENQ-RC-WOPEN' && held && held.owner_id == null && Number(held.duplicate_hold) === 1
      && !/New requirement from the website/.test(db.prepare("SELECT notes FROM leads WHERE id = 'ENQ-RC-WOPEN'").get().notes || ''), `${r.status} ${JSON.stringify(r.body).slice(0, 140)}`);
  } catch (err) {
    check('harness execution', false, err.stack || err.message);
  } finally {
    if (server) await tb.stopChild(server.child);
    try { db.close(); } catch (_) { }
    const passed = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
    process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
  }
})();
