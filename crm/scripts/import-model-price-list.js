'use strict';
/**
 * Load the owner's model-wise price list (3 Nov 2026: Packing_Machines_Secondary_Packaging_corrected_2.xlsx).
 *
 *   node scripts/import-model-price-list.js <file.xlsx>                       review only: writes <file>-review.csv
 *   node scripts/import-model-price-list.js <file.xlsx> --apply --db <path>   backs the database up, then loads it
 *
 * Sheet "Packing Machines" (own models, TPM-<sheet row>): the sheet was converted from a PDF, so names are split over
 * rows and some prices sit on the wrong line. The priced rows are taken below one by one, each with its sheet row.
 * One proper price per product (owner, 3 Nov 2026): a model with a rate for MS and one for SS 304 becomes two products,
 * "<name> (MS)" (TPM-<row>) and "<name> (SS 304)" (TPM-<row>-SS); "SS 316: 30% higher" (as the sheet says) adds
 * "<name> (SS 316)" (TPM-<row>-316). The material is printed on the quotation. Rows without a price are listed
 * in the review file, not loaded. A line accessory repeated in the three bottle lines at the same price is loaded once.
 *
 * Sheet "Secondary Packaging" (bought-out machines, SEC-<SL>): Delhi/Kolkata and Chennai unit prices with empty
 * "+30%" columns, i.e. purchase prices. The Chennai price (nearest the Coimbatore works) is stored as the confidential
 * purchase cost and the selling price is that cost + 30% as the sheet's own columns say, rounded to the nearest Rs 100.
 * Cost is never shown to Sales Engineers (routes/settings.js masks it).
 */
const path = require('path'); const fs = require('fs');

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const apply = args.includes('--apply');
const dbArg = args.includes('--db') ? args[args.indexOf('--db') + 1] : null;
if (!file) { console.error('Usage: node scripts/import-model-price-list.js <file.xlsx> [--apply --db <path>]'); process.exit(1); }
if (apply && !dbArg) { console.error('--apply needs --db <path to the database>'); process.exit(1); }
const MARKUP = 1.30;

const XLSX = require('xlsx');
const wb = XLSX.readFile(file);
const sheet = (n) => XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '' });
const inr = (n) => `Rs ${Number(n).toLocaleString('en-IN')}`;

