/**
 * Customer requirement -> machine suggestion -> quotation (owner, 18 Nov 2026).
 * Proves: the matcher picks machines by product type, pack size and speed (best fit first, wrong type / size never
 * offered, unknown figures flagged "confirm"); the API follows the roles (a salesman suggests and saves for his own
 * enquiry only; Accounts cannot; only the Super Admin / Sales Head set a machine's selection details); the saved
 * requirement fills the enquiry's technical record that the quotation PDF prints, without touching the TIDS free text.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'requirement-machine', isolate: true });

const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const mm = require('../services/machine-match');

const results = [];
let server;
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); };
const row = (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(id);
const tokenFor = (u) => jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' });
async function call(method, route, body, user) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(user)}` }, body: body == null ? undefined : JSON.stringify(body) });
  let data = null; try { data = await res.json(); } catch (_) { /* none */ }
  return { status: res.status, body: data };
}

(async () => {
  try {
    // ---- matcher, on plain rows (no database)
    const items = [
      { id: 1, product_code: 'M-PWD-5', product_name: 'Auger Powder Filler 5 kg', category: 'Powder Filling Machines', base_selling_price: 500000, description: '' },
      { id: 2, product_code: 'M-PWD-10', product_name: 'Auger Powder Filler 10 kg', category: 'Powder Filling Machines', base_selling_price: 700000, description: '' },
      { id: 3, product_code: 'M-LIQ', product_name: 'Oil Pouch Machine', category: 'Packing Machines', base_selling_price: 600000, description: 'Piston filler\nFilling range: 100-1000 ml\nSpeed: 30-35 packs/min' },
      { id: 4, product_code: 'M-SET', product_name: 'Universal Packer', category: 'Packing Machines', base_selling_price: 900000, description: '',
        fit_product_types: 'granule,powder', fit_pack_min: 50, fit_pack_max: 500, fit_pack_unit: 'g', fit_speed_max: 60, fit_pack_styles: 'pouch' },
      { id: 5, product_code: 'C-1', product_name: 'Batch Coder', category: 'Coders & Printers', base_selling_price: 5000, description: '' },
    ];
    let r = mm.suggest({ product_type: 'powder', pack_size: 5, pack_unit: 'kg' }, items);
    check('5 kg powder: the 5 kg filler comes first, then the 10 kg one', r.machines[0] && r.machines[0].item.product_code === 'M-PWD-5' && r.machines[1].item.product_code === 'M-PWD-10', r.machines.map((m) => m.item.product_code).join(','));
    check('5 kg powder: the liquid machine and the 50-500 g packer are not offered', !r.machines.some((m) => ['M-LIQ', 'M-SET'].includes(m.item.product_code)));
    r = mm.suggest({ product_type: 'powder', pack_size: 200, pack_unit: 'g', speed_ppm: 40, pack_style: 'pouch' }, items);
    check('200 g powder at 40/min: the machine with set selection details is a good fit', r.machines[0] && r.machines[0].item.product_code === 'M-SET' && r.machines[0].fit === 'good', JSON.stringify(r.machines[0] && r.machines[0].reasons));
    r = mm.suggest({ product_type: 'liquid', pack_size: 500, pack_unit: 'ml', speed_ppm: 50 }, items);
    check('500 ml liquid at 50/min: oil machine offered but flagged slower than needed', r.machines[0] && r.machines[0].item.product_code === 'M-LIQ' && r.machines[0].fit === 'check' && /below/.test(r.machines[0].warnings.join(' ')));
    r = mm.suggest({ product_type: 'powder', extras: ['coder', 'nitrogen'] }, items);
    check('Extras: coder offered from Coders & Printers; coders never shown as a main machine', r.extras.find((e) => e.key === 'coder').items.length === 1 && !r.machines.some((m) => m.item.product_code === 'C-1'));
    r = mm.suggest({ product_type: 'powder', pack_size: 200, pack_unit: 'g', automation: 'fully_auto', power: 'three_phase', budget: 100000 }, items);
    const unknownFit = r.machines.find((m) => m.item.product_code === 'M-SET');
    check('Unknown automation and power are shown as checks, and an over-budget price is explained', unknownFit && unknownFit.fit === 'check' && unknownFit.warnings.some((x) => /automation level/i.test(x)) && unknownFit.warnings.some((x) => /power supply/i.test(x)) && unknownFit.warnings.some((x) => /above the stated budget/i.test(x)));
    const restricted = { ...items[3], fit_automation: 'semi_auto', fit_power: 'single_phase', fit_features: 'nitrogen' };
    r = mm.suggest({ product_type: 'powder', pack_size: 200, pack_unit: 'g', automation: 'fully_auto', power: 'three_phase', extras: ['nitrogen'] }, [restricted]);
    check('A confirmed conflicting automation or power specification prevents a false recommendation', r.machines.length === 0);
    const exact = { ...items[3], fit_automation: 'fully_auto', fit_power: 'three_phase', fit_features: 'nitrogen', fit_air: 'not_required', fit_accuracy_pct: 1, fit_pouch_width_min: 50, fit_pouch_width_max: 100, fit_pouch_length_min: 50, fit_pouch_length_max: 150 };
    r = mm.suggest({ product_type: 'powder', pack_size: 200, pack_unit: 'g', automation: 'fully_auto', power: 'three_phase', extras: ['nitrogen'], air: 'no', accuracy: 2, pouch_size: '56*60' }, [exact]);
    check('Confirmed automation, phase, fitted option, air, accuracy and pouch dimensions produce a good match', r.machines[0] && r.machines[0].fit === 'good', JSON.stringify(r.machines[0] && r.machines[0].reasons));

    // ---- API and roles
    const se = row(users.rajesh); const other = row(users.priya); const admin = row(users.admin); const acc = row(users.accounts);
    const now = Date.now();
    db.prepare(`INSERT INTO leads (id,name,company,phone,state,branch,source,product,status,owner_id,created_at) VALUES
      ('ENQ-RQ-1','RQ Customer','RQ Spices','9876505555','Karnataka','Karnataka','Website','Powder packing','assigned',?,?),
      ('ENQ-RQ-EMPTY','RQ Empty','RQ Empty Foods','9876505556','Karnataka','Karnataka','Website','Packing machine','assigned',?,?)`).run(se.id, now, se.id, now);
    db.prepare(`INSERT INTO technical_data (lead_id, requirement_form, status, created_at) VALUES ('ENQ-RQ-1', 'Customer wants SS 316 contact parts', 'draft', ?)`).run(now);
    db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, created_at) VALUES ('RQ-PWD', 'RQ Powder Filler 1 kg', 'Powder Filling Machines', 400000, ?)`).run(now);
    server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

    const req = { product_name: 'Chilli powder', product_type: 'powder', pack_size: 1, pack_unit: 'kg', speed_ppm: 10, pack_style: 'pouch', extras: ['nitrogen'], automation: 'automatic', power: 'three_phase', budget: 450000 };
    const s1 = await call('POST', '/api/requirements/suggest', req, se);
    check('Salesman gets suggestions', s1.status === 200 && s1.body.machines.some((m) => m.item.product_code === 'RQ-PWD'), `HTTP ${s1.status}`);
    check('Suggestions never carry cost or margin', s1.status === 200 && s1.body.machines.every((m) => m.item.purchase_cost === undefined && m.item.min_margin_pct === undefined));
    const s2 = await call('POST', '/api/requirements/suggest', req, acc);
    check('Accounts cannot ask for suggestions (no quotation rights)', s2.status === 403, `HTTP ${s2.status}`);

    const locked = await call('POST', '/api/field-assign/visit-request', { lead_id: 'ENQ-RQ-EMPTY', role: 'sales', scheduled_date: new Date(now + 86400000).toISOString().slice(0, 10), lat: 12.9716, lng: 77.5946 }, se);
    check('Sales Engineer cannot book a field visit before recording a customer requirement', locked.status === 409 && /technical requirement/i.test(locked.body.error || ''), `HTTP ${locked.status}`);
    const lockedFactory = await call('POST', '/api/leads/ENQ-RQ-EMPTY/factory-visit', { visit_date: new Date(now + 86400000).toISOString().slice(0, 10) }, se);
    check('Sales Engineer cannot book a factory / office visit before recording a customer requirement', lockedFactory.status === 409 && /technical requirement/i.test(lockedFactory.body.error || ''), `HTTP ${lockedFactory.status}`);
    const lockedVisitLog = await call('POST', '/api/leads/ENQ-RQ-EMPTY/actions', { type: 'visit', notes: 'Site survey' }, se);
    check('Sales Engineer cannot directly log a field visit to bypass the requirement-first rule', lockedVisitLog.status === 409 && /technical requirement/i.test(lockedVisitLog.body.error || ''), `HTTP ${lockedVisitLog.status}`);
    const lockedVisitEndpoint = await call('POST', '/api/hrms/visits', { lead_id: 'ENQ-RQ-EMPTY', visit_type: 'sales_field', scheduled_date: new Date(now + 86400000).toISOString().slice(0, 10) }, se);
    check('Sales Engineer cannot bypass the rule through the general field-visit API', lockedVisitEndpoint.status === 409 && /technical requirement/i.test(lockedVisitEndpoint.body.error || ''), `HTTP ${lockedVisitEndpoint.status}`);

    const p1 = await call('PUT', '/api/requirements/lead/ENQ-RQ-1', req, se);
    check('Salesman saves the requirement on his own enquiry', p1.status === 200, `HTTP ${p1.status} ${p1.body && p1.body.error}`);
    const td = db.prepare('SELECT * FROM technical_data WHERE lead_id = ?').get('ENQ-RQ-1');
    check('The technical record (printed on the PDF) is filled', /Chilli powder/.test(td.product_sample_details || '') && /1 kg/.test(td.filling_range || '') && /10 packs/.test(td.speed_ppm || '') && td.nitrogen_flushing === 'Yes', JSON.stringify({ p: td.product_sample_details, f: td.filling_range, s: td.speed_ppm }));
    check('The TIDS free text is left as it was', td.requirement_form === 'Customer wants SS 316 contact parts');
    let savedReq = JSON.parse(td.machine_requirement || '{}');
    check('Automation, power and budget preferences persist on the customer requirement', savedReq.automation === 'automatic' && savedReq.power === 'three_phase' && savedReq.budget === 450000 && /Automatic/.test(p1.body.summary || ''), JSON.stringify({ automation: savedReq.automation, power: savedReq.power, budget: savedReq.budget }));
    const g1 = await call('GET', '/api/requirements/lead/ENQ-RQ-1', null, se);
    check('The saved requirement comes back for the next quotation', g1.status === 200 && g1.body.requirement && g1.body.requirement.pack_size === 1 && /Chilli powder/.test(g1.body.summary));
    const quoteBlocked = await call('POST', '/api/quotations', { lead_id: 'ENQ-RQ-EMPTY', quotation_workflow: 'sales_engineer_preparation', items: [{ product_code: 'RQ-PWD' }] }, se);
    check('Generator API refuses quotation preparation when the customer requirement was not saved', quoteBlocked.status === 400 && quoteBlocked.body.code === 'TECHNICAL_REQUIREMENTS_INCOMPLETE', `HTTP ${quoteBlocked.status} ${quoteBlocked.body.code || ''}`);
    const prepared = await call('POST', '/api/quotations', { lead_id: 'ENQ-RQ-1', quotation_workflow: 'sales_engineer_preparation', items: [{ product_code: 'RQ-PWD', quantity: 1 }] }, se);
    const preparedQuote = prepared.body && db.prepare('SELECT * FROM quotations WHERE id = ?').get(prepared.body.id);
    check('Generator API creates a draft only after saved requirements and resolves price/GST from the active catalog', prepared.status === 201 && preparedQuote && preparedQuote.technical_data_id === td.id && Number(preparedQuote.total_amount) === 472000,
      `HTTP ${prepared.status}; ${prepared.body && prepared.body.error || ''}; total=${preparedQuote && preparedQuote.total_amount}; technical=${preparedQuote && preparedQuote.technical_data_id}`);
    const p2 = await call('PUT', '/api/requirements/lead/ENQ-RQ-1', req, other);
    check("Another salesman cannot change this enquiry's requirement", p2.status === 403, `HTTP ${p2.status}`);
    const smallPack = { product_name: 'Chilli powder', product_type: 'powder', pack_sizes: [{ size: 50, unit: 'g' }], output_value: 500, output_unit: 'packs_day', shift_hours: 8 };
    const pSmall = await call('PUT', '/api/requirements/lead/ENQ-RQ-1', smallPack, se);
    savedReq = JSON.parse((db.prepare('SELECT machine_requirement FROM technical_data WHERE lead_id = ?').get('ENQ-RQ-1') || {}).machine_requirement || '{}');
    check('A 50 g customer pack size saves in the structured requirement', pSmall.status === 200 && savedReq.pack_sizes.some((x) => x.size === 50 && x.unit === 'g'), JSON.stringify(savedReq.pack_sizes));

    const itemId = db.prepare("SELECT id FROM product_price_list WHERE product_code = 'RQ-PWD'").get().id;
    const m1 = await call('PUT', `/api/requirements/machine/${itemId}`, { fit_product_types: ['powder'], fit_pack_min: 500, fit_pack_max: 2000, fit_pack_unit: 'g', fit_speed_max: 12 }, se);
    check("Salesman cannot change a machine's selection details", m1.status === 403, `HTTP ${m1.status}`);
    const m2 = await call('PUT', `/api/requirements/machine/${itemId}`, { fit_product_types: ['powder'], fit_pack_min: 500, fit_pack_max: 2000, fit_pack_unit: 'g', fit_speed_max: 12, fit_pack_styles: ['pouch'], fit_automation: ['automatic'], fit_power: ['three_phase'], fit_features: ['nitrogen'] }, admin);
    check('Super Admin sets them', m2.status === 200 && m2.body.fit_speed_max === 12 && m2.body.fit_product_types === 'powder', `HTTP ${m2.status}`);
    const s3 = await call('POST', '/api/requirements/suggest', req, se);
    const top = s3.body && s3.body.machines[0];
    check('With selection details set, the machine is a good fit with its reasons', top && top.item.product_code === 'RQ-PWD' && top.fit === 'good' && /12 packs/.test(top.reasons.join(' ')), JSON.stringify(top && top.reasons));
    check('Machine capability API persists the new compatibility fields', m2.body.fit_automation === 'automatic' && m2.body.fit_power === 'three_phase' && m2.body.fit_features === 'nitrogen');
    const bad = await call('PUT', `/api/requirements/machine/${itemId}`, { fit_pack_min: 900, fit_pack_max: 100 }, admin);
    check('Smallest pack larger than the biggest is refused', bad.status === 400, `HTTP ${bad.status}`);
  } catch (e) {
    check('suite ran without crashing', false, e.stack);
  } finally {
    if (server) await server.stop();
    try { db.close(); } catch (_) { /* closed */ }
    const passed = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
    process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
  }
})();
