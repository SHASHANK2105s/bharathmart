'use strict';

/**
 * Who sees money and business records (19 Dec 2026, owner decisions on cross-panel findings X2-X4).
 * Isolated DB with the test logins and the demo data; distinctive amounts are written on one order and its quotation.
 * Every GET route of the API (found in server.js + routes/*.js) is called as each restricted role and the answers are
 * searched for those amounts. The Super Admin run proves the probe finds them when they are allowed.
 *   X2 the IT Administrator: no enquiries, quotations, orders, payments or business exports (403, audited); a technical
 *      record check without names, phones or amounts.
 *   X3 Production, Stores, the Support and AMC coordinators and the Service Engineer: no prices, values, GST or payments
 *      in any API answer; operational clearance instead.
 *   X4 the original customer PO, quotation PDF, order confirmation and proforma are refused to those roles; Production
 *      gets the manufacturing sheet (no prices).
 */
const path = require('path'); const fs = require('fs');
const tb = require('./_bootstrap');
tb.setup({ name: 'money-visibility', isolate: true });
const db = require('../db');
const { execFileSync: run } = require('child_process');

const ROOT = path.join(__dirname, '..');
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); };
let srv; let BASE = '';
async function get(p, cookie) {
  try { const r = await fetch(`${BASE}${p}`, { headers: cookie ? { cookie } : {}, redirect: 'manual', signal: AbortSignal.timeout(20000) }); return { status: r.status, text: await r.text() }; }
  catch (e) { return { status: 0, text: e.message }; }
}
const MARKERS = ['8765432', '87,65,432', '8,765,432', '7654321', '76,54,321', '7,654,321', '9876543', '98,76,543', '9,876,543', '1337100', '13,37,100'];