// ------------------------------------------------------------------ sheet 1, row by row
// [sheet row, name, model, category, rate 1, rate 2 or null, how to read the rates]
const R = (row, name, model, cat, a, b = null, how = null) => ({ row, name, model, cat, a, b, how });
const MS_SS = 'MS / SS 304';
const SS316 = 'SS 316: 30% higher';
const P1 = [
  R(2, 'Continuous Band Sealer', 'CBS V-910', 'Band Sealers', 160000, 250000, MS_SS),
  R(3, 'Continuous Band Sealer with Variable Speed Drive', 'CBS V-910', 'Band Sealers', 175000, 320000, MS_SS),
  R(4, 'Continuous Band Sealer with Nitrogen Flushing Unit', 'CBS V-910 NF', 'Band Sealers', 185000, 320000, MS_SS),
  R(5, 'Horizontal Continuous Band Sealer (CSM) - Regular', 'CBS H-910 Regular', 'Band Sealers', 160000, 300000, MS_SS),
  R(6, 'Horizontal Continuous Band Sealer (CSM) - EHS', 'CBS H-910 EHS', 'Band Sealers', 230000, 380000, MS_SS),
  R(7, 'Head Adjustable Band Sealing Machine', 'CBS V-910 FC', 'Band Sealers', 250000, 400000, MS_SS),
  R(8, 'Continuous Band Sealer - Compact', 'CBS V-710', 'Band Sealers', 85000, 140000, MS_SS),
  R(10, 'Fully Automatic Powder Filling Machine A-25', 'A-25', 'Powder Filling Machines', 650000),
  R(11, 'Fully Automatic Powder Filling Machine A-250 with AC Motor', 'A-250 ECO', 'Powder Filling Machines', 900000),
  R(12, 'Fully Automatic Powder Filling Machine A-1000 with AC Motor', 'A-1000 ECO', 'Powder Filling Machines', 1100000),
  R(13, 'Fully Automatic Powder Filling Machine A-1000 Impulse', 'A-1000/IMPULSE', 'Powder Filling Machines', 1450000),
  R(14, 'Fully Automatic Powder Filling Machine A-5 kg', 'A-5K', 'Powder Filling Machines', 1700000),
  R(15, 'Fully Automatic Powder Filling Machine A-10 kg', 'A-10K', 'Powder Filling Machines', 2200000),
  R(16, 'Dump Yard with Screw Conveyor (hopper 150 L)', '', 'Powder Filling Machines', 200000),
  R(19, 'Screw Set (change part, powder filler)', '1 set', 'Change Parts', 60000),
  R(25, 'Fully Automatic Granule Filling Machine (Cup) CG-25', 'CG-25', 'Granule Filling Machines', 650000),
  R(26, 'Fully Automatic Granule Filling Machine (Cup) CG-250 with AC Motor', 'CG-250 ECO', 'Granule Filling Machines', 900000),
  R(27, 'Fully Automatic Granule Filling Machine (Cup) CG-1000 with AC Motor', 'CG-1000 ECO', 'Granule Filling Machines', 1100000),
  R(28, 'Fully Automatic Granule Filling Machine (Cup) CG-1000 Impulse', 'CG-1000/IMPULSE', 'Granule Filling Machines', 1450000),
  R(29, 'Loading Conveyor (hopper 150 L)', '', 'Granule Filling Machines', 200000),
  R(32, 'Cup Set (change part, cup filler)', '1 set', 'Change Parts', 60000),
  R(34, 'Semi-Automatic Granule Filling Machine', 'GFM-VC6S', 'Granule Filling Machines', 280000),
  R(35, 'Granule Loading Conveyor with Level Sensor (hopper 150 L)', '', 'Granule Filling Machines', 200000),
  R(39, 'VFFS Linear Weigher LW-25 g', 'LW-25', 'Linear Weighers', 850000, 1050000, MS_SS),
  R(40, 'VFFS Linear Weigher LW-250 g', 'LW-250', 'Linear Weighers', 1200000, 1400000, MS_SS),
  R(41, 'VFFS Linear Weigher LW-1000', 'LW-1000', 'Linear Weighers', 1350000, 1650000, MS_SS),
  R(42, 'VFFS Linear Weigher LW-1000 Impulse', 'LW-1000 IMPULSE', 'Linear Weighers', 1650000, 1750000, MS_SS),
  R(43, 'VFFS Linear Weigher LW-2 (granules)', 'LW-2', 'Linear Weighers', 1750000, 1950000, MS_SS),
  R(44, 'VFFS Linear Weigher LW-5 (granules)', 'LW-5', 'Linear Weighers', 1950000, 2250000, MS_SS),
  R(45, 'VFFS Linear Weigher LW-10 (granules)', 'LW-10', 'Linear Weighers', 2250000, 2450000, MS_SS),
  R(50, 'Semi-Automatic Two Head Linear Weigher (up to 1000 g)', 'SLW', 'Linear Weighers', 350000, Math.round(350000 * 1.3), SS316),
  R(51, 'Semi-Automatic Four Head Linear Weigher (up to 1000 g)', 'SLW', 'Linear Weighers', 650000),
  R(56, 'VFFS Multihead Weigher M-25', 'M-25', 'Multihead Weighers', 1450000),
  R(57, 'VFFS Multihead Weigher M-250', 'M-250', 'Multihead Weighers', 1650000),
  R(58, 'VFFS Multihead Weigher M-1000 with Platform', 'M-1000', 'Multihead Weighers', 2000000),
  R(59, 'VFFS Multihead Weigher M-1000 Impulse', 'M-1000 IMPULSE', 'Multihead Weighers', 2300000),
  R(60, 'Bucket Conveyor with Vibro Feeder', '', 'Multihead Weighers', 450000),
  R(61, 'Platform for Multihead Weigher', '', 'Multihead Weighers', 200000),
  R(64, 'VFFS Salt Packing Machine CS1000 (SS 316L)', 'CS1000', 'Salt Packing Machines', 1800000),
  R(65, 'VFFS Salt Packing Machine CS1000 Impulse (SS 316L)', 'CS1000-IMPULSE', 'Salt Packing Machines', 2000000),
  R(66, 'Screw Conveyor (SS 316L)', '', 'Salt Packing Machines', 365000),
  R(68, 'Bagging Machine 5-25 kg', '', 'Bagging Machines', 750000, null, 'first rate in the sheet; it also shows 6,50,000 without saying which material: confirm'),
  R(69, 'Bagging Machine 25-50 kg', '', 'Bagging Machines', 850000),
  R(70, 'Bagging Machine 100 kg', '', 'Bagging Machines', 950000, null, 'first rate in the sheet; it also shows 8,50,000 without saying which material: confirm'),
  R(73, 'Belt Conveyor 3 m x 400 mm', '', 'Conveyors', 150000),
  R(76, 'Turn Table', '', 'Bottle Line Equipment', 150000),
  R(77, 'Modular Belt Conveyor 2.5 m (SS)', '', 'Bottle Line Equipment', 175000),
  R(78, 'Integration Parts (bottle line)', '', 'Bottle Line Equipment', 150000),
  R(79, 'Induction Sealing Machine (bottle line)', '', 'Bottle Line Equipment', 250000),
  R(80, 'Foil Sealing Machine (pneumatic)', '', 'Bottle Line Equipment', 150000),
  R(82, 'Inner Capping Machine without Orientation', '', 'Bottle Line Equipment', 350000),
  R(101, 'Inner Capping Machine with Orientation', '', 'Bottle Line Equipment', 450000),
  R(83, 'Outer Capping Machine with Orientation', '', 'Bottle Line Equipment', 650000),
  R(85, 'Lug Capping Machine', '', 'Bottle Line Equipment', 850000),
  R(109, 'Vacuum Sucking or Air Blowing Machine', '', 'Bottle Line Equipment', 250000),
  R(90, 'Semi-Automatic Liquid Filling Machine', '', 'Liquid Filling Machines', 150000),
  R(93, 'Bottle Filling Machine, per head (powder, screw feeder)', '', 'Bottle Line Equipment', 350000, Math.round(350000 * 1.3), SS316),
  R(96, 'Dump Yard with Level Sensor (hopper 150 L)', '', 'Bottle Line Equipment', 200000),
  R(111, 'Bottle Filling Machine, per head (granules, cup / linear weigher)', '', 'Bottle Line Equipment', 300000),
  R(130, 'Rotary Curd Cup Filling & Sealing Machine - Two Head', '', 'Cup & Tray Filling Machines', 1250000),
  R(131, 'Rotary Tray Filling Machine - Single Head', '', 'Cup & Tray Filling Machines', 1050000),
  R(132, 'Rotary Tray Filling Machine - Two Head', '', 'Cup & Tray Filling Machines', 1250000),
  R(133, 'Change Parts Set (cup / tray filler)', '1 set', 'Change Parts', 80000),
  R(134, '4 Head Linear Tray Filling Machine', '', 'Cup & Tray Filling Machines', 1600000),
  R(135, '10 Head Linear Tray Filling Machine', '', 'Cup & Tray Filling Machines', 3500000),
  R(137, 'Shrink Tunnel - Chute Type', '', 'Shrink Tunnels', 450000, null, 'first rate in the sheet; it also shows 5,50,000 (header "Contact parts SS 304 / Rate for SS 304"): confirm'),
  R(139, 'Thermal Printer', '', 'Coders & Printers', 200000),
  R(140, 'Inkjet Coding Machine', '', 'Coders & Printers', 200000),
  R(142, 'Rotary Rinsing, Filling & Capping Machine 40 BPM', '', 'Liquid Filling Machines', 1500000),
  R(143, 'Rotary Rinsing, Filling & Capping Machine 60 BPM', '', 'Liquid Filling Machines', 2000000),
  R(147, 'Oil Packing Machine', '', 'Liquid Filling Machines', 400000),
  R(148, 'Roll Rewinder', '', 'Packing Accessories', 300000),
  R(149, 'Flow Wrapping Machine', '', 'Flow Wrap & Vacuum Packing', 550000),
  R(150, 'Single Chamber Vacuum Packing Machine', '', 'Flow Wrap & Vacuum Packing', 100000),
  R(151, 'Double Chamber Vacuum Packing Machine', '', 'Flow Wrap & Vacuum Packing', 190000),
  R(152, 'Semi-Automatic Carton Taping Machine', '', 'Carton Sealers & Taping', 45000),
  R(153, 'Automatic Carton Taping Machine', '', 'Carton Sealers & Taping', 650000),
  R(155, 'Lifting Conveyor', '', 'Conveyors', 55000),
  R(157, 'Take-away Conveyor (MS)', '', 'Conveyors', 65000),
  R(158, 'Cleaning Conveyor', '', 'Conveyors', 150000),
  R(159, 'Loading Conveyor', '', 'Conveyors', 200000),
  R(160, 'SS Conveyor, per metre', 'per metre', 'Conveyors', 50000),
  R(162, 'Air Compressor 5 HP', '', 'Utilities', 63500),
  R(163, 'Air Compressor 7.5 HP', '', 'Utilities', 79500),
  R(164, 'Air Compressor 10 HP', '', 'Utilities', 112500),
  R(165, 'Air Dryer 20 CFM (for 5 HP & 7.5 HP compressor)', '', 'Utilities', 42700),
  R(166, 'Air Dryer 40 CFM (for 10 HP compressor)', '', 'Utilities', 60500),
  R(167, 'Servo Stabilizer 12 kVA', '', 'Utilities', 45000),
];
// Rows the review must mention: no price in the sheet, or the same machine at another price inside a line.
const P1_NOT_LOADED = [
  [18, 'Collar Set (powder filler)', 'no price'], [21, 'Semi-Automatic Powder Filling Machine', 'no price'],
  [22, 'Dump Yard with Level Sensor (semi-auto powder)', 'no price'], [31, 'Collar Set (cup filler)', 'no price'], [48, 'Collar Set (linear weigher)', 'no price'],
  [63, 'Collar Set (multihead weigher)', 'no price'], [71, 'Bag Stitching Machine - Revo (RC-8D)', 'no price'], [72, 'Bag Sealing Machine FC up to 50 kg', 'no price'],
  [75, 'Liquid Bottle Filling Machine, per head', 'no price'], [81, 'Inner Capping with Orientation (liquid line)', 'no price on this line; 4,50,000 in the powder line used'],
  [86, 'Rotary Capping', 'no price'], [87, 'Labelling Machine (bottle line)', 'no price'], [91, 'Semi-Automatic Liquid Filling Machine with Stirrer', 'no price'],
  [103, 'Outer Capping without Orientation', 'no price'], [129, 'Rotary Curd Cup Filling & Sealing - Single Head', 'no price'], [146, 'Milk Packing Machine (500 ml, 1 L)', 'no price'],
  [156, 'Printing Conveyor 300 / 1.5 m', 'no price'], [169, 'Shrink Tunnel', 'no price'], [170, 'Shrink Sleeve Machine', 'no price'],
  [172, 'Batter Filling Machine', 'no price (SS 316: 30% higher)'], [174, 'Pick Fill Sealing Machine', 'no price (SS 316: 30% higher)'],
  [176, 'Six Head Carbonator Filling & Capping Machine with Chiller', 'no price'],
  [23, 'Continuous Band Sealer CBS V-910 (MS) in the semi-auto powder line', 'Rs 1,35,000 here but Rs 1,60,000 as a machine (row 2): confirm'],
  [36, 'Continuous Band Sealer (MS) in the semi-auto granule line', 'Rs 1,35,000 here but Rs 1,60,000 as a machine (row 2): confirm'],
  [54, 'Continuous Band Sealer (MS) in the semi-auto linear weigher line', 'Rs 1,35,000 here but Rs 1,60,000 as a machine (row 2): confirm'],
  [46, 'Loading Conveyor (linear weigher)', 'same as row 29 at Rs 2,00,000'], [53, 'Granule Loading Conveyor with Level Sensor', 'same as row 35'],
];

