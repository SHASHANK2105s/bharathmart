const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');
const jwt = require('jsonwebtoken');

// Shared bootstrap: own isolated root under %TEMP% (DB, backups, marker, artifacts) so runs never
// collide with another run's root marker or touch the development database.
const tb = require('./_bootstrap');
tb.setup({ name: 'notifications-architecture', isolate: true });
const testDbPath = process.env.TEST_DB_PATH;
process.env.JWT_SECRET = 'test-secret-notif-arch';
process.env.PORT = '0'; // ephemeral port

const db = require('../db');
const notifsModule = require('../routes/notifications');
const { notifyLeadSlaBreach, notifyOrderReceived, notifyQuotationApprovalRequest, runReminderSweep } = notifsModule;

// Create Express test server
const app = require('express')();
app.use(require('express').json());
app.use(require('cookie-parser')());
const { requireAuth } = require('../middleware/auth');
app.use('/api/notifications', notifsModule);

let server;
let baseUrl;

function authCookie(user) {
  const token = jwt.sign(
    { id: user.id, name: user.name, role: user.role, tier: user.tier, access_scope: user.access_scope, state: user.state, branch: user.branch },
    process.env.JWT_SECRET,
    { expiresIn: '1h' }
  );
  return `tp_token=${token}`;
}

async function request(method, pathUrl, body = null, user = null) {
  const url = new URL(pathUrl, baseUrl);
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (user) headers['Cookie'] = authCookie(user);

  const res = await fetch(url.href, {
    method,
    headers,
    body: body ? JSON.stringify(body) : null,
  });

  let resBody = null;
  const text = await res.text();
  try { resBody = JSON.parse(text); } catch (e) { resBody = text; }
  return { status: res.status, body: resBody };
}

let passed = 0;
let failed = 0;

function assert(description, condition, expected, actual) {
  if (condition) {
    console.log(`PASS: ${description}`);
    passed++;
  } else {
    console.error(`FAIL: ${description} | Expected: ${expected} | Actual: ${actual}`);
    failed++;
  }
}

