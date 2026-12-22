/* Customer requirement -> machine (owner, 18 Nov 2026: "the customer requirement should be taken from the salesman;
 * based on the capacity and speed the quotation is generated").
 * 30 Nov 2026 (owner: "when we click Wants a quotation, options related to machine specs, so the quotation can be
 * generated"): the questions packaging-machine makers ask on an enquiry sheet -
 *   what is packed (name, type, how it flows) · every pack size · output (per minute / hour / day, shift hours, later)
 *   · packing material · pack style · a model the customer named · extras · automation, build, make, power, air, budget
 *   -> "Find machines": the price-list machines that fit (all pack sizes or which ones), the model the customer named,
 *      and "+ Add" that puts a machine on the quotation with the pack sizes and speed filled in.
 * The requirement is saved on the enquiry (routes/requirements.js), so the PDF prints it under "Customer requirement"
 * and the next quotation for the same customer starts from it.
 *
 * window.ReqStep.mount(el, { key, leadId, onAdd(code), open, noSuggest })  draw the card in el (state kept per key)
 * window.ReqStep.summary(key)        one line for the quotation's technical note
 * window.ReqStep.save(key, leadId)   save on the enquiry (no-op when nothing was entered)
 * window.ReqStep.find(key)           look for machines (the result shows the next time the card is drawn)
 * window.ReqStep.lineDefaults(key)   { cap, speed } for a quotation line
 */
