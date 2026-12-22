'use strict';

/**
 * SP-20 Daily Sales Tracker: formulas, zero target, IST day boundaries, data scope, real CSV/XLSX
 * contents, and the screen (headless Chrome over CDP). Targets typed here are TEST INPUTS.
 *
 * Business rules exercised: DEC-1 revenue before GST (net_amount); zero target -> "N/A".
 */

const path = require('node:path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'daily-sales-tracker', isolate: true });
const jwt = require('jsonwebtoken');
const XLSX = require('xlsx');

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let ws; let chrome; let server; let nextId = 0;
const pending = new Map();
const problems = [];
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' });
};
async function api(method, route, body, userId, raw = false) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(userId)}` }, body: body ? JSON.stringify(body) : undefined });
  if (raw) return { status: res.status, buf: Buffer.from(await res.arrayBuffer()), type: res.headers.get('content-type') || '' };
  let data = null; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}
function cdp(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout ${method}`)); }, 30000);
    pending.set(id, (m) => { clearTimeout(timer); if (m.error) reject(new Error(JSON.stringify(m.error))); else resolve(m.result); });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result?.value;
}
async function waitFor(fn, label, timeout = 15000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) {} await new Promise((r) => setTimeout(r, 100)); }
  throw new Error(`Timed out waiting for ${label}`);
}
function parseCsv(text) {
  const lines = text.replace(/^\uFEFF/, '').trim().split(/\r?\n/);
  const split = (l) => { const out = []; let cur = ''; let q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === ',' && !q) { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out; };
  const head = split(lines[0]);
  return lines.slice(1).map((l) => Object.fromEntries(split(l).map((v, i) => [head[i], v])));
}

// IST calendar helpers relative to "now", so the test works whatever day it runs.
const istDate = (ts) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ts));
const TODAY = istDate(Date.now());
const YESTERDAY = istDate(Date.now() - 86400000);
const atIst = (date, hhmm) => new Date(`${date}T${hhmm}:00.000+05:30`).getTime();
const MONTH = TODAY.slice(0, 7);