async function run() {
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      const port = server.address().port;
      baseUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });

  try {
    console.log('=== STEP A: INSPECT ACTUAL NOTIFICATIONS TABLE SCHEMA & CONSTRAINTS ===');

    // Query SQLite schema directly
    const tableSql = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='notifications'").get().sql;
    console.log('Table SQL:\n', tableSql);

    const indexList = db.prepare("PRAGMA index_list('notifications')").all();
    console.log('Index List:\n', indexList);

    const uniqueIndex = indexList.find(idx => idx.unique === 1);
    const indexInfo = uniqueIndex ? db.prepare(`PRAGMA index_info('${uniqueIndex.name}')`).all() : [];
    const indexedColumns = indexInfo.map(info => info.name);
    console.log('Unique Indexed Columns:', indexedColumns);

    assert('A.1 Unique constraint exists on notifications table', !!uniqueIndex, true, !!uniqueIndex);
    assert('A.2 Indexed columns match (type, entity_type, entity_id, day_offset)',
      indexedColumns.join(',') === 'type,entity_type,entity_id,day_offset',
      'type,entity_type,entity_id,day_offset',
      indexedColumns.join(',')
    );
    assert('A.3 user_id is NOT in the database uniqueness constraint',
      !indexedColumns.includes('user_id'),
      true,
      !indexedColumns.includes('user_id')
    );

    console.log('\n=== STEP B & C: MULTI-RECIPIENT TEST SCENARIO ===');

    // Create test users: Sales Rep, Sales Manager, State Head, Accounts, Production, Super Admin
    const now = Date.now();
    const insertUser = db.prepare(`
      INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, manager_id, is_active, must_change_password, created_at)
      VALUES (?, ?, 'hash', ?, ?, ?, ?, ?, ?, 1, 0, ?)
    `);

    const superAdminId = insertUser.run('Super Admin User', 'super@tp.com', 'admin', 'super_admin', 'all_india', null, null, null, now).lastInsertRowid;
    const stateHeadId = insertUser.run('KA State Head User', 'sh_ka@tp.com', 'staff', 'state_head', 'state_wise', 'Karnataka', 'Bangalore', null, now).lastInsertRowid;
    const salesMgrId = insertUser.run('Sales Manager User', 'sm_ka@tp.com', 'staff', 'sales_manager', 'branch_wise', 'Karnataka', 'Bangalore', null, now).lastInsertRowid;
    const salesRepId = insertUser.run('Sales Rep User', 'rep_ka@tp.com', 'staff', 'sales_engineer', 'self_leads_only', 'Karnataka', 'Bangalore', salesMgrId, now).lastInsertRowid;
    const accountsId = insertUser.run('Accounts User', 'acc@tp.com', 'staff', 'accounts', 'all_india', 'Karnataka', 'Bangalore', null, now).lastInsertRowid;
    const prodId = insertUser.run('Production User', 'prod@tp.com', 'staff', 'production', 'all_india', 'Karnataka', 'Bangalore', null, now).lastInsertRowid;

    const repUser = { id: salesRepId, name: 'Sales Rep User', role: 'staff', tier: 'sales_engineer', access_scope: 'self_leads_only', state: 'Karnataka', branch: 'Bangalore' };
    const mgrUser = { id: salesMgrId, name: 'Sales Manager User', role: 'staff', tier: 'sales_manager', access_scope: 'branch_wise', state: 'Karnataka', branch: 'Bangalore' };
    const shUser = { id: stateHeadId, name: 'KA State Head User', role: 'staff', tier: 'state_head', access_scope: 'state_wise', state: 'Karnataka', branch: 'Bangalore' };
    const adminUser = { id: superAdminId, name: 'Super Admin User', role: 'admin', tier: 'super_admin', access_scope: 'all_india', state: null, branch: null };

    // SCENARIO 1: Lead SLA Exhausted (multi-recipient event)
    // When lead SLA is exhausted, both the Sales Manager and the State Head must receive the alert.
    const lead = {
      id: 'ENQ-ARCH-001',
      name: 'Arch Test Packaging Ltd',
      state: 'Karnataka',
      sla_hours: 2,
    };
    db.prepare(`
      INSERT INTO leads (id, name, state, owner_id, status, created_at)
      VALUES (?, ?, ?, ?, 'assigned', ?)
    `).run(lead.id, lead.name, lead.state, salesRepId, now);

    console.log('\n--- Test 1: notifyLeadSlaBreach with isExhausted = true ---');
    notifyLeadSlaBreach(lead, salesRepId, null, true);

    const exhaustedNotifs = db.prepare("SELECT * FROM notifications WHERE type = 'lead_sla_exhausted' AND lead_id = ?").all(lead.id);
    console.log('Exhausted Notifications Created:', exhaustedNotifs.map(n => ({ id: n.id, user_id: n.user_id, entity_id: n.entity_id })));

    assert('C.1 Multiple recipient rows created for lead_sla_exhausted', exhaustedNotifs.length === 2, 2, exhaustedNotifs.length);
    const mgrExhausted = exhaustedNotifs.find(n => n.user_id === salesMgrId);
    const shExhausted = exhaustedNotifs.find(n => n.user_id === stateHeadId);
    assert('C.2 Sales Manager received lead_sla_exhausted', !!mgrExhausted, true, !!mgrExhausted);
    assert('C.3 State Head received lead_sla_exhausted', !!shExhausted, true, !!shExhausted);
    assert('C.4 Manager entity_id contains user_id compound key', mgrExhausted?.entity_id === `${lead.id}:exhausted:${salesMgrId}`, true, mgrExhausted?.entity_id);
    assert('C.5 State Head entity_id contains user_id compound key', shExhausted?.entity_id === `${lead.id}:exhausted:${stateHeadId}`, true, shExhausted?.entity_id);

    console.log('\n--- Test 2: notifyOrderReceived (3 distinct recipients) ---');
    // Order received targets: Sales Rep, Sales Manager, and Production team
    const order = { id: 'ORD-ARCH-001', lead_id: lead.id, amount: '750000', lead_name: lead.name };
    db.prepare(`
      INSERT INTO orders (id, lead_id, amount, stage, order_date)
      VALUES (?, ?, ?, 'Order Received', ?)
    `).run(order.id, order.lead_id, order.amount, now);

    notifyOrderReceived(order, salesRepId);

    const orderNotifs = db.prepare("SELECT * FROM notifications WHERE type = 'order_received' AND lead_id = ?").all(lead.id);
    console.log('Order Received Notifications Created:', orderNotifs.map(n => ({ id: n.id, user_id: n.user_id, entity_id: n.entity_id })));

    assert('C.6 Exactly 3 distinct recipient rows created for order_received', orderNotifs.length === 3, 3, orderNotifs.length);
    assert('C.7 Sales Rep received order_received', orderNotifs.some(n => n.user_id === salesRepId), true, true);
    assert('C.8 Sales Manager received order_received', orderNotifs.some(n => n.user_id === salesMgrId), true, true);
    assert('C.9 Production Officer received order_received', orderNotifs.some(n => n.user_id === prodId), true, true);

    console.log('\n--- Test 3: payment_escalation (sweep-based multi-recipient) ---');
    // Order 35 days old with unpaid balance
    const oldOrderDate = now - 35 * 24 * 60 * 60 * 1000;
    const overdueOrder = { id: 'ORD-OVERDUE-001', lead_id: lead.id, amount: '500000', lead_name: lead.name };
    db.prepare(`
      INSERT INTO orders (id, lead_id, amount, stage, payment_status, order_date)
      VALUES (?, ?, ?, 'Order Received', 'pending', ?)
    `).run(overdueOrder.id, overdueOrder.lead_id, overdueOrder.amount, oldOrderDate);

    runReminderSweep();

    const paymentEscNotifs = db.prepare("SELECT * FROM notifications WHERE type = 'payment_escalation' AND lead_id = ?").all(lead.id);
    console.log('Payment Escalation Notifications Created:', paymentEscNotifs.map(n => ({ id: n.id, user_id: n.user_id, entity_id: n.entity_id })));

    assert('C.10 Sweep creates multiple payment_escalation rows across roles', paymentEscNotifs.length >= 3, true, paymentEscNotifs.length);
    assert('C.11 Accounts user received payment_escalation', paymentEscNotifs.some(n => n.user_id === accountsId), true, true);
    assert('C.12 Sales Manager received payment_escalation', paymentEscNotifs.some(n => n.user_id === salesMgrId), true, true);
    assert('C.13 State Head received payment_escalation', paymentEscNotifs.some(n => n.user_id === stateHeadId), true, true);

    console.log('\n=== STEP D: IDEMPOTENCY TEST (DOUBLE RUN TEST) ===');

    const countBeforeSecondSweep = db.prepare('SELECT COUNT(*) as c FROM notifications').get().c;
    // Trigger immediate multi-recipient notifications again
    notifyLeadSlaBreach(lead, salesRepId, null, true);
    notifyOrderReceived(order, salesRepId);
    // Run reminder sweep again
    runReminderSweep();

    const countAfterSecondSweep = db.prepare('SELECT COUNT(*) as c FROM notifications').get().c;
    assert('D.1 Zero duplicates generated across second run (Strict Idempotency)',
      countBeforeSecondSweep === countAfterSecondSweep,
      countBeforeSecondSweep,
      countAfterSecondSweep
    );

    console.log('\n=== STEP E: PER-USER STATUS ISOLATION & ACCESS SECURITY ===');

    // Take the 2 lead_sla_exhausted notifications: Manager and State Head
    const mgrNotif = mgrExhausted;
    const shNotif = shExhausted;

    // Verify initial statuses are 'sent'
    assert('E.1 Manager notification initially unread/sent', mgrNotif.status === 'sent', 'sent', mgrNotif.status);
    assert('E.2 State Head notification initially unread/sent', shNotif.status === 'sent', 'sent', shNotif.status);

    // Manager marks their notification as read
    const patchRes = await request('PATCH', `/api/notifications/${mgrNotif.id}/read`, {}, mgrUser);
    assert('E.3 Manager PATCH /:id/read returns 200', patchRes.status === 200, 200, patchRes.status);
    assert('E.4 Manager notification status is now read', patchRes.body.status === 'read', 'read', patchRes.body.status);

    // Check State Head notification in DB: MUST REMAIN 'sent' (NOT modified!)
    const shNotifInDb = db.prepare('SELECT status, read_at FROM notifications WHERE id = ?').get(shNotif.id);
    assert('E.5 State Head notification untouched (status remains sent)', shNotifInDb.status === 'sent', 'sent', shNotifInDb.status);
    assert('E.6 State Head read_at is null', shNotifInDb.read_at === null, null, shNotifInDb.read_at);

    // State Head marks their notification as replied
    const shPatchRes = await request('PATCH', `/api/notifications/${shNotif.id}/reply`, {}, shUser);
    assert('E.7 State Head PATCH /:id/reply returns 200', shPatchRes.status === 200, 200, shPatchRes.status);
    assert('E.8 State Head status is replied', shPatchRes.body.status === 'replied', 'replied', shPatchRes.body.status);

    // Re-check Manager notification in DB: MUST REMAIN 'read'
    const mgrNotifInDb = db.prepare('SELECT status, replied_at FROM notifications WHERE id = ?').get(mgrNotif.id);
    assert('E.9 Manager notification status untouched by State Head (remains read)', mgrNotifInDb.status === 'read', 'read', mgrNotifInDb.status);

    // Tampering test: Rep A attempts to update Manager's notification
    const tamperRes = await request('PATCH', `/api/notifications/${mgrNotif.id}/read`, {}, repUser);
    assert('E.10 Unauthorized user blocked from modifying foreign notification (403 Forbidden)', tamperRes.status === 403, 403, tamperRes.status);

    console.log('\n=== STEP F: ROLE-SCOPED QUERY VISIBILITY ===');

    const repList = await request('GET', '/api/notifications', null, repUser);
    const mgrList = await request('GET', '/api/notifications', null, mgrUser);
    const shList = await request('GET', '/api/notifications', null, shUser);
    const adminList = await request('GET', '/api/notifications', null, adminUser);

    assert('F.1 Rep list only contains notifications with user_id = rep or null',
      repList.body.every(n => n.user_id === repUser.id || n.user_id === null),
      true,
      true
    );
    assert('F.2 Manager list only contains notifications with user_id = mgr or null',
      mgrList.body.every(n => n.user_id === mgrUser.id || n.user_id === null),
      true,
      true
    );
    assert('F.3 State Head list only contains notifications with user_id = sh or null',
      shList.body.every(n => n.user_id === shUser.id || n.user_id === null),
      true,
      true
    );
    assert('F.4 Super Admin sees all company-wide notifications',
      adminList.body.length >= (repList.body.length + mgrList.body.length + shList.body.length),
      true,
      true
    );
    assert('F.5 Rep cannot see Manager notification',
      !repList.body.some(n => n.id === mgrNotif.id),
      true,
      true
    );
    assert('F.6 Manager cannot see State Head notification',
      !mgrList.body.some(n => n.id === shNotif.id),
      true,
      true
    );

    console.log('\n========================================');
    console.log(`TOTAL ASSERTIONS: ${passed + failed} | PASSED: ${passed} | FAILED: ${failed}`);
    console.log('========================================');
  } finally {
    if (server) server.close();
    try { fs.unlinkSync(testDbPath); } catch (e) {}
  }

  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
