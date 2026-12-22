'use strict';
/**
 * Nearest field person to a customer location (owner request, 29 Oct 2026): a client asks for a sales visit, or a
 * service / spares request comes in, with the customer's location; the CRM suggests, and can assign, the nearest
 * Sales Engineer or Service Engineer by GPS.
 *
 * Customer location: latitude/longitude, typed or taken from a Google Maps link or a WhatsApp shared location.
 * Staff location, best first:
 *   1. live: the latest GPS the person sent today (live location while working, attendance check-in/out, visit
 *      start/end), when on duty;
 *   2. base: their branch geofence centre (Setup > branch geofence), when there is no GPS today.
 * Only active people of the requested role who are not on leave are considered; people checked in today come first.
 * Distances are straight-line (haversine) kilometres, not road distance. When two people are within NEAR_TIE_KM of
 * each other, the one with fewer visits that day goes first (5 Nov 2026), so one engineer is not given every visit.
 * No customer location (5 Nov 2026): rankByArea() picks by the customer's city / state and that day's visits.
 */
const db = require('../db');
const { getTodayKolkataISO } = require('./hrms-geo');

const ROLE_TIERS = { sales: ['sales_engineer'], service: ['service_engineer'] };
const NEAR_TIE_KM = 3;

/** Parse "12.97, 77.59", a Google Maps link (@lat,lng / q=lat,lng / ll=lat,lng / !3dlat!4dlng) -> { lat, lng } | null. */
function parseLocation(input) {
  if (input && typeof input === 'object' && input.lat != null && input.lng != null) return valid(Number(input.lat), Number(input.lng));
  let s; try { s = decodeURIComponent(String(input || '')).trim(); } catch (_) { s = String(input || '').trim(); }
  s = s.replace(/,\+/g, ', ');
  if (!s) return null;
  const pats = [/@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/, /[?&](?:q|ll|query|destination)=(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/, /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/, /\/(?:search|place|dir)\/(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/, /^(-?\d{1,2}\.\d+)\s*[, ]\s*(-?\d{1,3}\.\d+)$/];
  for (const p of pats) { const m = s.match(p); if (m) return valid(Number(m[1]), Number(m[2])); }
  return null;
}
// Short share links (maps.app.goo.gl/..., goo.gl/maps/...) carry no coordinates: the server follows their redirects
// (5 Nov 2026), only to Google Maps hosts, at most 5 hops and 6 seconds, and reads the coordinates from the full link.
const MAPS_HOSTS = /^(maps\.app\.goo\.gl|goo\.gl|g\.co|maps\.google\.[a-z.]+|(www\.)?google\.[a-z.]+)$/i;
const isShortMapsLink = (s) => /^https?:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/kgs)\//i.test(String(s || '').trim());
async function followShortLink(input) {
  let url = String(input).trim();
  const none = { loc: null, url: null };
  const until = Date.now() + 6000;
  for (let hop = 0; hop < 5 && Date.now() < until; hop++) {
    let host; try { host = new URL(url).hostname; } catch (_) { return none; }
    if (!MAPS_HOSTS.test(host)) return none;
    let res;
    try { res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(Math.max(500, until - Date.now())) }); } catch (_) { return none; }
    const next = res.headers.get('location');
    if (!next) return none;
    url = new URL(next, url).toString();
    if (!MAPS_HOSTS.test(new URL(url).hostname)) return none;
    const found = parseLocation(url);
    if (found) return { loc: found, url };
  }
  return { loc: null, url: MAPS_HOSTS.test(new URL(url).hostname) ? url : null };
}
async function resolveLocation(input) {
  const direct = parseLocation(input);
  if (direct || !isShortMapsLink(input)) return direct;
  return (await followShortLink(input)).loc;
}

function valid(lat, lng) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180 || (lat === 0 && lng === 0)) return null;
  return { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 };
}

function km(a, b) {
  const R = 6371; const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat); const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)) * 10) / 10;
}

const hasTable = (t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t);

