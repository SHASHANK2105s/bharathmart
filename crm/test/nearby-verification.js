'use strict';
/**
 * Nearby customers and the customer's location (1 Dec 2026, owner: "allow access to a nearby option, so the customer's
 * current location is easy to get and the Maps option can use it"). Isolated DB / server.
 * Proves: a location is saved from the phone's GPS or a Google Maps link (bad text refused); my customers come back by
 * distance from where I am, exact ones and PIN-code ones ("approx."), with Directions links; the radius narrows the list;
 * another salesman's customers are not in my list; no location -> 400.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'nearby', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };
async function json(method, route, body, uid) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {} return { status: res.status, body: data };
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const se = users.rajesh; const other = users.seKA; const now = Date.now();
  const L = db.prepare("INSERT INTO leads (id,name,company,phone,state,city,pincode,branch,source,product,status,owner_id,created_at) VALUES (?,?,?,?,'Karnataka',?,?,'Karnataka','Website','Packing Machine','assigned',?,?)");
  L.run('ENQ-NB-1', 'Near One', 'Near Foods', '9876595501', 'Bengaluru', null, se, now);         // exact location saved below
  L.run('ENQ-NB-2', 'Mysuru Two', 'Mysuru Spices', '9876595502', 'Mysuru', '570001', se, now);     // PIN only -> approx.
  L.run('ENQ-NB-3', 'Other Owner', 'Other Co', '9876595503', 'Bengaluru', '560001', other, now);  // another salesman's
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  const bad = await json('PUT', '/leads/ENQ-NB-1/location', { location: 'somewhere near the bus stand' }, se);
  check('text that is not a location is refused', bad.status === 400, String(bad.status));
  const gps = await json('PUT', '/leads/ENQ-NB-1/location', { location: { lat: 12.9719, lng: 77.6412 }, source: 'gps' }, se);
  const row = db.prepare('SELECT geo_lat, geo_lng, geo_source FROM leads WHERE id = ?').get('ENQ-NB-1');
  check('the phone GPS at the customer saves an exact location with a Directions link', gps.status === 200 && row.geo_source === 'gps' && Math.abs(row.geo_lat - 12.9719) < 1e-6 && gps.body.position.exact && /destination=12\.9719%2C77\.6412/.test(gps.body.directions), JSON.stringify(gps.body).slice(0, 200));
  const link = await json('PUT', '/leads/ENQ-NB-1/location', { location: 'https://www.google.com/maps/place/X/@12.9721,77.6415,17z', source: 'link' }, se);
  check('a Google Maps link also saves it', link.status === 200 && db.prepare('SELECT geo_source FROM leads WHERE id = ?').get('ENQ-NB-1').geo_source === 'link');
  const loc2 = await json('GET', '/leads/ENQ-NB-2/location', null, se);
  check('a customer with only a PIN code gets an approximate position', loc2.status === 200 && loc2.body.position && loc2.body.position.exact === false && /PIN 570001/.test(loc2.body.position.source), JSON.stringify(loc2.body.position));

  const noMe = await json('GET', '/leads/nearby', null, se);
  check('without my location the list is refused (400)', noMe.status === 400);
  const near = await json('GET', '/leads/nearby?lat=12.9716&lng=77.5946&radius_km=25', null, se);
  const ids = (near.body.items || []).map((i) => i.id);
  check('within 25 km of Bengaluru centre: my Bengaluru customer (exact, ~5 km), not Mysuru, not another salesman\'s', near.status === 200 && ids[0] === 'ENQ-NB-1' && near.body.items[0].exact && near.body.items[0].km < 10
    && !ids.includes('ENQ-NB-2') && !ids.includes('ENQ-NB-3'), JSON.stringify(near.body.items.map((i) => [i.id, i.km])));
  const wide = await json('GET', '/leads/nearby?lat=12.9716&lng=77.5946&radius_km=200', null, se);
  const my = (wide.body.items || []).find((i) => i.id === 'ENQ-NB-2');
  check('within 200 km: Mysuru too, marked approximate, further away, with a Directions link', wide.body.items[0].id === 'ENQ-NB-1' && my && my.exact === false && my.km > 100 && /google\.com\/maps\/dir/.test(my.directions), JSON.stringify(my));
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
