/**
 * B-5 (15 Oct 2026): the default geofence radius is 200 m and is a setting. A branch geofence
 * with no radius_m of its own uses 200 m; a branch radius overrides it; the global setting
 * default is 0.2 km. Pure function checks plus the settings default on an isolated DB.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'geofence-default', isolate: true });

const { validateGeofence, calculateHaversineDistance } = require('../services/hrms-geo');
const { db } = tb.initIsolatedDb();
const { getGeofenceRadiusKm } = require('../routes/settings');

const results = [];
function check(name, ok, detail) { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name} - ${detail}`); }

// Points due north of the branch at a known distance (1 degree of latitude ~= 111,195 m).
const branch = { lat: 12.9716, lng: 77.5946, branch_name: 'Bengaluru HQ' };
const north = (m) => [branch.lat + m / 111195, branch.lng];

const [lat150, lng150] = north(150);
const [lat250, lng250] = north(250);
console.log(`[info] test points: ${Math.round(calculateHaversineDistance(lat150, lng150, branch.lat, branch.lng))} m and ${Math.round(calculateHaversineDistance(lat250, lng250, branch.lat, branch.lng))} m from branch`);

const inside = validateGeofence(lat150, lng150, { ...branch, radius_m: null }, 10);
const outside = validateGeofence(lat250, lng250, { ...branch, radius_m: null }, 10);
check('no branch radius: 150 m from branch is inside the 200 m default', inside.geo_valid === 1, JSON.stringify({ geo_valid: inside.geo_valid, flag: inside.flag_reason }));
check('no branch radius: 250 m from branch is outside, and the flag names 200 m', outside.geo_valid === 0 && /allowed 200m/.test(outside.flag_reason || ''), JSON.stringify({ geo_valid: outside.geo_valid, flag: outside.flag_reason }));

const branchOverride = validateGeofence(lat250, lng250, { ...branch, radius_m: 300 }, 10);
check('a branch radius (300 m) overrides the default: 250 m is inside', branchOverride.geo_valid === 1, JSON.stringify({ geo_valid: branchOverride.geo_valid }));

check('global setting default is 0.2 km when nothing is saved', getGeofenceRadiusKm() === 0.2, `geofence_radius_km=${getGeofenceRadiusKm()}`);

// Let the async staged migrations finish before closing the DB.
(async () => {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  db.close();
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length ? 0 : 1;
})();
