'use strict';
/**
 * Owner (3 Nov 2026): one proper price per product, and the customer's price is decided by the Super Admin.
 *   P  scripts/import-price-list.js: cleaning, codes PL-<S.No.>, the sheet's minimum is the one price, placeholders
 *      retired (not deleted), backup first, a re-run keeps a retired item retired
 *   F  quotations: the price-list price is always used; a price typed by the engineer is ignored
 *   C  the customer's lower price, on a new quotation or when the customer calls back about a sent one, goes to the
 *      Super Admin (whatever the engineer's own limit); the Super Admin approves and the quotation carries that price
 *   Q  quotation reference with the owner's prefix: MR/M/Q-0001/2026-27, not MR/M/Q-QT-0001
 * Isolated database; nothing leaves the machine.
 */
const path = require('path'); const fs = require('fs'); const { spawnSync } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'price-list-import', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
try { db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('salesman_discount_rule', '{\"enabled\":false}', ?)").run(Date.now()); } catch (_) { } // 1 Dec 2026: this test checks the approval ladder; the salesman 3% -> State Head rule is off here (test/salesman-discount-rule-verification.js covers it)
const { SECRET } = require('../middleware/auth');

const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' });
};
let server;
async function call(method, route, body, userId) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(userId)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}

(async () => {
  try {
    if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
    const SE = users.rajesh; const SA = users.admin;
    const now = Date.now();

    // ---------------------------------------------------------------- P. import
    const XLSX = require('xlsx');
    const head = ['S.No.', 'Machine / Product', 'Min Price (₹, Ex-GST)', 'Max Price (₹, Ex-GST)', 'Pricing basis / note', 'Website disclaimer'];
    const sheetRows = [head,
      [1, 'Blender', 150000, 650000, 'Capacity based', 'x'],
      [15, 'Shifter', 100000, 500000, 'x', 'x'],
      [32, 'THENKUZAL  MURUKKU MAKING MACHINE - SMALL', 125000, 1200000, 'x', 'x'],
      [87, 'Powering  the Next Generation of Packaging Solutions', 100000, 600000, 'x', 'x'],
      [121, 'Pouch  Inserting Machine', 100000, 600000, 'x', 'x'],
      [133, 'Pouch Inserting Machine', 100000, 600000, 'x', 'x'],
      [192, 'Double Stitching Machine', 20000, 140000, 'x', 'x'],
    ];
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sheetRows), 'Final Website Prices');
    const xfile = path.join(process.env.TEST_TEMP_ROOT, 'prices.xlsx'); XLSX.writeFile(wb, xfile);
    db.prepare(`INSERT OR IGNORE INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at)
      VALUES ('DEMO-OLD', 'DEMO Old Machine', 'Demo', 99000, 0, 15, 18, 1, ?)`).run(now);
    const script = path.join(__dirname, '..', 'scripts', 'import-price-list.js');
    const dry = spawnSync(process.execPath, [script, xfile], { encoding: 'utf8' });
    check('P1 review run changes nothing and writes the review file', dry.status === 0 && /To load: 5\. Skipped: 2\./.test(dry.stdout) && fs.existsSync(xfile.replace(/\.xlsx$/, '-review.csv'))
      && !db.prepare("SELECT 1 FROM product_price_list WHERE product_code LIKE 'PL-%'").get(), dry.stdout + dry.stderr);
    const run = spawnSync(process.execPath, [script, xfile, '--apply', '--db', process.env.TEST_DB_PATH], { encoding: 'utf8' });
    const backup = (run.stdout.match(/Backup: (.+)/) || [])[1];
    check('P2 apply backs the database up first', run.status === 0 && backup && fs.existsSync(backup.trim()), run.stdout + run.stderr);
    const pl = (code) => db.prepare('SELECT * FROM product_price_list WHERE product_code = ?').get(code);
    check('P3 one price per product: the sheet minimum (Blender 1,50,000), code PL-<S.No.>', pl('PL-001') && pl('PL-001').base_selling_price === 150000);
    check('P4 cleaning: spelling (Shifter -> Sifter), capitals and spacing', pl('PL-015').product_name === 'Sifter' && pl('PL-032').product_name === 'Thenkuzal Murukku Making Machine - Small' && pl('PL-121').product_name === 'Pouch Inserting Machine');
    check('P5 the website tagline and the repeated name are not loaded', !pl('PL-087') && !pl('PL-133'));
    check('P6 cost and HSN are left empty (not guessed); GST is 18%', pl('PL-001').purchase_cost === 0 && pl('PL-001').hsn_sac === null && pl('PL-001').gst_pct === 18);
    check('P7 DEMO items are retired, not deleted', pl('DEMO-OLD') && pl('DEMO-OLD').is_active === 0);
    db.prepare("UPDATE product_price_list SET is_active = 0 WHERE product_code = 'PL-192'").run();
    const again = spawnSync(process.execPath, [script, xfile, '--apply', '--db', process.env.TEST_DB_PATH], { encoding: 'utf8' });
    check('P8 a re-run updates in place and keeps a retired item retired', again.status === 0 && db.prepare("SELECT COUNT(*) n FROM product_price_list WHERE product_code LIKE 'PL-%'").get().n === 5 && pl('PL-192').is_active === 0);
    check('P9 the import is in the audit log', !!db.prepare("SELECT 1 FROM audit_logs WHERE action = 'price_list_imported'").get());

    // ---------------------------------------------------------------- F / C. quotations
    const today = new Date(now + 5.5 * 3600000).toISOString().slice(0, 10);
    db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')
      ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in', check_out_at = NULL`).run(SE, today, now, now);
    db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at)
      VALUES ('ENQ-PR-1','Price Customer','Price Foods','9876570011','buyer@price.test','Karnataka','Bengaluru','Karnataka','Website','Blender','assigned',?,?)`).run(SE, now);
    // An engineer who may give up to 5% himself: the customer's price must still go to the Super Admin.
    db.prepare('UPDATE users SET max_discount_pct = 5 WHERE id = ?').run(SE);
    server = await tb.startTestServer();
    const quote = (items, extra = {}) => call('POST', '/api/quotations', { lead_id: 'ENQ-PR-1', items, ...extra }, SE);

    let r = await quote([{ product_code: 'PL-001', quantity: 1, unit_price: 400000 }]);
    check('F1 the price-list price is used; a price typed by the engineer is ignored', r.status === 201 && Number(r.body.base_selling_price) === 150000 && Number(r.body.net_amount) === 150000,
      JSON.stringify({ s: r.status, b: r.body && r.body.base_selling_price, e: r.body && r.body.error }));
    check('F2 at the list price no approval is needed', r.body.approval_status === 'not_required');
    const sentId = r.body.id;
    r = await quote([{ product_code: 'PL-001', quantity: 2 }, { product_code: 'PL-015', quantity: 1 }]);
    check('F3 several machines: list price x quantity (2 x 1,50,000 + 1,00,000)', r.status === 201 && Number(r.body.gross_amount) === 400000);

    r = await quote([{ product_code: 'PL-001', quantity: 1 }], { expected_price: '147000', expected_price_reason: 'Budget' });
    check('C1 new quotation, customer asks 1,47,000 (2%, inside the engineer\'s own 5%): still goes to the Super Admin', r.status === 201 && r.body.approval_status === 'pending' && r.body.required_approver_tier === 'super_admin' && Number(r.body.discount_pct) === 2,
      JSON.stringify({ s: r.status, a: r.body && r.body.approval_status, t: r.body && r.body.required_approver_tier, e: r.body && r.body.error }));

    db.prepare("UPDATE quotations SET status = 'sent' WHERE id = ?").run(sentId);
    r = await call('PATCH', `/api/quotations/${sentId}`, { expected_price: '135000', expected_price_reason: 'Competitor offer', change_reason: 'Customer asked for 135000: Competitor offer' }, SE);
    check('C2 the customer calls back about the sent quotation: the engineer enters 1,35,000, a new version goes to the Super Admin',
      r.status === 200 && r.body.version_number === 2 && r.body.approval_status === 'pending' && r.body.required_approver_tier === 'super_admin' && Number(r.body.net_amount) === 135000,
      JSON.stringify({ s: r.status, v: r.body && r.body.version_number, a: r.body && r.body.approval_status, t: r.body && r.body.required_approver_tier, n: r.body && r.body.net_amount, e: r.body && r.body.error }));
    check('C3 the old version (list price) is kept and the quotation is back to draft until approved', db.prepare('SELECT COUNT(*) n FROM quotation_revisions WHERE quotation_id = ?').get(sentId).n === 1
      && db.prepare('SELECT status FROM quotations WHERE id = ?').get(sentId).status === 'draft');
    check('C4 the Super Admin is told about the request', !!db.prepare("SELECT 1 FROM notifications WHERE user_id = ? AND (message LIKE ? OR title LIKE ?)").get(SA, `%${sentId}%`, `%${sentId}%`));
    r = await call('POST', `/api/quotations/${sentId}/discount-decision`, { action: 'approved', reason: 'OK for this customer' }, SA);
    const after = db.prepare('SELECT approval_status, net_amount, expected_price FROM quotations WHERE id = ?').get(sentId);
    check('C5 the Super Admin approves: the quotation is at the customer\'s price, ready to send again', r.status === 200 && after.approval_status === 'approved' && after.net_amount === 135000 && after.expected_price === 135000,
      JSON.stringify({ s: r.status, after, e: r.body && r.body.error }));
    r = await call('PATCH', `/api/quotations/${sentId}`, { expected_price: '200000', expected_price_reason: 'x' }, SE);
    check('C6 a customer price above the list value is refused (400)', r.status === 400);

    // ---------------------------------------------------------------- Q. quotation reference
    const lhs = require('../services/quotation-letterhead');
    check('Q1 owner prefix: MR/M/Q-0335/2026-27 (no "Q-QT-")', lhs.quotationRef({ id: 'QT-0335', created_at: Date.UTC(2026, 9, 22) }, { ref_prefix: 'MR/M/Q-' }) === 'MR/M/Q-0335/2026-27');
    check('Q2 no prefix: the CRM number as before', lhs.quotationRef({ id: 'QT-0335', created_at: Date.UTC(2026, 9, 22) }, { ref_prefix: '' }) === 'QT-0335/2026-27');
  } catch (err) {
    check('harness execution', false, err.stack || err.message);
  } finally {
    if (server) await server.stop();
    const passed = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
    await tb.runCleanups();
    process.exit(passed === results.length ? 0 : 1);
  }
})();
