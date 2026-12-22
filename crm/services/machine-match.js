'use strict';
/**
 * Machine selection from the customer's requirement (owner, 18 Nov 2026: "the customer requirement should be taken
 * from the salesman, then based on the capacity and speed the quotation is generated").
 *
 * The salesman records what the customer needs - what is packed (powder, granules, liquid...), the pack size, the
 * speed (packs per minute) and the pack style - and the CRM suggests the price-list machines that can do it, best
 * first, with the reasons. The salesman ticks the right one and the quotation is made from it as before (price from
 * the price list, the requirement printed on the PDF).
 *
 * What each machine can do comes from, in order:
 *   1. its selection details set by the Super Admin (Price list > Edit specs): product types, pack size from-to with
 *      unit, top speed, pack styles (columns fit_* on product_price_list);
 *   2. otherwise, read from its category, name and specification lines ("Filling range: 5-15 ml", "Speed: 30-40
 *      packs/min", "1 kg", "Salt Packing Machine"...).
 * When a figure is not known the machine is still shown, with "confirm with the technical team", never as a fit.
 */
// The database is loaded only by ensureColumns(): the matching itself works on the rows it is given (and can be
// checked without opening any database).

// 1 Dec 2026: more choices, each list with "Other" + the salesman's own words (*_other) for anything not listed.
const PRODUCT_TYPES = ['powder', 'granule', 'liquid', 'paste', 'solid', 'snack', 'tablet', 'frozen', 'other'];
// What a newer product type means for matching (the machine's types are read as powder / granule / liquid / ...).
const TYPE_BASE = { snack: ['granule', 'solid'], tablet: ['solid', 'granule'], frozen: ['solid', 'granule'] };
const PACK_STYLES = ['pouch', 'side_seal', 'standup', 'sachet', 'gusset', 'flow_wrap', 'vacuum', 'blister', 'bottle', 'cup_tray', 'carton', 'bag', 'other'];
// Quotation questions (30 Nov 2026, owner: "options related to machine specs, so the quotation can be generated").
// What packaging-machine makers ask on an enquiry sheet: how the product flows, every pack size, the output (per minute,
// hour or day, with the shift hours), the packing material, automation, build, make, a model the customer named,
// power, compressed air and budget.
const NATURES = ['free_flowing', 'non_free_flowing', 'sticky', 'dusty', 'oily', 'hygroscopic', 'abrasive', 'hot_fill', 'fragile', 'other'];
const MATERIALS = ['laminate_roll', 'premade_pouch', 'plain_film', 'metallised', 'alu_foil', 'paper', 'compostable', 'woven_bag', 'jar_bottle', 'lid_film', 'carton_box', 'shrink_film', 'stretch_film', 'other'];
const AUTOMATION = ['automatic', 'semi_auto', 'fully_auto'];
const BUILDS = ['ss304', 'ss316', 'ms_painted'];
const MAKES = ['indian', 'imported', 'any'];
const POWER = ['single_phase', 'three_phase'];
const AIR = ['required', 'not_required', 'any'];
const MACHINE_FEATURES = ['nitrogen', 'euro_hole', 'tear_notch', 'zipper', 'photo_mark', 'reject'];
const OUTPUT_UNITS = ['ppm', 'kg_hour', 'kg_day', 'packs_day'];
// Packing material -> the pack style it implies, when the salesman did not pick one.
const MATERIAL_STYLE = { laminate_roll: 'pouch', plain_film: 'pouch', metallised: 'pouch', alu_foil: 'pouch', paper: 'pouch', compostable: 'pouch', premade_pouch: 'standup', woven_bag: 'bag', jar_bottle: 'bottle', lid_film: 'cup_tray', carton_box: 'carton' };
const LABEL = {
  free_flowing: 'Free-flowing', non_free_flowing: 'Non free-flowing', sticky: 'Sticky / lumpy', dusty: 'Dusty', hot_fill: 'Hot fill', fragile: 'Fragile',
  oily: 'Oily', hygroscopic: 'Absorbs moisture', abrasive: 'Abrasive',
  laminate_roll: 'Laminated film roll', premade_pouch: 'Pre-made pouches', plain_film: 'Plain PE / PP film', paper: 'Paper', woven_bag: 'HDPE / woven bag', jar_bottle: 'Jar / bottle', carton_box: 'Carton / box',
  metallised: 'Metallised film', alu_foil: 'Aluminium foil', compostable: 'Biodegradable / compostable film', lid_film: 'Cup / tray lidding film', shrink_film: 'Shrink film (POF / PVC)', stretch_film: 'Stretch film',
  snack: 'Snacks / chips / namkeen', tablet: 'Tablets / capsules', frozen: 'Frozen food',
  sachet: 'Sachet / stick pack', gusset: 'Gusset / quad seal', flow_wrap: 'Flow wrap (horizontal)', vacuum: 'Vacuum pack', blister: 'Blister pack',
  automatic: 'Automatic', semi_auto: 'Semi-automatic', fully_auto: 'Fully automatic', ss304: 'SS 304 contact parts', ss316: 'SS 316 contact parts', ms_painted: 'MS painted body',
  indian: 'Indian make', imported: 'Imported (China) make', any: 'Any make', single_phase: 'Single-phase power', three_phase: 'Three-phase power',
  ppm: 'packs/min', kg_hour: 'kg/hour', kg_day: 'kg/day', packs_day: 'packs/day',
  powder: 'Powder', granule: 'Granules / grains', liquid: 'Liquid', paste: 'Paste / viscous', solid: 'Solid pieces', other: 'Other',
  pouch: 'Pillow / centre-seal pouch', side_seal: '3 or 4 side seal pouch', standup: 'Stand-up / zipper pouch', bottle: 'Bottle / jar',
  cup_tray: 'Cup / tray', carton: 'Carton / box', bag: 'Bag / sack',
};
// Extras the customer asks for -> the price-list categories that supply them.
const EXTRAS = {
  coder: { label: 'Batch / date coding', categories: ['Coders & Printers'] },
  conveyor: { label: 'Conveyor', categories: ['Conveyors'] },
  labelling: { label: 'Labelling', categories: ['Labelling Machines', 'Labelling, Sealing & End-of-Line'] },
  carton_sealing: { label: 'Carton sealing', categories: ['Carton Sealers & Taping'] },
  shrink: { label: 'Shrink wrapping', categories: ['Shrink Tunnels', 'L-Sealers & Side Sealers', 'Web Sealers & Shrink Tunnels'] },
  strapping: { label: 'Strapping', categories: ['Strapping Machines'] },
  nitrogen: { label: 'Nitrogen flushing', categories: [] }, // fitted on the machine itself: noted for the technical team
  // 1 Dec 2026: fitted on the machine (noted for the technical team) ...
  euro_hole: { label: 'Euro / hang hole punch', categories: [] },
  tear_notch: { label: 'Tear notch', categories: [] },
  zipper: { label: 'Zipper', categories: [] },
  photo_mark: { label: 'Printed film registration (photo mark)', categories: [] },
  reject: { label: 'Auto reject station', categories: [] },
  // ... and machines added to the line, from the price list.
  feeder: { label: 'Feeding elevator / screw feeder', categories: ['Conveyors', 'Food Processing Machines'], match: /elevator|feeder|vacuum conveyor|screw/i },
  checkweigher: { label: 'Check weigher', categories: ['Inspection & Presses'], match: /check ?weigh/i },
  metal_detector: { label: 'Metal detector', categories: ['Inspection & Presses'], match: /metal/i },
  dust: { label: 'Dust collector', categories: ['Food Processing Machines'], match: /dust/i },
  other: { label: 'Other', categories: [] },
};

