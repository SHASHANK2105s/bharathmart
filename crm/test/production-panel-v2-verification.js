'use strict';

/**
 * Production / Project Team panel completion (owner's brief, 12 Dec 2026, spec 2.12). Isolated DB and server, made-up
 * data, nothing sent outside. Covers what the server decides (brief section 33) and runs scenarios A-F (section 35) through
 * the real API: release, acceptance, job cards (assign / accept / start / pause / resume / progress / shortage / submit /
 * verify / reopen, reasons, no auto-complete, concurrency, leave), work orders (plan, reschedule reason, conflicts), BOM
 * (shortage only, versions, approval, lock after start, no duplicate requests, Production never issues stock), stages
 * (order, parallel, weights, blocking issues), quality (inspectors, separation of duties, rework + reinspection, tests,
 * approval by someone else, retest), machine-level completion and serial numbers, dispatch states (Accounts clearance /
 * hold, dispatch approval, Production never verifies payment), Service handover (no duplicate machines, installation and
 * warranty untouched), reports + export right, notifications (deduplicated), Super Admin rules (reason + audit), no prices,
 * and persistence after a server restart. Statuses are never edited directly: every step goes through the API.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'production-panel-v2', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail !== '' ? ` - ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 400)}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };
async function call(method, route, uid, body, headers) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'content-type': 'application/json', ...(headers || {}) }, body: body ? JSON.stringify(body) : undefined });
  const ct = res.headers.get('content-type') || '';
  if (/csv/.test(ct)) { const t = await res.text(); return { status: res.status, ct, text: t }; }
  let j = null; try { j = await res.json(); } catch (_) { j = null; }
  return { status: res.status, body: j || {} };
}
const DAY = 864e5;
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const R = (why) => ({ 'X-Change-Source': 'control-centre', 'X-Change-Reason': encodeURIComponent(why) });
const B = '/production-panel/v2';
const J = '/production-panel/jobs';
const APPROVALS = ['technical_questionnaire', 'machine_approval', 'layout_approval', 'utility_confirmation', 'drawing_approval', 'customer_signoff'];

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now();
  const U = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at) VALUES (?,?,'x','staff',?,'all_india',NULL,NULL,1,0,?)");
  const PROD = users.production; const SA = users.admin; const ACC = users.accounts; const SE = users.seKA; const SVCENG = users.serviceKA;
  const PROD2 = U.run('Quality Lead Prd', 'q@prd.test', 'production', now).lastInsertRowid;
  const PROD3 = U.run('Fitter Prd', 'fitter@prd.test', 'production', now).lastInsertRowid;
  const PROD4 = U.run('Welder Prd', 'welder@prd.test', 'production', now).lastInsertRowid;
  const PUR = U.run('Stores Officer Prd', 'st@prd.test', 'purchase_stores', now).lastInsertRowid;
  const PUR2 = U.run('Purchase Head Prd', 'ph@prd.test', 'purchase_stores', now).lastInsertRowid;
  const IS = U.run('Inside Sales Prd', 'is@prd.test', 'inside_sales', now).lastInsertRowid;
  const SVM = U.run('Service Manager Prd', 'svm@prd.test', 'service_manager', now).lastInsertRowid;
  db.prepare('UPDATE users SET action_permissions = ? WHERE id IN (?, ?)').run(JSON.stringify({ production_qc: ['V', 'E'] }), PROD3, PROD4); // workers: no approve, no export
  db.prepare('UPDATE users SET action_permissions = ? WHERE id = ?').run(JSON.stringify({ production_qc: ['V', 'E', 'A', 'X'] }), PROD2); // quality lead: approve + export
  tb.checkInToday(db, [SE, IS]);
  require('../services/machine-type').ensureColumn();
  require('../services/inventory').ensureSchema();
  require('../services/production-advance-gate').ensureColumn(); require('../services/order-release').ensureColumns();
  db.exec(`CREATE TABLE IF NOT EXISTS employee_leaves (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, leave_type TEXT NOT NULL DEFAULT 'Casual', start_date TEXT NOT NULL, end_date TEXT NOT NULL,
      days_count REAL NOT NULL DEFAULT 1, reason TEXT, status TEXT NOT NULL DEFAULT 'pending', applied_at INTEGER NOT NULL, decided_by INTEGER, decided_at INTEGER, decision_notes TEXT)`);
  db.prepare("INSERT INTO employee_leaves (user_id, start_date, end_date, status, applied_at) VALUES (?,?,?,'approved',?)").run(PROD4, iso(now + 3 * DAY), iso(now + 5 * DAY), now);
  const lead = db.prepare("INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,machine_type,created_at) VALUES (?,?,?,?,'Karnataka','Mysuru','Karnataka','Website','Pouch machine','won',?,?,?)");
  const order = db.prepare("INSERT INTO orders (id, lead_id, item, amount, order_date, confirmation_status, stage, production_status, dispatch_status, quantity, order_items_json, advance_gate, finance_gate) VALUES (?,?,?,?,?,?,'Order Received','pending','pending',?,?,0,0)");
  const mk = (id, company, qty, status = 'confirmed', type = 'VFFS') => {
    lead.run(`ENQ-${id}`, 'Buyer', company, `98200${String(Math.floor(Math.random() * 1e5)).padStart(5, '0')}`, SE, type, now);
    order.run(`ORD-${id}`, `ENQ-${id}`, 'VFFS machine', '1234567', now, status, qty, JSON.stringify([{ item_name: 'VFFS 250', product_code: 'VF-250', product_category: type, quantity: qty, unit_price: 617283.5 }]));
    return `ORD-${id}`;
  };
  const A = mk('PA', 'Alpha Foods Test', 1); const Bm = mk('PB', 'Beta Snacks Test', 2); const C = mk('PC', 'Gamma Spices Test', 1); const X = mk('PX', 'Cancelled Test', 1, 'cancelled');
  const inv = require('../services/inventory');
  db.prepare("INSERT INTO spare_parts (id, name, sku, unit, stock_qty, reorder_level, unit_price, supplier_cost, category, item_kind, location, created_at) VALUES ('SP-PF','SS304 sheet 2 mm','RM-SS304','Sheets',0,5,0,2800,'Raw material','material','Main store',?)").run(now);
  db.transaction(() => { inv.postMovement({ id: SA }, 'SP-PF', 12, 'opening'); })();
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });

  /* ---------------- access, no prices ---------------- */
  const dash = await call('GET', `${B}/dashboard`, PROD);
  check('01 Production opens its dashboard with the 10 metric cards', dash.status === 200 && Object.keys(dash.body.cards).length === 10, dash.body.cards);
  const denied = await Promise.all([IS, SE, ACC, SVCENG, PUR].map((u) => call('GET', `${B}/dashboard`, u)));
  check('02 Inside Sales, Sales Engineer, Accounts, Service Engineer and Stores are refused the Production panel API (403)', denied.every((r) => r.status === 403), denied.map((r) => r.status).join('/'));
  check('03 the Super Admin can open the Production panel', (await call('GET', `${B}/dashboard`, SA)).status === 200);
  const leakTexts = await Promise.all([`${B}/dashboard`, `${B}/orders`, `${B}/orders/${A}`, `${B}/dispatch`, `${B}/reports?kind=orders`].map((p) => call('GET', p, PROD).then((r) => JSON.stringify(r.body))));
  check('04 no sales price, order value or payment detail in any Production answer', leakTexts.every((t) => !/1234567|617283|unit_price|"amount"|balance_due|payment_terms/.test(t)));
  // 19 Dec 2026 (panel audit): the general order list and order page (/api/orders) sent Production the full order row.
  const gen = await Promise.all(['/orders', `/orders/${A}`].map((p) => call('GET', p, PROD)));
  const genText = gen.map((r) => JSON.stringify(r.body));
  check('04b the general order list and order page give Production the order without its price, value or payment detail',
    gen.every((r) => r.status === 200) && (Array.isArray(gen[0].body) ? gen[0].body : []).some((o) => o.id === A) && gen[1].body.id === A
      && genText.every((t) => !/1234567|617283|unit_price|"amount"|"payment_status"|"payment"|balance|payment_terms/.test(t)),
    gen.map((r, i) => `${r.status} ${genText[i].slice(0, 160)}`));
  const accOrder = await call('GET', `/orders/${A}`, SA);
  check('04c the Super Admin still sees the order value on the same order page', accOrder.status === 200 && String(accOrder.body.amount) === '1234567', accOrder.body.amount);
  const ol = await call('GET', `${B}/orders?tab=waiting`, PROD);
  check('05 orders not yet released are listed as "Waiting for release" and the cancelled order is not listed', ol.body.rows.some((r) => r.id === A) && !ol.body.rows.some((r) => r.id === X), ol.body.rows.map((r) => r.id));
  check('06 dashboard explains that overlapping indicators differ from the one-status-per-order mix', /overlap/i.test(dash.body.notes.overlap) && Object.keys(dash.body.status_mix).length === 5);

  /* ---------------- release (production release separate from dispatch) ---------------- */
  const early = await call('PATCH', `${J}/${A}/stages/tech_verification`, PROD, { status: 'in_progress' });
  const accEarly = await call('POST', `${B}/orders/${A}/accept`, PROD, {});
  check('07 nothing can be worked on before the release (accept and stage updates refused)', accEarly.status === 409 && accEarly.body.error && early.status === 409, `${accEarly.status}/${early.status}`);
  const relPending = await call('PATCH', `/orders/${A}`, PROD, { stage: 'Production & Dispatch' });
  check('08 release is refused while technical approvals are pending', relPending.status === 409, relPending.status);
  const release = async (id) => {
    for (const it of APPROVALS) { const r = await call('PATCH', `/orders/${id}/approvals/${it}`, PROD, { status: 'approved', notes: `${it} checked` }); if (r.status !== 200) console.log('approval', id, it, r.status, r.body.error); }
    const fz = await call('PATCH', `/orders/${id}/approvals/engineering_freeze`, PROD, { status: 'approved' }); if (fz.status !== 200) console.log('freeze', id, fz.status, fz.body.error, fz.body.pending_approvals);
    return call('PATCH', `/orders/${id}`, PROD, { stage: 'Production & Dispatch' });
  };
  const relW = await call('PATCH', `/orders/${A}`, PROD3, { stage: 'Production & Dispatch' });
  const relA = await release(A);
  check('09 the authorised user releases the order to production through the real release', relA.status === 200 && relA.body.stage === 'Production & Dispatch', `${relA.status} ${relA.body.error || ''}`);
  check('10 a worker without the release right cannot release (refused)', relW.status === 403 || relW.status === 409, relW.status);
  const relX = await call('PATCH', `/orders/${X}`, PROD, { stage: 'Production & Dispatch' });
  check('11 a cancelled order cannot be released', relX.status >= 400, relX.status);
  const relB = await release(Bm); const relC = await release(C);
  check('12 the other test orders are released the same way', relB.status === 200 && relC.status === 200, `${relB.status}/${relC.status}`);

  /* ---------------- acceptance, location, units ---------------- */
  await call('PUT', `${B}/settings`, SA, { masters: { locations: ['Plant 1', 'Plant 2'], categories: ['VFFS'], operations: ['Welding', 'Assembly', 'Wiring'] } }, R('Test masters for the production panel'));
  const acc = await call('POST', `${B}/orders/${A}/accept`, PROD, { note: 'Taken up' });
  const acc2 = await call('POST', `${B}/orders/${A}/accept`, PROD2, {});
  check('13 the project manager accepts production responsibility once (second accept 409)', acc.status === 200 && acc.body.plan_v2.accepted_by && acc2.status === 409, `${acc.status}/${acc2.status}`);
  const loc = await call('PATCH', `${B}/orders/${A}/location`, PROD, { location: 'Plant 1' }); const locBad = await call('PATCH', `${B}/orders/${A}/location`, PROD, { location: 'Mars' });
  check('14 production location comes from the Super Admin list', loc.status === 200 && loc.body.plan_v2.location === 'Plant 1' && locBad.status === 400, `${loc.status}/${locBad.status}`);
  await call('POST', `${B}/orders/${Bm}/accept`, PROD, {}); await call('POST', `${B}/orders/${C}/accept`, PROD, {});
  const dB = await call('GET', `${B}/orders/${Bm}`, PROD);
  check('15 a two-machine order has two machine-level jobs (units)', dB.body.units.length === 2 && dB.body.units.every((u) => u.status === 'in_production'), dB.body.units.length);
  const s1 = await call('POST', `${B}/orders/${Bm}/units/1/serial`, PROD, { serial_number: 'TPX-PRD-0001' });
  const sDup = await call('POST', `${B}/orders/${A}/units/1/serial`, PROD, { serial_number: 'tpx-prd-0001' });
  const sChg = await call('POST', `${B}/orders/${Bm}/units/1/serial`, PROD, { serial_number: 'TPX-PRD-0009' });
  check('16 a serial number is unique across orders (duplicate refused) and changing one needs a reason', s1.status === 200 && sDup.status === 409 && sChg.status === 400, `${s1.status}/${sDup.status}/${sChg.status}`);
  const ucEarly = await call('POST', `${B}/orders/${Bm}/units/1/complete`, PROD, {});
  check('17 a machine cannot be completed before its inspection and test', ucEarly.status === 409 && /inspection/i.test(ucEarly.body.error), ucEarly.body.error);

  /* ---------------- job cards ---------------- */
  const jc = await call('POST', `${B}/orders/${A}/cards`, PROD, { title: 'Frame welding', operation: 'Welding', stage: 'fabrication', assignee_id: PROD3, planned_start: iso(now), planned_end: iso(now + DAY), est_hours: 6 });
  const JC = jc.body.card && jc.body.card.id;
  check('18 a job card is created and assigned (status Assigned, JC number)', jc.status === 200 && jc.body.card.status === 'assigned' && /^JC-/.test(jc.body.card.no), jc.body.card || jc.body);
  const leave = await call('POST', `${B}/orders/${A}/cards`, PROD, { title: 'Grinding', assignee_id: PROD4, planned_start: iso(now + 3 * DAY), planned_end: iso(now + 4 * DAY) });
  check('19 an employee on approved leave cannot be booked for those dates (central HR leave, not today-only attendance)', leave.status === 409 && leave.body.error && /leave/i.test(leave.body.error), `${leave.status} ${leave.body.error}`);
  const accOther = await call('POST', `${B}/cards/${JC}/action`, PROD4, { action: 'accept' });
  check('20 someone else cannot accept another person\'s job card', accOther.status === 409 || accOther.status === 403, accOther.status);
  const a1 = await call('POST', `${B}/cards/${JC}/action`, PROD3, { action: 'accept' });
  const a2 = await call('POST', `${B}/cards/${JC}/action`, PROD3, { action: 'start' });
  check('21 the assignee accepts and starts the job card; the stage moves to in progress', a1.status === 200 && a2.status === 200 && a2.body.card.status === 'in_progress' && a2.body.card.running, `${a1.status}/${a2.status}`);
  const p100 = await call('POST', `${B}/cards/${JC}/action`, PROD3, { action: 'progress', progress: 100 });
  const p60 = await call('POST', `${B}/cards/${JC}/action`, PROD3, { action: 'progress', progress: 60 });
  check('22 progress is recorded (60%); 100% is not accepted as progress (must be submitted)', p100.status === 400 && p60.status === 200 && p60.body.card.progress === 60, `${p100.status}/${p60.status}`);
  const pNo = await call('POST', `${B}/cards/${JC}/action`, PROD3, { action: 'pause' });
  const pYes = await call('POST', `${B}/cards/${JC}/action`, PROD3, { action: 'pause', reason: 'Waiting for the crane' });
  check('23 pausing needs a reason; with a reason the card is paused and the clock stops', pNo.status === 400 && pYes.status === 200 && pYes.body.card.status === 'paused' && !pYes.body.card.running, `${pNo.status}/${pYes.status}`);
  const res1 = await call('POST', `${B}/cards/${JC}/action`, PROD3, { action: 'resume' });
  check('24 the assignee resumes the job card', res1.status === 200 && res1.body.card.status === 'in_progress', res1.status);
  const worked = db.prepare('SELECT worked_ms, first_started_at FROM production_tasks WHERE id = ?').get(JC);
  check('25 working time is tracked from start to pause (worked time and first start stored)', worked.first_started_at > 0 && worked.worked_ms >= 0, worked);
  const race = await Promise.all([call('POST', `${B}/cards/${JC}/action`, PROD3, { action: 'submit' }), call('POST', `${B}/cards/${JC}/action`, PROD3, { action: 'submit' })]);
  check('26 two submits at the same moment: one succeeds, the other is refused (no double change)', race.filter((r) => r.status === 200).length === 1 && race.some((r) => r.status === 409), race.map((r) => r.status).join('/'));
  const vSelf = await call('POST', `${B}/cards/${JC}/action`, PROD3, { action: 'verify' });
  check('27 the person who did the work cannot verify their own job card', vSelf.status === 409 || vSelf.status === 403, vSelf.status);
  const vRej = await call('POST', `${B}/cards/${JC}/action`, PROD, { action: 'verify', decision: 'reject' });
  const vRej2 = await call('POST', `${B}/cards/${JC}/action`, PROD, { action: 'verify', decision: 'reject', reason: 'Weld bead uneven on the left frame' });
  check('28 sending a card back for rework needs a reason; it returns to the assignee as Rework', vRej.status === 400 && vRej2.status === 200 && vRej2.body.card.status === 'rework', `${vRej.status}/${vRej2.status}`);
  await call('POST', `${B}/cards/${JC}/action`, PROD3, { action: 'start' }); await call('POST', `${B}/cards/${JC}/action`, PROD3, { action: 'submit' });
  const ver = await call('POST', `${B}/cards/${JC}/action`, PROD, { action: 'verify' });
  check('29 a supervisor verifies the job card: Completed, 100%, verifier recorded', ver.status === 200 && ver.body.card.status === 'completed' && ver.body.card.progress === 100 && ver.body.card.verified_by, ver.body.card || ver.body);
  const reo = await call('POST', `${B}/cards/${JC}/action`, PROD, { action: 'reopen' });
  check('30 reopening completed work needs a reason', reo.status === 400, reo.status);
  const jcLate = await call('POST', `${B}/orders/${A}/cards`, PROD, { title: 'Touch-up paint', assignee_id: PROD3, planned_start: iso(now - 3 * DAY), planned_end: iso(now - 2 * DAY) });
  await call('POST', `${B}/cards/${jcLate.body.card.id}/action`, PROD3, { action: 'accept' });
  const lateRow = (await call('GET', `${B}/cards?tab=delayed`, PROD)).body.rows.find((c) => c.id === jcLate.body.card.id);
  check('31 a job card past its due date is shown as delayed and is NOT completed automatically', lateRow && lateRow.overdue && lateRow.status === 'accepted', lateRow);
  const cxl = await call('POST', `${B}/cards/${jcLate.body.card.id}/action`, PROD, { action: 'cancel', reason: 'Painting moved to the vendor' });
  check('32 cancelling a job card needs a reason and is recorded', cxl.status === 200 && cxl.body.card.status === 'cancelled' && cxl.body.history.some((h) => h.action === 'production_job_card_cancel'), cxl.status);

  /* ---------------- work orders, workload, conflicts ---------------- */
  const wo = await call('PATCH', `${B}/orders/${A}/work-orders/assembly`, PROD, { assignee_id: PROD3, planned_start: iso(now + DAY), planned_end: iso(now + 2 * DAY), est_hours: 16 });
  const woList = await call('GET', `${B}/work-orders?order=${A}`, PROD);
  const asm = woList.body.rows.find((w) => w.stage === 'assembly');
  check('33 a stage is planned as a work order (WO number, supervisor, planned dates, estimate)', wo.status === 200 && asm && /^WO-/.test(asm.id) && asm.est_hours === 16 && asm.supervisor, asm);
  const reNo = await call('PATCH', `${B}/orders/${A}/work-orders/assembly`, PROD, { planned_end: iso(now + 4 * DAY) });
  const reYes = await call('PATCH', `${B}/orders/${A}/work-orders/assembly`, PROD, { planned_end: iso(now + 4 * DAY), reason: 'Frame came back for rework' });
  const asm2 = (await call('GET', `${B}/work-orders?order=${A}`, PROD)).body.rows.find((w) => w.stage === 'assembly');
  check('34 rescheduling needs a reason and is counted / audited', reNo.status === 400 && reYes.status === 200 && asm2.reschedules === 1, `${reNo.status}/${reYes.status}/${asm2 && asm2.reschedules}`);
  await call('POST', `${B}/orders/${C}/cards`, PROD, { title: 'Panel wiring', assignee_id: PROD3, planned_start: iso(now), planned_end: iso(now + 2 * DAY) });
  await call('POST', `${B}/orders/${Bm}/cards`, PROD, { title: 'Hopper fitting', unit_no: 1, assignee_id: PROD3, planned_start: iso(now + DAY), planned_end: iso(now + 3 * DAY) });
  const wl = (await call('GET', `${B}/work-orders`, PROD)).body.workload;
  check('35 overlapping job cards for one employee are shown as conflicts', wl.conflicts.some((c) => c.employee === 'Fitter Prd'), wl.conflicts);
  check('36 approved leave in the next days is shown on the planning screen', wl.on_leave.some((l) => l.name === 'Welder Prd'), wl.on_leave);

  /* ---------------- BOM, shortage, material requests (Scenario C) ---------------- */
  const m1 = await call('POST', `${J}/${C}/materials`, PROD, { description: 'SS304 sheet 2 mm', part_id: 'SP-PF', qty: 20, unit: 'Sheets', item_code: 'RM-SS304' });
  const dC = await call('GET', `${B}/orders/${C}`, PROD); const line = dC.body.bom.lines[0];
  check('37 [C] BOM shows required 20, available 12, shortage 8 (shortage only)', m1.status === 200 && line.required === 20 && line.available === 12 && line.shortage === 8, line);
  await call('PUT', `${B}/settings`, SA, { rules: { bom_approval_required: true } }, R('BOM must be approved before requests'));
  const mrBlocked = await call('POST', `${B}/orders/${C}/bom/request`, PROD, { client_key: 'c-1' });
  check('38 with the Super Admin rule on, material requests from an unapproved BOM are refused', mrBlocked.status === 409 && mrBlocked.body.error && /approved BOM/i.test(mrBlocked.body.error), mrBlocked.body.error);
  const sub = await call('POST', `${B}/orders/${C}/bom/submit`, PROD, { note: 'First issue' });
  const selfAp = await call('POST', `${B}/orders/${C}/bom/decision`, PROD, { decision: 'approve' });
  const ap = await call('POST', `${B}/orders/${C}/bom/decision`, PROD2, { decision: 'approve', note: 'Checked' });
  check('39 a BOM version is submitted; the submitter cannot approve it; another approver does (version 1)', sub.status === 200 && selfAp.status === 403 && ap.status === 200 && ap.body.bom.status === 'approved' && ap.body.bom.version === 1, `${sub.status}/${selfAp.status}/${ap.status}`);
  const mr = await call('POST', `${B}/orders/${C}/bom/request`, PROD, { client_key: 'c-2', priority: 'high' });
  const MR = mr.body.id || (mr.body.mr && mr.body.mr.id);
  const mrAgain = await call('POST', `${B}/orders/${C}/bom/request`, PROD, { client_key: 'c-3' });
  check('40 [C] the BOM line becomes one Material Request; asking again is refused (no duplicate MR)', !!MR && mrAgain.status === 409, `${mr.status} ${MR}/${mrAgain.status}`);
  const purSees = await call('GET', `/material-requests/${MR}`, PUR);
  check('41 Stores sees the same Material Request record (shared with the Purchase / Stores panel)', purSees.status === 200 && purSees.body.id === MR && purSees.body.order_id === C, purSees.status);
  const prodIssue = await call('POST', `/material-requests/${MR}/issue`, PROD, { line_id: purSees.body.lines[0].id, qty: 5, received_by: 'Me', client_key: 'x' });
  check('42 Production cannot issue stock (Stores only)', prodIssue.status === 403 || prodIssue.status === 409, prodIssue.status);
  const lockQ = await call('PATCH', `${J}/${C}/materials/${line.id}`, PROD, { qty: 25 });
  check('43 the approved BOM is locked: changing a quantity needs an approved technical change request', lockQ.status === 409 && /approved/i.test(lockQ.body.error || ''), `${lockQ.status} ${lockQ.body.error}`);
  await call('PUT', `${B}/settings`, SA, { rules: { bom_approval_required: false } }, R('BOM approval back to off for the rest'));
  const ML = purSees.body.lines[0].id;
  await call('POST', `/material-requests/${MR}/review`, PUR);
  const dec = await call('POST', `/material-requests/${MR}/lines/${ML}/decision`, PUR2, { decision: 'approve', qty: 12, note: '12 from stock' });
  const toPur = await call('POST', `/material-requests/${MR}/lines/${ML}/decision`, PUR2, { decision: 'purchase', qty: 8, note: 'Shortage of 8 to Purchase' });
  const iss = await call('POST', `/material-requests/${MR}/issue`, PUR, { line_id: ML, qty: 12, received_by: 'Fitter Prd', client_key: 'c-iss-1' });
  if (dec.status !== 200 || iss.status !== 200) console.log('mr issue', dec.status, dec.body.error, iss.status, iss.body.error);
  const dC2 = await call('GET', `${B}/orders/${C}`, PROD); const line2 = dC2.body.bom.lines[0];
  check('44 [C] Stores approves 12 from stock and sends only the shortage of 8 to Purchase, issues 12; the BOM shows 12 issued, 8 outstanding', dec.status === 200 && toPur.status === 200 && iss.status === 200 && line2.issued === 12 && line2.outstanding === 8, line2);
  const cc = await call('POST', `${B}/orders/${C}/cards`, PROD, { title: 'Base frame', assignee_id: PROD3, stage: 'fabrication' });
  await call('POST', `${B}/cards/${cc.body.card.id}/action`, PROD3, { action: 'start' });
  const sh = await call('POST', `${B}/cards/${cc.body.card.id}/action`, PROD3, { action: 'shortage', reason: '8 more sheets needed for the base' });
  check('45 [C] a material shortage on a job card puts it in Waiting for materials and raises a shortage issue', sh.status === 200 && sh.body.card.status === 'waiting_materials' && sh.body.card.issue_id, sh.body.card);
  const purNote = db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND title LIKE 'Production issue raised%'").get(PUR).n;
  check('46 [C] Stores is told about the shortage (in-CRM notice)', purNote >= 1, purNote);

  /* ---------------- stages, parallel, weights, blocking issues (Scenario E) ---------------- */
  const stDone = await call('PATCH', `${J}/${A}/stages/qc`, PROD, { status: 'done' });
  check('47 a stage cannot be finished while earlier stages are open', stDone.status === 409, stDone.status);
  const p0 = (await call('GET', `${B}/orders/${A}`, PROD)).body.progress_pct;
  await call('PATCH', `${J}/${A}/stages/tech_verification`, PROD, { status: 'in_progress' });
  await call('PATCH', `${J}/${A}/stages/tech_verification`, PROD, { status: 'done' });
  const p1 = (await call('GET', `${B}/orders/${A}`, PROD)).body.progress_pct;
  check('48 weighted progress rises when a stage is done', p1 > p0, `${p0} -> ${p1}`);
  for (const k of ['material_check', 'material', 'fabrication', 'machining']) { await call('PATCH', `${J}/${A}/stages/${k}`, PROD, { status: 'not_required', notes: 'Not needed for this order', reason: 'Not needed for this order' }); }
  await call('PUT', `${B}/settings`, SA, { stages: [{ key: 'electrical', parallel: true, weight: 1 }] }, R('Electrical runs alongside assembly'));
  await call('PATCH', `${J}/${A}/stages/assembly`, PROD, { status: 'in_progress' });
  const par = await call('PATCH', `${J}/${A}/stages/electrical`, PROD, { status: 'in_progress' });
  check('49 a stage marked parallel by the Super Admin runs alongside the stage before it', par.status === 200, `${par.status} ${par.body.error || ''}`);
  const issE = await call('POST', `${B}/orders/${A}/issues`, PROD, { category: 'drawing_mismatch', description: 'Panel cut-out does not match drawing rev B', stage: 'electrical', blocking: true, priority: 'high', owner_id: PROD2, due_at: iso(now - DAY) });
  const stBlocked = await call('PATCH', `${J}/${A}/stages/electrical`, PROD, { status: 'done' });
  check('50 [E] a blocking issue stops its stage (409 BLOCKING_ISSUE)', issE.status === 200 && stBlocked.status === 409 && stBlocked.body.code === 'BLOCKING_ISSUE', `${stBlocked.status} ${stBlocked.body.code}`);
  const ce = await call('POST', `${B}/orders/${A}/cards`, PROD, { title: 'Wire main panel', stage: 'electrical', assignee_id: PROD3 });
  const ceStart = await call('POST', `${B}/cards/${ce.body.card.id}/action`, PROD3, { action: 'start' });
  check('51 [E] job cards of the blocked stage cannot start', ceStart.status === 409, ceStart.status);
  const clrW = await call('POST', `${B}/issues/${issE.body.id}`, PROD3, { action: 'clear', reason: 'Proceed with old cut-out' });
  const clrNo = await call('POST', `${B}/issues/${issE.body.id}`, PROD2, { action: 'clear' });
  check('52 [E] clearing a block without resolving needs the approve right and a reason', clrW.status === 403 && clrNo.status === 400, `${clrW.status}/${clrNo.status}`);
  const resl = await call('POST', `${B}/issues/${issE.body.id}`, PROD2, { action: 'resolve', resolution: 'Cut-out corrected to rev B' });
  const stOk = await call('PATCH', `${J}/${A}/stages/electrical`, PROD, { status: 'done' });
  check('53 [E] after the responsible person resolves it, the stage can finish', resl.status === 200 && stOk.status === 200, `${resl.status}/${stOk.status} ${stOk.body.error || ''}`);
  await call('POST', `${B}/cards/${ce.body.card.id}/action`, PROD, { action: 'cancel', reason: 'Done under the stage itself' });
  await call('PATCH', `${J}/${A}/stages/assembly`, PROD, { status: 'done' });

  /* ---------------- quality + testing (Scenario D) ---------------- */
  await call('PUT', `${B}/settings`, SA, { quality: { inspection_templates: { VFFS: [{ item: 'Frame squareness', standard: 'as per drawing' }, { item: 'Sealing jaw alignment', standard: 'as per drawing' }] } }, people: { inspectors: [PROD2, PROD] } }, R('VFFS checklist and inspectors'));
  await call('PATCH', `${J}/${A}/stages/qc`, PROD, { status: 'in_progress' });
  const notInsp = await call('POST', `${B}/orders/${A}/inspections`, PROD4, { checklist: [{ item: 'Frame', result: 'pass' }] });
  check('54 only the inspectors named by the Super Admin record inspections', notInsp.status === 403 && notInsp.body.error && /inspector/i.test(notInsp.body.error), notInsp.status);
  const sod = await call('POST', `${B}/orders/${A}/inspections`, PROD3, { checklist: [{ item: 'Frame', result: 'pass' }] });
  await call('PUT', `${B}/settings`, SA, { people: { inspectors: [] } }, R('Any production user may inspect'));
  const sod2 = await call('POST', `${B}/orders/${A}/inspections`, PROD3, { checklist: [{ item: 'Frame', result: 'pass' }] });
  check('55 separation of duties: the fitter who built the machine cannot inspect it', sod2.status === 403 && sod2.body.error && /another person/i.test(sod2.body.error), `${sod.status}/${sod2.status}`);
  const tmpl = (await call('GET', `${B}/orders/${A}`, PROD2)).body.options_v2.inspection_template;
  check('56 the inspection checklist template for the machine category is offered (no values filled in)', tmpl.length === 2 && tmpl.every((t) => !('result' in t)), tmpl);
  const fNo = await call('POST', `${B}/orders/${A}/inspections`, PROD2, { insp_type: 'final', checklist: [{ item: 'Frame squareness', result: 'pass' }, { item: 'Sealing jaw alignment', result: 'fail' }] });
  check('57 [D] a failed inspection needs the defects and the corrective action', fNo.status === 400, fNo.status);
  const fail1 = await call('POST', `${B}/orders/${A}/inspections`, PROD2, { insp_type: 'final', checklist: [{ item: 'Frame squareness', result: 'pass' }, { item: 'Sealing jaw alignment', result: 'fail' }], defects: 'Jaw misaligned by 2 mm', corrective_action: 'Re-shim the jaw bracket', corrective_owner_id: PROD3 });
  const qcDone1 = await call('PATCH', `${J}/${A}/stages/qc`, PROD, { status: 'done' });
  check('58 [D] the quality stage cannot finish after a failed inspection', fail1.status === 200 && qcDone1.status === 409, `${fail1.status}/${qcDone1.status}`);
  const re = await call('POST', `${B}/orders/${A}/inspections`, PROD2, { insp_type: 'final', reinspection_of: fail1.body.inspection_id, checklist: [{ item: 'Frame squareness', result: 'pass' }, { item: 'Sealing jaw alignment', result: 'pass' }] });
  const ins = (await call('GET', `${B}/orders/${A}`, PROD)).body.inspections;
  check('59 [D] the reinspection passes and the failed record is kept (superseded, not overwritten)', re.status === 200 && ins.length === 2 && ins.some((i) => i.result === 'fail' && i.superseded_by === re.body.inspection_id), ins.map((i) => `${i.result}:${i.superseded_by}`));
  const qcDone = await call('PATCH', `${J}/${A}/stages/qc`, PROD, { status: 'done' });
  check('60 [D] after the passed reinspection the quality stage finishes', qcDone.status === 200, `${qcDone.status} ${qcDone.body.error || ''}`);
  await call('PATCH', `${J}/${A}/stages/testing`, PROD, { status: 'in_progress' });
  const tNo = await call('POST', `${B}/orders/${A}/tests`, PROD2, { test_type: 'functional', parameters: [{ name: 'Speed', unit: 'packs/min', expected: '40-45', result: 'pass' }] });
  check('61 a machine test needs the actual measured value (no invented values)', tNo.status === 400, tNo.status);
  const t1 = await call('POST', `${B}/orders/${A}/tests`, PROD2, { test_type: 'functional', procedure: 'Run 30 min with film', parameters: [{ name: 'Speed', unit: 'packs/min', expected: '40-45', actual: '36', result: 'fail' }], remarks: 'Speed below range' });
  const t2 = await call('POST', `${B}/orders/${A}/tests`, PROD2, { test_type: 'functional', procedure: 'Run 30 min after tuning', parameters: [{ name: 'Speed', unit: 'packs/min', expected: '40-45', actual: '42', result: 'pass' }] });
  const tests = (await call('GET', `${B}/orders/${A}`, PROD)).body.tests;
  check('62 a failed test is retested as a new record; both results are kept', t1.status === 200 && t2.status === 200 && tests.length === 2, tests.length);
  const tSelf = await call('POST', `${J}/${A}/tests/${t2.body.test_id}/decision`, PROD2, { decision: 'approve' });
  const tOk = await call('POST', `${J}/${A}/tests/${t2.body.test_id}/decision`, PROD, { decision: 'approve', note: 'Witnessed' });
  check('63 the tester cannot approve their own test; another approver does', tSelf.status === 403 && tOk.status === 200, `${tSelf.status}/${tOk.status}`);
  await call('PATCH', `${J}/${A}/stages/testing`, PROD, { status: 'done' });

  /* ---------------- completion (Scenario A) ---------------- */
  const subC = await call('POST', `${J}/${A}/completion`, PROD, { note: 'All done' });
  const selfC = await call('POST', `${J}/${A}/completion/decision`, PROD, { decision: 'approve' });
  const okC = await call('POST', `${J}/${A}/completion/decision`, PROD2, { decision: 'approve' });
  check('64 [A] completion is submitted and approved by someone else (not the submitter)', subC.status === 200 && selfC.status === 403 && okC.status === 200, `${subC.status} ${subC.body.error || ''}/${selfC.status}/${okC.status} ${okC.body.error || ''}`);
  const uA = (await call('GET', `${B}/orders/${A}`, PROD)).body.units[0];
  check('65 [A] the single machine of the order is completed with the order', uA.status === 'completed', uA.status);

  /* ---------------- multi-machine (Scenario B) ---------------- */
  const subB = await call('POST', `${J}/${Bm}/completion`, PROD, {});
  check('66 [B] a two-machine order cannot be completed until every machine is completed (machine-level)', subB.status === 409, `${subB.status} ${subB.body.error || ''}`);

  /* ---------------- dispatch states (Scenario F) ---------------- */
  const disp0 = await call('PATCH', `/orders/${A}/dispatch`, SA, { dispatch_reference: 'LR-1' });
  check('67 [F] dispatch is refused while the order is not ready (not packed / stage not ready)', disp0.status === 409, `${disp0.status} ${disp0.body.code || ''}`);
  const fd = new FormData(); fd.append('doc_type', 'test_report'); fd.append('title', 'FAT report (test file)'); fd.append('file', new Blob(['%PDF-1.4 test report'], { type: 'application/pdf' }), 'fat-report.pdf');
  const up = await fetch(`${server.baseUrl}/api${J}/${A}/documents`, { method: 'POST', headers: { Cookie: `tp_token=${tokenFor(PROD)}` }, body: fd });
  if (up.status !== 200) console.log('doc upload', up.status, await up.text());
  const pk = await call('POST', `${B}/orders/${A}/packed`, PROD, { note: '2 crates' });
  await call('PATCH', `${J}/${A}/stages/final_approval`, PROD, { status: 'in_progress' }); await call('PATCH', `${J}/${A}/stages/final_approval`, PROD, { status: 'done' });
  await call('PATCH', `${J}/${A}/stages/completed`, PROD, { status: 'in_progress' }); await call('PATCH', `${J}/${A}/stages/completed`, PROD, { status: 'done' });
  await call('PATCH', `${J}/${A}/stages/dispatch_ready`, PROD, { status: 'in_progress' }); const dr = await call('PATCH', `${J}/${A}/stages/dispatch_ready`, PROD, { status: 'done' });
  await call('PUT', `${B}/settings`, SA, { dispatch: { require_dispatch_clearance: true, require_dispatch_approval: true } }, R('Dispatch needs Accounts and approval'));
  const ds1 = (await call('GET', `${B}/orders/${A}`, PROD)).body.dispatch_state;
  check('68 [F] once technically ready, the order waits for Accounts: state Awaiting commercial clearance', pk.status === 200 && ds1.technically_ready && ds1.state === 'awaiting_clearance', `${pk.status} ${dr.status} ${dr.body.error || ''} ${ds1.state} ${JSON.stringify(ds1.checks.filter((c) => !c.ok))}`);
  // 19 Dec 2026 (owner decision): Accounts is told once when an order is ready for dispatch, with the approved payment terms.
  require('../services/production-v2').runSweep(); require('../services/production-v2').runSweep();
  const accReady = db.prepare("SELECT message FROM notifications WHERE user_id = ? AND title LIKE 'Ready for dispatch - clearance needed%'").all(ACC);
  check('68b [F] Accounts gets one "ready for dispatch" notice naming the approved payment terms (no repeat)', accReady.length === 1 && /payment terms/i.test(accReady[0].message), JSON.stringify(accReady).slice(0, 200));
  const disp1 = await call('PATCH', `/orders/${A}/dispatch`, SA, { dispatch_reference: 'LR-1' });
  check('69 [F] dispatch is blocked until Accounts clears it (DISPATCH_CLEARANCE_PENDING)', disp1.status === 409 && disp1.body.code === 'DISPATCH_CLEARANCE_PENDING', `${disp1.status} ${disp1.body.code}`);
  const prodClr = await call('POST', `/orders/${A}/dispatch-clearance`, PROD, { decision: 'clear' });
  check('70 [F] Production cannot give the financial clearance (Accounts only)', prodClr.status === 403, prodClr.status);
  const holdNo = await call('POST', `/orders/${A}/dispatch-clearance`, ACC, { decision: 'hold' });
  const hold = await call('POST', `/orders/${A}/dispatch-clearance`, ACC, { decision: 'hold', note: 'Balance cheque not yet realised' });
  const ds2 = (await call('GET', `${B}/orders/${A}`, PROD)).body.dispatch_state;
  check('71 [F] Accounts puts a commercial hold (reason required); the state shows Commercial hold', holdNo.status === 400 && hold.status === 200 && ds2.state === 'commercial_hold', `${holdNo.status}/${hold.status}/${ds2.state}`);
  const clr = await call('POST', `/orders/${A}/dispatch-clearance`, ACC, { decision: 'clear', note: 'Cheque realised' });
  const disp2 = await call('PATCH', `/orders/${A}/dispatch`, SA, { dispatch_reference: 'LR-1' });
  check('72 [F] after clearance the dispatch approval is still needed (DISPATCH_APPROVAL_PENDING)', clr.status === 200 && disp2.status === 409 && disp2.body.code === 'DISPATCH_APPROVAL_PENDING', `${clr.status}/${disp2.status} ${disp2.body.code}`);
  const drel = await call('POST', `${B}/orders/${A}/dispatch-release`, SA, { note: 'OK to ship' });
  const ds3 = (await call('GET', `${B}/orders/${A}`, PROD)).body.dispatch_state;
  check('73 [F] the dispatch approver approves; state Ready for dispatch', drel.status === 200 && ds3.state === 'ready', `${drel.status} ${drel.body.error || ''} ${ds3.state}`);
  const hEarly = await call('POST', `${B}/orders/${A}/handover`, PROD, {});
  check('74 handover to Service is refused before dispatch', hEarly.status === 409 && hEarly.body.error && /dispatch/i.test(hEarly.body.error), hEarly.status);
  const disp3 = await call('PATCH', `/orders/${A}/dispatch`, SA, { dispatch_reference: 'LR-1', dispatch_carrier: 'Test Transport' });
  const ds4 = (await call('GET', `${B}/orders/${A}`, PROD)).body.dispatch_state;
  check('75 [F] the dispatch is recorded by the dispatch team; state Dispatched', disp3.status === 200 && ds4.state === 'dispatched', `${disp3.status} ${disp3.body.error || ''} ${ds4.state}`);
  const noSerial = await call('POST', `${B}/orders/${A}/handover`, PROD, {});
  await call('POST', `${B}/orders/${A}/units/1/serial`, PROD, { serial_number: 'TPX-PRD-0100', reason: 'Plate fitted at packing' });
  const machinesBefore = db.prepare('SELECT COUNT(*) AS n FROM machines').get().n;
  const ho = await call('POST', `${B}/orders/${A}/handover`, PROD, { installation_note: 'Customer site ready 20 Dec' });
  const ho2 = await call('POST', `${B}/orders/${A}/handover`, PROD, {});
  const machinesAfter = db.prepare('SELECT COUNT(*) AS n FROM machines').get().n;
  check('76 handover needs serial numbers, creates exactly one machine record, and a second handover is refused (no duplicate)', noSerial.status === 409 && ho.status === 200 && ho2.status === 409 && machinesAfter - machinesBefore === 1, `${noSerial.status}/${ho.status}/${ho2.status}/${machinesAfter - machinesBefore}`);
  const oA = db.prepare('SELECT installation_status, installation_completed_at FROM orders WHERE id = ?').get(A);
  const amcA = db.prepare('SELECT COUNT(*) AS n FROM amc WHERE order_id = ?').get(A).n;
  check('77 installation is not completed and no warranty / AMC is started from Production', !oA.installation_completed_at && oA.installation_status !== 'completed' && amcA === 0, oA);
  const svmNote = db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND title LIKE 'Machine handed over to Service%'").get(SVM).n;
  const pack = await call('GET', `${B}/orders/${A}/handover-pack`, SVM);
  check('78 the Service Manager is told and can open the handover pack (machines, serials, records)', svmNote === 1 && pack.status === 200 && pack.body.machines[0].serial_number === 'TPX-PRD-0100', `${svmNote}/${pack.status}`);

  /* ---------------- reports, export, notifications ---------------- */
  const kinds = Object.keys((await call('GET', `${B}/reports`, PROD)).body.kinds);
  const reps = await Promise.all(kinds.map((k) => call('GET', `${B}/reports?kind=${k}`, PROD)));
  check('79 all 16 production reports answer from the records', kinds.length === 16 && reps.every((r) => r.status === 200 && Array.isArray(r.body.rows)), kinds.length);
  const exW = await call('GET', `${B}/reports/export?kind=orders`, PROD3); const exOk = await call('GET', `${B}/reports/export?kind=orders`, PROD2);
  const exAudit = db.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'production_report_exported'").get().n;
  check('80 export needs the Export right, gives a CSV and is logged', exW.status === 403 && exOk.status === 200 && /Order,Customer/.test(exOk.text) && exAudit >= 1, `${exW.status}/${exOk.status}/${exAudit}`);
  const sw1 = require('../services/production-v2'); void sw1;
  const n1 = db.prepare('SELECT COUNT(*) AS n FROM notifications').get().n;
  const sweep = async () => (await fetch(`${server.baseUrl}/api/production-panel/v2/dashboard`, { headers: { Cookie: `tp_token=${tokenFor(PROD)}` } })).status;
  await sweep();
  const notes = await call('GET', `${B}/notifications`, PROD3);
  check('81 the panel lists the person\'s production notices with a link to the record', notes.status === 200 && notes.body.total >= 1 && notes.body.rows.every((r) => r.link), notes.body.total);
  const mr1 = await call('POST', `${B}/notifications/read`, PROD3, { id: notes.body.rows[0].id });
  const after = await call('GET', `${B}/notifications?tab=unread`, PROD3);
  check('82 a notice can be marked read', mr1.status === 200 && after.body.total === notes.body.counts.unread - 1, `${mr1.status} ${notes.body.counts.unread}->${after.body.total}`);
  void n1;

  /* ---------------- Super Admin rules ---------------- */
  const noReason = await call('PUT', `${B}/settings`, SA, { rules: { serial_required_for_completion: true } }, { 'X-Change-Source': 'control-centre', 'X-Change-Reason': '' });
  const notSa = await call('PUT', `${B}/settings`, PROD, { rules: { serial_required_for_completion: true } }, R('Trying as production'));
  const okSa = await call('PUT', `${B}/settings`, SA, { rules: { serial_required_for_completion: true }, design: { designer_ids: [PROD3], approver_ids: [PROD2] } }, R('Serials required; named designers'));
  const au = db.prepare("SELECT details FROM audit_logs WHERE action = 'production_rules_updated' ORDER BY id DESC LIMIT 1").get();
  const det = JSON.parse(au.details);
  check('83 Production rules: Super Admin only, a reason is required, old and new values are audited', noReason.status === 400 && notSa.status === 403 && okSa.status === 200 && det.reason === 'Serials required; named designers' && det.before && det.after, `${noReason.status}/${notSa.status}/${okSa.status}`);
  const ds = require('../services/design-requests');
  check('84 named designers and technical approvers come from the Super Admin list (not the job title)', ds.designers().map((d) => Number(d.id)).join(',') === String(PROD3) && ds.rules().approver_ids.includes(PROD2));
  const subC2 = await call('POST', `${J}/${C}/completion`, PROD, {});
  check('85 with "serial required" on, completion lists the missing serial number', subC2.status === 409 && /serial/i.test(subC2.body.error || ''), subC2.body.error);

  /* ---------------- persistence ---------------- */
  await server.stop();
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
  const back = await call('GET', `${B}/orders/${A}`, PROD);
  check('86 after a server restart the order, its machine, cards and dispatch state are unchanged', back.status === 200 && back.body.units[0].serial_number === 'TPX-PRD-0100' && back.body.dispatch_state.state === 'dispatched' && back.body.job_cards.length >= 3, back.status);
}

run().then(async () => {
  try { if (server) await server.stop(); } catch (_) { /* ignore */ }
  const pass = results.filter(Boolean).length;
  console.log(`\n${pass}/${results.length} checks passed`);
  process.exit(pass === results.length ? 0 : 1);
}).catch(async (e) => { console.error(e); try { if (server) await server.stop(); } catch (_) { /* ignore */ } process.exit(1); });
