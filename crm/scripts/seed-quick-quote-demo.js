'use strict';
/**
 * Demo data for testing Quick Call & Quote (owner request, 26 Oct 2026). Development / demo databases only.
 *   node scripts/seed-quick-quote-demo.js            add (refuses if already present)
 *   node scripts/seed-quick-quote-demo.js --remove   remove these demo rows (and quotations made on them while testing)
 *   node scripts/seed-quick-quote-demo.js --reset    remove, then add again with fresh times
 *   node scripts/seed-quick-quote-demo.js --fresh    add 3 more DEMO enquiries assigned right now (Fresh Leads on My Day)
 * Adds, all marked DEMO:
 *   - 6 price-list machines (codes DEMO-...), names, prices and specifications taken from the owner's own quotation
 *     format (MR/M/Q-A00335), labelled "DEMO" - these are not an approved price list;
 *   - 9 enquiries (ENQ-DEMO-QQ1 ... QQ9, three of them fresh today) for salesengineer@technopac.test with fictional customers: one new, one with a
 *     call-back that was due yesterday, one due an hour ago, one due later today, one tomorrow morning, one in 2 days.
 * Safety: refuses NODE_ENV=production; writes a full backup next to the database first; only rows whose id contains
 * DEMO are touched.
 */
const path = require('path'); const fs = require('fs');
const Database = require('better-sqlite3');
const ROOT = path.join(__dirname, '..');
try { process.loadEnvFile(path.join(ROOT, '.env')); } catch (_) { /* no .env */ }
if (String(process.env.NODE_ENV || '').toLowerCase() === 'production') { console.error('Refusing to run: NODE_ENV is production.'); process.exit(1); }
// Same database the app uses (as scripts/seed-demo-data.js); opened directly, without starting the app.
const DB_PATH = path.resolve(process.env.DATABASE_PATH || process.env.DB_PATH || path.join(ROOT, 'db', 'technopac.db'));
if (!fs.existsSync(DB_PATH)) { console.error(`Database not found: ${DB_PATH}`); process.exit(1); }
const db = new Database(DB_PATH);
db.pragma('busy_timeout = 10000');
const MODE = process.argv.includes('--remove') ? 'remove' : process.argv.includes('--reset') ? 'reset' : process.argv.includes('--fresh') ? 'fresh' : 'add';
const LEAD_LIKE = 'ENQ-DEMO-QQ%'; const CODE_LIKE = 'DEMO-%';

const MACHINES = [
  ['DEMO-FFS-10', 'DEMO Small 10 ml FFS Machine - Single Head', 'Pouch Packaging', 550000,
    'Type: Vertical Form-Fill-Seal (FFS), single lane\nFilling range: 5-15 ml adjustable\nFilling system: Pneumatic piston filler with anti-drip nozzle\nHopper: 20 L SS304 with level sensor\nSealing: 3-side / 4-side, PID-controlled heat-seal jaws\nRated speed: up to 40 sachets/min\nControl: PLC, HMI touch screen\nPower: 2-3 kW; Air: 6 bar'],
  ['DEMO-SEMI-FILL', 'DEMO Semi-Automatic Liquid Filling Machine', 'Filling Machines', 300000,
    'Type: Semi-automatic pneumatic piston filler, twin nozzle\nFilling range: 100 ml - 1000 ml adjustable\nContact parts: SS304 hopper (50 L)\nFilling accuracy: +/-1%\nOutput: 10-16 fills/min\nPower: 0.25 kW, single phase; Air: 6 bar'],
  ['DEMO-BAND-SEAL', 'DEMO Continuous Band Sealing Machine (Horizontal)', 'Capping & Sealing', 225000,
    'Type: Continuous band sealer, horizontal conveyor with variable speed\nSeal width: approx. 10 mm; Temperature: 0-300 C, digital PID\nConveyor speed: 0-12 m/min\nCoding: Integrated ink-roll / embossing batch and date coder\nBody: SS304; Power: approx. 1 kW, single phase'],
  ['DEMO-RIBBON-25', 'DEMO Ribbon Blender 25 kg/batch', 'Mixing', 175000,
    'Capacity: 25 kg per batch\nApplication: Dry premix of sugar and thickener\nContact parts: SS304'],
  ['DEMO-CAPPER', 'DEMO Semi-Automatic Bottle Capping Machine', 'Capping & Sealing', 110000,
    'Type: Semi-automatic screw capper\nCaps: 20-60 mm\nContact parts: SS304'],
  ['DEMO-MIX-350', 'DEMO Mixing Tank 350 L', 'Process Equipment', 185000,
    'Capacity: 350 Litres (working volume approx. 270 L)\nType: SS304 food-grade tank with top-mounted agitator, 1 HP\nDiameter approx. 900 mm; outlet 1.5 inch'],
];

