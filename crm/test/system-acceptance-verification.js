'use strict';
/**
 * System acceptance (20 Dec 2026), isolated fictional database and server. Cross-panel checks that no single panel suite makes:
 *   S1  every GET address of the CRM refuses a visitor who is not signed in (401), except the published customer links
 *   S2  every GET address answers each of the 18 roles without a server error (a refusal is fine)
 *   S3  changes (POST / PATCH / PUT / DELETE) sent by someone who is not signed in are refused
 *   S4  administration addresses refuse all roles except the Super Admin / IT Administrator
 *   S5  another state's and another dealer's records stay closed, also by direct address
 *   S6  the same action sent many times at once happens once (enquiry, quotation acceptance, payment, renewal, check-in)
 *   S7  numbers given under concurrency are unique; the database stays sound
 */
const path = require('node:path');
const fs = require('node:fs');
const tb = require('./_bootstrap');
tb.setup({ name: 'system-acceptance', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
let server;
const cols = {};
function insert(table, row) {
  cols[table] = cols[table] || db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  const keys = Object.keys(row).filter((k) => cols[table].includes(k));
  return db.prepare(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map((k) => row[k])).lastInsertRowid;
}
const tokens = new Map();
function cookieOf(id) {
  if (!tokens.has(id)) { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); tokens.set(id, jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '2h' })); }
  return `tp_token=${tokens.get(id)}`;
}
async function call(method, route, uid, body) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, redirect: 'manual', headers: { 'content-type': 'application/json', ...(uid ? { Cookie: cookieOf(uid) } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(60000) });
  const text = await res.text(); let data = null; try { data = JSON.parse(text); } catch (_) { /* a file or a page */ }
  return { status: res.status, body: data, text };
}
async function pool(items, size, fn) { const q = [...items]; await Promise.all(Array.from({ length: size }, async () => { while (q.length) await fn(q.shift()); })); }

/** All addresses, read from server.js and the routers it mounts. */
function addresses() {
  const root = path.join(__dirname, '..'); const src = fs.readFileSync(path.join(root, 'server.js'), 'utf8'); const out = [];
  const vars = {}; for (const m of src.matchAll(/const\s+(\w+)\s*=\s*require\('(\.\/routes\/[\w-]+)'\)/g)) vars[m[1]] = m[2];
  for (const m of src.matchAll(/^\s*app\.use\('(\/api\/[^']*)',(.*)$/gm)) {
    const mods = [...m[2].matchAll(/require\('(\.\/routes\/[\w-]+)'\)(?:\.(\w+))?/g)].map((x) => [x[1], x[2]]);
    for (const [v, f] of Object.entries(vars)) { const x = m[2].match(new RegExp(`\\b${v}\\b(?:\\.(\\w+))?`)); if (x) mods.push([f, x[1]]); }
    for (const [file, prop] of mods) {
      let r = require(path.join(root, file)); if (prop && r[prop]) r = r[prop];
      if (r && r.stack) walk(r, m[1], out);
    }
  }
  const seen = new Set(); return out.filter((a) => { const k = `${a.method} ${a.path}`; if (seen.has(k)) return false; seen.add(k); return true; });
}
function walk(router, base, out) {
  for (const l of router.stack) if (l.route) for (const p of [].concat(l.route.path)) for (const method of Object.keys(l.route.methods)) if (typeof p === 'string') out.push({ method: method === '_all' ? 'PATCH' : method.toUpperCase(), path: `${base}${p === '/' ? '' : p}` });
}

