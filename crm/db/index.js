const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');
const { validateTestDatabasePath } = require('./migration-backups');

// Tests may point the application at an isolated SQLite file.
// In containerized deployments (Railway / Render), DATABASE_PATH can point to a mounted persistent volume (e.g. /data/technopac.db).
// Normal local development uses db/technopac.db.
const DB_PATH = path.resolve(process.env.TEST_DB_PATH || process.env.DATABASE_PATH || process.env.DB_PATH || path.join(__dirname, 'technopac.db'));
// Test mode must prove the database and migration backups belong to this test's unique
// temporary root before opening SQLite or executing schema/migration statements.
validateTestDatabasePath(DB_PATH);
const dbDir = path.dirname(DB_PATH);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}
const db = new Database(DB_PATH);
// Statement reuse and db.memo for lookups repeated per record (21 Dec 2026, acceptance load test): see statement-cache.js.
require('./statement-cache').install(db);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
// A concurrent BEGIN IMMEDIATE assignment waits for the current short transaction instead of
// failing immediately with SQLITE_BUSY. Provider notifications are always sent after commit.
db.pragma('busy_timeout = 5000');

const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
db.exec(schema);

// Quotation delivery honesty (S2): existing databases gain the delivery columns (additive, defaulted / nullable).
const quotationSendCols = db.prepare('PRAGMA table_info(quotation_sends)').all().map((col) => col.name);
if (!quotationSendCols.includes('delivery_status')) {
  db.exec("ALTER TABLE quotation_sends ADD COLUMN delivery_status TEXT NOT NULL DEFAULT 'unconfirmed'");
}
if (!quotationSendCols.includes('delivery_mode')) {
  db.exec('ALTER TABLE quotation_sends ADD COLUMN delivery_mode TEXT');
}

// Public feedback links need to support service complaints that have no pre-sales lead. Upgrade
// older databases in place while retaining every existing request and response.
let feedbackCols = db.prepare('PRAGMA table_info(feedback_requests)').all();
const feedbackLeadCol = feedbackCols.find((col) => col.name === 'lead_id');
if (feedbackLeadCol && feedbackLeadCol.notnull) {
  const tokenSelect = feedbackCols.some((col) => col.name === 'public_token') ? 'public_token' : 'NULL';
  db.pragma('foreign_keys = OFF');
  try {
    db.exec(`
      BEGIN IMMEDIATE;
      ALTER TABLE feedback_requests RENAME TO feedback_requests_legacy;
      CREATE TABLE feedback_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kind TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        lead_id TEXT,
        public_token TEXT UNIQUE,
        rating INTEGER,
        comment TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        requested_at INTEGER NOT NULL,
        submitted_at INTEGER,
        UNIQUE(kind, entity_type, entity_id),
        FOREIGN KEY(lead_id) REFERENCES leads(id)
      );
      INSERT INTO feedback_requests (id, kind, entity_type, entity_id, lead_id, public_token, rating, comment, status, requested_at, submitted_at)
        SELECT id, kind, entity_type, entity_id, lead_id, ${tokenSelect}, rating, comment, status, requested_at, submitted_at
        FROM feedback_requests_legacy;
      DROP TABLE feedback_requests_legacy;
      COMMIT;
    `);
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch (_) {}
    throw err;
  } finally {
    db.pragma('foreign_keys = ON');
  }
  feedbackCols = db.prepare('PRAGMA table_info(feedback_requests)').all();
}
if (!feedbackCols.some((col) => col.name === 'public_token')) {
  db.exec('ALTER TABLE feedback_requests ADD COLUMN public_token TEXT');
}
db.exec(`
  CREATE UNIQUE INDEX IF NOT EXISTS idx_feedback_public_token
    ON feedback_requests(public_token) WHERE public_token IS NOT NULL;
  UPDATE feedback_requests SET public_token = lower(hex(randomblob(24))) WHERE public_token IS NULL;
`);

// technical_data predates these columns; add them if an existing db doesn't have them yet.
const technicalDataCols = db.prepare("PRAGMA table_info(technical_data)").all().map((c) => c.name);
if (!technicalDataCols.includes('product_sample_details')) {
  db.exec('ALTER TABLE technical_data ADD COLUMN product_sample_details TEXT');
}
if (!technicalDataCols.includes('application_study')) {
  db.exec('ALTER TABLE technical_data ADD COLUMN application_study TEXT');
}
if (!technicalDataCols.includes('status')) {
  db.exec("ALTER TABLE technical_data ADD COLUMN status TEXT NOT NULL DEFAULT 'draft'");
}
if (!technicalDataCols.includes('pouch_type')) {
  db.exec('ALTER TABLE technical_data ADD COLUMN pouch_type TEXT');
}
if (!technicalDataCols.includes('filling_range')) {
  db.exec('ALTER TABLE technical_data ADD COLUMN filling_range TEXT');
}
if (!technicalDataCols.includes('speed_ppm')) {
  db.exec('ALTER TABLE technical_data ADD COLUMN speed_ppm TEXT');
}
if (!technicalDataCols.includes('sealing_type')) {
  db.exec('ALTER TABLE technical_data ADD COLUMN sealing_type TEXT');
}
if (!technicalDataCols.includes('electrical_spec')) {
  db.exec('ALTER TABLE technical_data ADD COLUMN electrical_spec TEXT');
}
if (!technicalDataCols.includes('compressed_air')) {
  db.exec('ALTER TABLE technical_data ADD COLUMN compressed_air TEXT');
}
if (!technicalDataCols.includes('nitrogen_flushing')) {
  db.exec('ALTER TABLE technical_data ADD COLUMN nitrogen_flushing TEXT');
}
if (!technicalDataCols.includes('updated_at')) {
  db.exec('ALTER TABLE technical_data ADD COLUMN updated_at INTEGER');
}
if (!technicalDataCols.includes('updated_by')) {
  db.exec('ALTER TABLE technical_data ADD COLUMN updated_by INTEGER');
}

// leads predates these columns; add them if an existing db doesn't have them yet.
const leadsCols = db.prepare("PRAGMA table_info(leads)").all().map((c) => c.name);
if (!leadsCols.includes('source_detail')) {
  db.exec('ALTER TABLE leads ADD COLUMN source_detail TEXT');
}
if (!leadsCols.includes('sla_hours')) {
  db.exec('ALTER TABLE leads ADD COLUMN sla_hours INTEGER');
}
if (!leadsCols.includes('assigned_at')) {
  db.exec('ALTER TABLE leads ADD COLUMN assigned_at INTEGER');
}
if (!leadsCols.includes('branch')) {
  db.exec('ALTER TABLE leads ADD COLUMN branch TEXT');
}

// leads predates this column (dealer attribution); add it if an existing db doesn't have it yet.
if (!leadsCols.includes('dealer_id')) {
  db.exec('ALTER TABLE leads ADD COLUMN dealer_id TEXT');
}

// leads predates these columns (call disposition + scheduled callback); add them if an
// existing db doesn't have them yet.
if (!leadsCols.includes('disposition')) {
  db.exec('ALTER TABLE leads ADD COLUMN disposition TEXT');
}
if (!leadsCols.includes('disposition_updated_at')) {
  db.exec('ALTER TABLE leads ADD COLUMN disposition_updated_at INTEGER');
}
if (!leadsCols.includes('callback_at')) {
  db.exec('ALTER TABLE leads ADD COLUMN callback_at INTEGER');
}

// leads predates these columns (city-level territory routing + "Not Interested" auto-retry
// count); add them if an existing db doesn't have them yet.
if (!leadsCols.includes('city')) {
  db.exec('ALTER TABLE leads ADD COLUMN city TEXT');
}
if (!leadsCols.includes('not_interested_count')) {
  db.exec('ALTER TABLE leads ADD COLUMN not_interested_count INTEGER NOT NULL DEFAULT 0');
}
if (!leadsCols.includes('not_interested_tried_owners')) {
  db.exec('ALTER TABLE leads ADD COLUMN not_interested_tried_owners TEXT');
}

// leads predates these columns — generalizes the old not_interested-only retry/rotation
// tracking to every no-connect disposition (RNR/Switched Off/Not Reachable/Busy/Not
// Interested); add them if an existing db doesn't have them yet.
if (!leadsCols.includes('no_connect_count')) {
  db.exec('ALTER TABLE leads ADD COLUMN no_connect_count INTEGER NOT NULL DEFAULT 0');
}
if (!leadsCols.includes('no_connect_tried_owners')) {
  db.exec('ALTER TABLE leads ADD COLUMN no_connect_tried_owners TEXT');
}

// leads predates these columns (website-webhook integration: B2B company name field, and an
// idempotency key so a retried webhook POST doesn't create a second lead); add them if an
// existing db doesn't have them yet.
if (!leadsCols.includes('company')) {
  db.exec('ALTER TABLE leads ADD COLUMN company TEXT');
}
if (!leadsCols.includes('external_lead_id')) {
  db.exec('ALTER TABLE leads ADD COLUMN external_lead_id TEXT');
}
if (!leadsCols.includes('campaign_id')) {
  db.exec('ALTER TABLE leads ADD COLUMN campaign_id TEXT');
}
if (!leadsCols.includes('category')) {
  db.exec('ALTER TABLE leads ADD COLUMN category TEXT');
}

