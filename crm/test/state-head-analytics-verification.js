'use strict';

process.env.NODE_ENV = 'test';

const tb = require('./_bootstrap');
tb.setup({ name: 'state-head-analytics', isolate: true });

const { db, users, password } = tb.initIsolatedDb();
let server;
let base;
let passed = 0;
let failed = 0;

function check(name, condition, detail = '') {
  if (condition) {
    passed++;
    console.log(`PASS: ${name}`);
  } else {
    failed++;
    console.log(`FAIL: ${name}${detail ? ` -- ${detail}` : ''}`);
  }
}

async function request(token, path) {
  const response = await fetch(`${base}${path}`, { headers: { cookie: `tp_token=${token}` } });
  let data = null;
  try { data = await response.json(); } catch {}
  return { status: response.status, data };
}

(async () => {
  try {
    await db.stageMigrationsPromise;
    const insertLead = db.prepare(`INSERT INTO leads (id, name, state, city, branch, status, owner_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
    insertLead.run('SH-AN-KA', 'Karnataka analytics lead', 'Karnataka', 'Bengaluru', 'Karnataka', 'contacted', users.rajesh, Date.now());
    insertLead.run('SH-AN-TN', 'TN-ANALYTICS-SECRET', 'Tamil Nadu', 'Chennai', 'Tamil Nadu', 'won', users.priya, Date.now());
    server = await tb.startTestServer();
    base = server.baseUrl;

    const login = await fetch(`${base}/api/auth/login`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'sales.karnataka.heads@technopac.com', password }),
    });
    const cookie = login.headers.get('set-cookie') || '';
    const token = (cookie.match(/tp_token=[^;]+/) || [''])[0].split('=').slice(1).join('=');
    check('Karnataka State Head authenticates for analytics', login.status === 200 && !!token);

    const [summary, sales, accounts, quotes, outcomes, permissions] = await Promise.all([
      request(token, '/api/reports/summary'), request(token, '/api/reports/sales'), request(token, '/api/reports/accounts'),
      request(token, '/api/state-panel/quotations'), request(token, '/api/state-panel/outcomes'), request(token, '/api/settings/my-permissions'),
    ]);
    check('state summary includes Karnataka lead and excludes Tamil Nadu record', summary.status === 200 && summary.data.total === 1 && !JSON.stringify(summary.data).includes('TN-ANALYTICS-SECRET'));
    check('sales report is available and state-scoped', sales.status === 200 && sales.data.total_orders === 0 && !JSON.stringify(sales.data).includes('TN-ANALYTICS-SECRET'));
    check('accounts report exposes recorded payment totals for authorised role', accounts.status === 200 && accounts.data.total_collected === 0 && accounts.data.balance_pending === 0);
    check('quotation monitor returns scoped empty totals', quotes.status === 200 && quotes.data.state === 'Karnataka' && quotes.data.totals.total === 0);
    // 4 Dec 2026 (owner: State Head and Sales Manager rights interchanged): the State Head row is now the former Sales
    // Manager row - dashboards & reports View only (Export off unless the Super Admin grants it).
    check('State Head reports right follows the swapped matrix: View, Export off by default', permissions.status === 200 && permissions.data.modules?.dashboards_reports?.includes('V') && !permissions.data.modules?.dashboards_reports?.includes('X'));
    check('state outcome report provides conversion and pending totals', outcomes.status === 200 && outcomes.data.totals.open === 1 && outcomes.data.totals.won === 0 && outcomes.data.totals.lost === 0 && Number.isFinite(outcomes.data.totals.win_rate));
    check('summary employee performance is returned for the state team', summary.status === 200 && Array.isArray(summary.data.perf) && summary.data.perf.some((person) => person.name === 'Rajesh Kumar'));
  } catch (error) {
    check('analytics suite completes', false, error.stack || error.message);
  } finally {
    try { await db.stageMigrationsPromise; } catch {}
    if (server) await tb.stopChild(server.child);
    try { db.close(); } catch {}
    console.log(`TOTAL: ${passed + failed} | PASSED: ${passed} | FAILED: ${failed}`);
    process.exitCode = failed ? 1 : 0;
  }
})();
