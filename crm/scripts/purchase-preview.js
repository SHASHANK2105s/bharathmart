'use strict';
// Run: node scripts/purchase-preview.js  (TEST ONLY; never against the live DB)
// Purchase / Stores panel preview for manual testing: isolated throw-away DB, fictional data, port 5071.
// Same seed as test/purchase-panel-v2-browser.test.js. Nothing is e-mailed (SMTP/WhatsApp blanked). Ctrl+C stops it
// and the temp folder is removed.
const REPO = require('path').join(__dirname, '..');
const tb = require(`${REPO}/test/_bootstrap`);
tb.setup({ name: 'purchase-preview', isolate: true });
const bcrypt = require(`${REPO}/node_modules/bcryptjs`);
const jwt = require(`${REPO}/node_modules/jsonwebtoken`);
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require(`${REPO}/middleware/auth`);
const PORT = Number(process.env.PREVIEW_PORT || 5071);
const PASS = 'PurPreview@2026';
let server;
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function apiAs(uid, method, route, body, headers) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}`, ...(headers || {}) }, body: body ? JSON.stringify(body) : undefined });
  let j = {}; try { j = await res.json(); } catch (_) { j = {}; }
  if (res.status >= 400) console.log('seed warning', method, route, res.status, JSON.stringify(j).slice(0, 160));
  return { status: res.status, body: j };
}
async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now();
  const hash = bcrypt.hashSync(PASS, 10);
  const U = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at) VALUES (?,?,?,'staff',?,'all_india',NULL,NULL,1,0,?)");
  const PUR1 = U.run('Stores Officer (preview)', 'stores.preview@technopac.test', hash, 'purchase_stores', now).lastInsertRowid;
  const PUR2 = U.run('Purchase Head (preview)', 'purchasehead.preview@technopac.test', hash, 'purchase_stores', now).lastInsertRowid;
  const IS = U.run('Inside Sales (preview)', 'insidesales.preview@technopac.test', hash, 'inside_sales', now).lastInsertRowid;
  const SA = users.admin; const SVC = users.serviceKA; const PROD = users.production; const SE = users.seKA;
  const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  const setLogin = (id, email) => db.prepare(`UPDATE users SET email = ?, password_hash = ?, must_change_password = 0, is_active = 1${cols.includes('mfa_required') ? ', mfa_required = 0' : ''} WHERE id = ?`).run(email, hash, id);
  setLogin(SA, 'sa.preview@technopac.test'); setLogin(PROD, 'production.preview@technopac.test'); setLogin(SVC, 'service.preview@technopac.test');
  if (cols.includes('mfa_required')) db.prepare('UPDATE users SET mfa_required = 0 WHERE id IN (?,?,?)').run(PUR1, PUR2, IS);
  tb.checkInToday(db, [IS]);
  require(`${REPO}/services/machine-type`).ensureColumn();
  require(`${REPO}/services/inventory`).ensureSchema(); try { require(`${REPO}/services/rbac-discount-engine`); } catch (_) { /* columns */ }
  db.prepare("INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at) VALUES ('ENQ-PB','Buyer','PB Foods (fictional)','9820000094','Karnataka','Mysuru','Karnataka','Website','Pouch Packing Machine','won',?,?)").run(SE, now);
  db.prepare("INSERT INTO orders (id, lead_id, item, amount, order_date, confirmation_status, stage, production_status, dispatch_status) VALUES ('ORD-PB','ENQ-PB','VFFS machine','900000',?, 'confirmed','Production & Dispatch','in_progress','pending')").run(now);
  const P = db.prepare("INSERT INTO spare_parts (id, name, sku, unit, stock_qty, reorder_level, unit_price, supplier_cost, category, item_kind, location, machine_compat, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)");
  P.run('SP-B1', 'Bearing 6205', 'SP-BRG-6205', 'Nos', 0, 5, 450, 120, 'Mechanical', 'spare', 'Main store', 'VFFS 300', now);
  P.run('SP-B2', 'Proximity sensor M12', 'SP-SNS-001', 'Nos', 0, 2, 2500, 900, 'Electrical', 'spare', 'Main store', 'VFFS 300, CSM', now);
  P.run('SP-B3', 'SS304 sheet 2 mm', 'RM-SS304-02', 'Sheets', 0, 10, 0, 2800, 'Raw material', 'material', 'Main store', '', now);
  P.run('SP-B4', 'Heater cartridge 300 W', 'SP-HTR-300', 'Nos', 0, 4, 800, 300, 'Electrical', 'spare', 'Main store', 'VFFS 300', now);
  const inv = require(`${REPO}/services/inventory`);
  db.transaction(() => { inv.postMovement({ id: SA }, 'SP-B1', 12, 'opening'); inv.postMovement({ id: SA }, 'SP-B3', 100, 'opening'); inv.postMovement({ id: SA }, 'SP-B4', 3, 'opening'); })();
  tb.findFreePort = async () => PORT; // fixed preview port
  server = await tb.startTestServer({ timeoutMs: 120000, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
  const R = { 'X-Change-Source': 'control-centre', 'X-Change-Reason': encodeURIComponent('Preview set-up of stores') };
  await apiAs(SA, 'PUT', '/purchase-panel/v2/settings', { stores: { locations: ['Main store', 'Rack B'] } }, R);
  const VEN = (await apiAs(PUR1, 'POST', '/purchase-panel/vendors', { name: 'Power Drives Test Pvt Ltd', code: 'PDT', phone: '9845000011', gstin: '29AAACP1234K1Z9', categories: 'Bearings, Sensors', city: 'Bengaluru', state: 'Karnataka' })).body.id;
  await apiAs(PUR1, 'POST', '/purchase-panel/vendors', { name: 'Steel House Test', code: 'STH', phone: '9845000012', categories: 'Sheets', state: 'Karnataka' });
  const pr1 = (await apiAs(PUR1, 'POST', '/purchase-panel/v2/requests', { source: 'service', reason: 'Sensors for service stock', priority: 'high', lines: [{ part_id: 'SP-B2', qty: 6, est_price: 900 }], submit: true })).body;
  await apiAs(PUR2, 'POST', `/purchase-panel/requests/${pr1.id}/decision`, { decision: 'approve' });
  const prl = db.prepare('SELECT id FROM purchase_request_lines WHERE pr_id = ?').get(pr1.id).id;
  const po1 = (await apiAs(PUR1, 'POST', '/purchase-panel/orders', { pr_id: pr1.id, vendor_id: VEN, expected_date: new Date(now + 4 * 864e5).toISOString().slice(0, 10), lines: [{ pr_line_id: prl, qty: 6, unit_price: 900, tax_pct: 18 }], submit: true })).body;
  await apiAs(PUR2, 'POST', `/purchase-panel/orders/${po1.id}/decision`, { decision: 'approve' });
  await apiAs(PUR1, 'POST', `/purchase-panel/orders/${po1.id}/sent`);
  const pol = db.prepare('SELECT id FROM purchase_order_lines WHERE po_id = ?').get(po1.id).id;
  await apiAs(PUR1, 'POST', `/purchase-panel/v2/orders/${po1.id}/receive`, { reference: 'DC-501', lines: [{ po_line_id: pol, received: 3, damaged: 1, accepted: 2, remarks: 'One cracked housing' }] });
  await apiAs(PUR1, 'POST', '/purchase-panel/v2/requests', { source: 'manual', reason: 'Heater cartridges for stock', lines: [{ part_id: 'SP-B4', qty: 5 }], submit: true });
  const mr = (await apiAs(PROD, 'POST', '/material-requests', { order_id: 'ORD-PB', lines: [{ part_id: 'SP-B3', qty: 20 }], reason: 'Machine frame', priority: 'high', client_key: 'pb-mr-1' })).body;
  await apiAs(PUR1, 'POST', `/material-requests/${mr.id}/review`);
  await apiAs(PUR2, 'POST', `/material-requests/${mr.id}/lines/${mr.lines[0].id}/decision`, { decision: 'approve', note: 'In stock' });
  await apiAs(PUR1, 'POST', `/material-requests/${mr.id}/issue`, { line_id: mr.lines[0].id, qty: 5, received_by: 'Line 1 supervisor', client_key: 'pb-iss-1' });
  db.prepare("INSERT INTO service_complaints (id, name, phone, product, state, city, complaint, status, owner_id, created_at, company, logged_by) VALUES ('SC-PB','Cust','9820000095','VFFS','Karnataka','Mysuru','Jaw not sealing','in_progress',?,?,'PB Foods (fictional)',?)").run(SVC, now, SVC);
  const sr = (await apiAs(SVC, 'POST', '/spares/requests', { part_id: 'SP-B1', qty: 2, service_complaint_id: 'SC-PB', notes: 'Bearing noise' })).body;
  await apiAs(SA, 'PATCH', `/spares/requests/${sr.id}`, { status: 'approved' });
  await apiAs(PUR1, 'POST', '/purchase-panel/issue', { spare_request_id: sr.id, notes: 'Handed to the engineer' });
  const sr2 = (await apiAs(SVC, 'POST', '/spares/requests', { part_id: 'SP-B4', qty: 6, service_complaint_id: 'SC-PB', notes: 'Heaters' })).body;
  await apiAs(SA, 'PATCH', `/spares/requests/${sr2.id}`, { status: 'approved' });
  db.prepare("INSERT INTO dealers (id, name, status, created_at) VALUES ('DLR-PB','Test Dealer Co','active',?)").run(now);
  db.prepare("INSERT INTO dealer_requests (id, dealer_id, lead_id, type, quantity, part_name, part_number, urgency, customer, status, requested_at, details, requested_by) VALUES ('DRQ-PB','DLR-PB','ENQ-PB','spare_parts',4,'Bearing for roller','SP-BRG-6205','normal','PB Foods (fictional)','approved',?,'Roller bearing',?)").run(now, SA);
  await apiAs(PUR1, 'POST', '/purchase-panel/v2/transfers', { part_id: 'SP-B3', qty: 10, from_location: 'Main store', to_location: 'Rack B', client_key: 'pb-trf-1' });
  await apiAs(PUR1, 'POST', '/purchase-panel/stock/SP-B3/adjust', { delta: -2, reason: 'Two sheets bent in storage' });
  // Sign-in check through the real login form endpoint.
  const li = await fetch(`${server.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'stores.preview@technopac.test', password: PASS }) });
  console.log(`login check: ${li.status}`);
  console.log(`PREVIEW READY ${server.baseUrl.replace('127.0.0.1', 'localhost')} (Ctrl+C to stop)`);
  setInterval(() => {}, 1 << 30);
}
run().catch((e) => { console.error(e); process.exit(1); });
