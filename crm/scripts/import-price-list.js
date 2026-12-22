'use strict';
/**
 * Load the owner's price list (3 Nov 2026: TECHNOPAC_Indian_Make_Final_Rechecked_Price_Ranges.xlsx, sheet
 * "Final Website Prices") into product_price_list.
 *
 *   node scripts/import-price-list.js <file.xlsx>                       review only: writes <file>-review.csv, changes nothing
 *   node scripts/import-price-list.js <file.xlsx> --apply --db <path>   backs the database up, then loads the list
 *
 * Each row becomes PL-<S.No.> (PL-001 ...), so the sheet and the CRM can be compared line by line.
 *   Min price  -> base_selling_price, the one price of the item (owner, 3 Nov 2026: one proper price per product,
 *                 no ranges). The sheet's Max price and pricing note are only shown in the review file.
 * Cleaning: spacing, capitals, obvious spelling slips, the website tagline row and exact repeats of a name are
 * dropped; every change is listed in the review file. Purchase cost and specifications are not in the sheet and are
 * left empty (cost 0 = not entered, so no margin is shown or checked), and so is the HSN/SAC code (a tax classification
 * is entered by the accounts team, never guessed; the table default 8422 would be wrong for services and robots). --apply also retires the placeholder and DEMO
 * items (is_active = 0, never deleted, so old quotations still open).
 */
const path = require('path'); const fs = require('fs');

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const apply = args.includes('--apply');
const dbArg = args.includes('--db') ? args[args.indexOf('--db') + 1] : null;
if (!file) { console.error('Usage: node scripts/import-price-list.js <file.xlsx> [--apply --db <path>]'); process.exit(1); }
if (apply && !dbArg) { console.error('--apply needs --db <path to the database>'); process.exit(1); }

const XLSX = require('xlsx');
const wb = XLSX.readFile(file);
const sheet = wb.Sheets['Final Website Prices'] || wb.Sheets[wb.SheetNames[0]];
const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' }).slice(1).filter((r) => r[0] !== '' && r[1] !== '');

