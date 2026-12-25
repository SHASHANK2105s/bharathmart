'use strict';

/**
 * Dealer Portal security corrections (19 Dec 2026, from the read-only audit of the same day). Isolated DB / server,
 * fictional dealers and customers only; e-mail and WhatsApp switched off.
 *   F9  /docs (internal reports) needs sign-in as Super Admin or IT Administrator; public/docs stays public.
 *   F1  the payment label reaches a dealer only when "Show payment status" is on (list, detail, legacy portal API).
 *   F2  the order confirmation PDF (value, payments, balance) only when order value AND payment amounts are allowed.
 *   F3  a file uploaded on the internal Dealers screen is internal until a manager shares it (share / unshare audited).
 *   F4  while a revision is being prepared the dealer sees no unsent specification, payment plan, terms or PDF.
 *   F5  an order Technopac has not confirmed is not reachable by any dealer path (page, documents, messages, uploads).
 *   F6  the old request address cannot bypass the "Allow spare parts requests" switch and routes to Stores.
 * Plus cross-dealer and not-signed-in access to every new or changed path.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'dealer-security-fixes', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); };
const tok = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, dealer_id: u.dealer_id, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function raw(method, route, uid, body, form) {
  const headers = uid ? { Cookie: `tp_token=${tok(uid)}` } : {};
  if (body && !form) headers['content-type'] = 'application/json';
  return fetch(`${server.baseUrl}${route}`, { method, headers, body: form || (body ? JSON.stringify(body) : undefined), redirect: 'manual' });
}
async function call(method, route, uid, body) {
  const res = await raw(method, `/api${route}`, uid, body);
  let j = {}; try { j = await res.json(); } catch (_) { /* not json */ }
  return { status: res.status, body: j || {} };
}
const add = (name, email, tier, o = {}) => db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, availability_status, created_at, dealer_id) VALUES (?,?,'x',?,?,?,'Karnataka','Karnataka',1,0,'Active',?,?)")
  .run(name, email, o.role || 'staff', tier, o.scope || 'self_leads_only', Date.now(), o.dealer || null).lastInsertRowid;
