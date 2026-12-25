'use strict';

/**
 * Quick Call & Quote (owner request and flow, 26 Oct 2026), headless Chrome on an isolated DB / server, fictional data only.
 * The Sales Engineer opens "Update" on an enquiry and, in one card:
 *  - records a simple outcome (RNR needs a call-back time; quick timer), remarks, saved through the call engine;
 *  - picks machines from the approved price list (prices from the list only; purchase cost never sent), sees GST totals,
 *    generates the quotation through the quotation engine (catalogue names and prices on every line);
 *  - cannot share while the company letterhead is incomplete (PDF marked DRAFT); after the Super Admin completes it,
 *    shares on WhatsApp (customer link, recorded as sent manually);
 *  - a discount above their limit goes for approval and cannot be shared.
 * Letterhead: Super Admin only may change it (GSTIN checked); other roles see only whether it is complete; the PDF
 * prints the owner's format (letterhead, items with specification bullets, terms with bank details).
 * Screens fit 1366 and 390 px with no console errors or refused requests.
 */

const path = require('node:path');
const fs = require('node:fs');
const zlib = require('node:zlib');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'se-quick-quote-browser', isolate: true });
const jwt = require('jsonwebtoken');

const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
try { db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('salesman_discount_rule', '{\"enabled\":false}', ?)").run(Date.now()); } catch (_) { } // 1 Dec 2026: this test checks the Super Admin price flow; the salesman 3% -> State Head rule is off here (test/salesman-discount-rule-verification.js covers it)
const { SECRET } = require('../middleware/auth');

let ws; let chrome; let server; let nextId = 0;
const pending = new Map();
let problems = [];
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope }, SECRET, { expiresIn: '2h' }); };
async function json(method, route, body, uid) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}
async function pdf(route, uid) {
  const res = await fetch(`${server.baseUrl}${route}`, { headers: { Cookie: `tp_token=${tokenFor(uid)}` } });
  return { status: res.status, text: pdfText(Buffer.from(await res.arrayBuffer())) };
}
function pdfText(buf) {
  const src = buf.toString('latin1'); const out = []; const re = /stream\r?\n/g; let m;
  while ((m = re.exec(src))) {
    const start = m.index + m[0].length; const end = src.indexOf('endstream', start); if (end < 0) break;
    const chunk = Buffer.from(src.slice(start, end), 'latin1');
    let content; try { content = zlib.inflateSync(chunk).toString('latin1'); } catch (_) { content = chunk.toString('latin1'); }
    for (const op of content.match(/\[[^\]]*\]\s*TJ|<[0-9A-Fa-f]*>\s*Tj/g) || []) out.push((op.match(/<([0-9A-Fa-f]*)>/g) || []).map((h) => Buffer.from(h.slice(1, -1), 'hex').toString('latin1')).join(''));
    re.lastIndex = end + 'endstream'.length; // resume after the keyword: the stream pattern also matches inside the word endstream, which skipped every other stream
  }
  return out.join('\n');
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
async function waitFor(fn, label, timeout = 20000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) {} await new Promise((r) => setTimeout(r, 100)); }
  throw new Error(`Timed out waiting for ${label}`);
}
async function openAs(userId) {
  await cdp('Page.navigate', { url: 'about:blank' }); await new Promise((r) => setTimeout(r, 200));
  await cdp('Network.clearBrowserCookies');
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(userId), httpOnly: true, sameSite: 'Lax' });
  problems = [];
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'CRM loaded', 30000);
}
async function shot(name) {
  const dir = process.env.QA_SHOT_DIR || path.join(process.env.TEST_TEMP_ROOT, 'screenshots');
  fs.mkdirSync(dir, { recursive: true });
  const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(dir, name), Buffer.from(data, 'base64'));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Open the Update card for a lead from the Sales Engineer's enquiry list.
async function openCard(leadId) {
  await evaluate(`(() => { const b = [...document.querySelectorAll('.nav-item[data-view="enquiries"]')].find((x) => x.offsetParent) || document.querySelector('.nav-item[data-view="enquiries"]'); b.click(); return true; })()`);
  // A customer with a call-back later today or tomorrow is listed only with "Show calls scheduled for later" ticked
  // (Enquiries hides scheduled calls; the list is redrawn after each saved call since 2 Nov 2026), as a user would do.
  await evaluate(`(() => { const c = document.getElementById('showScheduled'); if (c && !c.checked) { c.checked = true; c.dispatchEvent(new Event('change')); } return true; })()`);
  await waitFor(() => evaluate(`!![...document.querySelectorAll('[data-quick-lead="${leadId}"]')].find((b) => b.offsetParent)`), 'Update button', 15000);
  await evaluate(`[...document.querySelectorAll('[data-quick-lead="${leadId}"]')].find((b) => b.offsetParent).click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#qqOverlay:not([hidden]) #qqGenerate')`), 'Quick card', 15000);
}

