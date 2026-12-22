'use strict';
/**
 * Customer requirement -> machine (owner, 18 Nov 2026). See services/machine-match.js.
 *   POST /api/requirements/suggest           the price-list machines that fit a requirement, best first
 *   GET  /api/requirements/lead/:id          the requirement saved on an enquiry
 *   PUT  /api/requirements/lead/:id          save it on the enquiry (its technical data record, which the quotation
 *                                            PDF already prints as "Customer requirement")
 *   PUT  /api/requirements/machine/:id       Super Admin / Sales Head: what a price-list machine can do (selection details)
 * The requirement is kept as JSON in technical_data.machine_requirement (requirement_form stays the TIDS form's free
 * text) and copied into the existing fields (product, pack, range, speed, nitrogen) so every screen and the PDF show it.
 */
const express = require('express');
const db = require('../db');
const { requireAuth, requireTier, requireModulePermission } = require('../middleware/auth');
const { isLeadVisible } = require('./leads');
const { audit } = require('./audit-log');
const mm = require('../services/machine-match');

mm.ensureColumns();
const router = express.Router();
router.use(requireAuth);

// Same rule as the technical data form (routes/leads.js techDataWriteGuard).
const WRITE_TIERS = new Set(['super_admin', 'sales_engineer', 'service_engineer']);
function writeBlocked(user, lead) {
  if (user.role === 'admin' || user.tier === 'super_admin') return null;
  if (!WRITE_TIERS.has(user.tier)) return 'Your role can see the requirement but not change it.';
  if (user.tier === 'sales_engineer' && lead.owner_id != null && Number(lead.owner_id) !== Number(user.id)) return 'You can only record the requirement for your own enquiries.';
  return null;
}

function clean(body = {}) {
  const num = (v, max) => { const n = Number(v); return Number.isFinite(n) && n > 0 && n <= max ? Math.round(n * 100) / 100 : null; };
  const str = (v, n) => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim().slice(0, n));
  const unit = ['g', 'kg', 'ml', 'l'].includes(String(body.pack_unit || '').toLowerCase()) ? String(body.pack_unit).toLowerCase() : 'g';
  return {
    product_name: str(body.product_name, 80),
    product_type: mm.PRODUCT_TYPES.includes(body.product_type) ? body.product_type : '',
    pack_size: num(body.pack_size, 100000),
    pack_unit: unit,
    speed_ppm: num(body.speed_ppm, 2000),
    pack_style: mm.PACK_STYLES.includes(body.pack_style) ? body.pack_style : '',
    extras: (Array.isArray(body.extras) ? body.extras : []).filter((k) => mm.EXTRAS[k]).slice(0, 20),
    notes: str(body.notes, 300),
    // TIDS details taken during the call (1 Dec 2026)
    sample_details: str(body.sample_details, 500), application_scope: str(body.application_scope, 500), sealing: str(body.sealing, 200),
    electrical_detail: str(body.electrical_detail, 200), air_detail: str(body.air_detail, 200), plant_layout: str(body.plant_layout, 500),
    utility_notes: str(body.utility_notes, 500), timeline: str(body.timeline, 200),
    nitrogen: ['yes', 'no', 'not_sure'].includes(body.nitrogen) ? body.nitrogen : '',
    // Quotation questions (30 Nov 2026).
    pack_sizes: (Array.isArray(body.pack_sizes) ? body.pack_sizes : []).map((x) => ({ size: num(x && x.size, 100000), unit: ['g', 'kg', 'ml', 'l'].includes(String((x && x.unit) || '').toLowerCase()) ? String(x.unit).toLowerCase() : 'g' }))
      .filter((x) => x.size).slice(0, 8),
    nature: (Array.isArray(body.nature) ? body.nature : []).filter((k) => mm.NATURES.includes(k)).slice(0, 10),
    output_value: num(body.output_value, 10000000),
    output_unit: mm.OUTPUT_UNITS.includes(body.output_unit) ? body.output_unit : '',
    output_future: num(body.output_future, 10000000),
    shift_hours: num(body.shift_hours, 24),
    accuracy: num(body.accuracy, 50),
    pack_material: mm.MATERIALS.includes(body.pack_material) ? body.pack_material : '',
    pouch_size: str(body.pouch_size, 40),
    automation: mm.AUTOMATION.includes(body.automation) ? body.automation : '',
    build: mm.BUILDS.includes(body.build) ? body.build : '',
    make: mm.MAKES.includes(body.make) ? body.make : '',
    model_asked: str(body.model_asked, 60),
    power: mm.POWER.includes(body.power) ? body.power : '',
    air: ['yes', 'no'].includes(body.air) ? body.air : '',
    budget: num(body.budget, 1000000000),
    // "Other" in a list: what the customer asked for, in the salesman's words (1 Dec 2026).
    product_type_other: body.product_type === 'other' ? str(body.product_type_other, 80) : '',
    nature_other: (Array.isArray(body.nature) && body.nature.includes('other')) ? str(body.nature_other, 80) : '',
    pack_material_other: body.pack_material === 'other' ? str(body.pack_material_other, 80) : '',
    pack_style_other: body.pack_style === 'other' ? str(body.pack_style_other, 80) : '',
    extras_other: (Array.isArray(body.extras) && body.extras.includes('other')) ? str(body.extras_other, 120) : '',
  };
}
// Enough to look for a machine: a product type, a pack size, an output / speed, or a model the customer named.
function enough(r) {
  if (r.pack_sizes.length) { const s = mm.sizesOf({ pack_sizes: r.pack_sizes })[0]; if (s) { r.pack_size = s.size; r.pack_unit = s.unit; } }
  return !!(r.product_type || r.pack_size || r.speed_ppm || r.output_value || r.model_asked);
}

