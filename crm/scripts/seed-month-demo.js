'use strict';
/**
 * "This month" DEMO data for demonstrations (owner request, 17 Nov 2026: "keep some demo data for testing and demo").
 * The older demo scripts put everything in Karnataka in late October, so every "this month" dashboard showed zeros.
 * This adds live-looking activity dated relative to NOW, across five states, so every panel has something to show:
 *   - enquiries in Karnataka (most, for the Karnataka State Head / Branch Head / Sales Manager test logins), Tamil Nadu,
 *     Kerala, Telangana and Maharashtra, spread over each state's salesmen;
 *   - fresh enquiries not called yet, calls logged today, call-backs due later today and overdue;
 *   - quotations sent this month; orders confirmed this month with verified payments, one payment waiting for Accounts;
 *   - "not interested" with the salesman's reason and remarks; two enquiries not answered 3 times in a row;
 *   - field visits today and one completed; monthly targets for the demo salesmen (only where none is set).
 *
 *   node scripts/seed-month-demo.js           add (skips if present)
 *   node scripts/seed-month-demo.js --reset   remove these rows, then add again with dates moved to now
 *   node scripts/seed-month-demo.js --remove  remove these rows only
 * Everything is marked DEMO: ids ENQ-DEMO-M.., QT-DEMO-M.., ORD-DEMO-M.., TSK-DEMO-M.., SV-DEMO-M.., and demo targets
 * carry last_revision_reason 'DEMO month data'. Safety: refuses NODE_ENV=production; full backup first; only these rows
 * are ever removed. Run `npm run demo:refresh` before a demo to refresh all demo data at once.
 */
const path = require('path'); const fs = require('fs');
const Database = require('better-sqlite3');
const ROOT = path.join(__dirname, '..');
try { process.loadEnvFile(path.join(ROOT, '.env')); } catch (_) { /* no .env */ }
if (String(process.env.NODE_ENV || '').toLowerCase() === 'production') { console.error('Refusing to run: NODE_ENV is production.'); process.exit(1); }
const DB_PATH = path.resolve(process.env.DATABASE_PATH || process.env.DB_PATH || path.join(ROOT, 'db', 'technopac.db'));
const MODE = process.argv.includes('--remove') ? 'remove' : process.argv.includes('--reset') ? 'reset' : 'add';
const H = 3600e3; const DAY = 24 * H; const IST = 5.5 * H;
const TARGET_TAG = 'DEMO month data';

const now = Date.now();
const dayStart = (ts) => { const d = new Date(ts + IST); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - IST; };
const today = dayStart(now);
const at = (daysAgo, hour, min = 0) => today - daysAgo * DAY + hour * H + min * 60e3; // IST clock time, N days ago
const ymd = (ts) => new Date(ts + IST).toISOString().slice(0, 10);
const month = ymd(now).slice(0, 7);
// The day of the month (so "this month" dates never fall in last month on the 1st or 2nd).
const dom = new Date(now + IST).getUTCDate();
const thisMonth = (daysAgo) => Math.min(daysAgo, Math.max(0, dom - 1));