const settings = (SA, defaults, reason) => call('PUT', '/dealer-admin/settings', SA, { defaults, reason });

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now(); const DAY = 86400000; const SA = users.admin; const SE = users.rajesh;
  const IT = add('IT Sample', 'it@sec.test', 'crm_admin', { scope: 'all_india' });
  const STO = add('Stores Sample', 'stores@sec.test', 'purchase_stores', { scope: 'all_india' });
  require('../services/sales-engineer-coverage').validateAndSave(SE, { states: [{ state: 'Karnataka', all_cities: true }], product_families: [], all_products: true });
  tb.checkInToday(db, [SE]);
  const D = db.prepare("INSERT INTO dealers (id, name, type, status, state, assigned_sales_rep_id, created_at) VALUES (?,?,'dealer','active','Karnataka',?,?)");
  D.run('DLR-SA', 'Secure Alpha Dealers', SE, now); D.run('DLR-SB', 'Secure Beta Dealers', SE, now);
  const A = add('Alpha Login', 'a@sec.test', 'dealer', { dealer: 'DLR-SA' }); const B = add('Beta Login', 'b@sec.test', 'dealer', { dealer: 'DLR-SB' });
  const L = db.prepare("INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, owner_id, dealer_id, created_at, assigned_at) VALUES (?,?,?,?,'Karnataka','Mysuru','Karnataka','Dealer / Distributor','VFFS Machine',?,?,?,?,?)");
  L.run('ENQ-S1', 'Ravi Sample', 'Sample Snacks', '9811400001', 'won', SE, 'DLR-SA', now - 30 * DAY, now - 30 * DAY);
  L.run('ENQ-S2', 'Mala Sample', 'Sample Masala', '9811400002', 'quoted', SE, 'DLR-SA', now - 10 * DAY, now - 10 * DAY);
  const Q = db.prepare('INSERT INTO quotations (id, lead_id, item, amount, net_amount, gst_amount, total_amount, status, approval_status, version_number, created_by, created_at, technical_summary, valid_till) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
  const vt = new Date(now + 15 * DAY).toISOString().slice(0, 10);
  Q.run('QT-S1', 'ENQ-S1', 'VFFS Machine 300', '500000', 500000, 90000, 590000, 'won', 'approved', 1, SE, now - 25 * DAY, 'Sent spec: 40 packs per minute', vt);
  Q.run('QT-S2', 'ENQ-S2', 'Band Sealer', '60000', 60000, 10800, 70800, 'sent', 'approved', 1, SE, now - 9 * DAY, 'Sent spec: 10 mm seal', vt);
  db.prepare("INSERT INTO quotation_sends (quotation_id, channel, sent_by, created_at, delivery_status) VALUES ('QT-S1','Email',?,?,'sent'),('QT-S2','Email',?,?,'sent')").run(SE, now - 24 * DAY, SE, now - 8 * DAY);
  db.prepare("INSERT INTO orders (id, lead_id, quote_id, item, amount, net_amount, total_amount, order_date, confirmation_status, confirmed_at) VALUES ('ORD-S1','ENQ-S1','QT-S1','VFFS Machine 300','500000',500000,590000,?,'confirmed',?)").run(now - 20 * DAY, now - 19 * DAY);
  db.prepare("INSERT INTO orders (id, lead_id, item, amount, total_amount, order_date, confirmation_status) VALUES ('ORD-S9','ENQ-S2','Band Sealer','60000',70800,?,'pending')").run(now - DAY);
  require('../services/dealer-portal').ensureSchema();
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '', DEALER_DUP_CHECK_LIMIT: '5' } });
  // payment_plan is added lazily by the quotation code; add it here so the setup does not race the server.
  require('../services/salesman-discount-rule').ensureColumns();
  db.prepare("UPDATE quotations SET payment_plan = ? WHERE id = 'QT-S2'").run(JSON.stringify([{ label: 'Advance', pct: 50 }]));

  // ---------------- F9 /docs
  const docPath = '/docs/DEALER_PANEL_FINAL_ACCEPTANCE_2026-12-12.md';
  const anon = await raw('GET', docPath); const anonHead = await raw('HEAD', docPath);
  check('F9 /docs: an internal report is refused without signing in (GET and HEAD 401, no content)', anon.status === 401 && anonHead.status === 401 && !/Acceptance/.test(await anon.text()), `${anon.status} ${anonHead.status}`);
  const asDealer = await raw('GET', docPath, A); const asSE = await raw('GET', docPath, SE);
  check('F9 /docs: a dealer and a Sales Engineer are refused (403)', asDealer.status === 403 && asSE.status === 403, `${asDealer.status} ${asSE.status}`);
  const asSA = await raw('GET', docPath, SA); const asIT = await raw('GET', docPath, IT);
  check('F9 /docs: the Super Admin and the IT Administrator still open it, not cached publicly', asSA.status === 200 && asIT.status === 200 && /private/.test(asSA.headers.get('cache-control') || ''), `${asSA.status} ${asIT.status} ${asSA.headers.get('cache-control')}`);
  const shot = await raw('GET', '/docs/TECHNOPAC_CRM_PANEL_DOCUMENTATION/2.18_Dealer_Distributor_Login/screenshots/01-dashboard.png');
  // Encoded "../" must never return a file outside docs/ (the app shell answering an unknown address is fine); "/docs/" is no listing.
  const escapes = await Promise.all(['/docs/%2e%2e/package.json', '/docs/..%2fpackage.json', '/docs/%2e%2e%2f.env'].map(async (p) => { const r = await raw('GET', p, SA); return { s: r.status, t: await r.text() }; }));
  const dir = await raw('GET', '/docs/', SA); const dirText = await dir.text();
  check('F9 /docs: screenshots refused without sign-in; encoded "../" never returns package.json or .env; no folder listing', shot.status === 401 && escapes.every((e) => !/"dependencies"|JWT_SECRET|SMTP_/.test(e.t)) && !/DEALER_PANEL_FINAL_ACCEPTANCE|TECHNOPAC_CRM_PANEL_DOCUMENTATION/.test(dirText), `${shot.status} ${escapes.map((e) => e.s).join('/')} ${dir.status}`);
  const pub = await raw('GET', '/docs/WEBSITE_DEVELOPER_INTEGRATION_SPECIFICATION.pdf'); const up = await raw('GET', '/uploads/dealers/x.pdf');
  check('F9 other static paths: the public website-developer specification stays public; /uploads still needs sign-in', pub.status === 200 && up.status === 401, `${pub.status} ${up.status}`);

  // ---------------- F1 payment status
  const o1 = await call('GET', '/dealer-portal/orders/ORD-S1', A); const ol = await call('GET', '/dealer-portal/orders', A); const legacy = await call('GET', '/dealer-portal', A);
  const legacyOrder = ((legacy.body || {}).orders || []).find((x) => x.id === 'ORD-S1') || {};
  check('F1 payment status OFF (default): no payment label in the order page, order list or legacy portal API', o1.status === 200 && o1.body.payment_status == null && (ol.body.rows || []).every((r) => r.payment_status == null) && legacyOrder.payment_status == null, JSON.stringify([o1.body.payment_status, legacyOrder.payment_status]));
  await settings(SA, { show_payment_status: true }, 'Test: payment status on');
  const o1on = await call('GET', '/dealer-portal/orders/ORD-S1', A);
  check('F1 payment status ON: the label appears', /Payment pending|Part paid|Paid/.test(o1on.body.payment_status || ''), o1on.body.payment_status);
  await settings(SA, { show_payment_status: false }, 'Test: payment status off');

  // ---------------- F2 order confirmation PDF
  require('../services/order-confirmation').ensureSchema();
  await require('../services/order-confirmation').send('ORD-S1', db.prepare('SELECT * FROM users WHERE id = ?').get(SA), {});
  const oc = db.prepare("SELECT id FROM order_confirmations WHERE order_id = 'ORD-S1'").get();
  const docsOff = await call('GET', '/dealer-portal/documents', A); const ocOff = await raw('GET', `/api/dealer-portal/documents/oc-${oc.id}`, A); const o1docs = await call('GET', '/dealer-portal/orders/ORD-S1', A);
  check('F2 order value / payment amounts OFF: the order confirmation is not listed, not on the order page and its direct address answers 404', !JSON.stringify(docsOff.body).includes(`oc-${oc.id}`) && !JSON.stringify(o1docs.body.documents || []).includes('oc-') && ocOff.status === 404, `${ocOff.status}`);
  await settings(SA, { show_order_value: true }, 'Test: order value on only');
  const ocHalf = await raw('GET', `/api/dealer-portal/documents/oc-${oc.id}`, A);
  check('F2 only one of the two permissions ON: still refused', ocHalf.status === 404, String(ocHalf.status));
  await settings(SA, { show_order_value: true, show_payment_amounts: true }, 'Test: both on');
  const docsOn = await call('GET', '/dealer-portal/documents', A); const ocOn = await raw('GET', `/api/dealer-portal/documents/oc-${oc.id}`, A); const ocB = await raw('GET', `/api/dealer-portal/documents/oc-${oc.id}`, B);
  check('F2 both ON: listed and downloadable as a PDF; another dealer still gets 404', JSON.stringify(docsOn.body).includes(`oc-${oc.id}`) && ocOn.status === 200 && /pdf/.test(ocOn.headers.get('content-type') || '') && ocB.status === 404, `${ocOn.status} ${ocB.status}`);
  await settings(SA, { show_order_value: false, show_payment_amounts: false }, 'Test: back to defaults');

  // ---------------- F3 internal files
  const form = (name, share) => { const f = new FormData(); f.append('file_type', 'pricing_sheet'); if (share !== undefined) f.append('share_with_dealer', share); f.append('file', new Blob([Buffer.from('%PDF-1.4 sample')], { type: 'application/pdf' }), name); return f; };
  const upInternal = await raw('POST', '/api/dealers/DLR-SA/files', SA, null, form('internal-pricing.pdf'));
  const fid = (await upInternal.json()).id;
  const dd = await call('GET', '/dealer-portal/documents', A); const dGet = await raw('GET', `/api/dealer-portal/documents/file-${fid}`, A);
  check('F3 a file uploaded on the Dealers screen without "share" stays internal (not listed, direct address 404)', upInternal.status === 201 && !JSON.stringify(dd.body).includes('internal-pricing.pdf') && dGet.status === 404, `${upInternal.status} ${dGet.status}`);
  const dShare = await call('POST', `/dealers/DLR-SA/files/${fid}/share`, A, { share: true }); const seShare = await call('POST', `/dealers/DLR-SA/files/${fid}/share`, SE, { share: true });
  check('F3 a dealer or a Sales Engineer cannot publish a file', dShare.status === 403 && seShare.status === 403, `${dShare.status} ${seShare.status}`);
  const sh = await call('POST', `/dealers/DLR-SA/files/${fid}/share`, SA, { share: true }); const dd2 = await call('GET', '/dealer-portal/documents', A); const dGet2 = await raw('GET', `/api/dealer-portal/documents/file-${fid}`, A); const bGet = await raw('GET', `/api/dealer-portal/documents/file-${fid}`, B);
  check('F3 shared by a manager: visible and downloadable for that dealer only; the share is audited', sh.status === 200 && JSON.stringify(dd2.body).includes('internal-pricing.pdf') && dGet2.status === 200 && bGet.status === 404 && !!db.prepare("SELECT 1 FROM audit_logs WHERE action = 'dealer_file_shared'").get(), `${sh.status} ${dGet2.status} ${bGet.status}`);
  await call('POST', `/dealers/DLR-SA/files/${fid}/share`, SA, { share: false }); const dGet3 = await raw('GET', `/api/dealer-portal/documents/file-${fid}`, A);
  const upShared = await raw('POST', '/api/dealers/DLR-SA/files', SA, null, form('shared-brochure.pdf', '1'));
  const dd3 = await call('GET', '/dealer-portal/documents', A);
  check('F3 "Stop sharing" hides it again; ticking "Share with dealer" at upload publishes at once', dGet3.status === 404 && upShared.status === 201 && JSON.stringify(dd3.body).includes('shared-brochure.pdf'), `${dGet3.status} ${upShared.status}`);

  // ---------------- F4 unsent revision
  const before = await call('GET', '/dealer-portal/quotations/QT-S2', A);
  db.prepare("INSERT INTO quotation_revisions (quotation_id, version_number, item, net_amount, gst_amount, total_amount, amount, approval_status, created_by, created_at) VALUES ('QT-S2',1,'Band Sealer',60000,10800,70800,'60000','approved',?,?)").run(SE, now - 1000);
  db.prepare("UPDATE quotations SET version_number = 2, status = 'draft', approval_status = 'pending', net_amount = 55000, total_amount = 64900, technical_summary = 'UNSENT DRAFT SPEC', payment_plan = ? WHERE id = 'QT-S2'").run(JSON.stringify([{ label: 'UNSENT PLAN', pct: 10 }]));
  const during = await call('GET', '/dealer-portal/quotations/QT-S2', A); const list = await call('GET', '/dealer-portal/quotations', A);
  const dj = JSON.stringify(during.body) + JSON.stringify(list.body);
  check('F4 before the revision the sent specification and plan are shown', /10 mm seal/.test(before.body.specifications || '') && Array.isArray(before.body.payment_plan), JSON.stringify(before.body.specifications));
  check('F4 during an unsent revision: sent price and version kept; no draft specification, plan, terms, price or PDF', during.status === 200 && during.body.price === 70800 && during.body.version === 1 && during.body.specifications == null && during.body.payment_plan == null && during.body.payment_terms == null && during.body.pdf == null && !/UNSENT|64900|55000/.test(dj), JSON.stringify({ p: during.body.price, s: during.body.specifications }));
  const docsRev = await call('GET', '/dealer-portal/documents', A); const pdfRev = await raw('GET', '/api/dealer-portal/documents/quote-QT-S2', A);
  check('F4 during the revision the Documents list offers no quotation PDF and its address is refused', !JSON.stringify(docsRev.body).includes('quote-QT-S2') && pdfRev.status === 409, String(pdfRev.status));
  db.prepare("UPDATE quotations SET status = 'sent', approval_status = 'approved' WHERE id = 'QT-S2'").run();
  db.prepare("INSERT INTO quotation_sends (quotation_id, channel, sent_by, created_at, delivery_status) VALUES ('QT-S2','Email',?,?,'sent')").run(SE, now);
  const after = await call('GET', '/dealer-portal/quotations/QT-S2', A);
  check('F4 once the revision is sent, the dealer sees version 2 with its specification', after.body.version === 2 && after.body.price === 64900 && /UNSENT DRAFT SPEC/.test(after.body.specifications || '') && !!after.body.pdf, JSON.stringify({ v: after.body.version, p: after.body.price }));

  // ---------------- F5 unconfirmed order
  const uo = await call('GET', '/dealer-portal/orders/ORD-S9', A); const um = await call('POST', '/dealer-portal/messages', A, { entity_type: 'order', entity_id: 'ORD-S9', kind: 'message', body: 'When will it ship?' });
  const uf = new FormData(); uf.append('file', new Blob([Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13])], { type: 'image/png' }), 'x.png');
  const uu = await raw('POST', '/api/dealer-portal/uploads/order/ORD-S9', A, null, uf); const ul = await call('GET', '/dealer-portal/orders', A);
  check('F5 an unconfirmed own order: page, message and upload all answer 404; not in the list', uo.status === 404 && um.status === 404 && uu.status === 404 && !JSON.stringify(ul.body).includes('ORD-S9'), `${uo.status} ${um.status} ${uu.status}`);
  db.prepare("UPDATE orders SET confirmation_status = 'confirmed', confirmed_at = ? WHERE id = 'ORD-S9'").run(now);
  const uo2 = await call('GET', '/dealer-portal/orders/ORD-S9', A); const uoB = await call('GET', '/dealer-portal/orders/ORD-S9', B);
  check('F5 once Technopac confirms it, the dealer opens it; another dealer still gets 404', uo2.status === 200 && uo2.body.id === 'ORD-S9' && uoB.status === 404, `${uo2.status} ${uoB.status}`);

  // ---------------- F6 legacy request address
  await settings(SA, { allow_spares: false }, 'Test: spares off');
  const l1 = await call('POST', '/dealer-portal/requests', A, { type: 'spare_parts', details: 'Sealing jaw through the old address' });
  const l2 = await call('POST', '/dealer-portal/requests', A, { type: 'spare_parts', lead_id: 'ENQ-S1', details: 'Sealing jaw through the old address', part_name: 'Sealing jaw', quantity: 1 });
  check('F6 spares switched OFF: the old request address is refused too (403), with or without a customer', l1.status === 403 && l2.status === 403, `${l1.status} ${l2.status}`);
  await settings(SA, { allow_spares: true }, 'Test: spares on');
  const l3 = await call('POST', '/dealer-portal/requests', A, { type: 'spare_parts', details: 'No customer chosen here' });
  const l4 = await call('POST', '/dealer-portal/requests', A, { type: 'spare_parts', lead_id: 'ENQ-S1', details: 'Sealing jaw, worn out', part_name: 'Sealing jaw', quantity: 1 });
  const stores = db.prepare("SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND title LIKE 'Spare parts request%'").get(STO).n;
  check('F6 spares ON: the old address needs the customer and goes through the spare workflow (Stores told)', l3.status === 400 && l4.status === 200 && stores >= 1, `${l3.status} ${l4.status} stores=${stores}`);

  // ---------------- E10 dealer uploads reach the staff (Phase 2, 19 Dec 2026)
  const upForm = (name) => { const f = new FormData(); f.append('category', 'site photo'); f.append('file', new Blob([Buffer.from('%PDF-1.4 dealer file')], { type: 'application/pdf' }), name); return f; };
  const du1 = await raw('POST', '/api/dealer-portal/uploads/enquiry/ENQ-S1', A, null, upForm('dealer-site-layout.pdf'));
  const du2 = await raw('POST', '/api/dealer-portal/uploads/order/ORD-S1', A, null, upForm('dealer-order-photo.pdf'));
  const du3 = await raw('POST', '/api/dealer-portal/uploads/enquiry/ENQ-S2', A, null, upForm('other-enquiry.pdf'));
  const ring = db.prepare("SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND title LIKE 'File from dealer%'").get(SE).n;
  check('E10 a dealer upload on an enquiry or order rings the enquiry owner once per file', du1.status === 201 && du2.status === 201 && du3.status === 201 && ring === 3, `${du1.status} ${du2.status} ${du3.status} notices=${ring}`);
  const docsSE = await call('GET', '/leads/ENQ-S1/documents', SE);
  const grp = ((docsSE.body.groups || []).find((g) => g.key === 'dealer_upload') || { files: [] }).files;
  check('E10 the enquiry Documents tab shows "From the dealer": the enquiry and order files, not another enquiry\'s', docsSE.status === 200 && grp.length === 2 && grp.some((f) => /dealer-site-layout/.test(f.name)) && grp.some((f) => /dealer-order-photo/.test(f.name)) && !grp.some((f) => /other-enquiry/.test(f.name)), JSON.stringify(grp.map((f) => f.name)));
  const dl = grp[0] ? await raw('GET', grp[0].download_url, SE) : { status: 0 };
  const OUT = add('Outside SE', 'out@sec.test', 'sales_engineer', { scope: 'self_leads_only' });
  const dlOut = grp[0] ? await raw('GET', grp[0].download_url, OUT) : { status: 0 }; const dlDealer = grp[0] ? await raw('GET', grp[0].download_url, A) : { status: 0 };
  const otherId = (db.prepare("SELECT id FROM dealer_uploads WHERE original_name = 'other-enquiry.pdf'").get() || {}).id;
  const crossLead = await raw('GET', `/api/leads/ENQ-S1/dealer-uploads/${otherId}/download`, SE);
  check('E10 the owner downloads it (audited); an engineer outside the enquiry, the dealer through /api/leads, and another enquiry\'s file id all refused', dl.status === 200 && dlOut.status === 404 && dlDealer.status === 403 && crossLead.status === 404 && !!db.prepare("SELECT 1 FROM audit_logs WHERE action = 'dealer_upload_downloaded'").get(), `${dl.status} ${dlOut.status} ${dlDealer.status} ${crossLead.status}`);

  // ---------------- F7 duplicate-check limit (server started with DEALER_DUP_CHECK_LIMIT=5)
  const probe = { name: 'Probe Person', company: 'Probe Co', phone: '9811499999', city: 'Mysuru', state: 'Karnataka', product: 'VFFS Machine', description: 'Checking a customer' };
  const firstFive = []; for (let i = 0; i < 5; i++) firstFive.push((await call('POST', '/dealer-portal/enquiries/check', B, { ...probe, phone: `98114999${10 + i}` })).status);
  const sixth = await call('POST', '/dealer-portal/enquiries/check', B, probe); const regSixth = await call('POST', '/dealer-portal/enquiries', B, probe);
  const otherDealer = await call('POST', '/dealer-portal/enquiries/check', A, probe);
  check('F7 duplicate checks are limited per login: the 6th check and a registration in the same hour get 429 (audited); another login is not affected', firstFive.every((s) => s !== 429) && sixth.status === 429 && sixth.body.code === 'DUPLICATE_CHECK_LIMIT' && regSixth.status === 429 && otherDealer.status !== 429 && !!db.prepare("SELECT 1 FROM audit_logs WHERE action = 'dealer_duplicate_check_limited'").get(), `${firstFive.join()} ${sixth.status} ${regSixth.status} ${otherDealer.status}`);

  // ---------------- F8 feature checks on the routes that had none
  const { PANEL_CATALOG } = require('../services/admin-control-centre');
  const dealerPanel = PANEL_CATALOG.find((p) => p.tiers.includes('dealer'));
  const feat = (key) => dealerPanel.features.find((f) => f.api_feature_key === key);
  const deny = (uid, key) => db.prepare("INSERT OR REPLACE INTO rbac_feature_permissions (target_type, target_id, panel_id, feature_id, actions_json, reason, updated_by, updated_at) VALUES ('employee',?,?,?,'[]','Test: feature off',?,?)").run(String(uid), dealerPanel.id, feat(key).id, SA, Date.now());
  const allow = (uid) => db.prepare("DELETE FROM rbac_feature_permissions WHERE target_type = 'employee' AND target_id = ?").run(String(uid));
  const custOn = await call('GET', '/dealer-portal/customers', A);
  deny(A, 'dealer.enquiries');
  const custOff = await call('GET', '/dealer-portal/customers', A); const custOneOff = await call('GET', '/dealer-portal/customers/x', A);
  allow(A); deny(A, 'dealer.access');
  const permOff = await call('GET', '/dealer-portal/permissions', A); const reqOff = await call('POST', '/dealer-portal/requests', A, { type: 'spare_parts', lead_id: 'ENQ-S1', details: 'Sealing jaw, worn out', part_name: 'Sealing jaw', quantity: 1 }); const annOff = await call('GET', '/dealer-portal/announcements/1/file', A);
  allow(A);
  const permBack = await call('GET', '/dealer-portal/permissions', A);
  check('F8 switching a dealer feature off now also closes customers, customer page, permissions, old requests and announcement files (403); back on, they open', custOn.status === 200 && custOff.status === 403 && custOneOff.status === 403 && permOff.status === 403 && reqOff.status === 403 && annOff.status === 403 && permBack.status === 200, `${custOn.status} ${custOff.status} ${custOneOff.status} ${permOff.status} ${reqOff.status} ${annOff.status} ${permBack.status}`);

  // ---------------- not signed in on the changed dealer paths
  const anonPaths = await Promise.all(['/dealer-portal/orders/ORD-S1', `/dealer-portal/documents/oc-${oc.id}`, `/dealer-portal/documents/file-${fid}`, '/dealer-portal/quotations/QT-S2'].map((p) => call('GET', p)));
  const anonShare = await call('POST', `/dealers/DLR-SA/files/${fid}/share`, null, { share: true });
  check('Not signed in: every changed dealer path and the share action answer 401', anonPaths.every((r) => r.status === 401) && anonShare.status === 401, anonPaths.map((r) => r.status).join() + ` ${anonShare.status}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { /* closed */ }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
