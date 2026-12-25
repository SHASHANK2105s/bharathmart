'use strict';
/**
 * Sales Engineer panel - end-to-end functional AUDIT (owner request 13 Dec 2026: "complete the audit first, fix nothing").
 * Isolated throw-away database, fictional people and customers, nothing sent (SMTP / WhatsApp blanked), no live records.
 *
 * Part A (API, one continuous journey on a single enquiry):
 *   Inside Sales enquiry -> auto-assignment -> check-in rule -> unanswered call + follow-up -> connected call (valid
 *   contact) -> requirement sheet -> design request -> visit booking -> quotation with discount -> State Head approval
 *   -> send -> customer accepts -> Customer PO -> order -> proforma -> payment report -> Accounts verification ->
 *   State Head confirmation -> Accounts clearance -> Production release -> responsibility hand-over.
 * Part B (side workflows): duplicate prevention, language-barrier reassignment, wrong number -> Inside Sales verification,
 *   AMC + spares referrals, expenses, performance, notifications, attendance, Super Admin settings, IT monitoring,
 *   permission refusals.
 * Part C (browser): every Sales Engineer sidebar item, the customer card of the journey enquiry, and the receiving
 *   screens of the other panels; console errors / failed API calls recorded; screenshots to QA_SHOT_DIR.
 *
 * The script never stops at a failed step: each step records PASS / FAIL / INFO with the actual response, so the audit
 * report can list what works and what does not. Results JSON: AUDIT_JSON (default: next to the screenshots).
 */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const net = require('node:net');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'se-e2e-audit', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const SHOTS = process.env.QA_SHOT_DIR || path.join(os.tmpdir(), `se-audit-shots-${process.pid}`);
const OUT = process.env.AUDIT_JSON || path.join(SHOTS, 'se-audit-results.json');
const results = [];
let area = 'setup';
function rec(status, name, detail = '') {
  results.push({ area, status, name, detail: String(detail || '').slice(0, 600) });
  console.log(`${status}: [${area}] ${name}${detail ? ` - ${String(detail).slice(0, 260)}` : ''}`);
}
const check = (name, ok, detail) => rec(ok ? 'PASS' : 'FAIL', name, detail);
const info = (name, detail) => rec('INFO', name, detail);
const J = JSON.stringify;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const today = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
const plusDays = (d) => new Date(Date.now() + 5.5 * 3600000 + d * 86400000).toISOString().slice(0, 10);
let server;
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '2h' }); };
async function api(method, route, uid, body) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'content-type': 'application/json' }, body: body === undefined ? undefined : J(body) });
  let data = {}; try { data = await res.json(); } catch (_) { data = {}; }
  return { status: res.status, body: data };
}
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
async function multipart(route, uid, fields, fileField, fileName) {
  const form = new FormData(); Object.entries(fields).forEach(([k, v]) => form.append(k, String(v)));
  if (fileField) form.append(fileField, new Blob([PNG], { type: 'image/png' }), fileName);
  const res = await fetch(`${server.baseUrl}/api${route}`, { method: 'POST', headers: { Cookie: `tp_token=${tokenFor(uid)}` }, body: form });
  let data = {}; try { data = await res.json(); } catch (_) { data = {}; }
  return { status: res.status, body: data };
}
const notice = (uid, like) => db.prepare('SELECT type, title FROM notifications WHERE user_id = ? AND (entity_id LIKE ? OR title LIKE ? OR message LIKE ?) ORDER BY id DESC').all(uid, `%${like}%`, `%${like}%`, `%${like}%`);
const lead = (id) => db.prepare('SELECT * FROM leads WHERE id = ?').get(id);
const short = (r) => `${r.status} ${J(r.body).slice(0, 200)}`;
async function step(name, fn) { try { await fn(); } catch (e) { rec('FAIL', name, `script error: ${e.message}`); } }