// ------------------------------------------------------------------ sheet 2, bought-out machines
const KEEP_UPPER = new Set(['FFS', 'LDPE', 'TIJ', 'MS', 'SS', 'LED', 'TV', 'PET', 'X-Y', 'DY', 'HP', 'L']);
function niceName(s) {
  return String(s).replace(/\s+/g, ' ').replace(/\)HUALIAN\)/, '(HUALIAN)').trim().split(' ').map((w) => {
    const bare = w.replace(/[^A-Za-z-]/g, '');
    if (KEEP_UPPER.has(bare.toUpperCase()) || /\d/.test(w) && /^[A-Z0-9.\-()]+$/.test(w) && !/^\d+$/.test(w) && /[A-Z]{2,}/.test(w)) return w;
    return w.toLowerCase().replace(/(^|[(\-/])([a-z])/g, (m, a, b) => a + b.toUpperCase());
  }).join(' ').replace(/\b(\d+(?:\.\d+)?) ?Mm\b/gi, '$1 mm').replace(/\b(\d+) ?Kg\b/gi, '$1 kg').replace(/\bMt\b/g, 'm')
    .replace(/ (And|For|With|Without|Of|In|On|To|The) /g, (m) => m.toLowerCase()).replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').replace(/Trcuk/i, 'Truck').replace(/Tapping Machine/i, 'Taping Machine');
}
function categoryOf2(n) {
  const s = n.toUpperCase();
  if (/STRAPPING TOOL|PET DISPENSER/.test(s)) return 'Strapping Tools';
  if (/STRAPPING/.test(s)) return 'Strapping Machines';
  if (/BAND SEALER/.test(s)) return 'Band Sealers';
  if (/WEB SEALER/.test(s)) return 'Web Sealers & Shrink Tunnels';
  if (/L-SEALER|L - SEALER|SIDE SEALER/.test(s)) return 'L-Sealers & Side Sealers';
  if (/SHRINK/.test(s)) return 'Shrink Tunnels';
  if (/INDUCTION/.test(s)) return 'Induction Sealers';
  if (/CARTON|TAPE|TAPPING/.test(s)) return 'Carton Sealers & Taping';
  if (/CODER|PRINTER|PRINTING|INK JET CONVEYOR|DY - 8/.test(s)) return 'Coders & Printers';
  if (/LABELING|LABELLING/.test(s)) return 'Labelling Machines';
  if (/FFS/.test(s)) return 'Flow Wrap & Vacuum Packing';
  if (/WRAPPER|WRAPPING/.test(s)) return 'Stretch Wrapping';
  if (/CONVEYOR/.test(s)) return 'Conveyors';
  return 'Material Handling';
}
const sec = sheet('Secondary Packaging').slice(1);
const P2 = []; const P2_NOT_LOADED = [];
sec.forEach((r, i) => {
  const sl = i + 1; let name = String(r[0]); let model = String(r[1]).replace(/\s+/g, ' ').trim();
  const delhi = Number(r[2]) || 0; const chennai = Number(r[3]) || 0;
  if (!chennai && !delhi) { if (String(r[0]).trim()) P2_NOT_LOADED.push([sl + 1, String(r[0]).trim(), 'fragment without price (PDF conversion)']); return; }
  if (/^HIGH$/i.test(name.trim())) { name = 'High Speed Ink Roll Coder'; model = 'SPIRC 1300A'; }
  if (/CARTON SEALER 2 INCH HEAD FOR$/i.test(name.trim())) { name = 'Carton Sealer 2 Inch Head for Special Smaller Cartons (Hualian) - (2550)'; model = 'SP 102 TU SS'; }
  if (/^INDUCTION SEALING MACHINE$/i.test(name.trim())) { const m = model.match(/^(SPIS \S+ \S+(?: \S+)?) (\([^)]*\)(?: \([^)]*\))?)/); if (m) { name = `Induction Sealing Machine ${m[2]}`; model = m[1]; } }
  const oddModel = model.match(/^(.*?)\s+(\d{4,7})\s*\/$/);
  let extra = '';
  if (oddModel) { model = oddModel[1]; extra = `; the model column also shows ${inr(oddModel[2])}`; }
  const cost = chennai || delhi;
  P2.push({ sl, row: sl + 1, name: niceName(name), model, cat: categoryOf2(name), cost, delhi, sell: Math.round((cost * MARKUP) / 100) * 100, extra });
});
// Same name twice (different models): add the model to the name.
const nameCount = {}; P2.forEach((x) => { nameCount[x.name.toLowerCase()] = (nameCount[x.name.toLowerCase()] || 0) + 1; });
P2.forEach((x) => { if (nameCount[x.name.toLowerCase()] > 1 && x.model) x.name = `${x.name} - ${x.model}`; });