// leads predates SLA escalation & response tracking columns; add them safely if missing
const slaCols = [
  ['sla_deadline', 'INTEGER'],
  ['sla_breached', 'INTEGER NOT NULL DEFAULT 0'],
  ['sla_breached_at', 'INTEGER'],
  ['sla_escalated', 'INTEGER NOT NULL DEFAULT 0'],
  ['first_contacted_at', 'INTEGER'],
  ['previous_owner_id', 'INTEGER'],
  ['reassigned_at', 'INTEGER'],
  ['reassignment_reason', 'TEXT'],
  ['reassignment_type', "TEXT DEFAULT 'NONE'"],
  ['assignment_failure_reason', 'TEXT']
];
slaCols.forEach(([col, def]) => {
  if (!leadsCols.includes(col)) {
    db.exec(`ALTER TABLE leads ADD COLUMN ${col} ${def}`);
  }
});
[
  ['reminders_paused', 'INTEGER NOT NULL DEFAULT 0'],
  ['opted_out', 'INTEGER NOT NULL DEFAULT 0'],
  ['opted_out_at', 'INTEGER'],
  ['last_customer_response_at', 'INTEGER'],
].forEach(([col, def]) => {
  if (!leadsCols.includes(col)) {
    db.exec(`ALTER TABLE leads ADD COLUMN ${col} ${def}`);
  }
});

// leads predates these columns (export enquiries: the customer's country, and a plain flag marking
// the lead as an export enquiry). Both are additive only — no existing row is re-classified, every
// current lead keeps is_export = 0 and a blank country, so the export reports start out empty
// instead of silently claiming the whole database. The flag only marks and groups a lead; it never
// changes pricing, assignment or status, which is why routes/webhook.js needs no change.
if (!leadsCols.includes('country')) {
  db.exec('ALTER TABLE leads ADD COLUMN country TEXT');
}
if (!leadsCols.includes('is_export')) {
  db.exec('ALTER TABLE leads ADD COLUMN is_export INTEGER NOT NULL DEFAULT 0');
}
// Index the flag because the Export Leads view filters on it for every page render.
db.exec('CREATE INDEX IF NOT EXISTS idx_leads_is_export ON leads(is_export)');

// A retried website webhook POST with the same external_lead_id must hit the same row, not
// create a second lead. NULLs are exempt (SQLite partial index) since most leads have no
// external id at all. Safe to run every start; only actually creates the index once.
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_leads_external_lead_id ON leads(external_lead_id) WHERE external_lead_id IS NOT NULL');

// tasks predates this column (follow-up comments/context); add it if an existing db doesn't have it yet.
const tasksCols = db.prepare("PRAGMA table_info(tasks)").all().map((c) => c.name);
if (!tasksCols.includes('notes')) {
  db.exec('ALTER TABLE tasks ADD COLUMN notes TEXT');
}
// tasks predates this column (exact callback timestamp for auto-created "Follow-up Call"
// tasks, see routes/leads.js disposition handler); add it if an existing db doesn't have it yet.
if (!tasksCols.includes('due_at')) {
  db.exec('ALTER TABLE tasks ADD COLUMN due_at INTEGER');
}
db.exec('CREATE TABLE IF NOT EXISTS lead_activity_events (id INTEGER PRIMARY KEY AUTOINCREMENT, lead_id TEXT NOT NULL, event_type TEXT NOT NULL, user_id INTEGER NOT NULL, channel TEXT, notes TEXT, metadata TEXT, created_at INTEGER NOT NULL, FOREIGN KEY(lead_id) REFERENCES leads(id), FOREIGN KEY(user_id) REFERENCES users(id))');
db.exec('CREATE INDEX IF NOT EXISTS idx_lead_activity_events_lead_id ON lead_activity_events(lead_id)');
['next_action', 'outcome'].forEach((col) => { if (!tasksCols.includes(col)) db.exec(`ALTER TABLE tasks ADD COLUMN ${col} TEXT`); });
['completed_at', 'completed_by', 'cancelled_at', 'cancelled_by', 'updated_at'].forEach((col) => { if (!tasksCols.includes(col)) db.exec(`ALTER TABLE tasks ADD COLUMN ${col} INTEGER`); });

// amc predates these columns (renewal call tracking — same disposition/callback pattern as
// leads); add them if an existing db doesn't have them yet.
const amcCols = db.prepare("PRAGMA table_info(amc)").all().map((c) => c.name);
['renewal_disposition', 'renewal_remarks'].forEach((col) => {
  if (!amcCols.includes(col)) db.exec(`ALTER TABLE amc ADD COLUMN ${col} TEXT`);
});
['renewal_disposition_updated_at', 'renewal_callback_at'].forEach((col) => {
  if (!amcCols.includes(col)) db.exec(`ALTER TABLE amc ADD COLUMN ${col} INTEGER`);
});
// amc predates these columns (renewal-as-a-new-row linkage + lifecycle status); add them if
// an existing db doesn't have them yet.
if (!amcCols.includes('renewed_from_id')) db.exec('ALTER TABLE amc ADD COLUMN renewed_from_id TEXT');
if (!amcCols.includes('status')) db.exec("ALTER TABLE amc ADD COLUMN status TEXT NOT NULL DEFAULT 'active'");

// service_visits predates these columns (resolve-with-diagnosis: notes, photo, GPS); add them
// if an existing db doesn't have them yet.
const serviceVisitsCols = db.prepare("PRAGMA table_info(service_visits)").all().map((c) => c.name);
['diagnosis_notes', 'photo_path'].forEach((col) => {
  if (!serviceVisitsCols.includes(col)) db.exec(`ALTER TABLE service_visits ADD COLUMN ${col} TEXT`);
});
['gps_lat', 'gps_lng'].forEach((col) => {
  if (!serviceVisitsCols.includes(col)) db.exec(`ALTER TABLE service_visits ADD COLUMN ${col} REAL`);
});
// service_visits predates these columns (Service Ticket fields: priority + the customer's
// reported issue, distinct from `item` which is just the product/machine name); add them if an
// existing db doesn't have them yet.
if (!serviceVisitsCols.includes('priority')) {
  db.exec("ALTER TABLE service_visits ADD COLUMN priority TEXT DEFAULT 'normal'");
}
if (!serviceVisitsCols.includes('complaint')) {
  db.exec('ALTER TABLE service_visits ADD COLUMN complaint TEXT');
}
// service_visits predates this column (backup-engineer handoff for overdue visits — one-time
// reassignment guard); add it if an existing db doesn't have it yet.
if (!serviceVisitsCols.includes('overdue_reassigned_at')) {
  db.exec('ALTER TABLE service_visits ADD COLUMN overdue_reassigned_at INTEGER');
}
[
  ['visit_started_at', 'INTEGER'],
  ['check_out_at', 'INTEGER'],
  ['problem_cause', 'TEXT'],
  ['action_taken', 'TEXT'],
  ['service_work_notes', 'TEXT'],
  ['machine_condition', 'TEXT'],
  ['machine_id', 'TEXT'],
  ['service_complaint_id', 'TEXT'],
  ['customer_signature_path', 'TEXT'],
  ['created_at', 'INTEGER'],
  ['updated_at', 'INTEGER'],
].forEach(([column, definition]) => {
  if (!serviceVisitsCols.includes(column)) {
    try { db.exec(`ALTER TABLE service_visits ADD COLUMN ${column} ${definition}`); } catch (_) {}
  }
});
db.exec('CREATE INDEX IF NOT EXISTS idx_service_visits_complaint ON service_visits(service_complaint_id)');
db.exec('CREATE INDEX IF NOT EXISTS idx_service_visits_machine ON service_visits(machine_id)');


// service_complaints predates the response-SLA and same-team backup assignment fields.
const serviceComplaintsCols = db.prepare("PRAGMA table_info(service_complaints)").all().map((c) => c.name);
if (!serviceComplaintsCols.includes('sla_started_at')) db.exec('ALTER TABLE service_complaints ADD COLUMN sla_started_at INTEGER');
if (!serviceComplaintsCols.includes('sla_due_at')) db.exec('ALTER TABLE service_complaints ADD COLUMN sla_due_at INTEGER');
if (!serviceComplaintsCols.includes('sla_breached_at')) db.exec('ALTER TABLE service_complaints ADD COLUMN sla_breached_at INTEGER');
if (!serviceComplaintsCols.includes('escalation_count')) db.exec('ALTER TABLE service_complaints ADD COLUMN escalation_count INTEGER NOT NULL DEFAULT 0');
if (!serviceComplaintsCols.includes('sla_tried_owners')) db.exec('ALTER TABLE service_complaints ADD COLUMN sla_tried_owners TEXT');
[
  ['visit_scheduled_date', 'TEXT'],
  ['visit_reschedule_history', "TEXT DEFAULT '[]'"],
  ['visit_started_at', 'INTEGER'],
  ['check_in_gps_lat', 'REAL'],
  ['check_in_gps_lng', 'REAL'],
  ['check_out_at', 'INTEGER'],
  ['problem_cause', 'TEXT'],
  ['action_taken', 'TEXT'],
  ['service_work_notes', 'TEXT'],
  ['photo_path', 'TEXT'],
  ['customer_signature_path', 'TEXT'],
  ['closed_at', 'INTEGER'],
  ['closed_by', 'INTEGER'],
  ['closure_notes', 'TEXT'],
  ['updated_at', 'INTEGER'],
  ['company', 'TEXT'],
  ['machine_serial_number', 'TEXT'],
  ['assignment_failure_reason', 'TEXT'],
  ['assignment_method', 'TEXT'],
  ['idempotency_key', 'TEXT'],
].forEach(([col, def]) => {
  if (!serviceComplaintsCols.includes(col)) db.exec(`ALTER TABLE service_complaints ADD COLUMN ${col} ${def}`);
});
db.exec('CREATE INDEX IF NOT EXISTS idx_service_complaints_sla_due_at ON service_complaints(sla_due_at)');
db.exec('CREATE INDEX IF NOT EXISTS idx_service_complaints_idempotency ON service_complaints(idempotency_key)');

