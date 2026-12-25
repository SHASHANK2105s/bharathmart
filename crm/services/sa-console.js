'use strict';

/*
 * Super Admin Control Centre (owner's redesign brief, 10 Dec 2026).
 *
 * WHY: the owner replaced the old grouped Super Admin menu + Setup page with a two-level Control Centre:
 * a permanent company-wide sidebar and a searchable selector of the 18 CRM panels, each with its own
 * administration sidebar. Inside Sales (spec 2.7) is the first panel whose administration is built.
 *
 * This file is READ-ONLY aggregation over the systems that already run the CRM. It owns no settings
 * and no second permission/approval/notification store. Every change the Control Centre makes goes
 * through the existing, already-guarded endpoints (settings, coverage, SLA, daily summary, user
 * editor, RBAC matrix, location import queue, notification settings), which is what makes the
 * Control Centre actually govern the Inside Sales panel.
 *
 * Panel list: services/admin-control-centre.js PANEL_CATALOG (18 panels, ids "2-1" .. "2-18").
 */
const db = require('../db');

const DAY = 86400000;
const IST = 19800000;
const INSIDE_SALES_PANEL = '2-7';
const istDay = (ms) => new Date(Number(ms) + IST).toISOString().slice(0, 10);
const has = (table) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table);
const cols = (table) => (has(table) ? db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name) : []);
const count = (sql, ...args) => { try { return Number(db.prepare(sql).get(...args).n) || 0; } catch (_) { return null; } };
const parse = (s) => { try { return s ? JSON.parse(s) : null; } catch (_) { return s; } };

/* ------------------------------------------------------------------ registry */

// The common, company-wide sidebar (owner's list and order).
const COMMON_SECTIONS = [
  ['overview', 'Overview'], ['panels', 'Panel Control'], ['employees', 'Employees & Roles'], ['approvals', 'Approval Matrix'],
  ['notifications', 'Notifications'], ['integrations', 'Integrations'], ['audit', 'Audit Logs'], ['settings', 'System Settings'],
].map(([id, label]) => ({ id, label }));

// Panel-specific administration. Only panels listed here have a built workspace; adding the next panel is one entry
// here plus its pages in public/js/sa-console-ui.js - the common shell does not change.
const PANEL_WORKSPACES = {
  [INSIDE_SALES_PANEL]: {
    status: 'implemented',
    status_label: 'Administration built',
    employee_view: 'enquiries',
    sections: [
      ['dashboard', 'Dashboard'], ['access', 'Employee & Access'], ['workflow', 'Enquiry Workflow'], ['coverage', 'Location & Coverage'],
      ['assignment', 'Engineer Assignment Rules'], ['sla', 'SLA, Reminders & Escalation Rules'], ['sources', 'Sources & Integrations'],
      ['routing', 'Service & AMC Routing'], ['exceptions', 'Exception Management'], ['notifications', 'Notifications'],
      ['reports', 'Reports & Export'], ['activity', 'Activity & Audit History'],
    ].map(([id, label]) => ({ id, label })),
  },
  // Final completion (11 Dec 2026, brief §13): Sales Engineer (panel 2.6). Read-only pages over the existing rules plus
  // the source rules editor (PUT /api/settings/enquiry-sources). Coverage, accounts, the discount rule, escalation and
  // role rights open their existing guarded editors - no second settings store.
  '2-6': {
    status: 'implemented',
    status_label: 'Essential administration built',
    employee_view: 'enquiries',
    sections: [
      ['team', 'Employees & Coverage'], ['today', 'Today & rules'], ['calling', 'Calling & Availability'], ['sources', 'Enquiry Sources'], ['commercial', 'Discounts & Approvals'],
      ['design', 'Design Requests'], ['payments', 'Payment Terms & Hand-over'],
      ['exceptions', 'Exceptions'], ['settings', 'Call rules & lead scoring'], ['access', 'Feature access (existing)'], ['activity', 'Activity & Audit'],
    ].map(([id, label]) => ({ id, label })),
  },
  // Dealer panel completion (12 Dec 2026, brief s19): Dealer / Distributor (panel 2.18). Pages read the existing dealer
  // admin service (/api/dealer-admin); every change goes through its guarded endpoints, which need a reason and write the
  // audit log. Dealer creation, approval and suspension stay on the existing Dealers screen.
  '2-18': {
    status: 'implemented',
    status_label: 'Essential administration built',
    employee_view: 'dealeradmin',
    sections: [
      ['dashboard', 'Dealers & Accounts'], ['access', 'Portal Permissions'], ['assignment', 'Sales Engineer Mapping'],
      ['queues', 'Requests'], ['announcements', 'Announcements'], ['rules', 'Workflow Rules'], ['activity', 'Audit'],
    ].map(([id, label]) => ({ id, label })),
  },
  // HR panel completion (12 Dec 2026): HR / Attendance Administrator (panel 2.15). Pages read the HR service (/api/hr);
  // every change goes through PUT /api/hr/settings (reason required, audit log) or the HR account-request decision.
  // One settings store (app_settings hr_settings) - no second copy here.
  '2-15': {
    status: 'implemented',
    status_label: 'Essential administration built',
    employee_view: 'hrpanel',
    sections: [
      ['overview', 'Overview'], ['organisation', 'Departments & Hierarchy'], ['attendance', 'Attendance & GPS Policy'], ['shifts', 'Shifts & Calendars'],
      ['leave', 'Leave & Corrections'], ['accounts', 'Activation & Deactivation'], ['lifecycle', 'Onboarding & Exit'], ['documents', 'Documents & Payroll'],
      ['notifications', 'Notifications & Escalation'], ['rights', 'HR Rights, Reports & Export'], ['activity', 'Audit'],
    ].map(([id, label]) => ({ id, label })),
  },
  // Three-panel completion (12 Dec 2026): Support / Service Coordinator (2.10) and AMC Coordinator (2.11). Pages read the
  // panels' own settings (/api/service-coordinator/v2/settings, /api/amc-coordinator/v2/settings) and the shared service
  // rules (/api/service-ops/rules); every change goes through those guarded endpoints (Super Admin only, reason + audit).
  '2-10': {
    status: 'implemented',
    status_label: 'Essential administration built',
    employee_view: 'svccoord',
    sections: [
      ['overview', 'Overview'], ['workflow', 'Complaint Workflow'], ['rules', 'Deadlines, Calls & Closure'],
      ['access', 'Feature access (existing)'], ['activity', 'Activity & Audit'],
    ].map(([id, label]) => ({ id, label })),
  },
  '2-11': {
    status: 'implemented',
    status_label: 'Essential administration built',
    employee_view: 'amccoord',
    sections: [
      ['overview', 'Overview'], ['rules', 'Reminders & Overdue Limits'], ['access', 'Feature access (existing)'], ['activity', 'Activity & Audit'],
    ].map(([id, label]) => ({ id, label })),
  },
  // Purchase / Stores / Spare Parts completion (12 Dec 2026, spec 2.13). Pages read GET /api/purchase-panel/v2/settings;
  // changes go through PUT /api/purchase-panel/v2/settings (panel rules + store locations / self-approval exception,
  // Super Admin only, reason required, audit with old and new values) and the existing PO approval limit
  // (PUT /api/settings/ops-rules). One store per rule - no second copy here.
  '2-13': {
    status: 'implemented',
    status_label: 'Essential administration built',
    employee_view: 'purpanel',
    sections: [
      ['overview', 'Overview'], ['approvals', 'Approval Rules'], ['inventory', 'Inventory & Receipt Rules'], ['stores', 'Stores & Locations'],
      ['notifications', 'Reminders & Escalation'], ['access', 'Feature access (existing)'], ['activity', 'Activity & Audit'],
    ].map(([id, label]) => ({ id, label })),
  },
  // Production / Project Team completion (12 Dec 2026, spec 2.12). Pages read GET /api/production-panel/v2/settings;
  // changes go through PUT /api/production-panel/v2/settings (masters, people, quality templates, stage weights /
  // parallel stages, BOM / serial / dispatch rules, designers and technical approvers, reminders). Super Admin only,
  // reason required, audit with old and new values. Stage list and dispatch checks keep their existing editors.
  '2-12': {
    status: 'implemented',
    status_label: 'Essential administration built',
    employee_view: 'prdpanel',
    sections: [
      ['overview', 'Overview'], ['masters', 'Masters'], ['workflow', 'Workflow Rules'], ['quality', 'Quality & Test Templates'],
      ['people', 'People & Roles'], ['notifications', 'Reminders & Escalation'], ['access', 'Feature access (existing)'], ['activity', 'Activity & Audit'],
    ].map(([id, label]) => ({ id, label })),
  },
  // Accounts / Finance completion (12 Dec 2026, spec 2.14). Pages read GET /api/finance/settings, /api/finance/v2/admin-overview
  // and /api/finance/approval-rules; changes go through the existing Finance stores only (PUT /api/finance/settings for rights,
  // scopes and limits; POST/PUT /api/finance/approval-rules for the approval matrix; POST /api/finance/bank/accounts).
  // Super Admin only, reason required, audited. Dispatch / production clearance switches stay in Production > Workflow Rules.
  '2-14': {
    status: 'implemented',
    status_label: 'Essential administration built',
    employee_view: 'finance',
    sections: [
      ['overview', 'Overview'], ['rights', 'Finance Rights & Scope'], ['approvals', 'Approval Matrix'], ['rules', 'Credit, Reminder & Matching Rules'],
      ['bank', 'Company Bank Accounts'], ['access', 'Feature access (existing)'], ['activity', 'Activity & Audit'],
    ].map(([id, label]) => ({ id, label })),
  },
  // Digital Marketing Manager (spec 2.15) + Executive (spec 2.16), 13 Dec 2026. One rule store for both panels:
  // GET/PUT /api/marketing-hub/policy (reason of 10+ characters, audited with old and new values), responsibilities via
  // PUT /api/marketing-hub/responsibilities/:id, integrations via /api/marketing-hub/integrations (manual source switch only;
  // credentials stay in the server environment and are never shown). Budget approval stays with the Super Admin's campaign decision.
  '2-16': {
    status: 'implemented',
    status_label: 'Essential administration built',
    employee_view: 'mkmpanel',
    sections: [
      ['overview', 'Overview'], ['roles', 'Roles & Responsibilities'], ['strategy', 'Strategy & Campaign Rules'], ['content', 'Content & Publishing Rules'],
      ['budget', 'Budget & Financial Rules'], ['leads', 'Lead & Attribution Rules'], ['automation', 'Automation & Reports'], ['integrations', 'Integrations'],
      ['access', 'Feature access (existing)'], ['audit', 'Audit History'],
    ].map(([id, label]) => ({ id, label })),
  },
  '2-17': {
    status: 'implemented',
    status_label: 'Essential administration built (shares the Marketing Manager rules)',
    employee_view: 'mkepanel',
    sections: [
      ['overview', 'Overview'], ['roles', 'Roles & Responsibilities'], ['content', 'Content & Publishing Rules'], ['leads', 'Lead & Attribution Rules'],
      ['access', 'Feature access (existing)'], ['audit', 'Audit History'],
    ].map(([id, label]) => ({ id, label })),
  },
  '2-1': {
    status: 'common',
    status_label: 'Managed by the common sidebar',
    sections: [{ id: 'status', label: 'Status' }],
  },
};
// The panel's own employee screen, so the Super Admin can open it from the panel's status page.
const EMPLOYEE_VIEW = {
  '2-2': 'itadmin', '2-3': 'statepanel', '2-4': 'statepanel', '2-6': 'enquiries', '2-7': 'enquiries', '2-8': 'svcmgr', '2-9': 'servicecomplaints',
  '2-10': 'svccoord', '2-11': 'amccoord', '2-12': 'prdpanel', '2-13': 'purpanel', '2-14': 'finance', '2-15': 'hrpanel',
  '2-16': 'mkmpanel', '2-17': 'mkepanel', '2-18': 'dealeradmin',
};