// ------------------------------------------------------------------ items + review
const items = []; const review = [];
for (const x of P1) {
  const code = `TPM-${String(x.row).padStart(3, '0')}`;
  const model = x.model && !/^1 set$|^per metre$/.test(x.model) ? x.model : null;
  const unit = x.model === 'per metre' ? 'Mtr' : (x.model === '1 set' ? 'Set' : 'Nos');
  const variants = x.how === MS_SS ? [['', 'MS', x.a], ['-SS', 'SS 304', x.b]]
    : x.how === SS316 ? [['', 'SS 304', x.a], ['-316', 'SS 316', x.b]]
      : [['', null, x.a]];
  for (const [suffix, material, price] of variants) {
    const name = material ? `${x.name} (${material})` : x.name;
    items.push({ code: code + suffix, name, category: x.cat, base: price, cost: 0, unit,
      description: [model ? `Model: ${model}` : null, material ? `Material: ${material}` : null].filter(Boolean).join('\n') || null });
    review.push(['Packing Machines', x.row, code + suffix, 'load', name, x.cat, price, '', '',
      [x.how === SS316 && material === 'SS 316' ? 'SS 316 = SS 304 + 30% as the sheet says' : null, x.how && x.how !== MS_SS && x.how !== SS316 ? x.how : null].filter(Boolean).join('; ')]);
  }
}
P1_NOT_LOADED.forEach(([row, name, why]) => review.push(['Packing Machines', row, '', 'not loaded', name, '', '', '', '', why]));
for (const x of P2) {
  const code = `SEC-${String(x.sl).padStart(3, '0')}`;
  items.push({ code, name: x.name, category: x.cat, base: x.sell, cost: x.cost, description: null, unit: 'Nos' });
  review.push(['Secondary Packaging', x.row, code, 'load', x.name, x.cat, x.sell, '', x.cost, `selling = Chennai price ${inr(x.cost)} + 30%${x.delhi && x.delhi !== x.cost ? ` (Delhi/Kolkata ${inr(x.delhi)})` : ''}${x.extra}`]);
}
P2_NOT_LOADED.forEach(([row, name, why]) => review.push(['Secondary Packaging', row, '', 'not loaded', name, '', '', '', '', why]));