async function run_() {
  await Promise.resolve(db.stageMigrationsPromise);
  const PW = 'Probe#2026x';
  run(process.execPath, [path.join(ROOT, 'scripts', 'create-test-accounts.js')], { cwd: ROOT, env: tb.spawnEnv({ DATABASE_PATH: process.env.TEST_DB_PATH, TEST_ACCOUNTS_PASSWORD: PW }), stdio: 'ignore' });
  run(process.execPath, [path.join(ROOT, 'scripts', 'seed-demo-data.js')], { cwd: ROOT, env: tb.spawnEnv({ DATABASE_PATH: process.env.TEST_DB_PATH }), stdio: 'ignore' });
  const o = db.prepare("SELECT * FROM orders WHERE confirmation_status = 'confirmed' ORDER BY id LIMIT 1").get() || db.prepare('SELECT * FROM orders ORDER BY id LIMIT 1').get();
  db.prepare("UPDATE orders SET amount = '7654321', total_amount = 8765432, net_amount = 7428332, gst_amount = 1337100 WHERE id = ?").run(o.id);
  const q = db.prepare('SELECT * FROM quotations WHERE lead_id = ? ORDER BY id LIMIT 1').get(o.lead_id);
  if (q) db.prepare("UPDATE quotations SET amount = '9876543', total_amount = 9876543 WHERE id = ?").run(q.id);
  const ids = { order: o.id, lead: o.lead_id, quote: q ? q.id : 'QT-NONE' };
  srv = await tb.startTestServer({ timeoutMs: 120000 }); BASE = srv.baseUrl;

  // Every GET route: mount prefix from server.js + path from the router file (:id -> the seeded order / lead / quotation).
  const server = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  const mounts = [...server.matchAll(/app\.use\('(\/api\/[^']+)'\s*,\s*require\('\.\/routes\/([^']+)'\)(\.staff)?\)/g)].map((m) => [m[1], m[2]]);
  for (const [v, f] of [['leadsRouter', 'leads'], ['tasksRouter', 'tasks'], ['quotationsRouter', 'quotations'], ['amcRouter', 'amc'], ['serviceComplaintsRouter', 'service-complaints'], ['notificationsRouter', 'notifications']]) {
    const m = server.match(new RegExp(`app\\.use\\('(/api/[^']+)'\\s*,\\s*${v}\\)`)); if (m) mounts.push([m[1], f]);
  }
  const eps = new Set([`/api/leads/${ids.lead}`, `/api/orders/${ids.order}`, `/api/quotations/${ids.quote}`]);
  for (const [prefix, file] of mounts) {
    let src = ''; try { src = fs.readFileSync(path.join(ROOT, 'routes', `${file.replace(/\.js$/, '')}.js`), 'utf8'); } catch (_) { continue; }
    for (const m of src.matchAll(/router\.get\(\s*(\[[^\]]+\]|'[^']*')/g)) {
      const paths = m[1].startsWith('[') ? [...m[1].matchAll(/'([^']*)'/g)].map((x) => x[1]) : [m[1].slice(1, -1)];
      for (let p of paths) {
        p = p.replace(/:(id|orderId|order_id)\b/g, () => (/order|production|dispatch|confirm/.test(prefix + p) ? ids.order : /quot/.test(prefix + p) ? ids.quote : /lead|enquir/.test(prefix + p) ? ids.lead : ids.order))
          .replace(/:leadId\b/g, ids.lead).replace(/:quoteId\b/g, ids.quote);
        if (/:/.test(p) || /backup|logout|stream|events/.test(p)) continue;
        eps.add((prefix + (p === '/' ? '' : p)).replace(/\/+$/, '') || prefix);
      }
    }
  }
  const login = async (slug) => {
    const r = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: `${slug}@technopac.test`, password: PW }) });
    return (r.headers.getSetCookie ? r.headers.getSetCookie() : [r.headers.get('set-cookie')]).filter(Boolean).map((c) => c.split(';')[0]).join('; ');
  };
  const scan = async (cookie) => { const hits = []; let ok = 0; for (const ep of [...eps].sort()) { const r = await get(ep, cookie); if (r.status !== 200) continue; ok += 1; const f = MARKERS.filter((m) => r.text.includes(m)); if (f.length) hits.push(`${ep} [${f.join(',')}]`); } return { ok, hits }; };

  const sa = await scan(await login('superadmin'));
  check(`Probe works: the Super Admin finds the seeded amounts (${eps.size} GET routes)`, sa.hits.length >= 10 && sa.hits.some((h) => h.startsWith('/api/orders')), `${sa.hits.length} answers with amounts`);

  const DOCS = [`/api/quotations/${ids.quote}/pdf`, `/api/order-confirmations/${ids.order}`, `/api/orders/${ids.order}/po/download`, '/api/proforma-invoices', '/api/collections/pending', '/api/quotations/customer-pos'];
  for (const [slug, label] of [['production', 'Production'], ['purchase', 'Stores'], ['support', 'Support Coordinator'], ['amccoordinator', 'AMC Coordinator'], ['serviceengineer', 'Service Engineer'], ['itadmin', 'IT Administrator']]) {
    const cookie = await login(slug);
    const s = await scan(cookie);
    check(`X3: ${label} - no price, value, GST or payment in any API answer`, s.ok > 50 && s.hits.length === 0, `${s.ok} answers read; ${s.hits.join(' | ') || 'no amounts'}`);
    const d = await Promise.all(DOCS.map((p) => get(p, cookie)));
    check(`X4: ${label} - quotation PDF, order confirmation, original PO, proforma, collections and customer POs refused`, d.every((r) => r.status === 403), DOCS.map((p, i) => `${p.split('/').slice(-2).join('/')}=${d[i].status}`).join(' '));
    if (slug !== 'itadmin') { // the page shell asks every Payments-view role for "my collections": empty, no amounts, no refusal
      const mine = await get('/api/collections/mine', cookie); let mb = {}; try { mb = JSON.parse(mine.text); } catch (_) { /* not JSON */ }
      check(`X3: ${label} - "my collections" answers empty with money hidden (no refused call on page load)`, mine.status === 200 && mb.money_hidden === true && Array.isArray(mb.items) && mb.items.length === 0, `${mine.status} ${mine.text.slice(0, 120)}`);
    }
  }

  const prodCookie = await login('production');
  const ord = await get(`/api/orders/${ids.order}`, prodCookie); let oj = {}; try { oj = JSON.parse(ord.text); } catch (_) { oj = {}; }
  const sheet = await get(`/api/production-panel/jobs/${ids.order}/manufacturing-sheet`, prodCookie);
  check('X3/X4: Production gets the operational clearance on the order and a manufacturing sheet without prices',
    ord.status === 200 && oj.operational_clearance && oj.money_hidden === true && sheet.status === 200 && /Manufacturing requirement sheet/.test(sheet.text) && !MARKERS.some((m) => sheet.text.includes(m)) && !/payment terms:|₹/i.test(sheet.text.replace(/Contains no prices, values, taxes or payment terms/, '')),
    `order=${ord.status} clearance=${JSON.stringify(oj.operational_clearance)} sheet=${sheet.status}`);

  const itCookie = await login('itadmin');
  const itB = await Promise.all(['/api/leads', `/api/leads/${ids.lead}`, '/api/orders', `/api/quotations/${ids.quote}`, '/api/enquiry-desk', '/api/export/leads', '/api/reports/summary', '/api/dealers'].map((p) => get(p, itCookie)));
  const itAudit = db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'it_business_data_refused'").get().n;
  check('X2: the IT Administrator cannot open enquiries, orders, quotations, the enquiry desk, business exports, reports or dealers (403, audited)',
    itB.every((r) => r.status === 403 && /IT_NO_BUSINESS_DATA/.test(r.text)) && itAudit >= 8, `${itB.map((r) => r.status).join(',')} audited=${itAudit}`);
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(ids.lead);
  const rc = await get(`/api/it-admin/record-check/${ids.lead}`, itCookie); const rcOrd = await get(`/api/it-admin/record-check/${ids.order}`, itCookie);
  check('X2: the IT record check gives stage, assignment and timestamps without the customer name, phone or amounts',
    rc.status === 200 && /"status"/.test(rc.text) && !(lead.name && rc.text.includes(lead.name)) && !(lead.phone && rc.text.includes(lead.phone)) && rcOrd.status === 200 && !MARKERS.some((m) => rcOrd.text.includes(m)),
    `${rc.status} ${rcOrd.status} ${rc.text.slice(0, 120)}`);
  const itOk = await Promise.all(['/api/it-admin/overview', '/api/it-admin/health', '/api/it-admin/logs', '/api/it-admin/dealer-logins'].map((p) => get(p, itCookie)));
  check('X2: the IT Administrator keeps the technical screens (overview, health, logs, dealer logins)', itOk.every((r) => r.status === 200), itOk.map((r) => r.status).join(','));
}

run_().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (srv) await tb.stopChild(srv.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { /* closed */ }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