async function run() {
  const now = Date.now(); const DAY = 86400000;
  require('../services/service-ops-core').ensureSchema(); require('../services/amc-coordinator-panel').ensure(); require('../services/amc-payments').sync();
  const TIERS = { super_admin: 'all_india', crm_admin: 'all_india', state_head: 'state_wise', branch_head: 'branch_wise', sales_manager: 'state_wise', sales_engineer: 'self_leads_only', inside_sales: 'all_india', service_manager: 'state_wise', service_engineer: 'self_leads_only', support: 'state_wise', amc_coordinator: 'state_wise', production: 'state_wise', purchase_stores: 'all_india', accounts: 'all_india', hr_admin: 'all_india', marketing_manager: 'all_india', sub_marketer: 'all_india', dealer: 'self_leads_only' };
  const dealerA = 'DLR-A'; const dealerB = 'DLR-B';
  for (const [id, name, st] of [[dealerA, 'Alpha Traders', 'Karnataka'], [dealerB, 'Beta Traders', 'Karnataka']]) insert('dealers', { id, name, company: name, contact_name: name, state: st, status: 'active', phone: '9800000000', created_at: now, updated_at: now });
  const U = {};
  for (const [tier, scope] of Object.entries(TIERS)) for (const st of ['Karnataka', 'Tamil Nadu']) {
    U[`${tier}:${st}`] = insert('users', { name: `${tier} ${st}`, email: `${tier}.${st.replace(' ', '')}@sys.test`, password_hash: 'x', role: tier === 'super_admin' ? 'admin' : 'staff', tier, access_scope: scope, state: st, branch: st, is_active: 1, must_change_password: 0, availability_status: 'Active', dealer_id: tier === 'dealer' ? (st === 'Karnataka' ? dealerA : dealerB) : null, created_at: now });
  }
  const KA = (t) => U[`${t}:Karnataka`]; const TN = (t) => U[`${t}:Tamil Nadu`];
  tb.checkInToday(db, [KA('sales_engineer'), TN('sales_engineer'), KA('inside_sales'), TN('inside_sales')]);
  for (const [k, st, owner] of [['KA', 'Karnataka', KA('sales_engineer')], ['TN', 'Tamil Nadu', TN('sales_engineer')]]) {
    insert('leads', { id: `ENQ-${k}`, name: `Buyer ${k}`, company: `${k} Foods`, phone: k === 'KA' ? '9811111101' : '9811111102', state: st, city: st === 'Karnataka' ? 'Mysuru' : 'Chennai', branch: st, source: 'Website', product: 'VFFS', status: 'contacted', owner_id: owner, created_at: now - 60 * DAY });
    insert('quotations', { id: `QT-${k}`, lead_id: `ENQ-${k}`, item: 'VFFS 300', amount: '500000', total_amount: 500000, status: 'sent', approval_status: 'not_required', created_by: owner, created_at: now - 50 * DAY });
    insert('orders', { id: `ORD-${k}`, lead_id: `ENQ-${k}`, quote_id: `QT-${k}`, item: 'VFFS 300', amount: '500000', total_amount: 500000, order_date: now - 400 * DAY, stage: 'After Sales Service', confirmation_status: 'confirmed', created_at: now - 400 * DAY });
    insert('amc', { id: `AMC-${k}`, order_id: `ORD-${k}`, lead_id: `ENQ-${k}`, item: 'VFFS 300', start_date: now - 345 * DAY, expiry_date: now + 20 * DAY, visits_per_year: 4, status: 'active', amc_value: 40000, coverage: 'non_comprehensive', duration_months: 12 });
    insert('service_complaints', { id: `SC-${k}`, lead_id: `ENQ-${k}`, name: `Buyer ${k}`, phone: '9811111101', state: st, city: 'x', complaint: 'Seal heater failed', status: 'new', priority: 'normal', logged_by: U[`support:${st}`], created_at: now, updated_at: now });
  }
  insert('leads', { id: 'ENQ-DB', name: 'Dealer B buyer', company: 'B Foods', phone: '9811111103', state: 'Karnataka', city: 'Mysuru', branch: 'Karnataka', source: 'Dealer', product: 'VFFS', status: 'contacted', dealer_id: dealerB, created_at: now });
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  const all = addresses(); const gets = all.filter((a) => a.method === 'GET'); const writes = all.filter((a) => a.method !== 'GET');
  const fill = (p) => p.replace(/:(\w+)\??(\([^)]*\))?/g, (_, n) => (/lead/i.test(n) ? 'ENQ-TN' : 'NO-SUCH-ID'));
  check('S0 the address list covers the CRM', gets.length > 400 && writes.length > 300, `${gets.length} read and ${writes.length} change addresses`);

  // Customer links and provider webhooks are open on purpose; each checks its own token / secret.
  const OPEN = /^\/api\/(auth\/|.*webhook|telephony\/|chatbot|feedback|quotations\/view)/;
  const open1 = []; await pool(gets.filter((a) => !OPEN.test(a.path)), 12, async (a) => { const r = await call('GET', fill(a.path)); if (r.status !== 401) open1.push(`${a.path} ${r.status}`); });
  check('S1 no read address answers a visitor who is not signed in', open1.length === 0, open1.slice(0, 12).join(' | '));
  const open3 = []; await pool(writes.filter((a) => !OPEN.test(a.path)), 12, async (a) => { const r = await call(a.method, fill(a.path), null, {}); if (r.status !== 401) open3.push(`${a.method} ${a.path} ${r.status}`); });
  check('S3 no change address accepts a visitor who is not signed in', open3.length === 0, open3.slice(0, 12).join(' | '));
  const openAnswers = []; await pool(all.filter((a) => OPEN.test(a.path)), 6, async (a) => { const r = await call(a.method, fill(a.path), null, a.method === 'GET' ? undefined : {}); if (r.status >= 500 && r.status !== 503) openAnswers.push(`${a.method} ${a.path} ${r.status}`); });
  check('S3b the open customer and provider addresses handle an empty request without a server error', openAnswers.length === 0, openAnswers.slice(0, 10).join(' | '));

  const broken = {}; let asked = 0; const adminOpen = [];
  for (const tier of Object.keys(TIERS)) await pool(gets.filter((a) => !/\/events|\/stream|backup/.test(a.path)), 8, async (a) => {
    const r = await call('GET', fill(a.path), KA(tier)); asked += 1;
    if (r.status >= 500 && r.status !== 503) (broken[`${a.path} ${r.status} ${(r.body && r.body.error) || ''}`] ||= []).push(tier);
    if (/^\/api\/(admin|sa-console|it-admin)\b/.test(a.path) && !['super_admin', 'crm_admin'].includes(tier) && r.status === 200) adminOpen.push(`${tier} ${a.path}`);
  });
  check('S2 every read address answers all 18 roles without a server error', Object.keys(broken).length === 0, `${asked} requests${Object.keys(broken).length ? `; ${Object.entries(broken).slice(0, 12).map(([k, v]) => `${k} [${v.length} roles]`).join(' | ')}` : ''}`);
  check('S4 administration addresses answer only the Super Admin and the IT Administrator', adminOpen.length === 0, [...new Set(adminOpen)].slice(0, 12).join(' | '));

  // S5 isolation by direct address
  const leaks = [];
  const probe = async (who, uid, list) => { for (const p of list) { const r = await call('GET', p, uid); if (r.status === 200) leaks.push(`${who} ${p}`); } };
  const other = ['/api/leads/ENQ-TN', '/api/leads/ENQ-TN/activity', '/api/leads/ENQ-TN/documents', '/api/leads/ENQ-TN/calls', '/api/quotations/QT-TN', '/api/orders/ORD-TN', '/api/service-complaints/SC-TN'];
  for (const t of ['state_head', 'branch_head', 'sales_manager', 'sales_engineer', 'service_manager', 'service_engineer', 'support', 'amc_coordinator']) await probe(t, KA(t), other);
  await probe('amc_coordinator', KA('amc_coordinator'), ['/api/amc-coordinator/contracts/AMC-TN']);
  await probe('dealer A', KA('dealer'), ['/api/leads/ENQ-DB', '/api/leads/ENQ-KA', '/api/dealer-portal/enquiries/ENQ-DB', '/api/quotations/QT-KA', '/api/orders/ORD-KA']);
  check('S5 people of one state, branch or dealer cannot open records of another by direct address', leaks.length === 0, leaks.join(' | '));
  const listLeak = [];
  for (const t of ['state_head', 'branch_head', 'sales_manager', 'sales_engineer', 'service_manager', 'support', 'amc_coordinator']) for (const p of ['/api/leads', '/api/quotations', '/api/orders', '/api/amc', '/api/service-complaints']) { const r = await call('GET', p, KA(t)); if (/ENQ-TN|QT-TN|ORD-TN|AMC-TN|SC-TN/.test(r.text)) listLeak.push(`${t} ${p}`); }
  check('S5b lists never contain another state', listLeak.length === 0, listLeak.join(' | '));
  const wr = [];
  for (const [t, m, p, b] of [['sales_engineer', 'PATCH', '/api/leads/ENQ-TN', { city: 'Hosur' }], ['state_head', 'POST', '/api/leads/ENQ-TN/assign', { owner_id: KA('sales_engineer'), reason: 'mine please' }], ['service_manager', 'POST', '/api/service-manager/assign', { ticket_id: 'SC-TN', engineer_id: KA('service_engineer') }], ['amc_coordinator', 'POST', '/api/amc/AMC-TN/renew', {}], ['support', 'PATCH', '/api/service-complaints/SC-TN/reassign', { owner_id: KA('service_engineer') }], ['dealer', 'PATCH', '/api/leads/ENQ-DB', { city: 'x' }]]) { const r = await call(m, p, KA(t), b); if (r.status < 400) wr.push(`${t} ${p} ${r.status}`); }
  check('S5c changes to another state or dealer are refused', wr.length === 0, wr.join(' | '));

  // S6 the same action many times at once
  const same = { name: 'Double Click', company: 'Double Foods', phone: '9822200001', source: 'Website', product: 'VFFS', state: 'Karnataka', city: 'Mysuru', notes: 'one press, many requests' };
  const dbl = await Promise.all(Array.from({ length: 15 }, () => call('POST', '/api/leads', KA('inside_sales'), same)));
  const made = db.prepare("SELECT COUNT(*) AS n FROM leads WHERE phone LIKE '%9822200001'").get().n;
  check('S6a 15 identical new enquiries at once make one enquiry', made === 1 && dbl.filter((r) => r.status === 201).length === 1 && dbl.every((r) => r.status < 500), `${made} made; answers ${[...new Set(dbl.map((r) => r.status))].join(',')}`);
  await call('POST', '/api/amc/AMC-KA/renew', KA('amc_coordinator'), { note: 'same terms' });
  const ren = db.prepare("SELECT * FROM amc_renewals WHERE amc_id = 'AMC-KA'").get() || {};
  const ap = await Promise.all(Array.from({ length: 8 }, () => call('POST', `/api/amc-coordinator/proposals/${ren.id}/decision`, users.admin, { decision: 'approve' })));
  const acc = await Promise.all(Array.from({ length: 8 }, () => call('POST', `/api/amc-coordinator/proposals/${ren.id}/customer`, KA('amc_coordinator'), { decision: 'accepted', accepted_how: 'email', accepted_ref: 'mail 20 Dec' })));
  const newA = db.prepare("SELECT COUNT(*) AS n FROM amc WHERE renewed_from_id = 'AMC-KA'").get().n;
  check('S6b 8 approvals and 8 acceptances at once renew the AMC once', newA === 1 && ap.filter((r) => r.status === 200).length === 1 && [...ap, ...acc].every((r) => r.status < 500), `${newA} contract(s); approvals ${ap.map((r) => r.status).join(',')}; acceptances ${acc.map((r) => r.status).join(',')}`);
  const asg = await Promise.all(Array.from({ length: 10 }, () => call('POST', '/api/service-manager/assign', KA('service_manager'), { ticket_id: 'SC-KA', engineer_id: KA('service_engineer') })));
  check('S6c 10 identical engineer assignments at once leave one engineer and no error', db.prepare("SELECT owner_id FROM service_complaints WHERE id = 'SC-KA'").get().owner_id === KA('service_engineer') && asg.some((r) => r.status === 200) && asg.every((r) => r.status < 500), asg.map((r) => r.status).join(','));

  // S7 unique numbers when many people work at once
  const many = await Promise.all(Array.from({ length: 60 }, (_, i) => call('POST', '/api/leads', i % 2 ? KA('inside_sales') : TN('inside_sales'), { ...same, name: `Parallel ${i}`, company: `Parallel ${i} Foods`, phone: `98333${String(10000 + i)}` })));
  const ids = many.filter((r) => r.status === 201).map((r) => r.body.id);
  check('S7 60 people saving a new enquiry at the same moment get 60 different numbers', ids.length === 60 && new Set(ids).size === 60, `${ids.length} made, ${new Set(ids).size} different; ${[...new Set(many.map((r) => r.status))].join(',')} ${(many.find((r) => r.status !== 201) || {}).text || ''}`.slice(0, 300));
  check('S7b the database is sound afterwards', db.prepare('PRAGMA integrity_check').get().integrity_check === 'ok' && db.prepare('PRAGMA foreign_key_check').all().length === 0);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { /* closed */ }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