function registry() {
  const snap = require('./admin-control-centre').getControlCentreSnapshot();
  const panels = snap.panels.map((p) => {
    const ws = PANEL_WORKSPACES[p.id];
    const connection = { feature_permission: 0, module_permission: 0, not_connected: 0 };
    p.features.forEach((f) => { connection[f.connection] = (connection[f.connection] || 0) + 1; });
    return {
      id: p.id, number: p.number, name: p.name, department: p.department,
      tiers: p.tiers, assigned_users: p.assigned_users, active_users: p.active_users,
      admin_status: ws ? ws.status : 'not_built',
      admin_status_label: ws ? ws.status_label : 'Administration not built yet',
      sections: ws ? ws.sections : [{ id: 'status', label: 'Status' }, { id: 'access', label: 'Feature access (existing)' }],
      employee_view: EMPLOYEE_VIEW[p.id] || null,
      feature_connections: connection,
      features: p.features.map((f) => ({ id: f.id, name: f.name, connection: f.connection, modules: (f.modules || []).map((m) => m.label || m.key), supported_actions: f.supported_actions || [] })),
    };
  });
  return { common: COMMON_SECTIONS, panels, total: panels.length, built: panels.filter((p) => p.admin_status === 'implemented').length };
}

/* ------------------------------------------------------------------ common: overview */

function overview(now = Date.now()) {
  const userCols = cols('users');
  const statusExpr = userCols.includes('account_status') ? "COALESCE(account_status,'active')" : "'active'";
  const employees = {
    total: count("SELECT COUNT(*) n FROM users WHERE tier NOT IN ('dealer','dealer_partner')"),
    active: count(`SELECT COUNT(*) n FROM users WHERE tier NOT IN ('dealer','dealer_partner') AND is_active=1 AND ${statusExpr} NOT IN ('suspended','deactivated')`),
  };
  employees.inactive = employees.total - employees.active;
  let approvals = { total: 0, by_kind: {} };
  try { const q = require('./admin-today').approvalsQueue(now); approvals = { total: q.total, by_kind: q.by_kind }; } catch (_) { /* table missing on a fresh DB */ }
  const alerts = [];
  const push = (key, label, n, open) => { if (n) alerts.push({ key, label, count: n, open }); };
  push('unassigned', 'Enquiries waiting for a Sales Engineer', count("SELECT COUNT(*) n FROM leads WHERE owner_id IS NULL AND status NOT IN ('won','lost')"), { panel: INSIDE_SALES_PANEL, section: 'exceptions' });
  push('first_contact_overdue', 'Enquiries not contacted within the first-contact time', (() => { const r = require('./lead-first-contact-sla').overdueRule(now); return db.prepare("SELECT * FROM leads WHERE status NOT IN ('won','lost') AND owner_id IS NOT NULL").all().filter(r).length; })(), { panel: INSIDE_SALES_PANEL, section: 'sla' });
  if (has('enquiry_capture_failures')) push('failed_captures', 'Enquiries that could not be captured', count("SELECT COUNT(*) n FROM enquiry_capture_failures WHERE status IN ('pending','failed','retrying')"), { panel: INSIDE_SALES_PANEL, section: 'sources' });
  if (has('escalation_requests')) push('escalations', 'Open escalation requests', count("SELECT COUNT(*) n FROM escalation_requests WHERE status='open'"), { common: 'approvals' });
  push('approvals', 'Decisions waiting for you', approvals.total, { view: 'admintower>queue' });
  const integrations = integrationStatus();
  const recent = db.prepare(`SELECT a.id,a.action,a.entity_type,a.entity_id,a.details,a.created_at,u.name AS actor_name
    FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.created_at DESC, a.id DESC LIMIT 12`).all()
    .map((r) => ({ ...r, details: parse(r.details) }));
  return {
    generated_at: now, employees, panels: { total: require('./admin-control-centre').PANEL_CATALOG.length, administration_built: Object.values(PANEL_WORKSPACES).filter((w) => w.status === 'implemented').length },
    approvals, alerts,
    integrations: { total: integrations.length, attention: integrations.filter((i) => i.health === 'attention').length, not_configured: integrations.filter((i) => i.configuration === 'not_configured').length,
      verified: integrations.filter((i) => i.status === 'verified').length, items: integrations },
    recent_activity: recent,
  };
}

/* ------------------------------------------------------------------ common: approval matrix (read-only index) */

