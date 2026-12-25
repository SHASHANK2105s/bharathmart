'use strict';

/**
 * Machine type of an enquiry (owner, 24 Nov 2026: "a filter like VFFS, CSM ... it should happen automatically, but we
 * also keep [the option to set it]").
 *
 * Automatic: worked out from what the enquiry is about, best evidence first -
 *   1. the machine on its latest quotation (price-list name and category),
 *   2. the product the enquiry came in for.
 * Manual: the salesman (or a manager) can pick another type on the enquiry; that choice is kept in leads.machine_type
 * and always wins. Clearing it goes back to automatic.
 *
 * The short codes are the names the sales team uses (CSM = continuous band sealer, as in the price list).
 */
const db = require('../db');

// [code, label, test] - order matters: the first match wins (specific before general).
const TYPES = [
  ['SERVICE', 'AMC / service / spares', /\b(amc|annual maintenance|service only|spare|overhaul|change part)/i],
  ['CSM', 'CSM – continuous band sealer', /\bcsm\b|band seal|continuous (band )?seal/i],
  ['HFFS', 'HFFS / flow wrap', /\bhffs\b|horizontal form|flow ?wrap|pillow pack/i],
  ['VFFS', 'VFFS – pouch packing', /\bvffs\b|vertical form|pouch pack|pouch fill|sachet|pick and fill|multi[- ]?track|milk pouch|oil pouch|snack pouch|spice pouch|powder pouch|granule|collar type|dip tea|salt pack/i],
  ['WEIGHER', 'Multihead / linear weigher', /weigher/i],
  ['FILLING', 'Filling machine', /fill(ing|er)\b|bottle (line|fill)|jar fill|piston|liquid fill|cup (&|and) tray/i],
  ['CAPPING', 'Capping machine', /capp(ing|er)/i],
  ['LABELLING', 'Labelling machine', /label/i],
  ['INDUCTION', 'Induction sealer', /induction/i],
  ['CARTON', 'Carton sealer / taping', /carton|taping/i],
  ['BAGGING', 'Bagging / bag stitching', /bagg|bag stitch|stitching|\d+\s*-\s*\d+\s*kg|fibc/i],
  ['WRAPPING', 'Shrink / stretch wrapping', /shrink|stretch|wrapp|l-seal|side seal|web seal/i],
  ['VACUUM', 'Vacuum packing', /vacuum/i],
  ['STRAPPING', 'Strapping', /strap/i],
  ['CODER', 'Coder / printer', /coder|coding|printer|inkjet|batch print/i],
  ['CONVEYOR', 'Conveyor / material handling', /conveyor|material handling|elevator|hopper/i],
  ['FOOD', 'Food processing', /food process|mixer|blend|pulveri[sz]er|grinder|roaster|dryer|fryer|kettle|chocolate|juice|cutting|slicer|peel|washer|sifter|destoner|grading|press\b/i],
  ['LINE', 'Line / turnkey project', /turnkey|manufacturing line|complete line|robot/i],
  ['SEALING', 'Other sealing machine', /seal/i],
];
const LABEL = Object.fromEntries(TYPES.map(([c, l]) => [c, l]));
const OTHER = 'OTHER';
LABEL[OTHER] = 'Other / not sure';
const LIST = TYPES.map(([code, label]) => ({ code, label })).concat([{ code: OTHER, label: LABEL[OTHER] }]);

function detect(...texts) {
  for (const t of texts) {
    const s = String(t || '').trim(); if (!s) continue;
    const hit = TYPES.find(([, , re]) => re.test(s));
    if (hit) return hit[0];
  }
  return null;
}

let colReady = false;
function ensureColumn() {
  if (colReady) return;
  try { if (!db.prepare('PRAGMA table_info(leads)').all().some((c) => c.name === 'machine_type')) db.exec('ALTER TABLE leads ADD COLUMN machine_type TEXT'); } catch (_) { /* created elsewhere */ }
  colReady = true;
}

/** Adds machine_type (effective code), machine_type_label and machine_type_auto (true when worked out) to each lead. */
function attach(leads) {
  ensureColumn();
  if (!leads.length) return leads;
  const ids = new Set(leads.map((l) => l.id));
  // latest quotation per enquiry, with its price-list name and category
  const quote = new Map();
  try {
    for (const q of db.prepare(`SELECT q.lead_id, q.item, q.product_category, p.product_name, p.category FROM quotations q
      LEFT JOIN product_price_list p ON p.product_code = q.product_code ORDER BY q.created_at ASC`).all()) {
      if (ids.has(q.lead_id)) quote.set(q.lead_id, q);
    }
  } catch (_) { /* older database without the price list: product text only */ }
  // 24 Dec 2026 (NEW-IS-03): detect() is a pure function of its texts (no stateful regexes), so its answer is
  // remembered for each distinct combination within this call - thousands of enquiries share a few products.
  const seen = new Map();
  const detectOnce = (...t) => { const k = JSON.stringify(t); if (!seen.has(k)) seen.set(k, detect(...t)); return seen.get(k); };
  return leads.map((l) => {
    const manual = l.machine_type && LABEL[l.machine_type] ? l.machine_type : null;
    const q = quote.get(l.id);
    const auto = detectOnce(q && q.product_name, q && q.item, q && q.category, q && q.product_category, l.product) || OTHER;
    const code = manual || auto;
    return Object.assign(l, { machine_type: code, machine_type_label: LABEL[code], machine_type_auto: !manual, machine_type_detected: auto });
  });
}

/** Sets (code) or clears ('' / null: back to automatic) the manual machine type. Returns the code stored. */
function setManual(leadId, code) {
  ensureColumn();
  const c = code ? String(code).toUpperCase() : null;
  if (c && !LABEL[c]) { const e = new Error('Unknown machine type'); e.status = 400; throw e; }
  db.prepare('UPDATE leads SET machine_type = ? WHERE id = ?').run(c, leadId);
  return c;
}

module.exports = { LIST, LABEL, detect, attach, setManual, ensureColumn };