// quotations predates this column (quotation follow-up queue); add it if an existing db
// doesn't have it yet.
const quotationsCols = db.prepare("PRAGMA table_info(quotations)").all().map((c) => c.name);
if (!quotationsCols.includes('next_followup_at')) {
  db.exec('ALTER TABLE quotations ADD COLUMN next_followup_at INTEGER');
}
if (!quotationsCols.includes('created_by')) db.exec('ALTER TABLE quotations ADD COLUMN created_by INTEGER');
if (!quotationsCols.includes('approval_status')) db.exec("ALTER TABLE quotations ADD COLUMN approval_status TEXT NOT NULL DEFAULT 'not_required'");
if (!quotationsCols.includes('approval_reason')) db.exec('ALTER TABLE quotations ADD COLUMN approval_reason TEXT');
if (!quotationsCols.includes('customer_response')) db.exec('ALTER TABLE quotations ADD COLUMN customer_response TEXT');
if (!quotationsCols.includes('customer_response_at')) db.exec('ALTER TABLE quotations ADD COLUMN customer_response_at INTEGER');
if (!quotationsCols.includes('updated_at')) db.exec('ALTER TABLE quotations ADD COLUMN updated_at INTEGER');
if (!quotationsCols.includes('technical_data_id')) db.exec('ALTER TABLE quotations ADD COLUMN technical_data_id INTEGER');
if (!quotationsCols.includes('technical_summary')) db.exec('ALTER TABLE quotations ADD COLUMN technical_summary TEXT');
[
  ['negotiation_notes', 'TEXT'],
  ['counter_offer_amount', 'TEXT'],
  ['loss_reason', 'TEXT'],
  ['competitor_name', 'TEXT'],
  ['competitor_price', 'TEXT'],
  ['loss_notes', 'TEXT'],
  ['view_token', 'TEXT'],
  ['viewed_at', 'INTEGER'],
  ['view_count', 'INTEGER NOT NULL DEFAULT 0'],
  // version_number the customer accepted; nullable, legacy rows stay null (no backfill).
  ['accepted_revision', 'INTEGER'],
].forEach(([col, def]) => {
  if (!quotationsCols.includes(col)) db.exec(`ALTER TABLE quotations ADD COLUMN ${col} ${def}`);
});
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_quotations_view_token ON quotations(view_token) WHERE view_token IS NOT NULL');

// orders predates this column; add it if an existing db doesn't have it yet.
const ordersCols = db.prepare("PRAGMA table_info(orders)").all().map((c) => c.name);
if (!ordersCols.includes('payment_status')) {
  db.exec("ALTER TABLE orders ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'pending'");
}
[
  ['confirmation_status', "TEXT NOT NULL DEFAULT 'pending'"], ['confirmed_by', 'INTEGER'], ['confirmed_at', 'INTEGER'],
  ['production_status', "TEXT NOT NULL DEFAULT 'pending'"], ['dispatch_status', "TEXT NOT NULL DEFAULT 'pending'"],
  ['dispatch_date', 'INTEGER'], ['dispatch_reference', 'TEXT'], ['dispatch_carrier', 'TEXT'], ['dispatch_notes', 'TEXT'],
  ['dispatch_vehicle_number', 'TEXT'], ['dispatch_file', 'TEXT'],
  ['installation_status', "TEXT NOT NULL DEFAULT 'pending'"], ['installation_scheduled_date', 'INTEGER'],
  ['installation_completed_at', 'INTEGER'], ['installation_notes', 'TEXT'],
  ['installation_engineer_id', 'INTEGER'], ['installation_assigned_at', 'INTEGER'],
  ['installation_started_at', 'INTEGER'], ['installation_progress_status', "TEXT NOT NULL DEFAULT 'pending'"],
  ['installation_gps_lat', 'REAL'], ['installation_gps_lng', 'REAL'], ['installation_photo_path', 'TEXT'],
  ['installation_customer_signoff_by', 'INTEGER'], ['installation_customer_signoff_at', 'INTEGER'],
  ['installation_customer_signoff_name', 'TEXT'], ['installation_customer_signoff_notes', 'TEXT'],
  ['installation_signature_path', 'TEXT'],
  ['installation_notes_by_engineer', 'TEXT'], ['installation_reschedule_history', "TEXT DEFAULT '[]'"],
  ['payment_terms', 'TEXT'], ['payment_due_date', 'INTEGER'],
  ['customer_po_number', 'TEXT'], ['customer_po_date', 'INTEGER'],
  ['customer_po_file', 'TEXT'], ['agreed_delivery_date', 'INTEGER'],
  ['tally_exported', 'INTEGER NOT NULL DEFAULT 0'], ['tally_exported_at', 'INTEGER'],
  ['completion_status', "TEXT NOT NULL DEFAULT 'open'"], ['completed_by', 'INTEGER'], ['completed_at', 'INTEGER'], ['updated_at', 'INTEGER'],
  ['technical_data_id', 'INTEGER'], ['technical_approval_status', "TEXT NOT NULL DEFAULT 'pending'"], ['technical_approved_at', 'INTEGER'], ['technical_approved_by', 'INTEGER'],
  // quotation version_number the order was converted from; nullable, legacy rows stay null.
  ['accepted_revision', 'INTEGER'],
].forEach(([column, definition]) => {
  if (!ordersCols.includes(column)) db.exec(`ALTER TABLE orders ADD COLUMN ${column} ${definition}`);
});

// order_payments additive columns for methods, reference numbers, and idempotency
const orderPaymentsCols = db.prepare("PRAGMA table_info(order_payments)").all().map((c) => c.name);
[
  ['payment_date', 'INTEGER'],
  ['payment_method', 'TEXT'],
  ['reference_number', 'TEXT'],
  ['idempotency_key', 'TEXT'],
  ['tally_exported', 'INTEGER NOT NULL DEFAULT 0'],
  ['tally_exported_at', 'INTEGER'],
].forEach(([column, definition]) => {
  if (!orderPaymentsCols.includes(column)) db.exec(`ALTER TABLE order_payments ADD COLUMN ${column} ${definition}`);
});
db.exec('CREATE INDEX IF NOT EXISTS idx_order_payments_idempotency ON order_payments(idempotency_key)');

// spare_part_requests additive columns for linking directly to service_complaints and machines
const spareRequestsCols = db.prepare("PRAGMA table_info(spare_part_requests)").all().map((c) => c.name);
if (!spareRequestsCols.includes('service_complaint_id')) {
  db.exec('ALTER TABLE spare_part_requests ADD COLUMN service_complaint_id TEXT');
}
if (!spareRequestsCols.includes('machine_id')) {
  db.exec('ALTER TABLE spare_part_requests ADD COLUMN machine_id TEXT REFERENCES machines(id)');
}
db.exec('CREATE INDEX IF NOT EXISTS idx_spare_part_requests_machine ON spare_part_requests(machine_id)');
db.exec('CREATE INDEX IF NOT EXISTS idx_spare_part_requests_complaint ON spare_part_requests(service_complaint_id)');
db.exec('CREATE INDEX IF NOT EXISTS idx_spare_part_requests_visit ON spare_part_requests(service_visit_id)');

// telephony_calls additive columns for multi-department routing and complaint linkage
const telephonyCols = db.prepare("PRAGMA table_info(telephony_calls)").all().map((c) => c.name);
if (!telephonyCols.includes('department')) {
  db.exec("ALTER TABLE telephony_calls ADD COLUMN department TEXT NOT NULL DEFAULT 'sales'");
}
if (!telephonyCols.includes('service_complaint_id')) {
  db.exec("ALTER TABLE telephony_calls ADD COLUMN service_complaint_id TEXT");
}
db.exec("CREATE INDEX IF NOT EXISTS idx_telephony_calls_department ON telephony_calls(department)");
db.exec("CREATE INDEX IF NOT EXISTS idx_telephony_calls_service_complaint_id ON telephony_calls(service_complaint_id)");


// marketing_campaigns additive columns for closed-loop lifecycle tracking
const marketingCols = db.prepare("PRAGMA table_info(marketing_campaigns)").all().map((c) => c.name);
[
  ['campaign_type', "TEXT NOT NULL DEFAULT 'lead_generation'"],
  ['target_product', 'TEXT'],
  ['target_audience', 'TEXT'],
  ['approved_budget', 'REAL'],
  ['actual_spend', 'REAL NOT NULL DEFAULT 0'],
  ['expected_leads', 'INTEGER'],
  ['expected_revenue', 'REAL'],
  ['utm_campaign', 'TEXT'],
  ['landing_page_url', 'TEXT'],
  ['activated_at', 'INTEGER'],
  ['activated_by', 'INTEGER'],
  ['completed_at', 'INTEGER'],
].forEach(([column, definition]) => {
  if (!marketingCols.includes(column)) {
    db.exec(`ALTER TABLE marketing_campaigns ADD COLUMN ${column} ${definition}`);
  }
});
db.exec('CREATE INDEX IF NOT EXISTS idx_leads_campaign_id ON leads(campaign_id)');
db.exec('CREATE INDEX IF NOT EXISTS idx_marketing_campaign_files_campaign_id ON marketing_campaign_files(campaign_id)');
db.exec('CREATE INDEX IF NOT EXISTS idx_marketing_spend_logs_campaign_id ON marketing_spend_logs(campaign_id)');

// dealers predates these columns (product authorizations, relationship rep, financials, approval, suspension);
// add them if an existing db doesn't have them yet.
const dealersCols = db.prepare("PRAGMA table_info(dealers)").all().map((c) => c.name);
[
  ['assigned_products', 'TEXT'],
  ['assigned_sales_rep_id', 'INTEGER'],
  ['commission_rate', 'REAL NOT NULL DEFAULT 0'],
  ['credit_limit', 'REAL NOT NULL DEFAULT 0'],
  ['payment_terms', 'TEXT'],
  ['agreement_start_date', 'INTEGER'],
  ['agreement_end_date', 'INTEGER'],
  ['approved_by', 'INTEGER'],
  ['approved_at', 'INTEGER'],
  ['suspended_at', 'INTEGER'],
  ['suspension_reason', 'TEXT'],
].forEach(([column, definition]) => {
  if (!dealersCols.includes(column)) {
    db.exec(`ALTER TABLE dealers ADD COLUMN ${column} ${definition}`);
  }
});