function approvalMatrix() {
  const engine = require('./rbac-discount-engine');
  const matrix = engine.getPermissionMatrix();
  const roles = engine.ROLE_CATALOG.map((r) => ({ tier: r.tier, label: r.label }));
  const approve = engine.CRM_MODULES.map((m) => ({ module: m.key, label: m.label, approvers: roles.filter((r) => (matrix[r.tier]?.[m.key] || []).includes('A')).map((r) => r.label) }))
    .filter((m) => m.approvers.length);
  let discount = [];
  try { engine.ensureSchema && engine.ensureSchema(); } catch (_) { /* created on first use */ }
  if (has('discount_approval_policies')) {
    discount = db.prepare(`SELECT p.id,p.policy_name,p.role_tier,p.branch_or_state,p.product_category,p.transaction_type,p.max_discount_pct,p.next_approver_tier,
      p.next_approver_max_pct,p.final_approver_tier,p.status,u.name AS user_name FROM discount_approval_policies p LEFT JOIN users u ON u.id=p.user_id
      ORDER BY p.status='active' DESC, p.max_discount_pct, p.id`).all();
  }
  let finance = [];
  if (has('fin_approval_rules')) {
    finance = db.prepare(`SELECT r.id,r.subject_type,r.subject,r.txn_type,r.state_scope,r.branch_scope,r.max_amount,r.final_authority,r.status,u.name AS next_approver
      FROM fin_approval_rules r LEFT JOIN users u ON u.id=r.next_approver_id ORDER BY r.txn_type,r.max_amount`).all();
  }
  let approvalSla = null; try { approvalSla = require('./approval-sla').getApprovalSlaConfig(); } catch (_) { approvalSla = null; }
  let ops = null; try { ops = require('./ops-rules').getRules(); } catch (_) { ops = null; }
  let pending = { total: 0, by_kind: {} }; try { const q = require('./admin-today').approvalsQueue(Date.now()); pending = { total: q.total, by_kind: q.by_kind }; } catch (_) { /* fresh DB */ }
  return { approve_rights: approve, discount_policies: discount, finance_rules: finance, approval_sla: approvalSla, purchase_po_limit: ops ? ops.purchase_po_limit : null, pending };
}

/* ------------------------------------------------------------------ integrations (shared by Overview, Integrations, IS Sources) */

// 23 Dec 2026 (Inside Sales Batch D, DEF-IS-26): one list for every screen (services/integration-health.js). The old list
// left out Google Ads, Meta, Chatbot, Bharat Mart and Telephony and could not tell "set up" from "working".
function integrationStatus() {
  return require('./integration-health').list().map((i) => ({ ...i, name: i.label,
    configuration: i.configured ? 'configured' : i.implemented ? 'not_configured' : 'not_implemented',
    health: i.status === 'failed' ? 'attention' : i.status === 'verified' ? 'ok' : i.status === 'configured_unverified' ? 'unverified' : 'off' }));
}

/* ------------------------------------------------------------------ Inside Sales: dashboard */

// 24 Dec 2026 (NEW-IS-03): the analytics and the desk build share one read of the person's visible enquiries.
function isDashboard(user, q = {}) {
  return require('../routes/leads').withVisibleLeadsCache(() => isDashboardNow(user, q));
}
function isDashboardNow(user, q = {}) {
  const analytics = require('./inside-sales-analytics').build(user, q);
  let desk = null; let deskNote = null;
  try { desk = require('./enquiry-desk').buildDesk(user, { from: analytics.filters.from, to: analytics.filters.to, source: q.source, state: q.state, city: q.city, owner_id: q.owner_id, status: q.status, category: q.category, per_page: 10 }); }
  catch (e) { deskNote = e.message; }
  const k = analytics.kpis;
  const cards = {
    total_enquiries: k.total_enquiries, new_today: k.new_today, automatically_assigned: k.automatically_assigned,
    waiting_for_assignment: k.waiting_for_assignment, needs_attention: k.needs_attention, first_contact_overdue: k.first_contact_overdue,
    failed_captures: k.failed_captures, pending_location_verification: desk ? desk.counts.location : null,
    possible_duplicates: desk ? desk.counts.duplicates : null, service_complaints: k.service_complaints, amc_requests: k.amc_requests,
  };
  return { filters: analytics.filters, options: analytics.options, cards, desk_counts: desk ? desk.counts : null, desk_note: deskNote,
    assignments: analytics.reports.assignments, sla: analytics.reports.sla, exceptions: analytics.reports.duplicate_verification };
}

/* ------------------------------------------------------------------ Inside Sales: employee & access */

function isAccess() {
  const engine = require('./rbac-discount-engine');
  const matrix = engine.getPermissionMatrix();
  const row = matrix.inside_sales || {};
  const modules = engine.CRM_MODULES.map((m) => ({ key: m.key, label: m.label, actions: row[m.key] || [] }));
  const userCols = cols('users');
  const pick = ['id', 'name', 'email', 'employee_code', 'state', 'branch', 'is_active', 'account_status', 'availability_status', 'last_login_at', 'created_at', 'access_scope', 'export_allowed']
    .filter((c) => userCols.includes(c));
  const employees = db.prepare(`SELECT ${pick.join(',')} FROM users WHERE tier='inside_sales' ORDER BY is_active DESC, name COLLATE NOCASE`).all();
  const ids = employees.map((e) => String(e.id));
  const history = ids.length ? db.prepare(`SELECT a.id,a.action,a.entity_id,a.details,a.created_at,u.name AS actor_name FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id
    WHERE a.entity_type='user' AND a.entity_id IN (${ids.map(() => '?').join(',')}) ORDER BY a.created_at DESC, a.id DESC LIMIT 100`).all(...ids)
    .map((r) => ({ ...r, details: parse(r.details), employee: (employees.find((e) => String(e.id) === String(r.entity_id)) || {}).name || r.entity_id })) : [];
  const roleChanges = db.prepare(`SELECT a.id,a.action,a.details,a.created_at,u.name AS actor_name FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id
    WHERE a.action IN ('rbac_permission_matrix_updated','feature_permission_changed') AND a.details LIKE '%inside_sales%' ORDER BY a.created_at DESC LIMIT 30`).all()
    .map((r) => ({ ...r, details: parse(r.details) }));
  // What the server enforces for the role beyond the matrix (services/inside-sales-policy.js, services/calling-policy.js).
  const enforced = [
    { action: 'Place or log customer calls, create follow-up tasks', allowed: false, enforced_by: 'Inside Sales policy (API)' },
    { action: 'Write technical requirements or requirement sheets', allowed: false, enforced_by: 'Inside Sales policy (API)' },
    { action: 'Create, edit or send quotations', allowed: false, enforced_by: 'Inside Sales policy (API)' },
    { action: 'Approve discounts, quotations or orders', allowed: false, enforced_by: 'Role matrix has no Approve right' },
    { action: 'Manage Sales Engineers, State Heads or other teams', allowed: false, enforced_by: 'Only the Super Admin edits users and coverage' },
    { action: 'Assign / reassign an enquiry to an eligible Sales Engineer (reason required)', allowed: true, enforced_by: 'Assignment API checks coverage and availability' },
    { action: 'Correct customer details and location (reason + source required)', allowed: true, enforced_by: 'Enquiry Desk API, audited' },
    { action: 'Flag an enquiry invalid and reverse it (reason required)', allowed: true, enforced_by: 'Enquiry Desk API, audited' },
    { action: 'Retry or dismiss a failed capture', allowed: true, enforced_by: 'Enquiry Desk API' },
    { action: 'Read enquiry and call history', allowed: true, enforced_by: 'Lead visibility rules' },
  ];
  return { tier: 'inside_sales', employees, modules, enforced, access_history: history, role_changes: roleChanges };
}

/* ------------------------------------------------------------------ Inside Sales: enquiry workflow */

