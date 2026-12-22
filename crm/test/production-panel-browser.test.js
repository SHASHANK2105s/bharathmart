'use strict';

/**
 * Production panel, spec 2.12 (isolated DB / server).
 * API: queues from confirmed orders only (clearance / ready / in production / late / installation); no order value,
 * price or payment terms in any response; other roles refused. A full job run: start through the existing order stage
 * gate, BOM line short (Purchase / Stores and the owner told) blocks Material readiness, Not required needs a reason,
 * Testing needs a passed test, Quality check a passed QC inspection (a failed one needs notes), a technical change
 * cannot be approved by its requester or before the customer's approval is recorded, a delay moves the target date and
 * tells the owner and State Head, a quality issue blocks Ready for dispatch until resolved, a drawing revision after the
 * freeze needs an approved change request, dispatch is refused until Ready for dispatch and then works (Accounts told);
 * an order without a production job still dispatches as before; everything audited.
 * Screen (headless Chrome): the Production team gets the panel (9 dashboard cards, job table, job page with 11 tabs),
 * forms work, XSS-safe, no rupee figure, no console errors, 9 cards on one row and no overflow at 1366, fits 390 px;
 * the technical approval queue opens and comes back; a State Head keeps the existing screen.
 */

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'production-panel-browser', isolate: true });
const jwt = require('jsonwebtoken');

const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let ws; let chrome; let server; let nextId = 0;
const pending = new Map();
let problems = [];
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function json(method, route, body, uid) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}
async function form(method, route, fields, file, uid) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v !== undefined && v !== null) fd.append(k, String(v));
  if (file) fd.append('file', new Blob([file.content], { type: 'application/pdf' }), file.name);
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}` }, body: fd });
  let data = null; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}
function cdp(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout ${method}`)); }, 30000);
    pending.set(id, (m) => { clearTimeout(timer); if (m.error) reject(new Error(JSON.stringify(m.error))); else resolve(m.result); });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result?.value;
}
async function waitFor(fn, label, timeout = 20000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) {} await new Promise((r) => setTimeout(r, 100)); }
  throw new Error(`Timed out waiting for ${label}`);
}
async function openAs(userId) {
  await cdp('Page.navigate', { url: 'about:blank' }); await new Promise((r) => setTimeout(r, 200));
  await cdp('Network.clearBrowserCookies');
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(userId), httpOnly: true, sameSite: 'Lax' });
  problems = [];
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'CRM loaded', 30000);
}
async function shot(name) {
  const dir = process.env.QA_SHOT_DIR || path.join(process.env.TEST_TEMP_ROOT, 'screenshots');
  fs.mkdirSync(dir, { recursive: true });
  const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(dir, name), Buffer.from(data, 'base64'));
}
const notes = (uid, like) => db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND title LIKE ?').get(uid, like).n;