const dup = {}; items.forEach((x) => { const k = x.name.toLowerCase(); if (dup[k]) throw new Error(`Duplicate name: ${x.name}`); dup[k] = 1; });
const csv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const reviewFile = file.replace(/\.xlsx$/i, '') + '-review.csv';
fs.writeFileSync(reviewFile, ['Sheet,Sheet row,Code,Action,Name,Category,Selling price,(unused),Purchase cost (confidential),Note']
  .concat(review.map((r) => r.map(csv).join(','))).join('\n'), 'utf8');
console.log(`Packing Machines: ${P1.length} loaded, ${P1_NOT_LOADED.length} not loaded. Secondary Packaging: ${P2.length} loaded, ${P2_NOT_LOADED.length} not loaded.`);
console.log(`Review file: ${reviewFile}`);
if (!apply) process.exit(0);

const Database = require('better-sqlite3');
const db = new Database(path.resolve(dbArg), { fileMustExist: true });
db.pragma('busy_timeout = 10000');
(async () => {
  const backup = path.join(path.dirname(path.resolve(dbArg)), `before-model-price-list-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
  await db.backup(backup);
  console.log(`Backup: ${backup}`);
  const cols = db.prepare('PRAGMA table_info(product_price_list)').all().map((c) => c.name);
  if (!cols.includes('min_selling_price')) db.exec('ALTER TABLE product_price_list ADD COLUMN min_selling_price REAL NOT NULL DEFAULT 0');
  const sa = db.prepare("SELECT id FROM users WHERE tier = 'super_admin' AND COALESCE(is_active, 1) = 1 ORDER BY id LIMIT 1").get();
  const actor = sa ? sa.id : null; const now = Date.now();
  // Quotations match an item by name, so two active items must not share one. The same machine in the earlier website
  // list (PL-, an indicative range) is replaced by this model price: the PL item is retired, never deleted.
  const clash = db.prepare("SELECT product_code FROM product_price_list WHERE is_active = 1 AND LOWER(TRIM(product_name)) = LOWER(TRIM(?)) AND product_code <> ?");
  const upsert = db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, transaction_type, base_selling_price,
      purchase_cost, min_margin_pct, gst_pct, hsn_sac, unit, description, is_active, updated_by, updated_at, created_at)
    VALUES (@code, @name, @category, 'machine_quotation', @base, @cost, 15, 18, NULL, @unit, @description, 1, @actor, @now, @now)
    ON CONFLICT(product_code) DO UPDATE SET product_name = excluded.product_name, category = excluded.category,
      base_selling_price = excluded.base_selling_price, purchase_cost = excluded.purchase_cost, unit = excluded.unit,
      description = CASE WHEN product_price_list.description IS NULL OR product_price_list.description LIKE 'Model:%' OR product_price_list.description LIKE 'Material:%'
        THEN excluded.description ELSE product_price_list.description END,
      is_active = 1, updated_by = excluded.updated_by, updated_at = excluded.updated_at`);
  const retire = db.prepare('UPDATE product_price_list SET is_active = 0, updated_by = ?, updated_at = ? WHERE product_code = ?');
  const renamed = [];
  db.transaction(() => {
    for (const it of items) {
      const other = clash.get(it.name, it.code);
      if (other && /^PL-/.test(other.product_code)) {
        retire.run(actor, now, other.product_code); renamed.push(`${other.product_code} (website range) retired: replaced by ${it.code}`);
      } else if (other) { it.name = `${it.name} (${it.code})`; renamed.push(`${other.product_code} has the same name; loaded as "${it.name}"`); }
      upsert.run({ ...it, actor, now });
    }
    db.prepare('INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(actor, 'price_list_imported', 'product_price_list', 'TPM/SEC', JSON.stringify({ source: path.basename(file), loaded: items.length, by: 'scripts/import-model-price-list.js' }), now);
  })();
  renamed.forEach((m) => console.log(`Name clash: ${m}`));
  console.log(`Loaded ${items.length} items; active items now ${db.prepare('SELECT COUNT(*) n FROM product_price_list WHERE is_active = 1').get().n}.`);
  db.close();
})().catch((e) => { console.error('ERROR', e.message); process.exitCode = 1; try { db.close(); } catch (_) {} });
