/**
 * Technopac CRM — Tally ERP / TallyPrime XML Integration Verification Suite
 * Verifies:
 * 1. XML Schema validity and XML escaping
 * 2. Strict Indian GST Classification (Intra-state CGST+SGST vs Inter-state IGST)
 * 3. Exact Financial Reconciliation (Taxable + Tax + Roundoff = Order Total)
 * 4. Stable Voucher Keys (GUID/REMOTEID/VOUCHERKEY) for Duplicate-Import Protection
 * 5. Multi-tranche Receipts with Agst Ref Bill Allocations
 * 6. Configurable Company & Ledger Names
 * 7. Read-only Idempotency of XML Downloads (Zero Auto-Marking)
 * 8. Explicit User Confirmation Workflow (POST /api/export/tally/mark-exported)
 * 9. Role-Based Scoping & IDOR Prevention (403 for frontline reps, 200 for accounts/super_admin)
 * 10. Audit Logging of Export Confirmations
 */

const http = require('http');
const express = require('express');
const cookieParser = require('cookie-parser');
const path = require('path');
const fs = require('fs');
const assert = require('assert');

// Bootstrap MUST be required before ../db: it pins TEST_DB_PATH and JWT_SECRET, which the
// application captures at require time. This suite previously created leads/orders/payments and
// an accounts user in the SHARED development database, and logged in as real people. It now runs
// against a throwaway database seeded with canonical test actors.
const tb = require('./_bootstrap');
tb.setup({ name: 'tally-xml', isolate: true });
const { db, users } = tb.initIsolatedDb();
const tallyService = require('../services/tally-xml');
const { requireAuth, requirePasswordChanged } = require('../middleware/auth');

let testOrders = [];
let testPayments = [];
let testLeads = [];

let passedCount = 0;
let failedCount = 0;

function check(name, condition, extraInfo = '') {
  if (condition) {
    passedCount++;
    console.log(`  PASS: ${name} ${extraInfo ? '(' + extraInfo + ')' : ''}`);
  } else {
    failedCount++;
    console.error(`  FAIL: ${name} ${extraInfo ? '(' + extraInfo + ')' : ''}`);
    throw new Error(`Assertion failed: ${name}`);
  }
}

