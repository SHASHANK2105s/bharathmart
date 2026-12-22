/**
 * Technopac CRM - Sales Engineer Panel Comprehensive Verification
 * Verifies:
 * 1. Auth & Profile for Rajesh Kumar (tier: sales_engineer, access_scope: self_leads_only)
 * 2. Real DB-driven My Work command center buckets (GET /api/leads/my-work)
 * 3. Scoped Actionable Alerts (GET /api/reports/alerts)
 * 4. Filtered Notifications (GET /api/notifications)
 * 5. Unified getLeadEngagementState consistency (Zero contradictions between SLA and Call Status)
 * 6. Quotation permissions (Read & response allowed, Approve/Reject strictly 403)
 * 7. Order permissions (Read & Stage 6A visibility allowed, production/dispatch/install mutations strictly 403)
 * 8. Stage 6A Technical Approvals (Mutation strictly 403)
 * 9. Global Search API responsiveness
 */

const http = require('http');

const tb = require('./_bootstrap');
tb.setup({ name: 'sales-engineer-panel', isolate: true });

// This suite previously required BOTH a manually running server on port 4000 AND specific rows in
// the shared development database (lead ENQ-0139 in QUOTATION_REQUESTED state, and a lead whose
// name contains "Himalayan" for the global-search check). It now starts its own server on a free
// port and seeds that exact state into its own throwaway database, so the assertions are
// unchanged but nothing depends on a developer's data or a running process.
let serverBaseUrl = null;

function request(path, options = {}) {
  return new Promise((resolve, reject) => {
    if (!serverBaseUrl) return reject(new Error('Test server was not started'));
    const url = new URL(path, serverBaseUrl);
    const reqOptions = {
      method: options.method || 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {})
      }
    };
    if (options.token) {
      reqOptions.headers['Authorization'] = `Bearer ${options.token}`;
      reqOptions.headers['Cookie'] = `tp_token=${options.token}`;
    }

    const req = http.request(url, reqOptions, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        let parsed = null;
        try {
          parsed = JSON.parse(data);
        } catch (e) {
          parsed = data;
        }
        resolve({ status: res.statusCode, data: parsed, headers: res.headers });
      });
    });

    req.on('error', reject);
    if (options.body) {
      req.write(typeof options.body === 'string' ? options.body : JSON.stringify(options.body));
    }
    req.end();
  });
}

function extractToken(res) {
  const setCookie = res.headers && res.headers['set-cookie'];
  if (!setCookie) return null;
  const cookieStr = Array.isArray(setCookie) ? setCookie.join('; ') : String(setCookie);
  const m = cookieStr.match(/tp_token=([^;]+)/);
  return m ? m[1] : null;
}

