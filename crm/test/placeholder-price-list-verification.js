'use strict';

/**
 * DEP-2 part 4: the 9 placeholder price-list products (made-up prices and costs) are no longer
 * created in an empty PRODUCTION database unless SEED_PLACEHOLDER_PRICE_LIST=true. Outside
 * production nothing changes, and existing rows are never touched. Temp databases only.
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'placeholder-price-list', isolate: true });
const Database = require('better-sqlite3');

const REPO = path.join(__dirname, '..');
const ROOT = process.env.TEST_TEMP_ROOT;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }

/** Opens the app's database module in a production-like child (clean env, no .env, no TEST_*). */
function productionOpen(dbFile, extra = {}) {
  // A throwaway signing key: production refuses to start without one (middleware/auth.js).
  const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, TMP: process.env.TMP, NODE_ENV: 'production', DATABASE_PATH: dbFile, JWT_SECRET: require('crypto').randomBytes(32).toString('hex'), ...extra };
  return spawnSync(process.execPath, ['-e', `const db=require(${JSON.stringify(path.join(REPO, 'db'))});(db.stageMigrationsPromise||Promise.resolve()).then(()=>db.close())`], { cwd: REPO, env, encoding: 'utf8' });
}
const rows = (dbFile) => { const h = new Database(dbFile, { readonly: true }); try { return h.prepare('SELECT product_code, product_name, base_selling_price FROM product_price_list ORDER BY product_code').all(); } finally { h.close(); } };

async function run() {
  const a = path.join(ROOT, 'prod-empty.db');
  const ra = productionOpen(a);
  check('production, empty database: no placeholder products are created', ra.status === 0 && rows(a).length === 0, `exit=${ra.status} rows=${fs.existsSync(a) ? rows(a).length : 'no db'} ${ra.stderr.slice(0, 200)}`);

  const b = path.join(ROOT, 'prod-demo.db');
  const rb = productionOpen(b, { SEED_PLACEHOLDER_PRICE_LIST: 'true' });
  const bRows = rows(b);
  check('production with SEED_PLACEHOLDER_PRICE_LIST=true (demos): the 9 placeholders are created as before', rb.status === 0 && bRows.length === 9 && bRows.some((r) => r.product_code === 'TP-FM-100'), `rows=${bRows.length}`);

  const c = path.join(ROOT, 'prod-flag-other.db');
  const rc = productionOpen(c, { SEED_PLACEHOLDER_PRICE_LIST: '1' });
  check('only the exact value "true" turns it on ("1" does not)', rc.status === 0 && rows(c).length === 0, `rows=${rows(c).length}`);

  // Outside production (this suite's own isolated test database): unchanged, still seeded.
  const db = require('../db');
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const testRows = db.prepare('SELECT COUNT(*) AS n FROM product_price_list').get().n;
  check('test/development mode: unchanged, the placeholders are still created in an empty database', testRows === 9, `rows=${testRows}`);
  try { db.close(); } catch (_) {}

  // Existing rows are never touched by a production start.
  const h = new Database(a);
  h.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at)
    VALUES ('REAL-1', 'Real Machine', 'Packaging Machinery', 777000, 500000, 10, 18, 1, ?)`).run(Date.now());
  h.close();
  const before = JSON.stringify(rows(a));
  const ra2 = productionOpen(a);
  check('production start on a database that already has real products: rows unchanged (nothing added or removed)', ra2.status === 0 && JSON.stringify(rows(a)) === before && rows(a).length === 1, JSON.stringify(rows(a)));
  const bBefore = JSON.stringify(rows(b));
  const rb2 = productionOpen(b);
  check('production start on a database that already holds the placeholders: they are not deleted or changed', rb2.status === 0 && JSON.stringify(rows(b)) === bBefore && rows(b).length === 9, `rows=${rows(b).length}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(() => {
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
