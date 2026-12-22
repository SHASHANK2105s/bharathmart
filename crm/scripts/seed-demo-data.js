'use strict';

/**
 * DEMO data for checking the panels on a DEVELOPMENT database (owner request, 24 Oct 2026). Everything is in Karnataka
 * and clearly marked: ids contain "DEMO" (ENQ-DEMO-01, QT-DEMO-01 ...), demo people are named "DEMO ...".
 *
 *   node scripts/seed-demo-data.js           add the demo data (skips if it is already there)
 *   node scripts/seed-demo-data.js --reset   remove the previous demo rows, then add them again (dates move to today)
 *   node scripts/seed-demo-data.js --remove  remove the demo rows only
 *
 * Safety: refuses NODE_ENV=production; full backup next to the database first; only rows whose id / email contains
 * DEMO are ever removed. Needs the test accounts (node scripts/create-test-accounts.js) to exist first. Demo-only ids
 * never affect the next real ENQ-/QT-/ORD- numbers (the id generator ignores non-numeric suffixes).
 */

const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');

const ROOT = path.join(__dirname, '..');
try { process.loadEnvFile(path.join(ROOT, '.env')); } catch (_) { /* no .env */ }
// 25 Nov 2026: allowed on a hosted DEMO site only (DEMO_SITE=1, scripts/demo-site-start.js).
if (String(process.env.NODE_ENV || '').toLowerCase() === 'production' && process.env.DEMO_SITE !== '1') { console.error('Refusing to run: NODE_ENV is production.'); process.exit(1); }
const DB_PATH = path.resolve(process.env.DATABASE_PATH || process.env.DB_PATH || path.join(ROOT, 'db', 'technopac.db'));
const MODE = process.argv.includes('--remove') ? 'remove' : process.argv.includes('--reset') ? 'reset' : 'add';
// --without-today: only the classic demo set (test/demo-data-e2e.test.js checks its exact figures); the "today" scenario
// (fresh leads, follow-ups, payment follow-ups for today) is added by default and checked by test/demo-today-scenario-verification.js.
const WITH_TODAY = !process.argv.includes('--without-today');
const STATE = 'Karnataka';
const DAY = 86400000; const H = 3600000; const IST = 5.5 * H;

