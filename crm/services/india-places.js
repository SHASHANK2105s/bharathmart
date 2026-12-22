'use strict';
/**
 * India places (20 Nov 2026): turns a PIN code or a town / city name (with its state when known) into a map position,
 * offline and free. Used to give a new enquiry to the nearest Sales Engineer.
 *
 * Data: data/geo/india-places.tsv, built from the GeoNames postal codes for India (CC BY 4.0, https://www.geonames.org/)
 * plus a short curated list of major city centres, which wins over the postal data (whose points are approximate).
 *   C <city> <lat> <lng> <state>               city centre
 *   P <pin> <lat> <lng> <state>                PIN code (average of its post offices)
 *   N <name> <lat> <lng> <state> <h|t|d>       town head post office / taluk / district
 * Distances built on these points are straight-line and within a few km for cities, a taluk or district for villages.
 */
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'data', 'geo', 'india-places.tsv');
const ALIASES = { bangalore: 'bengaluru', mysore: 'mysuru', mangalore: 'mangaluru', hubli: 'hubballi', belgaum: 'belagavi', bombay: 'mumbai', madras: 'chennai',
  calcutta: 'kolkata', gurgaon: 'gurugram', trivandrum: 'thiruvananthapuram', cochin: 'kochi', ernakulam: 'kochi', vizag: 'visakhapatnam', poona: 'pune',
  'new delhi': 'delhi', 'delhi ncr': 'delhi', baroda: 'vadodara', calicut: 'kozhikode', pondicherry: 'puducherry', secunderabad: 'hyderabad', trichy: 'tiruchirappalli',
  shimoga: 'shivamogga', tumkur: 'tumakuru', gulbarga: 'kalaburagi', bijapur: 'vijayapura', bellary: 'ballari', davangere: 'davanagere', chikmagalur: 'chikkamagaluru',
  hospet: 'hosapete', rajahmundry: 'rajahmundry', rajamahendravaram: 'rajahmundry', tuticorin: 'thoothukudi', tanjore: 'thanjavur', alleppey: 'alappuzha',
  quilon: 'kollam', palghat: 'palakkad', trichur: 'thrissur', cannanore: 'kannur', 'bengaluru urban': 'bengaluru', 'bangalore urban': 'bengaluru',
  'bangalore rural': 'bengaluru rural', aurangabad: 'aurangabad', 'chhatrapati sambhajinagar': 'aurangabad', panjim: 'panaji', madgaon: 'margao' };
const LEVEL = { h: 3, t: 2, d: 1 };

const key = (s) => {
  let k = String(s || '').toLowerCase().replace(/[.]/g, '').replace(/\b(district|dist|city|town|taluk|tq)\b/g, ' ').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  return ALIASES[k] || k;
};
const stateKey = (s) => String(s || '').toLowerCase().replace(/&/g, 'and').replace(/\s+/g, ' ').trim();

let data = null;
function load() {
  if (data) return data;
  data = { pins: new Map(), centres: new Map(), names: new Map() };
  let text = '';
  try { text = fs.readFileSync(FILE, 'utf8'); } catch (_) { return data; }
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\r$/, '');
    if (!line || line[0] === '#') continue;
    const f = line.split('\t');
    const lat = Number(f[2]); const lng = Number(f[3]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const st = stateKey(f[4]);
    if (f[0] === 'P') data.pins.set(f[1], { lat, lng, state: f[4], taluk: f[5] || null, district: f[6] || null, areas: f[7] ? f[7].split('|').filter(Boolean) : [] });
    else if (f[0] === 'C') { const k = key(f[1]); if (!data.centres.has(k)) data.centres.set(k, []); data.centres.get(k).push({ lat, lng, state: f[4], st }); }
    else if (f[0] === 'N') { const k = key(f[1]); if (!data.names.has(k)) data.names.set(k, []); data.names.get(k).push({ lat, lng, state: f[4], st, level: LEVEL[f[5]] || 0 }); }
  }
  return data;
}