db.exec(`
  CREATE TABLE IF NOT EXISTS dealer_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    dealer_id TEXT NOT NULL,
    file_type TEXT NOT NULL DEFAULT 'agreement',
    original_name TEXT NOT NULL,
    stored_name TEXT NOT NULL,
    file_path TEXT NOT NULL,
    file_size INTEGER NOT NULL,
    mime_type TEXT,
    notes TEXT,
    uploaded_by INTEGER NOT NULL,
    uploaded_at INTEGER NOT NULL,
    FOREIGN KEY(dealer_id) REFERENCES dealers(id),
    FOREIGN KEY(uploaded_by) REFERENCES users(id)
  )
`);
db.exec('CREATE INDEX IF NOT EXISTS idx_dealers_state ON dealers(state)');
db.exec('CREATE INDEX IF NOT EXISTS idx_dealers_status ON dealers(status)');
db.exec('CREATE INDEX IF NOT EXISTS idx_dealers_rep ON dealers(assigned_sales_rep_id)');
db.exec('CREATE INDEX IF NOT EXISTS idx_dealer_files_dealer_id ON dealer_files(dealer_id)');
db.exec('CREATE INDEX IF NOT EXISTS idx_leads_dealer_id ON leads(dealer_id)');


// users predates these columns (fine-grained role tiers / access scopes); add them if
// missing, then backfill any account that doesn't have a tier yet from its coarse role.
const usersCols = db.prepare("PRAGMA table_info(users)").all().map((c) => c.name);
['tier', 'access_scope', 'state', 'branch'].forEach((col) => {
  if (!usersCols.includes(col)) db.exec(`ALTER TABLE users ADD COLUMN ${col} TEXT`);
});
if (!usersCols.includes('is_active')) db.exec('ALTER TABLE users ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1');
if (!usersCols.includes('must_change_password')) db.exec('ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 1');
if (!usersCols.includes('last_login_at')) db.exec('ALTER TABLE users ADD COLUMN last_login_at INTEGER');
// users predates this column (city-level territory assignment for Sales Engineers — comma-separated
// city names; blank/null means "covers the whole state", preserving today's behavior).
if (!usersCols.includes('assigned_cities')) db.exec('ALTER TABLE users ADD COLUMN assigned_cities TEXT');
// Nearest-salesman assignment (20 Nov 2026): the town or PIN code a field person works from, used when they have no
// GPS today (services/india-places.js turns it into a map position). Blank = not used; additive, nothing else changes.
if (!usersCols.includes('base_city')) db.exec('ALTER TABLE users ADD COLUMN base_city TEXT');
// Languages a salesman speaks (30 Nov 2026, comma list from config/languages.js), set by the Super Admin in Team & users.
if (!usersCols.includes('languages')) db.exec('ALTER TABLE users ADD COLUMN languages TEXT');
// The customer's 6-digit PIN code (20 Nov 2026): the most exact place we get for free; used for nearest-salesman
// assignment and to fill a missing city / state. Additive.
try { if (!db.prepare('PRAGMA table_info(leads)').all().some((c) => c.name === 'pincode')) db.exec('ALTER TABLE leads ADD COLUMN pincode TEXT'); } catch (_) { /* leads created by schema.sql */ }
// The customer's map position (1 Dec 2026, "Nearby"): from the salesman's phone GPS at the customer, a Google Maps /
// WhatsApp location link, or typed coordinates. geo_source says which.
try {
  const lc = db.prepare('PRAGMA table_info(leads)').all().map((c) => c.name);
  [['geo_lat', 'REAL'], ['geo_lng', 'REAL'], ['geo_source', 'TEXT'], ['geo_set_at', 'INTEGER'], ['geo_set_by', 'INTEGER']].forEach(([c, t]) => { if (!lc.includes(c)) db.exec(`ALTER TABLE leads ADD COLUMN ${c} ${t}`); });
} catch (_) { /* leads created by schema.sql */ }
// The language the customer asked for on a call ("Language barrier", 30 Nov 2026).
try { if (!db.prepare('PRAGMA table_info(leads)').all().some((c) => c.name === 'preferred_language')) db.exec('ALTER TABLE leads ADD COLUMN preferred_language TEXT'); } catch (_) { /* leads created by schema.sql */ }
// Area / locality within the city (20 Nov 2026), picked from the PIN code's localities or typed. Additive.
try { if (!db.prepare('PRAGMA table_info(leads)').all().some((c) => c.name === 'area')) db.exec('ALTER TABLE leads ADD COLUMN area TEXT'); } catch (_) { /* leads created by schema.sql */ }
// Why an enquiry went to that person, e.g. "nearest: 12 km from Mysuru (base Mysuru)" (20 Nov 2026, additive).
try { if (!db.prepare('PRAGMA table_info(assignment_history)').all().some((c) => c.name === 'detail')) db.exec('ALTER TABLE assignment_history ADD COLUMN detail TEXT'); } catch (_) { /* table created by schema.sql */ }
// State/product-team routing (Sales, Service, AMC all reuse this): a staff member restricted
// to specific products only receives leads/complaints/visits for those products; blank still
// means "everything in their state/city", so existing staff are unaffected until configured.
if (!usersCols.includes('assigned_products')) db.exec('ALTER TABLE users ADD COLUMN assigned_products TEXT');
// users predates this column (persistent round-robin tiebreak in pickLeastLoadedStaff —
// whoever hasn't received a new lead in the longest time goes next among equally-caught-up
// candidates; null sorts first so a brand-new rep enters the rotation immediately).
if (!usersCols.includes('last_assigned_at')) db.exec('ALTER TABLE users ADD COLUMN last_assigned_at INTEGER');
// users predates this column (Sales Manager -> Salesperson/Service Engineer reporting line,
// for the Branch/State Head hierarchy drill-down) — nullable, no reporting line by default.
if (!usersCols.includes('manager_id')) db.exec('ALTER TABLE users ADD COLUMN manager_id INTEGER');
// users predates these columns (availability status & break tracking)
if (!usersCols.includes('availability_status')) db.exec("ALTER TABLE users ADD COLUMN availability_status TEXT NOT NULL DEFAULT 'Active'");
if (!usersCols.includes('break_started_at')) db.exec('ALTER TABLE users ADD COLUMN break_started_at INTEGER');
if (!usersCols.includes('break_ended_at')) db.exec('ALTER TABLE users ADD COLUMN break_ended_at INTEGER');
if (!usersCols.includes('break_type')) db.exec('ALTER TABLE users ADD COLUMN break_type TEXT');
if (!usersCols.includes('telephony_enabled')) db.exec('ALTER TABLE users ADD COLUMN telephony_enabled INTEGER NOT NULL DEFAULT 0');
if (!usersCols.includes('business_mobile_number')) db.exec('ALTER TABLE users ADD COLUMN business_mobile_number TEXT');
if (!usersCols.includes('telephony_provider')) db.exec("ALTER TABLE users ADD COLUMN telephony_provider TEXT DEFAULT 'exotel'");
if (!usersCols.includes('provider_agent_identifier')) db.exec('ALTER TABLE users ADD COLUMN provider_agent_identifier TEXT');
if (!usersCols.includes('caller_id_override')) db.exec('ALTER TABLE users ADD COLUMN caller_id_override TEXT');
db.prepare("UPDATE users SET availability_status = 'Active' WHERE availability_status IS NULL").run();

// attendance predates this column (break tracking); add it if an existing db doesn't have it yet.
const attendanceCols = db.prepare("PRAGMA table_info(attendance)").all().map((c) => c.name);
if (!attendanceCols.includes('breaks')) db.exec("ALTER TABLE attendance ADD COLUMN breaks TEXT DEFAULT '[]'");
const { DEFAULT_TIER_BY_ROLE } = require('../middleware/auth');
const { BRANCH_STATES } = require('../config/organization');
db.prepare('SELECT id, role FROM users WHERE tier IS NULL').all().forEach((u) => {
  const def = DEFAULT_TIER_BY_ROLE[u.role] || DEFAULT_TIER_BY_ROLE.staff;
  db.prepare('UPDATE users SET tier = ?, access_scope = ? WHERE id = ?').run(def.tier, def.access_scope, u.id);
});

// Seed states for the demo staff accounts, used by the lead importer's state-based auto-assign.
// Only applied while state is still unset, so a later admin edit via the UI is never overwritten.
const DEMO_STAFF_STATES = {
  'rajesh@technopac.com': 'Karnataka',
  'priya@technopac.com': 'Tamil Nadu',
  'arjun@technopac.com': 'Kerala',
};
Object.entries(DEMO_STAFF_STATES).forEach(([email, state]) => {
  db.prepare('UPDATE users SET state = ? WHERE email = ? AND state IS NULL').run(state, email);
});

// Existing records created before the branch structure are backfilled where their state is
// one of Technopac's operating branches. No unrelated state is guessed or overwritten.
BRANCH_STATES.forEach((state) => {
  db.prepare('UPDATE leads SET branch = ? WHERE lower(trim(state)) = lower(?) AND branch IS NULL').run(state, state);
  db.prepare('UPDATE users SET branch = ? WHERE lower(trim(state)) = lower(?) AND branch IS NULL').run(state, state);
});

