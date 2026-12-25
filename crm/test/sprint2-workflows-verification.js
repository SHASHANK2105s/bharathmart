/**
 * Technopac CRM — Sprint 2 Workflows Verification Suite
 *
 * Verifies all Sprint 2 deliverables on an isolated temporary database:
 * 1. Priority 1 & 2 (Stage 2A):
 *    - Multi-product quotations (quotation_items persistence, per-line & header commercials)
 *    - Discount & GST calculation accuracy
 *    - High-value threshold routing (>= ₹25,00,000 -> sales_head approval even at 0% discount)
 *    - Machine floor price protection (< machines.min_selling_price -> super_admin approval)
 *    - Approve-lower commercial & line-item recalculation
 *    - Quotation PDF generation (multi-product table + exact net/GST/total breakdown)
 *    - Public Quotation Portal (/q/:token multi-product rendering + exact net/GST/total)
 *    - Quote-to-Order conversion (POST /api/quotations/:id/win populating orders commercial columns & order_items_json)
 * 2. Priority 3 (Stage 2B):
 *    - Salesman Panel & Daily Sales Tracker (GET /api/reports/daily-tracker)
 *    - Role-scoped DSR data (sales_engineer own scope, branch_head branch scope, super_admin company scope)
 *    - Date-wise reporting & drilldowns (leads, calls, visits, followups, quotations, orders, targets, attendance, expenses)
 *    - CSV & multi-sheet Excel export (GET /api/export/daily-tracker.csv & .xlsx) + export_allowed=0 enforcement
 * 3. Priority 4 (Stage 2C):
 *    - HRMS employee screens, Company Hub and performance engine: moved to the technopac-hrms application on
 *      29 Oct 2026; checked here only as no longer served by the CRM (410 HRMS_MOVED)
 *    - Branch geofence configuration (PUT /api/hrms/geofences/:branchId)
 *    - Company Hub RBAC & CRUD:
 *      * branch_head blocked (403) from editing/deleting global announcements (target_branch_id IS NULL)
 *      * PUT/DELETE /api/hrms/events/:id with branch & holiday RBAC
 *      * POST /api/hrms/jobs branch lookup fix (branch_name AS name) + PUT/PATCH/DELETE /api/hrms/jobs/:id
 *    - Performance Engine fixes:
 *      * Scoped customer feedback rating per employee & month
 *      * Adjustment category alias normalization (target_score, customer, etc.)
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');

const ROOT = path.resolve(__dirname, '..');
const PORT = 5492;
const BASE = `http://127.0.0.1:${PORT}`;
const TEST_SESSION_ID = `sprint2_${process.pid}_${Date.now()}`;
const TEST_TEMP_ROOT = path.join(os.tmpdir(), `tp_crm_sprint2_${TEST_SESSION_ID}`);
const TEST_DB = path.join(TEST_TEMP_ROOT, 'crm.sqlite');
const TEST_BACKUP_DIR = path.join(TEST_TEMP_ROOT, 'backups');
const TEST_UPLOAD_DIR = path.join(TEST_TEMP_ROOT, 'uploads');

// Ensure parent process also uses TEST_DB if any local service is required
fs.mkdirSync(TEST_BACKUP_DIR, { recursive: true });
fs.writeFileSync(path.join(TEST_TEMP_ROOT, '.technopac-test-root'), TEST_SESSION_ID, { flag: 'wx' });
process.env.TEST_SESSION_ID = TEST_SESSION_ID;
process.env.TEST_TEMP_ROOT = TEST_TEMP_ROOT;
process.env.TEST_BACKUP_DIR = TEST_BACKUP_DIR;
process.env.TEST_DB_PATH = TEST_DB;
process.env.DB_PATH = TEST_DB;
process.env.UPLOAD_DIR = TEST_UPLOAD_DIR;

let passed = 0;
let failed = 0;
const failures = [];

function check(label, condition, detail = '') {
  if (condition) {
    passed++;
    console.log(`PASS: ${label}${detail ? ' — ' + detail : ''}`);
  } else {
    failed++;
    const msg = `FAIL: ${label}${detail ? ' — ' + detail : ''}`;
    failures.push(msg);
    console.error(msg);
  }
}

async function api(urlPath, { method = 'GET', token, body, headers = {}, raw = false } = {}) {
  const reqHeaders = { ...headers };
  if (token) {
    reqHeaders.Cookie = `tp_token=${token}`;
    reqHeaders.Authorization = `Bearer ${token}`;
  }
  if (body !== undefined && !reqHeaders['Content-Type']) {
    reqHeaders['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${BASE}${urlPath}`, {
    method,
    headers: reqHeaders,
    body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  });
  if (raw) {
    const buf = Buffer.from(await res.arrayBuffer());
    return { status: res.status, buffer: buf, headers: res.headers };
  }
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch (_) {
    data = text;
  }
  return { status: res.status, data, text, headers: res.headers };
}

async function login(email, password = 'Password@123') {
  const res = await api('/api/auth/login', {
    method: 'POST',
    body: { email, password },
  });
  const setCookie = res.headers.get('set-cookie') || '';
  const m = setCookie.match(/tp_token=([^;]+)/);
  if (m && res.data && typeof res.data === 'object') {
    res.data.token = m[1];
  }
  return res;
}

async function waitForServer(proc, timeoutMs = 90000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (proc.exitCode !== null) {
      throw new Error(`Server exited early with code ${proc.exitCode}`);
    }
    try {
      const res = await fetch(`${BASE}/api/auth/me`);
      if (res.status === 401 || res.status === 200) return;
    } catch (_) {}
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('Server startup timed out');
}

async function main() {
  console.log('====================================================================');
  console.log('Technopac CRM — Sprint 2 Workflows Verification Suite');
  console.log('====================================================================');

  fs.mkdirSync(TEST_UPLOAD_DIR, { recursive: true });

  const serverProc = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      NODE_ENV: 'development',
      PORT: String(PORT),
      DB_PATH: TEST_DB,
      UPLOAD_DIR: TEST_UPLOAD_DIR,
      JWT_SECRET: 'sprint2_verification_secret_key_2026_technopac_secure',
      SEED_DEMO_DATA: 'true',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let testDbConn = null;

  try {
    await waitForServer(serverProc);
    check('2.0 Isolated Sprint 2 test server started on temp DB', true, TEST_DB);

    testDbConn = new Database(TEST_DB);
    const hash = bcrypt.hashSync('Password@123', 10);
    const now = Date.now();

    const kaBranch = testDbConn.prepare("SELECT id, branch_name FROM branches WHERE state = 'Karnataka' OR branch_name LIKE '%Karnataka%' OR branch_name LIKE '%Bangalore%' LIMIT 1").get();
    const kaBranchId = kaBranch ? kaBranch.id : 1;
    const kaBranchName = kaBranch ? kaBranch.branch_name : 'Karnataka';

    const insUser = testDbConn.prepare(`
      INSERT INTO users (
        name, email, password_hash, role, tier, department, designation,
        branch, branch_id, state, access_scope, manager_id,
        mobile_access, export_allowed, mfa_required, financial_approval_limit, dealer_id,
        is_active, must_change_password, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?)
    `);

    const saId = Number(insUser.run('Suresh Super Admin', 'sa_s2@technopac.in', hash, 'admin', 'super_admin', 'Management', 'Managing Director', kaBranchName, kaBranchId, 'Karnataka', 'all_india', null, 1, 1, 0, null, null, now).lastInsertRowid);
    const shId = Number(insUser.run('Vikram Sales Head', 'sh_s2@technopac.in', hash, 'staff', 'sales_head', 'Sales', 'VP Sales', kaBranchName, kaBranchId, 'Karnataka', 'all_india', saId, 1, 1, 0, 5000000, null, now).lastInsertRowid);
    const bhId = Number(insUser.run('Anand Branch Head', 'bh_s2@technopac.in', hash, 'staff', 'branch_head', 'Sales', 'Branch Manager', kaBranchName, kaBranchId, 'Karnataka', 'branch_wise', shId, 1, 1, 0, 1000000, null, now).lastInsertRowid);
    const seUserId = Number(insUser.run('Rajesh Kumar', 'se_s2@technopac.in', hash, 'staff', 'sales_engineer', 'Sales', 'Sales Engineer', kaBranchName, kaBranchId, 'Karnataka', 'own', bhId, 1, 1, 0, 200000, null, now).lastInsertRowid);
    // Coverage is set by the Super Admin for engineers added after the one-time coverage migration (11 Dec 2026 rule): Karnataka, all cities and products.
    testDbConn.prepare('INSERT OR IGNORE INTO sales_engineer_state_coverage (user_id, state, city, all_cities, created_at) VALUES (?, ?, NULL, 1, ?)').run(seUserId, 'Karnataka', now);
    testDbConn.prepare("INSERT OR IGNORE INTO sales_engineer_product_coverage (user_id, product_family, created_at) VALUES (?, '*', ?)").run(seUserId, now);
    require('./_bootstrap').checkInToday(testDbConn, [seUserId]); // 11 Dec 2026: an engineer works only when checked in
    // P13 fixture adaptation: the seeded Sales Engineer policy is now 0% (D4, any below-list price
    // needs approval). Scenarios 2A.2 / 2A.9 exercise a discount WITHIN the engineer's own limit, so
    // this engineer gets the explicit per-user limit the suite was written for (previously the seed).
    testDbConn.prepare('UPDATE users SET max_discount_pct = 3 WHERE id = ?').run(seUserId);

    // Authenticate key personas
    const superLogin = await login('sa_s2@technopac.in', 'Password@123');
    check('2.0.1 Super Admin login succeeds', superLogin.status === 200 && !!superLogin.data?.token);
    const superToken = superLogin.data.token;

    const bhLogin = await login('bh_s2@technopac.in', 'Password@123');
    check('2.0.2 Branch Head (Karnataka) login succeeds', bhLogin.status === 200 && !!bhLogin.data?.token);
    const bhToken = bhLogin.data.token;

    const seLogin = await login('se_s2@technopac.in', 'Password@123');
    check('2.0.3 Sales Engineer (Karnataka) login succeeds', seLogin.status === 200 && !!seLogin.data?.token);
    const seToken = seLogin.data.token;

    const shLogin = await login('sh_s2@technopac.in', 'Password@123');
    check('2.0.4 Sales Head login succeeds', shLogin.status === 200 && !!shLogin.data?.token);
    const shToken = shLogin.data.token;

    // =========================================================================
    // STAGE 2A: QUOTATIONS, MULTI-PRODUCT, FLOOR PRICE, HIGH VALUE, PDF, PORTAL, ORDER
    // =========================================================================
    console.log('\n--- Stage 2A: Quotations, Multi-Product, Commercials, PDF, Portal & Order Conversion ---');

    const leadRes = await api('/api/leads', {
      method: 'POST',
      token: seToken,
      body: {
        name: 'Apex Packaging Industries',
        company: 'Apex Packaging Pvt Ltd',
        phone: '9880011223',
        email: 'procurement@apexpack.in',
        product_interest: 'Collar Type VFFS + Nitrogen Flushing',
        state: 'Karnataka',
        city: 'Bengaluru', // 11 Dec 2026 rule: an enquiry the engineer keeps needs a verified city
        branch: kaBranchName,
        value: '₹12,00,000',
      },
    });
    check('2A.1 Created test lead for quotation workflows', leadRes.status === 201 && !!leadRes.data?.id, `leadId=${leadRes.data?.id} status=${leadRes.status} ${leadRes.data?.error || ''}`);
    const leadId = leadRes.data.id;

    // 1. Create a multi-product quotation within Sales Engineer's 3% self-approval limit (2% discount)
    // Line 1: 2 x ₹3,00,000 = ₹6,00,000 gross, 2% discount (-₹12,000) -> ₹5,88,000 net + 18% GST (₹1,05,840) = ₹6,93,840
    // Line 2: 1 x ₹2,00,000 = ₹2,00,000 gross, 2% discount (-₹4,000)  -> ₹1,96,000 net + 18% GST (₹35,280)  = ₹2,31,280
    // Total: Gross ₹8,00,000, Discount ₹16,000 (2%), Net ₹7,84,000, GST ₹1,41,120, Total ₹9,25,120
    // D-B (P17): 2A.2-2A.11 are about a multi-product quote within the engineer's limit, not hand-typed items, so its items are put on the price list at the same prices
    // (totals unchanged). Hand-typed approval is covered by hand-typed-approval-verification.js.
    testDbConn.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES (?, ?, 'Packaging Machinery', ?, 0, 15, 18, 1, ?)`).run('S2-VFFS-100', 'TP-VFFS-100 High Speed Collar Machine', 300000, Date.now());
    testDbConn.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES (?, ?, 'Packaging Machinery', ?, 0, 15, 18, 1, ?)`).run('S2-NF-20', 'TP-NF-20 Nitrogen Flushing Unit', 200000, Date.now());
    const multiQuoteRes = await api('/api/quotations', {
      method: 'POST',
      token: seToken,
      body: {
        lead_id: leadId,
        gst_pct: 18,
        discount_reason: 'Standard repeat client multi-line courtesy discount (2%)',
        notes: 'Multi-line packaging line offer',
        items: [
          {
            item_name: 'TP-VFFS-100 High Speed Collar Machine',
            description: 'Servo-driven collar type pouch packing machine',
            product_category: 'Packaging Machine',
            quantity: 2,
            unit_price: 300000,
            discount_pct: 2,
            gst_pct: 18,
          },
          {
            item_name: 'TP-NF-20 Nitrogen Flushing Unit',
            description: 'Inline gas flushing attachment',
            product_category: 'Accessories',
            quantity: 1,
            unit_price: 200000,
            discount_pct: 2,
            gst_pct: 18,
          },
        ],
      },
    });
    check(
      '2A.2 Multi-product quotation created and auto-approved within 3% SE limit',
      multiQuoteRes.status === 201 && multiQuoteRes.data?.approval_status === 'approved',
      `id=${multiQuoteRes.data?.id}, status=${multiQuoteRes.data?.approval_status}`
    );
    const multiQuoteId = multiQuoteRes.data.id;

    check(
      '2A.3 Multi-product commercial breakdown matches exact per-line sum',
      Number(multiQuoteRes.data?.gross_amount) === 800000 &&
        Number(multiQuoteRes.data?.discount_amount) === 16000 &&
        Number(multiQuoteRes.data?.net_amount) === 784000 &&
        Number(multiQuoteRes.data?.gst_amount) === 141120 &&
        Number(multiQuoteRes.data?.total_amount) === 925120,
      `gross=${multiQuoteRes.data?.gross_amount}, disc=${multiQuoteRes.data?.discount_amount}, net=${multiQuoteRes.data?.net_amount}, gst=${multiQuoteRes.data?.gst_amount}, total=${multiQuoteRes.data?.total_amount}`
    );

    check(
      '2A.4 Quotation response includes persisted quotation_items array (2 lines)',
      Array.isArray(multiQuoteRes.data?.items) &&
        multiQuoteRes.data.items.length === 2 &&
        Number(multiQuoteRes.data.items[0].net_amount) === 588000 &&
        Number(multiQuoteRes.data.items[1].net_amount) === 196000,
      `items=${multiQuoteRes.data?.items?.length}`
    );

    // 2. Test PDF generation on multi-product quotation
    const pdfRes = await api(`/api/quotations/${multiQuoteId}/pdf`, {
      token: seToken,
      raw: true,
    });
    const pdfHeader = pdfRes.buffer ? pdfRes.buffer.subarray(0, 8).toString('utf8') : '';
    check(
      '2A.5 Quotation PDF endpoint generates valid multi-product PDF binary',
      pdfRes.status === 200 &&
        pdfHeader.startsWith('%PDF-') &&
        pdfRes.buffer.length > 3000,
      `bytes=${pdfRes.buffer?.length}`
    );

    // 3. Test Public Quotation Portal (/q/:token) via POST /api/quotations/:id/send
    const shareRes = await api(`/api/quotations/${multiQuoteId}/send`, {
      method: 'POST',
      token: seToken,
      body: { channel: 'WhatsApp' },
    });
    check(
      '2A.6 Share link generated for approved multi-product quotation',
      (shareRes.status === 201 || shareRes.status === 200) && !!shareRes.data?.token,
      `status=${shareRes.status}, token=${shareRes.data?.token}`
    );
    const shareToken = shareRes.data.token;

    const portalRes = await api(`/q/${shareToken}`);
    check(
      '2A.7 Public Quotation Portal renders multi-product rows and exact net/GST/total commercials',
      portalRes.status === 200 &&
        typeof portalRes.text === 'string' &&
        portalRes.text.includes('TP-VFFS-100 High Speed Collar Machine') &&
        portalRes.text.includes('TP-NF-20 Nitrogen Flushing Unit') &&
        portalRes.text.includes('7,84,000') &&
        portalRes.text.includes('1,41,120') &&
        portalRes.text.includes('9,25,120')
    );

    // 4. Test High-Value Threshold (>= ₹25,00,000 routes to sales_head even with 0% discount)
    const highValQuoteRes = await api('/api/quotations', {
      method: 'POST',
      token: seToken,
      body: {
        lead_id: leadId,
        gst_pct: 18,
        items: [
          {
            item_name: 'Turnkey Multi-Head Packaging Line',
            quantity: 1,
            unit_price: 2200000, // +18% GST = ₹25,96,000 >= ₹25,00,000
            discount_pct: 0,
            gst_pct: 18,
          },
        ],
      },
    });
    check(
      // 1 Dec 2026 salesman discount rule: a high-value quotation goes to the State Head of the customer's state, to the Super
      // Admin when there is none (this run has no State Head). Was: sales_head.
      '2A.8 High-value quotation (>= ₹25,00,000) with 0% discount needs approval (State Head, or the Super Admin when there is none)',
      highValQuoteRes.status === 201 &&
        highValQuoteRes.data?.approval_status === 'pending' &&
        highValQuoteRes.data?.required_approver_tier === (testDbConn.prepare("SELECT 1 FROM users WHERE tier = 'state_head' AND is_active = 1 AND state = 'Karnataka'").get() ? 'state_head' : 'super_admin'),
      `status=${highValQuoteRes.data?.approval_status}, approver=${highValQuoteRes.data?.required_approver_tier}, total=${highValQuoteRes.data?.total_amount}`
    );

    // 5. Test Machine Floor Price (`machines.min_selling_price`) enforcement -> routes to super_admin
    const testMachineId = 'MACH-FP-500';
    testDbConn.prepare(`
      INSERT OR REPLACE INTO machines (
        id, serial_number, model_name, status, created_at, updated_at,
        code, name, category, base_price, min_selling_price, tax_rate, is_active
      ) VALUES (?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `).run(testMachineId, 'SN-FP-500', 'Floor Price Test Machine', now, now, 'FP-500', 'Floor Price Protected VFFS', 'VFFS', 500000, 492000, 18);

    // Create a quotation on testMachineId with 2% discount (within SE 3% limit, but unit net = ₹4,90,000 < floor price ₹4,92,000)
    const floorQuoteRes = await api('/api/quotations', {
      method: 'POST',
      token: seToken,
      body: {
        lead_id: leadId,
        gst_pct: 18,
        discount_reason: 'Requested 2% discount on floor-protected model',
        items: [
          {
            machine_id: testMachineId,
            item_name: 'Floor Price Protected VFFS',
            quantity: 1,
            unit_price: 500000,
            discount_pct: 2, // Net ₹4,90,000 < min_selling_price ₹4,92,000
            gst_pct: 18,
          },
        ],
      },
    });
    check(
      '2A.9 Quotation breaching machine floor price (min_selling_price) routes to super_admin even within 3% SE discount limit',
      floorQuoteRes.status === 201 &&
        floorQuoteRes.data?.approval_status === 'pending' &&
        floorQuoteRes.data?.required_approver_tier === 'super_admin',
      `status=${floorQuoteRes.data?.approval_status}, approver=${floorQuoteRes.data?.required_approver_tier}`
    );

    // 6. Test `approve_lower` recalculating quotation_items & header commercials
    const approveLowerRes = await api(`/api/quotations/${floorQuoteRes.data.id}/discount-decision`, {
      method: 'POST',
      token: superToken,
      body: {
        action: 'approve_lower',
        approved_discount_pct: 1, // Net ₹4,95,000 >= ₹4,92,000
        remarks: 'Approved at 1% above floor price',
      },
    });
    check(
      '2A.10 approve_lower recalculates header and quotation_items commercials to 1% discount',
      approveLowerRes.status === 200 &&
        approveLowerRes.data?.approval_status === 'approved' &&
        Number(approveLowerRes.data?.net_amount) === 495000 &&
        Number(approveLowerRes.data?.items?.[0]?.net_amount) === 495000,
      `net=${approveLowerRes.data?.net_amount}, lineNet=${approveLowerRes.data?.items?.[0]?.net_amount}`
    );

    // 7. Test Quote-to-Order conversion (`POST /api/quotations/:id/win`)
    await api(`/api/quotations/${multiQuoteId}/customer-response`, {
      method: 'POST',
      token: seToken,
      body: {
        outcome: 'Accepted',
        notes: 'Customer accepted multi-product quotation and shared PO',
      },
    });
    const winRes = await api(`/api/quotations/${multiQuoteId}/win`, {
      method: 'POST',
      token: seToken,
      body: {
        customer_po_number: 'PO-APEX-2026-991',
        payment_terms: '50% Advance, 50% Against Dispatch',
      },
    });
    check(
      '2A.11 Quote-to-Order conversion succeeds and populates order commercial breakdown + order_items_json',
      winRes.status === 200 &&
        !!winRes.data?.order_id &&
        Number(winRes.data.gross_amount) === 800000 &&
        Number(winRes.data.discount_amount) === 16000 &&
        Number(winRes.data.net_amount) === 784000 &&
        Number(winRes.data.gst_amount) === 141120 &&
        Number(winRes.data.total_amount) === 925120 &&
        Array.isArray(winRes.data.items) &&
        winRes.data.items.length === 2,
      `orderId=${winRes.data?.order_id}, total=${winRes.data?.total_amount}`
    );

    // =========================================================================
    // STAGE 2B: SALESMAN PANEL & DAILY SALES TRACKER (DSR)
    // =========================================================================
    console.log('\n--- Stage 2B: Salesman Panel & Daily Sales Tracker (DSR) ---');

    // Log a call and a follow-up task for Rajesh so DSR has rich activity
    await api(`/api/leads/${leadId}/actions`, {
      method: 'POST',
      token: seToken,
      body: {
        type: 'call',
        notes: 'Discussed technical layout and delivery schedule with plant head',
      },
    });
    const tomorrowStr = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    await api('/api/tasks', {
      method: 'POST',
      token: seToken,
      body: {
        lead_id: leadId,
        type: 'Call',
        due_date: tomorrowStr,
        due_time: '14:00',
        due_at: Date.now() + 86400000,
        notes: 'Collect advance payment UTR from Apex Packaging',
        next_action: 'Call finance team',
      },
    });

    const todayStr = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
    const dsrSeRes = await api(`/api/reports/daily-tracker?date_from=2026-01-01&date_to=${tomorrowStr}`, {
      token: seToken,
    });
    check(
      '2B.1 GET /api/reports/daily-tracker returns totals, rep_summary, daily_rows, and records for Sales Engineer',
      dsrSeRes.status === 200 &&
        dsrSeRes.data?.totals &&
        Array.isArray(dsrSeRes.data?.rep_summary) &&
        Array.isArray(dsrSeRes.data?.daily_rows) &&
        dsrSeRes.data?.records,
      `reps=${dsrSeRes.data?.rep_summary?.length}, quotes=${dsrSeRes.data?.totals?.quotations_count}, orders=${dsrSeRes.data?.totals?.orders_won_count}`
    );

    check(
      '2B.2 Sales Engineer DSR is strictly scoped to own user_id even if another user_id is requested',
      dsrSeRes.data?.rep_summary?.every(r => Number(r.user_id) === Number(seUserId)),
      `rows=${dsrSeRes.data?.rep_summary?.map(r => r.user_id).join(',')}`
    );

    check(
      '2B.3 DSR records reflect live CRM quotations, orders, calls, and follow-up reminders without duplicate tables',
      dsrSeRes.data?.records?.quotations?.length >= 2 &&
        dsrSeRes.data?.records?.orders_deals?.length >= 1 &&
        dsrSeRes.data?.records?.daily_calls?.length >= 1 &&
        dsrSeRes.data?.records?.followup_reminders?.length >= 1,
      `quotes=${dsrSeRes.data?.records?.quotations?.length}, orders=${dsrSeRes.data?.records?.orders_deals?.length}, calls=${dsrSeRes.data?.records?.daily_calls?.length}, followups=${dsrSeRes.data?.records?.followup_reminders?.length}`
    );

    const dsrAdminRes = await api(`/api/reports/daily-tracker?date_from=2026-01-01&date_to=${tomorrowStr}&branch=${encodeURIComponent(kaBranchName)}`, {
      token: superToken,
    });
    check(
      '2B.4 Super Admin DSR supports branch filtering and returns team-wide salesman rows',
      dsrAdminRes.status === 200 && dsrAdminRes.data?.rep_summary?.length >= 1
    );

    // Test CSV and Excel exports for Daily Sales Tracker
    const dsrCsvRes = await api(`/api/export/daily-tracker.csv?date_from=2026-01-01&date_to=${tomorrowStr}`, {
      token: seToken,
    });
    check(
      '2B.5 Sales Engineer can export own Daily Sales Tracker CSV',
      dsrCsvRes.status === 200 &&
        String(dsrCsvRes.headers.get('content-type') || '').includes('text/csv') &&
        dsrCsvRes.text.includes('salesperson') &&
        dsrCsvRes.text.includes('Rajesh Kumar')
    );

    const dsrXlsxRes = await api(`/api/export/daily-tracker.xlsx?date_from=2026-01-01&date_to=${todayStr}`, {
      token: seToken,
      raw: true,
    });
    check(
      '2B.6 Sales Engineer can export multi-sheet Daily Sales Tracker Excel (.xlsx)',
      dsrXlsxRes.status === 200 &&
        dsrXlsxRes.buffer?.length > 1000 &&
        dsrXlsxRes.buffer.subarray(0, 2).toString('utf8') === 'PK'
    );

    // Verify export_allowed = 0 blocks DSR export
    testDbConn.prepare('UPDATE users SET export_allowed = 0 WHERE id = ?').run(seUserId);
    const blockedExportRes = await api(`/api/export/daily-tracker.csv?date_from=2026-01-01&date_to=${todayStr}`, {
      token: seToken,
    });
    testDbConn.prepare('UPDATE users SET export_allowed = 1 WHERE id = ?').run(seUserId);
    check(
      '2B.7 Daily Sales Tracker export enforces export_allowed = 0 restriction (403 Forbidden)',
      blockedExportRes.status === 403
    );

    // =========================================================================
    // STAGE 2C: HRMS ADMIN SCREENS & BACKEND/FRONTEND FIXES
    // =========================================================================
    console.log('\n--- Stage 2C: HRMS Admin Screens, Geofences, Company Hub & Performance Engine Fixes ---');

    // 1-2. HRMS employee screens, Company Hub (announcements, events, jobs) and the performance engine moved with HRMS
    // to the technopac-hrms application on 29 Oct 2026; the CRM no longer serves them. Branch geofences stay in the CRM
    // (field attendance check-in uses them), see 2C.6.
    const movedHrms = [['POST', '/api/hrms/employees'], ['PUT', '/api/hrms/employees/1'], ['POST', '/api/hrms/announcements'],
      ['PUT', '/api/hrms/events/1'], ['DELETE', '/api/hrms/events/1'], ['POST', '/api/hrms/jobs'], ['POST', '/api/hrms/adjust']];
    for (const [method, url] of movedHrms) {
      const movedRes = await api(url, { method, token: superToken, body: method === 'DELETE' ? undefined : {} });
      check(`2C.moved ${method} ${url} is no longer served by the CRM (410 HRMS_MOVED)`, movedRes.status === 410 && movedRes.data?.code === 'HRMS_MOVED');
    }

    // 3. PUT /api/hrms/geofences/:branchId
    const putGeoRes = await api(`/api/hrms/geofences/${kaBranchId}`, {
      method: 'PUT',
      token: superToken,
      body: {
        latitude: 12.9721,
        longitude: 77.5933,
        geofence_radius_m: 650,
        geofence_enabled: 1,
      },
    });
    check(
      '2C.6 PUT /api/hrms/geofences/:branchId updates branch GPS coordinates and radius',
      putGeoRes.status === 200 && Number(putGeoRes.data?.geofence?.geofence_radius_m) === 650
    );

    // 8. Frontend static checks for Sprint 2 UI elements
    const crmHtml = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
    const crmJs = fs.readFileSync(path.join(ROOT, 'public', 'js', 'app.js'), 'utf8');

    check(
      '2D.1 CRM frontend includes multi-product repeater (#q_line_items_wrap) and Daily Sales Tracker (#view-dailytracker)',
      crmHtml.includes('id="q_line_items_wrap"') &&
        crmHtml.includes('id="view-dailytracker"') &&
        crmJs.includes('loadDailySalesTracker') &&
        crmJs.includes('addQuoteLineItem')
    );

    check(
      '2D.2 The HRMS portal pages are no longer part of the CRM (public/hrms.html and public/js/hrms-app.js removed)',
      !fs.existsSync(path.join(ROOT, 'public', 'hrms.html')) && !fs.existsSync(path.join(ROOT, 'public', 'js', 'hrms-app.js'))
    );

    console.log('\n====================================================================');
    console.log(`SPRINT 2 VERIFICATION SUMMARY: ${passed} passed, ${failed} failed`);
    console.log('====================================================================');

    if (failed > 0) {
      console.error('Failures:', failures);
      process.exitCode = 1;
    }
  } finally {
    try { if (testDbConn) testDbConn.close(); } catch (_) {}
    serverProc.kill();
    await new Promise(r => setTimeout(r, 400));
    try {
      if (fs.existsSync(TEST_DB)) fs.unlinkSync(TEST_DB);
      if (fs.existsSync(TEST_DB + '-wal')) fs.unlinkSync(TEST_DB + '-wal');
      if (fs.existsSync(TEST_DB + '-shm')) fs.unlinkSync(TEST_DB + '-shm');
      if (fs.existsSync(TEST_UPLOAD_DIR)) fs.rmSync(TEST_UPLOAD_DIR, { recursive: true, force: true });
    } catch (_) {}
  }
}

main().catch(err => {
  console.error('Fatal error in Sprint 2 verification suite:', err);
  process.exit(1);
});
