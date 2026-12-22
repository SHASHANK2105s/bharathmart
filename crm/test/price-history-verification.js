'use strict';

/**
 * Price history per price-list item (2 Nov 2026), on an isolated database: the Super Admin adds a machine, changes its
 * price twice and its minimum margin once, and edits its specifications. The history lists every change newest first
 * with who made it; the minimum margin appears only for roles allowed to see confidential margins; a quotation made
 * before a price change keeps its price.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'price-history', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };

(async () => {
  let server;
  try {
    await db.stageMigrationsPromise;
    const SA = users.admin; const SE = users.rajesh;
    server = await tb.startTestServer();
    const call = async (method, route, body, uid) => { const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined }); let d = null; try { d = await res.json(); } catch (_) {} return { status: res.status, body: d }; };
    let r = await call('POST', '/api/settings/price-list', { product_code: 'PH-1', product_name: 'History Sealer', category: 'Sealing', base_selling_price: 400000, purchase_cost: 250000, min_margin_pct: 15, gst_pct: 18 }, SA);
    const id = r.body && (r.body.id || (r.body.item && r.body.item.id));
    check('1 Super Admin adds a machine at Rs 4,00,000', [200, 201].includes(r.status) && !!id, `${r.status} ${JSON.stringify(r.body).slice(0, 120)}`);
    db.prepare(`INSERT INTO leads (id, name, phone, state, status, created_at) VALUES ('ENQ-PH-1', 'Price Buyer', '9876544444', 'Karnataka', 'contacted', ?)`).run(Date.now());
    db.prepare(`INSERT INTO quotations (id, lead_id, item, amount, status, created_at, created_by, approval_status, total_amount, base_selling_price) VALUES ('QT-PH-1', 'ENQ-PH-1', 'History Sealer', '400000', 'sent', ?, ?, 'not_required', 472000, 400000)`).run(Date.now(), SE);
    const step = (ms) => new Promise((res) => setTimeout(res, ms));
    await step(5); r = await call('PUT', `/api/settings/price-list/${id}`, { base_selling_price: 420000 }, SA);
    const okA = r.status === 200;
    await step(5); r = await call('PUT', `/api/settings/price-list/${id}`, { base_selling_price: 410000, min_margin_pct: 18 }, SA);
    const okB = r.status === 200;
    await step(5); r = await call('PUT', `/api/settings/price-list/${id}`, { description: 'Impulse sealing\nSS 304 body' }, SA);
    check('2 two price changes, a margin change and a specification edit are saved', okA && okB && r.status === 200, `${r.status} ${r.body && r.body.error}`);
    r = await call('GET', `/api/settings/price-list/${id}/history`, null, SA);
    const h = (r.body && r.body.history) || [];
    check('3 the history lists all 4 events newest first: specifications, 4,20,000 -> 4,10,000, 4,00,000 -> 4,20,000, added',
      r.status === 200 && h.length === 4 && h[0].kind === 'details_changed' && h[1].kind === 'price_changed' && h[1].from_price === 420000 && h[1].to_price === 410000
        && h[2].from_price === 400000 && h[2].to_price === 420000 && h[3].kind === 'created' && h.every((x) => x.by), JSON.stringify(h.map((x) => [x.kind, x.from_price, x.to_price])));
    check('4 the Super Admin sees the minimum margin change (15% -> 18%) on that price change', h[1] && h[1].from_margin_pct === 15 && h[1].to_margin_pct === 18, JSON.stringify(h[1]));
    r = await call('GET', `/api/settings/price-list/${id}/history`, null, SE);
    const hs = (r.body && r.body.history) || [];
    check('5 a Sales Engineer sees the price changes but never the margin', r.status === 200 && hs.length === 4 && hs.every((x) => x.from_margin_pct === undefined && x.to_margin_pct === undefined), `${r.status} ${JSON.stringify(hs[1])}`);
    const q = db.prepare("SELECT total_amount, base_selling_price FROM quotations WHERE id = 'QT-PH-1'").get();
    check('6 the quotation made before the changes keeps its price (Rs 4,00,000 basic)', q.base_selling_price === 400000 && q.total_amount === 472000, JSON.stringify(q));
    r = await call('GET', '/api/settings/price-list/999999/history', null, SA);
    check('7 unknown item: 404', r.status === 404);
  } catch (e) {
    check('harness execution', false, e.stack || e.message);
  } finally {
    if (server) await server.stop();
    const passed = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
    await tb.runCleanups();
    process.exit(passed === results.length ? 0 : 1);
  }
})();
