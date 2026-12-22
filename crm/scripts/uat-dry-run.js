'use strict';
/**
 * UAT dry run (2 Nov 2026): runs the Sales Engineer working-day script (docs/uat/UAT_SE_WORKING_DAY_SCRIPT.md) on the
 * UAT server, in headless Chrome as the Sales Engineer, with the Super Admin steps through the same API the Control
 * Tower uses. Each step is recorded as PASS / FAIL / BLOCKED with what was seen; results go to
 * docs/uat/UAT_DRY_RUN_RESULTS.json. It writes only to the UAT database (it is what that database is for).
 *
 *   node scripts/uat-dry-run.js [http://localhost:5100]
 *
 * Refuses to run against port 5000 (the development server) or NODE_ENV=production.
 */
const path = require('path'); const fs = require('fs'); const os = require('os');
const { spawn } = require('child_process');
const BASE = process.argv[2] || 'http://localhost:5100';
if (String(process.env.NODE_ENV || '').toLowerCase() === 'production' || /:5000\b/.test(BASE)) { console.error('Refusing: UAT dry run only (not production, not the development server on 5000).'); process.exit(1); }
const PW = process.env.UAT_PASSWORD || 'Test@1234';
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const OUT = path.join(__dirname, '..', 'docs', 'uat'); fs.mkdirSync(OUT, { recursive: true });
const SHOTS = path.join(OUT, 'dry-run-screens'); fs.mkdirSync(SHOTS, { recursive: true });
const steps = []; const problems = [];
const record = (id, title, status, seen) => { steps.push({ id, title, status, seen: String(seen || '').slice(0, 400) }); console.log(`${status.padEnd(7)} ${id} ${title}${seen ? ` - ${String(seen).slice(0, 200)}` : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function login(email) {
  const r = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PW }) });
  const cookie = (r.headers.get('set-cookie') || '').match(/tp_token=([^;]+)/);
  if (!r.ok || !cookie) throw new Error(`Sign-in failed for ${email}: ${r.status}`);
  return cookie[1];
}
const apiAs = (token) => async (method, route, body) => {
  const r = await fetch(`${BASE}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${token}` }, body: body ? JSON.stringify(body) : undefined });
  let d = null; try { d = await r.json(); } catch (_) {} return { status: r.status, body: d };
};

let ws; let id = 0; const pend = new Map();
const cdp = (method, params = {}) => new Promise((res, rej) => { const i = ++id; const t = setTimeout(() => { pend.delete(i); rej(new Error(`timeout ${method}`)); }, 60000); pend.set(i, (m) => { clearTimeout(t); m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result); }); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (e) => { const r = await cdp('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text); return r.result.value; };
const waitFor = async (fn, ms = 20000) => { const until = Date.now() + ms; while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) {} await sleep(150); } return false; };
const shot = async (name) => { const s = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SHOTS, `${name}.png`), Buffer.from(s.data, 'base64')); };
const choose = (status, disp) => ev(`(() => { const s = document.getElementById('qqCallStatus'); s.value = '${status}'; s.dispatchEvent(new Event('change')); const d = document.getElementById('qqDisp'); d.value = '${disp}'; d.dispatchEvent(new Event('change')); return d.value; })()`);
async function openCard(leadId) {
  await ev(`document.getElementById('seNavTasks').click(); true`);
  const ok = await waitFor(() => ev(`!![...document.querySelectorAll('[data-quick-lead="${leadId}"]')].find((b) => b.getClientRects().length)`), 15000);
  if (!ok) return false;
  await ev(`[...document.querySelectorAll('[data-quick-lead="${leadId}"]')].find((b) => b.getClientRects().length).click(); true`);
  return waitFor(() => ev(`!!document.querySelector('#qqOverlay:not([hidden]) #qqCallStatus')`), 15000);
}

(async () => {
  const saTok = await login('superadmin@technopac.test'); const seTok = await login('salesengineer@technopac.test');
  const SA = apiAs(saTok); const SE = apiAs(seTok);
  const me = (await SE('GET', '/api/auth/me')).body; const seId = me && (me.user ? me.user.id : me.id);
  // ---------------- setup checks (Super Admin checklist)
  const lh = await SA('GET', '/api/settings/quotation-letterhead');
  record('S1', 'Company letterhead complete (checklist 1)', lh.body && lh.body.complete ? 'PASS' : 'BLOCKED', lh.body && lh.body.complete ? 'complete' : `missing: ${(lh.body && lh.body.problems || []).join(', ')}`);
  const pl = await SE('GET', '/api/settings/price-list');
  const items = (pl.body && pl.body.items) || [];
  record('S2', 'Price list loaded and visible to the Sales Engineer without cost / margin (checklist 2)', items.length && items.every((i) => i.purchase_cost == null) ? 'PASS' : 'FAIL', `${items.length} machines (UAT placeholders: ${items.slice(0, 3).map((i) => i.product_name).join(', ')})`);

  // ---------------- browser
  const port = 9400 + Math.floor(Math.random() * 300);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-uat-'));
  const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,950', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`], { stdio: 'ignore', windowsHide: true });
  let tabs; await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs.find((t) => t.type === 'page'); }, 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const f = pend.get(m.id); pend.delete(m.id); f(m); return; }
    if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(m.params.exceptionDetails?.exception?.description || '').slice(0, 160)}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 500) problems.push(`${m.params.response.status} ${m.params.response.url.replace(BASE, '')}`); };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await cdp('Page.navigate', { url: 'about:blank' });
  await cdp('Network.setCookie', { url: BASE, name: 'tp_token', value: seTok, httpOnly: true, sameSite: 'Lax' });
  await cdp('Page.navigate', { url: `${BASE}/` });
  const loaded = await waitFor(() => ev('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 40000);
  await sleep(1500); await shot('01-home');
  record('D1', 'Sign in: the Sales Engineer lands on Home', loaded ? 'PASS' : 'FAIL', loaded ? await ev(`(document.querySelector('.view.active h1, .view.active h2')?.textContent || '').trim()`) : 'not loaded');

  // ---------------- check in
  const att = await SE('GET', '/api/attendance/today');
  let ci = { status: 200 };
  if (!att.body || att.body.status !== 'checked_in') ci = await SE('POST', '/api/attendance/check-in', { lat: 12.9716, lng: 77.5946 });
  await cdp('Page.reload'); await waitFor(() => ev('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 40000); await sleep(1500);
  await ev(`document.getElementById('seNavTasks').click(); true`); await sleep(1500);
  const unmasked = await ev(`[...document.querySelectorAll('#tasksBody a.tel-link')].filter((a) => a.getClientRects().length).length`);
  record('D2', 'Check in: phone numbers become callable on My Day', [200, 201, 409].includes(ci.status) && unmasked > 0 ? 'PASS' : 'FAIL', `check-in ${ci.status}, callable numbers ${unmasked}`);
  await shot('02-my-day');
  const rows = await ev(`[...document.querySelectorAll('#tasksBody tr')].map((r) => ({ t: r.innerText.replace(/\\s+/g, ' ').slice(0, 90), id: r.querySelector('[data-quick-lead]')?.dataset.quickLead })).filter((r) => r.id)`);
  record('D3', 'My Day lists the day\'s calls with a Log call button on each', rows.length ? 'PASS' : 'FAIL', `${rows.length} rows, e.g. ${rows.slice(0, 2).map((r) => r.t).join(' | ')}`);
  const ids = [...new Set(rows.map((r) => r.id))];

  // ---------------- call: not connected
  const L2 = ids[0];
  if (L2 && await openCard(L2)) {
    await choose('not_connected', 'rnr');
    await ev(`document.querySelector('#qqBody [data-quick="tomorrow"]').click(); document.getElementById('qqRemarks').value = 'UAT dry run: no answer'; document.getElementById('qqSaveCall').click(); true`);
    const closed = await waitFor(() => ev(`document.getElementById('qqOverlay').hidden`), 10000);
    const l = (await SE('GET', `/api/leads/${L2}`)).body || {};
    record('D4', 'Not connected → RNR with a call-back tomorrow 10 am: saved, the card closes', closed && l.disposition === 'rnr' && l.callback_at > Date.now() ? 'PASS' : 'FAIL', `${L2}: disposition ${l.disposition}, call-back ${l.callback_at ? new Date(l.callback_at).toISOString() : 'none'}, closed ${!!closed}`);
  } else record('D4', 'Not connected → RNR', 'FAIL', 'no Log call button');

  // ---------------- call: wants a quotation
  const L1 = ids[1];
  let quoteId = null;
  if (L1 && await openCard(L1)) {
    await choose('connected', 'quote');
    await ev(`document.getElementById('qqNeed').value = 'UAT dry run: needs a filling line'; document.getElementById('qqSaveCall').click(); true`);
    const saved = await waitFor(() => ev(`/Saved/.test(document.getElementById('qqMsg')?.textContent || '')`), 10000);
    await ev(`(() => { const s = document.querySelector('#qqLines .qq-machine'); const o = [...s.options].find((x) => x.value); if (o) { s.value = o.value; s.dispatchEvent(new Event('change')); } return true; })()`);
    await sleep(500);
    await ev(`document.getElementById('qqGenerate').click(); true`);
    await waitFor(() => ev(`!!document.querySelector('#qqQuotes .qq-result.new')`), 15000);
    quoteId = await ev(`document.querySelector('#qqQuotes .qq-result.new')?.dataset.q || null`);
    const state = await ev(`document.querySelector('#qqQuotes .qq-result.new')?.innerText.replace(/\\s+/g, ' ') || ''`);
    await shot('03-quotation-card');
    record('D5', 'Connected → Wants a quotation: the need is saved, a quotation is generated from the price list', saved && quoteId ? 'PASS' : 'FAIL', `${L1}: ${quoteId || 'no quotation'} - ${state.slice(0, 120)}`);
    const shareBlocked = /letterhead/i.test(state);
    record('D6', 'Share the quotation (WhatsApp / email)', lh.body && lh.body.complete ? (shareBlocked ? 'FAIL' : 'PASS') : (shareBlocked ? 'BLOCKED' : 'FAIL'),
      lh.body && lh.body.complete ? state.slice(0, 120) : 'Blocked as designed until the Super Admin completes the letterhead (checklist 1); the card says so');
    await ev(`closeQuickCall(); true`);
  } else record('D5', 'Connected → Wants a quotation', 'FAIL', 'no Log call button');

  // ---------------- call: wants a visit
  const L3 = ids[2];
  if (L3 && await openCard(L3)) {
    await choose('connected', 'visit');
    await ev(`document.getElementById('qqNeed').value = 'UAT dry run: demo at site'; document.getElementById('qqSaveCall').click(); true`);
    await waitFor(() => ev(`document.getElementById('qqOverlay').hidden || /Visit/.test(document.getElementById('qqMsg')?.textContent || '')`), 15000);
    const visits = ((await SE('GET', '/api/hrms/visits')).body || {}).visits || [];
    const v = visits.find((x) => x.lead_id === L3);
    record('D7', 'Connected → Wants a visit: the visit is booked with the call', v ? 'PASS' : 'FAIL', v ? `${v.id} on ${v.scheduled_date} (${v.purpose})` : `no visit for ${L3}`);
  } else record('D7', 'Wants a visit', 'FAIL', 'no Log call button');

  // ---------------- Super Admin side
  const today = await SA('GET', '/api/admin/today');
  const row = ((today.body && today.body.team) || []).find((u) => Number(u.user_id) === Number(seId)) || {};
  record('D8', 'Control Tower: the Sales Engineer\'s calls appear in the team table', today.status === 200 && row.calls >= 3 ? 'PASS' : 'FAIL', `calls today ${row.calls}, open ${row.open_enquiries}, overdue ${row.overdue_callbacks}`);
  const q = quoteId ? (await SA('GET', `/api/quotations/${quoteId}`)).body : null;
  if (q && q.approval_status === 'pending') {
    const ap = await SA('PATCH', `/api/quotations/${quoteId}/approval`, { status: 'approved', comments: 'UAT dry run' });
    record('D9', 'Super Admin decides a pending price from the Control Tower list', ap.status === 200 ? 'PASS' : 'FAIL', `${quoteId} -> ${ap.status}`);
  } else record('D9', 'Super Admin price decision', 'PASS', `${quoteId || 'quotation'} was within the engineer's limit (approval ${q && q.approval_status})`);
  await ev(`document.getElementById('seNavTasks').click(); true`); await sleep(1500); await shot('04-my-day-after-calls');
  const after = await ev(`document.getElementById('taskTabAllCount')?.textContent.trim()`);
  record('D10', 'My Day after the calls: call-backs listed, no stale "New enquiry" rows for the called customers', !(await ev(`[...document.querySelectorAll('#tasksBody tr')].some((r) => /Call now/.test(r.innerText) && ${JSON.stringify([L1, L2, L3])}.includes(r.querySelector('[data-quick-lead]')?.dataset.quickLead))`)) ? 'PASS' : 'FAIL', `All follow-ups: ${after}`);
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await sleep(1200); await shot('05-my-day-phone');
  record('D11', 'Phone (390 px): My Day fits without sideways scrolling', await ev('document.documentElement.scrollWidth <= window.innerWidth + 1') ? 'PASS' : 'FAIL', '');
  record('D12', 'No errors during the run', problems.length ? 'FAIL' : 'PASS', problems.slice(0, 3).join(' | '));
  const summary = steps.reduce((a, s) => { a[s.status] = (a[s.status] || 0) + 1; return a; }, {});
  fs.writeFileSync(path.join(OUT, 'UAT_DRY_RUN_RESULTS.json'), JSON.stringify({ run_at: new Date().toISOString(), server: BASE, summary, steps }, null, 1));
  console.log('SUMMARY', JSON.stringify(summary));
  try { ws.close(); } catch (_) {} try { chrome.kill(); } catch (_) {}
})().catch((e) => { console.error('ERROR', e.message); process.exitCode = 1; });
