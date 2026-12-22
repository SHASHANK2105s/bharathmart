'use strict';

// Structured Sales Engineer territory and product rules (10 Dec 2026).
// The legacy columns remain untouched for old screens and records. Assignment uses only
// validated structured rows, so an unknown place can never widen somebody's territory.
const db = require('../db');
const places = require('./india-places');

let ready = false;
function canonicalState(value) {
  try { return require('../routes/settings').canonicalState(value); } catch (_) { return null; }
}
function ensureSchema() {
  if (ready) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS sales_engineer_state_coverage (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      state TEXT NOT NULL,
      city TEXT,
      all_cities INTEGER NOT NULL DEFAULT 0 CHECK (all_cities IN (0,1)),
      created_at INTEGER NOT NULL,
      CHECK ((all_cities=1 AND city IS NULL) OR (all_cities=0 AND city IS NOT NULL))
    );
    CREATE INDEX IF NOT EXISTS idx_se_coverage_user_state ON sales_engineer_state_coverage(user_id,state);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_se_coverage_city_unique ON sales_engineer_state_coverage(user_id,state,city) WHERE city IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_se_coverage_all_unique ON sales_engineer_state_coverage(user_id,state) WHERE all_cities=1;
    CREATE TABLE IF NOT EXISTS sales_engineer_product_coverage (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      product_family TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY(user_id,product_family)
    );
    CREATE TABLE IF NOT EXISTS sales_engineer_coverage_migrations (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      migrated_at INTEGER NOT NULL,
      status TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sales_engineer_coverage_migration_state (
      id INTEGER PRIMARY KEY CHECK(id=1), completed_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sales_engineer_coverage_migration_issues (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      legacy_value TEXT,
      reason TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      resolved_at INTEGER
    );
  `);
  migrateLegacy();
  ready = true;
}

function cityCatalog() {
  return require('./verified-india-locations').cityCatalog();
}
function resolveCity(value, state, catalog = cityCatalog()) {
  const canonical = canonicalState(state);
  if (!canonical || !value) return null;
  const cities = catalog.get(canonical);
  if (!cities) return null;
  return cities.get(places.key(value)) || null;
}
function normProduct(value) { return String(value || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-IN'); }
function productCatalog() {
  const names = new Set();
  try {
    db.prepare("SELECT DISTINCT category FROM product_price_list WHERE is_active=1 AND category IS NOT NULL AND TRIM(category)!='' ORDER BY category COLLATE NOCASE").all().forEach((r) => names.add(String(r.category).trim()));
  } catch (_) {}
  return [...names];
}
function migrateLegacy() {
  if (db.prepare('SELECT id FROM sales_engineer_coverage_migration_state WHERE id=1').get()) return;
  const tx = db.transaction(() => {
    const employees = db.prepare("SELECT id,state,assigned_cities,assigned_products FROM users WHERE role='staff' AND tier='sales_engineer'").all();
    const done = db.prepare('SELECT user_id FROM sales_engineer_coverage_migrations WHERE user_id=?');
    const addCoverage = db.prepare('INSERT OR IGNORE INTO sales_engineer_state_coverage(user_id,state,city,all_cities,created_at) VALUES(?,?,?,?,?)');
    const addProduct = db.prepare('INSERT OR IGNORE INTO sales_engineer_product_coverage(user_id,product_family,created_at) VALUES(?,?,?)');
    const issue = db.prepare('INSERT INTO sales_engineer_coverage_migration_issues(user_id,legacy_value,reason,created_at) VALUES(?,?,?,?)');
    const mark = db.prepare('INSERT OR REPLACE INTO sales_engineer_coverage_migrations(user_id,migrated_at,status) VALUES(?,?,?)');
    const catalog = cityCatalog(); const now = Date.now();
    for (const e of employees) {
      if (done.get(e.id)) continue;
      let mapped = 0; let issues = 0;
      const state = canonicalState(e.state);
      if (!state) {
        issue.run(e.id, e.state || '', 'Legacy state is missing or is not in the operating-state list; no territory was granted.', now); issues++;
      } else {
        const rawCities = String(e.assigned_cities || '').split(',').map((x) => x.trim()).filter(Boolean);
        // Existing Super Admin field documented blank as whole-state coverage; only that
        // explicit legacy representation is safely translated to All Cities.
        if (!rawCities.length) { addCoverage.run(e.id, state, null, 1, now); mapped++; }
        else for (const raw of rawCities) {
          const city = resolveCity(raw, state, catalog);
          if (city) { addCoverage.run(e.id, state, city, 0, now); mapped++; }
          else { issue.run(e.id, raw, `City is not in the verified city list for ${state}; it was not broadened.`, now); issues++; }
        }
      }
      const rawProducts = String(e.assigned_products || '').split(',').map((x) => x.trim()).filter(Boolean);
      if (!rawProducts.length) addProduct.run(e.id, '*', now); // Explicit old UI meaning: every product.
      else rawProducts.forEach((p) => addProduct.run(e.id, p, now));
      mark.run(e.id, now, issues ? (mapped ? 'mapped_with_issues' : 'needs_review') : 'mapped');
    }
    db.prepare('INSERT OR IGNORE INTO sales_engineer_coverage_migration_state(id,completed_at) VALUES(1,?)').run(now);
  });
  tx();
}
function availableStates() {
  const catalog = cityCatalog();
  try {
    return db.prepare('SELECT DISTINCT state FROM branches WHERE state IS NOT NULL ORDER BY state COLLATE NOCASE').all()
      .map((r) => canonicalState(r.state)).filter((s, i, a) => s && a.indexOf(s) === i && catalog.has(s));
  } catch (_) { return [...catalog.keys()].sort((a,b) => a.localeCompare(b)); }
}
function options() {
  return { states: availableStates(), cities_by_state: Object.fromEntries([...cityCatalog()].map(([s, cs]) => [s, [...cs.values()].sort((a,b) => a.localeCompare(b))])), product_families: productCatalog() };
}
function get(userId) {
  ensureSchema();
  const states = db.prepare('SELECT state,city,all_cities FROM sales_engineer_state_coverage WHERE user_id=? ORDER BY state,all_cities DESC,city').all(userId);
  const products = db.prepare('SELECT product_family FROM sales_engineer_product_coverage WHERE user_id=? ORDER BY product_family').all(userId).map((r) => r.product_family);
  const issues = db.prepare('SELECT id,legacy_value,reason,created_at,resolved_at FROM sales_engineer_coverage_migration_issues WHERE user_id=? AND resolved_at IS NULL ORDER BY id').all(userId);
  let general = false;
  try { general = Number((db.prepare('SELECT accepts_general_enquiries AS g FROM users WHERE id=?').get(userId) || {}).g) === 1; } catch (_) { /* column added by assignment-policy */ }
  return { accepts_general_enquiries: general, states: states.reduce((a, r) => { let x = a.find((v) => v.state === r.state); if (!x) { x={state:r.state,all_cities:false,cities:[]};a.push(x); } if (r.all_cities) x.all_cities=true; else if (!x.all_cities) x.cities.push(r.city); return a; }, []), all_products: products.includes('*'), product_families: products.filter((p) => p !== '*'), migration_issues: issues };
}
function validateAndSave(userId, body) {
  ensureSchema();
  const user = db.prepare("SELECT id,tier,role FROM users WHERE id=?").get(userId);
  if (!user || user.tier !== 'sales_engineer' || user.role !== 'staff') throw Object.assign(new Error('Coverage can only be configured for a Sales Engineer.'), { status: 400 });
  if (!Array.isArray(body.states) || !Array.isArray(body.product_families) || typeof body.all_products !== 'boolean') throw Object.assign(new Error('Choose at least one state and valid product settings.'), { status: 400 });
  const catalog = cityCatalog(); const validStates = new Set(availableStates()); const seen = new Set(); const rows=[];
  for (const entry of body.states) {
    const state = canonicalState(entry && entry.state);
    if (!state || !validStates.has(state) || seen.has(state)) throw Object.assign(new Error('A selected state is invalid or repeated.'), { status: 400 });
    seen.add(state);
    if (entry.all_cities === true) rows.push({state,city:null,all_cities:1});
    else {
      if (!Array.isArray(entry.cities) || !entry.cities.length) throw Object.assign(new Error(`Choose one or more cities or select All Cities for ${state}.`), { status: 400 });
      const selected = new Set();
      for (const raw of entry.cities) {
        const city = resolveCity(raw, state, catalog);
        if (!city || selected.has(city)) throw Object.assign(new Error(`A city is invalid for ${state}. Choose a city from that state's list.`), { status: 400 });
        selected.add(city); rows.push({state,city,all_cities:0});
      }
    }
  }
  if (!rows.length) throw Object.assign(new Error('Choose at least one state and city coverage.'), { status: 400 });
  const availableProducts = new Set(productCatalog().map(normProduct));
  const products = [...new Set(body.product_families.map((p) => String(p || '').trim()).filter(Boolean))];
  if (products.some((p) => !availableProducts.has(normProduct(p)))) throw Object.assign(new Error('A product family is not in the active product catalogue.'), { status: 400 });
  if (!body.all_products && !products.length) throw Object.assign(new Error('Choose one or more product families or select All Products.'), { status: 400 });
  const before = get(userId); const now=Date.now();
  // 13 Dec 2026: "Accept General / Unknown Machine Enquiries" (Not Sure / Others). Optional in the request; a change
  // needs a reason (management activation), which the route records in the audit log.
  const generalIn = body.accepts_general_enquiries;
  if (generalIn !== undefined && typeof generalIn !== 'boolean') throw Object.assign(new Error('Accept general enquiries must be on or off.'), { status: 400 });
  if (generalIn !== undefined && generalIn !== before.accepts_general_enquiries && String(body.reason || '').trim().length < 5) throw Object.assign(new Error('Give a reason (at least 5 characters) for changing general / unknown-machine enquiries.'), { status: 400 });
  require('./assignment-policy').ensureSchema();
  const tx = db.transaction(() => {
    if (generalIn !== undefined) db.prepare('UPDATE users SET accepts_general_enquiries=? WHERE id=?').run(generalIn ? 1 : 0, userId);
    db.prepare('DELETE FROM sales_engineer_state_coverage WHERE user_id=?').run(userId);
    const add = db.prepare('INSERT INTO sales_engineer_state_coverage(user_id,state,city,all_cities,created_at) VALUES(?,?,?,?,?)');
    rows.forEach((r) => add.run(userId,r.state,r.city,r.all_cities,now));
    db.prepare('DELETE FROM sales_engineer_product_coverage WHERE user_id=?').run(userId);
    const addP=db.prepare('INSERT INTO sales_engineer_product_coverage(user_id,product_family,created_at) VALUES(?,?,?)');
    if(body.all_products)addP.run(userId,'*',now); else products.forEach((p)=>addP.run(userId,p,now));
    db.prepare('UPDATE sales_engineer_coverage_migration_issues SET resolved_at=? WHERE user_id=? AND resolved_at IS NULL').run(now,userId);
  }); tx();
  return { before, after:get(userId) };
}
function productMatches(userId, lead) {
  ensureSchema();
  const configured = db.prepare('SELECT product_family FROM sales_engineer_product_coverage WHERE user_id=?').all(userId).map((r)=>r.product_family);
  if (configured.includes('*')) return true;
  const values = [lead.product, lead.category, lead.machine_type, lead.machine_type_label].map(normProduct).filter(Boolean);
  // The enquiry may contain an item name while coverage is set by its product family.
  if (lead.product) {
    try {
      const item = db.prepare('SELECT category FROM product_price_list WHERE is_active=1 AND (LOWER(TRIM(product_name))=LOWER(TRIM(?)) OR UPPER(TRIM(product_code))=UPPER(TRIM(?))) LIMIT 1').get(String(lead.product),String(lead.product));
      if(item && item.category) values.push(normProduct(item.category));
    } catch (_) {}
  }
  return values.some((v)=>configured.some((p)=>normProduct(p)===v));
}
function isEligible(userId, stateInput, cityInput, lead) {
  ensureSchema();
  const state=canonicalState(stateInput); if(!state || !cityInput) return false;
  const city=resolveCity(cityInput,state); if(!city) return false;
  const rows=db.prepare('SELECT city,all_cities FROM sales_engineer_state_coverage WHERE user_id=? AND state=?').all(userId,state);
  const locationOk=rows.some((r)=>Number(r.all_cities)===1 || places.key(r.city)===places.key(city));
  return locationOk && productMatches(userId,lead || {});
}
function listForUser(userId) { ensureSchema(); return get(userId); }
// 11 Dec 2026 (SE redesign §14): read-only explanation of WHY isEligible() refused a Sales Engineer's own enquiry, so
// New Enquiry can show the real reason. It never changes eligibility: every branch mirrors a check in isEligible().
function explainIneligible(userId, stateInput, cityInput, lead) {
  ensureSchema();
  const state=canonicalState(stateInput);
  if(!state) return 'Choose the customer’s state: an enquiry needs a known state before it can be assigned.';
  if(!cityInput || !String(cityInput).trim()) return 'Enter the customer’s city: an enquiry needs a verified city before it can be assigned.';
  const city=resolveCity(cityInput,state);
  if(!city) return `“${String(cityInput).trim()}” is not a verified city in ${state}. Pick the city from the list (or ask the Super Admin to add it).`;
  const rows=db.prepare('SELECT city,all_cities FROM sales_engineer_state_coverage WHERE user_id=? AND state=?').all(userId,state);
  if(!rows.length) return `Your verified coverage does not include ${state}. Ask your manager or the Super Admin to add it, or ask Inside Sales to enter this enquiry.`;
  if(!rows.some((r)=>Number(r.all_cities)===1 || places.key(r.city)===places.key(city))) return `Your verified coverage in ${state} does not include ${city}. Ask your manager or the Super Admin to add it, or ask Inside Sales to enter this enquiry.`;
  if(!productMatches(userId,lead||{})) return `Your verified product coverage does not include “${(lead&&lead.product)||'this product'}”. Ask your manager or the Super Admin to add it, or ask Inside Sales to enter this enquiry.`;
  return null;
}
module.exports={ensureSchema,options,get,validateAndSave,isEligible,explainIneligible,resolveCity,cityCatalog,migrateLegacy,productMatches};
