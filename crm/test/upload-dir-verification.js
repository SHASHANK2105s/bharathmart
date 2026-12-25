'use strict';

/**
 * DEP-2 part 1: every upload uses ONE base folder (UPLOAD_DIR, config/uploads.js).
 *  - With UPLOAD_DIR set to a temp "volume": each upload route writes only there, the file
 *    downloads byte-for-byte for an authorised user and is refused for an unauthorised one.
 *  - Path traversal is still refused.
 *  - With UPLOAD_DIR unset, every folder and stored-path format is exactly what it was before.
 *  - Files stored before UPLOAD_DIR was set are found in the old folder (tested on temp folders).
 *  - The repository's real uploads/ folder is not touched by this suite.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'upload-dir', isolate: true });
const VOLUME = path.join(process.env.TEST_TEMP_ROOT, 'volume', 'uploads');
process.env.UPLOAD_DIR = VOLUME;
const jwt = require('jsonwebtoken');
const XLSX = require('xlsx');

const REPO = path.join(__dirname, '..');
const REPO_UPLOADS = path.join(REPO, 'uploads');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' });
};
async function call(method, route, { body, form, uid, raw } = {}) {
  const headers = uid ? { Cookie: `tp_token=${tokenFor(uid)}` } : {};
  let payload;
  if (form) payload = form; else if (body) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers, body: payload });
  const buf = Buffer.from(await res.arrayBuffer());
  let json = null; if (!raw) { try { json = JSON.parse(buf.toString('utf8')); } catch (_) {} }
  return { status: res.status, body: json, buf };
}
function formOf(fields, fileField, file) {
  const f = new FormData();
  Object.entries(fields || {}).forEach(([k, v]) => f.append(k, String(v)));
  if (fileField) f.append(fileField, new Blob([file.content], { type: file.mime }), file.name);
  return f;
}
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const marker = (label) => `DEP2-${label}-${crypto.randomBytes(6).toString('hex')}`;
const pdfFile = (label) => { const m = marker(label); return { name: `${label}.pdf`, mime: 'application/pdf', content: Buffer.from(`%PDF-1.4\n% ${m}\n%%EOF\n`) }; };
const pngFile = (label) => { const m = marker(label); return { name: `${label}.png`, mime: 'image/png', content: Buffer.concat([PNG, Buffer.from(m)]) }; };

function listFiles(root) {
  const out = [];
  if (!fs.existsSync(root)) return out;
  (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (e.isFile()) out.push(p); } }(root));
  return out;
}
function snapshot(root) {
  return listFiles(root).map((p) => { const s = fs.statSync(p); return `${path.relative(root, p)}|${s.size}|${Math.floor(s.mtimeMs)}`; }).sort().join('\n');
}
/** Where the bytes landed: list of paths (relative to VOLUME) whose content equals `content`. */
function landedIn(content) {
  return listFiles(VOLUME).filter((p) => { try { return fs.readFileSync(p).equals(content); } catch (_) { return false; } }).map((p) => path.relative(VOLUME, p).split(path.sep).join('/'));
}

const repoBefore = snapshot(REPO_UPLOADS);
const today = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);

/** One upload case: upload, check it landed only under VOLUME/<expectPrefix>, download ok/refused. */
async function uploadCase(label, file, expectPrefix, doUpload, download) {
  const up = await doUpload(file);
  const where = landedIn(file.content);
  const okUpload = up.status >= 200 && up.status < 300;
  check(`${label}: upload accepted and the file is stored only under UPLOAD_DIR/${expectPrefix}`,
    okUpload && where.length === 1 && where[0].startsWith(expectPrefix), `status=${up.status} ${up.body && up.body.error ? up.body.error : ''} landed=${JSON.stringify(where)}`);
  if (!okUpload || !download) return up;
  const ok = await download.allowed(up);
  const no = await download.refused(up);
  check(`${label}: authorised download returns the same bytes; unauthorised is refused`,
    ok.status === 200 && ok.buf.equals(file.content) && [401, 403, 404].includes(no.status), `allowed=${ok.status} same=${ok.buf.equals(file.content)} refused=${no.status}`);
  return up;
}

