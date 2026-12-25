'use strict';

// Maintained verified location catalogue. Existing curated city-centre rows seed the
// catalogue; new imports stay pending until a Super Admin reviews and approves them.
const db = require('../db');
const places = require('./india-places');

function canonicalState(value) {
  try { return require('../routes/settings').canonicalState(value); } catch (_) { return null; }
}
let schemaReady = false;
function ensureSchema() {
  if (schemaReady) return; // once per process: this ran for every enquiry of a list
  db.exec(`
    CREATE TABLE IF NOT EXISTS india_location_master (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      state TEXT NOT NULL,
      district TEXT,
      city TEXT NOT NULL,
      source TEXT NOT NULL,
      verification_status TEXT NOT NULL DEFAULT 'verified' CHECK (verification_status IN ('pending','verified','rejected')),
      last_updated TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      updated_by INTEGER,
      UNIQUE(state, city)
    );
    CREATE TABLE IF NOT EXISTS india_location_aliases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      location_id INTEGER NOT NULL REFERENCES india_location_master(id) ON DELETE CASCADE,
      alias TEXT NOT NULL,
      source TEXT NOT NULL,
      verification_status TEXT NOT NULL DEFAULT 'verified' CHECK (verification_status IN ('pending','verified','rejected')),
      UNIQUE(location_id, alias)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_india_location_alias_norm ON india_location_aliases(location_id,lower(alias));
    CREATE UNIQUE INDEX IF NOT EXISTS idx_india_location_master_state_city_norm ON india_location_master(state,lower(city));
    CREATE INDEX IF NOT EXISTS idx_india_location_alias_status ON india_location_aliases(verification_status, alias);
    CREATE TABLE IF NOT EXISTS india_location_pins (
      pincode TEXT PRIMARY KEY,
      location_id INTEGER NOT NULL REFERENCES india_location_master(id) ON DELETE CASCADE,
      source TEXT NOT NULL,
      verification_status TEXT NOT NULL DEFAULT 'verified' CHECK (verification_status IN ('pending','verified','rejected')),
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS india_location_import_queue (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      batch_id TEXT NOT NULL,
      state TEXT NOT NULL,
      district TEXT,
      city TEXT NOT NULL,
      pincodes_json TEXT NOT NULL DEFAULT '[]',
      aliases_json TEXT NOT NULL DEFAULT '[]',
      source TEXT NOT NULL,
      last_updated TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
      imported_by INTEGER NOT NULL,
      imported_at INTEGER NOT NULL,
      reviewed_by INTEGER,
      reviewed_at INTEGER,
      review_reason TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_location_import_pending ON india_location_import_queue(status, imported_at);
  `);
  seedCuratedCities();
  schemaReady = true;
}

function seedCuratedCities() {
  if (db.prepare('SELECT 1 FROM india_location_master LIMIT 1').get()) return;
  const insert = db.prepare(`INSERT OR IGNORE INTO india_location_master
    (state,district,city,source,verification_status,last_updated,created_at,updated_at)
    VALUES(?,NULL,?,'Existing curated city-centre catalogue: data/geo/india-places.tsv C rows','verified',?,?,?)`);
  const tx = db.transaction(() => {
    const now = Date.now(); const today = new Date().toISOString().slice(0, 10);
    for (const [name, rows] of places.load().centres.entries()) for (const row of rows) {
      const state = canonicalState(row.state); const city = places.modernCity(name || '');
      if (state && city) insert.run(state, city, today, now, now);
    }
  });
  tx();
  // Retain a PIN mapping only when its taluk/district resolves to a city already present
  // in the curated verified city list. Other post-office names remain suggestions only.
  const pinInsert = db.prepare(`INSERT OR IGNORE INTO india_location_pins(pincode,location_id,source,verification_status,updated_at)
    VALUES(?,?,?,'verified',?)`);
  const lookup = db.prepare('SELECT id FROM india_location_master WHERE state=? AND lower(city)=lower(?) AND verification_status=\'verified\'');
  const pinTx = db.transaction(() => {
    const now = Date.now();
    for (const [pin, row] of places.load().pins.entries()) {
      const state = canonicalState(row.state);
      const city = places.modernCity(row.taluk || row.district || '');
      const master = state && city ? lookup.get(state, city) : null;
      if (master) pinInsert.run(pin, master.id, 'GeoNames-derived PIN; taluk/district matched to an existing curated verified city', now);
    }
  });
  pinTx();
}