function ensureColumns() {
  const db = require('../db');
  for (const sql of [
    'ALTER TABLE product_price_list ADD COLUMN fit_product_types TEXT',
    'ALTER TABLE product_price_list ADD COLUMN fit_pack_min REAL',
    'ALTER TABLE product_price_list ADD COLUMN fit_pack_max REAL',
    'ALTER TABLE product_price_list ADD COLUMN fit_pack_unit TEXT',
    'ALTER TABLE product_price_list ADD COLUMN fit_speed_max REAL',
    'ALTER TABLE product_price_list ADD COLUMN fit_pack_styles TEXT',
    'ALTER TABLE product_price_list ADD COLUMN fit_nature TEXT',
    'ALTER TABLE product_price_list ADD COLUMN fit_automation TEXT',
    'ALTER TABLE product_price_list ADD COLUMN fit_builds TEXT',
    'ALTER TABLE product_price_list ADD COLUMN fit_makes TEXT',
    'ALTER TABLE product_price_list ADD COLUMN fit_power TEXT',
    'ALTER TABLE product_price_list ADD COLUMN fit_air TEXT',
    'ALTER TABLE product_price_list ADD COLUMN fit_features TEXT',
    'ALTER TABLE product_price_list ADD COLUMN fit_accuracy_pct REAL',
    'ALTER TABLE product_price_list ADD COLUMN fit_pouch_width_min REAL',
    'ALTER TABLE product_price_list ADD COLUMN fit_pouch_width_max REAL',
    'ALTER TABLE product_price_list ADD COLUMN fit_pouch_length_min REAL',
    'ALTER TABLE product_price_list ADD COLUMN fit_pouch_length_max REAL',
    // The structured requirement (JSON) on the enquiry's technical record; requirement_form stays the TIDS free text.
    'ALTER TABLE technical_data ADD COLUMN machine_requirement TEXT',
  ]) { try { db.exec(sql); } catch (_) { /* already there */ } }
}

