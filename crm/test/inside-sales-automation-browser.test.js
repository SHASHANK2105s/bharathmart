'use strict';

/**
 * Startup Inside Sales automation (13 Dec 2026), headless Chrome against a throw-away copy of the automation preview
 * (scripts/inside-sales-automation-preview.js on a free port, isolated DB, fictional data, nothing sent).
 * Isolated: the preview is loaded in this process and calls tb.setup({ isolate: true }) + tb.initIsolatedDb().
 * Screens: New Enquiry machine options + state-only engineer list, Assignment & Routing (filters, pending attempts,
 * workload, fallback / general tabs, readable reasons), Reports rule section, Super Admin fallback switch + held preview,
 * coverage editor "Accept General / Unknown Machine Enquiries", Sales Engineer customer card facts + update + referrals.
 * Read-only on purpose: the demo records stay unresolved for manual testing. Screenshots: QA_SHOT_DIR.
 */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const net = require('node:net');
const { spawn } = require('child_process');

const REPO = path.join(__dirname, '..');
const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PASS = 'IsAuto@2026';
const SHOTS = process.env.QA_SHOT_DIR || path.join(os.tmpdir(), `is-auto-shots-${process.pid}`);
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${String(detail).slice(0, 240)}` : ''}`); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((ok) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
let preview; let chrome; let ws; let base; let nextId = 0; const pending = new Map(); let problems = [];
function cdp(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout ${method}`)); }, 30000);
    pending.set(id, (m) => { clearTimeout(t); if (m.error) reject(new Error(JSON.stringify(m.error))); else resolve(m.result); });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function ev(expression) {
  const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result?.value;
}
async function waitFor(fn, label, timeout = 20000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) { /* retry */ } await sleep(150); }
  throw new Error(`Timed out waiting for ${label}`);
}
async function shot(name) { fs.mkdirSync(SHOTS, { recursive: true }); const { data } = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SHOTS, name), Buffer.from(data, 'base64')); }
const J = JSON.stringify;
async function loginAs(email) {
  const res = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: J({ email, password: PASS }) });
  const tok = (res.headers.get('set-cookie') || '').match(/tp_token=([^;]+)/);
  if (!tok) throw new Error(`login failed for ${email}: ${res.status}`);
  await cdp('Page.navigate', { url: 'about:blank' }); await sleep(200);
  await cdp('Network.clearBrowserCookies');
  await cdp('Network.setCookie', { url: base, name: 'tp_token', value: tok[1], httpOnly: true, sameSite: 'Lax' });
  problems = [];
  await cdp('Page.navigate', { url: `${base}/` });
  await waitFor(() => ev('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'CRM loaded', 40000);
  await sleep(800);
  for (let i = 0; i < 15; i += 1) { if (await ev(`(() => { const b = document.querySelector('button[data-a="0"]'); if (b && b.offsetParent) { b.click(); return true; } return false; })()`)) break; await sleep(150); }
}
// 23 Dec 2026 (Batch C): Exception Queues and Assignment & Routing moved into the Dashboard (no menu item of their own);
// the same sections open through the panel, as the Dashboard buttons do.
async function nav(view) { await ev(`(() => { const b = document.querySelector('#shdNav [data-shd-view="${view}"]'); if (b) { b.click(); return true; } const m = /^isp>(.+)$/.exec(${JSON.stringify(view)}); if (m && window.tpPanel && window.tpPanel.isp) { window.tpPanel.isp.open(m[1]); return true; } throw new Error('no menu item ${view}'); })()`); await sleep(900); }
const text = (sel) => ev(`(() => { const e = document.querySelector(${J(sel)}); return e ? e.innerText : ''; })()`);
const realProblems = () => problems.filter((p) => !/favicon|\/api\/notifications\/stream/.test(p));

async function run() {
  const port = await freePort();
  // 23 Dec 2026 (Inside Sales Batch C): isolated in this process. The preview calls tb.setup({ isolate: true }) and
  // tb.initIsolatedDb() (a throw-away database with fictional records) and its server is stopped at the end.
  process.env.PREVIEW_PORT = String(port);
  preview = require(path.join(REPO, 'scripts', 'inside-sales-automation-preview.js'));
  let log = ''; const origLog = console.log; console.log = (...a) => { log += `${a.join(' ')}\n`; };
  try { await preview.start(); } catch (e) { log += String(e && e.stack || e); } finally { console.log = origLog; }
  if (!/PREVIEW READY/.test(log)) throw new Error(`preview failed: ${log.slice(-600)}`);
  base = `http://127.0.0.1:${port}`;
  check('setup: demo preview seeded every scenario (17 demo enquiries)', (log.match(/ENQ-00\d\d/g) || []).length >= 17);

  const cport = await freePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,900', `--remote-debugging-port=${cport}`, `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'is-auto-chrome-'))}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${cport}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const rr = pending.get(m.id); pending.delete(m.id); rr(m); return; }
    if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 200)}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 500 && m.params.response.url.startsWith(base)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(base, '')}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  /* ===================================================== Inside Sales: New Enquiry */
  await loginAs('is.auto@technopac.test');
  await nav('isp>new');
  await waitFor(() => ev(`document.querySelectorAll('#f_product option').length > 2`), 'machine options');
  const opts = await ev(`[...document.querySelectorAll('#f_product option')].map((o) => o.value || o.textContent)`);
  check('New Enquiry: machine list offers "Not Sure / Need Guidance" and "Others — Machine Not Listed"', opts.includes('Not Sure / Need Guidance') && opts.includes('Others — Machine Not Listed'), J(opts.slice(-4)));
  check('New Enquiry: city is marked "(If known)" and the machine hint is shown', await ev(`document.getElementById('f_city_opt').textContent.includes('If known') && !!document.getElementById('f_product_hint').textContent`));
  await ev(`(() => { const s = document.getElementById('f_product'); s.value = 'Others — Machine Not Listed'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`); await sleep(300);
  check('New Enquiry: choosing "Others" opens the machine description box', await ev(`!document.getElementById('f_machine_desc_wrap').hidden && document.getElementById('f_machine_desc_wrap').getBoundingClientRect().height > 0`));
  await ev(`(() => { const s = document.getElementById('f_product'); s.value = 'Not Sure / Need Guidance'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`); await sleep(300);
  check('New Enquiry: "Not Sure" keeps the optional "customer\'s words" box', await ev(`!document.getElementById('f_machine_desc_wrap').hidden`));
  await ev(`(() => { const s = document.getElementById('f_product'); const o = [...s.options].find((x) => x.value && !/Not Sure|Others|Spare|AMC/.test(x.value)); s.value = o.value; s.dispatchEvent(new Event('change', { bubbles: true })); })()`); await sleep(300);
  check('New Enquiry: a listed machine hides the description box', await ev(`document.getElementById('f_machine_desc_wrap').hidden`));
  await ev(`(() => { const s = document.getElementById('f_product'); s.value = 'Not Sure / Need Guidance'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`); await sleep(300);
  await ev(`(() => { const s = document.getElementById('f_state'); if (!s) return; s.value = 'Karnataka'; s.dispatchEvent(new Event('change', { bubbles: true })); s.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await sleep(1500);
  const asgText = await ev(`(() => { const p = document.querySelector('.enq-assign, #enqAssignPanel, [data-assign-panel]'); return p ? p.innerText : document.getElementById('view-leadform') ? document.getElementById('view-leadform').innerText : document.body.innerText; })()`);
  check('New Enquiry: with only the state, the assignment panel explains the state-level choice (city not provided)', /city not provided|state-level|Engineer B/i.test(asgText), asgText.replace(/\s+/g, ' ').slice(0, 200));
  await shot('01-new-enquiry-not-sure-state-only.png');
  // Searchable engineer picker (owner feedback 13 Dec: the dropdown was empty).
  await ev(`document.querySelector('#enqSecAssign input[value="manual"]').click()`); await sleep(400);
  await waitFor(() => ev(`document.querySelectorAll('#enqEngList [data-eng-id]').length >= 4`), 'engineer rows', 15000);
  const rowsNow = await ev(`[...document.querySelectorAll('#enqEngList [data-eng-id]')].map((b) => ({ t: b.innerText.replace(/\\s+/g, ' '), off: b.disabled }))`);
  check('Picker: every Karnataka engineer is listed; D (Filling only) is greyed with the reason', rowsNow.some((r) => /Engineer D/.test(r.t) && r.off && /general/i.test(r.t)) && rowsNow.filter((r) => !r.off).length >= 3, JSON.stringify(rowsNow));
  await ev(`document.getElementById('f_assign_search').focus()`); await cdp('Input.insertText', { text: 'Engineer B' }); await sleep(300);
  const filtered = await ev(`[...document.querySelectorAll('#enqEngList [data-eng-id]')].map((b) => b.innerText)`);
  check('Picker: typing a name filters the list', filtered.length === 1 && /Engineer B/.test(filtered[0]), JSON.stringify(filtered));
  await ev(`(() => { const i = document.getElementById('f_assign_search'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); })()`); await sleep(300);
  check('Picker: clearing the search shows every engineer again', (await ev(`document.querySelectorAll('#enqEngList [data-eng-id]').length`)) === rowsNow.length);
  await ev(`[...document.querySelectorAll('#enqEngList [data-eng-id]')].find((b) => /Engineer A/.test(b.innerText)).click()`); await sleep(300);
  const pickedOk = await ev(`(() => { const sel = document.getElementById('f_assign_engineer'); const opt = sel.options[sel.selectedIndex]; return !!sel.value && /Engineer A/.test(opt ? opt.textContent : '') && /assigned to Engineer A/.test(document.getElementById('enqAssignNoteText').textContent) && /Selected/.test(document.querySelector('#enqEngList .is-on').innerText); })()`);
  check('Picker: clicking an engineer selects them (row marked Selected, summary updated)', pickedOk);
  await ev(`document.getElementById('enqEngList').scrollIntoView({ block: 'center' })`); await sleep(300);
  await shot('01b-new-enquiry-engineer-picker.png');
  await ev(`document.querySelector('#enqSecAssign input[value="auto"]').click()`); await sleep(200);


  /* ===================================================== Inside Sales: Assignment & Routing */
  await nav('isp>assignment');
  await waitFor(() => ev(`!!document.querySelector('[data-pending-attempts]')`), 'assignment page', 20000);
  await sleep(500);
  const pend = await text('[data-pending-attempts]'); const wl = await text('[data-workload]');
  check('Assignment & Routing: pending attempts list the unresolved enquiries with plain reasons', /ENQ-0014/.test(pend) && /ENQ-0015/.test(pend) && /configured for Andhra Pradesh/.test(pend), pend.replace(/\s+/g, ' ').slice(0, 200));
  check('Assignment & Routing: engineer workload shows open counts, availability and general-enquiry flag', /Engineer B \(Mysuru\)/.test(wl) && /Accepts/.test(wl) && /Engineer D/.test(wl), wl.replace(/\s+/g, ' ').slice(0, 200));
  const formNames = await ev(`[...document.querySelectorAll('input[name], select[name]')].filter((e) => e.offsetParent).map((e) => e.name)`);
  check('Assignment & Routing: filters for date, state, city, Sales Engineer, enquiry reference and customer', ['from', 'to', 'state', 'city', 'owner_id', 'ref', 'customer'].every((k) => formNames.includes(k)), J(formNames));
  const pageText = await ev('document.body.innerText');
  check('Assignment & Routing: State-level fallback and General enquiry tabs; reasons read "State-Level Fallback"', /State-level fallback/i.test(pageText) && /General enquiry/i.test(pageText) && /State-Level Fallback/.test(pageText));
  await shot('02-assignment-routing.png');
  // Reference filter
  await ev(`(() => { const i = [...document.querySelectorAll('input[name="ref"]')].find((e) => e.offsetParent); i.value = 'ENQ-0001'; i.dispatchEvent(new Event('input', { bubbles: true })); const f = i.closest('form'); if (f) f.requestSubmit ? f.requestSubmit() : f.dispatchEvent(new Event('submit', { cancelable: true })); })()`);
  await sleep(1500);
  const rows = await ev(`[...document.querySelectorAll('table tbody tr')].filter((r) => r.offsetParent).map((r) => r.innerText).filter((t) => /^\\s*\\d{1,2} [A-Z][a-z]{2}, /.test(t) && /ENQ-/.test(t))`);
  check('Assignment & Routing: the enquiry reference filter narrows the history to ENQ-0001', rows.length >= 1 && rows.every((t) => t.includes('ENQ-0001')), J(rows.map((t) => t.slice(0, 60))));

  // Header search -> Enquiries search; emptying the header box clears it again (owner feedback 13 Dec).
  await nav('isp>enquiries'); await sleep(800);
  const showing = () => ev(`(document.getElementById('leadsShowing') || {}).textContent || ''`);
  const full = await showing();
  await ev(`document.getElementById('sldsGlobalSearch').focus()`); await cdp('Input.insertText', { text: 'Karthik' });
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }); await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }); await sleep(600);
  const narrowed = await showing();
  await ev(`document.getElementById('sldsGlobalSearch').focus()`);
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 }); await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 });
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 }); await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 }); await sleep(600);
  check('Header search: emptying it clears the Enquiries search and shows the full list again', /of 1 enquiry/.test(narrowed) && (await ev(`document.getElementById('leadSearch').value`)) === '' && (await showing()) === full, `${full} -> ${narrowed} -> ${await showing()}`);

  /* ===================================================== Inside Sales: Reports */
  await nav('isp>reports');
  await waitFor(() => ev(`!!document.querySelector('[data-rule-report]')`), 'rule report', 20000);
  const rr = await text('[data-is-reports]'); // 13 Dec 2026 redesign: machine requirement is its own card next to the rules card
  check('Reports: "Assignment rules used" + "Machine requirement" cards count fallback / general / Not Sure', /fallback/i.test(rr) && /general/i.test(rr) && /Not Sure/i.test(rr), rr.replace(/\s+/g, ' ').slice(0, 220));
  await ev(`document.querySelector('[data-rule-report]').scrollIntoView()`); await sleep(300);
  await shot('03-reports-rules.png');
  check('Inside Sales screens: no uncaught errors or server errors', realProblems().length === 0, J(realProblems()));

  /* ===================================================== Super Admin: Control Centre rules */
  await loginAs('sa.auto@technopac.test');
  await ev(`window.saConsoleGo('panels', { panel: '2-7', ps: 'assignment' })`);
  await waitFor(() => ev(`!!document.getElementById('sacFallback')`), 'SA fallback card', 25000);
  await sleep(600);
  check('Super Admin: "Allow State-Level Fallback When City Is Unknown" shows ON (set with a reason in the demo)', await ev(`document.getElementById('sacFallback').checked`));
  const sa = await ev('document.body.innerText');
  check('Super Admin: engineers accepting general enquiries are listed', /Engineer B \(Mysuru\)/.test(sa) && /general/i.test(sa));
  check('Super Admin: the held-enquiry preview lists ENQ-HELD-01 with an apply button (nothing applied yet)', /ENQ-HELD-01/.test(sa) && await ev(`!!document.getElementById('sacHeldApply')`));
  await ev(`document.getElementById('sacFallbackF').scrollIntoView()`); await sleep(300);
  await shot('04-super-admin-fallback-held-preview.png');
  // Coverage editor of a fictional engineer.
  const bId = await ev(`fetch('/api/auth/users', { credentials: 'same-origin' }).then((r) => r.json()).then((j) => ((j.users || j || []).find((u) => /Engineer B/.test(u.name)) || {}).id)`);
  await ev(`window.openUserModal(${Number(bId)})`);
  await waitFor(() => ev(`(() => { const g = document.getElementById('u_sales_general'); return g && g.offsetParent && !/Loading/.test(document.getElementById('u_sales_coverage_status').textContent); })()`), 'coverage editor', 20000);
  await sleep(500);
  check('Coverage editor: "Accept General / Unknown Machine Enquiries" is ticked for Engineer B', await ev(`document.getElementById('u_sales_general').checked`));
  await ev(`(() => { const g = document.getElementById('u_sales_general'); g.checked = false; g.dispatchEvent(new Event('change', { bubbles: true })); })()`); await sleep(200);
  check('Coverage editor: changing it asks for a reason', await ev(`!document.getElementById('u_sales_general_reason_wrap').hidden`));
  await ev(`document.getElementById('u_sales_general').scrollIntoView({ block: 'center' })`); await sleep(300);
  await shot('05-coverage-general-reason.png');
  check('Super Admin screens: no uncaught errors or server errors', realProblems().length === 0, J(realProblems()));

  /* ===================================================== Sales Engineer: customer card */
  await loginAs('se-b.auto@technopac.test');
  await ev(`window.openCustomerCard('ENQ-0001')`);
  // Since Sales Engineer Batch 2 "Open" is the customer window: these facts are on its Customer tab.
  const openCust = async (label) => { await waitFor(() => ev(`(() => { const t = document.getElementById('qqWsTab-cust'); if (!t) return false; t.click(); const f = document.querySelector('#qqWsPane-cust [data-city-fact]'); return !!(f && f.offsetParent); })()`), label, 20000); };
  await openCust('customer window, Customer tab');
  await sleep(500);
  check('SE card: machine requirement "Not Sure / Need Guidance" is shown', /Not Sure \/ Need Guidance/.test(await text('[data-mreq]')));
  check('SE card: "City: Not provided" and the assignment basis (state-level fallback) are shown', /City: Not provided/.test(await text('[data-city-fact]')) && /State-Level Fallback/i.test(await text('[data-basis-fact]')), await text('[data-basis-fact]'));
  check('SE card: "Correct the customer details" form and the AMC / Spare parts buttons', await ev(`!!document.getElementById('qqWsUpdF') && !!document.querySelector('#qqWsAfter [data-ref="amc"]') && !!document.querySelector('#qqWsAfter [data-ref="spares"]')`));
  await ev(`document.getElementById('qqWsUpd').open = true`); await sleep(200);
  await shot('06-se-card-facts-update.png');
  await ev(`document.querySelector('#qqWsAfter [data-ref="spares"]').click()`); await sleep(300);
  check('SE card: Spare parts opens a short form (not sent in this read-only check)', await ev(`(() => { const f = document.getElementById('qqWsRefF'); return !!(f && f.offsetParent); })()`));
  await shot('07-se-card-spares-form.png');
  check('Sales Engineer B screens: no uncaught errors or server errors', realProblems().length === 0, J(realProblems()));
  await loginAs('se-c.auto@technopac.test');
  await ev(`window.openCustomerCard('ENQ-0007')`);
  await openCust('name-missing customer window');
  await sleep(400);
  check('SE card: an automated enquiry without a name says "Customer name not provided"', /Customer name not provided/.test(await text('#qqWsPane-cust [data-name-fact]')), await text('#qqWsPane-cust [data-name-fact]'));
  await shot('08-se-card-name-not-provided.png');
  check('Sales Engineer C screens: no uncaught errors or server errors', realProblems().length === 0, J(realProblems()));
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  try { if (ws) ws.close(); } catch (_) { /* ignore */ }
  try { if (chrome) chrome.kill(); } catch (_) { /* ignore */ }
  try { if (preview) await preview.stop(); } catch (_) { /* ignore */ }
  const passed = results.filter(Boolean).length;
  console.log(`\nScreenshots: ${SHOTS}`);
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
  setTimeout(() => process.exit(process.exitCode), 1500);
});