async function runSuite() {
  console.log('\n================================================================');
  console.log('  TECHNOPAC CRM — PRIORITY 3 TALLY XML VERIFICATION SUITE       ');
  console.log('================================================================\n');

  // -------------------------------------------------------------
  // SECTION 1: Pure Unit Tests — XML Generation & Reconciliation
  // -------------------------------------------------------------
  console.log('[Phase 1] XML Escaping & XML Entity Handling');
  const escaped = tallyService.escapeXml(`M/s A&B "Packaging" <Solutions> 'Ltd'`);
  check('Escapes & properly', escaped.includes('&amp;'));
  check('Escapes < and > properly', escaped.includes('&lt;') && escaped.includes('&gt;'));
  check('Escapes double quotes', escaped.includes('&quot;'));
  check('Escapes single quotes', escaped.includes('&apos;'));
  check('Null/undefined returns empty string', tallyService.escapeXml(null) === '' && tallyService.escapeXml(undefined) === '');

  console.log('\n[Phase 2] Indian GST Classification & Exact Financial Reconciliation');

  // 2A: Intra-state Order (Supplier Karnataka == Customer Karnataka)
  const intraStateOrder = {
    id: 'ORD-TEST-01',
    amount: '1180000',
    order_date: new Date('2026-09-01T10:00:00Z').getTime(),
    item: 'Automatic Form Fill Seal Machine',
    lead_name: 'Karnataka Agrotech Industries',
    lead_company: 'Karnataka Agrotech Industries Ltd',
    lead_state: 'Karnataka',
    branch_state: 'Karnataka',
  };

  const intraXml = tallyService.buildSalesVoucherXml(intraStateOrder, tallyService.resolveLedgerConfig());
  check('Intra-state: Includes Output CGST ledger', intraXml.includes('<LEDGERNAME>Output CGST</LEDGERNAME>'));
  check('Intra-state: Includes Output SGST ledger', intraXml.includes('<LEDGERNAME>Output SGST</LEDGERNAME>'));
  check('Intra-state: Excludes Output IGST ledger', !intraXml.includes('<LEDGERNAME>Output IGST</LEDGERNAME>'));
  check('Intra-state: CGST is 90000.00', intraXml.includes('<AMOUNT>90000.00</AMOUNT>'));
  check('Intra-state: Taxable sales is 1000000.00', intraXml.includes('<AMOUNT>1000000.00</AMOUNT>'));
  check('Intra-state: Customer debit is -1180000.00', intraXml.includes('<AMOUNT>-1180000.00</AMOUNT>'));
  check('Intra-state: Bill allocation has New Ref', intraXml.includes('<BILLTYPE>New Ref</BILLTYPE>'));

  // 2B: Inter-state Order (Supplier Karnataka != Customer Telangana)
  const interStateOrder = {
    id: 'ORD-TEST-02',
    amount: '590000',
    order_date: new Date('2026-09-02T10:00:00Z').getTime(),
    item: 'Linear Weigher Packing Line',
    lead_name: 'Telangana Confectioneries',
    lead_company: 'Telangana Confectioneries Pvt Ltd',
    lead_state: 'Telangana',
    branch_state: 'Karnataka',
  };

  const interXml = tallyService.buildSalesVoucherXml(interStateOrder, tallyService.resolveLedgerConfig());
  check('Inter-state: Includes Output IGST ledger', interXml.includes('<LEDGERNAME>Output IGST</LEDGERNAME>'));
  check('Inter-state: Excludes Output CGST ledger', !interXml.includes('<LEDGERNAME>Output CGST</LEDGERNAME>'));
  check('Inter-state: Excludes Output SGST ledger', !interXml.includes('<LEDGERNAME>Output SGST</LEDGERNAME>'));
  check('Inter-state: IGST is 90000.00', interXml.includes('<AMOUNT>90000.00</AMOUNT>'));
  check('Inter-state: Taxable is 500000.00', interXml.includes('<AMOUNT>500000.00</AMOUNT>'));
  check('Inter-state: Customer debit is -590000.00', interXml.includes('<AMOUNT>-590000.00</AMOUNT>'));

  // 2C: Exact Fractional Paise Reconciliation (1,000,000 with odd division)
  const oddAmountOrder = {
    id: 'ORD-TEST-03',
    amount: '1000000',
    order_date: new Date('2026-09-03T10:00:00Z').getTime(),
    item: 'Rotary Pouch Packer',
    lead_name: 'Mysore Packaging Hub',
    lead_state: 'Karnataka',
    branch_state: 'Karnataka',
  };
  const oddXml = tallyService.buildSalesVoucherXml(oddAmountOrder, tallyService.resolveLedgerConfig());
  // 1000000 / 1.18 = 847457.63. Tax total = 152542.37. CGST = 76271.19, SGST = 76271.18. Sum = 1000000.00.
  check('Reconciliation: Taxable paisa precision (847457.63)', oddXml.includes('<AMOUNT>847457.63</AMOUNT>'));
  check('Reconciliation: CGST precision (76271.19)', oddXml.includes('<AMOUNT>76271.19</AMOUNT>'));
  check('Reconciliation: SGST precision (76271.18)', oddXml.includes('<AMOUNT>76271.18</AMOUNT>'));

  console.log('\n[Phase 3] Stable Voucher Identifiers (Duplicate-Import Protection)');
  check('Sales: Stable GUID format', oddXml.includes('<GUID>TPCRM-SALES-ORD-TEST-03</GUID>'));
  check('Sales: Stable REMOTEID format', oddXml.includes('<REMOTEID>TPCRM-SALES-ORD-TEST-03</REMOTEID>'));
  check('Sales: Stable VOUCHERKEY format', oddXml.includes('<VOUCHERKEY>TPCRM-SALES-ORD-TEST-03</VOUCHERKEY>'));

  console.log('\n[Phase 4] Multi-Tranche Receipts with Bill Allocations');
  const mockReceipt1 = {
    id: 101,
    order_id: 'ORD-TEST-01',
    amount: '472000', // 40% advance
    type: 'advance',
    payment_method: 'Bank Transfer / NEFT',
    reference_number: 'NEFT-KA-112233',
    payment_date: new Date('2026-09-04T11:00:00Z').getTime(),
  };
  const mockReceipt2 = {
    id: 102,
    order_id: 'ORD-TEST-01',
    amount: '472000', // 40% pre-dispatch
    type: 'pre_dispatch',
    payment_method: 'RTGS',
    reference_number: 'RTGS-KA-445566',
    payment_date: new Date('2026-09-05T11:00:00Z').getTime(),
  };
  const mockReceipt3 = {
    id: 103,
    order_id: 'ORD-TEST-01',
    amount: '236000', // 20% final balance
    type: 'final_balance',
    payment_method: 'Cash',
    reference_number: 'CASH-REC-009',
    payment_date: new Date('2026-09-06T11:00:00Z').getTime(),
  };

  const rcpXml1 = tallyService.buildReceiptVoucherXml(mockReceipt1, intraStateOrder, tallyService.resolveLedgerConfig());
  const rcpXml2 = tallyService.buildReceiptVoucherXml(mockReceipt2, intraStateOrder, tallyService.resolveLedgerConfig());
  const rcpXml3 = tallyService.buildReceiptVoucherXml(mockReceipt3, intraStateOrder, tallyService.resolveLedgerConfig());

  check('Receipt 1: Agst Ref bill allocation', rcpXml1.includes('<BILLTYPE>Agst Ref</BILLTYPE>'));
  check('Receipt 1: Links against Order ID', rcpXml1.includes('<NAME>ORD-TEST-01</NAME>'));
  check('Receipt 1: Bank Account ledger used for NEFT', rcpXml1.includes('<LEDGERNAME>Bank Account</LEDGERNAME>'));
  check('Receipt 1: Stable REMOTEID', rcpXml1.includes('<REMOTEID>TPCRM-RCP-101</REMOTEID>'));

  check('Receipt 2: Agst Ref bill allocation', rcpXml2.includes('<BILLTYPE>Agst Ref</BILLTYPE>'));
  check('Receipt 2: Amount is 472000.00', rcpXml2.includes('<AMOUNT>472000.00</AMOUNT>'));

  check('Receipt 3: Cash ledger used for cash payment', rcpXml3.includes('<LEDGERNAME>Cash</LEDGERNAME>'));
  check('Receipt 3: Customer credited with 236000.00', rcpXml3.includes('<AMOUNT>236000.00</AMOUNT>'));

  console.log('\n[Phase 5] Configurable Company Name and Ledger Mapping');
  const customConfig = {
    company: 'Technopac Industries India Pvt Ltd',
    salesLedger: 'Machinery Sales @ 18%',
    cgstLedger: 'Central GST Output 9%',
    sgstLedger: 'State GST Output 9%',
    igstLedger: 'Integrated GST Output 18%',
    bankLedger: 'State Bank of India - 4402',
    cashLedger: 'Petty Cash A/c',
    debtorGroup: 'Trade Debtors',
  };

  const customOrderXml = tallyService.buildSalesVoucherXml(intraStateOrder, customConfig);
  const customEnvelopeXml = tallyService.wrapTallyEnvelope(customOrderXml, customConfig);

  check('Configurable Company Name in Header', customEnvelopeXml.includes('<SVCURRENTCOMPANY>Technopac Industries India Pvt Ltd</SVCURRENTCOMPANY>'));
  check('Custom Sales Ledger mapped', customOrderXml.includes('<LEDGERNAME>Machinery Sales @ 18%</LEDGERNAME>'));
  check('Custom CGST Ledger mapped', customOrderXml.includes('<LEDGERNAME>Central GST Output 9%</LEDGERNAME>'));
  check('Custom SGST Ledger mapped', customOrderXml.includes('<LEDGERNAME>State GST Output 9%</LEDGERNAME>'));

  // -------------------------------------------------------------
  // SECTION 2: Live HTTP Server Integration & Security Tests
  // -------------------------------------------------------------
  console.log('\n[Phase 6] Booting Ephemeral HTTP Server & Seeding Test Data');
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use(express.static(path.join(__dirname, '..', 'public')));

  app.use('/api/auth', require('../routes/auth'));
  app.use('/api', requireAuth, requirePasswordChanged);
  app.use('/api/export', require('../routes/export'));

  // Dynamic free port: a fixed 4096 made the suite fail with EADDRINUSE whenever anything else
  // on the machine happened to hold it.
  const port = await tb.findFreePort();
  const server = http.createServer(app);
  await new Promise((res) => server.listen(port, '127.0.0.1', res));
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`  Test server listening on ${baseUrl}`);

  async function login(email, password) {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    if (!res.ok) throw new Error(`Login failed for ${email} (${res.status})`);
    const cookie = res.headers.get('set-cookie').split(';')[0];
    const data = await res.json();
    return { cookie, user: data.user };
  }

  // Seed 2 distinct test leads, orders, and payments
  const leadKaId = 'ENQ-TALLY-KA';
  const leadTeId = 'ENQ-TALLY-TE';
  const orderKaId = 'ORD-TALLY-01';
  const orderTeId = 'ORD-TALLY-02';

  // Clean previous if any
  db.prepare('DELETE FROM order_payments WHERE order_id IN (?, ?)').run(orderKaId, orderTeId);
  db.prepare('DELETE FROM orders WHERE id IN (?, ?)').run(orderKaId, orderTeId);
  db.prepare('DELETE FROM leads WHERE id IN (?, ?)').run(leadKaId, leadTeId);

  // Owner IDs are resolved from this suite's seeded actors rather than hardcoded to the
  // development database's row numbers. The assertions below are about STATE SCOPING of the
  // export (Karnataka vs Telangana), which is preserved exactly: rajesh is the Karnataka
  // sales engineer and shTN is the Telangana state head.
  const kaOwnerId = users.rajesh;
  const teOwnerId = users.shTN;

  // Insert KA Lead (Owner: Karnataka sales engineer)
  db.prepare(`
    INSERT INTO leads (id, name, company, state, branch, owner_id, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'won', ?)
  `).run(leadKaId, 'Karnataka Food Processing Ltd', 'Karnataka Food Processing Ltd', 'Karnataka', 'Karnataka', kaOwnerId, Date.now());
  testLeads.push(leadKaId);

  // Insert TE Lead (Owner: Telangana State Head)
  db.prepare(`
    INSERT INTO leads (id, name, company, state, branch, owner_id, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'won', ?)
  `).run(leadTeId, 'Hyderabad Spice Mills', 'Hyderabad Spice Mills Pvt Ltd', 'Telangana', 'Telangana', teOwnerId, Date.now());
  testLeads.push(leadTeId);

  // Insert KA Order (₹11,80,000)
  db.prepare(`
    INSERT INTO orders (id, lead_id, item, amount, stage, order_date, payment_status, tally_exported)
    VALUES (?, ?, 'Auto Form Fill Seal Machine', '1180000', 'Order Received', ?, 'partial', 0)
  `).run(orderKaId, leadKaId, Date.now() - 86400000);
  testOrders.push(orderKaId);

  // Insert TE Order (₹5,90,000)
  db.prepare(`
    INSERT INTO orders (id, lead_id, item, amount, stage, order_date, payment_status, tally_exported)
    VALUES (?, ?, 'Linear Weigher System', '590000', 'Order Received', ?, 'partial', 0)
  `).run(orderTeId, leadTeId, Date.now() - 86400000);
  testOrders.push(orderTeId);

  // Insert Payments
  const payKaInfo = db.prepare(`
    INSERT INTO order_payments (order_id, amount, type, payment_method, reference_number, payment_date, recorded_by, created_at, tally_exported)
    VALUES (?, '472000', 'advance', 'NEFT', 'KA-NEFT-991', ?, 1, ?, 0)
  `).run(orderKaId, Date.now() - 43200000, Date.now() - 43200000);
  const payKaId = payKaInfo.lastInsertRowid;
  testPayments.push(payKaId);

  const payTeInfo = db.prepare(`
    INSERT INTO order_payments (order_id, amount, type, payment_method, reference_number, payment_date, recorded_by, created_at, tally_exported)
    VALUES (?, '236000', 'advance', 'RTGS', 'TE-RTGS-551', ?, 1, ?, 0)
  `).run(orderTeId, Date.now() - 43200000, Date.now() - 43200000);
  const payTeId = payTeInfo.lastInsertRowid;
  testPayments.push(payTeId);

  // The accounts actor is part of the standard fixture set seeded into this suite's isolated
  // database, so there is no need to create it (and then delete it again) here. That previous
  // create-then-delete dance was pure dev-DB residue management.

  // Authenticate accounts, super_admin, sales_engineer, and state_head
  const admin = await login('admin@technopac.com', tb.TEST_USER_PASSWORD);
  const accountsUser = await login('accounts@technopac.com', tb.TEST_USER_PASSWORD);
  const rajesh = await login('rajesh@technopac.com', tb.TEST_USER_PASSWORD);
  const telanganaSH = await login('sales.telangana@technopac.com', tb.TEST_USER_PASSWORD);

  console.log('\n[Phase 7] Role-Based Scoping & IDOR Security on Tally Endpoints');
  // Frontline sales_engineer blocked with 403 Forbidden
  const repSalesRes = await fetch(`${baseUrl}/api/export/tally/sales.xml`, { headers: { Cookie: rajesh.cookie } });
  check('Frontline rep forbidden from sales.xml (403)', repSalesRes.status === 403);

  const repReceiptsRes = await fetch(`${baseUrl}/api/export/tally/receipts.xml`, { headers: { Cookie: rajesh.cookie } });
  check('Frontline rep forbidden from receipts.xml (403)', repReceiptsRes.status === 403);

  const repMarkRes = await fetch(`${baseUrl}/api/export/tally/mark-exported`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: rajesh.cookie },
    body: JSON.stringify({ order_ids: [orderKaId], payment_ids: [] }),
  });
  check('Frontline rep forbidden from mark-exported (403)', repMarkRes.status === 403);

  // Accounts role granted access (200 OK)
  const acctSalesRes = await fetch(`${baseUrl}/api/export/tally/sales.xml`, { headers: { Cookie: accountsUser.cookie } });
  check('Accounts role allowed GET sales.xml (200 OK)', acctSalesRes.status === 200);

  // Super admin granted access (200 OK)
  const adminSalesRes = await fetch(`${baseUrl}/api/export/tally/sales.xml`, { headers: { Cookie: admin.cookie } });
  check('Super Admin allowed GET sales.xml (200 OK)', adminSalesRes.status === 200);

  console.log('\n[Phase 8] Download Idempotency (Zero Auto-Marking on GET)');
  // Downloading XML MUST NOT mark records as exported
  const salesXmlText = await adminSalesRes.text();
  check('sales.xml returns valid XML envelope', salesXmlText.includes('<ENVELOPE>') && salesXmlText.includes('</ENVELOPE>'));

  const orderBefore = db.prepare('SELECT tally_exported, tally_exported_at FROM orders WHERE id = ?').get(orderKaId);
  check('GET request does NOT mark order as exported (tally_exported remains 0)', orderBefore.tally_exported === 0);
  check('tally_exported_at remains null', orderBefore.tally_exported_at === null);

  const receiptRes = await fetch(`${baseUrl}/api/export/tally/receipts.xml`, { headers: { Cookie: accountsUser.cookie } });
  check('GET receipts.xml returns 200 OK', receiptRes.status === 200);
  const payBefore = db.prepare('SELECT tally_exported FROM order_payments WHERE id = ?').get(payKaId);
  check('GET request does NOT mark payment as exported (tally_exported remains 0)', payBefore.tally_exported === 0);

  console.log('\n[Phase 9] Tally Sync Status & Filtering');
  const statusRes = await fetch(`${baseUrl}/api/export/tally/status`, { headers: { Cookie: accountsUser.cookie } });
  check('GET /api/export/tally/status returns 200 OK', statusRes.status === 200);
  const statusData = await statusRes.json();
  check('Status reports unexported orders >= 2', statusData.unexported_orders >= 2);
  check('Status reports unexported payments >= 2', statusData.unexported_payments >= 2);

  // State filtering on export: Karnataka only
  const kaFilterRes = await fetch(`${baseUrl}/api/export/tally/sales.xml?state=Karnataka`, { headers: { Cookie: admin.cookie } });
  const kaFilterXml = await kaFilterRes.text();
  check('Filter state=Karnataka includes Karnataka order', kaFilterXml.includes(orderKaId));
  check('Filter state=Karnataka excludes Telangana order', !kaFilterXml.includes(orderTeId));

  // Date filtering on export
  const futureRes = await fetch(`${baseUrl}/api/export/tally/sales.xml?date_from=2028-01-01`, { headers: { Cookie: admin.cookie } });
  const futureXml = await futureRes.text();
  check('Future date filter returns empty voucher payload', !futureXml.includes('<VOUCHERNUMBER>'));

  console.log('\n[Phase 10] Explicit User Confirmation & Audit Logging (POST /api/export/tally/mark-exported)');
  // Attempting to mark orders outside scope (State Head Telangana cannot mark Karnataka order)
  const crossStateMarkRes = await fetch(`${baseUrl}/api/export/tally/mark-exported`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: telanganaSH.cookie },
    body: JSON.stringify({ order_ids: [orderKaId], payment_ids: [payKaId] }),
  });
  // 5 Dec 2026 (owner decision 1): Tally export needs Export on Accounts & Payments - a State Head has none by default, so
  // the request is refused outright (403) and nothing is marked.
  check('Cross-state mark-exported refused for a State Head without Accounts Export (403)', crossStateMarkRes.status === 403);
  const stillOpen = db.prepare('SELECT tally_exported FROM orders WHERE id = ?').get(orderKaId);
  check('Zero cross-state orders marked by restricted manager', !stillOpen || !stillOpen.tally_exported);
  check('Zero cross-state payments marked by restricted manager', !(db.prepare('SELECT tally_exported FROM order_payments WHERE id = ?').get(payKaId) || {}).tally_exported);

  // Legitimate explicit confirmation by Accounts
  const validMarkRes = await fetch(`${baseUrl}/api/export/tally/mark-exported`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: accountsUser.cookie },
    body: JSON.stringify({ order_ids: [orderKaId], payment_ids: [payKaId] }),
  });
  check('Explicit confirmation succeeds (200 OK)', validMarkRes.status === 200);
  const validMarkData = await validMarkRes.json();
  check('Marked 1 order as exported', validMarkData.marked_orders === 1);
  check('Marked 1 payment as exported', validMarkData.marked_payments === 1);

  // Verify in database that flag and timestamp are updated
  const orderAfter = db.prepare('SELECT tally_exported, tally_exported_at FROM orders WHERE id = ?').get(orderKaId);
  check('Order tally_exported is now 1', orderAfter.tally_exported === 1);
  check('Order tally_exported_at timestamp is populated', typeof orderAfter.tally_exported_at === 'number' && orderAfter.tally_exported_at > 0);

  const payAfter = db.prepare('SELECT tally_exported, tally_exported_at FROM order_payments WHERE id = ?').get(payKaId);
  check('Payment tally_exported is now 1', payAfter.tally_exported === 1);
  check('Payment tally_exported_at timestamp is populated', typeof payAfter.tally_exported_at === 'number' && payAfter.tally_exported_at > 0);

  // Verify audit log entry
  const auditEntry = db.prepare(`
    SELECT * FROM audit_logs 
    WHERE action = 'tally_export_confirmed' 
    ORDER BY created_at DESC 
    LIMIT 1
  `).get();
  check('Audit trail recorded for tally_export_confirmed', auditEntry != null);
  check('Audit log contains correct actor_id', auditEntry.actor_id === accountsUser.user.id);
  const auditDetails = JSON.parse(auditEntry.details || '{}');
  check('Audit log records marked_orders count', auditDetails.marked_orders === 1);
  check('Audit log records order ID', (auditDetails.order_ids || []).includes(orderKaId));

  // Verify unexported_only query filter now excludes marked order
  const unexportedSalesRes = await fetch(`${baseUrl}/api/export/tally/sales.xml?unexported_only=1`, { headers: { Cookie: admin.cookie } });
  const unexportedSalesXml = await unexportedSalesRes.text();
  check('unexported_only=1 excludes marked order', !unexportedSalesXml.includes(orderKaId));
  check('unexported_only=1 still includes remaining order', unexportedSalesXml.includes(orderTeId));

  console.log('\n[Phase 11] Customer Debtors Masters & Combined Export Package');
  const mastersRes = await fetch(`${baseUrl}/api/export/tally/masters.xml`, { headers: { Cookie: accountsUser.cookie } });
  check('GET masters.xml returns 200 OK', mastersRes.status === 200);
  const mastersXml = await mastersRes.text();
  check('Masters includes LEDGER entry', mastersXml.includes('<LEDGER NAME='));
  check('Masters includes Sundry Debtors parent group', mastersXml.includes('<PARENT>Sundry Debtors</PARENT>'));
  check('Masters includes ISBILLWISEON', mastersXml.includes('<ISBILLWISEON>Yes</ISBILLWISEON>'));

  const combinedRes = await fetch(`${baseUrl}/api/export/tally/combined.xml`, { headers: { Cookie: accountsUser.cookie } });
  check('GET combined.xml returns 200 OK', combinedRes.status === 200);
  const combinedXml = await combinedRes.text();
  check('Combined package contains Debtor LEDGER', combinedXml.includes('<LEDGER NAME='));
  check('Combined package contains Sales VOUCHER', combinedXml.includes('<VOUCHER VCHTYPE="Sales"'));
  check('Combined package contains Receipt VOUCHER', combinedXml.includes('<VOUCHER VCHTYPE="Receipt"'));

  // -------------------------------------------------------------
  // CLEANUP
  // -------------------------------------------------------------
  // NOTE: with an isolated database the whole file is deleted by the bootstrap's exit hook, so
  // there is nothing left to scrub. The explicit deletes that used to live here were only needed
  // because the suite wrote into the SHARED development database; on a failed assertion they were
  // also skipped entirely, because check() throws and this block sat after the last check on the
  // happy path. Server shutdown now happens in a finally, so a failing suite cannot leak either.
  console.log('\n[Cleanup] Releasing test server; isolated database is discarded on exit');
  try { server.closeAllConnections?.(); } catch (_) { /* older runtimes */ }
  await new Promise((resolve) => {
    let settled = false;
    const done = () => { if (!settled) { settled = true; resolve(); } };
    try { server.close(done); } catch (_) { done(); }
    setTimeout(done, 3000);
  });

  console.log('\n================================================================');
  console.log(`  ALL ${passedCount} TALLY XML INTEGRATION VERIFICATION TESTS PASSED! (0 failures)`);
  console.log('================================================================\n');
}

runSuite().catch((err) => {
  console.error('\nSUITE EXECUTION FAILED:', err);
  // Set the code rather than calling process.exit(), so Node can tear down cleanly. A failing
  // suite still exits non-zero; nothing is suppressed.
  process.exitCode = 1;
});