function isWorkflow() {
  const intake = require('./lead-details-intake');
  const corrections = require('./inside-sales-corrections');
  let transitions = {}; try { transitions = require('../routes/leads').LEAD_STATUS_TRANSITIONS || {}; } catch (_) { transitions = {}; }
  let sources = []; try { sources = require('../routes/settings').getEnquirySources() || []; } catch (_) { sources = []; }
  const loc = require('./verified-india-locations');
  loc.ensureSchema();
  return {
    steps: [
      { id: 'capture', label: 'Incoming enquiry', rule: 'Website, portals, WhatsApp, e-mail, dealer portal and manual entry create an enquiry. A capture that fails is kept for retry. The same submission delivered again by a provider is recognised and not recorded twice.' },
      { id: 'request_type', label: 'Request type', rule: 'Sales goes on to assignment. Service goes to the Service Desk (a ticket, not a sales enquiry). AMC goes to the AMC Coordinator Desk. When it is not clear, Inside Sales or a manager confirms it on the Enquiry Desk.' },
      { id: 'validation', label: 'Validation', rule: 'Name and phone or e-mail are required. Product, city and state are needed before assignment.' },
      { id: 'duplicates', label: 'Duplicate checking', rule: 'An open enquiry for the same customer (phone, e-mail or GST) and the same machine is held before assignment until Inside Sales decides: genuine new, duplicate, repeat linked to the customer, or keep pending. Records are never deleted or merged.' },
      { id: 'location', label: 'Location verification', rule: 'The city must be in the verified city list for the state. Unknown, ambiguous or conflicting city / PIN values go to Location Verification.' },
      { id: 'assignment', label: 'Assignment', rule: 'Only Sales Engineers checked in today (India time), Active, and covering the state, city and product. A dealer\'s own representative first when eligible. Lowest open workload first, then pending calls, then least recently assigned. Nobody eligible: it waits with the reason and is retried when someone checks in.' },
      { id: 'notify', label: 'Sales Engineer notification', rule: 'The new owner gets an in-app notice. A notice or opening the enquiry is never counted as customer contact.' },
      { id: 'first_contact', label: 'First-contact monitoring', rule: 'The first-contact timer starts at assignment. Reminders and overdue escalation follow the First Contact SLA settings.' },
    ],
    required_fields: { always: ['Name', 'Phone or e-mail'], before_assignment: intake.missingFields({}).map((f) => f[0].toUpperCase() + f.slice(1)) },
    // 23 Dec 2026 (Inside Sales Batch C, DEF-IS-19): the hold is retired; the count shows older records still waiting.
    details_missing: { ...intake.getConfig(), retired: true, waiting: cols('leads').includes('details_missing') ? count("SELECT COUNT(*) n FROM leads WHERE details_missing = 1 AND status NOT IN ('won','lost')") : 0 },
    duplicate_rules: [{ match: 'Phone (last 10 digits)', action: 'Open enquiry, same machine: held for review. Otherwise flagged only.' }, { match: 'E-mail (normalised)', action: 'Same as phone' }, { match: 'GST number', action: 'Same as phone' },
      { match: 'Same submission delivered again', action: 'Recognised as a replay; nothing new is recorded' }],
    intake_policy: require('./intake-workflow').getPolicy(),
    held_duplicates: cols('leads').includes('duplicate_hold') ? count("SELECT COUNT(*) n FROM leads WHERE duplicate_hold = 1 AND status NOT IN ('won','lost')") : 0,
    duplicate_counts: has('lead_duplicate_flags') ? db.prepare('SELECT status, COUNT(*) n FROM lead_duplicate_flags GROUP BY status').all() : [],
    location_rules: { verified_cities: count("SELECT COUNT(*) n FROM india_location_master WHERE verification_status='verified'"), states: loc.availableStates().length,
      pending_imports: count("SELECT COUNT(*) n FROM india_location_import_queue WHERE status='pending'") },
    invalid_reasons: [...corrections.INVALID_REASONS], correction_sources: [...corrections.CORRECTION_SOURCES],
    statuses: Object.keys(transitions), transitions,
    sources,
  };
}

/* ------------------------------------------------------------------ Inside Sales: location & coverage */

function isCoverage() {
  const coverage = require('./sales-engineer-coverage');
  coverage.ensureSchema();
  const loc = require('./verified-india-locations');
  loc.ensureSchema();
  require('./inside-sales-corrections').ensureSchema();
  const engineers = db.prepare("SELECT id,name,state,is_active,availability_status FROM users WHERE tier='sales_engineer' AND role='staff' ORDER BY is_active DESC, name COLLATE NOCASE").all()
    .map((u) => {
      const c = coverage.get(u.id);
      const open = count("SELECT COUNT(*) n FROM leads WHERE owner_id=? AND status NOT IN ('won','lost')", u.id);
      return { ...u, states: c.states, all_products: c.all_products, product_families: c.product_families, migration_issues: (c.migration_issues || []).length, open_enquiries: open,
        configured: c.states.length > 0 && (c.all_products || c.product_families.length > 0) };
    });
  const master = {
    states: loc.availableStates(),
    cities_by_state: db.prepare("SELECT state, COUNT(*) n FROM india_location_master WHERE verification_status='verified' GROUP BY state ORDER BY state").all(),
    verified_cities: count("SELECT COUNT(*) n FROM india_location_master WHERE verification_status='verified'"),
    aliases: count("SELECT COUNT(*) n FROM india_location_aliases WHERE verification_status='verified'"),
    pins: count("SELECT COUNT(*) n FROM india_location_pins WHERE verification_status='verified'"),
    pending_imports: count("SELECT COUNT(*) n FROM india_location_import_queue WHERE status='pending'"),
  };
  const verification = db.prepare('SELECT status, COUNT(*) n FROM lead_location_verifications GROUP BY status').all();
  const recentVerifications = db.prepare(`SELECT v.lead_id,v.original_city,v.original_state,v.reason_code,v.reason,v.status,v.created_at,l.company,l.name
    FROM lead_location_verifications v LEFT JOIN leads l ON l.id=v.lead_id WHERE v.status IN ('pending','follow_up_requested') ORDER BY v.created_at DESC LIMIT 25`).all();
  return { engineers, master, verification, recent_verifications: recentVerifications,
    note: 'All Cities means every city in the verified list for that state, not every village or locality. Unknown locations never count as All Cities.' };
}

/* ------------------------------------------------------------------ Inside Sales: assignment */

function isAssignment() {
  const rules = require('../routes/settings').getAssignmentRules();
  const leadsRules = require('../routes/leads');
  const now = Date.now();
  const today = istDay(now);
  const attendance = has('attendance') ? new Map(db.prepare('SELECT user_id,status FROM attendance WHERE work_date=?').all(today).map((r) => [r.user_id, r.status])) : new Map();
  const coverage = require('./sales-engineer-coverage'); coverage.ensureSchema();
  const policy = require('./assignment-policy'); policy.ensureSchema();
  const engineers = db.prepare("SELECT id,name,state,is_active,availability_status,last_assigned_at,COALESCE(accepts_general_enquiries,0) AS accepts_general FROM users WHERE tier='sales_engineer' AND role='staff' ORDER BY name COLLATE NOCASE").all().map((u) => {
    const openLeads = db.prepare("SELECT disposition, callback_at FROM leads WHERE owner_id=? AND status NOT IN ('won','lost')").all(u.id);
    const pending = openLeads.filter((l) => !l.disposition || (l.callback_at && l.callback_at <= now)).length;
    const c = coverage.get(u.id);
    const att = attendance.get(u.id) || null; const avail = u.availability_status || 'Active';
    const ready = c.states.length > 0 && (c.all_products || c.product_families.length > 0);
    const why = !u.is_active ? 'Account inactive' : !att ? 'Not checked in today' : att === 'checked_out' ? 'Checked out' : att !== 'checked_in' ? `Attendance: ${att.replace(/_/g, ' ')}` : avail !== 'Active' ? `Status: ${avail}` : !ready ? 'No coverage set' : null;
    return { id: u.id, name: u.name, state: u.state, is_active: u.is_active, availability: avail, attendance_today: att, can_receive_now: !why, not_receiving_reason: why,
      open_enquiries: openLeads.length, pending_calls: pending, last_assigned_at: u.last_assigned_at || null, accepts_general: Number(u.accepts_general) === 1,
      coverage_states: c.states.map((s) => s.state), coverage_ready: c.states.length > 0 && (c.all_products || c.product_families.length > 0) };
  });
  const history = db.prepare(`SELECT h.id,h.lead_id,h.method,h.reason,h.detail,h.state,h.created_at,h.basis,h.previous_owner_id,h.new_owner_id,p.name AS previous_owner,n.name AS new_owner,a.name AS actor
    FROM assignment_history h LEFT JOIN users p ON p.id=h.previous_owner_id LEFT JOIN users n ON n.id=h.new_owner_id LEFT JOIN users a ON a.id=h.actor_id
    ORDER BY h.created_at DESC, h.id DESC LIMIT 60`).all().map((h) => ({ ...h, reason_label: policy.historyLabel(h) }));
  const leadCols = cols('leads');
  const unassigned = db.prepare(`SELECT id,company,name,state,city,product,source,created_at${leadCols.includes('assignment_failure_reason') ? ',assignment_failure_reason' : ''}
    FROM leads WHERE owner_id IS NULL AND status NOT IN ('won','lost') ORDER BY created_at DESC LIMIT 40`).all();
  require('./inside-sales-corrections').ensureSchema();
  const exceptions = db.prepare(`SELECT e.id,e.lead_id,e.reason,e.status,e.created_at,u.name AS owner FROM lead_assignment_exceptions e LEFT JOIN users u ON u.id=e.owner_id
    WHERE e.status='open' ORDER BY e.created_at DESC LIMIT 40`).all();
  void leadsRules;
  const byState = {};
  engineers.forEach((u) => (u.coverage_states.length ? u.coverage_states : [u.state || 'No state']).forEach((st) => { const r = byState[st] || (byState[st] = { state: st, engineers: 0, receiving: 0 }); r.engineers += 1; if (u.can_receive_now) r.receiving += 1; }));
  // 23 Dec 2026 (Inside Sales Batch D): the unanswered-call rules had no editor in the Control Centre.
  const calls = { no_answer_handover_enabled: rules.no_answer_handover_enabled === true, no_answer_handover_after: rules.no_answer_handover_after, no_answer_close_after: rules.no_answer_close_after,
    no_answer_close_mode: rules.no_answer_close_mode || 'propose', no_answer_retry_hours: require('./contact-status').retryHours(), retry_ladder: require('./contact-status').ladderRules() };
  return { calls, rules: { ...rules, assign_by: 'least_busy', state_level_fallback: rules.state_level_fallback === true },
    order: ['Department from the request type (sales only)', 'State coverage', 'City coverage when the city is known (never bypassed)', 'City not provided: state-level fallback when switched on, otherwise All Cities engineers only',
      'Product coverage when the machine is known', 'Not Sure / Others: engineers who accept general enquiries', 'Active account', 'Checked in today (India time) and Active: required, no exceptions', "Dealer's own representative first (same checks)", 'Lowest open-enquiry workload', 'Pending calls (secondary)', 'Least recently assigned (fair rotation)'],
    held_preview: policy.heldPreview(),
    engineers, history, unassigned, exceptions, check_in_by_state: Object.values(byState).sort((a, b) => a.state.localeCompare(b.state)), today };
}

