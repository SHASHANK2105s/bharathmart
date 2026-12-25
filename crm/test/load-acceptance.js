'use strict';
/**
 * Controlled load test (20 Dec 2026), isolated fictional database. Not part of the regression; run it alone:
 *   node test/load-acceptance.js            60 people for 3 minutes, then 100 people for 4 minutes
 *   LOAD_STAGES=10x20 node test/load-acceptance.js     (people x seconds) short trial
 * Each person behaves like an open CRM tab: signs in, loads the lists the app loads (public/js/app.js loadAll, only those the
 * role may see), reloads them every 30 seconds as the app does, and every 8 to 25 seconds opens a record, a dashboard or saves
 * something (call, enquiry, service ticket). Server memory, CPU and event-loop delay are read inside the server process.
 *
 * 22 Dec 2026: the person follows the browser of that date (public/js/app.js VIEW_LIVE / liveTick): on sign-in every list,
 * the bell list and the landing screen; then about every 30 seconds (24-36 s, each person at its own moment) only the
 * lists of the landing screen, the bell count and the screen's own update; the calling roles ask for an incoming call
 * every 3 seconds; after a save everything is loaded again. LOAD_CLIENT=old repeats the earlier model (every list every
 * 30 seconds, no call poll, no reload after a save) for the before / after comparison.
 */
const path = require('node:path');
const fs = require('node:fs');
const tb = require('./_bootstrap');
tb.setup({ name: 'load-acceptance', isolate: true });
const bcrypt = require('bcryptjs');
const { db } = tb.initIsolatedDb();