async function run() {
  const SE = users.rajesh; const SE_SAME_STATE = users.seKA; const OTHER = users.seTN; const ADMIN = users.admin;
  for (const u of [SE]) db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]') ON CONFLICT(user_id, work_date) DO UPDATE SET status='checked_in', check_out_at=NULL`).run(u, today(), Date.now(), Date.now());
  db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at)
    VALUES ('ENQ-UD-1','Upload Buyer','UD Foods','9876599711','ud@foods.test','Karnataka','Bengaluru','Karnataka','Website','Packing Machine','assigned',?,?)`).run(SE, Date.now());
  // D-B (P17): this suite is not about hand-typed items, so its item is put on the price list at the
  // same price (totals unchanged). Hand-typed approval is covered by hand-typed-approval-verification.js.
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES (?, ?, 'Packaging Machinery', ?, 0, 15, 18, 1, ?)`).run('UD-MACHINE', 'UD Machine', 500000, Date.now());
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', UPLOAD_DIR: VOLUME } });

  // ---------- Lead documents ----------
  await uploadCase('Lead document', pdfFile('leaddoc'), 'lead-documents/ENQ-UD-1/',
    (f) => call('POST', '/api/leads/ENQ-UD-1/documents', { form: formOf({ category: 'Drawing' }, 'file', f), uid: SE }),
    { allowed: (u) => call('GET', `/api/leads/ENQ-UD-1/documents/${u.body.id}/download`, { uid: SE, raw: true }),
      refused: (u) => call('GET', `/api/leads/ENQ-UD-1/documents/${u.body.id}/download`, { uid: OTHER, raw: true }) });
  const docRow = db.prepare("SELECT file_path FROM lead_documents WHERE lead_id = 'ENQ-UD-1' ORDER BY id DESC LIMIT 1").get();
  check('Lead document: the stored path keeps the old format ("uploads/lead-documents/...")', docRow && docRow.file_path.startsWith('uploads/lead-documents/ENQ-UD-1/'), docRow && docRow.file_path);
  const viaHandler = await call('GET', `/${docRow.file_path}`, { uid: SE, raw: true });
  const viaHandlerOther = await call('GET', `/${docRow.file_path}`, { uid: OTHER, raw: true });
  check('Lead document: the /uploads/... handler serves it from UPLOAD_DIR to the owner and refuses another state', viaHandler.status === 200 && viaHandlerOther.status === 403, `${viaHandler.status} ${viaHandlerOther.status}`);

  // ---------- Technical data file ----------
  await uploadCase('Technical data file', pdfFile('techdata'), 'technical-data/ENQ-UD-1/',
    (f) => call('POST', '/api/leads/ENQ-UD-1/technical-data/files', { form: formOf({ field_name: 'document' }, 'file', f), uid: SE }),
    { allowed: (u) => call('GET', `/api/leads/ENQ-UD-1/technical-data/files/${u.body.id}/download`, { uid: SE, raw: true }),
      refused: (u) => call('GET', `/api/leads/ENQ-UD-1/technical-data/files/${u.body.id}/download`, { uid: OTHER, raw: true }) });

  // ---------- Inbound email attachment (stored as "uploads/email-enquiries/...") ----------
  const { saveAttachments } = require('../services/email-poller');
  const emailFile = pdfFile('emailatt');
  const saved = saveAttachments('ENQ-UD-1', [{ filename: 'emailatt.pdf', content: emailFile.content, contentType: 'application/pdf', size: emailFile.content.length }]);
  const savedPath = saved.saved[0] && saved.saved[0].file_path;
  const emailWhere = landedIn(emailFile.content);
  const emailRow = db.prepare('SELECT id FROM technical_data_files WHERE lead_id = ? AND file_path = ?').get('ENQ-UD-1', savedPath);
  const emailDl = emailRow ? await call('GET', `/api/leads/ENQ-UD-1/technical-data/files/${emailRow.id}/download`, { uid: SE, raw: true }) : { status: 0, buf: Buffer.alloc(0) };
  check('Email attachment: written under UPLOAD_DIR/email-enquiries, stored as "uploads/email-enquiries/...", downloads for the owner',
    /^uploads\/email-enquiries\//.test(savedPath || '') && emailWhere.length === 1 && emailWhere[0].startsWith('email-enquiries/') && emailDl.status === 200 && emailDl.buf.equals(emailFile.content),
    `stored=${savedPath} landed=${JSON.stringify(emailWhere)} dl=${emailDl.status}`);

  // ---------- Quotation file, PO on win ----------
  const q = await call('POST', '/api/quotations', { body: { lead_id: 'ENQ-UD-1', item: 'UD Machine', amount: 500000 }, uid: SE });
  await uploadCase('Quotation file', pdfFile('quotefile'), `quotations/${q.body.id}/`,
    (f) => call('POST', `/api/quotations/${q.body.id}/files`, { form: formOf({}, 'file', f), uid: SE }),
    { allowed: (u) => call('GET', `/api/quotations/${q.body.id}/files/${u.body.id}/download`, { uid: SE, raw: true }),
      refused: (u) => call('GET', `/api/quotations/${q.body.id}/files/${u.body.id}/download`, { uid: OTHER, raw: true }) });
  await call('POST', `/api/quotations/${q.body.id}/send`, { body: { channel: 'Email' }, uid: SE });
  await call('POST', `/api/quotations/${q.body.id}/customer-response`, { body: { outcome: 'Accepted', channel: 'Email' }, uid: SE });
  let oid = null;
  await uploadCase('Customer PO (on win)', pdfFile('custpo'), 'orders/po/',
    async (f) => { const r = await call('POST', `/api/quotations/${q.body.id}/win`, { form: formOf({ customer_po_number: 'PO-UD-1' }, 'po_file', f), uid: SE }); oid = r.body && r.body.order_id; return r; },
    { allowed: () => call('GET', `/api/orders/${oid}/po/download`, { uid: SE, raw: true }),
      refused: () => call('GET', `/api/orders/${oid}/po/download`, { uid: OTHER, raw: true }) });

  // 19 Dec 2026: since the customer PO review (services/order-release.js) an order is confirmed only with the PO number, date,
  // value and document. "Confirm the order" (/win) takes number + file; the PO date and value are recorded the way the CRM asks
  // for them (Customer PO screen), with the quotation's value so no PO issue is raised.
  const qRow = db.prepare('SELECT total_amount, net_amount, amount FROM quotations WHERE id = ?').get(q.body.id) || {};
  const poValue = Number(qRow.total_amount) || Number(qRow.net_amount) || Number(String(qRow.amount || '').replace(/[^0-9.]/g, ''));
  const poForm = new FormData(); [['po_number', 'PO-UD-1'], ['po_date', today()], ['po_amount', String(poValue)], ['channel', 'Email']].forEach(([k, v]) => poForm.append(k, v));
  const poRec = await call('POST', `/api/quotations/${q.body.id}/customer-po`, { form: poForm, uid: SE });
  check('Setup: the PO date and value are recorded on the order (Customer PO)', poRec.status < 300, `${poRec.status} ${JSON.stringify(poRec.body).slice(0, 160)}`);

  // ---------- Order approval file, dispatch document ----------
  await uploadCase('Order approval file', pdfFile('layout'), `order-approvals/${oid}/layout_approval/`,
    (f) => call('POST', `/api/orders/${oid}/approvals/layout_approval/files`, { form: formOf({}, 'file', f), uid: ADMIN }),
    { allowed: (u) => call('GET', `/api/orders/${oid}/approvals/layout_approval/files/${u.body.id}/download`, { uid: ADMIN, raw: true }),
      refused: (u) => call('GET', `/api/orders/${oid}/approvals/layout_approval/files/${u.body.id}/download`, { uid: OTHER, raw: true }) });
  require('./_bootstrap').givePaymentPlan(oid); // D1 (13 Dec 2026): confirmation needs a payment plan
  const early = pdfFile('dispatch-early');
  const er = await call('PATCH', `/api/orders/${oid}/dispatch`, { form: formOf({ dispatch_reference: 'LR-EARLY', dispatch_carrier: 'Test' }, 'dispatch_file', early), uid: ADMIN });
  check('Dispatch refused before confirmation leaves no uploaded file behind (19 Dec 2026)', er.status === 409 && landedIn(early.content).length === 0, `status=${er.status} landed=${JSON.stringify(landedIn(early.content))}`);
  // 19 Dec 2026: the confirmation is a precondition of the dispatch case below; a refusal is now reported here, with its reason.
  const conf = await call('POST', `/api/orders/${oid}/confirm`, { body: {}, uid: ADMIN });
  check('Setup: the order is confirmed before the dispatch document case', conf.status === 200, `${conf.status} ${JSON.stringify(conf.body).slice(0, 200)}`);
  for (const it of ['technical_questionnaire', 'machine_approval', 'layout_approval', 'utility_confirmation', 'drawing_approval', 'customer_signoff', 'engineering_freeze']) {
    await call('PATCH', `/api/orders/${oid}/approvals/${it}`, { body: { status: 'approved', notes: 'ok' }, uid: ADMIN });
  }
  // D-E (P17): production needs a verified advance; Accounts records it (verified money) first.
  await call('POST', `/api/accounts/orders/${oid}/payments`, { body: { type: 'advance', amount: 50000, payment_method: 'NEFT', reference_number: 'UTR-UD-ADV', payment_date: today() }, uid: users.accounts });
  tb.clearFinanceForProduction(); // 5 Dec 2026: Accounts' financial clearance (fixture) - see _bootstrap.js
  await call('PATCH', `/api/orders/${oid}`, { body: { stage: 'Production & Dispatch' }, uid: ADMIN });
  await uploadCase('Dispatch document', pdfFile('dispatch'), 'orders/dispatch/',
    (f) => call('PATCH', `/api/orders/${oid}/dispatch`, { form: formOf({ dispatch_reference: 'LR-UD-1', dispatch_carrier: 'Test' }, 'dispatch_file', f), uid: ADMIN }),
    { allowed: () => call('GET', `/api/orders/${oid}/dispatch/download`, { uid: ADMIN, raw: true }),
      refused: () => call('GET', `/api/orders/${oid}/dispatch/download`, { uid: OTHER, raw: true }) });

  // ---------- Payment proof ----------
  // 19 Dec 2026: a bank-transfer payment report needs an active company bank account for Accounts to match it (Finance rule,
  // services/collections.js). Same fictional fixture account as collections-verification.js.
  require('../services/finance-panel').ensure();
  db.prepare("INSERT INTO fin_bank_accounts (label, bank_name, account_no, ifsc, status, created_by, created_at) VALUES ('Upload test', 'Test Bank', '998877660001', 'TEST0001234', 'active', ?, ?)").run(users.accounts, Date.now());
  await uploadCase('Payment proof', pngFile('proof'), `payment-proofs/${oid}/`,
    (f) => call('POST', `/api/collections/orders/${oid}/payments`, { form: formOf({ amount: 1000, payment_method: 'NEFT', reference_number: 'UTR-UD-1', payment_date: today() }, 'proof', f), uid: SE }),
    { allowed: (u) => call('GET', `/api/collections/reports/${u.body.report_id}/proof`, { uid: SE, raw: true }),
      refused: (u) => call('GET', `/api/collections/reports/${u.body.report_id}/proof`, { uid: OTHER, raw: true }) });

  // ---------- Lead action photo ----------
  await uploadCase('Lead action photo', pngFile('action'), 'lead-actions/ENQ-UD-1/',
    (f) => call('POST', '/api/leads/ENQ-UD-1/actions', { form: formOf({ type: 'visit', notes: 'site' }, 'photo', f), uid: SE }),
    { allowed: (u) => call('GET', `/api/leads/ENQ-UD-1/actions/${u.body.id}/photo`, { uid: SE, raw: true }),
      refused: (u) => call('GET', `/api/leads/ENQ-UD-1/actions/${u.body.id}/photo`, { uid: OTHER, raw: true }) });

  // ---------- Field expense receipt (served through /uploads/expenses/...) ----------
  await uploadCase('Field expense receipt', pdfFile('receipt'), 'expenses/',
    (f) => call('POST', '/api/expenses', { form: formOf({ category: 'Travel', amount: 120, notes: 'Taxi' }, 'receipt', f), uid: SE }),
    { allowed: () => { const r = db.prepare('SELECT receipt_path FROM field_expenses WHERE user_id = ? ORDER BY rowid DESC LIMIT 1').get(SE); return call('GET', r.receipt_path, { uid: SE, raw: true }); },
      refused: () => { const r = db.prepare('SELECT receipt_path FROM field_expenses WHERE user_id = ? ORDER BY rowid DESC LIMIT 1').get(SE); return call('GET', r.receipt_path, { uid: OTHER, raw: true }); } });

  // ---------- HRMS expense bill, avatar ----------
  // The HRMS expense-claim and profile-avatar uploads moved with HRMS to the technopac-hrms application on
  // 29 Oct 2026 (their upload tests went with it). Here: the old addresses no longer accept files.
  for (const [label, url, field] of [['HRMS expense bill', '/api/hrms/expenses', 'bill'], ['Profile avatar', '/api/hrms/profile/avatar', 'avatar']]) {
    const gone = await call('POST', url, { form: formOf({ type: 'Travel', amount: 150, claim_date: today() }, field, pngFile(field)), uid: SE });
    check(`${label}: ${url} is no longer served by the CRM (410)`, gone.status === 410, `status ${gone.status}`);
  }

  // ---------- Attendance selfie ----------
  await uploadCase('Attendance selfie', pngFile('selfie'), 'selfies/',
    (f) => call('POST', '/api/attendance/check-in', { form: formOf({ lat: 12.9716, lng: 77.5946 }, 'selfie', f), uid: SE_SAME_STATE }),
    { allowed: () => { const r = db.prepare('SELECT check_in_photo FROM attendance WHERE user_id = ? ORDER BY rowid DESC LIMIT 1').get(SE_SAME_STATE); return call('GET', `/uploads/selfies/${path.basename(r.check_in_photo)}`, { uid: SE_SAME_STATE, raw: true }); },
      refused: () => { const r = db.prepare('SELECT check_in_photo FROM attendance WHERE user_id = ? ORDER BY rowid DESC LIMIT 1').get(SE_SAME_STATE); return call('GET', `/uploads/selfies/${path.basename(r.check_in_photo)}`, { uid: OTHER, raw: true }); } });

  // ---------- AMC contract file ----------
  const amc = await call('POST', '/api/amc', { body: { accepted_how: 'signed_copy', accepted_ref: 'TEST-SIGNED-1', order_id: oid, start_date: today(), duration_months: 12, visits_per_year: 4 }, uid: ADMIN });
  await uploadCase('AMC contract file', pdfFile('amc'), `amc/${amc.body && amc.body.id}/`,
    (f) => call('POST', `/api/amc/${amc.body.id}/files`, { form: formOf({}, 'file', f), uid: ADMIN }),
    { allowed: (u) => call('GET', `/api/amc/${amc.body.id}/files/${u.body.id}/download`, { uid: ADMIN, raw: true }),
      refused: (u) => call('GET', `/api/amc/${amc.body.id}/files/${u.body.id}/download`, { uid: OTHER, raw: true }) });

  // ---------- Dealer file ----------
  const dealer = await call('POST', '/api/dealers', { body: { name: 'UD Dealer Agencies', type: 'dealer', contact_person: 'D Person', phone: '9845099711', email: 'd@uddealer.test', state: 'Karnataka', commission_rate: 5 }, uid: ADMIN });
  await uploadCase('Dealer file', pdfFile('dealer'), `dealers/${dealer.body && dealer.body.id}/`,
    (f) => call('POST', `/api/dealers/${dealer.body.id}/files`, { form: formOf({ file_type: 'agreement' }, 'file', f), uid: ADMIN }),
    { allowed: (u) => call('GET', `/api/dealers/${dealer.body.id}/files/${u.body.id}/download`, { uid: ADMIN, raw: true }),
      refused: (u) => call('GET', `/api/dealers/${dealer.body.id}/files/${u.body.id}/download`, { uid: OTHER, raw: true }) });

  // ---------- Marketing file ----------
  const camp = await call('POST', '/api/marketing', { body: { title: 'UD Campaign', channel: 'Google Ads', campaign_type: 'lead_generation', target_product: 'Packing Machine', state: 'Karnataka', budget: 1000, expected_leads: 5 }, uid: ADMIN });
  await uploadCase('Marketing file', pdfFile('mkt'), `marketing/${camp.body && camp.body.id}/`,
    (f) => call('POST', `/api/marketing/${camp.body.id}/files`, { form: formOf({}, 'file', f), uid: ADMIN }),
    { allowed: (u) => call('GET', `/api/marketing/${camp.body.id}/files/${u.body.id}/download`, { uid: ADMIN, raw: true }),
      refused: (u) => call('GET', `/api/marketing/${camp.body.id}/files/${u.body.id}/download`, { uid: OTHER, raw: true }) });

  // ---------- Service complaint photo ----------
  const sc = await call('POST', '/api/service-complaints', { body: { name: 'UD Service Customer', phone: '9876599712', email: 'sc@ud.test', source: 'Phone Call', product: 'Packing Machine', state: 'Karnataka', city: 'Bengaluru', priority: 'normal', complaint: 'Sealer jaw not heating' }, uid: ADMIN });
  if (sc.body && sc.body.id) db.prepare("UPDATE service_complaints SET status = 'in_progress' WHERE id = ?").run(sc.body.id);
  await uploadCase('Service complaint photo', pngFile('svc'), `service-complaints/${sc.body && sc.body.id}/`,
    (f) => call('POST', `/api/service-complaints/${sc.body.id}/service-work`, { form: formOf({ action_taken: 'Replaced heater' }, 'photo', f), uid: ADMIN }),
    { allowed: () => call('GET', `/api/service-complaints/${sc.body.id}/photo`, { uid: ADMIN, raw: true }),
      refused: () => call('GET', `/api/service-complaints/${sc.body.id}/photo`, { uid: OTHER, raw: true }) });

  // ---------- Installation signature (written by services/signature-storage) ----------
  const { saveBase64Signature } = require('../services/signature-storage');
  const sigName = saveBase64Signature(`data:image/png;base64,${PNG.toString('base64')}`, `ud-${oid}`);
  const sigRel = typeof sigName === 'string' ? sigName : (sigName && (sigName.path || sigName.filename));
  const sigWhere = landedIn(PNG).filter((p) => p.startsWith('signatures/'));
  if (sigRel) db.prepare('UPDATE orders SET installation_signature_path = ? WHERE id = ?').run(sigRel, oid);
  const sigOk = await call('GET', `/api/orders/${oid}/installation/signature`, { uid: ADMIN, raw: true });
  const sigNo = await call('GET', `/api/orders/${oid}/installation/signature`, { uid: OTHER, raw: true });
  check('Signature: written under UPLOAD_DIR/signatures and served for an authorised user, refused otherwise',
    sigWhere.length >= 1 && sigOk.status === 200 && sigOk.buf.equals(PNG) && [403, 404].includes(sigNo.status), `stored=${sigRel} landed=${JSON.stringify(sigWhere)} ok=${sigOk.status} no=${sigNo.status}`);

  // ---------- Pilot feedback attachment (never served; unchanged) ----------
  const fb = pngFile('feedback');
  const fbUp = await call('POST', '/api/pilot-feedback', { form: formOf({ title: 'UD feedback', description: 'Upload folder test' }, 'attachment', fb), uid: SE });
  const fbWhere = landedIn(fb.content);
  const fbUrl = fbUp.body && (fbUp.body.attachment_url || (fbUp.body.feedback && fbUp.body.feedback.attachment_url));
  const fbGet = fbUrl ? await call('GET', fbUrl, { uid: ADMIN, raw: true }) : { status: 0 };
  check('Pilot feedback attachment: stored only under UPLOAD_DIR/feedback; the /uploads handler still does not serve it (unchanged)',
    fbUp.status === 201 && fbWhere.length === 1 && fbWhere[0].startsWith('feedback/') && fbGet.status === 403, `status=${fbUp.status} landed=${JSON.stringify(fbWhere)} get=${fbGet.status}`);

  // ---------- Lead import (temporary file) ----------
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['full_name', 'phone_number', 'state'], ['UD Import Person', '9876599713', 'Karnataka']]), 'Meta Ads Leads');
  const xbuf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  const imp = await call('POST', '/api/leads/import', { form: formOf({}, 'file', { name: 'ud.xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', content: xbuf }), uid: ADMIN });
  await new Promise((r) => setTimeout(r, 300));
  check('Lead import: the temporary upload goes to UPLOAD_DIR/imports and is removed afterwards', imp.status < 500 && listFiles(path.join(VOLUME, 'imports')).length === 0 && landedIn(xbuf).length === 0, `status=${imp.status} ${imp.body && imp.body.error ? imp.body.error : ''}`);

  // ---------- Path traversal still refused ----------
  const trav1 = await call('GET', '/uploads/lead-documents/..%2f..%2fserver.js', { uid: ADMIN, raw: true });
  const trav2 = await call('GET', '/uploads/quotations/..%2f..%2f..%2fpackage.json', { uid: ADMIN, raw: true });
  const trav3 = await call('GET', '/uploads/lead-documents/ENQ-UD-1/%2e%2e%5c%2e%2e%5cserver.js', { uid: ADMIN, raw: true });
  db.prepare(`INSERT INTO lead_documents (lead_id, category, original_name, file_path, file_size, mime_type, uploaded_by, created_at) VALUES ('ENQ-UD-1', 'x', 'evil.txt', 'uploads/../server.js', 1, 'text/plain', ?, ?)`).run(SE, Date.now());
  const evilDoc = db.prepare("SELECT id FROM lead_documents WHERE original_name = 'evil.txt'").get().id;
  const trav4 = await call('GET', `/api/leads/ENQ-UD-1/documents/${evilDoc}/download`, { uid: SE, raw: true });
  db.prepare(`INSERT INTO technical_data_files (lead_id, field_name, original_name, file_path, uploaded_by, created_at) VALUES ('ENQ-UD-1', 'document', 'evil2.txt', '../../../server.js', ?, ?)`).run(SE, Date.now());
  const evilTech = db.prepare("SELECT id FROM technical_data_files WHERE original_name = 'evil2.txt'").get().id;
  const trav5 = await call('GET', `/api/leads/ENQ-UD-1/technical-data/files/${evilTech}/download`, { uid: SE, raw: true });
  check('Path traversal is refused (encoded ../ and ..\\ on /uploads, tampered stored paths on documents and technical data)',
    [trav1, trav2, trav3].every((r) => r.status === 403) && trav4.status === 404 && trav5.status === 404 && !/require\(|"dependencies"/.test(trav1.buf.toString() + trav4.buf.toString() + trav5.buf.toString()),
    `${trav1.status} ${trav2.status} ${trav3.status} ${trav4.status} ${trav5.status}`);

  // ---------- UPLOAD_DIR unset: identical folders and stored-path formats ----------
  const probe = `
    const path = require('path'); const repo = ${JSON.stringify(REPO)};
    const u = require(path.join(repo, 'config', 'uploads'));
    const old = (...s) => path.join(repo, 'uploads', ...s);
    const subs = ['lead-actions','service-visits','amc','dealers','expenses','marketing','service-complaints','imports','feedback','signatures','quotations','order-approvals','technical-data','lead-documents','email-enquiries','selfies','bills','avatars','resumes','banners','visits','payment-proofs'];
    const same = subs.every((s) => u.uploadPath(s) === old(s) && u.readPath(s, 'x', 'y.pdf') === old(s, 'x', 'y.pdf'));
    const f = old('lead-documents', 'L1', '1-a.pdf');
    const storedOld = path.relative(repo, f).replace(/\\\\/g, '/');
    console.log(JSON.stringify({ root: u.UPLOAD_ROOT === path.resolve(repo, 'uploads'), fallback: u.HAS_LEGACY_FALLBACK, same,
      stored: u.toStoredUploadsPath(f) === storedOld, resolved: u.resolveStoredUploadsPath(storedOld) === path.resolve(repo, storedOld),
      outside: u.resolveStoredUploadsPath('uploads/../server.js') === null,
      po: u.uploadPath('orders','po') === old('orders','po'), dispatch: u.uploadPath('orders','dispatch') === old('orders','dispatch') }));`;
  const env = { ...process.env }; delete env.UPLOAD_DIR;
  const pr = spawnSync(process.execPath, ['-e', probe], { env, encoding: 'utf8' });
  let probeOut = {}; try { probeOut = JSON.parse(pr.stdout.trim()); } catch (_) {}
  check('UPLOAD_DIR unset: every upload folder, read path and stored-path format equals the previous formula (<app>/uploads)',
    Object.keys(probeOut).length === 8 && Object.values(probeOut).every((v, i) => (i === 1 ? v === false : v === true)), pr.stdout.trim() || pr.stderr.slice(0, 300));

  // ---------- Pre-UPLOAD_DIR files are found in the old folder (temp folders only) ----------
  const { createUploadPaths } = require('../config/uploads');
  const fakeApp = path.join(process.env.TEST_TEMP_ROOT, 'fake-app');
  const fakeVolume = path.join(process.env.TEST_TEMP_ROOT, 'fake-volume');
  fs.mkdirSync(path.join(fakeApp, 'uploads', 'lead-documents', 'L9'), { recursive: true });
  fs.writeFileSync(path.join(fakeApp, 'uploads', 'lead-documents', 'L9', 'old.pdf'), 'old');
  fs.writeFileSync(path.join(fakeApp, 'secret.txt'), 'outside');
  const up = createUploadPaths({ uploadDir: fakeVolume, legacyRoot: path.join(fakeApp, 'uploads'), appRoot: fakeApp });
  const oldFound = up.resolveStoredUploadsPath('uploads/lead-documents/L9/old.pdf');
  const oldFoundSeg = up.readPath('lead-documents', 'L9', 'old.pdf');
  const missing = up.readPath('lead-documents', 'L9', 'none.pdf');
  const escape = up.readPath('..', 'secret.txt');
  const escapeStored = up.resolveStoredUploadsPath('uploads/../secret.txt');
  fs.mkdirSync(path.join(fakeVolume, 'lead-documents', 'L9'), { recursive: true });
  fs.writeFileSync(path.join(fakeVolume, 'lead-documents', 'L9', 'old.pdf'), 'copied');
  const afterCopy = up.resolveStoredUploadsPath('uploads/lead-documents/L9/old.pdf');
  check('UPLOAD_DIR set: a file stored before it was set is read from the old folder; once copied to the volume, the volume copy wins; escapes are refused',
    oldFound === path.join(fakeApp, 'uploads', 'lead-documents', 'L9', 'old.pdf') && oldFoundSeg === oldFound
      && missing === path.join(fakeVolume, 'lead-documents', 'L9', 'none.pdf') && escape === path.join(fakeVolume, '..', 'secret.txt') && !up.isInsideUploads(escape)
      && escapeStored === null && afterCopy === path.join(fakeVolume, 'lead-documents', 'L9', 'old.pdf'),
    JSON.stringify({ oldFound, missing, escape, escapeStored, afterCopy }));

  // ---------- The real uploads/ folder was not touched ----------
  check("the repository's own uploads/ folder is unchanged by this suite", snapshot(REPO_UPLOADS) === repoBefore, '');
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
