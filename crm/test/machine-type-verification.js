'use strict';

/**
 * Machine type of an enquiry (24 Nov 2026), isolated DB / server.
 * Automatic from the quoted machine, else the enquiry's product (VFFS, CSM, Filling ...); a salesman can pick another
 * type and clear it again; ?machine_type= filters the list; only the owner or a manager may change it.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'machine-type', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function api(method, route, uid, body) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) { }
  return { status: res.status, body: data };
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const mt = require('../services/machine-type');
  const cases = { 'Auto Pouch Packing Machine': 'VFFS', 'Horizontal Continuous Band Sealer (CSM) - Regular (MS)': 'CSM', 'Band Sealer (SS 304)': 'CSM', 'Liquid Filling Machine': 'FILLING',
    'Pickle jar filling and capping': 'FILLING', 'Carton Sealing Machine': 'CARTON', 'Labeling Machine': 'LABELLING', 'Bagging Machine 5-25 kg': 'BAGGING', 'HFFS machine': 'HFFS',
    'Flow Wrapping Machine': 'HFFS', 'Multi-Track Machine': 'VFFS', 'Ketchup sachet packing': 'VFFS', 'Spare Parts': 'SERVICE', 'Something new': null };
  const bad = Object.entries(cases).filter(([t, want]) => mt.detect(t) !== want);
  check('detects the type from real product names (VFFS, CSM, filling, carton, labelling, bagging, HFFS, service)', bad.length === 0, JSON.stringify(bad.map(([t]) => `${t}=${mt.detect(t)}`)));

  const now = Date.now();
  const ins = (table, row) => { const c = Object.keys(row); db.prepare(`INSERT INTO ${table} (${c.join(',')}) VALUES (${c.map(() => '?').join(',')})`).run(...c.map((k) => row[k])); };
  const lead = (id, product, owner = users.rajesh) => ins('leads', { id, name: `MT ${id}`, phone: `97${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`, source: 'Website', product, state: 'Karnataka', status: 'assigned', owner_id: owner, created_at: now });
  lead('ENQ-MT-1', 'Auto Pouch Packing Machine');
  lead('ENQ-MT-2', 'Sealing Machine');
  lead('ENQ-MT-3', 'Something new');
  lead('ENQ-MT-4', 'Filling Machine', users.priya);
  try { ins('product_price_list', { product_code: 'TST-CSM', product_name: 'Horizontal Continuous Band Sealer (CSM) - Regular (MS)', category: 'Band Sealers', base_selling_price: 50000, is_active: 1, created_at: now, updated_at: now }); } catch (e) { check('setup: price list row', false, e.message); }
  ins('quotations', { id: 'QT-MT-2', lead_id: 'ENQ-MT-2', item: 'Band sealer', product_code: 'TST-CSM', amount: 50000, status: 'sent', approval_status: 'not_required', created_at: now });

  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const list = await api('GET', '/leads', users.rajesh);
  const get = (id) => (list.body || []).find((l) => l.id === id) || {};
  check('every enquiry in the list carries its machine type', list.status === 200 && get('ENQ-MT-1').machine_type === 'VFFS' && get('ENQ-MT-1').machine_type_auto === true && /VFFS/.test(get('ENQ-MT-1').machine_type_label), JSON.stringify(get('ENQ-MT-1').machine_type));
  check('the quoted machine wins over a vague product ("Sealing Machine" quoted as a CSM band sealer → CSM)', get('ENQ-MT-2').machine_type === 'CSM', get('ENQ-MT-2').machine_type);
  check('nothing recognisable → Other / not sure (never a wrong guess)', get('ENQ-MT-3').machine_type === 'OTHER');
  const types = await api('GET', '/leads/machine-types', users.rajesh);
  check('the list of types for the picker (with CSM and VFFS)', types.status === 200 && types.body.types.some((t) => t.code === 'CSM') && types.body.types.some((t) => t.code === 'VFFS'));

  const set = await api('PATCH', '/leads/ENQ-MT-3/machine-type', users.rajesh, { machine_type: 'capping' });
  check('the salesman picks a type by hand; it is kept and marked not automatic', set.status === 200 && set.body.machine_type === 'CAPPING' && set.body.machine_type_auto === false && db.prepare("SELECT machine_type FROM leads WHERE id='ENQ-MT-3'").get().machine_type === 'CAPPING', JSON.stringify(set.body));
  const one = await api('GET', '/leads/ENQ-MT-3', users.rajesh);
  check('the enquiry record shows the chosen type too', one.status === 200 && one.body.machine_type === 'CAPPING' && one.body.machine_type_auto === false);
  const f = await api('GET', '/leads?machine_type=capping', users.rajesh);
  check('?machine_type= filters the list', f.status === 200 && f.body.length === 1 && f.body[0].id === 'ENQ-MT-3', JSON.stringify((f.body || []).map((l) => l.id)));
  const clr = await api('PATCH', '/leads/ENQ-MT-3/machine-type', users.rajesh, { machine_type: '' });
  check('clearing goes back to automatic', clr.status === 200 && clr.body.machine_type === 'OTHER' && clr.body.machine_type_auto === true && db.prepare("SELECT machine_type FROM leads WHERE id='ENQ-MT-3'").get().machine_type === null);
  const junk = await api('PATCH', '/leads/ENQ-MT-1/machine-type', users.rajesh, { machine_type: 'ROCKET' });
  check('an unknown type is refused', junk.status === 400);
  const other = await api('PATCH', '/leads/ENQ-MT-4/machine-type', users.rajesh, { machine_type: 'VFFS' });
  check('another salesman cannot change (or even see) someone else\'s enquiry', other.status === 404 || other.status === 403, String(other.status));
  const mgr = await api('PATCH', '/leads/ENQ-MT-1/machine-type', users.admin, { machine_type: 'HFFS' });
  check('a manager can change it', mgr.status === 200 && mgr.body.machine_type === 'HFFS');
  const audit = db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'lead_machine_type_changed'").get();
  check('every change is in the audit log', audit && audit.n >= 3, JSON.stringify(audit));
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