// Read-only "who would get this enquiry now?" using the live eligibility + selection functions (no write).
function assignmentPreview(q = {}) {
  const leads = require('../routes/leads');
  const state = String(q.state || '').trim(); const city = String(q.city || '').trim(); const product = String(q.product || '').trim() || require('./assignment-policy').NOT_SURE;
  if (!state) { const e = new Error('Choose a state.'); e.status = 400; throw e; }
  const policy = require('./assignment-policy');
  const elig = policy.eligibility({ state, city: city || null, product });
  const ids = elig.ids;
  const names = new Map(db.prepare("SELECT id,name FROM users WHERE tier='sales_engineer'").all().map((u) => [u.id, u.name]));
  const pick = ids.length ? leads.pickLeastLoadedStaff(null, ids) : null;
  return { state, city, product, eligible: ids.map((id) => ({ id, name: names.get(id) || `Employee ${id}` })),
    selected: pick ? { id: pick.id, name: pick.name, reason: pick.assign_reason } : null,
    basis: policy.basisLabel(elig.basis), machine: policy.machineKind(product),
    result: !ids.length ? `${elig.why} The enquiry would stay unassigned and raise an alert.`
      : !pick ? 'Eligible Sales Engineers exist but none is available now. The enquiry would stay unassigned until someone is available.'
        : `Would be assigned to ${pick.name}${elig.basis && elig.basis !== 'city' ? ` (${policy.basisLabel(elig.basis)})` : ''}. ${pick.assign_reason}.` };
}

/* ------------------------------------------------------------------ Inside Sales: SLA */

function isSla(user, q = {}) {
  const sla = require('./lead-first-contact-sla');
  sla.ensureSchema();
  const config = sla.getConfig();
  let report = null; try { report = require('./inside-sales-analytics').build(user, q).reports.sla; } catch (e) { report = { error: e.message }; }
  const events = db.prepare(`SELECT e.id,e.lead_id,e.event_type,e.delivery_status,e.failure_detail,e.trigger_at,e.created_at,r.name AS recipient,o.name AS owner
    FROM lead_first_contact_sla_events e LEFT JOIN users r ON r.id=e.recipient_id LEFT JOIN users o ON o.id=e.owner_id ORDER BY e.created_at DESC, e.id DESC LIMIT 60`).all();
  const cycles = db.prepare(`SELECT c.id,c.lead_id,c.status,c.assigned_at,c.deadline_at,c.first_contact_at,c.breached_at,u.name AS owner
    FROM lead_first_contact_sla_cycles c LEFT JOIN users u ON u.id=c.owner_id ORDER BY c.assigned_at DESC, c.id DESC LIMIT 60`).all();
  let defaults = null; try { const s = require('../routes/settings'); defaults = { default_hours: s.getDefaultLeadResponseSlaHours ? s.getDefaultLeadResponseSlaHours() : null }; } catch (_) { defaults = null; }
  // 23 Dec 2026 (DEF-IS-32): the working-hours calendar IS connected (lead-first-contact-sla addWorking); say which applies.
  const wh = config.escalation && config.escalation.working_hours;
  const DAYN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const calendar = wh && wh.enabled ? `Working hours ${wh.start}-${wh.end} (${wh.days.map((x) => DAYN[x]).join(', ')}); holidays (HR calendar + extra dates) are skipped.`
    : 'Elapsed time (24 x 7): working hours are switched off in the first-contact rules.';
  return { config, calendar, defaults, report, reminder_history: events.filter((e) => e.event_type !== 'overdue'),
    escalation_history: events.filter((e) => e.event_type === 'overdue'), cycles };
}

/* ------------------------------------------------------------------ Inside Sales: sources */

// 23 Dec 2026 (Inside Sales Batch D, DEF-IS-26): connected sources take their status from services/integration-health.js
// (six statuses, evidence = real deliveries through the adapter). Enquiry counts are history only.
const BUILT_IN_SOURCES = [
  ['dealer', 'Dealer referrals', /dealer|distributor/i, 'Built in: dealer portal referrals'], ['phone', 'Phone', /^(phone|call|missed call|inbound call)/i, 'Built in: entered by staff'],
  ['walkin', 'Walk-ins', /walk/i, 'Built in: entered by staff'], ['exhibition', 'Exhibitions', /exhibition|trade show/i, 'Built in: entered by staff'],
  ['manual', 'Manual enquiries', /manual|referral|existing customer/i, 'Built in: entered by staff'],
];
const FIELD_MAPPING = { website: 'Website / webhook adapter (name, phone, e-mail, company, city, state, product, external id)', google_ads: 'Google Ads lead-form adapter (user column data)',
  meta_ads: 'Meta lead adapter (Graph API field data)', indiamart: 'IndiaMART pull adapter', justdial: 'JustDial push adapter', whatsapp: 'WhatsApp message adapter', email_inbox: 'Mailbox reader',
  alibaba: 'Alibaba RFQ adapter', linkedin: 'LinkedIn lead-form adapter', telephony: 'Missed-call / call events (not an enquiry form)', chatbot: '—', bharat_mart: 'BharathMart webhook & poller adapter (seller_id, enquiry_id, HMAC, ISO timestamp)' };