// Grams or millilitres (1 ml of product taken as about 1 g for matching; the technical team confirms the density).
function toBase(value, unit) {
  const v = Number(value); if (!Number.isFinite(v) || v <= 0) return null;
  const u = String(unit || 'g').toLowerCase();
  if (u === 'kg' || u === 'kgs' || u === 'ltrs' || u === 'l' || u === 'ltr' || u === 'litre' || u === 'liter') return v * 1000;
  return v; // g, gm, ml
}

const csv = (s) => String(s || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);

// What a machine can do, from its selection details or read from its category, name and specification text.
function capabilities(item) {
  const text = `${item.category || ''} | ${item.product_name || ''} | ${item.description || ''}`;
  const low = text.toLowerCase();
  const cap = { types: csv(item.fit_product_types), styles: csv(item.fit_pack_styles), nature: csv(item.fit_nature), automation: csv(item.fit_automation), builds: csv(item.fit_builds), makes: csv(item.fit_makes), power: csv(item.fit_power), air: item.fit_air || '', features: csv(item.fit_features), accuracy: Number(item.fit_accuracy_pct) || null, pouchWidthMin: Number(item.fit_pouch_width_min) || null, pouchWidthMax: Number(item.fit_pouch_width_max) || null, pouchLengthMin: Number(item.fit_pouch_length_min) || null, pouchLengthMax: Number(item.fit_pouch_length_max) || null, packMin: null, packMax: null, speedMax: null, source: {} };
  if (cap.types.length) cap.source.types = 'set'; else {
    const t = new Set();
    if (/powder|atta|flour|masala|spice/.test(low)) t.add('powder');
    if (/granule|grain|salt|sugar|rice|seed|pulses|dal|weigher|multihead|cup filler|namkeen|snack/.test(low)) t.add('granule');
    if (/liquid|oil|water|juice|milk|piston|\d\s*ml\b/.test(low)) t.add('liquid');
    if (/paste|ketchup|sauce|gel|cream|viscous|pickle/.test(low)) t.add('paste');
    if (/weigher|multihead|snack|chips|biscuit|solid|hardware|tablet/.test(low)) t.add('solid');
    cap.types = [...t]; if (cap.types.length) cap.source.types = 'read';
  }
  if (!cap.styles.length) {
    const s = new Set();
    if (/vffs|ffs|pouch|sachet|pillow|centre seal|center seal|collar/.test(low)) s.add('pouch');
    if (/3.side|4.side|three side|four side|side seal/.test(low)) s.add('side_seal');
    if (/stand.?up|zipper|doypack|premade|pre-made|rotary/.test(low)) s.add('standup');
    if (/bottle|jar|capping|cap\b/.test(low)) s.add('bottle');
    if (/cup|tray/.test(low)) s.add('cup_tray');
    if (/carton|box/.test(low)) s.add('carton');
    if (/bag|sack|bagging/.test(low)) s.add('bag');
    if (/sachet|stick/.test(low)) s.add('sachet');
    if (/gusset|quad/.test(low)) s.add('gusset');
    if (/flow ?wrap|hffs|horizontal form/.test(low)) s.add('flow_wrap');
    if (/vacuum/.test(low)) s.add('vacuum');
    if (/blister/.test(low)) s.add('blister');
    cap.styles = [...s];
  }
  if (item.fit_pack_min != null || item.fit_pack_max != null) {
    cap.packMin = toBase(item.fit_pack_min, item.fit_pack_unit); cap.packMax = toBase(item.fit_pack_max, item.fit_pack_unit); cap.source.pack = 'set';
  } else {
    // "5-15 ml", "50 - 500 g", "1-5 kg", "(10 ml)"
    const range = /(\d+(?:\.\d+)?)\s*(?:-|to|–)\s*(\d+(?:\.\d+)?)\s*(kgs|kg|grams|gms|gm|g|ml|ltrs|ltr|litre|l)\b/i.exec(text);
    const one = /(\d+(?:\.\d+)?)\s*(kgs|kg|gms|gm|g|ml|ltrs|ltr|litre|l)\b/i.exec(item.product_name || '');
    if (range) { cap.packMin = toBase(range[1], range[3]); cap.packMax = toBase(range[2], range[3]); cap.source.pack = 'read'; }
    // A single size in the name of a filling / packing machine ("Small 10 ml FFS Machine"): about half to one and a
    // half times that size.
    else if (one && /fill|pack|ffs|sachet|pouch|bagging/i.test(item.product_name || '')) {
      const v = toBase(one[1], one[2]); if (v) { cap.packMin = v * 0.5; cap.packMax = v * 1.5; cap.source.pack = 'read'; }
    }
  }
  if (item.fit_speed_max != null && Number(item.fit_speed_max) > 0) { cap.speedMax = Number(item.fit_speed_max); cap.source.speed = 'set'; } else {
    const sp = /speed[^0-9\n]{0,20}(\d+)(?:\s*(?:-|to|–)\s*(\d+))?\s*(?:packs|pouches|ppm|bpm|bottles|cups|strokes|pcs|\/\s*min)/i.exec(text)
      || /(\d+)(?:\s*(?:-|to|–)\s*(\d+))?\s*(?:ppm|packs\s*\/\s*min|pouches\s*\/\s*min|packs per minute|bpm)/i.exec(text);
    if (sp) { cap.speedMax = Number(sp[2] || sp[1]); cap.source.speed = 'read'; }
  }
  return cap;
}