const catalog = () => db.prepare(`SELECT * FROM product_price_list WHERE is_active = 1 AND base_selling_price > 0
  AND COALESCE(transaction_type, '') <> 'service_quotation'`).all();

router.post('/suggest', requireModulePermission('quotations', ['C', 'E']), (req, res) => {
  const r = clean(req.body);
  if (!enough(r)) return res.status(400).json({ error: 'Give at least the product type, a pack size, the output or the model.' });
  const out = mm.suggest(r, catalog());
  res.json({ requirement: r, summary: mm.summary(r), ...out });
});

function savedFor(leadId) {
  const row = db.prepare('SELECT * FROM technical_data WHERE lead_id = ? ORDER BY created_at DESC LIMIT 1').get(leadId);
  let r = null; try { r = JSON.parse((row && row.machine_requirement) || 'null'); } catch (_) { r = null; }
  return { row, saved: r && typeof r === 'object' && !Array.isArray(r) ? r : null };
}

// GET /api/requirements/lead/:id/sheet (1 Dec 2026, owner: "an option to view the technical requirements already filled
// in the previous interaction"): everything recorded, grouped and labelled for reading, with who saved it and when.
// Older enquiries without the step-by-step requirement show their technical data form instead.
router.get('/lead/:id/sheet', requireModulePermission('technical_data', 'V'), (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Enquiry not found' });
  if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This enquiry is outside your access scope' });
  const { row, saved: r } = savedFor(lead.id);
  const L = (k) => (k ? (mm.LABEL[k] || String(k).replace(/_/g, ' ')) : '');
  const other = (k, o) => (k === 'other' ? (o || 'Other') : L(k));
  const list = (arr, o, dict) => (Array.isArray(arr) ? arr.map((k) => (k === 'other' ? (o || 'Other') : dict ? ((dict[k] && dict[k].label) || L(k)) : L(k))).filter(Boolean).join(', ') : '');
  const groups = [];
  const add = (title, rows) => { const keep = rows.filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== ''); if (keep.length) groups.push({ title, rows: keep.map(([k, v]) => [k, String(v)]) }); };
  if (r) {
    const sizes = mm.sizesOf(r).map((x) => `${+Number(x.size).toFixed(2)} ${x.unit === 'l' ? 'L' : x.unit}`).join(', ');
    const outUnit = L(r.output_unit) || 'packs/min';
    add('Product', [['Product', r.product_name], ['Type', r.product_type ? other(r.product_type, r.product_type_other) : ''], ['Nature', list(r.nature, r.nature_other)]]);
    add('Pack sizes and output', [['Pack sizes', sizes], ['Output needed', Number(r.output_value) > 0 ? `${r.output_value} ${outUnit}` : ''], ['Shift hours', Number(r.shift_hours) > 0 ? `${r.shift_hours} h a day` : ''],
      ['Later output', Number(r.output_future) > 0 ? `${r.output_future} ${outUnit}` : ''], ['Speed', Number(r.speed_ppm) > 0 ? `${r.speed_ppm} packs a minute` : ''], ['Accuracy', r.accuracy ? `± ${r.accuracy}%` : '']]);
    add('Packing', [['Pack style', r.pack_style ? other(r.pack_style, r.pack_style_other) : ''], ['Material', r.pack_material ? other(r.pack_material, r.pack_material_other) : ''], ['Pouch size', r.pouch_size ? `${r.pouch_size} mm` : '']]);
    add('Machine', [['Automation', L(r.automation)], ['Build', L(r.build)], ['Make', L(r.make)], ['Model the customer asked for', r.model_asked], ['Extras', list(r.extras, r.extras_other, mm.EXTRAS)]]);
    add('At the customer\'s site', [['Power', L(r.power)], ['Compressed air', r.air ? (r.air === 'yes' ? 'Available' : 'Not available') : '']]);
    add('Budget and notes', [['Budget', Number(r.budget) > 0 ? `₹${Number(r.budget).toLocaleString('en-IN')}` : ''], ['Target delivery', r.timeline], ['Notes', r.notes]]);
    add('Site & documents (TIDS)', [['Product sample', r.sample_details], ['Application study & scope', r.application_scope], ['Sealing & cutting', r.sealing],
      ['Electrical supply', r.electrical_detail], ['Compressed air', r.air_detail], ['Nitrogen flushing', r.nitrogen ? ({ yes: 'Yes', no: 'No', not_sure: 'Not sure yet' }[r.nitrogen]) : ''],
      ['Plant layout', r.plant_layout], ['Other utilities', r.utility_notes]]);
  }
  try {
    const files = db.prepare('SELECT field_name, original_name FROM technical_data_files WHERE lead_id = ? ORDER BY created_at').all(lead.id);
    if (files.length) add('Files', files.map((f) => [f.field_name === 'plant_layout' ? 'Plant layout' : 'Document', f.original_name]));
  } catch (_) { /* no files table yet */ }
  if (row) {
    add(r ? 'Technical data form' : 'Technical requirement', [['Product', !r ? row.product_name || row.product : ''], ['Capacity', row.capacity_requirement], ['Electrical', row.electrical_spec], ['Compressed air', !r ? row.compressed_air : ''],
      ['Budget / timeline', !r ? row.budget_timeline : ''], ['Requirement (free text)', row.requirement_form]].filter(([k]) => k !== undefined));
  }
  const by = r && r.saved_by ? db.prepare('SELECT name FROM users WHERE id = ?').get(r.saved_by) : (row && row.updated_by ? db.prepare('SELECT name FROM users WHERE id = ?').get(row.updated_by) : null);
  res.json({ has: groups.length > 0, summary: r ? mm.summary(r) : (row && (row.requirement_form || row.capacity_requirement) ? String(row.requirement_form || row.capacity_requirement).slice(0, 160) : ''),
    saved_at: (r && r.saved_at) || (row && (row.updated_at || row.created_at)) || null, saved_by: by ? by.name : null, groups });
});