function isSources() {
  const health = require('./integration-health').list().filter((i) => i.kind !== 'messaging' || i.key === 'whatsapp');
  let configured = []; try { configured = require('../routes/settings').getEnquirySources() || []; } catch (_) { configured = []; }
  const bySource = db.prepare('SELECT source, COUNT(*) n, MAX(created_at) last_at FROM leads GROUP BY source').all();
  const failures = has('enquiry_capture_failures') ? db.prepare('SELECT id,source,status,failure_reason,attempts,created_at,updated_at FROM enquiry_capture_failures ORDER BY created_at DESC').all() : [];
  const re = { google_ads: /google/i, meta_ads: /meta|facebook|instagram|social/i, website: /website|web form|webhook/i, chatbot: /chatbot|docintel/i, bharat_mart: /bharath?\s*mart/i, indiamart: /indiamart/i,
    justdial: /justdial/i, whatsapp: /whatsapp/i, email_inbox: /^e-?mail$/i, telephony: /^(missed call|inbound call)/i, alibaba: /alibaba/i, linkedin: /linkedin/i };
  const claimed = new Set();
  const counts = (rx) => { const raw = bySource.filter((x) => rx.test(String(x.source || '')) && !claimed.has(x.source)); raw.forEach((x) => claimed.add(x.source));
    return { raw_sources: raw.map((x) => x.source), enquiries: raw.reduce((a, x) => a + x.n, 0), last_received_at: raw.reduce((a, x) => Math.max(a, Number(x.last_at) || 0), 0) || null }; };
  const failOf = (rx) => { const f = failures.filter((x) => rx.test(String(x.source || ''))); return { last_failure_at: f[0] ? f[0].created_at : null, last_failure_reason: f[0] ? require('./integration-health').clean(f[0].failure_reason) : null,
    open_failures: f.filter((x) => ['pending', 'failed', 'retrying'].includes(x.status)).length, retrying: f.filter((x) => x.status === 'retrying').length, recovered: f.filter((x) => x.status === 'resolved').length }; };
  const rows = health.map((h) => {
    const rx = re[h.key] || /^$/; const c = counts(rx); const f = failOf(rx); const list = configured.filter((x) => rx.test(x.name));
    return { key: h.key, label: h.label, status: h.status, status_label: h.status_label, configuration: h.status_label, connection: h.status_label, detail: h.detail,
      can_switch: h.can_switch, switched_off: h.switched_off, last_success_at: h.last_success_at, how_to_verify: h.how_to_verify, ...c, ...f,
      last_failure_at: h.last_failure_at || f.last_failure_at, last_failure_reason: h.last_failure_reason || f.last_failure_reason,
      active_in_list: list.length ? list.some((x) => x.active) : null, field_mapping: FIELD_MAPPING[h.key] || '' };
  }).concat(BUILT_IN_SOURCES.map(([key, label, rx, note]) => ({ key, label, status: 'built_in', status_label: 'Built in', configuration: 'Built in', connection: 'No outside connection needed', detail: note,
    can_switch: false, switched_off: false, last_success_at: null, ...counts(rx), ...failOf(rx), active_in_list: null, field_mapping: 'Form fields on the New Enquiry screen' })));
  return { sources: rows, configured_sources: configured, statuses: require('./integration-health').STATUS_LABELS,
    note: '"Verified working" needs a real delivery through the connection in the last 30 days with the current settings. Enquiry counts are history only: an enquiry typed in with a source name proves nothing about the connection.' };
}

/* ------------------------------------------------------------------ Inside Sales: service & AMC routing */

function isRouting() {
  const s = require('../routes/settings');
  const engine = require('./rbac-discount-engine');
  const m = engine.getPermissionMatrix().inside_sales || {};
  const now = Date.now();
  const scCols = cols('service_complaints');
  const complaints = has('service_complaints') ? {
    open: count("SELECT COUNT(*) n FROM service_complaints WHERE status NOT IN ('resolved','closed')"),
    unassigned: count("SELECT COUNT(*) n FROM service_complaints WHERE status NOT IN ('resolved','closed') AND owner_id IS NULL"),
    overdue: scCols.includes('sla_due_at') ? count("SELECT COUNT(*) n FROM service_complaints WHERE status NOT IN ('resolved','closed') AND sla_due_at IS NOT NULL AND sla_due_at < ?", now) : null,
  } : null;
  let amc = null;
  try { require('../routes/amc').ensureAmcRequests(); amc = { pending: count("SELECT COUNT(*) n FROM amc_requests WHERE status='pending'"), total: count('SELECT COUNT(*) n FROM amc_requests') }; } catch (_) { amc = null; }
  return {
    service_rules: s.getServiceAssignmentRules ? s.getServiceAssignmentRules() : null,
    service_sla_hours: s.getServiceComplaintSlaHours ? s.getServiceComplaintSlaHours() : null,
    complaints, amc,
    intake_policy: require('./intake-workflow').getPolicy(),
    intake_counts: cols('leads').includes('request_type') ? {
      to_confirm: count("SELECT COUNT(*) n FROM leads WHERE request_type = 'review' AND status NOT IN ('won','lost')"),
      amc_from_intake: count("SELECT COUNT(*) n FROM leads WHERE request_type = 'amc'"),
      service_from_intake: has('audit_logs') ? count("SELECT COUNT(*) n FROM audit_logs WHERE action = 'request_routed_service'") : 0,
    } : null,
    inside_sales_rights: { service_tickets: m.service_tickets || [], amc_management: m.amc_management || [], service_assignment: m.service_assignment || [] },
    separation: [
      { category: 'Sales enquiry', handled_by: 'Sales Engineer (assignment rules on this page)', inside_sales: 'Monitors and assigns' },
      { category: 'Service complaint', handled_by: 'Service Coordinator / Service Manager, then a Service Engineer', inside_sales: 'No access (since 12 Dec); hands an unclear enquiry over through Request Type Verification' },
      { category: 'AMC request', handled_by: 'AMC Coordinator', inside_sales: 'No access (since 12 Dec); hands an unclear enquiry over through Request Type Verification' },
    ],
  };
}

/* ------------------------------------------------------------------ Inside Sales: exceptions */

function isExceptions(user) {
  const desk = require('./enquiry-desk').buildDesk(user, { per_page: 10 });
  const QUEUE_INFO = {
    details: ['Older records: missing details', 'Retired 23 Dec 2026: new enquiries are no longer held. Older held records stay here until Inside Sales completes them'],
    location: ['Location Verification', 'Inside Sales verifies the city/state with a reason'],
    duplicates: ['Possible Duplicates', 'Inside Sales reviews; never merged automatically'],
    failed: ['Failed Captures', 'Inside Sales retries or dismisses with a reason'],
    unassigned: ['Unassigned Enquiries', 'Inside Sales assigns to an eligible Sales Engineer with a reason'],
    assignment_exceptions: ['Assignment Exceptions', 'Owner outside coverage after a correction; Inside Sales or a manager resolves'],
    overdue: ['Overdue First Contact', 'The Sales Engineer contacts the customer; managers are alerted'],
    language: ['Language Reassignment', 'Handed to a speaker of the language (branch first, then state)'],
    invalid: ['Invalid Enquiries', 'Flagged with a reason; can be reversed'],
    service: ['Service complaints received', 'Routed to the service team'],
    amc: ['AMC requests received', 'Routed to the AMC Coordinator'],
    routing: ['Request type to confirm', 'Inside Sales or a manager chooses Sales, Service or AMC with a reason'],
  };
  const esc = require('./exception-escalation');
  return { counts: desk.counts, queues: Object.entries(QUEUE_INFO).map(([key, [label, owner]]) => ({ key, label, owner, count: desk.counts[key] == null ? null : desk.counts[key] })),
    escalation: { config: esc.getConfig(), types: esc.TYPES, roles: esc.ROLES, role_labels: esc.ROLE_LABEL, open: esc.list({ status: 'open', limit: 50 }),
      resolved_7d: count("SELECT COUNT(*) n FROM exception_escalations WHERE status = 'resolved' AND resolved_at >= ?", Date.now() - 7 * 86400000) } };
}

/* ------------------------------------------------------------------ Inside Sales: notifications */

const IS_NOTIFICATION_TYPES = ['new_enquiry', 'lead_assignment_waiting', 'lead_not_responded', 'lead_sla_breached_owner', 'lead_sla_breached_manager', 'lead_sla_exhausted',
  'lead_escalation', 'lead_first_contact_sla_reminder', 'lead_first_contact_sla_overdue', 'lead_first_contact_escalated', 'enquiry_capture_failed', 'language_reassignment_pending',
  'language_handover', 'language_no_speaker', 'lead_customer_responded', 'duplicate_review_needed', 'request_type_review', 'exception_reminder', 'exception_escalated', 'is_exception_alert', 'is_escalation_unresolved'];
// 23 Dec 2026 (Inside Sales Batch D, DEF-IS-32): 'lead_first_contact_escalated' was listed twice, and the retired
// missing-details notice ('lead_details_overdue', Batch C) was still offered as a switch.

function isNotifications() {
  const sla = require('./lead-first-contact-sla');
  const daily = require('./inside-sales-daily-summary');
  daily.ensureSchema && daily.ensureSchema();
  let history = []; try { history = daily.history(20); } catch (_) { history = []; }
  return { types: IS_NOTIFICATION_TYPES, sla: sla.getConfig(), daily_summary: { ...daily.getConfig(), recipients: daily.recipientOptions() }, daily_history: history,
    gaps: ['Location-verification and assignment-exception alerts are sent to managers by the correction workflow and have no separate on/off switch.'] };
}

/* ------------------------------------------------------------------ Inside Sales: activity & audit */

const IS_AUDIT_ACTIONS = ['sales_engineer_coverage_changed', 'lead_first_contact_sla_config_changed', 'inside_sales_daily_summary_config_changed',
  'lead_customer_details_corrected', 'lead_location_verified', 'lead_location_follow_up_requested', 'lead_marked_invalid', 'lead_invalid_flag_reversed',
  'lead_duplicate_reviewed', 'lead_assignment_exception_resolved', 'location_master_import_staged', 'location_master_row_approved', 'location_master_row_rejected',
  'lead_assigned_bulk', 'imap_settings_updated', 'enquiry_capture_failed', 'lead_details_completed',
  'lead_duplicate_held', 'lead_duplicate_resolved', 'request_routed_service', 'request_routed_amc', 'request_type_classified', 'exception_escalated', 'exception_escalated_manual',
  'inside_sales_intake_policy_changed', 'inside_sales_escalation_config_changed', 'external_lead_replay_ignored', 'integration_switch_changed'];