function availableStates() {
  ensureSchema();
  try { return db.prepare('SELECT DISTINCT state FROM branches ORDER BY state COLLATE NOCASE').all().map((r) => canonicalState(r.state)).filter((s, i, a) => s && a.indexOf(s) === i); }
  catch (_) { return db.prepare("SELECT DISTINCT state FROM india_location_master WHERE verification_status='verified' ORDER BY state").all().map((r) => r.state); }
}
function cityCatalog() {
  ensureSchema();
  return db.memo('locations:catalog', readCityCatalog); // callers only read it
}
function readCityCatalog() {
  const result = new Map();
  const rows = db.prepare("SELECT id,state,city FROM india_location_master WHERE verification_status='verified' ORDER BY city").all();
  for (const row of rows) {
    if (!result.has(row.state)) result.set(row.state, new Map());
    result.get(row.state).set(places.key(row.city), row.city);
  }
  const aliases = db.prepare(`SELECT m.state,m.city,a.alias FROM india_location_aliases a JOIN india_location_master m ON m.id=a.location_id
    WHERE a.verification_status='verified' AND m.verification_status='verified'`).all();
  for (const row of aliases) result.get(row.state)?.set(places.key(row.alias), row.city);
  return result;
}
function cityRows() {
  ensureSchema();
  return db.prepare("SELECT id,state,district,city,source,last_updated FROM india_location_master WHERE verification_status='verified' ORDER BY state,city").all();
}
function resolveCity(value, state) {
  const canonical = canonicalState(state); if (!canonical || !value) return null;
  return cityCatalog().get(canonical)?.get(places.key(value)) || null;
}
function cityCandidates(value) {
  if (!value) return [];
  return [...(db.memo('locations:by-city', readCitiesByKey).get(places.key(value)) || new Map()).values()].map((c) => ({ ...c }));
}
function readCitiesByKey() {
  const byKey = new Map();
  const add = (name, r) => { const k = places.key(name); if (!byKey.has(k)) byKey.set(k, new Map()); byKey.get(k).set(`${r.state}|${r.city}`, { state: r.state, city: r.city }); };
  db.prepare("SELECT state,city FROM india_location_master WHERE verification_status='verified'").all().forEach((r) => add(r.city, r));
  db.prepare(`SELECT m.state,m.city,a.alias FROM india_location_aliases a JOIN india_location_master m ON m.id=a.location_id
    WHERE a.verification_status='verified' AND m.verification_status='verified'`).all().forEach((r) => add(r.alias, r));
  return byKey;
}
function pinMatch(pin) {
  ensureSchema(); const clean = places.cleanPin(pin); if (!clean) return null;
  return db.prepare(`SELECT p.pincode,m.state,m.district,m.city FROM india_location_pins p JOIN india_location_master m ON m.id=p.location_id
    WHERE p.pincode=? AND p.verification_status='verified' AND m.verification_status='verified'`).get(clean) || null;
}
function inspect({ city = null, state = null, pincode = null } = {}) {
  ensureSchema();
  const rawCity = String(city || '').trim(); const rawState = String(state || '').trim();
  const canonical = rawState ? canonicalState(rawState) : null;
  const byPin = pinMatch(pincode);
  const pinCandidate = byPin ? { city: byPin.city, state: byPin.state, district: byPin.district || null, source: 'verified PIN mapping' } : null;
  if (rawCity && canonical) {
    const resolved = resolveCity(rawCity, canonical);
    if (resolved && byPin && byPin.state !== canonical) return { verified: false, status: 'pending', reason_code: 'pincode_state_mismatch', reason: 'The PIN code points to a different state than the entered state.', suggested: pinCandidate };
    if (resolved && byPin && places.key(byPin.city)!==places.key(resolved)) return { verified: false, status: 'pending', reason_code: 'pincode_city_mismatch', reason: 'The city and PIN code point to different verified locations.', suggested: pinCandidate };
    if (resolved) return { verified: true, status: 'verified', city: resolved, state: canonical, reason_code: null, suggested: resolved === rawCity && canonical === rawState ? null : { city: resolved, state: canonical, source: 'verified spelling variation' } };
    const candidates = cityCandidates(rawCity);
    if (byPin) return { verified: false, status: 'pending', reason_code: byPin.state === canonical ? 'city_needs_confirmation' : 'city_state_mismatch', reason: byPin.state === canonical ? 'The entered city is not in the verified city list; the PIN suggests another city.' : 'The entered city and state do not match the verified PIN location.', suggested: pinCandidate };
    if (candidates.length === 1) return { verified: false, status: 'pending', reason_code: 'city_state_mismatch', reason: 'The city is verified in a different state.', suggested: { ...candidates[0], source: 'verified city name' } };
    return { verified: false, status: 'pending', reason_code: candidates.length > 1 ? 'ambiguous_city_state' : 'unknown_city', reason: candidates.length > 1 ? 'This city name appears in more than one state.' : 'This city is not in the verified city list.', suggested: null };
  }
  if (!rawState && !rawCity && pinCandidate) return { verified: false, status: 'pending', reason_code: 'missing_city_state', reason: 'City and state are missing; the verified PIN suggests a location.', suggested: pinCandidate };
  if (!rawState && rawCity) {
    const candidates = cityCandidates(rawCity);
    if (candidates.length === 1) return { verified: false, status: 'pending', reason_code: 'missing_state', reason: 'State is missing; the city has one verified state match.', suggested: { ...candidates[0], source: 'verified city name' } };
    if (candidates.length > 1) return { verified: false, status: 'pending', reason_code: 'ambiguous_city_state', reason: 'This city name appears in more than one state; confirm the correct state.', suggested: pinCandidate };
  }
  if (rawState && !canonical) return { verified: false, status: 'pending', reason_code: 'unknown_state', reason: 'The entered state is not in the operating state list.', suggested: pinCandidate };
  if (!rawCity && canonical && byPin && byPin.state!==canonical) return { verified:false,status:'pending',reason_code:'pincode_state_mismatch',reason:'The PIN code points to a different state than the entered state.',suggested:pinCandidate };
  if (!rawCity && canonical) return { verified: false, status: 'pending', reason_code: 'missing_city', reason: 'City is missing.', suggested: pinCandidate && pinCandidate.state === canonical ? pinCandidate : null };
  if (byPin && canonical && byPin.state === canonical) return { verified: false, status: 'pending', reason_code: 'missing_city', reason: 'City is missing; the verified PIN suggests a city.', suggested: pinCandidate };
  return { verified: false, status: 'pending', reason_code: 'unknown_location', reason: 'The location could not be matched to a verified city and state.', suggested: pinCandidate };
}