// State -> salesmen (first found active by e-mail) and the city used for its customers.
const TEAMS = {
  Karnataka: { city: 'Bengaluru', emails: ['salesengineer@technopac.test', 'demo.sneha@technopac.test', 'demo.arjun@technopac.test', 'demo.priya@technopac.test'] },
  'Tamil Nadu': { city: 'Chennai', emails: ['sales.tamil.nadu@technopac.com', 'priya@technopac.com'] },
  Kerala: { city: 'Kochi', emails: ['sales.kerala@technopac.com', 'arjun@technopac.com'] },
  Telangana: { city: 'Hyderabad', emails: ['sales.telangana2@technopac.com', 'suresh@technopac.com'] },
  Maharashtra: { city: 'Pune', emails: ['nitin@technopac.com', 'se_b_test@technopac.com'] },
};
// [suffix, state, salesman index, customer, company, product, source, scenario, value (before GST)]
const LEADS = [
  ['M01', 'Karnataka', 0, 'Anand Rao', 'DEMO Namma Spices Pvt Ltd', 'Pouch Packing Machine', 'IndiaMART', 'fresh', 0],
  ['M02', 'Karnataka', 1, 'Deepika N', 'DEMO Coastal Cashews', 'Band Sealer (SS 304)', 'Website', 'fresh', 0],
  ['M03', 'Karnataka', 0, 'Mahesh Gowda', 'DEMO Mysuru Mills', 'Bagging Machine 25-50 kg', 'IndiaMART', 'called_today', 0],
  ['M04', 'Karnataka', 2, 'Kavitha S', 'DEMO Hubli Snacks', 'Capping Machine', 'Phone call', 'called_today', 0],
  ['M05', 'Karnataka', 0, 'Ravi Kumar', 'DEMO Udupi Foods', 'Labeling Machine', 'Website', 'cb_today', 0],
  ['M06', 'Karnataka', 3, 'Shobha R', 'DEMO Mangalore Bakery', 'Carton Sealer', 'TradeIndia', 'cb_today', 0],
  ['M07', 'Karnataka', 0, 'Prakash Hegde', 'DEMO Shivamogga Agro', 'Pouch Packing Machine', 'IndiaMART', 'cb_overdue', 0],
  ['M08', 'Karnataka', 1, 'Nagaraj B', 'DEMO Tumakuru Dairy', 'Milk Pouch Packing Machine', 'Dealer / Distributor', 'cb_overdue', 0],
  ['M09', 'Karnataka', 0, 'Sunita Rao', 'DEMO Bengaluru Beverages', 'Filling Machine', 'Website', 'quoted', 850000],
  ['M10', 'Karnataka', 2, 'Venkatesh P', 'DEMO Kolar Pickles', 'Pickle Jar Filling Line', 'IndiaMART', 'quoted', 1240000],
  ['M11', 'Karnataka', 0, 'Rekha M', 'DEMO Davangere Rice Mills', 'Bagging Machine 5-25 kg', 'Exhibition', 'won', 750000],
  ['M12', 'Karnataka', 3, 'Harish K', 'DEMO Belagavi Sugars', 'Bagging Machine 100 kg', 'Reference', 'won', 950000],
  ['M13', 'Karnataka', 1, 'Lakshmi V', 'DEMO Chikmagalur Coffee', 'Pouch Packing Machine', 'Website', 'won_report', 620000],
  ['M14', 'Karnataka', 2, 'Girish T', 'DEMO Hassan Oils', 'Oil Pouch Packing Machine', 'IndiaMART', 'ni', 0, 'Bought from another supplier', 'Bought a machine from a Coimbatore maker last week'],
  ['M15', 'Karnataka', 0, 'Pooja Shetty', 'DEMO Karwar Seafoods', 'Vacuum Sealer', 'IndiaMART', 'ni', 0, 'Price too high', 'Budget is under 1 lakh; our quote was 2.8 lakh'],
  ['M16', 'Karnataka', 0, 'Manjunath S', 'DEMO Raichur Pulses', 'Bag Stitching Machine', 'JustDial', 'noanswer3', 0],
  ['M17', 'Tamil Nadu', 0, 'Senthil Kumar', 'DEMO Madurai Masala', 'Pouch Packing Machine', 'IndiaMART', 'quoted', 680000],
  ['M18', 'Tamil Nadu', 1, 'Meena A', 'DEMO Coimbatore Mills', 'Carton Sealer', 'Website', 'won', 420000],
  ['M19', 'Tamil Nadu', 0, 'Karthik R', 'DEMO Salem Sago', 'Bagging Machine 25-50 kg', 'IndiaMART', 'fresh', 0],
  ['M20', 'Tamil Nadu', 1, 'Lavanya S', 'DEMO Trichy Snacks', 'Band Sealer (MS)', 'Phone call', 'ni', 0, 'No requirement now', 'Will plan next financial year'],
  ['M21', 'Kerala', 0, 'Joseph Mathew', 'DEMO Kochi Spices', 'Pouch Packing Machine', 'Website', 'quoted', 560000],
  ['M22', 'Kerala', 1, 'Anu Thomas', 'DEMO Thrissur Bakers', 'Capping Machine', 'IndiaMART', 'cb_today', 0],
  ['M23', 'Kerala', 0, 'Rahul Nair', 'DEMO Calicut Coconut', 'Oil Pouch Packing Machine', 'Dealer / Distributor', 'noanswer3', 0],
  ['M24', 'Telangana', 0, 'Srinivas Reddy', 'DEMO Hyderabad Foods', 'Filling Machine', 'IndiaMART', 'won', 880000],
  ['M25', 'Telangana', 1, 'Padma L', 'DEMO Warangal Chillies', 'Pouch Packing Machine', 'Website', 'cb_overdue', 0],
  ['M26', 'Telangana', 0, 'Ramesh G', 'DEMO Nizamabad Turmeric', 'Bagging Machine 5-25 kg', 'TradeIndia', 'quoted', 720000],
  ['M27', 'Maharashtra', 0, 'Sachin Patil', 'DEMO Pune Namkeen', 'Pouch Packing Machine', 'IndiaMART', 'quoted', 640000],
  ['M28', 'Maharashtra', 1, 'Neha Kulkarni', 'DEMO Nashik Grapes', 'Labeling Machine', 'Website', 'fresh', 0],
  ['M29', 'Maharashtra', 0, 'Amit Deshmukh', 'DEMO Nagpur Oranges', 'Carton Sealer', 'Exhibition', 'ni', 0, 'Bought from another supplier', 'Went with a local Pune vendor'],
];