// GET /api/requirements/mine (1 Dec 2026, owner: "a follow-up must show the technical requirement already taken"):
// { summaries: { leadId: "one line" } } for the enquiries this person owns (My Day shows it under each follow-up).
router.get('/mine', requireModulePermission('technical_data', 'V'), (req, res) => {
  const rows = db.prepare(`SELECT t.lead_id, t.machine_requirement, t.requirement_form, t.capacity_requirement, t.created_at FROM technical_data t
    JOIN leads l ON l.id = t.lead_id WHERE l.owner_id = ? AND l.status NOT IN ('won', 'lost') ORDER BY t.created_at ASC`).all(req.user.id);
  const out = {};
  for (const r of rows) {
    let q = null; try { q = JSON.parse(r.machine_requirement || 'null'); } catch (_) { q = null; }
    const line = q && typeof q === 'object' ? mm.summary(q) : (r.requirement_form || r.capacity_requirement || '');
    if (line) out[r.lead_id] = String(line).slice(0, 200);
  }
  res.json({ summaries: out });
});

router.get('/lead/:id', requireModulePermission('technical_data', 'V'), (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Enquiry not found' });
  if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This enquiry is outside your access scope' });
  const { saved } = savedFor(lead.id);
  res.json({ requirement: saved, summary: saved ? mm.summary(saved) : '' });
});