function options() {
  const catalog = cityCatalog();
  return { states: availableStates(), cities_by_state: Object.fromEntries([...catalog].map(([state, map]) => [state, [...new Set(map.values())].sort((a,b)=>a.localeCompare(b))])) };
}

const normalizeList = (v, limit) => [...new Set((Array.isArray(v) ? v : []).map((x) => String(x || '').trim()).filter(Boolean))].slice(0, limit);
function stageImport(entries, actorId) {
  ensureSchema();
  if (!Array.isArray(entries) || !entries.length || entries.length > 100) throw Object.assign(new Error('Submit 1 to 100 location rows for review.'), { status: 400 });
  const states = new Set(availableStates()); const batch = `LOC-${Date.now()}-${Math.random().toString(36).slice(2,8)}`; const now = Date.now();
  const seen = new Set();
  const clean = entries.map((raw) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Object.assign(new Error('Each location row must be an object.'), { status: 400 });
    const state = canonicalState(raw.state); const city = String(raw.city || '').trim().replace(/\s+/g,' ');
    const source = String(raw.source || '').trim(); const lastUpdated = String(raw.last_updated || '').trim();
    const district = String(raw.district || '').trim() || null;
    const aliases = [...new Map(normalizeList(raw.aliases, 20).map((x) => [places.key(x), x])).values()]; const pins = normalizeList(raw.pincodes, 100);
    if (!state || !states.has(state) || city.length < 2 || city.length > 80) throw Object.assign(new Error('Each row needs a supported operating state and a city name (2-80 characters).'), { status: 400 });
    if (source.length < 4 || source.length > 240) throw Object.assign(new Error('Each row needs its source or provenance (4-240 characters).'), { status: 400 });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(lastUpdated) || Number.isNaN(Date.parse(`${lastUpdated}T00:00:00Z`))) throw Object.assign(new Error('Each row needs a last-updated date in YYYY-MM-DD format.'), { status: 400 });
    if (pins.some((pin) => !/^[1-9]\d{5}$/.test(pin))) throw Object.assign(new Error('PIN codes must be six digits.'), { status: 400 });
    if (aliases.some((alias) => alias.length > 80)) throw Object.assign(new Error('Location aliases must be 80 characters or fewer.'), { status: 400 });
    const identity = `${state}|${places.key(city)}`;
    if (seen.has(identity)) throw Object.assign(new Error('A city appears more than once in this import batch.'), { status: 400 });
    seen.add(identity);
    return { state, city, district, source, lastUpdated, aliases, pins };
  });
  const insert = db.prepare(`INSERT INTO india_location_import_queue(batch_id,state,district,city,pincodes_json,aliases_json,source,last_updated,status,imported_by,imported_at)
    VALUES(?,?,?,?,?,?,?,?,'pending',?,?)`);
  const tx = db.transaction(() => clean.map((r) => Number(insert.run(batch,r.state,r.district,r.city,JSON.stringify(r.pins),JSON.stringify(r.aliases),r.source,r.lastUpdated,actorId,now).lastInsertRowid)));
  const ids = tx(); return { batch_id: batch, staged: ids.length, ids };
}
function listImports(status = 'pending') {
  ensureSchema(); const where = status === 'all' ? '' : 'WHERE q.status=?';
  const rows = db.prepare(`SELECT q.*,u.name AS imported_by_name FROM india_location_import_queue q LEFT JOIN users u ON u.id=q.imported_by ${where} ORDER BY q.imported_at DESC LIMIT 500`).all(...(status === 'all' ? [] : [status]));
  return rows.map((r) => ({ ...r, pincodes: JSON.parse(r.pincodes_json || '[]'), aliases: JSON.parse(r.aliases_json || '[]') }));
}
function reviewImport(id, actorId, decision, reason) {
  ensureSchema(); const row = db.prepare('SELECT * FROM india_location_import_queue WHERE id=?').get(id);
  if (!row) return { status: 404, error: 'Location import request not found.' };
  if (row.status !== 'pending') return { status: 409, error: 'This location import request has already been reviewed.' };
  const note = String(reason || '').trim(); if (note.length < 5) return { status: 400, error: 'Enter a review reason of at least 5 characters.' };
  if (!['approve','reject'].includes(decision)) return { status: 400, error: 'Choose approve or reject.' };
  const aliases = JSON.parse(row.aliases_json || '[]'); const pins = JSON.parse(row.pincodes_json || '[]'); const now = Date.now();
  try {
    const tx = db.transaction(() => {
      if (decision === 'approve') {
        const canonicalConflict = db.prepare(`SELECT city FROM india_location_master WHERE state=? AND lower(city)<>lower(?)
          AND lower(city) IN (${aliases.length ? aliases.map(() => 'lower(?)').join(',') : "'__no_aliases__'"}) AND verification_status='verified' LIMIT 1`)
          .get(...(aliases.length ? [row.state,row.city,...aliases] : [row.state,row.city]));
        if (canonicalConflict) throw Object.assign(new Error(`A proposed spelling variation is already the verified city “${canonicalConflict.city}”.`), { status: 400 });
        const cityAliasConflict = db.prepare(`SELECT m.city FROM india_location_aliases a JOIN india_location_master m ON m.id=a.location_id
          WHERE m.state=? AND lower(a.alias)=lower(?) AND m.verification_status='verified' AND a.verification_status='verified'
            AND lower(m.city)<>lower(?) LIMIT 1`);
        const ownNameConflict = cityAliasConflict.get(row.state,row.city,row.city);
        if (ownNameConflict) throw Object.assign(new Error(`This city name is already an approved spelling variation for ${ownNameConflict.city}.`), { status: 400 });
        const conflictingAlias = aliases.find((alias) => {
          const existing = db.prepare(`SELECT m.city FROM india_location_aliases a JOIN india_location_master m ON m.id=a.location_id
            WHERE m.state=? AND lower(a.alias)=lower(?) AND m.verification_status='verified'`).get(row.state, alias);
          return existing && places.key(existing.city) !== places.key(row.city);
        });
        if (conflictingAlias) throw Object.assign(new Error(`Alias “${conflictingAlias}” already points to another city in ${row.state}.`), { status: 400 });
        for (const pin of pins) {
          const conflict = db.prepare(`SELECT m.state,m.city FROM india_location_pins p JOIN india_location_master m ON m.id=p.location_id WHERE p.pincode=? AND p.verification_status='verified'`).get(pin);
          if (conflict && (conflict.state !== row.state || places.key(conflict.city) !== places.key(row.city))) throw Object.assign(new Error(`PIN ${pin} is already linked to a different verified city.`), { status: 400 });
        }
        let master = db.prepare('SELECT id FROM india_location_master WHERE state=? AND lower(city)=lower(?)').get(row.state,row.city);
        if(master) db.prepare(`UPDATE india_location_master SET district=?,city=?,source=?,verification_status='verified',last_updated=?,updated_at=?,updated_by=? WHERE id=?`)
          .run(row.district,row.city,row.source,row.last_updated,now,actorId,master.id);
        else { const inserted=db.prepare(`INSERT INTO india_location_master(state,district,city,source,verification_status,last_updated,created_at,updated_at,updated_by)
          VALUES(?,?,?,?,'verified',?,?,?,?)`).run(row.state,row.district,row.city,row.source,row.last_updated,now,now,actorId); master={id:Number(inserted.lastInsertRowid)}; }
        const addAlias = db.prepare(`INSERT INTO india_location_aliases(location_id,alias,source,verification_status) VALUES(?,?,?,'verified')`);
        const updateAlias=db.prepare(`UPDATE india_location_aliases SET alias=?,source=?,verification_status='verified' WHERE location_id=? AND lower(alias)=lower(?)`);
        for (const alias of aliases.filter((x) => places.key(x) !== places.key(row.city))) {
          const old=db.prepare('SELECT id FROM india_location_aliases WHERE location_id=? AND lower(alias)=lower(?)').get(master.id,alias);
          if(old) updateAlias.run(alias,row.source,master.id,alias); else addAlias.run(master.id,alias,row.source);
        }
        const addPin = db.prepare(`INSERT INTO india_location_pins(pincode,location_id,source,verification_status,updated_at) VALUES(?,?,?,'verified',?)
          ON CONFLICT(pincode) DO UPDATE SET location_id=excluded.location_id,source=excluded.source,verification_status='verified',updated_at=excluded.updated_at`);
        for (const pin of pins) addPin.run(pin,master.id,row.source,now);
      }
      db.prepare('UPDATE india_location_import_queue SET status=?,reviewed_by=?,reviewed_at=?,review_reason=? WHERE id=?')
        .run(decision === 'approve' ? 'approved' : 'rejected',actorId,now,note,id);
    }); tx();
  } catch (err) { return { status: err.status || 500, error: err.status ? err.message : 'Could not save the location review.' }; }
  return { status: 200, item: listImports('all').find((x)=>Number(x.id)===Number(id)) };
}

module.exports = { ensureSchema, availableStates, cityCatalog, cityRows, resolveCity, cityCandidates, pinMatch, inspect, options, stageImport, listImports, reviewImport };