const cols = (t) => new Set(db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name));
const tables = () => db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name);
function insert(table, row) {
  const have = cols(table); const keys = Object.keys(row).filter((k) => have.has(k) && row[k] !== undefined);
  return db.prepare(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map((k) => row[k]));
}

function remove() {
  const leadIds = db.prepare('SELECT id FROM leads WHERE id LIKE ?').all(LEAD_LIKE).map((r) => r.id);
  const quoteIds = leadIds.length ? db.prepare(`SELECT id FROM quotations WHERE lead_id IN (${leadIds.map(() => '?').join(',')})`).all(...leadIds).map((r) => r.id) : [];
  let n = 0;
  db.transaction(() => {
    for (const t of tables()) {
      const c = cols(t);
      if (quoteIds.length && c.has('quotation_id')) n += db.prepare(`DELETE FROM ${t} WHERE quotation_id IN (${quoteIds.map(() => '?').join(',')})`).run(...quoteIds).changes;
      if (leadIds.length && c.has('lead_id') && t !== 'leads') n += db.prepare(`DELETE FROM ${t} WHERE lead_id IN (${leadIds.map(() => '?').join(',')})`).run(...leadIds).changes;
    }
    if (quoteIds.length) n += db.prepare(`DELETE FROM quotations WHERE id IN (${quoteIds.map(() => '?').join(',')})`).run(...quoteIds).changes;
    n += db.prepare('DELETE FROM leads WHERE id LIKE ?').run(LEAD_LIKE).changes;
    n += db.prepare('DELETE FROM product_price_list WHERE product_code LIKE ?').run(CODE_LIKE).changes;
  })();
  console.log(`Removed ${n} demo rows (${leadIds.length} enquiries, ${quoteIds.length} quotations made on them).`);
}

function add() {
  // Adds only what is missing, so running it again never touches enquiries already used for testing (--reset recreates all).
  const se = db.prepare("SELECT id, state, branch FROM users WHERE lower(email) = 'salesengineer@technopac.test'").get();
  if (!se) { console.error('salesengineer@technopac.test not found: run scripts/create-test-accounts.js first.'); process.exit(1); }
  const now = Date.now(); const H = 3600e3;
  const at = (days, hour, min = 0) => { const d = new Date(now); d.setDate(d.getDate() + days); d.setHours(hour, min, 0, 0); return d.getTime(); };
  db.transaction(() => {
    for (const [code, name, category, price, specs] of MACHINES) {
      if (db.prepare('SELECT 1 FROM product_price_list WHERE product_code = ?').get(code)) continue;
      insert('product_price_list', { product_code: code, product_name: name, category, transaction_type: 'machine_quotation', base_selling_price: price, purchase_cost: 0, min_margin_pct: 0,
        gst_pct: 18, hsn_sac: '8422', unit: 'Nos', description: specs, is_active: 1, updated_at: now, created_at: now });
    }
    const leads = [
      ['ENQ-DEMO-QQ1', 'DEMO Arun Kumar', 'DEMO Mysore Ketchup Works', '9845800901', 'Mysuru', 'Ketchup sachet packing', 'assigned', null, null],
      ['ENQ-DEMO-QQ2', 'DEMO Lakshmi R', 'DEMO Coorg Spices', '9845800902', 'Madikeri', 'Spice pouch packing', 'contacted', at(-1, 16), 'rnr'],
      ['ENQ-DEMO-QQ3', 'DEMO Imran S', 'DEMO Hubli Oils', '9845800903', 'Hubballi', 'Oil bottle filling', 'contacted', now - H, 'callback'],
      ['ENQ-DEMO-QQ4', 'DEMO Kavya N', 'DEMO Udupi Pickles', '9845800904', 'Udupi', 'Pickle jar filling and capping', 'contacted', now + 2 * H, 'busy_callback'],
      ['ENQ-DEMO-QQ5', 'DEMO Rahul P', 'DEMO Bengaluru Snacks', '9845800905', 'Bengaluru', 'Snack pouch sealing', 'contacted', at(1, 10), 'callback'],
      ['ENQ-DEMO-QQ6', 'DEMO Fathima Z', 'DEMO Mangaluru Masala', '9845800906', 'Mangaluru', 'Masala powder blending', 'contacted', at(2, 11, 30), 'interested'],
      // Fresh enquiries assigned today, not called yet: they appear on top of My Day as 'New enquiry - call now'.
      ['ENQ-DEMO-QQ7', 'DEMO Suresh B', 'DEMO Hassan Dairy', '9845800907', 'Hassan', 'Milk pouch packing', 'assigned', null, null, 25],
      ['ENQ-DEMO-QQ8', 'DEMO Meena K', 'DEMO Tumakuru Foods', '9845800908', 'Tumakuru', 'Ketchup bottle filling', 'assigned', null, null, 10],
      ['ENQ-DEMO-QQ9', 'DEMO Prakash V', 'DEMO Shivamogga Agro', '9845800909', 'Shivamogga', 'Areca powder pouch packing', 'new', null, null, 2],
    ];
    let added = 0;
    for (const [id, name, company, phone, city, product, status, cb, disp, minsAgo] of leads) {
      if (db.prepare('SELECT 1 FROM leads WHERE id = ?').get(id)) continue;
      const born = minsAgo ? now - minsAgo * 60e3 : now - 2 * 86400e3; added += 1;
      insert('leads', { id, name, company, phone, email: `${id.toLowerCase()}@example.test`, city, state: se.state || 'Karnataka', branch: se.branch || se.state || 'Karnataka',
        source: minsAgo ? 'IndiaMART' : 'Website', product, status, owner_id: se.id, assigned_at: born, callback_at: cb, disposition: disp, disposition_updated_at: disp ? now - 3 * H : null,
        first_contacted_at: status === 'contacted' ? born : null, created_at: born, updated_at: now });
    }
    console.log(`Enquiries added: ${added} (existing ones left as they are).`);
  })();
  console.log('DEMO machines and enquiries for salesengineer@technopac.test: call-backs due yesterday, 1 hour ago, in 2 hours, tomorrow, in 2 days; 3 fresh enquiries assigned today.');
}