// ---- Branch dimension migration -------------------------------------------------------------
// Historically `branches` was keyed on `state` (state TEXT PRIMARY KEY), which made a branch
// and a state the same thing and structurally impossible to run two branches in one state.
// Branch heads were therefore scoped to a whole state, and city was never part of authorization.
//
// This rebuilds `branches` as a real dimension with its own surrogate identity:
//   id INTEGER PRIMARY KEY AUTOINCREMENT  — the stable branch key every scope check uses
//   code TEXT UNIQUE                       — stable slug ('ka-bengaluru'), used by imports/APIs
//   state TEXT NOT NULL                   — parent state, now NON-unique (many branches/state)
//   city TEXT                             — optional, lets one state hold several city branches
// `branch_name` and `state` are kept under their ORIGINAL names and both keep their original
// meaning, so every existing query (routes/settings.js, routes/attendance.js geofencing,
// routes/state-panel.js /all) keeps working unchanged against the new table.
//
// Idempotent: guarded on the absence of the `id` column, and the legacy rows are copied before
// the old table is dropped. Runs inside the existing boot transaction-free migration block that
// already ALTERs every other table in this file.
{
  const branchCols = db.prepare('PRAGMA table_info(branches)').all().map((c) => c.name);
  if (!branchCols.includes('id')) {
    db.exec('ALTER TABLE branches RENAME TO branches_legacy_statekey');
    db.exec(`CREATE TABLE branches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      branch_name TEXT NOT NULL,
      state TEXT NOT NULL,
      city TEXT,
      lat REAL,
      lng REAL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL
    )`);
    // code is derived from the state so a pre-migration branch keeps a deterministic, readable
    // slug. Only ever used when `code` is absent (a second migration pass), never rewritten.
    db.exec(`INSERT OR IGNORE INTO branches (code, branch_name, state, city, lat, lng, is_active, created_at)
      SELECT lower(replace(replace(trim(state), ' ', '-'), '/', '-')),
             COALESCE(NULLIF(trim(branch_name), ''), state),
             state, NULL, lat, lng, COALESCE(is_active, 1), COALESCE(created_at, 0)
      FROM branches_legacy_statekey`);
    db.exec('DROP TABLE branches_legacy_statekey');
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_branches_state ON branches(state)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_branches_code ON branches(code)');

  // `code` is nullable on purpose. Plenty of existing callers (the setup console, the import
  // scripts, and several regression suites) still INSERT branches supplying only
  // (state, branch_name). With NOT NULL those inserts are a constraint violation, and because
  // those callers use INSERT OR IGNORE the failure is SILENT — the branch never becomes active,
  // canonicalState() then rejects its state, and it surfaces much later as "no engineer found
  // covering state X" rather than as a schema problem. `id` remains the NOT NULL authorization
  // key; `code` is only a stable external/import slug, so a boot-time backfill is sufficient and
  // authorization is unaffected by a temporarily empty code.
  db.exec(`UPDATE branches
     SET code = lower(replace(replace(trim(COALESCE(NULLIF(branch_name,''), state)), ' ', '-'), '/', '-'))
   WHERE code IS NULL OR trim(code) = ''`);
}

// Seed `branches` once from config/organization.js's bootstrap defaults — after this, the
// table (not the config file) is the live source of truth (routes/settings.js).
{
  const { BRANCH_STATES: seedStates, BRANCH_COORDINATES: seedCoords } = require('../config/organization');
  const insertBranch = db.prepare('INSERT OR IGNORE INTO branches (code, branch_name, state, lat, lng, is_active, created_at) VALUES (?,?,?,?,?,1,?)');
  seedStates.forEach((state) => {
    const coord = seedCoords[state] || {};
    insertBranch.run(state.toLowerCase().replace(/\s+/g, '-'), state, state, coord.lat ?? null, coord.lng ?? null, Date.now());
  });
}

// ---- branch_id backfill --------------------------------------------------------------------
// Every branch-scoped table gains a real foreign-key-shaped `branch_id`. The existing free-text
// `branch` column is deliberately LEFT IN PLACE as a denormalized display label (hundreds of
// queries, exports and UI renderers read it) — branch_id is the authoritative authorization key
// and `branch` is only ever a fallback for rows whose branch_id could not be resolved.
//
// Resolution order per row: exact `branch` text match against a branch name, then a case-
// insensitive match, then fall back to the row's own `state`. Rows that match nothing (leads in
// Gujarat / Delhi NCR / Maharashtra, which are outside the operating structure) stay NULL — they
// are legitimately unassigned to a branch and must NOT be guessed into one.
{
  // Additive column adds, guarded so the migration is safe to re-run on every boot.
  ['users', 'leads', 'service_complaints', 'dealers', 'pilot_feedback'].forEach((table) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (!cols.includes('branch_id')) db.exec(`ALTER TABLE ${table} ADD COLUMN branch_id INTEGER`);
    if (table === 'users' && !cols.includes('assigned_branch_ids')) db.exec('ALTER TABLE users ADD COLUMN assigned_branch_ids TEXT');
  });

  const resolveBranchId = db.prepare('SELECT id FROM branches WHERE lower(trim(branch_name)) = lower(trim(?)) LIMIT 1');
  const resolveBranchIdLoose = db.prepare('SELECT id FROM branches WHERE lower(trim(branch_name)) = lower(trim(?)) OR lower(trim(state)) = lower(trim(?)) ORDER BY id LIMIT 1');

  const backfill = db.transaction((table, allowStateFallback) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (!cols.includes('branch_id') || !cols.includes('branch')) return 0;
    const rows = db.prepare(`SELECT rowid AS rid, branch, state FROM ${table} WHERE branch_id IS NULL`).all();
    const set = db.prepare(`UPDATE ${table} SET branch_id = ? WHERE rowid = ?`);
    let resolved = 0;
      rows.forEach((r) => {
        // Fall back to the row's own state ONLY for entity records. A lead whose state is
        // Karnataka genuinely belongs to the Karnataka branch, so inferring is correct. For
        // `users` it is NOT: a branch_wise manager whose branch label matches no branch (typo,
        // retired office, unrecognised branch) would be silently promoted to their entire state,
        // re-widening the exact scope routes/branch-scope.js is meant to deny. An unresolvable
        // user stays unscoped and reads as "no access", which is the safe direction.
        const hit = (r.branch && resolveBranchId.get(r.branch)) || (r.branch && resolveBranchIdLoose.get(r.branch, r.branch))
          || (allowStateFallback && r.state ? resolveBranchIdLoose.get(r.state, r.state) : null);
        if (hit && hit.id) { set.run(hit.id, r.rid); resolved += 1; }
      });
      return resolved;
    });

  ['users', 'leads', 'service_complaints', 'dealers', 'pilot_feedback']
    .forEach((table) => backfill.immediate(table, table !== 'users')); // takes the write lock first: a read-then-write start-up transaction failed at once when another process opening the same file wrote in between (21 Dec 2026)

  // A user whose branch label is present but whose branch_id did not resolve above. Resolve it
  // from the LABEL ONLY — deliberately never from `state`.
  //
  // Falling back to state here would silently re-widen a branch_wise user whose branch label
  // matches nothing (typo, retired branch, unrecognised office) to their entire state, which is
  // exactly the over-scope routes/branch-scope.js is built to deny. A user with NO branch label at
  // all is a different case: the existing backfill above already copies their state into `branch`
  // when that state is a real operating branch, so by this point a NULL label with a NULL
  // branch_id simply stays unscoped and reads as "no access".
  db.exec(`UPDATE users SET branch_id = (
      SELECT b.id FROM branches b
      WHERE lower(trim(b.branch_name)) = lower(trim(users.branch))
      ORDER BY b.id LIMIT 1
    )
    WHERE branch_id IS NULL AND branch IS NOT NULL`);
}

// Authoritative branch-scope indexes. Branch-scoping is the hot path for every branch-head and
// state-head read; without these each panel request is a full table scan plus JS filtering.
db.exec('CREATE INDEX IF NOT EXISTS idx_leads_branch_id ON leads(branch_id)');
db.exec('CREATE INDEX IF NOT EXISTS idx_leads_branch_status ON leads(branch_id, status)');
db.exec('CREATE INDEX IF NOT EXISTS idx_leads_state_status ON leads(state, status)');
db.exec('CREATE INDEX IF NOT EXISTS idx_leads_state_created ON leads(state, created_at)');
db.exec('CREATE INDEX IF NOT EXISTS idx_users_branch_id ON users(branch_id)');
db.exec('CREATE INDEX IF NOT EXISTS idx_sc_branch_id ON service_complaints(branch_id)');
db.exec('CREATE INDEX IF NOT EXISTS idx_sc_branch_status ON service_complaints(branch_id, status)');
db.exec('CREATE INDEX IF NOT EXISTS idx_dealers_branch_id ON dealers(branch_id)');
db.exec('CREATE INDEX IF NOT EXISTS idx_quotations_lead_created ON quotations(lead_id, created_at)');
db.exec('CREATE INDEX IF NOT EXISTS idx_orders_lead_date ON orders(lead_id, order_date)');
db.exec('CREATE INDEX IF NOT EXISTS idx_attendance_date_status ON attendance(work_date, status)');

