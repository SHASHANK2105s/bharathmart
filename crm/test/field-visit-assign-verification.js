'use strict';
/**
 * Field visit from the customer panel, assigned to the nearest engineer (owner, 5 Nov 2026;
 * routes/sales-workflow.js visit-request, services/nearest-staff.js):
 *   V1 a sales visit with a Maps link goes to the nearest Sales Engineer, with the time in the notification
 *   V2 a live-location reading today beats the morning check-in GPS
 *   V3 two engineers within 3 km: the one with fewer visits that day gets it
 *   V4 a service visit goes to the nearest Service Engineer (visit type 'service')
 *   V5 no location typed: the customer's last known location is used
 *   V6 no location at all: the engineer covering the customer's city gets it
 *   V7 an unreadable location is refused, not guessed
 *   V8 a Sales Engineer cannot hand it to someone who is neither themself nor the nearest
 *   V9 the Super Admin is told (Important updates bell)
 *   V10 saved location for the form; another person's customer is refused
 * Isolated database; nothing leaves the machine.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'field-visit-assign', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };
let server;
async function call(method, route, body, uid) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {} return { status: res.status, body: data };
}
const now = Date.now();
const iso = (ms) => new Date(ms + 5.5 * 3600e3).toISOString().slice(0, 10);

(async () => {
  try {
    if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
    const SE = users.rajesh; const SE2 = users.seKA; const SVC = users.serviceKA; const SA = users.admin;
    server = await tb.startTestServer();
    const today = iso(now); const tomorrow = iso(now + 86400e3); const later = iso(now + 2 * 86400e3);
    const lead = (id, city, owner) => db.prepare(`INSERT INTO leads (id, name, company, phone, city, state, branch, status, owner_id, created_at, assigned_at)
      VALUES (?, ?, ?, '9876500000', ?, 'Karnataka', 'Karnataka', 'assigned', ?, ?, ?)`).run(id, `${id} Customer`, `${id} Foods`, city, owner, now - 3600e3, now - 3600e3);
    lead('ENQ-FV-1', 'Bengaluru', SE); lead('ENQ-FV-2', 'Mysuru', SE); lead('ENQ-FV-TN', 'Chennai', users.seTN);
    // Fixture alignment (11 Dec 2026): a field visit needs the customer requirement on file (server rule,
    // services/customer-requirement.js). The enquiries here have their requirement saved, as in real use.
    for (const id of ['ENQ-FV-1', 'ENQ-FV-2', 'ENQ-FV-TN']) db.prepare('INSERT INTO technical_data (lead_id, product_sample_details, capacity_requirement, status, created_at, updated_at) VALUES (?,?,?,?,?,?)').run(id, '250 g pouches', '40 packs per minute', 'submitted', now, now);
    // Rajesh checked in in Bengaluru; the other Karnataka SE checked in in Mysuru; the Service Engineer in Bengaluru.
    const att = db.prepare("INSERT INTO attendance (user_id, work_date, check_in_at, check_in_lat, check_in_lng, status, created_at, breaks) VALUES (?, ?, ?, ?, ?, 'checked_in', ?, '[]')");
    att.run(SE, today, now - 7200e3, 12.9716, 77.5946, now); att.run(SE2, today, now - 7200e3, 12.2958, 76.6394, now); att.run(SVC, today, now - 7200e3, 12.98, 77.6, now);

    let r = await call('POST', '/api/field-assign/visit-request', { lead_id: 'ENQ-FV-1', location: 'https://www.google.com/maps/place/x/@12.9352,77.6245,15z', scheduled_date: today, scheduled_time: '15:30', purpose: 'Machine demo' }, SE);
    const v1 = r.body && r.body.visit;
    const n1 = v1 && db.prepare("SELECT * FROM notifications WHERE type = 'service_visit_assigned' AND entity_id = ?").get(`${v1.id}:${SE}`);
    check('V1 a sales visit goes to the nearest Sales Engineer, with the time in the notification', r.status === 201 && Number(v1.owner_id) === Number(SE) && v1.visit_type === 'sales_field' && v1.purpose === 'Machine demo'
      && /Time: 15:30/.test(v1.diagnosis_notes) && n1 && Number(n1.due_at) === Date.parse(`${today}T15:30:00+05:30`), `status=${r.status} ${r.body && r.body.error}`);

    require('../services/live-location').ensureSchema();
    db.prepare('INSERT INTO staff_locations (user_id, lat, lng, accuracy_m, recorded_at) VALUES (?, 12.94, 77.63, 20, ?)').run(SE2, now - 60e3);
    r = await call('POST', '/api/field-assign/visit-request', { lead_id: 'ENQ-FV-1', location: '12.935, 77.625', scheduled_date: today }, SA); // booked by the Super Admin: a Sales Engineer booking would now prefer themself (same area)
    check('V2 a live-location reading today beats the morning check-in', r.status === 201 && r.body.assigned_to.user_id === SE2 && /live location/.test(r.body.assigned_to.location_source), r.body && JSON.stringify(r.body.assigned_to || r.body));

    const ins = db.prepare("INSERT INTO service_visits (id, lead_id, item, scheduled_date, owner_id, status, visit_type, created_at, updated_at) VALUES (?, 'ENQ-FV-1', 'x', ?, ?, 'scheduled', 'sales_field', ?, ?)");
    ins.run('SV-FV-B1', tomorrow, SE, now, now); ins.run('SV-FV-B2', tomorrow, SE, now, now);
    r = await call('POST', '/api/field-assign/visit-request', { lead_id: 'ENQ-FV-1', location: '12.96, 77.60', scheduled_date: tomorrow }, SA);
    check('V3 two engineers within 3 km: the one with fewer visits that day gets it', r.status === 201 && r.body.assigned_to.user_id === SE2 && r.body.assigned_to.visits_that_day === 0, r.body && JSON.stringify(r.body.assigned_to || r.body));

    r = await call('POST', '/api/field-assign/visit-request', { lead_id: 'ENQ-FV-1', role: 'service', location: '12.97, 77.59', scheduled_date: today, purpose: 'Machine installation' }, SE);
    check('V4 a service visit goes to the nearest Service Engineer', r.status === 201 && r.body.assigned_to.user_id === SVC && r.body.visit.visit_type === 'service' && r.body.visit.purpose === 'Machine installation', `status=${r.status} ${r.body && r.body.error}`);

    r = await call('POST', '/api/field-assign/visit-request', { lead_id: 'ENQ-FV-1', scheduled_date: later }, SE);
    check('V5 no location typed: the customer\'s last known location is used', r.status === 201 && r.body.customer_location && r.body.customer_location.from === 'saved' && r.body.assigned_to.distance_km != null, r.body && JSON.stringify(r.body.customer_location || r.body));

    db.prepare("UPDATE users SET assigned_cities = 'Mysuru' WHERE id = ?").run(SE2);
    r = await call('POST', '/api/field-assign/visit-request', { lead_id: 'ENQ-FV-2', scheduled_date: later }, SE);
    const a6 = r.body && r.body.visit && db.prepare("SELECT details FROM audit_logs WHERE action = 'visit_request_assigned' AND entity_id = ?").get(r.body.visit.id);
    check('V6 no location at all: the engineer covering the customer\'s city gets it', r.status === 201 && r.body.assigned_to.user_id === SE2 && r.body.assigned_to.distance_km === null && r.body.customer_location === null && a6 && /area_workload/.test(a6.details), r.body && JSON.stringify(r.body.assigned_to || r.body));

    r = await call('POST', '/api/field-assign/visit-request', { lead_id: 'ENQ-FV-2', location: 'near the bus stand', scheduled_date: later }, SE);
    check('V7 an unreadable location is refused (400)', r.status === 400);

    db.prepare("UPDATE users SET state = 'Karnataka', branch = 'Karnataka' WHERE id = ?").run(users.priya);
    r = await call('POST', '/api/field-assign/visit-request', { lead_id: 'ENQ-FV-2', scheduled_date: later, assign_to: users.priya }, SE);
    check('V8 a Sales Engineer cannot give it to someone neither themself nor the nearest (403)', r.status === 403 && r.body.nearest && r.body.nearest.user_id === SE2, `status=${r.status}`);
    r = await call('POST', '/api/field-assign/visit-request', { lead_id: 'ENQ-FV-2', scheduled_date: later, assign_to: SE }, SE);
    check('V8b ... but can take it themself', r.status === 201 && r.body.assigned_to.user_id === SE);

    const bell = db.prepare("SELECT 1 FROM notifications WHERE type = 'sa_update' AND user_id = ? AND (title LIKE '%Field visit%' OR message LIKE '%field visit%')").get(SA);
    check('V9 the Super Admin is told', !!bell);

    // Short Google Maps share links (5 Nov 2026): followed to the full link; only Google hosts (stand-in fetch, offline).
    const nearest = require('../services/nearest-staff');
    const realFetch = globalThis.fetch; const asked = [];
    const hop = (to) => ({ status: 302, headers: { get: (h) => (h.toLowerCase() === 'location' ? to : null) } });
    globalThis.fetch = async (u) => { asked.push(String(u)); if (/QL9qb2/.test(u)) return hop('https://www.google.com/maps/place/Shop,+Mysuru/data=!4m6!3m5!8m2!3d12.3031819!4d76.6488164?entry=gps');
      if (/EVIL1/.test(u)) return hop('http://127.0.0.1:9/admin?q=12.30,76.64'); return hop(null); };
    let sl; let evil; let dead;
    try { sl = await nearest.resolveLocation('https://maps.app.goo.gl/QL9qb2DZARMx3Piz8'); evil = await nearest.resolveLocation('https://maps.app.goo.gl/EVIL1'); dead = await nearest.resolveLocation('https://maps.app.goo.gl/NOPE'); }
    finally { globalThis.fetch = realFetch; }
    check('V11 a short maps.app.goo.gl link is followed to its coordinates', sl && sl.lat === 12.303182 && sl.lng === 76.648816, JSON.stringify(sl));
    check('V12 a short link that redirects away from Google is not followed or trusted; a dead link gives nothing', evil === null && dead === null && !asked.some((u) => /127\.0\.0\.1/.test(u)), asked.join(' '));
    check('V13 "/maps/search/12.30,+76.64" links are read too', JSON.stringify(nearest.parseLocation('https://www.google.com/maps/search/12.30,+76.64?entry=tts')) === JSON.stringify({ lat: 12.3, lng: 76.64 }));

    // ---- When nobody has GPS today (5 Nov 2026): branch location, city / PIN code, the booker themself.
    db.prepare('DELETE FROM attendance WHERE work_date = ?').run(today); db.prepare('DELETE FROM staff_locations').run();
    if (!db.prepare("SELECT 1 FROM branches WHERE LOWER(branch_name) = 'karnataka' AND lat IS NOT NULL").get()) {
      db.prepare("INSERT INTO branches (code, branch_name, state, lat, lng, is_active, created_at) VALUES ('karnataka-t', 'Karnataka', 'Karnataka', 12.9716, 77.5946, 1, ?)").run(now);
    }
    r = await call('POST', '/api/field-assign/visit-request', { lead_id: 'ENQ-FV-1', location: '12.30, 76.65', scheduled_date: later }, SA);
    check('V14 nobody checked in: the branch location (Setup > Branches) is used', r.status === 201 && [SE, SE2].includes(r.body.assigned_to.user_id) && /branch location/.test(r.body.assigned_to.location_source) && r.body.assigned_to.distance_km > 100,
      `status=${r.status} ${JSON.stringify(r.body && (r.body.assigned_to || r.body.error))}`);
    lead('ENQ-FV-DL', 'Delhi NCR', SE);
    db.prepare("UPDATE leads SET state = 'Delhi' WHERE id = 'ENQ-FV-DL'").run();
    r = await call('POST', '/api/field-assign/visit-request', { lead_id: 'ENQ-FV-DL', location: '570004', scheduled_date: later }, SA);
    const stateOf = (id) => db.prepare('SELECT state FROM users WHERE id = ?').get(id).state;
    check('V15 a PIN code alone is enough: 570004 is Karnataka, whatever the enquiry says', r.status === 201 && stateOf(r.body.assigned_to.user_id) === 'Karnataka' && r.body.place && r.body.place.state === 'Karnataka' && r.body.place.pincode === '570004' && /570004/.test(r.body.visit.diagnosis_notes),
      `status=${r.status} ${JSON.stringify(r.body && (r.body.place || r.body.error))}`);
    db.prepare("UPDATE users SET assigned_cities = 'Bangalore' WHERE id = ?").run(SE); db.prepare("UPDATE users SET assigned_cities = 'Mysuru, Bengaluru' WHERE id = ?").run(SE2);
    ins.run('SV-FV-L1', later, SE, now, now); ins.run('SV-FV-L2', later, SE, now, now); ins.run('SV-FV-L3', later, SE, now, now);
    r = await call('POST', '/api/field-assign/visit-request', { lead_id: 'ENQ-FV-1', location: 'Bengaluru 560001', scheduled_date: later }, SE);
    check('V16 the booker covers the customer\'s city (Bangalore = Bengaluru): assigned to themself even with more visits', r.status === 201 && r.body.assigned_to.user_id === SE && r.body.assigned_to.self === true && r.body.method === 'self_same_area' && /cover/.test(r.body.assigned_to.location_source),
      `status=${r.status} ${JSON.stringify(r.body && (r.body.assigned_to || r.body.error))}`);
    r = await call('POST', '/api/field-assign/visit-request', { lead_id: 'ENQ-FV-2', location: 'Mysuru 570004', scheduled_date: later, assign_to: 'me' }, SE);
    check('V17 "Assign to me": the booker takes it', r.status === 201 && r.body.assigned_to.user_id === SE && r.body.method === 'self_chosen');
    lead('ENQ-FV-GJ', 'Ahmedabad', SE);
    db.prepare('INSERT INTO technical_data (lead_id, product_sample_details, capacity_requirement, status, created_at, updated_at) VALUES (?,?,?,?,?,?)').run('ENQ-FV-GJ', '250 g pouches', '40 packs per minute', 'submitted', now, now); // requirement on file (fixture alignment)
    r = await call('POST', '/api/field-assign/visit-request', { lead_id: 'ENQ-FV-GJ', location: '380001', scheduled_date: later }, SE);
    check('V18 no engineer found for that place: the Sales Engineer who booked it takes it', r.status === 201 && r.body.assigned_to.user_id === SE && r.body.method === 'self_fallback', `status=${r.status} ${JSON.stringify(r.body && (r.body.assigned_to || r.body.error))}`);
    r = await call('POST', '/api/field-assign/visit-request', { lead_id: 'ENQ-FV-GJ', location: '380001', scheduled_date: later, assign_to: 'me' }, users.bhKA);
    const r3 = await call('POST', '/api/field-assign/visit-request', { lead_id: 'ENQ-FV-GJ', location: '380001', scheduled_date: later }, SA);
    check('V19 a manager cannot "assign to me"; nobody for Gujarat gives a clear message (409)', r.status === 400 && r3.status === 409 && /Gujarat/.test(r3.body.error) && /PIN code/.test(r3.body.error), `${r.status} ${r3.status} ${r3.body && r3.body.error}`);

    r = await call('GET', '/api/field-assign/saved-location?lead_id=ENQ-FV-1', null, SE);
    const r2 = await call('GET', '/api/field-assign/saved-location?lead_id=ENQ-FV-TN', null, SE);
    check('V10 saved location for the form; another person\'s customer is refused', r.status === 200 && r.body.location && Number.isFinite(r.body.location.lat) && r2.status === 403, `${r.status} ${r2.status}`);
  } catch (err) {
    check('harness execution', false, err.stack || err.message);
  } finally {
    if (server) await server.stop();
    const passed = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
    await tb.runCleanups();
    process.exitCode = passed === results.length ? 0 : 1;
    setTimeout(() => process.exit(process.exitCode), 5000).unref();
  }
})();