(function () {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const inr = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
  // 1 Dec 2026: longer lists, each with "Other…" and a box for the customer's own words (*_other).
  const TYPES = [['powder', 'Powder'], ['granule', 'Granules / grains'], ['liquid', 'Liquid'], ['paste', 'Paste / sauce'], ['solid', 'Solid pieces'],
    ['snack', 'Snacks / chips / namkeen'], ['tablet', 'Tablets / capsules'], ['frozen', 'Frozen food'], ['other', 'Other…']];
  const NATURES = [['free_flowing', 'Free-flowing'], ['non_free_flowing', 'Non free-flowing'], ['sticky', 'Sticky / lumpy'], ['dusty', 'Dusty'], ['oily', 'Oily'],
    ['hygroscopic', 'Absorbs moisture'], ['abrasive', 'Abrasive'], ['hot_fill', 'Hot fill'], ['fragile', 'Fragile'], ['other', 'Other…']];
  const MATERIALS = [['laminate_roll', 'Laminated film roll'], ['premade_pouch', 'Pre-made pouches'], ['plain_film', 'Plain PE / PP film'], ['metallised', 'Metallised film'],
    ['alu_foil', 'Aluminium foil'], ['paper', 'Paper'], ['compostable', 'Biodegradable / compostable'], ['woven_bag', 'HDPE / woven bag'], ['jar_bottle', 'Jar / bottle'],
    ['lid_film', 'Cup / tray lidding film'], ['carton_box', 'Carton / box'], ['shrink_film', 'Shrink film (POF / PVC)'], ['stretch_film', 'Stretch film'], ['other', 'Other…']];
  const STYLES = [['pouch', 'Pillow / centre-seal pouch'], ['side_seal', '3 / 4 side seal'], ['standup', 'Stand-up / zipper'], ['sachet', 'Sachet / stick pack'], ['gusset', 'Gusset / quad seal'],
    ['flow_wrap', 'Flow wrap (horizontal)'], ['vacuum', 'Vacuum pack'], ['blister', 'Blister pack'], ['bottle', 'Bottle / jar'], ['cup_tray', 'Cup / tray'], ['carton', 'Carton / box'], ['bag', 'Bag / sack'], ['other', 'Other…']];
  // Extras in two groups: what is fitted on the machine, and machines added to the line (suggested from the price list).
  const EXTRAS_ON = [['nitrogen', 'Nitrogen flushing'], ['euro_hole', 'Euro / hang hole'], ['tear_notch', 'Tear notch'], ['zipper', 'Zipper'], ['photo_mark', 'Printed film (photo mark)'], ['reject', 'Auto reject']];
  const EXTRAS_LINE = [['coder', 'Batch / date coding'], ['feeder', 'Feeding elevator / screw feeder'], ['conveyor', 'Conveyor'], ['checkweigher', 'Check weigher'], ['metal_detector', 'Metal detector'],
    ['labelling', 'Labelling'], ['carton_sealing', 'Carton sealing'], ['shrink', 'Shrink wrapping'], ['strapping', 'Strapping'], ['dust', 'Dust collector'], ['other', 'Other…']];
  const EXTRAS = [...EXTRAS_ON, ...EXTRAS_LINE];
  const OTHER = { product_type: 'product_type_other', nature: 'nature_other', pack_material: 'pack_material_other', pack_style: 'pack_style_other', extras: 'extras_other' };
  const OUT_UNITS = [['kg_day', 'kg per day'], ['kg_hour', 'kg per hour'], ['ppm', 'packs per minute'], ['packs_day', 'packs per day']];
  const AUTOMATION = [['automatic', 'Automatic'], ['semi_auto', 'Semi-automatic'], ['fully_auto', 'Fully automatic']];
  const BUILDS = [['ss304', 'SS 304 contact parts'], ['ss316', 'SS 316 contact parts'], ['ms_painted', 'MS painted body']];
  const MAKES = [['indian', 'Indian make'], ['imported', 'Imported (China)'], ['any', 'Any make']];
  const POWER = [['single_phase', 'Single-phase'], ['three_phase', 'Three-phase']];
  const AIR = [['yes', 'Compressed air available'], ['no', 'No compressed air']];
  const QUICK_SIZES = [[50, 'g'], [100, 'g'], [250, 'g'], [500, 'g'], [1, 'kg'], [5, 'kg'], [10, 'kg'], [25, 'kg']];
  const L = Object.fromEntries([...TYPES, ...NATURES, ...MATERIALS, ...STYLES, ...EXTRAS, ...AUTOMATION, ...BUILDS, ...MAKES, ...POWER, ['ppm', 'packs/min'], ['kg_hour', 'kg/hour'], ['kg_day', 'kg/day'], ['packs_day', 'packs/day']]);
  const blank = () => ({ product_name: '', product_type: '', nature: [], pack_sizes: [], size_in: '', pack_unit: 'kg', output_value: '', output_unit: 'kg_day', shift_hours: '8', output_future: '',
    accuracy: '', pack_material: '', pack_style: '', pouch_size: '', automation: '', build: '', make: '', model_asked: '', power: '', air: '', budget: '', extras: [], notes: '',
    product_type_other: '', nature_other: '', pack_material_other: '', pack_style_other: '', extras_other: '' });
  const S = {}; // per key: { req, open, more, result, busy, msg, loadedFor }
  const state = (key) => (S[key] = S[key] || { req: blank(), open: false, more: false, result: null, busy: false, msg: '', loadedFor: '', saved: false });
  const toG = (x) => { const v = Number(x.size); if (!(v > 0)) return null; return ['kg', 'l'].includes(x.unit) ? v * 1000 : v; };
  const sizeText = (x) => `${+Number(x.size).toFixed(2)} ${x.unit === 'l' ? 'L' : x.unit}`;
  const sorted = (r) => (r.pack_sizes || []).slice().sort((a, b) => toG(a) - toG(b));
  const filled = (r) => !!(r.product_type || (r.pack_sizes || []).length || Number(r.output_value) > 0 || String(r.model_asked || '').trim());
  // Packs per minute for the smallest pack (same rule as services/machine-match.js neededPpm).
  function ppm(r, value) {
    const v = Number(value != null ? value : r.output_value); if (!(v > 0)) return null;
    const hours = Number(r.shift_hours) > 0 ? Math.min(24, Number(r.shift_hours)) : 8; const small = sorted(r)[0];
    if (r.output_unit === 'ppm') return v;
    if (r.output_unit === 'packs_day') return Math.round(v / (hours * 60) * 10) / 10;
    if (!small) return null;
    return Math.round((r.output_unit === 'kg_hour' ? v * 1000 / toG(small) / 60 : v * 1000 / toG(small) / (hours * 60)) * 10) / 10;
  }

  function summary(key) {
    const r = state(key).req; if (!filled(r)) return '';
    const sizes = sorted(r);
    const lab = (field, k) => (k === 'other' ? (r[OTHER[field]] || '') : L[k]);
    return [r.product_name ? `${r.product_name}${r.product_type ? ` (${lab('product_type', r.product_type) || 'other product'})` : ''}` : (r.product_type ? lab('product_type', r.product_type) || 'Other product' : ''),
      ...(r.nature || []).map((k) => lab('nature', k)),
      sizes.length ? `Packs: ${sizes.map(sizeText).join(', ')}` : '',
      Number(r.output_value) > 0 ? `Output ${r.output_value} ${L[r.output_unit]}${['kg_day', 'packs_day'].includes(r.output_unit) ? ` (${r.shift_hours || 8} h)` : ''}${Number(r.output_future) > 0 ? `, later ${r.output_future} ${L[r.output_unit]}` : ''}` : '',
      r.accuracy ? `±${r.accuracy}% accuracy` : '', r.pack_material ? lab('pack_material', r.pack_material) : '', r.pack_style ? lab('pack_style', r.pack_style) : '', r.pouch_size ? `Pouch ${r.pouch_size} mm` : '',
      ...['automation', 'build', 'make', 'power'].map((k) => (r[k] ? L[r[k]] : '')), r.air ? (r.air === 'yes' ? 'Compressed air available' : 'No compressed air') : '',
      r.model_asked ? `Model asked: ${r.model_asked}` : '', ...(r.extras || []).map((k) => lab('extras', k)), Number(r.budget) > 0 ? `Budget ${inr(r.budget)}` : '', r.notes].filter(Boolean).join(' · ').slice(0, 500);
  }
  function lineDefaults(key) {
    const r = state(key).req; const sizes = sorted(r); const p = ppm(r);
    return { cap: sizes.length ? sizes.map(sizeText).join(', ') : '', speed: p ? Math.max(1, Math.ceil(p)) : '' };
  }
  // What the server keeps (the old single pack_size / speed_ppm too, so older screens and the PDF still read it).
  function payload(r) {
    const sizes = sorted(r);
    return { ...r, pack_sizes: sizes.map((x) => ({ size: Number(x.size), unit: x.unit })), pack_size: sizes[0] ? Number(sizes[0].size) : '', pack_unit: sizes[0] ? sizes[0].unit : r.pack_unit,
      speed_ppm: ppm(r) || '' };
  }

  async function load(key, leadId) {
    const s = state(key);
    if (!leadId || s.loadedFor === leadId) return;
    s.loadedFor = leadId;
    try {
      const d = await api(`/requirements/lead/${encodeURIComponent(leadId)}`);
      const q = d && d.requirement;
      s.saved = !!(q && filled(q));
      if (q && !filled(s.req)) {
        const sizes = Array.isArray(q.pack_sizes) && q.pack_sizes.length ? q.pack_sizes : (q.pack_size ? [{ size: q.pack_size, unit: q.pack_unit || 'g' }] : []);
        s.req = { ...blank(), ...q, pack_sizes: sizes, size_in: '', pack_unit: (sizes[0] && sizes[0].unit) || 'kg',
          output_value: q.output_value || (q.speed_ppm ? q.speed_ppm : ''), output_unit: q.output_unit || (q.speed_ppm ? 'ppm' : 'kg_day'), shift_hours: q.shift_hours || '8',
          output_future: q.output_future || '', accuracy: q.accuracy || '', budget: q.budget || '', nature: q.nature || [], extras: q.extras || [] };
        s.msg = 'Saved requirement for this customer.'; s.step = STEP_KEYS.length - 1; // opens on the review: check, edit or find machines
      }
    } catch (_) { /* no rights to read it, or nothing saved */ }
  }
  async function save(key, leadId) {
    const s = state(key); if (!leadId || !filled(s.req)) return null;
    const result = await api(`/requirements/lead/${encodeURIComponent(leadId)}`, { method: 'PUT', body: payload(s.req) });
    s.saved = true; return result;
  }
  // Quotation preparation needs enough detail to identify a real machine fit. Keep this
  // separate from `filled()`, which only means there is enough data to run a search.
  function quoteReadiness(key, el) {
    const s = state(key);
    if (el) read(el, s);
    const r = s.req;
    const sizes = sorted(r);
    const missing = [];
    if (!(String(r.product_name || '').trim() || (r.product_type && (r.product_type !== 'other' || String(r.product_type_other || '').trim())))) missing.push('what product the customer will pack');
    if (!sizes.length) missing.push('at least one pack size');
    if (!(Number(r.output_value) > 0 || Number(r.speed_ppm) > 0)) missing.push('required output or speed');
    if (!(r.pack_style || r.pack_material)) missing.push('packing style or material');
    return { complete: missing.length === 0, missing, summary: summary(key), saved: !!s.saved };
  }
  async function find(key) {
    const s = state(key); if (!filled(s.req)) return null;
    try { s.result = await api('/requirements/suggest', { method: 'POST', body: payload(s.req) }); s.msg = ''; } catch (e) { s.msg = e.message || 'Could not find machines.'; }
    return s.result;
  }

  function read(el, s) {
    const v = (sel) => { const x = el.querySelector(sel); return x ? x.value : null; };
    const set = (k, sel, trim) => { const x = v(sel); if (x != null) s.req[k] = trim ? x.trim() : x; };
    set('product_name', '[data-r="name"]', true); set('size_in', '[data-r="size"]'); set('output_value', '[data-r="out"]'); set('output_unit', '[data-r="outunit"]');
    set('shift_hours', '[data-r="hours"]'); set('output_future', '[data-r="future"]'); set('model_asked', '[data-r="model"]', true); set('notes', '[data-r="notes"]', true);
    set('accuracy', '[data-r="acc"]'); set('pouch_size', '[data-r="pouch"]', true); set('budget', '[data-r="budget"]');
    ['sample_details', 'application_scope', 'sealing', 'electrical_detail', 'air_detail', 'plant_layout', 'utility_notes', 'timeline'].forEach((k) => set(k, `[data-r="${k}"]`, true));
    Object.values(OTHER).forEach((f) => set(f, `[data-r-other="${f}"]`, true));
  }
  function addSize(s, size, unit) {
    const n = Number(size); if (!(n > 0)) return false;
    const x = { size: n, unit }; if (s.req.pack_sizes.some((y) => toG(y) === toG(x))) return false;
    s.req.pack_sizes = [...s.req.pack_sizes, x].slice(0, 8); return true;
  }

  // Layout. 18 Nov 2026: tap chips, unit switch. 1 Dec 2026 (owner: "filling all these feels hectic, eyes must not feel
  // drained; a new system is fine"): ONE QUESTION AT A TIME - a short step with a big question, only the common choices
  // (the rest behind "More…"), pack styles narrowed to the chosen material, Back / Next / Skip, a progress bar, and a
  // review with "Edit" on each answer before "Find machines". "Show all questions on one page" keeps the old layout.
  const MAT_TOP = ['laminate_roll', 'premade_pouch', 'plain_film', 'woven_bag', 'jar_bottle', 'carton_box'];
  const STYLE_FOR = { laminate_roll: ['pouch', 'side_seal', 'sachet', 'gusset', 'standup'], metallised: ['pouch', 'side_seal', 'sachet', 'gusset', 'standup'],
    compostable: ['pouch', 'side_seal', 'sachet', 'standup'], plain_film: ['pouch', 'side_seal', 'sachet', 'flow_wrap'], alu_foil: ['sachet', 'side_seal', 'blister', 'pouch'],
    paper: ['pouch', 'sachet', 'side_seal'], premade_pouch: ['standup', 'side_seal', 'gusset'], woven_bag: ['bag'], jar_bottle: ['bottle'], lid_film: ['cup_tray'],
    carton_box: ['carton'], shrink_film: ['flow_wrap'], stretch_film: [] };
  const EXTRA_TOP = ['nitrogen', 'coder', 'conveyor', 'checkweigher', 'metal_detector', 'labelling'];
  // 1 Dec 2026 (owner: "take all the TIDS details during the call log and save them in the TIDS"): a "Site & documents"
  // step with the rest of the Technical Input Data Sheet; everything is saved into the TIDS fields too.
  const STEP_KEYS = ['product', 'sizes', 'output', 'packing', 'specs', 'extras', 'more', 'site', 'review'];
  const STEP_LABEL = { product: 'Product', sizes: 'Pack sizes', output: 'Output', packing: 'Packing', specs: 'Machine & budget', extras: 'Extras', more: 'Anything else', site: 'Site & documents', review: 'Review' };
  const STEP_Q = { product: 'What will the customer pack?', sizes: 'Which pack sizes?', output: 'How much do they need to pack?', packing: 'What will it be packed in?',
    specs: 'What machine setup and budget does the customer prefer?', extras: 'Anything extra on the machine or the line?', more: 'Anything else to note?', site: 'Their site, utilities and documents (TIDS)', review: 'Check the answers' };
  const OPTIONAL = new Set(['specs', 'extras', 'more', 'site']);
  const NITRO = [['yes', 'Yes'], ['no', 'No'], ['not_sure', 'Not sure yet']];
  let viewPref = 'steps'; try { viewPref = localStorage.getItem('tp.rqView') || 'steps'; } catch (_) { /* default */ }
  function draw(el, key, opts) {
    const s = state(key); const r = s.req;
    if (s.step == null) s.step = filled(r) ? STEP_KEYS.length - 1 : 0;
    // 11 Dec 2026 (SE redesign §8): a caller may ask for the grouped one-page form by default (the Sales Engineer's
    // Requirements tab); a view the person chose themselves (Show all / one at a time) still wins.
    let chosen = null; try { chosen = localStorage.getItem('tp.rqView'); } catch (_) { /* default */ }
    const steps = (chosen || (opts && opts.defaultView) || viewPref) !== 'all';
    const chip = (attr, k, l, on, multi) => `<button type="button" ${multi ? `aria-pressed="${on}"` : `role="radio" aria-checked="${on}"`} class="rq-chip${on ? ' on' : ''}" ${attr}="${k}">${multi && on ? '<span class="rq-tick" aria-hidden="true">✓</span>' : ''}${esc(l)}</button>`;
    const otherBox = (field, on, ph) => (on ? `<input class="rq-input rq-other" data-r-other="${OTHER[field]}" maxlength="${field === 'extras' ? 120 : 80}" placeholder="${esc(ph)}" value="${esc(r[OTHER[field]] || '')}" aria-label="${esc(ph)}">` : '');
    const one = (attr, list, cur, label, field, ph) => `<div class="rq-chips" role="radiogroup" aria-label="${esc(label)}">${list.map(([k, l]) => chip(attr, k, l, cur === k)).join('')}</div>${field ? otherBox(field, cur === 'other', ph) : ''}`;
    const moreBtn = (flag, n, label) => `<button type="button" class="rq-chip rq-morechip" data-r-show="${flag}">${s[flag] ? 'Fewer' : `${label || 'More'}${n ? ` (${n})` : ''}…`}</button>`;
    const res = s.result;
    const row = (m) => `<li class="rq-m ${m.fit}"><div class="rq-m-main"><b>${esc(m.item.product_name)}</b><small>${esc(m.item.category || '')} · ${esc(m.item.product_code)}</small>
        ${m.reasons.length ? `<span class="rq-ok">✓ ${m.reasons.map(esc).join(' · ')}</span>` : ''}${m.warnings.length ? `<span class="rq-warn">! ${m.warnings.map(esc).join(' · ')}</span>` : ''}</div>
        <div class="rq-m-side">${m.fit === 'extra' ? '' : `<span class="rq-fit">${m.fit === 'good' ? 'Good fit' : 'Check'}</span>`}<b>${inr(m.item.base_selling_price)}</b>${opts && opts.noSuggest ? '' : `<button type="button" class="rq-add" data-r-add="${esc(m.item.product_code)}">+ Add</button>`}</div></li>`;
    const sum = summary(key);
    const sizes = sorted(r); const need = ppm(r); const later = Number(r.output_future) > 0 ? ppm(r, r.output_future) : null;
    const perDay = ['kg_day', 'packs_day'].includes(r.output_unit);
    const outHint = need ? `≈ ${need} packs/min${sizes[0] && r.output_unit !== 'ppm' && r.output_unit !== 'packs_day' ? ` for the ${sizeText(sizes[0])} pack` : ''}${later ? ` · later ≈ ${later} packs/min` : ''}`
      : (r.output_unit !== 'ppm' && r.output_unit !== 'packs_day' && Number(r.output_value) > 0 ? 'Add a pack size to work out packs per minute' : 'e.g. 500 kg per day in an 8-hour shift');
    const moreCount = [r.nature.length, r.accuracy, r.pouch_size, r.air].filter((x) => x && x !== 0).length;
    // ---- the sections (one per step; all together in the one-page layout)
    const lab = (field, k, list) => (k === 'other' ? (r[OTHER[field]] || 'Other') : (list.find(([x]) => x === k) || [])[1] || k);
    const mats = s.allMat || (r.pack_material && !MAT_TOP.includes(r.pack_material)) ? MATERIALS : MATERIALS.filter(([k]) => MAT_TOP.includes(k));
    const fits = STYLE_FOR[r.pack_material];
    const styles = s.allStyle || !fits || !steps ? STYLES : STYLES.filter(([k]) => fits.includes(k) || k === r.pack_style || k === 'other');
    const extrasShown = s.allExtra || !steps;
    const SEC = {
      product: `<label class="rq-f"><span class="rq-l">What will be packed</span><input class="rq-input" data-r="name" maxlength="80" placeholder="e.g. chilli powder, sugar, coconut oil" value="${esc(r.product_name)}"></label>
        <div class="rq-f"><span class="rq-l">Product type</span>${one('data-r-type', TYPES, r.product_type, 'Product type', 'product_type', 'Describe the product, e.g. coffee beans, detergent cakes')}</div>`,
      sizes: `<div class="rq-f">${steps ? '' : '<span class="rq-l">Pack sizes <small>add every size the customer packs</small></span>'}
          <div class="rq-chips rq-quick">${QUICK_SIZES.map(([n, u]) => { const on = sizes.some((x) => toG(x) === toG({ size: n, unit: u })); return `<button type="button" class="rq-chip${steps ? '' : ' rq-mini'}${on ? ' on' : ''}" aria-pressed="${on}" data-r-qsize="${n}|${u}">${on ? '✓ ' : ''}${n} ${u}</button>`; }).join('')}</div>
          <div class="rq-size"><input class="rq-input" data-r="size" type="number" min="0" step="any" inputmode="decimal" placeholder="Another size, e.g. 0.5" aria-label="Pack size" value="${esc(r.size_in)}">
            <div class="rq-seg" role="radiogroup" aria-label="Unit">${[['g', 'g'], ['kg', 'kg'], ['ml', 'ml'], ['l', 'L']].map(([u, l]) => `<button type="button" role="radio" aria-checked="${r.pack_unit === u}" class="${r.pack_unit === u ? 'on' : ''}" data-r-unit="${u}">${l}</button>`).join('')}</div>
            <button type="button" class="rq-addsize" data-r-addsize>+ Add</button></div>
          ${sizes.length ? `<div class="rq-chips rq-sizes"><span class="rq-l">Chosen:</span>${sizes.map((x) => `<span class="rq-size-chip">${esc(sizeText(x))}<button type="button" data-r-delsize="${toG(x)}" aria-label="Remove ${esc(sizeText(x))}">×</button></span>`).join('')}</div>` : ''}</div>`,
      output: `<div class="rq-f">${steps ? '' : '<span class="rq-l">Output needed</span>'}
          <div class="rq-out"><input class="rq-input" data-r="out" type="number" min="0" step="any" inputmode="decimal" placeholder="e.g. 500" aria-label="Output" value="${esc(r.output_value)}">
            <select class="rq-input" data-r="outunit" aria-label="Output unit">${OUT_UNITS.map(([k, l]) => `<option value="${k}" ${r.output_unit === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
            ${perDay ? `<label class="rq-hours"><input class="rq-input" data-r="hours" type="number" min="1" max="24" step="0.5" value="${esc(r.shift_hours || 8)}" aria-label="Working hours per day"> hours a day</label>` : ''}</div>
          <small class="rq-hint" data-r-hint>${esc(outHint)}</small>
          <label class="rq-later">Later / future output <small>optional</small><input class="rq-input" data-r="future" type="number" min="0" step="any" placeholder="e.g. 1000" value="${esc(r.output_future)}"><span>${esc(L[r.output_unit] || '')}</span></label></div>`,
      packing: `<div class="rq-f"><span class="rq-l">Packing material</span><div class="rq-chips" role="radiogroup" aria-label="Packing material">${mats.map(([k, l]) => chip('data-r-mat', k, l, r.pack_material === k)).join('')}${steps ? moreBtn('allMat', MATERIALS.length - MAT_TOP.length) : ''}</div>
          ${otherBox('pack_material', r.pack_material === 'other', 'Which material? e.g. BOPP 40 micron, jute bag')}</div>
        ${steps && r.pack_material && fits && !fits.length ? '' : `<div class="rq-f"><span class="rq-l">Pack style${steps && fits && !s.allStyle ? ` <small>for ${esc(lab('pack_material', r.pack_material, MATERIALS).toLowerCase())}</small>` : ''}</span><div class="rq-chips" role="radiogroup" aria-label="Pack style">${styles.map(([k, l]) => chip('data-r-style', k, l, r.pack_style === k)).join('')}${steps && fits ? moreBtn('allStyle', 0, 'All styles') : ''}</div>
          ${otherBox('pack_style', r.pack_style === 'other', 'Which style? e.g. spout pouch, pyramid tea bag')}</div>`}`,
      specs: `<div class="rq-f"><span class="rq-l">Machine operation</span><p class="rq-hint">Choose what the customer asked for. Leave blank if they have no preference.</p>${one('data-r-auto', AUTOMATION, r.automation, 'Machine operation')}</div>
        <div class="rq-f"><span class="rq-l">Power available at the customer’s site</span>${one('data-r-power', POWER, r.power, 'Power')}</div>
        <div class="rq-two">
          <div class="rq-f"><span class="rq-l">Machine build</span>${one('data-r-build', BUILDS, r.build, 'Machine build')}</div>
          <div class="rq-f"><span class="rq-l">Preferred make</span>${one('data-r-make', MAKES, r.make, 'Preferred make')}</div>
        </div>
        <label class="rq-f"><span class="rq-l">Customer’s budget (₹) <small>optional; enter only what the customer shared</small></span><input class="rq-input" data-r="budget" type="number" min="0" step="1000" inputmode="numeric" placeholder="e.g. 450000" value="${esc(r.budget)}"></label>`,
      extras: `<div class="rq-f">${extrasShown ? '<span class="rq-l">On the machine <small>tap all that apply</small></span>' : ''}<div class="rq-chips">${(extrasShown ? EXTRAS_ON : EXTRAS.filter(([k]) => EXTRA_TOP.includes(k))).map(([k, l]) => chip('data-r-extra', k, l, r.extras.includes(k), true)).join('')}${!extrasShown ? moreBtn('allExtra', EXTRAS.length - EXTRA_TOP.length) : ''}</div></div>
        ${extrasShown ? `<div class="rq-f"><span class="rq-l">Extra machines on the line <small>suggested from the price list</small></span><div class="rq-chips">${EXTRAS_LINE.map(([k, l]) => chip('data-r-extra', k, l, r.extras.includes(k), true)).join('')}${steps ? moreBtn('allExtra') : ''}</div>
          ${otherBox('extras', r.extras.includes('other'), 'What else? e.g. capping machine, induction sealer, rotary table')}</div>` : ''}`,
      site: (() => { const t = (k, label, ph, rows) => (rows ? `<label class="rq-f"><span class="rq-l">${label}</span><textarea class="rq-input" data-r="${k}" rows="${rows}" maxlength="500" placeholder="${esc(ph)}">${esc(r[k] || '')}</textarea></label>`
          : `<label class="rq-f"><span class="rq-l">${label}</span><input class="rq-input" data-r="${k}" maxlength="200" placeholder="${esc(ph)}" value="${esc(r[k] || '')}"></label>`);
        return `<p class="rq-hint" style="margin:0 0 8px;">Everything here goes into the customer's Technical Input Data Sheet (TIDS). Fill what the customer tells you; skip the rest.</p>
        ${t('sample_details', 'Product sample details', 'e.g. bulk density 0.65 g/cc, free-flowing granules', 2)}
        ${t('application_scope', 'Application study & scope', 'e.g. trial with their sample, sealing temperature tests', 2)}
        <div class="rq-two">${t('sealing', 'Sealing & cutting', 'e.g. rotary heat sealer, zig-zag cutter, tear notch')}${t('timeline', 'Target delivery', 'e.g. dispatch within 6 weeks')}</div>
        <div class="rq-two">${t('electrical_detail', 'Electrical supply', 'e.g. 415 V AC, 3-phase, 50 Hz, 4.5 kW')}${t('air_detail', 'Compressed air', 'e.g. 6 bar, 12 CFM, clean dry air')}</div>
        <div class="rq-f"><span class="rq-l">Nitrogen flushing</span>${one('data-r-nitro', NITRO, r.nitrogen || (r.extras.includes('nitrogen') ? 'yes' : ''), 'Nitrogen flushing')}</div>
        ${t('plant_layout', 'Plant layout notes', 'e.g. floor 6 × 4 m, conveyor infeed height 900 mm, ceiling 3.5 m', 2)}
        ${t('utility_notes', 'Other utilities', 'e.g. chilled water, exhaust, special earthing', 2)}
        <div class="rq-two rq-files">
          <label class="rq-f"><span class="rq-l">Plant layout file <small>PDF / DWG / DXF / image, 10 MB</small></span><input type="file" data-r-file="plant_layout" accept=".pdf,.dwg,.dxf,.png,.jpg,.jpeg,.webp"></label>
          <label class="rq-f"><span class="rq-l">Documents, sample photos or video <small>10 MB</small></span><input type="file" data-r-file="document" accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.webp,.mp4,.mov,.webm"></label>
        </div>
        <p class="rq-hint" data-r-files>${(s.files || []).length ? `Uploaded: ${s.files.map((f) => esc(f)).join(', ')}` : ''}</p>`; })(),
      more: `<label class="rq-f"><span class="rq-l">Model the customer named <small>optional</small></span><input class="rq-input" data-r="model" maxlength="60" placeholder="e.g. CBS V 910 NF" value="${esc(r.model_asked)}"></label>
        <label class="rq-f"><span class="rq-l">Anything else <small>optional</small></span><input class="rq-input" data-r="notes" maxlength="300" placeholder="e.g. printed film with photo mark, euro hole" value="${esc(r.notes)}"></label>
        <button type="button" class="rq-more" data-r-more aria-expanded="${s.more}">${s.more ? '▴' : '▾'} More details <small>${moreCount ? `${moreCount} filled` : 'product flow, fill accuracy, pouch size and compressed air'}</small></button>
        <div class="rq-moreb" ${s.more ? '' : 'hidden'}>
          <div class="rq-f"><span class="rq-l">How the product flows <small>tap all that apply</small></span><div class="rq-chips">${NATURES.map(([k, l]) => chip('data-r-nat', k, l, r.nature.includes(k), true)).join('')}</div>
            ${otherBox('nature', r.nature.includes('other'), 'Describe it, e.g. light and fluffy, forms bridges in the hopper')}</div>
          <div class="rq-two">
            <label class="rq-f"><span class="rq-l">Fill accuracy ±%</span><input class="rq-input" data-r="acc" type="number" min="0" max="50" step="0.1" placeholder="e.g. 1" value="${esc(r.accuracy)}"></label>
            <label class="rq-f"><span class="rq-l">Pouch size W × L (mm)</span><input class="rq-input" data-r="pouch" maxlength="40" placeholder="e.g. 150 × 220" value="${esc(r.pouch_size)}"></label>
          </div>
          <div class="rq-f"><span class="rq-l">Compressed air</span>${one('data-r-air', AIR, r.air, 'Compressed air')}</div>
        </div>`,
    };
    // Review: each answer in one line with "Edit".
    const ans = {
      product: [r.product_name, r.product_type ? lab('product_type', r.product_type, TYPES) : ''].filter(Boolean).join(' · '),
      sizes: sizes.map(sizeText).join(', '),
      output: Number(r.output_value) > 0 ? `${r.output_value} ${L[r.output_unit] || ''}${perDay ? ` (${r.shift_hours || 8} h)` : ''}${need ? ` ≈ ${need} packs/min` : ''}${Number(r.output_future) > 0 ? ` · later ${r.output_future}` : ''}` : '',
      packing: [r.pack_material ? lab('pack_material', r.pack_material, MATERIALS) : '', r.pack_style ? lab('pack_style', r.pack_style, STYLES) : ''].filter(Boolean).join(' · '),
      extras: r.extras.map((k) => lab('extras', k, EXTRAS)).join(', '),
      specs: [r.automation ? L[r.automation] : '', r.power ? L[r.power] : '', r.build ? L[r.build] : '', r.make ? L[r.make] : '', Number(r.budget) > 0 ? `Budget ${inr(r.budget)}` : ''].filter(Boolean).join(' · '),
      more: [r.model_asked ? `Model: ${r.model_asked}` : '', r.notes, moreCount ? `${moreCount} more detail${moreCount === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · '),
      site: [r.sample_details, r.application_scope, r.sealing, r.electrical_detail, r.air_detail, r.nitrogen ? `Nitrogen: ${(NITRO.find(([k]) => k === r.nitrogen) || [])[1] || r.nitrogen}` : '', r.plant_layout, r.utility_notes, r.timeline ? `Delivery: ${r.timeline}` : '', (s.files || []).length ? `${s.files.length} file(s)` : '']
        .filter(Boolean).join(' · ').slice(0, 220),
    };
    const review = `<dl class="rq-review">${STEP_KEYS.slice(0, -1).map((k, i) => `<div><dt>${esc(STEP_LABEL[k])}</dt><dd>${ans[k] ? esc(ans[k]) : `<span class="rq-skip">${OPTIONAL.has(k) ? 'none' : 'not answered'}</span>`}</dd><button type="button" class="rq-edit" data-r-go="${i}" aria-label="Edit ${esc(STEP_LABEL[k])}">Edit</button></div>`).join('')}</dl>`;
    const findBar = opts && opts.noSuggest ? '' : `<div class="rq-act"><button type="button" class="rq-find" data-r-find ${s.busy ? 'disabled' : ''}>${s.busy ? 'Finding machines…' : '🔍 Find machines'}</button>${s.msg ? `<span class="rq-msg" role="status">${esc(s.msg)}</span>` : ''}</div>`;
    const results = res ? `<div class="rq-res">
          ${(res.model_matches || []).length ? `<p class="rq-h">Model the customer named <small>${esc(r.model_asked)}</small></p><ul>${res.model_matches.map(row).join('')}</ul>` : (r.model_asked && res ? `<p class="rq-none">“${esc(r.model_asked)}” is not in the price list: note it for the technical team.</p>` : '')}
          ${res.machines.length ? `<p class="rq-h">Suggested machines <small>best first · prices from the price list${res.needed_ppm ? ` · needs ≈ ${res.needed_ppm} packs/min` : ''}</small></p><ul>${res.machines.map(row).join('')}</ul>`
          : ((res.model_matches || []).length ? '' : '<p class="rq-none">No machine in the price list fits this requirement. Note it for the technical team, or choose a machine yourself below.</p>')}
          ${res.extras.filter((e) => e.items.length).map((e) => `<p class="rq-h">${esc(e.label)}</p><ul>${e.items.map((i) => row({ item: i, fit: 'extra', reasons: [], warnings: [] })).join('')}</ul>`).join('')}
          ${(() => { const fitted = [...res.extras.filter((e) => !e.items.length).map((e) => e.label), ...(r.extras.includes('other') && r.extras_other ? [r.extras_other] : [])];
            return fitted.length ? `<p class="rq-h">Fitted on the machine / for the technical team</p><p class="rq-none">${esc(fitted.join(' · '))}: printed on the quotation so the technical team includes them.</p>` : ''; })()}</div>` : '';
    const cur = STEP_KEYS[Math.min(s.step, STEP_KEYS.length - 1)]; const last = cur === 'review';
    const body = steps
      ? `<div class="rq-steps" role="list">${STEP_KEYS.map((k, i) => `<button type="button" role="listitem" class="rq-dot${i === s.step ? ' cur' : i < s.step || (k !== 'review' && ans[k]) ? ' done' : ''}" data-r-go="${i}" title="${esc(STEP_LABEL[k])}" aria-label="Step ${i + 1}: ${esc(STEP_LABEL[k])}${i === s.step ? ' (current)' : ''}"></button>`).join('')}</div>
        <p class="rq-stepno">Step ${s.step + 1} of ${STEP_KEYS.length} · ${esc(STEP_LABEL[cur])}${OPTIONAL.has(cur) ? ' · optional' : ''}</p>
        <h4 class="rq-q">${esc(STEP_Q[cur])}</h4>
        <div class="rq-stepbody">${last ? review + findBar + results : SEC[cur]}</div>
        ${last ? '' : `<div class="rq-nav">${s.step > 0 ? '<button type="button" class="rq-back" data-r-nav="back">← Back</button>' : '<span></span>'}
          <span class="rq-nav-r">${OPTIONAL.has(cur) ? '<button type="button" class="rq-skipbtn" data-r-nav="next">Skip</button>' : ''}<button type="button" class="rq-next" data-r-nav="next">${s.step === STEP_KEYS.length - 2 ? 'Review answers →' : 'Next →'}</button></span></div>`}`
      : `<p class="rq-sec">Product</p>${SEC.product}<p class="rq-sec">Pack sizes and output</p>${SEC.sizes}${SEC.output}<p class="rq-sec">Packing</p>${SEC.packing}<p class="rq-sec">Machine &amp; budget</p>${SEC.specs}${SEC.extras}${SEC.more}${findBar}${results}`;
    el.innerHTML = `<div class="rq${s.open ? ' open' : ''}${steps ? ' rq-wiz' : ''}">
      <button type="button" class="rq-toggle" aria-expanded="${s.open}"><span class="rq-ic" aria-hidden="true">🎯</span>
        <span class="rq-tt"><b>${opts && opts.title ? esc(opts.title) : 'Customer requirement'}</b><small>${esc(sum || (opts && opts.noSuggest ? 'What the customer will pack, pack sizes and output' : 'Pack sizes and output → the CRM suggests the right machine'))}</small></span>
        <span class="rq-opt${sum ? ' done' : ''}">${sum ? 'Filled' : (opts && opts.required ? 'Required' : 'Optional')}</span><span class="rq-car" aria-hidden="true">${s.open ? '▴' : '▾'}</span></button>
      <div class="rq-body" ${s.open ? '' : 'hidden'}>${body}
        <button type="button" class="rq-viewswitch" data-r-view>${steps ? 'Show all questions on one page' : 'Show one question at a time'}</button>
      </div></div>`;
    el.querySelector('.rq-toggle').onclick = () => { read(el, s); s.open = !s.open; draw(el, key, opts); };
    if (!s.open) return;
    const redraw = () => draw(el, key, opts);
    const focusFirst = () => { const f = el.querySelector('.rq-stepbody input:not([type=hidden]), .rq-stepbody .rq-chip'); if (f) f.focus({ preventScroll: true }); };
    const pick = (sel, fn) => el.querySelectorAll(sel).forEach((b) => { b.onclick = () => { read(el, s); fn(b); redraw(); }; });
    const radio = (attr, field) => pick(`[${attr}]`, (b) => { const k = b.getAttribute(attr); s.req[field] = s.req[field] === k ? '' : k; });
    const multi = (attr, field) => pick(`[${attr}]`, (b) => { const k = b.getAttribute(attr); s.req[field] = s.req[field].includes(k) ? s.req[field].filter((x) => x !== k) : [...s.req[field], k]; });
    radio('data-r-type', 'product_type'); radio('data-r-style', 'pack_style'); radio('data-r-auto', 'automation');
    radio('data-r-build', 'build'); radio('data-r-make', 'make'); radio('data-r-power', 'power'); radio('data-r-air', 'air');
    // A material narrows the styles; when only one fits it is chosen for the salesman.
    pick('[data-r-mat]', (b) => { const k = b.getAttribute('data-r-mat'); s.req.pack_material = s.req.pack_material === k ? '' : k; s.allStyle = false;
      const f = STYLE_FOR[s.req.pack_material]; if (f && f.length === 1) s.req.pack_style = f[0]; else if (f && s.req.pack_style && !f.includes(s.req.pack_style) && s.req.pack_style !== 'other') s.req.pack_style = ''; });
    multi('data-r-extra', 'extras'); multi('data-r-nat', 'nature');
    pick('[data-r-show]', (b) => { s[b.dataset.rShow] = !s[b.dataset.rShow]; });
    pick('[data-r-unit]', (b) => { s.req.pack_unit = b.dataset.rUnit; });
    pick('[data-r-addsize]', () => { if (addSize(s, s.req.size_in, s.req.pack_unit)) s.req.size_in = ''; else s.msg = Number(s.req.size_in) > 0 ? 'That size is already on the list.' : 'Type the pack size first.'; });
    pick('[data-r-qsize]', (b) => { const [n, u] = b.dataset.rQsize.split('|'); const g = toG({ size: Number(n), unit: u }); if (s.req.pack_sizes.some((x) => toG(x) === g)) s.req.pack_sizes = s.req.pack_sizes.filter((x) => toG(x) !== g); else addSize(s, n, u); });
    pick('[data-r-delsize]', (b) => { const g = Number(b.dataset.rDelsize); s.req.pack_sizes = s.req.pack_sizes.filter((x) => toG(x) !== g); });
    pick('[data-r-more]', () => { s.more = !s.more; });
    // Steps: Back / Next / Skip, the progress dots and "Edit" in the review jump between steps.
    el.querySelectorAll('[data-r-nitro]').forEach((b) => { b.onclick = () => { read(el, s); s.req.nitrogen = s.req.nitrogen === b.dataset.rNitro ? '' : b.dataset.rNitro;
      if (s.req.nitrogen === 'yes' && !s.req.extras.includes('nitrogen')) s.req.extras.push('nitrogen'); if (s.req.nitrogen === 'no') s.req.extras = s.req.extras.filter((x) => x !== 'nitrogen'); redraw(); }; });
    el.querySelectorAll('[data-r-file]').forEach((inp) => { inp.onchange = async () => {
      const f = inp.files && inp.files[0]; const leadId = s.loadedFor; const note = el.querySelector('[data-r-files]');
      if (!f) return; if (!leadId) { if (note) note.textContent = 'Open this from a customer to upload files.'; return; }
      if (f.size > 10 * 1024 * 1024) { if (note) note.textContent = 'The file is over 10 MB.'; inp.value = ''; return; }
      if (note) note.textContent = `Uploading ${f.name}…`;
      const form = new FormData(); form.append('file', f); form.append('field_name', inp.dataset.rFile);
      try {
        const res = await fetch(`/api/leads/${encodeURIComponent(leadId)}/technical-data/files`, { method: 'POST', credentials: 'include', body: form });
        const out = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(out.error || 'Upload failed');
        s.files = [...(s.files || []), f.name]; inp.value = '';
        if (note) note.textContent = `Uploaded to the TIDS: ${s.files.join(', ')}`;
      } catch (e) { if (note) note.textContent = e.message || 'Upload failed'; }
    }; });
    el.querySelectorAll('[data-r-nav]').forEach((b) => { b.onclick = () => { read(el, s); s.msg = ''; s.step = Math.max(0, Math.min(STEP_KEYS.length - 1, s.step + (b.dataset.rNav === 'back' ? -1 : 1))); redraw(); focusFirst(); }; });
    el.querySelectorAll('[data-r-go]').forEach((b) => { b.onclick = () => { read(el, s); s.msg = ''; s.step = Number(b.dataset.rGo); redraw(); focusFirst(); }; });
    const vs = el.querySelector('[data-r-view]'); if (vs) vs.onclick = () => { read(el, s); viewPref = steps ? 'all' : 'steps'; try { localStorage.setItem('tp.rqView', viewPref); } catch (_) { /* per tab */ } redraw(); };
    el.querySelectorAll('[data-r-type="other"], [data-r-mat="other"], [data-r-style="other"], [data-r-extra="other"], [data-r-nat="other"]').forEach((b) => {
      const prev = b.onclick; b.onclick = () => { prev(); const box = el.querySelector(`[data-r-other="${OTHER[{ 'data-r-type': 'product_type', 'data-r-mat': 'pack_material', 'data-r-style': 'pack_style', 'data-r-extra': 'extras', 'data-r-nat': 'nature' }[[...b.attributes].find((a) => a.name.startsWith('data-r-')).name]]}"]`); if (box) box.focus(); };
    });
    const sizeIn = el.querySelector('[data-r="size"]'); if (sizeIn) sizeIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); read(el, s); if (addSize(s, s.req.size_in, s.req.pack_unit)) s.req.size_in = ''; redraw(); const n = el.querySelector('[data-r="size"]'); if (n) n.focus(); } });
    // Enter in any other box goes to the next step.
    if (steps && !last) el.querySelectorAll('.rq-stepbody input:not([data-r="size"])').forEach((x) => x.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); const n = el.querySelector('[data-r-nav="next"].rq-next'); if (n) n.click(); } }));
    el.querySelectorAll('input, select').forEach((x) => { x.addEventListener('change', () => read(el, s)); });
    const hint = () => { read(el, s); const h = el.querySelector('[data-r-hint]'); if (!h) return; const n = ppm(s.req); const lt = Number(s.req.output_future) > 0 ? ppm(s.req, s.req.output_future) : null; const sm = sorted(s.req)[0];
      h.textContent = n ? `≈ ${n} packs/min${sm && !['ppm', 'packs_day'].includes(s.req.output_unit) ? ` for the ${sizeText(sm)} pack` : ''}${lt ? ` · later ≈ ${lt} packs/min` : ''}` : 'e.g. 500 kg per day in an 8-hour shift'; };
    ['out', 'hours', 'future'].forEach((k) => { const x = el.querySelector(`[data-r="${k}"]`); if (x) x.addEventListener('input', hint); });
    const unitSel = el.querySelector('[data-r="outunit"]'); if (unitSel) unitSel.addEventListener('change', () => { read(el, s); redraw(); });
    const findBtn = el.querySelector('[data-r-find]');
    if (findBtn) findBtn.onclick = async () => {
      read(el, s);
      if (!filled(s.req)) { s.msg = 'Choose the product type, add a pack size, the output or the model.'; redraw(); return; }
      s.busy = true; s.msg = ''; redraw();
      await find(key);
      s.busy = false; redraw();
      const box = el.querySelector('.rq-res'); if (box && box.scrollIntoView) box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    };
    el.querySelectorAll('[data-r-add]').forEach((b) => { b.onclick = () => { read(el, s); if (opts && typeof opts.onAdd === 'function') opts.onAdd(b.dataset.rAdd); }; });
  }

  function mount(el, opts = {}) {
    if (!el) return;
    const key = opts.key || 'default';
    if (opts.open) state(key).open = true; // opened straight away for "Shared requirement" / "Wants a quotation"
    draw(el, key, opts);
    if (opts.leadId && state(key).loadedFor !== opts.leadId) load(key, opts.leadId).then(() => { if (el.isConnected) draw(el, key, opts); if (typeof opts.onLoad === 'function') opts.onLoad(state(key).saved); });
  }
  function reset(key) { delete S[key || 'default']; }
  // Reads what is typed in a card that is on screen (before a save that does not go through the card's own buttons).
  function sync(key, el) { const s = S[key]; if (s && el && el.querySelector('.rq-body')) read(el, s); }

  window.ReqStep = { mount, summary, save, reset, find, lineDefaults, sync, quoteReadiness, filled: (key) => filled(state(key).req), saved: (key) => !!state(key).saved };
})();