// Business dropdown lists used by Inside Sales (services/dropdown-lists.js): every change and every audited restore.
const IS_DROPDOWN_LISTS = ['enquiry_sources', 'product_categories', 'lost_reasons', 'call_outcomes', 'languages', 'invalid_reasons', 'correction_sources'];
// Downloads are audited per module (requireExportAccess); only enquiry downloads belong to Inside Sales (10 Dec 2026:
// all report_downloaded rows were listed, so Accounts' Tally checks showed up here).
const IS_EXPORT_MODULES = ['enquiries_leads'];
const IS_SETTING_KEYS = ['assignment_rules', 'enquiry_sources', 'sla_hours', 'default_lead_response_sla_hours', 'lead_details_completion_hours', 'lead_details_working_hours',
  'notification_settings', 'integration_credentials', 'service_assignment_rules', 'inside_sales_intake_policy', 'inside_sales_exception_escalation'];
const CATEGORY = (r) => {
  if (r.action === 'sales_engineer_coverage_changed') return 'Coverage change';
  if (r.action === 'settings_changed' && r.entity_id === 'assignment_rules') return 'Assignment rule change';
  if (r.action === 'lead_first_contact_sla_config_changed' || (r.action === 'settings_changed' && /sla/.test(r.entity_id))) return 'SLA configuration change';
  if (r.action === 'lead_customer_details_corrected') return 'Customer-detail correction';
  if (/location/.test(r.action)) return 'Location correction';
  if (/invalid/.test(r.action)) return 'Invalid enquiry action';
  if (r.action === 'manual_reassignment') return 'Manual reassignment';
  if (r.action === 'integration_switch_changed' || r.action === 'imap_settings_updated' || (r.action === 'settings_changed' && /integration|enquiry_sources/.test(r.entity_id))) return 'Integration / source change';
  if (r.action === 'report_downloaded') return 'Export';
  if (r.action === 'dropdown_list_changed') return 'Dropdown list change';
  if (r.action === 'dropdown_list_restored') return 'Dropdown list restored';
  if (r.action === 'inside_sales_daily_summary_config_changed' || (r.action === 'settings_changed' && r.entity_id === 'notification_settings')) return 'Notification change';
  // 10 Dec 2026: sign-ins / sign-outs of Inside Sales employees were listed as "Employee access change".
  if (r.entity_type === 'user' && /^(login|logout|login_failed|sign_?in|sign_?out|session_|mfa_|password_reset|impersonat)/.test(String(r.action))) return 'Sign-in and session';
  if (r.entity_type === 'user') return 'Employee access change';
  return 'Other';
};

function isActivity(q = {}) {
  const limit = Math.min(300, Math.max(1, Number(q.limit) || 150));
  const isIds = db.prepare("SELECT id FROM users WHERE tier='inside_sales'").all().map((u) => String(u.id));
  const where = [`a.action IN (${IS_AUDIT_ACTIONS.map(() => '?').join(',')})`, `(a.action='settings_changed' AND a.entity_id IN (${IS_SETTING_KEYS.map(() => '?').join(',')}))`];
  const args = [...IS_AUDIT_ACTIONS, ...IS_SETTING_KEYS];
  where.push(`(a.action='report_downloaded' AND a.entity_id IN (${IS_EXPORT_MODULES.map(() => '?').join(',')}))`); args.push(...IS_EXPORT_MODULES);
  where.push(`(a.action IN ('dropdown_list_changed','dropdown_list_restored') AND a.entity_id IN (${IS_DROPDOWN_LISTS.map(() => '?').join(',')}))`); args.push(...IS_DROPDOWN_LISTS);
  if (isIds.length) { where.push(`(a.entity_type='user' AND a.entity_id IN (${isIds.map(() => '?').join(',')}))`); args.push(...isIds); }
  const audit = db.prepare(`SELECT a.id,a.action,a.entity_type,a.entity_id,a.details,a.created_at,u.name AS actor_name FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id
    WHERE ${where.join(' OR ')} ORDER BY a.created_at DESC, a.id DESC LIMIT ?`).all(...args, limit);
  // Manual reassignments live in assignment_history (their reason is required by the API).
  const manual = db.prepare(`SELECT h.id,h.lead_id,h.detail,h.created_at,p.name AS previous_owner,n.name AS new_owner,a.name AS actor_name FROM assignment_history h
    LEFT JOIN users p ON p.id=h.previous_owner_id LEFT JOIN users n ON n.id=h.new_owner_id LEFT JOIN users a ON a.id=h.actor_id
    WHERE h.method='manual' ORDER BY h.created_at DESC, h.id ASC LIMIT ?`).all(limit).map((h) => ({
    id: `assign-${h.id}`, action: 'manual_reassignment', entity_type: 'lead', entity_id: h.lead_id, created_at: h.created_at, actor_name: h.actor_name,
    details: { previous_value: h.previous_owner || 'Unassigned', new_value: h.new_owner, reason: h.detail, change_source: 'Assignment history' } }));
  const rows = audit.map((r) => ({ ...r, details: parse(r.details) })).concat(manual)
    .map((r) => ({ ...r, category: CATEGORY(r) }))
    .filter((r) => !q.category || r.category === q.category)
    .sort((a, b) => b.created_at - a.created_at).slice(0, limit);
  return { items: rows, categories: ['Coverage change', 'Assignment rule change', 'Employee access change', 'Sign-in and session', 'SLA configuration change', 'Customer-detail correction',
    'Location correction', 'Invalid enquiry action', 'Manual reassignment', 'Integration / source change', 'Export', 'Notification change'] };
}

/* ------------------------------------------------------------------ Sales Engineer administration (panel 2.6) */

