'use strict';

/**
 * Support / Service Coordinator panel (spec 2.10, 4 Dec 2026). Isolated DB / server.
 * Covers: who may open the panel, 13 cards, state scope, customer / machine search (warranty, AMC), intake validation
 * (source, category, phone, description, date), ticket created and forwarded to the Service Manager (no auto-assign,
 * manager told), category / verification stored, first communication entry + audit, idempotency, duplicate warning
 * (409, confirm with reason), no engineer assignment by the coordinator, verification, visit confirmation (only after
 * assignment; conflict / reschedule to the manager), append-only communication + follow-ups, escalation, closure
 * confirmation (needs the approved report; not satisfied goes to the manager; confirmed -> close), Super Admin switch
 * for coordinator closing (enforced by the close endpoint), customer attachments (kind forced to "customer", closed
 * ticket refused), 9 reports, export right + audit, Super Admin rules (sources), hourly notices without duplicates.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'service-coordinator', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function call(method, route, uid, body) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const ct = res.headers.get('content-type') || '';
  if (/csv/.test(ct)) return { status: res.status, text: await res.text() };
  let j = null; try { j = await res.json(); } catch (_) { }
  return { status: res.status, body: j || {} };
}
async function upload(route, uid, name, type) {
  const fd = new FormData();
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');
  fd.append('files', new Blob([png], { type }), name);
  const res = await fetch(`${server.baseUrl}/api${route}`, { method: 'POST', headers: { Cookie: `tp_token=${tokenFor(uid)}` }, body: fd });
  let j = null; try { j = await res.json(); } catch (_) { }
  return { status: res.status, body: j || {} };
}
const notes = (uid, like) => db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND title LIKE ?').get(uid, like).n;
const audits = (action, id) => db.prepare('SELECT COUNT(*) n FROM audit_logs WHERE action = ? AND (? IS NULL OR entity_id = ?)').get(action, id || null, id || null).n;
const tk = (id) => db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(id);
const dayShift = (n) => new Date(Date.now() + 5.5 * 3600000 + n * 86400000).toISOString().slice(0, 10);

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now(); const DAY = 86400000;
  const U = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at, assigned_cities, skills, availability_status) VALUES (?,?,'x','staff',?,?,?,?,1,0,?,?,?, 'Active')");
  const SUP = U.run('KA Coordinator', 'sup@t.test', 'support', 'state_wise', 'Karnataka', 'Karnataka', now, null, null).lastInsertRowid;
  const SUP2 = U.run('KA Coordinator Two', 'sup2@t.test', 'support', 'state_wise', 'Karnataka', 'Karnataka', now, null, null).lastInsertRowid;
  const SM = U.run('KA Service Manager', 'svm@t.test', 'service_manager', 'state_wise', 'Karnataka', 'Karnataka', now, null, null).lastInsertRowid;
  const E1 = U.run('VFFS Expert', 'e1@t.test', 'service_engineer', 'self_leads_only', 'Karnataka', 'Karnataka', now, 'Mysuru', 'VFFS').lastInsertRowid;
  const SA = users.admin;
  db.prepare("INSERT INTO leads (id, name, company, phone, email, state, city, branch, source, product, status, created_at) VALUES ('ENQ-C1','Ravi Kumar','Mysuru Foods','9800000101','ravi@mf.test','Karnataka','Mysuru','Karnataka','Website','VFFS','won',?)").run(now - 400 * DAY);
  db.prepare("INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, created_at) VALUES ('ENQ-TN1','Tamil Customer','Chennai Spices','9800000303','Tamil Nadu','Chennai','Tamil Nadu','Website','VFFS','won',?)").run(now - 400 * DAY);
  db.prepare("INSERT INTO orders (id, lead_id, item, amount, order_date, stage, installation_completed_at) VALUES ('ORD-C1','ENQ-C1','VFFS','100000',?,'Installed',?)").run(now - 380 * DAY, now - 360 * DAY);
  db.prepare("INSERT INTO machines (id, serial_number, model_name, customer_lead_id, order_id, created_at, updated_at) VALUES ('MC-T1', 'SN-C1','VFFS 300','ENQ-C1','ORD-C1',?,?)").run(now - 360 * DAY, now);
  db.prepare("INSERT INTO amc (id, order_id, lead_id, item, start_date, expiry_date, visits_per_year, status) VALUES ('AMC-C1','ORD-C1','ENQ-C1','VFFS',?,?,4,'active')").run(now - 300 * DAY, now + 60 * DAY);
  db.prepare(`INSERT INTO service_complaints (id, name, company, phone, state, city, branch, product, complaint, priority, status, logged_by, created_at, updated_at)
    VALUES ('SC-TN','Tamil','Chennai Spices','9800000303','Tamil Nadu','Chennai','Tamil Nadu','VFFS','TN only ticket','normal','new',?,?,?)`).run(SA, now - 3600000, now);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // ---- access, cards, scope
  const dE = await call('GET', '/service-coordinator/dashboard', E1);
  const dM = await call('GET', '/service-coordinator/dashboard', SM);
  const d = await call('GET', '/service-coordinator/dashboard', SUP);
  const dA = await call('GET', '/service-coordinator/dashboard', SA);
  check('engineer and Service Manager refused; coordinator and Super Admin open the panel', dE.status === 403 && dM.status === 403 && d.status === 200 && dA.status === 200, `${dE.status}/${dM.status}/${d.status}/${dA.status}`);
  check('13 dashboard cards with intake options (sources, categories)', (d.body.cards || []).length === 13 && d.body.options.sources.includes('WhatsApp') && d.body.options.categories.includes('Breakdown'), String((d.body.cards || []).length));
  const tnD = await call('GET', '/service-coordinator/tickets/SC-TN', SUP);
  const tnL = await call('GET', '/service-coordinator/tickets', SUP);
  check('another state\'s ticket never shows (list and detail)', tnD.status === 404 && !tnL.body.rows.some((r) => r.id === 'SC-TN'), String(tnD.status));

  // ---- search first
  const s1 = await call('GET', '/service-coordinator/search?q=Mysuru', SUP);
  const s2 = await call('GET', '/service-coordinator/search?q=SN-C1', SUP);
  const s3 = await call('GET', '/service-coordinator/search?q=Chennai', SUP);
  check('search finds the customer and the machine with installation, warranty and AMC', s1.body.customers.some((c) => c.id === 'ENQ-C1') && s2.body.machines.length === 1 && s2.body.machines[0].amc && s2.body.machines[0].amc.id === 'AMC-C1' && !!s2.body.machines[0].installed, JSON.stringify(s2.body.machines));
  check('search stays in the coordinator\'s state', !s3.body.customers.some((c) => c.id === 'ENQ-TN1'));

  // ---- intake validation
  const good = { name: 'Ravi Kumar', company: 'Mysuru Foods', phone: '9800000101', state: 'Karnataka', city: 'Mysuru', product: 'VFFS 300', machine_serial_number: 'SN-C1', lead_id: 'ENQ-C1', source: 'Phone', complaint_category: 'Breakdown', priority: 'high', complaint: 'Sealing jaw not heating since morning', verified: true, idempotency_key: 'scd-test-1' };
  const v1 = await call('POST', '/service-coordinator/tickets', SUP, { ...good, source: 'Telepathy' });
  const v2 = await call('POST', '/service-coordinator/tickets', SUP, { ...good, complaint_category: 'Nope' });
  const v3 = await call('POST', '/service-coordinator/tickets', SUP, { ...good, complaint: 'short' });
  const v4 = await call('POST', '/service-coordinator/tickets', SUP, { ...good, phone: '123' });
  const v5 = await call('POST', '/service-coordinator/tickets', SUP, { ...good, complaint_date: dayShift(2) });
  check('intake validates source, category, description, phone and complaint date', [v1, v2, v3, v4, v5].every((r) => r.status === 400), [v1, v2, v3, v4, v5].map((r) => r.status).join('/'));

  // ---- create
  const c1 = await call('POST', '/service-coordinator/tickets', SUP, good);
  const id1 = c1.body.id; const t1 = tk(id1) || {};
  check('ticket created and forwarded to the Service Manager (no engineer)', c1.status === 201 && c1.body.forwarded === true && !t1.owner_id && !!t1.forwarded_at, JSON.stringify(c1.body));
  check('category, source, verification and priority stored', t1.complaint_category === 'Breakdown' && t1.source === 'Phone' && !!t1.verified_at && t1.priority === 'high', JSON.stringify([t1.complaint_category, t1.source, t1.verified_at, t1.priority]));
  check('Service Manager told about the new ticket', notes(SM, `New ticket to review%${id1}%`) + notes(SM, `%${id1}%`) >= 1);
  const comm1 = db.prepare("SELECT * FROM service_comms WHERE entity_type = 'ticket' AND entity_id = ?").all(id1);
  check('first communication entry and intake audit', comm1.length === 1 && comm1[0].channel === 'call' && audits('service_ticket_intake', id1) === 1);
  const c1b = await call('POST', '/service-coordinator/tickets', SUP, good);
  check('the same submission twice gives the same ticket (idempotency)', c1b.body.id === id1 && c1b.body.idempotent === true, JSON.stringify(c1b.body));

  // ---- duplicates
  const dupChk = await call('GET', '/service-coordinator/duplicates?phone=9800000101', SUP);
  check('duplicate check finds the open ticket', dupChk.body.matches.some((m) => m.id === id1 && m.visible));
  const g2 = { ...good, idempotency_key: 'scd-test-2', verified: false, complaint: 'Film is tearing at the former, different problem', complaint_category: 'Performance issue', priority: 'normal' };
  const d1 = await call('POST', '/service-coordinator/tickets', SUP, g2);
  const d2 = await call('POST', '/service-coordinator/tickets', SUP, { ...g2, confirm_new: true });
  const d3 = await call('POST', '/service-coordinator/tickets', SUP, { ...g2, confirm_new: true, duplicate_reason: 'Different line, different fault' });
  const id2 = d3.body.id;
  check('possible duplicate: 409, then a reason is required, then created', d1.status === 409 && d1.body.code === 'POSSIBLE_DUPLICATE' && d2.status === 400 && d3.status === 201, `${d1.status}/${d2.status}/${d3.status}`);

  // ---- no assignment by the coordinator; verification
  const asg = await call('PATCH', `/service-complaints/${id1}/reassign`, SUP, { owner_id: E1, reason: 'try' });
  check('coordinator cannot assign an engineer (Service Engineer Assignment right)', asg.status === 403 && asg.body.module === 'service_assignment', String(asg.status));
  const ver0 = await call('POST', `/service-coordinator/tickets/${id2}/verify`, SUP, { note: '' });
  const ver = await call('POST', `/service-coordinator/tickets/${id2}/verify`, SUP, { note: 'Machine serial and AMC checked' });
  check('verification needs a note; recorded with who verified', ver0.status === 400 && ver.status === 200 && Number(tk(id2).verified_by) === Number(SUP), `${ver0.status}/${ver.status}`);

  // ---- visit coordination
  const vc0 = await call('POST', `/service-coordinator/tickets/${id1}/visit-confirmation`, SUP, { status: 'proposed', proposed_date: dayShift(1) });
  check('visit confirmation waits for the Service Manager\'s assignment', vc0.status === 409, String(vc0.status));
  const sa1 = await call('PATCH', `/service-complaints/${id1}/reassign`, SA, { owner_id: E1, reason: 'Nearest VFFS engineer' });
  const sch = await call('POST', `/service-complaints/${id1}/visit/schedule`, E1, { visit_scheduled_date: dayShift(1) });
  check('(setup) manager assigns, engineer books the visit', sa1.status === 200 && sch.status === 200, `${sa1.status}/${sch.status}`);
  const vc1 = await call('POST', `/service-coordinator/tickets/${id1}/visit-confirmation`, SUP, { status: 'proposed' });
  const vc2 = await call('POST', `/service-coordinator/tickets/${id1}/visit-confirmation`, SUP, { status: 'proposed', proposed_date: dayShift(2), conflict: true, remarks: 'Customer free only on that day' });
  check('a proposed date is required; a clash goes to the Service Manager', vc1.status === 400 && vc2.status === 200 && notes(SM, `Visit date conflict%${id1}%`) === 1, `${vc1.status}/${vc2.status}`);
  const vc3 = await call('POST', `/service-coordinator/tickets/${id1}/visit-confirmation`, SUP, { status: 'reschedule_requested', proposed_date: dayShift(3) });
  check('a reschedule request needs the reason', vc3.status === 400, String(vc3.status));
  const vc4 = await call('POST', `/service-coordinator/tickets/${id1}/visit-confirmation`, SUP, { status: 'confirmed', confirmed_date: dayShift(1), availability: '10 am - 1 pm', address: 'Plant 2, Hebbal' });
  const vis = await call('GET', '/service-coordinator/visits', SUP);
  const vrow = (vis.body.rows || []).find((r) => r.id === id1) || {};
  check('confirmed visit shows date, availability and address; engineer booking unchanged', vc4.status === 200 && vrow.confirmed_date === dayShift(1) && vrow.availability === '10 am - 1 pm' && /Hebbal/.test(vrow.address) && tk(id1).visit_scheduled_date === dayShift(1), JSON.stringify(vrow));

  // ---- communication + follow-ups (append-only)
  const cm = await call('POST', '/service-ops/comms', SUP, { entity_type: 'ticket', entity_id: id2, channel: 'whatsapp', kind: 'followup', summary: 'Asked for a video of the fault', customer_response: 'Will send today', next_followup_date: dayShift(0) });
  const fu = await call('GET', '/service-coordinator/followups?kind=update', SUP);
  const item = (fu.body.items || []).find((x) => x.id === id2) || {};
  check('communication saved; its follow-up shows as due today', (cm.status === 200 || cm.status === 201) && item.due_today === true && !!item.followup_id, JSON.stringify(item));
  const edit = await call('PUT', `/service-ops/comms/${cm.body.id || 1}`, SUP, { summary: 'changed' });
  const del = await call('DELETE', `/service-ops/comms/${cm.body.id || 1}`, SUP);
  check('communication cannot be edited or deleted', edit.status === 404 && del.status === 404, `${edit.status}/${del.status}`);
  const done = await call('POST', `/service-ops/followups/${item.followup_id}/done`, SUP, { note: 'Video received' });
  const fu2 = await call('GET', '/service-coordinator/followups?kind=update', SUP);
  check('follow-up closed with a note', done.status === 200 && !(fu2.body.items || []).some((x) => x.followup_id === item.followup_id), String(done.status));
  const fuAll = await call('GET', '/service-coordinator/followups', SUP);
  check('7 follow-up queues', Object.keys(fuAll.body.kinds || {}).length === 7 && (fuAll.body.counts.clarify >= 0));

  // ---- escalation
  const esc = await call('POST', '/service-ops/escalations', SUP, { entity_type: 'ticket', entity_id: id2, reason: 'Customer waiting two days for an engineer', priority: 'high' });
  const esc2 = await call('POST', '/service-ops/escalations', SUP, { entity_type: 'ticket', entity_id: id2, reason: 'Customer waiting two days for an engineer', priority: 'high' });
  check('escalation goes to the Service Manager; a second open one is refused', (esc.status === 200 || esc.status === 201) && esc2.status === 409 && notes(SM, '%' + id2 + '%') >= 1, `${esc.status}/${esc2.status}`);

  // ---- engineer resolves; closure confirmation and closing
  await call('POST', `/service-complaints/${id1}/visit/start`, E1, { check_in_gps_lat: 12.97, check_in_gps_lng: 77.59 });
  await call('POST', `/service-complaints/${id1}/service-work`, E1, { problem_cause: 'Loose heater terminal', action_taken: 'Tightened and tested', service_work_notes: 'Ran 1 hour' });
  const res1 = await call('PATCH', `/service-complaints/${id1}/resolve`, E1, { resolution_notes: 'Heater fixed' });
  check('(setup) engineer resolves the ticket', res1.status === 200 && tk(id1).status === 'resolved', String(res1.status));
  const cc0 = await call('POST', `/service-coordinator/tickets/${id1}/closure-confirmation`, SUP, { status: 'confirmed', customer_name: 'Ravi', method: 'phone' });
  const cl0 = await call('POST', `/service-complaints/${id1}/close`, SUP, { customer_confirmation: { name: 'Ravi', method: 'phone' } });
  check('before the report is approved: no confirmation, no closing', cc0.status === 409 && cc0.body.code === 'REPORT_REVIEW_PENDING' && cl0.status === 409, `${cc0.status}/${cl0.status}`);
  const appr = await call('POST', `/service-manager/tickets/${id1}/review`, SM, { action: 'approve', note: 'Good report' });
  check('(setup) Service Manager approves the report', appr.status === 200, String(appr.status));
  const cc1 = await call('POST', `/service-coordinator/tickets/${id1}/closure-confirmation`, SUP, { status: 'not_satisfied', customer_name: 'Ravi', method: 'phone' });
  const cc2 = await call('POST', `/service-coordinator/tickets/${id1}/closure-confirmation`, SUP, { status: 'not_satisfied', customer_name: 'Ravi', method: 'phone', pending_concerns: 'Seal still weak on the left side' });
  check('not satisfied needs the concerns; the manager is told; ticket stays resolved', cc1.status === 400 && cc2.status === 200 && notes(SM, `Customer not satisfied: ${id1}`) === 1 && tk(id1).status === 'resolved', `${cc1.status}/${cc2.status}`);
  const cc3 = await call('POST', `/service-coordinator/tickets/${id1}/closure-confirmation`, SUP, { status: 'confirmed', customer_name: 'Ravi', method: 'phone', feedback_rating: 4 });
  check('confirmed: the coordinator may close with that confirmation', cc3.status === 200 && cc3.body.may_close === true && cc3.body.close_with.name === 'Ravi', JSON.stringify(cc3.body));
  const cl1 = await call('POST', `/service-complaints/${id1}/close`, SUP, { closure_notes: 'Customer confirmed', customer_confirmation: cc3.body.close_with });
  check('ticket closed on the customer\'s confirmation', cl1.status === 200 && tk(id1).status === 'closed' && /Ravi/.test(tk(id1).customer_confirmation || ''), String(cl1.status));
  check('closure confirmations are kept (2 records) and audited', db.prepare('SELECT COUNT(*) n FROM service_closure_confirmations WHERE ticket_id = ?').get(id1).n === 2 && audits('service_closure_confirmation', id1) === 2);

  // ---- Super Admin switch: coordinators may not close
  db.prepare("UPDATE service_complaints SET status = 'resolved', owner_id = ?, resolved_at = ?, problem_cause = 'Former worn', action_taken = 'Replaced former' WHERE id = ?").run(E1, now, id2);
  const appr2 = await call('POST', `/service-manager/tickets/${id2}/review`, SM, { action: 'approve', note: 'ok' });
  const ru0 = await call('PUT', '/service-ops/rules', SUP, { coordinator_may_close: false });
  const ru1 = await call('PUT', '/service-ops/rules', SA, { coordinator_may_close: false });
  const det2 = await call('GET', `/service-coordinator/tickets/${id2}`, SUP);
  const cl2 = await call('POST', `/service-complaints/${id2}/close`, SUP, { customer_confirmation: { name: 'Ravi', method: 'phone' } });
  check('only the Super Admin changes the rule; when off, the coordinator cannot close (screen and API)', appr2.status === 200 && ru0.status === 403 && ru1.status === 200 && det2.body.can.close === false && cl2.status === 403 && cl2.body.code === 'COORDINATOR_CLOSE_DISABLED', `${appr2.status}/${ru0.status}/${ru1.status}/${det2.body.can && det2.body.can.close}/${cl2.status}`);
  await call('PUT', '/service-ops/rules', SA, { coordinator_may_close: true });

  // ---- attachments
  const c4 = await call('POST', '/service-coordinator/tickets', SUP, { ...good, phone: '9800000404', machine_serial_number: '', lead_id: '', idempotency_key: 'scd-test-4', verified: false, complaint: 'Printer not printing the batch code' });
  const id4 = c4.body.id;
  const up1 = await upload(`/service-jobs/tickets/${id4}/files?kind=report`, SUP, 'photo.png', 'image/png');
  const f1 = db.prepare('SELECT * FROM service_job_files WHERE complaint_id = ?').all(id4);
  check('coordinator attaches the customer\'s photo (kind forced to customer)', up1.status === 201 && f1.length === 1 && f1[0].kind === 'customer', `${up1.status} ${JSON.stringify(f1.map((f) => f.kind))}`);
  const up2 = await upload(`/service-jobs/tickets/${id1}/files`, SUP, 'late.png', 'image/png');
  const upTn = await upload('/service-jobs/tickets/SC-TN/files', SUP, 'tn.png', 'image/png');
  check('no attachments on a closed ticket or another state\'s ticket', up2.status === 409 && upTn.status === 403, `${up2.status}/${upTn.status}`);
  const det4 = await call('GET', `/service-coordinator/tickets/${id4}`, SUP);
  check('ticket detail lists the attachment', det4.body.files.length === 1 && det4.body.files[0].kind === 'customer');

  // ---- reports and export
  const kinds = ['intake', 'creation', 'status', 'followups', 'visits', 'overdue', 'confirmation', 'source', 'customer'];
  const reps = await Promise.all(kinds.map((k) => call('GET', `/service-coordinator/reports?kind=${k}&period=month`, SUP)));
  check('9 reports load', reps.every((r) => r.status === 200 && Array.isArray(r.body.rows)), reps.map((r) => r.status).join(','));
  const src = reps[7].body.rows.find((r) => r.source === 'Phone');
  check('source report counts the phone complaints', src && src.tickets === 3, JSON.stringify(reps[7].body.rows));
  const x0 = await call('GET', '/service-coordinator/reports/export?kind=status&period=month', SUP);
  db.prepare('UPDATE users SET action_permissions = ? WHERE id = ?').run(JSON.stringify({ service_tickets: ['V', 'C', 'E', 'X'] }), SUP);
  const x1 = await call('GET', '/service-coordinator/reports/export?kind=status&period=month', SUP);
  db.prepare('UPDATE users SET action_permissions = NULL WHERE id = ?').run(SUP);
  check('export needs the Export right; the export is a CSV and audited', x0.status === 403 && x1.status === 200 && /^id,created/.test(x1.text || '') && audits('service_report_exported', 'status') === 1, `${x0.status}/${x1.status}`);

  // ---- Super Admin rules: extra source and categories
  const ru2 = await call('PUT', '/service-ops/rules', SA, { intake_sources: ['Trade fair'], complaint_categories: ['Breakdown', 'Electrical'] });
  const dRules = await call('GET', '/service-coordinator/dashboard', SUP);
  const c5 = await call('POST', '/service-coordinator/tickets', SUP, { ...good, phone: '9800000505', machine_serial_number: '', lead_id: '', idempotency_key: 'scd-test-5', source: 'Trade fair', complaint_category: 'Electrical' });
  check('Super Admin adds a complaint source and categories; intake uses them', ru2.status === 200 && dRules.body.options.sources.includes('Trade fair') && dRules.body.options.categories.join() === 'Breakdown,Electrical' && c5.status === 201, `${ru2.status}/${c5.status}`);

  // ---- hourly notices without duplicates
  const sweep = require('../services/service-coordinator-panel').runCoordinatorSweep;
  const a = sweep(); const before = db.prepare('SELECT COUNT(*) n FROM notifications WHERE user_id = ?').get(SUP2).n;
  const b = sweep(); const after = db.prepare('SELECT COUNT(*) n FROM notifications WHERE user_id = ?').get(SUP2).n;
  // 20 Dec 2026: the notice about a new complaint goes out when it is registered, not an hour later; the job repeats nothing.
  const toldNew = db.prepare('SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND title LIKE ?').get(SUP2, `%${id4}%`).n;
  check('the other coordinator is told about a new complaint once; the hourly job sends nothing twice', toldNew === 1 && before === after && b.sent === 0, `${a.sent}/${b.sent}/${before}/${after}/${toldNew}`);
}

run().catch((e) => { check('harness execution', false, e.stack || e.message); })
  .finally(async () => {
    if (server) await tb.stopChild(server.child);
    try { db.close(); } catch (_) { }
    const p = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${p} | FAILED: ${results.length - p}`);
    process.exitCode = p === results.length && results.length ? 0 : 1;
  });