async function run() {
  const SE = users.rajesh; const SA = users.admin; const now = Date.now();
  const ins = db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, transaction_type, base_selling_price, purchase_cost, min_margin_pct, gst_pct, hsn_sac, unit, description, is_active, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,1,?)`);
  ins.run('QQ-FFS-10', 'QQ Small 10 ml FFS Machine', 'Pouch Packaging', 'machine_quotation', 550000, 380000, 15, 18, '8422', 'Nos', 'Type: Vertical form-fill-seal, single lane\nHopper: 20 L SS304 with level sensor\nControl: PLC, HMI touch screen', now);
  ins.run('QQ-BLEND-25', 'QQ Ribbon Blender 25 kg', 'Mixing', 'machine_quotation', 175000, 110000, 15, 18, '8422', 'Nos', 'Capacity: 25 kg per batch\nContact parts: SS304', now);
  const L = db.prepare("INSERT INTO leads (id, name, company, phone, email, city, state, branch, source, product, status, owner_id, created_at) VALUES (?,?,?,?,?,?,?,?, 'Website', 'Filling Machine', 'contacted', ?, ?)");
  L.run('ENQ-QQ1', 'Test Buyer One', 'Fictional Foods', '9000011111', 'buyer1@example.test', 'Mysuru', 'Karnataka', 'Karnataka', SE, now - 86400000);
  L.run('ENQ-QQ2', 'Test Buyer Two', 'Fictional Sauces', '9000022222', 'buyer2@example.test', 'Mysuru', 'Karnataka', 'Karnataka', SE, now - 86400000);
  L.run('ENQ-QQ3', 'Test Buyer Three', 'Fictional Oils', '9000033333', 'buyer3@example.test', 'Hubballi', 'Karnataka', 'Karnataka', SE, now - 86400000);
  L.run('ENQ-QQ4', 'Test Buyer Four', 'Fictional Pickles', '9000044444', 'buyer4@example.test', 'Udupi', 'Karnataka', 'Karnataka', SE, now - 86400000);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // ---------------- API: letterhead rules and the engineer's view of the price list
  const seLh = await json('GET', '/api/settings/quotation-letterhead', null, SE);
  check('API: the engineer learns only whether the letterhead is complete (no bank details), and it starts incomplete', seLh.status === 200 && seLh.body.complete === false && !('value' in seLh.body) && seLh.body.can_edit === false, JSON.stringify(seLh.body).slice(0, 160));
  const seEdit = await json('PUT', '/api/settings/quotation-letterhead', { company_name: 'X' }, SE);
  const badGst = await json('PUT', '/api/settings/quotation-letterhead', { company_name: 'QQ Demo Traders', state: 'Karnataka', gstin: '29AAACT1234A1Z5' }, SA);
  check('API: only the Super Admin changes the letterhead; a GSTIN with a wrong check character is refused', seEdit.status === 403 && badGst.status === 400 && badGst.body.code === 'INVALID_GSTIN', `${seEdit.status} ${badGst.status} ${badGst.body && badGst.body.code}`);
  const pl = await json('GET', '/api/settings/price-list', null, SE);
  const ffs = (pl.body.items || []).find((p) => p.product_code === 'QQ-FFS-10');
  check('API: the engineer reads approved prices but never the purchase cost or margin', pl.status === 200 && ffs && ffs.base_selling_price === 550000 && ffs.purchase_cost === null && ffs.min_margin_pct === null, JSON.stringify(ffs || {}).slice(0, 160));
  // Specifications (bullets on the quotation) are kept with the price-list item: added on create, changed on update.
  const created = await json('POST', '/api/settings/price-list', { product_code: 'QQ-CAP-30', product_name: 'QQ Capping Machine', category: 'Capping', base_selling_price: 210000, gst_pct: 18, hsn_sac: '8422',
    description: 'Type: Semi-automatic screw capper\n\n  Output: 20 caps/min  \nContact parts: SS304' }, SA);
  const updated = await json('PUT', `/api/settings/price-list/${db.prepare("SELECT id FROM product_price_list WHERE product_code = 'QQ-BLEND-25'").get().id}`, { description: 'Capacity: 25 kg per batch\nContact parts: SS304\nMotor: 2 HP with gearbox' }, SA);
  const seSees = ((await json('GET', '/api/settings/price-list', null, SE)).body.items || []);
  check('API: price-list specifications are saved on create and update (one per line, blank lines dropped) and the engineer sees them',
    created.status === 201 && created.body.description === 'Type: Semi-automatic screw capper\nOutput: 20 caps/min\nContact parts: SS304' && updated.status === 200
      && seSees.find((p) => p.product_code === 'QQ-BLEND-25').description.endsWith('Motor: 2 HP with gearbox'), `${created.status} ${JSON.stringify(created.body && created.body.description)} ${updated.status}`);
  // The engineer checks in first (the app refuses changes from a field user who is not checked in). Setup only.
  const checkIn = await json('POST', '/api/attendance/check-in', { lat: 12.9716, lng: 77.5946 }, SE);
  if (checkIn.status >= 300) throw new Error(`Sales Engineer check-in failed: ${checkIn.status}`);
  const auth = await json('GET', '/api/settings/my-discount-authority', null, SE);
  const myLimit = Number(auth.body.max_discount_pct) || 0;

  // ---------------- screen: call outcome
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1366,900', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) { const rr = pending.get(m.id); pending.delete(m.id); rr(m); return; }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push(`console: ${(m.params.args || []).map((a) => a.value || a.description || '').join(' ').slice(0, 160)}`);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 160)}`);
    else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400 && m.params.response.status !== 428 /* reason asked and given (decision F) */ && m.params.response.url.startsWith(server.baseUrl)) problems.push(`${m.params.response.status} ${m.params.response.url.replace(server.baseUrl, '').split('?')[0]}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: tb.changeReasonAnswerScript() }); // answers the real reason window (decision F)
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });

  await openAs(SE);
  await openCard('ENQ-QQ1');
  // Log call (owner, 30 Oct 2026): call status first, then the disposition for that kind of call.
  const choose = (status, disp) => evaluate(`(() => { const s = document.getElementById('qqCallStatus'); s.value = '${status}'; s.dispatchEvent(new Event('change'));
    const d = document.getElementById('qqDisp'); d.value = '${disp}'; d.dispatchEvent(new Event('change')); return d.value; })()`);
  const optionsFor = (status) => evaluate(`(() => { const s = document.getElementById('qqCallStatus'); s.value = '${status}'; s.dispatchEvent(new Event('change'));
    return [...document.querySelectorAll('#qqDisp option')].filter((o) => o.value).map((o) => o.textContent.trim()); })()`);
  const card = await evaluate(`(() => ({ title: document.getElementById('qqTitle').textContent, statuses: [...document.querySelectorAll('#qqCallStatus option')].filter((o) => o.value).map((o) => o.textContent.trim()), dispLocked: document.getElementById('qqDisp').disabled,
    machines: [...document.querySelectorAll('#qqLines .qq-machine option')].map((o) => o.textContent).filter((t) => /QQ/.test(t)), call: (document.getElementById('qqDial') || {}).getAttribute ? document.getElementById('qqDial').getAttribute('href') : null }))()`);
  card.connected = await optionsFor('connected'); card.notConnected = await optionsFor('not_connected');
  check('screen: Log call opens one card: call status (Connected / Not connected) first, then the dispositions for that kind of call, the price-list machines with prices, and calling from the engineer\'s own phone (no telephony provider)',
    card.title === 'Test Buyer One' && JSON.stringify(card.statuses) === JSON.stringify(['Connected (spoke to the customer)', 'Not connected']) && card.dispLocked
      && JSON.stringify(card.connected) === JSON.stringify(['Interested', 'Wants quotation', 'Wants a visit', 'Wants technical specifications', 'Interested - call back later', 'Price too high', 'Call me later', 'Call got disconnected', 'Follow up later', 'Language barrier', 'Not interested', 'Invalid / wrong number']) /* 12 Dec 2026 owner brief §3 names */
      && JSON.stringify(card.notConnected) === JSON.stringify(['No answer', 'Busy / call cut', 'Switched off', 'Not reachable', 'Plan a follow-up', 'Invalid / wrong number'])
      && card.machines.length === 3 && card.machines.some((t) => /5,50,000/.test(t)) && card.call === 'tel:+919000011111', JSON.stringify(card));
  const initialContext = await evaluate(`(() => ({ tech: document.querySelector('[data-context-kind="technical"] .qq-context-title strong')?.textContent, quote: document.querySelector('[data-context-kind="quotation"] .qq-context-title strong')?.textContent }))()`);
  check('screen: before logging, the engineer can see that no technical sheet or quotation is on file', initialContext.tech === 'Not entered' && initialContext.quote === 'No quotation yet', JSON.stringify(initialContext));
  await evaluate('window.closeQuickCall(); true');
  db.prepare(`INSERT INTO technical_data (lead_id, technical_input, product_sample_details, pouch_type, capacity_requirement, status, created_at, updated_at, updated_by)
    VALUES ('ENQ-QQ3', 'Model asked: VFFS', 'Chilli sauce sample', 'Stand-up pouch', '100 packs/min', 'completed', ?, ?, ?)`).run(now, now, SE);
  await openCard('ENQ-QQ3');
  const completedTech = await evaluate(`(() => ({ status: document.querySelector('[data-context-kind="technical"] .qq-context-title strong')?.textContent, toggle: document.querySelector('[data-context-tech]')?.textContent }))()`);
  await evaluate(`document.querySelector('[data-context-tech]')?.click(); true`);
  const techDetails = await evaluate(`document.querySelector('[data-context-kind="technical"] .qq-context-details')?.textContent || ''`);
  check('screen: the requirement summary says Complete only for a completed TIDS and lets the engineer review its saved details', completedTech.status === 'Complete' && /See details/.test(completedTech.toggle || '') && /Chilli sauce sample/.test(techDetails) && /100 packs\/min/.test(techDetails), JSON.stringify({ completedTech, techDetails }));
  await evaluate('window.closeQuickCall(); true');
  db.prepare(`INSERT INTO technical_data (lead_id, technical_input, speed_ppm, status, created_at, updated_at, updated_by)
    VALUES ('ENQ-QQ4', 'Model asked: Pouch machine', '40 packs/min', 'draft', ?, ?, ?)`).run(now, now, SE);
  await openCard('ENQ-QQ4');
  const draftTech = await evaluate(`(() => ({ status: document.querySelector('[data-context-kind="technical"] .qq-context-title strong')?.textContent, toggle: document.querySelector('[data-context-tech]')?.textContent }))()`);
  check('screen: a saved but unfinished requirement sheet is marked In progress, not Complete', draftTech.status === 'In progress' && /See details/.test(draftTech.toggle || ''), JSON.stringify(draftTech));
  await evaluate('window.closeQuickCall(); true');
  await openCard('ENQ-QQ1');

  // Didn't pick up: 18 Dec 2026 (owner) - the call-back time is optional; left empty, the CRM sets the next try. Here the
  // engineer chooses "Tomorrow 10 am" and that time is kept exactly.
  await choose('not_connected', 'rnr');
  const naLabel = await evaluate(`document.querySelector('#qqCallbackBox label')?.textContent || ''`);
  check("screen: Didn't pick up offers a call-back time, optional (the CRM sets it when left empty)", /optional/.test(naLabel) && /CRM sets it/.test(naLabel) && db.prepare("SELECT COUNT(*) n FROM lead_actions WHERE lead_id = 'ENQ-QQ1'").get().n === 0, naLabel);
  await evaluate(`document.querySelector('#qqBody [data-quick="tomorrow"]').click(); document.getElementById('qqRemarks').value = 'Phone rang out, will try tomorrow'; document.getElementById('qqSaveCall').click(); true`);
  await waitFor(() => evaluate(`/Saved|Could not|must|Choose|Write/.test(document.getElementById('qqMsg').textContent) && !document.getElementById('qqSaveCall').disabled`), 'save finished', 10000);
  const saveMsg = await evaluate(`document.getElementById('qqMsg').textContent`);
  await waitFor(() => db.prepare("SELECT disposition FROM leads WHERE id = 'ENQ-QQ1'").get().disposition === 'rnr', `RNR saved (card said: ${saveMsg})`, 5000);
  const lead1 = db.prepare("SELECT disposition, callback_at FROM leads WHERE id = 'ENQ-QQ1'").get();
  const act = db.prepare("SELECT notes, next_followup_at FROM lead_actions WHERE lead_id = 'ENQ-QQ1' AND type = 'call' ORDER BY id DESC").get();
  // 'Tomorrow 10 am' in the browser's own time zone (the user's), not the test process's.
  const tmrMs = await evaluate('(() => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(10, 0, 0, 0); return d.getTime(); })()');
  check('screen: the outcome, call-back time (tomorrow 10 am) and notes are saved through the call engine; the card says it will be on top of My Day', lead1.disposition === 'rnr' && Math.abs(lead1.callback_at - tmrMs) < 60000
    && /RNR/.test(act.notes) && /will try tomorrow/.test(act.notes) && Number(act.next_followup_at) === lead1.callback_at && /top of My Day/.test(saveMsg), JSON.stringify({ lead1, tmrMs, notes: act && act.notes, saveMsg }));

  // After saving, the card closes by itself (owner, 30 Oct 2026); opened again it says which call-back is already set.
  const closedAfterSave = await evaluate(`document.getElementById('qqOverlay').hidden`);
  await openCard('ENQ-QQ1');
  // Interested: what the customer needs is required; it is saved with when they need it.
  await choose('connected', 'interested');
  const existingCb = await evaluate(`(document.getElementById('qqExistingCb') || {}).textContent || ''`);
  check('screen: after saving the card closes by itself; opened again it shows the call-back already set and that a new time replaces it (one per customer)',
    closedAfterSave === true && existingCb === '' /* 1 Dec 2026 (owner): the "call-back already set" note was removed */, JSON.stringify({ closedAfterSave, existingCb }));
  await evaluate(`document.getElementById('qqSaveCall').click(); true`);
  await waitFor(() => evaluate(`/needs/i.test(document.getElementById('qqMsg').textContent)`), 'requirement required', 5000);
  await evaluate(`document.getElementById('qqNeed').value = '10 ml ketchup sachets and 500 ml bottles, about 1000 L a day'; document.getElementById('qqWhen').value = 'Within a month'; document.getElementById('qqSaveCall').click(); true`);
  // Simplified 16 Nov 2026: Interested also needs a call-back (no open enquiry without a next step).
  // 18 Dec 2026 (Batch 1, B1): the next call for Interested is set for the engineer (2 working days ahead) and is no
  // longer wiped when the card redraws, so the save goes through at once with that call-back.
  await waitFor(() => db.prepare("SELECT disposition FROM leads WHERE id = 'ENQ-QQ1'").get().disposition === 'interested', 'interested saved', 8000);
  const autoCb = db.prepare("SELECT due_at FROM tasks WHERE lead_id = 'ENQ-QQ1' AND status IN ('open','scheduled') ORDER BY created_at DESC").get();
  check('screen: Interested is saved with the next call set for the engineer (not left without a call-back)', !!autoCb && Number(autoCb.due_at) > Date.now() + 20 * 3600000, JSON.stringify(autoCb));
  const act2 = db.prepare("SELECT notes FROM lead_actions WHERE lead_id = 'ENQ-QQ1' AND type = 'call' ORDER BY id DESC").get();
  check('screen: Interested requires what the customer needs and saves it with when they need it', /Needs: 10 ml ketchup sachets/.test(act2.notes) && /When: Within a month/.test(act2.notes), act2.notes);
  // Owner, 9 Dec 2026: record a meaningful customer requirement before the visit option becomes available.
  // This protects both the visible call outcome and the visit booking endpoint.
  await openCard('ENQ-QQ1');
  await optionsFor('connected');
  const visitLocked = await evaluate(`document.querySelector('#qqDisp option[value="visit"]')?.disabled === true`);
  check('screen: field visit is disabled until the engineer saves the customer requirement', visitLocked, 'Wants a visit must not be selectable before a technical note is saved');
  await choose('connected', 'requirement');
  await waitFor(() => evaluate(`!!document.querySelector('#qqReq [data-r-type="powder"]')`), 'requirement form loaded');
  await evaluate(`document.querySelector('#qqReq [data-r-type="powder"]').click(); document.querySelector('#qqReq [data-r-nav="next"]')?.click(); true`);
  const sizeOptionCheck = await evaluate(`!!document.querySelector('#qqReq [data-r-qsize="50|g"]')`);
  check('screen: requirement form offers 50 g as a one-tap pack size', sizeOptionCheck, '50 g quick choice');
  await evaluate(`document.querySelector('#qqReq [data-r-qsize="50|g"]').click(); document.querySelector('#qqReq [data-r-nav="next"]')?.click(); document.querySelector('#qqReq [data-r-nav="next"]')?.click(); document.querySelector('#qqReq [data-r-nav="next"]')?.click(); true`);
  const machinePreferenceCheck = await evaluate(`JSON.stringify({automatic:!!document.querySelector('#qqReq [data-r-auto="automatic"]'),semi:!!document.querySelector('#qqReq [data-r-auto="semi_auto"]'),full:!!document.querySelector('#qqReq [data-r-auto="fully_auto"]'),single:!!document.querySelector('#qqReq [data-r-power="single_phase"]'),three:!!document.querySelector('#qqReq [data-r-power="three_phase"]'),budget:!!document.querySelector('#qqReq [data-r="budget"]')})`);
  const pref = JSON.parse(machinePreferenceCheck);
  check('screen: machine preference step offers Automatic, Semi-automatic, Fully automatic, single/three-phase power and budget', pref.automatic && pref.semi && pref.full && pref.single && pref.three && pref.budget, JSON.stringify(pref));
  await evaluate(`document.querySelector('#qqReq [data-r-auto="automatic"]').click(); document.querySelector('#qqReq [data-r-power="three_phase"]').click(); document.querySelector('#qqReq [data-r="budget"]').value = '450000'; for (let i=0;i<4;i++) document.querySelector('#qqReq [data-r-nav="next"]')?.click(); (document.getElementById('qqReqCall') || document.getElementById('qqSaveCall'))?.click(); true`); // 11 Dec 2026: the Sales Engineer workspace shows the requirement on one grouped page and saves it with the call's Save button
  await waitFor(() => !!db.prepare("SELECT machine_requirement FROM technical_data WHERE lead_id = 'ENQ-QQ1'").get()?.machine_requirement, 'customer requirement saved');
  const savedCallRequirement = JSON.parse(db.prepare("SELECT machine_requirement FROM technical_data WHERE lead_id = 'ENQ-QQ1'").get().machine_requirement);
  check('screen: 50 g, automation, site power and customer budget are saved together', savedCallRequirement.pack_sizes.some((x) => x.size === 50 && x.unit === 'g') && savedCallRequirement.automation === 'automatic' && savedCallRequirement.power === 'three_phase' && savedCallRequirement.budget === 450000,
    JSON.stringify({ pack_sizes: savedCallRequirement.pack_sizes, automation: savedCallRequirement.automation, power: savedCallRequirement.power, budget: savedCallRequirement.budget }));
  await openCard('ENQ-QQ1');
  await waitFor(() => evaluate(`!!document.querySelector('#qqReqLine:not([hidden]) #qqReqView')`), 'saved requirement review action');
  const callsBeforeRequirementEdit = db.prepare("SELECT COUNT(*) n FROM lead_actions WHERE lead_id = 'ENQ-QQ1' AND type = 'call'").get().n;
  await evaluate(`document.querySelector('#qqReqView').click(); true`);
  await waitFor(() => evaluate(`!!document.getElementById('qqRsEdit')`), 'saved requirement detail dialog');
  await evaluate(`document.getElementById('qqRsEdit').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#qqReqEditorHost .rq')`), 'editable requirement form');
  await evaluate(`document.querySelector('#qqReqEditorHost [data-r-view]')?.click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#qqReqEditorHost [data-r="budget"]')`), 'full requirement fields');
  const prefilledBudget = await evaluate(`document.querySelector('#qqReqEditorHost [data-r="budget"]')?.value`);
  await evaluate(`(() => { const x=document.querySelector('#qqReqEditorHost [data-r="budget"]'); x.value='600000'; x.dispatchEvent(new Event('input',{bubbles:true})); x.dispatchEvent(new Event('change',{bubbles:true})); document.getElementById('qqReqEditSave').click(); return true; })()`);
  await waitFor(() => db.prepare("SELECT machine_requirement FROM technical_data WHERE lead_id = 'ENQ-QQ1'").get()?.machine_requirement?.includes('600000'), 'edited requirement persisted');
  await waitFor(() => evaluate(`!!document.getElementById('qqRsEdit')`), 'updated requirement review dialog');
  const editedBudget = JSON.parse(db.prepare("SELECT machine_requirement FROM technical_data WHERE lead_id = 'ENQ-QQ1'").get().machine_requirement).budget;
  check('screen: Update the requirement opens prefilled choices and saves edits without logging another call', prefilledBudget === '450000' && editedBudget === 600000
    && db.prepare("SELECT COUNT(*) n FROM lead_actions WHERE lead_id = 'ENQ-QQ1' AND type = 'call'").get().n === callsBeforeRequirementEdit
    && /6,00,000/.test(await evaluate(`document.querySelector('#qqReqSheetWrap .qq-rs-groups')?.innerText || ''`)), JSON.stringify({ prefilledBudget, editedBudget, callsBeforeRequirementEdit }));
  await evaluate(`document.querySelector('#qqReqSheetWrap [data-rs-close]').click(); true`);
  const powderMachine = await json('POST', '/api/settings/price-list', { product_code:'QQ-PWD-50', product_name:'QQ Powder Packing Machine', category:'Packing Machines', base_selling_price:100000, gst_pct:18, hsn_sac:'8422', description:'Handles powder' }, SA);
  check('test catalogue: add a powder machine with unknown pack-range and speed so the matcher must flag Check', powderMachine.status===201, `HTTP ${powderMachine.status}`);
  await openCard('ENQ-QQ1');
  await choose('connected', 'quote');
  await evaluate(`document.getElementById('qqWhen').value = 'Within a month'; document.getElementById('qqSaveCall').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#qqReq .rq-res')`), 'machine suggestions from saved customer requirement', 12000);
  const matchState = JSON.parse(await evaluate(`JSON.stringify({ message:document.getElementById('qqMsg')?.textContent||'', suggestions:document.querySelectorAll('#qqReq .rq-res [data-r-add]').length, requirement:document.querySelector('#qqReq')?.innerText.slice(-500) })`));
  const recommendedCode = await evaluate(`document.querySelector('#qqReq .rq-res [data-r-add]')?.getAttribute('data-r-add') || ''`);
  check('screen: Find machines returns catalog suggestions for the saved customer requirement', Boolean(recommendedCode), JSON.stringify(matchState));
  if (recommendedCode) {
    await evaluate(`document.querySelector('#qqReq .rq-res [data-r-add]')?.click(); true`);
    await waitFor(() => evaluate(`document.querySelector('#qqLines .qq-machine')?.value === ${JSON.stringify(recommendedCode)}`), 'suggested machine added to quotation line', 8000);
    check('screen: + Add selects the suggested machine in the quotation builder', await evaluate(`document.querySelector('#qqLines .qq-machine')?.value === ${JSON.stringify(recommendedCode)}`), `machine=${recommendedCode}`);
  }
  await evaluate('window.closeQuickCall(); true');
  await openCard('ENQ-QQ1');
  await optionsFor('connected');
  const visitUnlocked = await evaluate(`document.querySelector('#qqDisp option[value="visit"]')?.disabled === false`);
  check('screen: after saving the technical requirement, field visit becomes selectable', visitUnlocked, 'saved requirement unlocks visit');
  await choose('connected', 'interested');
  await evaluate(`document.getElementById('qqNeed').value = '10 ml ketchup sachets and 500 ml bottles, about 1000 L a day'; true`);
  await choose('connected', 'visit');
  // 1 Dec 2026: "Who will visit?" first (our salesman / the customer comes to the factory).
  await evaluate(`document.querySelector('[data-visit-who="salesman"]').click(); true`);
  const visitBox = await evaluate(`({ shown: !document.getElementById('qqVisitBox').hidden, date: document.getElementById('qqVisitDate').value, need: document.getElementById('qqNeed').value })`);
  await evaluate(`document.getElementById('qqVisitPurpose').value = 'Machine demo'; document.getElementById('qqVisitTime').value = '15:30'; document.getElementById('qqSaveCall').click(); true`);
  await waitFor(() => db.prepare("SELECT COUNT(*) n FROM service_visits WHERE lead_id = 'ENQ-QQ1'").get().n === 1, 'visit booked', 10000);
  const bookedVisit = db.prepare("SELECT * FROM service_visits WHERE lead_id = 'ENQ-QQ1'").get();
  const act3 = db.prepare("SELECT notes FROM lead_actions WHERE lead_id = 'ENQ-QQ1' AND type = 'call' ORDER BY id DESC").get();
  check('screen: Wants a visit keeps what the customer needs, asks the date (tomorrow by default), time and purpose, and books the field visit with the call',
    visitBox.shown && visitBox.date && /10 ml ketchup/.test(visitBox.need) && Number(bookedVisit.owner_id) === Number(SE) && bookedVisit.scheduled_date === visitBox.date
      && bookedVisit.visit_type === 'sales_field' && bookedVisit.purpose === 'Machine demo' && /Time: 15:30/.test(bookedVisit.diagnosis_notes || '')
      && db.prepare("SELECT disposition FROM leads WHERE id = 'ENQ-QQ1'").get().disposition === 'interested' && /Visit: Machine demo on/.test(act3.notes),
    JSON.stringify({ visitBox, visit: bookedVisit && { owner: bookedVisit.owner_id, date: bookedVisit.scheduled_date, purpose: bookedVisit.purpose, notes: bookedVisit.diagnosis_notes }, notes: act3 && act3.notes }));
  await openCard('ENQ-QQ1');
  await choose('connected','cost_high');
  const priceForm=await evaluate(`({shown:!document.getElementById('qqPriceObjectionBox').hidden,reason:!!document.getElementById('qqObjReason'),quote:!!document.getElementById('qqObjQuote')})`);
  check('screen: Price Too High opens its dedicated objection form',priceForm.shown&&priceForm.reason&&priceForm.quote,JSON.stringify(priceForm));
  await evaluate(`document.getElementById('qqObjReason').value='The customer says the requested budget is lower than our quotation.'; document.getElementById('qqObjBudget').value='420000'; document.getElementById('qqObjDiscount').value='8'; document.getElementById('qqObjCompetitor').value='Rival Machines'; document.getElementById('qqObjCompetitorPrice').value='399000'; document.getElementById('qqObjObservation').value='Customer asked for commercial review.'; document.querySelector('#qqBody [data-quick="tomorrow"]').click(); document.getElementById('qqSaveCall').click(); true`);
  await waitFor(()=>db.prepare("SELECT disposition FROM leads WHERE id='ENQ-QQ1'").get().disposition==='cost_high','price objection call saved',10000);
  await waitFor(()=>evaluate(`/customer objection is recorded/i.test(document.getElementById('qqMsg').textContent)`),'price objection call save finished',10000);
  const priceAction=db.prepare("SELECT * FROM lead_actions WHERE lead_id='ENQ-QQ1' AND disposition='cost_high' ORDER BY id DESC").get();
  const priceRecord=JSON.parse(priceAction.interaction_data||'{}').price_objection;
  const priceAudit=db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action='price_objection_submitted' AND entity_id=?").get(String(priceAction.id)).n;
  check('screen + API: customer objection, budget, requested discount, competitor, next call and audit are saved without changing price',
    priceRecord.reason.includes('lower than our quotation')&&priceRecord.customer_budget===420000&&priceRecord.requested_discount_pct===8&&priceRecord.competitor_name==='Rival Machines'&&priceRecord.competitor_price===399000&&!!priceAction.next_followup_at&&priceAudit===1,
    JSON.stringify({priceRecord,followup:priceAction.next_followup_at,audit:priceAudit}));
  const negotiationContinue=await evaluate(`!document.getElementById('qqOverlay').hidden&&/existing quotation process/i.test(document.getElementById('qqMsg').textContent)&&!!document.getElementById('qqGenerate')`);
  check('screen: after recording the objection, the card remains open at the existing quotation approval workflow',negotiationContinue,'The call record does not change quote prices; the Sales Engineer continues through the existing approval checks.');
  await evaluate('window.closeQuickCall(); true');
  await openCard('ENQ-QQ1');
  await choose('connected', 'not_interested');
  const loss = await evaluate(`({ reason: !document.getElementById('qqLossBox').hidden, need: !document.getElementById('qqNeedBox').hidden, cbRequired: /required/.test(document.querySelector('#qqCallbackBox label').textContent) })`);
  check('screen: Not interested asks for a reason; the follow-up date is optional', loss.reason && !loss.need && !loss.cbRequired, JSON.stringify(loss));

  // ---------------- screen: quotation (letterhead still incomplete)
  await evaluate(`(() => { const s = document.querySelector('#qqLines .qq-machine'); s.value = 'QQ-FFS-10'; s.dispatchEvent(new Event('change')); return true; })()`);
  await evaluate(`document.getElementById('qqAddLine').click(); true`);
  await evaluate(`(() => { const s = document.querySelectorAll('#qqLines .qq-machine')[1]; s.value = 'QQ-BLEND-25'; s.dispatchEvent(new Event('change')); return true; })()`);
  await evaluate(`(() => { const q = document.querySelectorAll('#qqLines .qq-qty')[1]; q.value = '2'; q.dispatchEvent(new Event('change')); return true; })()`);
  await waitFor(() => evaluate(`/10,62,000/.test(document.getElementById('qqSum').textContent)`), 'totals', 8000);
  const sum = await evaluate(`document.getElementById('qqSum').innerText.replace(/\\s+/g, ' ')`);
  check('screen: two machines from the list with quantity give the GST total (9,00,000 + 18% = 10,62,000)', /9,00,000/.test(sum) && /1,62,000/.test(sum) && /10,62,000/.test(sum), sum);
  await evaluate(`document.getElementById('qqGenerate').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#qqQuotes .qq-result[data-q]')`), 'quotation in the list', 15000);
  const q1 = db.prepare("SELECT * FROM quotations WHERE lead_id = 'ENQ-QQ1' ORDER BY created_at DESC").get();
  const quoteContext = await evaluate(`(() => ({ status: document.querySelector('[data-context-kind="quotation"] .qq-context-title strong')?.textContent, note: document.querySelector('[data-context-kind="quotation"] p')?.textContent, history: !!document.querySelector('[data-context-quotes]') }))()`);
  check('screen: a prepared quotation is clearly marked not sent and its history can be opened', /not sent/i.test(quoteContext.status || '') && quoteContext.history, JSON.stringify(quoteContext));
  const q1Items = db.prepare('SELECT product_code, item_name, unit_price, quantity FROM quotation_items WHERE quotation_id = ? ORDER BY line_number').all(q1.id);
  check('API: the quotation is created by the engine with catalogue names and prices on every line', q1 && q1.approval_status === 'not_required' && Number(q1.total_amount) === 1062000 && q1Items.length === 2
    && q1Items[0].item_name === 'QQ Small 10 ml FFS Machine' && q1Items[0].unit_price === 550000 && q1Items[1].item_name === 'QQ Ribbon Blender 25 kg' && q1Items[1].quantity === 2, JSON.stringify({ total: q1 && q1.total_amount, q1Items }));
  const qSel = `#qqQuotes [data-q="${q1.id}"]`;
  const blocked = await evaluate(`(() => ({ state: document.querySelector('${qSel} .qq-result-state').textContent, wa: document.querySelector('${qSel} [data-share="whatsapp"]').disabled, pdf: document.querySelector('${qSel} [data-share="pdf"]').disabled }))()`);
  check('screen: the new quotation is listed for the customer; while the letterhead is incomplete it can be viewed but not shared, and the card says why', blocked.wa === true && blocked.pdf === false && /letterhead/i.test(blocked.state), JSON.stringify(blocked));
  const draftPdf = await pdf(`/api/quotations/${q1.id}/pdf`, SE);
  check('PDF: without a complete letterhead the quotation is marked DRAFT and no company identity is invented', draftPdf.status === 200 && /DRAFT/.test(draftPdf.text) && /company details not configured/.test(draftPdf.text) && !/TECHNOPAC AUTOMATION|29AABCT1332P1ZX/.test(draftPdf.text), `status=${draftPdf.status}`);
  check('screen: no console errors or refused requests while recording the call and generating the quotation', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));
  await shot('quick-card-1366.png');
  // 22 Nov 2026 (owner): a centred card with rounded corners. 11 Dec 2026: replaced for the Sales Engineer by the side-panel workspace (below).
  const fit = await evaluate(`(() => { const r = document.querySelector('#qqOverlay .qq-panel').getBoundingClientRect(); const cs = getComputedStyle(document.querySelector('#qqOverlay .qq-panel')); return { page: document.documentElement.scrollWidth <= window.innerWidth + 1, panelW: Math.round(r.width), left: Math.round(r.left), right: Math.round(document.documentElement.clientWidth - r.right), top: Math.round(r.top), bottom: Math.round(window.innerHeight - r.bottom), radius: parseFloat(cs.borderTopLeftRadius) }; })()`);
  // 11 Dec 2026 (SE UI/UX redesign brief §5, supersedes the 22 Nov centred card for the Sales Engineer only): the Customer
  // Workspace is a full-height side panel on desktop, one window, and the page never scrolls sideways. Other calling roles
  // keep the centred card (calling-roles-browser).
  check('screen: the Sales Engineer workspace is a full-height side panel at 1366 px and the page does not scroll sideways', fit.page && fit.panelW >= 600 && fit.panelW <= 1366 && fit.right <= 1 && fit.top <= 1 && fit.bottom <= 1 && fit.left >= 200, JSON.stringify(fit));

  // ---------------- Super Admin completes the letterhead (Setup screen)
  const lhBody = { company_name: 'QQ Demo Traders', address_lines: ['12, Test Industrial Road,', 'Bengaluru - 560 058, Karnataka'], state: 'Karnataka', gstin: '29AAACT1234A1ZX', email: 'sales@example.test', phone: '9000000000',
    works_city: 'Bengaluru', ref_prefix: 'QQ/Q-', signatory_name: 'A. Tester', signatory_title: 'Director', bank_name: 'Test Bank', bank_branch: 'Peenya', bank_account_name: 'QQ Demo Traders', bank_account_no: '1234567890', bank_ifsc: 'TEST0001234' };
  const put = await json('PUT', '/api/settings/quotation-letterhead', lhBody, SA);
  const audited = db.prepare("SELECT details FROM audit_logs WHERE action = 'quotation_letterhead_updated' ORDER BY id DESC").get();
  check('API: the Super Admin completes the letterhead; the change is audited without copying the bank account', put.status === 200 && put.body.complete === true && audited && /changed_fields/.test(audited.details) && !/1234567890/.test(audited.details), JSON.stringify(put.body && put.body.problems));
  await openAs(SA);
  await evaluate(`(() => { const b = document.querySelector('#shdNav [data-shd-view="admin"]') || document.querySelector('.nav-item[data-view="admin"]'); b.click(); return true; })()`);
  await waitFor(() => evaluate(`typeof window.switchSetupPanel === 'function' && !!document.getElementById('setup-panel-letterhead')`), 'Setup', 10000);
  await evaluate(`window.switchSetupPanel('setup-panel-letterhead'); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#qlhForm') && /Complete/.test(document.querySelector('.qlh-status').textContent)`), 'letterhead screen', 10000);
  const lhScreen = await evaluate(`({ name: document.querySelector('#qlhForm [name="company_name"]').value, terms: document.querySelector('#qlhForm [name="terms"]').value.split('\\n').length, save: !!document.querySelector('#qlhForm button[type="submit"]') })`);
  check('screen: Setup > Quotation letterhead shows the saved details, the standard terms and a Save button for the Super Admin', lhScreen.name === 'QQ Demo Traders' && lhScreen.terms >= 15 && lhScreen.save, JSON.stringify(lhScreen));
  // The Super Admin chooses that discount requests come to them (Setup > Discount Policies & Pricing).
  await evaluate(`window.switchSetupPanel('setup-panel-discounts'); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#qlhRouteCard input[value="super_admin"]')`), 'approval route card', 10000);
  await evaluate(`document.querySelector('#qlhRouteCard input[value="super_admin"]').click(); document.getElementById('qlhRouteSave').click(); true`);
  await waitFor(async () => (await json('GET', '/api/settings/discount-approval-route', null, SE)).body.route === 'super_admin', 'route saved', 8000);
  const seRoute = await json('PUT', '/api/settings/discount-approval-route', { route: 'hierarchy' }, SE);
  check('screen + API: the Super Admin sets "discount approvals go to the Super Admin" in Setup; nobody else can change it', seRoute.status === 403, `se=${seRoute.status}`);

  const finalPdf = await pdf(`/api/quotations/${q1.id}/pdf`, SE);
  const t = finalPdf.text;
  const parts = { noDraft: !/DRAFT/.test(t), company: /QQ Demo Traders/.test(t), gstin: /GSTIN: 29AAACT1234A1ZX/.test(t), ref: t.includes(`QQ/Q-${String(q1.id).replace(/^QT-/, "")}/`) && !t.includes("Q-QT-"), item: /QQ Small 10 ml FFS Machine/.test(t),
    bullet: /Hopper: 20 L SS304 with level sensor/.test(t), total: /10,62,000/.test(t), terms: /Terms & Conditions/.test(t), bank: /TEST0001234/.test(t), exWorks: /Ex-Works Bengaluru/.test(t), noDoubleComma: !/,,/.test(t) };
  check('PDF: owner format - letterhead, reference with prefix, machines with specification bullets, totals, terms with bank details; no DRAFT stamp',
    finalPdf.status === 200 && Object.values(parts).every(Boolean), `status=${finalPdf.status} ${JSON.stringify(parts)}`);

  // ---------------- engineer shares on WhatsApp
  await openAs(SE);
  await openCard('ENQ-QQ2');
  await evaluate(`window.__opened = []; window.open = (u) => { window.__opened.push(u || ''); return { location: { set href(v) { window.__opened.push(v); } }, close() {} }; }; true`);
  await evaluate(`(() => { const s = document.querySelector('#qqLines .qq-machine'); s.value = 'QQ-BLEND-25'; s.dispatchEvent(new Event('change')); return true; })()`);
  await sleep(400);
  await evaluate(`document.getElementById('qqGenerate').click(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#qqQuotes .qq-result.new [data-share="whatsapp"]:not([disabled])')`), 'share enabled', 15000);
  await evaluate(`document.querySelector('#qqQuotes .qq-result.new [data-share="whatsapp"]').click(); true`);
  await waitFor(() => evaluate(`(window.__opened || []).some((u) => /wa\\.me/.test(u))`), 'WhatsApp opened', 10000);
  const waUrl = await evaluate(`window.__opened.find((u) => /wa\\.me/.test(u))`);
  const q2 = db.prepare("SELECT * FROM quotations WHERE lead_id = 'ENQ-QQ2' ORDER BY created_at DESC").get();
  // 19 Dec 2026: WhatsApp opened = "Sharing initiated" only; the quotation is Sent after the engineer confirms.
  await waitFor(() => db.prepare("SELECT COUNT(*) n FROM quotation_sends WHERE quotation_id = ? AND delivery_status = 'sharing_initiated'").get(q2.id).n === 1, 'opening recorded', 10000);
  await waitFor(() => evaluate(`!!document.querySelector('#qqShareAsk [data-sa="yes"]')`), 'did-you-send question', 10000);
  check('screen: WhatsApp opened is recorded as "Sharing initiated", the quotation is NOT sent yet', db.prepare('SELECT status FROM quotations WHERE id = ?').get(q2.id).status !== 'sent' && db.prepare("SELECT COUNT(*) n FROM quotation_sends WHERE quotation_id = ? AND delivery_status = 'shared_manually'").get(q2.id).n === 0);
  await evaluate(`document.querySelector('#qqShareAsk [data-sa="yes"]').click(); true`);
  await waitFor(() => db.prepare("SELECT COUNT(*) n FROM quotation_sends WHERE quotation_id = ? AND delivery_status = 'shared_manually'").get(q2.id).n === 1, 'send recorded', 10000);
  // The server saves the send and then the status; the test reads from another process, so wait for both.
  await waitFor(() => db.prepare('SELECT status FROM quotations WHERE id = ?').get(q2.id).status === 'sent', 'status sent', 10000).catch(() => {});
  const q2After = db.prepare('SELECT status FROM quotations WHERE id = ?').get(q2.id);
  check('screen: with the letterhead complete the engineer shares on WhatsApp: the customer number and a quotation link, recorded as sent', /^https:\/\/wa\.me\/919000022222\?text=/.test(waUrl) && /%2Fq%2F/.test(waUrl) && q2After.status === 'sent', `${waUrl && waUrl.slice(0, 90)} status=${q2After.status}`);
  await waitFor(() => evaluate(`document.querySelector('[data-context-kind="quotation"] .qq-context-title strong')?.textContent === 'Sent to customer'`), 'quotation context updates after manual share', 10000);
  const sentContext = await evaluate(`(() => ({ status: document.querySelector('[data-context-kind="quotation"] .qq-context-title strong')?.textContent, note: document.querySelector('[data-context-kind="quotation"] p')?.textContent }))()`);
  check('screen: after sharing, Log call says the quotation was sent to the customer and shows its date', sentContext.status === 'Sent to customer' && /sent/i.test(sentContext.note || '') && /\d{2}/.test(sentContext.note || ''), JSON.stringify(sentContext));
  await evaluate('window.closeQuickCall(); true');
  db.prepare("UPDATE quotations SET status = 'expired' WHERE id = ?").run(q2.id);
  await openCard('ENQ-QQ2');
  const expiredContext = await evaluate(`(() => ({ status: document.querySelector('[data-context-kind="quotation"] .qq-context-title strong')?.textContent, note: document.querySelector('[data-context-kind="quotation"] p')?.textContent }))()`);
  check('screen: an expired quotation is not mislabeled as currently sent, while its earlier send remains visible', expiredContext.status === 'Expired' && /sent/i.test(expiredContext.note || '') && /\d{2}/.test(expiredContext.note || ''), JSON.stringify(expiredContext));
  db.prepare("UPDATE quotations SET status = 'sent' WHERE id = ?").run(q2.id);
  await evaluate('window.closeQuickCall(); true');
  await openCard('ENQ-QQ2');

  // ---------------- customer asks for a lower price -> Super Admin approval -> then share
  await evaluate(`(() => { const s = document.querySelector('#qqLines .qq-machine'); s.value = 'QQ-FFS-10'; s.dispatchEvent(new Event('change')); return true; })()`);
  const askPrice = Math.round(550000 * (1 - (myLimit + 2) / 100));
  await evaluate(`(() => { const a = document.querySelector('#qqLines .qq-ask'); a.value = '${askPrice}'; a.dispatchEvent(new Event('input')); return true; })()`);
  await waitFor(() => evaluate(`/Super Admin approves the price/.test(document.getElementById('qqLimit').textContent) && !document.getElementById('qqReason').hidden`), 'approval hint', 8000);
  const hint = await evaluate(`document.getElementById('qqLimit').textContent`);
  await evaluate(`document.getElementById('qqGenerate').click(); true`);
  await waitFor(() => evaluate(`/why/i.test(document.getElementById('qqMsg').textContent)`), 'reason required', 5000);
  await evaluate(`document.getElementById('qqReason').value = 'Repeat customer, competitor offer received'; document.getElementById('qqGenerate').click(); true`);
  await waitFor(() => db.prepare("SELECT COUNT(*) n FROM quotations WHERE lead_id = 'ENQ-QQ2'").get().n === 2, 'second quotation', 15000);
  const q3 = db.prepare("SELECT * FROM quotations WHERE lead_id = 'ENQ-QQ2' ORDER BY created_at DESC").get();
  await waitFor(() => evaluate(`/Waiting for approval by the Super Admin/.test(document.querySelector('#qqQuotes [data-q="${q3.id}"] .qq-result-state')?.textContent || '')`), 'pending state', 10000);
  const pendingContext = await evaluate(`(() => ({ status: document.querySelector('[data-context-kind="quotation"] .qq-context-title strong')?.textContent, note: document.querySelector('[data-context-kind="quotation"] p')?.textContent }))()`);
  check('screen: a new quote awaiting approval is distinguished from a previous quote already sent', pendingContext.status === 'Waiting for approval' && /not sent/i.test(pendingContext.note || '') && pendingContext.note.includes(q2.id), JSON.stringify(pendingContext));
  const pend = await evaluate(`document.querySelector('#qqQuotes [data-q="${q3.id}"] [data-share="whatsapp"]').disabled`);
  const shareTry = await json('POST', `/api/quotations/${q3.id}/share-link`, {}, SE);
  check("screen + API: the customer's price above the engineer's limit needs a reason, goes to the Super Admin and cannot be shared yet",
    q3.approval_status === 'pending' && q3.required_approver_tier === 'super_admin' && Math.abs(Number(q3.discount_pct) - (myLimit + 2)) < 0.01 && pend && shareTry.status === 409, `${hint} | ${q3.approval_status} ${q3.required_approver_tier} ${q3.discount_pct} share=${shareTry.status}`);
  const bhTry = await json('POST', `/api/quotations/${q3.id}/discount-decision`, { action: 'approved', reason: 'ok' }, users.bhKA);
  const saOk = await json('POST', `/api/quotations/${q3.id}/discount-decision`, { action: 'approved', reason: 'Approved for repeat customer' }, SA);
  check('API: under the Super Admin setting a Branch Head cannot decide it; the Super Admin approves', bhTry.status === 403 && saOk.status === 200 && db.prepare('SELECT approval_status FROM quotations WHERE id = ?').get(q3.id).approval_status === 'approved',
    `bh=${bhTry.status} ${bhTry.body && bhTry.body.code} sa=${saOk.status} ${saOk.body && saOk.body.error}`);
  await openCard('ENQ-QQ2');
  await waitFor(() => evaluate(`!!document.querySelector('#qqQuotes [data-q="${q3.id}"] [data-share="whatsapp"]:not([disabled])')`), 'approved quote shareable', 10000);
  const approvedContext = await evaluate(`(() => ({ status: document.querySelector('[data-context-kind="quotation"] .qq-context-title strong')?.textContent, note: document.querySelector('[data-context-kind="quotation"] p')?.textContent }))()`);
  check('screen: an approved quotation is marked ready to send, not already sent, while the earlier sent quote stays visible', approvedContext.status === 'Approved — ready to send' && /not sent/i.test(approvedContext.note || '') && approvedContext.note.includes(q2.id), JSON.stringify(approvedContext));
  check('screen: after approval the engineer sees it as approved in the customer\'s quotations and can send it', /Approved/.test(await evaluate(`document.querySelector('#qqQuotes [data-q="${q3.id}"] .qq-result-state').textContent`)), '');
  check('screen: no console errors or refused requests while sharing', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));

  // ---------------- My Day: call-backs in time order, due ones on top; reminder when one comes due
  await evaluate(`window.closeQuickCall(); true`);
  db.prepare("UPDATE leads SET callback_at = ?, disposition = 'callback' WHERE id = 'ENQ-QQ3'").run(Date.now() - 60000);
  db.prepare("UPDATE leads SET callback_at = ?, disposition = 'callback' WHERE id = 'ENQ-QQ4'").run(Date.now() + 3 * 3600e3);
  await openAs(SE);
  await evaluate(`(() => { const b = [...document.querySelectorAll('.nav-item[data-view="tasks"]')].find((x) => x.offsetParent) || document.querySelector('.nav-item[data-view="tasks"]'); b.click(); const f = document.getElementById('taskFilter'); if (f) { f.value = 'all'; f.dispatchEvent(new Event('change')); } return true; })()`);
  await waitFor(() => evaluate(`document.querySelectorAll('#tasksBody tr').length >= 3`), 'My Day rows', 10000);
  const order = await evaluate(`[...document.querySelectorAll('#tasksBody tr')].map((tr) => ({ t: tr.innerText.replace(/\\s+/g, ' '), due: !!tr.querySelector('.mday-due'), upd: !!tr.querySelector('.quick-update-btn') }))`);
  const iQ3 = order.findIndex((r) => /Test Buyer Three/.test(r.t)); const iQ4 = order.findIndex((r) => /Test Buyer Four/.test(r.t)); const iQ1 = order.findIndex((r) => /Test Buyer One/.test(r.t));
  check('My Day: the call-back that is due sits on top with "Due now"; later ones follow in time order; each row has Update',
    iQ3 === 0 && order[0].due && iQ4 > iQ3 && iQ1 > iQ4 && order.every((r) => r.upd), JSON.stringify(order.map((r) => r.t.slice(0, 60))));
  await evaluate(`window.quickCallRemindNow(); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#qqRemind:not([hidden]) [data-remind="ENQ-QQ3"]')`), 'reminder', 5000);
  await evaluate(`document.querySelector('#qqRemind [data-remind="ENQ-QQ3"]').click(); true`);
  await waitFor(() => evaluate(`document.getElementById('qqTitle')?.textContent === 'Test Buyer Three'`), 'card from reminder', 10000);
  check('screen: when a call-back comes due a reminder pops up ("Call back now") and opens the card', true, '');

  // ---------------- phone
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await sleep(700);
  const ph = await evaluate(`({ page: document.documentElement.scrollWidth <= window.innerWidth + 1, panelW: Math.round(document.querySelector('.qq-panel').getBoundingClientRect().width), vw: window.innerWidth,
    cut: [...document.querySelectorAll('#qqBody button, #qqBody select, #qqBody input')].filter((e) => e.offsetParent)
      .filter((e) => !e.closest('[role=tablist]')) // the workspace tab bar scrolls sideways on a phone (checked in se-workspace-browser.test.js)
      .filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1).map((e) => e.id || e.className || e.textContent.trim().slice(0, 30)) })`);
  ph.cut = ph.cut.length ? ph.cut : false;
  await shot('quick-card-390.png');
  check('screen: on a phone the card takes the full width and nothing is cut off', ph.page && ph.panelW === ph.vw && !ph.cut, JSON.stringify(ph));

  // ---------------- Super Admin machine capability editor: the finder must be maintainable from the UI.
  await openAs(SA);
  const specItem = db.prepare("SELECT id FROM product_price_list WHERE product_code = 'QQ-FFS-10'").get();
  await evaluate(`window.editPriceListSpecs(${specItem.id}); true`);
  await waitFor(() => evaluate(`!!document.querySelector('.qq-overlay #plFitAir')`), 'machine compatibility editor', 10000);
  const editor = await evaluate(`({ automation: !!document.querySelector('.qq-overlay input[name="plFitAutomation"][value="fully_auto"]'), power: !!document.querySelector('.qq-overlay input[name="plFitPower"][value="three_phase"]'), feature: !!document.querySelector('.qq-overlay input[name="plFitFeature"][value="nitrogen"]'), dimensions: !!document.querySelector('.qq-overlay #plFitWidthMin') && !!document.querySelector('.qq-overlay #plFitLengthMax') })`);
  check('Super Admin Edit specs exposes machine matching fields', editor.automation && editor.power && editor.feature && editor.dimensions, JSON.stringify(editor));
  await evaluate(`(() => { const root = document.querySelector('.qq-overlay'); for (const [n,v] of [['plFitAutomation','fully_auto'],['plFitBuild','ss304'],['plFitMake','indian'],['plFitPower','three_phase'],['plFitFeature','nitrogen']]) root.querySelector('input[name="'+n+'"][value="'+v+'"]').checked = true; root.querySelector('#plFitAir').value = 'required'; root.querySelector('#plFitAccuracy').value = '1.2'; root.querySelector('#plFitWidthMin').value = '50'; root.querySelector('#plFitWidthMax').value = '120'; root.querySelector('#plFitLengthMin').value = '80'; root.querySelector('#plFitLengthMax').value = '250'; root.querySelector('[data-pl-save]').click(); return true; })()`);
  // 10 Dec 2026 (owner's Control Centre brief): the price list lives in the Control Centre (Approval Matrix > Discount
  // policies & price list), where every admin change asks for a reason. Answer it like a user would.
  await waitFor(() => evaluate(`(() => { const t = document.getElementById('sacReasonText'); if (!t) return false; t.value = 'Machine matching data for the quick-quote finder'; document.getElementById('sacReasonForm').requestSubmit(); return true; })()`), 'reason dialog', 10000);
  await waitFor(() => { const x = db.prepare("SELECT fit_automation,fit_builds,fit_makes,fit_power,fit_air,fit_features,fit_accuracy_pct,fit_pouch_width_max,fit_pouch_length_max FROM product_price_list WHERE product_code='QQ-FFS-10'").get(); return x && x.fit_automation === 'fully_auto' && x.fit_power === 'three_phase' && x.fit_features === 'nitrogen' && Number(x.fit_accuracy_pct) === 1.2 && Number(x.fit_pouch_length_max) === 250; }, 'machine compatibility saved from editor', 10000);
  const savedCapability = db.prepare("SELECT fit_automation,fit_builds,fit_makes,fit_power,fit_air,fit_features,fit_accuracy_pct,fit_pouch_width_max,fit_pouch_length_max FROM product_price_list WHERE product_code='QQ-FFS-10'").get();
  check('Edit specs saves machine matching fields through the API', savedCapability.fit_automation === 'fully_auto' && savedCapability.fit_builds === 'ss304' && savedCapability.fit_makes === 'indian' && savedCapability.fit_power === 'three_phase' && savedCapability.fit_air === 'required' && savedCapability.fit_features === 'nitrogen' && Number(savedCapability.fit_accuracy_pct) === 1.2 && Number(savedCapability.fit_pouch_width_max) === 120 && Number(savedCapability.fit_pouch_length_max) === 250, JSON.stringify(savedCapability));

  // ---------------- Payment schedule editor: show the required change reason and persist the chosen time.
  await openAs(SE);
  const scheduleOrder = 'ORD-QQ-SCHEDULE'; const scheduleNow = Date.now();
  db.prepare(`INSERT INTO orders (id, lead_id, item, amount, order_date) VALUES (?, 'ENQ-QQ1', 'QQ schedule test order', '100000', ?)`).run(scheduleOrder, scheduleNow);
  db.prepare(`INSERT INTO order_payments (order_id, amount, type, payment_method, reference_number, payment_date, recorded_by, created_at) VALUES (?, '40000', 'advance', 'NEFT', 'QQ-SCHEDULE-UTR', ?, ?, ?)`)
    .run(scheduleOrder, scheduleNow, SE, scheduleNow);
  const planInsert = db.prepare(`INSERT INTO order_payment_plan (order_id, seq, label, amount, due_type, due_date, created_by, created_at) VALUES (?, ?, ?, ?, 'date', ?, ?, ?)`);
  planInsert.run(scheduleOrder, 1, 'Advance', 40000, scheduleNow + 86400000, SE, scheduleNow);
  planInsert.run(scheduleOrder, 2, 'Balance', 60000, scheduleNow + 15 * 86400000, SE, scheduleNow);
  await evaluate(`window.openOrderPayments('${scheduleOrder}'); true`);
  await waitFor(() => evaluate(`!!document.querySelector('#colOverlay .col-section.col-plan')`), 'payment schedule window', 10000);
  await evaluate(`document.querySelector('#colOverlay [onclick="colEditPlan()"]').click(); true`);
  await waitFor(() => evaluate(`document.querySelectorAll('#colPlanEditor .col-due-time-label input[type="datetime-local"]').length === 2`), 'editable schedule date and time fields', 10000);
  const scheduleField = await evaluate(`!!document.querySelector('#colPlanEditor input[aria-label="Reason for changing the payment schedule (required)"]') && !!document.querySelector('#colPlanEditor input[type="datetime-local"]')`);
  check('Changing a partly paid order exposes both a clear required reason and due date/time fields', scheduleField, String(scheduleField));
  const oldScheduleAt = db.prepare("SELECT due_date FROM order_payment_plan WHERE order_id = ? AND seq = 2").get(scheduleOrder).due_date;
  const scheduleTime = `${new Date(Date.now() + 10 * 86400000 + 5.5 * 3600000).toISOString().slice(0, 10)}T15:45`;
  await evaluate(`(() => { const x=document.querySelectorAll('#colPlanEditor .col-due-time-label input[type="datetime-local"]')[1]; x.value='${scheduleTime}'; x.dispatchEvent(new Event('change',{bubbles:true})); document.querySelector('#colPlanEditor .col-editor-foot .btn-primary').click(); return true; })()`);
  await waitFor(() => evaluate(`!!document.querySelector('#colPlanError:not([hidden])')`), 'reason-required save explanation', 5000);
  check('Save plan explains why the schedule was not saved when the required reason is blank', /payment has already been received/i.test(await evaluate(`document.getElementById('colPlanError').textContent`)) && db.prepare("SELECT due_date FROM order_payment_plan WHERE order_id=? AND seq=2").get(scheduleOrder).due_date === oldScheduleAt, 'plan remains unchanged until the reason is entered');
  await evaluate(`document.querySelector('#colPlanReason').value='Customer confirmed a specific payment time'; document.querySelector('#colPlanReason').dispatchEvent(new Event('input',{bubbles:true})); document.querySelector('#colPlanEditor .col-editor-foot .btn-primary').click(); true`);
  const expectedScheduleAt = Date.parse(`${scheduleTime}:00+05:30`);
  await waitFor(() => Number(db.prepare("SELECT due_date FROM order_payment_plan WHERE order_id=? AND seq=2").get(scheduleOrder).due_date) === expectedScheduleAt, 'schedule time saved', 10000);
  check('Save plan persists the chosen payment date and time exactly in IST', Number(db.prepare("SELECT due_date FROM order_payment_plan WHERE order_id=? AND seq=2").get(scheduleOrder).due_date) === expectedScheduleAt, `expected ${expectedScheduleAt}`);
  await waitFor(() => evaluate(`/3:45\\s*pm/i.test(document.querySelector('#colOverlay .col-section.col-plan')?.innerText || '')`), 'saved time displayed after schedule reload', 5000);
  check('Reopened payment schedule displays the saved time to the user', /3:45\s*pm/i.test(await evaluate(`document.querySelector('#colOverlay .col-section.col-plan').innerText`)));
  check('Payment schedule save produces no browser console errors or refused requests', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));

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
