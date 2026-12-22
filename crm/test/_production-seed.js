'use strict';
/**
 * Fictional data for the Production panel preview (scripts/production-preview.js) and browser test
 * (test/production-panel-v2-browser.test.js). Isolated DB only. Orders are put in their states through the real API
 * (release, accept, job cards, stages, inspections, tests, completion, packing, dispatch), never by editing statuses.
 * Fixture rows (users, leads, confirmed orders, one stock item) are inserted directly, like every other suite.
 */
const DAY = 864e5;
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const APPROVALS = ['technical_questionnaire', 'machine_approval', 'layout_approval', 'utility_confirmation', 'drawing_approval', 'customer_signoff'];

async function seedProduction({ db, users, REPO, apiAs, hash, log = () => {} }) {
  const now = Date.now();
  const U = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at) VALUES (?,?,?,'staff',?,'all_india',NULL,NULL,1,0,?)");
  const pw = hash || 'x';
  const PROD = users.production; const SA = users.admin; const ACC = users.accounts; const SE = users.seKA;
  const QL = U.run('Quality Lead (preview)', 'quality.preview@technopac.test', pw, 'production', now).lastInsertRowid;
  const FIT = U.run('Fitter Ravi (preview)', 'fitter.preview@technopac.test', pw, 'production', now).lastInsertRowid;
  const ELE = U.run('Electrician Anil (preview)', 'electrician.preview@technopac.test', pw, 'production', now).lastInsertRowid;
  const PUR = U.run('Stores Officer (preview)', 'stores.preview@technopac.test', pw, 'purchase_stores', now).lastInsertRowid;
  const PUR2 = U.run('Purchase Head (preview)', 'purchasehead.preview@technopac.test', pw, 'purchase_stores', now).lastInsertRowid;
  const SVM = U.run('Service Manager (preview)', 'servicemanager.preview@technopac.test', pw, 'service_manager', now).lastInsertRowid;
  db.prepare('UPDATE users SET action_permissions = ? WHERE id IN (?, ?)').run(JSON.stringify({ production_qc: ['V', 'E'] }), FIT, ELE);
  db.prepare('UPDATE users SET action_permissions = ? WHERE id = ?').run(JSON.stringify({ production_qc: ['V', 'E', 'A', 'X'] }), QL);
  require(`${REPO}/services/machine-type`).ensureColumn();
  require(`${REPO}/services/inventory`).ensureSchema();
  require(`${REPO}/services/production-advance-gate`).ensureColumn(); require(`${REPO}/services/order-release`).ensureColumns();
  db.exec(`CREATE TABLE IF NOT EXISTS employee_leaves (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, leave_type TEXT NOT NULL DEFAULT 'Casual', start_date TEXT NOT NULL, end_date TEXT NOT NULL,
      days_count REAL NOT NULL DEFAULT 1, reason TEXT, status TEXT NOT NULL DEFAULT 'pending', applied_at INTEGER NOT NULL, decided_by INTEGER, decided_at INTEGER, decision_notes TEXT)`);
  db.prepare("INSERT INTO employee_leaves (user_id, start_date, end_date, status, applied_at) VALUES (?,?,?,'approved',?)").run(ELE, iso(now + 4 * DAY), iso(now + 6 * DAY), now);
  const lead = db.prepare("INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,machine_type,created_at) VALUES (?,?,?,?,?,?,?,'Website',?,'won',?,?,?)");
  const order = db.prepare("INSERT INTO orders (id, lead_id, item, amount, order_date, confirmation_status, stage, production_status, dispatch_status, quantity, order_items_json, advance_gate, finance_gate) VALUES (?,?,?,?,?,'confirmed','Order Received','pending','pending',?,?,0,0)");
  const due = {}; const ocols = db.prepare('PRAGMA table_info(orders)').all().map((c) => c.name);
  const mk = (n, company, city, state, item, type, qty, daysAgo, dueIn) => {
    const id = `ORD-P${n}`;
    lead.run(`ENQ-P${n}`, 'Buyer (fictional)', company, `9800000${n}`, state, city, state, item, SE, type, now - daysAgo * DAY);
    const items = JSON.stringify([{ item_name: item, product_code: `${type}-${n}`, product_category: type, quantity: qty, unit_price: 100000 }]);
    order.run(id, `ENQ-P${n}`, item, '0', now - daysAgo * DAY, qty, items);
    due[id] = iso(now + dueIn * DAY);
    if (ocols.includes('agreed_delivery_date')) db.prepare('UPDATE orders SET agreed_delivery_date = ? WHERE id = ?').run(now + dueIn * DAY, id);
    return id;
  };
  const O1 = mk(101, 'Sunrise Snacks (fictional)', 'Mysuru', 'Karnataka', 'VFFS 250 pouch machine', 'VFFS', 1, 40, 5);
  const O2 = mk(102, 'Blue Hill Foods (fictional)', 'Chennai', 'Tamil Nadu', 'Collar type VFFS', 'VFFS', 2, 30, 20);
  const O3 = mk(103, 'Green Leaf Spices (fictional)', 'Kochi', 'Kerala', 'Cup sealing machine', 'CSM', 1, 25, 12);
  const O4 = mk(104, 'Metro Pharma Pack (fictional)', 'Hyderabad', 'Telangana', 'Auger filler VFFS', 'VFFS', 1, 22, -2);
  const O5 = mk(105, 'Coastal Dairy (fictional)', 'Mangaluru', 'Karnataka', 'Cup filling machine', 'CSM', 1, 3, 45);
  const O6 = mk(106, 'Deccan Agro (fictional)', 'Pune', 'Maharashtra', 'Multi-head weigher VFFS', 'VFFS', 1, 18, 15);
  const O7 = mk(107, 'Royal Sweets (fictional)', 'Bengaluru', 'Karnataka', 'Pouch packing machine', 'VFFS', 1, 60, -10);
  db.prepare("INSERT INTO spare_parts (id, name, sku, unit, stock_qty, reorder_level, unit_price, supplier_cost, category, item_kind, location, created_at) VALUES ('SP-PV1','SS304 sheet 2 mm','RM-SS304','Sheets',0,5,0,2800,'Raw material','material','Main store',?)").run(now);
  db.prepare("INSERT INTO spare_parts (id, name, sku, unit, stock_qty, reorder_level, unit_price, supplier_cost, category, item_kind, location, created_at) VALUES ('SP-PV2','Servo motor 750 W','EL-SRV-750','Nos',0,2,0,18000,'Electrical','material','Main store',?)").run(now);
  const inv = require(`${REPO}/services/inventory`);
  db.transaction(() => { inv.postMovement({ id: SA }, 'SP-PV1', 12, 'opening'); inv.postMovement({ id: SA }, 'SP-PV2', 1, 'opening'); })();

  const R = (why) => ({ 'X-Change-Source': 'control-centre', 'X-Change-Reason': encodeURIComponent(why) });
  const B = '/production-panel/v2'; const J = '/production-panel/jobs';
  await apiAs(SA, 'PUT', `${B}/settings`, {
    masters: { locations: ['Plant 1 - Peenya', 'Plant 2 - Hosur'], categories: ['VFFS', 'CSM'], operations: ['Cutting', 'Welding', 'Machining', 'Assembly', 'Wiring', 'Painting'], departments: ['Fabrication', 'Assembly', 'Electrical', 'Quality'], workstations: ['Bay 1', 'Bay 2', 'Test bench'] },
    people: { project_managers: [PROD], supervisors: [PROD, QL] },
    quality: { inspection_templates: { VFFS: [{ item: 'Frame squareness', standard: 'As per approved drawing' }, { item: 'Sealing jaw alignment', standard: 'As per approved drawing' }, { item: 'Guarding and safety covers fitted', standard: 'All fitted' }], CSM: [{ item: 'Cup holder pitch', standard: 'As per drawing' }] },
      test_templates: { VFFS: [{ name: 'Output speed', unit: 'packs/min', expected: 'As per order specification' }, { name: 'Seal integrity (dye test)', unit: '', expected: 'No leak' }] } },
  }, R('Preview masters, people and templates'));
  await apiAs(SA, 'PUT', `${B}/settings`, { dispatch: { require_dispatch_clearance: true, require_dispatch_approval: false } }, R('Preview: Accounts clears each dispatch'));
  const release = async (id) => {
    for (const it of APPROVALS) await apiAs(PROD, 'PATCH', `/orders/${id}/approvals/${it}`, { status: 'approved', notes: `${it} checked` });
    await apiAs(PROD, 'PATCH', `/orders/${id}/approvals/engineering_freeze`, { status: 'approved' });
    return apiAs(PROD, 'PATCH', `/orders/${id}`, { stage: 'Production & Dispatch' });
  };
  const st = (id, key, status, note) => apiAs(PROD, 'PATCH', `${J}/${id}/stages/${key}`, { status, notes: note, reason: note });
  const card = async (id, body) => (await apiAs(PROD, 'POST', `${B}/orders/${id}/cards`, body)).body.card || {};
  const cact = (uid, cid, body) => apiAs(uid, 'POST', `${B}/cards/${cid}/action`, body);
  const skip = async (id, keys) => { for (const k of keys) await st(id, k, 'not_required', 'Not needed for this machine'); };
  const toQc = async (id) => { await st(id, 'tech_verification', 'in_progress'); await st(id, 'tech_verification', 'done'); await skip(id, ['material_check', 'material']);
    await st(id, 'fabrication', 'in_progress'); await st(id, 'fabrication', 'done'); await skip(id, ['machining']); await st(id, 'assembly', 'in_progress'); await st(id, 'assembly', 'done'); await st(id, 'electrical', 'in_progress'); await st(id, 'electrical', 'done'); };
  for (const id of [O1, O2, O3, O4, O6, O7]) { const r = await release(id); if (r.status !== 200) log('release', id, r.status, r.body.error); await apiAs(PROD, 'POST', `${B}/orders/${id}/accept`, {}); }
  await apiAs(PROD, 'PATCH', `${B}/orders/${O1}/location`, { location: 'Plant 1 - Peenya' }); await apiAs(PROD, 'PATCH', `${B}/orders/${O2}/location`, { location: 'Plant 2 - Hosur' });
  // O5: approvals partly done (waiting for release)
  await apiAs(PROD, 'PATCH', `/orders/${O5}/approvals/technical_questionnaire`, { status: 'approved', notes: 'Questionnaire received' });

  // O1 and O7: full flow to completion
  const finish = async (id, serial) => {
    const c1 = await card(id, { title: 'Main frame fabrication', operation: 'Welding', stage: 'fabrication', assignee_id: FIT, planned_start: iso(now - 10 * DAY), planned_end: iso(now - 7 * DAY), est_hours: 24 });
    await cact(FIT, c1.id, { action: 'accept' }); await cact(FIT, c1.id, { action: 'start' }); await cact(FIT, c1.id, { action: 'submit' }); await cact(PROD, c1.id, { action: 'verify' });
    const c2 = await card(id, { title: 'Panel wiring', operation: 'Wiring', stage: 'electrical', assignee_id: ELE, planned_start: iso(now - 6 * DAY), planned_end: iso(now - 4 * DAY), est_hours: 12 });
    await cact(ELE, c2.id, { action: 'start' }); await cact(ELE, c2.id, { action: 'submit' }); await cact(PROD, c2.id, { action: 'verify' });
    await toQc(id);
    await apiAs(PROD, 'POST', `${B}/orders/${id}/units/1/serial`, { serial_number: serial });
    await st(id, 'qc', 'in_progress');
    await apiAs(QL, 'POST', `${B}/orders/${id}/inspections`, { insp_type: 'final', checklist: [{ item: 'Frame squareness', result: 'pass' }, { item: 'Sealing jaw alignment', result: 'pass' }, { item: 'Guarding and safety covers fitted', result: 'pass' }] });
    await st(id, 'qc', 'done'); await st(id, 'testing', 'in_progress');
    const t = await apiAs(QL, 'POST', `${B}/orders/${id}/tests`, { test_type: 'fat', procedure: '60 minute run with customer film', parameters: [{ name: 'Output speed', unit: 'packs/min', expected: '40-45', actual: '43', result: 'pass' }, { name: 'Seal integrity (dye test)', expected: 'No leak', actual: 'No leak', result: 'pass' }] });
    await apiAs(PROD, 'POST', `${J}/${id}/tests/${t.body.test_id}/decision`, { decision: 'approve', note: 'Witnessed' });
    await st(id, 'testing', 'done');
    return t.body.test_id;
  };
  await finish(O1, 'TPX-2026-0101');
  await apiAs(PROD, 'POST', `${J}/${O1}/completion`, { note: 'Ready' }); await apiAs(QL, 'POST', `${J}/${O1}/completion/decision`, { decision: 'approve' });
  await finish(O7, 'TPX-2026-0107');
  await apiAs(PROD, 'POST', `${J}/${O7}/completion`, {}); await apiAs(QL, 'POST', `${J}/${O7}/completion/decision`, { decision: 'approve' });
  const upload = async (id) => {
    const fd = new FormData(); fd.append('doc_type', 'test_report'); fd.append('title', 'FAT report (fictional)'); fd.append('file', new Blob(['%PDF-1.4 fictional test report'], { type: 'application/pdf' }), 'fat-report.pdf');
    return apiAs.raw(PROD, 'POST', `${J}/${id}/documents`, fd);
  };
  for (const id of [O1, O7]) {
    await upload(id); await apiAs(PROD, 'POST', `${B}/orders/${id}/packed`, { note: 'Packed in 2 wooden crates' });
    for (const k of ['dispatch_ready']) { await st(id, k, 'in_progress'); await st(id, k, 'done'); }
  }
  await apiAs(ACC, 'POST', `/orders/${O7}/dispatch-clearance`, { decision: 'clear', note: 'Balance received (fictional)' });
  const d7 = await apiAs(SA, 'PATCH', `/orders/${O7}/dispatch`, { dispatch_reference: 'LR-PRV-107', dispatch_carrier: 'Test Transport Co', dispatch_vehicle_number: 'KA01AB1234' });
  if (d7.status !== 200) log('dispatch O7', d7.status, d7.body.error);
  await apiAs(PROD, 'POST', `${B}/orders/${O7}/handover`, { installation_note: 'Site ready (fictional)' });

  // O2: two machines in production, cards in progress
  await apiAs(PROD, 'PATCH', `${B}/orders/${O2}/work-orders/fabrication`, { assignee_id: FIT, planned_start: iso(now - 2 * DAY), planned_end: iso(now + 3 * DAY), est_hours: 40 });
  await apiAs(PROD, 'PATCH', `${B}/orders/${O2}/work-orders/assembly`, { assignee_id: PROD, planned_start: iso(now + 3 * DAY), planned_end: iso(now + 8 * DAY), est_hours: 32 });
  await st(O2, 'tech_verification', 'in_progress'); await st(O2, 'tech_verification', 'done');
  const b1 = await card(O2, { title: 'Frame - machine 1', operation: 'Welding', stage: 'fabrication', unit_no: 1, assignee_id: FIT, planned_start: iso(now - DAY), planned_end: iso(now + 2 * DAY), est_hours: 16 });
  await cact(FIT, b1.id, { action: 'accept' }); await cact(FIT, b1.id, { action: 'start' }); await cact(FIT, b1.id, { action: 'progress', progress: 55 });
  const b2 = await card(O2, { title: 'Frame - machine 2', operation: 'Welding', stage: 'fabrication', unit_no: 2, assignee_id: FIT, planned_start: iso(now + DAY), planned_end: iso(now + 4 * DAY), est_hours: 16 });
  await cact(FIT, b2.id, { action: 'accept' });
  await apiAs(PROD, 'POST', `${B}/orders/${O2}/units/1/serial`, { serial_number: 'TPX-2026-0102A' });
  await card(O2, { title: 'Hopper fabrication', operation: 'Cutting', stage: 'fabrication', unit_no: 2, planned_end: iso(now + 5 * DAY) });

  // O3: BOM shortage -> material request -> stores issues part -> card waiting for materials
  await apiAs(PROD, 'POST', `${J}/${O3}/materials`, { description: 'SS304 sheet 2 mm', part_id: 'SP-PV1', qty: 20, unit: 'Sheets', item_code: 'RM-SS304' });
  await apiAs(PROD, 'POST', `${J}/${O3}/materials`, { description: 'Servo motor 750 W', part_id: 'SP-PV2', qty: 2, unit: 'Nos', item_code: 'EL-SRV-750' });
  await apiAs(PROD, 'POST', `${B}/orders/${O3}/bom/submit`, { note: 'First BOM' }); await apiAs(QL, 'POST', `${B}/orders/${O3}/bom/decision`, { decision: 'approve' });
  const mr = await apiAs(PROD, 'POST', `${B}/orders/${O3}/bom/request`, { client_key: 'prv-o3', priority: 'high', required_by: iso(now + 3 * DAY) });
  const MR = mr.body.id;
  if (MR) {
    const det = (await apiAs(PUR, 'GET', `/material-requests/${MR}`)).body;
    await apiAs(PUR, 'POST', `/material-requests/${MR}/review`);
    const sheet = det.lines.find((l) => l.part_id === 'SP-PV1');
    if (sheet) { await apiAs(PUR2, 'POST', `/material-requests/${MR}/lines/${sheet.id}/decision`, { decision: 'approve', qty: 12, note: '12 from stock' }); await apiAs(PUR2, 'POST', `/material-requests/${MR}/lines/${sheet.id}/decision`, { decision: 'purchase', qty: 8, note: 'Shortage to Purchase' }); await apiAs(PUR, 'POST', `/material-requests/${MR}/issue`, { line_id: sheet.id, qty: 12, received_by: 'Fitter Ravi', client_key: 'prv-iss' }); }
  }
  await st(O3, 'tech_verification', 'in_progress'); await st(O3, 'tech_verification', 'done'); await st(O3, 'material_check', 'in_progress');
  const g1 = await card(O3, { title: 'Base frame', operation: 'Cutting', stage: 'fabrication', assignee_id: FIT, planned_start: iso(now), planned_end: iso(now + 2 * DAY) });
  await cact(FIT, g1.id, { action: 'start' }); await cact(FIT, g1.id, { action: 'shortage', reason: '8 more SS304 sheets needed for the base frame' });

  // O4: failed inspection -> rework (late order)
  const dl = await card(O4, { title: 'Auger assembly', operation: 'Assembly', stage: 'assembly', assignee_id: FIT, planned_start: iso(now - 8 * DAY), planned_end: iso(now - 5 * DAY) });
  await cact(FIT, dl.id, { action: 'start' }); await cact(FIT, dl.id, { action: 'submit' }); await cact(PROD, dl.id, { action: 'verify' });
  await toQc(O4); await st(O4, 'qc', 'in_progress');
  await apiAs(QL, 'POST', `${B}/orders/${O4}/inspections`, { insp_type: 'final', checklist: [{ item: 'Frame squareness', result: 'pass' }, { item: 'Sealing jaw alignment', result: 'fail' }, { item: 'Guarding and safety covers fitted', result: 'rework' }], defects: 'Jaw misaligned by 2 mm; rear guard missing', corrective_action: 'Re-shim jaw bracket, fit rear guard', corrective_owner_id: FIT, corrective_due: iso(now + DAY) });
  await card(O4, { title: 'Rework: re-shim jaw and fit rear guard', operation: 'Assembly', stage: 'qc', assignee_id: FIT, planned_start: iso(now), planned_end: iso(now + DAY), priority: 'urgent' });

  // O6: blocking issue on electrical
  await toQc(O6).catch(() => {});
  await apiAs(PROD, 'PATCH', `${J}/${O6}/stages/electrical`, { status: 'in_progress', reason: 'Reopened for cut-out correction', notes: 'Reopened for cut-out correction' });
  await apiAs(PROD, 'POST', `${B}/orders/${O6}/issues`, { category: 'drawing_mismatch', description: 'Control panel cut-out does not match drawing revision B', stage: 'electrical', blocking: true, priority: 'high', owner_id: QL, due_at: iso(now - DAY) });
  await apiAs(PROD, 'POST', `${B}/orders/${O6}/issues`, { category: 'equipment', description: 'Bending machine under maintenance until Monday', stage: 'fabrication', priority: 'normal', owner_id: PROD, due_at: iso(now + 2 * DAY) });
  return { PROD, QL, FIT, ELE, PUR, PUR2, SVM, SA, ACC, orders: { O1, O2, O3, O4, O5, O6, O7 }, MR };
}
module.exports = { seedProduction };
