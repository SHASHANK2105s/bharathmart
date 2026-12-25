-- Technopac CRM schema
-- Mirrors the flowchart stages: 1 Enquiry -> 2 Capture -> 3 Assignment ->
-- 4 Employee Actions -> 5A Technical Data -> 5 Quotation -> 6 Outcomes -> 7 AMC

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'staff',   -- 'admin' | 'staff' — coarse role, still used app-wide
  tier TEXT,                            -- fine-grained role tier, see middleware/auth.js TIERS
  access_scope TEXT,                    -- all_india | state_wise | branch_wise | self_leads_only
  state TEXT,                           -- for state_wise scoping
  branch TEXT,                          -- denormalized display label (legacy); branch_id below is authoritative
  branch_id INTEGER,                    -- FK -> branches(id): the real authorization key
  is_active INTEGER NOT NULL DEFAULT 1,
  must_change_password INTEGER NOT NULL DEFAULT 1,
  last_login_at INTEGER,
  assigned_cities TEXT,                 -- comma-separated city names a Sales Engineer covers; blank = whole state
  assigned_products TEXT,               -- comma-separated product/category names a Sales or Service Engineer
                                         -- covers (e.g. "Auto Pouch Packing Machine, Filling Machine" forms an
                                         -- ad-hoc "processing machine team"); blank = every product in their state/city
  last_assigned_at INTEGER,             -- persistent round-robin tiebreak (routes/leads.js pickLeastLoadedStaff)
  manager_id INTEGER,                   -- Sales Manager this user reports to (nullable) — Branch/State Head hierarchy drill-down
  availability_status TEXT NOT NULL DEFAULT 'Active', -- 'Active' | 'On Break' | 'Not Checked In'
  break_started_at INTEGER,             -- epoch ms when current break started
  break_ended_at INTEGER,               -- epoch ms when last break ended
  break_type TEXT,                      -- Lunch | Tea Break | Personal | Other
  telephony_enabled INTEGER NOT NULL DEFAULT 0, -- 1 if salesperson is enabled for cloud telephony
  business_mobile_number TEXT,          -- salesperson PSTN mobile dialed by provider
  telephony_provider TEXT DEFAULT 'exotel',
  provider_agent_identifier TEXT,       -- provider agent/user mapping id
  caller_id_override TEXT,              -- optional specific caller ID / DID
  account_status TEXT NOT NULL DEFAULT 'active',
  department TEXT,
  designation TEXT,
  employee_code TEXT,
  joining_date TEXT,
  skills TEXT,
  dob TEXT,
  password_changed_at INTEGER,          -- epoch ms when password was last changed / reset
  failed_login_attempts INTEGER NOT NULL DEFAULT 0, -- consecutive failed login attempts
  lockout_until INTEGER,                -- epoch ms until which account is locked out from logins
  created_at INTEGER NOT NULL,
  FOREIGN KEY(manager_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id INTEGER,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  details TEXT,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(actor_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS rbac_feature_permissions (
  target_type TEXT NOT NULL CHECK (target_type IN ('role', 'employee')),
  target_id TEXT NOT NULL,
  panel_id TEXT NOT NULL,
  feature_id TEXT NOT NULL,
  actions_json TEXT NOT NULL,
  reason TEXT NOT NULL,
  updated_by INTEGER,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (target_type, target_id, panel_id, feature_id),
  FOREIGN KEY(updated_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS rbac_panel_data_scopes (
  target_type TEXT NOT NULL CHECK (target_type IN ('role', 'employee')),
  target_id TEXT NOT NULL,
  panel_id TEXT NOT NULL,
  scope_key TEXT NOT NULL,
  reason TEXT NOT NULL,
  updated_by INTEGER,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (target_type, target_id, panel_id),
  FOREIGN KEY(updated_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS rbac_field_restrictions (
  target_type TEXT NOT NULL CHECK (target_type IN ('role', 'employee')),
  target_id TEXT NOT NULL,
  panel_id TEXT NOT NULL,
  feature_id TEXT NOT NULL,
  field_name TEXT NOT NULL,
  restriction TEXT NOT NULL CHECK (restriction IN ('hidden', 'readonly')),
  reason TEXT NOT NULL,
  updated_by INTEGER,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (target_type, target_id, panel_id, feature_id, field_name),
  FOREIGN KEY(updated_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS super_admin_panel_activation (
  panel_id TEXT PRIMARY KEY,
  is_enabled INTEGER NOT NULL DEFAULT 1 CHECK (is_enabled IN (0,1)),
  reason TEXT NOT NULL,
  updated_by INTEGER,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY(updated_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS super_admin_change_requests (
  id TEXT PRIMARY KEY,
  requester_id INTEGER NOT NULL,
  panel_id TEXT,
  feature_id TEXT,
  target_entity_type TEXT,
  target_entity_id TEXT,
  old_value TEXT,
  proposed_value TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','submitted','under_review','approved','rejected','returned','implemented','cancelled')),
  reviewer_id INTEGER,
  review_note TEXT,
  implemented_by INTEGER,
  implemented_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY(requester_id) REFERENCES users(id),
  FOREIGN KEY(reviewer_id) REFERENCES users(id),
  FOREIGN KEY(implemented_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS super_admin_change_request_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id TEXT NOT NULL,
  action TEXT NOT NULL,
  actor_id INTEGER,
  previous_status TEXT,
  new_status TEXT,
  note TEXT,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(request_id) REFERENCES super_admin_change_requests(id),
  FOREIGN KEY(actor_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS super_admin_workflow_configs (
  panel_id TEXT NOT NULL,
  workflow_key TEXT NOT NULL,
  config_json TEXT NOT NULL,
  reason TEXT NOT NULL,
  updated_by INTEGER,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(panel_id, workflow_key),
  FOREIGN KEY(updated_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS super_admin_notification_configs (
  notification_key TEXT PRIMARY KEY,
  config_json TEXT NOT NULL,
  reason TEXT NOT NULL,
  updated_by INTEGER,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY(updated_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS leads (
  id TEXT PRIMARY KEY,                  -- ENQ-0001
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  company TEXT,                         -- B2B lead's organisation name (website enquiry form field)
  source TEXT,
  source_detail TEXT,                   -- e.g. which IndiaMART campaign, which WhatsApp number
  product TEXT,
  category TEXT,                        -- Machinery category from website wizard (e.g. Processing, Packaging)
  country TEXT,                         -- customer's country; free text, defaults to India when blank
  is_export INTEGER NOT NULL DEFAULT 0, -- 1 = export enquiry (customer outside India). Plain flag only:
                                         -- it marks and groups the lead, it does not price or convert anything.
  state TEXT,
  city TEXT,                            -- for city-level territory routing to Sales Engineers
  branch TEXT,                          -- denormalized display label (legacy); branch_id below is authoritative
  branch_id INTEGER,                    -- FK -> branches(id): the real authorization key
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'new',   -- new|assigned|contacted|quoted|won|lost
  owner_id INTEGER,                     -- FK users.id, who it stays "on the account of"
  assignment_failure_reason TEXT,       -- explicit reason when no eligible Sales Engineer can be selected
  sla_hours INTEGER,                    -- response SLA window set at assignment, based on source/product
  sla_deadline INTEGER,                 -- absolute timestamp when response SLA expires
  sla_breached INTEGER NOT NULL DEFAULT 0, -- 1 if SLA deadline passed without contact
  sla_breached_at INTEGER,              -- timestamp when breach occurred
  sla_escalated INTEGER NOT NULL DEFAULT 0, -- 1 if breach escalation was processed (prevents duplicate reassignment)
  first_contacted_at INTEGER,           -- timestamp of first contact attempt or customer response (stops SLA clock)
  previous_owner_id INTEGER,            -- previous salesperson if reassigned
  reassigned_at INTEGER,                -- timestamp of last reassignment
  reassignment_reason TEXT,             -- explanation for reassignment (SLA breach / manual)
  reassignment_type TEXT DEFAULT 'NONE', -- 'NONE' | 'MANUAL' | 'AUTOMATIC_SLA_BREACH' | 'EXHAUSTED'
  assigned_at INTEGER,                  -- when owner_id was last set; SLA clock starts here
  not_interested_count INTEGER NOT NULL DEFAULT 0, -- "Not Interested" auto-retry attempts before finalizing lost
  not_interested_tried_owners TEXT,     -- comma-separated user ids already tried during the current Not Interested cycle
  external_lead_id TEXT,                -- caller-supplied idempotency key (e.g. website form submission id) so a network
                                         -- retry from an external source doesn't create a second lead — see routes/webhook.js
  campaign_id TEXT,                     -- FK marketing_campaigns.id, attributing enquiry to digital marketing campaign
  created_at INTEGER NOT NULL,
  FOREIGN KEY(owner_id) REFERENCES users(id),
  FOREIGN KEY(previous_owner_id) REFERENCES users(id),
  FOREIGN KEY(campaign_id) REFERENCES marketing_campaigns(id)
);

-- Note: the unique index on leads.external_lead_id lives in db/index.js, run *after* the
-- ALTER TABLE migration that adds the column — putting it here would break existing installs,
-- since this schema.sql block executes before that migration and the column wouldn't exist yet.

-- Every lead-ownership change, from any source (manual assign, bulk assign-by-state, SLA
-- breach sweep, no-connect rotation) — the enterprise assignment engine's audit trail.
CREATE TABLE IF NOT EXISTS assignment_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id TEXT NOT NULL,
  previous_owner_id INTEGER,
  new_owner_id INTEGER,
  state TEXT,
  reason TEXT NOT NULL,    -- initial_assign | sla_breach | no_connect_rotation | manual_reassign
  method TEXT NOT NULL,    -- auto | manual
  actor_id INTEGER,        -- who triggered it; null for system/sweep-driven
  created_at INTEGER NOT NULL,
  FOREIGN KEY(lead_id) REFERENCES leads(id)
);

CREATE TABLE IF NOT EXISTS technical_data (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id TEXT NOT NULL,
  requirement_form TEXT,
  technical_input TEXT,
  plant_layout_note TEXT,
  utility_requirement TEXT,
  product_sample_details TEXT,
  capacity_requirement TEXT,
  budget_timeline TEXT,
  application_study TEXT,
  status TEXT NOT NULL DEFAULT 'draft', -- draft | completed
  pouch_type TEXT,
  filling_range TEXT,
  speed_ppm TEXT,
  sealing_type TEXT,
  electrical_spec TEXT,
  compressed_air TEXT,
  nitrogen_flushing TEXT,
  updated_at INTEGER,
  updated_by INTEGER,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(lead_id) REFERENCES leads(id),
  FOREIGN KEY(updated_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS technical_data_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id TEXT NOT NULL,
  field_name TEXT NOT NULL,        -- 'plant_layout' | 'document' | 'email_attachment'
  original_name TEXT NOT NULL,
  file_path TEXT NOT NULL,
  uploaded_by INTEGER,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(lead_id) REFERENCES leads(id)
);

-- General-purpose documents attached to a lead from the Lead 360 > Documents tab.
-- The other file stores stay exactly as they are (technical data, quotations, order approvals,
-- AMC): those are produced by their own workflows and the Documents tab only reads them.
-- This table holds only files a person attaches to the lead itself.
-- file_path is stored relative to the project root, matching technical_data_files, so the same
-- traversal-safe resolver serves both.
CREATE TABLE IF NOT EXISTS lead_documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id TEXT NOT NULL,
  category TEXT,                   -- free-text label chosen by the uploader; NULL means "General"
  original_name TEXT NOT NULL,
  file_path TEXT NOT NULL,
  file_size INTEGER,
  mime_type TEXT,
  notes TEXT,
  uploaded_by INTEGER,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(lead_id) REFERENCES leads(id),
  FOREIGN KEY(uploaded_by) REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_lead_documents_lead_id ON lead_documents(lead_id);

CREATE TABLE IF NOT EXISTS lead_actions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id TEXT NOT NULL,
  user_id INTEGER NOT NULL,
  type TEXT NOT NULL,                   -- call|whatsapp|visit|note
  notes TEXT,
  direction TEXT,                       -- incoming|outgoing for customer communication
  contact_name TEXT,
  communication_at INTEGER,             -- when the customer interaction happened (created_at remains audit/save time)
  purpose TEXT,
  customer_requirements TEXT,
  customer_questions TEXT,
  objections TEXT,
  agreed_next_steps TEXT,
  attachment_name TEXT,
  interaction_data TEXT,                -- structured objection / communication details; immutable with the action
  customer_response TEXT,               -- controlled response recorded after an interaction
  response_remarks TEXT,
  response_status TEXT NOT NULL DEFAULT 'recorded', -- recorded|awaiting_action|in_progress|resolved
  response_status_note TEXT,
  response_assignee_id INTEGER,
  response_updated_at INTEGER,
  response_updated_by INTEGER,
  objection_category TEXT,
  objection_status TEXT,                 -- open|in_progress|resolved
  objection_resolution TEXT,
  photo_path TEXT,
  gps_lat REAL,
  gps_lng REAL,
  next_followup_at TEXT,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(lead_id) REFERENCES leads(id),
  FOREIGN KEY(user_id) REFERENCES users(id)
);

-- Lead response tracking is deliberately separate from lead_actions: the latter records
-- field interactions, while this append-only stream distinguishes viewed, attempted contact,
-- verified customer responses and follow-up scheduling without inferring one from another.
CREATE TABLE IF NOT EXISTS lead_activity_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id TEXT NOT NULL,
  event_type TEXT NOT NULL,              -- viewed|contact_attempted|customer_responded|follow_up_scheduled
  user_id INTEGER NOT NULL,
  channel TEXT,
  notes TEXT,
  metadata TEXT,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(lead_id) REFERENCES leads(id),
  FOREIGN KEY(user_id) REFERENCES users(id)
);

-- Additive, auditable hand-offs for the governed pre-sales workflow. Existing leads remain on
-- their current legacy path until an authorised Sales Engineer submits a HOT lead.
CREATE TABLE IF NOT EXISTS sales_workflow_cases (
  lead_id TEXT PRIMARY KEY,
  stage TEXT NOT NULL DEFAULT 'qualification',
  stage_owner_id INTEGER,
  technical_owner_id INTEGER,
  qualification_json TEXT,
  submitted_snapshot_json TEXT,
  state_review_json TEXT,
  visit_json TEXT,
  technical_evaluation_json TEXT,
  commercial_review_json TEXT,
  customer_po_json TEXT,
  accounts_review_json TEXT,
  linked_quote_id TEXT,
  linked_order_id TEXT,
  due_at INTEGER,
  version INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY(lead_id) REFERENCES leads(id),
  FOREIGN KEY(stage_owner_id) REFERENCES users(id),
  FOREIGN KEY(technical_owner_id) REFERENCES users(id),
  FOREIGN KEY(linked_quote_id) REFERENCES quotations(id),
  FOREIGN KEY(linked_order_id) REFERENCES orders(id)
);
CREATE INDEX IF NOT EXISTS idx_sales_workflow_stage_owner ON sales_workflow_cases(stage, stage_owner_id, due_at);

CREATE TABLE IF NOT EXISTS sales_workflow_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id TEXT NOT NULL,
  actor_id INTEGER NOT NULL,
  action TEXT NOT NULL,
  previous_stage TEXT,
  new_stage TEXT,
  reason TEXT,
  data_json TEXT,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(lead_id) REFERENCES leads(id),
  FOREIGN KEY(actor_id) REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_sales_workflow_events_lead ON sales_workflow_events(lead_id, created_at DESC);

-- Sales Opportunity demo requests reuse the existing enquiry and governed hand-off records.
-- This table stores only reviewable requests (quotation preparation or a pre-sales visit), not a second CRM.
CREATE TABLE IF NOT EXISTS sales_opportunity_requests (
  id TEXT PRIMARY KEY,
  lead_id TEXT NOT NULL,
  request_type TEXT NOT NULL CHECK (request_type IN ('quotation','field_visit')),
  status TEXT NOT NULL DEFAULT 'pending',
  payload_json TEXT NOT NULL,
  created_by INTEGER NOT NULL,
  reviewed_by INTEGER,
  review_reason TEXT,
  linked_reference TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY(lead_id) REFERENCES leads(id),
  FOREIGN KEY(created_by) REFERENCES users(id),
  FOREIGN KEY(reviewed_by) REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_sales_opportunity_requests_lead ON sales_opportunity_requests(lead_id, request_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sales_opportunity_requests_status ON sales_opportunity_requests(status, request_type, created_at DESC);

CREATE TABLE IF NOT EXISTS sales_workflow_settings (
  setting_key TEXT PRIMARY KEY,
  setting_value TEXT NOT NULL,
  updated_by INTEGER,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY(updated_by) REFERENCES users(id)
);

-- Persistent queue for authenticated external lead payloads rejected by validation or transient CRM errors.
CREATE TABLE IF NOT EXISTS enquiry_capture_failures (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL,
  external_lead_id TEXT,
  fingerprint TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  failure_reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', -- pending|retrying|failed|resolved|dismissed
  attempts INTEGER NOT NULL DEFAULT 0,
  last_attempt_at INTEGER,
  resolved_at INTEGER,
  resolved_by INTEGER,
  resolved_lead_id TEXT,
  resolution_note TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY(resolved_by) REFERENCES users(id),
  FOREIGN KEY(resolved_lead_id) REFERENCES leads(id)
);
CREATE INDEX IF NOT EXISTS idx_enquiry_capture_failures_queue ON enquiry_capture_failures(status, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_enquiry_capture_failures_open_fingerprint ON enquiry_capture_failures(fingerprint) WHERE status IN ('pending','failed','retrying');

-- Language hand-offs stay separate from lead status/stage and retain deduplicated history.
CREATE TABLE IF NOT EXISTS lead_language_handoffs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id TEXT NOT NULL,
  language TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', -- pending|reassigned|dismissed
  requested_by INTEGER,
  previous_owner_id INTEGER,
  new_owner_id INTEGER,
  reason TEXT,
  requested_at INTEGER NOT NULL,
  resolved_at INTEGER,
  FOREIGN KEY(lead_id) REFERENCES leads(id),
  FOREIGN KEY(requested_by) REFERENCES users(id),
  FOREIGN KEY(previous_owner_id) REFERENCES users(id),
  FOREIGN KEY(new_owner_id) REFERENCES users(id)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_lead_language_handoff_pending ON lead_language_handoffs(lead_id) WHERE status='pending';
CREATE INDEX IF NOT EXISTS idx_lead_language_handoff_queue ON lead_language_handoffs(status, requested_at DESC);

CREATE INDEX IF NOT EXISTS idx_lead_activity_events_lead_id ON lead_activity_events(lead_id);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,                  -- TSK-0001
  lead_id TEXT NOT NULL,
  type TEXT NOT NULL,
  owner_id INTEGER,
  due_date TEXT,
  due_at INTEGER,                       -- exact callback timestamp for auto-created "Follow-up Call" tasks; null for manually created ones (date-only)
  next_action TEXT,
  outcome TEXT,
  completed_at INTEGER,
  completed_by INTEGER,
  cancelled_at INTEGER,
  cancelled_by INTEGER,
  updated_at INTEGER,
  response_action_id INTEGER,             -- lead_actions response that created this follow-up, if any
  status TEXT NOT NULL DEFAULT 'open',  -- legacy open|done plus scheduled|completed|overdue|cancelled
  created_at INTEGER NOT NULL,
  FOREIGN KEY(lead_id) REFERENCES leads(id),
  FOREIGN KEY(owner_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS quotations (
  id TEXT PRIMARY KEY,                  -- QT-0001
  lead_id TEXT NOT NULL,
  item TEXT,
  amount TEXT,
  sent_via TEXT,
  valid_till TEXT,
  status TEXT NOT NULL DEFAULT 'draft', -- draft|sent|viewed|accepted|rejected|expired|won
  next_followup_at INTEGER,             -- when this quotation next needs a follow-up (My Work queue)
  created_by INTEGER,
  approval_status TEXT NOT NULL DEFAULT 'not_required', -- not_required|pending|approved|rejected
  approval_reason TEXT,
  customer_response TEXT,
  customer_response_at INTEGER,
  negotiation_notes TEXT,
  counter_offer_amount TEXT,
  loss_reason TEXT,
  competitor_name TEXT,
  competitor_price TEXT,
  loss_notes TEXT,
  technical_data_id INTEGER,
  technical_summary TEXT,
  updated_at INTEGER,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(lead_id) REFERENCES leads(id),
  FOREIGN KEY(created_by) REFERENCES users(id),
  FOREIGN KEY(technical_data_id) REFERENCES technical_data(id)
);

CREATE TABLE IF NOT EXISTS quotation_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  quotation_id TEXT NOT NULL,
  original_name TEXT NOT NULL,
  file_path TEXT NOT NULL,
  uploaded_by INTEGER,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(quotation_id) REFERENCES quotations(id)
);

CREATE TABLE IF NOT EXISTS quotation_sends (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  quotation_id TEXT NOT NULL,
  channel TEXT NOT NULL,                -- WhatsApp | Email
  sent_by INTEGER,
  created_at INTEGER NOT NULL,
  delivery_status TEXT NOT NULL DEFAULT 'unconfirmed',
  delivery_mode TEXT,
  FOREIGN KEY(quotation_id) REFERENCES quotations(id),
  FOREIGN KEY(sent_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,                  -- ORD-0001
  lead_id TEXT NOT NULL,
  quote_id TEXT,
  item TEXT,
  amount TEXT,
  stage TEXT NOT NULL DEFAULT 'Order Received',
  payment_status TEXT NOT NULL DEFAULT 'pending',   -- pending | paid
  confirmation_status TEXT NOT NULL DEFAULT 'pending', -- pending|confirmed
  confirmed_by INTEGER,
  confirmed_at INTEGER,
  production_status TEXT NOT NULL DEFAULT 'pending', -- pending|in_progress|complete
  dispatch_status TEXT NOT NULL DEFAULT 'pending', -- pending|dispatched
  dispatch_date INTEGER,
  dispatch_reference TEXT,
  dispatch_carrier TEXT,
  dispatch_notes TEXT,
  dispatch_vehicle_number TEXT,
  dispatch_file TEXT,
  installation_status TEXT NOT NULL DEFAULT 'pending', -- pending|scheduled|completed
  installation_scheduled_date INTEGER,
  installation_completed_at INTEGER,
  installation_notes TEXT,
  installation_engineer_id INTEGER,
  installation_assigned_at INTEGER,
  installation_started_at INTEGER,
  installation_progress_status TEXT NOT NULL DEFAULT 'pending',
  installation_gps_lat REAL,
  installation_gps_lng REAL,
  installation_photo_path TEXT,
  installation_customer_signoff_by INTEGER,
  installation_customer_signoff_at INTEGER,
  installation_customer_signoff_name TEXT,
  installation_customer_signoff_notes TEXT,
  installation_signature_path TEXT,
  installation_notes_by_engineer TEXT,
  installation_reschedule_history TEXT DEFAULT '[]',
  payment_terms TEXT,
  payment_due_date INTEGER,
  customer_po_number TEXT,
  customer_po_date INTEGER,
  customer_po_file TEXT,
  agreed_delivery_date INTEGER,
  tally_exported INTEGER NOT NULL DEFAULT 0,
  tally_exported_at INTEGER,
  completion_status TEXT NOT NULL DEFAULT 'open', -- open|completed
  completed_by INTEGER,
  completed_at INTEGER,
  technical_data_id INTEGER,
  technical_approval_status TEXT NOT NULL DEFAULT 'pending', -- pending|in_progress|approved|rejected
  technical_approved_at INTEGER,
  technical_approved_by INTEGER,
  updated_at INTEGER,
  order_date INTEGER NOT NULL,
  FOREIGN KEY(lead_id) REFERENCES leads(id),
  FOREIGN KEY(quote_id) REFERENCES quotations(id),
  FOREIGN KEY(technical_data_id) REFERENCES technical_data(id),
  FOREIGN KEY(confirmed_by) REFERENCES users(id),
  FOREIGN KEY(completed_by) REFERENCES users(id),
  FOREIGN KEY(technical_approved_by) REFERENCES users(id),
  FOREIGN KEY(installation_engineer_id) REFERENCES users(id)
);

-- Additive, DB-level backstop found necessary during the CRM-wide P0 fix round: routes/
-- quotations.js's POST /:id/win now guards against calling it twice at the application layer,
-- but this index is the second line of defense against the same duplicate-order race. Checked
-- for existing duplicates before adding (none found) — plain UNIQUE, since every order is
-- always created from exactly one quotation (no legitimate NULL quote_id path exists).
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_quote_id_unique ON orders(quote_id);

-- Accounts/Finance: append-only payment ledger, one row per recorded payment against an order
-- (advance/balance/full) — same append-only-ledger shape as reward_points, so history is a
-- plain SELECT rather than an overwritten single field. orders.payment_status stays in sync
-- (derived: 'paid' once SUM(amount) >= orders.amount, else 'pending') so the existing
-- pending_payment reminder sweep (routes/notifications.js) keeps working unchanged.
CREATE TABLE IF NOT EXISTS order_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id TEXT NOT NULL,
  amount TEXT NOT NULL,                 -- free-text, same convention as orders.amount/quotations.amount
  type TEXT NOT NULL,                   -- advance | balance | full
  payment_method TEXT,
  reference_number TEXT,
  payment_date INTEGER,
  idempotency_key TEXT,
  tally_exported INTEGER NOT NULL DEFAULT 0,
  tally_exported_at INTEGER,
  notes TEXT,
  recorded_by INTEGER,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(order_id) REFERENCES orders(id),
  FOREIGN KEY(recorded_by) REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_order_payments_order_id ON order_payments(order_id);

-- Stage 6A: Post-Order Technical Approval (after order confirmation) — superseded by
-- order_approval_stages below (richer status/notes/rejection support). Left in place,
-- unused, only because dropping a table isn't part of this project's additive-only
-- migration convention; it has always had zero rows in practice.
CREATE TABLE IF NOT EXISTS order_approvals (
  order_id TEXT PRIMARY KEY,
  order_confirmation_by INTEGER, order_confirmation_at INTEGER,
  technical_questionnaire_by INTEGER, technical_questionnaire_at INTEGER,
  machine_approval_by INTEGER, machine_approval_at INTEGER,
  layout_approval_by INTEGER, layout_approval_at INTEGER,
  utility_confirmation_by INTEGER, utility_confirmation_at INTEGER,
  customer_signoff_by INTEGER, customer_signoff_at INTEGER,
  engineering_freeze_by INTEGER, engineering_freeze_at INTEGER,
  FOREIGN KEY(order_id) REFERENCES orders(id)
);

-- Stage 6A (current): one row per (order, approval item) — normalized so every item can
-- carry its own status/notes/rejection reason independently, and so re-approval after a
-- rejection is a normal UPDATE rather than needing a parallel history column per attempt.
-- The append-only trail of every transition lives in audit_logs (entity_type='order_approval',
-- entity_id='<order_id>:<item>') rather than a bespoke history table — see routes/orders.js.
CREATE TABLE IF NOT EXISTS order_approval_stages (
  order_id TEXT NOT NULL,
  item TEXT NOT NULL,                     -- technical_questionnaire|layout_approval|drawing_approval|
                                           -- machine_approval|utility_confirmation|customer_signoff|engineering_freeze
  status TEXT NOT NULL DEFAULT 'pending', -- pending|in_progress|submitted|approved|rejected|not_required
  notes TEXT,
  rejection_reason TEXT,
  submitted_by INTEGER, submitted_at INTEGER,
  approved_by INTEGER, approved_at INTEGER,
  rejected_by INTEGER, rejected_at INTEGER,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (order_id, item),
  FOREIGN KEY(order_id) REFERENCES orders(id)
);

-- Documents attached to a technical-approval stage (layout drawing, machine spec sheet,
-- customer sign-off proof, etc.) — optional/supplementary, never required for approval.
-- Same shape as technical_data_files/quotation_files.
CREATE TABLE IF NOT EXISTS order_approval_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id TEXT NOT NULL,
  item TEXT NOT NULL,
  original_name TEXT NOT NULL,
  file_path TEXT NOT NULL,
  uploaded_by INTEGER,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(order_id) REFERENCES orders(id)
);

CREATE TABLE IF NOT EXISTS amc (
  id TEXT PRIMARY KEY,                  -- AMC-0001
  order_id TEXT NOT NULL,
  lead_id TEXT NOT NULL,
  item TEXT,
  start_date INTEGER NOT NULL,
  expiry_date INTEGER NOT NULL,
  visits_per_year INTEGER NOT NULL DEFAULT 4,
  renewed_from_id TEXT,                 -- prior contract term this one renews, if any (a renewal
                                         -- is a NEW row, never an edit of the old one — the old
                                         -- row's own visits/history stay exactly as they were)
  status TEXT NOT NULL DEFAULT 'active', -- active|renewed|cancelled (expiring/expired are time-derived, not stored)
  FOREIGN KEY(order_id) REFERENCES orders(id),
  FOREIGN KEY(lead_id) REFERENCES leads(id)
);

-- Additive, DB-level backstop found necessary during the CRM-wide P0 fix round: routes/amc.js's
-- POST / now guards against creating a second contract for the same order at the application
-- layer, but this index is the second line of defense. Partial (WHERE renewed_from_id IS NULL)
-- because a renewal legitimately inserts a SECOND amc row sharing the same order_id — only the
-- "root" (non-renewal) contract per order must be unique. Checked for existing duplicates
-- before adding (none found).
CREATE UNIQUE INDEX IF NOT EXISTS idx_amc_order_id_root_unique ON amc(order_id) WHERE renewed_from_id IS NULL;

-- Documents attached to an AMC contract (signed agreement, terms sheet, etc.) — same shape
-- as order_approval_files/quotation_files/technical_data_files.
CREATE TABLE IF NOT EXISTS amc_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  amc_id TEXT NOT NULL,
  original_name TEXT NOT NULL,
  file_path TEXT NOT NULL,
  uploaded_by INTEGER,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(amc_id) REFERENCES amc(id)
);

-- One row per renewal-reminder threshold actually sent for an AMC, so the scheduled
-- sweep doesn't re-log the same '30_day'/'7_day'/'expired' reminder on every tick.
CREATE TABLE IF NOT EXISTS amc_renewal_reminders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  amc_id TEXT NOT NULL,
  reminder_type TEXT NOT NULL,          -- 30_day | 7_day | expired
  created_at INTEGER NOT NULL,
  FOREIGN KEY(amc_id) REFERENCES amc(id)
);

CREATE TABLE IF NOT EXISTS service_visits (
  id TEXT PRIMARY KEY,                  -- SV-0001
  amc_id TEXT,                          -- AMC-0001 (nullable for complaint-driven visits)
  service_complaint_id TEXT,            -- SC-0001 (nullable for routine AMC visits)
  lead_id TEXT,                         -- customer lead/account
  item TEXT,
  scheduled_date TEXT NOT NULL,
  owner_id INTEGER,
  status TEXT NOT NULL DEFAULT 'upcoming', -- upcoming|due|overdue|rescheduled|in_progress|completed|cancelled
  history TEXT DEFAULT '[]',            -- JSON array of previous dates
  diagnosis_notes TEXT,                 -- what the Service Engineer found/did on site, captured when resolving
  photo_path TEXT,                      -- proof-of-service photo, captured when resolving
  gps_lat REAL,                         -- Service Engineer's location when resolving, "Visit Customer (GPS Tracking)"
  gps_lng REAL,
  priority TEXT DEFAULT 'normal',       -- normal|high|urgent
  complaint TEXT,                       -- customer-reported issue, distinct from `item` (the product/machine)
  overdue_reassigned_at INTEGER,        -- set once a Service Engineer's overdue visit is auto-handed to a
                                         -- backup engineer, so the one-time handoff never repeats for the
                                         -- same visit (unlike a lead's SLA clock, scheduled_date is a fixed
                                         -- calendar date — reassigning it doesn't give it a fresh deadline)
  visit_started_at INTEGER,             -- timestamp when engineer checked in on site
  check_out_at INTEGER,                 -- timestamp when service was completed / checked out
  problem_cause TEXT,                   -- diagnosed root cause of fault/wear
  action_taken TEXT,                    -- actions executed during visit
  service_work_notes TEXT,              -- engineer field observations & machine settings
  machine_condition TEXT,               -- operational status (e.g. optimal, needs_attention, critical)
  machine_id TEXT,                      -- FK -> machines(id), normalized asset reference
  customer_signature_path TEXT,         -- customer signoff confirmation signature path
  created_at INTEGER,
  updated_at INTEGER,
  FOREIGN KEY(amc_id) REFERENCES amc(id),
  FOREIGN KEY(service_complaint_id) REFERENCES service_complaints(id),
  FOREIGN KEY(lead_id) REFERENCES leads(id),
  FOREIGN KEY(owner_id) REFERENCES users(id),
  FOREIGN KEY(machine_id) REFERENCES machines(id)
);
CREATE INDEX IF NOT EXISTS idx_service_visits_complaint ON service_visits(service_complaint_id);
CREATE INDEX IF NOT EXISTS idx_service_visits_owner ON service_visits(owner_id);
CREATE INDEX IF NOT EXISTS idx_service_visits_amc ON service_visits(amc_id);
CREATE INDEX IF NOT EXISTS idx_service_visits_machine ON service_visits(machine_id);
CREATE INDEX IF NOT EXISTS idx_service_visits_status ON service_visits(status);
CREATE INDEX IF NOT EXISTS idx_service_visits_scheduled ON service_visits(scheduled_date);

-- Standalone service complaint / service request: customer issue tracking with canonical
-- link to 0..N service_visits (service_visits.service_complaint_id).
-- A coherent service execution lifecycle (new -> assigned -> visit_scheduled -> in_progress -> resolved -> closed).
CREATE TABLE IF NOT EXISTS service_complaints (
  id TEXT PRIMARY KEY,                    -- SC-0001
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  company TEXT,                           -- customer company/organization name
  source TEXT,                            -- WhatsApp|Website / Service Form|Email|Phone Call|
                                           -- Existing Customer|AMC / Complaint|Referral|Walk-in / Others
  product TEXT,                           -- machine/product with the issue
  machine_serial_number TEXT,             -- equipment serial number / machine tag
  state TEXT NOT NULL,
  city TEXT,
  branch TEXT,                            -- denormalized display label (legacy); branch_id below is authoritative
  branch_id INTEGER,                      -- FK -> branches(id)
  complaint TEXT NOT NULL,                -- the customer's reported issue
  priority TEXT NOT NULL DEFAULT 'normal',-- normal|high|urgent (same vocabulary as service_visits.priority)
  status TEXT NOT NULL DEFAULT 'new',     -- new|assigned|resolved
  owner_id INTEGER,                       -- FK users.id, the assigned Service Engineer
  assignment_failure_reason TEXT,         -- explicit reason if unassigned (e.g. no engineer covers city/state/product)
  assignment_method TEXT,                 -- workload | round_robin | manual
  idempotency_key TEXT,                   -- deduplication key for external webhooks / chatbot
  resolution_notes TEXT,
  lead_id TEXT,                           -- optional link to an existing customer/lead, if known
  logged_by INTEGER NOT NULL,             -- who captured this complaint
  assigned_at INTEGER,
  sla_started_at INTEGER,                 -- SLA clock starts whenever an engineer becomes the active owner
  sla_due_at INTEGER,                     -- configurable service-complaint response deadline
  sla_breached_at INTEGER,                -- most recent breach; cleared when ownership moves to a backup
  escalation_count INTEGER NOT NULL DEFAULT 0,
  sla_tried_owners TEXT,                  -- comma-separated engineer ids already attempted in this complaint's SLA cycle
  visit_scheduled_date TEXT,
  visit_reschedule_history TEXT DEFAULT '[]',
  visit_started_at INTEGER,
  check_in_gps_lat REAL,
  check_in_gps_lng REAL,
  check_out_at INTEGER,
  problem_cause TEXT,
  action_taken TEXT,
  service_work_notes TEXT,
  photo_path TEXT,
  customer_signature_path TEXT,
  resolved_at INTEGER,
  closed_at INTEGER,
  closed_by INTEGER,
  closure_notes TEXT,
  updated_at INTEGER,
  created_at INTEGER NOT NULL,
  machine_id TEXT,                        -- FK -> machines(id), normalized asset reference
  FOREIGN KEY(owner_id) REFERENCES users(id),
  FOREIGN KEY(lead_id) REFERENCES leads(id),
  FOREIGN KEY(logged_by) REFERENCES users(id),
  FOREIGN KEY(closed_by) REFERENCES users(id),
  FOREIGN KEY(machine_id) REFERENCES machines(id)
);
CREATE INDEX IF NOT EXISTS idx_service_complaints_owner_id ON service_complaints(owner_id);
CREATE INDEX IF NOT EXISTS idx_service_complaints_state ON service_complaints(state);
CREATE INDEX IF NOT EXISTS idx_service_complaints_machine_id ON service_complaints(machine_id);

-- Normalized Equipment & Machinery Asset Master (Service Engineer Phase 1 Foundation)
CREATE TABLE IF NOT EXISTS machines (
  id TEXT PRIMARY KEY,                    -- MCH-0001
  serial_number TEXT UNIQUE,             -- optional / verified physical serial tag (e.g. TP-PK-2025-014)
  model_name TEXT NOT NULL,              -- machine/equipment model name
  customer_lead_id TEXT,                 -- FK -> leads(id), owner customer account
  order_id TEXT,                         -- FK -> orders(id), sales order of origin
  installation_context TEXT,             -- installation location or status notes
  status TEXT NOT NULL DEFAULT 'active', -- active | inactive | decommissioned
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY(customer_lead_id) REFERENCES leads(id),
  FOREIGN KEY(order_id) REFERENCES orders(id)
);
CREATE INDEX IF NOT EXISTS idx_machines_serial ON machines(serial_number);
CREATE INDEX IF NOT EXISTS idx_machines_customer ON machines(customer_lead_id);
CREATE INDEX IF NOT EXISTS idx_machines_order ON machines(order_id);

-- Machine Warranty Entitlement (Service Engineer Phase 1 Foundation)
CREATE TABLE IF NOT EXISTS warranties (
  id TEXT PRIMARY KEY,                    -- WAR-0001
  machine_id TEXT NOT NULL,              -- FK -> machines(id)
  start_date INTEGER,                    -- epoch ms validity start
  end_date INTEGER,                      -- epoch ms validity expiry
  status TEXT NOT NULL DEFAULT 'Not Available', -- Active | Expired | Not Available
  source TEXT,                           -- source documentation / terms
  terms TEXT,                            -- warranty terms details
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY(machine_id) REFERENCES machines(id)
);
CREATE INDEX IF NOT EXISTS idx_warranties_machine_id ON warranties(machine_id);



-- Stage 09: Notifications & Follow-up Reminders — one row per (type, entity, day-offset)
-- milestone actually fired, so the scheduler never re-announces the same one twice.
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,                   -- new_enquiry|next_followup_due|lead_not_responded|quotation_expiry|amc_renewal|service_due|pending_payment
  entity_type TEXT NOT NULL,            -- lead|lead_action|quotation|amc|service_visit|order
  entity_id TEXT NOT NULL,
  day_offset INTEGER NOT NULL,          -- which rung of the type's reminder schedule fired this row
  user_id INTEGER,                      -- who it's for; NULL = unassigned/broadcast (e.g. admin-facing)
  lead_id TEXT,                         -- the lead this notification relates to, for a "view lead" link
  due_at INTEGER,                       -- the date/time the reminder is about (e.g. AMC expiry, quotation valid_till); NULL for immediate/no-date reminders
  title TEXT NOT NULL,
  message TEXT,
  status TEXT NOT NULL DEFAULT 'sent',  -- sent|read|opened|replied|accepted|rejected
  sent_at INTEGER NOT NULL,
  read_at INTEGER,
  opened_at INTEGER,
  replied_at INTEGER,
  accepted_at INTEGER,
  rejected_at INTEGER,
  UNIQUE(type, entity_type, entity_id, day_offset),
  FOREIGN KEY(user_id) REFERENCES users(id)
);

-- Dealer / Distributor management — a lead's `dealer_id` (see leads table) attributes it
-- to one of these when source = 'Dealer / Distributor', for per-dealer performance tracking.
CREATE TABLE IF NOT EXISTS dealers (
  id TEXT PRIMARY KEY,                  -- DLR-0001
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'dealer',  -- dealer | distributor
  contact_person TEXT,
  phone TEXT,
  email TEXT,
  state TEXT,
  branch TEXT,
  branch_id INTEGER,
  gst_number TEXT,
  address TEXT,
  status TEXT NOT NULL DEFAULT 'active', -- active | pending_approval | suspended | inactive
  notes TEXT,
  assigned_products TEXT,               -- comma-separated list of authorized products
  assigned_sales_rep_id INTEGER,        -- FK users(id), relationship owner
  commission_rate REAL NOT NULL DEFAULT 0, -- commission percentage (e.g. 5.0)
  credit_limit REAL NOT NULL DEFAULT 0, -- credit limit in INR
  payment_terms TEXT,                   -- e.g. "30 days net", "50% advance"
  agreement_start_date INTEGER,         -- agreement validity start timestamp
  agreement_end_date INTEGER,           -- agreement validity expiry timestamp
  approved_by INTEGER,                  -- FK users(id)
  approved_at INTEGER,
  suspended_at INTEGER,
  suspension_reason TEXT,
  created_by INTEGER,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(assigned_sales_rep_id) REFERENCES users(id),
  FOREIGN KEY(approved_by) REFERENCES users(id),
  FOREIGN KEY(created_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS dealer_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  dealer_id TEXT NOT NULL,
  file_type TEXT NOT NULL DEFAULT 'agreement', -- agreement | gst_certificate | pan_card | bank_details | pricing_sheet | kyc | other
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
);

-- Rewards System — one row per points award (automatic or manual). Current totals/leaderboard
-- are computed on read (SUM ... GROUP BY user_id), same on-the-fly style as routes/reports.js.
CREATE TABLE IF NOT EXISTS reward_points (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  points INTEGER NOT NULL,
  reason TEXT NOT NULL,                 -- lead_won | service_completed | positive_feedback | manual_award
  entity_type TEXT,
  entity_id TEXT,
  awarded_by INTEGER,                   -- NULL for automatic awards
  created_at INTEGER NOT NULL,
  FOREIGN KEY(user_id) REFERENCES users(id),
  FOREIGN KEY(awarded_by) REFERENCES users(id)
);

-- Monthly targets set by managers within their scope
CREATE TABLE IF NOT EXISTS user_targets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  month TEXT NOT NULL,                  -- 'YYYY-MM'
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

-- Auto-awarded achievements (e.g. first deal, target hit)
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

-- Employee recognition / Kudos posted by managers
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

-- Incentive tracking (tracking only, redemption locked pending management decision)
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

-- Spare parts inventory + the request/approve/dispatch workflow service engineers use to
-- pull parts against a service visit or order.
CREATE TABLE IF NOT EXISTS spare_parts (
  id TEXT PRIMARY KEY,                  -- SP-0001
  name TEXT NOT NULL,
  sku TEXT,
  unit TEXT,
  stock_qty INTEGER NOT NULL DEFAULT 0,
  reorder_level INTEGER NOT NULL DEFAULT 0,
  -- Legacy commercial fields are retained for compatibility. Values are nullable and
  -- are not trusted or exposed until an approved spare-part pricing policy exists.
  unit_price REAL,
  supplier_cost REAL,
  vendor_name TEXT,
 demo_only INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS spare_part_requests (
  id TEXT PRIMARY KEY,                  -- SPR-0001
  service_visit_id TEXT,
  order_id TEXT,
  service_complaint_id TEXT,
  machine_id TEXT,
  part_id TEXT NOT NULL,
  qty INTEGER NOT NULL,
  -- Requisitions are inventory-only until approved commercial policy is configured.
  unit_price REAL,
  total_amount REAL,
  is_billable INTEGER NOT NULL DEFAULT 0,
  requested_by INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', -- pending | approved | dispatched | rejected
  notes TEXT,
  created_at INTEGER NOT NULL,
  decided_by INTEGER,
  decided_at INTEGER,
  FOREIGN KEY(part_id) REFERENCES spare_parts(id),
  FOREIGN KEY(service_visit_id) REFERENCES service_visits(id),
  FOREIGN KEY(order_id) REFERENCES orders(id),
  FOREIGN KEY(service_complaint_id) REFERENCES service_complaints(id),
  FOREIGN KEY(machine_id) REFERENCES machines(id),
  FOREIGN KEY(requested_by) REFERENCES users(id),
  FOREIGN KEY(decided_by) REFERENCES users(id)
);

-- Customer-facing spare-part discount offers are separate from inventory requisitions:
-- they never reserve stock or create an invoice. Demo prices are explicitly marked.
CREATE TABLE IF NOT EXISTS spare_discount_requests (
 id TEXT PRIMARY KEY,                    -- SDR-0001
 service_complaint_id TEXT NOT NULL,
 lead_id TEXT NOT NULL,
 customer_state TEXT,
 part_id TEXT NOT NULL,
 qty INTEGER NOT NULL,
 list_unit_price REAL NOT NULL,
 requested_discount_pct REAL NOT NULL,
 engineer_limit_pct REAL NOT NULL,
 state_head_limit_pct REAL NOT NULL,
 offered_discount_pct REAL,
 status TEXT NOT NULL,                   -- engineer_offer | pending_state_head | state_head_approved | state_head_rejected | pending_super_admin | super_admin_approved | super_admin_rejected | customer_accepted | customer_declined
 requested_by INTEGER NOT NULL,
 state_head_id INTEGER,
 state_head_decision_by INTEGER,
 state_head_decided_at INTEGER,
 super_admin_decision_by INTEGER,
 super_admin_decided_at INTEGER,
 customer_response TEXT,
 customer_response_note TEXT,
 escalation_reason TEXT,
 decision_note TEXT,
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,
 FOREIGN KEY(service_complaint_id) REFERENCES service_complaints(id),
 FOREIGN KEY(lead_id) REFERENCES leads(id),
 FOREIGN KEY(part_id) REFERENCES spare_parts(id),
 FOREIGN KEY(requested_by) REFERENCES users(id),
 FOREIGN KEY(state_head_id) REFERENCES users(id),
 FOREIGN KEY(state_head_decision_by) REFERENCES users(id),
 FOREIGN KEY(super_admin_decision_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS spare_discount_request_events (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 request_id TEXT NOT NULL,
 actor_id INTEGER NOT NULL,
 event_type TEXT NOT NULL,
 from_status TEXT,
 to_status TEXT NOT NULL,
 discount_pct REAL,
 note TEXT,
 created_at INTEGER NOT NULL,
 FOREIGN KEY(request_id) REFERENCES spare_discount_requests(id),
 FOREIGN KEY(actor_id) REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_spare_discount_requests_requester ON spare_discount_requests(requested_by, created_at);
CREATE INDEX IF NOT EXISTS idx_spare_discount_requests_state_status ON spare_discount_requests(customer_state, status, created_at);
CREATE INDEX IF NOT EXISTS idx_spare_discount_events_request ON spare_discount_request_events(request_id, created_at);

-- Attendance / HR — one row per user per work_date. Geofencing is flag-only (never blocks a
-- check-in outright, since field staff legitimately work away from the branch office).
CREATE TABLE IF NOT EXISTS attendance (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  work_date TEXT NOT NULL,              -- YYYY-MM-DD
  check_in_at INTEGER NOT NULL,
  check_in_lat REAL,
  check_in_lng REAL,
  check_out_at INTEGER,
  check_out_lat REAL,
  check_out_lng REAL,
  status TEXT NOT NULL DEFAULT 'checked_in', -- checked_in | on_break | checked_out
  breaks TEXT DEFAULT '[]',             -- JSON array of {start,end} ms timestamps; end is null while on break
  created_at INTEGER NOT NULL,
  UNIQUE(user_id, work_date),
  FOREIGN KEY(user_id) REFERENCES users(id)
);

-- Branch dimension: the live source of truth for canonicalState/branchForState
-- (routes/settings.js) — config/organization.js's BRANCH_STATES/BRANCH_COORDINATES are
-- bootstrap seed defaults only, applied once at boot.
--
-- `state` is deliberately NOT unique: a state may host several branches (one per operating
-- city). `id` is the stable key every authorization check resolves against; `code` is a stable
-- slug for imports and external references. Both users/leads/service_complaints/dealers/
-- pilot_feedback carry a `branch_id` pointing here (added additively in db/index.js).
CREATE TABLE IF NOT EXISTS branches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT UNIQUE,
    branch_name TEXT NOT NULL,
  state TEXT NOT NULL,
  city TEXT,
  lat REAL,
  lng REAL,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_branches_state ON branches(state);
CREATE INDEX IF NOT EXISTS idx_branches_code ON branches(code);

-- Generic key/value settings store (SLA hours per source, reward point values, geofence
-- radius) — value is a JSON blob, merge-updated over defaults by routes/settings.js.
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_by INTEGER,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY(updated_by) REFERENCES users(id)
);

-- Stage 8: Feedback System — one request per (kind, entity), so re-triggering the same
-- event (e.g. re-saving a won lead) never spawns a duplicate feedback ask.
CREATE TABLE IF NOT EXISTS feedback_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,                   -- lead_closed | service_completed | amc_completed
  entity_type TEXT NOT NULL,            -- lead | service_visit | amc
  entity_id TEXT NOT NULL,
  lead_id TEXT,
  public_token TEXT UNIQUE,
  rating INTEGER,                       -- 1-5, NULL until submitted
  comment TEXT,
  status TEXT NOT NULL DEFAULT 'pending', -- pending | submitted
  requested_at INTEGER NOT NULL,
  submitted_at INTEGER,
  UNIQUE(kind, entity_type, entity_id),
  FOREIGN KEY(lead_id) REFERENCES leads(id)
);

-- Digital Marketing work-plan & tracking (campaign requests raised by any staff, decided by a
-- management tier) — the one module called out as "not built yet" in the original requirement
-- discussion. Same request/decide/complete shape as spare_part_requests above.
CREATE TABLE IF NOT EXISTS marketing_campaigns (
  id TEXT PRIMARY KEY,                  -- MKT-0001
  title TEXT NOT NULL,
  channel TEXT NOT NULL,                -- Google Ads | Social Media | Email | SEO | Trade Show | Print | Other
  campaign_type TEXT NOT NULL DEFAULT 'lead_generation', -- lead_generation | brand_awareness | product_launch | dealer_recruitment | exhibition
  target_product TEXT,                  -- e.g. Processing Machine, Auto Pouch Packing Machine, Filling Machine, Capping Machine
  target_audience TEXT,                 -- target market/segment
  objective TEXT,
  state TEXT,                           -- operating branch state or null for All India
  budget REAL,                          -- requested budget
  approved_budget REAL,                 -- approved budget by management
  actual_spend REAL NOT NULL DEFAULT 0, -- logged actual expenditure
  expected_leads INTEGER,               -- target leads
  expected_revenue REAL,                -- expected pipeline value
  utm_campaign TEXT,                    -- tracking tag / slug for URL/webhook attribution
  landing_page_url TEXT,                -- manually configured destination used in source-to-order reporting
  start_date TEXT,
  end_date TEXT,
  status TEXT NOT NULL DEFAULT 'requested', -- requested | approved | rejected | active | completed | cancelled
  requested_by INTEGER NOT NULL,
  decided_by INTEGER,
  decided_at INTEGER,
  decision_notes TEXT,
  activated_at INTEGER,
  activated_by INTEGER,
  completed_at INTEGER,
  results_notes TEXT,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(requested_by) REFERENCES users(id),
  FOREIGN KEY(decided_by) REFERENCES users(id),
  FOREIGN KEY(activated_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS marketing_campaign_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id TEXT NOT NULL,
  original_name TEXT NOT NULL,
  file_path TEXT NOT NULL,
  file_type TEXT,
  uploaded_by INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(campaign_id) REFERENCES marketing_campaigns(id),
  FOREIGN KEY(uploaded_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS marketing_spend_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id TEXT NOT NULL,
  amount REAL NOT NULL,
  spend_date TEXT NOT NULL,
  description TEXT,
  logged_by INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(campaign_id) REFERENCES marketing_campaigns(id),
  FOREIGN KEY(logged_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS field_expenses (
  id TEXT PRIMARY KEY,                  -- EXP-0001
  user_id INTEGER NOT NULL,
  lead_id TEXT,
  visit_date TEXT NOT NULL,             -- YYYY-MM-DD
  category TEXT NOT NULL,               -- Travel | Fuel | Lodging | Meals | Client Meeting | Other
  amount REAL NOT NULL,
  receipt_path TEXT,
  notes TEXT,
  advance_id INTEGER,
  route_start TEXT,
  route_destination TEXT,
  distance_km REAL,
  status TEXT NOT NULL DEFAULT 'pending', -- pending | approved | rejected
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

-- Indexes on the FK columns filtered by `WHERE ... = ?` throughout routes/*.js (visibleLeadsFilter,
-- isLeadVisible, amcVisible, portal/customer-history, reports, etc.) — found missing entirely in
-- the P1 audit; every one of these queries was a full table scan. Purely additive, no behavior
-- change, safe at any data volume (SQLite ignores an index it can't usefully apply).
CREATE INDEX IF NOT EXISTS idx_leads_owner_id ON leads(owner_id);
CREATE INDEX IF NOT EXISTS idx_leads_state ON leads(state);
CREATE INDEX IF NOT EXISTS idx_tasks_lead_id ON tasks(lead_id);
CREATE INDEX IF NOT EXISTS idx_tasks_owner_id ON tasks(owner_id);
CREATE INDEX IF NOT EXISTS idx_quotations_lead_id ON quotations(lead_id);
CREATE INDEX IF NOT EXISTS idx_orders_lead_id ON orders(lead_id);
CREATE INDEX IF NOT EXISTS idx_amc_lead_id ON amc(lead_id);
CREATE INDEX IF NOT EXISTS idx_amc_order_id ON amc(order_id);
CREATE INDEX IF NOT EXISTS idx_service_visits_lead_id ON service_visits(lead_id);
CREATE INDEX IF NOT EXISTS idx_service_visits_amc_id ON service_visits(amc_id);
CREATE INDEX IF NOT EXISTS idx_service_visits_owner_id ON service_visits(owner_id);
CREATE INDEX IF NOT EXISTS idx_lead_actions_lead_id ON lead_actions(lead_id);
CREATE INDEX IF NOT EXISTS idx_assignment_history_lead_id ON assignment_history(lead_id);
-- 24 Dec 2026 (NEW-IS-03): the Enquiry Desk, dashboards and reports read history by date (ORDER BY / BETWEEN created_at).
CREATE INDEX IF NOT EXISTS idx_assignment_history_created_at ON assignment_history(created_at);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_id ON audit_logs(actor_id);
CREATE INDEX IF NOT EXISTS idx_reward_points_user_id ON reward_points(user_id);
CREATE INDEX IF NOT EXISTS idx_spare_part_requests_requested_by ON spare_part_requests(requested_by);
CREATE INDEX IF NOT EXISTS idx_spare_part_requests_machine ON spare_part_requests(machine_id);
CREATE INDEX IF NOT EXISTS idx_spare_part_requests_complaint ON spare_part_requests(service_complaint_id);
CREATE INDEX IF NOT EXISTS idx_spare_part_requests_visit ON spare_part_requests(service_visit_id);
CREATE INDEX IF NOT EXISTS idx_feedback_requests_lead_id ON feedback_requests(lead_id);
CREATE INDEX IF NOT EXISTS idx_marketing_campaign_files_campaign_id ON marketing_campaign_files(campaign_id);
CREATE INDEX IF NOT EXISTS idx_marketing_spend_logs_campaign_id ON marketing_spend_logs(campaign_id);
CREATE INDEX IF NOT EXISTS idx_field_expenses_user_id ON field_expenses(user_id);
CREATE INDEX IF NOT EXISTS idx_field_expenses_lead_id ON field_expenses(lead_id);
CREATE INDEX IF NOT EXISTS idx_field_expenses_visit_date ON field_expenses(visit_date);

CREATE TABLE IF NOT EXISTS pilot_feedback (
  id TEXT PRIMARY KEY,                  -- PFB-0001
  user_id INTEGER NOT NULL,
  user_name TEXT NOT NULL,
  user_role TEXT NOT NULL,
  user_tier TEXT NOT NULL,
  state TEXT,
  branch TEXT,
  branch_id INTEGER,
  type TEXT NOT NULL,                   -- bug | ui_glitch | feature_request | workflow_issue | general
  severity TEXT NOT NULL,               -- low | medium | high | critical
  module TEXT NOT NULL,                 -- leads | quotations | orders | amc | service | expenses | attendance | reports | other
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  steps_to_reproduce TEXT,
  attachment_url TEXT,
  status TEXT NOT NULL DEFAULT 'open',  -- open | in_review | resolved | closed
  resolution_notes TEXT,
  resolved_by INTEGER,
  created_at INTEGER NOT NULL,
  resolved_at INTEGER,
  FOREIGN KEY(user_id) REFERENCES users(id),
  FOREIGN KEY(resolved_by) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_pilot_feedback_user_id ON pilot_feedback(user_id);
CREATE INDEX IF NOT EXISTS idx_pilot_feedback_state ON pilot_feedback(state);
CREATE INDEX IF NOT EXISTS idx_pilot_feedback_status ON pilot_feedback(status);

CREATE TABLE IF NOT EXISTS whatsapp_inbound_messages (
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

CREATE TABLE IF NOT EXISTS telephony_calls (
  id TEXT PRIMARY KEY,                  -- CALL-0001
  lead_id TEXT,                         -- ENQ-0001 (nullable)
  customer_id TEXT,                     -- nullable customer reference
  salesperson_id INTEGER NOT NULL,      -- FK users.id
  department TEXT NOT NULL DEFAULT 'sales', -- sales | service
  direction TEXT NOT NULL DEFAULT 'outbound', -- inbound | outbound
  provider TEXT NOT NULL DEFAULT 'unconfigured', -- exotel | myoperator | knowlarity | self_hosted | custom
  provider_call_id TEXT UNIQUE,         -- provider call sid (e.g. Exotel CallSid / simulated sid)
  caller_number TEXT NOT NULL,          -- dialed/from number
  recipient_number TEXT NOT NULL,       -- target/to number
  business_number TEXT,                 -- virtual business number / ExoPhone / Department DID
  status TEXT NOT NULL DEFAULT 'initiated', -- initiated|ringing|answered|completed|missed|busy|failed|no_answer|cancelled
  started_at INTEGER NOT NULL,          -- epoch ms when call was initiated
  answered_at INTEGER,                  -- epoch ms when call was answered
  ended_at INTEGER,                     -- epoch ms when call ended
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  recording_url TEXT,                   -- provider audio recording url
  recording_status TEXT NOT NULL DEFAULT 'none', -- none|pending|available|failed|expired
  recording_duration_seconds INTEGER,
  service_complaint_id TEXT,            -- SC-0001 (nullable link to Service Complaint)
  disposition TEXT,                     -- call outcome
  notes TEXT,                           -- conversation notes
  metadata TEXT DEFAULT '{}',           -- JSON payload from provider / webhooks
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

-- Automated customer reminders & response tracking log
CREATE TABLE IF NOT EXISTS outbound_messages (
  id TEXT PRIMARY KEY,                  -- MSG-0001
  channel TEXT NOT NULL,                -- WhatsApp | Email
  recipient TEXT NOT NULL,              -- phone or email
  template TEXT NOT NULL,               -- new_quotation | follow_up | quotation_expiry | amc_renewal | service_due | installation_due | pending_payment | manual
  subject TEXT,                         -- email subject or message title
  body TEXT NOT NULL,                   -- message content
  entity_type TEXT,                     -- quotation | lead | order | amc | service_visit
  entity_id TEXT,                       -- QT-0001, ENQ-0001, etc.
  lead_id TEXT,                         -- linked lead ID
  status TEXT NOT NULL DEFAULT 'queued', -- queued | sent | delivered | read | replied | failed
  delivery_mode TEXT NOT NULL DEFAULT 'log', -- live | log | dry_run
  step_number INTEGER DEFAULT 1,        -- cadence step (e.g. 1, 2, 3...)
  error_message TEXT,
  external_id TEXT,                     -- Meta wamid or SMTP messageId
  token TEXT,                           -- associated tracking view token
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

-- ============================================================================
-- HRMS PORTAL & MONTHLY PERFORMANCE ENGINE TABLES
-- ============================================================================

CREATE TABLE IF NOT EXISTS employee_leaves (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  leave_type TEXT NOT NULL DEFAULT 'Casual', -- Casual | Sick | Earned | Unpaid
  start_date TEXT NOT NULL,                  -- YYYY-MM-DD
  end_date TEXT NOT NULL,                    -- YYYY-MM-DD
  days_count REAL NOT NULL DEFAULT 1,
  reason TEXT,
  status TEXT NOT NULL DEFAULT 'pending',    -- pending | approved | rejected | cancelled
  applied_at INTEGER NOT NULL,
  decided_by INTEGER,
  decided_at INTEGER,
  decision_notes TEXT,
  FOREIGN KEY(user_id) REFERENCES users(id),
  FOREIGN KEY(decided_by) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_employee_leaves_user ON employee_leaves(user_id);
CREATE INDEX IF NOT EXISTS idx_employee_leaves_dates ON employee_leaves(start_date, end_date);
CREATE INDEX IF NOT EXISTS idx_employee_leaves_status ON employee_leaves(status);

CREATE TABLE IF NOT EXISTS employee_trainings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'training',     -- training | certification | initiative | suggestion
  provider TEXT,
  status TEXT NOT NULL DEFAULT 'completed',  -- enrolled | in_progress | completed | approved
  score_or_grade TEXT,
  completed_date TEXT,                       -- YYYY-MM-DD
  verified_by INTEGER,
  verified_at INTEGER,
  notes TEXT,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(user_id) REFERENCES users(id),
  FOREIGN KEY(verified_by) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_employee_trainings_user ON employee_trainings(user_id);
CREATE INDEX IF NOT EXISTS idx_employee_trainings_type ON employee_trainings(type);

CREATE TABLE IF NOT EXISTS performance_scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  year_month TEXT NOT NULL,                  -- YYYY-MM
  attendance_score REAL NOT NULL DEFAULT 0,  -- max 10
  target_score REAL NOT NULL DEFAULT 0,      -- max 30
  quality_score REAL NOT NULL DEFAULT 0,     -- max 15
  productivity_score REAL NOT NULL DEFAULT 0,-- max 15
  teamwork_score REAL NOT NULL DEFAULT 0,    -- max 10
  customer_handling_score REAL NOT NULL DEFAULT 0, -- max 10
  discipline_score REAL NOT NULL DEFAULT 0,  -- max 5
  initiative_score REAL NOT NULL DEFAULT 0,  -- max 5
  total_score REAL NOT NULL DEFAULT 0,       -- max 100
  rating TEXT NOT NULL DEFAULT 'Unsatisfactory', -- Outstanding | Excellent | Good | Needs Improvement | Unsatisfactory
  status TEXT NOT NULL DEFAULT 'draft',      -- draft | submitted | reviewed | finalized
  evidence_json TEXT,                        -- JSON breakdown with detailed counts and metrics
  manager_notes TEXT,
  manager_id INTEGER,
  reviewed_at INTEGER,
  finalized_by INTEGER,
  finalized_at INTEGER,
  reopened_by INTEGER,
  reopened_at INTEGER,
  reopened_reason TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY(user_id) REFERENCES users(id),
  FOREIGN KEY(manager_id) REFERENCES users(id),
  FOREIGN KEY(finalized_by) REFERENCES users(id),
  FOREIGN KEY(reopened_by) REFERENCES users(id),
  UNIQUE(user_id, year_month)
);

CREATE INDEX IF NOT EXISTS idx_perf_scores_user_month ON performance_scores(user_id, year_month);
CREATE INDEX IF NOT EXISTS idx_perf_scores_month ON performance_scores(year_month);
CREATE INDEX IF NOT EXISTS idx_perf_scores_status ON performance_scores(status);

CREATE TABLE IF NOT EXISTS performance_adjustments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  year_month TEXT NOT NULL,
  category TEXT NOT NULL,
  old_score REAL NOT NULL,
  new_score REAL NOT NULL,
  reason TEXT NOT NULL,
  adjusted_by INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(user_id) REFERENCES users(id),
  FOREIGN KEY(adjusted_by) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_perf_adj_user_month ON performance_adjustments(user_id, year_month);

CREATE TABLE IF NOT EXISTS performance_audit_trail (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  year_month TEXT NOT NULL,
  action TEXT NOT NULL,                      -- calculated | recalculated | adjusted | reviewed | finalized | reopened
  actor_id INTEGER NOT NULL,
  details TEXT,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(user_id) REFERENCES users(id),
  FOREIGN KEY(actor_id) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_perf_audit_user_month ON performance_audit_trail(user_id, year_month);

CREATE TABLE IF NOT EXISTS attendance_corrections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  attendance_id INTEGER,
  user_id INTEGER NOT NULL,
  work_date TEXT NOT NULL,
  original_status TEXT,
  corrected_status TEXT,
  original_check_in INTEGER,
  corrected_check_in INTEGER,
  original_check_out INTEGER,
  corrected_check_out INTEGER,
  reason TEXT NOT NULL,
  requested_by INTEGER NOT NULL,
  approved_by INTEGER,
  status TEXT NOT NULL DEFAULT 'pending',    -- pending | approved | rejected
  created_at INTEGER NOT NULL,
  FOREIGN KEY(attendance_id) REFERENCES attendance(id),
  FOREIGN KEY(user_id) REFERENCES users(id),
  FOREIGN KEY(requested_by) REFERENCES users(id),
  FOREIGN KEY(approved_by) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_att_corr_user ON attendance_corrections(user_id);

-- Chargeable service work estimates stay separate from pre-sales quotations. They can be
-- prepared directly from a service complaint without creating a synthetic lead.
CREATE TABLE IF NOT EXISTS service_repair_estimates (
  id TEXT PRIMARY KEY,
  complaint_id TEXT NOT NULL,
  created_by INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_approval',
  currency TEXT NOT NULL DEFAULT 'INR',
  tax_rate REAL NOT NULL DEFAULT 18,
  discount_pct REAL NOT NULL DEFAULT 0,
  discount_amount REAL NOT NULL DEFAULT 0,
  parts_subtotal REAL NOT NULL DEFAULT 0,
  labour_subtotal REAL NOT NULL DEFAULT 0,
  taxable_amount REAL NOT NULL DEFAULT 0,
  tax_amount REAL NOT NULL DEFAULT 0,
  total_amount REAL NOT NULL DEFAULT 0,
  customer_note TEXT,
  reviewer_id INTEGER,
  reviewed_at INTEGER,
  approval_notes TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY(complaint_id) REFERENCES service_complaints(id),
  FOREIGN KEY(created_by) REFERENCES users(id),
  FOREIGN KEY(reviewer_id) REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS service_repair_estimate_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  estimate_id TEXT NOT NULL,
  item_type TEXT NOT NULL CHECK(item_type IN ('part','labour')),
  description TEXT NOT NULL,
  quantity REAL NOT NULL,
  unit_price REAL NOT NULL,
  line_total REAL NOT NULL,
  FOREIGN KEY(estimate_id) REFERENCES service_repair_estimates(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_service_repair_estimates_complaint ON service_repair_estimates(complaint_id, created_at DESC);

-- Ordered customer stops for a day, linked to existing CRM records where possible.
CREATE TABLE IF NOT EXISTS field_route_plans (
  id TEXT PRIMARY KEY,
  route_date TEXT NOT NULL,
  owner_id INTEGER NOT NULL,
  created_by INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'planned',
  notes TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY(owner_id) REFERENCES users(id),
  FOREIGN KEY(created_by) REFERENCES users(id),
  UNIQUE(route_date, owner_id)
);
CREATE TABLE IF NOT EXISTS field_route_stops (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  route_plan_id TEXT NOT NULL,
  sequence_no INTEGER NOT NULL,
  lead_id TEXT,
  complaint_id TEXT,
  service_visit_id TEXT,
  customer_name TEXT NOT NULL,
  location TEXT,
  planned_time TEXT,
  purpose TEXT,
  status TEXT NOT NULL DEFAULT 'planned',
  outcome TEXT,
  started_at INTEGER,
  completed_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY(route_plan_id) REFERENCES field_route_plans(id) ON DELETE CASCADE,
  FOREIGN KEY(lead_id) REFERENCES leads(id),
  FOREIGN KEY(complaint_id) REFERENCES service_complaints(id),
  FOREIGN KEY(service_visit_id) REFERENCES service_visits(id),
  UNIQUE(route_plan_id, sequence_no)
);
CREATE INDEX IF NOT EXISTS idx_field_route_plans_owner_date ON field_route_plans(owner_id, route_date);

-- Effective-dated policies provide explainable travel reimbursement limits. Each claim records
-- the policy evaluation used at submission time so later policy edits do not rewrite history.
CREATE TABLE IF NOT EXISTS expense_policy_rates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category TEXT NOT NULL,
  employee_tier TEXT NOT NULL DEFAULT '*',
  per_km_rate REAL NOT NULL DEFAULT 0,
  daily_cap REAL,
  receipt_threshold REAL,
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY(created_by) REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_expense_policy_lookup ON expense_policy_rates(category, employee_tier, effective_from, is_active);
CREATE TABLE IF NOT EXISTS field_expense_policy_evaluations (
  expense_id TEXT PRIMARY KEY,
  policy_id INTEGER,
  requested_amount REAL NOT NULL,
  allowed_amount REAL NOT NULL,
  policy_status TEXT NOT NULL,
  policy_message TEXT,
  evaluated_at INTEGER NOT NULL,
  FOREIGN KEY(expense_id) REFERENCES field_expenses(id) ON DELETE CASCADE,
  FOREIGN KEY(policy_id) REFERENCES expense_policy_rates(id)
);

-- Campaign content and creatives use the existing campaign lifecycle and reviewer roles.
CREATE TABLE IF NOT EXISTS marketing_content_calendar (
  id TEXT PRIMARY KEY,
  campaign_id TEXT,
  title TEXT NOT NULL,
  channel TEXT NOT NULL,
  content_type TEXT NOT NULL DEFAULT 'post',
  copy_text TEXT,
  creative_url TEXT,
  scheduled_at TEXT NOT NULL,
  owner_id INTEGER NOT NULL,
  reviewer_id INTEGER,
  status TEXT NOT NULL DEFAULT 'draft',
  review_comments TEXT,
  submitted_at INTEGER,
  reviewed_at INTEGER,
  published_at INTEGER,
  published_url TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY(campaign_id) REFERENCES marketing_campaigns(id),
  FOREIGN KEY(owner_id) REFERENCES users(id),
  FOREIGN KEY(reviewer_id) REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_marketing_content_schedule ON marketing_content_calendar(scheduled_at, status);
CREATE INDEX IF NOT EXISTS idx_marketing_content_campaign ON marketing_content_calendar(campaign_id, scheduled_at);

-- Atomic ID sequence generator for gap-free sequential entity IDs (e.g. EMP_2026 -> TP-2026-NNNN)
CREATE TABLE IF NOT EXISTS id_sequences (
  sequence_key TEXT PRIMARY KEY,
  current_val INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

-- The case-insensitive unique index on users.employee_code is created in db/index.js inside a guard:
-- here it would run before any migration and stop the server from starting if an existing database
-- already holds duplicate employee codes.

-- ============================================================================================================
-- Product Resource Library (19 Dec 2026). Product data copied read-only from the chatbot / website snapshot,
-- with a review status on every field. Nothing reaches a customer until the content approver approves it.
-- Refreshing the snapshot never overwrites an approved value: a changed value waits for review.
-- ============================================================================================================
CREATE TABLE IF NOT EXISTS rl_machines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_key TEXT NOT NULL UNIQUE,            -- 'chatbot:14' (the chatbot machine id never changes)
  chatbot_id INTEGER, website_id INTEGER,
  name TEXT NOT NULL, slug TEXT, family TEXT, subfamily TEXT,
  status TEXT NOT NULL DEFAULT 'needs_review', -- needs_review | approved | withdrawn
  approved_version INTEGER NOT NULL DEFAULT 0,
  approved_by INTEGER, approved_at INTEGER,
  pending_changes INTEGER NOT NULL DEFAULT 0,  -- fields changed by a refresh and not yet reviewed
  price_list_id INTEGER,                       -- product_price_list.id (exact name match or set by the Super Admin)
  in_source INTEGER NOT NULL DEFAULT 1,        -- 0 = no longer in the latest snapshot (kept, never deleted)
  website_updated_at TEXT,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rl_machines_family ON rl_machines(family, status);
CREATE TABLE IF NOT EXISTS rl_fields (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  machine_id INTEGER NOT NULL,
  field_key TEXT NOT NULL,                     -- description | purpose | how_it_works | industries | spec:<label> | image:<n> | video:<n> | end_products | ai_spare_parts | ai_faqs
  label TEXT NOT NULL, kind TEXT NOT NULL,     -- text | spec | image | video | list | ai_draft
  sort INTEGER NOT NULL DEFAULT 0,
  value TEXT,                                  -- latest value from the source (or the manual correction)
  source TEXT NOT NULL,                        -- website | chatbot | ai_draft | manual
  status TEXT NOT NULL,                        -- needs_review | approved | held | ai_draft | changed | removed
  held_reason TEXT,
  approved_value TEXT, approved_by INTEGER, approved_at INTEGER,
  updated_at INTEGER NOT NULL,
  UNIQUE(machine_id, field_key)
);
CREATE INDEX IF NOT EXISTS idx_rl_fields_status ON rl_fields(status);
CREATE TABLE IF NOT EXISTS rl_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  machine_id INTEGER NOT NULL, version INTEGER NOT NULL,
  fields_json TEXT NOT NULL,                   -- frozen approved fields of this version
  approved_by INTEGER, approved_at INTEGER NOT NULL, note TEXT,
  UNIQUE(machine_id, version)
);
CREATE TABLE IF NOT EXISTS rl_files (
  id TEXT PRIMARY KEY,                         -- RES-0001
  kind TEXT NOT NULL,                          -- machine_brochure | catalogue | company_brochure
  title TEXT NOT NULL,
  machine_id INTEGER, scope_json TEXT,         -- catalogue: {family} or {machine_ids}
  version_label TEXT, template_version TEXT,
  checksum TEXT NOT NULL, content_key TEXT,    -- content_key = what the file was made from (same input -> same file)
  file_path TEXT NOT NULL, file_size INTEGER, mime_type TEXT NOT NULL DEFAULT 'application/pdf',
  status TEXT NOT NULL,                        -- current | outdated | replaced | withdrawn | pending_approval | demo
  is_demo INTEGER NOT NULL DEFAULT 0,
  customer_ready INTEGER NOT NULL DEFAULT 0,   -- 1 = may be shared with customers
  created_by INTEGER, created_at INTEGER NOT NULL,
  approved_by INTEGER, approved_at INTEGER,
  replaces_id TEXT, note TEXT, updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rl_files_kind ON rl_files(kind, status);
CREATE INDEX IF NOT EXISTS idx_rl_files_content ON rl_files(content_key);
CREATE TABLE IF NOT EXISTS rl_shares (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id TEXT, file_id TEXT NOT NULL, resource_kind TEXT NOT NULL, machine_id INTEGER,
  channel TEXT NOT NULL,                       -- email | whatsapp | whatsapp_app | download
  status TEXT NOT NULL,                        -- downloaded | sharing_initiated | sent | delivered | failed | not_sent | not_sent_by_employee
  provider_mode TEXT, provider_ref TEXT, error TEXT, recipient TEXT,
  shared_by INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  confirmed_by INTEGER, confirmed_at INTEGER, repeat_confirmed INTEGER NOT NULL DEFAULT 0, follow_up_at INTEGER,
  share_token TEXT UNIQUE                      -- link the customer opens (/r/<token>); only for files that may be shared
);
CREATE INDEX IF NOT EXISTS idx_rl_shares_lead ON rl_shares(lead_id, created_at);
CREATE TABLE IF NOT EXISTS rl_imports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at INTEGER NOT NULL, finished_at INTEGER, run_by INTEGER,
  snapshot_checksum TEXT, snapshot_built_at TEXT,
  machines_new INTEGER DEFAULT 0, machines_changed INTEGER DEFAULT 0, fields_changed INTEGER DEFAULT 0, machines_gone INTEGER DEFAULT 0,
  status TEXT NOT NULL, error TEXT
);
