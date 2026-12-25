'use strict';

/**
 * 13 Dec 2026: new enquiries are no longer held (startup automation brief); this suite now checks the new rule and
 * the flow for enquiries held before that date.
 * D1 (proposed by project management, pending management sign-off): an enquiry with no product
 * or no city is held in the central panel ("details missing"), not auto-assigned. Inside sales has
 * N working hours (setting, default 2) to complete it; then the State Head is notified. When the
 * details are complete, normal assignment runs. No state -> stays with inside sales, overdue.
 */

const tb = require('./_bootstrap');
tb.setup({ name: 'lead-details-missing', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const intake = require('../services/lead-details-intake');

let server;
const HOOK = 'test-lead-webhook-secret-0123456789';
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' });
};
async function json(method, route, body, userId) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(userId)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}
const lead = (id) => db.prepare('SELECT * FROM leads WHERE id = ?').get(id);
const IST = (y, mo, d, h, mi) => Date.UTC(y, mo - 1, d, h, mi) - 5.5 * 3600000;
const fmt = (ms) => new Date(ms + 5.5 * 3600000).toISOString().slice(0, 16).replace('T', ' ');

async function run() {
  const admin = users.admin; const se = users.rajesh; const shKA = users.shKA;
  const insideSales = Number(db.prepare(`INSERT INTO users (name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,created_at)
    VALUES ('Inside Sales KA','inside.ka@example.invalid','x','staff','inside_sales','state_wise','Karnataka','Karnataka',1,0,?)`).run(Date.now()).lastInsertRowid);

  // 11 Dec 2026 work lock: Inside Sales must have started work (checked in + Active) to change anything.
  { const _off = (typeof CLOCK !== 'undefined' && CLOCK.offset) || 0; const _d = new Date(Date.now() + _off + 5.5 * 3600000).toISOString().slice(0, 10);
    db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')
      ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in', check_out_at = NULL`).run(insideSales, _d, Date.now(), Date.now());
    db.prepare("UPDATE users SET availability_status = 'Active' WHERE id = ?").run(insideSales); }
  const today = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  for (const uid of [se, users.seKA]) {
    db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')
      ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in', check_out_at = NULL`).run(uid, today, Date.now(), Date.now());
  }
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise; // harness: avoid the 'database is locked' start race
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', LEAD_WEBHOOK_SECRET: HOOK } });

  // ---- Working-hours calendar (IST, default Mon-Sat 09:30-18:30)
  const cfg = intake.getConfig();
  check('defaults: 2 working hours, Mon-Sat 09:30-18:30 IST', cfg.completion_hours === 2 && cfg.working_hours.start === '09:30' && cfg.working_hours.end === '18:30' && JSON.stringify(cfg.working_hours.days) === '[1,2,3,4,5,6]', JSON.stringify(cfg));
  const wed = intake.addWorkingHours(IST(2026, 10, 14, 10, 0), 2);
  const satLate = intake.addWorkingHours(IST(2026, 10, 17, 17, 30), 2);
  const night = intake.addWorkingHours(IST(2026, 10, 14, 22, 0), 2);
  check('2 working hours: Wed 10:00 -> Wed 12:00; Sat 17:30 -> Mon 10:30 (Sunday off); Wed 22:00 -> Thu 11:30',
    wed === IST(2026, 10, 14, 12, 0) && satLate === IST(2026, 10, 19, 10, 30) && night === IST(2026, 10, 15, 11, 30),
    `${fmt(wed)} | ${fmt(satLate)} | ${fmt(night)}`);
  db.prepare("INSERT INTO company_events (title, event_date, event_type, is_corporate_holiday, created_at) VALUES ('Test holiday', '2026-10-19', 'holiday', 1, ?)").run(Date.now());
  const overHoliday = intake.addWorkingHours(IST(2026, 10, 17, 17, 30), 2);
  check('a corporate holiday is skipped: Sat 17:30 + 2h -> Tue 10:30 when Monday is a holiday', overHoliday === IST(2026, 10, 20, 10, 30), fmt(overHoliday));
  db.prepare("DELETE FROM company_events WHERE title = 'Test holiday'").run();

  // ---- 13 Dec 2026 (startup automation brief, owner-approved): a missing product or city no longer holds a NEW enquiry.
  // No machine -> "Not Sure / Need Guidance"; no city -> state-level rule (All Cities engineers, or the state-level
  // fallback when the Super Admin switches it on). Enquiries held before 13 Dec keep the hold flow tested below.
  const policy = require('../services/assignment-policy');
  const noProduct = await json('POST', '/api/leads', { name: 'No Product Co', phone: '9876540001', state: 'Karnataka', city: 'Bengaluru', source: 'Website' }, admin);
  const npNew = noProduct.body && lead(noProduct.body.id);
  check('no product (new rule): created, NOT held, machine "Not Sure / Need Guidance", assigned or waiting with a reason',
    noProduct.status === 201 && npNew && Number(npNew.details_missing || 0) === 0 && npNew.product === policy.NOT_SURE && (npNew.owner_id != null || !!npNew.assignment_failure_reason),
    `status=${noProduct.status} owner=${npNew && npNew.owner_id} product=${npNew && npNew.product} reason=${npNew && npNew.assignment_failure_reason}`);
  const noCity = await json('POST', '/api/leads', { name: 'No City Co', phone: '9876540002', state: 'Karnataka', source: 'Website', product: 'Packing Machine' }, admin);
  const ncNew = noCity.body && lead(noCity.body.id);
  check('no city (new rule): created, NOT held, assigned by the state-level rule or waiting with a reason',
    noCity.status === 201 && ncNew && Number(ncNew.details_missing || 0) === 0 && (ncNew.owner_id != null || !!ncNew.assignment_failure_reason), `owner=${ncNew && ncNew.owner_id} reason=${ncNew && ncNew.assignment_failure_reason}`);
  // Enquiries held under the old rule (before 13 Dec) keep their flow: list, escalation sweep, completion.
  const t0 = Date.now();
  db.prepare("INSERT INTO leads (id,name,phone,source,state,city,status,created_at) VALUES ('ENQ-LEGACY-NP','No Product Co (old hold)','9876540011','Website','Karnataka','Bengaluru','new',?)").run(t0);
  db.prepare("INSERT INTO leads (id,name,phone,source,state,product,status,created_at) VALUES ('ENQ-LEGACY-NC','No City Co (old hold)','9876540012','Website','Karnataka','Packing Machine','new',?)").run(t0);
  intake.holdForDetails('ENQ-LEGACY-NP'); intake.holdForDetails('ENQ-LEGACY-NC');
  const np = lead('ENQ-LEGACY-NP'); const nc = lead('ENQ-LEGACY-NC');
  const expectDue = intake.addWorkingHours(t0, 2);
  check('old hold (before 13 Dec): no product -> details missing with a 2-working-hour deadline', np.owner_id === null && np.details_missing === 1 && np.details_missing_fields === 'product' && Math.abs(np.details_due_at - expectDue) < 15000,
    `missing=${np.details_missing_fields} due=${fmt(np.details_due_at)} expected~${fmt(expectDue)}`);
  check('old hold: no city -> details missing', nc.owner_id === null && nc.details_missing === 1 && nc.details_missing_fields === 'city', `missing=${nc.details_missing_fields}`);
  const complete = await json('POST', '/api/leads', { name: 'Complete Co', phone: '9876540003', state: 'Karnataka', city: 'Bengaluru', source: 'Website', product: 'Packing Machine' }, admin);
  const cl = complete.body && lead(complete.body.id);
  const kaSe = db.prepare("SELECT id FROM users WHERE tier = 'sales_engineer' AND state = 'Karnataka' AND is_active = 1").all().map((u) => u.id);
  check('complete details: normal assignment to a Karnataka Sales Engineer (unchanged)', complete.status === 201 && kaSe.includes(cl.owner_id) && cl.details_missing === 0, `owner=${cl && cl.owner_id}`);
  // Manual create requires a state; a stateless enquiry arrives via webhook/import, which insert the row
  // and then call the same holdForDetails (routes/webhook.js, routes/import.js).
  db.prepare("INSERT INTO leads (id,name,phone,source,status,created_at) VALUES ('ENQ-NOSTATE-1','No State Co','9876540004','Website','new',?)").run(Date.now());
  const noState = { status: intake.holdForDetails('ENQ-NOSTATE-1') ? 201 : 500, body: { id: 'ENQ-NOSTATE-1' } };
  const ns = lead('ENQ-NOSTATE-1');
  check('no state, product or city: held for inside sales', noState.status === 201 && ns.owner_id === null && ns.details_missing === 1 && ns.details_missing_fields === 'product,city,state', `status=${noState.status} ${JSON.stringify(noState.body).slice(0, 200)}`);
  // 10 Dec 2026 (Inside Sales Batch 1/5): a self-created enquiry is checked against the engineer's verified coverage,
  // which needs a city. Without one it is refused, and the screen now gets the plain reason (was "could not be processed").
  const seNoCity = await json('POST', '/api/leads', { name: 'SE No City Co', phone: '9876540015', state: 'Karnataka', source: 'Walk-in' }, se);
  check('a Sales Engineer\'s own enquiry outside their verified coverage (no city) is refused with a plain reason; nothing is saved',
    seNoCity.status === 400 && /verified city/.test(seNoCity.body?.error || '') /* 11 Dec 2026: the specific reason (city) replaced the general coverage text */ && !db.prepare("SELECT 1 FROM leads WHERE phone LIKE '%9876540015'").get(), `${seNoCity.status} ${seNoCity.body?.error}`);
  const seOwn = await json('POST', '/api/leads', { name: 'SE Own Co', phone: '9876540005', state: 'Karnataka', city: 'Bengaluru', source: 'Walk-in' }, se);
  const so = seOwn.body && lead(seOwn.body.id);
  check("a Sales Engineer's own enquiry stays with that engineer (not auto-assignment)", seOwn.status === 201 && so.owner_id === se && so.details_missing === 0, `status=${seOwn.status} owner=${so && so.owner_id} ${seOwn.body?.error || ''}`);
  const bulk = await json('POST', '/api/leads/assign-by-state', {}, admin);
  check('bulk assign-by-state skips held enquiries', bulk.status === 200 && lead(np.id).owner_id === null && lead(nc.id).owner_id === null, `status=${bulk.status} np=${lead(np.id).owner_id} nc=${lead(nc.id).owner_id}`);

  // ---- Central panel list
  const listIS = await json('GET', '/api/leads/details-missing', null, insideSales);
  const ids = (listIS.body?.leads || []).map((l) => l.id);
  check('inside sales sees the held enquiries (including the one with no state) and can complete them',
    listIS.status === 200 && listIS.body.can_complete === true && ids.includes(np.id) && ids.includes(nc.id) && ids.includes(ns.id) && !ids.includes(cl.id),
    `status=${listIS.status} ids=${JSON.stringify(ids)}`);
  const listSE = await json('GET', '/api/leads/details-missing', null, se);
  check('a Sales Engineer sees none of them and cannot complete', listSE.status === 200 && listSE.body.leads.length === 0 && listSE.body.can_complete === false, `n=${listSE.body?.leads?.length}`);
  const seComplete = await json('POST', `/api/leads/${np.id}/complete-details`, { product: 'Packing Machine' }, se);
  check('a Sales Engineer cannot complete details (403)', seComplete.status === 403, `status=${seComplete.status}`);

  // ---- Escalation sweep
  const notBefore = intake.runDetailsMissingSweep(Date.now());
  check('before the deadline nothing escalates', notBefore.escalated === 0 && notBefore.no_state_head === 0, JSON.stringify(notBefore));
  db.prepare('UPDATE leads SET details_due_at = ? WHERE id IN (?, ?)').run(Date.now() - 60000, nc.id, ns.id);
  const sweep = intake.runDetailsMissingSweep(Date.now());
  const shNotif = db.prepare("SELECT * FROM notifications WHERE type = 'lead_details_overdue' AND lead_id = ? AND user_id = ?").get(nc.id, shKA);
  const escAudit = db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'lead_details_escalated' AND entity_id = ?").get(nc.id).n;
  const ncAfter = lead(nc.id);
  check('overdue: State Head of Karnataka notified, audit row written, still unassigned',
    sweep.escalated === 1 && !!shNotif && escAudit === 1 && ncAfter.details_escalated_to === shKA && ncAfter.owner_id === null,
    `sweep=${JSON.stringify(sweep)} notif=${!!shNotif} audit=${escAudit} to=${ncAfter.details_escalated_to}`);
  const nsAfter = lead(ns.id);
  const nsNotif = db.prepare("SELECT COUNT(*) n FROM notifications WHERE type = 'lead_details_overdue' AND lead_id = ?").get(ns.id).n;
  const nsAudit = db.prepare("SELECT details FROM audit_logs WHERE action = 'lead_details_overdue_unescalated' AND entity_id = ?").get(ns.id);
  check('no state: nobody to escalate to; no notification, audited as state_missing, stays with inside sales',
    nsNotif === 0 && nsAfter.owner_id === null && nsAudit && JSON.parse(nsAudit.details).reason === 'state_missing', `notifs=${nsNotif} audit=${nsAudit && nsAudit.details}`);
  const again = intake.runDetailsMissingSweep(Date.now());
  const shCount = db.prepare("SELECT COUNT(*) n FROM notifications WHERE type = 'lead_details_overdue' AND lead_id = ?").get(nc.id).n;
  check('a second sweep does not notify again', again.escalated === 0 && shCount === 1, `again=${JSON.stringify(again)} notifs=${shCount}`);
  const overdueList = (await json('GET', '/api/leads/details-missing', null, insideSales)).body.leads;
  const nsRow = overdueList.find((l) => l.id === ns.id);
  const ncRow = overdueList.find((l) => l.id === nc.id);
  check('the overdue list marks both as overdue; the Karnataka one shows it was escalated',
    nsRow && nsRow.overdue && !nsRow.escalated_to && ncRow && ncRow.overdue && ncRow.escalated_to === shKA, JSON.stringify({ nsRow: nsRow && { o: nsRow.overdue, e: nsRow.escalated_to }, ncRow: ncRow && { o: ncRow.overdue, e: ncRow.escalated_to } }));

  // ---- Completion -> normal assignment
  // 3 Dec 2026 (owner): the State Head is read only - the escalated enquiry's city is added by Inside Sales (the State
  // Head can flag / remind through Supervision). The server refuses the State Head's edit.
  const shTry = await json('POST', `/api/leads/${nc.id}/complete-details`, { city: 'Mysuru' }, shKA);
  check('the State Head cannot complete the details itself (read only)', shTry.status === 403 && lead(nc.id).details_missing === 1, `status=${shTry.status}`);
  const byState = await json('POST', `/api/leads/${nc.id}/complete-details`, { city: 'Mysuru' }, insideSales);
  const ncDone = lead(nc.id);
  const hist = db.prepare("SELECT * FROM assignment_history WHERE lead_id = ? AND reason = 'initial_assign'").get(nc.id);
  check('Inside Sales completes the escalated city: details flag cleared and normal assignment runs (Karnataka SE, history row)',
    byState.status === 200 && byState.body.assigned === true && ncDone.details_missing === 0 && kaSe.includes(ncDone.owner_id) && ncDone.status === 'assigned' && !!hist,
    `status=${byState.status} owner=${ncDone.owner_id} flag=${ncDone.details_missing} hist=${!!hist} ${byState.body?.error || ''}`);
  const partial = await json('POST', `/api/leads/${ns.id}/complete-details`, { product: 'Packing Machine' }, insideSales);
  check('partial completion stays held and reports what is still missing', partial.status === 200 && partial.body.assigned === false && JSON.stringify(partial.body.still_missing) === '["city","state"]' && lead(ns.id).owner_id === null, JSON.stringify(partial.body && partial.body.still_missing));
  const full = await json('POST', `/api/leads/${ns.id}/complete-details`, { city: 'Bengaluru', state: 'Karnataka' }, insideSales);
  const nsDone = lead(ns.id);
  check('inside sales completes city + state: assigned to a Karnataka Sales Engineer', full.status === 200 && full.body.assigned === true && kaSe.includes(nsDone.owner_id) && nsDone.state === 'Karnataka', `owner=${nsDone.owner_id} state=${nsDone.state}`);
  const doneAudit = db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'lead_details_completed' AND entity_id IN (?, ?)").get(nc.id, ns.id).n;
  check('each completion is audited', doneAudit === 3, `rows=${doneAudit}`);

  // ---- Setting
  const seSet = await json('PUT', '/api/settings/lead-details', { completion_hours: 4 }, se);
  const bad = await json('PUT', '/api/settings/lead-details', { completion_hours: 0 }, admin);
  const badHours = await json('PUT', '/api/settings/lead-details', { working_hours: { start: '18:00', end: '09:00', days: [1] } }, admin);
  const ok = await json('PUT', '/api/settings/lead-details', { completion_hours: 3 }, admin);
  const t1 = Date.now();
  db.prepare("INSERT INTO leads (id,name,phone,source,state,status,created_at) VALUES ('ENQ-LEGACY-AF','After Setting Co (old hold)','9876540006','Website','Karnataka','new',?)").run(t1);
  intake.holdForDetails('ENQ-LEGACY-AF');
  const af = lead('ENQ-LEGACY-AF');
  check('setting: only Super Admin can change it; invalid values refused; remaining old holds use the new limit',
    seSet.status === 403 && bad.status === 400 && badHours.status === 400 && ok.status === 200 && ok.body.completion_hours === 3 && Math.abs(af.details_due_at - intake.addWorkingHours(t1, 3)) < 15000,
    `se=${seSet.status} bad=${bad.status} badHours=${badHours.status} ok=${ok.status} due=${af.details_due_at ? fmt(af.details_due_at) : 'none'}`);
  const settingAudit = db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'settings_changed' AND entity_id = 'lead_details_completion_hours'").get().n;
  check('the setting change is audited', settingAudit === 1, `rows=${settingAudit}`);

  // ---- 18 Dec 2026: what the CRM cannot recover by itself always waits for a person - never guessed, never lost.
  const hook = async (body) => { const r = await fetch(`${server.baseUrl}/api/leads/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'X-Webhook-Secret': HOOK }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null) }; };
  const byExt = (ext) => db.prepare('SELECT * FROM leads WHERE external_lead_id = ?').get(ext);
  // No phone and no e-mail: nobody could be contacted -> Failed captures (Inside Sales), not an enquiry.
  const noContact = await hook({ external_lead_id: 'MD-CONTACT', name: 'No Contact Co', source: 'Website', state: 'Karnataka', city: 'Bengaluru', product: 'Packing Machine' });
  const failList = await json('GET', '/api/enquiry-desk/failed-captures', null, insideSales);
  check('no phone and no e-mail: waits in Failed captures for Inside Sales, no enquiry is made', noContact.status === 400 && !byExt('MD-CONTACT') && /MD-CONTACT/.test(JSON.stringify(failList.body)), `${noContact.status} list=${failList.status}`);
  // No city, state or PIN: the place cannot be known -> Location verification.
  const noPlace = await hook({ external_lead_id: 'MD-PLACE', name: 'No Place Co', phone: '9876540021', source: 'Website', product: 'Packing Machine' });
  const pl = byExt('MD-PLACE');
  const locList = await json('GET', '/api/enquiry-desk/location-verifications', null, insideSales);
  const locRow = ((locList.body && (locList.body.items || locList.body.rows || locList.body.leads)) || (Array.isArray(locList.body) ? locList.body : [])).find((r) => r.lead_id === (pl && pl.id));
  check('no city, state or PIN: the enquiry is kept, unassigned, with nothing guessed, and waits in Location verification', noPlace.status === 201 && pl && !pl.owner_id && !pl.city && !pl.state && !!locRow, `${noPlace.status} owner=${pl && pl.owner_id} loc=${JSON.stringify(locRow || locList.body).slice(0, 160)}`);
  const fixed = await json('POST', `/api/enquiry-desk/location-verifications/${locRow && locRow.id}/verify`, { state: 'Karnataka', city: 'Bengaluru', reason: 'Customer e-mailed the factory address' }, insideSales);
  check('Inside Sales confirms the place with a reason: the CRM then assigns it', fixed.status === 200 && kaSe.includes(byExt('MD-PLACE').owner_id), `${fixed.status} owner=${byExt('MD-PLACE').owner_id}`);
  // No machine and no name: the enquiry still reaches an engineer, plainly marked, for the first call to fill in.
  await hook({ external_lead_id: 'MD-NAME', phone: '9876540022', source: 'Website', state: 'Karnataka', city: 'Bengaluru' });
  const nm = byExt('MD-NAME');
  check('no name and no machine: marked "Name not provided" and "Not Sure / Need Guidance", never invented', nm && Number(nm.name_missing) === 1 && nm.name === 'Name not provided' && nm.product === policy.NOT_SURE && (nm.owner_id != null || !!nm.assignment_failure_reason), nm && `${nm.name} | ${nm.product} | owner=${nm.owner_id}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
