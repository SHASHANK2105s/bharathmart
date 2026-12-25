'use strict';

/**
 * Dealer / Distributor portal (spec 2.18, 4 Dec 2026). Isolated DB / server, sample dealers and sample data only.
 * Dealer A vs dealer B isolation (lists, direct ids, documents, uploads), the dealer firewall around every internal API
 * and /uploads, price / value permissions, enquiry registration + validation + duplicate check (no leak, no merge,
 * Technopac decides), service + spare requests, record actions (acknowledge once, delivery, reply), profile changes
 * with approval, announcements by target, dealer logins (create / disable), event notifications once, suspension.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const tb = require('./_bootstrap');
tb.setup({ name: 'dealer-portal', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function raw(method, route, uid, body, headers = {}) {
  return fetch(`${server.baseUrl}${route}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, ...(body && !(body instanceof FormData) ? { 'content-type': 'application/json' } : {}), ...headers }, body: body ? (body instanceof FormData ? body : JSON.stringify(body)) : undefined });
}
async function call(method, route, uid, body) {
  const res = await raw(method, `/api${route}`, uid, body);
  let j = null; try { j = await res.json(); } catch (_) { }
  return { status: res.status, body: j || {} };
}
const notes = (uid, like) => db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND title LIKE ?').get(uid, like).n;
const audits = (action) => db.prepare('SELECT COUNT(*) n FROM audit_logs WHERE action = ?').get(action).n;
const pdfForm = (name = 'sample.pdf', type = 'application/pdf') => { const f = new FormData(); f.append('file', new Blob([Buffer.from('%PDF-1.4 sample dealer file')], { type }), name); f.append('category', 'photo'); return f; };

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now(); const SA = users.admin; const SE = users.rajesh; const ACC = users.accounts;
  const D = db.prepare("INSERT INTO dealers (id, name, type, status, state, contact_person, email, phone, assigned_sales_rep_id, created_at) VALUES (?,?,'dealer','active',?,?,?,?,?,?)");
  D.run('DLR-SA', 'Sample Alpha Dealers', 'Karnataka', 'Alpha Contact', 'alpha.office@sample.test', '9800001001', SE, now);
  D.run('DLR-SB', 'Sample Beta Dealers', 'Tamil Nadu', 'Beta Contact', 'beta.office@sample.test', '9800001002', SE, now);
  const U = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, dealer_id, is_active, must_change_password, created_at) VALUES (?,?,'x','staff',?,'self_leads_only',?,?,?,1,0,?)");
  const UA = U.run('Sample Alpha Login', 'alpha.login@sample.test', 'dealer', 'Karnataka', 'Karnataka', 'DLR-SA', now).lastInsertRowid;
  const UA2 = U.run('Sample Alpha Partner', 'alpha.partner@sample.test', 'dealer_partner', 'Karnataka', 'Karnataka', 'DLR-SA', now).lastInsertRowid;
  const UB = U.run('Sample Beta Login', 'beta.login@sample.test', 'dealer', 'Tamil Nadu', 'Tamil Nadu', 'DLR-SB', now).lastInsertRowid;
  const S = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at) VALUES (?,?,'x','staff',?,'all_india',?,?,1,0,?)");
  const IS = S.run('Sample Inside Sales KA', 'is.ka@sample.test', 'inside_sales', 'Karnataka', 'Bengaluru', now).lastInsertRowid;
  const ST = S.run('Sample Stores', 'stores@sample.test', 'purchase_stores', 'Karnataka', 'Bengaluru', now).lastInsertRowid;
  const SUP = S.run('Sample Support KA', 'support.ka@sample.test', 'support', 'Karnataka', 'Bengaluru', now).lastInsertRowid;
  const L = db.prepare("INSERT INTO leads (id, name, company, phone, email, state, city, branch, source, product, status, owner_id, dealer_id, created_at) VALUES (?,?,?,?,?,?,?,?,'Dealer','VFFS Machine',?,?,?,?)");
  L.run('ENQ-DA1', 'Ravi Sample', 'Alpha Customer Foods', '9811100001', 'ravi@sample.test', 'Karnataka', 'Bengaluru', 'Karnataka', 'contacted', SE, 'DLR-SA', now - 5000);
  L.run('ENQ-DB1', 'Suma Sample', 'Beta Customer Snacks', '9811100002', null, 'Tamil Nadu', 'Chennai', 'Tamil Nadu', 'contacted', SE, 'DLR-SB', now - 4000);
  L.run('ENQ-DX1', 'Direct Sample', 'Direct Sample Spices', '9811100003', 'direct@sample.test', 'Karnataka', 'Mysuru', 'Karnataka', 'new', SE, null, now - 3000);
  const Q = db.prepare('INSERT INTO quotations (id, lead_id, item, amount, total_amount, status, approval_status, created_at) VALUES (?,?,?,?,?,?,?,?)');
  Q.run('QT-DA1', 'ENQ-DA1', 'VFFS 300', '500000', 590000, 'sent', 'approved', now - 2000);
  Q.run('QT-DA2', 'ENQ-DA1', 'VFFS 300 draft', '450000', 531000, 'draft', 'pending', now - 1900);
  Q.run('QT-DB1', 'ENQ-DB1', 'CSM 200', '300000', 354000, 'sent', 'approved', now - 1800);
  const O = db.prepare("INSERT INTO orders (id, lead_id, item, amount, total_amount, order_date, confirmation_status, dispatch_status, dispatch_carrier, dispatch_reference, dispatch_date) VALUES (?,?,?,?,?,?,'confirmed',?,?,?,?)");
  O.run('ORD-DA1', 'ENQ-DA1', 'VFFS 300', '500000', 590000, now - 1000, 'dispatched', 'Sample Transport', 'LR-1001', now - 500);
  O.run('ORD-DB1', 'ENQ-DB1', 'CSM 200', '300000', 354000, now - 900, 'pending', null, null, null);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dlr-')); const fA = path.join(tmp, 'alpha-agreement.pdf'); const fB = path.join(tmp, 'beta-agreement.pdf');
  fs.writeFileSync(fA, '%PDF-1.4 alpha'); fs.writeFileSync(fB, '%PDF-1.4 beta');
  const F = db.prepare("INSERT INTO dealer_files (dealer_id, file_type, original_name, stored_name, file_path, file_size, mime_type, uploaded_by, uploaded_at) VALUES (?,'agreement',?,?,?,10,'application/pdf',?,?)");
  const FA = F.run('DLR-SA', 'alpha-agreement.pdf', 'alpha-agreement.pdf', fA, SA, now).lastInsertRowid; const FB = F.run('DLR-SB', 'beta-agreement.pdf', 'beta-agreement.pdf', fB, SA, now).lastInsertRowid;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // ---------------- dashboard + isolation
  const dash = await call('GET', '/dealer-portal/dashboard', UA);
  check('Dashboard: 11 cards for dealer A, counts from its own records only', dash.status === 200 && dash.body.cards.length === 11 && dash.body.cards[0].value === 1 && dash.body.dealer.id === 'DLR-SA', `${dash.status} ${dash.body.cards && dash.body.cards.map((c) => c.value)}`);
  const eA = await call('GET', '/dealer-portal/enquiries', UA); const qA = await call('GET', '/dealer-portal/quotations', UA); const oA = await call('GET', '/dealer-portal/orders', UA);
  const ids = (r) => (r.body.rows || []).map((x) => x.id);
  check('Isolation: dealer A lists only its own enquiries, released quotations and orders (no B rows, no unreleased draft)', ids(eA).join() === 'ENQ-DA1' && ids(qA).join() === 'QT-DA1' && ids(oA).join() === 'ORD-DA1', `${ids(eA)} | ${ids(qA)} | ${ids(oA)}`);
  const t1 = await call('GET', '/dealer-portal/enquiries/ENQ-DB1', UA); const t2 = await call('GET', '/dealer-portal/quotations/QT-DB1', UA); const t3 = await call('GET', '/dealer-portal/quotations/QT-DA2', UA);
  const t4 = await call('GET', '/dealer-portal/orders/ORD-DB1', UA); const t5 = await call('GET', '/dealer-portal/enquiries/ENQ-DX1', UA); const t6 = await call('GET', '/dealer-portal/customers/ENQ-DB1', UA);
  check('ID tampering: dealer A opening B\'s enquiry / quotation / order / customer, a direct enquiry or an unreleased quotation gets 404', [t1, t2, t3, t4, t5, t6].every((r) => r.status === 404), [t1, t2, t3, t4, t5, t6].map((r) => r.status).join());
  const p2 = await call('GET', '/dealer-portal/enquiries', UA2);
  check('A dealer partner login of the same dealership sees the same records', p2.status === 200 && ids(p2).join() === 'ENQ-DA1', ids(p2).join());
  const oneQ = await call('GET', '/dealer-portal/quotations/QT-DA1', UA); const oneO = await call('GET', '/dealer-portal/orders/ORD-DA1', UA);
  check('Permissions (default): quotation price shown; order value hidden; transporter + LR shown; internal fields absent', oneQ.status === 200 && oneQ.body.price === 590000 && oneO.body.value === null && oneO.body.dispatch && oneO.body.dispatch.carrier === 'Sample Transport' && !/owner_id|margin|cost_price|approval_status/.test(JSON.stringify(oneQ.body)), `${oneQ.body.price} ${oneO.body.value}`);
  const ps = await call('PUT', '/dealer-admin/settings', SA, { dealer_id: 'DLR-SA', perms: { show_prices: false }, reason: 'Sample test change' });
  const q2 = await call('GET', '/dealer-portal/quotations/QT-DA1', UA); const qd = await raw('GET', '/api/dealer-portal/documents/quote-QT-DA1', UA); const psB = await call('PUT', '/dealer-admin/settings', SE, { dealer_id: 'DLR-SA', perms: { show_prices: true } });
  check('Permissions: Super Admin hides prices for dealer A - price null and the quotation PDF refused; a salesperson cannot change it', ps.status === 200 && q2.body.price === null && qd.status === 403 && psB.status === 403, `${ps.status} ${q2.body.price} ${qd.status} ${psB.status}`);
  await call('PUT', '/dealer-admin/settings', SA, { dealer_id: 'DLR-SA', perms: null, reason: 'Sample test change' });

  // ---------------- firewall
  const fw = [];
  for (const [m, r] of [['GET', '/api/leads'], ['GET', '/api/leads/ENQ-DA1'], ['GET', '/api/quotations'], ['GET', '/api/orders'], ['GET', '/api/reports/summary'], ['GET', '/api/dealers'], ['GET', '/api/dealer-admin/overview'], ['POST', '/api/leads'], ['GET', '/api/purchase-panel/dashboard'], ['GET', '/api/finance/dashboard'], ['GET', '/api/hr/dashboard'], ['GET', '/api/order-confirmations'], ['GET', '/uploads/dealers/DLR-SB/beta-agreement.pdf']]) {
    const res = await raw(m, r, UA, m === 'POST' ? { name: 'x' } : undefined); let j = {}; try { j = await res.json(); } catch (_) { } fw.push(`${r}:${res.status}:${j.code || ''}`);
  }
  check('Firewall: every internal API (enquiries, quotations, orders, reports, dealers, admin, purchase, finance, HR, confirmations) and /uploads refuse a dealer with 403 DEALER_SCOPE', fw.every((x) => /:403:DEALER_SCOPE$/.test(x)), fw.filter((x) => !/:403:DEALER_SCOPE$/.test(x)).join(' '));
  const nt = await call('GET', '/notifications', UA); const nc = await call('GET', '/notifications/unread-count', UA);
  check('Firewall: the dealer keeps its own notifications; refusals are audited', nt.status === 200 && nc.status === 200 && audits('dealer_scope_refused') >= 10, `${nt.status} ${nc.status} ${audits('dealer_scope_refused')}`);
  const staff = await call('GET', '/leads', SE);
  check('Firewall: internal staff are not affected', staff.status === 200, String(staff.status));

  // ---------------- enquiry registration
  const base = { name: 'Kiran Sample', company: 'New Sample Agro', phone: '9822200001', email: 'kiran@sample.test', city: 'Hubballi', state: 'Karnataka', product_category: 'VFFS', description: 'Needs a pouch packing line for 500 g packs', quantity: 1 };
  const miss = await call('POST', '/dealer-portal/enquiries', UA, { ...base, phone: '' }); const own = await call('POST', '/dealer-portal/enquiries', UA, { ...base, owner_id: SE }); const badQ = await call('POST', '/dealer-portal/enquiries', UA, { ...base, quantity: -2 });
  check('Enquiry validation: missing phone, a chosen salesperson and a bad quantity are refused', miss.status === 400 && miss.body.code === 'MISSING_FIELDS' && own.status === 403 && own.body.code === 'DEALER_FIELD_NOT_ALLOWED' && badQ.status === 400, `${miss.status} ${own.status} ${badQ.status}`);
  const before = db.prepare('SELECT COUNT(*) n FROM leads').get().n;
  const cr = await call('POST', '/dealer-portal/enquiries', UA, base); const NEW = cr.body.id; const nl = NEW ? db.prepare('SELECT * FROM leads WHERE id = ?').get(NEW) : {};
  check('Enquiry: registered through the CRM enquiry flow, linked to dealer A, details kept, reference returned', cr.status === 201 && /^ENQ-/.test(NEW) && nl.dealer_id === 'DLR-SA' && db.prepare('SELECT COUNT(*) n FROM leads').get().n === before + 1 && !!db.prepare('SELECT 1 FROM dealer_enquiry_details WHERE lead_id = ?').get(NEW), `${cr.status} ${JSON.stringify(cr.body).slice(0, 160)}`);
  check('Enquiry: Inside Sales (Karnataka) and the dealer users are notified; audited', notes(IS, 'Dealer enquiry:%') === 1 && notes(UA, 'Enquiry received:%') === 1 && notes(UA2, 'Enquiry received:%') === 1 && audits('dealer_enquiry_registered') === 1, `${notes(IS, 'Dealer enquiry:%')} ${notes(UA, 'Enquiry received:%')}`);
  const mine = await call('POST', '/dealer-portal/enquiries', UA, { ...base, company: 'Another name' });
  // 19 Dec 2026 (owner decision D-1): the same customer + same machine again within the guard time is an accidental double
  // entry (DUPLICATE_SUBMISSION, was DUPLICATE_YOURS); genuine returning-customer enquiries are covered in dealer-decisions-verification.
  check('Duplicate: the same phone + machine as the dealer\'s own enquiry minutes ago is refused with its reference (no new enquiry)', mine.status === 409 && mine.body.code === 'DUPLICATE_SUBMISSION' && mine.body.your_enquiry === NEW && db.prepare('SELECT COUNT(*) n FROM leads').get().n === before + 1, `${mine.status} ${mine.body.code}`);
  const dupBody = { ...base, name: 'Other Person', company: 'Direct Sample Spices', phone: '9811100003', email: '' };
  const chk = await call('POST', '/dealer-portal/enquiries/check', UA, dupBody); const dup = await call('POST', '/dealer-portal/enquiries', UA, dupBody);
  const leak = JSON.stringify(chk.body) + JSON.stringify(dup.body);
  check('Duplicate: a match with another enquiry says only that it may exist and on what - no id, owner or other dealer', chk.body.possible_duplicate === true && chk.body.matched_on.includes('phone') && dup.status === 409 && dup.body.code === 'POSSIBLE_DUPLICATE' && !/ENQ-DX1|Direct Sample|Rajesh/i.test(leak.replace(/Direct Sample Spices/g, '')), leak.slice(0, 200));
  const cl = await call('POST', '/dealer-portal/enquiries', UA, { ...dupBody, confirm_duplicate: true }); const CL = cl.body.id;
  check('Duplicate: sending it anyway creates a duplicate check (no new enquiry, no merge); Super Admin + Inside Sales told', cl.status === 201 && /^DCL-/.test(CL) && db.prepare('SELECT COUNT(*) n FROM leads').get().n === before + 1 && notes(SA, 'Possible duplicate%') === 1 && notes(IS, 'Possible duplicate%') === 1, `${cl.status} ${CL}`);
  const clB = await call('GET', `/dealer-portal/enquiries/${CL}`, UB); const clA = await call('GET', `/dealer-portal/enquiries/${CL}`, UA);
  check('Duplicate check: visible to dealer A as "Duplicate check", hidden from dealer B', clA.status === 200 && clA.body.claim && clB.status === 404, `${clA.status} ${clB.status}`);
  const dc0 = await call('POST', `/dealer-admin/claims/${CL}/decide`, SA, { decision: 'accept' }); const dcX = await call('POST', `/dealer-admin/claims/${CL}/decide`, ACC, { decision: 'accept', note: 'ok' });
  const dc1 = await call('POST', `/dealer-admin/claims/${CL}/decide`, SA, { decision: 'accept', note: 'Dealer introduced the customer first' });
  const after = await call('GET', '/dealer-portal/enquiries/ENQ-DX1', UA);
  check('Duplicate decision: needs a note and the dealer-management right; accepting links the existing enquiry to dealer A and tells the dealer', dc0.status === 400 && dcX.status === 403 && dc1.status === 200 && db.prepare('SELECT dealer_id FROM leads WHERE id = ?').get('ENQ-DX1').dealer_id === 'DLR-SA' && after.status === 200 && notes(UA, 'Enquiry linked:%') === 1, `${dc0.status} ${dcX.status} ${dc1.status} ${after.status}`);
  const dc2 = await call('POST', `/dealer-admin/claims/${CL}/decide`, SA, { decision: 'reject', note: 'again' });
  check('Duplicate decision: a decided check cannot be decided again', dc2.status === 409, String(dc2.status));

  // ---------------- service + spares
  const svB = await call('POST', '/dealer-portal/service', UA, { lead_id: 'ENQ-DB1', category: 'breakdown', description: 'Machine stopped during the shift' });
  const svBad = await call('POST', '/dealer-portal/service', UA, { lead_id: 'ENQ-DA1', category: 'breakdown', description: 'short' });
  const sv = await call('POST', '/dealer-portal/service', UA, { lead_id: 'ENQ-DA1', category: 'breakdown', priority: 'high', description: 'Sealing jaw not heating since morning', machine_serial: 'SN-001', location: 'Bengaluru plant' });
  const TK = sv.body.ticket;
  check('Service: another dealer\'s customer refused (404), short description refused; a valid one creates a Service Desk ticket', svB.status === 404 && svBad.status === 400 && sv.status === 201 && !!TK && !!db.prepare('SELECT 1 FROM service_complaints WHERE id = ? AND lead_id = ?').get(TK, 'ENQ-DA1'), `${svB.status} ${svBad.status} ${sv.status} ${TK}`);
  const svl = await call('GET', '/dealer-portal/service', UA); const svOtherDealer = await call('GET', `/dealer-portal/service/${TK}`, UB);
  check('Service: support (Karnataka) notified; ticket in A\'s list with a dealer-safe status; B cannot open it', notes(SUP, 'Dealer service request:%') === 1 && ids(svl).includes(TK) && svOtherDealer.status === 404, `${notes(SUP, 'Dealer service request:%')} ${svOtherDealer.status}`);
  const sp = await call('POST', '/dealer-portal/spares', UA, { lead_id: 'ENQ-DA1', part_name: 'Sealing jaw heater', part_number: 'HJ-220', quantity: 2, urgency: 'urgent', related_ticket: TK });
  const spB = await call('POST', '/dealer-portal/spares', UB, { lead_id: 'ENQ-DB1', part_name: 'Belt', quantity: 1, related_ticket: TK });
  check('Spares: request saved for A (Stores + representative told); B cannot link A\'s ticket', sp.status === 201 && notes(ST, 'Spare parts request from dealer%') === 1 && notes(SE, 'Spare parts request from dealer%') === 1 && spB.status === 404, `${sp.status} ${spB.status}`);
  const s0 = await call('POST', `/dealer-admin/spares/${sp.body.id}/status`, ST, { status: 'quoted' }); const sX = await call('POST', `/dealer-admin/spares/${sp.body.id}/status`, ACC, { status: 'approved' });
  const s1 = await call('POST', `/dealer-admin/spares/${sp.body.id}/status`, ST, { status: 'quoted', note: 'Quotation SQ-1 for 2 heaters sent by e-mail' });
  const spl = await call('GET', '/dealer-portal/spares', UA);
  check('Spares: Stores moves the status (note needed for quoted), Accounts cannot; the dealer sees the new status and is told', s0.status === 400 && sX.status === 403 && s1.status === 200 && spl.body.rows[0].status_key === 'quoted' && notes(UA, 'Spare parts request%Quotation%') === 1, `${s0.status} ${sX.status} ${s1.status} ${spl.body.rows && spl.body.rows[0].status_key}`);

  // ---------------- record actions
  const ack = await call('POST', '/dealer-portal/messages', UA, { entity_type: 'quotation', entity_id: 'QT-DA1', kind: 'acknowledged' }); const ack2 = await call('POST', '/dealer-portal/messages', UA, { entity_type: 'quotation', entity_id: 'QT-DA1', kind: 'acknowledged' });
  const ackB = await call('POST', '/dealer-portal/messages', UA, { entity_type: 'quotation', entity_id: 'QT-DB1', kind: 'acknowledged' }); const badK = await call('POST', '/dealer-portal/messages', UA, { entity_type: 'quotation', entity_id: 'QT-DA1', kind: 'approve_discount', body: 'please' });
  check('Quotation: acknowledged once (second refused), B\'s quotation 404, internal actions (e.g. approve) not available', ack.status === 201 && ack2.status === 409 && ackB.status === 404 && badK.status === 400, `${ack.status} ${ack2.status} ${ackB.status} ${badK.status}`);
  // 23 Dec 2026 (decision G): the dealer only acknowledges; Production / Dispatch records the official delivery with evidence.
  const dlOld = await call('POST', '/dealer-portal/messages', UA, { entity_type: 'order', entity_id: 'ORD-DA1', kind: 'delivery_confirmed' });
  const dl0 = await call('POST', '/dealer-portal/messages', UA, { entity_type: 'order', entity_id: 'ORD-DA1', kind: 'delivery_ack' });
  const dlv0 = await call('GET', '/dealer-portal/dispatch', UA);
  const dForm = new FormData(); dForm.append('delivered_on', new Date(Date.now() + 19800000).toISOString().slice(0, 10)); dForm.append('received_by', 'Sample Receiver'); dForm.append('evidence', new Blob([Buffer.from('%PDF-1.4 signed LR sample')], { type: 'application/pdf' }), 'pod.pdf');
  const rec = await call('POST', '/orders/ORD-DA1/delivery', users.production, dForm);
  const dlv = await call('GET', '/dealer-portal/dispatch', UA);
  check('Order: old dealer confirmation refused, acknowledgement does not mark delivery; Production records it and the dispatch list shows delivered with transporter + LR', dlOld.status === 400 && dl0.status === 201 && dlv0.body.rows[0].status !== 'delivered' && rec.status === 200 && dlv.body.rows[0].status === 'delivered' && dlv.body.rows[0].tracking === 'LR-1001', `${dlOld.status} ${dl0.status} ${dlv0.body.rows && dlv0.body.rows[0].status} ${rec.status} ${JSON.stringify(rec.body).slice(0, 120)} ${dlv.body.rows && dlv.body.rows[0].status}`);
  const ur = await call('POST', '/dealer-portal/messages', UA, { entity_type: 'enquiry', entity_id: 'ENQ-DA1', kind: 'update_request', body: 'Customer asks for the visit date' });
  const msgs = await call('GET', '/dealer-admin/messages?status=open', SA); const parent = (msgs.body.rows || []).find((m) => m.id === ur.body.id);
  const rp = await call('POST', '/dealer-admin/messages', SA, { parent_id: ur.body.id, body: 'Visit planned for next Monday' });
  const en = await call('GET', '/dealer-portal/enquiries/ENQ-DA1', UA);
  check('Messages: the dealer\'s update request reaches the admin queue; the reply is shown on the enquiry and the dealer is told', ur.status === 201 && !!parent && rp.status === 201 && en.body.messages.some((m) => !m.from_dealer && /Monday/.test(m.body)) && notes(UA, 'Reply from Technopac%') === 1, `${ur.status} ${!!parent} ${rp.status}`);

  // ---------------- uploads + documents
  const up = await call('POST', '/dealer-portal/uploads/enquiry/ENQ-DA1', UA, pdfForm()); const upB = await call('POST', '/dealer-portal/uploads/enquiry/ENQ-DB1', UA, pdfForm());
  const upExe = await call('POST', '/dealer-portal/uploads/enquiry/ENQ-DA1', UA, pdfForm('run.exe', 'application/x-msdownload'));
  check('Uploads: file saved on A\'s own enquiry; B\'s enquiry 404; an executable refused', up.status === 201 && upB.status === 404 && upExe.status === 400, `${up.status} ${upB.status} ${upExe.status}`);
  const dA = await raw('GET', `/api/dealer-portal/documents/up-${up.body.id}`, UA); const dB = await raw('GET', `/api/dealer-portal/documents/up-${up.body.id}`, UB);
  const fa = await raw('GET', `/api/dealer-portal/documents/file-${FA}`, UA); const fb = await raw('GET', `/api/dealer-portal/documents/file-${FB}`, UA);
  check('Documents: A downloads its upload and its own agreement; B cannot download A\'s upload; A cannot download B\'s file', dA.status === 200 && fa.status === 200 && dB.status === 404 && fb.status === 404, `${dA.status} ${fa.status} ${dB.status} ${fb.status}`);
  const docs = await call('GET', '/dealer-portal/documents', UA);
  check('Documents: A\'s list has its file, its quotation and its upload, nothing of B', docs.status === 200 && docs.body.rows.some((x) => x.key === `file-${FA}`) && docs.body.rows.some((x) => x.key === 'quote-QT-DA1') && !docs.body.rows.some((x) => x.key === `file-${FB}` || x.key === 'quote-QT-DB1'), (docs.body.rows || []).map((x) => x.key).join());

  // ---------------- profile
  const pr0 = await call('PUT', '/dealer-portal/profile', UA, { status: 'active' }); const pr1 = await call('PUT', '/dealer-portal/profile', UA, { contact_person: 'Alpha New Contact', email: 'alpha.new@sample.test', reason: 'New office mail' });
  const pr2 = await call('PUT', '/dealer-portal/profile', UA, { phone: '9800009999' });
  check('Profile: status / commercial fields refused; contact person saved directly; email waits for approval (one request at a time)', pr0.status === 403 && pr1.status === 200 && pr1.body.updated.includes('contact_person') && pr1.body.pending_approval.includes('email') && db.prepare('SELECT email FROM dealers WHERE id = ?').get('DLR-SA').email === 'alpha.office@sample.test' && pr2.status === 409, `${pr0.status} ${pr1.status} ${pr2.status}`);
  const rid = pr1.body.request_id; const apX = await call('POST', `/dealer-admin/profile-requests/${rid}/decide`, SE, { decision: 'approve' }); const ap = await call('POST', `/dealer-admin/profile-requests/${rid}/decide`, SA, { decision: 'approve' });
  check('Profile approval: a salesperson cannot approve; Super Admin approves, the email changes and the dealer is told', apX.status === 403 && ap.status === 200 && db.prepare('SELECT email FROM dealers WHERE id = ?').get('DLR-SA').email === 'alpha.new@sample.test' && notes(UA, 'Profile change approved%') === 1, `${apX.status} ${ap.status}`);

  // ---------------- announcements
  const an = await call('POST', '/dealer-admin/announcements', SA, { title: 'Karnataka dealer meet', body: 'Dealer meet on Friday at the Bengaluru office', kind: 'training', target: { states: ['Karnataka'] } });
  const anA = await call('GET', '/dealer-portal/announcements', UA); const anB = await call('GET', '/dealer-portal/announcements', UB); const anX = await call('POST', '/dealer-admin/announcements', ACC, { title: 'x', body: 'yyyyyy' });
  check('Announcements: targeted to Karnataka - dealer A sees it and is told, dealer B does not; Accounts cannot publish', an.status === 201 && anA.body.rows.some((a) => a.title === 'Karnataka dealer meet') && !anB.body.rows.some((a) => a.title === 'Karnataka dealer meet') && notes(UA, 'Technopac announcement%') === 1 && notes(UB, 'Technopac announcement%') === 0 && anX.status === 403, `${an.status} ${anX.status}`);

  // ---------------- events once
  await call('GET', '/dealer-portal/dashboard', UA); // baseline seen
  db.prepare("UPDATE leads SET status = 'quoted' WHERE id = 'ENQ-DA1'").run();
  await call('GET', '/dealer-portal/dashboard', UA); await call('GET', '/dealer-portal/dashboard', UA);
  require('../services/dealer-portal').runDealerSweep();
  check('Events: a stage change on the dealer\'s enquiry is notified once (dashboard + sweep do not repeat it)', notes(UA, 'A quotation has been prepared: ENQ-DA1') === 1, String(notes(UA, 'A quotation has been prepared: ENQ-DA1')));

  // ---------------- admin: overview, logins
  const ovD = await call('GET', '/dealer-admin/overview', UA); const ovA = await call('GET', '/dealer-admin/overview', ACC); const ov = await call('GET', '/dealer-admin/overview', SA);
  check('Admin: dealers refused; Accounts (answers routed invoice issues, 23 Dec) sees no dealers; Super Admin sees both dealers with performance and the queues', ovD.status === 403 && ovA.status === 200 && !(ovA.body.dealers || []).length && ov.status === 200 && ov.body.dealers.length >= 2 && ov.body.dealers.find((d) => d.id === 'DLR-SA').enquiries >= 3, `${ovD.status} ${ovA.status} ${ov.status}`);
  const lgX = await call('POST', '/dealer-admin/dealers/DLR-SB/logins', SE, { email: 'beta.two@sample.test', reason: 'Sample test change' }); const lg = await call('POST', '/dealer-admin/dealers/DLR-SB/logins', SA, { email: 'beta.two@sample.test', name: 'Sample Beta Two', reason: 'Sample test change' });
  const lgDup = await call('POST', '/dealer-admin/dealers/DLR-SB/logins', SA, { email: 'BETA.TWO@sample.test', reason: 'Sample test change' });
  const li = await fetch(`${server.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'beta.two@sample.test', password: lg.body.temporary_password }) });
  const nu = db.prepare('SELECT * FROM users WHERE email = ?').get('beta.two@sample.test') || {};
  check('Logins: only the Super Admin creates a dealer login (temporary password, must change it, linked to the dealership); duplicate email refused', lgX.status === 403 && lg.status === 201 && li.status === 200 && Number(nu.must_change_password) === 1 && nu.dealer_id === 'DLR-SB' && lgDup.status === 409, `${lgX.status} ${lg.status} ${li.status} ${lgDup.status}`);
  const dis = await call('POST', `/dealer-admin/dealers/DLR-SB/logins/${nu.id}/disable`, SA, { reason: 'Sample test change' }); const li2 = await fetch(`${server.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'beta.two@sample.test', password: lg.body.temporary_password }) });
  const crossLogin = await call('POST', `/dealer-admin/dealers/DLR-SA/logins/${UB}/disable`, SA, { reason: 'Sample test change' });
  check('Logins: a disabled login cannot sign in; a login of another dealership cannot be changed through this dealer', dis.status === 200 && li2.status !== 200 && crossLogin.status === 404, `${dis.status} ${li2.status} ${crossLogin.status}`);

  // ---------------- suspension
  db.prepare("UPDATE dealers SET status = 'suspended' WHERE id = 'DLR-SB'").run();
  const susp = await call('GET', '/dealer-portal/dashboard', UB);
  check('Suspension: a suspended dealership loses portal access at once', susp.status === 401 || susp.status === 403, String(susp.status));
}

run().catch((e) => { console.error(e); results.push(false); }).finally(async () => {
  await tb.stopChild(server);
  const passed = results.filter(Boolean).length;
  console.log(`\nTOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exit(passed === results.length ? 0 : 1);
});