const fmtPack = (g, unit) => {
  if (g == null) return '';
  const liquid = unit === 'ml' || unit === 'l';
  if (g >= 1000) return `${+(g / 1000).toFixed(2)} ${liquid ? 'L' : 'kg'}`;
  return `${+g.toFixed(1)} ${liquid ? 'ml' : 'g'}`;
};

// Every pack size asked for, in grams / ml, smallest first ({size, unit} list, or the single pack_size).
function sizesOf(req) {
  const list = Array.isArray(req.pack_sizes) && req.pack_sizes.length ? req.pack_sizes : (req.pack_size ? [{ size: req.pack_size, unit: req.pack_unit }] : []);
  return list.map((x) => ({ g: toBase(x.size, x.unit), size: Number(x.size), unit: String(x.unit || 'g').toLowerCase() })).filter((x) => x.g).sort((a, b) => a.g - b.g);
}
const sizeText = (x) => `${+Number(x.size).toFixed(2)} ${x.unit === 'l' ? 'L' : x.unit}`;
// Packs per minute the machine must make: typed directly, or worked out from the output (kg per hour / day, packs per
// day) for the smallest pack (the hardest case). Day figures use the shift hours (8 when not given).
function neededPpm(req, value) {
  if (value == null && Number(req.speed_ppm) > 0) return Number(req.speed_ppm);
  const v = Number(value != null ? value : req.output_value); if (!(v > 0)) return null;
  const unit = OUTPUT_UNITS.includes(req.output_unit) ? req.output_unit : 'ppm';
  const hours = Number(req.shift_hours) > 0 ? Math.min(24, Number(req.shift_hours)) : 8;
  const small = sizesOf(req)[0];
  if (unit === 'ppm') return v;
  if (unit === 'packs_day') return v / (hours * 60);
  if (!small) return null;
  const packs = (unit === 'kg_hour' ? v * 1000 / small.g / 60 : v * 1000 / small.g / (hours * 60));
  return Math.round(packs * 10) / 10;
}
// "CBS V 910 NF" -> continuous band sealer, vertical, nitrogen: the price-list machines that match a model the customer
// named (by code or by the words the short forms stand for), best first.
const MODEL_WORDS = { cbs: ['band', 'sealer'], vffs: ['vffs'], hffs: ['hffs', 'horizontal'], ffs: ['ffs'], nf: ['nitrogen'], n2: ['nitrogen'], v: ['vertical'], h: ['horizontal'],
  ss: ['ss'], ms: ['ms'], mhw: ['multihead'], mh: ['multihead'], csm: ['csm'], vsd: ['variable', 'speed'], auger: ['auger'], cup: ['cup'], piston: ['piston'], weigher: ['weigher'] };