// Three new enquiries assigned now, ids ENQ-DEMO-QQ-<date>-<n>, so My Day shows Fresh Leads on any day.
function addFresh() {
  const se = db.prepare("SELECT id, state, branch FROM users WHERE lower(email) = 'salesengineer@technopac.test'").get();
  if (!se) { console.error('salesengineer@technopac.test not found: run scripts/create-test-accounts.js first.'); process.exit(1); }
  const now = Date.now(); const day = new Date(now + 5.5 * 3600e3).toISOString().slice(0, 10).replace(/-/g, '');
  const rows = [['DEMO Ganesh M', 'DEMO Salem Sweets', '9845800911', 'Salem', 'Sweet box packing', 40], ['DEMO Divya S', 'DEMO Kochi Coffee', '9845800912', 'Kochi', 'Coffee powder pouch packing', 15], ['DEMO Vikram R', 'DEMO Belagavi Rice', '9845800913', 'Belagavi', 'Rice bag sealing', 5]];
  let added = 0;
  db.transaction(() => rows.forEach(([name, company, phone, city, product, minsAgo], i) => {
    const id = `ENQ-DEMO-QQ-${day}-${i + 1}`;
    if (db.prepare('SELECT 1 FROM leads WHERE id = ?').get(id)) return;
    const born = now - minsAgo * 60e3; added += 1;
    insert('leads', { id, name, company, phone, email: `${id.toLowerCase()}@example.test`, city, state: se.state || 'Karnataka', branch: se.branch || se.state || 'Karnataka',
      source: 'IndiaMART', product, status: 'assigned', owner_id: se.id, assigned_at: born, created_at: born, updated_at: now });
  }))();
  console.log(`Fresh DEMO enquiries added for today: ${added}`);
}

(async () => {
  const backupDir = path.join(path.dirname(DB_PATH), 'backups'); fs.mkdirSync(backupDir, { recursive: true });
  const backupFile = path.join(backupDir, `before-quick-quote-demo-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
  await db.backup(backupFile); console.log(`Backup written: ${backupFile}`);
  if (MODE === 'remove' || MODE === 'reset') remove();
  if (MODE === 'add' || MODE === 'reset') add();
  if (MODE === 'fresh') addFresh();
  db.close();
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
