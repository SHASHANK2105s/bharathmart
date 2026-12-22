// Isolated regression test: matched catalog prices and taxes must override client values.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

// P18: shared isolated setup (own root, marker, backups, session id) instead of relying on the legacy
// fallback that filled those in. Was:
// const root = fs.mkdtempSync(path.join(os.tmpdir(), 'technopac-price-authority-'));
// process.env.TEST_DB_PATH = path.join(root, 'isolated.sqlite');
const tb = require('./_bootstrap');
tb.setup({ name: 'price-master-authority', isolate: true, dotenv: false });
const root = process.env.TEST_TEMP_ROOT;
process.env.NODE_ENV = 'test';
process.env.SEED_DEMO_USERS = 'false';
process.env.SEED_DEMO_DATA = 'false';

const db = require('../db');
try { db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('salesman_discount_rule', '{\"enabled\":false}', ?)").run(Date.now()); } catch (_) { } // 1 Dec 2026: this test checks the approval ladder; the salesman 3% -> State Head rule is off here (test/salesman-discount-rule-verification.js covers it)
const engine = require('../services/rbac-discount-engine');

async function main() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  engine.initRbacAndDiscountTables();
  const code = `PRICE-AUTH-${process.pid}`;
  db.prepare(`INSERT INTO product_price_list
    (product_code, product_name, category, transaction_type, base_selling_price,
     purchase_cost, min_margin_pct, gst_pct, is_active, created_at)
    VALUES (?, ?, 'Test', 'machine_quotation', 125000, 70000, 10, 12, 1, ?)`)
    .run(code, 'Isolated authority test machine', Date.now());

  const single = engine.calculateQuotationCommercials({
    product_code: code,
    item: 'Isolated authority test machine',
    base_selling_price: 1,
    amount: 1,
    quantity: 2,
    gst_pct: 99,
  });
  assert.strictEqual(single.base_selling_price, 125000);
  assert.strictEqual(single.gross_amount, 250000);
  assert.strictEqual(single.gst_pct, 12);
  assert.strictEqual(single.gst_amount, 30000);
  console.log('PASS single-line client price and tax are ignored for a matched catalog item');

  const multi = engine.calculateQuotationCommercials({
    items: [{ product_code: code, item_name: 'Isolated authority test machine', quantity: 3, unit_price: 2, gst_pct: 99 }],
  });
  assert.strictEqual(multi.items[0].unit_price, 125000);
  assert.strictEqual(multi.items[0].gross_amount, 375000);
  assert.strictEqual(multi.items[0].gst_pct, 12);
  assert.strictEqual(multi.total_amount, 420000);
  console.log('PASS multi-line client price and tax are ignored for a matched catalog item');
}

main().catch((err) => {
  console.error(err.stack || err);
  process.exitCode = 1;
}).finally(() => {
  try { db.close(); } catch (_) {}
  try { fs.rmSync(root, { recursive: true, force: true }); } catch (err) {
    console.error(`Unable to clean the isolated test root ${root}: ${err.message}`);
    process.exitCode = 1;
  }
});