// Seed the "Chatbot Integration" system account once — routes/service-complaints-webhook.js
// (the DocIntel AI chatbot's public support-ticket sync) needs a real users.id to attribute
// service_complaints.logged_by to, since that column is NOT NULL. Never meant to be logged
// into — the password is a random value nobody is given, this row exists purely as an
// attribution marker, same idea as a "system" author on an audit trail. is_active=1 only so it
// doesn't get filtered out of active-staff queries by accident; it's never a login candidate
// since nobody has its password and it's never surfaced as an assignable owner anywhere.
if (!db.prepare("SELECT 1 FROM users WHERE email = 'chatbot-integration@technopac.com'").get()) {
  const bcrypt = require('bcryptjs');
  const crypto = require('crypto');
  db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, is_active, must_change_password, created_at)
    VALUES (?,?,?,?,?,?,1,1,?)`)
    .run('Chatbot Integration', 'chatbot-integration@technopac.com', bcrypt.hashSync(crypto.randomBytes(32).toString('hex'), 10),
      'staff', 'support', 'self_leads_only', Date.now());
}

// Provision standard regional frontline sales engineers in development/test only (never in production)
if (process.env.NODE_ENV !== 'production' && process.env.SEED_DEMO_USERS !== 'false') {
  const regionalStaffSeeds = [
    { name: 'Suresh Rao', email: 'suresh@technopac.com', state: 'Telangana', branch: 'Telangana' },
    { name: 'Kiran Kumar', email: 'kiran@technopac.com', state: 'Andhra Pradesh', branch: 'Andhra Pradesh' },
    { name: 'Nitin Joshi', email: 'nitin@technopac.com', state: 'Maharashtra', branch: 'Maharashtra' },
  ];
  const insertRegionalStaff = db.prepare(`
    INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, availability_status, must_change_password, created_at)
    VALUES (?, ?, ?, 'staff', 'sales_engineer', 'self_leads_only', ?, ?, 1, 'active', 0, ?)
  `);
  for (const staff of regionalStaffSeeds) {
    if (!db.prepare('SELECT 1 FROM users WHERE email = ?').get(staff.email)) {
      const bcrypt = require('bcryptjs');
      insertRegionalStaff.run(staff.name, staff.email, bcrypt.hashSync('staff123', 10), staff.state, staff.branch, Date.now());
    }
  }
}

// notifications predates these columns; add them if an existing db doesn't have them yet.
const notificationsCols = db.prepare("PRAGMA table_info(notifications)").all().map((c) => c.name);
if (!notificationsCols.includes('lead_id')) {
  db.exec('ALTER TABLE notifications ADD COLUMN lead_id TEXT');
}
if (!notificationsCols.includes('due_at')) {
  db.exec('ALTER TABLE notifications ADD COLUMN due_at INTEGER');
}
if (!notificationsCols.includes('read_at')) {
  db.exec('ALTER TABLE notifications ADD COLUMN read_at INTEGER');
}

// Ensure field_expenses table exists
db.exec(`CREATE TABLE IF NOT EXISTS field_expenses (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  lead_id TEXT,
  visit_date TEXT NOT NULL,
  category TEXT NOT NULL,
  amount REAL NOT NULL,
  receipt_path TEXT,
  notes TEXT,
  advance_id INTEGER,
  route_start TEXT,
  route_destination TEXT,
  distance_km REAL,
  status TEXT NOT NULL DEFAULT 'pending',
  approved_by INTEGER,
  approved_at INTEGER,
  fin_verified_by INTEGER,
  fin_verified_at INTEGER,
  fin_note TEXT,
  payment_status TEXT,
  payment_amount REAL,
  paid_by INTEGER,
  paid_at INTEGER,
  payment_ref TEXT,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(user_id) REFERENCES users(id),
  FOREIGN KEY(lead_id) REFERENCES leads(id),
  FOREIGN KEY(approved_by) REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_field_expenses_user_id ON field_expenses(user_id);
CREATE INDEX IF NOT EXISTS idx_field_expenses_lead_id ON field_expenses(lead_id);
CREATE INDEX IF NOT EXISTS idx_field_expenses_visit_date ON field_expenses(visit_date);
`);
// Trip advances are linked explicitly to claims. Additive migration keeps all existing claims unchanged.
if (!db.prepare('PRAGMA table_info(field_expenses)').all().some((c) => c.name === 'advance_id')) {
  db.exec('ALTER TABLE field_expenses ADD COLUMN advance_id INTEGER');
}
for (const [col, ddl] of [['payment_amount', 'REAL'], ['fin_verified_by', 'INTEGER'], ['fin_verified_at', 'INTEGER'], ['fin_note', 'TEXT'], ['payment_status', 'TEXT'], ['paid_by', 'INTEGER'], ['paid_at', 'INTEGER'], ['payment_ref', 'TEXT']]) {
  if (!db.prepare('PRAGMA table_info(field_expenses)').all().some((c) => c.name === col)) db.exec(`ALTER TABLE field_expenses ADD COLUMN ${col} ${ddl}`);
}

// Ensure whatsapp_inbound_messages table exists
db.exec(`CREATE TABLE IF NOT EXISTS whatsapp_inbound_messages (
  id TEXT PRIMARY KEY,
  phone TEXT NOT NULL,
  message_text TEXT NOT NULL,
  matched_lead_id TEXT,
  action_taken TEXT NOT NULL,
  reply_sent TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_wa_inbound_phone ON whatsapp_inbound_messages(phone);
CREATE INDEX IF NOT EXISTS idx_wa_inbound_created_at ON whatsapp_inbound_messages(created_at);
`);

// Ensure telephony_calls table exists
db.exec(`CREATE TABLE IF NOT EXISTS telephony_calls (
  id TEXT PRIMARY KEY,
  lead_id TEXT,
  customer_id TEXT,
  salesperson_id INTEGER NOT NULL,
  direction TEXT NOT NULL DEFAULT 'outbound',
  provider TEXT NOT NULL DEFAULT 'unconfigured',
  provider_call_id TEXT UNIQUE,
  caller_number TEXT NOT NULL,
  recipient_number TEXT NOT NULL,
  business_number TEXT,
  status TEXT NOT NULL DEFAULT 'initiated',
  started_at INTEGER NOT NULL,
  answered_at INTEGER,
  ended_at INTEGER,
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  recording_url TEXT,
  recording_status TEXT NOT NULL DEFAULT 'none',
  recording_duration_seconds INTEGER,
  disposition TEXT,
  notes TEXT,
  metadata TEXT DEFAULT '{}',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY(lead_id) REFERENCES leads(id),
  FOREIGN KEY(salesperson_id) REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_telephony_calls_lead_id ON telephony_calls(lead_id);
CREATE INDEX IF NOT EXISTS idx_telephony_calls_customer_id ON telephony_calls(customer_id);
CREATE INDEX IF NOT EXISTS idx_telephony_calls_salesperson_id ON telephony_calls(salesperson_id);
CREATE INDEX IF NOT EXISTS idx_telephony_calls_provider_call_id ON telephony_calls(provider_call_id);
CREATE INDEX IF NOT EXISTS idx_telephony_calls_status ON telephony_calls(status);
CREATE INDEX IF NOT EXISTS idx_telephony_calls_created_at ON telephony_calls(created_at);
CREATE INDEX IF NOT EXISTS idx_telephony_calls_started_at ON telephony_calls(started_at); -- 24 Dec 2026 (NEW-IS-03): missed-call matching reads calls by start time
`);

// Ensure outbound_messages table exists
db.exec(`CREATE TABLE IF NOT EXISTS outbound_messages (
  id TEXT PRIMARY KEY,
  channel TEXT NOT NULL,
  recipient TEXT NOT NULL,
  template TEXT NOT NULL,
  subject TEXT,
  body TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  lead_id TEXT,
  status TEXT NOT NULL DEFAULT 'queued',
  delivery_mode TEXT NOT NULL DEFAULT 'log',
  step_number INTEGER DEFAULT 1,
  error_message TEXT,
  external_id TEXT,
  token TEXT,
  sent_at INTEGER,
  delivered_at INTEGER,
  read_at INTEGER,
  replied_at INTEGER,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(lead_id) REFERENCES leads(id)
);
CREATE INDEX IF NOT EXISTS idx_outbound_messages_lead_id ON outbound_messages(lead_id);
CREATE INDEX IF NOT EXISTS idx_outbound_messages_entity ON outbound_messages(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_outbound_messages_status ON outbound_messages(status);
CREATE INDEX IF NOT EXISTS idx_outbound_messages_external_id ON outbound_messages(external_id);
CREATE INDEX IF NOT EXISTS idx_outbound_messages_token ON outbound_messages(token);
CREATE INDEX IF NOT EXISTS idx_outbound_messages_created_at ON outbound_messages(created_at);

CREATE TABLE IF NOT EXISTS user_targets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  month TEXT NOT NULL,
  target_won_deals INTEGER DEFAULT 0,
  target_calls INTEGER DEFAULT 0,
  target_service_sla INTEGER DEFAULT 0,
  created_by INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY(user_id) REFERENCES users(id),
  FOREIGN KEY(created_by) REFERENCES users(id),
  UNIQUE(user_id, month)
);
CREATE INDEX IF NOT EXISTS idx_user_targets_user_month ON user_targets(user_id, month);

CREATE TABLE IF NOT EXISTS user_achievements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  badge_key TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  points_awarded INTEGER DEFAULT 0,
  awarded_at INTEGER NOT NULL,
  month TEXT,
  FOREIGN KEY(user_id) REFERENCES users(id),
  UNIQUE(user_id, badge_key, month)
);
CREATE INDEX IF NOT EXISTS idx_user_achievements_user ON user_achievements(user_id);

CREATE TABLE IF NOT EXISTS employee_kudos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_user_id INTEGER NOT NULL,
  to_user_id INTEGER NOT NULL,
  message TEXT NOT NULL,
  badge_icon TEXT DEFAULT '👏',
  points INTEGER DEFAULT 5,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(from_user_id) REFERENCES users(id),
  FOREIGN KEY(to_user_id) REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_employee_kudos_to_user ON employee_kudos(to_user_id);
CREATE INDEX IF NOT EXISTS idx_employee_kudos_created_at ON employee_kudos(created_at);

CREATE TABLE IF NOT EXISTS user_incentives (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  month TEXT NOT NULL,
  points_earned INTEGER DEFAULT 0,
  target_met INTEGER DEFAULT 0,
  tier_name TEXT DEFAULT 'Standard',
  estimated_incentive_inr REAL DEFAULT 0,
  status TEXT DEFAULT 'accrued',
  notes TEXT,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY(user_id) REFERENCES users(id),
  UNIQUE(user_id, month)
);
CREATE INDEX IF NOT EXISTS idx_user_incentives_user_month ON user_incentives(user_id, month);

-- Service Engineer Phase 1: Normalized Equipment & Warranty Tables
CREATE TABLE IF NOT EXISTS machines (
  id TEXT PRIMARY KEY,
  serial_number TEXT UNIQUE,
  model_name TEXT NOT NULL,
  customer_lead_id TEXT,
  order_id TEXT,
  installation_context TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY(customer_lead_id) REFERENCES leads(id),
  FOREIGN KEY(order_id) REFERENCES orders(id)
);
CREATE INDEX IF NOT EXISTS idx_machines_serial ON machines(serial_number);
CREATE INDEX IF NOT EXISTS idx_machines_customer ON machines(customer_lead_id);
CREATE INDEX IF NOT EXISTS idx_machines_order ON machines(order_id);

CREATE TABLE IF NOT EXISTS warranties (
  id TEXT PRIMARY KEY,
  machine_id TEXT NOT NULL,
  start_date INTEGER,
  end_date INTEGER,
  status TEXT NOT NULL DEFAULT 'Not Available',
  source TEXT,
  terms TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY(machine_id) REFERENCES machines(id)
);
CREATE INDEX IF NOT EXISTS idx_warranties_machine_id ON warranties(machine_id);
`);

// Add machine_id to service_complaints and service_visits if missing
try {
  const scCols = db.prepare('PRAGMA table_info(service_complaints)').all().map(c => c.name);
  if (!scCols.includes('machine_id')) {
    db.exec('ALTER TABLE service_complaints ADD COLUMN machine_id TEXT;');
  }
} catch (_) {}

try {
  const svCols = db.prepare('PRAGMA table_info(service_visits)').all().map(c => c.name);
  if (!svCols.includes('machine_id')) {
    db.exec('ALTER TABLE service_visits ADD COLUMN machine_id TEXT;');
  }
} catch (_) {}

// HRMS Portal & Performance Engine migrations
try {
  const userCols = db.prepare('PRAGMA table_info(users)').all().map(c => c.name);
  if (!userCols.includes('department')) {
    db.exec('ALTER TABLE users ADD COLUMN department TEXT;');
  }
  if (!userCols.includes('designation')) {
    db.exec('ALTER TABLE users ADD COLUMN designation TEXT;');
  }
  if (!userCols.includes('joining_date')) {
    db.exec('ALTER TABLE users ADD COLUMN joining_date TEXT;');
  }
  if (!userCols.includes('employee_code')) {
    db.exec('ALTER TABLE users ADD COLUMN employee_code TEXT;');
  }
  if (!userCols.includes('skills')) {
    db.exec('ALTER TABLE users ADD COLUMN skills TEXT;');
  }
  if (!userCols.includes('dob')) {
    db.exec('ALTER TABLE users ADD COLUMN dob TEXT;');
  }
  if (!userCols.includes('password_changed_at')) {
    db.exec('ALTER TABLE users ADD COLUMN password_changed_at INTEGER;');
  }
  if (!userCols.includes('failed_login_attempts')) {
    db.exec('ALTER TABLE users ADD COLUMN failed_login_attempts INTEGER DEFAULT 0;');
  }
  if (!userCols.includes('lockout_until')) {
    db.exec('ALTER TABLE users ADD COLUMN lockout_until INTEGER;');
  }

  // Atomic ID sequences & Database-level unique index on employee_code
  db.exec(`
    CREATE TABLE IF NOT EXISTS id_sequences (
      sequence_key TEXT PRIMARY KEY,
      current_val INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    );
  `);
  // Duplicate employee codes already in a database must not stop the server; the routes still refuse new duplicates.
  try {
    db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_users_employee_code_unique
      ON users(UPPER(TRIM(employee_code)))
      WHERE employee_code IS NOT NULL AND TRIM(employee_code) != ''`);
  } catch (e) {
    console.warn('[Migration] Employee-code unique index not created (existing duplicate codes need cleanup):', e.message);
  }

  // Quotation approval workflow (23 Oct 2026): each uploaded document belongs to a quotation revision (additive, nullable;
  // existing rows are treated as belonging to the quotation's current revision).
  try {
    const qfCols = db.prepare('PRAGMA table_info(quotation_files)').all().map((c) => c.name);
    if (qfCols.length && !qfCols.includes('version_number')) db.exec('ALTER TABLE quotation_files ADD COLUMN version_number INTEGER');
  } catch (e) {
    console.warn('[Migration] quotation_files.version_number not added:', e.message);
  }

  // Accounts panel (24 Oct 2026): a credit hold flagged by Accounts on an order (spec 2.14 "flag credit holds ... to
  // authorised managers"). Additive and nullable; it is a flag with a reason and history, it does not block anything.
  try {
    const ordCols = db.prepare('PRAGMA table_info(orders)').all().map((c) => c.name);
    if (ordCols.length && !ordCols.includes('credit_hold')) db.exec('ALTER TABLE orders ADD COLUMN credit_hold INTEGER NOT NULL DEFAULT 0');
    if (ordCols.length && !ordCols.includes('credit_hold_reason')) db.exec('ALTER TABLE orders ADD COLUMN credit_hold_reason TEXT');
    if (ordCols.length && !ordCols.includes('credit_hold_by')) db.exec('ALTER TABLE orders ADD COLUMN credit_hold_by INTEGER');
    if (ordCols.length && !ordCols.includes('credit_hold_at')) db.exec('ALTER TABLE orders ADD COLUMN credit_hold_at INTEGER');
  } catch (e) {
    console.warn('[Migration] orders.credit_hold not added:', e.message);
  }

  // Team Status (24 Oct 2026): the call outcome saved with each call log, so calls can be counted by outcome. Additive,
  // nullable; older call rows keep it empty and are read from their note text.
  try {
    const laCols = db.prepare('PRAGMA table_info(lead_actions)').all().map((c) => c.name);
    if (laCols.length && !laCols.includes('disposition')) db.exec('ALTER TABLE lead_actions ADD COLUMN disposition TEXT');
    const laAdd = {
      direction: 'TEXT', contact_name: 'TEXT', communication_at: 'INTEGER', purpose: 'TEXT', customer_requirements: 'TEXT',
      customer_questions: 'TEXT', objections: 'TEXT', agreed_next_steps: 'TEXT', attachment_name: 'TEXT', interaction_data: 'TEXT',
      customer_response: 'TEXT', response_remarks: 'TEXT', response_status: "TEXT NOT NULL DEFAULT 'recorded'", response_status_note: 'TEXT',
      response_assignee_id: 'INTEGER', response_updated_at: 'INTEGER', response_updated_by: 'INTEGER', objection_category: 'TEXT',
      objection_status: 'TEXT', objection_resolution: 'TEXT',
    };
    Object.entries(laAdd).forEach(([name, type]) => { if (laCols.length && !laCols.includes(name)) db.exec(`ALTER TABLE lead_actions ADD COLUMN ${name} ${type}`); });
  } catch (e) {
    console.warn('[Migration] lead_actions communication fields not added:', e.message);
  }

  // Customer-response workflows (9 Dec 2026, Part 2): link auto-created work to the response that
  // requested it. Additive so existing tasks and reminder history remain untouched.
  try {
    const taskCols = db.prepare('PRAGMA table_info(tasks)').all().map((c) => c.name);
    if (taskCols.length && !taskCols.includes('response_action_id')) db.exec('ALTER TABLE tasks ADD COLUMN response_action_id INTEGER');
  } catch (e) {
    console.warn('[Migration] tasks.response_action_id not added:', e.message);
  }

  // State Head Enquiries (23 Oct 2026): optional enquiry priority (high|medium|low) set by a person; nullable, no
  // backfill and no derived default - an enquiry nobody has prioritised shows as not set.
  try {
    const lpCols = db.prepare('PRAGMA table_info(leads)').all().map((c) => c.name);
    if (lpCols.length && !lpCols.includes('priority')) db.exec('ALTER TABLE leads ADD COLUMN priority TEXT');
  } catch (e) {
    console.warn('[Migration] leads.priority not added:', e.message);
  }

  // Team tracker (23 Oct 2026): monthly revenue target per salesperson, set by management (additive, nullable).
  try {
    const targetCols = db.prepare('PRAGMA table_info(user_targets)').all().map((c) => c.name);
    if (targetCols.length && !targetCols.includes('target_revenue')) db.exec('ALTER TABLE user_targets ADD COLUMN target_revenue REAL');
  } catch (e) {
    console.warn('[Migration] user_targets.target_revenue not added:', e.message);
  }

  // Backfill default departments & designations for existing users based on tier
  db.exec(`
    UPDATE users SET 
      employee_code = COALESCE(employee_code, 'TP-' || printf('%04d', id)),
      department = CASE 
        WHEN department IS NOT NULL AND department != '' THEN department
        WHEN tier = 'super_admin' THEN 'Executive Management'
        WHEN tier = 'branch_head' THEN 'Branch Operations'
        WHEN tier = 'sales_engineer' THEN 'Sales'
        WHEN tier = 'service_engineer' THEN 'Service'
        WHEN tier = 'accounts' THEN 'Accounts & Finance'
        ELSE 'General'
      END,
      designation = CASE 
        WHEN designation IS NOT NULL AND designation != '' THEN designation
        WHEN tier = 'super_admin' THEN 'Super Admin'
        WHEN tier = 'branch_head' THEN 'Branch Head'
        WHEN tier = 'sales_engineer' THEN 'Sales Engineer'
        WHEN tier = 'service_engineer' THEN 'Service Engineer'
        WHEN tier = 'accounts' THEN 'Accounts Executive'
        ELSE 'Staff Member'
      END,
      joining_date = COALESCE(joining_date, '2025-01-01')
    WHERE department IS NULL OR designation IS NULL OR employee_code IS NULL;
  `);

  // Seed sample Date of Birth for test employees only when demo seeding is explicitly enabled
  if (process.env.NODE_ENV !== 'production' && process.env.SEED_DEMO_DATA === 'true') {
    db.prepare(`UPDATE users SET dob = ? WHERE id = ? AND (dob IS NULL OR dob = '')`).run('1994-10-09', 2); // Rajesh Kumar (Oct 9)
    db.prepare(`UPDATE users SET dob = ? WHERE id = ? AND (dob IS NULL OR dob = '')`).run('1996-10-07', 3); // Priya Sharma (Oct 7 - Today)
    db.prepare(`UPDATE users SET dob = ? WHERE id = ? AND (dob IS NULL OR dob = '')`).run('1992-10-12', 4); // Arjun Mehta (Oct 12)
    db.prepare(`UPDATE users SET dob = ? WHERE id = ? AND (dob IS NULL OR dob = '')`).run('1990-10-10', 258); // Suresh Rao (Oct 10)
    db.prepare(`UPDATE users SET dob = ? WHERE id = ? AND (dob IS NULL OR dob = '')`).run('1995-10-11', 20); // Test Service Eng (Oct 11)
  }

  const targetCols = db.prepare('PRAGMA table_info(user_targets)').all().map(c => c.name);
  if (!targetCols.includes('target_revenue')) {
    db.exec('ALTER TABLE user_targets ADD COLUMN target_revenue REAL DEFAULT 0;');
  }
  if (!targetCols.includes('target_quotations')) {
    db.exec('ALTER TABLE user_targets ADD COLUMN target_quotations INTEGER DEFAULT 0;');
  }
  if (!targetCols.includes('target_visits')) {
    db.exec('ALTER TABLE user_targets ADD COLUMN target_visits INTEGER DEFAULT 0;');
  }
  if (!targetCols.includes('target_collections')) {
    db.exec('ALTER TABLE user_targets ADD COLUMN target_collections REAL DEFAULT 0;');
  }
  if (!targetCols.includes('role_type')) {
    db.exec('ALTER TABLE user_targets ADD COLUMN role_type TEXT;');
  }

  // Company Announcements, Events, and Job Openings
  db.exec(`
    CREATE TABLE IF NOT EXISTS company_announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      category TEXT DEFAULT 'General',
      target_tier TEXT DEFAULT 'all',
      target_branch_id INTEGER,
      created_by INTEGER,
      created_at INTEGER NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1
    );
    CREATE INDEX IF NOT EXISTS idx_announcements_created ON company_announcements(created_at);

    CREATE TABLE IF NOT EXISTS company_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT,
      event_date TEXT NOT NULL,
      event_time TEXT,
      event_type TEXT DEFAULT 'event',
      target_branch_id INTEGER,
      created_by INTEGER,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_events_date ON company_events(event_date);

    CREATE TABLE IF NOT EXISTS job_openings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      department TEXT NOT NULL,
      location TEXT NOT NULL,
      job_type TEXT DEFAULT 'Full-time',
      experience_required TEXT,
      description TEXT,
      status TEXT DEFAULT 'open',
      created_by INTEGER,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_jobs_status ON job_openings(status);
  `);

  // Seed sample announcements, events, and job openings only when demo seeding is explicitly enabled
  if (process.env.NODE_ENV !== 'production' && process.env.SEED_DEMO_DATA === 'true') {
    const annCount = db.prepare('SELECT count(*) as c FROM company_announcements').get().c;
    if (annCount === 0) {
      const now = Date.now();
      db.prepare(`
        INSERT INTO company_announcements (title, content, category, target_tier, created_at, is_active)
        VALUES (?, ?, ?, ?, ?, 1)
      `).run('Technopac Q3 All-Hands Review & FY27 Strategy Launch', 'Quarterly townhall scheduled for Friday 4 PM IST. All regional engineering and sales teams to join via video link.', 'Company', 'all', now);

      db.prepare(`
        INSERT INTO company_announcements (title, content, category, target_tier, created_at, is_active)
        VALUES (?, ?, ?, ?, ?, 1)
      `).run('Updated Field Travel & Conveyance Policy', 'New per-km reimbursement rates and lodging limits are effective from October 1st. Submit receipts via Field Expenses module.', 'Policy', 'all', now - 86400000);
    }

    const evtCount = db.prepare('SELECT count(*) as c FROM company_events').get().c;
    if (evtCount === 0) {
      const now = Date.now();
      db.prepare(`
        INSERT INTO company_events (title, description, event_date, event_time, event_type, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run('Product Engineering Webinar: VFFS Packaging Innovations', 'Live technical walk-through of new high-speed servo-driven packaging heads.', '2026-10-14', '15:00 IST', 'training', now);

      db.prepare(`
        INSERT INTO company_events (title, description, event_date, event_time, event_type, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run('Vijayadashami / Dussehra Corporate Holiday', 'All Technopac offices and manufacturing hubs closed for Vijayadashami celebration.', '2026-10-20', 'All Day', 'holiday', now);
    }

    const jobCount = db.prepare('SELECT count(*) as c FROM job_openings').get().c;
    if (jobCount === 0) {
      const now = Date.now();
      db.prepare(`
        INSERT INTO job_openings (title, department, location, job_type, experience_required, description, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run('Senior Application Specialist (Packaging Machinery)', 'Sales', 'Bangalore, KA', 'Full-time', '3-5 Years', 'Responsible for pouch machine technical trials and customer line integration across South India.', now);

      db.prepare(`
        INSERT INTO job_openings (title, department, location, job_type, experience_required, description, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run('Field Service Engineer (Hydraulics & Controls)', 'Service', 'Hyderabad, TS', 'Full-time', '2-4 Years', 'Support breakdown resolution and preventive maintenance for packaging automation equipment.', now);
    }
  }
} catch (e) {
  console.error('HRMS migrations notice:', e.message);
}

// Stage 1, 2, 3, 4, 5 & 6: Idempotent HRMS Attendance, Geofences, Expense Claims, Rewards, Self-Service, Company Hub & Payroll migrations
const { runStage1Migrations } = require('./stage1-migration');
const { runStage2Migrations } = require('./stage2-migration');
const { runStage3Migration } = require('./stage3-migration');
const { runStage4Migration } = require('./stage4-migration');
const { runStage5Migration } = require('./stage5-migration');
const { runStage6Migration } = require('./stage6-migration');

const stageMigrationsPromise = (async () => {
  await runStage1Migrations(db, DB_PATH);
  await runStage2Migrations(db, DB_PATH);
  await runStage3Migration(db, DB_PATH);
  await runStage4Migration(db, DB_PATH);
  await runStage5Migration(db, DB_PATH);
  await runStage6Migration(db, DB_PATH);
})();

// Every table's ID generator used to be `COUNT(*) + 1` — safe only as long as rows are never
// deleted. Once a row anywhere in the middle of the sequence is removed (test-data cleanup,
// an admin deleting a record), COUNT(*) drops below the highest number already in use and the
// very next insert regenerates an ID that already exists, failing on the PRIMARY KEY constraint
// with an unhandled 500. Basing it on the highest existing number instead is deletion-safe:
// the sequence only ever moves forward, regardless of gaps. Relies on every id being
// `${prefix}${4-digit zero-padded number}`, matching how every table already formats its ids.
// Safe, atomic employee ID generation in TP-YYYY-NNNN format backed by id_sequences table.
// Preserves every existing employee ID (e.g. TP-0001 through TP-0037) and isolates sequences by joining year.
function getNextEmployeeId(joiningDateOrYear) {
  let year = null;
  if (joiningDateOrYear) {
    const str = String(joiningDateOrYear).trim();
    const match = str.match(/(?:^|[^0-9])(20\d\d)(?:[^0-9]|$)/);
    if (match) {
      year = match[1];
    }
  }
  if (!year) {
    const now = new Date(Date.now() + 5.5 * 3600 * 1000);
    year = String(now.getUTCFullYear());
  }

  const sequenceKey = 'EMP_' + year;
  const nowMs = Date.now();

  const getNext = db.transaction(() => {
    let row = db.prepare('SELECT current_val FROM id_sequences WHERE sequence_key = ?').get(sequenceKey);
    let currentVal = 0;

    if (!row) {
      const prefix = 'TP-' + year + '-';
      const existingRows = db.prepare('SELECT employee_code FROM users WHERE UPPER(employee_code) LIKE UPPER(?)').all(prefix + '%');
      let maxNum = 0;
      for (const r of existingRows) {
        const parts = String(r.employee_code || '').trim().split('-');
        if (parts.length >= 3 && parts[1] === year) {
          const num = parseInt(parts[2], 10);
          if (!isNaN(num) && num > maxNum) maxNum = num;
        }
      }
      currentVal = maxNum;
      db.prepare('INSERT INTO id_sequences (sequence_key, current_val, updated_at) VALUES (?, ?, ?)').run(sequenceKey, currentVal, nowMs);
    } else {
      currentVal = row.current_val || 0;
    }

    let nextVal = currentVal + 1;
    let candidate = 'TP-' + year + '-' + String(nextVal).padStart(4, '0');

    while (db.prepare('SELECT 1 FROM users WHERE UPPER(TRIM(employee_code)) = UPPER(?)').get(candidate)) {
      nextVal += 1;
      candidate = 'TP-' + year + '-' + String(nextVal).padStart(4, '0');
    }

    db.prepare('UPDATE id_sequences SET current_val = ?, updated_at = ? WHERE sequence_key = ?').run(nextVal, nowMs, sequenceKey);
    return candidate;
  });

  return getNext();
}

function nextSequentialId(table, prefix) {
  const rows = db.prepare(`SELECT id FROM ${table} WHERE id LIKE ?`).all(`${prefix}%`);
  let maxNum = 0;
  for (const r of rows) {
    const suffix = r.id.slice(prefix.length);
    if (/^\d+$/.test(suffix)) {
      const num = parseInt(suffix, 10);
      if (num > maxNum) maxNum = num;
    }
  }
  return prefix + String(maxNum + 1).padStart(4, '0');
}

// 21 Dec 2026 (owner decision F): settings changes by a person need a reason and are logged (db/config-change-guard.js).
require('./config-change-guard').install(db);

module.exports = db;
module.exports.nextSequentialId = nextSequentialId;
module.exports.getNextEmployeeId = getNextEmployeeId;
module.exports.stageMigrationsPromise = stageMigrationsPromise;

try {
  const { initRbacAndDiscountTables } = require('../services/rbac-discount-engine');
  initRbacAndDiscountTables();
} catch (err) {
  console.error('[RBAC & Discount Engine Init Warning]:', err.message);
}