async function run() {
  const rajesh = users.rajesh; const other = users.seKA; const bh = users.bhKA;
  const now = Date.now();
  db.prepare(`INSERT INTO leads (id,name,company,phone,state,branch,source,product,status,owner_id,assigned_at,created_at)
    VALUES ('ENQ-DST-1','DST One','DST Foods','9876507001','Karnataka','Karnataka','Website','Packing Machine','assigned',?,?,?)`).run(rajesh, now, now);
  db.prepare(`INSERT INTO leads (id,name,company,phone,state,branch,source,product,status,owner_id,assigned_at,created_at)
    VALUES ('ENQ-DST-2','DST Two','DST Agro','9876507002','Karnataka','Karnataka','Website','Packing Machine','assigned',?,?,?)`).run(other, now, now);
  // IST boundary activity: 23:30 IST yesterday (UTC: yesterday 18:00) and 00:15 IST today (UTC: still yesterday).
  db.prepare('INSERT INTO lead_actions (lead_id, user_id, type, notes, created_at) VALUES (?,?,?,?,?)').run('ENQ-DST-1', rajesh, 'call', 'late call', atIst(YESTERDAY, '23:30'));
  db.prepare('INSERT INTO lead_actions (lead_id, user_id, type, notes, created_at) VALUES (?,?,?,?,?)').run('ENQ-DST-1', rajesh, 'whatsapp', 'brochure', atIst(TODAY, '09:00'));
  db.prepare('INSERT INTO lead_actions (lead_id, user_id, type, notes, created_at) VALUES (?,?,?,?,?)').run('ENQ-DST-2', other, 'call', 'early call', atIst(TODAY, '00:15'));
  const tCols = db.prepare('PRAGMA table_info(user_targets)').all().map((c) => c.name);
  console.log(`[info] today(IST)=${TODAY} yesterday=${YESTERDAY} user_targets cols=${tCols.join(',')}`);
  db.prepare('INSERT INTO user_targets (user_id, month, target_won_deals, target_revenue, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?)').run(rajesh, MONTH, 2, 800000, users.admin, now, now);

  // D-B (P17): this suite is not about hand-typed items, so its item is put on the price list at the
  // same price (totals unchanged). Hand-typed approval is covered by hand-typed-approval-verification.js.
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES (?, ?, 'Packaging Machinery', ?, 0, 15, 18, 1, ?)`).run('DST-400000', 'DST-400000', 400000, Date.now());
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES (?, ?, 'Packaging Machinery', ?, 0, 15, 18, 1, ?)`).run('DST-100000', 'DST-100000', 100000, Date.now());
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // Won orders: Rajesh 400000 before GST (472000 with GST); the other engineer 100000 before GST, no target.
  for (const [uid, lead, price] of [[rajesh, 'ENQ-DST-1', 400000], [other, 'ENQ-DST-2', 100000]]) {
    const q = await api('POST', '/api/quotations', { lead_id: lead, item: `DST-${price}`, items: [{ item_name: `DST-${price}`, quantity: 1, unit_price: price }], valid_till: '2099-12-31' }, uid);
    await api('POST', `/api/quotations/${q.body.id}/customer-response`, { outcome: 'Accepted', channel: 'Phone' }, uid);
    const w = await api('POST', `/api/quotations/${q.body.id}/win`, { customer_po_number: `PO-${price}` }, uid);
    check(`precondition: order won for ${lead} (${price} before GST)`, q.status === 201 && w.status === 200 && w.body.net_amount === price, `quote=${q.status} win=${w.status} net=${w.body && w.body.net_amount} total=${w.body && w.body.total_amount}`);
  }
  const range = `date_from=${YESTERDAY}&date_to=${TODAY}`;

  // ---- API: formulas, zero target, scope, IST
  const seRep = await api('GET', `/api/reports/daily-tracker?${range}`, null, rajesh);
  const seRows = seRep.body.rep_summary || [];
  const r1 = (seRows.find((r) => r.user_id === rajesh) || {}).target_vs_achievement || {};
  check('scope: the Sales Engineer sees only their own row', seRep.status === 200 && seRows.length === 1 && seRows[0].user_id === rajesh, `rows=${JSON.stringify(seRows.map((r) => r.user_id))}`);
  check('revenue is before GST (400000, not 472000) and achievement = 400000/800000 = 50%', r1.actual_revenue === 400000 && r1.revenue_achievement_pct === 50, `actual=${r1.actual_revenue} pct=${r1.revenue_achievement_pct}`);
  check('deals achievement = 1/2 = 50%', r1.actual_won_deals === 1 && r1.deals_achievement_pct === 50, `deals=${r1.actual_won_deals} pct=${r1.deals_achievement_pct}`);

  const bhRep = await api('GET', `/api/reports/daily-tracker?${range}`, null, bh);
  const bhRows = bhRep.body.rep_summary || [];
  const r2 = (bhRows.find((r) => r.user_id === other) || {}).target_vs_achievement || {};
  check('scope: the branch head sees both engineers', bhRows.some((r) => r.user_id === rajesh) && bhRows.some((r) => r.user_id === other), `rows=${JSON.stringify(bhRows.map((r) => r.user_id))}`);
  check('zero target: achievement is not applicable (null), not 0% or 100%', r2.target_revenue === 0 && r2.actual_revenue === 100000 && r2.revenue_achievement_pct === null && r2.deals_achievement_pct === null, JSON.stringify({ target: r2.target_revenue, actual: r2.actual_revenue, pct: r2.revenue_achievement_pct, deals: r2.deals_achievement_pct }));
  check('team totals: 500000 against 800000 = 62.5%', bhRep.body.totals.actual_revenue === 500000 && bhRep.body.totals.target_revenue === 800000 && bhRep.body.totals.revenue_achievement_pct === 62.5, JSON.stringify({ a: bhRep.body.totals.actual_revenue, t: bhRep.body.totals.target_revenue, p: bhRep.body.totals.revenue_achievement_pct }));

  const day = (rows, uid, date) => rows.find((r) => r.user_id === uid && r.date === date) || {};
  const dr = bhRep.body.daily_rows || [];
  check('IST: a call at 23:30 IST counts on that IST day', day(dr, rajesh, YESTERDAY).daily_calls === 1 && (day(dr, rajesh, TODAY).daily_calls || 0) === 0,
    `rajesh ${YESTERDAY}=${day(dr, rajesh, YESTERDAY).daily_calls} ${TODAY}=${day(dr, rajesh, TODAY).daily_calls}`);
  check('IST: a call at 00:15 IST counts on the new IST day (although UTC is still the previous day)', day(dr, other, TODAY).daily_calls === 1 && (day(dr, other, YESTERDAY).daily_calls || 0) === 0,
    `other ${YESTERDAY}=${day(dr, other, YESTERDAY).daily_calls} ${TODAY}=${day(dr, other, TODAY).daily_calls}`);

  // ---- Customer visits (18 Nov 2026): service_visits were never counted (the query used a column that does not exist).
  // A visit checked in counts once; a completed visit that already wrote its synced 'visit' action is not counted twice;
  // a visit not started does not count.
  const vIns = db.prepare(`INSERT INTO service_visits (id, lead_id, item, scheduled_date, owner_id, status, visit_type, visit_started_at, check_out_at, created_at)
    VALUES (?, 'ENQ-DST-2', 'Customer site visit', ?, ?, ?, 'sales_field', ?, ?, ?)`);
  vIns.run('SV-DST-A', TODAY, other, 'in_progress', atIst(TODAY, '10:00'), null, now);
  vIns.run('SV-DST-B', TODAY, other, 'completed', atIst(TODAY, '11:00'), atIst(TODAY, '12:00'), now);
  vIns.run('SV-DST-C', TODAY, other, 'scheduled', null, null, now);
  db.prepare('INSERT INTO lead_actions (lead_id, user_id, type, notes, created_at) VALUES (?,?,?,?,?)').run('ENQ-DST-2', other, 'visit', 'Completed field visit (demo) [HRMS Visit: SV-DST-B]', atIst(TODAY, '12:00'));
  const vRep = await api('GET', `/api/reports/daily-tracker?${range}`, null, bh);
  const vDay = day(vRep.body.daily_rows || [], other, TODAY);
  const vRow = (vRep.body.rep_summary || []).find((r) => r.user_id === other) || {};
  check('visits: checked-in visit + completed visit count 2 (no double count, not-started visit ignored)',
    vDay.customer_visits === 2 && vRow.customer_visits_count === 2, `day=${vDay.customer_visits} summary=${vRow.customer_visits_count}`);

  // ---- Exports: real file contents match the report
  // 5 Dec 2026 (owner decision 1): the tracker download needs Export - the Branch Head has none by default (refused),
  // then the Super Admin allows this Branch Head to export (Users > Data export) and the file matches the report.
  const refused = await api('GET', `/api/export/daily-tracker.csv?${range}`, null, bh, true);
  check('download refused without the Export right (Branch Head default)', refused.status === 403, String(refused.status));
  db.prepare('UPDATE users SET export_allowed = 1 WHERE id = ?').run(bh);
  const csv = await api('GET', `/api/export/daily-tracker.csv?${range}`, null, bh, true);
  const csvRows = parseCsv(csv.buf.toString('utf8'));
  const csvR = csvRows.find((r) => r.salesperson === 'Rajesh Kumar' && r.date === TODAY) || {};
  const csvO = csvRows.find((r) => r.salesperson === 'Karnataka Sales Engineer' && r.date === TODAY) || {};
  check('CSV: values match the report (revenue before GST, 50%, N/A for zero target)', csv.status === 200 && csv.type.includes('csv')
    && Number(csvR.mtd_achieved_revenue) === 400000 && String(csvR.target_achievement_pct) === '50' && String(csvO.target_achievement_pct) === 'N/A',
    `rajesh=${JSON.stringify({ rev: csvR.mtd_achieved_revenue, pct: csvR.target_achievement_pct })} other=${JSON.stringify({ pct: csvO.target_achievement_pct })}`);
  const xl = await api('GET', `/api/export/daily-tracker.xlsx?${range}`, null, bh, true);
  const wb = XLSX.read(xl.buf, { type: 'buffer' });
  const tva = XLSX.utils.sheet_to_json(wb.Sheets['Target vs Achievement'] || {});
  const xR = tva.find((r) => r.salesperson === 'Rajesh Kumar') || {};
  const xO = tva.find((r) => r.salesperson === 'Karnataka Sales Engineer') || {};
  check('XLSX: both sheets present; Target vs Achievement matches the report', xl.status === 200 && wb.SheetNames.includes('Daily Sales Tracker') && wb.SheetNames.includes('Target vs Achievement')
    && xR.actual_revenue === 400000 && xR.revenue_achievement_pct === 50 && xO.revenue_achievement_pct === 'N/A',
    `sheets=${JSON.stringify(wb.SheetNames)} rajesh=${JSON.stringify({ rev: xR.actual_revenue, pct: xR.revenue_achievement_pct })} other=${xO.revenue_achievement_pct}`);

  // ---- Browser: the screen shows the report's numbers
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,950',
    `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 20000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const r = pending.get(m.id); pending.delete(m.id); r(m); return; }
    if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) problems.push(`${m.params.type}: ${(m.params.args || []).map((a) => a.value || a.description || '').join(' ')}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '')}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');

  async function openTracker(userId) {
    await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(userId), httpOnly: true, sameSite: 'Lax' });
    await cdp('Page.navigate', { url: `${server.baseUrl}/` });
    await waitFor(() => evaluate(`!!document.getElementById('userBox')?.innerText.trim()`), 'CRM loaded', 20000);
    await evaluate(`(() => { const b = document.querySelector('.nav-item[data-view="dailytracker"]') || document.querySelector('.slds-tab[data-view="dailytracker"]'); b.click(); })()`);
    await waitFor(() => evaluate(`document.querySelector('.view.active')?.id === 'view-dailytracker'`), 'tracker view');
    await evaluate(`(() => { document.getElementById('dsrDateFrom').value = '${YESTERDAY}'; document.getElementById('dsrDateTo').value = '${TODAY}'; window.__dsrToasts = []; const origToast = window.toast; window.toast = (m, k) => { window.__dsrToasts.push(String(m)); return origToast && origToast(m, k); }; return loadDailySalesTracker(); })()`);
    try {
      await waitFor(() => evaluate(`document.getElementById('dsrTargetTableBody').textContent.includes('Rajesh Kumar') && document.getElementById('dsrDailyRowsBody').textContent.includes('Rajesh Kumar')`), 'scorecard and daily rows rendered');
    } catch (err) {
      const state = await evaluate(`JSON.stringify({ toasts: window.__dsrToasts, toast: document.getElementById('toastWrap').textContent, score: document.getElementById('dsrTargetTableBody').textContent.slice(0, 120), daily: document.getElementById('dsrDailyRowsBody').textContent.slice(0, 120), view: document.querySelector('.view.active')?.id })`);
      throw new Error(`${err.message}; screen=${state}`);
    }
  }

  await openTracker(rajesh);
  const seScreen = await evaluate(`({ calls: document.getElementById('dsrKpiCalls').textContent.trim(), pct: document.getElementById('dsrKpiTargetPct').textContent.trim(), orders: document.getElementById('dsrKpiOrders').textContent.trim(), score: document.getElementById('dsrTargetTableBody').textContent, daily: document.getElementById('dsrDailyRowsBody').textContent })`);
  const seTotals = seRep.body.totals;
  check('screen (Sales Engineer): KPIs equal the report totals', seScreen.calls === String((seTotals.daily_calls_count || 0) + (seTotals.whatsapp_count || 0)) && seScreen.orders === String(seTotals.orders_won_count) && seScreen.pct === '50%',
    `${JSON.stringify({ calls: seScreen.calls, orders: seScreen.orders, pct: seScreen.pct })} report=${JSON.stringify({ calls: (seTotals.daily_calls_count || 0) + (seTotals.whatsapp_count || 0), orders: seTotals.orders_won_count })}`);
  check('screen (Sales Engineer): scorecard and daily rows show the salesperson and 50%', seScreen.score.includes('Rajesh Kumar') && seScreen.score.includes('50%') && seScreen.daily.includes('Rajesh Kumar') && !seScreen.daily.includes('undefined'), '');

  // Drill-down tabs render real records (no "undefined"); leads and calls show the fixture data.
  const drillTabs = await evaluate(`[...document.querySelectorAll('#dsrDrillTabs button[data-dsr-tab]')].map((b) => b.getAttribute('data-dsr-tab'))`);
  const drill = {};
  for (const tab of drillTabs) {
    drill[tab] = await evaluate(`(() => { switchDsrDrillTab('${tab}'); return document.getElementById('dsrDrillBody').textContent.replace(/\\s+/g, ' ').trim(); })()`);
  }
  const bad = Object.entries(drill).filter(([, txt]) => /undefined|NaN|\[object Object\]/.test(txt)).map(([k]) => k);
  check('drill-down tabs render without undefined/NaN values', drillTabs.length >= 4 && bad.length === 0, `tabs=${JSON.stringify(drillTabs)} bad=${JSON.stringify(bad)}`);
  check('drill-down: leads tab lists the assigned lead and calls tab lists the logged call',
    (drill.leads || '').includes('DST Foods') && /late call|call/i.test(drill.calls || '') && !(drill.calls || '').includes('No calls'),
    `leads="${(drill.leads || '').slice(0, 90)}" calls="${(drill.calls || '').slice(0, 120)}"`);

  // Since 24 Oct the Branch Head's Tracker is the State Head panel Tracker (sh-tracker-ui.js); the legacy scorecard is
  // checked with a role that still uses it and sees both engineers (Sales Director). Branch Head scope stays checked above.
  await openTracker(users.salesDirector);
  const bhScreen = await evaluate(`document.getElementById('dsrTargetTableBody').textContent`);
  check('screen (Sales Director, legacy scorecard): zero-target engineer shows N/A, Rajesh shows 50%', bhScreen.includes('N/A') && bhScreen.includes('50%'), bhScreen.replace(/\s+/g, ' ').slice(0, 200));

  console.log(`[browser] console/network problems: ${JSON.stringify(problems)}`);
  check('no console errors/warnings or failed requests on the tracker screen', problems.length === 0, `${problems.length}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  try { ws?.close(); } catch (_) {}
  try { chrome?.kill(); } catch (_) {}
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