router.put('/lead/:id', requireModulePermission('technical_data', ['C', 'E']), (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Enquiry not found' });
  if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This enquiry is outside your access scope' });
  const blocked = writeBlocked(req.user, lead); if (blocked) return res.status(403).json({ error: blocked });
  const r = clean(req.body);
  if (!enough(r)) return res.status(400).json({ error: 'Give at least the product type, a pack size, the output or the model.' });
  const { row } = savedFor(lead.id);
  const sizesTxt = mm.sizesOf(r).map((x) => `${+x.size.toFixed(2)} ${x.unit === 'l' ? 'L' : x.unit}`).join(', ');
  const ppm = mm.neededPpm(r);
  const saved = { ...r, saved_at: Date.now(), saved_by: req.user.id };
  const now = Date.now();
  // Copy into the fields every screen and the PDF already read; fields the person typed elsewhere are kept when
  // this requirement has nothing for them.
  const f = {
    machine_requirement: JSON.stringify(saved),
    product_sample_details: [r.product_name, r.product_type === 'other' ? r.product_type_other : (r.product_type && mm.LABEL[r.product_type]), r.sample_details].filter(Boolean).join(' - ') || (row && row.product_sample_details) || null,
    filling_range: sizesTxt ? `${sizesTxt} per pack` : (row && row.filling_range) || null,
    speed_ppm: ppm ? `${ppm} packs/min` : (row && row.speed_ppm) || null,
    capacity_requirement: r.output_value ? `${r.output_value} ${mm.LABEL[r.output_unit] || 'packs/min'}${r.output_future ? `, later ${r.output_future}` : ''}${r.shift_hours ? ` (${r.shift_hours} h/day)` : ''}` : (row && row.capacity_requirement) || null,
    electrical_spec: [r.power ? mm.LABEL[r.power] : '', r.electrical_detail].filter(Boolean).join(' - ') || (row && row.electrical_spec) || null,
    compressed_air: [r.air ? (r.air === 'yes' ? 'Available' : 'Not available') : '', r.air_detail].filter(Boolean).join(' - ') || (row && row.compressed_air) || null,
    budget_timeline: [r.budget ? `Budget ₹${r.budget.toLocaleString('en-IN')}` : '', r.timeline ? `Delivery: ${r.timeline}` : ''].filter(Boolean).join(' · ') || (row && row.budget_timeline) || null,
    sealing_type: r.sealing || (row && row.sealing_type) || null,
    plant_layout_note: r.plant_layout || (row && row.plant_layout_note) || null,
    utility_requirement: r.utility_notes || (row && row.utility_requirement) || null,
    requirement_form: r.notes || (row && row.requirement_form) || null,
    technical_input: [r.model_asked ? `Model asked: ${r.model_asked}` : '', r.make ? mm.LABEL[r.make] : ''].filter(Boolean).join(' · ') || (row && row.technical_input) || null,
    pouch_type: r.pack_style ? (r.pack_style === 'other' ? r.pack_style_other || 'Other' : mm.LABEL[r.pack_style]) : (row && row.pouch_type) || null,
    nitrogen_flushing: r.nitrogen === 'yes' || r.extras.includes('nitrogen') ? 'Yes' : r.nitrogen === 'no' ? 'No' : (row && row.nitrogen_flushing) || null,
    application_study: r.application_scope || (row && row.application_study) || r.notes || null,
  };
  if (row) {
    db.prepare(`UPDATE technical_data SET machine_requirement=@machine_requirement, product_sample_details=@product_sample_details, filling_range=@filling_range,
      speed_ppm=@speed_ppm, pouch_type=@pouch_type, nitrogen_flushing=@nitrogen_flushing, application_study=@application_study,
      capacity_requirement=@capacity_requirement, electrical_spec=@electrical_spec, compressed_air=@compressed_air, budget_timeline=@budget_timeline,
      sealing_type=@sealing_type, plant_layout_note=@plant_layout_note, utility_requirement=@utility_requirement, requirement_form=@requirement_form, technical_input=@technical_input,
      updated_at=@now, updated_by=@by WHERE id=@id`)
      .run({ ...f, now, by: req.user.id, id: row.id });
  } else {
    db.prepare(`INSERT INTO technical_data (lead_id, machine_requirement, product_sample_details, filling_range, speed_ppm, pouch_type, nitrogen_flushing, application_study,
      capacity_requirement, electrical_spec, compressed_air, budget_timeline, sealing_type, plant_layout_note, utility_requirement, requirement_form, technical_input, status, updated_at, updated_by, created_at)
      VALUES (@lead, @machine_requirement, @product_sample_details, @filling_range, @speed_ppm, @pouch_type, @nitrogen_flushing, @application_study,
      @capacity_requirement, @electrical_spec, @compressed_air, @budget_timeline, @sealing_type, @plant_layout_note, @utility_requirement, @requirement_form, @technical_input, 'draft', @now, @by, @now)`)
      .run({ ...f, lead: lead.id, now, by: req.user.id });
  }
  audit(req.user.id, 'customer_requirement_saved', 'lead', lead.id, { requirement: r });
  res.json({ ok: true, requirement: saved, summary: mm.summary(r) });
});

