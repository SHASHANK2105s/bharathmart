'use strict';

/**
 * SP-08: technical data entered on a lead carries into a new quotation for that lead (record link
 * + composed technical summary), and never appears on another lead's quotation.
 */

const tb = require('./_bootstrap');
tb.setup({ name: 'technical-data-quotation', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' });
};
async function json(method, route, body, userId) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(userId)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}

async function run() {
  const se = users.rajesh; const otherSe = users.seKA;
  const today = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  for (const uid of [se, otherSe]) {
    db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')
      ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in', check_out_at = NULL`).run(uid, today, Date.now(), Date.now());
  }
  const ins = db.prepare(`INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at)
    VALUES (?,?,?,?, 'Karnataka','Bengaluru','Karnataka','Website','Packing Machine','assigned',?,?)`);
  ins.run('ENQ-TD-A', 'Turmeric Buyer', 'Spice Co A', '9876591001', se, Date.now());
  ins.run('ENQ-TD-B', 'Snack Buyer', 'Snack Co B', '9876591002', se, Date.now());
  ins.run('ENQ-TD-C', 'Other Engineer Buyer', 'Other Co C', '9876591003', otherSe, Date.now());
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  const tds = await json('POST', '/api/leads/ENQ-TD-A/technical-data', {
    status: 'completed', technical_input: 'TPX-250 Auger Filler', product_sample_details: 'Turmeric powder, fine',
    pouch_type: 'Pillow pouch 3-side seal', filling_range: '100-500 g', speed_ppm: '45 ppm', sealing_type: 'Hot jaw',
    electrical_spec: '3-phase 415V', compressed_air: '6 bar',
  }, se);
  const tdRow = db.prepare('SELECT * FROM technical_data WHERE lead_id = ?').get('ENQ-TD-A');
  check('Sales Engineer saves completed technical data on lead A', [200, 201].includes(tds.status) && tdRow && tdRow.status === 'completed', `status=${tds.status} ${tds.body?.error || ''}`);

  const qa = await json('POST', '/api/quotations', { lead_id: 'ENQ-TD-A', item: 'TPX-250 Auger Filler', items: [{ item_name: 'TPX-250 Auger Filler', quantity: 1, unit_price: 650000 }] }, se);
  const qaRow = qa.body && db.prepare('SELECT * FROM quotations WHERE id = ?').get(qa.body.id);
  check("a new quotation for lead A is linked to lead A's technical record",
    qa.status === 201 && qaRow.technical_data_id === tdRow.id && qa.body.technical_data_id === tdRow.id, `status=${qa.status} td=${qaRow && qaRow.technical_data_id} expected=${tdRow.id}`);
  const summary = (qaRow && qaRow.technical_summary) || '';
  check('the quotation carries the technical summary (model, product, format, range, speed, sealing, power, air)',
    ['Model: TPX-250 Auger Filler', 'Product: Turmeric powder, fine', 'Format: Pillow pouch 3-side seal', 'Range: 100-500 g', 'Speed: 45 ppm', 'Sealing: Hot jaw', 'Power: 3-phase 415V', 'Air: 6 bar'].every((p) => summary.includes(p)),
    summary);
  const qaGet = await json('GET', `/api/quotations/${qa.body.id}`, null, se);
  check('the Sales Engineer sees the same technical summary on the quotation', qaGet.status === 200 && qaGet.body.technical_summary === summary, `status=${qaGet.status}`);

  const qb = await json('POST', '/api/quotations', { lead_id: 'ENQ-TD-B', item: 'Snack Packer', items: [{ item_name: 'Snack Packer', quantity: 1, unit_price: 400000 }] }, se);
  const qbRow = qb.body && db.prepare('SELECT * FROM quotations WHERE id = ?').get(qb.body.id);
  check("lead B's quotation has no technical data and none of lead A's details",
    qb.status === 201 && qbRow.technical_data_id === null && !String(qbRow.technical_summary || '').includes('TPX-250') && !String(qbRow.technical_summary || '').includes('Turmeric'),
    `td=${qbRow && qbRow.technical_data_id} summary=${qbRow && qbRow.technical_summary}`);
  const cross = await json('POST', '/api/quotations', { lead_id: 'ENQ-TD-B', item: 'Snack Packer', technical_data_id: tdRow.id, items: [{ item_name: 'Snack Packer', quantity: 1, unit_price: 400000 }] }, se);
  check("attaching lead A's technical record to lead B's quotation is refused (400)", cross.status === 400 && /belong/i.test(cross.body?.error || ''), `status=${cross.status} ${cross.body?.error || ''}`);
  const otherRead = await json('GET', '/api/leads/ENQ-TD-A/technical-data', null, otherSe);
  check("another Sales Engineer cannot read lead A's technical data (403)", otherRead.status === 403, `status=${otherRead.status}`);
  const otherQuote = await json('POST', '/api/quotations', { lead_id: 'ENQ-TD-C', item: 'X', technical_data_id: tdRow.id, items: [{ item_name: 'X', quantity: 1, unit_price: 100000 }] }, otherSe);
  check("another engineer cannot pull lead A's technical record into their own quotation (400)", otherQuote.status === 400, `status=${otherQuote.status}`);

  // Updating technical data later is picked up by the next quotation for the same lead.
  await json('POST', '/api/leads/ENQ-TD-A/technical-data', {
    status: 'completed', technical_input: 'TPX-300 Auger Filler', product_sample_details: 'Turmeric powder, fine', pouch_type: 'Pillow pouch 3-side seal', speed_ppm: '60 ppm',
  }, se);
  const qa2 = await json('POST', '/api/quotations', { lead_id: 'ENQ-TD-A', item: 'TPX-300', items: [{ item_name: 'TPX-300', quantity: 1, unit_price: 700000 }] }, se);
  const qa2Row = qa2.body && db.prepare('SELECT * FROM quotations WHERE id = ?').get(qa2.body.id);
  const qaAgain = db.prepare('SELECT technical_summary FROM quotations WHERE id = ?').get(qa.body.id);
  check('a later quotation picks up the updated technical data; the earlier quotation keeps its own summary',
    qa2.status === 201 && String(qa2Row.technical_summary).includes('Model: TPX-300') && String(qa2Row.technical_summary).includes('Speed: 60 ppm') && qaAgain.technical_summary === summary,
    `new=${qa2Row && qa2Row.technical_summary} old_unchanged=${qaAgain.technical_summary === summary}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
