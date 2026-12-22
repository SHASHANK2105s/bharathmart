'use strict';
/**
 * Fictional data for the three-panel checks (Inside Sales, Support Coordinator, AMC Coordinator). Isolated DB only:
 * Karnataka + Tamil Nadu users, sales / service / review enquiries, service tickets, AMC contracts, visits, requests.
 * Shared by three-panel-backend-verification.js and three-panel-browser.test.js so both use the same records.
 */
const DAY = 86400000;
const dayShift = (n) => new Date(Date.now() + 5.5 * 3600000 + n * DAY).toISOString().slice(0, 10);
function seedThreePanel(db, users) {
  const now = Date.now();
  // Columns that the server adds on first use; make sure they exist before the direct seed.
  const addCol = (t, c, ty) => { const cols = db.prepare(`PRAGMA table_info(${t})`).all().map((x) => x.name); if (!cols.includes(c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${ty}`); };
  [['request_type', 'TEXT'], ['routing_status', 'TEXT'], ['routed_ref', 'TEXT'], ['routing_note', 'TEXT'], ['first_contacted_at', 'INTEGER'], ['sla_deadline', 'INTEGER'], ['sla_breached', 'INTEGER'], ['assigned_at', 'INTEGER'], ['duplicate_hold', 'INTEGER']].forEach(([c, t]) => addCol('leads', c, t));
  [['amc_value', 'REAL'], ['coverage', 'TEXT'], ['billing', 'TEXT'], ['amc_notes', 'TEXT'], ['created_by', 'INTEGER']].forEach(([c, t]) => addCol('amc', c, t));
  require('../services/service-ops-core').ensureSchema();

  const U = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, city, is_active, must_change_password, created_at, availability_status) VALUES (?,?,'x','staff',?,?,?,?,?,1,0,?, 'Active')");
  const IS = U.run('KA Inside Sales', 'is@t.test', 'inside_sales', 'state_wise', 'Karnataka', 'Karnataka', 'Bengaluru', now).lastInsertRowid;
  const SC = U.run('KA Support Coordinator', 'sc@t.test', 'support', 'state_wise', 'Karnataka', 'Karnataka', 'Bengaluru', now).lastInsertRowid;
  const SCTN = U.run('TN Support Coordinator', 'sctn@t.test', 'support', 'state_wise', 'Tamil Nadu', 'Tamil Nadu', 'Chennai', now).lastInsertRowid;
  const AC = U.run('KA AMC Coordinator', 'ac@t.test', 'amc_coordinator', 'state_wise', 'Karnataka', 'Karnataka', 'Bengaluru', now).lastInsertRowid;
  const SM = U.run('KA Service Manager', 'sm@t.test', 'service_manager', 'state_wise', 'Karnataka', 'Karnataka', 'Bengaluru', now).lastInsertRowid;
  const E1 = U.run('KA Engineer One', 'e1@t.test', 'service_engineer', 'self_leads_only', 'Karnataka', 'Karnataka', 'Mysuru', now).lastInsertRowid;
  const E2 = U.run('KA Engineer Two', 'e2@t.test', 'service_engineer', 'self_leads_only', 'Karnataka', 'Karnataka', 'Bengaluru', now).lastInsertRowid;
  const ETN = U.run('TN Engineer', 'etn@t.test', 'service_engineer', 'self_leads_only', 'Tamil Nadu', 'Tamil Nadu', 'Chennai', now).lastInsertRowid;
  const SE = U.run('KA Sales Engineer', 'se@t.test', 'sales_engineer', 'self_leads_only', 'Karnataka', 'Karnataka', 'Bengaluru', now).lastInsertRowid;
  const SA = users.admin;

  /* ---------------- leads: sales, service-looking, AMC, review */
  const L = db.prepare("INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, owner_id, created_at, request_type, sla_deadline, first_contacted_at, assigned_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
  L.run('ENQ-S1', 'Asha', 'Sales Co 1', '9800000001', 'Karnataka', 'Bengaluru', 'Karnataka', 'Website', 'VFFS machine', 'new', null, now - 2 * 3600000, 'sales', null, null, null);
  L.run('ENQ-S2', 'Bala', 'Sales Co 2', '9800000002', 'Karnataka', 'Mysuru', 'Karnataka', 'IndiaMART', 'Cup sealing machine', 'assigned', SE, now - 30 * 3600000, 'sales', now - 6 * 3600000, null, now - 29 * 3600000);
  L.run('ENQ-S3', 'Chitra', 'Sales Co 3', '9800000003', 'Karnataka', 'Bengaluru', 'Karnataka', 'Google Ads', 'VFFS machine', 'contacted', SE, now - 50 * 3600000, 'sales', now - 40 * 3600000, now - 45 * 3600000, now - 49 * 3600000);
  L.run('ENQ-SV', 'Deepa', 'Service Co', '9800000004', 'Karnataka', 'Bengaluru', 'Karnataka', 'Service complaint', 'Breakdown repair', 'new', null, now - 3 * 3600000, 'service', null, null, null);
  L.run('ENQ-RV', 'Esha', 'Review Co', '9800000005', 'Karnataka', 'Hubballi', 'Karnataka', 'WhatsApp', 'Machine not working', 'new', null, now - 4 * 3600000, 'review', null, null, null);
  L.run('ENQ-TN', 'Faiz', 'TN Sales', '9800000006', 'Tamil Nadu', 'Chennai', 'Tamil Nadu', 'Website', 'VFFS machine', 'new', null, now - 1 * 3600000, 'sales', null, null, null);
  db.prepare("INSERT INTO assignment_history (lead_id, previous_owner_id, new_owner_id, state, reason, method, actor_id, created_at) VALUES ('ENQ-S2', NULL, ?, 'Karnataka', 'initial_assign', 'auto', NULL, ?)").run(SE, now - 29 * 3600000);
  const T = db.prepare('INSERT INTO tasks (id, lead_id, type, owner_id, due_date, status, created_at, notes) VALUES (?,?,?,?,?,?,?,?)');
  T.run('TSK-T1', 'ENQ-S3', 'follow-up', SE, dayShift(0), 'open', now - DAY, 'Call back about pack size');
  T.run('TSK-T2', 'ENQ-S3', 'follow-up', SE, dayShift(-2), 'open', now - 3 * DAY, 'Send brochure');
  T.run('TSK-T3', 'ENQ-S3', 'amc renewal', SE, dayShift(0), 'open', now - DAY, 'Not a sales task');

  /* ---------------- service tickets (Karnataka + one Tamil Nadu) */
  const C = db.prepare("INSERT INTO service_complaints (id, name, company, phone, source, product, state, city, branch, complaint, priority, status, owner_id, logged_by, created_at, assigned_at, visit_scheduled_date, resolved_at, machine_serial_number, complaint_category, sla_due_at, lead_id, problem_cause, action_taken, visit_started_at, verified_at, forwarded_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
  C.run('SC-T1', 'Ganesh', 'Cust T1', '9811111111', 'Phone', 'VFFS 300', 'Karnataka', 'Mysuru', 'Karnataka', 'Sealing jaw not heating properly', 'high', 'new', null, SC, now - 10 * 3600000, null, null, null, 'SN-T1', 'Breakdown', null, null, null, null, null, null, now - 10 * 3600000);
  C.run('SC-T2', 'Hari', 'Cust T2', '9811111112', 'Email', 'VFFS 300', 'Karnataka', 'Bengaluru', 'Karnataka', 'Film tracking drifts after an hour', 'normal', 'assigned', E1, SC, now - 2 * DAY, now - 2 * DAY + 3600000, null, null, 'SN-T2', 'Performance issue', null, null, null, null, null, now - DAY, null);
  C.run('SC-T3', 'Indu', 'Cust T3', '9811111113', 'Phone', 'Cup sealer', 'Karnataka', 'Bengaluru', 'Karnataka', 'Machine stops every few cups', 'urgent', 'visit_scheduled', E2, SC, now - DAY, now - DAY + 3600000, dayShift(0), null, null, 'Breakdown', null, null, null, null, null, now - DAY, null);
  C.run('SC-T4', 'Jaya', 'Cust A1', '9811111114', 'Phone', 'VFFS 300', 'Karnataka', 'Mysuru', 'Karnataka', 'Annual check request from AMC customer', 'normal', 'in_progress', E1, SC, now - 3 * DAY, now - 3 * DAY, dayShift(-2), null, 'SN-A1', 'Preventive maintenance', null, null, null, null, now - 2 * DAY, now - 3 * DAY, null);
  C.run('SC-T5', 'Kiran', 'Cust T5', '9811111115', 'WhatsApp', 'VFFS 300', 'Karnataka', 'Bengaluru', 'Karnataka', 'Heater replaced, check required', 'normal', 'resolved', E2, SC, now - 6 * DAY, now - 6 * DAY, null, now - 5 * DAY, 'SN-T5', 'Breakdown', null, null, 'Heater failed', 'Replaced heater', now - 5.5 * DAY, now - 6 * DAY, null);
  C.run('SC-TN', 'Lata', 'TN Cust', '9811111116', 'Phone', 'VFFS 300', 'Tamil Nadu', 'Chennai', 'Tamil Nadu', 'Tamil Nadu complaint text here', 'normal', 'new', null, SCTN, now - 5 * 3600000, null, null, null, null, 'Breakdown', null, null, null, null, null, null, null);
  // Report for SC-T5 approved, so the customer confirmation (feedback) is pending.
  db.prepare("INSERT INTO service_report_reviews (ticket_id, status, note, decided_by, decided_at, created_at) VALUES ('SC-T5','approved','ok',?,?,?)").run(SM, now - 5 * DAY, now - 5 * DAY);
  // Spare request for SC-T2 waiting 5 days.
  const part = 'SP-T1'; db.prepare("INSERT INTO spare_parts (id, name, sku, stock_qty, reorder_level, created_at) VALUES ('SP-T1','Sealing jaw heater','HTR-1',0,1,?)").run(now);
  db.prepare("INSERT INTO spare_part_requests (part_id, qty, requested_by, status, created_at, service_complaint_id) VALUES (?,1,?,'pending',?, 'SC-T2')").run(part, E1, now - 5 * DAY);

  /* ---------------- AMC contracts, visits, requests */
  const LA = db.prepare("INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, created_at) VALUES (?,?,?,?,?,?,?,'Website','VFFS','won',?)");
  const O = db.prepare("INSERT INTO orders (id, lead_id, item, amount, order_date, stage, installation_completed_at) VALUES (?,?,'VFFS 300','100000',?,'Installed',?)");
  const A = db.prepare("INSERT INTO amc (id, order_id, lead_id, item, start_date, expiry_date, visits_per_year, status, amc_value, coverage, renewed_from_id) VALUES (?,?,?,'VFFS 300',?,?,4,'active',?,?,?)");
  const mk = (n, state, days, renewedFrom, startDaysAgo = 300) => { const id = `AMC-X${n}`; LA.run(`ENQ-A${n}`, `Contact A${n}`, `Cust A${n}`, `98200000${n}${n}`, state, state === 'Karnataka' ? 'Mysuru' : 'Chennai', state, now - 500 * DAY); O.run(`ORD-A${n}`, `ENQ-A${n}`, now - 450 * DAY, now - 440 * DAY); A.run(id, `ORD-A${n}`, `ENQ-A${n}`, now - startDaysAgo * DAY, now + days * DAY, 40000, 'non_comprehensive', renewedFrom || null); return id; };
  const X1 = mk(1, 'Karnataka', 20); const X2 = mk(2, 'Karnataka', 200); const X3 = mk(3, 'Karnataka', -15); mk(4, 'Karnataka', 340, 'AMC-OLD', 2); const XTN = mk(5, 'Tamil Nadu', 25);
  // Customer A6: installed machine with no AMC (for a new request).
  LA.run('ENQ-A6', 'Contact A6', 'Cust A6', '9820000066', 'Karnataka', 'Mysuru', 'Karnataka', now - 400 * DAY); O.run('ORD-A6', 'ENQ-A6', now - 300 * DAY, now - 290 * DAY);
  db.prepare("INSERT INTO machines (id, serial_number, model_name, customer_lead_id, order_id, created_at, updated_at) VALUES ('MC-A1','SN-A1','VFFS 300','ENQ-A1','ORD-A1',?,?)").run(now, now);
  db.prepare("INSERT INTO machines (id, serial_number, model_name, customer_lead_id, order_id, created_at, updated_at) VALUES ('MC-A6','SN-A6','VFFS 300','ENQ-A6','ORD-A6',?,?)").run(now, now);
  db.prepare("UPDATE service_complaints SET lead_id = 'ENQ-A1' WHERE id = 'SC-T4'").run();
  const V = db.prepare("INSERT INTO service_visits (id, amc_id, lead_id, item, scheduled_date, owner_id, status, history, created_at, updated_at, visit_started_at, action_taken) VALUES (?,?,?,'VFFS 300',?,?,?,'[]',?,?,?,?)");
  V.run('SV-X1', X1, 'ENQ-A1', dayShift(-1), E1, 'completed', now, now, now - DAY, 'Belts changed');
  V.run('SV-X2', X1, 'ENQ-A1', dayShift(2), E1, 'upcoming', now, now, null, null);
  V.run('SV-X3', X2, 'ENQ-A2', dayShift(-4), E2, 'upcoming', now, now, null, null);
  require('../routes/amc').ensureAmcRequests();
  db.prepare("INSERT INTO amc_requests (id, lead_id, order_id, machine, coverage, visits_per_year, duration_months, state, requested_by, status, created_at) VALUES ('AMR-0001','ENQ-A1','ORD-A1','VFFS 300','non_comprehensive',4,12,'Karnataka',?, 'pending', ?)").run(SE, now - 4 * DAY);
  db.prepare("INSERT INTO amc_requests (id, lead_id, order_id, machine, coverage, visits_per_year, duration_months, state, requested_by, status, created_at) VALUES ('AMR-0002','ENQ-A5','ORD-A5','VFFS 300','non_comprehensive',4,12,'Tamil Nadu',?, 'pending', ?)").run(SE, now - DAY);
  // Renewal for X1 with a proposal requested 5 days ago.
  require('../services/amc-coordinator-panel').ensure();
  db.prepare("INSERT INTO amc_renewals (id, amc_id, status, next_followup_date, created_by, created_at, updated_at, requested_by, requested_at) VALUES ('ARN-0001', ?, 'proposal_requested', ?, ?, ?, ?, ?, ?)").run(X1, dayShift(-1), AC, now - 6 * DAY, now - 5 * DAY, AC, now - 5 * DAY);
  return { IS, SC, SCTN, AC, SM, E1, E2, ETN, SE, SA, X1, X2, X3, XTN, now };
}
module.exports = { seedThreePanel, dayShift, DAY };
