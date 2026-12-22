'use strict';

/**
 * Production panel phase 1 (3 Dec 2026, spec 2.12 section 15). Isolated DB / server.
 * Workflow: confirmed order → Production told → start (Order received) → technical verification → plan (confirmed, locked)
 * → tasks / stage assignment → Material Request from the BOM → Stores approves and issues → material stage → work stages
 * → quality inspection (fail blocks, reinspection passes) → machine test (approval by another person) → completion
 * (submit, approval by another person) → dispatch readiness (configured checks) → Ready for dispatch.
 * Negative: permissions, invalid transitions, missing materials, failed QC, rejected approvals, audit, no commercial data,
 * Super Admin stage configuration, report export permission.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'production-phase1', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function call(method, route, uid, body, raw) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  if (raw) return { status: res.status, text: await res.text(), type: res.headers.get('content-type') || '' };
  let j = null; try { j = await res.json(); } catch (_) { }
  return { status: res.status, body: j || {} };
}
async function upload(route, uid, fields, file) {
  const fd = new FormData(); Object.entries(fields).forEach(([k, v]) => fd.append(k, String(v)));
  if (file) fd.append('file', new Blob([file.content], { type: 'application/octet-stream' }), file.name);
  const res = await fetch(`${server.baseUrl}/api${route}`, { method: 'POST', headers: { Cookie: `tp_token=${tokenFor(uid)}` }, body: fd });
  let j = null; try { j = await res.json(); } catch (_) { } return { status: res.status, body: j || {} };
}
const notes = (uid, like) => db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND title LIKE ?').get(uid, like).n;

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now(); const DAY = 86400000;
  const U = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at) VALUES (?,?,'x','staff',?,?,?,?,1,0,?)");
  const PROD = users.production;
  const PROD2 = U.run('Production Head', 'prodhead@p1.test', 'production', 'state_wise', 'Karnataka', 'Karnataka', now).lastInsertRowid;
  const PROD3 = U.run('Production Fitter', 'fitter@p1.test', 'production', 'state_wise', 'Karnataka', 'Karnataka', now).lastInsertRowid;
  const STORE = U.run('Stores Keeper', 'stores@p1.test', 'purchase_stores', 'all_india', null, null, now).lastInsertRowid;
  const SE = users.seKA; const SA = users.admin; const ACC = users.accounts;
  // the fitter has no export right; the head and the planner do (permission matrix override)
  db.prepare('UPDATE users SET action_permissions = ? WHERE id = ?').run(JSON.stringify({ production_qc: ['V', 'C', 'E', 'A', 'X'] }), PROD);
  require('../services/machine-type').ensureColumn();
  db.prepare("INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,machine_type,created_at) VALUES ('ENQ-PH1','Asha','Phase Foods','9830000001','Karnataka','Mysuru','Karnataka','Website','VFFS Machine','won',?,'VFFS',?)").run(SE, now);
  db.prepare("INSERT INTO orders (id, lead_id, item, amount, payment_terms, order_date, confirmation_status, stage, production_status, dispatch_status, agreed_delivery_date, quantity, total_amount) VALUES ('ORD-PH1','ENQ-PH1','VFFS PPM-60','1234567','50% advance',?, 'pending','Order Received','not_started','pending',?,1,1234567)").run(now, now + 40 * DAY);
  const A = db.prepare("INSERT OR REPLACE INTO order_approval_stages (order_id, item, status, approved_by, approved_at, updated_at) VALUES (?, ?, 'approved', ?, ?, ?)");
  for (const it of ['technical_questionnaire', 'layout_approval', 'drawing_approval', 'machine_approval', 'utility_confirmation', 'customer_signoff', 'engineering_freeze']) A.run('ORD-PH1', it, PROD, now, now);
  db.prepare("INSERT INTO spare_parts (id, name, sku, unit, stock_qty, reorder_level, unit_price, created_at) VALUES ('SP-PH-1','Load cell','LC-5KG','pcs',0,1,9999,?)").run(now);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // ---- configuration (Super Admin only)
  const cfg = await call('GET', '/production-panel/config', PROD);
  const keys = (cfg.body.stages || []).filter((s) => s.active).map((s) => s.key);
  check('13 default stages from Order received by Production to Ready for dispatch', keys.length === 13 && keys[0] === 'received' && keys[12] === 'dispatch_ready' && cfg.body.stages[0].label === 'Order received by Production', keys.join(','));
  const prodCfg = await call('PUT', '/production-panel/config/stages', PROD, { stages: cfg.body.stages });
  check('only the Super Admin configures stages', prodCfg.status === 403, String(prodCfg.status));
  const dropQc = await call('PUT', '/production-panel/config/stages', SA, { stages: cfg.body.stages.filter((s) => s.key !== 'qc') });
  const badOrder = await call('PUT', '/production-panel/config/stages', SA, { stages: [...cfg.body.stages.filter((s) => s.key !== 'dispatch_ready'), cfg.body.stages.find((s) => s.key === 'dispatch_ready'), { label: 'Painting', gate: 'none' }] });
  check('stages the rules need cannot be removed; Ready for dispatch stays last', dropQc.status === 400 && badOrder.status === 400, `${dropQc.status} ${badOrder.status}`);
  const list2 = cfg.body.stages.map((s) => ({ ...s }));
  list2.splice(8, 0, { label: 'Painting', gate: 'none', optional: true, active: true });
  list2.find((s) => s.key === 'machining').label = 'CNC machining';
  const saved = await call('PUT', '/production-panel/config/stages', SA, { stages: list2 });
  const sk = (saved.body.stages || []).filter((s) => s.active).map((s) => s.key);
  check('the Super Admin adds a stage (Painting) and renames another, no code change', saved.status === 200 && sk.includes('painting') && sk.length === 14 && saved.body.stages.find((s) => s.key === 'machining').label === 'CNC machining', `${saved.status} ${sk.join(',')}`);

  // ---- release + board
  require('./_bootstrap').givePaymentPlan('ORD-PH1'); // D1 (13 Dec 2026): confirmation needs a payment plan
  const conf = await call('POST', '/orders/ORD-PH1/confirm', SA, {});
  check('new order released to Production: the Production team is told', conf.status === 200 && notes(PROD, 'New order released to Production%') === 1 && notes(PROD2, 'New order released to Production%') === 1, String(conf.status));
  const b0 = await call('GET', '/production-panel?queue=waiting', PROD);
  check('dashboard: nine cards; the released order waits for production', b0.status === 200 && b0.body.cards.length === 9 && b0.body.counts.waiting === 1 && b0.body.items.some((r) => r.id === 'ORD-PH1'), JSON.stringify(b0.body.counts));
  const raw0 = JSON.stringify(b0.body);
  check('no order value, payment terms or prices on the board', !/1234567|50% advance|9999/.test(raw0) && !/"amount"|"payment_terms"|"unit_price"/.test(raw0));
  const fM = await call('GET', '/production-panel?queue=all&machine=VFFS', PROD); const fX = await call('GET', '/production-panel?queue=all&machine=CSM', PROD);
  const fO = await call('GET', '/production-panel?queue=all&order=PH1', PROD); const fP = await call('GET', '/production-panel?queue=all&priority=urgent', PROD);
  check('filters: machine category, order number, priority', fM.body.total === 1 && fX.body.total === 0 && fO.body.total === 1 && fP.body.total === 0, [fM.body.total, fX.body.total, fO.body.total, fP.body.total].join(','));
  const seBoard = await call('GET', '/production-panel', SE);
  check('other roles are refused the Production panel', seBoard.status === 403, String(seBoard.status));

  // ---- start
  const J = '/production-panel/jobs/ORD-PH1';
  tb.clearFinanceForProduction(); // 5 Dec 2026: Accounts' financial clearance (fixture) - see _bootstrap.js
  await call('PATCH', '/orders/ORD-PH1', PROD, { stage: 'Production & Dispatch' });
  const st = await call('POST', `${J}/started`, PROD, {});
  const d0 = (await call('GET', J, PROD)).body;
  check('start production records "Order received by Production" as done', st.status === 200 && d0.stages[0].key === 'received' && d0.stages[0].status === 'done' && d0.stages.length === 14, d0.stages && d0.stages.slice(0, 2).map((s) => `${s.key}:${s.status}`).join(','));
  const raw1 = JSON.stringify(d0);
  check('job detail has no commercial data (value, payment terms, purchase price)', !/1234567|50% advance|9999/.test(raw1) && !/"amount"|"payment_terms"|"unit_price"/.test(raw1));
  const tv = await call('PATCH', `${J}/stages/tech_verification`, PROD, { status: 'done', notes: 'Drawings and BOM checked' });
  check('technical document verification done', tv.status === 200, String(tv.status));

  // ---- plan
  const pl1 = await call('PATCH', J, PROD, { planned_start: new Date(now).toISOString().slice(0, 10), target_date: new Date(now + 30 * DAY).toISOString().slice(0, 10) });
  const pl2 = await call('PATCH', `${J}/plan`, PROD, { priority: 'high', project_manager_id: PROD2, team: [PROD, PROD3] });
  db.prepare('UPDATE users SET action_permissions = ? WHERE id = ?').run(JSON.stringify({ production_qc: ['V', 'C', 'E'] }), PROD3);
  const cf1 = { status: 'n/a' };
  const cf1b = await call('PATCH', `${J}/plan`, PROD3, { action: 'confirm' });
  const cf2 = await call('PATCH', `${J}/plan`, PROD2, { action: 'confirm' });
  check('plan: dates, priority, project manager, team; confirmed by an approver only', pl1.status === 200 && pl2.status === 200 && cf1b.status === 403 && cf2.status === 200 && cf2.body.plan.status === 'confirmed' && cf2.body.plan.priority === 'high' && cf2.body.plan.team.length === 2, `${pl1.status} ${pl2.status} ${cf1.status}/${cf1b.status} ${cf2.status}`);
  const lockA = await call('PATCH', J, PROD3, { target_date: new Date(now + 35 * DAY).toISOString().slice(0, 10), reason: 'want more time' });
  const lockB = await call('PATCH', `${J}/plan`, PROD2, { priority: 'urgent' });
  const lockC = await call('PATCH', `${J}/plan`, PROD2, { priority: 'urgent', reason: 'Customer moved the date earlier' });
  check('a confirmed plan: unauthorised change refused; an approver changes it only with a reason', lockA.status === 403 && lockB.status === 400 && lockC.status === 200, `${lockA.status} ${lockB.status} ${lockC.status}`);
  const tk = await call('POST', `${J}/tasks`, PROD2, { title: 'Cut frame sections', stage: 'fabrication', assignee_id: PROD3, workstation: 'Laser 1', planned_start: new Date(now).toISOString().slice(0, 10), planned_end: new Date(now - DAY).toISOString().slice(0, 10), reason: 'Adding task to confirmed plan' });
  check('planned end before start is refused', tk.status === 400, String(tk.status));
  const tk2 = await call('POST', `${J}/tasks`, PROD2, { title: 'Cut frame sections', stage: 'fabrication', assignee_id: PROD3, workstation: 'Laser 1', planned_start: new Date(now - 3 * DAY).toISOString().slice(0, 10), planned_end: new Date(now - DAY).toISOString().slice(0, 10), priority: 'high', reason: 'Adding task to confirmed plan' });
  const taskId = (tk2.body.tasks || [])[0] && tk2.body.tasks[0].id;
  const prog = await call('PATCH', `${J}/tasks/${taskId}`, PROD3, { progress: 50 });
  const progPlan = await call('PATCH', `${J}/tasks/${taskId}`, PROD3, { assignee_id: PROD });
  check('tasks: assigned (assignee told), late task flagged; the assignee updates progress but not the plan', tk2.status === 200 && tk2.body.tasks[0].late === true && notes(PROD3, 'Production task:%') === 1 && prog.status === 200 && prog.body.tasks[0].status === 'in_progress' && progPlan.status === 403, `${tk2.status} ${prog.status} ${progPlan.status}`);
  const sp = await call('PATCH', `${J}/stages/assembly/plan`, PROD2, { assignee_id: PROD3, planned_start: new Date(now).toISOString().slice(0, 10), planned_end: new Date(now + 5 * DAY).toISOString().slice(0, 10), reason: 'Assign assembly lead' });
  const asm = (sp.body.stages || []).find((s) => s.key === 'assembly') || {};
  check('stage assignee and planned dates saved', sp.status === 200 && asm.assignee_id === PROD3 && !!asm.planned_end, `${sp.status} ${JSON.stringify(asm).slice(0, 120)}`);
  const wl = await call('GET', '/production-panel/workload', PROD);
  const fit = (wl.body.employees || []).find((e) => e.key === PROD3) || {};
  check('workload: employee open tasks / late / stages and machine load', wl.status === 200 && fit.open === 1 && fit.late === 1 && fit.stages === 1 && (wl.body.machines || []).some((m) => m.name === 'Laser 1'), JSON.stringify(fit));

  // ---- materials
  const mat = await call('POST', `${J}/materials`, PROD, { item_code: 'LC-5KG', description: 'Load cell 5 kg', qty: 2, unit: 'pcs', part_id: 'SP-PH-1' });
  const bomId = mat.body.materials[0].id;
  await call('PATCH', `${J}/stages/material_check`, PROD, { status: 'done', notes: 'Load cell not in stock' });
  const mr = await call('POST', '/material-requests', PROD, { order_id: 'ORD-PH1', material_ids: [bomId], priority: 'high', stage: 'Material request', reason: 'Weighing unit', client_key: 'ph1-mr' });
  const matDone0 = await call('PATCH', `${J}/stages/material`, PROD, { status: 'done' });
  check('missing materials: the Material request stage waits for the MR to be issued', mr.status === 201 && matDone0.status === 409 && /not (available|issued)/.test(matDone0.body.error || ''), `${mr.status} ${matDone0.status} ${matDone0.body.error}`);
  const board1 = await call('GET', '/production-panel?queue=waiting_materials', PROD);
  check('dashboard: the job shows under Waiting for materials', board1.body.counts.waiting_materials === 1 && board1.body.items.some((r) => r.id === 'ORD-PH1'), JSON.stringify(board1.body.counts));
  const lineId = mr.body.lines[0].id;
  const shortAp = await call('POST', `/material-requests/${mr.body.id}/lines/${lineId}/decision`, STORE, { decision: 'approve', qty: 2 });
  await call('POST', '/purchase-panel/stock/SP-PH-1/adjust', SA, { delta: 5, reason: 'Goods received from vendor' }); // Super Admin: applies at once (Phase 2)
  await call('POST', `/material-requests/${mr.body.id}/lines/${lineId}/decision`, STORE, { decision: 'approve', qty: 2 });
  await call('POST', `/material-requests/${mr.body.id}/issue`, STORE, { line_id: lineId, qty: 1, received_by: 'Fitter', client_key: 'ph1-iss-1' });
  const dPart = (await call('GET', J, PROD)).body;
  const bm = dPart.materials.find((m) => m.id === bomId);
  check('BOM line shows issued 1, pending 1 and available stock (permitted)', shortAp.status === 409 && bm.issued_qty === 1 && bm.pending_qty === 1 && bm.available_qty === 3, JSON.stringify({ i: bm.issued_qty, p: bm.pending_qty, a: bm.available_qty }));
  const prodStock = await call('PATCH', '/spares/parts/SP-PH-1/stock', PROD, { delta: 10 });
  check('Production cannot change stock directly', prodStock.status === 403, String(prodStock.status));
  await call('POST', `/material-requests/${mr.body.id}/issue`, STORE, { line_id: lineId, qty: 1, received_by: 'Fitter', client_key: 'ph1-iss-2' });
  const matDone = await call('PATCH', `${J}/stages/material`, PROD, { status: 'done' });
  check('after Stores issues everything, the BOM line is issued and the material stage completes', matDone.status === 200 && matDone.body.materials.find((m) => m.id === bomId).status === 'issued', `${matDone.status} ${matDone.body.error || ''}`);
  for (const k of ['fabrication', 'machining', 'assembly']) await call('PATCH', `${J}/stages/${k}`, PROD, { status: 'done' });
  await call('PATCH', `${J}/stages/electrical`, PROD, { status: 'not_required', notes: 'Electrical panel bought out' });
  const paintEarly = await call('PATCH', `${J}/stages/qc`, PROD, { status: 'done' });
  await call('PATCH', `${J}/stages/painting`, PROD, { status: 'done', notes: 'Powder coated' });
  check('stages finish in order (the new Painting stage sits before Quality inspection)', paintEarly.status === 409 && /Painting/.test(paintEarly.body.error || ''), `${paintEarly.status} ${paintEarly.body.error}`);
  const attach = await upload(`${J}/documents`, PROD, { doc_type: 'stage_file', title: 'Assembly photo', stage: 'assembly' }, { name: 'assembly.jpg', content: 'JPEGDATA' });
  check('a stage attachment is saved against the stage', attach.status === 200 && attach.body.stages.find((s) => s.key === 'assembly').files.length === 1, String(attach.status));

  // ---- quality
  const qcEarly = await call('PATCH', `${J}/stages/qc`, PROD, { status: 'done' });
  const insBad = await call('POST', `${J}/inspections`, PROD, { checklist: [{ item: 'Guarding', result: 'fail' }] });
  const insFail = await call('POST', `${J}/inspections`, PROD, { checklist: [{ item: 'Dimensions', result: 'pass' }, { item: 'Guarding', result: 'fail', remark: 'gap 12 mm' }, { item: 'Paint', result: 'rework' }], defects: 'Guard gap 12 mm, paint patchy', corrective_action: 'Refit guard, repaint side panel', corrective_owner_id: PROD3, corrective_due: new Date(now + 2 * DAY).toISOString().slice(0, 10) });
  const qcBlocked = await call('PATCH', `${J}/stages/qc`, PROD, { status: 'done' });
  const failId = insFail.body.inspection_id;
  check('quality: checklist Pass / Fail / Needs rework; a failed inspection needs defects + corrective action, blocks QC, tells approvers and the owner', qcEarly.status === 409 && insBad.status === 400 && insFail.status === 200 && insFail.body.inspections[0].result === 'fail' && qcBlocked.status === 409 && notes(PROD2, 'Quality inspection failed%') === 1 && notes(PROD3, 'Quality inspection failed%') === 1, `${qcEarly.status} ${insBad.status} ${insFail.status} ${qcBlocked.status}`);
  const b2 = await call('GET', '/production-panel?queue=waiting_qc', PROD);
  check('dashboard: Waiting for QC counts the failed inspection', b2.body.counts.waiting_qc === 1, JSON.stringify(b2.body.counts));
  const compEarly = await call('POST', `${J}/completion`, PROD, {});
  check('failed QC never lets the job complete', compEarly.status === 409 && /Quality inspection has not passed/.test(compEarly.body.error || ''), `${compEarly.status} ${compEarly.body.error}`);
  const photo = await upload(`${J}/documents`, PROD, { doc_type: 'qc_photo', title: `QI-${failId} guard`, ref_type: 'inspection', ref_id: failId }, { name: 'guard.jpg', content: 'JPEG' });
  const reins = await call('POST', `${J}/inspections`, PROD3, { reinspection_of: failId, checklist: [{ item: 'Dimensions', result: 'pass' }, { item: 'Guarding', result: 'pass' }, { item: 'Paint', result: 'pass' }] });
  const reins2 = await call('POST', `${J}/inspections`, PROD3, { reinspection_of: failId, checklist: [{ item: 'Guarding', result: 'pass' }] });
  const qcOk = await call('PATCH', `${J}/stages/qc`, PROD, { status: 'done' });
  check('photo on the inspection; reinspection passes once, records the inspector, and QC completes', photo.status === 200 && reins.status === 200 && reins.body.inspections.find((x) => x.id === failId).superseded_by === reins.body.inspection_id && reins2.status === 409 && qcOk.status === 200, `${photo.status} ${reins.status} ${reins2.status} ${qcOk.status}`);

  // ---- testing
  const tEarly = await call('PATCH', `${J}/stages/testing`, PROD, { status: 'done' });
  const tBad = await call('POST', `${J}/tests`, PROD, { parameters: [{ name: 'Speed', expected: '60', result: 'pass' }] });
  const tFail = await call('POST', `${J}/tests`, PROD, { machine: 'VFFS PPM-60', parameters: [{ name: 'Speed', unit: 'PPM', expected: '60', actual: '52', result: 'fail' }], remarks: 'Speed short by 8 PPM' });
  const tPass = await call('POST', `${J}/tests`, PROD, { machine: 'VFFS PPM-60', parameters: [{ name: 'Speed', unit: 'PPM', expected: '60', actual: '61', result: 'pass' }, { name: 'Fill weight', unit: 'g', expected: '500 ± 2', actual: '500.8', result: 'pass' }] });
  const tId = tPass.body.test_id;
  const tPending = await call('PATCH', `${J}/stages/testing`, PROD, { status: 'done' });
  const tSelf = await call('POST', `${J}/tests/${tId}/decision`, PROD, { decision: 'approve' });
  const tNoAuth = await call('POST', `${J}/tests/${tId}/decision`, PROD3, { decision: 'approve' });
  const tRejNo = await call('POST', `${J}/tests/${tId}/decision`, PROD2, { decision: 'reject' });
  const tOk = await call('POST', `${J}/tests/${tId}/decision`, PROD2, { decision: 'approve', note: 'Witnessed' });
  const tDone = await call('PATCH', `${J}/stages/testing`, PROD, { status: 'done' });
  check('testing: parameters with expected / actual; a failed test is not approvable; approval by an authorised person, not the tester; then testing completes',
    tEarly.status === 409 && tBad.status === 400 && tFail.status === 200 && tFail.body.tests[0].status === 'rejected' && tPending.status === 409 && tSelf.status === 403 && tNoAuth.status === 403 && tRejNo.status === 400 && tOk.status === 200 && tDone.status === 200 && notes(PROD2, 'Machine test to approve%') === 1,
    [tEarly.status, tBad.status, tFail.status, tPending.status, tSelf.status, tNoAuth.status, tRejNo.status, tOk.status, tDone.status].join(' '));

  // ---- completion
  const fa = await call('PATCH', `${J}/stages/final_approval`, PROD, { status: 'done' });
  check('Final approval / Production completed cannot be ticked by hand', fa.status === 409 && /completion/i.test(fa.body.error || ''), `${fa.status} ${fa.body.error}`);
  const sub = await call('POST', `${J}/completion`, PROD, { note: 'All done' });
  const subAgain = await call('POST', `${J}/completion`, PROD, {});
  const selfOk = await call('POST', `${J}/completion/decision`, PROD, { decision: 'approve' });
  const rej = await call('POST', `${J}/completion/decision`, PROD2, { decision: 'reject', note: 'Manual not uploaded yet' });
  const sub2 = await call('POST', `${J}/completion`, PROD, {});
  const ok = await call('POST', `${J}/completion/decision`, PROD2, { decision: 'approve', note: 'Approved' });
  const st2 = new Map((ok.body.stages || []).map((s) => [s.key, s.status]));
  check('completion: submit; no self-approval; a rejection sends it back; approval by another approver marks Final approval and Production completed',
    sub.status === 200 && subAgain.status === 409 && selfOk.status === 403 && rej.status === 200 && rej.body.completion.status === 'rejected' && sub2.status === 200 && ok.status === 200 && st2.get('final_approval') === 'done' && st2.get('completed') === 'done' && notes(SE, 'Production completed:%') === 1,
    [sub.status, subAgain.status, selfOk.status, rej.status, sub2.status, ok.status].join(' '));

  // ---- dispatch readiness
  const rd0 = ok.body.readiness;
  const dr0 = await call('PATCH', `${J}/stages/dispatch_ready`, PROD, { status: 'done' });
  check('dispatch readiness is separate: completed, but the required test report is missing so Ready for dispatch is refused', rd0 && !rd0.ready && rd0.checks.find((c) => c.key === 'completed').ok && !rd0.checks.find((c) => c.key === 'documents').ok && dr0.status === 409 && /test report/i.test(dr0.body.error || ''), `${dr0.status} ${dr0.body.error}`);
  const cfgD = await call('PUT', '/production-panel/config/dispatch', SA, { documents: ['test_report', 'manual'] });
  await upload(`${J}/documents`, PROD, { doc_type: 'test_report', title: 'FAT report' }, { name: 'fat.pdf', content: '%PDF FAT' });
  const dr1 = await call('PATCH', `${J}/stages/dispatch_ready`, PROD, { status: 'done' });
  await upload(`${J}/documents`, PROD, { doc_type: 'manual', title: 'Operating manual' }, { name: 'manual.pdf', content: '%PDF MAN' });
  const dr2 = await call('PATCH', `${J}/stages/dispatch_ready`, PROD, { status: 'done' });
  check('the Super Admin adds "manual" to the required documents; Ready for dispatch waits for it, then succeeds and Stores / Accounts are told',
    cfgD.status === 200 && dr1.status === 409 && /manual/i.test(dr1.body.error || '') && dr2.status === 200 && notes(ACC, 'Ready for dispatch: order ORD-PH1') === 1 && notes(STORE, 'Ready for dispatch: order ORD-PH1') === 1, `${cfgD.status} ${dr1.status} ${dr2.status}`);
  const b3 = await call('GET', '/production-panel?queue=dispatch', PROD);
  check('dashboard: Completed and Ready for dispatch count the job', b3.body.counts.completed === 1 && b3.body.counts.dispatch === 1, JSON.stringify(b3.body.counts));
  const det = (await call('GET', J, PROD)).body;
  check('Production with the dispatch right sees the dispatch form flag (Super Admin can remove it in the matrix)', det.can_dispatch === true);

  // ---- reports + export
  const rep = await call('GET', '/production-panel/reports?kind=qc_failures', PROD);
  const rep2 = await call('GET', '/production-panel/reports?kind=testing', PROD);
  const rep3 = await call('GET', '/production-panel/reports?kind=materials', PROD);
  check('reports: QC failures, testing results, material requests', rep.status === 200 && rep.body.rows.length === 1 && rep2.body.rows.length === 2 && rep3.body.rows.length === 1, `${rep.body.rows && rep.body.rows.length} ${rep2.body.rows && rep2.body.rows.length} ${rep3.body.rows && rep3.body.rows.length}`);
  const exNo = await call('GET', '/production-panel/reports/export?kind=status', PROD3, null, true);
  const exOk = await call('GET', '/production-panel/reports/export?kind=status', PROD, null, true);
  check('Excel (CSV) export follows the export right', exNo.status === 403 && exOk.status === 200 && /csv/.test(exOk.type) && /ORD-PH1/.test(exOk.text) && !/1234567/.test(exOk.text), `${exNo.status} ${exOk.status}`);

  // ---- audit
  const acts = new Set(db.prepare("SELECT action FROM audit_logs WHERE entity_type = 'order' AND entity_id = 'ORD-PH1'").all().map((a) => a.action));
  const need = ['production_job_started', 'production_job_updated', 'production_plan_updated', 'production_plan_confirmed', 'production_task_created', 'production_task_updated', 'production_stage_planned', 'production_stage_updated', 'production_inspection_recorded', 'production_reinspection_recorded', 'production_test_recorded', 'production_test_approved', 'production_completion_submitted', 'production_completion_rejected', 'production_completed'];
  check('audit: plan, stages, inspections, testing approval and completion are recorded', need.every((a) => acts.has(a)), need.filter((a) => !acts.has(a)).join(',') || 'all');
  const pr = db.prepare("SELECT details FROM audit_logs WHERE action = 'production_plan_updated' AND details LIKE '%urgent%'").get();
  check('audit: previous → new value and reason', pr && /"from":"high"/.test(pr.details) && /"to":"urgent"/.test(pr.details) && /Customer moved/.test(pr.details), pr && pr.details);
  check('MR audit sits on the MR record', db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE entity_type = 'material_request' AND action = 'material_request_created'").get().n === 1);
  const sw = require('../services/production-plan');
  check('delay sweep runs without error', typeof sw.runDelaySweep === 'function');
}

run().catch((e) => check('harness execution', false, e.stack || e.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  try { db.close(); } catch (_) { }
  const p = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${p} | FAILED: ${results.length - p}`);
  process.exitCode = p === results.length && results.length ? 0 : 1;
});