async function main() {
  if (!fs.existsSync(DB_PATH)) { console.error(`Database not found: ${DB_PATH}`); process.exit(1); }
  const db = new Database(DB_PATH);
  db.pragma('busy_timeout = 10000');
  const backupDir = path.join(path.dirname(DB_PATH), 'backups'); fs.mkdirSync(backupDir, { recursive: true });
  const backupFile = path.join(backupDir, `before-demo-data-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
  await db.backup(backupFile); console.log(`Backup written: ${backupFile}`);

  const cols = new Map();
  const colsOf = (t) => { if (!cols.has(t)) { try { cols.set(t, new Set(db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name))); } catch (_) { cols.set(t, new Set()); } } return cols.get(t); };
  const has = (t) => colsOf(t).size > 0;
  // Insert only the columns that exist in this database (older / newer schemas both work).
  const insert = (t, row) => { const c = colsOf(t); const keys = Object.keys(row).filter((k) => c.has(k) && row[k] !== undefined); if (!keys.length) return null; return db.prepare(`INSERT INTO ${t} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`).run(...keys.map((k) => row[k])).lastInsertRowid; };
  const user = (email) => db.prepare('SELECT * FROM users WHERE lower(email) = ?').get(email);

  // ---------------------------------------------------------------- remove (DEMO rows only)
  function removeDemo() {
    db.pragma('foreign_keys = OFF');
    if (colsOf('users').has('dealer_id')) db.prepare("UPDATE users SET dealer_id = 'DLR-TEST-01' WHERE lower(email) = 'dealer@technopac.test' AND dealer_id LIKE 'DLR-DEMO-%'").run();
    const like = (t, col, pat) => { if (has(t) && colsOf(t).has(col)) db.prepare(`DELETE FROM ${t} WHERE ${col} LIKE ?`).run(pat); };
    like('dealer_requests', 'dealer_id', 'DLR-DEMO-%');
    db.transaction(() => {
      for (const t of ['lead_actions', 'assignment_history', 'notifications', 'lead_duplicate_flags', 'telephony_calls', 'technical_data']) like(t, 'lead_id', 'ENQ-DEMO-%');
      // 1 Dec 2026 "today" scenario: payment plans, factory visits and feedback of the demo rows.
      like('order_payment_plan', 'order_id', 'ORD-DEMO-%'); like('factory_visits', 'lead_id', 'ENQ-DEMO-%'); like('staff_feedback', 'message', '[DEMO]%');
      like('lead_duplicate_flags', 'matched_lead_id', 'ENQ-DEMO-%');
      like('tasks', 'id', 'TSK-DEMO-%'); like('tasks', 'lead_id', 'ENQ-DEMO-%');
      for (const t of ['quotation_items', 'quotation_discount_approvals', 'quotation_files', 'quotation_sends']) like(t, 'quotation_id', 'QT-DEMO-%');
      like('quotations', 'id', 'QT-DEMO-%');
      for (const t of ['order_payments', 'payment_reports', 'order_approval_stages', 'production_jobs', 'production_job_stages', 'production_materials', 'production_qc_records', 'production_issues', 'production_change_requests', 'production_documents']) like(t, 'order_id', 'ORD-DEMO-%');
      like('orders', 'id', 'ORD-DEMO-%'); like('field_expenses', 'id', 'EXP-DEMO-%'); like('dealers', 'id', 'DLR-DEMO-%');
      like('service_visits', 'id', 'SV-DEMO-%'); like('field_route_stops', 'route_plan_id', 'RP-DEMO-%'); like('field_route_plans', 'id', 'RP-DEMO-%');
      like('telephony_calls', 'id', 'CALL-DEMO-%'); like('leads', 'id', 'ENQ-DEMO-%');
      like('goods_receipt_lines', 'grn_id', 'GRN-DEMO-%'); like('goods_receipts', 'po_id', 'PO-DEMO-%'); like('purchase_order_lines', 'po_id', 'PO-DEMO-%'); like('purchase_orders', 'id', 'PO-DEMO-%');
      like('purchase_request_lines', 'pr_id', 'PR-DEMO-%'); like('purchase_requests', 'id', 'PR-DEMO-%'); like('vendors', 'id', 'VEN-DEMO-%');
      like('marketing_spend_logs', 'campaign_id', 'MKT-DEMO-%'); like('marketing_content_calendar', 'id', 'MCC-DEMO-%'); like('marketing_lead_quality', 'lead_id', 'ENQ-DEMO-%');
      if (has('leads') && colsOf('leads').has('campaign_id')) db.prepare("UPDATE leads SET campaign_id = NULL WHERE campaign_id LIKE 'MKT-DEMO-%'").run();
      like('marketing_campaigns', 'id', 'MKT-DEMO-%');
      like('spare_part_requests', 'id', 'SPR-DEMO-%'); like('service_complaints', 'id', 'SC-DEMO-%'); like('audit_logs', 'entity_id', 'SC-DEMO-%');
      like('amc_renewal_reminders', 'amc_id', 'AMC-DEMO-%'); like('amc', 'id', 'AMC-DEMO-%'); like('warranties', 'id', 'WAR-DEMO-%'); like('machines', 'id', 'MCH-DEMO-%');
      like('stock_movements', 'part_id', 'SP-DEMO-%'); like('spare_parts', 'id', 'SP-DEMO-%');
      const demoUsers = db.prepare("SELECT id FROM users WHERE email LIKE 'demo.%@technopac.test'").all().map((u) => u.id);
      for (const id of demoUsers) {
        for (const [t, c] of [['user_targets', 'user_id'], ['employee_leaves', 'user_id'], ['attendance', 'user_id']]) if (has(t)) db.prepare(`DELETE FROM ${t} WHERE ${c} = ?`).run(id);
      }
      const se = user('salesengineer@technopac.test'); if (se && has('user_targets')) db.prepare('DELETE FROM user_targets WHERE user_id = ? AND month = ?').run(se.id, monthNow());
    })();
    db.pragma('foreign_keys = ON');
  }
  const monthNow = () => new Date(Date.now() + IST).toISOString().slice(0, 7);

  if (MODE !== 'add') { removeDemo(); console.log('Previous demo rows removed.'); }
  if (MODE === 'remove') { db.close(); return; }
  if (db.prepare("SELECT id FROM leads WHERE id = 'ENQ-DEMO-01'").get()) { console.log('Demo data is already present. Use --reset to recreate it with fresh dates.'); db.close(); return; }

  // ---------------------------------------------------------------- people
  const sh = user('statehead@technopac.test'); const sm = user('salesmanager@technopac.test'); const se0 = user('salesengineer@technopac.test');
  const acc = user('accounts@technopac.test'); const desk = user('insidesales@technopac.test');
  if (!sh || !sm || !se0 || !acc) { console.error('Run node scripts/create-test-accounts.js first (the demo data uses those accounts).'); process.exit(1); }
  const now = Date.now(); const today = new Date(now + IST).toISOString().slice(0, 10); const month = today.slice(0, 7);
  const branch = db.prepare('SELECT id FROM branches WHERE lower(trim(branch_name)) = lower(?) LIMIT 1').get(STATE);
  const DEMO_PW = process.env.TEST_ACCOUNTS_PASSWORD && String(process.env.TEST_ACCOUNTS_PASSWORD).length >= 8 ? String(process.env.TEST_ACCOUNTS_PASSWORD) : 'Test@1234';
  const hash = bcrypt.hashSync(DEMO_PW, 10);
  const mkSE = (key, name, active) => {
    const email = `demo.${key}@technopac.test`; const ex = user(email);
    if (ex) { db.prepare('UPDATE users SET is_active = ?, manager_id = ? WHERE id = ?').run(active ? 1 : 0, sm.id, ex.id); return ex.id; }
    return insert('users', { name, email, password_hash: hash, role: 'staff', tier: 'sales_engineer', access_scope: 'self_leads_only', state: STATE, branch: STATE, branch_id: branch ? branch.id : null, manager_id: sm.id, is_active: active ? 1 : 0, must_change_password: 0, mfa_required: 0, account_status: active ? 'active' : 'deactivated', employee_code: `DEMO-${key.toUpperCase()}`, created_at: now });
  };
  db.prepare('UPDATE users SET manager_id = ? WHERE id = ?').run(sm.id, se0.id);
  const SE = [se0.id, mkSE('sneha', 'DEMO Sneha R', true), mkSE('arjun', 'DEMO Arjun M', true), mkSE('priya', 'DEMO Priya S', true)];
  const LEFT = mkSE('former', 'DEMO Former Engineer', false);
  // 1 Dec 2026: base city (nearest-salesman assignment) and languages (language hand-over), only where still blank.
  {
    const uc = colsOf('users');
    [['Bengaluru', 'English, Hindi, Kannada'], ['Mysuru', 'English, Kannada, Tamil'], ['Hubballi', 'English, Hindi, Kannada, Marathi'], ['Mangaluru', 'English, Kannada, Malayalam, Konkani, Tulu']]
      .forEach(([city, langs], i) => {
        if (uc.has('base_city')) db.prepare("UPDATE users SET base_city = ? WHERE id = ? AND COALESCE(trim(base_city), '') = ''").run(city, SE[i]);
        if (uc.has('languages')) db.prepare("UPDATE users SET languages = ? WHERE id = ? AND COALESCE(trim(languages), '') = ''").run(langs, SE[i]);
      });
  }
  const ON_LEAVE = SE[3];

  const t = (daysAgo, hour = 11) => { const d = new Date(now + IST - daysAgo * DAY).toISOString().slice(0, 10); return Date.parse(`${d}T00:00:00Z`) - IST + hour * H; };
  const dayIso = (daysFromToday) => new Date(now + IST + daysFromToday * DAY).toISOString().slice(0, 10);

  const skipped = [];
  db.transaction(() => {
    // ---------------------------------------------------------------- dealers
    [['DLR-DEMO-01', 'DEMO Shree Traders', 'Rajesh', '9845800101', 'active', SE[0]], ['DLR-DEMO-02', 'DEMO Karnataka Packaging', 'Suresh', '9845800102', 'active', SE[1]], ['DLR-DEMO-03', 'DEMO Agro Machines Distributors', 'Manoj', '9845800103', 'inactive', SE[2]]]
      .forEach(([id, name, cp, ph, status, rep]) => insert('dealers', { id, name, type: 'dealer', contact_person: cp, phone: ph, state: STATE, branch: STATE, branch_id: branch ? branch.id : null, status, assigned_sales_rep_id: rep, created_at: now }));
    // The test dealer login (dealer@technopac.test) works as DEMO Shree Traders while the demo data is loaded.
    if (colsOf('users').has('dealer_id')) db.prepare("UPDATE users SET dealer_id = 'DLR-DEMO-01' WHERE lower(email) = 'dealer@technopac.test'").run();

    // ---------------------------------------------------------------- enquiries
    // [no, company, contact, city, source, product, status, owner, daysAgo, priority, contacted?, slaOverdue?, dealer, disposition]
    const L = [
      [1, 'DEMO Kaveri Foods Pvt Ltd', 'Ravi', 'Bengaluru', 'Website', 'Pouch Packing Machine', 'quoted', SE[0], 20, 'high', true],
      [2, 'DEMO Sri Lakshmi Industries', 'Suma', 'Mysuru', 'IndiaMART', 'Filling Machine', 'contacted', SE[1], 6, 'medium', true],
      [3, 'DEMO Himalayan Agro', 'Anil', 'Hubli', 'JustDial', 'Multi-Track Machine', 'quoted', SE[2], 15, 'high', true],
      [4, 'DEMO Global Packs', 'Kiran', 'Mangaluru', 'TradeIndia', 'Carton Sealing Machine', 'quoted', SE[3], 12, 'medium', true],
      [5, 'DEMO GreenTech Industries', 'Gopal', 'Bengaluru', 'Direct', 'Labeling Machine', 'won', SE[0], 30, 'low', true],
      [6, 'DEMO Venkatesh Foods', 'Venkat', 'Mysuru', 'Referral', 'Spare Parts', 'contacted', SE[1], 4, 'medium', true],
      [7, 'DEMO Shree Traders Customer', 'Mahesh', 'Hubli', 'Website', 'Pouch Packing Machine', 'assigned', SE[2], 2, 'high', false, true, 'DLR-DEMO-01'],
      [8, 'DEMO Karnataka Packaging Co', 'Ramesh', 'Mangaluru', 'IndiaMART', 'Filling Machine', 'quoted', SE[3], 9, null, true],
      [9, 'DEMO Agro Machines Distributors Client', 'Prakash', 'Bengaluru', 'JustDial', 'Multi-Track Machine', 'won', SE[1], 25, 'high', true],
      [10, 'DEMO Industrial Solutions', 'Naveen', 'Hubli', 'Referral', 'Carton Sealing Machine', 'lost', SE[2], 18, 'low', true, false, null, 'price_too_high'],
      [11, 'DEMO Coastal Spices', 'Fathima', 'Mangaluru', 'Website', 'Pouch Packing Machine', 'new', null, 0, null, false],
      [12, 'DEMO Mysore Sandal Snacks', 'Lokesh', 'Mysuru', 'IndiaMART', 'Pouch Packing Machine', 'new', null, 1, null, false, true],
      [13, 'DEMO Bengaluru Beverages', 'Deepa', 'Bengaluru', 'TradeIndia', 'Filling Machine', 'assigned', SE[0], 1, 'medium', false, true],
      [14, 'DEMO Hubli Grains', 'Shankar', 'Hubli', 'Direct', 'Multi-Track Machine', 'contacted', SE[2], 7, null, true],
      [15, 'DEMO Udupi Dairy', 'Harish', 'Mangaluru', 'Website', 'Filling Machine', 'quoted', SE[3], 10, 'high', true],
      [16, 'DEMO Royal Pickles', 'Asha', 'Mysuru', 'Referral', 'Labeling Machine', 'lost', SE[1], 22, null, true, false, null, 'went_with_competitor'],
      [17, 'DEMO Nandi Foods', 'Raghu', 'Bengaluru', 'JustDial', 'Pouch Packing Machine', 'won', SE[0], 35, 'medium', true],
      [18, 'DEMO Malnad Coffee Works', 'Pooja', 'Hubli', 'Website', 'Pouch Packing Machine', 'assigned', LEFT, 5, 'high', false, true],
      [19, 'DEMO Coorg Honey', 'Bopanna', 'Mysuru', 'IndiaMART', 'Filling Machine', 'contacted', LEFT, 8, null, true],
      [20, 'DEMO Deccan Chemicals', 'Imran', 'Bengaluru', 'TradeIndia', 'Filling Machine', 'contacted', SE[3], 3, 'medium', true],
      [21, 'DEMO Tunga Rice Mills', 'Vinod', 'Hubli', 'Referral', 'Carton Sealing Machine', 'new', null, 0, null, false],
      [22, 'DEMO Belagavi Sweets', 'Kavya', 'Hubli', 'Website', 'Pouch Packing Machine', 'assigned', SE[1], 0, null, false],
      [23, 'DEMO Karwar Seafoods', 'Joseph', 'Mangaluru', 'Direct', 'Pouch Packing Machine', 'contacted', SE[0], 11, 'low', true],
      [24, 'DEMO Shimoga Areca', 'Sunil', 'Mysuru', 'JustDial', 'Multi-Track Machine', 'quoted', SE[2], 13, 'medium', true],
    ];
    const id = (n) => `ENQ-DEMO-${String(n).padStart(2, '0')}`;
    for (const [n, company, contact, city, source, product, status, owner, days, prio, contacted, slaOver, dealer, disp] of L) {
      const created = t(days, 9 + (n % 7));
      insert('leads', { id: id(n), name: contact, company, phone: `98458${String(n).padStart(5, '0')}`, email: `demo${n}@example.com`, state: STATE, city, branch: STATE, branch_id: branch ? branch.id : null, source, product, status, owner_id: owner, priority: prio, dealer_id: dealer || null,
        created_at: created, assigned_at: owner ? created + H : null, sla_hours: owner ? 4 : null, sla_deadline: owner ? (slaOver ? now - 2 * H : created + 4 * H + (contacted ? 0 : 2 * DAY)) : null,
        sla_breached: slaOver ? 1 : 0, first_contacted_at: contacted ? created + 2 * H : null, disposition: disp || null, disposition_updated_at: disp ? created + 3 * DAY : null });
    }
    // A possible duplicate: same phone as ENQ-DEMO-02.
    if (!has('lead_duplicate_flags')) skipped.push('possible duplicate (open the CRM once, then run --reset)');
    else insert('lead_duplicate_flags', { lead_id: id(22), matched_lead_id: id(2), match_on: 'phone', status: 'open', created_at: now - H });

    // ---------------------------------------------------------------- activity (calls, visits, meetings, WhatsApp)
    const act = (n, uid, type, notes, daysAgo, hour, gps, disposition) => insert('lead_actions', { lead_id: id(n), user_id: uid, type, notes, disposition: disposition || null, gps_lat: gps ? 12.97 : null, gps_lng: gps ? 77.59 : null, created_at: Math.min(t(daysAgo, hour), now - 60000) });
    // Calls made today with their saved outcome (Team Status counts calls by outcome).
    const callNow = (n, uid, minsAgo, disposition, label, remark) => insert('lead_actions', { lead_id: id(n), user_id: uid, type: 'call', notes: `${label} — ${remark}`, disposition, created_at: now - minsAgo * 60000 });
    callNow(1, SE[0], 200, 'interested', 'Interested', 'Wants the revised quotation'); callNow(13, SE[0], 150, 'no_answer', 'No Answer', 'Rang out');
    callNow(23, SE[0], 90, 'callback', 'Callback Scheduled', 'Call after 5 pm'); callNow(2, SE[1], 160, 'quote_required', 'Quote Required', 'Needs price for 2 machines');
    callNow(6, SE[1], 120, 'not_reachable', 'Not Reachable', 'Switched off'); callNow(3, SE[2], 45, 'interested', 'Interested', 'Plant visit next week');
    act(1, SE[0], 'call', 'Discussed quotation and next steps', 0, 10); act(2, SE[1], 'visit', 'Product demo completed at customer site', 0, 11, true);
    act(3, SE[2], 'call', 'Follow-up on pricing discussion', 0, 12); act(4, SE[3], 'meeting', 'Technical discussion with team', 1, 15);
    act(6, SE[1], 'call', 'Follow-up on pending payment', 1, 16); act(14, SE[2], 'visit', 'Site visit and machine requirement', 1, 11, true);
    act(20, SE[3], 'call', 'Intro call, sent brochure', 2, 10); act(23, SE[0], 'whatsapp', 'Shared brochure on WhatsApp', 2, 12);
    act(8, SE[3], 'visit', 'Layout check at plant', 3, 14, true); act(15, SE[3], 'call', 'Asked for revised price', 4, 10);
    act(24, SE[2], 'meeting', 'Commercial meeting', 5, 15); act(19, LEFT, 'call', 'First call', 8, 10);

    // Phone-system calls: one answered (with duration) and one missed inbound for the enquiry desk.
    if (has('telephony_calls')) {
      insert('telephony_calls', { id: 'CALL-DEMO-01', lead_id: id(1), salesperson_id: SE[0], direction: 'outbound', provider: 'unconfigured', caller_number: '08000000000', recipient_number: '9845800001', status: 'completed', started_at: t(0, 10) - 3 * 60000, duration_seconds: 420, created_at: now, updated_at: now });
      insert('telephony_calls', { id: 'CALL-DEMO-02', lead_id: null, salesperson_id: desk ? desk.id : SE[0], direction: 'inbound', provider: 'unconfigured', caller_number: '9845800011', recipient_number: '08000000000', status: 'missed', started_at: now - 40 * 60000, duration_seconds: 0, created_at: now, updated_at: now });
    }

    // ---------------------------------------------------------------- follow-ups / tasks
    const task = (k, n, type, owner, dueDays, status, nextAction) => insert('tasks', { id: `TSK-DEMO-${String(k).padStart(2, '0')}`, lead_id: id(n), type, owner_id: owner, due_date: dayIso(dueDays), next_action: nextAction || null, status, completed_at: status === 'completed' ? now - H : null, created_at: now - DAY });
    task(1, 3, 'Follow-up Call', SE[2], -1, 'open', 'Call on pricing'); task(2, 2, 'Send Quotation', SE[1], 0, 'open', 'Send quotation');
    task(3, 13, 'Follow-up Call', SE[0], 0, 'open', 'Call back'); task(4, 4, 'Customer Visit', SE[3], 1, 'open', 'Plant visit');
    task(5, 15, 'Quotation Follow-up', SE[3], 2, 'open', 'Await customer reply'); task(6, 6, 'Follow-up Call', SE[1], -3, 'open', 'Payment follow-up');
    task(7, 20, 'Demo', SE[3], 4, 'open', 'Product demo'); task(8, 1, 'Send revised quotation', SE[0], -1, 'completed');
    task(9, 18, 'Follow-up Call', LEFT, -2, 'open', 'Call back');

    try { const qc0 = colsOf('quotations'); if (qc0.size && !qc0.has('approval_rule')) { db.exec('ALTER TABLE quotations ADD COLUMN approval_rule TEXT'); cols.delete('quotations'); } } catch (_) { /* optional */ }
    // ---------------------------------------------------------------- quotations (+ one line item each)
    const quote = (k, n, by, price, disc, status, approval, tier, extra = {}) => {
      const gross = price; const dAmt = Math.round(gross * disc / 100); const net = gross - dAmt; const gst = Math.round(net * 0.18);
      const qid = `QT-DEMO-${String(k).padStart(2, '0')}`; const created = t(extra.daysAgo ?? 2, 12);
      insert('quotations', { id: qid, lead_id: id(n), item: extra.item || 'Pouch Packing Machine', amount: String(gross), valid_till: dayIso(30), status, created_by: by, approval_status: approval, required_approver_tier: tier, current_approver_tier: tier, approval_rule: approval === 'pending' && tier === 'state_head' ? 'state_head' : null, approval_reason: approval === 'pending' ? 'Margin/discount threshold approval request' : null,
        gross_amount: gross, discount_pct: disc, discount_amount: dAmt, net_amount: net, gst_pct: 18, gst_amount: gst, total_amount: net + gst, discount_reason: disc > 3 ? 'Competitor offer' : null,
        customer_response: extra.response || null, customer_response_at: extra.response ? now - H : null, version: 1, version_number: 1, created_at: created, updated_at: created });
      if (has('quotation_items')) insert('quotation_items', { quotation_id: qid, line_number: 1, item_name: extra.item || 'Pouch Packing Machine', quantity: 1, unit_price: price, gross_amount: gross, discount_pct: disc, discount_amount: dAmt, net_amount: net, created_at: created });
      return qid;
    };
    quote(1, 1, SE[0], 500000, 6, 'draft', 'pending', 'state_head');                                          // State Head can decide
    quote(2, 3, SE[2], 3000000, 6, 'draft', 'pending', 'sales_head', { item: 'Multi-Track Machine' });      // high value -> Sales Head
    quote(3, 4, SE[3], 420000, 2, 'sent', 'not_required', null, { item: 'Carton Sealing Machine' });
    quote(4, 8, SE[3], 350000, 5, 'viewed', 'approved', 'state_head', { item: 'Filling Machine', response: 'Viewed' });
    quote(5, 15, SE[3], 380000, 4, 'sent', 'pending', 'state_head', { item: 'Filling Machine' });
    quote(6, 10, SE[2], 600000, 2, 'rejected', 'not_required', null, { item: 'Carton Sealing Machine', response: 'Price too high', daysAgo: 12 });
    quote(7, 5, SE[0], 900000, 3, 'won', 'not_required', null, { item: 'Labeling Machine', daysAgo: 20 });
    quote(8, 24, SE[2], 750000, 2, 'sent', 'not_required', null, { item: 'Multi-Track Machine', response: 'Asked for changes' });

    // ---------------------------------------------------------------- orders (+ payments, a report to verify, a credit hold)
    const order = (k, n, qid, amount, daysAgo, f = {}) => insert('orders', { id: `ORD-DEMO-${String(k).padStart(2, '0')}`, lead_id: id(n), quote_id: qid, item: f.item || 'Pouch Packing Machine', amount: String(amount), order_date: t(daysAgo, 13),
      confirmation_status: 'confirmed', stage: f.stage || 'Order Received', agreed_delivery_date: f.delivery ? now + f.delivery * DAY : null, installation_scheduled_date: f.installOn ? now + f.installOn * DAY : null, production_status: f.production || 'pending', dispatch_status: f.dispatch || 'pending', installation_status: f.install || 'pending', credit_hold: f.hold ? 1 : 0, credit_hold_reason: f.hold ? 'Balance overdue for 40 days' : null, credit_hold_by: f.hold ? acc.id : null, credit_hold_at: f.hold ? now - DAY : null });
    order(1, 5, 'QT-DEMO-07', 1062000, 18, { item: 'Labeling Machine', production: 'complete', dispatch: 'dispatched', stage: 'Installation', install: 'scheduled', installOn: 2 });
    order(2, 9, null, 2250000, 10, { item: 'Multi-Track Machine', production: 'in_progress', stage: 'Production & Dispatch', delivery: 20 });
    order(3, 17, null, 680000, 42, { production: 'in_progress', hold: true, stage: 'Production & Dispatch', delivery: 3 });
    order(4, 5, null, 145000, 3, { item: 'Spare Parts' });
    const pay = (k, amount, daysAgo, method, ref) => insert('order_payments', { order_id: `ORD-DEMO-${String(k).padStart(2, '0')}`, amount: String(amount), type: 'advance', payment_method: method, reference_number: ref, payment_date: t(daysAgo, 12), recorded_by: acc.id, created_at: t(daysAgo, 12) });
    pay(1, 1062000, 15, 'RTGS', 'DEMO-UTR-001'); pay(2, 675000, 9, 'NEFT', 'DEMO-UTR-002'); pay(3, 200000, 40, 'Cheque', 'DEMO-CHQ-003');
    if (!has('payment_reports')) skipped.push('payment to verify (open the CRM once, then run --reset)');
    else insert('payment_reports', { order_id: 'ORD-DEMO-04', amount: 50000, payment_date: t(1, 12), payment_method: 'UPI', reference_number: 'DEMO-UPI-004', status: 'pending', reported_by: SE[0], reported_at: now - 5 * H });

    // ---------------------------------------------------------------- production (Production panel)
    // ORD-DEMO-04 waits for technical clearance; ORD-DEMO-02 is in production with a short servo drive, an open
    // shortage and a technical change awaiting approval; ORD-DEMO-03 passed QC and is ready to dispatch; ORD-DEMO-01 is
    // dispatched with installation scheduled. No price or value is involved.
    const prodUser = user('production@technopac.test');
    const APPROVAL_ITEMS = ['technical_questionnaire', 'layout_approval', 'drawing_approval', 'machine_approval', 'utility_confirmation', 'customer_signoff', 'engineering_freeze'];
    if (has('order_approval_stages')) {
      for (const k of ['01', '02', '03']) for (const item of APPROVAL_ITEMS) insert('order_approval_stages', { order_id: `ORD-DEMO-${k}`, item, status: 'approved', approved_by: prodUser ? prodUser.id : null, approved_at: now - 8 * DAY, updated_at: now - 8 * DAY });
      insert('order_approval_stages', { order_id: 'ORD-DEMO-04', item: 'technical_questionnaire', status: 'approved', approved_by: prodUser ? prodUser.id : null, approved_at: now - DAY, updated_at: now - DAY });
      insert('order_approval_stages', { order_id: 'ORD-DEMO-04', item: 'machine_approval', status: 'submitted', submitted_by: prodUser ? prodUser.id : null, submitted_at: now - 5 * H, updated_at: now - 5 * H });
    }
    if (!has('production_jobs')) skipped.push('production jobs (open the Production panel once, then run --reset)');
    else {
      const P = prodUser ? prodUser.id : null;
      const stage = (o, st, status, daysAgo, notes) => insert('production_job_stages', { order_id: o, stage: st, status, notes: notes || null, started_at: now - (daysAgo + 1) * DAY, done_at: ['done', 'not_required'].includes(status) ? now - daysAgo * DAY : null, done_by: ['done', 'not_required'].includes(status) ? P : null, updated_by: P, updated_at: now - daysAgo * DAY });
      insert('production_jobs', { order_id: 'ORD-DEMO-02', status: 'in_progress', planned_start: now - 8 * DAY, target_date: now + 18 * DAY, started_at: now - 8 * DAY, notes: 'Two-lane multi-track, 45 PPM', updated_by: P, updated_at: now - H, created_at: now - 8 * DAY });
      stage('ORD-DEMO-02', 'material', 'done', 5); stage('ORD-DEMO-02', 'fabrication', 'done', 2); stage('ORD-DEMO-02', 'assembly', 'in_progress', 0);
      const mat = (code, desc, qty, unit, status, notes) => insert('production_materials', { order_id: 'ORD-DEMO-02', item_code: code, description: desc, qty, unit, status, notes: notes || null, created_by: P, created_at: now - 7 * DAY, updated_by: P, updated_at: now - DAY });
      mat('SS304-2MM', 'SS 304 sheet 2 mm', 120, 'kg', 'issued'); mat('PLC-S7', 'PLC with 7" HMI', 1, 'nos', 'received');
      mat('SRV-1KW', 'Servo drive 1 kW', 2, 'nos', 'short', 'Supplier lead time 10 days'); const pnuLine = mat('PNU-KIT', 'Pneumatic kit', 1, 'set', 'ordered', 'On PO-DEMO-01, expected in 2 days');
      insert('production_issues', { order_id: 'ORD-DEMO-02', type: 'shortage', description: 'Servo drives not in stock; supplier quotes 10 days', impact_days: 3, status: 'open', raised_by: P, raised_at: now - DAY });
      insert('production_change_requests', { order_id: 'ORD-DEMO-02', title: 'Add a reject bin', description: 'Customer asked for a pneumatic reject bin after the weigher', reason: 'Requested at layout review', commercial_impact: 1, customer_approval: 'received', status: 'pending', requested_by: P || SE[0], requested_at: now - 6 * H });
      insert('production_jobs', { order_id: 'ORD-DEMO-03', status: 'completed', planned_start: now - 30 * DAY, target_date: now + 2 * DAY, started_at: now - 30 * DAY, completed_at: now - DAY, updated_by: P, updated_at: now - DAY, created_at: now - 30 * DAY });
      ['material', 'fabrication', 'assembly', 'testing', 'qc', 'dispatch_ready'].forEach((st, i) => stage('ORD-DEMO-03', st, 'done', 12 - i * 2));
      insert('production_qc_records', { order_id: 'ORD-DEMO-03', kind: 'fat', result: 'pass', notes: '40 PPM for 2 hours with customer film', tested_at: now - 5 * DAY, recorded_by: P, created_at: now - 5 * DAY });
      // ---------------------------------------------------------------- purchase & stores (Purchase / Stores panel)
      // The pneumatic kit for ORD-DEMO-02 is on PO-DEMO-01 (sent, due in 2 days); the servo drive is still a shortage for
      // Purchase to request; two stores items are low and a request for one waits for the Purchase Head's approval.
      if (has('vendors') && has('purchase_orders')) {
        const pur = user('purchase@technopac.test'); const head = user('purchasehead@technopac.test');
        const PU = pur ? pur.id : (P || SE[0]);
        insert('vendors', { id: 'VEN-DEMO-01', name: 'DEMO Pneumatics India Pvt Ltd', contact_person: 'Sanjay', phone: '9845700001', gstin: '29AABCP1234Q1Z2', city: 'Bengaluru', state: STATE, categories: 'Pneumatic kits, cylinders', lead_time_days: 7, status: 'active', created_by: PU, created_at: now - 20 * DAY, updated_at: now - 20 * DAY });
        insert('vendors', { id: 'VEN-DEMO-02', name: 'DEMO Drive Systems', contact_person: 'Mohan', phone: '9845700002', gstin: '29AABCD5678R1Z3', city: 'Mysuru', state: STATE, categories: 'Servo drives, motors', lead_time_days: 10, status: 'active', created_by: PU, created_at: now - 20 * DAY, updated_at: now - 20 * DAY });
        insert('purchase_requests', { id: 'PR-DEMO-01', status: 'ordered', source: 'production', order_id: 'ORD-DEMO-02', needed_by: now + 3 * DAY, requested_by: PU, requested_at: now - 4 * DAY, submitted_at: now - 4 * DAY, decided_by: head ? head.id : null, decided_at: now - 3 * DAY, decision_note: 'Approved', updated_at: now - 3 * DAY });
        const prl = insert('purchase_request_lines', { pr_id: 'PR-DEMO-01', item_code: 'PNU-KIT', description: 'Pneumatic kit', qty: 1, unit: 'set', material_id: pnuLine });
        insert('purchase_orders', { id: 'PO-DEMO-01', pr_id: 'PR-DEMO-01', vendor_id: 'VEN-DEMO-01', status: 'sent', expected_date: now + 2 * DAY, created_by: PU, created_at: now - 3 * DAY, submitted_at: now - 3 * DAY, decided_by: head ? head.id : null, decided_at: now - 3 * DAY + H, sent_at: now - 2 * DAY, sent_by: PU, updated_at: now - 2 * DAY });
        insert('purchase_order_lines', { po_id: 'PO-DEMO-01', pr_line_id: prl, item_code: 'PNU-KIT', description: 'Pneumatic kit', qty: 1, unit: 'set', unit_price: 42000 });
        const part = (id, name, sku, unit, stockQty, reorder) => { insert('spare_parts', { id, name, sku, unit, stock_qty: stockQty, reorder_level: reorder, created_at: now - 30 * DAY }); if (stockQty) insert('stock_movements', { part_id: id, type: 'opening', qty: stockQty, balance_after: stockQty, ref_type: 'manual', notes: 'Opening stock', created_by: PU, created_at: now - 30 * DAY }); };
        part('SP-DEMO-01', 'DEMO Seal kit (pouch machine)', 'DEMO-SK-01', 'set', 2, 5); part('SP-DEMO-02', 'DEMO Heater element 400 W', 'DEMO-HE-400', 'nos', 10, 4); part('SP-DEMO-03', 'DEMO Teflon tape 25 mm', 'DEMO-TT-25', 'roll', 0, 10);
        insert('purchase_requests', { id: 'PR-DEMO-02', status: 'submitted', source: 'reorder', needed_by: now + 7 * DAY, reason: 'Stock at or below the reorder level', requested_by: PU, requested_at: now - 5 * H, submitted_at: now - 5 * H, updated_at: now - 5 * H });
        insert('purchase_request_lines', { pr_id: 'PR-DEMO-02', part_id: 'SP-DEMO-03', item_code: 'DEMO-TT-25', description: 'DEMO Teflon tape 25 mm', qty: 20, unit: 'roll' });
      } else skipped.push('purchase demo (open the Purchase / Stores panel once, then run --reset)');
      insert('production_qc_records', { order_id: 'ORD-DEMO-03', kind: 'qc_inspection', result: 'pass', notes: 'Guards, earthing and labels checked', tested_at: now - 3 * DAY, recorded_by: P, created_at: now - 3 * DAY });
    }

    // ---------------------------------------------------------------- service (Service Desk, AMC Desk)
    // Two installed machines: the GreenTech labeller (warranty active, AMC-DEMO-01 renews in 25 days, one visit done, one
    // overdue, one due) and the Nandi Foods pouch machine (warranty ends in 45 days, no AMC: AMC-eligible). Tickets: a new
    // urgent one waiting for an engineer, one past its SLA, one resolved waiting for the customer's confirmation, one in
    // progress; a spare-part request waits for the Service Manager.
    const svcEng = user('serviceengineer@technopac.test'); const svcSup = user('support@technopac.test');
    if (has('machines') && has('service_complaints')) {
      const ENG = svcEng ? svcEng.id : null; const LOG = svcSup ? svcSup.id : SE[0];
      insert('machines', { id: 'MCH-DEMO-01', serial_number: 'DEMO-LB-0001', model_name: 'Labeling Machine LB-200', customer_lead_id: id(5), order_id: 'ORD-DEMO-01', status: 'active', created_at: now - 15 * DAY, updated_at: now - 15 * DAY });
      insert('machines', { id: 'MCH-DEMO-02', serial_number: 'DEMO-PP-0002', model_name: 'Pouch Packing Machine PPM-300', customer_lead_id: id(17), order_id: 'ORD-DEMO-03', status: 'active', created_at: now - 320 * DAY, updated_at: now - 320 * DAY });
      insert('warranties', { id: 'WAR-DEMO-01', machine_id: 'MCH-DEMO-01', start_date: now - 15 * DAY, end_date: now + 350 * DAY, status: 'Active', source: 'Standard 12-month warranty', created_at: now - 15 * DAY, updated_at: now - 15 * DAY });
      insert('warranties', { id: 'WAR-DEMO-02', machine_id: 'MCH-DEMO-02', start_date: now - 320 * DAY, end_date: now + 45 * DAY, status: 'Active', source: 'Standard 12-month warranty', created_at: now - 320 * DAY, updated_at: now - 320 * DAY });
      insert('amc', { id: 'AMC-DEMO-01', order_id: 'ORD-DEMO-01', lead_id: id(5), item: 'Labeling Machine LB-200', start_date: now - 340 * DAY, expiry_date: now + 25 * DAY, visits_per_year: 4, status: 'active' });
      const sv = (k, d, status, done) => insert('service_visits', { id: `SV-DEMO-${k}`, amc_id: 'AMC-DEMO-01', lead_id: id(5), item: 'Labeling Machine LB-200', scheduled_date: dayIso(d), owner_id: ENG, status, check_out_at: done ? now + d * DAY : null, visit_started_at: done ? now + d * DAY - 2 * H : null, machine_id: 'MCH-DEMO-01', created_at: now - 300 * DAY, updated_at: now - DAY });
      sv(11, -12, 'completed', true); sv(12, -3, 'upcoming', false); sv(13, 8, 'upcoming', false);
      const sc = (k, f) => insert('service_complaints', { id: `SC-DEMO-0${k}`, name: f.contact, phone: f.phone, company: f.company, source: f.source || 'Phone Call', product: f.product, machine_serial_number: f.serial, machine_id: f.machine, state: STATE, city: f.city, branch: STATE, branch_id: branch ? branch.id : null, complaint: f.complaint, priority: f.priority, status: f.status, owner_id: f.owner || null, lead_id: f.lead, logged_by: LOG, assigned_at: f.owner ? now - f.hours * H + H : null, sla_started_at: f.owner ? now - f.hours * H + H : null, sla_due_at: f.sla || null, visit_scheduled_date: f.visit || null, problem_cause: f.cause || null, action_taken: f.action || null, resolution_notes: f.resolution || null, resolved_at: f.status === 'resolved' ? now - 5 * H : null, assignment_failure_reason: f.owner ? null : f.reason || null, created_at: now - f.hours * H, updated_at: now - H });
      sc(1, { contact: 'Gopal', phone: '9845800005', company: 'DEMO GreenTech Industries', product: 'Labeling Machine LB-200', serial: 'DEMO-LB-0001', machine: 'MCH-DEMO-01', city: 'Bengaluru', complaint: 'Labels skewing at high speed', priority: 'urgent', status: 'new', lead: id(5), hours: 2, reason: 'Waiting for the Service Manager to assign' });
      sc(2, { contact: 'Gopal', phone: '9845800005', company: 'DEMO GreenTech Industries', product: 'Labeling Machine LB-200', serial: 'DEMO-LB-0001', machine: 'MCH-DEMO-01', city: 'Bengaluru', complaint: 'Sensor not detecting bottles', priority: 'high', status: 'assigned', owner: ENG, lead: id(5), hours: 30, sla: now - 2 * H });
      sc(3, { contact: 'Raghu', phone: '9845800017', company: 'DEMO Nandi Foods', product: 'Pouch Packing Machine PPM-300', serial: 'DEMO-PP-0002', machine: 'MCH-DEMO-02', city: 'Bengaluru', complaint: 'Sealing jaw temperature unstable', priority: 'normal', status: 'resolved', owner: ENG, lead: id(17), hours: 50, cause: 'Loose thermocouple', action: 'Thermocouple refitted, temperature stable at 180 C', resolution: 'Machine running 40 PPM' });
      sc(4, { contact: 'Raghu', phone: '9845800017', company: 'DEMO Nandi Foods', product: 'Pouch Packing Machine PPM-300', serial: 'DEMO-PP-0002', machine: 'MCH-DEMO-02', city: 'Bengaluru', complaint: 'Film tracking drifting to one side', priority: 'normal', status: 'in_progress', owner: ENG, lead: id(17), hours: 6, sla: now + 20 * H, visit: dayIso(0) });
      if (has('spare_part_requests') && db.prepare("SELECT id FROM spare_parts WHERE id = 'SP-DEMO-02'").get() && ENG) insert('spare_part_requests', { id: 'SPR-DEMO-01', part_id: 'SP-DEMO-02', qty: 2, requested_by: ENG, status: 'pending', notes: 'Heater elements for the labeller tunnel', service_complaint_id: 'SC-DEMO-02', created_at: now - 3 * H });
    } else skipped.push('service demo (machines / service tables missing)');

    // ---------------------------------------------------------------- marketing (Marketing panels)
    // A live Google Ads campaign (approved 75,000, spent 41,000) that brought four of the demo enquiries; a trade-show
    // request waiting for the manager's approval; a reel assigned to the executive waiting for review, an approved post
    // scheduled for tomorrow; one enquiry flagged as poor quality.
    const mktMgr = user('marketing@technopac.test'); const mktExe = user('marketingexec@technopac.test');
    if (has('marketing_campaigns') && mktMgr && mktExe) {
      const camp = (cid, f) => insert('marketing_campaigns', { id: cid, title: f.title, channel: f.channel, campaign_type: f.type, target_product: f.product, target_audience: 'Food processors in Karnataka', objective: f.objective, state: STATE, budget: f.budget, approved_budget: f.approved || null, actual_spend: f.spent || 0, expected_leads: f.expected, utm_campaign: cid.toLowerCase(), start_date: dayIso(f.start), end_date: dayIso(f.end), status: f.status, requested_by: mktExe.id, decided_by: f.approved ? mktMgr.id : null, decided_at: f.approved ? now - 20 * DAY : null, decision_notes: f.approved ? 'Approved for the festive quarter' : null, activated_at: f.status === 'active' ? now - 18 * DAY : null, activated_by: f.status === 'active' ? mktMgr.id : null, created_at: now - 22 * DAY });
      camp('MKT-DEMO-01', { title: 'DEMO Festive pouch machine Google Ads', channel: 'Google Ads', type: 'lead_generation', product: 'Pouch Packing Machine', objective: '40 enquiries for pouch machines', budget: 80000, approved: 75000, spent: 41000, expected: 40, start: -18, end: 12, status: 'active' });
      camp('MKT-DEMO-02', { title: 'DEMO Food Expo Bengaluru stall', channel: 'Trade Show', type: 'exhibition', product: 'Filling Machine', objective: 'Meet 150 processors at the expo', budget: 150000, expected: 25, start: 20, end: 23, status: 'requested' });
      if (has('marketing_spend_logs')) [[25000, -15, 'Search ads week 1-2'], [16000, -5, 'Search ads week 3']].forEach(([amount, d0, desc]) => insert('marketing_spend_logs', { campaign_id: 'MKT-DEMO-01', amount, spend_date: dayIso(d0), description: desc, logged_by: mktExe.id, created_at: now + d0 * DAY }));
      if (colsOf('leads').has('campaign_id')) db.prepare(`UPDATE leads SET campaign_id = 'MKT-DEMO-01' WHERE id IN (?, ?, ?, ?)`).run(id(1), id(7), id(12), id(17));
      if (has('marketing_content_calendar')) {
        const cc = (k, f) => insert('marketing_content_calendar', { id: `MCC-DEMO-0${k}`, campaign_id: 'MKT-DEMO-01', title: f.title, channel: f.channel, content_type: f.type, copy_text: f.copy, scheduled_at: new Date(now + f.when * DAY).toISOString().slice(0, 16), owner_id: mktExe.id, reviewer_id: mktMgr.id, status: f.status, submitted_at: f.status !== 'draft' ? now - 3 * H : null, reviewed_at: f.status === 'approved' ? now - H : null, created_at: now - DAY, updated_at: now - H });
        cc(1, { title: 'DEMO Reel: pouch machine at 60 PPM', channel: 'Social Media', type: 'video', copy: '30-second reel showing the speed and seal quality', when: 2, status: 'pending_approval' });
        cc(2, { title: 'DEMO Post: festive offer on servicing', channel: 'Social Media', type: 'post', copy: 'Book an AMC this Diwali', when: 1, status: 'approved' });
      }
      try { require('../services/marketing-desk'); } catch (_) { /* table is created by the server; insert below is guarded */ }
      if (has('marketing_lead_quality')) insert('marketing_lead_quality', { lead_id: id(12), quality: 'poor', note: 'Student project enquiry, not a buyer', flagged_by: mktExe.id, flagged_at: now - 2 * H });
    } else skipped.push('marketing demo (run node scripts/create-test-accounts.js, then --reset)');

    // ---------------------------------------------------------------- expenses, targets, leave, attendance
    const exp = (k, uid, daysAgo, cat, amount, notes, status) => insert('field_expenses', { id: `EXP-DEMO-${String(k).padStart(2, '0')}`, user_id: uid, visit_date: dayIso(-daysAgo), category: cat, amount, notes, status, approved_by: status === 'approved' ? sh.id : null, approved_at: status === 'approved' ? now - DAY : null, created_at: t(daysAgo, 18) });
    exp(1, SE[0], 0, 'Travel', 1200, 'Bus to Mysuru for demo', 'pending'); exp(2, SE[1], 1, 'Fuel', 850, 'Fuel for customer visits', 'pending');
    exp(3, SE[2], 2, 'Client Meeting', 2200, 'Lunch with Himalayan Agro', 'approved'); exp(4, SE[3], 3, 'Lodging', 2500, 'Stay at Mangaluru', 'approved');
    exp(5, SE[0], 5, 'Travel', 640, 'Auto fares', 'rejected');
    for (const [uid, target] of [[SE[0], 2500000], [SE[1], 2000000], [SE[2], 1800000]]) {
      if (has('user_targets')) insert('user_targets', { user_id: uid, month, target_revenue: target, created_by: sh.id, created_at: now, updated_at: now });
    }
    if (has('employee_leaves')) insert('employee_leaves', { user_id: ON_LEAVE, leave_type: 'Casual', start_date: today, end_date: today, days_count: 1, reason: 'Family function', status: 'approved', applied_at: now - 3 * DAY, decided_by: sh.id, decided_at: now - 2 * DAY });
    // A realistic day for the Team Status board (times relative to now, so never in the future):
    //  SE[0] active, a tea break and a lunch break that ran 13 min over;  SE[1] on lunch break for 25 min;
    //  SE[2] on a call right now;  Inside Sales logged in and already logged out.
    const M = 60000;
    const day = (uid, checkIn, breaks, status, checkOut) => {
      if (!has('attendance')) return;
      db.prepare('DELETE FROM attendance WHERE user_id = ? AND work_date = ?').run(uid, today);
      insert('attendance', { user_id: uid, work_date: today, check_in_at: checkIn, check_out_at: checkOut || null, status, breaks: JSON.stringify(breaks), created_at: checkIn });
    };
    day(SE[0], now - 300 * M, [{ start: now - 240 * M, end: now - 225 * M, type: 'Tea Break', duration_minutes: 15 }, { start: now - 120 * M, end: now - 62 * M, type: 'Lunch', duration_minutes: 45 }], 'checked_in');
    day(SE[1], now - 270 * M, [{ start: now - 25 * M, end: null, type: 'Lunch', duration_minutes: 45 }], 'on_break');
    day(SE[2], now - 180 * M, [], 'checked_in');
    if (desk) day(desk.id, now - 360 * M, [{ start: now - 200 * M, end: now - 185 * M, type: 'Tea Break', duration_minutes: 15 }], 'checked_out', now - 20 * M);
    db.prepare("UPDATE users SET availability_status = 'Active', break_type = NULL, break_started_at = NULL WHERE id IN (?, ?)").run(SE[0], SE[2]);
    db.prepare("UPDATE users SET availability_status = 'On Break', break_type = 'Lunch', break_started_at = ? WHERE id = ?").run(now - 25 * M, SE[1]);
    // Field visits: TEST Sales Engineer finished one visit this morning (40 min, GPS) and is at a customer now; their
    // route plan for today has 3 stops.
    if (has('service_visits')) {
      insert('service_visits', { id: 'SV-DEMO-01', lead_id: id(23), item: 'Customer site visit', scheduled_date: today, owner_id: SE[0], status: 'completed', visit_type: 'sales_field', purpose: 'Machine demo', visit_started_at: now - 150 * M, check_out_at: now - 110 * M, gps_lat: 12.87, gps_lng: 74.84, created_at: now - 150 * M });
      insert('service_visits', { id: 'SV-DEMO-02', lead_id: id(1), item: 'Customer site visit', scheduled_date: today, owner_id: SE[0], status: 'in_progress', visit_type: 'sales_field', purpose: 'Commercial discussion', visit_started_at: now - 20 * M, gps_lat: 12.97, gps_lng: 77.59, created_at: now - 20 * M });
      db.prepare("UPDATE attendance SET breaks = ? WHERE user_id = ? AND work_date = ?").run(JSON.stringify([{ start: now - 240 * M, end: now - 225 * M, type: 'Tea Break', duration_minutes: 15 }, { start: now - 100 * M, end: now - 42 * M, type: 'Lunch', duration_minutes: 45 }]), SE[0], today);
    }
    if (has('field_route_plans') && has('field_route_stops')) {
      insert('field_route_plans', { id: 'RP-DEMO-01', route_date: today, owner_id: SE[0], created_by: SE[0], status: 'planned', created_at: now - 300 * M, updated_at: now - 300 * M });
      [[1, id(23), 'DEMO Karwar Seafoods'], [2, id(1), 'DEMO Kaveri Foods Pvt Ltd'], [3, id(13), 'DEMO Bengaluru Beverages']].forEach(([n, lead, name]) => insert('field_route_stops', { route_plan_id: 'RP-DEMO-01', sequence_no: n, lead_id: lead, customer_name: name, purpose: 'Customer visit', status: 'planned', created_at: now - 300 * M, updated_at: now - 300 * M }));
    }
    // ---------------------------------------------------------------- "today" scenario (1 Dec 2026)
    // So every My Day box and the newer features have something to show for TEST Sales Engineer (salesengineer@):
    //   Fresh leads (assigned today) x2, Follow-ups set for today x2 (one with the requirement + TIDS on file),
    //   a quotation follow-up, Payment follow-ups (an instalment due today and one promised for today), a quotation above
    //   the salesman's 3% waiting for the State Head, a quotation with a 3-instalment payment plan, a staff feedback.
    if (WITH_TODAY) {
      // Columns / tables the server adds at start-up, created here too so a fresh database gets the whole scenario.
      try { const qc = colsOf('quotations'); if (qc.size && !qc.has('approval_rule')) db.exec('ALTER TABLE quotations ADD COLUMN approval_rule TEXT'); if (qc.size && !qc.has('payment_plan')) db.exec('ALTER TABLE quotations ADD COLUMN payment_plan TEXT'); cols.delete('quotations'); } catch (_) { /* optional */ }
      try { const tc = colsOf('technical_data'); if (tc.size && !tc.has('machine_requirement')) db.exec('ALTER TABLE technical_data ADD COLUMN machine_requirement TEXT'); cols.delete('technical_data'); } catch (_) { /* optional */ }
      try { db.exec(`CREATE TABLE IF NOT EXISTS staff_feedback (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, user_name TEXT, user_tier TEXT, state TEXT, topic TEXT NOT NULL, message TEXT NOT NULL, rating INTEGER, status TEXT NOT NULL DEFAULT 'new', reply TEXT, replied_by INTEGER, replied_at INTEGER, created_at INTEGER NOT NULL)`); cols.delete('staff_feedback'); } catch (_) { /* optional */ }
      const se = SE[0]; const at = (h, m = 0) => { const d = new Date(now + IST); d.setUTCHours(h, m, 0, 0); return d.getTime() - IST; };
      // A time later today when there is time left, else already due a little while ago - always today, never tomorrow.
      const todayAt = (h, minsAgo) => (at(h) > now ? at(h) : Math.max(at(0, 5), now - minsAgo * 60000));
      const lead = (n, f) => insert('leads', { id: `ENQ-DEMO-T${n}`, name: f.name, company: f.company, phone: f.phone, source: f.source || 'Website', product: f.product, state: STATE, city: f.city, branch: STATE,
        branch_id: branch ? branch.id : null, status: f.status, owner_id: se, assigned_at: f.assigned || (f.contacted ? f.contacted - DAY : now - 2 * H), created_at: f.created || (f.contacted ? f.contacted - 2 * DAY : now - 2 * H), first_contacted_at: f.contacted || null,
        disposition: f.disposition || null, callback_at: f.callback || null, priority: 'medium', notes: f.notes || null, sla_hours: 4, sla_deadline: (f.assigned || (f.contacted ? f.contacted - DAY : now - 2 * H)) + 4 * H });
      // 3 Dec 2026 (State Head QA): an enquiry contacted weeks ago is created before that (its order used to predate it).
      lead(1, { name: 'DEMO Today Lead One', company: 'DEMO Hosur Spices', phone: '9845801101', product: 'Pouch Packing Machine', city: 'Bengaluru', status: 'assigned', assigned: now - 50 * 60000, created: now - 55 * 60000, source: 'IndiaMART' });
      lead(2, { name: 'DEMO Today Lead Two', company: 'DEMO Mandya Jaggery', phone: '9845801102', product: 'Bagging Machine', city: 'Mandya', status: 'assigned', assigned: now - 20 * 60000, created: now - 25 * 60000, source: 'Website' });
      lead(3, { name: 'DEMO Follow-up Req', company: 'DEMO Tiptur Coconut', phone: '9845801103', product: 'Pouch Packing Machine', city: 'Tiptur', status: 'contacted', contacted: now - 2 * DAY, disposition: 'interested', callback: todayAt(16, 40) });
      lead(4, { name: 'DEMO Follow-up Plain', company: 'DEMO Hassan Pickles', phone: '9845801104', product: 'Filling Machine', city: 'Hassan', status: 'contacted', contacted: now - DAY, disposition: 'callback', callback: todayAt(18, 15) });
      lead(5, { name: 'DEMO Quote Follow', company: 'DEMO Udupi Cashew', phone: '9845801105', product: 'Vacuum Packing Machine', city: 'Udupi', status: 'quoted', contacted: now - 3 * DAY, disposition: 'quote_required' });
      lead(6, { name: 'DEMO Instalment Today', company: 'DEMO Belagavi Foods', phone: '9845801106', product: 'Pouch Packing Machine', city: 'Belagavi', status: 'won', contacted: now - 30 * DAY });
      lead(7, { name: 'DEMO Promise Today', company: 'DEMO Davangere Mills', phone: '9845801107', product: 'Bagging Machine', city: 'Davangere', status: 'won', contacted: now - 40 * DAY });
      lead(8, { name: 'DEMO Approval Lead', company: 'DEMO Kolar Dairy', phone: '9845801108', product: 'Filling Machine', city: 'Kolar', status: 'contacted', contacted: now - DAY, disposition: 'quote_required' });
      // the requirement taken on the first call (step-by-step questions + TIDS details)
      if (has('technical_data')) {
        const req = { product_name: 'Desiccated coconut powder', product_type: 'powder', nature: ['free_flowing'], pack_sizes: [{ size: 500, unit: 'g' }, { size: 1, unit: 'kg' }], pack_size: 500, pack_unit: 'g',
          output_value: 1000, output_unit: 'kg_day', shift_hours: 8, pack_material: 'laminate_roll', pack_style: 'pouch', extras: ['nitrogen', 'coder'], model_asked: 'CBS V 910 NF', budget: 650000,
          sample_details: 'bulk density 0.45 g/cc', application_scope: 'trial with their sample at our factory', sealing: 'Rotary heat sealer, zig-zag cutter', electrical_detail: '415 V 3-phase, 4.5 kW',
          air_detail: '6 bar, 12 CFM', nitrogen: 'yes', plant_layout: 'Floor 6 x 4 m, ceiling 3.5 m', timeline: 'Dispatch within 6 weeks', notes: 'Printed film with photo mark', saved_at: now - 2 * DAY, saved_by: se };
        insert('technical_data', { lead_id: 'ENQ-DEMO-T3', machine_requirement: JSON.stringify(req), product_sample_details: 'Desiccated coconut powder - Powder - bulk density 0.45 g/cc', filling_range: '500 g, 1 kg per pack',
          capacity_requirement: '1000 kg/day (8 h/day)', electrical_spec: '415 V 3-phase, 4.5 kW', compressed_air: '6 bar, 12 CFM', nitrogen_flushing: 'Yes', pouch_type: 'Pillow / centre-seal pouch',
          sealing_type: 'Rotary heat sealer, zig-zag cutter', plant_layout_note: 'Floor 6 x 4 m, ceiling 3.5 m', budget_timeline: 'Budget ₹6,50,000 · Delivery: Dispatch within 6 weeks',
          application_study: 'trial with their sample at our factory', requirement_form: 'Printed film with photo mark', status: 'draft', updated_at: now - 2 * DAY, updated_by: se, created_at: now - 2 * DAY });
      }
      // quotation sent yesterday + its follow-up call today
      const qT = (k, n, price, disc, status, approval, tier, extra = {}) => {
        const gross = price; const dAmt = Math.round(gross * disc / 100); const net = gross - dAmt; const gst = Math.round(net * 0.18); const qid = `QT-DEMO-T${k}`; const created = extra.created || now - DAY;
        insert('quotations', { id: qid, lead_id: `ENQ-DEMO-T${n}`, item: extra.item || 'Pouch Packing Machine', amount: String(net + gst), valid_till: dayIso(30), status, created_by: se, approval_status: approval,
          required_approver_tier: tier, current_approver_tier: tier, approval_rule: tier === 'state_head' ? 'state_head' : null, approval_reason: approval === 'pending' ? `Discount ${disc}% is above the salesman's 3%: the State Head decides` : null,
          product_code: null, base_selling_price: price, quantity: 1, gross_amount: gross, discount_pct: disc, discount_amount: dAmt, net_amount: net, gst_pct: 18, gst_amount: gst, total_amount: net + gst,
          discount_reason: disc > 0 ? 'Repeat customer, competitor offer' : null, payment_plan: extra.plan ? JSON.stringify(extra.plan) : null, last_sent_at: status === 'sent' ? created + H : null, sent_via: status === 'sent' ? 'WhatsApp' : null,
          version: 1, version_number: 1, created_at: created, updated_at: created });
        if (has('quotation_items')) insert('quotation_items', { quotation_id: qid, line_number: 1, item_name: extra.item || 'Pouch Packing Machine', quantity: 1, unit_price: price, gross_amount: gross, discount_pct: disc, discount_amount: dAmt, net_amount: net, created_at: created });
        return qid;
      };
      qT(5, 5, 480000, 2, 'sent', 'approved', null, { item: 'Vacuum Packing Machine', plan: [{ stage: 'advance', label: 'Advance with the purchase order', pct: 40 }, { stage: 'before_dispatch', label: 'Before dispatch', pct: 50 }, { stage: 'after_installation', label: 'After installation', pct: 10 }] });
      insert('tasks', { id: 'TSK-DEMO-T5', lead_id: 'ENQ-DEMO-T5', type: 'Quotation Follow-up', owner_id: se, due_date: today, due_at: todayAt(12, 20), next_action: 'Quotation QT-DEMO-T5 sent - call to check they received it',
        notes: 'Quotation QT-DEMO-T5 sent - call to check they received it', status: 'open', created_at: now - DAY });
      qT(8, 8, 520000, 5, 'draft', 'pending', 'state_head', { item: 'Filling Machine', created: now - 3 * H }); // above the 3%: with the State Head
      // payment follow-ups: one instalment due today, one overdue with the customer's promise for today
      const ord = (k, n, total, paid) => {
        insert('orders', { id: `ORD-DEMO-T${k}`, lead_id: `ENQ-DEMO-T${n}`, quote_id: null, item: 'Pouch Packing Machine', amount: String(total), order_date: now - 25 * DAY, confirmation_status: 'confirmed', stage: 'Production & Dispatch',
          production_status: 'in_progress', dispatch_status: 'pending', installation_status: 'pending', payment_status: 'partial', base_selling_price: Math.round(total / 1.18), quantity: 1, gross_amount: Math.round(total / 1.18),
          net_amount: Math.round(total / 1.18), gst_pct: 18, gst_amount: total - Math.round(total / 1.18), total_amount: total, created_at: now - 25 * DAY });
        insert('order_payments', { order_id: `ORD-DEMO-T${k}`, amount: String(paid), type: 'advance', payment_method: 'NEFT', reference_number: `DEMO-UTR-T${k}`, payment_date: now - 24 * DAY, recorded_by: acc.id, created_at: now - 24 * DAY });
      };
      ord(6, 6, 590000, 236000); ord(7, 7, 826000, 330400);
      if (has('order_payment_plan')) {
        const inst = (o, seq, label, amount, due, promise) => insert('order_payment_plan', { order_id: o, seq, label, amount, due_type: 'date', due_date: due, promise_date: promise || null, promise_note: promise ? 'Customer said he will pay today' : null, created_by: se, created_at: now - 24 * DAY });
        inst('ORD-DEMO-T6', 1, 'Advance', 236000, now - 25 * DAY); inst('ORD-DEMO-T6', 2, 'Before dispatch', 295000, todayAt(11, 60)); inst('ORD-DEMO-T6', 3, 'After installation', 59000, now + 30 * DAY);
        inst('ORD-DEMO-T7', 1, 'Advance', 330400, now - 35 * DAY); inst('ORD-DEMO-T7', 2, 'Before dispatch', 413000, now - 5 * DAY, todayAt(15, 30)); inst('ORD-DEMO-T7', 3, 'After installation', 82600, now + 25 * DAY);
      } else skipped.push('payment plans (open the CRM once, then run --reset)');
      // ---- more Sales Engineer cases (1 Dec 2026, owner: "test data in the Sales Engineer panel for every possibility")
      lead(9, { name: 'DEMO Ready To Send', company: 'DEMO Chitradurga Oils', phone: '9845801109', product: 'Filling Machine', city: 'Chitradurga', status: 'contacted', contacted: now - DAY, disposition: 'quote_required' });
      lead(10, { name: 'DEMO Accepted No PO', company: 'DEMO Shivamogga Snacks', phone: '9845801110', product: 'Pouch Packing Machine', city: 'Shivamogga', status: 'quoted', contacted: now - 6 * DAY, disposition: 'quote_required' });
      lead(11, { name: 'DEMO Custom Machine', company: 'DEMO Raichur Rice', phone: '9845801111', product: 'Bagging Machine', city: 'Raichur', status: 'contacted', contacted: now - DAY, disposition: 'quote_required' });
      lead(12, { name: 'DEMO Expired Quote', company: 'DEMO Bidar Dal Mills', phone: '9845801112', product: 'Pouch Packing Machine', city: 'Bidar', status: 'quoted', contacted: now - 45 * DAY, disposition: 'quote_required' });
      lead(13, { name: 'DEMO Fully Paid', company: 'DEMO Gadag Foods', phone: '9845801113', product: 'Pouch Packing Machine', city: 'Gadag', status: 'won', contacted: now - 60 * DAY });
      lead(14, { name: 'DEMO PO Received', company: 'DEMO Karwar Fisheries', phone: '9845801114', product: 'Vacuum Packing Machine', city: 'Karwar', status: 'won', contacted: now - 20 * DAY });
      lead(15, { name: 'DEMO Visit Tomorrow', company: 'DEMO Chikkamagaluru Coffee', phone: '9845801115', product: 'Pouch Packing Machine', city: 'Chikkamagaluru', status: 'contacted', contacted: now - DAY, disposition: 'interested' });
      // quotations in every state the salesman meets
      qT(9, 9, 410000, 2, 'draft', 'approved', null, { item: 'Filling Machine', created: now - 2 * H });                                   // within 3%: ready to send
      qT(10, 10, 560000, 0, 'accepted', 'not_required', null, { created: now - 5 * DAY, plan: [{ stage: 'advance', label: 'Advance with the purchase order', pct: 50 }, { stage: 'before_dispatch', label: 'Before dispatch', pct: 50 }] }); // accepted, PO awaited
      { const id11 = qT(11, 11, 690000, 0, 'draft', 'pending', 'state_head', { item: 'DEMO Custom double-head bagger (not in price list)', created: now - 90 * 60000 });
        try { db.prepare('UPDATE quotations SET review_requested = 1, approval_reason = ? WHERE id = ?').run('Custom machine: the State Head checks the price', id11); } catch (_) { /* column added at start-up */ } }
      qT(12, 12, 380000, 2, 'expired', 'not_required', null, { created: now - 40 * DAY });
      if (has('quotations')) try { db.prepare("UPDATE quotations SET valid_till = ? WHERE id = 'QT-DEMO-T12'").run(dayIso(-10)); } catch (_) { /* optional */ }
      // won orders: fully paid (offer AMC next) and one with the customer's PO received
      qT(13, 13, 650000, 0, 'won', 'not_required', null, { created: now - 50 * DAY });
      qT(14, 14, 720000, 0, 'won', 'not_required', null, { item: 'Vacuum Packing Machine', created: now - 18 * DAY });
      const won = (k, n, qid, total, f = {}) => insert('orders', { id: `ORD-DEMO-T${k}`, lead_id: `ENQ-DEMO-T${n}`, quote_id: qid, item: f.item || 'Pouch Packing Machine', amount: String(total), order_date: f.at || now - 45 * DAY,
        confirmation_status: 'confirmed', stage: f.stage || 'Installed', production_status: f.prod || 'complete', dispatch_status: f.disp || 'dispatched', installation_status: f.inst || 'completed', payment_status: f.pay || 'paid',
        installation_completed_at: f.inst === 'pending' ? null : now - 20 * DAY, customer_po_number: f.po || null, customer_po_date: f.po ? now - 16 * DAY : null, total_amount: total, gst_pct: 18, created_at: f.at || now - 45 * DAY });
      won(13, 13, 'QT-DEMO-T13', 767000);
      insert('order_payments', { order_id: 'ORD-DEMO-T13', amount: '767000', type: 'full', payment_method: 'RTGS', reference_number: 'DEMO-UTR-T13', payment_date: now - 40 * DAY, recorded_by: acc.id, created_at: now - 40 * DAY });
      won(14, 14, 'QT-DEMO-T14', 849600, { item: 'Vacuum Packing Machine', at: now - 16 * DAY, stage: 'Production & Dispatch', prod: 'in_progress', disp: 'pending', inst: 'pending', pay: 'partial', po: 'PO-DEMO-T14' });
      insert('order_payments', { order_id: 'ORD-DEMO-T14', amount: '424800', type: 'advance', payment_method: 'NEFT', reference_number: 'DEMO-UTR-T14', payment_date: now - 15 * DAY, recorded_by: acc.id, created_at: now - 15 * DAY });
      // AMC on the fully paid machine, expiring in 20 days (renewal due)
      if (has('amc')) insert('amc', { id: 'AMC-DEMO-T13', order_id: 'ORD-DEMO-T13', lead_id: 'ENQ-DEMO-T13', item: 'Pouch Packing Machine', start_date: now - 345 * DAY, expiry_date: now + 20 * DAY, visits_per_year: 4, status: 'active', amc_value: 62000, coverage: 'comprehensive', billing: 'yearly', created_by: se });
      // appointments: our salesman visits tomorrow 11:00 (shows "Booked"), the customer comes to the factory the day after
      if (has('service_visits')) insert('service_visits', { id: 'SV-DEMO-T15', lead_id: 'ENQ-DEMO-T15', item: 'Customer site visit', scheduled_date: dayIso(1), owner_id: se, status: 'scheduled', visit_type: 'sales_field', purpose: 'Machine demo', diagnosis_notes: 'Time: 11:00', created_at: now - H, updated_at: now - H });
      try {
        db.exec(`CREATE TABLE IF NOT EXISTS factory_visits (id TEXT PRIMARY KEY, lead_id TEXT NOT NULL, host_id INTEGER, visit_date TEXT NOT NULL, visit_time TEXT, purpose TEXT, visitors_count INTEGER, visitor_names TEXT, bring_sample INTEGER DEFAULT 0, notes TEXT, status TEXT NOT NULL DEFAULT 'scheduled', created_by INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER)`);
        const fc = db.prepare('PRAGMA table_info(factory_visits)').all().map((c) => c.name); if (!fc.includes('place')) db.exec("ALTER TABLE factory_visits ADD COLUMN place TEXT NOT NULL DEFAULT 'factory'"); cols.delete('factory_visits');
        insert('factory_visits', { id: 'FV-DEMO-T4', lead_id: 'ENQ-DEMO-T4', host_id: se, visit_date: dayIso(2), visit_time: '15:00', purpose: 'Trial with their product', visitors_count: 2, visitor_names: 'Owner and plant manager', bring_sample: 1, status: 'scheduled', place: 'factory', created_by: se, created_at: now - H, updated_at: now - H });
      } catch (_) { skipped.push('factory visit (open the CRM once, then run --reset)'); }
      if (has('staff_feedback')) insert('staff_feedback', { user_id: se, user_name: 'TEST Sales Engineer', user_tier: 'sales_engineer', state: STATE, topic: 'customer', message: '[DEMO] Customers in Hubballi ask for a Kannada brochure for the pouch machine', rating: 4, status: 'new', created_at: now - 3 * H });
    }

    if (has('telephony_calls')) insert('telephony_calls', { id: 'CALL-DEMO-03', lead_id: id(24), salesperson_id: SE[2], direction: 'outbound', provider: 'unconfigured', caller_number: '08000000000', recipient_number: '9845800024', status: 'answered', started_at: now - 3 * M, answered_at: now - 3 * M + 8000, duration_seconds: 0, created_at: now, updated_at: now });
  })();

  const count = (sql) => db.prepare(sql).get().n;
  console.log(`\nDemo data added (Karnataka):
  enquiries ${count("SELECT COUNT(*) AS n FROM leads WHERE id LIKE 'ENQ-DEMO-%'")}, quotations ${count("SELECT COUNT(*) AS n FROM quotations WHERE id LIKE 'QT-DEMO-%'")}, orders ${count("SELECT COUNT(*) AS n FROM orders WHERE id LIKE 'ORD-DEMO-%'")}, follow-ups ${count("SELECT COUNT(*) AS n FROM tasks WHERE id LIKE 'TSK-DEMO-%'")}, expenses ${count("SELECT COUNT(*) AS n FROM field_expenses WHERE id LIKE 'EXP-DEMO-%'")}, dealers ${count("SELECT COUNT(*) AS n FROM dealers WHERE id LIKE 'DLR-DEMO-%'")}
  demo Sales Engineers (same password as the test accounts): demo.sneha / demo.arjun / demo.priya (on leave today) @technopac.test; demo.former is inactive
${skipped.length ? `\n  skipped: ${skipped.join('; ')}` : ''}
\nTo undo: node scripts/seed-demo-data.js --remove   (or restore the backup above with the server stopped)`);
  db.close();
}

main().catch((e) => { console.error('Failed:', e.message); process.exit(1); });