async function main() {
  if (!fs.existsSync(DB_PATH)) { console.error(`Database not found: ${DB_PATH}`); process.exit(1); }
  const db = new Database(DB_PATH); db.pragma('busy_timeout = 10000');
  const backupDir = path.join(path.dirname(DB_PATH), 'backups'); fs.mkdirSync(backupDir, { recursive: true });
  const backupFile = path.join(backupDir, `before-month-demo-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
  await db.backup(backupFile); console.log(`Backup written: ${backupFile}`);

  const colCache = new Map();
  const cols = (t) => { if (!colCache.has(t)) { try { colCache.set(t, new Set(db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name))); } catch (_) { colCache.set(t, new Set()); } } return colCache.get(t); };
  const has = (t) => cols(t).size > 0;
  const insert = (t, row) => { const c = cols(t); const keys = Object.keys(row).filter((k) => c.has(k) && row[k] !== undefined); if (!keys.length) return null;
    return db.prepare(`INSERT INTO ${t} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map((k) => row[k])); };

  function remove() {
    const del = (t, col, pat) => { if (has(t) && cols(t).has(col)) db.prepare(`DELETE FROM ${t} WHERE ${col} LIKE ?`).run(pat); };
    db.transaction(() => {
      for (const t of ['lead_actions', 'lead_activity_events', 'assignment_history', 'notifications', 'tasks']) del(t, 'lead_id', 'ENQ-DEMO-M%');
      del('tasks', 'id', 'TSK-DEMO-M%');
      for (const t of ['order_payments', 'payment_reports']) del(t, 'order_id', 'ORD-DEMO-M%');
      del('orders', 'id', 'ORD-DEMO-M%');
      for (const t of ['quotation_items', 'quotation_sends']) del(t, 'quotation_id', 'QT-DEMO-M%');
      del('quotations', 'id', 'QT-DEMO-M%');
      del('service_visits', 'id', 'SV-DEMO-M%');
      del('leads', 'id', 'ENQ-DEMO-M%');
      if (has('user_targets')) db.prepare('DELETE FROM user_targets WHERE last_revision_reason = ?').run(TARGET_TAG);
    })();
  }

  if (MODE === 'remove' || MODE === 'reset') { remove(); console.log('Removed the previous "this month" demo rows.'); if (MODE === 'remove') { db.close(); return; } }
  if (db.prepare("SELECT 1 FROM leads WHERE id = 'ENQ-DEMO-M01'").get()) { console.log('Already present. Use --reset to refresh the dates.'); db.close(); return; }

  const userBy = new Map(db.prepare('SELECT id, name, email, state, is_active FROM users').all().map((u) => [String(u.email).toLowerCase(), u]));
  const fallback = userBy.get('salesengineer@technopac.test');
  const team = {}; for (const [state, t] of Object.entries(TEAMS)) team[state] = t.emails.map((e) => userBy.get(e)).filter((u) => u && u.is_active);
  const sm = (state, i) => { const list = team[state] && team[state].length ? team[state] : [fallback]; return list[i % list.length]; };
  let phone = 9900011000;
  const counts = { enquiries: 0, quotations: 0, orders: 0, payments: 0, visits: 0, targets: 0 };

  db.transaction(() => {
    for (const [suffix, state, idx, name, company, product, source, scenario, value, lossReason, lossRemark] of LEADS) {
      const owner = sm(state, idx); if (!owner) continue;
      const id = `ENQ-DEMO-${suffix}`; phone += 7;
      const created = { fresh: now - 2 * H, called_today: at(thisMonth(3), 10), cb_today: at(thisMonth(5), 11), cb_overdue: at(thisMonth(8), 12), quoted: at(thisMonth(10), 10),
        won: at(thisMonth(14), 11), won_report: at(thisMonth(12), 15), ni: at(thisMonth(9), 16), noanswer3: at(thisMonth(4), 9) }[scenario];
      const lead = { id, name, company, phone: String(phone), email: `${name.split(' ')[0].toLowerCase()}@demo-customer.test`, state, city: TEAMS[state].city, branch: state,
        product, source, owner_id: owner.id, created_at: created, assigned_at: created + 10 * 60e3, sla_hours: 4, status: 'assigned', updated_at: now };
      const call = (ts, disposition, notes, nextAt) => insert('lead_actions', { lead_id: id, user_id: owner.id, type: 'call', notes, created_at: ts, disposition, next_followup_at: nextAt || null });
      const followUp = (n, due, label) => insert('tasks', { id: `TSK-DEMO-${suffix}${n}`, lead_id: id, type: 'Follow-up Call', owner_id: owner.id, due_date: ymd(due), due_at: due, status: 'scheduled', created_at: now - H, notes: `Follow up: ${label}`, updated_at: now });

      if (scenario === 'fresh') { insert('leads', lead); counts.enquiries += 1; continue; } // assigned, not called yet
      if (scenario === 'called_today') {
        const cb = at(-1, 11); Object.assign(lead, { status: 'contacted', disposition: 'interested', first_contacted_at: at(0, 10, 15), disposition_updated_at: at(0, 10, 15), callback_at: cb });
        insert('leads', lead); call(at(0, 10, 15), 'interested', `Outgoing Call: Interested — Needs: ${product} | When: Within a month | Next: Send quotation`, cb); followUp(1, cb, 'Interested'); counts.enquiries += 1; continue;
      }
      if (scenario === 'cb_today') {
        const cb = Math.max(now + 2 * H, at(0, 16)); Object.assign(lead, { status: 'contacted', disposition: 'callback', first_contacted_at: created + 2 * H, disposition_updated_at: at(1, 15), callback_at: cb });
        insert('leads', lead); call(at(1, 15), 'callback', 'Outgoing Call: Busy now - call back later — In a meeting, asked to call this evening', cb); followUp(1, cb, 'Callback Scheduled'); counts.enquiries += 1; continue;
      }
      if (scenario === 'cb_overdue') {
        const cb = at(1, 11); Object.assign(lead, { status: 'contacted', disposition: 'interested', first_contacted_at: created + 3 * H, disposition_updated_at: at(3, 12), callback_at: cb });
        insert('leads', lead); call(at(3, 12), 'interested', `Outgoing Call: Interested — Needs: ${product} | Next: Send quotation`, cb);
        if (has('tasks')) { insert('tasks', { id: `TSK-DEMO-${suffix}1`, lead_id: id, type: 'Follow-up Call', owner_id: owner.id, due_date: ymd(cb), due_at: cb, status: 'overdue', created_at: at(3, 12), notes: 'Follow up: Interested', updated_at: now }); }
        counts.enquiries += 1; continue;
      }
      if (scenario === 'noanswer3') {
        const cb = Math.max(now + H, at(0, 17)); Object.assign(lead, { status: 'contacted', disposition: 'rnr', disposition_updated_at: at(0, 9, 30), callback_at: cb, no_connect_count: 3 });
        insert('leads', lead);
        call(at(2, 11), 'rnr', 'Outgoing Call: RNR (Ring No Response)', at(1, 10)); call(at(1, 10), 'busy_callback', 'Outgoing Call: Busy / call cut', at(0, 9, 30)); call(at(0, 9, 30), 'switched_off', 'Outgoing Call: Switched off', cb);
        followUp(1, cb, 'Switched Off'); counts.enquiries += 1; continue;
      }
      if (scenario === 'ni') {
        const when = at(thisMonth(2), 14); Object.assign(lead, { status: 'lost', disposition: 'not_interested', first_contacted_at: created + 2 * H, disposition_updated_at: when, callback_at: null });
        insert('leads', lead);
        const note = `Outgoing Call: Not Interested [Reason: ${lossReason}] — ${lossRemark}`;
        call(when, 'not_interested', note);
        if (has('lead_activity_events')) insert('lead_activity_events', { lead_id: id, event_type: 'customer_responded', user_id: owner.id, channel: 'Call', notes: note, metadata: JSON.stringify({ direction: 'Outgoing', disposition: 'not_interested', loss_reason: lossReason }), created_at: when });
        counts.enquiries += 1; continue;
      }
      // quoted / won / won_report: a quotation sent this month
      const gst = Math.round(value * 0.18); const total = value + gst;
      const sentAt = scenario === 'quoted' ? at(thisMonth(4), 12) : created + 2 * DAY;
      const qid = `QT-DEMO-${suffix}`;
      const won = scenario !== 'quoted';
      Object.assign(lead, { status: won ? 'won' : 'quoted', disposition: won ? 'interested' : 'quote_required', first_contacted_at: created + H, disposition_updated_at: sentAt,
        callback_at: won ? null : Math.max(now + 3 * H, at(-1, 11)) });
      insert('leads', lead); counts.enquiries += 1;
      call(created + H, 'quote_required', `Outgoing Call: Quote Required — Needs: ${product} | Next: Send quotation`, sentAt);
      insert('quotations', { id: qid, lead_id: id, item: product, amount: String(value), status: won ? 'won' : 'sent', sent_via: 'WhatsApp', created_at: sentAt - H, updated_at: won ? sentAt + 3 * DAY : sentAt,
        created_by: owner.id, approval_status: 'not_required', base_selling_price: value, quantity: 1, gross_amount: value, discount_pct: 0, discount_amount: 0, net_amount: value,
        gst_pct: 18, gst_amount: gst, total_amount: total, transaction_type: 'machine_quotation', valid_until: ymd(sentAt + 30 * DAY), next_followup_at: won ? null : lead.callback_at,
        customer_response: won ? 'accepted' : null, customer_response_at: won ? sentAt + 3 * DAY : null });
      counts.quotations += 1;
      if (!won) {
        followUp(1, lead.callback_at, `Quotation ${qid} sent - call to check they received it`);
        if (has('service_visits') && (suffix === 'M09' || suffix === 'M17')) {
          insert('service_visits', { id: `SV-DEMO-${suffix}`, lead_id: id, item: product, scheduled_date: ymd(now), owner_id: owner.id, status: 'scheduled', visit_type: 'sales_field', purpose: 'Machine demo', created_at: now - DAY, updated_at: now });
          counts.visits += 1;
        }
        continue;
      }
      const confirmed = sentAt + 4 * DAY; const oid = `ORD-DEMO-${suffix}`;
      insert('orders', { id: oid, lead_id: id, quote_id: qid, item: product, amount: String(value), stage: 'Order Received', order_date: confirmed, payment_status: 'partial', confirmation_status: 'confirmed',
        confirmed_by: owner.id, confirmed_at: confirmed, base_selling_price: value, quantity: 1, gross_amount: value, discount_pct: 0, discount_amount: 0, net_amount: value, gst_pct: 18, gst_amount: gst,
        total_amount: total, payment_terms: '80% advance against PO, 20% before dispatch', customer_po_number: `PO-${suffix}-DEMO`, customer_po_date: ymd(confirmed), updated_at: now });
      counts.orders += 1;
      const advance = Math.round(total * 0.8);
      if (scenario === 'won') {
        insert('order_payments', { order_id: oid, amount: advance, type: 'advance', notes: 'DEMO advance (80%)', recorded_by: owner.id, created_at: confirmed + DAY, payment_date: confirmed + DAY, payment_method: 'NEFT', reference_number: `UTR-DEMO-${suffix}` });
        counts.payments += 1;
        if (has('service_visits') && suffix === 'M11') {
          insert('service_visits', { id: `SV-DEMO-${suffix}`, lead_id: id, item: product, scheduled_date: ymd(at(thisMonth(1), 0)), owner_id: owner.id, status: 'completed', visit_type: 'sales_field', purpose: 'Order finalisation',
            visit_started_at: at(thisMonth(1), 11), check_out_at: at(thisMonth(1), 12, 30), summary_notes: 'PO handed over; advance confirmed', created_at: at(thisMonth(2), 9), updated_at: now });
          counts.visits += 1;
        }
      } else if (has('payment_reports')) {
        insert('payment_reports', { order_id: oid, amount: advance, payment_date: ymd(at(0, 10)), payment_method: 'UPI', reference_number: `UPI-DEMO-${suffix}`, notes: 'DEMO: customer paid the advance today', status: 'pending',
          reported_by: owner.id, reported_at: at(0, 10, 30), payment_type: 'advance', source: 'demo' });
      }
    }

    // Monthly targets for the demo salesmen, only where none is set for this month.
    if (has('user_targets')) {
      const people = [...new Set(Object.values(team).flat().map((u) => u.id))];
      for (const uid of people) {
        if (db.prepare('SELECT 1 FROM user_targets WHERE user_id = ? AND month = ?').get(uid, month)) continue;
        insert('user_targets', { user_id: uid, month, target_won_deals: 3, target_calls: 150, target_revenue: 2500000, target_quotations: 15, target_visits: 8, target_collections: 2000000,
          role_type: 'sales_engineer', status: 'active', created_by: fallback ? fallback.id : uid, created_at: now, updated_at: now, last_revision_reason: TARGET_TAG });
        counts.targets += 1;
      }
    }
  })();
  console.log(`Added "this month" demo data: ${counts.enquiries} enquiries, ${counts.quotations} quotations, ${counts.orders} orders, ${counts.payments} verified payments (+1 waiting for Accounts), ${counts.visits} visits, ${counts.targets} monthly targets.`);
  db.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