const SPELLING = [
  [/\bShifter\b/, 'Sifter'], [/\bTapping Machine\b/, 'Taping Machine'], [/\bGrib\b/, 'Grip'], [/\bBucker\b/, 'Bucket'],
  [/\bTamrind\b/, 'Tamarind'], [/\bTIN Labeling\b/i, 'Tin Labelling'], [/\\\*/g, '×'], [/½ Hp\b/, '½ HP'],
];
const NOT_A_PRODUCT = /^Powering the Next Generation/i;
const titleCase = (s) => s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase()).replace(/ (And|Of|For|With) /g, (m) => m.toLowerCase());
function cleanName(raw) {
  let s = String(raw).replace(/\s+/g, ' ').trim().replace(/\.$/, '');
  if (s === s.toUpperCase() && /[A-Z]{4}/.test(s)) s = titleCase(s);
  for (const [re, to] of SPELLING) s = s.replace(re, to);
  s = s.replace(/\s+/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}
// Category by the sheet's own grouping (S.No. blocks).
const CATEGORY = [
  [52, 'Food Processing Machines'], [121, 'Packing Machines'], [150, 'Labelling, Sealing & End-of-Line'],
  [183, 'Conveyors'], [197, 'Bagging Machines'], [207, 'Manufacturing Lines'], [217, 'Engineering & Design Services'],
  [221, 'Turnkey Projects'], [224, 'Inspection & Presses'], [234, 'Robotics & Automation'], [260, 'Filling Machines'],
  [Infinity, 'Other Machines'],
];
const categoryOf = (n) => CATEGORY.find(([upTo]) => n <= upTo)[1];

const items = []; const review = []; const seen = new Map();
for (const r of rows) {
  const sno = Number(r[0]); const raw = String(r[1]); const min = Number(r[2]) || 0; const max = Number(r[3]) || 0;
  const note = String(r[4] || '').replace(/\s+/g, ' ').trim();
  const name = cleanName(raw);
  const code = `PL-${String(sno).padStart(3, '0')}`;
  const changes = [];
  if (name !== raw.replace(/\s+/g, ' ').trim()) changes.push(`name "${raw.replace(/\s+/g, ' ').trim()}" -> "${name}"`);
  let action = 'load';
  if (NOT_A_PRODUCT.test(name)) { action = 'skip'; changes.push('website tagline, not a product'); }
  else if (!(min > 0)) { action = 'skip'; changes.push('no minimum price'); }
  else if (max && max < min) { action = 'skip'; changes.push('maximum below minimum'); }
  const key = name.toLowerCase();
  if (action === 'load' && seen.has(key)) {
    const first = seen.get(key);
    action = 'skip';
    changes.push(`repeat of ${first.code}${first.min !== min || first.max !== max ? ` (different prices: ${first.min}-${first.max} kept)` : ''}`);
  }
  const item = { sno, code, name, category: categoryOf(sno), min, max: max > min ? max : 0, note: note || null };
  if (action === 'load') { seen.set(key, item); items.push(item); }
  if (/price on request/i.test(note)) changes.push('sheet says: display Price on Request');
  review.push({ ...item, action, changes: changes.join('; ') });
}

const csv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const reviewFile = file.replace(/\.xlsx$/i, '') + '-review.csv';
fs.writeFileSync(reviewFile, ['S.No,Code,Action,Name,Category,Min,Max,Note,Changes']
  .concat(review.map((x) => [x.sno, x.code, x.action, x.name, x.category, x.min, x.max, x.note, x.changes].map(csv).join(','))).join('\n'), 'utf8');
console.log(`Rows in sheet: ${rows.length}. To load: ${items.length}. Skipped: ${review.filter((x) => x.action === 'skip').length}. Renamed: ${review.filter((x) => x.changes.includes('->')).length}.`);
console.log(`Review file: ${reviewFile}`);
if (!apply) process.exit(0);

const Database = require('better-sqlite3');
const db = new Database(path.resolve(dbArg), { fileMustExist: true });
db.pragma('busy_timeout = 10000');
(async () => {
  const backup = path.join(path.dirname(path.resolve(dbArg)), `before-price-list-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
  await db.backup(backup);
  console.log(`Backup: ${backup}`);
  const cols = db.prepare('PRAGMA table_info(product_price_list)').all().map((c) => c.name);
  if (!cols.includes('min_selling_price')) db.exec('ALTER TABLE product_price_list ADD COLUMN min_selling_price REAL NOT NULL DEFAULT 0');
  const sa = db.prepare("SELECT id FROM users WHERE tier = 'super_admin' AND COALESCE(is_active, 1) = 1 ORDER BY id LIMIT 1").get();
  const actor = sa ? sa.id : null;
  const now = Date.now();
  const upsert = db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, transaction_type, base_selling_price,
      purchase_cost, min_margin_pct, gst_pct, hsn_sac, unit, is_active, updated_by, updated_at, created_at)
    VALUES (@code, @name, @category, 'machine_quotation', @min, 0, 15, 18, NULL, 'Nos', 1, @actor, @now, @now)
    ON CONFLICT(product_code) DO UPDATE SET product_name = excluded.product_name, category = excluded.category,
      base_selling_price = excluded.base_selling_price, updated_by = excluded.updated_by, updated_at = excluded.updated_at`);
  const retire = db.prepare(`UPDATE product_price_list SET is_active = 0, updated_by = ?, updated_at = ?
    WHERE is_active = 1 AND product_code NOT LIKE 'PL-%'
      AND (product_code LIKE 'DEMO-%' OR product_code IN ('TP-FM-100','TP-LM-200','TP-CS-300','TP-VFFS-400','TP-SW-500','TP-VP-600','TP-CM-700','TP-AMC-STD','TP-SVC-OVR'))`);
  const result = db.transaction(() => {
    items.forEach((it) => upsert.run({ ...it, actor, now }));
    const retired = retire.run(actor, now).changes;
    db.prepare('INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(actor, 'price_list_imported', 'product_price_list', 'PL', JSON.stringify({ source: path.basename(file), loaded: items.length, placeholders_retired: retired, by: 'scripts/import-price-list.js' }), now);
    return retired;
  })();
  const active = db.prepare('SELECT COUNT(*) n FROM product_price_list WHERE is_active = 1').get().n;
  console.log(`Loaded ${items.length} items; retired ${result} placeholder / DEMO items; active items now ${active}.`);
  db.close();
})().catch((e) => { console.error('ERROR', e.message); process.exitCode = 1; try { db.close(); } catch (_) {} });
