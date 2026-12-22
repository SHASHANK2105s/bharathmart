'use strict';
/**
 * Quotation heading (7 Nov 2026): a quotation made from chosen lines without its own heading (Quick Call & Quote) was
 * headed with the enquiry's product interest ("Carton Sealer" over two bagging machines) on the PDF, e-mail and order.
 *   H1 two lines, no heading: the heading names both lines, not the enquiry's product
 *   H2 one line, no heading: the heading is that line's name
 *   H3 an explicit heading is kept as typed
 *   H4 no lines (single product by amount): the enquiry's product is still the fallback
 *   H5 the customer e-mail / PDF heading source (quotation.item) matches the lines
 * Isolated database.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'quotation-heading', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }

(async () => {
  try {
    if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(users.rajesh);
    const tok = jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' });
    db.prepare(`INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at)
      VALUES ('ENQ-HD-1','Heading Customer','Heading Foods','9876502222','Karnataka','Bengaluru','Karnataka','Website','Carton Sealer','assigned',?,?)`).run(u.id, Date.now());
    server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
    const create = async (body) => {
      const r = await fetch(`${server.baseUrl}/api/quotations`, { method: 'POST', headers: { 'content-type': 'application/json', Cookie: `tp_token=${tok}` }, body: JSON.stringify({ lead_id: 'ENQ-HD-1', valid_till: '2099-12-31', ...body }) });
      return { status: r.status, body: await r.json().catch(() => ({})) };
    };
    const two = await create({ items: [{ item_name: 'Manual Bagging', quantity: 1, unit_price: 100000 }, { item_name: 'Fully Automatic Bagging Machine', quantity: 1, unit_price: 175000 }] });
    check('H1 two lines, no heading: the heading names both lines', two.status === 201 && two.body.item === 'Manual Bagging + Fully Automatic Bagging Machine', `${two.status} "${two.body.item}" ${two.body.error || ''}`);
    const one = await create({ items: [{ item_name: 'Semi-auto Bagging', quantity: 2, unit_price: 50000 }] });
    check('H2 one line, no heading: the heading is that line', one.status === 201 && one.body.item === 'Semi-auto Bagging', `"${one.body.item}"`);
    const typed = await create({ item: 'Bagging line for 25 kg sacks', items: [{ item_name: 'Manual Bagging', quantity: 1, unit_price: 100000 }] });
    check('H3 an explicit heading is kept', typed.status === 201 && typed.body.item === 'Bagging line for 25 kg sacks', `"${typed.body.item}"`);
    const plain = await create({ amount: '150000' });
    check('H4 no lines: the enquiry\'s product is still the fallback', plain.status === 201 && plain.body.item === 'Carton Sealer', `${plain.status} "${plain.body.item}" ${plain.body.error || ''}`);
    const stored = db.prepare('SELECT item FROM quotations WHERE id = ?').get(two.body.id);
    check('H5 the stored heading (used by the PDF, e-mail and order) matches the lines', stored && !/carton/i.test(stored.item) && /Bagging/.test(stored.item), stored && stored.item);
  } catch (e) {
    console.error(e); results.push(false);
  } finally {
    if (server) await server.stop();
    const passed = results.filter(Boolean).length;
    console.log(`\n${passed}/${results.length} checks passed`);
    process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
  }
})();
