'use strict';
/**
 * Owner's model-wise price list (3 Nov 2026), scripts/import-model-price-list.js:
 *   M1-M4 own models (TPM-): one price per product, so MS and SS 304 rates are two products; model and material
 *         printed as the spec bullets
 *   M5-M8 bought-out machines (SEC-): Chennai price kept as the confidential cost, selling price = cost + 30%,
 *         cost masked for a Sales Engineer
 *   M9    the same machine already in the website list (PL-) is retired, not deleted, so names stay unique
 *   M10   a review run changes nothing; a second apply updates in place
 * Isolated database; nothing leaves the machine.
 */
const path = require('path'); const { spawnSync } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'model-price-list', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' });
};
let server;

(async () => {
  try {
    if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
    const XLSX = require('xlsx');
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Section']]), 'Packing Machines');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      ['Machine name', 'Model no.', 'Unit price Delhi/Kolkata', 'Unit price Chennai', 'Delhi+30%', 'Chennai+30%'],
      ['CONTINUOUS BAND SEALER WITH CODING', 'SPCS 900 C', 20000, 19500, '', ''],
      ['EDGE CARTON SEALER', 'SP102 TU EC', 525000, 515000, '', ''],
      ['Tunnel', '', '', '', '', ''],
    ]), 'Secondary Packaging');
    const xfile = path.join(process.env.TEST_TEMP_ROOT, 'models.xlsx'); XLSX.writeFile(wb, xfile);
    const now = Date.now();
    db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at)
      VALUES ('PL-060', 'Flow Wrapping Machine', 'Packing Machines', 100000, 0, 15, 18, 1, ?)`).run(now);
    const script = path.join(__dirname, '..', 'scripts', 'import-model-price-list.js');
    const dry = spawnSync(process.execPath, [script, xfile], { encoding: 'utf8' });
    check('M10a review run: counts printed, nothing written', dry.status === 0 && /Packing Machines: 88 loaded/.test(dry.stdout) && /Secondary Packaging: 2 loaded, 1 not loaded/.test(dry.stdout)
      && !db.prepare("SELECT 1 FROM product_price_list WHERE product_code LIKE 'TPM-%'").get(), dry.stdout + dry.stderr);
    const run = spawnSync(process.execPath, [script, xfile, '--apply', '--db', process.env.TEST_DB_PATH], { encoding: 'utf8' });
    check('apply runs and backs up first', run.status === 0 && /Backup: /.test(run.stdout), run.stdout + run.stderr);
    const pl = (code) => db.prepare('SELECT * FROM product_price_list WHERE product_code = ?').get(code);
    const cbs = pl('TPM-002'); const cbsSS = pl('TPM-002-SS');
    check('M1 CBS V-910: two products, (MS) 1,60,000 and (SS 304) 2,50,000', cbs && cbs.product_name === 'Continuous Band Sealer (MS)' && cbs.base_selling_price === 160000
      && cbsSS && cbsSS.product_name === 'Continuous Band Sealer (SS 304)' && cbsSS.base_selling_price === 250000, JSON.stringify([cbs, cbsSS]));
    check('M2 a single rate is one product (A-25 6,50,000)', pl('TPM-010').base_selling_price === 650000 && pl('TPM-010').product_name === 'Fully Automatic Powder Filling Machine A-25');
    check('M3 "SS 316: 30% higher" adds an SS 316 product (Two Head Linear Weigher 3,50,000 -> 4,55,000)', pl('TPM-050').base_selling_price === 350000 && pl('TPM-050-316').base_selling_price === 455000);
    check('M4 model and material printed as the specification bullets; no cost entered', cbs.description === 'Model: CBS V-910\nMaterial: MS' && cbsSS.description === 'Model: CBS V-910\nMaterial: SS 304' && cbs.purchase_cost === 0 && cbs.hsn_sac === null);
    const sec = pl('SEC-001');
    check('M5 bought-out: Chennai price is the cost, selling = cost + 30% to the nearest 100 (19,500 -> 25,400)', sec && sec.purchase_cost === 19500 && sec.base_selling_price === 25400, JSON.stringify(sec));
    check('M6 name tidied, category set', sec.product_name === 'Continuous Band Sealer with Coding' && sec.category === 'Band Sealers' && pl('SEC-002').category === 'Carton Sealers & Taping');
    check('M7 a fragment row without a price is not loaded', !pl('SEC-003'));
    check('M9 the website item with the same name is retired (kept), the model price replaces it', pl('PL-060').is_active === 0 && pl('TPM-149').is_active === 1 && pl('TPM-149').product_name === 'Flow Wrapping Machine');
    const total = db.prepare("SELECT COUNT(*) n FROM product_price_list WHERE product_code LIKE 'TPM-%' OR product_code LIKE 'SEC-%'").get().n;
    const again = spawnSync(process.execPath, [script, xfile, '--apply', '--db', process.env.TEST_DB_PATH], { encoding: 'utf8' });
    check('M10b a second apply updates in place (no new rows)', again.status === 0 && db.prepare("SELECT COUNT(*) n FROM product_price_list WHERE product_code LIKE 'TPM-%' OR product_code LIKE 'SEC-%'").get().n === total, String(total));

    server = await tb.startTestServer();
    const res = await fetch(`${server.baseUrl}/api/settings/price-list`, { headers: { Cookie: `tp_token=${tokenFor(users.rajesh)}` } });
    const body = await res.json();
    const seen = (body.items || []).find((x) => x.product_code === 'SEC-002');
    check('M8 a Sales Engineer sees the selling price, never the purchase cost', res.status === 200 && seen && seen.base_selling_price === 669500 && seen.purchase_cost === null, JSON.stringify({ s: res.status, seen }));
  } catch (err) {
    check('harness execution', false, err.stack || err.message);
  } finally {
    if (server) await server.stop();
    const passed = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
    await tb.runCleanups();
    process.exitCode = passed === results.length ? 0 : 1;
    setTimeout(() => process.exit(process.exitCode), 100); // let closing handles finish (Windows libuv assertion on an immediate exit)
  }
})();
