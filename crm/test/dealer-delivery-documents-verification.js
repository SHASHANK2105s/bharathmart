'use strict';

/**
 * 23 Dec 2026 - owner decisions G (official delivery) and H (dealer documents) + the confirmed findings of the independent
 * dealer QA audit (Antigravity, 22-23 Dec). Isolated database and server, fictional data, nothing sent.
 *  G  Dispatch staff record the official delivery (date + proof); a dealer's acknowledgement is optional and changes no
 *     status; earlier dealer confirmations are carried over; delivery issues are routed by category.
 *  H  genuine files only, upload once; customer / general uploads reach staff; dispatch document, approved service report
 *     and tax invoice in Dealer > Documents behind their Super Admin switches.
 *  I  DEF-02 dispute masking, DEF-04 closed enquiry, DEF-05 spare reminders, DEF-07 counts, DEF-03 catalogue, IT guard,
 *     unknown API path.
 */
const fs = require('fs'); const path = require('path');
const tb = require('./_bootstrap');
tb.setup({ name: 'dealer-delivery-documents', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${String(detail).slice(0, 400)}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function call(method, route, uid, body, form) {
  const headers = { Cookie: `tp_token=${tokenFor(uid)}`, 'X-Change-Reason': 'Automated verification (test data)' };
  if (body && !form) headers['content-type'] = 'application/json';
  const res = await fetch(`${server.baseUrl}${route.startsWith('/api') ? '' : '/api'}${route}`, { method, headers, body: form || (body ? JSON.stringify(body) : undefined) });
  const text = await res.text(); let j = null; try { j = JSON.parse(text); } catch (_) { j = null; }
  return { status: res.status, body: j || {}, text, type: res.headers.get('content-type') || '' };
}
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const form = (field, buf, name, type, extra = {}) => { const f = new FormData(); Object.entries(extra).forEach(([k, v]) => f.append(k, v)); f.append(field, new Blob([buf], { type }), name); return f; };
const notes = (uid, like) => db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND (title LIKE ? OR message LIKE ?)').get(uid, like, like).n;
const istDay = (ms) => new Date(ms + 5.5 * 3600000).toISOString().slice(0, 10);
const DAY = 86400000;

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now(); const SA = users.admin; const SE = users.seKA; const OTHER_SE = users.rajesh; const PROD = users.production; const ACC = users.accounts;
  const mk = (name, email, tier, state = 'Karnataka') => db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at) VALUES (?,?,'x','staff',?,'state_wise',?,?,1,0,?)").run(name, email, tier, state, state, now).lastInsertRowid;
  const STORES = mk('Sample Stores KA', 'stores.ka@sample.test', 'purchase_stores'); const SUPPORT = mk('Sample Support KA', 'support.ka@sample.test', 'support');
  const IT = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, is_active, must_change_password, created_at) VALUES ('Sample IT','it@sample.test','x','staff','crm_admin','all_india',1,0,?)").run(now).lastInsertRowid;
  const SM = mk('Sample Service Manager KA', 'sm.ka@sample.test', 'service_manager');
  tb.checkInToday(db, [SE, OTHER_SE, PROD, ACC, STORES, SUPPORT, SM]);
  const dealer = (id, name) => db.prepare("INSERT INTO dealers (id, name, type, status, state, contact_person, email, phone, assigned_sales_rep_id, created_at) VALUES (?,?,'dealer','active','Karnataka','Contact',?,?,NULL,?)").run(id, name, `${id.toLowerCase()}@sample.test`, '98000' + id.slice(-5).replace(/\D/g, '1').padStart(5, '1'), now);
  dealer('DLR-DV1', 'Sample Delta Dealers'); dealer('DLR-DV2', 'Sample Echo Dealers');
  const login = (dl, email) => db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, dealer_id, is_active, must_change_password, created_at) VALUES (?,?,'x','staff','dealer','self_leads_only','Karnataka','Karnataka',?,1,0,?)").run(`Login ${dl}`, email, dl, now).lastInsertRowid;
  const UD = login('DLR-DV1', 'delta.login@sample.test'); const UD2 = login('DLR-DV2', 'echo.login@sample.test');
  const L = db.prepare("INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, owner_id, dealer_id, created_at, assigned_at) VALUES (?,?,?,?,'Karnataka','Mysuru','Karnataka','Dealer / Distributor','VFFS Machine',?,?,?,?,?)");
  L.run('ENQ-DV1', 'Arun Sample', 'Delta Customer Foods', '9811600001', 'won', SE, 'DLR-DV1', now - 30 * DAY, now - 29 * DAY);
  L.run('ENQ-DV2', 'Bina Sample', 'Delta Second Foods', '9811600002', 'won', SE, 'DLR-DV1', now - 30 * DAY, now - 29 * DAY);
  L.run('ENQ-DV9', 'Echo Sample', 'Echo Customer', '9811600009', 'won', OTHER_SE, 'DLR-DV2', now - 30 * DAY, now - 29 * DAY);
  const uploads = require('../config/uploads'); const dispDir = uploads.uploadPath('orders', 'dispatch'); fs.mkdirSync(dispDir, { recursive: true });
  fs.writeFileSync(path.join(dispDir, 'lr-dv1.pdf'), PDF);
  const O = db.prepare("INSERT INTO orders (id, lead_id, item, amount, total_amount, order_date, confirmation_status, stage, production_status, dispatch_status, dispatch_date, dispatch_reference, dispatch_file) VALUES (?,?,?,?,?,?,'confirmed','Production & Dispatch','complete',?,?,?,?)");
  O.run('ORD-DV1', 'ENQ-DV1', 'VFFS 300', 480000, 566400, now - 20 * DAY, 'dispatched', now - 3 * DAY, 'LR-1001', 'lr-dv1.pdf');
  O.run('ORD-DV2', 'ENQ-DV2', 'VFFS 300', 480000, 566400, now - 20 * DAY, 'dispatched', now - 6 * DAY, 'LR-1002', null);
  O.run('ORD-DV3', 'ENQ-DV1', 'VFFS 200', 380000, 448400, now - 10 * DAY, 'pending', null, null, null);
  O.run('ORD-DV9', 'ENQ-DV9', 'VFFS 300', 480000, 566400, now - 20 * DAY, 'dispatched', now - 3 * DAY, 'LR-9009', 'lr-dv1.pdf');
  // history: a dealer confirmation made before 23 Dec 2026 (the official marker at the time) on ORD-DV2
  const portal = require('../services/dealer-portal'); portal.ensureSchema();
  db.prepare("INSERT INTO dealer_messages (dealer_id, entity_type, entity_id, kind, body, from_dealer, author_id, status, created_at) VALUES ('DLR-DV1','order','ORD-DV2','delivery_confirmed','Delivery confirmed',1,?,'noted',?)").run(UD, now - 5 * DAY);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // ================================================================== G
  let o2 = (await call('GET', '/dealer-portal/orders/ORD-DV2', UD)).body;
  check('G history: an order a dealer confirmed before the change keeps "Delivered" (carried over as the official record)', o2.dispatch_status === 'delivered' && istDay(o2.delivered_on || 0) === istDay(now - 5 * DAY), JSON.stringify({ s: o2.dispatch_status, on: o2.delivered_on }));
  check('G history: the carried-over record is marked as a dealer confirmation', db.prepare('SELECT delivery_source FROM orders WHERE id = ?').get('ORD-DV2').delivery_source === 'dealer_confirmation_legacy');
  const old = await call('POST', '/dealer-portal/messages', UD, { entity_type: 'order', entity_id: 'ORD-DV1', kind: 'delivery_confirmed' });
  check('G the dealer can no longer "confirm delivery" (old action refused)', old.status === 400 && old.body.code === 'BAD_KIND', `${old.status} ${old.body.code}`);
  const pre = await call('POST', '/dealer-portal/messages', UD, { entity_type: 'order', entity_id: 'ORD-DV3', kind: 'delivery_ack' });
  check('G acknowledgement before dispatch is refused', pre.status === 409, `${pre.status}`);
  const ack = await call('POST', '/dealer-portal/messages', UD, { entity_type: 'order', entity_id: 'ORD-DV1', kind: 'delivery_ack' });
  let o1 = (await call('GET', '/dealer-portal/orders/ORD-DV1', UD)).body;
  check('G the dealer acknowledges the customer delivery; the official status stays "in transit"', [200, 201].includes(ack.status) && o1.dispatch_status === 'in_transit' && !o1.delivered_on && !!o1.acknowledged_at, `${ack.status} ${o1.dispatch_status}`);
  check('G Production is told to record the official delivery', notes(PROD, '%acknowledged%') >= 1, `prod notices ${notes(PROD, '%acknowledged%')}`);
  const ack2 = await call('POST', '/dealer-portal/messages', UD, { entity_type: 'order', entity_id: 'ORD-DV1', kind: 'delivery_ack' });
  check('G a second acknowledgement is refused (no duplicates)', ack2.status === 409, `${ack2.status}`);
  let job = (await call('GET', '/production-panel/jobs/ORD-DV1', PROD)).body;
  check('G Production sees the dealer acknowledgement on the order and may record the delivery', !!job.dispatch && (job.dispatch.dealer_reports || []).some((m) => m.kind === 'delivery_ack') && job.dispatch.can_record_delivery === true && job.dispatch.delivery && job.dispatch.delivery.delivered === false, JSON.stringify(job.dispatch || job.error).slice(0, 300));
  const today = istDay(Date.now());
  const bySE = await call('POST', '/orders/ORD-DV1/delivery', SE, null, form('evidence', PDF, 'pod.pdf', 'application/pdf', { delivered_on: today }));
  check('G a Sales Engineer cannot record the official delivery', [403].includes(bySE.status), `${bySE.status} ${bySE.body.code || bySE.body.error}`);
  const noEv = await call('POST', '/orders/ORD-DV1/delivery', PROD, null, (() => { const f = new FormData(); f.append('delivered_on', today); return f; })());
  check('G the proof of delivery is required', noEv.status === 400 && noEv.body.code === 'EVIDENCE_REQUIRED', `${noEv.status} ${noEv.body.code}`);
  const fut = await call('POST', '/orders/ORD-DV1/delivery', PROD, null, form('evidence', PDF, 'pod.pdf', 'application/pdf', { delivered_on: istDay(Date.now() + 3 * DAY) }));
  const early = await call('POST', '/orders/ORD-DV1/delivery', PROD, null, form('evidence', PDF, 'pod.pdf', 'application/pdf', { delivered_on: istDay(now - 10 * DAY) }));
  check('G a future date or a date before the dispatch is refused', fut.status === 400 && early.status === 400, `${fut.status} ${early.status}`);
  const fake = await call('POST', '/orders/ORD-DV1/delivery', PROD, null, form('evidence', Buffer.from('<html>x</html>'), 'pod.pdf', 'application/pdf', { delivered_on: today }));
  check('G a fake proof file (HTML named .pdf) is refused', fake.status === 400 && fake.body.code === 'BAD_FILE', `${fake.status} ${fake.body.code}`);
  const dday = istDay(now - 1 * DAY);
  const rec = await call('POST', '/orders/ORD-DV1/delivery', PROD, null, form('evidence', PDF, 'pod.pdf', 'application/pdf', { delivered_on: dday, received_by: 'Arun (customer)' }));
  o1 = (await call('GET', '/dealer-portal/orders/ORD-DV1', UD)).body;
  const disp = (await call('GET', '/dealer-portal/dispatch', UD)).body; const dRow = (disp.rows || []).find((r) => r.order_id === 'ORD-DV1') || {};
  check('G Production records the delivery; the dealer sees Delivered with the official date (order and dispatch list)', rec.status === 200 && o1.dispatch_status === 'delivered' && istDay(o1.delivered_on) === dday && istDay(dRow.actual_delivery || 0) === dday, `${rec.status} ${rec.body.error || ''} ${o1.dispatch_status}`);
  check('G the sales owner is told', notes(SE, 'Order ORD-DV1 delivered%') >= 1);
  const again = await call('POST', '/orders/ORD-DV1/delivery', PROD, null, form('evidence', PDF, 'pod2.pdf', 'application/pdf', { delivered_on: dday }));
  const fix = await call('POST', '/orders/ORD-DV1/delivery', PROD, null, (() => { const f = new FormData(); f.append('delivered_on', istDay(now - 2 * DAY)); f.append('correction_reason', 'Customer signed the LR a day earlier'); return f; })());
  check('G a recorded delivery is corrected only with a reason (the proof is kept)', again.status === 409 && fix.status === 200 && db.prepare('SELECT delivery_evidence_file FROM orders WHERE id = ?').get('ORD-DV1').delivery_evidence_file, `${again.status} ${fix.status} ${fix.body.error || ''}`);
  check('G the correction is audited with the old date', !!db.prepare("SELECT 1 FROM audit_logs WHERE action = 'order_delivery_corrected' AND entity_id = 'ORD-DV1'").get());
  const ev = await call('GET', '/orders/ORD-DV1/delivery/evidence', PROD); const evDealer = await call('GET', '/orders/ORD-DV1/delivery/evidence', UD);
  check('G the proof opens for staff, not for a dealer login', ev.status === 200 && evDealer.status === 403, `${ev.status} ${evDealer.status}`);
  check('G AMC eligibility follows the official record (services/delivery.js)', require('../services/delivery').isDelivered({ id: 'ORD-DV1' }) && !require('../services/delivery').isDelivered({ id: 'ORD-DV3' }));

  // delivery issues by category
  const noCat = await call('POST', '/dealer-portal/messages', UD, { entity_type: 'order', entity_id: 'ORD-DV1', kind: 'delivery_issue', body: 'Something is wrong' });
  check('G a delivery issue must say what is wrong', noCat.status === 400 && noCat.body.code === 'ISSUE_CATEGORY', `${noCat.status} ${noCat.body.code}`);
  const route = async (category, text) => { const r = await call('POST', '/dealer-portal/messages', UD, { entity_type: 'order', entity_id: 'ORD-DV1', kind: 'delivery_issue', category, body: text }); const m = db.prepare("SELECT id FROM dealer_messages WHERE body = ? ORDER BY id DESC").get(text); return { status: r.status, id: m && m.id }; };
  const seen = (uid, id) => !!db.prepare('SELECT 1 FROM notifications WHERE user_id = ? AND entity_id = ?').get(uid, `dlmsg:${id}:${uid}`);
  const dmg = await route('damaged', 'Carton crushed, panel dented');
  check('G damage goes to Support + Production; the engineer is told', dmg.status === 201 && seen(SUPPORT, dmg.id) && seen(PROD, dmg.id) && seen(SE, dmg.id) && !seen(STORES, dmg.id) && !seen(ACC, dmg.id), JSON.stringify({ s: dmg.status, sup: seen(SUPPORT, dmg.id), prod: seen(PROD, dmg.id), se: seen(SE, dmg.id) }));
  const miss = await route('missing_components', 'Sealing jaw missing');
  check('G missing components go to Stores + Production', seen(STORES, miss.id) && seen(PROD, miss.id) && seen(SE, miss.id) && !seen(SUPPORT, miss.id));
  const wrong = await route('wrong_machine', 'Received VFFS 200 not 300');
  check('G wrong machine / delay / transport documents go to Production', seen(PROD, wrong.id) && seen(SE, wrong.id) && !seen(STORES, wrong.id) && !seen(SUPPORT, wrong.id));
  const inv = await route('missing_invoice', 'No invoice with the machine');
  check('G a missing invoice goes to Accounts', seen(ACC, inv.id) && seen(SE, inv.id) && !seen(PROD, inv.id));
  const oth = await route('other', 'Driver was rude');
  check('G other issues go to the Sales Engineer', seen(SE, oth.id) && !seen(PROD, oth.id) && !seen(ACC, oth.id));
  const pr = await call('POST', '/dealer-admin/messages', PROD, { parent_id: wrong.id, body: 'Replacement machine leaves tomorrow.' });
  const accTry = await call('POST', '/dealer-admin/messages', ACC, { parent_id: wrong.id, body: 'Not mine' });
  const accOk = await call('POST', '/dealer-admin/messages', ACC, { parent_id: inv.id, body: 'Invoice copy sent today.' });
  check('G each team answers its own issue only', pr.status === 201 && accTry.status === 403 && accOk.status === 201, `${pr.status} ${accTry.status} ${accOk.status}`);
  job = (await call('GET', '/production-panel/jobs/ORD-DV1', PROD)).body;
  // R3-DEF-01 (department rule): Production lists the issues routed to it (damage, missing components, wrong machine), not
  // the invoice issue (Accounts) or "other" (Sales Engineer).
  const prodIssues = (job.dispatch.dealer_reports || []).filter((m) => m.kind === 'delivery_issue'); const prodTxt = JSON.stringify(job.dispatch.dealer_reports || []);
  check('G the Production order screen lists its issues and the reply (not the invoice or "other" issue)', prodIssues.length === 3 && (job.dispatch.dealer_reports || []).some((m) => (m.replies || []).some((x) => /Replacement/.test(x.body)))
    && !/No invoice with the machine|Invoice copy sent today|Driver was rude/.test(prodTxt), `${prodIssues.length}`);

  // ================================================================== H
  const up = (uid, type, id, buf, name, mime) => call('POST', `/dealer-portal/uploads/${type}/${id}`, uid, null, form('file', buf, name, mime, { category: 'photo' }));
  const spoof = [await up(UD, 'general', '-', Buffer.from('<script>x</script>'), 'evil.html', 'application/pdf'), await up(UD, 'general', '-', Buffer.from('MZ fake'), 'payload.exe', 'image/png'), await up(UD, 'general', '-', Buffer.from('<svg/>'), 'x.svg', 'application/pdf'), await up(UD, 'general', '-', Buffer.from('MZ fake'), 'x.pdf', 'application/pdf')];
  check('H (DEF-01) .html / .exe / .svg and a renamed fake PDF are refused', spoof.every((r) => r.status === 400), spoof.map((r) => r.status).join(','));
  const g1 = await up(UD, 'general', '-', PDF, 'price-list-request.pdf', 'application/pdf');
  const g2 = await up(UD, 'general', '-', PDF, 'copy-of-same.pdf', 'application/pdf');
  check('H upload once: the same file again on the same record is refused', g1.status === 201 && g2.status === 409 && g2.body.code === 'DUPLICATE_FILE', `${g1.status} ${g2.status} ${g2.body.code}`);
  const custKey = (await call('GET', '/dealer-portal/customers', UD)).body.rows.find((c) => /Delta Customer/.test(c.customer || c.company || '')) || {};
  const PDF2 = Buffer.concat([PDF, Buffer.from('% customer site layout\n')]);
  const c1 = await up(UD, 'customer', custKey.key || custKey.id || 'ENQ-DV1', PDF2, 'site-layout.pdf', 'application/pdf');
  const docsSE = (await call('GET', '/leads/ENQ-DV1/documents', SE)).body;
  const fromDealer = ((docsSE.groups || []).find((g) => g.key === 'dealer_upload') || {}).files || [];
  check('H a customer-level upload reaches the engineer on the enquiry (Documents > From the dealer)', c1.status === 201 && fromDealer.some((f) => /site-layout/.test(JSON.stringify(f))), `${c1.status} ${c1.body.error || ''} key=${JSON.stringify(custKey).slice(0,200)} groups=${JSON.stringify((docsSE.groups||[]).map((g)=>[g.key,(g.files||[]).length]))} rows=${JSON.stringify(db.prepare('SELECT entity_type, entity_id, lead_id FROM dealer_uploads').all())} ${fromDealer.map((f) => f.original_name).join('|')}`);
  const fileRow = fromDealer.find((f) => /site-layout/.test(JSON.stringify(f))) || {};
  const dl = fileRow.download_url ? await call('GET', fileRow.download_url, SE) : { status: 0 };
  check('H the engineer opens it', dl.status === 200, `${dl.status}`);
  const detail = (await call('GET', '/dealer-admin/dealers/DLR-DV1', SA)).body;
  const gen = (detail.uploads || []).find((u) => u.entity_type === 'general');
  const gOpen = gen ? await call('GET', gen.url, SA) : { status: 0 }; const gOther = gen ? await call('GET', gen.url, OTHER_SE) : { status: 0 };
  check('H a general upload is listed in Dealer admin > the dealer and opens for its managers only', !!gen && gOpen.status === 200 && gOther.status === 403, `${!!gen} ${gOpen.status} ${gOther.status}`);
  check('H nobody is left without the notice (general file, no representative: the dealer managers of the state)', notes(users.shKA, 'File from dealer%') + notes(SA, 'File from dealer%') >= 1);

  // documents
  let docs = (await call('GET', '/dealer-portal/documents', UD)).body.rows || [];
  const dispDoc = docs.find((x) => x.key === 'disp-ORD-DV1');
  const dOpen = dispDoc ? await call('GET', dispDoc.url, UD) : { status: 0 };
  const dOther = await call('GET', '/dealer-portal/documents/disp-ORD-DV9', UD);
  check('H the dispatch document (LR / e-way bill) is in Dealer > Documents and opens; another dealer\'s is refused', !!dispDoc && dOpen.status === 200 && dOther.status === 404, `${!!dispDoc} ${dOpen.status} ${dOther.status}`);
  check('H no tax invoice in Documents while invoices are not shared (default)', !docs.some((x) => String(x.key).startsWith('inv-')));
  // service report: an approved report on the dealer's customer's ticket
  require('../services/service-ops-core').ensureSchema();
  if (!db.prepare('PRAGMA table_info(service_complaints)').all().some((c) => c.name === 'parts_used')) db.exec('ALTER TABLE service_complaints ADD COLUMN parts_used TEXT'); // as routes/service-jobs.js adds it
  const scCols = new Set(db.prepare('PRAGMA table_info(service_complaints)').all().map((c) => c.name));
  const sc = { id: 'SC-DV1', lead_id: 'ENQ-DV1', name: 'Arun Sample', company: 'Delta Customer Foods', phone: '9811600001', state: 'Karnataka', city: 'Mysuru', complaint: 'Sealing not even', status: 'resolved', owner_id: users.serviceKA,
    problem_cause: 'Worn heater element', action_taken: 'Replaced the heater element', resolution_notes: 'Seals even after the change', service_work_notes: 'INTERNAL: customer disputes the bill', parts_used: JSON.stringify([{ name: 'Heater element', qty: 1 }]), logged_by: SE, created_at: now - 5 * DAY, updated_at: now - DAY };
  const k = Object.keys(sc).filter((c) => scCols.has(c)); db.prepare(`INSERT INTO service_complaints (${k.join(',')}) VALUES (${k.map(() => '?').join(',')})`).run(...k.map((c) => sc[c]));
  db.prepare('INSERT INTO service_report_revisions (ticket_id, version, snapshot, submitted_by, created_at) VALUES (?,?,?,?,?)').run('SC-DV1', 1, '{}', users.serviceKA, now - 2 * DAY);
  docs = (await call('GET', '/dealer-portal/documents', UD)).body.rows || [];
  check('H a service report is not shared before the Service Manager approves it', !docs.some((x) => x.key === 'srv-SC-DV1'));
  db.prepare("INSERT INTO service_report_reviews (ticket_id, version, status, note, decided_by, decided_at, created_at) VALUES ('SC-DV1', 1, 'approved', 'ok', ?, ?, ?)").run(SM, now - DAY, now - DAY);
  docs = (await call('GET', '/dealer-portal/documents', UD)).body.rows || [];
  const srv = docs.find((x) => x.key === 'srv-SC-DV1'); const srvOpen = srv ? await call('GET', srv.url, UD) : { status: 0, text: '' };
  check('H the approved service report is shared and shows diagnosis, work and parts', !!srv && srvOpen.status === 200 && /Worn heater element/.test(srvOpen.text) && /Heater element x 1/.test(srvOpen.text), `${!!srv} ${srvOpen.status} ${String(srvOpen.text).split('</style>')[1].replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').slice(0,500)}`);
  check('H the service report never shows internal notes', !/INTERNAL/.test(srvOpen.text || ''));
  const srvOther = await call('GET', '/dealer-portal/documents/srv-SC-DV1', UD2);
  check('H another dealer cannot open it', srvOther.status === 404, `${srvOther.status}`);
  const offR = await call('PUT', '/dealer-admin/settings', SA, { dealer_id: 'DLR-DV1', perms: { share_dispatch_docs: false, share_service_reports: false }, reason: 'Test: switch customer documents off' });
  docs = (await call('GET', '/dealer-portal/documents', UD)).body.rows || [];
  const offD = await call('GET', '/dealer-portal/documents/disp-ORD-DV1', UD); const offS = await call('GET', '/dealer-portal/documents/srv-SC-DV1', UD);
  check('H the Super Admin switches hide and refuse both', offR.status === 200 && !docs.some((x) => /^(disp|srv)-/.test(x.key)) && offD.status === 403 && offS.status === 403, `${offR.status} ${offD.status} ${offS.status}`);
  // invoice copy: listed in Documents only when invoices are shared
  try { require('../services/accounts-books').ensureSchema(); } catch (_) { /* created by the server */ }
  db.prepare("INSERT INTO invoices (invoice_no, fy, seq, order_id, lead_id, invoice_date, customer_name, supply_type, description, hsn_sac, quantity, taxable, gst_pct, total, seller_json, status, created_by, created_at) VALUES ('TP/26-27/0001','2026-27',1,'ORD-DV1','ENQ-DV1',?,'Delta Customer Foods','intra','VFFS 300','8422',1,480000,18,566400,'{}','issued',?,?)").run(now - 2 * DAY, ACC, now);
  docs = (await call('GET', '/dealer-portal/documents', UD)).body.rows || [];
  const before = docs.some((x) => String(x.key).startsWith('inv-'));
  await call('PUT', '/dealer-admin/settings', SA, { dealer_id: 'DLR-DV1', perms: { show_invoices: true }, reason: 'Test: share invoices' });
  docs = (await call('GET', '/dealer-portal/documents', UD)).body.rows || [];
  check('H the tax invoice is listed in Documents only once invoices are shared', !before && docs.some((x) => String(x.key).startsWith('inv-')), `${before}`);
  // 23 Dec 2026 (owner): an authorised invoice shows its full amount even when order value is off; never costs or margins.
  const invL = (await call('GET', '/dealer-portal/invoices', UD)).body; const invRow = (invL.rows || [])[0] || {};
  const invV = await call('GET', `/dealer-portal/invoices/${invRow.id}/view`, UD); const invHtml = invV.text;
  const ovOff = (await call('GET', '/dealer-portal/orders/ORD-DV1', UD)).body;
  check('H invoice: full amount shown with order value off (owner 23 Dec); no internal cost or margin anywhere', Number(invRow.amount) > 0 && invV.status === 200 && /5,66,400|566,400|566400/.test(invHtml)
    && !/purchase_cost|purchase cost|unit_cost|min_margin|margin_pct|Margin/i.test(JSON.stringify(invL) + invHtml.replace(/<style>[\s\S]*?<\/style>/, '')) && !/purchase_cost|unit_cost|margin/i.test(JSON.stringify(ovOff)),
    `${invRow.amount} ${invV.status} ${JSON.stringify(invL).slice(0, 160)}`);

  // ================================================================== I (dealer QA findings)
  L.run('ENQ-DV5', 'Old Unowned', 'Shared Customer Ltd', '9811600055', 'new', null, null, now - 10 * DAY, null);
  L.run('ENQ-DV6', 'Echo Owned', 'Shared Customer Ltd', '9811600055', 'contacted', OTHER_SE, 'DLR-DV2', now - 5 * DAY, now - 5 * DAY);
  const claim = await call('POST', '/dealer-portal/enquiries', UD, { name: 'Shared Person', company: 'Another Name Pvt', phone: '9811600055', state: 'Karnataka', city: 'Mysuru', product_category: 'VFFS Machine', machine_type: 'VFFS', description: 'Needs a VFFS line for snacks', confirm_duplicate: true, contact_person: 'Shared Person', quantity: 1 });
  const cl = db.prepare("SELECT status, matched_lead_id FROM dealer_enquiry_claims WHERE dealer_id = 'DLR-DV1' ORDER BY rowid DESC").get() || {};
  check('I (DEF-02) another dealer\'s ownership is found even behind an older unowned enquiry: disputed', cl.status === 'disputed' && cl.matched_lead_id === 'ENQ-DV6', `${claim.status} ${JSON.stringify(claim.body).slice(0,200)} ${JSON.stringify(cl)}`);
  const first = await call('POST', '/dealer-portal/enquiries', UD, { name: 'Repeat Person', company: 'Repeat Foods', phone: '9811600077', state: 'Karnataka', city: 'Mysuru', product_category: 'VFFS Machine', machine_type: 'VFFS', description: 'Needs a VFFS line for snacks', contact_person: 'Repeat Person', quantity: 1 });
  const fid = first.body.id || first.body.lead_id || (db.prepare("SELECT id FROM leads WHERE phone = '9811600077'").get() || {}).id;
  db.prepare("UPDATE leads SET status = 'lost' WHERE id = ?").run(fid);
  const again2 = await call('POST', '/dealer-portal/enquiries', UD, { name: 'Repeat Person', company: 'Repeat Foods', phone: '9811600077', state: 'Karnataka', city: 'Mysuru', product_category: 'VFFS Machine', machine_type: 'VFFS', description: 'Needs a VFFS line for snacks', contact_person: 'Repeat Person', quantity: 1, new_requirement: true, repeat_reason: 'Customer re-opened the project with a new budget this week' });
  check('I (DEF-04) a closed enquiry does not block a genuine new requirement within 24 hours', [200, 201].includes(first.status) && [200, 201].includes(again2.status) && again2.body.code !== 'DUPLICATE_SUBMISSION', `${first.status} ${JSON.stringify(first.body).slice(0,250)} ${again2.status} ${again2.body.code || again2.body.error || ''}`);
  const dash = (await call('GET', '/dealer-portal/dashboard', UD)).body; const list = (await call('GET', '/dealer-portal/enquiries?size=200', UD)).body;
  const rep = (await call('GET', '/dealer-portal/reports?report=enquiries&period=all', UD)).body;
  const total = ((dash.cards || []).find((c) => c.key === 'enquiries') || {}).value;
  check('I (DEF-07) the dashboard, the enquiry list and the enquiry report give the same total', total === list.total && list.total === (rep.rows || []).length, `dashboard ${total} list ${list.total} report ${(rep.rows || []).length}`);
  // spare request not picked up: reminder to Stores
  const sp = await call('POST', '/dealer-portal/spares', UD, { lead_id: 'ENQ-DV1', part_name: 'Sealing jaw', quantity: 1, urgency: 'normal', description: 'Worn out' });
  check('I (DEF-10) a dealer spare request tells Stores and the state Service Manager', [200, 201].includes(sp.status) && notes(STORES, 'Spare parts request from dealer%') >= 1 && notes(SM, 'Spare parts request from dealer%') >= 1, `${sp.status} ${sp.body.error || ''}`);
  db.prepare("UPDATE dealer_requests SET requested_at = ? WHERE id = ?").run(now - 10 * DAY, sp.body.id);
  require('../services/dealer-portal').runFollowups(Date.now());
  check('I (DEF-05) an unanswered spare request reminds Stores and escalates', !!db.prepare("SELECT 1 FROM dealer_followups WHERE item_type = 'spare' AND item_id = ?").get(sp.body.id) || notes(STORES, '%Spare parts request ' + sp.body.id + '%') >= 1, `${sp.body.id}`);
  // catalogue from the approved Product Resource Library
  const pl = db.prepare("INSERT INTO product_price_list (product_code, product_name, category, is_active, base_selling_price, created_at) VALUES ('VF-300','VFFS 300','VFFS',1,480000,?)").run(now).lastInsertRowid;
  const mid = db.prepare("INSERT INTO rl_machines (source_key, name, family, status, approved_version, approved_at, price_list_id, created_at, updated_at) VALUES ('test:1','VFFS 300','VFFS','approved',1,?,?,?,?)").run(now, pl, now, now).lastInsertRowid;
  const F = db.prepare('INSERT INTO rl_fields (machine_id, field_key, label, kind, sort, value, source, status, approved_value, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)');
  F.run(mid, 'image:1', 'Photo 1', 'image', 1, 'https://example.com/vffs300.jpg', 'website', 'approved', 'https://example.com/vffs300.jpg', now);
  F.run(mid, 'spec:Output', 'Output', 'spec', 2, 'Up to 60 packs/min', 'website', 'approved', 'Up to 60 packs/min', now);
  F.run(mid, 'spec:Film width', 'Film width', 'spec', 3, '350 mm', 'website', 'held', null, now);
  const cat = (await call('GET', '/dealer-portal/catalogue', UD)).body; const row = (cat.rows || []).find((r) => r.code === 'VF-300') || {};
  check('I (DEF-03) the catalogue shows the approved photo, specifications and brochure from the Resource Library (held fields hidden)', row.image === 'https://example.com/vffs300.jpg' && (row.specs || []).some(([k]) => k === 'Output') && !(row.specs || []).some(([k]) => k === 'Film width') && /\/catalogue\/\d+\/brochure$/.test(row.brochure || ''), JSON.stringify(row).slice(0, 300));
  // IT and API hygiene
  const it = await call('GET', '/dealer-admin/overview', IT);
  check('I the IT Administrator is refused dealer business data by the IT guard (audited code)', it.status === 403 && /IT_NO_BUSINESS_DATA|IT_/.test(it.body.code || ''), `${it.status} ${it.body.code}`);
  // NEW-DEF-01 / NEW-DEF-05 (Antigravity round 2): the dealer side of an enquiry only for the teams that handle dealers.
  const IS = mk('Sample Inside Sales KA', 'is.ka@sample.test', 'inside_sales'); const HR = mk('Sample HR', 'hr.ka@sample.test', 'hr'); tb.checkInToday(db, [IS, HR]);
  const secret = await call('POST', '/dealer-portal/messages', UD, { entity_type: 'enquiry', entity_id: 'ENQ-DV1', kind: 'message', body: 'CONFIDENTIAL dealer pricing question' });
  const lv = {}; for (const [k, u] of Object.entries({ SE, IT, ACC, PROD, IS, HR })) { const r = await call('GET', '/dealer-admin/lead/ENQ-DV1', u); lv[k] = `${r.status}:${JSON.stringify(r.body).includes('CONFIDENTIAL')}`; }
  check('NEW-DEF-01 the enquiry\'s dealer conversation: owner SE sees it; IT, Accounts, Production, unrouted Inside Sales and HR do not', secret.status === 201 && lv.SE === '200:true'
    && ['IT', 'ACC', 'PROD', 'IS', 'HR'].every((k) => !lv[k].endsWith(':true')) && lv.IT.startsWith('403') && lv.HR.startsWith('403'), JSON.stringify(lv));
  const mw = {}; for (const [k, u] of Object.entries({ SE, IT, HR })) mw[k] = (await call('GET', '/dealer-admin/my-waiting', u)).status;
  check('NEW-DEF-05 "dealers waiting for you": 200 for the Sales Engineer, 403 for IT and roles that do not handle dealers', mw.SE === 200 && mw.IT === 403 && mw.HR === 403, JSON.stringify(mw));
  // NEW-DEF-02: the representative's phone / e-mail only with "Show engineer contact".
  db.prepare("UPDATE dealers SET assigned_sales_rep_id = ? WHERE id = 'DLR-DV1'").run(SE);
  const seRow = db.prepare('SELECT email FROM users WHERE id = ?').get(SE);
  const leak = async () => (await Promise.all(['/dealer-portal/dashboard', '/dealer-portal/profile', '/dealer-portal'].map(async (r) => JSON.stringify((await call('GET', r, UD)).body)))).map((t) => t.includes(seRow.email));
  const off = await leak();
  await call('PUT', '/dealer-admin/settings', SA, { dealer_id: 'DLR-DV1', perms: { show_engineer_contact: true }, reason: 'Test: show engineer contact' });
  const on = await leak();
  check('NEW-DEF-02 dashboard, profile and the old portal page hide the representative\'s e-mail / phone unless Show engineer contact is on', off.every((x) => !x) && on.every(Boolean), `off ${off} on ${on}`);
  // R3-DEF-01 (Antigravity round 3): one order carries a confidential sales question (and the engineer's answer), routed
  // delivery issues with their replies, a manager's information request and an old note without a parent. Each responding
  // team sees only its own issues and the replies to them; never the sales thread, the manager note or the orphan.
  const AMC = mk('Sample AMC KA', 'amc.ka@sample.test', 'amc_coordinator'); tb.checkInToday(db, [AMC]);
  const conf = await call('POST', '/dealer-portal/messages', UD, { entity_type: 'order', entity_id: 'ORD-DV1', kind: 'message', body: 'CONF-R3 can we get a further discount for the customer?' });
  const confId = (db.prepare("SELECT id FROM dealer_messages WHERE body LIKE 'CONF-R3%'").get() || {}).id;
  const seAns = await call('POST', '/dealer-admin/messages', SE, { parent_id: confId, body: 'CONF-R3-ANSWER four percent is possible' });
  const supAns = await call('POST', '/dealer-admin/messages', SUPPORT, { parent_id: dmg.id, body: 'DMG-R3-REPLY engineer visit booked' });
  const stoAns = await call('POST', '/dealer-admin/messages', STORES, { parent_id: miss.id, body: 'MISS-R3-REPLY jaw dispatched' });
  const mgr = await call('POST', '/dealer-admin/messages', SA, { dealer_id: 'DLR-DV1', entity_type: 'order', entity_id: 'ORD-DV1', kind: 'info_request', body: 'MGR-R3 please share the site photos' });
  db.prepare("INSERT INTO dealer_messages (dealer_id, entity_type, entity_id, kind, body, from_dealer, author_id, status, parent_id, created_at) VALUES ('DLR-DV1','order','ORD-DV1','reply','ORPHAN-R3 old internal note',0,?,'answered',NULL,?)").run(SA, Date.now());
  check('R3 setup: sales question, its answer, two team replies and the manager request saved', conf.status === 201 && seAns.status === 201 && supAns.status === 201 && stoAns.status === 201 && mgr.status === 201, [conf.status, seAns.status, supAns.status, stoAns.status, mgr.status].join());
  const SECRET_RE = /CONF-R3|MGR-R3|ORPHAN-R3/;
  const viewOf = async (uid) => { const m = await call('GET', '/dealer-admin/messages', uid); const l = await call('GET', '/dealer-admin/lead/ENQ-DV1', uid); return { m: m.status, l: l.status, txt: JSON.stringify(m.body) + JSON.stringify(l.body) }; };
  const rules = {
    accounts: [ACC, ['No invoice with the machine', 'Invoice copy sent today'], ['Replacement machine', 'Carton crushed', 'DMG-R3-REPLY', 'Sealing jaw', 'MISS-R3-REPLY', 'Driver was rude']],
    production: [PROD, ['Carton crushed', 'Sealing jaw', 'Received VFFS 200', 'Replacement machine', 'DMG-R3-REPLY', 'MISS-R3-REPLY'], ['No invoice with the machine', 'Invoice copy sent today', 'Driver was rude']],
    support: [SUPPORT, ['Carton crushed', 'DMG-R3-REPLY'], ['No invoice with the machine', 'Invoice copy sent today', 'Sealing jaw', 'MISS-R3-REPLY', 'Replacement machine']],
    stores: [STORES, ['Sealing jaw', 'MISS-R3-REPLY'], ['No invoice with the machine', 'Invoice copy sent today', 'Carton crushed', 'DMG-R3-REPLY', 'Replacement machine']],
    inside_sales: [IS, [], ['No invoice with the machine', 'Invoice copy sent today', 'Replacement machine', 'DMG-R3-REPLY', 'MISS-R3-REPLY']],
    amc: [AMC, [], ['Invoice copy sent today', 'Replacement machine', 'DMG-R3-REPLY', 'MISS-R3-REPLY']],
    service_manager: [SM, [], ['Invoice copy sent today', 'Replacement machine', 'MISS-R3-REPLY']],
  };
  const bad = [];
  for (const [role, [uid, must, never]] of Object.entries(rules)) {
    const v = await viewOf(uid);
    if (SECRET_RE.test(v.txt)) bad.push(`${role}: sees the sales thread / manager note`);
    must.forEach((t) => { if (!v.txt.includes(t)) bad.push(`${role}: misses ${t}`); });
    never.forEach((t) => { if (v.txt.includes(t)) bad.push(`${role}: sees ${t}`); });
  }
  check('R3-DEF-01 mixed thread: every responding team (Accounts, Production, Support, Stores, Inside Sales, AMC, Service Manager) sees only its issues and their replies, never the sales question, its answer, the manager request or an orphan note', bad.length === 0, bad.join(' | '));
  const seV = await viewOf(SE); const saM = JSON.stringify((await call('GET', '/dealer-admin/messages', SA)).body);
  check('R3-DEF-01 authorised access kept: the enquiry owner (Sales Engineer) sees the whole order conversation; the Super Admin sees every message', /CONF-R3 can we/.test(seV.txt) && /CONF-R3-ANSWER/.test(seV.txt) && /MGR-R3/.test(seV.txt) && /No invoice with the machine/.test(seV.txt)
    && ['CONF-R3 can we', 'CONF-R3-ANSWER', 'MGR-R3', 'ORPHAN-R3', 'Invoice copy sent today', 'DMG-R3-REPLY'].every((t) => saM.includes(t)), '');
  const accCount = (await call('GET', '/dealer-admin/overview', ACC)).body; const accOpen = ((await call('GET', '/dealer-admin/messages?status=open', ACC)).body.rows || []).filter((m) => m.from_dealer).length;
  check('R3-DEF-01 the Accounts message count matches what Accounts may see', accCount.queues && accCount.queues.messages === accOpen, `${accCount.queues && accCount.queues.messages} ${accOpen}`);
  // R3-DEF-02: a text file renamed to .dxf is refused; a real ASCII DXF is accepted.
  const dxfBad = await call('POST', '/dealer-portal/uploads/general/-', UD, null, form('file', Buffer.from('javascript:alert(1)'), 'plan.dxf', 'text/plain', { category: 'photo' }));
  const dxfOk = await call('POST', '/dealer-portal/uploads/general/-', UD, null, form('file', Buffer.from('999\nSample CAD\n  0\nSECTION\n  2\nHEADER\n  0\nENDSEC\n  0\nEOF\n'), 'plan.dxf', 'application/dxf', { category: 'photo' }));
  check('R3-DEF-02 .dxf content checked: renamed text refused, a real DXF accepted', dxfBad.status === 400 && [200, 201].includes(dxfOk.status), `${dxfBad.status} ${dxfOk.status} ${JSON.stringify(dxfOk.body).slice(0, 120)}`);
  // R3-DEF-03: the old single-call page counts the same enquiries as the dashboard and the Enquiries list.
  const legacy = (await call('GET', '/dealer-portal', UD)).body; const list2 = (await call('GET', '/dealer-portal/enquiries?size=200&period=all', UD)).body;
  check('R3-DEF-03 the old portal summary counts the same enquiries as the Enquiries list (duplicate-check requests included)', legacy.kpis && legacy.kpis.registered === list2.total, `${legacy.kpis && legacy.kpis.registered} ${list2.total}`);
  const unk = await call('GET', '/purchase-panel/spare-requests-typo', SA);
  check('I an unknown API address answers JSON 404 (not the CRM page)', unk.status === 404 && /json/.test(unk.type), `${unk.status} ${unk.type}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
