const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const jwt = require('jsonwebtoken');

// Shared verification bootstrap. Pins the JWT signing key and test environment BEFORE any
// application module is required, so this process and the server it spawns always agree on
// the secret. Without it server.js loads JWT_SECRET from .env while this process falls back
// to the dev literal, and every authenticated request comes back 401.
// isolate:true gives this run its own root under %TEMP%, so it can never collide with another run's marker.
const tb = require('./_bootstrap');
tb.setup({ name: 'notifications-escalations-verification', isolate: true });

const runId = `NOTIF_${Date.now()}_${process.pid}`;
const dbPath = process.env.TEST_DB_PATH;
const root = path.join(__dirname, '..');
const reportPath = path.join(process.env.TEST_ARTIFACT_DIR, 'NOTIFICATIONS_VERIFICATION_REPORT.md');
const db = require('../db');
const { branchForState } = require('../routes/settings');
const { SECRET } = require('../middleware/auth');

const results = [];
let child;
let baseUrl;
let port;

function test(name, passed, expected, actual) {
  results.push({ name, passed, expected, actual });
  console.log(`${passed ? 'PASS' : 'FAIL'}: ${name} - Expected: ${expected} | Actual: ${actual}`);
}

function token(user) {
  return jwt.sign(user, SECRET, { expiresIn: '1h' });
}