const OLD_CLIENT = process.env.LOAD_CLIENT === 'old';
// The shared lists the landing screen reloads every 30 seconds (VIEW_LIVE in public/js/app.js).
const LAND_LISTS = { sales_engineer: ['leads', 'tasks', 'quotations'], inside_sales: ['leads', 'tasks'], state_head: ['leads', 'amc', 'visits'], branch_head: ['leads', 'amc', 'visits'], sales_manager: ['leads', 'amc', 'visits'] };
const CALLERS = ['sales_engineer', 'service_engineer', 'support', 'amc_coordinator'];
const STAGES = (process.env.LOAD_STAGES || '60x180,100x240').split(',').map((s) => s.split('x').map(Number));
const METRICS = path.join(process.env.TEST_TEMP_ROOT, 'metrics.jsonl');
const PASS = 'Load@Test2026'; const DAY = 86400000;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const cols = {}; const stm = {};
function insert(table, row) {
  cols[table] = cols[table] || db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  const keys = Object.keys(row).filter((k) => cols[table].includes(k)); const id = `${table}:${keys.join()}`;
  stm[id] = stm[id] || db.prepare(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`);
  return stm[id].run(...keys.map((k) => row[k])).lastInsertRowid;
}
const rnd = (a, b) => a + Math.random() * (b - a); const pick = (l) => l[Math.floor(Math.random() * l.length)];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const STATES = [['Karnataka', 'Mysuru'], ['Tamil Nadu', 'Chennai'], ['Telangana', 'Hyderabad'], ['Andhra Pradesh', 'Vijayawada'], ['Maharashtra', 'Pune'], ['Kerala', 'Kochi']];
const SEATS = { sales_engineer: 42, service_engineer: 14, inside_sales: 5, state_head: 4, branch_head: 4, sales_manager: 4, support: 4, service_manager: 3, amc_coordinator: 3, production: 4, purchase_stores: 3, accounts: 4, hr_admin: 1, marketing_manager: 1, sub_marketer: 1, super_admin: 1, crm_admin: 1, dealer: 1 };
const SCOPE = { sales_engineer: 'self_leads_only', service_engineer: 'self_leads_only', dealer: 'self_leads_only', state_head: 'state_wise', branch_head: 'branch_wise', sales_manager: 'state_wise', support: 'state_wise', service_manager: 'state_wise', amc_coordinator: 'state_wise', production: 'state_wise' };
const HOME = { state_head: '/api/state-panel/overview', branch_head: '/api/state-panel/overview', sales_manager: '/api/sales-manager/dashboard', service_manager: '/api/service-manager/dashboard', support: '/api/service-coordinator/dashboard', amc_coordinator: '/api/amc-coordinator/v2/dashboard', production: '/api/production-panel/v2/dashboard', purchase_stores: '/api/purchase-panel/v2/dashboard', accounts: '/api/finance/v2/dashboard', hr_admin: '/api/hr/dashboard', marketing_manager: '/api/marketing-hub/dashboard', sub_marketer: '/api/marketing-hub/dashboard', super_admin: '/api/sa-console/overview', crm_admin: '/api/it-admin/overview', dealer: '/api/dealer-portal/dashboard', service_engineer: '/api/portal/service-engineer/summary', sales_engineer: '/api/leads/my-work', inside_sales: '/api/enquiry-desk' };

function seed() {
  const now = Date.now(); const hash = bcrypt.hashSync(PASS, 10); const people = [];
  insert('dealers', { id: 'DLR-L', name: 'Load Dealer', company: 'Load Dealer', contact_name: 'L', state: 'Karnataka', status: 'active', phone: '9800000000', created_at: now, updated_at: now });
  db.transaction(() => {
    for (const [tier, n] of Object.entries(SEATS)) for (let i = 0; i < n; i++) {
      const [state, city] = STATES[i % STATES.length]; const email = `${tier}${i}@load.test`;
      const id = insert('users', { name: `${tier} ${i}`, email, password_hash: hash, role: tier === 'super_admin' ? 'admin' : 'staff', tier, access_scope: SCOPE[tier] || 'all_india', state, branch: state, is_active: 1, must_change_password: 0, availability_status: 'Active', dealer_id: tier === 'dealer' ? 'DLR-L' : null, created_at: now });
      people.push({ id, tier, state, city, email });
    }
  })();
  tb.checkInToday(db, people.filter((p) => ['sales_engineer', 'inside_sales', 'service_engineer'].includes(p.tier)).map((p) => p.id));
  const of = (tier, state) => people.filter((p) => p.tier === tier && p.state === state);
  db.transaction(() => {
    for (let i = 1; i <= 5000; i++) {
      const [state, city] = STATES[i % 6]; const se = pick(of('sales_engineer', state)); const id = `ENQ-${String(i).padStart(4, '0')}`; const at = now - rnd(1, 400) * DAY;
      const won = i % 10 === 0; const lost = i % 3 === 0 && !won;
      insert('leads', { id, name: `Buyer ${i}`, company: `Load Foods ${i}`, phone: `97${String(10000000 + i)}`, email: `b${i}@load.test`, state, city, branch: state, source: pick(['Website', 'IndiaMART', 'Reference', 'Exhibition']), product: pick(['VFFS', 'Pouch Packing', 'Band Sealer']), status: won ? 'won' : lost ? 'lost' : pick(['assigned', 'contacted', 'quoted']), owner_id: se.id, assigned_at: at, created_at: at, sla_hours: 4, notes: 'Wants a machine for 200 g pouches, 40 a minute.' });
      insert('lead_actions', { lead_id: id, user_id: se.id, type: 'call', notes: 'Spoke to the customer', response_status: 'recorded', created_at: at + DAY }); insert('lead_actions', { lead_id: id, user_id: se.id, type: 'note', notes: 'Sent details', response_status: 'recorded', created_at: at + 2 * DAY });
      if (i % 3 === 1) insert('tasks', { id: `TSK-${String(i).padStart(4, '0')}`, lead_id: id, type: 'call', title: 'Follow up', due_at: now + rnd(-3, 5) * DAY, due_date: now + rnd(-3, 5) * DAY, assigned_to: se.id, owner_id: se.id, created_by: se.id, status: 'open', created_at: at });
      if (i % 4 === 0 || won) insert('quotations', { id: `QT-${String(i).padStart(4, '0')}`, lead_id: id, item: 'VFFS 300', amount: '550000', total_amount: 550000, status: won ? 'accepted' : 'sent', approval_status: 'not_required', created_by: se.id, owner_id: se.id, created_at: at + 3 * DAY });
      if (won) {
        insert('orders', { id: `ORD-${String(i).padStart(4, '0')}`, lead_id: id, quote_id: `QT-${String(i).padStart(4, '0')}`, item: 'VFFS 300', amount: '550000', total_amount: 550000, order_date: at + 5 * DAY, stage: pick(['Order Received', 'Production', 'Dispatch', 'After Sales Service']), confirmation_status: 'confirmed', created_at: at + 5 * DAY });
        if (i % 20 === 0) { insert('amc', { id: `AMC-${String(i).padStart(4, '0')}`, order_id: `ORD-${String(i).padStart(4, '0')}`, lead_id: id, item: 'VFFS 300', start_date: now - 200 * DAY, expiry_date: now + rnd(5, 165) * DAY, visits_per_year: 4, status: 'active', amc_value: 40000, coverage: 'non_comprehensive', duration_months: 12 }); }
        const eng = pick(of('service_engineer', state));
        insert('service_complaints', { id: `SC-${String(i).padStart(4, '0')}`, lead_id: id, name: `Buyer ${i}`, company: `Load Foods ${i}`, phone: `97${String(10000000 + i)}`, state, city, complaint: 'Seal heater failed', status: pick(['new', 'assigned', 'in_progress', 'closed']), priority: 'normal', owner_id: eng.id, logged_by: of('support', state)[0] ? of('support', state)[0].id : eng.id, created_at: at + 30 * DAY, updated_at: at + 30 * DAY });
      }
    }
  })();
  return people;
}

const savedCount = () => saved.leads + saved.calls + saved.tickets;
let server; let samples = []; const errors = {}; let refused = 0; const saved = { leads: 0, calls: 0, tickets: 0 }; let phone = 0;
async function hit(p, method, route, body, kind) {
  const t = performance.now(); let status = 0; let data = null; let text = '';
  try {
    const r = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', 'accept-encoding': 'gzip', ...(p.cookie ? { cookie: p.cookie } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30000) });
    status = r.status; text = await r.text(); if (method !== 'GET' || /my-permissions/.test(route)) { try { data = JSON.parse(text); } catch (_) { /* page */ } }
    if (route === '/api/auth/login' && r.ok) p.cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  } catch (e) { status = -1; text = e.name; }
  samples.push({ ms: performance.now() - t, kind, route: route.replace(/[A-Z]{2,4}-\d+/g, ':id').split('?')[0], status });
  if (status === -1 || status >= 500) { const k = `${method} ${route.replace(/[A-Z]{2,4}-\d+/g, ':id').split('?')[0]} ${status} ${text.slice(0, 90)}`; errors[k] = (errors[k] || 0) + 1; }
  else if (status >= 400) { refused += 1; const k = `refused ${method} ${route.replace(/[A-Z]{2,4}-\d+/g, ':id')} ${status} ${p.tier} ${text.slice(0, 120)}`; if (process.env.LOAD_DEBUG) errors[k] = (errors[k] || 0) + 1; }
  return { status, body: data };
}
async function loadAll(p, oneByOne = false, only = null) {
  const can = (...m) => !p.perms || m.some((x) => Array.isArray(p.perms[x]) && p.perms[x].includes('V')); const biz = p.tier !== 'crm_admin'; const l = [];
  if (p.tier === 'dealer') return hit(p, 'GET', HOME.dealer, null, 'lists');
  const want = (k) => !only || only.includes(k);
  if (biz) { if (want('leads')) l.push('/api/leads'); if (want('tasks')) l.push('/api/tasks'); if (want('quotations') && can('quotations')) l.push('/api/quotations'); if (want('orders') && can('order_management', 'dispatch_installation')) l.push('/api/orders'); if (want('amc') && can('amc_management') && p.tier !== 'inside_sales') l.push('/api/amc'); if (want('visits') && p.tier !== 'inside_sales') l.push('/api/amc/visits'); if (want('alerts') && can('dashboards_reports')) l.push('/api/reports/alerts'); }
  if (!only) l.push('/api/settings/export-owner'); if (oneByOne) for (const r of l) await hit(p, 'GET', r, null, 'lists'); else await Promise.all(l.map((r) => hit(p, 'GET', r, null, 'lists')));
  if (!only && biz && can('accounts_payments')) await hit(p, 'GET', '/api/collections/mine', null, 'lists');
}
// The whole page after sign-in or a save: every list, the bell list, the attendance strip and the landing screen.
async function fullRefresh(p) {
  await loadAll(p);
  if (OLD_CLIENT) return;
  await Promise.all([hit(p, 'GET', '/api/notifications?limit=200', null, 'lists'), hit(p, 'GET', '/api/notifications/unread-count', null, 'lists'), hit(p, 'GET', '/api/attendance/today', null, 'lists'), hit(p, 'GET', HOME[p.tier], null, 'screen')]);
}
// The 30-second update of the landing screen: its lists, the bell count and the screen's own request.
async function liveTick(p) {
  if (OLD_CLIENT) return loadAll(p);
  const lists = LAND_LISTS[p.tier];
  await Promise.all([lists ? loadAll(p, false, lists) : null, hit(p, 'GET', '/api/notifications/unread-count', null, 'lists'), p.tier === 'dealer' ? null : hit(p, 'GET', HOME[p.tier], null, 'screen')]);
}
const loadAllOneByOne = (p) => loadAll(p, true);
async function act(p) {
  const mine = p.leads; const x = Math.random();
  if (p.tier === 'sales_engineer' && mine.length) {
    const id = pick(mine);
    if (x < 0.5) { await hit(p, 'GET', `/api/leads/${id}`, null, 'screen'); await hit(p, 'GET', `/api/leads/${id}/activity`, null, 'screen'); return; }
    if (x < 0.8) { const r = await hit(p, 'POST', `/api/leads/${id}/call-log`, { direction: 'Outgoing', disposition: 'rnr', callback_at: new Date(Date.now() + rnd(1, 3) * DAY).toISOString(), remarks: 'Load test call' }, 'save'); if (r.status < 300) saved.calls += 1; return; }
  }
  if (p.tier === 'inside_sales' && x < 0.5) { const r = await hit(p, 'POST', '/api/leads', { name: `Live ${phone}`, company: `Live Foods ${phone}`, phone: `96${String(20000000 + phone++)}`, source: 'Website', product: 'VFFS', state: p.state, city: p.city, notes: 'Load test enquiry' }, 'save'); if (r.status === 201) saved.leads += 1; return; }
  if (p.tier === 'support' && x < 0.3) { const r = await hit(p, 'POST', '/api/service-complaints', { name: `Caller ${phone}`, phone: `95${String(20000000 + phone++)}`, state: p.state, city: p.city, complaint: 'Load test: film not pulling', priority: 'normal', complaint_category: p.category }, 'save'); if (r.status === 201) saved.tickets += 1; return; }
  await hit(p, 'GET', HOME[p.tier], null, 'screen');
}
async function person(p, until, spread) {
  await sleep(Math.random() * spread);
  if (!p.cookie) await hit(p, 'POST', '/api/auth/login', { email: p.email, password: PASS }, 'login');
  if (p.tier !== 'dealer') { const me = await hit(p, 'GET', '/api/settings/my-permissions', null, 'lists'); p.perms = (me.body || {}).modules; }
  p.leads = p.leads || db.prepare("SELECT id FROM leads WHERE owner_id = ? AND status IN ('assigned','contacted','quoted')").all(p.id).map((r) => r.id);
  const refresh = OLD_CLIENT ? (async () => { while (Date.now() < until) { await loadAll(p); await sleep(30000); } })()
    : (async () => { await fullRefresh(p); await sleep(rnd(5000, 30000)); while (Date.now() < until) { await liveTick(p); await sleep(rnd(24000, 36000)); } })();
  const work = (async () => { while (Date.now() < until) { await sleep(rnd(8000, 25000)); if (Date.now() < until) { const before = savedCount(); await act(p); if (!OLD_CLIENT && savedCount() > before) await fullRefresh(p); } } })();
  const calls = !OLD_CLIENT && CALLERS.includes(p.tier) ? (async () => { await sleep(rnd(0, 3000)); while (Date.now() < until) { await hit(p, 'GET', '/api/telephony/active-call', null, 'poll'); await sleep(3000); } })() : null;
  await Promise.all([refresh, work, calls]);
}
const q = (l, k) => (l.length ? l[Math.min(l.length - 1, Math.floor(l.length * k))] : 0);
const line = (l) => { const s = l.map((x) => x.ms).sort((a, b) => a - b); return `n=${s.length} p50=${Math.round(q(s, 0.5))} p95=${Math.round(q(s, 0.95))} p99=${Math.round(q(s, 0.99))} max=${Math.round(s[s.length - 1] || 0)} ms`; };

async function profile(people) {
  const port = await tb.findFreePort(); process.env.PORT = String(port); require('../server.js'); server = { baseUrl: `http://127.0.0.1:${port}`, child: null };
  await tb.waitForHttp(`${server.baseUrl}/`, 60000); const { Session } = require('node:inspector/promises'); const ses = new Session(); ses.connect(); await ses.post('Profiler.enable'); await ses.post('Profiler.setSamplingInterval', { interval: 500 });
  for (const item of process.env.LOAD_PROFILE.split(',')) {
    const [tier, route] = item.split(':'); const p = people.find((x) => x.tier === tier); if (!p.cookie) await hit(p, 'POST', '/api/auth/login', { email: p.email, password: PASS }, 'login');
    await hit(p, 'GET', route, null, 'x'); await ses.post('Profiler.start'); const t = performance.now(); for (let i = 0; i < 3; i++) await hit(p, 'GET', route, null, 'x'); const ms = (performance.now() - t) / 3;
    const { profile: pr } = await ses.post('Profiler.stop'); const nodes = new Map(pr.nodes.map((n) => [n.id, n])); const parent = new Map(); pr.nodes.forEach((n) => (n.children || []).forEach((c) => parent.set(c, n.id)));
    const total = {}; const dt = pr.timeDeltas; const name = (n) => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.replace(/\\/g, '/').split('tp_crm/').pop()}:${n.callFrame.lineNumber + 1}`;
    pr.samples.forEach((id, i) => { const seen = new Set(); for (let k = id; k; k = parent.get(k)) { const nm = name(nodes.get(k)); if (!seen.has(nm)) { seen.add(nm); total[nm] = (total[nm] || 0) + dt[i]; } } });
    const self = {}; pr.samples.forEach((id, i) => { const nm = name(nodes.get(id)); self[nm] = (self[nm] || 0) + dt[i]; });
    console.log(`\n${item}: ${Math.round(ms)} ms; self time:`); Object.entries(self).sort((a, b) => b[1] - a[1]).slice(0, 14).forEach(([k, v]) => console.log(`   ${Math.round(v / 1000)} ms  ${k}`));
    console.log('  inclusive:'); Object.entries(total).filter(([k]) => !/node_modules\/express|node:|^\(|config-change-guard|middleware\//.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 16).forEach(([k, v]) => console.log(`   ${Math.round(v / 3000)} ms  ${k}`));
  }
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const people = seed(); people.sort(() => Math.random() - 0.5);
  const before = { leads: db.prepare('SELECT COUNT(*) AS n FROM leads').get().n, tickets: db.prepare('SELECT COUNT(*) AS n FROM service_complaints').get().n };
  if (process.env.LOAD_PROFILE) { await profile(people); check('profile done', true); return; } // "tier:/api/address,tier:/api/address": where one request spends its time
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', LOAD_METRICS_FILE: METRICS, NODE_OPTIONS: `${process.env.NODE_OPTIONS || ''} --require=${path.join(__dirname, '_server-metrics.js').replace(/\\/g, '/')}`.trim() } });
  people.filter((p) => p.tier === 'support').forEach((p) => { p.category = (require('../services/service-ops-core').CATEGORIES || ['Electrical'])[0]; });
  console.log(`Client model: ${OLD_CLIENT ? 'old (every list every 30 s)' : 'browser of 22 Dec (screen on show, call poll, reload after saves)'}`);
  console.log(`Data: ${before.leads} enquiries, ${before.tickets} service tickets, ${people.length} employees`);
  if (process.env.LOAD_SINGLE) { // cost of one request at a time (no load): finds the expensive addresses
    for (const tier of ['super_admin', 'state_head', 'sales_engineer', 'inside_sales', 'support', 'accounts', 'production']) {
      const p = people.find((x) => x.tier === tier); await hit(p, 'POST', '/api/auth/login', { email: p.email, password: PASS }, 'login');
      const me = await hit(p, 'GET', '/api/settings/my-permissions', null, 'lists'); p.perms = (me.body || {}).modules;
      samples = []; for (let i = 0; i < 4; i++) { await loadAllOneByOne(p); await hit(p, 'GET', HOME[tier], null, 'screen'); }
      const by = {}; samples.forEach((s) => (by[s.route] ||= []).push(s.ms));
      console.log(`${tier}: ${Object.entries(by).map(([r, l]) => `${r.replace('/api', '')} ${Math.round(Math.min(...l))}`).join(' | ')} (ms, best of 4)`);
    }
    check('single-request measurement done', true); return;
  }
  for (const [n, secs] of STAGES) {
    samples = []; const t0 = Date.now(); const until = t0 + secs * 1000; people.slice(0, n).forEach((p) => { p.cookie = null; });
    const os = require('os'); const cpuSum = () => os.cpus().reduce((t, c) => { const v = c.times; t.busy += v.user + v.nice + v.sys + v.irq; t.all += v.user + v.nice + v.sys + v.irq + v.idle; return t; }, { busy: 0, all: 0 }); const mc0 = cpuSum(); const hc0 = process.cpuUsage();
    await Promise.all(people.slice(0, n).map((p) => person(p, until, 30000)));
    const m = fs.existsSync(METRICS) ? fs.readFileSync(METRICS, 'utf8').trim().split('\n').map((x) => JSON.parse(x)).filter((x) => x.t >= t0) : [];
    const bad = samples.filter((s) => s.status === -1 || s.status >= 500); const max = (k) => Math.max(0, ...m.map((x) => x[k])); const avg = (k) => Math.round(m.reduce((a, x) => a + x[k], 0) / (m.length || 1));
    console.log(`\n== ${n} people, ${secs} s: ${samples.length} requests, ${(samples.length / ((Date.now() - t0) / 1000)).toFixed(1)} a second`);
    for (const k of ['login', 'lists', 'screen', 'save', 'poll']) console.log(`   ${k.padEnd(7)} ${line(samples.filter((s) => s.kind === k))}`);
    const by = {}; samples.forEach((s) => (by[s.route] ||= []).push(s)); Object.entries(by).map(([r, l]) => [r, l, q(l.map((x) => x.ms).sort((a, b) => a - b), 0.95)]).sort((a, b) => b[2] - a[2]).slice(0, 6).forEach(([r, l]) => console.log(`   slowest ${r}: ${line(l)}`));
    { const mc = cpuSum(); const hc = process.cpuUsage(hc0); const wall = Date.now() - t0; console.log(`   laptop  all ${os.cpus().length} cores ${Math.round(((mc.busy - mc0.busy) / (mc.all - mc0.all)) * 100)}% busy; load generator (this test) ${Math.round(((hc.user + hc.system) / 1000 / wall) * 100)}% of one core; free memory ${Math.round(os.freemem() / 1048576)} MB`); }
    console.log(`   server  memory avg ${avg('rss')} MB, max ${max('rss')} MB; CPU avg ${avg('cpu')}% of one core, max ${max('cpu')}%; event-loop delay p99 avg ${avg('lagP99')} ms, max ${max('lagMax')} ms`);
    const all = samples.filter((s) => s.kind !== 'login' && s.kind !== 'poll') // the 3-second call poll is reported apart: tiny answers would flatter the figure
   .map((s) => s.ms).sort((a, b) => a - b);
    check(`${n} people: no server error and no timeout`, bad.length === 0, `${bad.length} of ${samples.length}`);
    check(`${n} people: 95 of 100 requests answered within 2 seconds`, q(all, 0.95) < 2000, `p95 ${Math.round(q(all, 0.95))} ms`);
  }
  if (Object.keys(errors).length) console.log(Object.entries(errors).slice(0, 15).map(([k, v]) => `   ${v} x ${k}`).join('\n'));
  console.log(`Refused requests (4xx): ${refused}; saved: ${JSON.stringify(saved)}`);
  check('every saved enquiry and ticket is in the database exactly once', db.prepare('SELECT COUNT(*) AS n FROM leads').get().n === before.leads + saved.leads && db.prepare('SELECT COUNT(*) AS n FROM service_complaints').get().n === before.tickets + saved.tickets && db.prepare('SELECT COUNT(*) AS n FROM (SELECT phone FROM leads GROUP BY phone HAVING COUNT(*) > 1)').get().n === 0, JSON.stringify(saved));
  check('the database is sound after the load', db.prepare('PRAGMA integrity_check').get().integrity_check === 'ok');
}
run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  try { db.close(); } catch (_) { /* closed */ }
  const passed = results.filter(Boolean).length; console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exit(passed === results.length && results.length > 0 ? 0 : 1);
});
