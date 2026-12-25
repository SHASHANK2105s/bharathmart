'use strict';
/**
 * Start script for a hosted DEMO copy (25 Nov 2026, e.g. Render free plan; see render.yaml and docs/DEMO_DEPLOY.md).
 *
 *   DEMO_SITE=1   required; without it this simply starts the normal server.
 *
 * On a fresh (empty) database it creates the schema, the TEST accounts (scripts/create-test-accounts.js, password from
 * TEST_ACCOUNTS_PASSWORD) and the DEMO data (scripts/seed-demo-data.js), then starts server.js. On a free host the disk
 * is wiped on every restart, so the demo returns to this clean state - nobody's real data is ever on it.
 */
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
if (process.env.DEMO_SITE !== '1') { require(path.join(ROOT, 'server.js')); return; }

const run = (args) => execFileSync(process.execPath, args, { cwd: ROOT, stdio: 'inherit', env: process.env });
try {
  // 1. schema + migrations (db/index.js runs schema.sql on open)
  // (also the tables a few modules create on first use, so every demo record can be added)
  run(['-e', "const db=require('./db'); Promise.resolve(db.stageMigrationsPromise).then(()=>{ for (const m of ['lead-duplicates','collections','production-panel','purchase-panel']) { try { require('./services/'+m).ensureSchema(); } catch (e) { console.log('[demo] '+m+': '+e.message); } } const n=db.prepare(\"SELECT COUNT(*) AS n FROM users WHERE email LIKE '%@technopac.test'\").get().n; db.close(); process.exit(n > 0 ? 3 : 0); })"]);
  console.log('[demo] empty database: creating test accounts and demo data');
  run([path.join('scripts', 'create-test-accounts.js')]);
  run([path.join('scripts', 'seed-demo-data.js')]);
  // Price list for quotations: selling prices only (data/demo/price-list.json has no purchase cost).
  run(['-e', "const db=require('./db'); Promise.resolve(db.stageMigrationsPromise).then(()=>{ const f=require('./data/demo/price-list.json'); const cols=new Set(db.prepare('PRAGMA table_info(product_price_list)').all().map((c)=>c.name)); if (db.prepare('SELECT COUNT(*) AS n FROM product_price_list').get().n === 0) { const tx=db.transaction((rows)=>{ for (const r of rows) { const k=Object.keys(r).filter((c)=>cols.has(c) && c !== 'id' && c !== 'purchase_cost'); db.prepare('INSERT INTO product_price_list ('+k.join(',')+') VALUES ('+k.map(()=>'?').join(',')+')').run(...k.map((c)=>r[c])); } }); tx(f.rows); console.log('[demo] price list loaded: '+f.rows.length+' products (no purchase cost)'); } db.close(); });"]);
  // 19 Dec 2026 owner decisions, stored as the Super Admin settings they are (changeable on Setup > Price list &
  // discounts and Production rules): discounts SE 3% / Branch Head 5% / State Head 7% / Super Admin above; dispatch
  // clearance by Accounts ON. Only written when not set yet.
  run(['-e', "const db=require('./db'); Promise.resolve(db.stageMigrationsPromise).then(()=>{ const ins=db.prepare('INSERT OR IGNORE INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)'); ins.run('salesman_discount_rule', JSON.stringify({ enabled: true, self_max_pct: 3, branch_head_max_pct: 5, state_head_max_pct: 7 }), Date.now()); ins.run('require_dispatch_clearance', 'true', Date.now()); console.log('[demo] approved settings: discounts 3/5/7, dispatch clearance ON'); })"]);
} catch (e) {
  if (e.status === 3) console.log('[demo] test accounts already exist: no seeding');
  else { console.error('[demo] seeding failed:', e.message); process.exit(1); }
}
require(path.join(ROOT, 'server.js'));
