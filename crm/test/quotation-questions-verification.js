/**
 * Quotation questions (30 Nov 2026, owner: "when we click Wants a quotation, options related to machine specs so the
 * quotation can be generated"). Example from the owner's notebook: chilli powder, packs of ½ kg, 1 kg, 5 kg and 10 kg,
 * 500 kg a day (later 1000), laminated film, and a model the customer named, "CBS V 910 NF".
 * Proves: output per day is worked out into packs per minute for the smallest pack; a machine covering only some pack
 * sizes says which; the named model finds the band sealer with nitrogen flushing; the API keeps every answer and fills
 * the enquiry's technical record (capacity, power, air, budget) that the quotation PDF prints; older single-size
 * requirements still work.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'quotation-questions', isolate: true });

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
const NOTEBOOK = {
  product_name: 'Chilli powder', product_type: 'powder', pack_sizes: [{ size: 10, unit: 'kg' }, { size: 0.5, unit: 'kg' }, { size: 1, unit: 'kg' }, { size: 5, unit: 'kg' }],
  output_value: 500, output_unit: 'kg_day', output_future: 1000, shift_hours: 8, pack_material: 'laminate_roll', make: 'imported', model_asked: 'CBS V 910 NF',
  power: 'three_phase', air: 'no', budget: 450000, nature: ['free_flowing', 'bogus'], extras: [],
};

(async () => {
  try {
    const items = [
      { id: 1, product_code: 'M-PWD-5', product_name: 'Auger Powder Filler 5 kg', category: 'Powder Filling Machines', base_selling_price: 500000, description: '' },
      { id: 2, product_code: 'M-PWD-1', product_name: 'Powder Pouch Packer', category: 'Packing Machines', base_selling_price: 400000, description: 'Filling range: 200 - 1200 g\nSpeed: 20-30 packs/min' },
      { id: 3, product_code: 'M-BIG', product_name: 'Powder Bagger', category: 'Bagging Machines', base_selling_price: 800000, description: 'Filling range: 250 g - 12 kg', fit_product_types: 'powder', fit_pack_min: 0.25, fit_pack_max: 12, fit_pack_unit: 'kg', fit_speed_max: 3 },
      { id: 4, product_code: 'TPM-004', product_name: 'Continuous Band Sealer with Nitrogen Flushing Unit (MS)', category: 'Band Sealers', base_selling_price: 185000, description: '' },
      { id: 5, product_code: 'TPM-002', product_name: 'Continuous Band Sealer (MS)', category: 'Band Sealers', base_selling_price: 160000, description: '' },
      { id: 6, product_code: 'CBS-V-910-NF', product_name: 'Vertical Band Sealer NF', category: 'Band Sealers', base_selling_price: 210000, description: '' },
    ];
    check('500 kg a day in 8 hours of ½ kg packs ≈ 2.1 packs/min (later 1000 ≈ 4.2)', mm.neededPpm(NOTEBOOK) === 2.1 && mm.neededPpm(NOTEBOOK, 1000) === 4.2, `${mm.neededPpm(NOTEBOOK)} ${mm.neededPpm(NOTEBOOK, 1000)}`);
    check('kg per hour and packs per day are worked out too', mm.neededPpm({ ...NOTEBOOK, output_value: 120, output_unit: 'kg_hour' }) === 4 && mm.neededPpm({ ...NOTEBOOK, output_value: 4800, output_unit: 'packs_day' }) === 10);
    const r = mm.suggest(NOTEBOOK, items);
    const big = r.machines.find((m) => m.item.product_code === 'M-BIG'); const small = r.machines.find((m) => m.item.product_code === 'M-PWD-1');
    check('a machine for 250 g - 12 kg covers all four pack sizes and ranks first', r.machines[0] && r.machines[0].item.product_code === 'M-BIG' && big && /All pack sizes/.test(big.reasons.join()), JSON.stringify(r.machines.map((m) => [m.item.product_code, m.reasons, m.warnings])));
    check('a 200 - 1200 g machine says which sizes it covers and which need another machine', small && small.fit === 'check' && /Covers 0\.5 kg, 1 kg only; 5 kg, 10 kg need another machine/.test(small.warnings.join()), small && small.warnings.join());
    check('a machine below the future output is flagged', big && /future output/.test(big.warnings.join()), big && big.warnings.join());
    check('the model "CBS V 910 NF" finds the same model code first, then the nitrogen band sealer', r.model_matches[0] && r.model_matches[0].item.product_code === 'CBS-V-910-NF' && r.model_matches[0].fit === 'good'
      && r.model_matches.some((m) => m.item.product_code === 'TPM-004'), JSON.stringify(r.model_matches.map((m) => [m.item.product_code, m.reasons])));
    const noCode = mm.modelMatches('CBS V 910 NF', items.filter((i) => i.id !== 6));
    check('without that code, the band sealer with nitrogen flushing comes before the plain one', noCode[0] && noCode[0].item.product_code === 'TPM-004' && noCode[1] && noCode[1].item.product_code === 'TPM-002', noCode.map((m) => m.item.product_code).join());
    const sum = mm.summary(NOTEBOOK);
    check('the one-line summary carries pack sizes, output, material, make, power, model and budget', /Packs: 0\.5 kg, 1 kg, 5 kg, 10 kg/.test(sum) && /Output 500 kg\/day \(8 h\), later 1000/.test(sum) && /Laminated film roll/.test(sum)
      && /Imported/.test(sum) && /Three-phase/.test(sum) && /Model asked: CBS V 910 NF/.test(sum) && /Budget ₹4,50,000/.test(sum), sum);

    // ---- API
    db.prepare("INSERT INTO leads (id, name, phone, state, status, owner_id, created_at) VALUES ('ENQ-QQ-1','Notebook Customer','9000077001','Karnataka','assigned',?,?)").run(users.rajesh, Date.now());
    server = await tb.startTestServer();
    const se = row(users.rajesh);
    let res = await call('PUT', '/api/requirements/lead/ENQ-QQ-1', NOTEBOOK, se);
    check('a salesman saves the quotation answers on his enquiry', res.status === 200 && res.body.ok, `${res.status} ${JSON.stringify(res.body)}`);
    const got = await call('GET', '/api/requirements/lead/ENQ-QQ-1', null, se);
    const q = (got.body && got.body.requirement) || {};
    check('every answer comes back: 4 sizes (smallest first in use), output, future, material, make, model, power, air, budget; unknown values dropped',
      q.pack_sizes && q.pack_sizes.length === 4 && q.output_value === 500 && q.output_unit === 'kg_day' && q.output_future === 1000 && q.pack_material === 'laminate_roll'
        && q.make === 'imported' && q.model_asked === 'CBS V 910 NF' && q.power === 'three_phase' && q.air === 'no' && q.budget === 450000 && q.nature.join() === 'free_flowing', JSON.stringify(q));
    const td = db.prepare("SELECT * FROM technical_data WHERE lead_id = 'ENQ-QQ-1'").get();
    check('the enquiry technical record (printed on the PDF) gets pack sizes, packs/min, capacity, power, air and budget',
      td && td.filling_range === '0.5 kg, 1 kg, 5 kg, 10 kg per pack' && td.speed_ppm === '2.1 packs/min' && /500 kg\/day, later 1000 \(8 h\/day\)/.test(td.capacity_requirement || '')
        && td.electrical_spec === 'Three-phase power' && td.compressed_air === 'Not available' && /4,50,000/.test(td.budget_timeline || ''), JSON.stringify(td && { f: td.filling_range, s: td.speed_ppm, c: td.capacity_requirement, e: td.electrical_spec, a: td.compressed_air, b: td.budget_timeline }));
    res = await call('POST', '/api/requirements/suggest', { model_asked: 'band sealer nitrogen' }, se);
    check('only a model is enough to look for machines', res.status === 200 && Array.isArray(res.body.model_matches), `${res.status} ${res.body && res.body.error}`);
    res = await call('POST', '/api/requirements/suggest', { notes: 'x' }, se);
    check('nothing at all is refused', res.status === 400, String(res.status));
    res = await call('POST', '/api/requirements/suggest', { product_type: 'powder', pack_size: 5, pack_unit: 'kg', speed_ppm: 10 }, se);
    check('an older single-size requirement still works', res.status === 200 && res.body.needed_ppm === 10, `${res.status} ${res.body && res.body.needed_ppm}`);
  } catch (e) {
    check('harness execution', false, e.stack || e.message);
  } finally {
    if (server) await tb.stopChild(server.child);
    if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
    try { db.close(); } catch (_) { /* closed */ }
    const passed = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
    process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
  }
})();