async function run() {
  const SE = users.rajesh; const PROD = users.production; const SH = users.shKA; const ACC = users.accounts; const ADMIN = users.admin; const now = Date.now(); const DAYMS = 86400000;
  const U = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, availability_status, created_at) VALUES (?, ?, 'x', 'staff', ?, 'all_india', 'Karnataka', 'Karnataka', 1, 0, 'Active', ?)");
  const PROD2 = U.run('Second Production Engineer', 'prod2@technopac.test', 'production', now).lastInsertRowid;
  const PUR = U.run('Stores Officer', 'stores@technopac.test', 'purchase_stores', now).lastInsertRowid;

  const L = db.prepare(`INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at) VALUES (?,?,?,?,'Karnataka',?,'Karnataka','Website','Pouch Packing Machine','won',?,?)`);
  L.run('ENQ-P1', 'Ravi', 'Kaveri <img src=x onerror="window.__prodXss=1"> Foods', '9845500101', 'Bengaluru', SE, now - 60 * DAYMS);
  L.run('ENQ-P2', 'Suma', 'Sri Lakshmi Industries', '9845500102', 'Mysuru', SE, now - 30 * DAYMS);
  L.run('ENQ-P3', 'Anil', 'Unconfirmed Agro', '9845500103', 'Hubballi', SE, now - 20 * DAYMS);
  L.run('ENQ-P4', 'Kiran', 'Late Spices Pvt Ltd', '9845500104', 'Mangaluru', SE, now - 90 * DAYMS);
  L.run('ENQ-P5', 'Meena', 'Coastal Snacks', '9845500105', 'Udupi', SE, now - 120 * DAYMS);
  L.run('ENQ-P6', 'Gopal', 'Legacy Dispatch Co', '9845500106', 'Belagavi', SE, now - 50 * DAYMS);
  const O = db.prepare("INSERT INTO orders (id, lead_id, item, amount, payment_terms, order_date, confirmation_status, stage, production_status, dispatch_status, agreed_delivery_date) VALUES (?,?,?,?,?,?,?,?,?,?,?)");
  O.run('ORD-P1', 'ENQ-P1', 'Pouch Packing Machine PPM-300', '987654', '50% advance', now - 40 * DAYMS, 'confirmed', 'Order Received', 'pending', 'pending', now + 20 * DAYMS);
  O.run('ORD-P2', 'ENQ-P2', 'Auger Filler AF-2', '555111', null, now - 20 * DAYMS, 'confirmed', 'Order Received', 'pending', 'pending', null);
  O.run('ORD-P3', 'ENQ-P3', 'Labeller', '222333', null, now - 10 * DAYMS, 'pending', 'Order Received', 'pending', 'pending', null);
  O.run('ORD-P4', 'ENQ-P4', 'Spice Pulverizer SP-5', '444555', null, now - 80 * DAYMS, 'confirmed', 'Production & Dispatch', 'in_progress', 'pending', now - 5 * DAYMS);
  O.run('ORD-P5', 'ENQ-P5', 'Namkeen Packing Line', '777888', null, now - 110 * DAYMS, 'confirmed', 'Installation', 'complete', 'dispatched', now - 30 * DAYMS);
  O.run('ORD-P6', 'ENQ-P6', 'Band Sealer', '111222', null, now - 45 * DAYMS, 'confirmed', 'Production & Dispatch', 'in_progress', 'pending', null);
  const A = db.prepare("INSERT OR REPLACE INTO order_approval_stages (order_id, item, status, approved_by, approved_at, updated_at) VALUES (?, ?, 'approved', ?, ?, ?)");
  const ITEMS = ['technical_questionnaire', 'layout_approval', 'drawing_approval', 'machine_approval', 'utility_confirmation', 'customer_signoff', 'engineering_freeze'];
  for (const o of ['ORD-P1', 'ORD-P4', 'ORD-P5', 'ORD-P6']) for (const it of ITEMS) A.run(o, it, PROD, now - 30 * DAYMS, now - 30 * DAYMS);
  A.run('ORD-P2', 'technical_questionnaire', PROD, now, now);
  db.prepare("INSERT INTO technical_data (lead_id, technical_input, pouch_type, filling_range, speed_ppm, sealing_type, electrical_spec, budget_timeline, status, created_at) VALUES ('ENQ-P1', 'PPM-300 servo, 3 side seal', 'Pillow pouch, laminated', '100 g to 1 kg', '45', 'Centre seal', '415 V 3 phase', 'BUDGET-SECRET-12345', 'completed', ?)").run(now);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // ---------------- API: board
  const b = await json('GET', '/api/production-panel?queue=all', null, PROD); const c = (b.body || {}).counts || {};
  check('API: queues from confirmed orders only: clearance 1, ready 1, in production 2, late 1, installation 1, all 5 (unconfirmed left out)', b.status === 200 && c.clearance === 1 && c.ready === 1 && c.in_production === 2 && c.late === 1 && c.installation === 1 && c.all === 5 && !b.body.items.some((r) => r.id === 'ORD-P3'), JSON.stringify(c));
  const raw = JSON.stringify(b.body);
  check('API: no order value, price or payment terms in the board', !/987654|555111|444555|50% advance/.test(raw) && !/"amount"|"payment_terms"/.test(raw));
  const p4 = b.body.items.find((r) => r.id === 'ORD-P4');
  check('API: the late job uses the agreed delivery date as its target and says what is next', p4 && p4.late && p4.target_source === 'agreed delivery date' && /Start technical document verification/.test(p4.next), JSON.stringify(p4 && { late: p4.late, src: p4.target_source, next: p4.next }));
  const refused = await Promise.all([SE, SH, ACC].map((id) => json('GET', '/api/production-panel', null, id)));
  check('API: the panel is refused to a Sales Engineer, a State Head and Accounts', refused.every((x) => x.status === 403), refused.map((x) => x.status).join(' '));
  const unauth = await fetch(`${server.baseUrl}/api/production-panel`);
  check('API: not signed in is refused', unauth.status === 401, String(unauth.status));

  // ---------------- API: a full job run on ORD-P1 (13 configurable stages, 3 Dec 2026)
  const J = '/api/production-panel/jobs/ORD-P1';
  const early = await json('PATCH', `${J}/stages/material`, { status: 'in_progress' }, PROD);
  tb.clearFinanceForProduction(); // 5 Dec 2026: Accounts' financial clearance (fixture) - see _bootstrap.js
  const clr = await json('PATCH', '/api/orders/ORD-P2', { stage: 'Production & Dispatch' }, PROD);
  check('API: stages stay closed until production starts; a job without technical clearance cannot start (existing gate)', early.status === 409 && clr.status === 409, `${early.status} ${clr.status}`);
  tb.clearFinanceForProduction(); // 5 Dec 2026: Accounts' financial clearance (fixture) - see _bootstrap.js
  const st1 = await json('PATCH', '/api/orders/ORD-P1', { stage: 'Production & Dispatch' }, PROD);
  const st2 = await json('POST', `${J}/started`, {}, PROD);
  check('API: Start production moves the order through the existing stage gate and starts the job', st1.status === 200 && st2.status === 200 && !!db.prepare('SELECT started_at FROM production_jobs WHERE order_id = ?').get('ORD-P1').started_at, `${st1.status} ${st2.status}`);
  const det0 = (await json('GET', J, null, PROD)).body;
  const detRaw = JSON.stringify(det0);
  check('API: job details carry the approved specification read-only and never the value, payment terms or budget', det0.spec.find((s) => s.key === 'speed_ppm').value === '45' && det0.frozen === true && !/987654|50% advance|BUDGET-SECRET/.test(detRaw) && !/"amount"|"payment_terms"/.test(detRaw));

  const m1 = await json('POST', `${J}/materials`, { item_code: 'SS304-2MM', description: 'SS 304 sheet 2 mm', qty: 20, unit: 'kg', status: 'short', notes: 'Supplier delayed' }, PROD);
  await json('POST', `${J}/materials`, { description: 'Servo motor 1 kW', qty: 2, unit: 'nos', status: 'available' }, PROD);
  check('API: a short BOM line tells Purchase / Stores and the sales owner', m1.status === 200 && notes(PUR, 'Material short: order ORD-P1') === 1 && notes(SE, 'Material short: order ORD-P1') === 1);
  await json('PATCH', `${J}/stages/tech_verification`, { status: 'done' }, PROD);
  await json('PATCH', `${J}/stages/material_check`, { status: 'done' }, PROD);
  const md1 = await json('PATCH', `${J}/stages/material`, { status: 'done' }, PROD);
  const mid = m1.body.materials.find((m) => m.item_code === 'SS304-2MM').id;
  await json('PATCH', `${J}/materials/${mid}`, { status: 'received' }, PROD);
  const md2 = await json('PATCH', `${J}/stages/material`, { status: 'done' }, PROD);
  check('API: the Material request stage waits for every BOM line to be available (short refused, received accepted)', md1.status === 409 && /not available/.test(md1.body.error) && md2.status === 200, `${md1.status} ${md2.status}`);
  const asmEarly = await json('PATCH', `${J}/stages/assembly`, { status: 'done' }, PROD);
  const fabNo = await json('PATCH', `${J}/stages/fabrication`, { status: 'not_required' }, PROD);
  const fabOk = await json('PATCH', `${J}/stages/fabrication`, { status: 'not_required', notes: 'Bought-out frame, no fabrication' }, PROD);
  await json('PATCH', `${J}/stages/machining`, { status: 'not_required', notes: 'No machined parts on this model' }, PROD);
  const asm = await json('PATCH', `${J}/stages/assembly`, { status: 'done' }, PROD);
  await json('PATCH', `${J}/stages/electrical`, { status: 'done' }, PROD);
  const qcSkip = await json('PATCH', `${J}/stages/qc`, { status: 'not_required', notes: 'trying to skip QC' }, PROD);
  check('API: stages finish in order; Not required needs a reason; Quality inspection can never be skipped', asmEarly.status === 409 && fabNo.status === 400 && fabOk.status === 200 && asm.status === 200 && qcSkip.status === 400, `${asmEarly.status} ${fabNo.status} ${fabOk.status} ${asm.status} ${qcSkip.status}`);
  const qcF0 = await json('POST', `${J}/inspections`, { checklist: [{ item: 'Guarding', result: 'fail' }] }, PROD);
  await json('POST', `${J}/inspections`, { checklist: [{ item: 'Guarding', result: 'fail', remark: '12 mm' }], defects: 'Guard gap 12 mm, limit 8 mm', corrective_action: 'Refit the guard', corrective_owner_id: PROD, inspected_at: new Date(now - 3600000).toISOString() }, PROD);
  const qc1 = await json('PATCH', `${J}/stages/qc`, { status: 'done' }, PROD);
  const legacyPass = await form('POST', `${J}/qc`, { kind: 'qc_inspection', result: 'pass', notes: 'old form' }, null, PROD);
  const qc1b = await json('PATCH', `${J}/stages/qc`, { status: 'done' }, PROD);
  const failId = db.prepare("SELECT id FROM production_inspections WHERE order_id = 'ORD-P1' ORDER BY id DESC").get().id;
  const qcP = await json('POST', `${J}/inspections`, { reinspection_of: failId, checklist: [{ item: 'Guarding', result: 'pass', remark: '6 mm' }] }, PROD);
  const ph = await form('POST', `${J}/documents`, { doc_type: 'qc_photo', title: 'QC report', ref_type: 'inspection', ref_id: qcP.body.inspection_id }, { name: 'qc-report.pdf', content: '%PDF-1.4 QC report' }, PROD);
  const qc2 = await json('PATCH', `${J}/stages/qc`, { status: 'done' }, PROD);
  const photo = ph.body.inspections.find((x) => x.id === qcP.body.inspection_id).files[0];
  const dl = await fetch(`${server.baseUrl}${J}/files/doc/${photo.id}`, { headers: { Cookie: `tp_token=${tokenFor(PROD)}` } });
  check('API: a failed inspection needs defects and blocks the quality stage (the old form cannot bypass it); a reinspection pass (with report) clears it; the report downloads', qcF0.status === 400 && qc1.status === 409 && legacyPass.status === 200 && qc1b.status === 409 && qcP.status === 200 && qc2.status === 200 && dl.status === 200 && /QC report/.test(await dl.text()), `${qcF0.status} ${qc1.status} ${qc1b.status} ${qcP.status} ${qc2.status} ${dl.status}`);
  const tst1 = await json('PATCH', `${J}/stages/testing`, { status: 'done' }, PROD);
  const tRec = await json('POST', `${J}/tests`, { parameters: [{ name: 'Speed', unit: 'PPM', expected: '45', actual: '45', result: 'pass' }], remarks: '45 PPM for 2 hours, seal strength OK' }, PROD);
  const tst1b = await json('PATCH', `${J}/stages/testing`, { status: 'done' }, PROD);
  await json('POST', `${J}/tests/${tRec.body.test_id}/decision`, { decision: 'approve' }, PROD2);
  const tst2 = await json('PATCH', `${J}/stages/testing`, { status: 'done' }, PROD);
  check('API: Testing needs a passed machine test approved by someone other than the tester', tst1.status === 409 && tst1b.status === 409 && tst2.status === 200, `${tst1.status} ${tst1b.status} ${tst2.status}`);
  const cs = await json('POST', `${J}/completion`, {}, PROD);
  const ca = await json('POST', `${J}/completion/decision`, { decision: 'approve' }, PROD2);
  check('API: completion is submitted and approved by another approver', cs.status === 200 && ca.status === 200 && ca.body.completion.status === 'approved', `${cs.status} ${ca.status}`);

  const cr = await json('POST', `${J}/changes`, { title: 'Bigger hopper', description: 'Hopper from 30 L to 45 L for 1 kg packs', reason: 'Customer asked at FAT', customer_approval: 'required', commercial_impact: true }, PROD);
  const crId = cr.body.changes[0].id;
  check('API: a technical change request tells another approver and, with commercial impact, the sales owner', cr.status === 200 && notes(PROD2, 'Technical change for approval: order ORD-P1') === 1 && notes(SE, 'Technical change for approval: order ORD-P1') === 1 && notes(PROD, 'Technical change for approval%') === 0);
  const dr1 = await json('PATCH', `${J}/stages/dispatch_ready`, { status: 'done' }, PROD);
  const self = await json('PATCH', `${J}/changes/${crId}`, { decision: 'approve' }, PROD);
  const noCust = await json('PATCH', `${J}/changes/${crId}`, { decision: 'approve' }, PROD2);
  const seDec = await json('PATCH', `${J}/changes/${crId}`, { decision: 'approve' }, SE);
  await json('PATCH', `${J}/changes/${crId}`, { customer_approval: 'received' }, PROD);
  const ok = await json('PATCH', `${J}/changes/${crId}`, { decision: 'approve', note: 'Approved, no frame change' }, PROD2);
  check('API: the change blocks Ready for dispatch; its requester cannot approve it; it waits for the customer; then another approver approves it', dr1.status === 409 && /change/.test(dr1.body.error) && self.status === 403 && noCust.status === 409 && seDec.status === 403 && ok.status === 200 && notes(PROD, 'Technical change approved: order ORD-P1') === 1, `${dr1.status} ${self.status} ${noCust.status} ${seDec.status} ${ok.status}`);

  const newTarget = new Date(now + 30 * DAYMS).toISOString().slice(0, 10);
  const dly = await json('POST', `${J}/issues`, { type: 'delay', description: 'Hopper change adds machining time', impact_days: 4, new_target_date: newTarget }, PROD);
  check('API: a delay moves the target date and tells the sales owner and the State Head', dly.status === 200 && dly.body.job.target_source === 'job' && Math.abs(dly.body.job.target_date - new Date(newTarget).getTime()) < 1000 && notes(SE, 'Delay reported: order ORD-P1') === 1 && notes(SH, 'Delay reported: order ORD-P1') === 1);
  const qi = await json('POST', `${J}/issues`, { type: 'quality', description: 'Paint scratch on the side panel' }, PROD);
  const dr2 = await json('PATCH', `${J}/stages/dispatch_ready`, { status: 'done' }, PROD);
  const qiId = qi.body.issues.find((x) => x.type === 'quality').id;
  const resNo = await json('POST', `${J}/issues/${qiId}/resolve`, { resolution: 'ok' }, PROD);
  await json('POST', `${J}/issues/${qiId}/resolve`, { resolution: 'Panel repainted and inspected' }, PROD);
  check('API: an open quality issue blocks Ready for dispatch; resolving needs a note', dr2.status === 409 && /quality/.test(dr2.body.error) && resNo.status === 400, `${dr2.status} ${resNo.status}`);

  const d0 = await form('POST', `${J}/documents`, { doc_type: 'final_drawing', title: 'GA drawing' }, { name: 'ga-r0.pdf', content: '%PDF GA R0' }, PROD);
  const d1 = await form('POST', `${J}/documents`, { doc_type: 'final_drawing', title: 'GA drawing', note: 'Hopper 45 L' }, { name: 'ga-r1.pdf', content: '%PDF GA R1' }, PROD);
  const d2 = await form('POST', `${J}/documents`, { doc_type: 'final_drawing', title: 'GA drawing', note: 'Hopper 45 L', change_request_id: crId }, { name: 'ga-r1.pdf', content: '%PDF GA R1' }, PROD);
  const bad = await form('POST', `${J}/documents`, { doc_type: 'test_report', title: 'Script' }, { name: 'evil.exe', content: 'MZ' }, PROD);
  const docs = (d2.body || {}).documents || [];
  check('API: after the freeze a drawing revision needs an approved change request; R1 supersedes R0; bad file types refused', d0.status === 200 && d1.status === 409 && /frozen/.test(d1.body.error) && d2.status === 200 && docs.find((x) => x.revision === 1 && !x.superseded && x.change_request_id === crId) && docs.find((x) => x.revision === 0 && x.superseded) && bad.status === 400, `${d0.status} ${d1.status} ${d2.status} ${bad.status}`);
  const drDoc = await json('PATCH', `${J}/stages/dispatch_ready`, { status: 'done' }, PROD);
  await form('POST', `${J}/documents`, { doc_type: 'test_report', title: 'FAT report' }, { name: 'fat.pdf', content: '%PDF FAT' }, PROD);

  const disp0 = await form('PATCH', '/api/orders/ORD-P1/dispatch', { dispatch_carrier: 'VRL' }, null, PROD);
  const dr3 = await json('PATCH', `${J}/stages/dispatch_ready`, { status: 'done' }, PROD);
  const disp1 = await form('PATCH', '/api/orders/ORD-P1/dispatch', { dispatch_carrier: 'VRL Logistics', dispatch_vehicle_number: 'KA01AB1234', dispatch_reference: 'LR-7788' }, null, PROD);
  check('API: the required test report is checked; dispatch is refused until Ready for dispatch; then it is recorded; Accounts and the owner are told the job is ready', drDoc.status === 409 && /test report/i.test(drDoc.body.error) && disp0.status === 409 && disp0.body.code === 'PRODUCTION_NOT_READY' && dr3.status === 200 && disp1.status === 200 && db.prepare('SELECT dispatch_status FROM orders WHERE id = ?').get('ORD-P1').dispatch_status === 'dispatched' && notes(ACC, 'Ready for dispatch: order ORD-P1') === 1 && notes(SE, 'Ready for dispatch: order ORD-P1') === 1, `${drDoc.status} ${disp0.status} ${dr3.status} ${disp1.status}`);
  const after = await json('POST', `${J}/materials`, { description: 'Late item' }, PROD);
  const legacy = await form('PATCH', '/api/orders/ORD-P6/dispatch', { dispatch_carrier: 'Own vehicle' }, null, PROD);
  check('API: production records close after dispatch; an order without a production job still dispatches as before', after.status === 409 && legacy.status === 200, `${after.status} ${legacy.status}`);
  const actions = new Set(db.prepare("SELECT action FROM audit_logs WHERE entity_type = 'order' AND entity_id = 'ORD-P1'").all().map((a) => a.action));
  check('API: every step is in the audit log', ['production_job_started', 'production_material_added', 'production_material_updated', 'production_stage_updated', 'production_inspection_recorded', 'production_reinspection_recorded', 'production_test_approved', 'production_completed', 'production_change_requested', 'production_change_customer_approval', 'production_change_approved', 'production_issue_raised', 'production_issue_resolved', 'production_document_uploaded', 'order_dispatched'].every((a) => actions.has(a)), [...actions].join(','));

  // ---------------- screen
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1366,900', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const rr = pending.get(m.id); pending.delete(m.id); rr(m); return; }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push(`console: ${(m.params.args || []).map((a) => a.value || a.description || '').join(' ').slice(0, 160)}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 160)}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.url.startsWith(server.baseUrl)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '').split('?')[0]}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  const openProduction = () => evaluate(`(document.querySelector('.nav-item[data-view="production"]'))?.click(); true`);

  await openAs(PROD);
  await openProduction();
  await waitFor(() => evaluate(`document.querySelectorAll('#prodKpis .prod-kpi:not(.prod-skel)').length === 9 && document.querySelectorAll('#prodList tbody tr').length >= 1`), 'production panel', 25000);
  const info = await evaluate(`(() => ({
    tiles: [...document.querySelectorAll('#prodKpis .prod-kpi')].map((x) => x.querySelector('.prod-kpi-l').textContent + '=' + x.querySelector('.prod-kpi-v').textContent),
    rows: new Set([...document.querySelectorAll('#prodKpis .prod-kpi')].map((k) => Math.round(k.getBoundingClientRect().top))).size,
    oldHidden: [...document.querySelectorAll('#view-production > :not(#prodRoot)')].every((el) => getComputedStyle(el).display === 'none'),
    rupee: /₹/.test(document.getElementById('prodRoot').textContent),
    page: document.documentElement.scrollWidth <= window.innerWidth + 1,
    cut: [...document.querySelectorAll('#prodRoot .prod-table')].some((t) => t.scrollWidth > t.parentElement.clientWidth + 2),
  }))()`);
  check('screen: the Production team gets the panel: the 9 dashboard cards on one row at 1366, old screen hidden, no rupee figure, nothing overflows', info.tiles.length === 9 && info.tiles[0] === 'Waiting for production=1' && info.rows === 1 && info.oldHidden && !info.rupee && info.page && !info.cut, JSON.stringify(info));
  const nav = await evaluate(`(() => ({
    cls: document.body.classList.contains('prod-nav'),
    rail: [...document.querySelectorAll('#shdNav [data-shd-view]')].filter((b) => b.offsetParent !== null).map((b) => b.dataset.shdView),
    tabs: getComputedStyle(document.querySelector('.slds-object-header')).display,
    newEnq: getComputedStyle(document.getElementById('headerNewEnquiryBtn')).display,
    sw: getComputedStyle(document.querySelector('.crm-app-switcher-wrap')).display,
  }))()`);
  check('screen: focused navigation: only Production-team items in the rail; no sales tabs, New Enquiry or panel switcher', nav.cls && nav.rail.includes('prd>dashboard') && nav.rail.every((v) => /^prd>/.test(v) || v === 'attendance') /* 12 Dec 2026: Production brief, 11-item Production panel menu */ && nav.tabs === 'none' && nav.newEnq === 'none' && nav.sw === 'none', JSON.stringify(nav));
  check('screen: a script payload in a customer name does not run', await evaluate(`window.__prodXss === undefined && !document.querySelector('#prodRoot img[src="x"]')`));
  await shot('production-board-1366.png');

  await waitFor(() => evaluate(`(() => { const b = document.querySelector('#prodKpis [data-queue="late"]'); if (!b) return false; b.click(); return true; })()`), 'late tile', 10000);
  await waitFor(() => evaluate(`!!document.querySelector('#prodList tr[data-job="ORD-P4"]') && document.querySelectorAll('#prodList tbody tr').length === 1`), 'late queue', 10000);
  await evaluate(`document.querySelector('#prodList tr[data-job="ORD-P4"]').click(); true`);
  await waitFor(() => evaluate(`!document.getElementById('prodJob').hidden && document.querySelectorAll('#prodJob .prod-tab').length === 11 && /Late Spices/.test(document.getElementById('prodJobT').textContent)`), 'job page', 10000).catch(async (e) => { console.log('DIAG', JSON.stringify(await evaluate(`({ hidden: document.getElementById('prodJob').hidden, html: document.getElementById('prodJob').innerHTML.slice(0, 600) })`)), JSON.stringify(problems)); throw e; });
  check('screen: a late job opens its job page with 11 tabs and the Late flag', await evaluate(`/Late/.test(document.querySelector('.prod-jstat').textContent) && document.getElementById('prodBoard').hidden`));
  await evaluate(`document.querySelector('#prodJob [data-tab="materials"]').click(); true`);
  await evaluate(`document.getElementById('pmDesc').value = 'Pulverizer blade set'; document.getElementById('pmQty').value = '1'; document.getElementById('pmStatus').value = 'short'; document.querySelector('#prodMatForm button[type="submit"]').click(); true`);
  await waitFor(() => evaluate(`/Pulverizer blade set/.test(document.getElementById('prodPane').textContent) && document.querySelector('#prodJob [data-tab="materials"] .prod-tab-n')?.textContent === '1'`), 'material added', 10000);
  check('screen: BOM & materials: adding a short line saves it and tells Purchase / Stores', notes(PUR, 'Material short: order ORD-P4') === 1);
  await evaluate(`document.querySelector('#prodJob [data-tab="stages"]').click(); true`);
  await evaluate(`document.querySelector('#prodPane [data-stage="material"][data-to="done"]').click(); true`);
  await waitFor(() => evaluate(`/Finish the earlier|not available/.test(document.getElementById('prodPaneErr').textContent)`), 'stage refusal shown', 10000);
  check('screen: Production stages: a refused step shows the reason on the page', true);
  await evaluate(`document.querySelector('#prodJob [data-tab="issues"]').click(); true`);
  await evaluate(`document.getElementById('piType').value = 'shortage'; document.getElementById('piDesc').value = 'Blade set not in stock'; document.querySelector('#prodIssueForm button[type="submit"]').click(); true`);
  await waitFor(() => evaluate(`/Blade set not in stock/.test(document.getElementById('prodPane').textContent)`), 'issue reported', 10000);
  check('screen: Issues: reporting a shortage saves it', db.prepare("SELECT COUNT(*) AS n FROM production_issues WHERE order_id = 'ORD-P4' AND type = 'shortage'").get().n === 1);
  await evaluate(`document.querySelector('#prodJob [data-tab="overview"]').click(); true`);
  await evaluate(`document.getElementById('prodHoldReason').value = 'Waiting for blade set'; document.querySelector('#prodHoldForm button[type="submit"]').click(); true`);
  await waitFor(() => evaluate(`/On hold: Waiting for blade set/.test(document.querySelector('.prod-jstat').textContent) && !!document.querySelector('#prodJob [data-act="resume"]')`), 'job on hold', 10000);
  check('screen: Put on hold shows the reason and offers Resume', true);
  const jcut = await evaluate(`({ page: document.documentElement.scrollWidth <= window.innerWidth + 1, tabsOff: [...document.querySelectorAll('#prodJob .prod-tab')].some((t) => t.getBoundingClientRect().right > window.innerWidth) })`);
  check('screen: the job page fits a 1366 laptop', jcut.page && !jcut.tabsOff, JSON.stringify(jcut));
  await shot('production-job-1366.png');
  await evaluate(`document.getElementById('prodBackJobs').click(); true`);
  await waitFor(() => evaluate(`!document.getElementById('prodBoard').hidden && document.querySelectorAll('#prodKpis .prod-kpi').length === 9`), 'back to board', 10000);

  await evaluate(`document.getElementById('prodFull').click(); true`);
  await new Promise((rr) => setTimeout(rr, 600));
  const full = await evaluate(`({ panel: getComputedStyle(document.getElementById('prodRoot')).display, back: !document.getElementById('prodBackBar').hidden })`);
  await evaluate(`document.getElementById('prodBackBtn').click(); true`);
  await new Promise((rr) => setTimeout(rr, 600));
  check('screen: "Technical approval queue" shows the existing screen and comes back', full.panel === 'none' && full.back && await evaluate(`getComputedStyle(document.getElementById('prodRoot')).display !== 'none'`), JSON.stringify(full));
  check('screen: no console errors or refused requests (other than the refused stage shown on the page)', [...new Set(problems)].filter((p) => !/^409 \/api\/production-panel\/jobs\/ORD-P4\/stages\/material$/.test(p)).length === 0, JSON.stringify([...new Set(problems)]));

  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await new Promise((rr) => setTimeout(rr, 700));
  const w = await evaluate(`({ vw: window.innerWidth, doc: document.documentElement.scrollWidth, right: Math.round(document.getElementById('prodRoot').getBoundingClientRect().right) })`);
  check('screen: at 390 px the panel fits the screen', w.doc <= w.vw + 1 && w.right <= w.vw, JSON.stringify(w));
  await shot('production-390.png');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });

  await openAs(SH);
  await openProduction();
  await new Promise((rr) => setTimeout(rr, 1200));
  check('screen: a State Head keeps the existing Production screen and navigation', await evaluate(`!document.getElementById('prodRoot') && !document.getElementById('view-production').classList.contains('prod-on') && !document.body.classList.contains('prod-nav')`));
  void ADMIN;
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  try { ws?.close(); } catch (_) {}
  try { chrome?.kill(); } catch (_) {}
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