/* ------------------------------------------------------------------ browser */
let chrome; let ws; let nextId = 0; const pending = new Map(); let problems = [];
const freePort = () => new Promise((ok) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
function cdp(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout ${method}`)); }, 30000);
    pending.set(id, (m) => { clearTimeout(t); if (m.error) reject(new Error(J(m.error))); else resolve(m.result); });
    ws.send(J({ id, method, params }));
  });
}
async function ev(expression) {
  const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result?.value;
}
async function waitFor(fn, label, timeout = 20000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) { /* retry */ } await sleep(200); }
  throw new Error(`Timed out waiting for ${label}`);
}
async function shot(name) {
  fs.mkdirSync(SHOTS, { recursive: true });
  await ev(`(() => { const b = document.querySelector('button[data-a="0"]'); if (b && b.offsetParent) b.click(); return true; })()`).catch(() => {});
  await sleep(250);
  const { data } = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SHOTS, name), Buffer.from(data, 'base64'));
}
async function loginAs(uid) {
  await cdp('Page.navigate', { url: 'about:blank' }); await sleep(200);
  await cdp('Network.clearBrowserCookies');
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(uid), httpOnly: true, sameSite: 'Lax' });
  problems = [];
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => ev('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'CRM loaded', 45000);
  await sleep(1200);
  for (let i = 0; i < 10; i += 1) { if (await ev(`(() => { const b = document.querySelector('button[data-a="0"]'); if (b && b.offsetParent) { b.click(); return true; } return false; })()`)) break; await sleep(150); }
}
const text = (sel) => ev(`(() => { const e = document.querySelector(${J(sel)}); return e ? e.innerText : ''; })()`);
const realProblems = () => [...new Set(problems.filter((p) => !/favicon|\/api\/notifications\/stream/.test(p)))];

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now();
  const ins = db.prepare(`INSERT INTO users (name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,created_at,languages,availability_status)
    VALUES (?,?,'test-only','staff',?,?,?,?,1,0,?,?, 'Active')`);
  const IS = Number(ins.run('Audit Inside Sales', 'audit-is@audit.test', 'inside_sales', 'state_wise', 'Karnataka', 'Karnataka', now, 'English').lastInsertRowid);
  const SM = Number(ins.run('Audit Sales Manager KA', 'audit-sm@audit.test', 'sales_manager', 'state_wise', 'Karnataka', 'Karnataka', now, 'English').lastInsertRowid);
  const IT = Number(ins.run('Audit IT Administrator', 'audit-it@audit.test', 'crm_admin', 'all_india', null, null, now, 'English').lastInsertRowid);
  const AMC = Number(ins.run('Audit AMC Coordinator KA', 'audit-amc@audit.test', 'amc_coordinator', 'state_wise', 'Karnataka', 'Karnataka', now, 'English').lastInsertRowid);
  const STORES = Number(ins.run('Audit Stores', 'audit-stores@audit.test', 'purchase_stores', 'all_india', null, null, now, 'English').lastInsertRowid);
  const SE = users.rajesh; const SH = users.shKA; const SA = users.admin; const ACC = users.accounts; const PROD = users.production; const SH_TN = users.shTN;
  const SE2 = Number(ins.run('Audit Engineer Kannada', 'audit-se2@audit.test', 'sales_engineer', 'self_leads_only', 'Karnataka', 'Karnataka', now, 'English, Kannada').lastInsertRowid);
  const SE_OFF = Number(ins.run('Audit Engineer Not Checked In', 'audit-se3@audit.test', 'sales_engineer', 'self_leads_only', 'Karnataka', 'Karnataka', now, 'English').lastInsertRowid);
  // Only the audit engineers receive Karnataka enquiries (fixture engineers switched off in this throw-away DB only).
  db.prepare("UPDATE users SET is_active = 0 WHERE tier = 'sales_engineer' AND state = 'Karnataka' AND id NOT IN (?, ?, ?)").run(SE, SE2, SE_OFF);
  db.prepare("UPDATE users SET languages = 'English, Hindi' WHERE id = ?").run(SE);
  db.prepare('UPDATE users SET manager_id = ? WHERE id IN (?, ?, ?)').run(SM, SE, SE2, SE_OFF); // reporting line: the Sales Manager's team
  db.prepare("UPDATE users SET state = 'Karnataka', branch = 'Karnataka' WHERE id = ?").run(PROD);
  tb.checkInToday(db, [IS, SM, SE, SE2, SH, ACC, PROD, AMC, STORES, IT]);
  db.prepare(`INSERT INTO product_price_list (product_code,product_name,category,base_selling_price,purchase_cost,min_margin_pct,gst_pct,is_active,created_at)
    VALUES ('AUDIT-M1','Audit Pouch Packing Machine','Packaging Machinery',500000,200000,5,18,1,?)`).run(now);
  db.prepare(`INSERT INTO spare_parts (id,name,sku,unit,stock_qty,reorder_level,unit_price,created_at) VALUES ('SP-AUDIT-1','Audit sealing jaw','AU-01','pcs',5,1,1200,?)`).run(now);

  server = await tb.startTestServer({ timeoutMs: 120000, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
  require('../services/finance-panel').ensure();
  db.prepare("INSERT INTO fin_bank_accounts (label, bank_name, account_no, ifsc, status, created_by, created_at) VALUES ('Audit test account', 'Test Bank', '998877665544', 'TEST0009876', 'active', ?, ?)").run(ACC, Date.now());

  /* ================================================================ A. continuous journey */
  area = 'A1 Inside Sales assignment';
  let L1;
  await step('Inside Sales creates an enquiry; it is auto-assigned and the engineer is told', async () => {
    const r = await api('POST', '/leads', IS, { name: 'Audit Buyer One', company: 'Audit Foods One', phone: '9876501001', email: 'one@audit.test', source: 'Website / Forms', product: 'Audit Pouch Packing Machine', state: 'Karnataka', city: 'Mysuru', notes: 'Audit journey enquiry' });
    L1 = r.body.id;
    let l = L1 && lead(L1);
    if (l && !l.owner_id) { require('../services/auto-assign').runAutoAssignSweep({ force: true }); l = lead(L1); }
    check('enquiry created and auto-assigned to a checked-in Karnataka engineer', r.status === 201 && l && [SE, SE2].includes(Number(l.owner_id)), `${r.status} id=${L1} owner=${l && l.owner_id}`);
    check('engineer receives the new-enquiry notice', l && notice(l.owner_id, L1).length > 0, J(l && notice(l.owner_id, L1).map((n) => n.type)));
    check('the engineer who has not checked in was not chosen', l && Number(l.owner_id) !== SE_OFF, `owner=${l && l.owner_id}`);
    check('first-contact timer started (deadline recorded)', !!db.prepare("SELECT 1 FROM lead_first_contact_sla_cycles WHERE lead_id=? AND status='active'").get(L1) || !!(l && l.sla_deadline), '');
    if (l && Number(l.owner_id) !== SE) { db.prepare('UPDATE leads SET owner_id=? WHERE id=?').run(SE, L1); info('journey continues with the main audit engineer (fixture alignment, isolated DB only)', `was ${l.owner_id}`); }
  });
  await step('duplicate enquiry (same phone) is not created twice', async () => {
    const r = await api('POST', '/leads', IS, { name: 'Audit Buyer One again', phone: '9876501001', source: 'Website / Forms', state: 'Karnataka', city: 'Mysuru', product: 'Audit Pouch Packing Machine' });
    const n = db.prepare("SELECT COUNT(*) n FROM leads WHERE phone LIKE '%9876501001%'").get().n;
    const flagged = db.prepare("SELECT COUNT(*) n FROM lead_duplicate_flags WHERE lead_id=? OR matched_lead_id=?").get(r.body.id || '', L1);
    check('second enquiry with the same phone is refused or flagged as a possible duplicate', r.status === 409 || (flagged && flagged.n > 0) || n === 1, `${short(r)} leadsWithPhone=${n} flags=${flagged && flagged.n}`);
  });

  area = 'A2 Calling and outcomes';
  await step('an engineer who has not checked in cannot log a call', async () => {
    db.prepare('UPDATE leads SET owner_id=? WHERE id=?').run(SE_OFF, L1);
    const r = await api('POST', `/leads/${L1}/call-log`, SE_OFF, { direction: 'Outgoing', disposition: 'interested', remarks: 'should be refused' });
    db.prepare('UPDATE leads SET owner_id=? WHERE id=?').run(SE, L1);
    check('call refused until the engineer checks in', r.status >= 400 && r.status < 500, short(r));
  });
  // 18 Dec 2026 (owner): after an unanswered call the CRM sets the next try itself (office hours) when no time is chosen;
  // the stage stays and it is not a contact. (Before, a missing call-back time was refused.)
  await step('unanswered call (ringing, no response) gets a next try and keeps the first-contact timer', async () => {
    const r0 = await api('POST', `/leads/${L1}/call-log`, SE, { direction: 'Outgoing', disposition: 'rnr', remarks: 'No answer' });
    check('unanswered outcome without a callback time: the CRM sets the next try, the stage stays', r0.status === 201 && r0.body.next_try_automatic === true && Number(lead(L1).callback_at) > Date.now() && ['new', 'assigned'].includes(lead(L1).status), short(r0));
    const r = await api('POST', `/leads/${L1}/call-log`, SE, { direction: 'Outgoing', disposition: 'rnr', remarks: 'No answer', callback_at: new Date(Date.now() + 3 * 3600000).toISOString() });
    const l = lead(L1);
    check('unanswered call saved with a callback', r.status < 300 && !!l.callback_at, `${short(r)} callback=${l.callback_at}`);
    check('unanswered call is not a valid customer contact (first_valid_contact_at empty)', !l.first_valid_contact_at, `first_valid_contact_at=${l.first_valid_contact_at}`);
  });
  await step('connected call records the valid first contact', async () => {
    const r = await api('POST', `/leads/${L1}/call-log`, SE, { direction: 'Outgoing', disposition: 'interested', remarks: 'Connected; customer explained the requirement' });
    const l = lead(L1);
    check('connected call saved; valid contact time set; status moves from assigned', r.status < 300 && !!l.first_valid_contact_at && l.status !== 'assigned', `${short(r)} status=${l.status} valid=${l.first_valid_contact_at}`);
    const cyc = db.prepare('SELECT status FROM lead_first_contact_sla_cycles WHERE lead_id=? ORDER BY id DESC').get(L1);
    info('first-contact cycle after the connected call', cyc ? cyc.status : 'no cycle (sweep not run yet)');
  });

  area = 'A3 Requirement, design, visit';
  await step('requirement sheet (technical data) saved and completed', async () => {
    const r1 = await api('POST', `/leads/${L1}/technical-data`, SE, { technical_input: 'VFFS pouch machine', status: 'completed' });
    check('completing with mandatory fields missing is refused', r1.status === 400, short(r1));
    const r = await api('POST', `/leads/${L1}/technical-data`, SE, { technical_input: 'VFFS pouch machine, 3-side seal', product_sample_details: 'Rice 1 kg', pouch_type: 'Pillow pouch', capacity_requirement: '40 packs/min', status: 'completed' });
    check('requirement sheet completed by the engineer', r.status < 300, short(r));
    const isTry = await api('POST', `/leads/${L1}/technical-data`, IS, { technical_input: 'Inside Sales must not edit', status: 'draft' });
    check('Inside Sales cannot change technical requirements', isTry.status === 403, short(isTry));
  });
  await step('design request goes to the designer', async () => {
    const r = await api('POST', '/design-requests', SE, { lead_id: L1, requirement_note: 'Custom forming collar for 1 kg rice pillow pouch, 40 packs per minute', priority: 'normal' });
    const row = r.body.id ? db.prepare('SELECT * FROM design_requests WHERE id=?').get(r.body.id) : null;
    check('design request created and assigned', r.status === 201 && row && !!row.assigned_to, `${short(r)} assigned_to=${row && row.assigned_to}`);
    const dup = await api('POST', '/design-requests', SE, { lead_id: L1, requirement_note: 'Second open request for the same customer should be refused' });
    check('a second open design request for the same enquiry is refused', dup.status >= 400, short(dup));
  });
  await step('site visit booked', async () => {
    const r = await api('POST', '/field-assign/visit-request', SE, { lead_id: L1, location: '12.30, 76.65', scheduled_date: plusDays(1), scheduled_time: '11:00', purpose: 'Machine demo and site study' });
    check('visit request accepted', r.status < 300, short(r));
  });

  area = 'A4 Quotation and discount';
  let Q;
  await step('quotation with 5% discount goes to the State Head', async () => {
    const r = await api('POST', '/quotations', SE, { lead_id: L1, discount_reason: 'Customer volume request', valid_till: plusDays(30), items: [{ product_code: 'AUDIT-M1', item_name: 'Audit Pouch Packing Machine', quantity: 1, discount_pct: 5 }] });
    Q = r.body.id || (r.body.quotation && r.body.quotation.id);
    const q = Q && db.prepare('SELECT * FROM quotations WHERE id=?').get(Q);
    check('quotation created; discount above the engineer limit waits for the State Head', r.status === 201 && q && q.approval_status === 'pending' && q.required_approver_tier === 'state_head', `${short(r)} ${q && q.approval_status}/${q && q.required_approver_tier}`);
    check('State Head is notified of the discount request', notice(SH, Q || 'none').length > 0, J(notice(SH, Q || 'none').map((n) => n.type)));
    const send0 = await api('POST', `/quotations/${Q}/send`, SE, { channel: 'Email' });
    check('a quotation waiting for approval cannot be sent', send0.status >= 400, short(send0));
    const self = await api('POST', `/quotations/${Q}/discount-decision`, SE, { action: 'approved', reason: 'Engineer approving own discount' });
    check('the engineer cannot approve their own discount', self.status === 403, short(self));
    const wrong = await api('POST', `/quotations/${Q}/discount-decision`, SH_TN, { action: 'approved', reason: 'Other state must not approve' });
    check('a State Head of another state cannot approve', wrong.status === 403, short(wrong));
    const ok = await api('POST', `/quotations/${Q}/discount-decision`, SH, { action: 'approved', reason: 'Approved for the audit journey' });
    const q2 = db.prepare('SELECT approval_status FROM quotations WHERE id=?').get(Q);
    check('Karnataka State Head approves; engineer told', ok.status === 200 && q2.approval_status === 'approved' && notice(SE, Q).length > 0, `${short(ok)} ${q2.approval_status}`);
  });
  await step('small discount within the engineer limit needs no approval', async () => {
    const r = await api('POST', '/leads', IS, { name: 'Audit Buyer Small', company: 'Audit Small Discount', phone: '9876501002', source: 'Website / Forms', product: 'Audit Pouch Packing Machine', state: 'Karnataka', city: 'Bengaluru' });
    const id = r.body.id; if (id) db.prepare("UPDATE leads SET owner_id=?, status='contacted', assigned_at=? WHERE id=?").run(SE, Date.now(), id);
    const q = await api('POST', '/quotations', SE, { lead_id: id, valid_till: plusDays(30), items: [{ product_code: 'AUDIT-M1', item_name: 'Audit Pouch Packing Machine', quantity: 1, discount_pct: 2 }] });
    const row = q.body.id && db.prepare('SELECT approval_status FROM quotations WHERE id=?').get(q.body.id);
    check('2% discount: no approval needed', q.status === 201 && row && ['not_required', 'approved', 'none', null, ''].includes(row.approval_status), `${short(q)} approval=${row && row.approval_status}`);
  });

  area = 'A5 Customer acceptance, PO, order';
  let ORDER;
  await step('send, customer accepts, PO creates the order', async () => {
    const s = await api('POST', `/quotations/${Q}/send`, SE, { channel: 'Email' });
    check('approved quotation sent (recorded; nothing actually e-mailed in this test)', s.status < 300, short(s));
    const a = await api('POST', `/quotations/${Q}/customer-response`, SE, { outcome: 'Accepted', channel: 'Email', notes: 'Customer accepts' });
    check('customer acceptance recorded', a.status === 200, short(a));
    const pos = await api('GET', '/quotations/customer-pos', SE);
    check('accepted quotation waits in the Customer PO list', (pos.body.items || []).some((i) => i.quotation_id === Q), `${pos.status} items=${(pos.body.items || []).length}`);
    const amount = Number(db.prepare('SELECT total_amount FROM quotations WHERE id=?').get(Q).total_amount);
    const po = await multipart(`/quotations/${Q}/customer-po`, SE, { po_number: 'AUDIT-PO-001', po_date: today(), po_amount: amount, channel: 'Email', payment_terms: 'Advance before production', delivery_date: plusDays(45), note: 'Audit PO' }, 'po_file', 'audit-po.png');
    const o = db.prepare('SELECT * FROM orders WHERE quote_id=?').get(Q); ORDER = o && o.id;
    check('Customer PO creates the order; Accounts told', po.status === 201 && !!ORDER && notice(ACC, ORDER || 'none').length > 0, `${short(po)} order=${ORDER}`);
    const po2 = await multipart(`/quotations/${Q}/customer-po`, SE, { po_number: 'AUDIT-PO-001', po_date: today(), po_amount: amount, channel: 'Email' }, 'po_file', 'audit-po.png');
    check('recording the same PO again does not create a second order', db.prepare('SELECT COUNT(*) n FROM orders WHERE quote_id=?').get(Q).n === 1 && po2.body.order_created !== true, short(po2));
    info('the repeated PO upload is accepted and kept as PO history (not refused)', short(po2));
    const mism = await api('GET', `/orders/${ORDER}`, SE);
    check('engineer can open the order', mism.status === 200, String(mism.status));
  });
  await step('proforma invoice', async () => {
    const pi = await api('POST', '/proforma-invoices', SE, { quotation_id: Q, consignee: 'Audit Foods One, Mysuru, Karnataka' });
    check('engineer issues the proforma after the PO', pi.status === 201, short(pi));
  });

  area = 'A6 Payment, Accounts, release, hand-over';
  await step('Super Admin sets the responsibility hand-over rule (advance; remaining payment to Accounts)', async () => {
    const r = await api('PUT', '/sales-handover/settings', SA, { completion: 'advance', remaining_owner: 'accounts', reason: 'Audit: hand over after the advance' });
    check('hand-over rule saved by the Super Admin', r.status === 200, short(r));
    const se = await api('PUT', '/sales-handover/settings', SE, { completion: 'full' });
    check('engineer cannot change the hand-over rule', se.status === 403, short(se));
  });
  await step('payment reported, verified by Accounts, order released by Production', async () => {
    const amount = Number(db.prepare('SELECT total_amount FROM quotations WHERE id=?').get(Q).total_amount);
    const early = await api('POST', `/orders/${ORDER}/financial-clearance`, ACC, { note: 'too early' });
    check('Accounts cannot clear before the advance is verified', early.status === 409, short(early));
    const rep = await multipart(`/collections/orders/${ORDER}/payments`, SE, { amount: Math.round(amount * 0.3), payment_method: 'NEFT', reference_number: 'UTR-AUDIT-001', payment_date: today(), notes: 'Advance' }, 'proof', 'audit-proof.png');
    const rid = rep.body.report_id;
    check('engineer reports the advance with proof; Accounts told', rep.status === 201 && !!rid && notice(ACC, rid || 'none').length > 0, short(rep));
    const dupRep = await multipart(`/collections/orders/${ORDER}/payments`, SE, { amount: Math.round(amount * 0.3), payment_method: 'NEFT', reference_number: 'UTR-AUDIT-001', payment_date: today(), notes: 'Same UTR again' }, 'proof', 'audit-proof.png');
    check('the same payment reference cannot be reported twice', dupRep.status >= 400, short(dupRep));
    const seVerify = await api('POST', `/collections/reports/${rid}/review`, SE, { decision: 'verify', note: 'self' });
    check('engineer cannot verify a payment', seVerify.status === 403, short(seVerify));
    const v = await api('POST', `/collections/reports/${rid}/review`, ACC, { decision: 'verify', note: 'Matched the test statement' });
    check('Accounts verifies the advance', v.status === 200, short(v));
    // D1 (13 Dec 2026, rule changed): no confirmation without a payment plan; the order and its PO stay as they are.
    const noPlan = await api('POST', `/orders/${ORDER}/confirm`, SH, {});
    check('no payment plan: the confirmation is refused (409 PAYMENT_PLAN_REQUIRED) and the engineer is told', noPlan.status === 409 && noPlan.body.code === 'PAYMENT_PLAN_REQUIRED' && notice(SE, ORDER).some((n) => n.type === 'payment_plan_needed'), short(noPlan));
    const setPlan = await api('PUT', `/collections/orders/${ORDER}/plan`, SE, { instalments: [{ label: 'Advance', pct: 30, due_type: 'date', due_date: today() }, { label: 'Before dispatch', pct: 70, due_type: 'milestone', milestone: 'dispatch' }] });
    check('engineer sets the plan (30% advance, 70% before dispatch)', setPlan.status === 200, short(setPlan));
    const c = await api('POST', `/orders/${ORDER}/confirm`, SH, {});
    check('State Head confirms the order', c.status === 200, short(c));
    const cl = await api('POST', `/orders/${ORDER}/financial-clearance`, ACC, { note: 'Advance matched' });
    check('Accounts gives the financial clearance', cl.status === 200, short(cl));
    const seStage = await api('PATCH', `/orders/${ORDER}`, SE, { stage: 'Production & Dispatch' });
    check('engineer cannot release the order to production', seStage.status === 403, short(seStage));
    for (const item of ['technical_questionnaire', 'machine_approval', 'layout_approval', 'utility_confirmation', 'drawing_approval', 'customer_signoff', 'engineering_freeze']) await api('PATCH', `/orders/${ORDER}/approvals/${item}`, PROD, { status: 'approved', notes: `audit ${item}` });
    const rel = await api('PATCH', `/orders/${ORDER}`, PROD, { stage: 'Production & Dispatch' });
    check('Production releases the order (authorised release)', rel.status === 200 && db.prepare('SELECT stage FROM orders WHERE id=?').get(ORDER).stage === 'Production & Dispatch', short(rel));
    const rem = await api('GET', '/sales-handover/remaining', ACC);
    const hs = (() => { try { return require('../services/sales-handover').status(db.prepare('SELECT * FROM orders WHERE id=?').get(ORDER)); } catch (e) { return { error: e.message }; } })();
    check('plan set after the advance was verified: the hand-over happens at once and Accounts owns the remaining payment', (rem.body.items || rem.body.orders || []).some((x) => (x.order_id || x.id) === ORDER) || (hs && (hs.complete || hs.handed_over)), `${short(rem)} status=${J(hs).slice(0, 200)}`);
  });

  await step('order WITH a payment plan: advance verified -> responsibility handed over to Accounts', async () => {
    const r0 = await api('POST', '/leads', IS, { name: 'Audit Planned Buyer', company: 'Audit Planned Foods', phone: '9876501009', source: 'Website / Forms', product: 'Audit Pouch Packing Machine', state: 'Karnataka', city: 'Bengaluru' });
    const id = r0.body.id; db.prepare("UPDATE leads SET owner_id=?, status='contacted', assigned_at=? WHERE id=?").run(SE, Date.now(), id);
    const q = await api('POST', '/quotations', SE, { lead_id: id, valid_till: plusDays(30), items: [{ product_code: 'AUDIT-M1', item_name: 'Audit Pouch Packing Machine', quantity: 1, discount_pct: 0 }] });
    const qid = q.body.id; await api('POST', `/quotations/${qid}/send`, SE, { channel: 'Email' });
    await api('POST', `/quotations/${qid}/customer-response`, SE, { outcome: 'Accepted', channel: 'Email', notes: 'ok' });
    const amt = Number(db.prepare('SELECT total_amount FROM quotations WHERE id=?').get(qid).total_amount);
    await multipart(`/quotations/${qid}/customer-po`, SE, { po_number: 'AUDIT-PO-002', po_date: today(), po_amount: amt, channel: 'Email', payment_terms: '30% advance, 70% before dispatch' }, 'po_file', 'po2.png');
    const o2 = db.prepare('SELECT id FROM orders WHERE quote_id=?').get(qid); const O2 = o2 && o2.id;
    const plan = await api('PUT', `/collections/orders/${O2}/plan`, SE, { instalments: [{ label: 'Advance', pct: 30, due_type: 'date', due_date: today() }, { label: 'Before dispatch', pct: 70, due_type: 'date', due_date: plusDays(40) }] });
    check('engineer sets the payment plan (30% advance, 70% before dispatch)', plan.status < 300, short(plan));
    const rep2 = await multipart(`/collections/orders/${O2}/payments`, SE, { amount: Math.round(amt * 0.3), payment_method: 'NEFT', reference_number: 'UTR-AUDIT-002', payment_date: today(), notes: 'Advance' }, 'proof', 'p2.png');
    await api('POST', `/collections/reports/${rep2.body.report_id}/review`, ACC, { decision: 'verify', note: 'Matched' });
    const hs = require('../services/sales-handover').status(db.prepare('SELECT * FROM orders WHERE id=?').get(O2));
    const rem = await api('GET', '/sales-handover/remaining', ACC);
    check('advance verified: responsibility complete, remaining payment owned by Accounts', hs.completed && hs.handed_over && (rem.body.items || []).some((x) => (x.order_id || x.id) === O2), `status=${J(hs).slice(0, 220)} remaining=${(rem.body.items || []).length}`);
  });

  /* ================================================================ B. side workflows */
  area = 'B1 Language barrier';
  await step('language barrier hands the enquiry to a speaker of the language', async () => {
    const r0 = await api('POST', '/leads', IS, { name: 'Audit Kannada Buyer', company: 'Audit Kannada Foods', phone: '9876501003', source: 'Website / Forms', product: 'Audit Pouch Packing Machine', state: 'Karnataka', city: 'Mysuru' });
    const id = r0.body.id; db.prepare("UPDATE leads SET owner_id=?, status='assigned', assigned_at=? WHERE id=?").run(SE, Date.now(), id);
    const r = await api('POST', `/leads/${id}/language-handover`, SE, { language: 'Kannada', note: 'Customer speaks Kannada only' });
    const l = lead(id);
    check('handover to the Kannada-speaking engineer (not back to the same engineer)', r.status < 300 && Number(l.owner_id) === SE2, `${short(r)} owner=${l.owner_id}`);
    check('new engineer told', notice(SE2, id).length > 0, J(notice(SE2, id).map((n) => n.type)));
    const r2 = await api('POST', `/leads/${id}/language-handover`, SE2, { language: 'Bengali', note: 'Customer prefers Bengali' });
    const l2 = lead(id);
    info('no Bengali speaker available', `${short(r2)} owner=${l2.owner_id}`);
  });
  area = 'B2 Wrong number';
  await step('wrong number goes to Inside Sales for verification', async () => {
    const r0 = await api('POST', '/leads', IS, { name: 'Audit Wrong Number', company: 'Audit WN Foods', phone: '9876501004', source: 'Website / Forms', product: 'Audit Pouch Packing Machine', state: 'Karnataka', city: 'Mysuru' });
    const id = r0.body.id; db.prepare("UPDATE leads SET owner_id=?, status='assigned', assigned_at=? WHERE id=?").run(SE, Date.now(), id);
    const r = await api('POST', `/leads/${id}/call-log`, SE, { direction: 'Outgoing', disposition: 'wrong_number', remarks: 'Person said wrong number' });
    const l = lead(id);
    check('wrong number recorded; enquiry stays open (not lost)', r.status < 300 && !['lost', 'closed'].includes(l.status), `${short(r)} status=${l.status}`);
    const desk = await api('GET', '/enquiry-desk?queue=number&per_page=50', IS);
    const inQ = (desk.body.items || []).some((x) => x.id === id || (x.lead && x.lead.id === id));
    check('Inside Sales "Number to verify" queue lists it', inQ, `${desk.status} count=${desk.body.counts && desk.body.counts.number}`);
    check('wrong number is not a valid first contact', !l.first_valid_contact_at, String(l.first_valid_contact_at));
    const conf = await api('POST', `/enquiry-desk/leads/${id}/number-confirmed`, IS, { note: 'Checked with the customer by e-mail: number is correct' });
    info('Inside Sales confirms the number', short(conf));
  });
  area = 'B3 Follow-up reminders';
  await step('follow-up task and reminders', async () => {
    const t = db.prepare("SELECT * FROM tasks WHERE lead_id=? AND status IN ('open','scheduled') ORDER BY created_at DESC").all(L1);
    info('tasks on the journey enquiry', J(t.map((x) => ({ type: x.type, due: x.due_date, status: x.status }))));
    const sla = require('../services/lead-first-contact-sla');
    const r0 = await api('POST', '/leads', IS, { name: 'Audit Silent Buyer', company: 'Audit Silent Foods', phone: '9876501005', source: 'Website / Forms', product: 'Audit Pouch Packing Machine', state: 'Karnataka', city: 'Mysuru' });
    const id = r0.body.id; const at = Date.now() - 6 * 3600000;
    db.prepare("UPDATE leads SET owner_id=?, status='assigned', assigned_at=?, sla_hours=4, sla_deadline=NULL WHERE id=?").run(SE, at, id);
    db.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES('first_contact_ladder_since',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(String(Date.now() - 86400000), Date.now());
    sla.runSweep(Date.now());
    const ev2 = db.prepare('SELECT event_type, recipient_id FROM lead_first_contact_sla_events WHERE lead_id=?').all(id);
    check('missed first contact: engineer told, escalated (State Head) without changing the owner', ev2.some((e) => e.recipient_id === SE) && ev2.some((e) => e.recipient_id === SH) && Number(lead(id).owner_id) === SE, J(ev2));
    const mon = await api('GET', '/first-contact/followups?tab=overdue', SM);
    check('Sales Manager sees it in Overdue first contact', (mon.body.rows || []).some((x) => x.lead_id === id), `${mon.status} rows=${(mon.body.rows || []).length}`);
  });
  area = 'B4 AMC and spares referrals';
  await step('AMC request and spares request from the engineer', async () => {
    const a = await api('POST', '/amc/requests', SE, { order_id: ORDER, coverage: 'comprehensive', visits_per_year: 4, duration_months: 12, amc_value: 60000, notes: 'Customer asked for AMC' });
    check('AMC request created; AMC coordinator of the state told', a.status < 300 && !!a.body.id && notice(AMC, a.body.id).length > 0, `${short(a)} amcNotices=${a.body.id ? notice(AMC, a.body.id).length : 0} sent_to=${a.body.sent_to}`);
    const a2 = await api('POST', '/amc/requests', SE, { order_id: ORDER });
    check('a second open AMC request for the same order is refused', a2.status >= 400, short(a2));
    const s = await api('POST', '/spares/requests', SE, { order_id: ORDER, part_id: 'SP-AUDIT-1', qty: 2, notes: 'Customer wants spare jaws' });
    const sn = db.prepare("SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND type = 'spare_request_new'").get(STORES).n;
    check('spares request created; Stores told', s.status < 300 && sn > 0, `${short(s)} storesNotices=${sn}`);
  });
  area = 'B5 Expenses';
  await step('expense claim and approval', async () => {
    const r = await api('POST', '/expenses', SE, { visit_date: today(), category: 'Fuel', amount: 850, notes: 'Audit site visit Mysuru', lead_id: L1, route_start: 'Bengaluru office', route_destination: 'Mysuru', distance_km: 145 });
    check('engineer submits an expense', r.status < 300, short(r));
    const bad = await api('POST', '/expenses', SE, { category: 'Fuel', amount: -50 });
    check('negative amount refused', bad.status === 400, short(bad));
    const id = r.body.id || (r.body.expense && r.body.expense.id);
    const selfOk = id ? await api('PATCH', `/expenses/${id}/status`, SE, { status: 'approved' }) : { status: 0, body: {} };
    check('engineer cannot approve their own expense', selfOk.status === 403, short(selfOk));
  });
  area = 'B6 Performance, notifications, attendance';
  await step('performance figures', async () => {
    const p = await api('GET', '/portal/sales-engineer/summary', SE);
    info('engineer summary endpoint', short(p));
    const t = await api('GET', '/reports/employee-performance', SE);
    info('employee performance report as engineer', `${t.status}`);
    const sm = await api('GET', '/sales-manager/performance', SM);
    check('Sales Manager performance includes the audit engineer', sm.status === 200 && J(sm.body).includes('Rajesh'), `${sm.status} ${J(sm.body).slice(0, 160)}`);
  });
  await step('notifications for the engineer', async () => {
    const n = await api('GET', '/notifications', SE);
    const items = n.body.items || n.body.notifications || (Array.isArray(n.body) ? n.body : []);
    const types = [...new Set(items.map((x) => x.type))];
    check('engineer notification list loads and holds the journey notices', n.status === 200 && items.length > 0, `${n.status} types=${types.join(',')}`);
  });
  await step('attendance is own-only and check-in is required for calls', async () => {
    const a = await api('GET', '/attendance', SE);
    const ids = [...new Set((Array.isArray(a.body) ? a.body : []).map((r) => r.user_id))];
    check('engineer sees only their own attendance', a.status === 200 && ids.every((x) => x === SE), `${a.status} users=${ids}`);
    const o = await api('GET', `/attendance?user_id=${SE2}`, SE);
    check('engineer cannot read another engineer\'s attendance', o.status === 403, short(o));
  });
  area = 'B7 Super Admin and IT';
  await step('Super Admin configuration screens reachable; engineer refused', async () => {
    for (const [route, label] of [['/sales-handover/settings', 'hand-over rule'], ['/design-requests/settings', 'design request settings'], ['/first-contact/config', 'first-contact SLA rules']]) {
      const r = await api('GET', route, SA); info(`Super Admin reads ${label}`, `${r.status}`);
    }
    const se = await api('PUT', '/first-contact/config', SE, { enabled: true });
    check('engineer cannot change SLA rules', se.status === 403, short(se));
  });
  await step('IT Administrator monitoring for the Sales Engineer panel', async () => {
    const list = await api('GET', '/it-admin/automation/panels', IT);
    const p = (list.body.panels || []).find((x) => /Sales Engineer/i.test(x.name || ''));
    check('IT dropdown lists the Sales Engineer panel', !!p, `${list.status} ${J(p || {})}`);
    info('Sales Engineer panel automation monitoring connected?', p ? (p.monitored ? 'yes' : 'no - "not connected yet"') : 'panel not listed');
  });
  area = 'B8 Permissions and data scope';
  await step('engineer data scope', async () => {
    const r0 = await api('POST', '/leads', IS, { name: 'Audit Other Engineer Buyer', company: 'Audit Other Foods', phone: '9876501006', source: 'Website / Forms', product: 'Audit Pouch Packing Machine', state: 'Karnataka', city: 'Bengaluru' });
    const id = r0.body.id; db.prepare("UPDATE leads SET owner_id=?, status='assigned', assigned_at=? WHERE id=?").run(SE2, Date.now(), id);
    const g = await api('GET', `/leads/${id}`, SE);
    check('engineer cannot open another engineer\'s enquiry', g.status === 403 || g.status === 404, short(g));
    const c = await api('POST', `/leads/${id}/call-log`, SE, { direction: 'Outgoing', disposition: 'interested', remarks: 'not mine' });
    check('engineer cannot log a call on another engineer\'s enquiry', c.status === 403 || c.status === 404, short(c));
    const list = await api('GET', '/leads', SE);
    const rows = Array.isArray(list.body) ? list.body : list.body.leads || list.body.items || [];
    check('engineer lead list holds only own enquiries', rows.every((l) => Number(l.owner_id) === SE), `${list.status} rows=${rows.length} owners=${[...new Set(rows.map((l) => l.owner_id))]}`);
    const isCall = await api('POST', `/leads/${L1}/call-log`, IS, { direction: 'Outgoing', disposition: 'interested', remarks: 'Inside Sales must not call' });
    check('Inside Sales cannot log customer calls', isCall.status === 403, short(isCall));
  });

  /* ================================================================ C. browser walk */
  area = 'C Browser: Sales Engineer screens';
  const cport = await freePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,900', `--remote-debugging-port=${cport}`, `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'se-audit-chrome-'))}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${cport}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome page', 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const rr = pending.get(m.id); pending.delete(m.id); rr(m); return; }
    if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 200)}`);
    else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push(`console: ${(m.params.args || []).map((a) => a.value || a.description || '').join(' ').slice(0, 200)}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.url.startsWith(server.baseUrl)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '')}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  await loginAs(SE);
  await shot('se-00-landing.png');
  const menu = await ev(`[...document.querySelectorAll('.nav-item[data-view]')].filter((b) => getComputedStyle(b).display !== 'none' && b.offsetParent !== null).map((b) => ({ view: b.dataset.view, label: (b.innerText || b.title || '').trim().replace(/\\s+/g, ' ') }))`);
  const uniq = []; const seen = new Set(); for (const m of menu || []) if (!seen.has(m.view)) { seen.add(m.view); uniq.push(m); }
  info('Sales Engineer sidebar items', uniq.map((m) => `${m.view}=${m.label}`).join(' | '));
  let i = 0;
  for (const m of uniq) {
    i += 1; problems = [];
    try {
      await ev(`(document.querySelector('#seNavList .nav-item[data-view="${m.view}"]') || [...document.querySelectorAll('.nav-item[data-view="${m.view}"]')].find((b) => b.offsetParent)).click()`);
      await sleep(2200);
      const st = await ev(`(() => { const v = document.querySelector('.view.active') || document.getElementById('view-${m.view}'); const t = v ? v.innerText.replace(/\\s+/g, ' ').trim() : ''; return { id: v ? v.id : null, len: t.length, loading: /Loading…|Loading\\.\\.\\./.test(t) && t.length < 400, error: /Something went wrong|Could not load|error/i.test(t.slice(0, 600)), head: t.slice(0, 160) }; })()`);
      const fname = `se-${String(i).padStart(2, '0')}-${m.view}.png`;
      await shot(fname);
      const pr = realProblems();
      check(`screen "${m.label}" opens with content, no errors`, st && st.len > 40 && !st.loading && pr.length === 0, `${J(st)} problems=${J(pr)} shot=${fname}`);
    } catch (e) { rec('FAIL', `screen "${m.label}" could not be opened`, e.message); }
  }
  problems = [];
  try {
    await ev(`window.openCustomerCard ? window.openCustomerCard(${J(L1)}) : (window.openLeadActions && window.openLeadActions(${J(L1)}))`);
    await sleep(2500);
    await shot('se-90-customer-card-journey.png');
    const card = await ev(`(() => { const m = [...document.querySelectorAll('#qqOverlay .qq-panel, .modal, [role=dialog], .sew-panel, .se-card, .drawer')].find((x) => x.offsetParent); return m ? m.innerText.replace(/\\s+/g, ' ').slice(0, 400) : ''; })()`);
    check('journey enquiry customer card opens', card.length > 40 && realProblems().length === 0, `${card.slice(0, 200)} problems=${J(realProblems())}`);
  } catch (e) { rec('FAIL', 'journey customer card', e.message); }

  area = 'C Browser: receiving panels';
  for (const [uid, label, fname] of [[IS, 'Inside Sales desk', 'x-01-inside-sales.png'], [SH, 'State Head', 'x-02-state-head.png'], [ACC, 'Accounts', 'x-03-accounts.png'], [PROD, 'Production', 'x-04-production.png'], [AMC, 'AMC Coordinator', 'x-05-amc.png'], [SA, 'Super Admin', 'x-06-super-admin.png'], [IT, 'IT Administrator', 'x-07-it-admin.png']]) {
    try { await loginAs(uid); await sleep(1500); await shot(fname); const pr = realProblems(); check(`${label} landing screen loads without errors`, pr.length === 0, `${J(pr)} shot=${fname}`); } catch (e) { rec('FAIL', `${label} landing`, e.message); }
  }
}

run().catch((err) => rec('FAIL', 'harness execution', err.stack || err.message)).finally(async () => {
  try { if (ws) ws.close(); } catch (_) { /* ignore */ }
  try { if (chrome) chrome.kill(); } catch (_) { /* ignore */ }
  try { if (server) await server.stop(); } catch (_) { /* ignore */ }
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, J(results, null, 2));
  const n = (s) => results.filter((r) => r.status === s).length;
  console.log(`\nScreenshots: ${SHOTS}\nResults: ${OUT}`);
  console.log(`TOTAL: ${n('PASS') + n('FAIL')} | PASSED: ${n('PASS')} | FAILED: ${n('FAIL')} | INFO: ${n('INFO')}`);
  process.exitCode = n('FAIL') ? 1 : 0;
  setTimeout(() => process.exit(process.exitCode), 1500);
});