function latestGpsToday(userId, today) {
  const points = [];
  const att = db.prepare('SELECT check_in_at, check_in_lat, check_in_lng, check_out_at, check_out_lat, check_out_lng FROM attendance WHERE user_id = ? AND work_date = ? ORDER BY check_in_at DESC LIMIT 1').get(userId, today);
  if (att) {
    if (att.check_in_lat != null) points.push({ at: Number(att.check_in_at) || 0, lat: att.check_in_lat, lng: att.check_in_lng, source: 'check-in' });
    if (att.check_out_lat != null) points.push({ at: Number(att.check_out_at) || 0, lat: att.check_out_lat, lng: att.check_out_lng, source: 'check-out' });
  }
  const startOfDay = new Date(`${today}T00:00:00+05:30`).getTime();
  db.prepare(`SELECT visit_started_at, gps_lat, gps_lng, check_out_at, check_out_lat, check_out_lng FROM service_visits
              WHERE owner_id = ? AND (CAST(visit_started_at AS INTEGER) >= ? OR CAST(check_out_at AS INTEGER) >= ?)`).all(userId, startOfDay, startOfDay)
    .forEach((v) => {
      if (v.gps_lat != null) points.push({ at: Number(v.visit_started_at) || 0, lat: v.gps_lat, lng: v.gps_lng, source: 'visit start' });
      if (v.check_out_lat != null) points.push({ at: Number(v.check_out_at) || 0, lat: v.check_out_lat, lng: v.check_out_lng, source: 'visit end' });
    });
  if (hasTable('staff_locations')) {
    const live = db.prepare('SELECT lat, lng, recorded_at FROM staff_locations WHERE user_id = ? AND recorded_at >= ? ORDER BY recorded_at DESC LIMIT 1').get(userId, startOfDay);
    if (live) points.push({ at: Number(live.recorded_at) || 0, lat: live.lat, lng: live.lng, source: 'live location' });
  }
  const best = points.filter((p) => valid(Number(p.lat), Number(p.lng))).sort((a, b) => b.at - a.at)[0];
  return { point: best || null, onDuty: !!(att && att.check_in_at && !att.check_out_at) };
}

// Base location: the branch geofence centre, else (5 Nov 2026) the branch's own location in Setup > Branches
// (branches.lat/lng, by branch id, branch name, then the person's state).
function branchBase(u) {
  const ok = (g) => (g && valid(Number(g.lat), Number(g.lng)) ? g : null);
  if (hasTable('geofences')) {
    const g = ok((u.branch_id != null ? db.prepare('SELECT lat, lng FROM geofences WHERE branch_id = ?').get(u.branch_id) : null)
      || (u.branch ? db.prepare('SELECT lat, lng FROM geofences WHERE branch_name = ?').get(u.branch) : null));
    if (g) return g;
  }
  if (!hasTable('branches')) return null;
  const q = (where, v) => ok(db.prepare(`SELECT lat, lng FROM branches WHERE ${where} AND COALESCE(is_active, 1) = 1 AND lat IS NOT NULL LIMIT 1`).get(v));
  return (u.branch_id != null && q('id = ?', u.branch_id)) || (u.branch && q('LOWER(branch_name) = LOWER(?)', u.branch)) || (u.state && q('LOWER(state) = LOWER(?)', u.state)) || null;
}

// ---------------------------------------------------------------- customer place: city, state, PIN code (5 Nov 2026)
const STATES = ['Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand',
  'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim',
  'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal', 'Delhi', 'Jammu and Kashmir', 'Puducherry', 'Chandigarh'];
