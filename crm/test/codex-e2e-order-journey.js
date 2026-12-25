'use strict';

const tb = require('./_bootstrap');
tb.setup({
  name: 'codex-e2e-order-journey',
  isolate: true,
  env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' },
});
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let server;
const results = [];
const check = (name, ok, detail = '') => {
  results.push(Boolean(ok));
  console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`);
};
const tokenFor = (id) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return jwt.sign({
    id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier,
    access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true,
  }, SECRET, { expiresIn: '1h' });
};
async function json(method, route, uid, body) {
  const res = await fetch(`${server.baseUrl}/api${route}`, {
    method,
    headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = {};
  try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}
async function multipart(route, uid, fields, fileField, filename) {
  const form = new FormData();
  Object.entries(fields).forEach(([key, value]) => form.append(key, String(value)));
  form.append(fileField, new Blob([PNG], { type: 'image/png' }), filename);
  const res = await fetch(`${server.baseUrl}/api${route}`, {
    method: 'POST', headers: { Cookie: `tp_token=${tokenFor(uid)}` }, body: form,
  });
  let data = {};
  try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const today = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
const hasNotice = (userId, type, fragment) => Boolean(db.prepare(
  'SELECT 1 FROM notifications WHERE user_id = ? AND type = ? AND (entity_id LIKE ? OR title LIKE ?)',
).get(userId, type, `%${fragment}%`, `%${fragment}%`));
const listRows = (body) => Array.isArray(body) ? body : body.orders || body.items || body.leads || [];

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now();
  const insertUser = db.prepare(`INSERT INTO users
    (name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,created_at,action_permissions)
    VALUES (?,?,'test-only','staff',?,?,?, ?,1,0,?,?)`);
  const inside = insertUser.run('Codex Inside Sales', 'codex-inside@journey.test', 'inside_sales', 'state_wise', 'Karnataka', 'Karnataka', now, null).lastInsertRowid;
  // 11 Dec 2026 work lock: Inside Sales must have started work (checked in + Active) to change anything.
  { const _d = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
    db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')
      ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in', check_out_at = NULL`).run(inside, _d, Date.now(), Date.now());
    db.prepare("UPDATE users SET availability_status = 'Active' WHERE id = ?").run(inside); }
  const supportPermissions = JSON.stringify({ service_assignment: ['V', 'E'] });
  const coordinator = insertUser.run('Codex Service Coordinator', 'codex-coord@journey.test', 'support', 'state_wise', 'Karnataka', 'Karnataka', now, supportPermissions).lastInsertRowid;
  const serviceManager = insertUser.run('Codex Service Manager', 'codex-svc-manager@journey.test', 'service_manager', 'state_wise', 'Karnataka', 'Karnataka', now, null).lastInsertRowid;
  const stores = insertUser.run('Codex Stores', 'codex-stores@journey.test', 'purchase_stores', 'all_india', null, null, now, null).lastInsertRowid;
  const se = users.rajesh;
  // Attendance is in use today (Inside Sales checked in for the work lock), so the Sales Engineer checks in too.
  db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')
    ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in', check_out_at = NULL`).run(se, new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10), now, now);
  const sh = users.shKA;
  const otherSh = users.shTN;
  const otherBh = users.bhTN;
  const accounts = users.accounts;
  const production = users.production;
  const serviceEngineer = users.serviceKA;

  db.prepare(`INSERT INTO product_price_list
    (product_code,product_name,category,base_selling_price,purchase_cost,min_margin_pct,gst_pct,is_active,created_at)
    VALUES ('CODEX-JOURNEY-M1','Codex Journey Packing Machine','Packaging Machinery',500000,200000,5,18,1,?)`)
    .run(now);
  db.prepare(`INSERT INTO spare_parts (id,name,sku,unit,stock_qty,reorder_level,unit_price,created_at)
    VALUES ('SP-CODEX-JOURNEY','Journey sealing jaw','CJ-01','pcs',5,1,1,?)`).run(now);
  db.prepare("UPDATE users SET is_active = 0 WHERE tier = 'sales_engineer' AND state = 'Karnataka' AND id != ?").run(se);
  db.prepare("UPDATE users SET state = 'Karnataka', branch = 'Karnataka' WHERE id = ?").run(production);
  db.prepare("UPDATE users SET action_permissions = ? WHERE id = ?").run(supportPermissions, coordinator);

  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
  // 12 Dec 2026: bank payments need an active company bank account (collections rule); fictional test account.
  require('../services/finance-panel').ensure();
  db.prepare("INSERT INTO fin_bank_accounts (label, bank_name, account_no, ifsc, status, created_by, created_at) VALUES ('Journey test account', 'Test Bank', '112233445566', 'TEST0001234', 'active', ?, ?)").run(accounts, Date.now());

  const leadResponse = await json('POST', '/leads', inside, {
    name: 'Codex Journey Buyer', company: 'Codex Journey Foods', phone: '9876507788',
    email: 'buyer@journey.test', source: 'Website / Forms', product: 'Codex Journey Packing Machine',
    state: 'Karnataka', city: 'Mysuru', notes: 'Single-customer end-to-end verification.',
  });
  const leadId = leadResponse.body.id;
  if (!leadId) {
    check('Inside Sales creates the journey enquiry', leadResponse.status === 201, `${leadResponse.status} ${JSON.stringify(leadResponse.body)}`);
    return;
  }
  let lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(leadId);
  if (!lead.owner_id) {
    require('../services/auto-assign').runAutoAssignSweep({ force: true });
    lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(leadId);
  }
  const seId = Number(lead.owner_id) || se;
  check('Inside Sales creates an enquiry and auto-assignment gives it to a Karnataka Sales Engineer',
    leadResponse.status === 201 && lead.owner_id === seId && db.prepare("SELECT 1 FROM assignment_history WHERE lead_id = ? AND method = 'auto'").get(leadId)
      && hasNotice(seId, 'new_enquiry', leadId),
    `${leadResponse.status} owner=${lead.owner_id} state=${lead.state}`);

  const insideQuoteDenied = await json('POST', '/quotations', inside, { lead_id: leadId, item: 'Not permitted', amount: 1 });
  check('Inside Sales cannot create a Sales Engineer quotation', insideQuoteDenied.status === 403, String(insideQuoteDenied.status));

  const call = await json('PATCH', `/leads/${leadId}/disposition`, seId, {
    disposition: 'quotation_requested', remarks: 'Customer call: requested a discounted quotation.',
  });
  check('Sales Engineer records the customer call', call.status === 200, `${call.status} ${call.body.error || ''}`);

  const quotationResponse = await json('POST', '/quotations', seId, {
    lead_id: leadId, discount_reason: 'Customer volume request',
    items: [{ product_code: 'CODEX-JOURNEY-M1', item_name: 'Codex Journey Packing Machine', quantity: 1, discount_pct: 5 }],
    valid_till: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
  });
  const quotationId = quotationResponse.body.id || quotationResponse.body.quotation?.id;
  if (!quotationId) {
    check('Sales Engineer creates a quotation with a discount above the SE limit', quotationResponse.status === 201, `${quotationResponse.status} ${JSON.stringify(quotationResponse.body)}`);
    return;
  }
  let quotation = db.prepare('SELECT * FROM quotations WHERE id = ?').get(quotationId);
  check('discount above the SE limit is queued for the State Head',
    quotationResponse.status === 201 && quotation.approval_status === 'pending'
      && quotation.required_approver_tier === 'state_head'
      && hasNotice(sh, 'quotation_approval_requested', quotationId),
    `${quotation.approval_status} -> ${quotation.required_approver_tier}`);
  const wrongStateDecision = await json('POST', `/quotations/${quotationId}/discount-decision`, otherSh, {
    action: 'approved', reason: 'Wrong state must not approve.',
  });
  check('State Head from another state is refused quotation approval', wrongStateDecision.status === 403, String(wrongStateDecision.status));
  const approval = await json('POST', `/quotations/${quotationId}/discount-decision`, sh, {
    action: 'approved', reason: 'Approved for the customer order journey.',
  });
  quotation = db.prepare('SELECT * FROM quotations WHERE id = ?').get(quotationId);
  check('Karnataka State Head approves; decision reaches the Sales Engineer',
    approval.status === 200 && quotation.approval_status === 'approved'
      && db.prepare("SELECT 1 FROM notifications WHERE user_id = ? AND type = 'quotation_event' AND entity_id LIKE ?").get(seId, `${quotationId}%`),
    `${approval.status} ${quotation.approval_status}`);

  const sendQuotation = await json('POST', `/quotations/${quotationId}/send`, seId, { channel: 'Email' });
  const customerAccepts = await json('POST', `/quotations/${quotationId}/customer-response`, seId, {
    outcome: 'Accepted', channel: 'Email', notes: 'Customer accepts the approved quotation.',
  });
  const poQueue = await json('GET', '/quotations/customer-pos', seId);
  check('customer accepts; approved quotation appears in the Customer PO queue',
    sendQuotation.status < 300 && customerAccepts.status === 200
      && (poQueue.body.items || []).some((item) => item.quotation_id === quotationId && item.status === 'waiting'),
    `send=${sendQuotation.status} accept=${customerAccepts.status}`);

  const poAmount = Number(db.prepare('SELECT total_amount FROM quotations WHERE id = ?').get(quotationId).total_amount);
  const po = await multipart(`/quotations/${quotationId}/customer-po`, seId, {
    po_number: 'CJ-PO-001', po_date: today(), po_amount: poAmount, channel: 'WhatsApp',
    payment_terms: 'Advance before production', delivery_date: today(), note: 'Customer PO fixture.',
  }, 'po_file', 'codex-customer-po.png');
  const order = db.prepare('SELECT * FROM orders WHERE quote_id = ?').get(quotationId);
  const orderId = order && order.id;
  if (!orderId) {
    check('Customer PO creates the order and is delivered to Accounts', po.status === 201, `${po.status} ${JSON.stringify(po.body)}`);
    return;
  }
  check('Customer PO creates the order and notifies Accounts',
    po.status === 201 && order.customer_po_number === 'CJ-PO-001'
      && hasNotice(accounts, 'customer_po_received', orderId),
    `${po.status} order=${orderId}`);
  const accountProbeId = 'ORD-CODEX-ACCOUNT-PERMISSION';
  db.prepare(`INSERT INTO orders (id, lead_id, item, amount, order_date, confirmation_status, stage)
    VALUES (?, ?, 'Permission probe', '1', ?, 'pending', 'Order Received')`).run(accountProbeId, leadId, now);
  require('./_bootstrap').givePaymentPlan(accountProbeId); // D1 (13 Dec 2026): confirmation needs a payment plan
  const accountCannotConfirm = await json('POST', `/orders/${accountProbeId}/confirm`, accounts, {});
  check('Accounts cannot confirm an unconfirmed commercial order',
    accountCannotConfirm.status === 403, `${accountCannotConfirm.status} ${accountCannotConfirm.body.error || ''}`);
  const pi = await json('POST', '/proforma-invoices', seId, {
    quotation_id: quotationId,
    consignee: 'Codex Journey Foods, Mysuru, Karnataka',
  });
  const piId = pi.body.proforma?.id;
  check('Sales Engineer issues a proforma invoice after the Customer PO',
    pi.status === 201 && Boolean(piId) && db.prepare('SELECT 1 FROM proforma_invoices WHERE id = ? AND order_id = ?').get(piId, orderId),
    `${pi.status} ${pi.body.error || pi.body.proforma?.pi_number || ''}`);

  const preConfirmList = await json('GET', '/orders', sh);
  check('State Head order queue contains the new PO-backed order awaiting confirmation',
    listRows(preConfirmList.body).some((item) => item.id === orderId), `${preConfirmList.status} rows=${listRows(preConfirmList.body).length}`);
  require('./_bootstrap').givePaymentPlan(orderId); // D1 (13 Dec 2026): confirmation needs a payment plan
  const confirm = await json('POST', `/orders/${orderId}/confirm`, sh, {});
  check('State Head confirms the order and Production receives the release',
    confirm.status === 200 && confirm.body.confirmation_status === 'confirmed'
      && db.prepare("SELECT 1 FROM notifications WHERE user_id = ? AND entity_id LIKE ?").get(production, `%${orderId}%`),
    `${confirm.status} ${confirm.body.error || confirm.body.confirmation_status || ''}`);

  const requiredApprovals = ['technical_questionnaire', 'machine_approval', 'layout_approval', 'utility_confirmation', 'drawing_approval', 'customer_signoff', 'engineering_freeze'];
  const approvalResponses = [];
  for (const item of requiredApprovals) {
    approvalResponses.push(await json('PATCH', `/orders/${orderId}/approvals/${item}`, production, {
      status: 'approved', notes: `Codex journey approved ${item}.`,
    }));
  }
  check('Production completes required order technical approvals', approvalResponses.every((r) => r.status === 200),
    approvalResponses.map((r) => r.status).join('/'));
  const startBeforeAdvance = await json('PATCH', `/orders/${orderId}`, production, { stage: 'Production & Dispatch' });
  check('Production cannot start before Accounts verifies the advance',
    startBeforeAdvance.status === 409 && startBeforeAdvance.body.code === 'AWAITING_VERIFIED_ADVANCE'
      && db.prepare('SELECT stage FROM orders WHERE id = ?').get(orderId).stage === 'Order Received',
    `${startBeforeAdvance.status} ${startBeforeAdvance.body.code || startBeforeAdvance.body.error || ''}`);

  // 5 Dec 2026 (owner): payment verification, financial clearance, commercial approval and production release are
  // separate steps (services/order-release.js). Accounts cannot clear before the advance is verified.
  const clearTooEarly = await json('POST', `/orders/${orderId}/financial-clearance`, accounts, { note: 'too early' });
  check('Accounts cannot give the financial clearance before the advance is verified',
    clearTooEarly.status === 409 && clearTooEarly.body.code === 'AWAITING_VERIFIED_ADVANCE', `${clearTooEarly.status} ${clearTooEarly.body.code || clearTooEarly.body.error || ''}`);

  const paymentReport = await multipart(`/collections/orders/${orderId}/payments`, seId, {
    amount: Math.max(1000, Math.round(poAmount * 0.1)), payment_method: 'NEFT',
    reference_number: 'UTR-CODEX-JOURNEY-001', payment_date: today(), notes: 'Customer advance for journey order.',
  }, 'proof', 'codex-advance-proof.png');
  const reportId = paymentReport.body.report_id;
  const accountsQueue = await json('GET', '/collections/verification-queue', accounts);
  check('Sales Engineer reports the advance; Accounts receives it in the verification queue',
    paymentReport.status === 201 && Boolean(reportId)
      && (accountsQueue.body.reports || []).some((item) => item.id === reportId || item.report_id === reportId)
      && hasNotice(accounts, 'payment_report_pending', reportId),
    `${paymentReport.status} report=${reportId} queue=${(accountsQueue.body.reports || []).length}`);
  const verified = reportId ? await json('POST', `/collections/reports/${reportId}/review`, accounts, {
    decision: 'verify', note: 'Matched the isolated test receipt.',
  }) : { status: 0, body: {} };
  check('Accounts verifies the advance and the ledger records verified funds',
    verified.status === 200 && db.prepare('SELECT 1 FROM order_payments WHERE order_id = ?').get(orderId),
    `${verified.status} ${verified.body.error || ''}`);
  require('./_bootstrap').givePaymentPlan(orderId); // D1 (13 Dec 2026): confirmation needs a payment plan
  const confirmAfterAdvance = await json('POST', `/orders/${orderId}/confirm`, sh, {});
  check('State Head confirmation is valid after Accounts verifies the advance',
    confirmAfterAdvance.status === 200 && confirmAfterAdvance.body.confirmation_status === 'confirmed',
    `${confirmAfterAdvance.status} ${confirmAfterAdvance.body.error || ''}`);
  const startBeforeClearance = await json('PATCH', `/orders/${orderId}`, production, { stage: 'Production & Dispatch' });
  check('Production cannot start before Accounts gives the financial clearance',
    startBeforeClearance.status === 409 && startBeforeClearance.body.code === 'AWAITING_FINANCIAL_CLEARANCE', `${startBeforeClearance.status} ${startBeforeClearance.body.code || startBeforeClearance.body.error || ''}`);
  const shCannotClear = await json('POST', `/orders/${orderId}/financial-clearance`, sh, {});
  const accountsClears = await json('POST', `/orders/${orderId}/financial-clearance`, accounts, { note: 'Advance matched to the bank statement.' });
  const afterClear = db.prepare('SELECT confirmation_status, confirmed_by, financial_clearance_status, financial_cleared_by, stage FROM orders WHERE id = ?').get(orderId);
  check('Accounts gives the financial clearance (the State Head cannot); it does not change the approval or the stage',
    shCannotClear.status === 403 && accountsClears.status === 200 && afterClear.financial_clearance_status === 'cleared' && afterClear.financial_cleared_by === accounts
      && afterClear.confirmed_by === sh && afterClear.stage === 'Order Received',
    `sh=${shCannotClear.status} acc=${accountsClears.status} ${JSON.stringify(afterClear)}`);
  const accountsCannotRelease = await json('PATCH', `/orders/${orderId}`, accounts, { stage: 'Production & Dispatch' });
  check('Accounts cannot release the order to Production', accountsCannotRelease.status === 403, `${accountsCannotRelease.status}`);
  const productionStart = await json('PATCH', `/orders/${orderId}`, production, { stage: 'Production & Dispatch' });
  const auditActions = db.prepare("SELECT action, actor_id FROM audit_logs WHERE entity_type = 'order' AND entity_id = ? AND action IN ('order_confirmed', 'order_financial_cleared', 'order_released_to_production')").all(orderId);
  const verifyAudit = db.prepare("SELECT actor_id FROM audit_logs WHERE action = 'payment_report_verified' AND entity_id = ?").get(orderId);
  check('Separate audit records: payment verified (Accounts), financially cleared (Accounts), order approved (State Head), released (Production)',
    verifyAudit && verifyAudit.actor_id === accounts
      && auditActions.some((a) => a.action === 'order_financial_cleared' && a.actor_id === accounts)
      && auditActions.some((a) => a.action === 'order_confirmed' && a.actor_id === sh)
      && auditActions.some((a) => a.action === 'order_released_to_production' && a.actor_id === production),
    JSON.stringify(auditActions));
  check('Production starts after confirmation, approvals, verified advance and financial clearance',
    productionStart.status === 200 && db.prepare('SELECT stage FROM orders WHERE id = ?').get(orderId).stage === 'Production & Dispatch',
    `${productionStart.status} ${productionStart.body.error || ''}`);

  const mr = await json('POST', '/material-requests', production, {
    order_id: orderId, priority: 'normal', stage: 'Assembly', reason: 'Materials for customer order assembly.',
    client_key: 'codex-order-journey-mr',
    lines: [{ part_id: 'SP-CODEX-JOURNEY', qty: 1, remarks: 'Packing line seal assembly.' }],
  });
  const mrId = mr.body.id;
  const mrLineId = mr.body.lines?.[0]?.id;
  const storesQueue = await json('GET', '/material-requests', stores);
  check('Production raises a material request and Stores receives it in the queue',
    mr.status === 201 && Boolean(mrId) && (storesQueue.body.items || []).some((item) => item.id === mrId)
      && hasNotice(stores, 'order_event', mrId),
    `${mr.status} ${mrId || mr.body.error || ''}`);
  const storesReview = mrId ? await json('POST', `/material-requests/${mrId}/review`, stores, {}) : { status: 0, body: {} };
  const storesDecision = mrId && mrLineId ? await json('POST', `/material-requests/${mrId}/lines/${mrLineId}/decision`, stores, { decision: 'approve' }) : { status: 0, body: {} };
  const materialIssue = mrId && mrLineId ? await json('POST', `/material-requests/${mrId}/issue`, stores, {
    line_id: mrLineId, qty: 1, received_by: 'Codex Production', location: 'Codex test rack',
  }) : { status: 0, body: {} };
  check('Stores reviews, approves, and issues the requested material',
    storesReview.status === 200 && storesDecision.status === 200 && materialIssue.status === 200
      && db.prepare('SELECT stock_qty FROM spare_parts WHERE id = ?').get('SP-CODEX-JOURNEY').stock_qty === 4,
    `${storesReview.status}/${storesDecision.status}/${materialIssue.status}`);
  const storeCannotDispatch = await json('PATCH', `/orders/${orderId}/dispatch`, stores, {
    dispatch_carrier: 'Codex Carrier', dispatch_reference: 'CJ-DSP-001', dispatch_date: today(),
  });
  check('Stores cannot dispatch the order', storeCannotDispatch.status === 403, String(storeCannotDispatch.status));

  const dispatch = await json('PATCH', `/orders/${orderId}/dispatch`, production, {
    dispatch_carrier: 'Codex Carrier', dispatch_reference: 'CJ-DSP-001', dispatch_date: today(),
    dispatch_notes: 'Isolated journey fixture dispatch.',
  });
  check('Production dispatches the order and the Sales Engineer receives the hand-off',
    dispatch.status === 200 && dispatch.body.dispatch_status === 'dispatched'
      && db.prepare("SELECT 1 FROM notifications WHERE user_id = ? AND type = 'order_event' AND entity_id = ?").get(seId, `${orderId}:dispatched`),
    `${dispatch.status} ${dispatch.body.error || ''}`);
  const installationStage = await json('PATCH', `/orders/${orderId}`, production, { stage: 'Installation' });
  const installationAssign = await json('POST', `/orders/${orderId}/installation/assign`, sh, { engineer_id: serviceEngineer });
  check('State Head advances to Installation and assigns the Service Engineer',
    installationStage.status === 200 && installationAssign.status === 200
      && db.prepare("SELECT 1 FROM notifications WHERE user_id = ? AND type = 'order_event' AND entity_id = ?").get(serviceEngineer, `${orderId}:installation_assigned`),
    `${installationStage.status}/${installationAssign.status}`);
  const installDate = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const schedule = await json('POST', `/orders/${orderId}/installation`, serviceEngineer, { installation_date: installDate });
  const startInstall = await json('POST', `/orders/${orderId}/installation/start`, serviceEngineer, { gps_lat: 12.2958, gps_lng: 76.6394 });
  const signoff = await json('POST', `/orders/${orderId}/installation/sign-off`, serviceEngineer, {
    customer_name: 'Codex Journey Buyer', signoff_notes: 'Customer accepted the test installation.',
  });
  const completeInstall = await json('POST', `/orders/${orderId}/installation/complete`, serviceEngineer, {
    installation_notes: 'Journey fixture installation completed.',
  });
  check('Service Engineer schedules, starts, signs off, and completes installation',
    schedule.status === 200 && startInstall.status === 200 && signoff.status === 200
      && completeInstall.status === 200
      && db.prepare('SELECT stage FROM orders WHERE id = ?').get(orderId).stage === 'After Sales Service',
    `${schedule.status}/${startInstall.status}/${signoff.status}/${completeInstall.status}`);

  const amc = await json('POST', '/amc', sh, {
    order_id: orderId, start_date: today(), duration_months: 12, visits_per_year: 4,
    item: 'Codex Journey annual maintenance contract',
  });
  // 21 Dec 2026 (owner decision D8): prepared by the State Head, approved by the Super Admin, active after the customer accepts.
  const notYet = !db.prepare('SELECT 1 FROM amc WHERE order_id = ?').get(orderId);
  const amcOk = await json('POST', `/amc/requests/${amc.body.request_id}/approve`, users.admin, { decision: 'approve' });
  const amcAcc = await json('POST', `/amc/requests/${amc.body.request_id}/accept`, sh, { how: 'signed_copy', reference: 'CJ-AMC-1' });
  const amcId = amcAcc.body.amc_id;
  check('AMC for the installed customer machine: prepared by the State Head, approved, active only after the customer accepts',
    amc.status === 202 && notYet && amcOk.status === 200 && amcAcc.status === 200 && Boolean(amcId)
      && db.prepare('SELECT 1 FROM amc WHERE id = ? AND order_id = ?').get(amcId, orderId),
    `${amc.status} ${amc.body.error || ''} approve=${amcOk.status} accept=${amcAcc.status} ${amcAcc.body.error || ''}`);

  const ticket = await json('POST', '/service-coordinator/tickets', coordinator, {
    name: 'Codex Journey Buyer', company: 'Codex Journey Foods', phone: '9876507788',
    state: 'Karnataka', city: 'Mysuru', product: 'Codex Journey Packing Machine',
    machine_serial_number: 'CJ-SN-001', lead_id: leadId, source: 'Phone',
    complaint_category: 'Breakdown', priority: 'high',
    complaint: 'Packing machine sealing jaw is not heating during the production shift.',
    verified: true, idempotency_key: 'codex-order-journey-ticket',
  });
  const ticketId = ticket.body.id;
  const coordinatorResolveDenied = ticketId ? await json('PATCH', `/service-complaints/${ticketId}/resolve`, coordinator, {
    resolution_notes: 'Coordinator must not perform engineer diagnosis.',
  }) : { status: 0, body: {} };
  check('Service Coordinator forwards the complaint and is refused engineer-only resolution',
    ticket.status === 201 && ticket.body.forwarded === true && coordinatorResolveDenied.status === 403,
    `${ticket.status} forwarded=${ticket.body.forwarded} resolve=${coordinatorResolveDenied.status}`);
  const managerInbox = await json('GET', `/service-manager/tickets?period=month`, serviceManager);
  check('Service Manager has the forwarded complaint in its work queue',
    managerInbox.status === 200 && JSON.stringify(managerInbox.body).includes(ticketId || 'codex-order-journey-ticket'),
    `${managerInbox.status} ${JSON.stringify(managerInbox.body).slice(0, 180)}`);
  const coordinatorDenied = ticketId ? await json('PATCH', `/service-complaints/${ticketId}/reassign`, coordinator, {
    owner_id: serviceEngineer, reason: 'Assign within the coordinator explicit service-assignment right.',
  }) : { status: 0, body: {} };
  const coordinatorAssign = ticketId ? await json('PATCH', `/service-complaints/${ticketId}/reassign`, serviceManager, {
    owner_id: serviceEngineer, reason: 'Nearest free engineer.',
  }) : { status: 0, body: {} };
  check('The coordinator never assigns, even with the explicit right; the Service Manager confirms the engineer (owner decision 21 Dec 2026)',
    coordinatorDenied.status === 403 && coordinatorAssign.status === 200 && Number(coordinatorAssign.body.owner_id) === Number(serviceEngineer)
      && hasNotice(serviceEngineer, 'service_complaint_assigned', ticketId || ''),
    `${coordinatorAssign.status} ${coordinatorAssign.body.error || ''}`);

  const visit = ticketId ? await json('POST', `/service-complaints/${ticketId}/visit/schedule`, serviceEngineer, {
    visit_scheduled_date: today(),
  }) : { status: 0, body: {} };
  const visitStart = ticketId ? await json('POST', `/service-complaints/${ticketId}/visit/start`, serviceEngineer, {
    check_in_gps_lat: 12.2958, check_in_gps_lng: 76.6394,
  }) : { status: 0, body: {} };
  const work = ticketId ? await json('POST', `/service-complaints/${ticketId}/service-work`, serviceEngineer, {
    problem_cause: 'Heating element connector was loose.',
    action_taken: 'Reconnected the terminal and tested the heating cycle.',
    service_work_notes: 'Machine passed the test cycle.',
  }) : { status: 0, body: {} };
  const resolved = ticketId ? await json('PATCH', `/service-complaints/${ticketId}/resolve`, serviceEngineer, {
    resolution_notes: 'Heating restored and verified.',
  }) : { status: 0, body: {} };
  const review = ticketId ? await json('POST', `/service-manager/tickets/${ticketId}/review`, serviceManager, {
    action: 'approve', note: 'Engineer report reviewed for the isolated journey.',
  }) : { status: 0, body: {} };
  const closed = ticketId ? await json('POST', `/service-complaints/${ticketId}/close`, serviceEngineer, {
    closure_notes: 'Customer confirmed successful repair.',
    customer_confirmation: { name: 'Codex Journey Buyer', method: 'phone' },
  }) : { status: 0, body: {} };
  check('Service Engineer visits, records work, resolves and closes after report approval/customer confirmation',
    visit.status === 200 && visitStart.status === 200 && work.status === 200 && resolved.status === 200
      && review.status === 200 && closed.status === 200
      && db.prepare('SELECT status FROM service_complaints WHERE id = ?').get(ticketId)?.status === 'closed',
    `${visit.status}/${visitStart.status}/${work.status}/${resolved.status}/${review.status}/${closed.status}`);

  for (const [label, userId] of [['Branch Head', otherBh], ['State Head', otherSh]]) {
    const leads = await json('GET', '/leads', userId);
    const orders = await json('GET', '/orders', userId);
    const complaints = await json('GET', '/service-complaints', userId);
    check(`${label} from another state cannot see the journey lead, order, or service complaint`,
      leads.status === 200 && !listRows(leads.body).some((row) => row.id === leadId)
        && orders.status === 200 && !listRows(orders.body).some((row) => row.id === orderId)
        && complaints.status === 200 && !listRows(complaints.body).some((row) => row.id === ticketId),
      `leads=${leads.status}/${listRows(leads.body).length} orders=${orders.status}/${listRows(orders.body).length} complaints=${complaints.status}/${listRows(complaints.body).length}`);
  }
  const otherLeadDetail = await json('GET', `/leads/${leadId}`, otherSh);
  const otherOrderDetail = await json('GET', `/orders/${orderId}`, otherBh);
  check('Cross-state direct lead and order details are refused', [403, 404].includes(otherLeadDetail.status) && [403, 404].includes(otherOrderDetail.status),
    `${otherLeadDetail.status}/${otherOrderDetail.status}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