function modelMatches(model, items) {
  const raw = String(model || '').trim(); if (raw.length < 2) return [];
  const flat = raw.toLowerCase().replace(/[^a-z0-9]/g, '');
  const tokens = raw.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const words = [...new Set(tokens.flatMap((t) => MODEL_WORDS[t] || (t.length >= 3 && !/^\d+$/.test(t) ? [t] : [])))];
  const nums = tokens.filter((t) => /^\d{2,}$/.test(t));
  return items.map((i) => {
    const code = String(i.product_code || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const text = `${i.product_name || ''} ${i.category || ''} ${i.description || ''}`.toLowerCase();
    let score = 0;
    if (code && (code === flat || (flat.length >= 4 && (code.includes(flat) || flat.includes(code))))) score += 100;
    const hit = words.filter((w) => text.includes(w)); score += hit.length * 10;
    if (nums.some((n) => text.includes(n))) score += 5;
    return { score, hit, item: i };
  }).filter((m) => m.score >= 20 || (m.score >= 10 && words.length === 1)).sort((a, b) => b.score - a.score || a.item.base_selling_price - b.item.base_selling_price).slice(0, 3)
    .map((m) => ({ item: { id: m.item.id, product_code: m.item.product_code, product_name: m.item.product_name, category: m.item.category, base_selling_price: m.item.base_selling_price, gst_pct: m.item.gst_pct, description: m.item.description },
      fit: m.score >= 100 ? 'good' : 'check', reasons: m.score >= 100 ? ['Same model code'] : [`Matches: ${m.hit.join(', ')}`], warnings: m.score >= 100 ? [] : ['Confirm it is the model the customer means'] }));
}

/**
 * req: { product_type, pack_size, pack_unit, speed_ppm, pack_style, extras: [] }
 * Returns { machines: [{ item, score, fit: 'good'|'check'|'no', reasons:[], warnings:[] }], extras: [{ key, label, items }] }
 */
function suggest(req, items) {
  // "Other" (the salesman's own words) sets no condition: every machine stays, the words go to the technical team.
  const type = PRODUCT_TYPES.includes(req.product_type) && req.product_type !== 'other' ? req.product_type : null;
  const typeOk = type ? (TYPE_BASE[type] || [type]) : [];
  const style = PACK_STYLES.includes(req.pack_style) && req.pack_style !== 'other' ? req.pack_style : (MATERIAL_STYLE[req.pack_material] || null);
  const sizes = sizesOf(req);
  const size = sizes.length ? sizes[0].g : null;
  const speed = neededPpm(req);
  const future = req.output_future ? neededPpm(req, req.output_future) : null;
  const unit = sizes.length ? sizes[0].unit : String(req.pack_unit || 'g').toLowerCase();
  const accessoryCats = new Set(Object.values(EXTRAS).flatMap((e) => e.categories));
  const out = [];
  for (const item of items) {
    if (accessoryCats.has(item.category)) continue; // offered under "extras"
    // Not packing machines: services, processing (RO plants, mixers, blanchers), material handling, spares.
    if (/service|design|engineering|turnkey|change parts|utilities|accessor|processing|process equipment|mixing|material handling|robotics|inspection/i.test(item.category || '')) continue;
    const cap = capabilities(item);
    let score = 0; const reasons = []; const warnings = []; let blocked = false; let closeness = 9;
    if (type) {
      if (typeOk.some((t) => cap.types.includes(t))) { score += 40; reasons.push(`Handles ${LABEL[type].toLowerCase()}`); }
      else if (cap.types.length) { blocked = true; }
      else { warnings.push('Product type not listed for this machine'); }
    }
    if (sizes.length > 1 && (cap.packMin != null || cap.packMax != null)) {
      // Several pack sizes: the machine should cover all of them; covering some still shows, with what is left over.
      const lo = cap.packMin != null ? cap.packMin : 0; const hi = cap.packMax != null ? cap.packMax : Infinity;
      const ok = sizes.filter((x) => x.g >= lo * 0.9 && x.g <= hi * 1.1); const no = sizes.filter((x) => !ok.includes(x));
      if (!ok.length) blocked = true;
      else if (!no.length) { score += 35; reasons.push(`All pack sizes (${sizes.map(sizeText).join(', ')})`); closeness = 0; }
      else { score += 15; warnings.push(`Covers ${ok.map(sizeText).join(', ')} only; ${no.map(sizeText).join(', ')} need another machine`); }
    } else if (size) {
      if (cap.packMin != null || cap.packMax != null) {
        const lo = cap.packMin != null ? cap.packMin : 0; const hi = cap.packMax != null ? cap.packMax : Infinity;
        if (size >= lo * 0.9 && size <= hi * 1.1) { score += 30;
          // How close the pack is to the middle of the machine's range: a 5 kg pack prefers the 2.5-7.5 kg machine
          // over the 5-15 kg one.
          const mid = Number.isFinite(hi) && lo > 0 ? Math.sqrt(lo * hi) : (Number.isFinite(hi) ? hi / 2 : lo * 2);
          closeness = Math.abs(Math.log(size / (mid || size))); reasons.push(`Pack size ${fmtPack(cap.packMin, unit)}${cap.packMax != null && cap.packMax !== cap.packMin ? ` to ${fmtPack(cap.packMax, unit)}` : ''}`); }
        else { blocked = true; }
      } else warnings.push('Pack size range not listed: confirm with the technical team');
    }
    if (speed) {
      if (cap.speedMax != null) {
        if (cap.speedMax >= speed) { score += 20; reasons.push(`Up to ${cap.speedMax} packs/min`); if (future && cap.speedMax < future) warnings.push(`Below the future output (${future} packs/min)`); }
        else { score -= 15; warnings.push(`Top speed ${cap.speedMax} packs/min is below the ${speed} needed`); }
      } else warnings.push('Speed not listed: confirm with the technical team');
    }
    if (style) {
      if (cap.styles.includes(style)) { score += 10; reasons.push(LABEL[style]); }
      else if (cap.styles.length) { score -= 10; warnings.push(`Makes ${cap.styles.map((s) => LABEL[s].toLowerCase()).join(', ')}`); }
    }
    // Only use machine capabilities that an administrator has actually recorded. Unknown specifications stay visible as checks.
    for (const [field, capKey, label] of [['build', 'builds', 'construction'], ['power', 'power', 'power supply']]) {
      const requested = req[field]; const available = cap[capKey];
      if (!requested) continue;
      if (!available.length) warnings.push(`${label[0].toUpperCase()}${label.slice(1)} not listed: confirm with the technical team`);
      else if (available.includes(requested) || (field === 'build' && available.includes('any'))) { score += 8; reasons.push(LABEL[requested] || requested); }
      else blocked = true;
    }
    if (req.automation) {
      if (!cap.automation.length) warnings.push('Automation level not listed: confirm with the technical team');
      else if (cap.automation.includes(req.automation)) { score += 8; reasons.push(LABEL[req.automation]); }
      else blocked = true;
    }
    if (req.make && req.make !== 'any') {
      if (!cap.makes.length) warnings.push('Machine make not listed: confirm with the technical team');
      else if (cap.makes.includes(req.make) || cap.makes.includes('any')) { score += 5; reasons.push(LABEL[req.make]); }
      else blocked = true;
    }
    const requestedNature = (Array.isArray(req.nature) ? req.nature : []).filter((x) => x !== 'other');
    if (requestedNature.length) {
      if (!cap.nature.length) warnings.push('Product handling suitability not listed: confirm with the technical team');
      else {
        const unmatched = requestedNature.filter((x) => !cap.nature.includes(x));
        if (unmatched.length) blocked = true;
        else { score += 8; reasons.push('Matches product handling needs'); }
      }
    }
    if (req.air === 'no') {
      if (cap.air === 'required') blocked = true;
      else if (!cap.air) warnings.push('Compressed-air requirement not listed: confirm with the technical team');
      else { score += 4; reasons.push('Works without compressed air'); }
    } else if (req.air === 'yes' && cap.air === 'required') { score += 3; reasons.push('Uses available compressed air'); }
    else if (req.air === 'yes' && !cap.air) warnings.push('Compressed-air requirement not listed: confirm with the technical team');
    const featureLabels = { nitrogen: 'nitrogen flushing', euro_hole: 'euro hole', tear_notch: 'tear notch', zipper: 'zipper', photo_mark: 'photo mark registration', reject: 'reject station' };
    const requestedFeatures = (Array.isArray(req.extras) ? req.extras : []).filter((x) => MACHINE_FEATURES.includes(x));
    if (requestedFeatures.length) {
      if (!cap.features.length) warnings.push(`Fitted options (${requestedFeatures.map((x) => featureLabels[x]).join(', ')}) not listed: confirm with the technical team`);
      else {
        const missing = requestedFeatures.filter((x) => !cap.features.includes(x));
        if (missing.length) blocked = true;
        else { score += 6; reasons.push(`Includes ${requestedFeatures.map((x) => featureLabels[x]).join(', ')}`); }
      }
    }
    if (req.accuracy != null) {
      if (cap.accuracy == null) warnings.push('Filling accuracy not listed: confirm with the technical team');
      else if (cap.accuracy <= Number(req.accuracy)) { score += 5; reasons.push(`Filling accuracy ±${cap.accuracy}%`); }
      else blocked = true;
    }
    const pouchDims = String(req.pouch_size || '').match(/^\s*(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+(?:\.\d+)?)\s*$/i);
    if (pouchDims) {
      const width = Number(pouchDims[1]); const length = Number(pouchDims[2]);
      const hasWidth = cap.pouchWidthMin || cap.pouchWidthMax; const hasLength = cap.pouchLengthMin || cap.pouchLengthMax;
      if (!hasWidth || !hasLength) warnings.push('Pouch dimensions not listed: confirm with the technical team');
      else if (width < (cap.pouchWidthMin || 0) || width > (cap.pouchWidthMax || Infinity) || length < (cap.pouchLengthMin || 0) || length > (cap.pouchLengthMax || Infinity)) blocked = true;
      else { score += 5; reasons.push(`Pouch size ${width} × ${length} mm`); }
    }
    if (Number(req.budget) > 0 && Number(item.base_selling_price) > Number(req.budget)) warnings.push(`Price ${Math.round(Number(item.base_selling_price)).toLocaleString('en-IN')} is above the stated budget; confirm options with the customer`);
    if (blocked || score <= 0) continue;
    const fit = warnings.length ? 'check' : 'good';
    out.push({ closeness, item: { id: item.id, product_code: item.product_code, product_name: item.product_name, category: item.category, base_selling_price: item.base_selling_price, gst_pct: item.gst_pct, description: item.description }, score, fit, reasons, warnings });
  }
  const rank = (m) => (m.fit === 'good' ? 0 : 1);
  out.sort((a, b) => b.score - a.score || rank(a) - rank(b) || a.closeness - b.closeness || a.item.base_selling_price - b.item.base_selling_price);
  out.forEach((m) => { delete m.closeness; });
  const extras = (Array.isArray(req.extras) ? req.extras : []).filter((k) => EXTRAS[k] && k !== 'other').map((k) => ({
    key: k, label: EXTRAS[k].label,
    items: items.filter((i) => EXTRAS[k].categories.includes(i.category) && (!EXTRAS[k].match || EXTRAS[k].match.test(i.product_name || ''))).sort((a, b) => a.base_selling_price - b.base_selling_price).slice(0, 4)
      .map((i) => ({ id: i.id, product_code: i.product_code, product_name: i.product_name, category: i.category, base_selling_price: i.base_selling_price, gst_pct: i.gst_pct, description: i.description })),
  }));
  return { machines: out.slice(0, 6), extras, model_matches: modelMatches(req.model_asked, items), needed_ppm: speed, future_ppm: future };
}

// One line for the quotation and the PDF: "Turmeric powder (powder) · 100 g pouch · 40 packs/min · nitrogen flushing".
function summary(req) {
  const parts = [];
  const typeTxt = req.product_type === 'other' ? (req.product_type_other || 'Other product') : (LABEL[req.product_type] || req.product_type);
  if (req.product_name) parts.push(`${req.product_name}${req.product_type ? ` (${typeTxt})` : ''}`);
  else if (req.product_type) parts.push(typeTxt);
  (req.nature || []).forEach((k) => { if (k === 'other') { if (req.nature_other) parts.push(req.nature_other); } else if (LABEL[k]) parts.push(LABEL[k]); });
  const sizes = sizesOf(req);
  if (sizes.length) parts.push(`Packs: ${sizes.map(sizeText).join(', ')}`);
  if (Number(req.output_value) > 0) parts.push(`Output ${req.output_value} ${LABEL[req.output_unit] || 'packs/min'}${req.output_unit === 'kg_day' || req.output_unit === 'packs_day' ? ` (${Number(req.shift_hours) > 0 ? req.shift_hours : 8} h)` : ''}${Number(req.output_future) > 0 ? `, later ${req.output_future} ${LABEL[req.output_unit] || ''}` : ''}`);
  else if (req.speed_ppm) parts.push(`${req.speed_ppm} packs/min`);
  if (req.accuracy) parts.push(`±${req.accuracy}% accuracy`);
  if (req.pack_material) parts.push(req.pack_material === 'other' ? (req.pack_material_other || 'Other material') : (LABEL[req.pack_material] || req.pack_material));
  if (req.pack_style) parts.push(req.pack_style === 'other' ? (req.pack_style_other || 'Other pack style') : (LABEL[req.pack_style] || req.pack_style));
  if (req.pouch_size) parts.push(`Pouch ${req.pouch_size} mm`);
  ['automation', 'build', 'make', 'power'].forEach((k) => { if (req[k] && LABEL[req[k]]) parts.push(LABEL[req[k]]); });
  if (req.air) parts.push(req.air === 'yes' ? 'Compressed air available' : 'No compressed air');
  if (req.model_asked) parts.push(`Model asked: ${req.model_asked}`);
  (req.extras || []).forEach((k) => { if (k === 'other') { if (req.extras_other) parts.push(req.extras_other); } else if (EXTRAS[k]) parts.push(EXTRAS[k].label); });
  if (Number(req.budget) > 0) parts.push(`Budget ₹${Number(req.budget).toLocaleString('en-IN')}`);
  if (req.notes) parts.push(String(req.notes).slice(0, 200));
  return parts.join(' · ');
}

module.exports = { ensureColumns, capabilities, suggest, summary, toBase, sizesOf, neededPpm, modelMatches, PRODUCT_TYPES, PACK_STYLES, EXTRAS, LABEL,
  NATURES, MATERIALS, AUTOMATION, BUILDS, MAKES, POWER, AIR, MACHINE_FEATURES, OUTPUT_UNITS };
