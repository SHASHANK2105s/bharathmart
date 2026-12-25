'use strict';

/**
 * 23 Dec 2026 - Inside Sales 2.07 independent audit, Batch A (security and RBAC): DEF-IS-01, 02, 03, 04, 05, 08, 17,
 * 18 and 29. Isolated database and servers, fictional records, nothing sent outside.
 *
 * Every refusal is checked against a positive control on the SAME record or payload (a permitted role gets the data),
 * so an empty list, a wrong endpoint, a 404 or an unconfigured integration can never pass as a permission test.
 * Each check that proves a fix is written so that it fails on the code before the fix.
 */
const fs = require('fs'); const path = require('path');
const tb = require('./_bootstrap');
tb.setup({ name: 'inside-sales-batch-a-security', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server; let prod;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${String(detail).slice(0, 400)}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };
async function call(method, route, uid, body, extraHeaders = {}, base) {
  const headers = { 'X-Change-Reason': 'Automated verification (test data)', ...extraHeaders };
  if (uid) headers.Cookie = `tp_token=${tokenFor(uid)}`;
  if (body) headers['content-type'] = 'application/json';
  const res = await fetch(`${base || server.baseUrl}${route.startsWith('/api') ? '' : '/api'}${route}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text(); let j = null; try { j = JSON.parse(text); } catch (_) { j = null; }
  return { status: res.status, body: j || {}, text, type: res.headers.get('content-type') || '' };
}
const csvHeader = (r) => String(r.text || '').split(/\r?\n/)[0].split(',').map((h) => h.replace(/^"|"$/g, '').trim());
const DAY = 86400000;
const LEAD_SECRET = 'batch-a-lead-webhook-secret-7f3c91';

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now(); const SA = users.admin; const SE = users.seKA; const ACC = users.accounts; const SD = users.salesDirector;
  const mk = (name, email, tier, extra = {}) => {
    const id = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at) VALUES (?,?,'x','staff',?,?,?,?,1,0,?)")
      .run(name, email, tier, tier === 'crm_admin' ? 'all_india' : 'state_wise', tier === 'crm_admin' ? null : 'Karnataka', tier === 'crm_admin' ? null : 'Karnataka', now).lastInsertRowid;
    for (const [k, v] of Object.entries(extra)) db.prepare(`UPDATE users SET ${k} = ? WHERE id = ?`).run(v, id);
    return id;
  };
  const IS = mk('Meera Desk (Inside Sales)', 'meera.is@sample.test', 'inside_sales', { export_allowed: 1 });
  const IS2 = mk('Kavya Desk (Inside Sales)', 'kavya.is@sample.test', 'inside_sales');
  const IT = mk('Ravi Systems (IT Admin)', 'ravi.it@sample.test', 'crm_admin');
  const SUP = mk('Asha Support (Coordinator)', 'asha.sup@sample.test', 'support');
  const AC = mk('Nikhil AMC (Coordinator)', 'nikhil.ac@sample.test', 'amc_coordinator');
  const ACCPW = mk('Deepa Accounts (new login)', 'deepa.acc@sample.test', 'accounts', { must_change_password: 1 });
  db.prepare('UPDATE users SET export_allowed = 1 WHERE id IN (?, ?)').run(SE, SD);
  tb.checkInToday(db, [IS, SE, SUP, AC, ACC]);

  // ---- fictional sales records: an SE enquiry that became an order with a customer PO (two PO versions, one file)
  db.prepare("INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, owner_id, created_at, assigned_at) VALUES (?,?,?,?,'Karnataka','Mysuru','Karnataka','Website','VFFS 300','won',?,?,?)")
    .run('ENQ-BA1', 'Arvind Sample', 'Sample Spices Pvt Ltd', '9811700001', SE, now - 40 * DAY, now - 39 * DAY);
  db.prepare(`INSERT INTO quotations (id, lead_id, item, amount, status, created_at, created_by, approval_status, customer_response, customer_response_at, view_token,
      base_selling_price, quantity, gross_amount, net_amount, gst_amount, total_amount, unit_cost, margin_pct, version_number)
    VALUES ('QT-BA1','ENQ-BA1','VFFS 300',500000,'accepted',?,?,'approved','accepted',?,'vt-secret-ba1-9f2e',500000,1,500000,500000,90000,590000,371000,25.8,1)`)
    .run(now - 30 * DAY, SE, now - 20 * DAY);
  db.prepare(`INSERT INTO orders (id, lead_id, quote_id, item, amount, total_amount, stage, order_date, payment_status, confirmation_status, production_status, dispatch_status,
      installation_status, installation_progress_status, completion_status, tally_exported, technical_approval_status, credit_hold, customer_po_number, customer_po_file)
    VALUES ('ORD-BA1','ENQ-BA1','QT-BA1','VFFS 300',500000,590000,'confirmed',?,'partial','confirmed','pending','pending','pending','pending','pending',0,'approved',0,'PO-SAMPLE-7781','po-ba1.pdf')`).run(now - 18 * DAY);
  const poRoot = path.join(process.env.TEST_TEMP_ROOT, 'uploads', 'orders', 'po'); fs.mkdirSync(poRoot, { recursive: true });
  fs.writeFileSync(path.join(poRoot, 'po-ba1.pdf'), Buffer.from('%PDF-1.4\n% sample customer PO\n%%EOF\n'));
  db.exec(`CREATE TABLE IF NOT EXISTS customer_po_history (id INTEGER PRIMARY KEY AUTOINCREMENT, order_id TEXT NOT NULL, quotation_id TEXT, po_number TEXT, po_date INTEGER,
    po_amount REAL, channel TEXT, file TEXT, note TEXT, recorded_by INTEGER, created_at INTEGER NOT NULL)`);
  const H = db.prepare('INSERT INTO customer_po_history (order_id, quotation_id, po_number, po_date, po_amount, channel, file, note, recorded_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)');
  H.run('ORD-BA1', 'QT-BA1', 'PO-SAMPLE-7781', now - 19 * DAY, 590000, 'E-mail', 'po-ba1.pdf', 'first version', SE, now - 19 * DAY);
  const HID = Number(H.run('ORD-BA1', 'QT-BA1', 'PO-SAMPLE-7781', now - 18 * DAY, 590000, 'E-mail', 'po-ba1.pdf', 'revised', SE, now - 18 * DAY).lastInsertRowid);
  const PAY = Number(db.prepare("INSERT INTO order_payments (order_id, amount, type, payment_date, created_at, tally_exported) VALUES ('ORD-BA1', 118000, 'advance', ?, ?, 0)").run(now - 17 * DAY, now - 17 * DAY).lastInsertRowid);
  // lead documents: one uploaded by the Sales Engineer, one by Inside Sales
  const D = db.prepare("INSERT INTO lead_documents (lead_id, category, original_name, file_path, uploaded_by, created_at) VALUES ('ENQ-BA1', ?, ?, ?, ?, ?)");
  const DOC_SE = Number(D.run('Drawing', 'se-layout-drawing.pdf', 'uploads/leads/se-layout-drawing.pdf', SE, now - 10 * DAY).lastInsertRowid);
  const DOC_SE2 = Number(D.run('Drawing', 'se-layout-v2.pdf', 'uploads/leads/se-layout-v2.pdf', SE, now - 9 * DAY).lastInsertRowid);
  const DOC_IS = Number(D.run('Enquiry', 'is-enquiry-note.pdf', 'uploads/leads/is-enquiry-note.pdf', IS, now - 8 * DAY).lastInsertRowid);
  // a service ticket in Karnataka with a communication entry (Support)
  db.prepare("INSERT INTO service_complaints (id, lead_id, name, company, phone, state, city, product, complaint, priority, status, logged_by, created_at) VALUES ('SC-BA1','ENQ-BA1','Arvind Sample','Sample Spices Pvt Ltd','9811700001','Karnataka','Mysuru','VFFS 300','Sealing jaw not heating since morning','high','open',?,?)")
    .run(SUP, now - 2 * DAY);

  // Own test encryption key, so saving the sample Alibaba secret never depends on a local .env file.
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', INDIAMART_API_KEY: 'im-sample-key-batch-a', LEAD_WEBHOOK_SECRET: LEAD_SECRET, IMAP_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64') } });

  // ================================================================== DEF-IS-01 IndiaMART poll
  const mock = (qid, phone) => ({ mock_response: { CODE: 200, STATUS: 'SUCCESS', TOTAL_RECORDS: 1, RESPONSE: [{ UNIQUE_QUERY_ID: qid, QUERY_TIME: '2026-12-23 10:00:00', SENDER_NAME: 'Injected Buyer', SENDER_MOBILE: phone, SENDER_COMPANY: 'Injected Foods', SENDER_STATE: 'Karnataka', SENDER_CITY: 'Mysuru', QUERY_PRODUCT_NAME: 'Pouch Packing Machine', QUERY_MESSAGE: 'Need a quote' }] } });
  const imCount = (qid) => db.prepare('SELECT COUNT(*) n FROM leads WHERE external_lead_id = ?').get(qid).n;
  const anon = await call('POST', '/leads/webhook/indiamart/poll', null, mock('QID-BA-ANON', '9811700101'));
  check('DEF-IS-01 an anonymous poll with injected sample leads is refused (401) and creates no enquiry (IndiaMART configured)', anon.status === 401 && imCount('QID-BA-ANON') === 0, `${anon.status} created=${imCount('QID-BA-ANON')}`);
  const isPoll = await call('POST', '/leads/webhook/indiamart/poll', IS, mock('QID-BA-IS', '9811700102'));
  check('DEF-IS-01 an Inside Sales login cannot run the poll (403) and creates no enquiry', isPoll.status === 403 && isPoll.body.code === 'INDIAMART_POLL_FORBIDDEN' && imCount('QID-BA-IS') === 0, `${isPoll.status} ${isPoll.body.code}`);
  const wrongSecret = await call('POST', '/leads/webhook/indiamart/poll', null, mock('QID-BA-WS', '9811700103'), { 'X-Webhook-Secret': 'not-the-secret-000000' });
  check('DEF-IS-01 a wrong webhook secret is refused and creates no enquiry', wrongSecret.status === 401 && imCount('QID-BA-WS') === 0, `${wrongSecret.status}`);
  const saPoll = await call('POST', '/leads/webhook/indiamart/poll', SA, mock('QID-BA-SA', '9811700104'));
  check('DEF-IS-01 control: the Super Admin runs the poll on the test server and the sample enquiry is created', saPoll.status === 200 && saPoll.body.created === 1 && imCount('QID-BA-SA') === 1, `${saPoll.status} ${JSON.stringify(saPoll.body).slice(0, 160)}`);
  const secretPoll = await call('POST', '/leads/webhook/indiamart/poll', null, mock('QID-BA-SEC', '9811700105'), { 'X-Webhook-Secret': LEAD_SECRET });
  check('DEF-IS-01 control: the scheduler / integration with the right webhook secret is accepted', secretPoll.status === 200 && imCount('QID-BA-SEC') === 1, `${secretPoll.status}`);

  // ================================================================== DEF-IS-02 customer POs, PO files, PO history
  const sePos = await call('GET', '/quotations/customer-pos', SE);
  const seItem = (sePos.body.items || []).find((i) => i.quotation_id === 'QT-BA1');
  check('DEF-IS-02 control: the Sales Engineer sees the customer PO card with its value', sePos.status === 200 && seItem && seItem.po && seItem.po.number === 'PO-SAMPLE-7781' && seItem.total === 590000, `${sePos.status} ${JSON.stringify(seItem || {}).slice(0, 160)}`);
  const isPos = await call('GET', '/quotations/customer-pos', IS);
  check('DEF-IS-02 Inside Sales is refused the customer PO list (403 MONEY_RESTRICTED), the same record the SE sees', isPos.status === 403 && isPos.body.code === 'MONEY_RESTRICTED', `${isPos.status} items=${(isPos.body.items || []).length}`);
  const seFile = await fetch(`${server.baseUrl}/api/quotations/customer-po-file/${HID}`, { headers: { Cookie: `tp_token=${tokenFor(SE)}` } });
  const seFileText = await seFile.text();
  check('DEF-IS-02 control: the Sales Engineer downloads the stored PO file', seFile.status === 200 && seFileText.startsWith('%PDF'), `${seFile.status}`);
  const isFile = await call('GET', `/quotations/customer-po-file/${HID}`, IS);
  check('DEF-IS-02 Inside Sales cannot download the same PO file (403, no PDF bytes)', isFile.status === 403 && !isFile.text.startsWith('%PDF') && isFile.body.code === 'MONEY_RESTRICTED', `${isFile.status}`);
  const seHist = await call('GET', '/quotations/QT-BA1/customer-po-history', SE);
  check('DEF-IS-02 control: the Sales Engineer reads the PO history (2 versions with amounts)', seHist.status === 200 && (seHist.body.history || []).length === 2 && seHist.body.history[0].po_amount === 590000, `${seHist.status} ${(seHist.body.history || []).length}`);
  const isHist = await call('GET', '/quotations/QT-BA1/customer-po-history', IS);
  check('DEF-IS-02 Inside Sales cannot read the same PO history (403, no amounts)', isHist.status === 403 && !/590000/.test(isHist.text), `${isHist.status} ${isHist.text.slice(0, 120)}`);
  const isQuote = await call('GET', '/quotations?lead_id=ENQ-BA1', IS);
  const isQuoteRows = JSON.stringify(isQuote.body);
  check('DEF-IS-02 Inside Sales quotation reads carry no prices, costs or margins', isQuote.status === 200 && !/590000|371000|"unit_cost"|"margin_pct"|"total_amount"/.test(isQuoteRows), `${isQuote.status} ${isQuoteRows.slice(0, 160)}`);
  const saDisc = await call('GET', '/reports/discount-approvals', SA);
  const isDisc = await call('GET', '/reports/discount-approvals', IS);
  check('DEF-IS-02 Inside Sales is refused the discount approvals report that the Super Admin opens', saDisc.status === 200 && isDisc.status === 403 && isDisc.body.code === 'MONEY_RESTRICTED', `${saDisc.status} ${isDisc.status}`);

  // ================================================================== DEF-IS-03 exports
  const seCsv = await call('GET', '/export/quotations.csv', SE);
  const seCols = csvHeader(seCsv);
  check('DEF-IS-03 control: the SE (Export allowed) downloads quotations.csv with the sample quotation and its value', seCsv.status === 200 && /QT-BA1/.test(seCsv.text) && seCols.includes('total_amount') && /590000/.test(seCsv.text), `${seCsv.status} ${seCols.slice(0, 12).join('|')}`);
  check('DEF-IS-03 quotations.csv for the SE has no unit_cost, margin_pct or view_token (and no cost value)', !seCols.includes('unit_cost') && !seCols.includes('margin_pct') && !seCols.includes('view_token') && !/371000|vt-secret-ba1/.test(seCsv.text), seCols.join('|').slice(0, 300));
  const saCsv = await call('GET', '/export/quotations.csv', SA);
  check('DEF-IS-03 control: the Super Admin export keeps cost and margin but never the customer link token', saCsv.status === 200 && csvHeader(saCsv).includes('unit_cost') && csvHeader(saCsv).includes('margin_pct') && !/vt-secret-ba1/.test(saCsv.text), csvHeader(saCsv).length);
  const isCsv = await call('GET', '/export/quotations.csv', IS);
  const isCols = csvHeader(isCsv);
  check('DEF-IS-03 Inside Sales (Export allowed, quotations View) gets the row but no money, cost, margin or token columns', isCsv.status === 200 && /QT-BA1/.test(isCsv.text) && !isCols.some((c) => /amount|price|cost|margin|token|gst/.test(c)) && !/590000|371000|500000/.test(isCsv.text), `${isCsv.status} ${isCols.join('|').slice(0, 300)}`);
  const isPay = await call('GET', '/export/payments.csv', IS);
  check('DEF-IS-03 the "Export allowed" switch no longer opens a module the role cannot view: Inside Sales payments.csv refused (403)', isPay.status === 403 && isPay.body.code === 'EXPORT_NOT_ALLOWED' && !/118000/.test(isPay.text), `${isPay.status} ${isPay.text.slice(0, 100)}`);
  const isOrders = await call('GET', '/export/orders.csv', IS);
  check('DEF-IS-03 Inside Sales orders.csv refused (no order module right)', isOrders.status === 403 && !/ORD-BA1/.test(isOrders.text), `${isOrders.status}`);
  // export-only rights cannot write: Sales Director gets accounts View + Export but not Edit
  const grant = await call('PUT', '/settings/rbac-matrix', SA, { matrix: { sales_director: { accounts_payments: ['V', 'X'] } } });
  const sdStatus = await call('GET', '/export/tally/status', SD);
  const sdMark = await call('POST', '/export/tally/mark-exported', SD, { order_ids: ['ORD-BA1'], payment_ids: [PAY] });
  const flags = () => ({ o: db.prepare("SELECT tally_exported FROM orders WHERE id = 'ORD-BA1'").get().tally_exported, p: db.prepare('SELECT tally_exported FROM order_payments WHERE id = ?').get(PAY).tally_exported });
  check('DEF-IS-03 control: View + Export on accounts lets the Sales Director read the Tally status', grant.status === 200 && sdStatus.status === 200, `${grant.status} ${sdStatus.status}`);
  check('DEF-IS-03 Export without Edit cannot mark Tally exports (403) and nothing is written', sdMark.status === 403 && flags().o === 0 && flags().p === 0, `${sdMark.status} ${JSON.stringify(flags())}`);
  const isMark = await call('POST', '/export/tally/mark-exported', IS, { order_ids: ['ORD-BA1'], payment_ids: [PAY] });
  check('DEF-IS-03 Inside Sales with Export allowed cannot mark Tally exports (403) and nothing is written', isMark.status === 403 && flags().o === 0 && flags().p === 0, `${isMark.status} ${JSON.stringify(flags())}`);
  const accMark = await call('POST', '/export/tally/mark-exported', ACC, { order_ids: ['ORD-BA1'], payment_ids: [PAY] });
  check('DEF-IS-03 control: Accounts (Edit) marks the same order and payment as exported', accMark.status === 200 && flags().o === 1 && flags().p === 1, `${accMark.status} ${JSON.stringify(accMark.body).slice(0, 120)}`);

  // ================================================================== DEF-IS-04 dropdown lists
  const lists = (await call('GET', '/settings/dropdown-lists', IT)).body.lists || [];
  const flip = (key) => { const L = lists.find((l) => l.key === key); const items = L.items.map((i) => ({ value: i.value, label: i.label, active: i.active })); const last = items[items.length - 1]; last.active = !last.active; return { items, reason: 'Batch A verification: switch one option' }; };
  for (const key of ['enquiry_sources', 'lost_reasons', 'call_outcomes']) {
    const payload = flip(key);
    const before = JSON.stringify(lists.find((l) => l.key === key).items);
    const itPut = await call('PUT', `/settings/dropdown-lists/${key}`, IT, payload);
    const after = JSON.stringify(((await call('GET', '/settings/dropdown-lists', SA)).body.lists || []).find((l) => l.key === key).items);
    check(`DEF-IS-04 IT Administrator cannot change the Super Admin list ${key} with a valid payload (403, list unchanged)`, itPut.status === 403 && itPut.body.code === 'SUPER_ADMIN_LIST' && before === after, `${itPut.status} ${itPut.body.error || ''}`);
    const saPut = await call('PUT', `/settings/dropdown-lists/${key}`, SA, payload);
    check(`DEF-IS-04 control: the Super Admin saves the same payload on ${key}`, saPut.status === 200, `${saPut.status} ${saPut.body.error || ''}`);
    const back = await call('PUT', `/settings/dropdown-lists/${key}`, SA, flip(key)); void back;
  }
  check('DEF-IS-04 the dropdown screen shows the business lists as read-only for IT', ['enquiry_sources', 'lost_reasons', 'call_outcomes'].every((k) => lists.find((l) => l.key === k).can_edit === false) && lists.find((l) => l.key === 'languages').can_edit === true);
  const itTech = await call('PUT', '/settings/dropdown-lists/languages', IT, flip('languages'));
  check('DEF-IS-04 control: IT still changes a technical list (languages)', itTech.status === 200, `${itTech.status} ${itTech.body.error || ''}`);

  // ================================================================== DEF-IS-05 permission matrix
  const m0 = (await call('GET', '/settings/rbac-matrix', SA)).body.matrix;
  const toggled = (arr, x) => (arr || []).includes(x) ? arr.filter((a) => a !== x) : [...(arr || []), x];
  const businessAsk = {
    inside_sales: { enquiries_leads: toggled(m0.inside_sales.enquiries_leads, 'D'), lead_assignment: toggled(m0.inside_sales.lead_assignment, 'A') },
    sales_engineer: { quotations: toggled(m0.sales_engineer.quotations, 'A'), order_management: toggled(m0.sales_engineer.order_management, 'A') },
    production: { stock_valuation: toggled(m0.production.stock_valuation, 'V'), vendor_financials: toggled(m0.production.vendor_financials, 'V') },
    accounts: { financial_clearance: toggled(m0.accounts.financial_clearance, 'A'), payment_verification: toggled(m0.accounts.payment_verification, 'A') },
  };
  const itMx = await call('PUT', '/settings/rbac-matrix', IT, { matrix: businessAsk });
  const m1 = (await call('GET', '/settings/rbac-matrix', SA)).body.matrix;
  const unchanged = Object.entries(businessAsk).every(([t, mods]) => Object.keys(mods).every((k) => JSON.stringify(m1[t][k] || []) === JSON.stringify(m0[t][k] || [])));
  check('DEF-IS-05 IT Administrator cannot change business permissions (enquiries, assignment, quotations, orders, stock valuation, vendor finance, clearance, payment verification)', unchanged && (itMx.body.ignored || []).length === 8, `${itMx.status} ignored=${(itMx.body.ignored || []).length}`);
  const itTechMx = await call('PUT', '/settings/rbac-matrix', IT, { matrix: { inside_sales: { scheduled_reports: toggled(m0.inside_sales.scheduled_reports, 'V') } } });
  const m2 = (await call('GET', '/settings/rbac-matrix', SA)).body.matrix;
  check('DEF-IS-05 control: IT still changes a technical module (scheduled reports)', itTechMx.status === 200 && JSON.stringify(m2.inside_sales.scheduled_reports) === JSON.stringify(toggled(m0.inside_sales.scheduled_reports, 'V')), `${itTechMx.status}`);
  const saMx = await call('PUT', '/settings/rbac-matrix', SA, { matrix: { inside_sales: { lead_assignment: toggled(m0.inside_sales.lead_assignment, 'A') } } });
  const m3 = (await call('GET', '/settings/rbac-matrix', SA)).body.matrix;
  check('DEF-IS-05 control: the Super Admin changes the same business permission', saMx.status === 200 && JSON.stringify(m3.inside_sales.lead_assignment) === JSON.stringify(toggled(m0.inside_sales.lead_assignment, 'A')), `${saMx.status}`);
  await call('PUT', '/settings/rbac-matrix', SA, { matrix: { inside_sales: { lead_assignment: m0.inside_sales.lead_assignment, scheduled_reports: m0.inside_sales.scheduled_reports } } });

  // ================================================================== DEF-IS-08 attendance
  const attRows = (uid) => db.prepare('SELECT * FROM attendance WHERE user_id = ?').all(uid);
  const ws = async (uid) => (await call('GET', '/attendance/work-state', uid)).body;
  const enq = (n) => ({ name: `Lock Buyer ${n}`, phone: `98117002${String(n).padStart(2, '0')}`, source: 'Walk-in', product: 'Pouch Packing Machine', state: 'Karnataka', city: 'Mysuru' });
  const selfUnlock = await call('POST', '/attendance/status', IS2, { status: 'Active' });
  check('DEF-IS-08 without check-in, setting Active is refused (409 CHECK_IN_REQUIRED) and no attendance row is created', selfUnlock.status === 409 && selfUnlock.body.code === 'CHECK_IN_REQUIRED' && attRows(IS2).length === 0, `${selfUnlock.status} rows=${attRows(IS2).length}`);
  const stillLocked = await call('POST', '/leads', IS2, enq(1));
  check('DEF-IS-08 the work lock still refuses changes after the attempted self-unlock (423)', stillLocked.status === 423 && (await ws(IS2)).state === 'not_started', `${stillLocked.status}`);
  const brk0 = await call('POST', '/attendance/status', IS2, { status: 'Tea Break' });
  check('DEF-IS-08 a break cannot start before check-in either', brk0.status === 409 && attRows(IS2).length === 0, `${brk0.status}`);
  const ci = await call('POST', '/attendance/check-in', IS2, { lat: 12.30, lng: 76.64 });
  const row1 = attRows(IS2)[0] || {};
  check('DEF-IS-08 control: the real check-in records the location and starts the day', [200, 201].includes(ci.status) && row1.status === 'checked_in' && row1.check_in_lat != null && (await ws(IS2)).working === true, `${ci.status} ${JSON.stringify(row1).slice(0, 120)}`);
  check('DEF-IS-08 control: while Active, Inside Sales records an enquiry', (await call('POST', '/leads', IS2, enq(2))).status === 201);
  const tb1 = await call('POST', '/attendance/status', IS2, { status: 'Tea Break' });
  check('DEF-IS-08 control: Tea Break starts and the lock applies', tb1.status === 200 && (await ws(IS2)).state === 'on_break' && (await call('POST', '/leads', IS2, enq(3))).status === 423, `${tb1.status}`);
  const resume = await call('POST', '/attendance/status', IS2, { status: 'Active' });
  check('DEF-IS-08 control: resuming from the break works and the break is closed', resume.status === 200 && (await ws(IS2)).working === true && JSON.parse(attRows(IS2)[0].breaks || '[]').every((b) => b.end != null), `${resume.status}`);
  const meet = await call('POST', '/attendance/status', IS2, { status: 'In Meeting' });
  const back = await call('POST', '/attendance/status', IS2, { status: 'Active' });
  check('DEF-IS-08 control: In Meeting and back to Active work on a checked-in day', meet.status === 200 && back.status === 200 && (await ws(IS2)).working === true);
  const co = await call('POST', '/attendance/check-out', IS2, { lat: 12.30, lng: 76.64 });
  const flipBack = await call('POST', '/attendance/status', IS2, { status: 'Active' });
  const row2 = attRows(IS2)[0];
  check('DEF-IS-08 after check-out, setting Active is refused (409 CHECKED_OUT); the day stays checked out with its check-out time', co.status === 200 && flipBack.status === 409 && flipBack.body.code === 'CHECKED_OUT' && row2.status === 'checked_out' && !!row2.check_out_at && (await call('POST', '/leads', IS2, enq(4))).status === 423, `${co.status} ${flipBack.status} ${row2.status}`);
  const inactive = await call('POST', '/attendance/status', IS2, { status: 'Inactive' });
  check('DEF-IS-08 control: going Inactive after check-out is allowed (label only, attendance untouched)', inactive.status === 200 && attRows(IS2)[0].status === 'checked_out');
  const again = await call('POST', '/attendance/check-in', IS2, { lat: 12.30, lng: 76.64 });
  check('DEF-IS-08 control: checking in again resumes the checked-out day through the legitimate route', again.status === 200 && again.body.resumed === true && (await ws(IS2)).working === true, `${again.status} ${JSON.stringify(again.body).slice(0, 120)}`);
  const seBreak = await call('POST', '/attendance/status', SE, { status: 'Lunch Break' }); const seBack = await call('POST', '/attendance/status', SE, { status: 'Active' });
  check('DEF-IS-08 control: a checked-in Sales Engineer still uses Lunch Break / Active', seBreak.status === 200 && seBack.status === 200, `${seBreak.status} ${seBack.status}`);

  // ================================================================== DEF-IS-17 Service / AMC coordinator operations
  const supComm = await call('POST', '/service-ops/comms', SUP, { entity_type: 'ticket', entity_id: 'SC-BA1', channel: 'whatsapp', kind: 'followup', summary: 'Customer asked for an engineer visit', customer_response: 'Waiting' });
  const supRead = await call('GET', '/service-ops/comms?entity_type=ticket&entity_id=SC-BA1', SUP);
  check('DEF-IS-17 control: Support records and reads communication on the sample ticket', [200, 201].includes(supComm.status) && JSON.stringify(supRead.body).includes('engineer visit'), `${supComm.status} ${supRead.status} ${supComm.text.slice(0, 120)}`);
  const isRead = await call('GET', '/service-ops/comms?entity_type=ticket&entity_id=SC-BA1', IS);
  check('DEF-IS-17 Inside Sales cannot read the same ticket communication (403 MOVED_OUT_OF_INSIDE_SALES)', isRead.status === 403 && isRead.body.code === 'MOVED_OUT_OF_INSIDE_SALES' && !isRead.text.includes('engineer visit'), `${isRead.status} ${isRead.text.slice(0, 120)}`);
  const commsBefore = db.prepare("SELECT COUNT(*) n FROM service_comms WHERE entity_id = 'SC-BA1'").get().n;
  const isWrite = await call('POST', '/service-ops/comms', IS, { entity_type: 'ticket', entity_id: 'SC-BA1', channel: 'whatsapp', kind: 'followup', summary: 'Inside Sales note' });
  check('DEF-IS-17 Inside Sales cannot record communication on a service ticket (403, nothing written)', isWrite.status === 403 && db.prepare("SELECT COUNT(*) n FROM service_comms WHERE entity_id = 'SC-BA1'").get().n === commsBefore, `${isWrite.status}`);
  const isEsc = await call('GET', '/service-ops/escalations', IS);
  check('DEF-IS-17 Inside Sales cannot open service escalations / follow-ups', isEsc.status === 403 && (await call('GET', '/service-ops/followups', IS)).status === 403, `${isEsc.status}`);
  const isCorr = await call('GET', '/service-ops/corrections', IS);
  check('DEF-IS-17 control: Inside Sales keeps the Support hand-back queue (/service-ops/corrections)', isCorr.status === 200 && Array.isArray(isCorr.body.rows), `${isCorr.status} ${isCorr.text.slice(0, 120)}`);
  const scSup = await call('GET', '/service-coordinator/tickets', SUP);
  const scIs = await call('GET', '/service-coordinator/tickets', IS);
  check('DEF-IS-17 control: the Support Coordinator lists tickets including the sample ticket', scSup.status === 200 && scSup.text.includes('SC-BA1'), `${scSup.status} ${scSup.text.slice(0, 120)}`);
  check('DEF-IS-17 the Service Coordinator router refuses Inside Sales at router level (403 MOVED_OUT_OF_INSIDE_SALES)', scIs.status === 403 && scIs.body.code === 'MOVED_OUT_OF_INSIDE_SALES', `${scIs.status} ${scIs.text.slice(0, 120)}`);
  const acAc = await call('GET', '/amc-coordinator/dashboard', AC);
  const acIs = await call('GET', '/amc-coordinator/dashboard', IS); const acIsProp = await call('GET', '/amc-coordinator/proposals', IS);
  check('DEF-IS-17 control: the AMC Coordinator opens the AMC Coordinator dashboard', acAc.status === 200, `${acAc.status}`);
  check('DEF-IS-17 the AMC Coordinator router refuses Inside Sales at router level (dashboard, proposals)', acIs.status === 403 && acIs.body.code === 'MOVED_OUT_OF_INSIDE_SALES' && acIsProp.status === 403 && acIsProp.body.code === 'MOVED_OUT_OF_INSIDE_SALES', `${acIs.status} ${acIsProp.status}`);
  const myPerm = (await call('GET', '/settings/my-permissions', IS)).body;
  const pm = myPerm.modules || myPerm.permissions || myPerm;
  check('DEF-IS-17 the default Inside Sales rights no longer grant service tickets or AMC', JSON.stringify(pm.service_tickets || []) === '[]' && JSON.stringify(pm.amc_management || []) === '[]', JSON.stringify({ st: pm.service_tickets, amc: pm.amc_management }));
  const routed = await call('POST', '/leads', IS, { ...enq(9), name: 'Routing Buyer', request_type: 'service', complaint: 'Machine stopped' });
  check('DEF-IS-17 control: Inside Sales still records an incoming enquiry (intake works)', [200, 201].includes(routed.status), `${routed.status} ${routed.text.slice(0, 120)}`);

  // ================================================================== DEF-IS-18 webhooks
  const aliCfg = await call('PATCH', '/settings/integrations', SA, { alibaba_credentials: { webhook_secret: 'ali-sample-secret-batch-a' } });
  const aliNoState = await call('POST', '/leads/webhook/alibaba', null, { rfq: { buyer_name: 'Lin Sample', phone: '9811700301', buyer_company: 'Overseas Sample Trading', product_name: 'Pouch Packing Machine', buyer_country: 'Singapore', rfq_id: 'RFQ-BA-1' } }, { 'X-Alibaba-Signature': 'ali-sample-secret-batch-a' });
  const aliLead = db.prepare("SELECT state, owner_id FROM leads WHERE phone = '9811700301'").get();
  check('DEF-IS-18 an Alibaba enquiry without a state is captured but NOT given Karnataka (no guessed routing)', aliCfg.status === 200 && [200, 201, 202].includes(aliNoState.status) && aliLead && aliLead.state !== 'Karnataka' && !aliLead.owner_id, `${aliCfg.status} ${aliNoState.status} ${JSON.stringify(aliLead)}`);
  const aliWithState = await call('POST', '/leads/webhook/alibaba', null, { rfq: { buyer_name: 'Ravi Sample', phone: '9811700302', buyer_company: 'Mysuru Sample Foods', product_name: 'Pouch Packing Machine', state: 'Karnataka', city: 'Mysuru', rfq_id: 'RFQ-BA-2' } }, { 'X-Alibaba-Signature': 'ali-sample-secret-batch-a' });
  check('DEF-IS-18 control: an Alibaba enquiry with a state keeps it', [200, 201, 202].includes(aliWithState.status) && (db.prepare("SELECT state FROM leads WHERE phone = '9811700302'").get() || {}).state === 'Karnataka', `${aliWithState.status}`);
  const waOk = await fetch(`${server.baseUrl}/api/webhook/whatsapp?hub.mode=subscribe&hub.challenge=CH-1&hub.verify_token=technopac-wa-verify-token`);
  const waBad = await fetch(`${server.baseUrl}/api/webhook/whatsapp?hub.mode=subscribe&hub.challenge=CH-2&hub.verify_token=technopac-wa-verify-tokem`);
  check('DEF-IS-18 control: on the test server the handshake still answers with the right token and refuses a near-miss', waOk.status === 200 && (await waOk.text()) === 'CH-1' && waBad.status === 403, `${waOk.status} ${waBad.status}`);
  const src = fs.readFileSync(path.join(__dirname, '..', 'routes', 'telephony.js'), 'utf8') + fs.readFileSync(path.join(__dirname, '..', 'routes', 'whatsapp-webhook.js'), 'utf8');
  check('DEF-IS-18 telephony and WhatsApp secrets are compared in constant time (no plain === / !== on the secret)', !/(!==|===)\s*telephonyConfig\.webhookSecret/.test(src) && !/token\s*===\s*WA_VERIFY_TOKEN/.test(src) && /safeEqual\(/.test(src));
  let safeEqual = null; try { ({ safeEqual } = require('../services/secret-compare')); } catch (_) { safeEqual = null; }
  check('DEF-IS-18 safeEqual: equal strings match, different lengths / empty secret never match', !!safeEqual && safeEqual('abc-123', 'abc-123') && !safeEqual('abc-12', 'abc-123') && !safeEqual('', '') && !safeEqual('x', '') && !safeEqual(undefined, 'abc'));

  // ================================================================== DEF-IS-29 documents + order confirmations
  const isDelSe = await call('DELETE', `/leads/ENQ-BA1/documents/${DOC_SE}`, IS);
  const docExists = (id) => !!db.prepare('SELECT 1 FROM lead_documents WHERE id = ?').get(id);
  const isSeesLead = await call('GET', '/leads/ENQ-BA1', IS);
  check('DEF-IS-29 Inside Sales (lead in scope, Edit on enquiries) cannot delete a document uploaded by the Sales Engineer (403, kept)', isSeesLead.status === 200 && isDelSe.status === 403 && isDelSe.body.code === 'DOCUMENT_DELETE_NOT_ALLOWED' && docExists(DOC_SE), `lead=${isSeesLead.status} del=${isDelSe.status}`);
  const isDelOwn = await call('DELETE', `/leads/ENQ-BA1/documents/${DOC_IS}`, IS);
  check('DEF-IS-29 control: Inside Sales deletes its own upload', isDelOwn.status === 200 && !docExists(DOC_IS), `${isDelOwn.status}`);
  const seDel = await call('DELETE', `/leads/ENQ-BA1/documents/${DOC_SE}`, SE);
  check('DEF-IS-29 control: the uploading Sales Engineer deletes the drawing', seDel.status === 200 && !docExists(DOC_SE), `${seDel.status}`);
  const shDel = await call('DELETE', `/leads/ENQ-BA1/documents/${DOC_SE2}`, SA);
  check('DEF-IS-29 control: the Super Admin deletes a document uploaded by someone else', shDel.status === 200 && !docExists(DOC_SE2), `${shDel.status} ${shDel.text.slice(0, 100)}`);
  const ocOk = await call('GET', '/order-confirmations/ORD-BA1', ACC);
  check('DEF-IS-29 control: Accounts opens the order confirmation record', ocOk.status === 200 && ocOk.body.order_id === 'ORD-BA1', `${ocOk.status}`);
  const ocPw = await call('GET', '/order-confirmations/ORD-BA1', ACCPW);
  check('DEF-IS-29 a login that must change its password is stopped on /api/order-confirmations like every other API (403 PASSWORD_CHANGE_REQUIRED)', ocPw.status === 403 && ocPw.body.code === 'PASSWORD_CHANGE_REQUIRED', `${ocPw.status} ${ocPw.text.slice(0, 100)}`);
  db.prepare("UPDATE attendance SET status = 'on_break' WHERE user_id = ?").run(IS); db.prepare("UPDATE users SET availability_status = 'On Break' WHERE id = ?").run(IS);
  const ocIsSend = await call('POST', '/order-confirmations/ORD-BA1/send', IS, { reason: 'test' });
  check('DEF-IS-29 Inside Sales on a break is refused on /api/order-confirmations (work lock or money rule), never served', [403, 423].includes(ocIsSend.status), `${ocIsSend.status} ${ocIsSend.text.slice(0, 100)}`);

  // ================================================================== production server: no sample injection, no default WhatsApp token
  await tb.stopChild(server.child); server = null;
  const dbPath = String(process.env.TEST_DB_PATH || '');
  if (!dbPath || /[\\/]db[\\/]technopac\.db$/i.test(dbPath)) { check('production check skipped: no isolated database path', false, dbPath); return; }
  prod = await tb.startTestServer({ env: { NODE_ENV: 'production', JWT_SECRET: 'batch-a-production-jwt-secret-5d81c2e0', LEAD_WEBHOOK_SECRET: LEAD_SECRET, WA_VERIFY_TOKEN: '', INDIAMART_API_KEY: '',
    AUTOMATION_STARTUP_DELAY_MS: '3600000', AUTO_BACKUP: 'off', SMTP_HOST: '', WA_ACCESS_TOKEN: '', UPLOAD_DIR: path.join(process.env.TEST_TEMP_ROOT, 'prod-uploads') } });
  const pMock = await call('POST', '/leads/webhook/indiamart/poll', null, mock('QID-BA-PROD', '9811700401'), { 'X-Webhook-Secret': LEAD_SECRET }, prod.baseUrl);
  check('DEF-IS-01 production: even with the right secret, sample IndiaMART data is refused (400 MOCK_NOT_ALLOWED) and nothing is created', pMock.status === 400 && pMock.body.code === 'MOCK_NOT_ALLOWED' && imCount('QID-BA-PROD') === 0, `${pMock.status} ${pMock.text.slice(0, 120)}`);
  const pAnon = await call('POST', '/leads/webhook/indiamart/poll', null, {}, {}, prod.baseUrl);
  check('DEF-IS-01 production: an anonymous poll is refused (401)', pAnon.status === 401, `${pAnon.status}`);
  const pWa = await fetch(`${prod.baseUrl}/api/webhook/whatsapp?hub.mode=subscribe&hub.challenge=CH-P&hub.verify_token=technopac-wa-verify-token`);
  const pWaText = await pWa.text();
  check('DEF-IS-18 production without WA_VERIFY_TOKEN: the old built-in token no longer subscribes a webhook (503, no challenge echoed)', pWa.status === 503 && pWaText !== 'CH-P', `${pWa.status} ${pWaText.slice(0, 80)}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  try { if (server) tb.stopChild(server.child); } catch (_) {}
  try { if (prod) tb.stopChild(prod.child); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`\nInside Sales Batch A security: ${passed}/${results.length} passed`);
  process.exit(passed === results.length && results.length > 0 ? 0 : 1);
});