// India Post PIN code: the first digits give the postal circle (state). Three-digit entries win over two-digit ones.
const PIN_STATE = { 11: 'Delhi', 12: 'Haryana', 13: 'Haryana', 14: 'Punjab', 15: 'Punjab', 16: 'Punjab', 17: 'Himachal Pradesh', 18: 'Jammu and Kashmir', 19: 'Jammu and Kashmir',
  20: 'Uttar Pradesh', 21: 'Uttar Pradesh', 22: 'Uttar Pradesh', 23: 'Uttar Pradesh', 24: 'Uttar Pradesh', 25: 'Uttar Pradesh', 26: 'Uttar Pradesh', 27: 'Uttar Pradesh', 28: 'Uttar Pradesh',
  30: 'Rajasthan', 31: 'Rajasthan', 32: 'Rajasthan', 33: 'Rajasthan', 34: 'Rajasthan', 36: 'Gujarat', 37: 'Gujarat', 38: 'Gujarat', 39: 'Gujarat',
  40: 'Maharashtra', 41: 'Maharashtra', 42: 'Maharashtra', 43: 'Maharashtra', 44: 'Maharashtra', 45: 'Madhya Pradesh', 46: 'Madhya Pradesh', 47: 'Madhya Pradesh', 48: 'Madhya Pradesh', 49: 'Chhattisgarh',
  50: 'Telangana', 51: 'Andhra Pradesh', 52: 'Andhra Pradesh', 53: 'Andhra Pradesh', 56: 'Karnataka', 57: 'Karnataka', 58: 'Karnataka', 59: 'Karnataka',
  60: 'Tamil Nadu', 61: 'Tamil Nadu', 62: 'Tamil Nadu', 63: 'Tamil Nadu', 64: 'Tamil Nadu', 67: 'Kerala', 68: 'Kerala', 69: 'Kerala',
  70: 'West Bengal', 71: 'West Bengal', 72: 'West Bengal', 73: 'West Bengal', 74: 'West Bengal', 75: 'Odisha', 76: 'Odisha', 77: 'Odisha', 78: 'Assam',
  80: 'Bihar', 81: 'Bihar', 82: 'Bihar', 83: 'Jharkhand', 84: 'Bihar', 85: 'Bihar',
  160: 'Chandigarh', 244: 'Uttarakhand', 246: 'Uttarakhand', 247: 'Uttarakhand', 248: 'Uttarakhand', 249: 'Uttarakhand', 263: 'Uttarakhand',
  403: 'Goa', 500: 'Telangana', 501: 'Telangana', 502: 'Telangana', 503: 'Telangana', 504: 'Telangana', 505: 'Telangana', 506: 'Telangana', 507: 'Telangana', 508: 'Telangana', 509: 'Telangana',
  605: 'Puducherry', 737: 'Sikkim', 790: 'Arunachal Pradesh', 791: 'Arunachal Pradesh', 793: 'Meghalaya', 795: 'Manipur', 796: 'Mizoram', 797: 'Nagaland', 799: 'Tripura' };
function stateFromPincode(pin) {
  const p = String(pin || ''); if (!/^[1-9]\d{5}$/.test(p)) return null;
  return PIN_STATE[p.slice(0, 3)] || PIN_STATE[p.slice(0, 2)] || null;
}
// Old and new spellings of the same city count as one.
const CITY_ALIASES = { bangalore: 'bengaluru', mysore: 'mysuru', mangalore: 'mangaluru', hubli: 'hubballi', belgaum: 'belagavi', bombay: 'mumbai', madras: 'chennai',
  calcutta: 'kolkata', gurgaon: 'gurugram', trivandrum: 'thiruvananthapuram', cochin: 'kochi', ernakulam: 'kochi', vizag: 'visakhapatnam', poona: 'pune',
  'new delhi': 'delhi', 'delhi ncr': 'delhi', baroda: 'vadodara', calicut: 'kozhikode', pondicherry: 'puducherry', secunderabad: 'hyderabad', trichy: 'tiruchirappalli' };
