'use strict';

/**
 * Accounts / Finance panel (spec 2.14, 4 Dec 2026). One financial layer over the records that already exist:
 *  - customer invoices      invoices (services/accounts-books.js; one issued invoice per order = duplicate guard)
 *  - verified money         order_payments (the ledger; written only by the two-person check or the old Accounts screen)
 *  - unverified receipts    payment_reports (services/collections.js) - never counted until a DIFFERENT person verifies
 *  - supplier side          supplier_bills / supplier_payments, purchase_orders(+lines), goods_receipts(+lines)
 *  - expenses               field_expenses (approval stays with routes/expenses.js; Accounts verifies and pays)
 * New tables (fin_*): receipts + lines (one receipt across several invoices), collection notes, supplier payment
 * requests (prepare -> approve -> execute), debit notes, vendor refunds, bank accounts / statement lines /
 * reconciliation history, the approval matrix and its decision log, documents.
 *
 * Decisions (project management, 4 Dec 2026; reversible by setting):
 *  - Finance rights are separate from the role matrix: 13 rights, defaults per tier, the Super Admin edits them per
 *    user (Finance > Settings). Accounts gets no bank details, approvals, execution or adjustments by default.
 *  - Approvals: with no matrix rule only the Super Admin approves (company approval policy, services/approval-policy.js).
 *    A rule the Super Admin adds lets a user / role approve a transaction type up to an amount within a state scope;
 *    above it the item is escalated to the rule's next approver (or the Super Admin). Nobody approves what they raised.
 *  - Supplier payments go through a payment request when "payment_needs_request" is on (default); the old
 *    Payables "Record payment" then answers 409 PAYMENT_REQUEST_REQUIRED for everyone except the Super Admin.
 *  - Bank matches are only suggested; a line is reconciled by a person, after the match is verified (equal amounts).
 *  - GST pages are records and summaries. The CRM files no return and never says a return was filed.
 */

const db = require('../db');
const books = require('./accounts-books');

const DAY = 86400000;
const fail = (status, message, code, extra) => { const e = new Error(message); e.status = status; if (code) e.code = code; e.extra = { ...(code ? { code } : {}), ...(extra || {}) }; throw e; };
const num = (v) => { const n = Number(String(v == null ? '' : v).replace(/[^0-9.\-]/g, '')); return Number.isFinite(n) ? n : 0; };
const r2 = (v) => Math.round(num(v) * 100) / 100;
const txt = (v, max = 500) => String(v == null ? '' : v).trim().slice(0, max);
const low = (v) => String(v == null ? '' : v).trim().toLowerCase();
const istDay = (ms) => new Date(Number(ms) + 5.5 * 3600000).toISOString().slice(0, 10);
const dateMs = (v) => { if (v === null || v === undefined || v === '') return null; if (/^\d{4}-\d{2}-\d{2}$/.test(String(v))) return new Date(`${v}T12:00:00+05:30`).getTime(); const ms = /^\d+$/.test(String(v)) ? Number(v) : new Date(String(v)).getTime(); return Number.isFinite(ms) ? ms : NaN; };
const fyOf = (ms) => { const d = new Date(Number(ms) + 5.5 * 3600000); const y = d.getUTCFullYear(); const s = d.getUTCMonth() >= 3 ? y : y - 1; return `${s}-${String((s + 1) % 100).padStart(2, '0')}`; };
const fyRange = (fy) => { const s = parseInt(String(fy).slice(0, 4), 10); return [new Date(`${s}-04-01T00:00:00+05:30`).getTime(), new Date(`${s + 1}-04-01T00:00:00+05:30`).getTime()]; };
const REF = /^[A-Za-z0-9][A-Za-z0-9\-\/ ]{2,39}$/;
const METHODS = ['NEFT', 'RTGS', 'IMPS', 'UPI', 'Cheque', 'Cash', 'Demand Draft', 'Other'];

const RIGHTS = {
  view_invoices: 'View invoices', create_invoices: 'Create invoices', record_receipts: 'Record receipts', verify_payments: 'Verify payments',
  view_bank: 'View bank information', prepare_supplier_payments: 'Prepare supplier payments', approve_supplier_payments: 'Approve supplier payments',
  execute_payments: 'Execute payments', approve_refunds: 'Approve refunds', manage_expenses: 'Manage expenses', view_reports: 'View financial reports',
  export_data: 'Export financial data', post_adjustments: 'Post accounting adjustments',
};
const ALL = Object.keys(RIGHTS);
const TIER_DEFAULTS = {
  super_admin: ALL,
  accounts: ['view_invoices', 'create_invoices', 'record_receipts', 'verify_payments', 'prepare_supplier_payments', 'manage_expenses', 'view_reports', 'export_data'],
};
const TXN_TYPES = { credit_note: 'Customer credit note', debit_note: 'Debit note', customer_refund: 'Customer refund', vendor_refund: 'Vendor refund', supplier_bill: 'Supplier invoice', supplier_payment: 'Supplier payment', expense: 'Expense claim', adjustment: 'Accounting adjustment' };
const TXN_RIGHT = { credit_note: 'post_adjustments', debit_note: 'post_adjustments', adjustment: 'post_adjustments', customer_refund: 'approve_refunds', vendor_refund: 'approve_refunds', supplier_bill: 'approve_supplier_payments', supplier_payment: 'approve_supplier_payments', expense: 'manage_expenses' };
// Each legacy Finance right is represented by a real feature action in Panel-wise Controls.
// New central feature settings remain subject to accounts_payments. Imported explicit employee
// grants retain the former Finance Settings behavior until an administrator replaces them.
const RIGHT_FEATURE = {
  view_invoices: { key: 'finance.invoices', action: 'V', moduleAction: 'V' },
  create_invoices: { key: 'finance.invoices', action: 'C', moduleAction: 'C' },
  record_receipts: { key: 'finance.receivables', action: 'C', moduleAction: 'C' },
  verify_payments: { key: 'finance.receivables', action: 'A', moduleAction: 'A' },
  prepare_supplier_payments: { key: 'finance.supplier_payables', action: 'C', moduleAction: 'C' },
  approve_supplier_payments: { key: 'finance.supplier_payables', action: 'A', moduleAction: 'A' },
  execute_payments: { key: 'finance.payments', action: 'X', moduleAction: 'X' },
  view_bank: { key: 'finance.bank_access', action: 'V', moduleAction: 'V' },
  approve_refunds: { key: 'finance.adjustments', action: 'A', moduleAction: 'A' },
  post_adjustments: { key: 'finance.adjustments', action: 'C', moduleAction: 'C' },
  manage_expenses: { key: 'finance.expenses', action: 'E', moduleAction: 'E' },
  view_reports: { key: 'finance.reports', action: 'V', moduleAction: 'V' },
  export_data: { key: 'finance.reports', action: 'X', moduleAction: 'X' },
};
const SETTINGS_KEY = 'finance_settings';
const PERMISSION_MIGRATION_KEY = 'finance_control_centre_migration_v1';
const DEFAULTS = { rights: {}, scopes: {}, credit_days: 30, payment_needs_request: true, mfa_for_privileged: false, due_soon_days: 3, match_tolerance_pct: 1, escalate_after_hours: 48 };

const audit = (u, action, type, id, details) => { try { require('../routes/audit-log').audit(u ? u.id : null, action, type, String(id), { ...(details || {}), ...(u && u.tier === 'super_admin' ? { by_super_admin: true } : {}) }); } catch (_) { /* never blocks */ } };
const names = () => new Map(db.prepare('SELECT id, name FROM users').all().map((x) => [x.id, x.name]));