function request(method, route, body, user, headersOverride = {}) {
  return new Promise((resolve, reject) => {
    let payload = '';
    const headers = { ...headersOverride };
    if (body != null && !(body instanceof Buffer)) {
      payload = JSON.stringify(body);
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(payload);
    } else if (body instanceof Buffer) {
      payload = body;
    }
    if (user) headers.Cookie = `tp_token=${token(user)}`;
    const req = http.request(`${baseUrl}${route}`, { method, headers }, (res) => {
      let data = [];
      res.on('data', (chunk) => { data.push(chunk); });
      res.on('end', () => {
        const raw = Buffer.concat(data).toString('utf8');
        let parsed;
        try { parsed = JSON.parse(raw); } catch (_) { parsed = raw; }
        resolve({ status: res.statusCode, body: parsed, raw, headers: res.headers });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function addUser(name, email, tier, state, scope, managerId = null, assignedProducts = null) {
  const role = tier === 'super_admin' ? 'admin' : 'staff';
  const accessScope = scope || (tier === 'super_admin' ? 'all_india' : 'self_leads_only');
  const result = db.prepare(`INSERT INTO users
    (name,email,password_hash,role,tier,access_scope,state,branch,manager_id,assigned_products,is_active,must_change_password,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,1,0,?)`).run(
    name, email, 'test-hash', role, tier, accessScope,
    state || null, state ? branchForState(state) : null, managerId, assignedProducts || null, Date.now()
  );
  return db.prepare('SELECT * FROM users WHERE id = ?').get(result.lastInsertRowid);
}

async function startServer() {
  const freePort = await new Promise((resolve, reject) => {
    const srv = http.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const p = srv.address().port;
      srv.close(() => resolve(p));
    });
    srv.on('error', reject);
  });

  port = freePort;
  baseUrl = `http://127.0.0.1:${port}`;

  child = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(port),
      TEST_DB_PATH: dbPath,
      NODE_ENV: 'test',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Server startup timeout')), 90000);
    child.stdout.on('data', (buf) => {
      const msg = buf.toString();
      if (msg.includes('Technopac CRM running')) {
        clearTimeout(timeout);
        resolve();
      }
    });
    child.stderr.on('data', (buf) => {
      const msg = buf.toString();
      if (msg.includes('Technopac CRM running')) {
        clearTimeout(timeout);
        resolve();
      }
    });
    child.on('error', (err) => {
      clearTimeout(timeout);
      reject(err);
    });
    child.on('exit', (code) => {
      clearTimeout(timeout);
      reject(new Error(`Server exited early with code ${code}`));
    });
  });
}

async function stopServer() {
  if (child) {
    child.kill();
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  try {
    if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);
    if (fs.existsSync(`${dbPath}-wal`)) fs.unlinkSync(`${dbPath}-wal`);
    if (fs.existsSync(`${dbPath}-shm`)) fs.unlinkSync(`${dbPath}-shm`);
  } catch (_) {}
}

async function run() {
  console.log('================================================================');
  console.log('TECHNOPAC CRM: NOTIFICATIONS, REMINDERS & ESCALATIONS VERIFICATION');
  console.log('================================================================\n');

  try {
    // D-B (P17): this suite is not about hand-typed items, so its item is put on the price list at the
    // same price (totals unchanged). Hand-typed approval is covered by hand-typed-approval-verification.js.
    db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES (?, ?, 'Packaging Machinery', ?, 0, 15, 18, 1, ?)`).run('NOT-ROTARY-X', 'Rotary Packaging Machine Model X', 450000, Date.now());
    await startServer();

    // 1. Seed Users
    const admin = addUser('Super Admin', 'admin@technopac.in', 'super_admin', null, 'all_india');
    const stateHeadKA = addUser('State Head KA', 'sh.ka@technopac.in', 'state_head', 'Karnataka', 'state_wise');
    const salesMgrKA = addUser('Sales Manager KA', 'sm.ka@technopac.in', 'sales_manager', 'Karnataka', 'state_wise');
    const salesRepA = addUser('Sales Rep A', 'rep.a@technopac.in', 'sales_engineer', 'Karnataka', 'self_leads_only', salesMgrKA.id, 'Packaging Machine');
    const salesRepB = addUser('Sales Rep B', 'rep.b@technopac.in', 'sales_engineer', 'Karnataka', 'self_leads_only', salesMgrKA.id, 'Packaging Machine');
    // 10 Dec 2026 (Inside Sales Batch 1/5): an enquiry owner must have verified coverage (state, city, product) and be
    // checked in today. Both reps get whole-Karnataka coverage, all products, and a check-in, as in real use.
    for (const rep of [salesRepA, salesRepB]) {
      require('../services/sales-engineer-coverage').validateAndSave(rep.id, { states: [{ state: 'Karnataka', all_cities: true }], product_families: [], all_products: true });
      db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')
        ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in'`).run(rep.id, new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10), Date.now(), Date.now());
    }
    const serviceEnggA = addUser('Service Engg A', 'svc.a@technopac.in', 'service_engineer', 'Karnataka', 'self_leads_only', null, 'Packaging Machine');
    const serviceEnggB = addUser('Service Engg B', 'svc.b@technopac.in', 'service_engineer', 'Karnataka', 'self_leads_only', null, 'Packaging Machine');
    // 10 Dec 2026: once anyone has an attendance row today, only checked-in people are available (routes/leads.js
    // pickLeastLoadedStaff). The sales reps are checked in above, so the service engineers check in too.
    for (const eng of [serviceEnggA, serviceEnggB]) {
      db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')
        ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in'`).run(eng.id, new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10), Date.now(), Date.now());
    }
    const accountsUser = addUser('Accounts Officer', 'acc@technopac.in', 'accounts', 'Karnataka', 'state_wise');
    const prodUser = addUser('Production Officer', 'prod@technopac.in', 'production', null, 'all_india');
    const supportUser = addUser('Support Lead', 'support@technopac.in', 'support', 'Karnataka', 'state_wise');

    // --------------------------------------------------------------------------
    // SUITE 1: LEAD & ENQUIRY NOTIFICATIONS, REMINDERS & SLA ESCALATIONS
    // --------------------------------------------------------------------------
    console.log('\n--- SUITE 1: LEAD & ENQUIRY LIFECYCLE ---');

    // 1.1 Immediate new enquiry capture & assignment notification
    const leadRes = await request('POST', '/api/leads', {
      name: 'Acme Packaging Industries',
      phone: '9876543210',
      email: 'contact@acme.com',
      state: 'Karnataka',
      city: 'Bengaluru',
      product: 'Packaging Machine',
      source: 'Website',
      owner_id: salesRepA.id,
    }, admin);
    const leadId = leadRes.body.id;
    test('1.1 Create Lead with Owner', leadRes.status === 201, 201, leadRes.status);

    const repANotifs = await request('GET', '/api/notifications', null, salesRepA);
    const newEnquiryNotif = repANotifs.body.find((n) => n.type === 'new_enquiry' && n.lead_id === leadId);
    test('1.2 New Enquiry notification to assigned owner', !!newEnquiryNotif && newEnquiryNotif.user_id === salesRepA.id, true, !!newEnquiryNotif);

    // 1.2 Sweep: lead_not_responded rungs (3d, 7d, 14d) and lead_escalation (14d)
    const DAY_MS = 24 * 60 * 60 * 1000;
    db.prepare("UPDATE leads SET created_at = ? WHERE id = ?").run(Date.now() - 15 * DAY_MS, leadId);

    const notifsModule = require('../routes/notifications');
    notifsModule.runReminderSweep();

    const notifsAfterSweep = await request('GET', '/api/notifications', null, admin);
    const notResponded3 = notifsAfterSweep.body.find((n) => n.type === 'lead_not_responded' && n.lead_id === leadId && n.day_offset === 3);
    const notResponded7 = notifsAfterSweep.body.find((n) => n.type === 'lead_not_responded' && n.lead_id === leadId && n.day_offset === 7);
    const notResponded14 = notifsAfterSweep.body.find((n) => n.type === 'lead_not_responded' && n.lead_id === leadId && n.day_offset === 14);
    test('1.3 lead_not_responded 3d rung created', !!notResponded3, true, !!notResponded3);
    test('1.4 lead_not_responded 7d rung created', !!notResponded7, true, !!notResponded7);
    test('1.5 lead_not_responded 14d rung created', !!notResponded14, true, !!notResponded14);

    const leadEscMgr = notifsAfterSweep.body.find((n) => n.type === 'lead_escalation' && n.lead_id === leadId && n.user_id === salesMgrKA.id);
    const leadEscSH = notifsAfterSweep.body.find((n) => n.type === 'lead_escalation' && n.lead_id === leadId && n.user_id === stateHeadKA.id);
    test('1.6 lead_escalation dispatched to sales manager', !!leadEscMgr, true, !!leadEscMgr);
    test('1.7 lead_escalation dispatched to state head', !!leadEscSH, true, !!leadEscSH);

    // 1.3 SLA breach sweep reassignment notifications
    // Set lead in assigned state past SLA.
    // sla_deadline MUST be rewritten alongside assigned_at/sla_hours. POST /api/leads computed a
    // deadline from the moment of creation, and routes/leads.js:293 deliberately treats a stored
    // sla_deadline as authoritative ("uses stored sla_deadline if present, or
    // assigned_at + sla_hours*3600000"). Moving assigned_at into the past while leaving the
    // original future deadline in place therefore left the lead legitimately NOT overdue, and
    // the sweep correctly did nothing. The assertion below is unchanged; only the fixture is
    // now internally consistent with the "assigned 4h ago under a 2h SLA" intent.
    const breachAssignedAt = Date.now() - 4 * 3600000;
    db.prepare("UPDATE leads SET status = 'assigned', assigned_at = ?, sla_deadline = ?, sla_hours = 2, owner_id = ? WHERE id = ?")
      .run(breachAssignedAt, breachAssignedAt + 2 * 3600000, salesRepA.id, leadId);

    const leadsModule = require('../routes/leads');
    (()=>{const r=db.prepare("SELECT value FROM app_settings WHERE key='lead_first_contact_sla_config'").get();const c=r?JSON.parse(r.value):{};c.auto_move_on_overdue=true;db.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES('lead_first_contact_sla_config',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").run(JSON.stringify(c),Date.now());})();/* 21 Dec 2026: automatic move is now a Super Admin switch, off by default (owner rule D5); this check covers the switched-on path */
    leadsModule.runSlaBreachSweep();

    const notifsAfterBreach = await request('GET', '/api/notifications', null, admin);
    const prevOwnerBreachNotif = notifsAfterBreach.body.find((n) => n.type === 'lead_sla_breached_owner' && n.lead_id === leadId && n.user_id === salesRepA.id);
    const newOwnerEnquiryNotif = notifsAfterBreach.body.find((n) => n.type === 'new_enquiry' && n.lead_id === leadId && n.user_id === salesRepB.id);
    const mgrBreachNotif = notifsAfterBreach.body.find((n) => n.type === 'lead_sla_breached_manager' && n.lead_id === leadId && (n.user_id === salesMgrKA.id || n.user_id === stateHeadKA.id));

    // 23 Dec 2026 (owner, Inside Sales Batch C): the automatic move was removed, even when an old setting says on.
    const keptLeadOwner = db.prepare('SELECT owner_id FROM leads WHERE id = ?').get(leadId).owner_id;
    test('1.8 SLA breach keeps the enquiry with its engineer (automatic move removed)', keptLeadOwner === salesRepA.id, true, keptLeadOwner === salesRepA.id);
    test('1.9 SLA breach does not hand the enquiry to another engineer', !newOwnerEnquiryNotif, true, !newOwnerEnquiryNotif);
    test('1.10 SLA breach escalates to Manager / State Head', !!mgrBreachNotif, true, !!mgrBreachNotif);

    // 1.4 SLA breach with NO backup engineer -> lead_sla_exhausted
    // Deactivate salesRepA and keep lead assigned to salesRepB past SLA with no other reps available
    const exhaustAssignedAt = Date.now() - 3 * 3600000;
    db.prepare("UPDATE users SET is_active = 0 WHERE id = ?").run(salesRepA.id);
    db.prepare("UPDATE leads SET status = 'assigned', assigned_at = ?, sla_deadline = ?, sla_hours = 1, owner_id = ? WHERE id = ?")
      .run(exhaustAssignedAt, exhaustAssignedAt + 1 * 3600000, salesRepB.id, leadId);

    leadsModule.runSlaBreachSweep();

    const notifsExhausted = await request('GET', '/api/notifications', null, admin);
    const exhaustedNotif = notifsExhausted.body.find((n) => n.type === 'lead_sla_breached_manager' && n.lead_id === leadId && /No oth/.test(n.message || ''));
    test('1.11 SLA breach with no backup engineer still alerts the managers (no suggestion; the enquiry stays)', !!exhaustedNotif && db.prepare('SELECT owner_id FROM leads WHERE id = ?').get(leadId).owner_id === salesRepB.id, true, !!exhaustedNotif);

    // Reactivate salesRepA
    db.prepare("UPDATE users SET is_active = 1 WHERE id = ?").run(salesRepA.id);

    // --------------------------------------------------------------------------
    // SUITE 2: TASKS & FOLLOW-UP NOTIFICATIONS
    // --------------------------------------------------------------------------
    console.log('\n--- SUITE 2: TASKS & FOLLOW-UPS ---');

    // Ensure lead is owned by salesRepA for task creation
    db.prepare("UPDATE leads SET owner_id = ?, status = 'contacted' WHERE id = ?").run(salesRepA.id, leadId);

    // Create due task in 30 minutes
    const dueTime = Date.now() + 30 * 60 * 1000;
    const taskDueRes = await request('POST', '/api/tasks', {
      lead_id: leadId,
      type: 'Call',
      due_date: new Date(dueTime).toISOString().slice(0, 10),
      due_time: '14:00',
      due_at: dueTime,
      notes: 'Customer follow-up on technical spec',
      owner_id: salesRepA.id,
    }, salesRepA);
    test('2.1 Follow-up task created', taskDueRes.status === 201, 201, taskDueRes.status);

    const tasksModule = require('../routes/tasks');
    tasksModule.runFollowupSweep();

    const notifsTasks = await request('GET', '/api/notifications', null, salesRepA);
    const dueNotif = notifsTasks.body.find((n) => n.type === 'followup_due' && n.lead_id === leadId);
    test('2.2 followup_due reminder within 1h threshold', !!dueNotif, true, !!dueNotif);

    // Make task overdue
    db.prepare("UPDATE tasks SET due_at = ?, status = 'open' WHERE id = ?").run(Date.now() - 3600000, taskDueRes.body.id);
    tasksModule.runFollowupSweep();

    const notifsOverdue = await request('GET', '/api/notifications', null, salesRepA);
    const overdueNotif = notifsOverdue.body.find((n) => n.type === 'followup_overdue' && n.lead_id === leadId);
    test('2.3 followup_overdue notification on overdue task', !!overdueNotif, true, !!overdueNotif);

    // --------------------------------------------------------------------------
    // SUITE 3: QUOTATION NOTIFICATIONS, EXPIRY & UNRESPONDED ESCALATIONS
    // --------------------------------------------------------------------------
    console.log('\n--- SUITE 3: QUOTATIONS LIFECYCLE ---');

    // Create draft quotation
    db.prepare("UPDATE leads SET owner_id = ? WHERE id = ?").run(salesRepA.id, leadId);
    const quoteRes = await request('POST', '/api/quotations', {
      lead_id: leadId,
      item: 'Rotary Packaging Machine Model X',
      amount: 450000,
      sent_via: 'Email',
      valid_till: new Date(Date.now() + 5 * DAY_MS).toISOString().slice(0, 10),
    }, salesRepA);
    const quoteId = quoteRes.body.id;
    test('3.1 Create Quotation', quoteRes.status === 201, 201, quoteRes.status);

    // Submit for approval -> should notify State Head / Super Admin
    const approvalRes = await request('POST', `/api/quotations/${quoteId}/submit-approval`, {}, salesRepA);
    test('3.2 Submit Quotation for Approval', approvalRes.status === 200, 200, approvalRes.status);

    const shNotifs = await request('GET', '/api/notifications', null, stateHeadKA);
    const quoteAppReq = shNotifs.body.find((n) => n.type === 'quotation_approval_requested');
    test('3.3 State Head notified of quotation approval request', !!quoteAppReq, true, !!quoteAppReq);

    // Approve quotation
    const approveAction = await request('PATCH', `/api/quotations/${quoteId}/approval`, { status: 'approved' }, stateHeadKA);
    test('3.4 Approve Quotation', approveAction.status === 200, 200, approveAction.status);

    // Send quotation
    const sendAction = await request('POST', `/api/quotations/${quoteId}/send`, { channel: 'Email', delivery: 'manual' }, salesRepA);
    test('3.5 Send Quotation', sendAction.status === 201, 201, sendAction.status);

    // 3.6 Pre-expiry reminder: set validity to 2 days from now (within 3-day rung)
    db.prepare("UPDATE quotations SET valid_till = ? WHERE id = ?")
      .run(new Date(Date.now() + 2 * DAY_MS).toISOString().slice(0, 10), quoteId);

    notifsModule.runReminderSweep();

    const repANotifsQuote = await request('GET', '/api/notifications', null, salesRepA);
    const preExpiryNotif = repANotifsQuote.body.find((n) => n.type === 'quotation_pre_expiry' && n.day_offset === 3);
    test('3.6 quotation_pre_expiry reminder generated', !!preExpiryNotif, true, !!preExpiryNotif);

    // 3.7 Unanswered quotation escalation: set sent 8 days ago with no response
    db.prepare("UPDATE quotations SET updated_at = ?, customer_response = NULL WHERE id = ?")
      .run(Date.now() - 8 * DAY_MS, quoteId);

    notifsModule.runReminderSweep();

    const smNotifs = await request('GET', '/api/notifications', null, salesMgrKA);
    const unrespondedQuoteNotif = smNotifs.body.find((n) => n.type === 'quotation_unresponded_escalation' && n.day_offset === 7);
    test('3.7 quotation_unresponded_escalation dispatched to manager', !!unrespondedQuoteNotif, true, !!unrespondedQuoteNotif);

    // 3.8 Post-expiry: run quotations.runQuotationExpirySweep() then check quotation_expiry finder
    db.prepare("UPDATE quotations SET valid_till = ?, status = 'sent' WHERE id = ?")
      .run(new Date(Date.now() - 2 * DAY_MS).toISOString().slice(0, 10), quoteId);

    const quotationsModule = require('../routes/quotations');
    quotationsModule.runQuotationExpirySweep();

    const expiredQ = db.prepare('SELECT status FROM quotations WHERE id = ?').get(quoteId);
    test('3.8 Quotation marked expired by sweep', expiredQ.status === 'expired', 'expired', expiredQ.status);

    notifsModule.runReminderSweep();
    const notifsPostExpiry = await request('GET', '/api/notifications', null, salesRepA);
    const expiryNotif = notifsPostExpiry.body.find((n) => n.type === 'quotation_expiry' && n.day_offset === 1);
    test('3.9 quotation_expiry finder successfully finds expired quotation', !!expiryNotif, true, !!expiryNotif);

    // --------------------------------------------------------------------------
    // SUITE 4: ORDERS & INSTALLATION NOTIFICATIONS
    // --------------------------------------------------------------------------
    console.log('\n--- SUITE 4: ORDERS & INSTALLATION ---');

    // Win quotation -> creates order and dispatches order_received to rep, manager, and production
    // The notification journey has already tested expiry above; restore a currently valid
    // customer-accepted quote so the order-created event tests the intended success path.
    db.prepare("UPDATE quotations SET status = 'accepted', valid_till = ? WHERE id = ?")
      .run(new Date(Date.now() + 5 * DAY_MS).toISOString().slice(0, 10), quoteId);
    const winRes = await request('POST', `/api/quotations/${quoteId}/win`, {}, salesRepA);
    test('4.1 Quotation marked won and order created', winRes.status === 200, 200, winRes.status);
    const orderId = winRes.body.order_id;

    const prodNotifs = await request('GET', '/api/notifications', null, prodUser);
    const orderReceivedProd = prodNotifs.body.find((n) => n.type === 'order_received');
    test('4.2 Production officer received order_received notification', !!orderReceivedProd, true, !!orderReceivedProd);

    const mgrNotifsOrder = await request('GET', '/api/notifications', null, salesMgrKA);
    const orderReceivedMgr = mgrNotifsOrder.body.find((n) => n.type === 'order_received');
    test('4.3 Sales Manager received order_received notification', !!orderReceivedMgr, true, !!orderReceivedMgr);

    // Assign installation engineer & reschedule
    db.prepare("UPDATE orders SET confirmation_status = 'confirmed', stage = 'Production & Dispatch', production_status = 'in_progress' WHERE id = ?").run(orderId);
    db.prepare("UPDATE orders SET dispatch_status = 'dispatched', dispatch_date = ? WHERE id = ?").run(Date.now(), orderId);

    const assignEnggRes = await request('POST', `/api/orders/${orderId}/installation/assign`, { engineer_id: serviceEnggA.id }, admin);
    test('4.4 Assign installation engineer', assignEnggRes.status === 200, 200, assignEnggRes.status);

    const svcNotifs = await request('GET', '/api/notifications', null, serviceEnggA);
    const installAssignNotif = svcNotifs.body.find((n) => n.type === 'order_event' && n.title.includes('installation engineer assigned'));
    test('4.5 Installation engineer received assignment notification', !!installAssignNotif, true, !!installAssignNotif);

    // Schedule installation 2 days from now -> installation_due sweep (3d rung)
    const installDate = Date.now() + 2 * DAY_MS;
    const scheduleRes = await request('POST', `/api/orders/${orderId}/installation`, {
      installation_date: new Date(installDate).toISOString().slice(0, 10),
    }, admin);
    test('4.6 Schedule installation date', scheduleRes.status === 200, 200, scheduleRes.status);

    notifsModule.runReminderSweep();
    const svcDueNotifs = await request('GET', '/api/notifications', null, serviceEnggA);
    const installDueNotif = svcDueNotifs.body.find((n) => n.type === 'installation_due' && n.day_offset === 3);
    test('4.7 installation_due reminder generated for approaching installation', !!installDueNotif, true, !!installDueNotif);

    // --------------------------------------------------------------------------
    // SUITE 5: PAYMENTS & OVERDUE PAYMENT ESCALATION
    // --------------------------------------------------------------------------
    console.log('\n--- SUITE 5: PAYMENTS & ACCOUNTS ---');

    // Record partial payment
    const paymentRes = await request('POST', `/api/accounts/orders/${orderId}/payments`, {
      amount: 100000,
      type: 'advance',
      payment_method: 'bank_transfer',
      reference_number: 'TXN123456',
    }, accountsUser);
    test('5.1 Record payment on order', paymentRes.status === 201, 201, paymentRes.status);

    const repPaymentNotifs = await request('GET', '/api/notifications', null, salesRepA);
    const payRecordedNotif = repPaymentNotifs.body.find((n) => n.type === 'payment_recorded');
    test('5.2 Sales rep notified of recorded payment', !!payRecordedNotif, true, !!payRecordedNotif);

    // 5.3 Overdue payment escalation (30 days overdue)
    db.prepare("UPDATE orders SET order_date = ? WHERE id = ?").run(Date.now() - 35 * DAY_MS, orderId);
    notifsModule.runReminderSweep();

    const accountsNotifs = await request('GET', '/api/notifications', null, accountsUser);
    const payEscNotif = accountsNotifs.body.find((n) => n.type === 'payment_escalation' && n.day_offset === 30);
    test('5.3 Overdue payment escalation dispatched to Accounts Officer', !!payEscNotif, true, !!payEscNotif);

    // --------------------------------------------------------------------------
    // SUITE 6: SERVICE COMPLAINTS & SLA EXHAUSTION
    // --------------------------------------------------------------------------
    console.log('\n--- SUITE 6: SERVICE COMPLAINTS ---');

    // 20 Dec 2026 (owner decision): the Service Manager assigns engineers by default. This suite keeps testing the matching
    // engine through the Super Admin option "assign automatically" (auto_assign_engineer), which is off in a new CRM.
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('service_ops_rules', ?, ?)").run(JSON.stringify({ auto_assign_engineer: true }), Date.now());
    // Create service complaint
    const complaintRes = await request('POST', '/api/service-complaints', {
      name: 'Pouch Sealing Breakdown',
      phone: '9876543210',
      state: 'Karnataka',
      product: 'Packaging Machine',
      complaint: 'Machine heating element failing intermittently',
      priority: 'high',
    }, admin);
    const complaintId = complaintRes.body.id;
    test('6.1 Create Service Complaint', complaintRes.status === 201, 201, complaintRes.status);

    const assignedEnggId = complaintRes.body.owner_id;
    const assignedEngg = assignedEnggId === serviceEnggA.id ? serviceEnggA : serviceEnggB;
    const otherEngg = assignedEnggId === serviceEnggA.id ? serviceEnggB : serviceEnggA;

    const svcNotifsComp = await request('GET', '/api/notifications', null, assignedEngg);
    const compAssigned = svcNotifsComp.body.find((n) => n.type === 'service_complaint_assigned');
    test('6.2 Engineer notified of complaint assignment', !!compAssigned, true, !!compAssigned);

    // Schedule visit on complaint -> check service_complaint_due
    const visitDate = new Date(Date.now() + 1 * DAY_MS).toISOString().slice(0, 10);
    const schedVisitRes = await request('POST', `/api/service-complaints/${complaintId}/visit/schedule`, {
      visit_scheduled_date: visitDate,
    }, assignedEngg);
    test('6.3 Schedule complaint visit', schedVisitRes.status === 200, 200, schedVisitRes.status);

    notifsModule.runReminderSweep();
    const svcCompDueNotifs = await request('GET', '/api/notifications', null, assignedEngg);
    const compVisitDue = svcCompDueNotifs.body.find((n) => n.type === 'service_complaint_due');
    test('6.4 service_complaint_due reminder generated', !!compVisitDue, true, !!compVisitDue);

    // SLA breach on complaint -> deactivate other service engineer to test exhaustion
    db.prepare("UPDATE users SET is_active = 0 WHERE id = ?").run(otherEngg.id);
    db.prepare("UPDATE service_complaints SET sla_due_at = ?, status = 'assigned' WHERE id = ?")
      .run(Date.now() - 3600000, complaintId);

    const svcComplaintsModule = require('../routes/service-complaints');
    svcComplaintsModule.runServiceComplaintSlaSweep();

    const supportNotifs = await request('GET', '/api/notifications', null, supportUser);
    // Owner decision 20 Dec 2026: no hunt for another engineer, so there is no "nobody left" notice any more. A late visit
    // booking reminds the engineer at once and tells the State Head after the escalation hours; the engineer stays.
    const lateEngg = (await request('GET', '/api/notifications', null, assignedEngg)).body.find((n) => String(n.title).endsWith(`overdue: ${complaintId}`));
    db.prepare('UPDATE service_complaints SET sla_due_at = ? WHERE id = ?').run(Date.now() - 30 * 3600000, complaintId);
    svcComplaintsModule.runServiceComplaintSlaSweep();
    const headTold = (await request('GET', '/api/notifications', null, stateHeadKA)).body.find((n) => String(n.title).startsWith('Still not done') && String(n.title).endsWith(complaintId));
    const keptOwner = db.prepare('SELECT owner_id FROM service_complaints WHERE id = ?').get(complaintId).owner_id;
    test('6.5 Late complaint: engineer reminded, State Head told, engineer not changed', !!lateEngg && !!headTold && keptOwner === assignedEngg.id, true, `${!!lateEngg}/${!!headTold}/${keptOwner === assignedEngg.id} (support has ${supportNotifs.body.length} notices)`);

    // Reactivate other engineer
    db.prepare("UPDATE users SET is_active = 1 WHERE id = ?").run(otherEngg.id);

    // --------------------------------------------------------------------------
    // SUITE 7: AMC LIFECYCLE & OVERDUE SERVICE VISITS
    // --------------------------------------------------------------------------
    console.log('\n--- SUITE 7: AMC & SERVICE VISITS ---');

    // Create AMC contract
    const amcStart = new Date(Date.now() - 350 * DAY_MS).toISOString().slice(0, 10);
    const amcRes = await request('POST', '/api/amc', {
      accepted_how: 'signed_copy', accepted_ref: 'TEST-SIGNED-1', // D8, 21 Dec 2026
      order_id: orderId,
      start_date: amcStart,
      duration_months: 12,
      visits_per_year: 4,
    }, admin);
    const amcId = amcRes.body.id;
    test('7.1 Create AMC contract', amcRes.status === 201, 201, amcRes.status);

    // AMC renewal reminder ladder (15-day rung)
    // Set expiry_date to 10 days from now (within 15-day rung)
    db.prepare("UPDATE amc SET expiry_date = ? WHERE id = ?").run(Date.now() + 10 * DAY_MS, amcId);
    notifsModule.runReminderSweep();
    const repAmcNotifs = await request('GET', '/api/notifications', null, salesRepA);
    const amcRenewalNotif = repAmcNotifs.body.find((n) => n.type === 'amc_renewal' && n.day_offset === 30); // 19 Dec 2026 AMC option B: the Sales Engineer only at 30 days
    test('7.2 amc_renewal 30d reminder generated (Sales Engineer told once, 30 days before)', !!amcRenewalNotif, true, !!amcRenewalNotif);

    // Overdue service visit sweep: create visit with past scheduled_date
    const visitId = 'SV-9999';
    db.prepare(`INSERT INTO service_visits
      (id, lead_id, amc_id, item, scheduled_date, status, owner_id, history)
      VALUES (?,?,?,?,?,'upcoming',?,?)`).run(visitId, leadId, amcId, 'Q3 Quarterly Service', '2026-08-01', serviceEnggA.id, '[]');

    const amcModule = require('../routes/amc');
    amcModule.runVisitOverdueSweep();

    const reassignedVisit = db.prepare('SELECT * FROM service_visits WHERE id = ?').get(visitId);
    // 21 Dec 2026 (owner decision C): no automatic reassignment; the engineer is kept and the overdue visit escalates.
    test('7.3 Overdue service visit keeps its engineer (no automatic reassignment)', reassignedVisit.owner_id === serviceEnggA.id, serviceEnggA.id, reassignedVisit.owner_id);

    const shVisitNotifs = await request('GET', '/api/notifications', null, stateHeadKA);
    const visitOverdueEscNotif = shVisitNotifs.body.find((n) => n.type === 'service_visit_overdue_escalation');
    test('7.4 service_visit_overdue_escalation dispatched to State Head', !!visitOverdueEscNotif, true, !!visitOverdueEscNotif);

    // --------------------------------------------------------------------------
    // SUITE 8: DEALERS & MARKETING LIFECYCLE
    // --------------------------------------------------------------------------
    console.log('\n--- SUITE 8: DEALERS & MARKETING ---');

    // Create Dealer
    const dealerRes = await request('POST', '/api/dealers', {
      name: 'Bangalore Machinery Traders',
      type: 'dealer',
      phone: '9845012345',
      state: 'Karnataka',
      commission_rate: 8.5,
      assigned_sales_rep_id: salesRepA.id,
    }, admin);
    const dealerId = dealerRes.body.id;
    test('8.1 Create Dealer in pending_approval status', dealerRes.status === 201, 201, dealerRes.status);

    // Approve Dealer
    const approveDealer = await request('POST', `/api/dealers/${dealerId}/approve`, {}, stateHeadKA);
    test('8.2 Approve Dealer', approveDealer.status === 200, 200, approveDealer.status);

    // Suspend Dealer
    const suspendDealer = await request('POST', `/api/dealers/${dealerId}/suspend`, { reason: 'Annual review pending' }, stateHeadKA);
    test('8.3 Suspend Dealer', suspendDealer.status === 200, 200, suspendDealer.status);

    // Activate Dealer -> should notify sales rep
    const activateDealer = await request('POST', `/api/dealers/${dealerId}/activate`, {}, stateHeadKA);
    test('8.4 Reactivate Dealer', activateDealer.status === 200, 200, activateDealer.status);

    const repDealerNotifs = await request('GET', '/api/notifications', null, salesRepA);
    const dealerActivatedNotif = repDealerNotifs.body.find((n) => n.type === 'dealer_activated');
    test('8.5 dealer_activated notification sent to assigned rep', !!dealerActivatedNotif, true, !!dealerActivatedNotif);

    // Assign new rep to dealer
    const assignRepRes = await request('POST', `/api/dealers/${dealerId}/assign-rep`, { sales_rep_id: salesRepB.id }, stateHeadKA);
    test('8.6 Assign sales rep to dealer', assignRepRes.status === 200, 200, assignRepRes.status);

    const repBDealerNotifs = await request('GET', '/api/notifications', null, salesRepB);
    const dealerRepAssignedNotif = repBDealerNotifs.body.find((n) => n.type === 'dealer_rep_assigned');
    test('8.7 dealer_rep_assigned notification sent to newly assigned rep', !!dealerRepAssignedNotif, true, !!dealerRepAssignedNotif);

    // Marketing Campaign creation -> request approval
    const campaignRes = await request('POST', '/api/marketing', {
      title: 'PackTech Expo 2026',
      channel: 'Trade Show',
      campaign_type: 'lead_generation',
      state: 'Karnataka',
      budget: 150000,
      expected_leads: 50,
    }, admin);
    const campaignId = campaignRes.body.id;
    test('8.8 Create Marketing Campaign', campaignRes.status === 201, 201, campaignRes.status);

    const shMktNotifs = await request('GET', '/api/notifications', null, stateHeadKA);
    const mktReqNotif = shMktNotifs.body.find((n) => n.type === 'marketing_campaign_requested');
    test('8.9 State Head notified of marketing campaign approval request', !!mktReqNotif, true, !!mktReqNotif);

    // --------------------------------------------------------------------------
    // SUITE 9: DEDUPLICATION, ROLE SCOPING & RESPONSE ACTIONS
    // --------------------------------------------------------------------------
    console.log('\n--- SUITE 9: DEDUPLICATION, ROLE SCOPING & RESPONSE ACTIONS ---');

    // 9.1 Sweep Idempotency: run sweep, capture count, run sweep again -> count must not grow
    notifsModule.runReminderSweep();
    const beforeCount = db.prepare('SELECT COUNT(*) as c FROM notifications').get().c;
    notifsModule.runReminderSweep();
    const afterCount = db.prepare('SELECT COUNT(*) as c FROM notifications').get().c;
    test('9.1 Reminder sweep idempotency (zero duplicates)', beforeCount === afterCount, beforeCount, afterCount);

    // 9.2 Role Scoping: salesRepA can ONLY view their own + broadcast notifications
    const repANotifsList = await request('GET', '/api/notifications', null, salesRepA);
    const hasAlienNotif = repANotifsList.body.some((n) => n.user_id !== null && n.user_id !== salesRepA.id);
    test('9.2 Sales rep sees only own notifications (no data leak)', !hasAlienNotif, true, !hasAlienNotif);

    // 9.3 Super admin sees company-wide notifications
    const adminNotifsList = await request('GET', '/api/notifications', null, admin);
    test('9.3 Super admin sees full company-wide notifications', adminNotifsList.body.length > repANotifsList.body.length, true, adminNotifsList.body.length > repANotifsList.body.length);

    // 9.4 Response Tracking: Mark read, open, reply, accept
    const targetNotif = repANotifsList.body[0];
    const markReadRes = await request('PATCH', `/api/notifications/${targetNotif.id}/read`, {}, salesRepA);
    test('9.4 PATCH /:id/read advances status', markReadRes.status === 200 && markReadRes.body.status === 'read', true, markReadRes.body.status);

    const markReplyRes = await request('PATCH', `/api/notifications/${targetNotif.id}/reply`, {}, salesRepA);
    test('9.5 PATCH /:id/reply advances status to replied', markReplyRes.status === 200 && markReplyRes.body.status === 'replied', true, markReplyRes.body.status);

    // 9.5 Unauthorized status tampering: salesRepB cannot update salesRepA's notification
    const unauthorizedPatch = await request('PATCH', `/api/notifications/${targetNotif.id}/read`, {}, salesRepB);
    test('9.6 Unauthorized user blocked from updating foreign notification (403)', unauthorizedPatch.status === 403, 403, unauthorizedPatch.status);

  } catch (err) {
    console.error('Test execution error:', err);
    test('Execution fatal error', false, 'no exception', err.message);
  } finally {
    await stopServer();
  }

  // Summary & Report Generation
  const total = results.length;
  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;

  console.log('\n================================================================');
  console.log(`VERIFICATION SUMMARY: ${passed}/${total} PASS (${failed} FAIL)`);
  console.log('================================================================\n');

  let markdown = `# Technopac CRM: Notifications, Reminders & Escalations Verification Report\n\n`;
  markdown += `**Run Timestamp**: ${new Date().toISOString()}\n`;
  markdown += `**Total Tests**: ${total}\n`;
  markdown += `**Passed**: ${passed}\n`;
  markdown += `**Failed**: ${failed}\n\n`;
  markdown += `| # | Test Name | Status | Expected | Actual |\n`;
  markdown += `|---|---|---|---|---|\n`;
  results.forEach((r, idx) => {
    markdown += `| ${idx + 1} | ${r.name} | ${r.passed ? 'PASS' : 'FAIL'} | \`${r.expected}\` | \`${r.actual}\` |\n`;
  });

  fs.mkdirSync(process.env.TEST_ARTIFACT_DIR, { recursive: true }); fs.writeFileSync(reportPath, markdown, 'utf8');
  console.log(`Report written to ${reportPath}`);

  if (failed > 0) {
    process.exit(1);
  }
}

run();