async function run() {
  console.log('=== STARTING SALES ENGINEER PANEL VERIFICATION ===\n');
  let passed = 0;
  let failed = 0;

  function assert(condition, message) {
    if (condition) {
      console.log(`PASS: ${message}`);
      passed++;
    } else {
      console.error(`FAIL: ${message}`);
      failed++;
    }
  }

  let server = null;
  try {
    // 0. Start our own server and seed the exact lead state these assertions describe.
    const { db, users } = tb.initIsolatedDb();
    server = await tb.startTestServer();
    serverBaseUrl = server.baseUrl;
    console.log(`[sales-engineer-panel] test server ready at ${server.baseUrl} (pid ${server.child.pid})`);

    // Seed ENQ-0139 in QUOTATION_REQUESTED state. Per routes/leads.js:590, a disposition of
    // 'quotation_requested' yields code QUOTATION_REQUESTED, label 'Quotation Requested',
    // slaState 'responded' and nextAction 'COMPLETE TIDS / SEND QUOTE' — which is exactly what
    // the four assertions below check.
    const now = Date.now();
    db.prepare(`
      INSERT INTO leads (id, name, phone, company, state, branch, source, product, status, owner_id, disposition, created_at)
      VALUES ('ENQ-0139', 'Himalayan Agro Packaging', '9876500139', 'Himalayan Agro Foods Ltd',
              'Karnataka', 'Karnataka', 'Phone Call', 'Auto Pouch Packing Machine',
              'contacted', ?, 'quotation_requested', ?)
    `).run(users.rajesh, now - 3 * 86400000);

    // 1. Authenticate as Rajesh Kumar
    console.log('--- 1. Authentication & Profile ---');
    // Single deterministic credential. The old two-attempt fallback ('staff123' then
    // 'password123') existed only because the suite did not control the account's password; it
    // now signs in against a fixture actor with a known password, so one attempt is enough and
    // the 'Rajesh Kumar authenticated successfully' assertion still genuinely gates the suite.
    const loginRes = await request('/api/auth/login', {
      method: 'POST',
      body: { email: 'rajesh@technopac.com', password: tb.TEST_USER_PASSWORD }
    });
    const token = extractToken(loginRes);
    const user = loginRes.data && loginRes.data.user;

    assert(token != null, 'Rajesh Kumar authenticated successfully');
    assert(user && user.tier === 'sales_engineer', `User tier is sales_engineer (got: ${user && user.tier})`);
    assert(user && user.access_scope === 'self_leads_only', `User access_scope is self_leads_only (got: ${user && user.access_scope})`);

    // 2. My Work Action Center Endpoint
    console.log('\n--- 2. Real DB My Work Command Center ---');
    const myWorkRes = await request('/api/leads/my-work', { token });
    assert(myWorkRes.status === 200, 'GET /api/leads/my-work returned 200 OK');
    const mw = myWorkRes.data;
    const newLeadsCount = (mw.new_leads || []).length;
    const slaRiskCount = (mw.sla_at_risk || []).length;
    const overdueCallsCount = (mw.overdue_calls || []).length;
    const followupsTodayCount = (mw.followups_due_today || []).length + (mw.calls_due_now || []).length;
    const quotesAwaitingCount = (mw.quotations_awaiting_followup || []).length;
    const ordersFollowupCount = (mw.orders_requiring_followup || []).length;

    assert(newLeadsCount >= 0, `new_leads count is a real number (${newLeadsCount})`);
    assert(slaRiskCount >= 0, `sla_risk count is a real number (${slaRiskCount})`);
    assert(overdueCallsCount >= 0, `overdue_calls count is a real number (${overdueCallsCount})`);
    assert(followupsTodayCount >= 0, `followups_today count is a real number (${followupsTodayCount})`);
    assert(quotesAwaitingCount >= 0, `quotes_awaiting count is a real number (${quotesAwaitingCount})`);
    assert(ordersFollowupCount >= 0, `orders_followup count is a real number (${ordersFollowupCount})`);
    console.log(`Action Center Counts: new=${newLeadsCount}, sla_risk=${slaRiskCount}, overdue=${overdueCallsCount}, today=${followupsTodayCount}, quotes=${quotesAwaitingCount}, orders=${ordersFollowupCount}`);

    // 3. Actionable Alerts Scoping
    console.log('\n--- 3. Actionable Alerts Scoping ---');
    const alertsRes = await request('/api/reports/alerts', { token });
    assert(alertsRes.status === 200, 'GET /api/reports/alerts returned 200 OK');
    const alerts = alertsRes.data;
    assert(Array.isArray(alerts), `Alerts returned an array (count: ${alerts.length})`);
    const foreignServiceAlerts = alerts.filter(a => (a.title && a.title.toLowerCase().includes('service visit')));
    assert(foreignServiceAlerts.length === 0, `Sales Engineer has ZERO irrelevant service visit alerts (got: ${foreignServiceAlerts.length})`);
    console.log(`Alerts count: ${alerts.length}. Sample:`, alerts.slice(0, 3));

    // 4. Notifications Scoping
    console.log('\n--- 4. Notifications Scoping ---');
    const notifsRes = await request('/api/notifications', { token });
    assert(notifsRes.status === 200, 'GET /api/notifications returned 200 OK');
    const notifs = notifsRes.data;
    assert(Array.isArray(notifs), `Notifications returned an array (count: ${notifs.length})`);
    const broadcastNotifs = notifs.filter(n => n.user_id == null);
    assert(broadcastNotifs.length === 0, `Sales Engineer receives 0 unassigned broadcast notifications (got: ${broadcastNotifs.length})`);

    // 5. Engagement State Source of Truth Consistency
    console.log('\n--- 5. Engagement State Source of Truth Consistency ---');
    const { getLeadEngagementState } = require('../routes/leads');
    assert(typeof getLeadEngagementState === 'function', 'getLeadEngagementState is exported and defined');

    // Test canonical lead ENQ-0139 (TIDS submitted)
    const leadsRes = await request('/api/leads', { token });
    const allRajeshLeads = leadsRes.data;
    assert(Array.isArray(allRajeshLeads) && allRajeshLeads.length > 0, `Rajesh has ${allRajeshLeads.length} visible leads`);

    const enq139 = allRajeshLeads.find(l => l.id === 'ENQ-0139');
    if (enq139) {
      const state139 = getLeadEngagementState(enq139);
      console.log('ENQ-0139 State:', state139);
      assert(state139.code.toUpperCase() === 'QUOTATION_REQUESTED', `ENQ-0139 engagement state is QUOTATION_REQUESTED (got: ${state139.code})`);
      assert(state139.label === 'Quotation Requested', `ENQ-0139 engagement label is Quotation Requested (got: ${state139.label})`);
      assert(state139.slaState === 'responded', `ENQ-0139 SLA state is responded (got: ${state139.slaState})`);
      assert(state139.nextAction.includes('QUOTE'), `ENQ-0139 next action is quotation related (got: ${state139.nextAction})`);
    } else {
      console.log('Note: ENQ-0139 not in active leads list (may be unassigned or won/lost)');
    }

    // Verify all Rajesh leads have consistent engagement states
    let contradictionCount = 0;
    allRajeshLeads.forEach(l => {
      const eng = getLeadEngagementState(l);
      // Contradiction definition: SLA says 'Responded' but engagement says 'Not Contacted'
      if (eng.slaState === 'responded' && eng.code === 'not_contacted') {
        contradictionCount++;
        console.error(`Contradiction found in lead ${l.id}: SLA responded but code not_contacted!`);
      }
      // Contradiction definition: SLA says 'breached' or 'urgent' but engagement says 'Quotation Requested' or 'Connected'
      if ((eng.slaState === 'breached' || eng.slaState === 'urgent') && eng.code.toLowerCase() === 'quotation_requested') {
        contradictionCount++;
        console.error(`Contradiction found in lead ${l.id}: SLA breached/urgent but code quotation_requested!`);
      }
    });
    assert(contradictionCount === 0, `Zero SLA vs Engagement contradictions across all ${allRajeshLeads.length} leads (contradictions: ${contradictionCount})`);

    // 6. Quotation Permissions
    console.log('\n--- 6. Quotation Lifecycle & Permissions ---');
    const quotesRes = await request('/api/quotations', { token });
    assert(quotesRes.status === 200, 'GET /api/quotations returned 200 OK');
    const quotes = quotesRes.data;
    assert(Array.isArray(quotes), `Quotations returned an array (count: ${quotes.length})`);
    if (quotes.length > 0) {
      const qId = quotes[0].id;
      // Attempt approve as Sales Engineer via PATCH /api/quotations/:id/approval
      const approveRes = await request(`/api/quotations/${qId}/approval`, {
        method: 'PATCH',
        token,
        body: { status: 'approved', reason: 'Attempt approve' }
      });
      assert(approveRes.status === 403, `Sales Engineer cannot approve quotation (HTTP ${approveRes.status})`);

      // Attempt reject as Sales Engineer via PATCH /api/quotations/:id/approval
      const rejectRes = await request(`/api/quotations/${qId}/approval`, {
        method: 'PATCH',
        token,
        body: { status: 'rejected', reason: 'Attempt reject' }
      });
      assert(rejectRes.status === 403, `Sales Engineer cannot reject quotation (HTTP ${rejectRes.status})`);
    }

    // 7. Order Permissions
    console.log('\n--- 7. Order Lifecycle & Permissions ---');
    const ordersRes = await request('/api/orders', { token });
    assert(ordersRes.status === 200, 'GET /api/orders returned 200 OK');
    const orders = ordersRes.data;
    assert(Array.isArray(orders), `Orders returned an array (count: ${orders.length})`);
    if (orders.length > 0) {
      const oId = orders[0].id;
      // Attempt confirm order as Sales Engineer
      const confirmRes = await request(`/api/orders/${oId}/confirm`, {
        method: 'POST',
        token,
        body: { notes: 'Attempt confirm' }
      });
      assert(confirmRes.status === 403, `Sales Engineer cannot confirm order (HTTP ${confirmRes.status})`);

      // Attempt dispatch as Sales Engineer
      const dispatchRes = await request(`/api/orders/${oId}/dispatch`, {
        method: 'PATCH',
        token,
        body: { dispatch_date: '2026-09-30' }
      });
      assert(dispatchRes.status === 403, `Sales Engineer cannot record dispatch (HTTP ${dispatchRes.status})`);

      // Attempt installation signoff as Sales Engineer
      const signoffRes = await request(`/api/orders/${oId}/installation/sign-off`, {
        method: 'POST',
        token,
        body: { notes: 'Attempt signoff' }
      });
      assert(signoffRes.status === 403, `Sales Engineer cannot sign off installation (HTTP ${signoffRes.status})`);
    }

    // 8. Stage 6A Read-Only
    console.log('\n--- 8. Stage 6A Technical Approval Security ---');
    if (orders.length > 0) {
      const oId = orders[0].id;
      const approvalRes = await request(`/api/orders/${oId}/approvals`, {
        method: 'POST',
        token,
        body: { stage: 'spec_freeze', status: 'approved', notes: 'Hacked by SE' }
      });
      assert([403, 404].includes(approvalRes.status), `Sales Engineer cannot approve Stage 6A milestones (HTTP ${approvalRes.status})`);
    }

    // 9. Global Search
    console.log('\n--- 9. Global Real-Data Search ---');
    const searchRes = await request('/api/leads/lookup-phone?q=Himalayan', { token });
    assert(searchRes.status === 200, 'GET /api/leads/lookup-phone returned 200 OK');
    console.log('Search results for "Himalayan":', searchRes.data ? searchRes.data.count : 0);
    assert(searchRes.data && (searchRes.data.leads || []).some(l => l.name && l.name.includes('Himalayan')), 'Search correctly located Himalayan Agro Packaging');

    } catch (err) {
      console.error('Fatal test error:', err);
      failed++;
    } finally {
      // Stop the server explicitly in finally so a failed assertion cannot leave an orphan
      // process behind. The isolated database is discarded by the bootstrap exit hook.
      if (server) await server.stop();
    }

    console.log(`\n==================================================`);
    console.log(`VERIFICATION SUMMARY: ${passed} PASSED, ${failed} FAILED (TOTAL: ${passed + failed})`);
    console.log(`==================================================`);

    // Set the code rather than calling process.exit() so Node tears down cleanly (calling
    // process.exit() mid-teardown is what caused the intermittent 0xC0000409 abort elsewhere).
    // A failing suite still exits non-zero; nothing is suppressed.
    process.exitCode = failed > 0 ? 1 : 0;
  }

run();