// What a machine can do (Super Admin / Sales Head, Price list > Edit specs).
router.put('/machine/:id', requireTier('super_admin', 'sales_head'), requireModulePermission('product_master', 'E'), (req, res) => {
  const item = db.prepare('SELECT * FROM product_price_list WHERE id = ?').get(req.params.id);
  if (!item) return res.status(404).json({ error: 'Price list item not found' });
  const b = req.body || {};
  const list = (v, allowed) => (Array.isArray(v) ? v : String(v || '').split(',')).map((x) => String(x).trim()).filter((x) => allowed.includes(x)).join(',') || null;
  const n = (v) => { if (v === '' || v == null) return null; const x = Number(v); return Number.isFinite(x) && x >= 0 ? x : null; };
  const next = {
    fit_product_types: list(b.fit_product_types, mm.PRODUCT_TYPES), fit_pack_styles: list(b.fit_pack_styles, mm.PACK_STYLES),
    fit_pack_min: n(b.fit_pack_min), fit_pack_max: n(b.fit_pack_max),
    fit_pack_unit: ['g', 'kg', 'ml', 'l'].includes(String(b.fit_pack_unit || '').toLowerCase()) ? String(b.fit_pack_unit).toLowerCase() : null,
    fit_speed_max: n(b.fit_speed_max),
    fit_nature: list(b.fit_nature, mm.NATURES), fit_automation: list(b.fit_automation, mm.AUTOMATION),
    fit_builds: list(b.fit_builds, mm.BUILDS), fit_makes: list(b.fit_makes, mm.MAKES), fit_power: list(b.fit_power, mm.POWER),
    fit_air: mm.AIR.includes(b.fit_air) ? b.fit_air : null, fit_features: list(b.fit_features, mm.MACHINE_FEATURES),
    fit_accuracy_pct: n(b.fit_accuracy_pct), fit_pouch_width_min: n(b.fit_pouch_width_min), fit_pouch_width_max: n(b.fit_pouch_width_max),
    fit_pouch_length_min: n(b.fit_pouch_length_min), fit_pouch_length_max: n(b.fit_pouch_length_max),
  };
  if (next.fit_pack_min != null && next.fit_pack_max != null && next.fit_pack_min > next.fit_pack_max) return res.status(400).json({ error: 'The smallest pack must not be larger than the biggest.' });
  for (const [minKey, maxKey, label] of [['fit_pouch_width_min', 'fit_pouch_width_max', 'Pouch width'], ['fit_pouch_length_min', 'fit_pouch_length_max', 'Pouch length']]) {
    if (next[minKey] != null && next[maxKey] != null && next[minKey] > next[maxKey]) return res.status(400).json({ error: `${label} minimum must not be larger than its maximum.` });
  }
  if ((next.fit_pack_min != null || next.fit_pack_max != null) && !next.fit_pack_unit) next.fit_pack_unit = 'g';
  db.prepare(`UPDATE product_price_list SET fit_product_types=@fit_product_types, fit_pack_styles=@fit_pack_styles, fit_pack_min=@fit_pack_min, fit_pack_max=@fit_pack_max,
    fit_pack_unit=@fit_pack_unit, fit_speed_max=@fit_speed_max, fit_nature=@fit_nature, fit_automation=@fit_automation, fit_builds=@fit_builds,
    fit_makes=@fit_makes, fit_power=@fit_power, fit_air=@fit_air, fit_features=@fit_features, fit_accuracy_pct=@fit_accuracy_pct,
    fit_pouch_width_min=@fit_pouch_width_min, fit_pouch_width_max=@fit_pouch_width_max, fit_pouch_length_min=@fit_pouch_length_min,
    fit_pouch_length_max=@fit_pouch_length_max, updated_by=@by, updated_at=@now WHERE id=@id`).run({ ...next, by: req.user.id, now: Date.now(), id: item.id });
  audit(req.user.id, 'machine_selection_details_updated', 'product_price_list', item.id, { product_code: item.product_code, ...next });
  res.json(db.prepare('SELECT * FROM product_price_list WHERE id = ?').get(item.id));
});

module.exports = router;