/* ------------------------------------------------------------------ schema */
let ready = false;
function addCols(table, defs) {
  let cols; try { cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name); } catch (_) { return; }
  if (!cols.length) return;
  for (const [c, d] of defs) if (!cols.includes(c)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${c} ${d}`);
}
function ensure() {
  if (ready) return;
  books.ensureSchema();
  try { require('./collections').ensureSchema(); } catch (_) { /* payment_reports */ }
  db.exec(`
    CREATE TABLE IF NOT EXISTS fin_receipts (id INTEGER PRIMARY KEY AUTOINCREMENT, receipt_no TEXT UNIQUE, kind TEXT NOT NULL, customer TEXT, amount REAL NOT NULL,
      payment_date INTEGER NOT NULL, payment_method TEXT NOT NULL, reference TEXT, notes TEXT, status TEXT NOT NULL DEFAULT 'pending', idempotency_key TEXT,
      recorded_by INTEGER NOT NULL, recorded_at INTEGER NOT NULL, verified_by INTEGER, verified_at INTEGER, verify_note TEXT);
    CREATE TABLE IF NOT EXISTS fin_receipt_lines (id INTEGER PRIMARY KEY AUTOINCREMENT, receipt_id INTEGER NOT NULL, order_id TEXT NOT NULL, invoice_id INTEGER, amount REAL NOT NULL, report_id INTEGER);
    CREATE TABLE IF NOT EXISTS fin_collection_notes (id INTEGER PRIMARY KEY AUTOINCREMENT, invoice_id INTEGER NOT NULL, note TEXT NOT NULL, next_date INTEGER, status TEXT, created_by INTEGER NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS fin_payment_requests (id INTEGER PRIMARY KEY AUTOINCREMENT, request_no TEXT UNIQUE, bill_id INTEGER NOT NULL, amount REAL NOT NULL, planned_date INTEGER, note TEXT,
      status TEXT NOT NULL DEFAULT 'prepared', prepared_by INTEGER NOT NULL, prepared_at INTEGER NOT NULL, approved_by INTEGER, approved_at INTEGER, escalated_to INTEGER, escalated_at INTEGER,
      decision_note TEXT, executed_by INTEGER, executed_at INTEGER, reference TEXT, payment_id INTEGER);
    CREATE TABLE IF NOT EXISTS fin_debit_notes (id INTEGER PRIMARY KEY AUTOINCREMENT, dn_no TEXT UNIQUE, against TEXT NOT NULL, ref_id INTEGER NOT NULL, party TEXT, taxable REAL NOT NULL,
      cgst REAL NOT NULL DEFAULT 0, sgst REAL NOT NULL DEFAULT 0, igst REAL NOT NULL DEFAULT 0, total REAL NOT NULL, reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
      requested_by INTEGER NOT NULL, requested_at INTEGER NOT NULL, decided_by INTEGER, decided_at INTEGER, decision_note TEXT, escalated_to INTEGER, escalated_at INTEGER);
    CREATE TABLE IF NOT EXISTS fin_vendor_refunds (id INTEGER PRIMARY KEY AUTOINCREMENT, vendor_id TEXT NOT NULL, bill_id INTEGER, original_reference TEXT, amount REAL NOT NULL, reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending', requested_by INTEGER NOT NULL, requested_at INTEGER NOT NULL, decided_by INTEGER, decided_at INTEGER, decision_note TEXT,
      escalated_to INTEGER, escalated_at INTEGER, received_reference TEXT, received_on INTEGER, received_by INTEGER);
    CREATE TABLE IF NOT EXISTS fin_bank_accounts (id INTEGER PRIMARY KEY AUTOINCREMENT, label TEXT NOT NULL, bank_name TEXT NOT NULL, account_no TEXT NOT NULL, ifsc TEXT, branch TEXT,
      status TEXT NOT NULL DEFAULT 'active', created_by INTEGER NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS fin_bank_txns (id INTEGER PRIMARY KEY AUTOINCREMENT, account_id INTEGER NOT NULL, txn_date INTEGER NOT NULL, amount REAL NOT NULL, direction TEXT NOT NULL,
      reference TEXT, narration TEXT, batch TEXT, status TEXT NOT NULL DEFAULT 'unmatched', duplicate_of INTEGER, match_kind TEXT, match_id TEXT, match_amount REAL,
      matched_by INTEGER, matched_at INTEGER, remarks TEXT, reconciled_by INTEGER, reconciled_at INTEGER, created_by INTEGER NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS fin_recon_history (id INTEGER PRIMARY KEY AUTOINCREMENT, txn_id INTEGER NOT NULL, action TEXT NOT NULL, from_status TEXT, to_status TEXT, note TEXT, by_user INTEGER, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS fin_approval_rules (id INTEGER PRIMARY KEY AUTOINCREMENT, subject_type TEXT NOT NULL, subject TEXT NOT NULL, txn_type TEXT NOT NULL, state_scope TEXT, branch_scope TEXT,
      max_amount REAL NOT NULL DEFAULT 0, next_approver_id INTEGER, final_authority INTEGER NOT NULL DEFAULT 0, effective_from INTEGER, status TEXT NOT NULL DEFAULT 'active',
      created_by INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER);
    CREATE TABLE IF NOT EXISTS fin_approvals (id INTEGER PRIMARY KEY AUTOINCREMENT, txn_type TEXT NOT NULL, txn_ref TEXT NOT NULL, amount REAL, approver_id INTEGER NOT NULL, decision TEXT NOT NULL,
      comment TEXT, reason TEXT, rule_id INTEGER, escalated_to INTEGER, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS fin_documents (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, entity_id TEXT NOT NULL, original_name TEXT, path TEXT NOT NULL, mime TEXT, size INTEGER,
      uploaded_by INTEGER NOT NULL, uploaded_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_fin_lines_receipt ON fin_receipt_lines(receipt_id);
    CREATE INDEX IF NOT EXISTS idx_fin_bank_status ON fin_bank_txns(status);
  `);
  addCols('invoices', [['due_date', 'INTEGER'], ['collection_status', 'TEXT']]);
  addCols('supplier_bills', [['grn_id', 'TEXT'], ['cgst', 'REAL'], ['sgst', 'REAL'], ['igst', 'REAL'], ['verify_status', "TEXT DEFAULT 'pending'"], ['match_json', 'TEXT'], ['verified_by', 'INTEGER'], ['verified_at', 'INTEGER'],
    ['verify_note', 'TEXT'], ['approved_by', 'INTEGER'], ['approved_at', 'INTEGER'], ['clarification_note', 'TEXT'], ['escalated_to', 'INTEGER'], ['escalated_at', 'INTEGER']]);
  addCols('credit_notes', [['escalated_to', 'INTEGER'], ['escalated_at', 'INTEGER']]);
  addCols('refunds', [['escalated_to', 'INTEGER'], ['escalated_at', 'INTEGER']]);
  addCols('field_expenses', [['advance_id', 'INTEGER'], ['payment_amount', 'REAL'], ['fin_verified_by', 'INTEGER'], ['fin_verified_at', 'INTEGER'], ['fin_note', 'TEXT'], ['payment_status', 'TEXT'], ['paid_by', 'INTEGER'], ['paid_at', 'INTEGER'], ['payment_ref', 'TEXT'], ['escalated_to', 'INTEGER'], ['escalated_at', 'INTEGER']]);
  addCols('fin_bank_accounts', [['scope_state', 'TEXT'], ['scope_branch', 'TEXT']]);
  ready = true;
  try { require('../services/rbac-discount-engine').initRbacAndDiscountTables(); } catch (_) { /* API still falls back to legacy rights */ }
  migrateLegacyFinancePermissions();
}

/* ------------------------------------------------------------------ settings, rights, scope */
function settings() {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(SETTINGS_KEY);
  let s = {}; try { s = row ? JSON.parse(row.value) : {}; } catch (_) { s = {}; }
  return { ...DEFAULTS, ...s, rights: s.rights || {}, scopes: s.scopes || {} };
}
function financeFeatureContext(u) { return u ? { ...u, _panel_id: '2-14' } : null; }
function migrateLegacyFinancePermissions() {
  if (!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='rbac_feature_permissions'").get()) return;
  const marker = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(PERMISSION_MIGRATION_KEY);
  if (marker) return;
  const legacy = settings();
  const insert = db.prepare(`INSERT INTO rbac_feature_permissions
    (target_type, target_id, panel_id, feature_id, actions_json, reason, updated_by, updated_at)
    SELECT 'employee', ?, '2-14', ?, ?, 'Backward-compatible import from existing finance_settings', NULL, ?
    WHERE NOT EXISTS (SELECT 1 FROM rbac_feature_permissions WHERE target_type='employee' AND target_id=? AND panel_id='2-14' AND feature_id=?)`);
  const now = Date.now(); let imported = 0;
  const tx = db.transaction(() => {
    for (const [uid, list] of Object.entries(legacy.rights)) {
      if (!Array.isArray(list) || !db.prepare('SELECT id FROM users WHERE id = ?').get(Number(uid))) continue;
      const allowed = new Set(list.filter((right) => RIGHTS[right]));
      const actionsByFeature = new Map();
      for (const [right, map] of Object.entries(RIGHT_FEATURE)) {
        const actionList = actionsByFeature.get(map.key) || [];
        if (allowed.has(right)) actionList.push(map.action);
        actionsByFeature.set(map.key, actionList);
      }
      for (const [key, actions] of actionsByFeature) {
        const feature = require('../services/admin-control-centre').PANEL_CATALOG.find((p) => p.id === '2-14')?.features.find((f) => f.api_feature_key === key);
        if (!feature) continue;
        const result = insert.run(String(uid), feature.id, JSON.stringify([...new Set(actions)]), now, String(uid), feature.id);
        if (result.changes) {
          imported += 1;
          audit(null, 'finance_permission_migrated', 'rbac_feature_permissions', `employee:${uid}:2-14:${feature.id}`, {
            previous_value: null,
            new_value: [...new Set(actions)],
            source: 'finance_settings',
            reason: 'Backward-compatible import from existing finance_settings',
          });
        }
      }
    }
    db.prepare(`INSERT INTO app_settings (key,value,updated_by,updated_at) VALUES (?,?,NULL,?)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_by=NULL,updated_at=excluded.updated_at`)
      .run(PERMISSION_MIGRATION_KEY, JSON.stringify({ version: 1, imported_rows: imported }), now);
  });
  tx();
  audit(null, 'finance_permissions_migrated', 'app_settings', PERMISSION_MIGRATION_KEY, { version: 1, imported_rows: imported });
}
function legacyRightsFor(u) {
  const s = settings();
  if (Array.isArray(s.rights[String(u.id)])) return s.rights[String(u.id)].filter((r) => RIGHTS[r]);
  return (TIER_DEFAULTS[u.tier] || []).slice();
}
function hasFinanceFeatureOverride(u) {
  if (!u) return false;
  try {
    const panel = require('../services/admin-control-centre').PANEL_CATALOG.find((p) => p.id === '2-14');
    const ids = panel.features.filter((f) => f.api_feature_key).map((f) => f.id);
    return ids.some((id) => db.prepare("SELECT 1 FROM rbac_feature_permissions WHERE target_type='employee' AND target_id=? AND panel_id='2-14' AND feature_id=?").get(String(u.id), id));
  } catch (_) { return false; }
}
function rightsFor(u) {
  if (!u) return [];
  ensure();
  if (u.tier === 'super_admin') return ALL.slice();
  const rbac = require('../services/rbac-discount-engine'); const context = financeFeatureContext(u);
  const legacy = new Set(legacyRightsFor(u)); const effective = [];
  for (const right of ALL) {
    const map = RIGHT_FEATURE[right];
    const feature = require('../services/admin-control-centre').PANEL_CATALOG.find((p) => p.id === '2-14')?.features.find((f) => f.api_feature_key === map.key);
    const legacyCompatibilityGrant = feature && !!db.prepare(`SELECT 1 FROM rbac_feature_permissions WHERE target_type='employee' AND target_id=? AND panel_id='2-14' AND feature_id=?
      AND (reason LIKE 'Backward-compatible import from existing finance_settings%' OR reason LIKE 'Finance Settings compatibility update:%')`).get(String(u.id), feature.id);
    if (!rbac.checkModulePermission(context, 'accounts_payments', map.moduleAction) && !legacyCompatibilityGrant) continue;
    const featureActions = rbac.featurePermissionActions(context, map.key);
    const allowed = featureActions === null ? legacy.has(right) : featureActions.includes(map.action);
    if (allowed) effective.push(right);
  }
  return effective;
}
const has = (u, r) => rightsFor(u).includes(r);
// Inside Sales is an operational intake role, not a Finance delegate. Keep that boundary
// absolute even if a stale legacy finance_settings row or an accidental per-user grant exists.
const mayUse = (u) => !!u && u.tier !== 'inside_sales' && rightsFor(u).length > 0;
function guard(u) { ensure(); if (!mayUse(u)) fail(403, 'The Finance panel is for the Accounts team and people the Super Admin has given finance rights', 'FIN_NO_ACCESS'); }
function need(u, right) { guard(u); if (!has(u, right)) fail(403, `You do not have the finance right "${RIGHTS[right]}". The Super Admin grants it in Finance > Settings.`, 'FIN_RIGHT_MISSING', { right }); }
function assertRight(u, right) { need(u, right); return true; }
function assertAnyRight(u, rights) {
  guard(u);
  if (!Array.isArray(rights) || !rights.some((right) => has(u, right))) fail(403, 'You do not have a Finance right for this action', 'FIN_RIGHT_MISSING', { rights });
  return true;
}
function privileged(u) { if (settings().mfa_for_privileged && u.tier !== 'super_admin' && !u.mfa_verified) fail(403, 'This needs a sign-in verified with the second step (MFA). Sign out and sign in again with the code.', 'FIN_MFA_REQUIRED'); }
function scopeStates(u) { if (u.tier === 'super_admin') return null; const s = settings().scopes[String(u.id)]; return Array.isArray(s) && s.length ? s.map(low) : null; }
function scopeAllows(scope, state, branch) {
  if (!scope || scope.kind === 'all') return true;
  if (scope.kind === 'deny') return false;
  if (Array.isArray(scope.restrictions)) return scope.restrictions.every((entry) => scopeAllows(entry, state, branch));
  if (!['state', 'branch'].includes(scope.kind)) return false;
  if (Array.isArray(scope.states) && (!state || !scope.states.some((x) => low(x) === low(state)))) return false;
  if (Array.isArray(scope.branchIds)) {
    if (!branch) return false;
    const row = db.prepare('SELECT id FROM branches WHERE LOWER(branch_name)=LOWER(?) OR LOWER(code)=LOWER(?) OR LOWER(city)=LOWER(?) LIMIT 1').get(String(branch), String(branch), String(branch));
    if (!row || !scope.branchIds.includes(Number(row.id))) return false;
  }
  return true;
}
const inScope = (u, state, branch) => {
  if (u && u.tier === 'super_admin') return true;
  const legacy = scopeStates(u); if (legacy && (!state || !legacy.includes(low(state)))) return false;
  try {
    const scope = require('../routes/branch-scope').resolveBranchScope(financeFeatureContext(u));
    return scopeAllows(scope, state, branch);
  } catch (_) { return false; }
};
function holders(right, exceptId) {
  const s = settings();
  return db.prepare("SELECT * FROM users WHERE is_active = 1 AND (tier IN ('accounts','super_admin') OR CAST(id AS TEXT) IN (SELECT value FROM json_each(?)))").all(JSON.stringify(Object.keys(s.rights)))
    .filter((x) => rightsFor(x).includes(right) && Number(x.id) !== Number(exceptId)).map((x) => x.id);
}
function ring(ids, key, title, message, leadId) {
  const { insertNotification } = require('../routes/notifications');
  let n = 0;
  for (const uid of [...new Set(ids)].filter(Boolean)) { try { if (insertNotification('order_event', 0, { entity_id: `fin:${key}:${uid}`, lead_id: leadId || null, user_id: uid, due_at: null, title, message }) !== false) n++; } catch (_) { /* best effort */ } }
  return n;
}
const superAdmins = () => db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'super_admin'").all().map((r) => r.id);
const nextNo = (table, col, prefix) => { const m = db.prepare(`SELECT ${col} AS v FROM ${table} WHERE ${col} LIKE ? ORDER BY id DESC LIMIT 1`).get(`${prefix}%`); const n = m ? parseInt(String(m.v).slice(prefix.length), 10) || 0 : 0; return `${prefix}${String(n + 1).padStart(4, '0')}`; };

function saveSettings(u, body = {}) {
  ensure();
  if (u.tier !== 'super_admin') fail(403, 'Only the Super Admin changes finance rights and rules', 'FIN_SUPER_ADMIN_ONLY');
  const changesPermissions = (body.rights && typeof body.rights === 'object') || (body.scopes && typeof body.scopes === 'object');
  const reason = txt(body.reason, 500);
  if (changesPermissions && reason.length < 5) fail(400, 'Enter a reason of at least 5 characters for permission or scope changes', 'FIN_AUDIT_REASON_REQUIRED');
  const cur = settings(); const next = { ...cur };
  const beforeRights = new Map();
  if (body.rights && typeof body.rights === 'object') {
    next.rights = { ...cur.rights };
    for (const [uid, list] of Object.entries(body.rights)) {
      const targetUser = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(uid));
      if (!targetUser) fail(400, `User ${uid} not found`);
      beforeRights.set(uid, new Set(rightsFor(targetUser)));
      if (list === null) delete next.rights[uid]; else if (Array.isArray(list)) { const bad = list.filter((r) => !RIGHTS[r]); if (bad.length) fail(400, `Unknown right: ${bad.join(', ')}`); next.rights[uid] = [...new Set(list)]; }
      else fail(400, `Rights for user ${uid} must be a list or null`);
    }
  }
  if (body.scopes && typeof body.scopes === 'object') {
    next.scopes = { ...cur.scopes };
    for (const [uid, list] of Object.entries(body.scopes)) {
      if (!db.prepare('SELECT id FROM users WHERE id = ?').get(Number(uid))) fail(400, `User ${uid} not found`);
      if (list === null || (Array.isArray(list) && !list.length)) delete next.scopes[uid];
      else if (Array.isArray(list)) next.scopes[uid] = list.map((x) => txt(x, 60)).filter(Boolean).slice(0, 40);
      else fail(400, `State scope for user ${uid} must be a list`);
    }
  }
  const ints = { credit_days: [0, 365], due_soon_days: [1, 30], escalate_after_hours: [1, 720] };
  for (const [k, [lo, hi]] of Object.entries(ints)) if (body[k] !== undefined) { const v = parseInt(body[k], 10); if (!(v >= lo && v <= hi)) fail(400, `${k.replace(/_/g, ' ')} must be between ${lo} and ${hi}`); next[k] = v; }
  if (body.match_tolerance_pct !== undefined) { const v = Number(body.match_tolerance_pct); if (!(v >= 0 && v <= 10)) fail(400, 'Match tolerance must be 0 to 10 %'); next.match_tolerance_pct = v; }
  for (const k of ['payment_needs_request', 'mfa_for_privileged']) if (body[k] !== undefined) next[k] = !!body[k];
  const now = Date.now();
  const permissionTx = db.transaction(() => {
    db.prepare('INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at').run(SETTINGS_KEY, JSON.stringify(next), u.id, now);
    if (body.rights && typeof body.rights === 'object') {
      const panel = require('../services/admin-control-centre').PANEL_CATALOG.find((p) => p.id === '2-14');
      for (const [uid, list] of Object.entries(body.rights)) {
        const targetUser = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(uid));
        for (const key of new Set(Object.values(RIGHT_FEATURE).map((m) => m.key))) {
          const feature = panel.features.find((f) => f.api_feature_key === key); if (!feature) continue;
          if (list === null) {
            db.prepare("DELETE FROM rbac_feature_permissions WHERE target_type='employee' AND target_id=? AND panel_id='2-14' AND feature_id=?").run(String(uid), feature.id);
            const inherited = new Set(rightsFor(targetUser));
            const nextActions = [...new Set(Object.entries(RIGHT_FEATURE).filter(([right, m]) => m.key === key && inherited.has(right)).map(([, m]) => m.action))];
            const previousRights = beforeRights.get(uid) || new Set();
            const previousActions = [...new Set(Object.entries(RIGHT_FEATURE).filter(([right, m]) => m.key === key && previousRights.has(right)).map(([, m]) => m.action))];
            audit(u, 'feature_permission_changed', 'rbac_feature_permissions', `employee:${uid}:2-14:${feature.id}`, {
              target_type: 'employee', target_id: uid, panel_id: '2-14', feature_id: feature.id, api_feature_key: key,
              previous_value: previousActions, new_value: nextActions, reason, source: 'finance_settings_compatibility',
            });
            continue;
          }
          const actions = [...new Set(Object.entries(RIGHT_FEATURE).filter(([right, m]) => m.key === key && list.includes(right)).map(([, m]) => m.action))];
          const oldRights = beforeRights.get(uid) || new Set();
          const previousActions = [...new Set(Object.entries(RIGHT_FEATURE).filter(([right, m]) => m.key === key && oldRights.has(right)).map(([, m]) => m.action))];
          db.prepare(`INSERT INTO rbac_feature_permissions (target_type,target_id,panel_id,feature_id,actions_json,reason,updated_by,updated_at)
            VALUES ('employee',?,'2-14',?,?,?,?,?) ON CONFLICT(target_type,target_id,panel_id,feature_id) DO UPDATE SET
            actions_json=excluded.actions_json,reason=excluded.reason,updated_by=excluded.updated_by,updated_at=excluded.updated_at`)
            .run(String(uid), feature.id, JSON.stringify(actions), `Finance Settings compatibility update: ${reason}`, u.id, now);
          audit(u, 'feature_permission_changed', 'rbac_feature_permissions', `employee:${uid}:2-14:${feature.id}`, {
            target_type: 'employee', target_id: uid, panel_id: '2-14', feature_id: feature.id,
            api_feature_key: key, previous_value: previousActions, new_value: actions,
            reason, source: 'finance_settings_compatibility',
          });
        }
      }
    }
  });
  permissionTx();
  audit(u, 'finance_settings_changed', 'app_settings', SETTINGS_KEY, {
    fields: Object.keys(body).filter((k) => k !== 'reason'), reason: reason || undefined,
    // Limits and switches keep their previous / new value too (13 Dec 2026, Control Centre 2.14).
    previous_values: changesPermissions ? { rights: cur.rights, scopes: cur.scopes } : Object.fromEntries(Object.keys(body).filter((k) => k !== 'reason' && k in DEFAULTS).map((k) => [k, cur[k]])),
    new_values: changesPermissions ? { rights: next.rights, scopes: next.scopes } : Object.fromEntries(Object.keys(body).filter((k) => k !== 'reason' && k in DEFAULTS).map((k) => [k, next[k]])),
  });
  return settingsView(u);
}
function settingsView(u) {
  guard(u);
  const s = settings();
  const out = { my_rights: rightsFor(u), my_scope: scopeStates(u), rights_catalogue: RIGHTS, txn_types: TXN_TYPES, credit_days: s.credit_days, payment_needs_request: s.payment_needs_request,
    mfa_for_privileged: s.mfa_for_privileged, due_soon_days: s.due_soon_days, match_tolerance_pct: s.match_tolerance_pct, escalate_after_hours: s.escalate_after_hours, is_super_admin: u.tier === 'super_admin',
    approval_policy: require('./approval-policy').describe() };
  if (u.tier === 'super_admin') {
    const ids = new Set(Object.keys(s.rights).map(Number));
    out.users = db.prepare("SELECT id, name, tier, state FROM users WHERE is_active = 1 ORDER BY name").all()
      .filter((x) => ['accounts', 'super_admin', 'sales_director', 'sales_head', 'state_head', 'purchase_stores', 'service_manager'].includes(x.tier) || ids.has(x.id))
      .map((x) => ({ ...x, rights: rightsFor(x), custom: hasFinanceFeatureOverride(x) || Array.isArray(s.rights[String(x.id)]), scope: s.scopes[String(x.id)] || [] }));
    out.rules = rules(u);
  }
  return out;
}
/** Old Payables screen: direct supplier payment only while the request workflow is switched off (or Super Admin). */
function directPayAllowed(u) { ensure(); return !settings().payment_needs_request || (u && u.tier === 'super_admin'); }

/* ------------------------------------------------------------------ approval matrix */
function rules(u) {
  ensure(); const nm = names();
  return db.prepare('SELECT * FROM fin_approval_rules ORDER BY status, txn_type, max_amount').all().map((r) => ({ ...r, subject_name: r.subject_type === 'user' ? nm.get(Number(r.subject)) || r.subject : r.subject, next_approver_name: nm.get(r.next_approver_id) || null, txn_label: TXN_TYPES[r.txn_type] || 'Any finance transaction' }));
}
function saveRule(u, id, body = {}) {
  ensure();
  if (u.tier !== 'super_admin') fail(403, 'Only the Super Admin sets approval limits', 'FIN_SUPER_ADMIN_ONLY');
  const cur = id ? db.prepare('SELECT * FROM fin_approval_rules WHERE id = ?').get(Number(id)) : null;
  if (id && !cur) fail(404, 'Rule not found');
  const v = { ...(cur || {}), ...body };
  if (!['user', 'tier'].includes(v.subject_type)) fail(400, 'Choose user or role');
  if (v.subject_type === 'user' && !db.prepare('SELECT id FROM users WHERE id = ?').get(Number(v.subject))) fail(400, 'Choose the user');
  if (v.subject_type === 'tier' && !/^[a-z_]{3,30}$/.test(String(v.subject || ''))) fail(400, 'Choose the role');
  if (!(TXN_TYPES[v.txn_type] || v.txn_type === 'any')) fail(400, 'Choose the transaction type');
  const max = r2(v.max_amount); if (!(max >= 0) || max > 1e10) fail(400, 'Maximum approval amount must be 0 or more');
  const next = v.next_approver_id ? Number(v.next_approver_id) : null;
  if (next && !db.prepare('SELECT id FROM users WHERE id = ? AND is_active = 1').get(next)) fail(400, 'Next approver not found');
  if (v.subject_type === 'user' && next && Number(v.subject) === next) fail(400, 'The next approver must be someone else');
  const eff = v.effective_from ? dateMs(v.effective_from) : null; if (Number.isNaN(eff)) fail(400, 'Effective date is not valid');
  const status = v.status === 'inactive' ? 'inactive' : 'active';
  const row = [v.subject_type, String(v.subject), v.txn_type, txt(v.state_scope, 300) || null, txt(v.branch_scope, 300) || null, max, next, v.final_authority ? 1 : 0, eff, status];
  let rid = cur && cur.id;
  if (cur) db.prepare('UPDATE fin_approval_rules SET subject_type=?, subject=?, txn_type=?, state_scope=?, branch_scope=?, max_amount=?, next_approver_id=?, final_authority=?, effective_from=?, status=?, updated_at=? WHERE id=?').run(...row, Date.now(), cur.id);
  else rid = db.prepare('INSERT INTO fin_approval_rules (subject_type, subject, txn_type, state_scope, branch_scope, max_amount, next_approver_id, final_authority, effective_from, status, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(...row, u.id, Date.now()).lastInsertRowid;
  audit(u, cur ? 'finance_rule_changed' : 'finance_rule_added', 'fin_approval_rule', rid, { txn_type: v.txn_type, subject: `${v.subject_type}:${v.subject}`, max_amount: max, status });
  return rules(u);
}
function rulesFor(u, txnType, state, branch) {
  const now = Date.now();
  const scopeOk = (list, val) => !list || list.split(',').map(low).filter(Boolean).includes(low(val));
  return db.prepare("SELECT * FROM fin_approval_rules WHERE status = 'active' AND (txn_type = ? OR txn_type = 'any')").all(txnType)
    .filter((r) => ((r.subject_type === 'user' && Number(r.subject) === Number(u.id)) || (r.subject_type === 'tier' && r.subject === u.tier)) && (!r.effective_from || r.effective_from <= now)
      && scopeOk(r.state_scope, state) && scopeOk(r.branch_scope, branch))
    .sort((a, b) => (b.final_authority - a.final_authority) || (b.max_amount - a.max_amount));
}
/**
 * Decide an approvable item. row: { status, preparer, escalated_to, amount, state, branch }.
 * Returns { final, rule, escalate_to } or throws. Rejecting needs the same authority (any limit).
 */
function authorise(u, txnType, row, decision) {
  need(u, TXN_RIGHT[txnType]);
  if (Number(row.preparer) === Number(u.id)) fail(403, 'You cannot approve or reject a transaction you prepared', 'FIN_SELF_APPROVAL');
  if (row.escalated_to && Number(row.escalated_to) !== Number(u.id) && u.tier !== 'super_admin') fail(403, 'This was escalated to another approver', 'FIN_ESCALATED_ELSEWHERE');
  const already = db.prepare("SELECT id FROM fin_approvals WHERE txn_type = ? AND txn_ref = ? AND approver_id = ? AND decision = 'escalate'").get(txnType, String(row.ref), u.id);
  if (already && u.tier !== 'super_admin') fail(403, 'You already escalated this; the next approver decides', 'FIN_ALREADY_ESCALATED');
  if (u.tier === 'super_admin') return { final: true, rule: null };
  const rs = rulesFor(u, txnType, row.state, row.branch);
  if (!rs.length) fail(403, `You have no approval authority for ${TXN_TYPES[txnType].toLowerCase()}s${row.state ? ` in ${row.state}` : ''}. ${require('./approval-policy').DENY_MESSAGE}`, 'FIN_NO_AUTHORITY');
  const r = rs[0];
  if (decision === 'reject' || r.final_authority || num(row.amount) <= r.max_amount + 0.005) return { final: true, rule: r };
  return { final: false, rule: r, escalate_to: r.next_approver_id || null };
}
function logApproval(u, txnType, ref, amount, decision, body, ruleId, escalatedTo) {
  db.prepare('INSERT INTO fin_approvals (txn_type, txn_ref, amount, approver_id, decision, comment, reason, rule_id, escalated_to, at) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run(txnType, String(ref), r2(amount), u.id, decision, txt(body.comment || body.note, 500) || null, txt(body.reason, 500) || null, ruleId || null, escalatedTo || null, Date.now());
}
/** Shared approve / reject / escalate step. table + id + column names of the item. Returns 'approved'|'rejected'|'escalated'. */
function decideItem(u, txnType, { table, id, ref, amount, preparer, state, branch, escalatedTo, status, pendingStatus = 'pending', title }, body) {
  if (!['approve', 'reject'].includes(body.decision)) fail(400, 'Decision must be approve or reject');
  if (status !== pendingStatus) fail(409, `This is already ${status}`);
  if (body.decision === 'reject' && txt(body.note || body.reason, 500).length < 5) fail(400, 'Give the reason for rejecting (at least 5 characters)');
  const a = authorise(u, txnType, { preparer, escalated_to: escalatedTo, amount, state, branch, ref }, body.decision);
  if (!a.final) {
    const to = a.escalate_to;
    db.prepare(`UPDATE ${table} SET escalated_to = ?, escalated_at = ? WHERE id = ?`).run(to, Date.now(), id);
    logApproval(u, txnType, ref, amount, 'escalate', { ...body, reason: `Above ${u.name}'s limit of ₹${a.rule.max_amount.toLocaleString('en-IN')}` }, a.rule.id, to);
    audit(u, 'finance_approval_escalated', txnType, ref, { amount, limit: a.rule.max_amount, escalated_to: to || 'super_admin' });
    ring(to ? [to] : superAdmins(), `esc:${txnType}:${ref}`, `Approval escalated to you: ${title}`, `₹${r2(amount).toLocaleString('en-IN')} is above ${u.name}'s approval limit. Open Finance > Approvals.`);
    return 'escalated';
  }
  logApproval(u, txnType, ref, amount, body.decision, body, a.rule && a.rule.id, null);
  if (u.tier === 'super_admin') audit(u, 'finance_super_admin_decision', txnType, ref, { decision: body.decision, amount });
  return body.decision === 'approve' ? 'approved' : 'rejected';
}

/* ------------------------------------------------------------------ filters */
function period(q = {}) {
  const now = Date.now(); const t0 = new Date(`${istDay(now)}T00:00:00+05:30`).getTime();
  switch (q.period) {
    case 'today': return [t0, t0 + DAY];
    case 'week': { const d = new Date(t0 + 5.5 * 3600000).getUTCDay(); const s = t0 - ((d + 6) % 7) * DAY; return [s, s + 7 * DAY]; }
    case '90d': return [now - 90 * DAY, now + DAY];
    case 'fy': return fyRange(q.fy || fyOf(now));
    case 'custom': { const f = dateMs(q.from); const t = dateMs(q.to); if (!f || !t || Number.isNaN(f) || Number.isNaN(t)) fail(400, 'Choose both dates for the custom range'); return [f - 12 * 3600000, t + 12 * 3600000]; }
    case 'all': return [0, 8.64e15];
    case 'month': default: { const d = istDay(now).slice(0, 7); const s = new Date(`${d}-01T00:00:00+05:30`).getTime(); const nx = new Date(s + 32 * DAY); return [s, new Date(`${istDay(nx.getTime()).slice(0, 7)}-01T00:00:00+05:30`).getTime()]; }
  }
}
const inP = (ms, p) => ms != null && Number(ms) >= p[0] && Number(ms) < p[1];
const matchText = (val, q) => !q || low(val).includes(low(q));
const payAmt = (p) => r2(num(String(p.amount).replace(/[^0-9.]/g, '')));
const payDate = (p) => { const v = p.payment_date; const n = Number(v); if (Number.isFinite(n) && n > 0) return n; const t = Date.parse(String(v || '')); return Number.isFinite(t) ? t : p.created_at; };

/* ------------------------------------------------------------------ invoices and receivables */
function invoiceRows(u, q = {}) {
  ensure();
  const s = settings(); const nm = names(); const now = Date.now();
  const rows = db.prepare(`SELECT i.*, o.lead_id AS o_lead, l.owner_id, l.branch AS lead_branch, l.state AS lead_state FROM invoices i LEFT JOIN orders o ON o.id = i.order_id LEFT JOIN leads l ON l.id = o.lead_id ORDER BY i.invoice_date DESC, i.id DESC`).all();
  const payByOrder = new Map();
  for (const p of db.prepare('SELECT order_id, amount, payment_date, created_at FROM order_payments').all()) { const a = payByOrder.get(p.order_id) || { sum: 0, last: null }; a.sum = r2(a.sum + payAmt(p)); const d = payDate(p); if (!a.last || d > a.last) a.last = d; payByOrder.set(p.order_id, a); }
  const pendByOrder = new Map(db.prepare("SELECT order_id, COALESCE(SUM(amount),0) AS t FROM payment_reports WHERE status = 'pending' GROUP BY order_id").all().map((r) => [r.order_id, r2(r.t)]));
  const cn = new Map(db.prepare("SELECT invoice_id, COALESCE(SUM(total),0) AS t FROM credit_notes WHERE status = 'approved' GROUP BY invoice_id").all().map((r) => [r.invoice_id, r2(r.t)]));
  const dn = new Map(db.prepare("SELECT ref_id, COALESCE(SUM(total),0) AS t FROM fin_debit_notes WHERE against = 'invoice' AND status = 'approved' GROUP BY ref_id").all().map((r) => [r.ref_id, r2(r.t)]));
  // 21 Dec 2026 (2.11): an AMC instalment invoice is paid when Accounts confirms that instalment, never by the machine order's payments.
  let amcPaid = new Map(); try { amcPaid = new Map(db.prepare("SELECT id, decided_at FROM amc_payments WHERE status = 'received'").all().map((p) => [`amc:${p.id}`, p.decided_at])); } catch (_) { amcPaid = new Map(); }
  return rows.filter((i) => inScope(u, i.customer_state || i.lead_state, i.lead_branch)).map((i) => {
    const credited = cn.get(i.id) || 0; const debited = dn.get(i.id) || 0;
    const net = r2(i.total - credited + debited);
    const isAmc = String(i.source || '').startsWith('amc:');
    const pay = isAmc ? (amcPaid.has(i.source) ? { sum: net, last: amcPaid.get(i.source) } : { sum: 0, last: null }) : (payByOrder.get(i.order_id) || { sum: 0, last: null });
    const received = i.status === 'issued' ? r2(Math.min(net, pay.sum)) : 0;
    const outstanding = i.status === 'issued' ? r2(Math.max(0, net - received)) : 0;
    const due = i.due_date || (i.invoice_date + s.credit_days * DAY);
    const overdue = outstanding > 0.005 && due < now ? Math.floor((now - due) / DAY) : 0;
    const status = i.status === 'cancelled' ? 'cancelled' : outstanding <= 0.005 ? 'paid' : overdue > 0 ? 'overdue' : received > 0 ? 'part_paid' : 'unpaid';
    const bucket = outstanding <= 0.005 ? null : overdue <= 0 ? 'not_due' : overdue <= 30 ? '1_30' : overdue <= 60 ? '31_60' : overdue <= 90 ? '61_90' : '90_plus';
    return { id: i.id, invoice_no: i.invoice_no, order_id: i.order_id, lead_id: i.lead_id, customer: i.customer_name, customer_gstin: i.customer_gstin, state: i.customer_state || i.lead_state, branch: i.lead_branch || null,
      invoice_date: i.invoice_date, due_date: due, description: i.description, quantity: i.quantity, taxable: i.taxable, gst_pct: i.gst_pct, cgst: i.cgst, sgst: i.sgst, igst: i.igst, total: i.total,
      credited, debited, net_amount: net, received, outstanding, awaiting_verification: isAmc ? 0 : pendByOrder.get(i.order_id) || 0, days_overdue: overdue, bucket, status, invoice_status: i.status,
      last_payment_date: pay.last, collection_status: i.collection_status || null, sales_contact: has(u, 'view_invoices') ? nm.get(i.owner_id) || null : null, owner_id: i.owner_id };
  }).filter((r) => matchText(r.customer, q.customer) && (!q.state || low(r.state) === low(q.state)) && (!q.branch || low(r.branch) === low(q.branch))
    && (!q.status || r.status === q.status || (q.status === 'open' && r.outstanding > 0.005)) && (!q.bucket || r.bucket === q.bucket));
}
function invoices(u, q = {}) {
  need(u, 'view_invoices');
  const p = period({ period: 'all', ...q });
  const list = invoiceRows(u, q).filter((r) => inP(r.invoice_date, p));
  let billable = []; try { billable = has(u, 'create_invoices') && books.mayUse(u) ? books.billable(u).filter((b) => inScope(u, b.state, b.branch)) : []; } catch (_) { billable = []; }
  return { invoices: list, billable, settings: books.getSettings(), can_create: has(u, 'create_invoices'), credit_days: settings().credit_days,
    totals: { count: list.length, total: r2(list.reduce((s, r) => s + (r.invoice_status === 'issued' ? r.total : 0), 0)), outstanding: r2(list.reduce((s, r) => s + r.outstanding, 0)) } };
}
function generateInvoice(u, body = {}) {
  need(u, 'create_invoices');
  const o = db.prepare('SELECT o.*, l.state AS lead_state, l.branch AS lead_branch, l.owner_id FROM orders o LEFT JOIN leads l ON l.id = o.lead_id WHERE o.id = ?').get(String(body.order_id || ''));
  if (!o || !inScope(u, o.lead_state, o.lead_branch)) fail(404, 'Order not found');
  if (!books.mayUse(u)) fail(403, 'Invoices are issued by the Accounts team');
  const due = body.due_date ? dateMs(body.due_date) : null; if (Number.isNaN(due)) fail(400, 'Due date is not valid');
  const invDate = dateMs(body.invoice_date) || Date.now();
  if (due && !Number.isNaN(invDate) && due < invDate - DAY) fail(400, 'The due date cannot be before the invoice date');
  const inv = books.issueInvoice(u, body);
  const dueMs = due || (inv.invoice_date + settings().credit_days * DAY);
  db.prepare('UPDATE invoices SET due_date = ? WHERE id = ?').run(dueMs, inv.id);
  ring([...holders('record_receipts', u.id), o.owner_id], `inv:${inv.id}`, `New invoice ${inv.invoice_no}`, `${inv.customer_name}: ₹${r2(inv.total).toLocaleString('en-IN')}, due ${istDay(dueMs)}.`, o.lead_id);
  return invoiceRows(u, {}).find((r) => r.id === inv.id);
}
// 21 Dec 2026 (owner decision 2.11-4): invoice one AMC instalment (services/amc-payments.js -> accounts-books.issueAmcInvoice).
function generateAmcInvoice(u, paymentId, body = {}) {
  need(u, 'create_invoices');
  if (!books.mayUse(u)) fail(403, 'Invoices are issued by the Accounts team');
  const pay = require('./amc-payments').row(paymentId); if (!pay) fail(404, 'AMC instalment not found');
  let inv;
  try { inv = books.issueAmcInvoice(u, pay, body); } catch (e) { if (e.code && !e.extra) e.extra = { code: e.code }; throw e; } // keep the reason code in the answer
  const due = dateMs(pay.due_date) || inv.invoice_date;
  db.prepare('UPDATE invoices SET due_date = ? WHERE id = ?').run(Math.max(due, inv.invoice_date), inv.id);
  db.prepare('UPDATE amc_payments SET invoice_id = ? WHERE id = ?').run(inv.id, pay.id);
  return invoiceRows(u, {}).find((r) => r.id === inv.id) || inv;
}
function setDueDate(u, id, body = {}) {
  need(u, 'create_invoices');
  const i = invoiceRows(u, {}).find((r) => r.id === Number(id)); if (!i) fail(404, 'Invoice not found');
  const due = dateMs(body.due_date); if (!due || Number.isNaN(due)) fail(400, 'Enter the due date'); if (due < i.invoice_date) fail(400, 'The due date cannot be before the invoice date');
  db.prepare('UPDATE invoices SET due_date = ? WHERE id = ?').run(due, i.id);
  audit(u, 'invoice_due_date_set', 'order', i.order_id, { invoice_no: i.invoice_no, from: istDay(i.due_date), to: istDay(due) });
  return invoiceRows(u, {}).find((r) => r.id === i.id);
}
function receivables(u, q = {}) {
  need(u, 'view_invoices');
  const open = invoiceRows(u, { ...q, status: q.status || 'open' }).filter((r) => r.invoice_status === 'issued');
  const B = [['not_due', 'Not yet due'], ['1_30', '1–30 days overdue'], ['31_60', '31–60 days overdue'], ['61_90', '61–90 days overdue'], ['90_plus', 'More than 90 days overdue']];
  const ageing = B.map(([k, l]) => { const x = open.filter((r) => r.bucket === k); return { key: k, label: l, count: x.length, amount: r2(x.reduce((s, r) => s + r.outstanding, 0)) }; });
  const group = (key) => { const m = new Map(); for (const r of open) { const k = r[key] || '(not set)'; const a = m.get(k) || { name: k, invoices: 0, outstanding: 0, overdue: 0 }; a.invoices++; a.outstanding = r2(a.outstanding + r.outstanding); if (r.days_overdue > 0) a.overdue = r2(a.overdue + r.outstanding); m.set(k, a); } return [...m.values()].sort((a, b) => b.outstanding - a.outstanding); };
  const nm = names();
  const notes = db.prepare('SELECT * FROM fin_collection_notes ORDER BY created_at DESC').all().map((n) => ({ ...n, created_by_name: nm.get(n.created_by) || null }));
  return { invoices: open.map((r) => ({ ...r, notes: notes.filter((n) => n.invoice_id === r.id).slice(0, 5) })), ageing, by_customer: group('customer'), by_branch: group('branch'), by_state: group('state'),
    total: r2(open.reduce((s, r) => s + r.outstanding, 0)), can_note: has(u, 'record_receipts') || has(u, 'verify_payments') };
}
function addCollectionNote(u, id, body = {}) {
  guard(u); if (!(has(u, 'record_receipts') || has(u, 'verify_payments'))) need(u, 'record_receipts');
  const i = invoiceRows(u, {}).find((r) => r.id === Number(id)); if (!i) fail(404, 'Invoice not found');
  const note = txt(body.note, 500); if (note.length < 3) fail(400, 'Write the follow-up remark');
  const next = body.next_date ? dateMs(body.next_date) : null; if (Number.isNaN(next)) fail(400, 'Next follow-up date is not valid');
  const status = ['promised', 'disputed', 'no_response', 'in_follow_up', 'escalated'].includes(body.status) ? body.status : 'in_follow_up';
  db.prepare('INSERT INTO fin_collection_notes (invoice_id, note, next_date, status, created_by, created_at) VALUES (?,?,?,?,?,?)').run(i.id, note, next, status, u.id, Date.now());
  db.prepare('UPDATE invoices SET collection_status = ? WHERE id = ?').run(status, i.id);
  audit(u, 'collection_note_added', 'order', i.order_id, { invoice_no: i.invoice_no, status });
  return receivables(u, {});
}

/* ------------------------------------------------------------------ receipts, advances, verification */
function orderCtx(orderId) {
  return db.prepare('SELECT o.*, l.company, l.name AS lead_name, l.state AS lead_state, l.branch AS lead_branch, l.owner_id FROM orders o LEFT JOIN leads l ON l.id = o.lead_id WHERE o.id = ?').get(String(orderId || ''));
}
function openOnOrder(o) {
  const { orderPayable } = require('./order-balance');
  const verified = r2(db.prepare('SELECT amount FROM order_payments WHERE order_id = ?').all(o.id).reduce((s, p) => s + payAmt(p), 0));
  const pending = r2(db.prepare("SELECT COALESCE(SUM(amount),0) AS t FROM payment_reports WHERE order_id = ? AND status = 'pending'").get(o.id).t);
  const payable = orderPayable(o);
  return { payable, verified, pending, open: r2(payable - verified - pending) };
}
function referenceTaken(ref) {
  const r = low(ref);
  return db.prepare("SELECT 'receipt' AS k, receipt_no AS id FROM fin_receipts WHERE LOWER(reference) = ? AND status != 'rejected'").get(r)
    || db.prepare("SELECT 'report' AS k, id FROM payment_reports WHERE LOWER(reference_number) = ? AND status != 'rejected'").get(r)
    || db.prepare("SELECT 'payment' AS k, id FROM order_payments WHERE LOWER(reference_number) = ?").get(r);
}
function recordReceipt(u, body = {}) {
  need(u, 'record_receipts');
  const key = txt(body.idempotency_key, 80);
  if (key) { const ex = db.prepare('SELECT * FROM fin_receipts WHERE idempotency_key = ?').get(key); if (ex) { if (Number(ex.recorded_by) !== Number(u.id)) fail(409, 'This submission key belongs to another receipt', 'IDEMPOTENCY_KEY_REUSED'); return { idempotent: true, receipt: receiptOut(ex) }; } }
  const kind = body.kind === 'advance' ? 'advance' : 'invoice';
  const method = txt(body.payment_method, 20); if (!METHODS.includes(method)) fail(400, `Choose how it was paid (${METHODS.join(', ')})`);
  const ref = txt(body.reference, 40);
  if (method !== 'Cash' && !REF.test(ref)) fail(400, 'Enter the bank / UTR / cheque reference (3 to 40 letters, digits, - or /)', 'REFERENCE_REQUIRED');
  if (ref) { const t = referenceTaken(ref); if (t) fail(409, `This transaction reference is already recorded (${t.k} ${t.id}). A payment is entered once.`, 'DUPLICATE_REFERENCE'); }
  const paid = dateMs(body.payment_date); if (!paid || Number.isNaN(paid)) fail(400, 'Enter the payment date'); if (paid > Date.now() + DAY) fail(400, 'The payment date cannot be in the future');
  const amount = r2(body.amount); if (!(amount > 0) || amount > 1e10) fail(400, 'Enter the amount received');
  let lines = [];
  if (kind === 'advance') {
    const o = orderCtx(body.order_id); if (!o || !inScope(u, o.lead_state)) fail(404, 'Order not found');
    if (o.confirmation_status && o.confirmation_status !== 'confirmed' && o.confirmation_status !== 'pending') fail(409, 'This order is not open for payments');
    lines = [{ o, invoice: null, amount }];
  } else {
    const raw = Array.isArray(body.lines) ? body.lines : [];
    if (!raw.length) fail(400, 'Allocate the receipt to at least one invoice');
    if (raw.length > 20) fail(400, 'At most 20 invoices per receipt');
    const all = invoiceRows(u, {});
    const seen = new Set();
    lines = raw.map((l) => {
      // 12 Dec 2026 (Accounts brief §11, scenario F): the part of a receipt above an invoice can be allocated as an advance
      // to another open order of the same customer ({ order_id } line, no invoice). Money above every open order of the
      // customer is still refused: it is returned (refund), never kept in a separate credit ledger.
      if ((l.invoice_id == null || l.invoice_id === '') && l.order_id) {
        const o = orderCtx(l.order_id); if (!o || !inScope(u, o.lead_state)) fail(404, `Order ${l.order_id} not found`);
        if (o.confirmation_status && !['confirmed', 'pending'].includes(o.confirmation_status)) fail(409, `Order ${o.id} is not open for payments`);
        if (seen.has(`o:${o.id}`)) fail(400, `Order ${o.id} is listed twice`); seen.add(`o:${o.id}`);
        const a = r2(l.amount); if (!(a > 0)) fail(400, `Enter the amount for ${o.id}`);
        return { o, invoice: null, amount: a, advance: true };
      }
      const inv = all.find((r) => r.id === Number(l.invoice_id));
      if (!inv || inv.invoice_status !== 'issued') fail(404, `Invoice ${l.invoice_id} not found`);
      if (seen.has(inv.id)) fail(400, `Invoice ${inv.invoice_no} is listed twice`); seen.add(inv.id);
      const a = r2(l.amount); if (!(a > 0)) fail(400, `Enter the amount for ${inv.invoice_no}`);
      const left = r2(inv.outstanding - inv.awaiting_verification);
      if (a > left + 0.005) fail(400, `${inv.invoice_no}: only ₹${Math.max(0, left).toLocaleString('en-IN')} is open after payments awaiting verification`, 'EXCEEDS_OUTSTANDING');
      return { o: orderCtx(inv.order_id), invoice: inv, amount: a };
    });
    const cust = (o) => String(o.company || o.lead_name || o.lead_id || '').trim().toLowerCase();
    if (lines.some((l) => l.advance) && new Set(lines.map((l) => cust(l.o))).size > 1) fail(400, 'An excess can be kept as an advance only on an order of the same customer', 'ALLOCATION_OTHER_CUSTOMER');
    if (lines.every((l) => l.advance)) fail(400, 'Allocate the receipt to at least one invoice (use an advance receipt for an order without invoice)');
    const sum = r2(lines.reduce((s, l) => s + l.amount, 0));
    if (Math.abs(sum - amount) > 0.005) fail(400, `The allocations (₹${sum.toLocaleString('en-IN')}) must add up to the amount received (₹${amount.toLocaleString('en-IN')})`, 'ALLOCATION_MISMATCH');
  }
  const byOrder = new Map(); for (const l of lines) byOrder.set(l.o.id, r2((byOrder.get(l.o.id) || 0) + l.amount));
  for (const [oid, a] of byOrder) { const o = lines.find((l) => l.o.id === oid).o; const op = openOnOrder(o); if (op.payable > 0 && a > op.open + 0.01) fail(400, `Order ${oid}: only ₹${Math.max(0, op.open).toLocaleString('en-IN')} is still open (incl. GST, after payments awaiting check)`, 'EXCEEDS_OPEN_BALANCE'); }
  const now = Date.now();
  const id = db.transaction(() => {
    const no = nextNo('fin_receipts', 'receipt_no', `RCP-${fyOf(paid)}-`);
    const rid = db.prepare('INSERT INTO fin_receipts (receipt_no, kind, customer, amount, payment_date, payment_method, reference, notes, status, idempotency_key, recorded_by, recorded_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(no, kind, lines[0].o.company || lines[0].o.lead_name || lines[0].o.lead_id, amount, paid, method, ref || null, txt(body.notes, 500) || null, 'pending', key || null, u.id, now).lastInsertRowid;
    for (const l of lines) {
      const verifiedBefore = openOnOrder(l.o).verified;
      const rep = db.prepare(`INSERT INTO payment_reports (order_id, amount, payment_date, payment_method, reference_number, notes, status, reported_by, reported_at, payment_type, source)
        VALUES (?,?,?,?,?,?, 'pending', ?, ?, ?, 'finance')`).run(l.o.id, l.amount, paid, method, ref || null, `Receipt ${no}${l.invoice ? ` against ${l.invoice.invoice_no}` : ' (advance)'}`, u.id, now, kind === 'advance' || l.advance ? 'advance' : (verifiedBefore > 0 ? 'balance' : 'advance')).lastInsertRowid;
      db.prepare('INSERT INTO fin_receipt_lines (receipt_id, order_id, invoice_id, amount, report_id) VALUES (?,?,?,?,?)').run(rid, l.o.id, l.invoice ? l.invoice.id : null, l.amount, rep);
    }
    return rid;
  }).immediate();
  const rc = db.prepare('SELECT * FROM fin_receipts WHERE id = ?').get(id);
  audit(u, 'finance_receipt_recorded', 'fin_receipt', rc.receipt_no, { amount, kind, reference: ref || null, lines: lines.map((l) => ({ order: l.o.id, invoice: l.invoice && l.invoice.invoice_no, amount: l.amount })) });
  ring(holders('verify_payments', u.id), `rcpt:${id}`, `Payment to verify: ${rc.receipt_no}`, `${rc.customer}: ₹${amount.toLocaleString('en-IN')} by ${method}${ref ? ` (${ref})` : ''}. Check it against the bank and verify or reject.`);
  return { idempotent: false, receipt: receiptOut(rc) };
}
function receiptOut(r, nm = names()) {
  const lines = db.prepare('SELECT ln.*, i.invoice_no, pr.status AS report_status FROM fin_receipt_lines ln LEFT JOIN invoices i ON i.id = ln.invoice_id LEFT JOIN payment_reports pr ON pr.id = ln.report_id WHERE ln.receipt_id = ?').all(r.id);
  return { ...r, lines, recorded_by_name: nm.get(r.recorded_by) || null, verified_by_name: nm.get(r.verified_by) || null };
}
function receipts(u, q = {}) {
  guard(u); if (!(has(u, 'record_receipts') || has(u, 'verify_payments') || has(u, 'view_invoices'))) need(u, 'view_invoices');
  const p = period({ period: 'all', ...q }); const nm = names();
  const list = db.prepare('SELECT * FROM fin_receipts ORDER BY recorded_at DESC').all().map((r) => receiptOut(r, nm))
    .filter((r) => inP(r.payment_date, p) && (!q.status || r.status === q.status) && matchText(r.customer, q.customer) && r.lines.every((l) => { const o = orderCtx(l.order_id); return o && inScope(u, o.lead_state); }))
    .map((r) => ({ ...r, can_verify: r.status === 'pending' && has(u, 'verify_payments') && Number(r.recorded_by) !== Number(u.id) }));
  // Payments recorded elsewhere (Sales Engineers, the old Accounts screen by non-Accounts users) wait in the same check.
  const others = db.prepare("SELECT pr.*, o.lead_id, l.company, l.name AS lead_name, l.state AS lead_state FROM payment_reports pr JOIN orders o ON o.id = pr.order_id LEFT JOIN leads l ON l.id = o.lead_id WHERE pr.status = 'pending' AND COALESCE(pr.source,'') != 'finance' ORDER BY pr.reported_at").all()
    .filter((r) => inScope(u, r.lead_state)).map((r) => ({ id: r.id, order_id: r.order_id, customer: r.company || r.lead_name, amount: r.amount, payment_date: r.payment_date, payment_method: r.payment_method, reference: r.reference_number,
      reported_by: nm.get(r.reported_by) || null, reported_at: r.reported_at, has_proof: !!r.proof_path, can_verify: has(u, 'verify_payments') && Number(r.reported_by) !== Number(u.id) }));
  const ledger = db.prepare('SELECT p.*, l.company, l.name AS lead_name, l.state AS lead_state FROM order_payments p JOIN orders o ON o.id = p.order_id LEFT JOIN leads l ON l.id = o.lead_id ORDER BY p.created_at DESC').all()
    .filter((x) => inScope(u, x.lead_state) && inP(payDate(x), p) && matchText(x.company || x.lead_name, q.customer))
    .map((x) => ({ id: x.id, order_id: x.order_id, customer: x.company || x.lead_name, amount: payAmt(x), type: x.type, payment_date: payDate(x), payment_method: x.payment_method, reference: x.reference_number, recorded_by: nm.get(x.recorded_by) || null }));
  return { receipts: list, other_pending: others, verified_payments: ledger.slice(0, 300), methods: METHODS, can_record: has(u, 'record_receipts'), can_verify: has(u, 'verify_payments'),
    open_invoices: has(u, 'record_receipts') ? invoiceRows(u, { status: 'open' }).filter((r) => r.invoice_status === 'issued').map((r) => ({ id: r.id, invoice_no: r.invoice_no, customer: r.customer, outstanding: r.outstanding, awaiting_verification: r.awaiting_verification })) : [] };
}
function verifyReceipt(u, id, body = {}) {
  need(u, 'verify_payments');
  const r = db.prepare('SELECT * FROM fin_receipts WHERE id = ?').get(Number(id)); if (!r) fail(404, 'Receipt not found');
  if (r.status !== 'pending') fail(409, `This receipt is already ${r.status}`);
  if (Number(r.recorded_by) === Number(u.id)) fail(403, 'A receipt is verified by someone other than the person who recorded it', 'FIN_SELF_VERIFY');
  const decision = body.decision; if (!['verify', 'reject'].includes(decision)) fail(400, "Decision must be 'verify' or 'reject'");
  const note = txt(body.note, 500); if (decision === 'reject' && note.length < 5) fail(400, 'Give the reason for rejecting (for example "not in the bank statement")');
  const lines = db.prepare('SELECT * FROM fin_receipt_lines WHERE receipt_id = ?').all(r.id);
  for (const l of lines) { const o = orderCtx(l.order_id); if (!o || !inScope(u, o.lead_state)) fail(404, 'Receipt not found'); }
  const col = require('./collections');
  if (decision === 'verify') {
    const { exceedsPayable } = require('./order-balance');
    for (const l of lines) { const o = orderCtx(l.order_id); if (exceedsPayable(o, openOnOrder(o).verified, l.amount)) fail(400, `Verifying this would take order ${o.id} above its total incl. GST`, 'EXCEEDS_PAYABLE'); }
  }
  let ok = 0;
  for (const l of lines) { const res = col.reviewReport(l.report_id, { decision, note }, u); if (res.status === 200) ok++; }
  const status = ok === lines.length ? (decision === 'verify' ? 'verified' : 'rejected') : ok ? 'partly_verified' : r.status;
  db.prepare('UPDATE fin_receipts SET status = ?, verified_by = ?, verified_at = ?, verify_note = ? WHERE id = ?').run(status, u.id, Date.now(), note || null, r.id);
  audit(u, decision === 'verify' ? 'finance_receipt_verified' : 'finance_receipt_rejected', 'fin_receipt', r.receipt_no, { amount: r.amount, recorded_by: r.recorded_by, note: note || null });
  ring([r.recorded_by], `rcptd:${r.id}`, `Receipt ${r.receipt_no} ${status.replace('_', ' ')}`, `₹${r2(r.amount).toLocaleString('en-IN')}${note ? `: ${note}` : ''}`);
  return receiptOut(db.prepare('SELECT * FROM fin_receipts WHERE id = ?').get(r.id));
}
function verifyOtherReport(u, reportId, body = {}) {
  need(u, 'verify_payments');
  const r = db.prepare('SELECT pr.*, l.state AS lead_state FROM payment_reports pr JOIN orders o ON o.id = pr.order_id LEFT JOIN leads l ON l.id = o.lead_id WHERE pr.id = ?').get(Number(reportId));
  if (!r || !inScope(u, r.lead_state)) fail(404, 'Payment not found');
  if (r.source === 'finance') fail(409, 'Verify this from its receipt');
  const res = require('./collections').reviewReport(r.id, body, u);
  if (res.status !== 200) fail(res.status, res.body.error, res.body.code);
  return { ok: true };
}
function advances(u, q = {}) {
  guard(u); if (!(has(u, 'record_receipts') || has(u, 'view_invoices'))) need(u, 'view_invoices');
  const col = require('./collections'); const gate = require('./production-advance-gate');
  const rcpt = db.prepare("SELECT ln.order_id, r.* FROM fin_receipt_lines ln JOIN fin_receipts r ON r.id = ln.receipt_id ORDER BY r.payment_date DESC").all();
  return { orders: db.prepare("SELECT o.*, l.company, l.name AS lead_name, l.state AS lead_state, l.branch AS lead_branch FROM orders o LEFT JOIN leads l ON l.id = o.lead_id WHERE COALESCE(o.confirmation_status,'') != 'cancelled' ORDER BY o.order_date DESC").all()
    .filter((o) => inScope(u, o.lead_state) && matchText(o.company || o.lead_name, q.customer) && (!q.state || low(o.lead_state) === low(q.state)))
    .map((o) => {
      let plan = []; try { plan = col.getPlan(o); } catch (_) { plan = []; }
      const first = plan[0] || null; const op = openOnOrder(o);
      const advPays = db.prepare("SELECT * FROM order_payments WHERE order_id = ? AND type = 'advance' ORDER BY created_at").all(o.id);
      const advReceived = r2(advPays.reduce((s, p) => s + payAmt(p), 0));
      const expected = first ? r2(first.amount) : null;
      const last = advPays[advPays.length - 1]; const lr = rcpt.find((x) => x.order_id === o.id);
      let g = { required: false, satisfied: true, message: null }; try { g = gate.gateStatus(o); } catch (_) { /* old orders */ }
      return { order_id: o.id, customer: o.company || o.lead_name, state: o.lead_state, branch: o.lead_branch, payable: op.payable, expected, expected_label: first ? first.label : null, received: advReceived, verified_total: op.verified,
        pending_verification: op.pending, pending_advance: expected != null ? r2(Math.max(0, expected - advReceived)) : null,
        payment_date: last ? payDate(last) : null, payment_method: last ? last.payment_method : null, reference: last ? last.reference_number : null, receipt_no: lr ? lr.receipt_no : null,
        verification_status: op.pending > 0 ? 'awaiting verification' : advReceived > 0 ? 'verified' : 'none received', gate_required: g.required, release_condition_met: g.satisfied, gate_message: g.message };
    }).filter((o) => !q.status || (q.status === 'pending' ? !o.release_condition_met || (o.pending_advance || 0) > 0 : true)),
  note: 'Recording an advance never releases an order to Production: the order is released only when the advance is verified under the production advance rule.' };
}

/* ------------------------------------------------------------------ supplier invoices */
function companyState() { try { return books.getSettings().state || ''; } catch (_) { return ''; } }
function billRows(u, q = {}) {
  ensure(); const nm = names(); const now = Date.now();
  const rows = db.prepare('SELECT b.*, v.name AS vendor_name, v.state AS vendor_state, v.gstin AS vendor_gstin FROM supplier_bills b LEFT JOIN vendors v ON v.id = b.vendor_id ORDER BY b.bill_date DESC, b.id DESC').all();
  const paid = new Map(db.prepare('SELECT bill_id, COALESCE(SUM(amount),0) AS t FROM supplier_payments GROUP BY bill_id').all().map((r) => [r.bill_id, r2(r.t)]));
  const reqOpen = new Map(db.prepare("SELECT bill_id, COALESCE(SUM(amount),0) AS t FROM fin_payment_requests WHERE status IN ('prepared','approved') GROUP BY bill_id").all().map((r) => [r.bill_id, r2(r.t)]));
  const dnT = new Map(db.prepare("SELECT ref_id, COALESCE(SUM(total),0) AS t FROM fin_debit_notes WHERE against = 'supplier_bill' AND status = 'approved' GROUP BY ref_id").all().map((r) => [r.ref_id, r2(r.t)]));
  const cs = low(companyState());
  return rows.map((b) => {
    const p = paid.get(b.id) || 0; const dn = dnT.get(b.id) || 0; const payable = r2(b.total - dn); const bal = r2(Math.max(0, payable - p));
    const intra = b.vendor_state && cs ? low(b.vendor_state) === cs : true;
    const cgst = b.cgst != null ? b.cgst : intra ? r2(b.gst / 2) : 0; const sgst = b.sgst != null ? b.sgst : intra ? r2(b.gst - r2(b.gst / 2)) : 0; const igst = b.igst != null ? b.igst : intra ? 0 : b.gst;
    const overdue = b.due_date && bal > 0.005 && b.due_date < now ? Math.floor((now - b.due_date) / DAY) : 0;
    let match = null; try { match = b.match_json ? JSON.parse(b.match_json) : null; } catch (_) { match = null; }
    return { id: b.id, vendor_id: b.vendor_id, vendor_name: b.vendor_name, vendor_state: b.vendor_state, bill_no: b.bill_no, po_id: b.po_id, grn_id: b.grn_id, bill_date: b.bill_date, due_date: b.due_date,
      taxable: b.taxable, gst: b.gst, cgst, sgst, igst, total: b.total, debit_notes: dn, payable, paid: p, balance: bal, requested: reqOpen.get(b.id) || 0, overdue_days: overdue,
      pay_status: bal <= 0.005 ? 'paid' : p > 0 ? 'part_paid' : 'unpaid', verify_status: b.verify_status || 'pending', match, verify_note: b.verify_note, clarification_note: b.clarification_note,
      verified_by: nm.get(b.verified_by) || null, verified_by_id: b.verified_by, escalated_to: b.escalated_to || null, approved_by: nm.get(b.approved_by) || null, created_by: nm.get(b.created_by) || null, created_by_id: b.created_by, notes: b.notes };
  }).filter((b) => inScope(u, b.vendor_state) && matchText(b.vendor_name, q.vendor) && (!q.status || b.verify_status === q.status || b.pay_status === q.status || (q.status === 'pending_verification' && ['pending', 'mismatch', 'clarification'].includes(b.verify_status))));
}
function supplierBills(u, q = {}) {
  guard(u); if (!(has(u, 'prepare_supplier_payments') || has(u, 'approve_supplier_payments'))) need(u, 'prepare_supplier_payments');
  const p = period({ period: 'all', ...q });
  let vendors = []; try { vendors = db.prepare("SELECT id, name, state FROM vendors WHERE status = 'active' ORDER BY name").all().filter((v) => inScope(u, v.state)).map(({ id, name }) => ({ id, name })); } catch (_) { vendors = []; }
  let pos = []; try { pos = db.prepare("SELECT po.id, po.vendor_id, v.state AS vendor_state FROM purchase_orders po LEFT JOIN vendors v ON v.id=po.vendor_id WHERE po.status IN ('sent','partly_received','received','closed','approved') ORDER BY po.created_at DESC").all().filter((po) => inScope(u, po.vendor_state)).map(({ id, vendor_id }) => ({ id, vendor_id })); } catch (_) { pos = []; }
  let grns = []; try { grns = db.prepare('SELECT g.*, v.state AS vendor_state FROM goods_receipts g JOIN purchase_orders po ON po.id=g.po_id LEFT JOIN vendors v ON v.id=po.vendor_id ORDER BY g.received_at DESC').all().filter((g) => inScope(u, g.vendor_state)).map((g) => ({ id: g.id, po_id: g.po_id, reference: g.reference, bill_no: g.bill_no || null, bill_amount: g.bill_amount || null })); } catch (_) { grns = []; }
  return { bills: billRows(u, q).filter((b) => inP(b.bill_date, p)), vendors, purchase_orders: pos, goods_receipts: grns, can_record: has(u, 'prepare_supplier_payments'), can_approve: has(u, 'approve_supplier_payments'), tolerance_pct: settings().match_tolerance_pct };
}
function recordBill(u, body = {}) {
  need(u, 'prepare_supplier_payments');
  const v = db.prepare('SELECT * FROM vendors WHERE id = ?').get(String(body.vendor_id || '')); if (!v || !inScope(u, v.state)) fail(404, 'Vendor not found in your Finance scope');
  const billNo = txt(body.bill_no, 60); if (!billNo) fail(400, "Enter the supplier's invoice number");
  if (db.prepare('SELECT id FROM supplier_bills WHERE vendor_id = ? AND LOWER(bill_no) = LOWER(?)').get(v.id, billNo)) fail(409, 'This invoice number is already recorded for this vendor', 'DUPLICATE_SUPPLIER_INVOICE');
  const taxable = r2(body.taxable); if (!(taxable > 0)) fail(400, 'Enter the taxable value');
  const intra = !v.state || !companyState() || low(v.state) === low(companyState());
  let cgst = r2(body.cgst || 0); let sgst = r2(body.sgst || 0); let igst = r2(body.igst || 0);
  if (body.gst !== undefined && !cgst && !sgst && !igst) { const g = r2(body.gst); if (intra) { cgst = r2(g / 2); sgst = r2(g - cgst); } else igst = g; }
  if (cgst < 0 || sgst < 0 || igst < 0) fail(400, 'GST cannot be negative');
  if (igst && (cgst || sgst)) fail(400, 'A supplier invoice has either IGST or CGST + SGST, not both');
  const gst = r2(cgst + sgst + igst);
  const date = dateMs(body.bill_date); if (!date || Number.isNaN(date)) fail(400, 'Enter the invoice date'); if (date > Date.now() + DAY) fail(400, 'The invoice date cannot be in the future');
  const due = body.due_date ? dateMs(body.due_date) : null; if (Number.isNaN(due)) fail(400, 'Due date is not valid'); if (due && due < date) fail(400, 'The due date cannot be before the invoice date');
  const po = txt(body.po_id, 40) || null;
  if (po) { const p = db.prepare('SELECT vendor_id FROM purchase_orders WHERE id = ?').get(po); if (!p) fail(400, 'Purchase order not found'); if (p.vendor_id !== v.id) fail(400, 'That purchase order belongs to another vendor'); }
  const grn = txt(body.grn_id, 40) || null;
  if (grn) { const g = db.prepare('SELECT po_id FROM goods_receipts WHERE id = ?').get(grn); if (!g) fail(400, 'Goods receipt not found'); if (po && g.po_id !== po) fail(400, 'That goods receipt is for another purchase order'); }
  const id = db.prepare('INSERT INTO supplier_bills (vendor_id, po_id, bill_no, bill_date, taxable, gst, total, due_date, notes, status, created_by, created_at, grn_id, cgst, sgst, igst, verify_status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(v.id, po, billNo, date, taxable, gst, r2(taxable + gst), due, txt(body.notes, 500) || null, 'unpaid', u.id, Date.now(), grn, cgst, sgst, igst, 'pending').lastInsertRowid;
  audit(u, 'supplier_invoice_recorded', 'vendor', v.id, { bill_id: id, bill_no: billNo, total: r2(taxable + gst), po_id: po, grn_id: grn });
  ring(holders('prepare_supplier_payments', u.id), `bill:${id}`, `Supplier invoice received: ${v.name} ${billNo}`, `₹${r2(taxable + gst).toLocaleString('en-IN')}${po ? ` against ${po}` : ''}. Verify it against the PO and goods receipt.`);
  return billRows(u, {}).find((b) => b.id === Number(id));
}
/** Compare the supplier invoice with the PO and the goods receipt(s). Never approves anything. */
function matchBill(b) {
  const tol = settings().match_tolerance_pct / 100; const issues = []; const facts = {};
  if (!b.po_id) issues.push({ kind: 'no_po', text: 'No purchase order is linked to this invoice' });
  else {
    const lines = db.prepare('SELECT * FROM purchase_order_lines WHERE po_id = ?').all(b.po_id);
    const ordered = r2(lines.reduce((s, l) => s + num(l.qty) * num(l.unit_price), 0));
    let accepted; let receivedQty; let orderedQty = lines.reduce((s, l) => s + num(l.qty), 0);
    if (b.grn_id) {
      const gl = db.prepare('SELECT gl.*, pl.unit_price FROM goods_receipt_lines gl JOIN purchase_order_lines pl ON pl.id = gl.po_line_id WHERE gl.grn_id = ?').all(b.grn_id);
      accepted = r2(gl.reduce((s, l) => s + num(l.accepted) * num(l.unit_price), 0)); receivedQty = gl.reduce((s, l) => s + num(l.accepted), 0);
      const g = db.prepare('SELECT * FROM goods_receipts WHERE id = ?').get(b.grn_id);
      if (g && num(g.bill_amount) > 0 && Math.abs(num(g.bill_amount) - b.total) > Math.max(1, b.total * tol)) issues.push({ kind: 'grn_bill_amount', text: `Stores recorded ₹${r2(g.bill_amount).toLocaleString('en-IN')} on the goods receipt; this invoice says ₹${r2(b.total).toLocaleString('en-IN')}` });
      if (g && g.bill_no && low(g.bill_no) !== low(b.bill_no)) issues.push({ kind: 'grn_bill_no', text: `The goods receipt shows invoice number ${g.bill_no}` });
    } else {
      accepted = r2(lines.reduce((s, l) => s + num(l.accepted_qty) * num(l.unit_price), 0)); receivedQty = lines.reduce((s, l) => s + num(l.accepted_qty), 0);
      if (!receivedQty) issues.push({ kind: 'no_grn', text: 'No goods have been received and accepted against this purchase order yet' });
    }
    const earlier = r2(db.prepare("SELECT COALESCE(SUM(taxable),0) AS t FROM supplier_bills WHERE po_id = ? AND id != ? AND COALESCE(verify_status,'') != 'rejected'").get(b.po_id, b.id).t);
    facts.po_value = ordered; facts.accepted_value = accepted; facts.ordered_qty = orderedQty; facts.accepted_qty = receivedQty; facts.billed_before = earlier;
    if (b.taxable > accepted * (1 + tol) + 0.5 && receivedQty) issues.push({ kind: 'qty_or_price', text: `Invoice taxable value ₹${b.taxable.toLocaleString('en-IN')} is more than the accepted goods value ₹${accepted.toLocaleString('en-IN')} (quantity or price mismatch)` });
    if (r2(earlier + b.taxable) > ordered * (1 + tol) + 0.5) issues.push({ kind: 'over_po', text: `Invoices on ${b.po_id} (₹${r2(earlier + b.taxable).toLocaleString('en-IN')}) exceed the PO value ₹${ordered.toLocaleString('en-IN')}` });
  }
  const dup = db.prepare('SELECT id, bill_no FROM supplier_bills WHERE vendor_id = ? AND id != ? AND ABS(total - ?) < 0.5 AND ABS(bill_date - ?) <= ?').get(b.vendor_id, b.id, b.total, b.bill_date, 3 * DAY);
  if (dup) issues.push({ kind: 'possible_duplicate', text: `Possible duplicate of invoice ${dup.bill_no} (same vendor, amount and date)` });
  return { issues, facts, checked_at: Date.now() };
}
function verifyBill(u, id, body = {}) {
  need(u, 'prepare_supplier_payments');
  const b = billRows(u, {}).find((x) => x.id === Number(id)); if (!b) fail(404, 'Supplier invoice not found');
  if (['approved', 'rejected'].includes(b.verify_status)) fail(409, `This invoice is already ${b.verify_status}`);
  const m = matchBill(b);
  const discrepancy = txt(body.discrepancy, 500);
  if (discrepancy) m.issues.push({ kind: 'manual', text: discrepancy });
  const status = m.issues.length ? 'mismatch' : 'matched';
  db.prepare('UPDATE supplier_bills SET verify_status = ?, match_json = ?, verified_by = ?, verified_at = ?, verify_note = ? WHERE id = ?').run(status, JSON.stringify(m), u.id, Date.now(), txt(body.note, 500) || null, b.id);
  audit(u, status === 'matched' ? 'supplier_invoice_matched' : 'supplier_invoice_mismatch', 'vendor', b.vendor_id, { bill_id: b.id, bill_no: b.bill_no, issues: m.issues.map((i) => i.kind) });
  if (status === 'matched') ring(holders('approve_supplier_payments', u.id), `billok:${b.id}`, `Supplier invoice to approve: ${b.vendor_name} ${b.bill_no}`, `Matched with the PO and goods receipt. ₹${r2(b.total).toLocaleString('en-IN')}.`);
  return billRows(u, {}).find((x) => x.id === b.id);
}
function forwardBill(u, id, body = {}) {
  need(u, 'prepare_supplier_payments');
  const b = billRows(u, {}).find((x) => x.id === Number(id)); if (!b) fail(404, 'Supplier invoice not found');
  if (b.verify_status !== 'mismatch') fail(409, 'Only a mismatched invoice is sent for clarification');
  const note = txt(body.note, 500); if (note.length < 5) fail(400, 'Write what needs clarifying');
  db.prepare("UPDATE supplier_bills SET verify_status = 'clarification', clarification_note = ? WHERE id = ?").run(note, b.id);
  const po = b.po_id ? db.prepare('SELECT created_by FROM purchase_orders WHERE id = ?').get(b.po_id) : null;
  const purchase = db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'purchase_stores'").all().map((r) => r.id);
  ring([...purchase, po && po.created_by], `billq:${b.id}:${Date.now()}`, `Clarify supplier invoice ${b.vendor_name} ${b.bill_no}`, `${note}${b.po_id ? ` (PO ${b.po_id})` : ''}`);
  audit(u, 'supplier_invoice_clarification', 'vendor', b.vendor_id, { bill_id: b.id, note });
  return billRows(u, {}).find((x) => x.id === b.id);
}
function decideBill(u, id, body = {}) {
  need(u, 'approve_supplier_payments');
  const b = billRows(u, {}).find((x) => x.id === Number(id)); if (!b) fail(404, 'Supplier invoice not found');
  if (!['approve', 'reject'].includes(body.decision)) fail(400, 'Decision must be approve or reject');
  if (['approved', 'rejected'].includes(b.verify_status)) fail(409, `This invoice is already ${b.verify_status}`);
  if (body.decision === 'approve' && b.verify_status !== 'matched') {
    // Never auto-approved on a mismatch. Only the Super Admin may override, with a reason, and it is audited.
    if (!(u.tier === 'super_admin' && ['mismatch', 'clarification'].includes(b.verify_status) && txt(body.reason, 500).length >= 10)) fail(409, b.verify_status === 'pending' ? 'Verify the invoice against the PO and goods receipt first' : 'This invoice does not match the PO / goods receipt; resolve it and verify again', 'BILL_NOT_MATCHED');
    audit(u, 'finance_override', 'vendor', b.vendor_id, { bill_id: b.id, verify_status: b.verify_status, reason: txt(body.reason, 500) });
  }
  if (Number(b.verified_by_id) === Number(u.id) && u.tier !== 'super_admin') fail(403, 'The person who verified the invoice does not approve it', 'FIN_SELF_APPROVAL');
  const out = decideItem(u, 'supplier_bill', { table: 'supplier_bills', id: b.id, ref: `BILL-${b.id}`, amount: b.total, preparer: b.created_by_id, state: b.vendor_state, status: b.verify_status, pendingStatus: b.verify_status, escalatedTo: b.escalated_to, title: `${b.vendor_name} ${b.bill_no}` }, body);
  if (out === 'escalated') return { escalated: true, bill: billRows(u, {}).find((x) => x.id === b.id) };
  db.prepare('UPDATE supplier_bills SET verify_status = ?, approved_by = ?, approved_at = ? WHERE id = ?').run(out, u.id, Date.now(), b.id);
  audit(u, `supplier_invoice_${out}`, 'vendor', b.vendor_id, { bill_id: b.id, note: txt(body.note, 500) || null });
  return { escalated: false, bill: billRows(u, {}).find((x) => x.id === b.id) };
}

/* ------------------------------------------------------------------ supplier payment requests */
function requestRows(u) {
  const nm = names(); const bills = new Map(billRows(u, {}).map((b) => [b.id, b]));
  return db.prepare('SELECT * FROM fin_payment_requests ORDER BY prepared_at DESC').all().map((r) => { const b = bills.get(r.bill_id) || {}; return { ...r, vendor_name: b.vendor_name, vendor_id: b.vendor_id, bill_no: b.bill_no, po_id: b.po_id, bill_total: b.payable, bill_paid: b.paid, bill_balance: b.balance, due_date: b.due_date, vendor_state: b.vendor_state,
    prepared_by_name: nm.get(r.prepared_by) || null, approved_by_name: nm.get(r.approved_by) || null, executed_by_name: nm.get(r.executed_by) || null, escalated_to_name: nm.get(r.escalated_to) || null,
    can_approve: r.status === 'prepared' && has(u, 'approve_supplier_payments') && Number(r.prepared_by) !== Number(u.id) && (!r.escalated_to || Number(r.escalated_to) === Number(u.id) || u.tier === 'super_admin'),
    can_execute: r.status === 'approved' && has(u, 'execute_payments') }; });
}
function vendorBank(u, vendorId) {
  const v = db.prepare('SELECT bank_name, bank_account, bank_ifsc FROM vendors WHERE id = ?').get(vendorId);
  if (!v) return null;
  if (has(u, 'view_bank')) return { bank_name: v.bank_name, account: v.bank_account, ifsc: v.bank_ifsc, masked: false };
  return { bank_name: v.bank_name, account: v.bank_account ? `XXXX${String(v.bank_account).slice(-4)}` : null, ifsc: null, masked: true };
}
function supplierPayments(u, q = {}) {
  guard(u); if (!(has(u, 'prepare_supplier_payments') || has(u, 'approve_supplier_payments') || has(u, 'execute_payments'))) need(u, 'prepare_supplier_payments');
  const list = requestRows(u).filter((r) => (!q.status || r.status === q.status) && matchText(r.vendor_name, q.vendor));
  const payable = billRows(u, q).filter((b) => b.balance > 0.005).map((b) => ({ ...b, can_request: b.verify_status === 'approved' && has(u, 'prepare_supplier_payments') && b.balance - b.requested > 0.005 }));
  return { requests: list, payable, due_7_days: r2(payable.filter((b) => b.due_date && b.due_date < Date.now() + 7 * DAY).reduce((s, b) => s + b.balance, 0)), can_prepare: has(u, 'prepare_supplier_payments'), can_execute: has(u, 'execute_payments'), can_view_bank: has(u, 'view_bank') };
}
function prepareRequest(u, body = {}) {
  need(u, 'prepare_supplier_payments');
  const b = billRows(u, {}).find((x) => x.id === Number(body.bill_id)); if (!b) fail(404, 'Supplier invoice not found');
  if (b.verify_status !== 'approved') fail(409, 'A payment is requested only for an approved supplier invoice', 'BILL_NOT_APPROVED');
  const amount = r2(body.amount); if (!(amount > 0)) fail(400, 'Enter the amount to pay');
  if (amount > r2(b.balance - b.requested) + 0.005) fail(400, `Only ₹${r2(Math.max(0, b.balance - b.requested)).toLocaleString('en-IN')} is left to request on this invoice`, 'EXCEEDS_BALANCE');
  const planned = body.planned_date ? dateMs(body.planned_date) : null; if (Number.isNaN(planned)) fail(400, 'Planned date is not valid');
  const no = nextNo('fin_payment_requests', 'request_no', 'PRQ-');
  const id = db.prepare('INSERT INTO fin_payment_requests (request_no, bill_id, amount, planned_date, note, status, prepared_by, prepared_at) VALUES (?,?,?,?,?,?,?,?)').run(no, b.id, amount, planned, txt(body.note, 500) || null, 'prepared', u.id, Date.now()).lastInsertRowid;
  audit(u, 'supplier_payment_prepared', 'fin_payment_request', no, { bill_id: b.id, amount });
  ring(holders('approve_supplier_payments', u.id), `prq:${id}`, `Supplier payment to approve: ${no}`, `${b.vendor_name} ${b.bill_no}: ₹${amount.toLocaleString('en-IN')}.`);
  return requestRows(u).find((r) => r.id === Number(id));
}
function decideRequest(u, id, body = {}) {
  guard(u);
  const r = requestRows(u).find((x) => x.id === Number(id)); if (!r) fail(404, 'Payment request not found');
  const out = decideItem(u, 'supplier_payment', { table: 'fin_payment_requests', id: r.id, ref: r.request_no, amount: r.amount, preparer: r.prepared_by, state: r.vendor_state, escalatedTo: r.escalated_to, status: r.status, pendingStatus: 'prepared', title: `${r.request_no} ${r.vendor_name}` }, body);
  if (out !== 'escalated') {
    db.prepare('UPDATE fin_payment_requests SET status = ?, approved_by = ?, approved_at = ?, decision_note = ? WHERE id = ?').run(out, u.id, Date.now(), txt(body.note, 500) || null, r.id);
    audit(u, `supplier_payment_${out}`, 'fin_payment_request', r.request_no, { amount: r.amount });
    if (out === 'approved') ring(holders('execute_payments', u.id), `prqa:${r.id}`, `Approved supplier payment to make: ${r.request_no}`, `${r.vendor_name}: ₹${r2(r.amount).toLocaleString('en-IN')}. Record the bank reference after paying.`);
    ring([r.prepared_by], `prqd:${r.id}`, `Payment request ${r.request_no} ${out}`, txt(body.note, 300) || `₹${r2(r.amount).toLocaleString('en-IN')}`);
  }
  return { result: out, request: requestRows(u).find((x) => x.id === r.id) };
}
function executeRequest(u, id, body = {}) {
  need(u, 'execute_payments'); privileged(u);
  const r = requestRows(u).find((x) => x.id === Number(id)); if (!r) fail(404, 'Payment request not found');
  if (r.status !== 'approved') fail(409, 'Only an approved payment request is paid', 'NOT_APPROVED');
  const ref = txt(body.reference, 40); if (!REF.test(ref)) fail(400, 'Enter the UTR / cheque number of the payment', 'REFERENCE_REQUIRED');
  if (db.prepare('SELECT id FROM supplier_payments WHERE LOWER(reference) = LOWER(?)').get(ref)) fail(409, 'This payment reference is already recorded', 'DUPLICATE_REFERENCE');
  if (r.amount > r.bill_balance + 0.005) fail(409, 'The invoice balance is now lower than this request; prepare a new request', 'EXCEEDS_BALANCE');
  const paidOn = body.paid_on ? dateMs(body.paid_on) : Date.now(); if (!paidOn || Number.isNaN(paidOn)) fail(400, 'Payment date is not valid');
  db.transaction(() => {
    const pid = db.prepare('INSERT INTO supplier_payments (bill_id, amount, paid_on, reference, recorded_by, created_at) VALUES (?,?,?,?,?,?)').run(r.bill_id, r.amount, paidOn, ref, u.id, Date.now()).lastInsertRowid;
    db.prepare("UPDATE fin_payment_requests SET status = 'paid', executed_by = ?, executed_at = ?, reference = ?, payment_id = ? WHERE id = ?").run(u.id, Date.now(), ref, pid, r.id);
    db.prepare('UPDATE supplier_bills SET status = ? WHERE id = ?').run(r.amount + r.bill_paid >= r.bill_total - 0.005 ? 'paid' : 'part_paid', r.bill_id);
  }).immediate();
  audit(u, 'supplier_payment_executed', 'fin_payment_request', r.request_no, { amount: r.amount, reference: ref, bill_id: r.bill_id });
  return requestRows(u).find((x) => x.id === r.id);
}
function requestBank(u, id) {
  need(u, 'view_bank'); privileged(u);
  const r = requestRows(u).find((x) => x.id === Number(id)); if (!r) fail(404, 'Payment request not found');
  audit(u, 'vendor_bank_details_viewed', 'vendor', r.vendor_id, { request: r.request_no });
  return vendorBank(u, r.vendor_id);
}

/* ------------------------------------------------------------------ credit notes, debit notes, refunds */
function adjustments(u) {
  guard(u);
  const nm = names(); const invs = new Map(invoiceRows(u, {}).map((i) => [i.id, i]));
  const bills = new Map(billRows(u, {}).map((b) => [b.id, b]));
  const cn = db.prepare('SELECT c.*, i.invoice_no, i.customer_name, i.order_id FROM credit_notes c JOIN invoices i ON i.id = c.invoice_id ORDER BY c.requested_at DESC').all()
    .filter((c) => invs.has(c.invoice_id)).map((c) => ({ ...c, requested_by_name: nm.get(c.requested_by) || null, decided_by_name: nm.get(c.decided_by) || null, escalated_to_name: nm.get(c.escalated_to) || null }));
  const dn = db.prepare('SELECT * FROM fin_debit_notes ORDER BY requested_at DESC').all().filter((d) => (d.against === 'invoice' ? invs.has(d.ref_id) : true))
    .map((d) => ({ ...d, ref_label: d.against === 'invoice' ? (invs.get(d.ref_id) || {}).invoice_no : `${(bills.get(d.ref_id) || {}).vendor_name || ''} ${(bills.get(d.ref_id) || {}).bill_no || ''}`.trim(), requested_by_name: nm.get(d.requested_by) || null, decided_by_name: nm.get(d.decided_by) || null, escalated_to_name: nm.get(d.escalated_to) || null }));
  const rf = db.prepare('SELECT r.*, l.company, l.name AS lead_name, l.state AS lead_state FROM refunds r JOIN orders o ON o.id = r.order_id LEFT JOIN leads l ON l.id = o.lead_id ORDER BY r.requested_at DESC').all()
    .filter((r) => inScope(u, r.lead_state)).map((r) => ({ ...r, party: r.company || r.lead_name, party_type: 'customer', requested_by_name: nm.get(r.requested_by) || null, decided_by_name: nm.get(r.decided_by) || null, escalated_to_name: nm.get(r.escalated_to) || null,
      original_payments: db.prepare('SELECT reference_number, amount, payment_date FROM order_payments WHERE order_id = ?').all(r.order_id) }));
  const vr = db.prepare('SELECT r.*, v.name AS vendor_name FROM fin_vendor_refunds r LEFT JOIN vendors v ON v.id = r.vendor_id ORDER BY r.requested_at DESC').all()
    .map((r) => ({ ...r, party: r.vendor_name, party_type: 'vendor', bill_no: (bills.get(r.bill_id) || {}).bill_no || null, requested_by_name: nm.get(r.requested_by) || null, decided_by_name: nm.get(r.decided_by) || null, escalated_to_name: nm.get(r.escalated_to) || null }));
  return { credit_notes: cn, debit_notes: dn, customer_refunds: rf, vendor_refunds: vr, me: u.id,
    can: { credit: books.mayUse(u) && has(u, 'create_invoices'), debit: has(u, 'create_invoices') || has(u, 'prepare_supplier_payments'), refund: books.mayUse(u) && has(u, 'record_receipts'), approve_adjustments: has(u, 'post_adjustments'), approve_refunds: has(u, 'approve_refunds'), execute: has(u, 'execute_payments') },
    invoices: [...invs.values()].filter((i) => i.invoice_status === 'issued').map((i) => ({ id: i.id, invoice_no: i.invoice_no, customer: i.customer, taxable: i.taxable })),
    bills: [...bills.values()].map((b) => ({ id: b.id, label: `${b.vendor_name} ${b.bill_no}`, taxable: b.taxable, vendor_id: b.vendor_id, paid: b.paid })) };
}
function requestCreditNote(u, body = {}) { need(u, 'create_invoices'); books.requestCreditNote(u, body); const c = db.prepare('SELECT id FROM credit_notes ORDER BY id DESC LIMIT 1').get(); audit(u, 'finance_credit_note_prepared', 'credit_note', c.id, {}); return adjustments(u); }
function decideCreditNote(u, id, body = {}) {
  guard(u);
  const c = db.prepare('SELECT c.*, i.customer_state, i.invoice_no FROM credit_notes c JOIN invoices i ON i.id = c.invoice_id WHERE c.id = ?').get(Number(id)); if (!c) fail(404, 'Credit note not found');
  if (!inScope(u, c.customer_state)) fail(404, 'Credit note not found');
  const out = decideItem(u, 'credit_note', { table: 'credit_notes', id: c.id, ref: `CN-${c.id}`, amount: c.total, preparer: c.requested_by, state: c.customer_state, escalatedTo: c.escalated_to, status: c.status, title: `Credit note on ${c.invoice_no}` }, body);
  if (out !== 'escalated') books.decideCreditNote(u, c.id, { decision: out === 'approved' ? 'approve' : 'reject', note: txt(body.note || body.reason, 500) }, { authorised: true });
  return { result: out, ...adjustments(u) };
}
function requestDebitNote(u, body = {}) {
  guard(u);
  const against = body.against === 'supplier_bill' ? 'supplier_bill' : 'invoice';
  need(u, against === 'invoice' ? 'create_invoices' : 'prepare_supplier_payments');
  let src; let party;
  if (against === 'invoice') { src = invoiceRows(u, {}).find((i) => i.id === Number(body.ref_id) && i.invoice_status === 'issued'); if (!src) fail(404, 'Issued invoice not found'); party = src.customer; }
  else { src = billRows(u, {}).find((b) => b.id === Number(body.ref_id)); if (!src) fail(404, 'Supplier invoice not found'); party = src.vendor_name; }
  const taxable = r2(body.taxable); if (!(taxable > 0)) fail(400, 'Enter the taxable amount');
  if (against === 'supplier_bill') { const used = r2(db.prepare("SELECT COALESCE(SUM(taxable),0) AS t FROM fin_debit_notes WHERE against = 'supplier_bill' AND ref_id = ? AND status IN ('pending','approved')").get(src.id).t); if (taxable > r2(src.taxable - used) + 0.005) fail(400, `A debit note cannot exceed the invoice's remaining taxable value (₹${r2(src.taxable - used).toLocaleString('en-IN')})`); }
  const reason = txt(body.reason, 500); if (reason.length < 5) fail(400, 'Give the reason (at least 5 characters)');
  const ratio = src.taxable > 0 ? taxable / src.taxable : 0;
  const cgst = r2(src.cgst * ratio); const sgst = r2(src.sgst * ratio); const igst = r2(src.igst * ratio);
  const id = db.prepare('INSERT INTO fin_debit_notes (against, ref_id, party, taxable, cgst, sgst, igst, total, reason, status, requested_by, requested_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(against, src.id, party, taxable, cgst, sgst, igst, r2(taxable + cgst + sgst + igst), reason, 'pending', u.id, Date.now()).lastInsertRowid;
  audit(u, 'debit_note_prepared', 'fin_debit_note', id, { against, ref_id: src.id, taxable, reason });
  ring(holders('post_adjustments', u.id), `dn:${id}`, `Debit note to approve: ${party}`, `₹${taxable.toLocaleString('en-IN')} + GST. ${reason}`);
  return adjustments(u);
}
function decideDebitNote(u, id, body = {}) {
  guard(u);
  const d = db.prepare('SELECT * FROM fin_debit_notes WHERE id = ?').get(Number(id)); if (!d) fail(404, 'Debit note not found');
  const state = d.against === 'invoice' ? (db.prepare('SELECT customer_state FROM invoices WHERE id = ?').get(d.ref_id) || {}).customer_state : null;
  const out = decideItem(u, 'debit_note', { table: 'fin_debit_notes', id: d.id, ref: `DN-${d.id}`, amount: d.total, preparer: d.requested_by, state, escalatedTo: d.escalated_to, status: d.status, title: `Debit note ${d.party}` }, body);
  if (out !== 'escalated') {
    const no = out === 'approved' ? nextNo('fin_debit_notes', 'dn_no', `DN/${fyOf(Date.now())}/`) : null;
    db.prepare('UPDATE fin_debit_notes SET status = ?, dn_no = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ?').run(out, no, u.id, Date.now(), txt(body.note || body.reason, 500) || null, d.id);
    audit(u, `debit_note_${out}`, 'fin_debit_note', d.id, { dn_no: no });
  }
  return { result: out, ...adjustments(u) };
}
function requestRefund(u, body = {}) {
  guard(u);
  if (body.party_type === 'vendor') {
    need(u, 'prepare_supplier_payments');
    const v = db.prepare('SELECT * FROM vendors WHERE id = ?').get(String(body.vendor_id || '')); if (!v) fail(400, 'Choose the vendor');
    const b = body.bill_id ? billRows(u, {}).find((x) => x.id === Number(body.bill_id) && x.vendor_id === v.id) : null;
    if (body.bill_id && !b) fail(400, 'That invoice is not from this vendor');
    const amount = r2(body.amount); if (!(amount > 0)) fail(400, 'Enter the refund amount');
    if (b) { const already = r2(db.prepare("SELECT COALESCE(SUM(amount),0) AS t FROM fin_vendor_refunds WHERE bill_id = ? AND status IN ('pending','approved','received')").get(b.id).t); if (amount > r2(b.paid - already) + 0.005) fail(400, `A vendor refund cannot exceed what was paid on the invoice less refunds already raised (₹${r2(b.paid - already).toLocaleString('en-IN')})`, 'REFUND_EXCEEDS_PAID'); }
    const reason = txt(body.reason, 500); if (reason.length < 5) fail(400, 'Give the reason (at least 5 characters)');
    const id = db.prepare('INSERT INTO fin_vendor_refunds (vendor_id, bill_id, original_reference, amount, reason, status, requested_by, requested_at) VALUES (?,?,?,?,?,?,?,?)').run(v.id, b ? b.id : null, txt(body.original_reference, 60) || null, amount, reason, 'pending', u.id, Date.now()).lastInsertRowid;
    audit(u, 'vendor_refund_requested', 'vendor', v.id, { refund_id: id, amount, reason });
    ring(holders('approve_refunds', u.id), `vrf:${id}`, `Vendor refund to approve: ${v.name}`, `₹${amount.toLocaleString('en-IN')}. ${reason}`);
    return adjustments(u);
  }
  need(u, 'record_receipts');
  const o = orderCtx(body.order_id); if (!o || !inScope(u, o.lead_state)) fail(404, 'Order not found');
  books.requestRefund(u, body);
  const r = db.prepare('SELECT id, amount FROM refunds ORDER BY id DESC LIMIT 1').get();
  ring(holders('approve_refunds', u.id), `crf:${r.id}`, `Customer refund to approve: order ${o.id}`, `₹${r2(r.amount).toLocaleString('en-IN')}. ${txt(body.reason, 200)}`, o.lead_id);
  return adjustments(u);
}
function decideRefund(u, kind, id, body = {}) {
  guard(u);
  if (kind === 'vendor') {
    const r = db.prepare('SELECT r.*, v.state AS vstate, v.name AS vname FROM fin_vendor_refunds r LEFT JOIN vendors v ON v.id = r.vendor_id WHERE r.id = ?').get(Number(id)); if (!r) fail(404, 'Refund not found');
    if (body.decision === 'received') {
      need(u, 'verify_payments');
      if (r.status !== 'approved') fail(409, 'Only an approved vendor refund is recorded as received');
      const ref = txt(body.reference, 40); if (!REF.test(ref)) fail(400, 'Enter the bank reference of the money received');
      db.prepare("UPDATE fin_vendor_refunds SET status = 'received', received_reference = ?, received_on = ?, received_by = ? WHERE id = ?").run(ref, dateMs(body.received_on) || Date.now(), u.id, r.id);
      audit(u, 'vendor_refund_received', 'vendor', r.vendor_id, { refund_id: r.id, reference: ref });
      return { result: 'received', ...adjustments(u) };
    }
    const out = decideItem(u, 'vendor_refund', { table: 'fin_vendor_refunds', id: r.id, ref: `VRF-${r.id}`, amount: r.amount, preparer: r.requested_by, state: r.vstate, escalatedTo: r.escalated_to, status: r.status, title: `Vendor refund ${r.vname}` }, body);
    if (out !== 'escalated') { db.prepare('UPDATE fin_vendor_refunds SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ?').run(out, u.id, Date.now(), txt(body.note || body.reason, 500) || null, r.id); audit(u, `vendor_refund_${out}`, 'vendor', r.vendor_id, { refund_id: r.id }); }
    return { result: out, ...adjustments(u) };
  }
  const r = db.prepare('SELECT r.*, l.state AS lead_state FROM refunds r JOIN orders o ON o.id = r.order_id LEFT JOIN leads l ON l.id = o.lead_id WHERE r.id = ?').get(Number(id)); if (!r || !inScope(u, r.lead_state)) fail(404, 'Refund not found');
  if (body.decision === 'paid') {
    need(u, 'execute_payments'); privileged(u);
    if (r.status !== 'approved') fail(409, 'Only an approved refund is paid', 'NOT_APPROVED');
    const ref = txt(body.reference, 40); if (!REF.test(ref)) fail(400, 'Enter the bank reference of the refund');
    db.prepare("UPDATE refunds SET status = 'paid', paid_reference = ?, paid_on = ?, paid_recorded_by = ? WHERE id = ?").run(ref, dateMs(body.paid_on) || Date.now(), u.id, r.id);
    audit(u, 'refund_paid_recorded', 'order', r.order_id, { refund_id: r.id, reference: ref, via: 'finance' });
    return { result: 'paid', ...adjustments(u) };
  }
  const out = decideItem(u, 'customer_refund', { table: 'refunds', id: r.id, ref: `RF-${r.id}`, amount: r.amount, preparer: r.requested_by, state: r.lead_state, escalatedTo: r.escalated_to, status: r.status, title: `Refund on order ${r.order_id}` }, body);
  if (out !== 'escalated') books.decideRefund(u, r.id, { decision: out === 'approved' ? 'approve' : 'reject', note: txt(body.note || body.reason, 500) }, { authorised: true });
  return { result: out, ...adjustments(u) };
}

/* ------------------------------------------------------------------ expenses */
function expenses(u, q = {}) {
  need(u, 'manage_expenses');
  const p = period({ period: 'all', ...q }); const nm = names();
  const rows = db.prepare('SELECT fe.*, u.name AS employee_name, u.employee_code, u.department, u.state AS emp_state, u.branch AS emp_branch FROM field_expenses fe JOIN users u ON u.id = fe.user_id ORDER BY fe.created_at DESC').all()
    .filter((e) => inScope(u, e.emp_state) && inP(dateMs(e.visit_date) || e.created_at, p) && (!q.state || low(e.emp_state) === low(q.state)) && (!q.branch || low(e.emp_branch) === low(q.branch)))
    .map((e) => ({ id: e.id, employee: e.employee_name, employee_id: e.employee_code || `#${e.user_id}`, user_id: e.user_id, department: e.department || null, category: e.category, expense_date: e.visit_date, amount: r2(e.amount), payment_amount: e.payment_amount == null ? (e.payment_status === 'paid' ? r2(e.amount) : null) : r2(e.payment_amount), advance_id: e.advance_id || null, purpose: e.notes, branch: e.emp_branch, state: e.emp_state,
      lead_id: e.lead_id, has_receipt: !!e.receipt_path, status: e.status, approved_by: nm.get(e.approved_by) || null, verified: !!e.fin_verified_at, verified_by: nm.get(e.fin_verified_by) || null, fin_note: e.fin_note,
      payment_status: e.payment_status || (e.status === 'approved' ? 'unpaid' : null), payment_ref: e.payment_ref, paid_at: e.paid_at, escalated_to: e.escalated_to || null,
      own: Number(e.user_id) === Number(u.id) }))
    .filter((e) => !q.status || e.status === q.status || e.payment_status === q.status || (q.status === 'open' && (e.status === 'pending' || (e.status === 'approved' && e.payment_status !== 'paid'))));
  const linked = new Set();
  for (const e of rows) {
    if (!e.advance_id || e.status !== 'approved' || e.payment_status === 'paid') continue;
    if (linked.has(String(e.advance_id))) { e.settlement_due = 0; continue; }
    linked.add(String(e.advance_id));
    e.settlement_due = expenseSettlementPreview(e.id).amount_due;
  }
  return { expenses: rows, totals: { pending: rows.filter((e) => e.status === 'pending').length, approved_unpaid: r2(rows.filter((e) => e.status === 'approved' && e.payment_status !== 'paid').reduce((s, e) => s + (e.advance_id ? Number(e.settlement_due || 0) : e.amount), 0)) },
    note: 'Claims are approved by the Sales Head / Super Admin (Expenses screen) or by an approver the Super Admin set in the finance approval matrix. Accounts verifies the bill and pays approved claims.' };
}
function expenseRow(u, id) { const e = expenses(u, { period: 'all' }).expenses.find((x) => String(x.id) === String(id)); if (!e) fail(404, 'Expense claim not found'); return e; }
function expenseSettlementPreview(id) {
  const claim = db.prepare('SELECT id, advance_id, amount FROM field_expenses WHERE id = ?').get(String(id));
  if (!claim || !claim.advance_id) return { linked: false, amount_due: claim ? r2(claim.amount) : 0 };
  const adv = db.prepare("SELECT id, amount, cancelled_at, kind FROM expense_advances WHERE id = ?").get(claim.advance_id);
  if (!adv || adv.kind !== 'advance' || adv.cancelled_at) fail(409, 'The linked trip advance is unavailable; ask Accounts to review this claim');
  const adjustment = db.prepare(`SELECT
    COALESCE(SUM(CASE WHEN kind = 'settlement' AND cancelled_at IS NULL THEN amount ELSE 0 END),0) AS extra_paid,
    COALESCE(SUM(CASE WHEN kind = 'returned' AND cancelled_at IS NULL THEN amount ELSE 0 END),0) AS returned
    FROM expense_advances WHERE related_advance_id = ?`).get(adv.id);
  const trip_funding = r2(Number(adv.amount || 0) + Number(adjustment.extra_paid || 0) - Number(adjustment.returned || 0));
  const group = db.prepare("SELECT id, amount, status, fin_verified_at, payment_status FROM field_expenses WHERE advance_id = ? AND status NOT IN ('rejected', 'cancelled') ORDER BY visit_date, created_at, id").all(claim.advance_id);
  const expense_total = r2(group.reduce((s, x) => s + (['approved', 'paid', 'reimbursed'].includes(x.status) ? Number(x.amount || 0) : 0), 0));
  const pending_count = group.filter((x) => !['approved', 'paid', 'reimbursed'].includes(x.status)).length;
  const unverified_count = group.filter((x) => ['approved', 'paid', 'reimbursed'].includes(x.status) && !x.fin_verified_at).length;
  const already_paid = group.some((x) => x.payment_status === 'paid');
  return { linked: true, advance_id: adv.id, advance_amount: r2(adv.amount), trip_funding, expense_total,
    amount_due: r2(Math.max(0, expense_total - trip_funding)), pending_count, unverified_count, already_paid,
    claim_count: group.length, settlement_ready: pending_count === 0 && unverified_count === 0 && !already_paid };
}
function verifyExpense(u, id, body = {}) {
  need(u, 'manage_expenses');
  const e = expenseRow(u, id);
  if (e.own) fail(403, 'You cannot verify your own expense claim', 'FIN_SELF_APPROVAL');
  if (!['pending', 'approved'].includes(e.status)) fail(409, `This claim is ${e.status}`);
  const note = txt(body.note, 500);
  db.prepare('UPDATE field_expenses SET fin_verified_by = ?, fin_verified_at = ?, fin_note = ? WHERE id = ?').run(u.id, Date.now(), note || null, e.id);
  audit(u, 'expense_verified_by_accounts', 'field_expenses', e.id, { amount: e.amount, note: note || null });
  return expenseRow(u, id);
}
function decideExpense(u, id, body = {}) {
  guard(u);
  const e = expenseRow(u, id);
  const out = decideItem(u, 'expense', { table: 'field_expenses', id: e.id, ref: `EXP-${e.id}`, amount: e.amount, preparer: e.user_id, state: e.state, branch: e.branch, escalatedTo: e.escalated_to, status: e.status, title: `Expense ${e.employee} ${e.category}` }, body);
  if (out !== 'escalated') {
    db.prepare('UPDATE field_expenses SET status = ?, approved_by = ?, approved_at = ? WHERE id = ?').run(out, u.id, Date.now(), e.id);
    audit(u, `expense_${out}`, 'field_expenses', e.id, { amount: e.amount, via: 'finance_matrix', note: txt(body.note || body.reason, 500) || null });
    ring([e.user_id], `expd:${e.id}:${out}`, `Expense ${e.id} ${out}`, `Your ${e.category || 'expense'} claim of ₹${e.amount.toLocaleString('en-IN')} was ${out} by ${u.name}.`);
  }
  return { result: out, expense: expenseRow(u, id) };
}
function payExpense(u, id, body = {}) {
  need(u, 'manage_expenses');
  const e = expenseRow(u, id);
  if (e.own) fail(403, 'You cannot pay your own expense claim', 'FIN_SELF_APPROVAL');
  if (e.status !== 'approved') fail(409, 'Only an approved claim is paid', 'NOT_APPROVED');
  if (e.payment_status === 'paid') fail(409, 'This claim is already settled');
  const ref = txt(body.reference, 40);
  if (!e.advance_id) {
    if (!REF.test(ref)) fail(400, 'Enter the payment reference (UTR / voucher number)');
    db.prepare("UPDATE field_expenses SET payment_status = 'paid', payment_amount = amount, paid_by = ?, paid_at = ?, payment_ref = ? WHERE id = ?").run(u.id, dateMs(body.paid_on) || Date.now(), ref, e.id);
    audit(u, 'expense_paid', 'field_expenses', e.id, { amount: e.amount, payment_amount: e.amount, reference: ref });
    ring([e.user_id], `expp:${e.id}`, `Expense ${e.id} paid`, `₹${e.amount.toLocaleString('en-IN')} paid (ref ${ref}).`);
    return expenseRow(u, id);
  }
  const preview = expenseSettlementPreview(e.id);
  if (preview.already_paid) fail(409, 'This field-visit advance has already been settled');
  if (preview.pending_count) fail(409, 'Approve or reject every claim for this visit before settling its advance');
  if (preview.unverified_count) fail(409, 'Accounts must verify every approved bill for this visit before settlement');
  if (preview.amount_due > 0 && !REF.test(ref)) fail(400, 'Enter the payment reference for the remaining balance');
  const paymentRef = preview.amount_due > 0 ? ref : `ADVANCE-SETTLED-${preview.advance_id}`;
  const paidAt = dateMs(body.paid_on) || Date.now();
  const group = db.prepare("SELECT id, user_id, amount, status, fin_verified_at, payment_status FROM field_expenses WHERE advance_id = ? AND status NOT IN ('rejected', 'cancelled') ORDER BY visit_date, created_at, id").all(preview.advance_id);
  const settle = db.transaction(() => {
    if (group.some((x) => !['approved', 'paid', 'reimbursed'].includes(x.status))) fail(409, 'A new claim is waiting for approval; settle this visit again after review');
    if (group.some((x) => !x.fin_verified_at)) fail(409, 'Accounts must verify every approved bill for this visit before settlement');
    if (group.some((x) => x.payment_status === 'paid')) fail(409, 'This field-visit advance has already been settled');
    if (group.length !== preview.claim_count) fail(409, 'A claim changed while this visit was being settled; refresh and try again');
    let remaining = preview.amount_due;
    for (const claim of group) {
      const disbursement = r2(Math.min(Number(claim.amount || 0), remaining)); remaining = r2(remaining - disbursement);
      db.prepare("UPDATE field_expenses SET payment_status = 'paid', payment_amount = ?, paid_by = ?, paid_at = ?, payment_ref = ? WHERE id = ? AND COALESCE(payment_status, '') != 'paid'")
        .run(disbursement, u.id, paidAt, paymentRef, claim.id);
      audit(u, disbursement > 0 ? 'expense_paid' : 'expense_settled_against_advance', 'field_expenses', claim.id,
        { amount: claim.amount, payment_amount: disbursement, advance_id: preview.advance_id, advance_amount: preview.advance_amount, trip_funding: preview.trip_funding, visit_expense_total: preview.expense_total, reference: paymentRef });
    }
    if (preview.amount_due > 0) {
      const advance = db.prepare('SELECT user_id FROM expense_advances WHERE id = ?').get(preview.advance_id);
      const settlementId = db.prepare(`INSERT INTO expense_advances
        (user_id, kind, amount, paid_on, method, reference, notes, related_advance_id, recorded_by, created_at)
        VALUES (?, 'settlement', ?, ?, 'Finance payment', ?, ?, ?, ?, ?)`)
        .run(advance.user_id, preview.amount_due, istDay(paidAt), paymentRef, `Finance settlement for field visit advance #${preview.advance_id}`, preview.advance_id, u.id, Date.now()).lastInsertRowid;
      audit(u, 'expense_advance_recorded', 'expense_advances', settlementId,
        { user_id: advance.user_id, kind: 'settlement', amount: preview.amount_due, paid_on: istDay(paidAt), related_advance_id: preview.advance_id, source: 'field_visit_expense_settlement' });
    }
  });
  settle();
  ring([e.user_id], `expp:advance:${preview.advance_id}`, `Field visit expense settlement completed`, preview.amount_due > 0
    ? `Approved expenses ₹${preview.expense_total.toLocaleString('en-IN')}; net trip funds ₹${preview.trip_funding.toLocaleString('en-IN')} applied; balance ₹${preview.amount_due.toLocaleString('en-IN')} paid (ref ${paymentRef}).`
    : `Approved expenses ₹${preview.expense_total.toLocaleString('en-IN')} are covered by ₹${preview.trip_funding.toLocaleString('en-IN')} net trip funds. No duplicate reimbursement was made.`);
  return expenseRow(u, id);
}

/* ------------------------------------------------------------------ bank reconciliation */
const mask = (n) => (n ? `XXXX${String(n).slice(-4)}` : '');
function bankAccounts(u) {
  guard(u); const full = has(u, 'view_bank');
  return db.prepare('SELECT * FROM fin_bank_accounts ORDER BY status, label').all().filter((a) => inScope(u, a.scope_state, a.scope_branch))
    .map((a) => ({ ...a, account_no: full ? a.account_no : mask(a.account_no), ifsc: full ? a.ifsc : null, masked: !full }));
}
function bankAccountForUser(u, id, activeOnly = false) {
  const a = db.prepare(`SELECT * FROM fin_bank_accounts WHERE id = ? ${activeOnly ? "AND status = 'active'" : ''}`).get(Number(id));
  if (!a || !inScope(u, a.scope_state, a.scope_branch)) fail(404, 'Bank account not found in your Finance scope');
  return a;
}
function addBankAccount(u, body = {}) {
  need(u, 'view_bank'); privileged(u);
  const label = txt(body.label, 60); const bank = txt(body.bank_name, 80); const acc = txt(body.account_no, 20).replace(/\s/g, '');
  if (label.length < 2 || bank.length < 2) fail(400, 'Enter a label and the bank name');
  if (!/^[0-9]{6,20}$/.test(acc)) fail(400, 'Account number: 6 to 20 digits');
  const ifsc = txt(body.ifsc, 11).toUpperCase(); if (ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) fail(400, 'IFSC must be 11 characters (e.g. HDFC0001234)');
  const scopeState = txt(body.scope_state, 80) || null; const scopeBranch = txt(body.scope_branch, 80) || null;
  if ((scopeState || scopeBranch) && !inScope(u, scopeState, scopeBranch)) fail(403, 'This bank account is outside your Finance scope');
  if (db.prepare('SELECT id FROM fin_bank_accounts WHERE account_no = ?').get(acc)) fail(409, 'This account is already added');
  const id = db.prepare('INSERT INTO fin_bank_accounts (label, bank_name, account_no, ifsc, branch, status, created_by, created_at, scope_state, scope_branch) VALUES (?,?,?,?,?,?,?,?,?,?)').run(label, bank, acc, ifsc || null, txt(body.branch, 80) || null, 'active', u.id, Date.now(), scopeState, scopeBranch).lastInsertRowid;
  audit(u, 'bank_account_added', 'fin_bank_account', id, { label, bank, account: mask(acc), scope_state: scopeState, scope_branch: scopeBranch });
  return bankAccounts(u);
}
function history(txnId, action, from, to, note, u) { db.prepare('INSERT INTO fin_recon_history (txn_id, action, from_status, to_status, note, by_user, at) VALUES (?,?,?,?,?,?,?)').run(txnId, action, from || null, to || null, note || null, u ? u.id : null, Date.now()); }
/** Find a CRM record with this reference. Returns { kind, id, amount } or null. */
function findByReference(direction, ref) {
  if (!ref) return null; const r = low(ref);
  if (direction === 'credit') {
    // One bank credit may carry a receipt split across several orders: the payments with that reference are added up.
    const ps = db.prepare('SELECT id, amount FROM order_payments WHERE LOWER(reference_number) = ? ORDER BY id').all(r);
    if (ps.length) return { kind: 'customer_payment', id: ps.map((p) => p.id).join(','), amount: r2(ps.reduce((a, p) => a + payAmt(p), 0)) };
    const vr = db.prepare('SELECT id, amount FROM fin_vendor_refunds WHERE LOWER(received_reference) = ?').get(r); if (vr) return { kind: 'vendor_refund', id: String(vr.id), amount: r2(vr.amount) };
    const pr = db.prepare("SELECT id, amount FROM payment_reports WHERE LOWER(reference_number) = ? AND status = 'pending'").get(r); if (pr) return { kind: 'unverified_payment', id: String(pr.id), amount: r2(pr.amount), uncertain: true };
    return null;
  }
  const sp = db.prepare('SELECT id, amount FROM supplier_payments WHERE LOWER(reference) = ?').get(r); if (sp) return { kind: 'supplier_payment', id: String(sp.id), amount: r2(sp.amount) };
  const rf = db.prepare('SELECT id, amount FROM refunds WHERE LOWER(paid_reference) = ?').get(r); if (rf) return { kind: 'customer_refund', id: String(rf.id), amount: r2(rf.amount) };
  const ex = db.prepare("SELECT id, COALESCE(payment_amount, amount) AS amount FROM field_expenses WHERE LOWER(payment_ref) = ? AND payment_status = 'paid' AND COALESCE(payment_amount, amount) > 0 ORDER BY id").all(r);
  if (ex.length) return { kind: 'expense', id: ex.map((x) => String(x.id)).join(','), amount: r2(ex.reduce((s, x) => s + Number(x.amount || 0), 0)) };
  return null;
}
function recordAmount(kind, id) {
  const q = { customer_payment: 'SELECT amount FROM order_payments WHERE id = ?', supplier_payment: 'SELECT amount FROM supplier_payments WHERE id = ?', customer_refund: "SELECT amount FROM refunds WHERE id = ? AND status = 'paid'",
    expense: "SELECT COALESCE(payment_amount, amount) AS amount FROM field_expenses WHERE id = ? AND payment_status = 'paid' AND COALESCE(payment_amount, amount) > 0", vendor_refund: "SELECT amount FROM fin_vendor_refunds WHERE id = ? AND status = 'received'" }[kind];
  if (!q) return null;
  if (kind === 'customer_payment' || kind === 'expense') { const ids = String(id).split(',').filter(Boolean); if (!ids.length) return null; let t = 0; for (const i of ids) { const row = db.prepare(q).get(kind === 'expense' ? i : Number(i)); if (!row) return null; t += payAmt(row); } return r2(t); }
  const row = db.prepare(q).get(kind === 'expense' ? String(id) : Number(id)); return row ? payAmt(row) : null;
}
function importBank(u, body = {}) {
  need(u, 'verify_payments');
  const acc = bankAccountForUser(u, body.account_id, true);
  let lines = Array.isArray(body.lines) ? body.lines : [];
  if (!lines.length && body.csv) lines = String(body.csv).split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !/^date\s*,/i.test(l)).map((l) => { const [date, amount, direction, reference, ...rest] = l.split(','); return { date, amount, direction, reference, narration: rest.join(',') }; });
  if (!lines.length) fail(400, 'Enter at least one statement line (date, amount, credit/debit, reference, narration)');
  if (lines.length > 500) fail(400, 'At most 500 lines per import');
  const batch = `B${Date.now().toString(36)}`; const out = { added: 0, duplicates: 0, suggested: 0, mismatches: 0, unmatched: 0, errors: [] };
  const ins = db.prepare('INSERT INTO fin_bank_txns (account_id, txn_date, amount, direction, reference, narration, batch, status, duplicate_of, match_kind, match_id, match_amount, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
  db.transaction(() => {
    lines.forEach((l, i) => {
      const d = dateMs(txt(l.date, 20)); const amt = r2(l.amount); const dir = low(l.direction).startsWith('d') ? 'debit' : low(l.direction).startsWith('c') ? 'credit' : null; const ref = txt(l.reference, 60);
      if (!d || Number.isNaN(d) || !(amt > 0) || !dir) { out.errors.push(`Line ${i + 1}: needs a date, a positive amount and credit/debit`); return; }
      const dup = db.prepare('SELECT id FROM fin_bank_txns WHERE account_id = ? AND amount = ? AND direction = ? AND ABS(txn_date - ?) < ? AND LOWER(COALESCE(reference,\'\')) = ?').get(acc.id, amt, dir, d, DAY, low(ref));
      let status = 'unmatched'; let m = null;
      if (dup) status = 'duplicate';
      else { m = findByReference(dir, ref); if (m) status = m.uncertain ? 'review' : Math.abs(m.amount - amt) < 0.01 ? 'suggested' : 'mismatch'; }
      const id = ins.run(acc.id, d, amt, dir, ref || null, txt(l.narration, 200) || null, batch, status, dup ? dup.id : null, m ? m.kind : null, m ? m.id : null, m ? m.amount : null, u.id, Date.now()).lastInsertRowid;
      history(id, 'imported', null, status, m ? `Reference matches ${m.kind} ${m.id}` : null, u);
      out.added++; if (status === 'duplicate') out.duplicates++; else if (status === 'suggested') out.suggested++; else if (status === 'mismatch') out.mismatches++; else if (status === 'unmatched') out.unmatched++;
    });
  }).immediate();
  audit(u, 'bank_statement_imported', 'fin_bank_account', acc.id, { batch, ...out, errors: out.errors.length });
  if (out.mismatches || out.unmatched) ring(holders('verify_payments', u.id), `bankimp:${batch}`, 'Bank statement: lines need matching', `${out.unmatched} unmatched, ${out.mismatches} amount mismatches, ${out.duplicates} duplicates in the import.`);
  return { ...out, batch, ...bank(u, {}) };
}
function bank(u, q = {}) {
  guard(u); if (!(has(u, 'verify_payments') || has(u, 'view_bank'))) need(u, 'verify_payments');
  const nm = names(); const accs = new Map(bankAccounts(u).map((a) => [a.id, a]));
  const txns = db.prepare('SELECT * FROM fin_bank_txns ORDER BY txn_date DESC, id DESC').all()
    .filter((t) => accs.has(t.account_id) && (!q.status || t.status === q.status || (q.status === 'pending' && !['reconciled', 'ignored'].includes(t.status))) && (!q.account_id || t.account_id === Number(q.account_id)))
    .map((t) => ({ ...t, account: (accs.get(t.account_id) || {}).label, account_no: (accs.get(t.account_id) || {}).account_no, matched_by_name: nm.get(t.matched_by) || null, reconciled_by_name: nm.get(t.reconciled_by) || null,
      can_reconcile: ['suggested', 'matched'].includes(t.status) && Math.abs(num(t.match_amount) - t.amount) < 0.01 && Number(t.matched_by) !== Number(u.id) && has(u, 'verify_payments') }));
  const count = (s) => txns.filter((t) => t.status === s).length;
  return { accounts: [...accs.values()], txns: txns.slice(0, 500), summary: { unmatched: count('unmatched'), suggested: count('suggested'), matched: count('matched'), mismatch: count('mismatch'), review: count('review'), duplicate: count('duplicate'), reconciled: count('reconciled') },
    can_import: has(u, 'verify_payments'), can_add_account: has(u, 'view_bank'), can_resolve_review: has(u, 'post_adjustments') || u.tier === 'super_admin' };
}
function bankAction(u, id, body = {}) {
  need(u, 'verify_payments');
  const t = db.prepare('SELECT * FROM fin_bank_txns WHERE id = ?').get(Number(id)); if (!t) fail(404, 'Bank line not found');
  bankAccountForUser(u, t.account_id);
  const note = txt(body.note, 500); const act = body.action;
  const set = (status, extra = {}) => { const cols = { status, ...extra }; db.prepare(`UPDATE fin_bank_txns SET ${Object.keys(cols).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(cols), t.id); history(t.id, act, t.status, status, note, u); };
  if (t.status === 'reconciled' && act !== 'remark') fail(409, 'This line is already reconciled');
  if (act === 'match') {
    const kind = txt(body.kind, 30); const rid = txt(body.record_id, 40);
    const amt = recordAmount(kind, rid); if (amt == null) fail(404, 'No such CRM payment record to match');
    const taken = db.prepare("SELECT id FROM fin_bank_txns WHERE match_kind = ? AND match_id = ? AND id != ? AND status IN ('matched','suggested','reconciled')").get(kind, rid, t.id);
    if (taken) fail(409, `That record is already matched to bank line ${taken.id}`, 'ALREADY_MATCHED');
    const status = Math.abs(amt - t.amount) < 0.01 ? 'matched' : 'mismatch';
    set(status, { match_kind: kind, match_id: rid, match_amount: amt, matched_by: u.id, matched_at: Date.now(), remarks: note || t.remarks });
    if (status === 'mismatch') ring(holders('verify_payments', u.id), `bankmm:${t.id}`, 'Bank amount mismatch', `Bank line ${t.id}: ₹${t.amount.toLocaleString('en-IN')} vs CRM ₹${amt.toLocaleString('en-IN')}.`);
  } else if (act === 'review') {
    if (note.length < 5) fail(400, 'Write why the match is uncertain');
    set('review', { remarks: note });
    ring([...holders('post_adjustments', u.id), ...superAdmins()], `bankrv:${t.id}`, 'Bank match to review', `Bank line ${t.id} (₹${t.amount.toLocaleString('en-IN')}): ${note}`);
  } else if (act === 'resolve') {
    if (!(has(u, 'post_adjustments') || u.tier === 'super_admin')) fail(403, 'A reviewer with the adjustments right resolves uncertain matches', 'FIN_RIGHT_MISSING');
    if (t.status !== 'review') fail(409, 'Only a line under review is resolved here');
    if (note.length < 5) fail(400, 'Write the review outcome');
    const confirm = body.outcome === 'confirm';
    if (confirm) { const amt = recordAmount(t.match_kind, t.match_id); if (amt == null || Math.abs(amt - t.amount) >= 0.01) fail(409, 'The matched record is not a verified payment of the same amount; match another record', 'MATCH_NOT_VERIFIED'); }
    set(confirm ? 'matched' : 'unmatched', confirm ? { matched_by: u.id, matched_at: Date.now(), remarks: note } : { match_kind: null, match_id: null, match_amount: null, matched_by: null, remarks: note });
  } else if (act === 'reconcile') {
    if (!['suggested', 'matched'].includes(t.status)) fail(409, 'Match the line to a CRM record first; uncertain or mismatched lines are never reconciled', 'NOT_MATCHED');
    const amt = recordAmount(t.match_kind, t.match_id);
    if (amt == null || Math.abs(amt - t.amount) >= 0.01) fail(409, 'Amounts differ or the CRM record is not verified', 'AMOUNT_MISMATCH');
    if (Number(t.matched_by) === Number(u.id)) fail(403, 'Someone other than the person who matched it confirms the reconciliation', 'FIN_SELF_VERIFY');
    set('reconciled', { reconciled_by: u.id, reconciled_at: Date.now(), remarks: note || t.remarks });
  } else if (act === 'unmatch') {
    set('unmatched', { match_kind: null, match_id: null, match_amount: null, matched_by: null, matched_at: null });
  } else if (act === 'ignore') {
    if (t.status !== 'duplicate' && note.length < 5) fail(400, 'Write why this line is ignored');
    set('ignored', { remarks: note || 'Duplicate statement line' });
  } else if (act === 'remark') {
    if (note.length < 3) fail(400, 'Write the remark');
    db.prepare('UPDATE fin_bank_txns SET remarks = ? WHERE id = ?').run(note, t.id); history(t.id, 'remark', t.status, t.status, note, u);
  } else fail(400, 'Unknown action');
  audit(u, `bank_line_${act}`, 'fin_bank_txn', t.id, { note: note || null });
  const nm = names();
  return { txn: db.prepare('SELECT * FROM fin_bank_txns WHERE id = ?').get(t.id), history: db.prepare('SELECT * FROM fin_recon_history WHERE txn_id = ? ORDER BY id').all(t.id).map((h) => ({ ...h, by_name: nm.get(h.by_user) || null })) };
}
function bankHistory(u, id) { need(u, 'verify_payments'); const t = db.prepare('SELECT account_id FROM fin_bank_txns WHERE id = ?').get(Number(id)); if (!t) fail(404, 'Bank line not found'); bankAccountForUser(u, t.account_id); const nm = names(); return db.prepare('SELECT * FROM fin_recon_history WHERE txn_id = ? ORDER BY id').all(Number(id)).map((h) => ({ ...h, by_name: nm.get(h.by_user) || null })); }
function bankCandidates(u, id) {
  need(u, 'verify_payments');
  const t = db.prepare('SELECT * FROM fin_bank_txns WHERE id = ?').get(Number(id)); if (!t) fail(404, 'Bank line not found');
  bankAccountForUser(u, t.account_id);
  const lo = t.txn_date - 10 * DAY; const hi = t.txn_date + 10 * DAY; const out = [];
  if (t.direction === 'credit') for (const p of db.prepare('SELECT id, order_id, amount, reference_number, payment_date, created_at FROM order_payments').all()) { const d = payDate(p); if (d >= lo && d <= hi && Math.abs(payAmt(p) - t.amount) < Math.max(1, t.amount * 0.1)) out.push({ kind: 'customer_payment', id: String(p.id), amount: payAmt(p), reference: p.reference_number, date: d, label: `Order ${p.order_id}` }); }
  else {
    for (const p of db.prepare('SELECT sp.id, sp.amount, sp.reference, sp.paid_on, b.bill_no FROM supplier_payments sp LEFT JOIN supplier_bills b ON b.id = sp.bill_id WHERE sp.paid_on BETWEEN ? AND ?').all(lo, hi)) out.push({ kind: 'supplier_payment', id: String(p.id), amount: r2(p.amount), reference: p.reference, date: p.paid_on, label: `Supplier invoice ${p.bill_no}` });
    for (const r of db.prepare("SELECT id, amount, paid_reference, paid_on, order_id FROM refunds WHERE status = 'paid' AND paid_on BETWEEN ? AND ?").all(lo, hi)) out.push({ kind: 'customer_refund', id: String(r.id), amount: r2(r.amount), reference: r.paid_reference, date: r.paid_on, label: `Refund on ${r.order_id}` });
    const exps = db.prepare("SELECT id, COALESCE(payment_amount, amount) AS amount, payment_ref, paid_at FROM field_expenses WHERE payment_status='paid' AND COALESCE(payment_amount, amount)>0 AND paid_at BETWEEN ? AND ? ORDER BY payment_ref,id").all(lo, hi);
    const byRef = new Map();
    for (const x of exps) { const key = low(x.payment_ref || `claim-${x.id}`); const g = byRef.get(key) || { ids: [], amount: 0, reference: x.payment_ref, date: x.paid_at }; g.ids.push(String(x.id)); g.amount = r2(g.amount + Number(x.amount || 0)); byRef.set(key, g); }
    for (const g of byRef.values()) out.push({ kind: 'expense', id: g.ids.join(','), amount: g.amount, reference: g.reference, date: g.date, label: `Field visit expense settlement (${g.ids.length} claim${g.ids.length === 1 ? '' : 's'})` });
  }
  return out.sort((a, b) => Math.abs(a.amount - t.amount) - Math.abs(b.amount - t.amount)).slice(0, 20);
}

/* ------------------------------------------------------------------ GST */
function gst(u, q = {}) {
  need(u, 'view_reports');
  const fy = /^\d{4}-\d{2}$/.test(String(q.fy || '')) ? q.fy : fyOf(Date.now());
  const [s, e] = fyRange(fy); const months = [];
  for (let i = 0; i < 12; i++) { const d = new Date(Date.UTC(parseInt(fy, 10), 3 + i, 1)); months.push(d.toISOString().slice(0, 7)); }
  const mk = () => Object.fromEntries(months.map((m) => [m, { taxable: 0, cgst: 0, sgst: 0, igst: 0 }]));
  const out = mk(); const cn = mk(); const dnOut = mk(); const inp = mk(); const dnIn = mk();
  const add = (map, ms, r) => { const m = istDay(ms).slice(0, 7); if (!map[m]) return; for (const k of ['taxable', 'cgst', 'sgst', 'igst']) map[m][k] = r2(map[m][k] + num(r[k])); };
  const records = [];
  const branchOk = (b) => !q.branch || low(b) === low(q.branch);
  for (const i of invoiceRows(u, { branch: q.branch })) if (i.invoice_status === 'issued' && i.invoice_date >= s && i.invoice_date < e) { add(out, i.invoice_date, i); records.push({ type: 'sales_invoice', date: i.invoice_date, ref: i.invoice_no, party: i.customer, gstin: i.customer_gstin, taxable: i.taxable, cgst: i.cgst, sgst: i.sgst, igst: i.igst }); }
  for (const c of db.prepare("SELECT c.*, i.invoice_no, i.customer_name, i.customer_state FROM credit_notes c JOIN invoices i ON i.id = c.invoice_id WHERE c.status = 'approved'").all()) if (inScope(u, c.customer_state) && c.decided_at >= s && c.decided_at < e) { add(cn, c.decided_at, c); records.push({ type: 'credit_note', date: c.decided_at, ref: c.cn_no, party: c.customer_name, taxable: -c.taxable, cgst: -c.cgst, sgst: -c.sgst, igst: -c.igst }); }
  for (const d of db.prepare("SELECT * FROM fin_debit_notes WHERE status = 'approved'").all()) if (d.decided_at >= s && d.decided_at < e) { const map = d.against === 'invoice' ? dnOut : dnIn; add(map, d.decided_at, d); records.push({ type: d.against === 'invoice' ? 'debit_note_sales' : 'debit_note_purchase', date: d.decided_at, ref: d.dn_no, party: d.party, taxable: d.taxable, cgst: d.cgst, sgst: d.sgst, igst: d.igst }); }
  if (!q.branch) for (const b of billRows(u, {})) if (b.bill_date >= s && b.bill_date < e && branchOk(null) && b.verify_status !== 'rejected') { add(inp, b.bill_date, b); records.push({ type: 'purchase_invoice', date: b.bill_date, ref: b.bill_no, party: b.vendor_name, taxable: b.taxable, cgst: b.cgst, sgst: b.sgst, igst: b.igst, itc_status: b.verify_status === 'approved' ? 'eligible (approved)' : 'pending verification' }); }
  const tax = (r) => r2(r.cgst + r.sgst + r.igst);
  const rows = months.map((m) => ({ month: m, output_taxable: r2(out[m].taxable - cn[m].taxable + dnOut[m].taxable), output_cgst: r2(out[m].cgst - cn[m].cgst + dnOut[m].cgst), output_sgst: r2(out[m].sgst - cn[m].sgst + dnOut[m].sgst), output_igst: r2(out[m].igst - cn[m].igst + dnOut[m].igst),
    input_taxable: r2(inp[m].taxable - dnIn[m].taxable), input_cgst: r2(inp[m].cgst - dnIn[m].cgst), input_sgst: r2(inp[m].sgst - dnIn[m].sgst), input_igst: r2(inp[m].igst - dnIn[m].igst),
    output_tax: r2(tax(out[m]) - tax(cn[m]) + tax(dnOut[m])), input_tax: r2(tax(inp[m]) - tax(dnIn[m])), net_liability: r2(tax(out[m]) - tax(cn[m]) + tax(dnOut[m]) - tax(inp[m]) + tax(dnIn[m])) }));
  const type = q.type ? records.filter((r) => r.type === q.type) : records;
  return { fy, months: rows, records: type.sort((a, b) => b.date - a.date), totals: { output_tax: r2(rows.reduce((a, r) => a + r.output_tax, 0)), input_tax: r2(rows.reduce((a, r) => a + r.input_tax, 0)), net_liability: r2(rows.reduce((a, r) => a + r.net_liability, 0)), taxable_turnover: r2(rows.reduce((a, r) => a + r.output_taxable, 0)) },
    filing_status: 'Not recorded. The CRM does not file GST returns; these figures support preparation only.', input_note: q.branch ? 'Purchase invoices are company-wide and are left out of a branch view.' : null };
}

/* ------------------------------------------------------------------ dashboard */
function dashboard(u, q = {}) {
  guard(u);
  const p = period(q); const now = Date.now(); const today = period({ period: 'today' }); const month = period({ period: 'month' });
  const inv = has(u, 'view_invoices') ? invoiceRows(u, q) : [];
  const issued = inv.filter((i) => i.invoice_status === 'issued');
  const pays = db.prepare('SELECT p.*, l.state AS lead_state, l.company, l.name AS lead_name FROM order_payments p JOIN orders o ON o.id = p.order_id LEFT JOIN leads l ON l.id = o.lead_id').all().filter((x) => inScope(u, x.lead_state) && (!q.state || low(x.lead_state) === low(q.state)) && matchText(x.company || x.lead_name, q.customer));
  const sumP = (f) => r2(pays.filter(f).reduce((s, x) => s + payAmt(x), 0));
  const seeSupp = has(u, 'prepare_supplier_payments') || has(u, 'approve_supplier_payments');
  const bills = seeSupp ? billRows(u, q) : [];
  const reqs = seeSupp ? db.prepare("SELECT * FROM fin_payment_requests WHERE status IN ('prepared','approved')").all() : [];
  const refundsPending = db.prepare("SELECT COUNT(*) AS n FROM refunds WHERE status = 'pending'").get().n + db.prepare("SELECT COUNT(*) AS n FROM fin_vendor_refunds WHERE status = 'pending'").get().n;
  const cnPending = db.prepare("SELECT COUNT(*) AS n FROM credit_notes WHERE status = 'pending'").get().n;
  const exp = has(u, 'manage_expenses') ? db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(amount),0) AS t FROM field_expenses WHERE status = 'pending' OR (status = 'approved' AND COALESCE(payment_status,'') != 'paid')").get() : { n: 0, t: 0 };
  const recon = (has(u, 'verify_payments') || has(u, 'view_bank')) ? db.prepare("SELECT COUNT(*) AS n FROM fin_bank_txns WHERE status NOT IN ('reconciled','ignored')").get().n : 0;
  const pendingVerify = db.prepare("SELECT COUNT(*) AS n FROM payment_reports WHERE status = 'pending'").get().n;
  const card = (key, label, value, amount, tab, filter, hint, show = true) => (show ? { key, label, value, amount: amount == null ? null : r2(amount), tab, filter: filter || {}, hint } : null);
  let gstLiab = null; if (has(u, 'view_reports')) { try { const g = gst(u, { fy: fyOf(now) }); const m = istDay(now).slice(0, 7); const row = g.months.find((r) => r.month === m); gstLiab = row ? row.net_liability : 0; } catch (_) { gstLiab = null; } }
  const cards = [
    card('invoices_total', 'Total customer invoices', issued.length, issued.reduce((s, i) => s + i.total, 0), 'invoices', { period: 'all' }, 'Issued invoices (all time)', has(u, 'view_invoices')),
    card('invoices_period', 'Invoices in period', issued.filter((i) => inP(i.invoice_date, p)).length, issued.filter((i) => inP(i.invoice_date, p)).reduce((s, i) => s + i.total, 0), 'invoices', { period: q.period || 'month' }, 'Generated in the chosen period', has(u, 'view_invoices')),
    card('pending_customer', 'Pending customer payments', issued.filter((i) => i.outstanding > 0.005).length, issued.reduce((s, i) => s + i.outstanding, 0), 'receivables', {}, 'Invoices with money still to come', has(u, 'view_invoices')),
    card('overdue_customer', 'Overdue customer payments', issued.filter((i) => i.days_overdue > 0).length, issued.filter((i) => i.days_overdue > 0).reduce((s, i) => s + i.outstanding, 0), 'receivables', { status: 'overdue' }, 'Past the due date', has(u, 'view_invoices')),
    card('received_today', 'Payments received today', pays.filter((x) => inP(payDate(x), today)).length, sumP((x) => inP(payDate(x), today)), 'receipts', { period: 'today' }, 'Verified money, today'),
    card('received_period', 'Payments received (period)', pays.filter((x) => inP(payDate(x), p)).length, sumP((x) => inP(payDate(x), p)), 'receipts', { period: q.period || 'month' }, 'Verified money in the period'),
    card('advances', 'Customer advances received', pays.filter((x) => x.type === 'advance' && inP(payDate(x), p)).length, sumP((x) => x.type === 'advance' && inP(payDate(x), p)), 'advances', {}, 'Verified advances in the period'),
    card('receivables', 'Outstanding receivables', issued.filter((i) => i.outstanding > 0.005).length, issued.reduce((s, i) => s + i.outstanding, 0), 'receivables', {}, 'Total owed on issued invoices', has(u, 'view_invoices')),
    card('supplier_invoices_pending', 'Supplier invoices pending', bills.filter((b) => ['pending', 'mismatch', 'clarification', 'matched'].includes(b.verify_status)).length, bills.filter((b) => ['pending', 'mismatch', 'clarification', 'matched'].includes(b.verify_status)).reduce((s, b) => s + b.total, 0), 'bills', { status: 'pending_verification' }, 'Waiting for verification or approval', seeSupp),
    card('supplier_payments_pending', 'Supplier payments pending', reqs.length, reqs.reduce((s, r) => s + r.amount, 0), 'payments', { status: 'prepared' }, 'Requests not yet paid', seeSupp),
    card('due_to_suppliers', 'Payments due to suppliers', bills.filter((b) => b.balance > 0.005 && b.due_date && b.due_date < now + 7 * DAY).length, bills.filter((b) => b.balance > 0.005 && b.due_date && b.due_date < now + 7 * DAY).reduce((s, b) => s + b.balance, 0), 'payments', {}, 'Overdue or due within 7 days', seeSupp),
    card('refunds_pending', 'Refund requests pending', refundsPending, null, 'adjustments', { sub: 'refunds' }, 'Customer and vendor refunds to approve'),
    card('credit_notes_pending', 'Credit notes pending', cnPending, null, 'adjustments', { sub: 'credit' }, 'Waiting for approval'),
    card('expenses_pending', 'Expense claims pending', exp.n, exp.t, 'expenses', { status: 'open' }, 'To approve, verify or pay', has(u, 'manage_expenses')),
    card('recon_pending', 'Reconciliation pending', recon, null, 'bank', { status: 'pending' }, 'Bank lines not yet reconciled', has(u, 'verify_payments') || has(u, 'view_bank')),
    card('gst_liability', 'GST liability (this month)', gstLiab == null ? 0 : 1, gstLiab, 'gst', {}, 'Output tax less input tax, from CRM records', gstLiab != null),
  ].filter(Boolean);
  const states = [...new Set(db.prepare("SELECT DISTINCT state FROM leads WHERE state IS NOT NULL AND state != ''").all().map((r) => r.state))].filter((s) => inScope(u, s)).sort();
  const branches = db.prepare("SELECT DISTINCT branch FROM leads WHERE branch IS NOT NULL AND branch != '' ORDER BY branch").all().map((r) => r.branch);
  let vendors = []; try { vendors = db.prepare("SELECT id, name FROM vendors ORDER BY name").all(); } catch (_) { vendors = []; }
  return { who: { id: u.id, name: u.name, tier: u.tier }, rights: rightsFor(u), scope: scopeStates(u), cards, pending_verification: pendingVerify, fy: fyOf(now),
    options: { states, branches, vendors, fys: [fyOf(now - 365 * DAY), fyOf(now), fyOf(now + 200 * DAY)].filter((v, i, a) => a.indexOf(v) === i) }, approvals_waiting: approvalsQueue(u).length };
}

/* ------------------------------------------------------------------ approvals queue */
function approvalsQueue(u) {
  ensure(); const items = [];
  const mineOk = (prep, esc) => Number(prep) !== Number(u.id) && (!esc || Number(esc) === Number(u.id) || u.tier === 'super_admin');
  if (has(u, 'post_adjustments')) {
    for (const c of db.prepare("SELECT c.*, i.invoice_no, i.customer_name FROM credit_notes c JOIN invoices i ON i.id = c.invoice_id WHERE c.status = 'pending'").all()) if (mineOk(c.requested_by, c.escalated_to)) items.push({ type: 'credit_note', id: c.id, ref: `CN-${c.id}`, title: `Credit note on ${c.invoice_no} (${c.customer_name})`, amount: c.total, at: c.requested_at, escalated: !!c.escalated_to });
    for (const d of db.prepare("SELECT * FROM fin_debit_notes WHERE status = 'pending'").all()) if (mineOk(d.requested_by, d.escalated_to)) items.push({ type: 'debit_note', id: d.id, ref: `DN-${d.id}`, title: `Debit note: ${d.party}`, amount: d.total, at: d.requested_at, escalated: !!d.escalated_to });
  }
  if (has(u, 'approve_refunds')) {
    for (const r of db.prepare("SELECT * FROM refunds WHERE status = 'pending'").all()) if (mineOk(r.requested_by, r.escalated_to)) items.push({ type: 'customer_refund', id: r.id, ref: `RF-${r.id}`, title: `Customer refund on ${r.order_id}`, amount: r.amount, at: r.requested_at, escalated: !!r.escalated_to });
    for (const r of db.prepare("SELECT r.*, v.name AS vname FROM fin_vendor_refunds r LEFT JOIN vendors v ON v.id = r.vendor_id WHERE r.status = 'pending'").all()) if (mineOk(r.requested_by, r.escalated_to)) items.push({ type: 'vendor_refund', id: r.id, ref: `VRF-${r.id}`, title: `Vendor refund: ${r.vname}`, amount: r.amount, at: r.requested_at, escalated: !!r.escalated_to });
  }
  if (has(u, 'approve_supplier_payments')) {
    for (const r of db.prepare("SELECT * FROM fin_payment_requests WHERE status = 'prepared'").all()) if (mineOk(r.prepared_by, r.escalated_to)) items.push({ type: 'supplier_payment', id: r.id, ref: r.request_no, title: `Supplier payment ${r.request_no}`, amount: r.amount, at: r.prepared_at, escalated: !!r.escalated_to });
    for (const b of db.prepare("SELECT b.*, v.name AS vname FROM supplier_bills b LEFT JOIN vendors v ON v.id = b.vendor_id WHERE b.verify_status = 'matched'").all()) if (Number(b.created_by) !== Number(u.id) && Number(b.verified_by) !== Number(u.id)) items.push({ type: 'supplier_bill', id: b.id, ref: `BILL-${b.id}`, title: `Supplier invoice ${b.vname} ${b.bill_no}`, amount: b.total, at: b.verified_at, escalated: false });
  }
  if (has(u, 'manage_expenses') && (u.tier === 'super_admin' || db.prepare("SELECT id FROM fin_approval_rules WHERE status = 'active' AND txn_type IN ('expense','any') AND ((subject_type = 'user' AND subject = ?) OR (subject_type = 'tier' AND subject = ?))").get(String(u.id), u.tier))) {
    for (const e of db.prepare("SELECT fe.*, us.name AS ename, us.state AS estate FROM field_expenses fe JOIN users us ON us.id = fe.user_id WHERE fe.status = 'pending'").all()) if (inScope(u, e.estate) && mineOk(e.user_id, e.escalated_to)) items.push({ type: 'expense', id: e.id, ref: `EXP-${e.id}`, title: `Expense claim: ${e.ename} (${e.category || 'expense'})`, amount: r2(e.amount), at: e.created_at, escalated: !!e.escalated_to });
  }
  return items.sort((a, b) => (b.escalated - a.escalated) || (a.at - b.at));
}
function approvals(u) {
  guard(u); const nm = names();
  const log = db.prepare('SELECT * FROM fin_approvals ORDER BY at DESC LIMIT 300').all().map((a) => ({ ...a, approver: nm.get(a.approver_id) || null, escalated_to_name: nm.get(a.escalated_to) || null, txn_label: TXN_TYPES[a.txn_type] || a.txn_type }));
  return { queue: approvalsQueue(u), history: has(u, 'view_reports') ? log : log.filter((a) => Number(a.approver_id) === Number(u.id)), my_rules: u.tier === 'super_admin' ? [] : db.prepare("SELECT * FROM fin_approval_rules WHERE status = 'active'").all().filter((r) => (r.subject_type === 'user' && Number(r.subject) === Number(u.id)) || (r.subject_type === 'tier' && r.subject === u.tier)), policy: require('./approval-policy').describe() };
}
function decideAny(u, type, id, body) {
  if (type === 'credit_note') return decideCreditNote(u, id, body);
  if (type === 'debit_note') return decideDebitNote(u, id, body);
  if (type === 'customer_refund') return decideRefund(u, 'customer', id, body);
  if (type === 'vendor_refund') return decideRefund(u, 'vendor', id, body);
  if (type === 'supplier_payment') return decideRequest(u, id, body);
  if (type === 'supplier_bill') return decideBill(u, id, body);
  if (type === 'expense') return decideExpense(u, id, body);
  fail(400, 'Unknown transaction type');
}

/* ------------------------------------------------------------------ documents */
const DOC_ENTITIES = { invoice: 'view_invoices', receipt: 'record_receipts', supplier_bill: 'prepare_supplier_payments', payment_request: 'prepare_supplier_payments', credit_note: 'create_invoices', debit_note: 'view_invoices', refund: 'record_receipts', vendor_refund: 'prepare_supplier_payments', expense: 'manage_expenses', bank_txn: 'verify_payments' };
const docRight = (u, entity, write) => { const r = DOC_ENTITIES[entity]; if (!r) fail(400, 'Unknown document type'); if (entity === 'payment_request' && write && has(u, 'execute_payments')) return; if (entity === 'refund' && write && has(u, 'execute_payments')) return; need(u, r); };
function addDocument(u, entity, entityId, file) {
  guard(u); docRight(u, entity, true);
  if (!file) fail(400, 'Choose a PDF or image file');
  const id = db.prepare('INSERT INTO fin_documents (entity, entity_id, original_name, path, mime, size, uploaded_by, uploaded_at) VALUES (?,?,?,?,?,?,?,?)').run(entity, String(entityId), file.originalname, file.relPath, file.mimetype, file.size, u.id, Date.now()).lastInsertRowid;
  audit(u, 'finance_document_uploaded', entity, entityId, { document_id: id, name: file.originalname });
  return documents(u, entity, entityId);
}
function documents(u, entity, entityId) {
  guard(u); docRight(u, entity, false); const nm = names();
  return db.prepare('SELECT id, entity, entity_id, original_name, mime, size, uploaded_by, uploaded_at FROM fin_documents WHERE entity = ? AND entity_id = ? ORDER BY id DESC').all(entity, String(entityId)).map((d) => ({ ...d, uploaded_by_name: nm.get(d.uploaded_by) || null, url: `/api/finance/documents/file/${d.id}` }));
}
function documentFile(u, id) { guard(u); const d = db.prepare('SELECT * FROM fin_documents WHERE id = ?').get(Number(id)); if (!d) fail(404, 'Document not found'); docRight(u, d.entity, false); return d; }

/* ------------------------------------------------------------------ reports */
const REPORTS = {
  sales_invoices: 'Sales invoice report', customer_payments: 'Customer payment report', customer_outstanding: 'Customer outstanding report', receivables_ageing: 'Receivables ageing report',
  advances: 'Advance payment report', supplier_invoices: 'Supplier invoice report', supplier_outstanding: 'Supplier outstanding report', supplier_payments: 'Supplier payment report', gst_summary: 'GST summary',
  io_tax: 'Input and output tax report', notes: 'Credit and debit note report', refunds: 'Refund report', expenses: 'Expense report', bank_recon: 'Bank reconciliation report', branch_wise: 'Branch-wise financial report',
  customer_wise: 'Customer-wise financial report', vendor_wise: 'Vendor-wise financial report', cash_bank: 'Cash and bank transaction report', fy_summary: 'Financial year summary',
};
function report(u, q = {}) {
  need(u, 'view_reports');
  const kind = REPORTS[q.kind] ? q.kind : 'sales_invoices'; const p = period({ period: 'fy', ...q }); const d = (ms) => (ms ? istDay(ms) : '');
  const seeSupp = has(u, 'prepare_supplier_payments') || has(u, 'approve_supplier_payments') || u.tier === 'super_admin';
  const suppOnly = ['supplier_invoices', 'supplier_outstanding', 'supplier_payments', 'vendor_wise'];
  if (suppOnly.includes(kind) && !seeSupp) fail(403, 'Supplier reports need a supplier payments right', 'FIN_RIGHT_MISSING');
  let columns = []; let rows = [];
  const inv = () => invoiceRows(u, q).filter((i) => i.invoice_status === 'issued');
  switch (kind) {
    case 'sales_invoices': columns = ['Invoice', 'Date', 'Customer', 'GSTIN', 'State', 'Taxable', 'CGST', 'SGST', 'IGST', 'Total', 'Received', 'Outstanding', 'Status']; rows = invoiceRows(u, q).filter((i) => inP(i.invoice_date, p)).map((i) => [i.invoice_no, d(i.invoice_date), i.customer, i.customer_gstin || '', i.state || '', i.taxable, i.cgst, i.sgst, i.igst, i.total, i.received, i.outstanding, i.status]); break;
    case 'customer_payments': columns = ['Date', 'Order', 'Customer', 'Type', 'Method', 'Reference', 'Amount']; rows = receipts(u, q).verified_payments.filter((x) => inP(x.payment_date, p)).map((x) => [d(x.payment_date), x.order_id, x.customer, x.type, x.payment_method || '', x.reference || '', x.amount]); break;
    case 'customer_outstanding': columns = ['Customer', 'Invoice', 'Invoice date', 'Due date', 'Amount', 'Received', 'Outstanding', 'Days overdue', 'Last payment', 'Collection status', 'Sales contact']; rows = inv().filter((i) => i.outstanding > 0.005).map((i) => [i.customer, i.invoice_no, d(i.invoice_date), d(i.due_date), i.net_amount, i.received, i.outstanding, i.days_overdue, d(i.last_payment_date), i.collection_status || '', i.sales_contact || '']); break;
    case 'receivables_ageing': columns = ['Ageing', 'Invoices', 'Outstanding']; rows = receivables(u, q).ageing.map((a) => [a.label, a.count, a.amount]); break;
    case 'advances': columns = ['Order', 'Customer', 'Expected', 'Received', 'Pending', 'Last payment', 'Method', 'Reference', 'Verification', 'Release condition met']; rows = advances(u, q).orders.map((o) => [o.order_id, o.customer, o.expected == null ? '' : o.expected, o.received, o.pending_advance == null ? '' : o.pending_advance, d(o.payment_date), o.payment_method || '', o.reference || '', o.verification_status, o.release_condition_met ? 'Yes' : 'No']); break;
    case 'supplier_invoices': columns = ['Vendor', 'Invoice', 'PO', 'GRN', 'Date', 'Due', 'Taxable', 'GST', 'Total', 'Paid', 'Outstanding', 'Verification']; rows = billRows(u, q).filter((b) => inP(b.bill_date, p)).map((b) => [b.vendor_name, b.bill_no, b.po_id || '', b.grn_id || '', d(b.bill_date), d(b.due_date), b.taxable, b.gst, b.total, b.paid, b.balance, b.verify_status]); break;
    case 'supplier_outstanding': columns = ['Vendor', 'Invoice', 'Due', 'Outstanding', 'Days overdue']; rows = billRows(u, q).filter((b) => b.balance > 0.005).map((b) => [b.vendor_name, b.bill_no, d(b.due_date), b.balance, b.overdue_days]); break;
    case 'supplier_payments': columns = ['Paid on', 'Vendor', 'Invoice', 'Reference', 'Amount', 'Request']; rows = db.prepare('SELECT sp.*, b.bill_no, v.name AS vname, r.request_no FROM supplier_payments sp LEFT JOIN supplier_bills b ON b.id = sp.bill_id LEFT JOIN vendors v ON v.id = b.vendor_id LEFT JOIN fin_payment_requests r ON r.payment_id = sp.id ORDER BY sp.paid_on DESC').all().filter((x) => inP(x.paid_on, p) && matchText(x.vname, q.vendor)).map((x) => [d(x.paid_on), x.vname, x.bill_no, x.reference, r2(x.amount), x.request_no || 'direct']); break;
    case 'gst_summary': { const g = gst(u, { fy: q.fy || fyOf(p[0] + DAY), branch: q.branch }); columns = ['Month', 'Taxable turnover', 'Output tax', 'Input tax', 'Net liability']; rows = g.months.map((m) => [m.month, m.output_taxable, m.output_tax, m.input_tax, m.net_liability]); break; }
    case 'io_tax': { const g = gst(u, { fy: q.fy || fyOf(p[0] + DAY), branch: q.branch }); columns = ['Month', 'Output CGST', 'Output SGST', 'Output IGST', 'Input CGST', 'Input SGST', 'Input IGST']; rows = g.months.map((m) => [m.month, m.output_cgst, m.output_sgst, m.output_igst, m.input_cgst, m.input_sgst, m.input_igst]); break; }
    case 'notes': { const a = adjustments(u); columns = ['Type', 'Number', 'Against', 'Party', 'Taxable', 'Tax', 'Total', 'Status', 'Reason']; rows = [...a.credit_notes.map((c) => ['Credit note', c.cn_no || `CN-${c.id}`, c.invoice_no, c.customer_name, c.taxable, r2(c.cgst + c.sgst + c.igst), c.total, c.status, c.reason]), ...a.debit_notes.map((x) => ['Debit note', x.dn_no || `DN-${x.id}`, x.ref_label, x.party, x.taxable, r2(x.cgst + x.sgst + x.igst), x.total, x.status, x.reason])]; break; }
    case 'refunds': { const a = adjustments(u); columns = ['Party type', 'Party', 'Reference', 'Amount', 'Status', 'Reason', 'Paid / received reference']; rows = [...a.customer_refunds.map((r) => ['Customer', r.party, r.order_id, r.amount, r.status, r.reason, r.paid_reference || '']), ...a.vendor_refunds.map((r) => ['Vendor', r.party, r.bill_no || r.original_reference || '', r.amount, r.status, r.reason, r.received_reference || ''])]; break; }
    case 'expenses': { if (!has(u, 'manage_expenses')) fail(403, 'The expense report needs the Manage expenses right', 'FIN_RIGHT_MISSING'); columns = ['Date', 'Employee', 'Employee ID', 'Department', 'Category', 'Expense amount', 'Paid amount', 'Advance ID', 'Branch', 'Approval', 'Verified', 'Payment', 'Reference']; rows = expenses(u, { ...q, period: q.period || 'fy' }).expenses.map((e) => [e.expense_date, e.employee, e.employee_id, e.department || '', e.category, e.amount, e.payment_amount == null ? '' : e.payment_amount, e.advance_id || '', e.branch || '', e.status, e.verified ? 'Yes' : 'No', e.payment_status || '', e.payment_ref || '']); break; }
    case 'bank_recon': { if (!(has(u, 'verify_payments') || has(u, 'view_bank'))) fail(403, 'The bank report needs the Verify payments or bank right', 'FIN_RIGHT_MISSING'); columns = ['Date', 'Account', 'Direction', 'Amount', 'Reference', 'Status', 'Matched to', 'Remarks']; rows = bank(u, {}).txns.filter((t) => inP(t.txn_date, p)).map((t) => [d(t.txn_date), t.account, t.direction, t.amount, t.reference || '', t.status, t.match_kind ? `${t.match_kind} ${t.match_id}` : '', t.remarks || '']); break; }
    case 'branch_wise': case 'customer_wise': { const key = kind === 'branch_wise' ? 'branch' : 'customer'; const m = new Map(); for (const i of inv().filter((x) => inP(x.invoice_date, p))) { const k = i[key] || '(not set)'; const a = m.get(k) || [k, 0, 0, 0, 0]; a[1]++; a[2] = r2(a[2] + i.total); a[3] = r2(a[3] + i.received); a[4] = r2(a[4] + i.outstanding); m.set(k, a); } columns = [kind === 'branch_wise' ? 'Branch' : 'Customer', 'Invoices', 'Invoiced', 'Received', 'Outstanding']; rows = [...m.values()].sort((a, b) => b[2] - a[2]); break; }
    case 'vendor_wise': { const m = new Map(); for (const b of billRows(u, q).filter((x) => inP(x.bill_date, p))) { const k = b.vendor_name || b.vendor_id; const a = m.get(k) || [k, 0, 0, 0, 0]; a[1]++; a[2] = r2(a[2] + b.total); a[3] = r2(a[3] + b.paid); a[4] = r2(a[4] + b.balance); m.set(k, a); } columns = ['Vendor', 'Invoices', 'Invoiced', 'Paid', 'Outstanding']; rows = [...m.values()].sort((a, b) => b[2] - a[2]); break; }
    case 'cash_bank': {
      columns = ['Date', 'Direction', 'Kind', 'Party / reference', 'Method', 'Amount'];
      const r = [];
      for (const x of receipts(u, q).verified_payments) if (inP(x.payment_date, p)) r.push([d(x.payment_date), 'In', 'Customer payment', `${x.customer} (${x.order_id})`, x.payment_method || '', x.amount]);
      if (seeSupp) for (const x of db.prepare('SELECT sp.*, b.bill_no FROM supplier_payments sp LEFT JOIN supplier_bills b ON b.id = sp.bill_id').all()) if (inP(x.paid_on, p)) r.push([d(x.paid_on), 'Out', 'Supplier payment', `${x.bill_no} (${x.reference})`, '', r2(x.amount)]);
      for (const x of db.prepare("SELECT * FROM refunds WHERE status = 'paid'").all()) if (inP(x.paid_on, p)) r.push([d(x.paid_on), 'Out', 'Customer refund', `${x.order_id} (${x.paid_reference})`, '', r2(x.amount)]);
      if (has(u, 'manage_expenses')) for (const x of db.prepare("SELECT *, COALESCE(payment_amount, amount) AS cash_paid FROM field_expenses WHERE payment_status = 'paid' AND COALESCE(payment_amount, amount) > 0").all()) if (inP(x.paid_at, p)) r.push([d(x.paid_at), 'Out', 'Expense claim', `${x.id} (${x.payment_ref})`, '', r2(x.cash_paid)]);
      rows = r.sort((a, b) => String(b[0]).localeCompare(String(a[0]))); break;
    }
    case 'fy_summary': {
      const fy = q.fy || fyOf(Date.now()); const [s, e] = fyRange(fy); const fp = [s, e];
      const iv = inv().filter((i) => inP(i.invoice_date, fp)); const g = gst(u, { fy });
      const recd = receipts(u, { period: 'all' }).verified_payments.filter((x) => inP(x.payment_date, fp)).reduce((a, x) => a + x.amount, 0);
      const spaid = seeSupp ? db.prepare('SELECT amount, paid_on FROM supplier_payments').all().filter((x) => inP(x.paid_on, fp)).reduce((a, x) => a + x.amount, 0) : null;
      columns = ['Measure', `FY ${fy}`];
      rows = [['Invoices issued', iv.length], ['Invoiced value (incl. GST)', r2(iv.reduce((a, i) => a + i.total, 0))], ['Taxable turnover', g.totals.taxable_turnover], ['Money received (verified)', r2(recd)], ['Outstanding on these invoices', r2(iv.reduce((a, i) => a + i.outstanding, 0))],
        ...(seeSupp ? [['Paid to suppliers', r2(spaid)]] : []), ['Output tax', g.totals.output_tax], ['Input tax', g.totals.input_tax], ['Net GST liability', g.totals.net_liability], ['GST return filing', 'Not recorded in the CRM']];
      break;
    }
    default: break;
  }
  return { kind, title: REPORTS[kind], columns, rows, catalogue: REPORTS, can_export: has(u, 'export_data') };
}
function reportCsv(u, q = {}) {
  need(u, 'export_data');
  const r = report(u, q);
  const { csvEscape } = require('../routes/export');
  audit(u, 'finance_report_exported', 'report', r.kind, { rows: r.rows.length, period: q.period || 'fy' });
  return { filename: `finance-${r.kind}-${istDay(Date.now())}.csv`, csv: [r.columns, ...r.rows].map((row) => row.map((v) => csvEscape(v)).join(',')).join('\r\n') };
}

/* ------------------------------------------------------------------ hourly sweep */
function runFinanceSweep(now = Date.now()) {
  ensure(); const s = settings(); const out = { due_soon: 0, overdue: 0, verify: 0, bills_due: 0, unmatched: 0, escalated: 0 };
  const sys = { id: 0, tier: 'super_admin', name: 'System' };
  const receivers = holders('record_receipts');
  for (const i of invoiceRows(sys, {})) {
    if (i.invoice_status !== 'issued' || i.outstanding <= 0.005) continue;
    if (i.due_date > now && i.due_date - now <= s.due_soon_days * DAY) out.due_soon += ring(receivers, `due:${i.id}`, `Invoice due soon: ${i.invoice_no}`, `${i.customer}: ₹${i.outstanding.toLocaleString('en-IN')} due ${istDay(i.due_date)}.`, i.lead_id) ? 1 : 0;
    if (i.days_overdue > 0) { const b = i.days_overdue > 90 ? '90' : i.days_overdue > 60 ? '60' : i.days_overdue > 30 ? '30' : '1'; out.overdue += ring([...receivers, i.owner_id], `od:${i.id}:${b}`, `Overdue payment: ${i.invoice_no}`, `${i.customer}: ₹${i.outstanding.toLocaleString('en-IN')} is ${i.days_overdue} days overdue.`, i.lead_id) ? 1 : 0; }
  }
  for (const r of db.prepare("SELECT * FROM payment_reports WHERE status = 'pending' AND reported_at < ?").all(now - DAY)) out.verify += ring(holders('verify_payments', r.reported_by), `verifylate:${r.id}`, 'Payment waiting for verification', `₹${r2(r.amount).toLocaleString('en-IN')} on order ${r.order_id} has waited more than a day.`) ? 1 : 0;
  for (const b of billRows(sys, {})) if (b.balance > 0.005 && b.due_date && b.due_date - now <= s.due_soon_days * DAY) out.bills_due += ring(holders('prepare_supplier_payments'), `billdue:${b.id}`, `Supplier payment due: ${b.vendor_name} ${b.bill_no}`, `₹${b.balance.toLocaleString('en-IN')} due ${istDay(b.due_date)}.`) ? 1 : 0;
  const unmatched = db.prepare("SELECT COUNT(*) AS n FROM fin_bank_txns WHERE status IN ('unmatched','mismatch') AND created_at < ?").get(now - 2 * DAY).n;
  if (unmatched) out.unmatched = ring(holders('verify_payments'), `unmatched:${istDay(now)}`, 'Unmatched bank transactions', `${unmatched} bank lines are still unmatched after 2 days.`) ? 1 : 0;
  const late = now - s.escalate_after_hours * 3600000;
  for (const q of approvalsQueue(sys).filter((x) => x.at && x.at < late)) out.escalated += ring(superAdmins(), `late:${q.type}:${q.id}`, `Approval waiting over ${s.escalate_after_hours} hours: ${q.title}`, `₹${r2(q.amount).toLocaleString('en-IN')}. Open Finance > Approvals.`) ? 1 : 0;
  return out;
}

module.exports = {
  decideItem, // 12 Dec 2026: the supplier advance (finance-v2.js) uses the same approval limits as a supplier payment

  ensure, RIGHTS, TXN_TYPES, REPORTS, rightsFor, has, mayUse, generateAmcInvoice, assertRight, assertAnyRight, directPayAllowed, settingsView, saveSettings, rules, saveRule,
  dashboard, invoices, generateInvoice, setDueDate, receivables, addCollectionNote, receipts, recordReceipt, verifyReceipt, verifyOtherReport, advances,
  supplierBills, recordBill, verifyBill, forwardBill, decideBill, supplierPayments, prepareRequest, decideRequest, executeRequest, requestBank,
  adjustments, requestCreditNote, decideCreditNote, requestDebitNote, decideDebitNote, requestRefund, decideRefund,
  expenses, verifyExpense, decideExpense, payExpense, bankAccounts, addBankAccount, importBank, bank, bankAction, bankHistory, bankCandidates,
  gst, approvals, decideAny, addDocument, documents, documentFile, report, reportCsv, runFinanceSweep,
};