const cityKey = (c) => { const k = String(c || '').trim().toLowerCase().replace(/\s+/g, ' '); return CITY_ALIASES[k] || k; };
/** City / state / PIN from a Google Maps place link ("/maps/place/Shop,+Road,+Mysuru,+Karnataka+570004/..."). */
function placeFromUrl(url) {
  const m = /\/maps\/place\/([^/?#]+)/.exec(String(url || '')); if (!m) return null;
  let seg; try { seg = decodeURIComponent(m[1].replace(/\+/g, ' ')); } catch (_) { seg = m[1].replace(/\+/g, ' '); }
  const parts = seg.split(',').map((x) => x.trim()).filter(Boolean);
  let pincode = null; let state = null; let city = null;
  for (let i = parts.length - 1; i >= 0 && !(state && city); i--) {
    const pin = /\b([1-9]\d{5})\b/.exec(parts[i]); if (pin && !pincode) pincode = pin[1];
    const st = STATES.find((x) => parts[i].toLowerCase().replace(/\b[1-9]\d{5}\b/, '').trim() === x.toLowerCase());
    if (st && !state) { state = st; city = parts[i - 1] && !/\d{3,}/.test(parts[i - 1]) ? parts[i - 1] : null; }
  }
  if (!state && pincode) state = stateFromPincode(pincode);
  return pincode || state || city ? { city, state, pincode } : null;
}
/**
 * What the booker typed, read as fully as possible: { loc: {lat,lng} | null, place: {city,state,pincode} | null }.
 * Accepts coordinates, a full or short Google Maps link, or a PIN code (optionally with a city: "Mysuru 570004").
 */
async function readCustomerPlace(input) {
  const s = String(input || '').trim();
  const pinOnly = /^(?:([A-Za-z][A-Za-z .]*?)[\s,-]+)?([1-9]\d{5})$/.exec(s);
  if (pinOnly) return { loc: null, place: { city: pinOnly[1] ? pinOnly[1].trim() : null, state: stateFromPincode(pinOnly[2]), pincode: pinOnly[2] } };
  const direct = parseLocation(s);
  if (direct) return { loc: direct, place: placeFromUrl(s) };
  if (!isShortMapsLink(s)) return { loc: null, place: null };
  const r = await followShortLink(s);
  return { loc: r.loc, place: placeFromUrl(r.url) };
}

function onLeave(userId, today) {
  if (!hasTable('employee_leaves')) return false;
  try { return !!db.prepare("SELECT 1 FROM employee_leaves WHERE user_id = ? AND status = 'approved' AND ? BETWEEN start_date AND end_date LIMIT 1").get(userId, today); } catch (_) { return false; }
}

function visitsOn(userId, date) {
  return db.prepare("SELECT COUNT(*) n FROM service_visits WHERE owner_id = ? AND scheduled_date = ? AND COALESCE(status, '') NOT IN ('cancelled', 'completed')").get(userId, date).n;
}
function candidatePool(tiers, { state, candidateFilter, today }) {
  const userCols = new Set(db.prepare('PRAGMA table_info(users)').all().map((c) => c.name));
  const activeSql = userCols.has('is_active') ? 'AND COALESCE(is_active, 1) = 1' : '';
  const citiesSql = userCols.has('assigned_cities') ? ', assigned_cities' : '';
  return db.prepare(`SELECT id, name, tier, state, branch, branch_id${citiesSql} FROM users WHERE tier IN (${tiers.map(() => '?').join(',')}) ${activeSql}`).all(...tiers)
    .filter((u) => !state || !u.state || String(u.state).toLowerCase() === String(state).toLowerCase())
    .filter((u) => !candidateFilter || candidateFilter(u))
    .filter((u) => !onLeave(u.id, today));
}
const byDutyDistanceLoad = (a, b) => (b.on_duty - a.on_duty)
  || (Math.abs(a.distance_km - b.distance_km) <= NEAR_TIE_KM && a.visits_that_day !== b.visits_that_day ? a.visits_that_day - b.visits_that_day : a.distance_km - b.distance_km);

/**
 * Ranked candidates for a location. options: role 'sales'|'service', state (limit to that state when given),
 * limit (default 5), candidateFilter(user) (for access scope), date (YYYY-MM-DD: counts each person's visits that day).
 */
function rank(location, { role = 'sales', state = null, limit = 5, candidateFilter = null, date = null } = {}) {
  const loc = parseLocation(location); if (!loc) return { error: 'Give the customer location as latitude, longitude or a Google Maps link' };
  const tiers = ROLE_TIERS[role]; if (!tiers) return { error: 'role must be sales or service' };
  const today = getTodayKolkataISO();
  const users = candidatePool(tiers, { state, candidateFilter, today });
  const out = [];
  for (const u of users) {
    const live = latestGpsToday(u.id, today);
    const base = live.point ? null : branchBase(u);
    const p = live.point || base; if (!p) continue;
    out.push({ user_id: u.id, name: u.name, branch: u.branch || null, distance_km: km(loc, { lat: Number(p.lat), lng: Number(p.lng) }), on_duty: live.onDuty,
      location_source: live.point ? `GPS (${live.point.source}, today)` : 'branch location (no GPS today)', visits_that_day: visitsOn(u.id, date || today) });
  }
  out.sort(byDutyDistanceLoad);
  return { location: loc, candidates: out.slice(0, limit), considered: users.length };
}

/**
 * No customer location: people of the role in the customer's state, those covering the customer's city (assigned
 * cities or branch) first, then on duty, then fewest visits that day. distance_km is null.
 */
function coversCity(u, city) {
  const c = cityKey(city); if (!c) return false;
  return cityKey(u.branch) === c || String(u.assigned_cities || '').split(',').some((x) => cityKey(x) === c);
}
function rankByArea({ city = null, state = null, pincode = null } = {}, { role = 'sales', limit = 5, candidateFilter = null, date = null } = {}) {
  const tiers = ROLE_TIERS[role]; if (!tiers) return { error: 'role must be sales or service' };
  const st = state || stateFromPincode(pincode);
  if (!st && !city) return { error: 'The enquiry has no customer location, city or state' };
  const today = getTodayKolkataISO();
  const users = candidatePool(tiers, { state: st, candidateFilter, today });
  const sameState = (u) => !!st && String(u.state || '').toLowerCase() === String(st).toLowerCase();
  const out = users.map((u) => {
    const cov = coversCity(u, city);
    return { user_id: u.id, name: u.name, branch: u.branch || null, distance_km: null, on_duty: latestGpsToday(u.id, today).onDuty,
      covers_city: cov, same_state: sameState(u), visits_that_day: visitsOn(u.id, date || today),
      location_source: cov ? `covers ${city}` : (sameState(u) ? `works in ${st}` : 'no state set on the person') };
  });
  out.sort((a, b) => (b.covers_city - a.covers_city) || (b.same_state - a.same_state) || (b.on_duty - a.on_duty) || (a.visits_that_day - b.visits_that_day) || (a.user_id - b.user_id));
  return { location: null, candidates: out.slice(0, limit), considered: users.length, area: { city, state: st, pincode } };
}

/** The customer's last known location: one given for an earlier visit, or where an engineer started a visit there. */
function savedCustomerLocation(leadId) {
  if (!leadId) return null;
  const cols = new Set(db.prepare('PRAGMA table_info(service_visits)').all().map((x) => x.name));
  if (cols.has('customer_lat')) {
    const r = db.prepare('SELECT customer_lat lat, customer_lng lng FROM service_visits WHERE lead_id = ? AND customer_lat IS NOT NULL ORDER BY COALESCE(updated_at, created_at) DESC LIMIT 1').get(leadId);
    const v = r && valid(Number(r.lat), Number(r.lng)); if (v) return { ...v, source: 'given for an earlier visit' };
  }
  const s = db.prepare('SELECT gps_lat lat, gps_lng lng FROM service_visits WHERE lead_id = ? AND gps_lat IS NOT NULL AND visit_started_at IS NOT NULL ORDER BY CAST(visit_started_at AS INTEGER) DESC LIMIT 1').get(leadId);
  const v = s && valid(Number(s.lat), Number(s.lng)); return v ? { ...v, source: 'where an engineer started a visit there' } : null;
}

module.exports = { parseLocation, resolveLocation, readCustomerPlace, placeFromUrl, stateFromPincode, coversCity, cityKey, isShortMapsLink, km, rank, rankByArea, savedCustomerLocation, latestGpsToday, ROLE_TIERS };
