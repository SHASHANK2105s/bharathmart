'use strict';

/**
 * Fictional Inside Sales records for the Batch C checks (23 Dec 2026): one record for each Action Queue type, an older
 * "missing details" record, overdue and on-time first contacts, automatic and manual assignments, a failed capture, a
 * dealer duplicate check and a dealer message. Used only on an isolated test database (tb.initIsolatedDb()).
 */
const H = 3600000; const DAY = 24 * H;

function seed(db, users, opts = {}) {
  const now = opts.now || Date.now();
  // 24 Dec 2026 (acceptance audit): "today's" records sit within the last 10 hours. Before about 10:30 IST that crossed
  // midnight (IST), so today's report figures changed with the time of day (DEF-IS-20 check failed every morning). The
  // step T is then shortened so they all stay on today's date; from about 10:30 IST it is one hour, exactly as before.
  const istMidnight = Math.floor((now + 5.5 * H) / DAY) * DAY - 5.5 * H;
  const T = Math.min(H, Math.max(60000, Math.floor((now - istMidnight - 10 * 60000) / 10.5)));
  const tryReq = (m, fn) => { try { fn(require(m)); } catch (_) { /* optional service */ } };
  ['../services/intake-workflow', '../services/lead-details-intake', '../services/inside-sales-corrections', '../services/lead-duplicates', '../services/lead-first-contact-sla',
    '../services/dealer-portal', '../services/enquiry-capture-failures', '../services/assignment-policy', '../services/sales-engineer-coverage', '../services/language-reassignment']
    .forEach((m) => tryReq(m, (x) => { if (typeof x.ensureSchema === 'function') x.ensureSchema(); }));
  const cols = db.prepare('PRAGMA table_info(leads)').all().map((c) => c.name);
  const add = (c, t) => { if (!cols.includes(c)) { db.exec(`ALTER TABLE leads ADD COLUMN ${c} ${t}`); cols.push(c); } };
  [['request_type', 'TEXT'], ['duplicate_hold', 'INTEGER'], ['duplicate_of', 'TEXT'], ['details_missing', 'INTEGER'], ['details_missing_fields', 'TEXT'], ['assignment_failure_reason', 'TEXT'],
    ['sla_deadline', 'INTEGER'], ['sla_hours', 'REAL'], ['assigned_at', 'INTEGER'], ['first_contacted_at', 'INTEGER'], ['disposition', 'TEXT']].forEach(([c, t]) => add(c, t));
  const user = (name, email, tier, state, extra = {}) => {
    const id = Number(db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at, availability_status) VALUES (?,?,'x','staff',?,?,?,?,1,0,?,'Active')")
      .run(name, email, tier, tier === 'crm_admin' ? 'all_india' : 'state_wise', state, state, now).lastInsertRowid);
    for (const [k, v] of Object.entries(extra)) db.prepare(`UPDATE users SET ${k} = ? WHERE id = ?`).run(v, id);
    return id;
  };
  const IS = user('Priya Nair (sample)', 'priya.is@sample.test', 'inside_sales', 'Karnataka');
  const IT = user('Sample IT Administrator', 'it.sample@sample.test', 'crm_admin', null);
  // A second Karnataka Sales Engineer, so the first-contact check has someone to suggest.
  const SE2 = user('Kiran Second (sample SE)', 'kiran.se@sample.test', 'sales_engineer', 'Karnataka');
  try {
    const cov = db.prepare('INSERT OR IGNORE INTO sales_engineer_state_coverage (user_id, state, city, all_cities, created_at) VALUES (?,?,NULL,1,?)');
    cov.run(SE2, 'Karnataka', now); if (!db.prepare("SELECT 1 FROM sales_engineer_state_coverage WHERE user_id = ? AND state = 'Karnataka'").get(users.seKA)) cov.run(users.seKA, 'Karnataka', now);
  } catch (_) { /* coverage table optional */ }
  // Same product coverage and profile as the Karnataka fixture engineer, so the second engineer is really eligible.
  try {
    db.prepare('INSERT OR IGNORE INTO sales_engineer_product_coverage (user_id, product_family, created_at) SELECT ?, product_family, created_at FROM sales_engineer_product_coverage WHERE user_id = ?').run(SE2, users.seKA);
    db.prepare('INSERT OR IGNORE INTO sales_engineer_state_coverage (user_id, state, city, all_cities, created_at) SELECT ?, state, city, all_cities, created_at FROM sales_engineer_state_coverage WHERE user_id = ?').run(SE2, users.seKA);
  } catch (_) { /* coverage tables optional */ }
  const ucols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  ['assigned_products', 'product_categories', 'languages', 'city', 'cities'].filter((c) => ucols.includes(c)).forEach((c) => db.prepare(`UPDATE users SET ${c} = (SELECT ${c} FROM users WHERE id = ?) WHERE id = ?`).run(users.seKA, SE2));
  const L = (id, name, company, phone, city, product, extra) => {
    const row = { id, name, company, phone, state: 'Karnataka', city, branch: 'Karnataka', source: 'Website', product, status: 'new', owner_id: null, created_at: now - H, request_type: 'sales', ...extra };
    const keys = Object.keys(row).filter((k) => cols.includes(k));
    db.prepare(`INSERT INTO leads (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map((k) => row[k]));
  };
  const SE = users.seKA;
  L('ENQ-C01', 'Ravi Kulkarni', 'Kulkarni Snacks (sample)', '9800100001', 'Hubballi', 'VFFS machine', { created_at: now - 3 * DAY, source: 'IndiaMART', assignment_failure_reason: 'No Sales Engineer covering Hubballi is checked in' });
  L('ENQ-C08', 'Meena Iyer', 'Iyer Spices (sample)', '9800100008', 'Mysuru', 'Pouch packing machine', { created_at: now - 9 * DAY, status: 'contacted', owner_id: SE, assigned_at: now - 9 * DAY, first_contacted_at: now - 8 * DAY });
  L('ENQ-C02', 'Meena Iyer', 'Iyer Spices (sample)', '9800100008', 'Mysuru', 'Cup sealing machine', { created_at: now - 2 * DAY, source: 'Google Ads', duplicate_hold: 1, duplicate_of: 'ENQ-C08' });
  db.prepare("INSERT INTO lead_duplicate_flags(lead_id,matched_lead_id,match_on,status,created_at) VALUES('ENQ-C02','ENQ-C08','phone','open',?)").run(now - 2 * DAY);
  L('ENQ-C03', 'Arun Shetty', 'Shetty Foods (sample)', '9800100003', 'Mangaluru Rural', 'Filling machine', { created_at: now - 30 * H });
  db.prepare("INSERT INTO lead_location_verifications(lead_id,original_city,original_state,reason_code,reason,status,created_at,updated_at) VALUES('ENQ-C03','Mangaluru Rural','Karnataka','unknown_city','City is not in the verified list','pending',?,?)").run(now - 30 * H, now - 30 * H);
  L('ENQ-C04', 'Fatima Begum', 'Begum Bakers (sample)', '9800100004', 'Bengaluru', 'Machine making a noise; also want a quote', { created_at: now - 20 * H, source: 'WhatsApp', request_type: 'review' });
  L('ENQ-C05', 'Suresh Gowda', 'Gowda Agro (sample)', '9800100005', 'Tumakuru', 'VFFS machine', { created_at: now - 10 * T, status: 'assigned', owner_id: SE, assigned_at: now - 10 * T, disposition: 'wrong_number', first_contacted_at: now - 9 * T });
  try { db.prepare("INSERT INTO lead_actions (lead_id, user_id, type, notes, created_at, disposition) VALUES ('ENQ-C05', ?, 'call', 'Number belongs to someone else', ?, 'wrong_number')").run(SE, now - 9 * T); } catch (_) { /* optional */ }
  L('ENQ-C06', 'Prakash Patil', 'Patil Dairy (sample)', '9800100006', 'Belagavi', 'Pouch packing machine', { created_at: now - 5 * T, status: 'contacted', owner_id: SE, assigned_at: now - 4 * T, first_contacted_at: now - 3 * T });
  try { db.prepare("INSERT INTO lead_language_handoffs (lead_id,language,status,requested_by,previous_owner_id,reason,requested_at) VALUES ('ENQ-C06','Marathi','pending',?,?,'Customer speaks Marathi only',?)").run(SE, SE, now - 5 * T); } catch (_) { /* optional */ }
  L('ENQ-C07', 'Kavya Rao', 'Rao Pickles (sample)', '9800100007', 'Bengaluru', 'Cup sealing machine', { created_at: now - 8 * T, status: 'assigned', owner_id: SE, assigned_at: now - 8 * T, sla_deadline: now - 4 * T, sla_hours: 4 });
  L('ENQ-C09', 'Older Record', 'Old Held Co (sample)', '9800100009', null, null, { created_at: now - 20 * DAY, details_missing: 1, details_missing_fields: 'product,city' });
  L('ENQ-C10', 'Nikhil Jain', 'Jain Namkeen (sample)', '9800100010', 'Bengaluru', 'VFFS machine', { created_at: now - 2 * T, status: 'assigned', owner_id: SE, assigned_at: now - 2 * T + 60000, sla_deadline: now + 2 * H, sla_hours: 4 });
  L('ENQ-C11', 'Lakshmi Menon', 'Menon Masala (sample)', '9800100011', 'Bengaluru', 'Filling machine', { created_at: now - T, source: 'Google Ads', status: 'assigned', owner_id: SE, assigned_at: now - T + 60000, sla_deadline: now + 3 * H, sla_hours: 4 });
  // Assignment events: five automatic first assignments and one manual reassignment of ENQ-C06 (2 events, 1 enquiry).
  const AH = db.prepare("INSERT INTO assignment_history (lead_id, previous_owner_id, new_owner_id, state, reason, method, actor_id, created_at) VALUES (?, ?, ?, 'Karnataka', ?, ?, ?, ?)");
  ['ENQ-C05', 'ENQ-C06', 'ENQ-C07', 'ENQ-C10', 'ENQ-C11'].forEach((id) => AH.run(id, null, id === 'ENQ-C06' ? SE2 : SE, 'initial_assign', 'auto', null, db.prepare('SELECT assigned_at FROM leads WHERE id=?').get(id).assigned_at - (id === 'ENQ-C06' ? T : 0)));
  AH.run('ENQ-C06', SE2, SE, 'Customer asked for the Belagavi engineer (sample)', 'manual', users.admin, now - 4 * T);
  try {
    db.prepare("INSERT INTO enquiry_capture_failures (source,external_lead_id,fingerprint,payload_json,failure_reason,status,created_at,updated_at) VALUES ('Google Ads','GA-77812','fp-c1',?,'The phone number has too few digits','pending',?,?)")
      .run(JSON.stringify({ name: 'Harish M', company: 'Harish Oils (sample)', phone: '98001', state: 'Karnataka', city: 'Bengaluru' }), now - 6 * H, now - 6 * H);
  } catch (_) { /* optional */ }
  // A dealer with one pending duplicate check and one open message to Inside Sales.
  db.prepare("INSERT INTO dealers (id, name, type, status, state, contact_person, email, phone, created_at) VALUES ('DLR-C1','Sahyadri Packaging Partners (sample)','dealer','active','Karnataka','Sample Contact','sahyadri@sample.test','9800200001',?)").run(now - 90 * DAY);
  db.prepare("INSERT INTO dealer_enquiry_claims (id, dealer_id, payload, matched_lead_id, matched_on, status, created_by, created_at) VALUES ('DCL-0001','DLR-C1',?,'ENQ-C08','phone','pending',?,?)")
    .run(JSON.stringify({ company: 'Iyer Spices (sample)', name: 'Meena Iyer', phone: '9800100008', city: 'Mysuru', state: 'Karnataka', product: 'Cup sealing machine' }), users.admin, now - DAY);
  const DLU = Number(db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at, availability_status, dealer_id) VALUES ('Sahyadri Login (sample)','sahyadri.login@sample.test','x','staff','dealer','self_leads_only','Karnataka','Karnataka',1,0,?,'Active','DLR-C1')").run(now).lastInsertRowid);
  db.prepare("INSERT INTO dealer_messages (dealer_id, entity_type, entity_id, kind, body, from_dealer, author_id, status, created_at) VALUES ('DLR-C1','enquiry','DCL-0001','question','Can you confirm whether this customer is already with Technopac?',1,?,'open',?)").run(DLU, now - 20 * H);
  return { IS, IT, SE, SE2, DLU, now };
}

module.exports = { seed, H, DAY };