function distanceKm(a, b) {
  const R = 6371; const r = (x) => (x * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Today's name for a town: "Mysore" -> "Mysuru", "Hubli" -> "Hubballi", "Bangalore North" -> "Bengaluru".
function modernCity(name) {
  if (!name) return null;
  const base = String(name).replace(/\s+(north|south|east|west|urban|rural|city|taluk)$/i, '').trim();
  const k = key(base);
  const pretty = (t) => t.split(' ').map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w)).join(' ');
  return ALIASES[base.toLowerCase()] || k !== base.toLowerCase() ? pretty(k) : pretty(base.toLowerCase());
}

/**
 * What a PIN code tells us: { pincode, state, city (today's town name), district, areas: [localities] } or null.
 * area is set only when the PIN has a single locality (otherwise the user picks one from areas).
 */
function pinInfo(pin) {
  const p = String(pin || '').trim(); if (!/^[1-9]\d{5}$/.test(p)) return null;
  const r = load().pins.get(p); if (!r) return null;
  const areas = r.areas || [];
  return { pincode: p, state: r.state || null, city: modernCity(r.taluk || r.district), district: r.district || null, areas, area: areas.length === 1 ? areas[0] : null };
}

/** A clean 6-digit PIN code from a form value ("570 018", "PIN-570018"), else null. */
function cleanPin(v) {
  const digits = String(v == null ? '' : v).replace(/\D/g, '');
  return /^[1-9]\d{5}$/.test(digits) ? digits : null;
}

/** First 6-digit Indian PIN code found in any of the inputs. */
function findPin(...inputs) {
  for (const v of inputs) { const m = String(v || '').match(/\b([1-9]\d{5})\b/); if (m) return m[1]; }
  return null;
}

/**
 * A map position for a customer or staff place: { lat, lng, label, source } or null.
 * Order: PIN code, curated city centre, town / taluk / district name (in the given state first).
 */
function locate({ pincode = null, city = null, state = null } = {}) {
  const d = load();
  const pin = findPin(pincode, city);
  if (pin && d.pins.has(pin)) {
    const p = d.pins.get(pin);
    // City PIN codes often sit on a rough district point in the open data (560001 is ~28 km from Bengaluru centre):
    // when the PIN's taluk / district is a listed city of the same state and the point is over 15 km from its centre,
    // the city centre is the better position.
    for (const name of [p.taluk, p.district]) {
      const c = (d.centres.get(key(name)) || []).find((x) => x.st === stateKey(p.state));
      if (c && distanceKm(p, c) > 15) return { lat: c.lat, lng: c.lng, label: `PIN ${pin} (${name})`, source: 'pincode' };
    }
    return { lat: p.lat, lng: p.lng, label: `PIN ${pin}`, source: 'pincode' };
  }
  const st = stateKey(state);
  // "Hebbal Industrial Estate, Mysuru" -> try the whole text, then each comma part from the end.
  const parts = String(city || '').split(/[,/]/).map((x) => x.trim()).filter(Boolean);
  const tries = [String(city || '').trim(), ...parts.reverse()].filter(Boolean);
  for (const t of tries) {
    const k = key(t); if (!k || k.length < 3) continue;
    const pick = (list) => {
      if (!list || !list.length) return null;
      const inState = st ? list.filter((x) => x.st === st) : [];
      const pool = inState.length ? inState : (st ? [] : list);
      return pool.sort((a, b) => (b.level || 9) - (a.level || 9))[0] || null;
    };
    const c = pick(d.centres.get(k));
    if (c) return { lat: c.lat, lng: c.lng, label: `${t}${c.state ? `, ${c.state}` : ''}`, source: 'city' };
    const n = pick(d.names.get(k));
    if (n) return { lat: n.lat, lng: n.lng, label: `${t}${n.state ? `, ${n.state}` : ''}`, source: n.level === 3 ? 'town' : n.level === 2 ? 'taluk' : 'district' };
  }
  return null;
}

module.exports = { locate, findPin, pinInfo, cleanPin, modernCity, key, load };
