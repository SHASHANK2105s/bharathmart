'use strict';
// 18 Dec 2026 - Inside Sales <-> Sales Engineer connection, end to end, plus the three Sales Engineer corrections:
//   D2 missed first contacts, D3 one set of call figures on every screen, D4 a wrong number is not called until Inside Sales
//   confirms or corrects it. API + headless Chrome. ISOLATED disposable database, fictional customers, nothing is sent.
const path = require('path');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'is-se-connection', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const results = []; let server; let chrome; let ws; let seq = 0; const pending = new Map();
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail !== '' ? ` - ${String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 420)}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id=?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function api(method, p, uid, body) {
  const r = await fetch(`${server.baseUrl}/api${p}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await r.json(); } catch (_) { /* empty */ } return { status: r.status, body: j };
}
const cdp = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; const t = setTimeout(() => rej(new Error(`CDP timeout ${method}`)), 30000); pending.set(id, (m) => { clearTimeout(t); if (m.error) rej(new Error(m.error.message)); else res(m.result); }); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (expression) => { const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result?.value; };
async function waitFor(expr, label, ms = 20000) { const until = Date.now() + ms; while (Date.now() < until) { try { if (await ev(expr)) return true; } catch (_) { /* loading */ } await new Promise((r) => setTimeout(r, 100)); } throw new Error(`Timed out waiting for ${label}`); }
async function loginAs(uid) {
  await cdp('Page.navigate', { url: 'about:blank' }); await cdp('Network.clearBrowserCookies');
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(uid), httpOnly: true, sameSite: 'Lax' });
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true', 'CRM loaded', 40000);
}
// Every call figure a Sales Engineer sees, read from the real screens.
async function screenFigures() {
  await ev("window.__fresh = false; document.getElementById('seNavOverview').click(); refresh().then(() => refreshSeBoard()).then(() => { window.__fresh = true; }); 1");
  await waitFor('window.__fresh === true', 'fresh data', 40000);
  await waitFor("document.querySelectorAll('.sf-card').length === 11 && /customer|caught up/.test(document.querySelector('.set-hero').innerText)", 'My Day');
  const n = (s) => Number((String(s).match(/\d+/) || [0])[0]);
  const home = await ev(`({ hero: document.querySelector('.set-hero').innerText.replace(/\\s+/g,' '), cards: Object.fromEntries([...document.querySelectorAll('.sf-card')].map((b) => [b.dataset.card, Number(b.querySelector('.sf-card-n').innerText)])) })`);
  await ev("document.getElementById('seNavTasks').click(); seCallsPage.setMode('table'); seCallsPage.reload(); 1");
  await waitFor("!!document.querySelector('.cf-start') && document.querySelectorAll('#cfPage tbody tr[data-lead]').length > 0", 'Calls table');
  const calls = await ev(`({ start: document.querySelector('.cf-start').innerText, note: document.querySelector('.cf-skip')?.innerText || '', today: document.querySelector('.cf-kpi[data-cf-tab="today"] .cf-kpi-n').innerText, overdue: document.querySelector('.cf-kpi[data-cf-tab="overdue"] .cf-kpi-n').innerText, fc: [...document.querySelectorAll('#cfPage .cf-st')].filter((x) => x.innerText === 'First contact overdue').length, ids: [...document.querySelectorAll('#cfPage tbody tr')].map((r) => r.dataset.lead) })`);
  await ev("seCallsPage.setMode('cards'); renderTasks(); 1"); await waitFor("!!document.querySelector('.smd-sum')", 'card view');
  const cards = await ev(`({ sum: document.querySelector('.smd-sum').innerText.replace(/\\s+/g,' '), start: document.querySelector('.smd-start')?.innerText || '' })`);
  await ev("seCallsPage.setMode('table'); 1");
  return { hero: home.hero, toCall: { hero: n((home.hero.match(/(\d+) customers? to call/) || [])[1]), calls: n(calls.start), cards: n(cards.start) },
    overdue: { hero: n((home.hero.match(/(\d+) overdue/) || [])[1]), card: home.cards.overdue, calls: n(calls.overdue) }, today: { card: home.cards.today, calls: n(calls.today) }, fc: calls.fc, note: calls.note, ids: calls.ids, cards: cards.sum };
}
const same = (o) => new Set(Object.values(o)).size === 1;

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  for (const m of ['assignment-policy', 'intake-workflow', 'inside-sales-corrections', 'lead-details-intake', 'lead-first-contact-sla']) { const s = require(`../services/${m}`); if (s.ensureSchema) s.ensureSchema(); }
  const sla = require('../services/lead-first-contact-sla'); const cov = require('../services/sales-engineer-coverage'); cov.ensureSchema();
  const SE = users.seKA; const SE2 = users.rajesh; const SA = users.admin; const H = 3600000;
  const IS = Number(db.prepare("INSERT INTO users (name,email,password_hash,role,tier,access_scope,is_active,must_change_password,availability_status,created_at) VALUES ('Link Inside Sales','link-is@technopac.test','x','staff','inside_sales','all_india',1,0,'Active',?)").run(Date.now()).lastInsertRowid);
  db.prepare('DELETE FROM sales_engineer_state_coverage').run(); db.prepare('DELETE FROM sales_engineer_product_coverage').run();
  const cover = (uid, city) => { db.prepare('INSERT INTO sales_engineer_state_coverage(user_id,state,city,all_cities,created_at) VALUES(?,?,?,0,?)').run(uid, 'Karnataka', city, Date.now()); db.prepare("INSERT OR IGNORE INTO sales_engineer_product_coverage(user_id,product_family,created_at) VALUES(?,'*',?)").run(uid, Date.now()); };
  cover(SE, 'Bengaluru'); cover(SE2, 'Mysuru');
  server = await tb.startTestServer(); tb.checkInToday(db, [SE, SE2, IS]);
  const L = (id) => db.prepare('SELECT * FROM leads WHERE id=?').get(id); let p = 0; const phone = () => `98450${String(20000 + (++p))}`;
  const board = async (uid) => (await api('GET', '/se-workboard', uid)).body; const row = (b, id) => b.rows.find((r) => r.lead_id === id);
  const create = async (name, o = {}) => (await api('POST', '/leads', IS, { name, phone: phone(), email: `${name.split(' ')[0].toLowerCase()}@example.test`, source: 'Phone Call', state: 'Karnataka', city: 'Bengaluru', product: 'Filling Machine', request_type: 'sales', ...o })).body;
  const call = (uid, id, b) => api('POST', `/leads/${id}/call-log`, uid, { direction: 'Outgoing', remarks: 'Connection test', ...b });

  // ---- 1. Inside Sales records an enquiry -> the right engineer gets it at once.
  const a = await create('Anil Link'); const b1 = await board(SE); const ra = row(b1, a.id) || {};
  check('1 Inside Sales saves an enquiry: the covering engineer owns it and it is on My Day as a new enquiry to call', L(a.id).owner_id === SE && ra.stage === 'new' && ra.today === true && ra.button === 'Call customer', { owner: L(a.id).owner_id, stage: ra.stage });
  check('1 the engineer is told (bell) and the other engineer does not see it', db.prepare('SELECT COUNT(*) n FROM notifications WHERE user_id=? AND lead_id=?').get(SE, a.id).n >= 1 && !row(await board(SE2), a.id));

  // ---- 2. Missed first contact: same customers on both desks, cleared by a real conversation only.
  const late = await create('Bala Link'); const rnr = await create('Chitra Link');
  for (const id of [late.id, rnr.id]) { const at = Date.now() - 30 * H; db.prepare('UPDATE leads SET assigned_at=?, created_at=?, sla_deadline=? WHERE id=?').run(at, at, at + 4 * H, id); db.prepare('DELETE FROM lead_first_contact_sla_cycles WHERE lead_id=?').run(id); }
  await call(SE, rnr.id, { disposition: 'rnr', callback_at: new Date(Date.now() + 24 * H).toISOString() });
  sla.runSweep(Date.now());
  const seLate = (await board(SE)).rows.filter((r) => r.first_contact_overdue).map((r) => r.lead_id).sort();
  const desk = (await api('GET', '/enquiry-desk?queue=overdue', IS)).body || {}; const isLate = (desk.items || []).map((r) => r.id || r.lead_id).filter((id) => [a.id, late.id, rnr.id].includes(id)).sort();
  check('2 first contact overdue: the engineer and Inside Sales see the same two customers (an unanswered call does not count)', JSON.stringify(seLate) === JSON.stringify([late.id, rnr.id].sort()) && JSON.stringify(isLate) === JSON.stringify(seLate), { engineer: seLate, inside_sales: isLate });
  await call(SE, late.id, { disposition: 'interested', next_action: 'Send Product Details', callback_at: new Date(Date.now() + H).toISOString() }); sla.runSweep(Date.now());
  const desk2 = (await api('GET', '/enquiry-desk?queue=overdue', IS)).body || {};
  check('2 after a real conversation it leaves both lists', !row(await board(SE), late.id).first_contact_overdue && !(desk2.items || []).some((r) => (r.id || r.lead_id) === late.id));

  // ---- 3. Wrong number: engineer -> Inside Sales -> engineer.
  const w = await create('Deepa Link'); const w2 = await create('Elan Link');
  await call(SE, w2.id, { disposition: 'interested', next_action: 'Call', callback_at: new Date(Date.now() + 6 * 24 * H).toISOString() }); // a later follow-up exists
  await call(SE, w.id, { disposition: 'interested', next_action: 'Call', callback_at: new Date(Date.now() + 5 * 60000).toISOString() }); // due today
  const m1 = await call(SE, w.id, { disposition: 'wrong_number' }); const m2 = await call(SE, w2.id, { disposition: 'wrong_number' });
  const numQ = (await api('GET', '/enquiry-desk?queue=number', IS)).body; const inQ = (numQ.items || []).map((r) => r.id);
  check('3 the engineer marks it wrong: it stays theirs and open, and appears in Inside Sales "Number to verify"', m1.status === 201 && m2.status === 201 && L(w.id).owner_id === SE && L(w.id).status !== 'lost' && [w.id, w2.id].every((id) => inQ.includes(id)), inQ);
  const held = row(await board(SE), w.id); const again = await call(SE, w.id, { disposition: 'rnr' }); const dial = await api('POST', '/telephony/click-to-call', SE, { lead_id: w.id, recipient_number: L(w.id).phone });
  check('3 until Inside Sales answers, the server refuses a call and the row offers none', held.cannot_call === 'number to verify' && held.button === 'View' && again.status === 409 && dial.status === 409, [again.status, dial.status]);

  // ---- 4. Follow-ups left on a lost or moved enquiry; two old follow-ups for one customer; one handed over by a manager.
  const lost = await create('Farah Link'); const moved = await create('Giri Link'); const two = await create('Hema Link'); const handed = await create('Indu Link', { city: 'Mysuru' });
  for (const l of [lost, moved, two]) await call(SE, l.id, { disposition: 'interested', next_action: 'Call', callback_at: new Date(Date.now() + 5 * 60000).toISOString() });
  await call(SE2, handed.id, { disposition: 'interested', next_action: 'Call', callback_at: new Date(Date.now() + 5 * 60000).toISOString() });
  await call(SE, lost.id, { disposition: 'not_interested', loss_reason: 'Budget' });
  db.prepare("INSERT INTO tasks (id,lead_id,type,owner_id,due_date,due_at,status,notes,created_at,updated_at) VALUES ('TSK-OLD-1',?,'Follow-up Call',?,'2026-01-05',?,'scheduled','Follow up: old',?,?)").run(two.id, SE, Date.parse('2026-01-05T06:00:00Z'), Date.now() - 90 * 24 * H, Date.now() - 90 * 24 * H);
  cover(SE2, 'Bengaluru');
  const mv = await api('POST', `/leads/${moved.id}/assign`, SA, { owner_id: SE2, reason: 'Customer asked for this engineer' });
  const ht = db.prepare("SELECT id FROM tasks WHERE lead_id=? AND status='scheduled'").get(handed.id); const ho = await api('PATCH', `/tasks/${ht.id}/assign`, SA, { assignee_id: SE });
  const b4 = await board(SE); const tasks = (await api('GET', '/tasks', SE)).body; const stale = Object.fromEntries(tasks.filter((t) => t.stale_reason).map((t) => [t.lead_id, t.stale_reason]));
  // 18 Dec 2026 (Batch 1, B9): a move now takes the old engineer's planned calls with the customer, so nothing is left
  // behind as 'moved'; the follow-up is on the new engineer's list instead.
  const movedTasks = db.prepare("SELECT owner_id FROM tasks WHERE lead_id=? AND status IN ('open','scheduled','overdue')").all(moved.id);
  check('4 a lost enquiry and one moved to another engineer are no longer this engineer’s calls (the moved follow-up went with the customer)', mv.status === 200 && stale[lost.id] === 'closed' && !stale[moved.id] && movedTasks.length > 0 && movedTasks.every((t) => t.owner_id === SE2) && !row(b4, lost.id) && !row(b4, moved.id), { stale, movedTasks });
  check('4 the new engineer has the moved customer to call', !!row(await board(SE2), moved.id));
  check('4 two old follow-ups: the latest one set is used (not overdue)', row(b4, two.id) && !row(b4, two.id).overdue, row(b4, two.id) && row(b4, two.id).due_date);
  check('4 a follow-up a manager hands over is on the new person’s list', ho.status === 200 && !!row(b4, handed.id) && !stale[handed.id], ho.status);

  // ---- 5. The same figures on every screen, in the real browser.
  const port = await tb.findFreePort();
  chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,950', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs = null; const until = Date.now() + 30000; while (Date.now() < until && !tabs?.find?.((t) => t.type === 'page')) { try { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); } catch (_) { await new Promise((r) => setTimeout(r, 150)); } }
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl); await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const f = pending.get(m.id); pending.delete(m.id); f(m); } };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await loginAs(SE);
  const f = await screenFigures();
  check('5 "to call" is the same on My Day, Calls & Follow-ups and the card view', same(f.toCall) && f.toCall.calls > 0, f.toCall);
  check('5 "overdue" and "due today" are the same on My Day and Calls & Follow-ups', same(f.overdue) && same(f.today), { overdue: f.overdue, today: f.today });
  check('5 one "First contact overdue" customer is left', f.fc === 1, f.fc);
  check('5 the customers left out are explained, and the figures add up', /1 number being verified/.test(f.hero) && /1 number being verified/.test(f.note) && f.toCall.calls + 1 === f.today.calls + f.overdue.calls, { note: f.note, hero: f.hero });

  // ---- 6. Wrong number on the screens: no phone or WhatsApp link, and "Start Calling" skips it.
  await ev("seCallsPage.setMode('cards'); renderTasks(); document.querySelector('#smdBox [data-tab=\"now\"]').click(); 1");
  const card = await ev(`(() => { const c = [...document.querySelectorAll('.smd-card')].find((x) => /Deepa/.test(x.innerText)); return c ? { text: c.innerText, call: !!c.querySelector('[data-smd="call"]'), wa: !!c.querySelector('[data-smd="wa"]') } : null; })()`);
  check('6 card view: the wrong number has no call or WhatsApp button and says why', card && !card.call && !card.wa && /being verified by Inside Sales/.test(card.text), card);
  const links = await ev(`(() => { window.__opened = 0; const held = ${JSON.stringify(L(w.id).phone)}; const ok = ${JSON.stringify(L(a.id).phone)}; const r = { heldWa: window.open('https://wa.me/91' + held), heldFlag: numberHeld(held), okFlag: numberHeld(ok) };
    const t = document.createElement('a'); t.href = 'tel:+91' + held; document.body.appendChild(t); let went = true; t.addEventListener('click', () => { window.__opened = 1; }); went = t.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); t.remove(); r.telWent = went; r.reached = window.__opened; return r; })()`);
  check('6 any other phone or WhatsApp link to that number is stopped too; other numbers are not affected', links.heldWa === null && links.heldFlag && !links.okFlag && links.telWent === false && links.reached === 0, links);
  await ev(`window.openQuickCall(${JSON.stringify(w.id)}); 1`); await waitFor("!document.getElementById('qqOverlay').hidden && !!document.querySelector('#qqOverlay .qq-ws-acts')", 'customer workspace');
  const workspaceCard = await ev("({ call: !!document.querySelector('#qqOverlay #qqDial, #qqOverlay .qq-bigcall'), wa: !!document.querySelector('#qqOverlay .qq-ws-wa'), text: document.querySelector('#qqOverlay .qq-ws-acts').innerText })");
  check('6 customer workspace: no Call or WhatsApp button for the wrong number, and it says why', !workspaceCard.call && !workspaceCard.wa && /Being verified by Inside Sales/.test(workspaceCard.text), workspaceCard);
  await ev('window.closeQuickCall(); 1');
  await ev("seCallsPage.setMode('table'); seCallsPage.reload(); 1"); await waitFor("!!document.querySelector('.cf-start') && !document.querySelector('.cf-start').disabled", 'table again');
  const first = await ev(`(() => { window.__got = null; const o = window.openQuickCall; window.openQuickCall = (id) => { window.__got = id; }; document.querySelector('.cf-start').click(); window.__restore = o; return 1; })()`).then(async () => { await waitFor('window.__got', 'Start Calling'); return ev('window.openQuickCall = window.__restore; window.__got'); });
  check('6 "Start Calling" opens a customer who can be called', first && ![w.id, w2.id].includes(first), first);

  // ---- 7. Inside Sales answers on the real desk -> calling resumes at once.
  await loginAs(IS); await ev("(document.querySelector('.nav-item[data-view=\"enquirydesk\"]') || document.querySelector('[data-view=\"desk\"]') || {}).click?.(); 1");
  const conf = await api('POST', `/enquiry-desk/leads/${w2.id}/number-confirmed`, IS, { reason: 'Same number on the customer e-mail signature', source: 'email' });
  const fixed = phone(); const corr = await api('PATCH', `/enquiry-desk/leads/${w.id}/customer-details`, IS, { changes: { phone: fixed }, reason: 'Correct number from the customer e-mail', source: 'email' });
  const b7 = await board(SE); const rw = row(b7, w.id); const rw2 = row(b7, w2.id);
  check('7 corrected number: the call is back and due now, the new number is used, the old one is kept in the history', corr.status === 200 && !rw.cannot_call && (rw.today || rw.overdue) && L(w.id).phone === fixed && db.prepare("SELECT COUNT(*) n FROM lead_customer_corrections WHERE lead_id=? AND field_name='phone'").get(w.id).n === 1, { today: rw.today, overdue: rw.overdue });
  check('7 confirmed number: the call is due now even when an older follow-up was set for next week', conf.status === 200 && !rw2.cannot_call && (rw2.today || rw2.overdue), { due: rw2.due_date, today: rw2.today });
  check('7 the engineer is told both times; the Inside Sales queue is empty again', db.prepare("SELECT COUNT(*) n FROM notifications WHERE user_id=? AND type='lead_number_verified'").get(SE).n === 2 && !((await api('GET', '/enquiry-desk?queue=number', IS)).body.items || []).length);
  const ok = await call(SE, w.id, { disposition: 'interested', next_action: 'Send Product Details' }); check('7 the engineer can call and log again', ok.status === 201, ok.status);
  await loginAs(SE); const f2 = await screenFigures();
  check('7 the figures still agree on every screen and nobody is left out', same(f2.toCall) && same(f2.overdue) && same(f2.today) && f2.note === '', { toCall: f2.toCall, overdue: f2.overdue, today: f2.today, note: f2.note });
  check('7 Inside Sales cannot log a customer call', (await call(IS, w.id, { disposition: 'interested' })).status === 403);
}

run().catch((e) => check('harness execution', false, e.stack || e.message)).finally(async () => {
  try { ws?.close(); } catch (_) { /* closed */ } try { chrome?.kill(); } catch (_) { /* gone */ }
  if (server) await tb.stopChild(server.child); try { db.close(); } catch (_) { /* closed */ }
  const ok = results.filter(Boolean).length; console.log(`TOTAL: ${results.length} | PASSED: ${ok} | FAILED: ${results.length - ok}`); process.exitCode = ok === results.length && results.length ? 0 : 1;
});