const SE_PANEL = '2-6';
function seTeam(now = Date.now()) {
  const today = istDay(now);
  const att = new Map(db.prepare('SELECT user_id, status, check_in_at FROM attendance WHERE work_date = ?').all(today).map((r) => [r.user_id, r]));
  const cov = isCoverage();
  const statusExpr = cols('users').includes('account_status') ? "COALESCE(account_status,'active')" : "'active'";
  const acct = new Map(db.prepare(`SELECT id, email, ${statusExpr} AS account_status, last_login_at FROM users WHERE tier='sales_engineer'`).all().map((u) => [u.id, u]));
  const engineers = cov.engineers.map((u) => {
    const a = att.get(u.id); const ac = acct.get(u.id) || {};
    const avail = String(u.availability_status || 'Active');
    const working = !!a && a.status === 'checked_in' && /^active$/i.test(avail);
    const reason = !u.is_active ? 'Account inactive' : !a ? 'Not checked in today' : a.status === 'checked_out' ? 'Checked out' : a.status === 'on_break' || /break|lunch|tea/i.test(avail) ? 'On a break' : /meeting/i.test(avail) ? 'In Meeting' : !/^active$/i.test(avail) ? avail : !u.configured ? 'Coverage not set' : null;
    return { ...u, email: ac.email || null, account_status: ac.account_status || 'active', last_login_at: ac.last_login_at || null, attendance: a ? a.status : 'not_checked_in', can_call: working && !!u.is_active, receives_new_enquiries: working && !!u.is_active && u.configured, not_eligible_reason: reason };
  });
  return { engineers, today, note: 'Receives new enquiries = active account, checked in today, status Active and coverage set (the same rule the server uses for assignment).' };
}
function seCalling() {
  let calling = null; try { calling = require('./calling-policy'); } catch (_) { calling = null; }
  let esc = null; try { esc = require('./exception-escalation').getConfig().rules.number_to_verify; } catch (_) { esc = null; }
  let rules = null; try { rules = require('../routes/settings').getAssignmentRules(); } catch (_) { rules = null; }
  return {
    calling_roles: calling && calling.CALLING_ROLE_LABEL ? calling.CALLING_ROLE_LABEL : null,
    rules: [
      { rule: 'Calls need a check-in today and the status Active', where: 'Call log, older call outcome screen, click-to-call (server, 423)' },
      { rule: 'Not checked in, checked out or on a break: no calls', where: 'Server, same endpoints' },
      { rule: 'In Meeting: no new calls; a call finished before the meeting can be logged with its real time (after check-in, before the meeting)', where: 'Server call log + click-to-call' },
      { rule: 'Automatic assignment only to engineers checked in, Active and covering the state, city and product', where: 'Assignment engine (routes/leads.js)' },
      { rule: 'Wrong number: enquiry stays open; outgoing calls to that number are refused until Inside Sales confirms or corrects it', where: 'Server call log + click-to-call; Enquiry Desk "Number to verify"' },
      { rule: 'E-mail-only enquiry: no outgoing call can be logged until a phone number is added', where: 'Server call log' },
      { rule: 'Reading customers, history and sales is never blocked by attendance', where: 'Lead visibility rules' },
    ],
    no_answer: rules ? { handover_after: rules.no_connect_max_attempts != null ? rules.no_connect_max_attempts : null, detail: rules } : null,
    number_to_verify_escalation: esc,
    editors: [{ label: 'Assignment and no-answer rules', section: 'assignment', panel: INSIDE_SALES_PANEL }, { label: 'First contact SLA', section: 'sla', panel: INSIDE_SALES_PANEL }, { label: 'Exception escalation (incl. wrong number)', section: 'exceptions', panel: INSIDE_SALES_PANEL }],
  };
}
function seSources() {
  const list = require('../routes/settings').getEnquirySources();
  const used = new Map(db.prepare('SELECT source, COUNT(*) n FROM leads GROUP BY source').all().map((r) => [String(r.source || ''), r.n]));
  return { sources: list.map((s) => ({ ...s, enquiries: used.get(s.name) || 0 })),
    keyers_note: 'Inside Sales and Super Admin may still key an automatic-only source by hand while that integration is not connected (current behaviour, pending management decision). Integrations are never blocked by these settings.' };
}
// Says what the two discount sources hold in THIS database (they can differ per installation) and which one applies.
function commercialNote(rule, sePolicy) {
  const pol = sePolicy && sePolicy.max_discount_pct != null ? Number(sePolicy.max_discount_pct) : null;
  const head = 'Discount authority is a management decision. Nothing here changes it.';
  if (!rule.enabled) return `${head} The salesman rule is off, so the role policy table applies${pol != null ? ` (Sales Engineer ${pol}%)` : ''}.`;
  if (pol != null && pol !== Number(rule.self_max_pct)) return `${head} The salesman rule (${rule.self_max_pct}%) and the Sales Engineer role policy (${pol}%) disagree; while the rule is on, ${rule.self_max_pct}% is what the server applies.`;
  return `${head} While the salesman rule is on, ${rule.self_max_pct}% is what the server applies to a Sales Engineer.`;
}
function seCommercial() {
  const sdr = require('./salesman-discount-rule');
  const rule = sdr.get();
  let policies = [];
  try { policies = db.prepare("SELECT id, policy_name, role_tier, user_id, max_discount_pct, next_approver_tier, next_approver_max_pct, final_approver_tier, status FROM discount_approval_policies WHERE status='active' AND role_tier IN ('sales_engineer','branch_head','state_head','sales_manager','sales_head','super_admin') ORDER BY role_tier, user_id").all(); } catch (_) { policies = []; }
  const personal = policies.filter((p) => p.user_id != null);
  const pending = count("SELECT COUNT(*) n FROM quotations WHERE approval_status='pending'");
  return {
    effective: { sales_engineer_self_pct: rule.enabled ? rule.self_max_pct : (policies.find((p) => p.role_tier === 'sales_engineer' && p.user_id == null) || {}).max_discount_pct,
      source: rule.enabled ? 'Salesman discount rule (Setup > Price list & discounts) - it takes precedence over the role policy table for Sales Engineers' : 'Role discount policy table (salesman rule switched off)',
      above_self: rule.enabled ? (rule.branch_head_max_pct > 0 ? `Branch Head up to ${rule.branch_head_max_pct}%, then State Head up to ${rule.state_head_max_pct}%, then Super Admin` : `State Head of the customer's state up to ${rule.state_head_max_pct}%, then Super Admin; Super Admin when no State Head`) : 'Role policy ladder' },
    rule, role_policies: policies.filter((p) => p.user_id == null), personal_overrides: personal, pending_approvals: pending,
    note: commercialNote(rule, policies.find((p) => p.role_tier === 'sales_engineer' && p.user_id == null)),
  };
}
function seExceptions() {
  const n = (sql, ...a) => count(sql, ...a);
  return {
    items: [
      { key: 'number', label: 'Wrong numbers to verify', count: n("SELECT COUNT(*) n FROM leads WHERE disposition='wrong_number' AND status NOT IN ('won','lost')"), open: { panel: INSIDE_SALES_PANEL, queue: 'number' } },
      { key: 'unassigned', label: 'Enquiries waiting for a Sales Engineer', count: n("SELECT COUNT(*) n FROM leads WHERE owner_id IS NULL AND status NOT IN ('won','lost')"), open: { panel: INSIDE_SALES_PANEL, queue: 'unassigned' } },
      { key: 'overdue', label: 'First contact overdue', count: (() => { const r = require('./lead-first-contact-sla').overdueRule(Date.now()); return db.prepare("SELECT * FROM leads WHERE status NOT IN ('won','lost') AND owner_id IS NOT NULL").all().filter(r).length; })(), open: { panel: INSIDE_SALES_PANEL, queue: 'overdue' } },
      { key: 'language', label: 'Language handovers waiting', count: has('lead_language_handoffs') ? n("SELECT COUNT(*) n FROM lead_language_handoffs WHERE status='pending'") : 0, open: { panel: INSIDE_SALES_PANEL, queue: 'language' } },
      { key: 'no_next', label: 'Open enquiries with no next action (no call-back, no open task)', count: n("SELECT COUNT(*) n FROM leads l WHERE l.status IN ('contacted','assigned') AND l.owner_id IS NOT NULL AND l.callback_at IS NULL AND l.disposition IS NOT NULL AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.lead_id=l.id AND t.status NOT IN ('done','completed','cancelled'))"), open: null },
      { key: 'quotes', label: 'Quotations waiting for discount approval', count: n("SELECT COUNT(*) n FROM quotations WHERE approval_status='pending'"), open: { view: 'admintower>queue' } },
      { key: 'payments', label: 'Payment reports waiting for Accounts', count: has('payment_reports') ? n("SELECT COUNT(*) n FROM payment_reports WHERE status='pending'") : 0, open: null },
      { key: 'sent_to_desk', label: 'Enquiries sent to the Enquiry Desk by engineers (last 30 days)', count: n("SELECT COUNT(*) n FROM audit_logs WHERE action='enquiry_sent_to_desk' AND created_at > ?", Date.now() - 30 * DAY), open: null },
    ],
  };
}
const SE_AUDIT_ACTIONS = ['enquiry_sent_to_desk', 'lead_number_verified', 'enquiry_source_rules_changed', 'sales_engineer_coverage_changed', 'status_meeting', 'status_active', 'break_started', 'lead_customer_details_corrected', 'salesman_discount_rule_changed', 'quotation_discount_approved', 'quotation_discount_rejected'];
function seActivity(q = {}) {
  const limit = Math.min(300, Math.max(1, Number(q.limit) || 150));
  const seIds = db.prepare("SELECT id FROM users WHERE tier='sales_engineer'").all().map((u) => u.id);
  const rows = db.prepare(`SELECT a.id,a.action,a.entity_type,a.entity_id,a.details,a.created_at,u.name AS actor_name FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id
    WHERE a.action IN (${SE_AUDIT_ACTIONS.map(() => '?').join(',')}) ${seIds.length ? `OR (a.entity_type='user' AND a.entity_id IN (${seIds.map(() => '?').join(',')}))` : ''}
    ORDER BY a.created_at DESC, a.id DESC LIMIT ?`).all(...SE_AUDIT_ACTIONS, ...seIds.map(String), limit);
  return { items: rows.map((r) => ({ ...r, details: parse(r.details) })) };
}

module.exports = {
  SE_PANEL, seTeam, seCalling, seSources, seCommercial, seExceptions, seActivity,
  INSIDE_SALES_PANEL, COMMON_SECTIONS, PANEL_WORKSPACES, IS_NOTIFICATION_TYPES,
  registry, overview, approvalMatrix, integrationStatus,
  isDashboard, isAccess, isWorkflow, isCoverage, isAssignment, assignmentPreview, isSla, isSources, isRouting, isExceptions, isNotifications, isActivity,
};
