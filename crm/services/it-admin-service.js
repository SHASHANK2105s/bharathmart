'use strict';

/**
 * services/it-admin-service.js
 *
 * Core backend service for the CRM Administrator / IT Administrator Panel.
 * Provides system diagnostics, worker status aggregation, integration health inspection,
 * technical log filtering with sensitive data redaction, read-only backup history,
 * and duplicate candidate review.
 *
 * Adheres strictly to the separation of technical administration and confidential business/financial rights.
 */

const fs = require('fs');
const path = require('path');
const db = require('../db');
const { getSystemHealthPayload, getWorkerStatuses, getDatabaseDiagnostics } = require('./system-status');
const { isEncrypted, isEncryptionAvailable } = require('./secret-crypto');
const telephonyConfig = require('../config/telephony');
const { getSignatureCheckStatus } = require('./whatsapp-signature');
const leadDuplicates = require('./lead-duplicates');

const BACKUP_DIR = process.env.BACKUP_DIR
  ? path.resolve(process.env.BACKUP_DIR)
  : path.join(__dirname, '..', 'db', 'backups');

const IST_OFFSET_MS = 5.5 * 3600 * 1000;

function formatIstDate(timestamp) {
  if (!timestamp) return null;
  const d = new Date(Number(timestamp) + IST_OFFSET_MS);
  return d.toISOString().replace('T', ' ').slice(0, 19) + ' IST';
}

function formatBytes(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

/**
 * Creates additive tables for IT administration notes/announcements.
 * Wrapped in try/catch to ensure zero risk to server startup.
 */
function ensureSchema() {
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS it_admin_audit_notes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'maintenance', -- maintenance | incident | change_window | operational
        severity TEXT NOT NULL DEFAULT 'info',       -- info | warning | critical
        message TEXT NOT NULL,
        logged_by INTEGER,
        created_at INTEGER NOT NULL,
        resolved_at INTEGER,
        FOREIGN KEY(logged_by) REFERENCES users(id)
      );
      CREATE INDEX IF NOT EXISTS idx_it_admin_notes_created ON it_admin_audit_notes(created_at);
    `);
  } catch (err) {
    console.warn('[IT Admin Service]: ensureSchema notice:', err.message);
  }
}

// Call on startup
ensureSchema();

/**
 * Get High-Level Overview Metrics for IT Admin Cockpit
 */
function getOverviewMetrics() {
  const now = Date.now();
  const dayAgo = now - 24 * 3600 * 1000;

  // 1. User Account Statistics
  let userStats = { total: 0, active: 0, inactive: 0, suspended: 0, invited: 0 };
  try {
    const rows = db.prepare(`
      SELECT 
        COUNT(*) as total,
        SUM(CASE WHEN is_active = 1 AND COALESCE(account_status, 'active') = 'active' THEN 1 ELSE 0 END) as active,
        SUM(CASE WHEN is_active = 0 OR account_status = 'deactivated' THEN 1 ELSE 0 END) as inactive,
        SUM(CASE WHEN account_status = 'suspended' THEN 1 ELSE 0 END) as suspended,
        SUM(CASE WHEN account_status = 'invited' THEN 1 ELSE 0 END) as invited
      FROM users
    `).get();
    if (rows) {
      userStats = {
        total: rows.total || 0,
        active: rows.active || 0,
        inactive: rows.inactive || 0,
        suspended: rows.suspended || 0,
        invited: rows.invited || 0
      };
    }
  } catch (_) {}

  // 2. Background Workers Summary
  const workers = getWorkerStatuses();
  const workerStats = {
    total: workers.length,
    healthy: workers.filter(w => w.health_label === 'Healthy').length,
    delayed: workers.filter(w => w.health_label === 'Delayed').length,
    failed: workers.filter(w => w.health_label === 'Failed').length,
    standby: workers.filter(w => w.health_label.includes('Standby')).length
  };

  // 3. Integrations Summary
  const integrations = getIntegrationStatuses();
  const integrationStats = {
    total: integrations.length,
    // 23 Dec 2026 (DEF-IS-26): counts of the six shared statuses (services/integration-health.js).
    verified: integrations.filter(i => i.status === 'verified').length,
    unverified: integrations.filter(i => i.status === 'configured_unverified').length,
    not_configured: integrations.filter(i => i.status === 'not_configured').length,
    not_implemented: integrations.filter(i => i.status === 'not_implemented').length,
    disabled: integrations.filter(i => i.status === 'disabled').length,
    failed: integrations.filter(i => i.status === 'failed').length
  };

  // 4. Latest Backup Metadata
  let latestBackup = null;
  let totalBackupsCount = 0;
  try {
    if (fs.existsSync(BACKUP_DIR)) {
      const files = fs.readdirSync(BACKUP_DIR)
        .filter(f => f.endsWith('.db') || f.endsWith('.sqlite'))
        .map(f => {
          const stat = fs.statSync(path.join(BACKUP_DIR, f));
          return { filename: f, size_bytes: stat.size, created_at: stat.mtimeMs };
        })
        .sort((a, b) => b.created_at - a.created_at);
      totalBackupsCount = files.length;
      if (files.length > 0) {
        latestBackup = {
          filename: files[0].filename,
          size_formatted: formatBytes(files[0].size_bytes),
          created_at: files[0].created_at,
          created_at_formatted: formatIstDate(files[0].created_at)
        };
      }
    }
  } catch (_) {}

  // 5. Open Duplicate Candidates Count
  let openDuplicatesCount = 0;
  try {
    const flagRow = db.prepare("SELECT COUNT(*) as c FROM lead_duplicate_flags WHERE status = 'open'").get();
    openDuplicatesCount = flagRow ? flagRow.c : 0;
  } catch (_) {}

  // 6. Recent Technical / Security Logs Count (Last 24 hours)
  let recentLogsCount = 0;
  try {
    const logRow = db.prepare('SELECT COUNT(*) as c FROM audit_logs WHERE created_at >= ?').get(dayAgo);
    recentLogsCount = logRow ? logRow.c : 0;
  } catch (_) {}

  return {
    users: userStats,
    workers: workerStats,
    integrations: integrationStats,
    db: getDatabaseDiagnostics(db),
    backups: {
      count: totalBackupsCount,
      latest: latestBackup
    },
    duplicates: {
      open_candidates_count: openDuplicatesCount
    },
    activity: {
      logs_last_24h: recentLogsCount
    },
    system_timestamp: now,
    system_time_formatted: formatIstDate(now)
  };
}

/**
 * Central Integration Status Provider
 * Audits each external service, masking all secrets ("set" | "not set") and reporting true status.
 */
// 23 Dec 2026 (Inside Sales Batch D, DEF-IS-26): the IT list is the shared one (services/integration-health.js): Google
// Ads, Meta, Website, Chatbot, Bharat Mart, IndiaMART, JustDial, WhatsApp, e-mail in / out, Telephony, Alibaba and
// LinkedIn with the six statuses. The old list called a connection "Live" / "Connected" as soon as a key was present.
// Only the NAMES of missing settings are returned, never a value.
function getIntegrationStatuses() {
  const waSig = (() => { try { return getSignatureCheckStatus(); } catch (_) { return {}; } })();
  return require('./integration-health').list().map((i) => ({
    id: i.key, key: i.key, name: i.label, kind: i.kind, status: i.status, status_label: i.status_label, detail: i.detail,
    is_configured: i.configured, implemented: i.implemented, missing_settings: i.missing,
    last_success_at: i.last_success_at, last_failure_at: i.last_failure_at, last_failure_reason: i.last_failure_reason,
    open_failures: i.open_failures, switched_off_by_super_admin: i.switched_off, how_to_verify: i.how_to_verify,
    ...(i.key === 'whatsapp' ? { signature_check: waSig.signature_check ? 'on' : 'off' } : {}),
  }));
}

/**
 * Filter and Sanitize Technical & Security Logs
 * Strictly strips confidential pricing, profit margins, bank details, passwords, and tokens.
 */
// 23 Dec 2026 (Inside Sales Batch D, DEF-IS-25): panel-scoped technical log for Inside Sales (2.7). Connection, capture,
// location-data, automation, backup and Inside Sales settings events only; customer-detail corrections and other
// business records are not included.
const PANEL_LOG_ACTIONS = {
  '2-7': { actions: ['integration_switch_changed', 'imap_settings_updated', 'integration_credentials_updated', 'enquiry_capture_failed', 'enquiry_capture_retried_technical',
    'external_lead_replay_ignored', 'location_master_import_staged', 'location_master_row_approved', 'location_master_row_rejected', 'lead_first_contact_sla_config_changed',
    'inside_sales_escalation_config_changed', 'inside_sales_intake_policy_changed', 'inside_sales_daily_summary_config_changed', 'sales_engineer_coverage_changed', 'dropdown_list_changed', 'dropdown_list_restored'],
  settings: ['assignment_rules', 'enquiry_sources', 'sla_hours', 'default_lead_response_sla_hours', 'integration_credentials', 'inside_sales_intake_policy', 'inside_sales_exception_escalation', 'notification_settings'],
  jobs_panel: 'inside_sales' },
};
function getTechnicalLogs({ limit = 50, offset = 0, action = null, search = null, date_from = null, date_to = null, panel = null } = {}) {
  const safeLimit = Math.min(200, Math.max(1, parseInt(limit, 10) || 50));
  const safeOffset = Math.max(0, parseInt(offset, 10) || 0);

  // Technical & security-relevant action whitelist (strictly technical; commercial/pricing events excluded)
  const TECHNICAL_ACTIONS = [
    'login', 'logout', 'account_locked',
    'created', 'updated', 'deactivated', 'reactivated', 'suspended', 'password_reset', 'role_changed',
    // 23 Dec 2026 (Inside Sales audit DEF-IS-24): settings are audited as 'settings_changed' (routes/settings.js setSetting);
    // 'setting_updated' is kept for older rows.
    'rbac_permission_matrix_updated', 'settings_changed', 'setting_updated',
    'integration_credentials_updated', 'audit_log_exported', 'system_event'
  ];

  const cleanAction = action && typeof action === 'string' ? action.trim() : null;
  // Strict authorization: non-technical/commercial actions cannot be queried via technical logs
  if (cleanAction && !TECHNICAL_ACTIONS.includes(cleanAction) && !(panel && PANEL_LOG_ACTIONS[String(panel)])) {
    return {
      total: 0,
      limit: safeLimit,
      offset: safeOffset,
      items: []
    };
  }

  let whereClauses = ['1=1'];
  const params = [];

  const scope = panel && PANEL_LOG_ACTIONS[String(panel)];
  if (scope) {
    let jobKeys = []; try { jobKeys = db.prepare('SELECT key FROM automation_jobs WHERE panel = ?').all(scope.jobs_panel).map((r) => r.key); } catch (_) { jobKeys = []; }
    whereClauses.push(`(a.action IN (${scope.actions.map(() => '?').join(', ')}) OR (a.action IN ('settings_changed','setting_updated') AND a.entity_id IN (${scope.settings.map(() => '?').join(', ')}))${jobKeys.length
      ? ` OR (a.action = 'automation_job_run_manual' AND a.entity_id IN (${jobKeys.map(() => '?').join(', ')}))` : ''})`);
    params.push(...scope.actions, ...scope.settings, ...jobKeys);
  } else if (cleanAction) {
    whereClauses.push('a.action = ?');
    params.push(cleanAction);
  } else {
    const placeholders = TECHNICAL_ACTIONS.map(() => '?').join(', ');
    whereClauses.push(`a.action IN (${placeholders})`);
    params.push(...TECHNICAL_ACTIONS);
  }

  if (search && search.trim()) {
    whereClauses.push('(u.name LIKE ? OR u.email LIKE ? OR a.details LIKE ? OR a.entity_type LIKE ?)');
    const term = `%${search.trim()}%`;
    params.push(term, term, term, term);
  }

  if (date_from && /^\d{4}-\d{2}-\d{2}$/.test(date_from)) {
    const fromMs = new Date(date_from + 'T00:00:00Z').getTime() - IST_OFFSET_MS;
    whereClauses.push('a.created_at >= ?');
    params.push(fromMs);
  }

  if (date_to && /^\d{4}-\d{2}-\d{2}$/.test(date_to)) {
    const toMs = new Date(date_to + 'T23:59:59.999Z').getTime() - IST_OFFSET_MS;
    whereClauses.push('a.created_at <= ?');
    params.push(toMs);
  }

  const whereSql = whereClauses.join(' AND ');

  const countRow = db.prepare(`
    SELECT COUNT(*) as total
    FROM audit_logs a
    LEFT JOIN users u ON u.id = a.actor_id
    WHERE ${whereSql}
  `).get(...params);

  const total = countRow ? countRow.total : 0;

  const rows = db.prepare(`
    SELECT 
      a.id,
      a.actor_id,
      u.name as actor_name,
      u.email as actor_email,
      u.tier as actor_tier,
      a.action,
      a.entity_type,
      a.entity_id,
      a.details,
      a.created_at
    FROM audit_logs a
    LEFT JOIN users u ON u.id = a.actor_id
    WHERE ${whereSql}
    ORDER BY a.created_at DESC, a.id DESC
    LIMIT ? OFFSET ?
  `).all(...params, safeLimit, safeOffset);

  // Redaction helper for sensitive business & credential fields
  const SENSITIVE_KEYS = new Set([
    'password', 'password_hash', 'token', 'secret', 'key',
    'purchase_cost', 'margin', 'bank_account', 'account_number', 'ifsc', 'salary', 'compensation',
    'amount', 'refund_amount', 'discount_pct', 'max_discount_pct', 'financial_approval_limit', 'cost', 'price',
    'requested_terms', 'decision_reason'
  ]);

  const sanitizedRows = rows.map(r => {
    let sanitizedDetails = null;
    if (r.details) {
      if (typeof r.details === 'string') {
        try {
          const parsed = JSON.parse(r.details);
          if (typeof parsed === 'object' && parsed !== null) {
            sanitizedDetails = sanitizeObject(parsed, SENSITIVE_KEYS);
          } else {
            sanitizedDetails = r.details;
          }
        } catch (_) {
          sanitizedDetails = r.details;
        }
      } else if (typeof r.details === 'object') {
        sanitizedDetails = sanitizeObject(r.details, SENSITIVE_KEYS);
      }
    }

    return {
      id: r.id,
      timestamp: r.created_at,
      timestamp_formatted: formatIstDate(r.created_at),
      actor_id: r.actor_id,
      actor_name: r.actor_name || 'System / Automated Task',
      actor_email: r.actor_email || null,
      actor_tier: r.actor_tier || null,
      action: r.action,
      entity_type: r.entity_type,
      entity_id: r.entity_id,
      details: sanitizedDetails
    };
  });

  return {
    total,
    limit: safeLimit,
    offset: safeOffset,
    items: sanitizedRows
  };
}

function sanitizeObject(obj, sensitiveKeys) {
  if (Array.isArray(obj)) {
    return obj.map(item => typeof item === 'object' && item !== null ? sanitizeObject(item, sensitiveKeys) : item);
  }
  const result = {};
  for (const [k, v] of Object.entries(obj)) {
    const normalizedKey = k.toLowerCase();
    const containsSensitiveFragment = [
      'password', 'token', 'secret', 'api_key', 'private_key',
      'purchase_cost', 'margin', 'bank', 'account_number', 'ifsc',
      'salary', 'compensation', 'amount', 'refund', 'discount',
      'financial_approval_limit', 'cost', 'price', 'requested_terms'
    ].some(fragment => normalizedKey.includes(fragment));
    if (sensitiveKeys.has(normalizedKey) || containsSensitiveFragment) {
      result[k] = '[REDACTED_CONFIDENTIAL]';
    } else if (typeof v === 'object' && v !== null) {
      result[k] = sanitizeObject(v, sensitiveKeys);
    } else {
      result[k] = v;
    }
  }
  return result;
}

/**
 * Get Backup History (Read-Only)
 */
function getBackupHistory() {
  let backups = [];
  try {
    if (fs.existsSync(BACKUP_DIR)) {
      backups = fs.readdirSync(BACKUP_DIR)
        .filter(f => f.endsWith('.db') || f.endsWith('.sqlite'))
        .map(f => {
          const stat = fs.statSync(path.join(BACKUP_DIR, f));
          return {
            filename: f,
            size_bytes: stat.size,
            size_formatted: formatBytes(stat.size),
            created_at: stat.mtimeMs,
            created_at_formatted: formatIstDate(stat.mtimeMs)
          };
        })
        .sort((a, b) => b.created_at - a.created_at);
    }
  } catch (_) {}

  return {
    backup_directory: BACKUP_DIR,
    total_backups: backups.length,
    backups
  };
}

/**
 * Get Duplicate Candidates Review List
 */
function getDuplicateCandidates(user) {
  leadDuplicates.ensureSchema();
  // Filter for open review candidates
  const all = leadDuplicates.listFlags(user, () => true, { status: 'open' });
  // 19 Dec 2026 (X2): the IT Administrator sees the flag, the two record ids and why they matched - no customer names,
  // phones or companies (Inside Sales and managers review the records themselves).
  const flags = user && user.tier === 'crm_admin'
    ? all.map((f) => ({ id: f.id, incoming_lead_id: f.lead_id, existing_lead_id: f.matched_lead_id, reason: f.match_on || f.reason || null, status: f.status, created_at: f.created_at }))
    : all;
  return {
    count: flags.length,
    candidates: flags,
    duplicates: flags
  };
}

/**
 * 19 Dec 2026 (X2, minimum diagnostics): what IT may see about one record when a user reports a problem - ids, stages,
 * assignment, timestamps and flags. Never names, phone numbers, addresses, amounts or conversations.
 */
function recordCheck(id) {
  const key = String(id || '').trim().slice(0, 40); if (!key) return { status: 400, body: { error: 'Give a record id (ENQ-, QT-, ORD-)' } };
  const pick = (row, cols) => (row ? Object.fromEntries(cols.filter((c) => c in row).map((c) => [c, row[c]])) : null);
  let type = null; let rec = null;
  if (/^ENQ-/i.test(key)) { type = 'enquiry'; rec = pick(db.prepare('SELECT * FROM leads WHERE id = ?').get(key), ['id', 'status', 'request_type', 'source', 'state', 'branch', 'owner_id', 'dealer_id', 'created_at', 'assigned_at', 'updated_at', 'duplicate_hold', 'duplicate_of', 'assignment_failure_reason']); }
  else if (/^QT-/i.test(key)) { type = 'quotation'; rec = pick(db.prepare('SELECT * FROM quotations WHERE id = ?').get(key), ['id', 'lead_id', 'status', 'approval_status', 'version_number', 'created_by', 'created_at', 'sent_at']); }
  else if (/^ORD-/i.test(key)) { type = 'order'; rec = pick(db.prepare('SELECT * FROM orders WHERE id = ?').get(key), ['id', 'lead_id', 'stage', 'confirmation_status', 'production_status', 'dispatch_status', 'order_date', 'confirmed_at']); }
  else return { status: 400, body: { error: 'Record ids start with ENQ-, QT- or ORD-' } };
  if (!rec) return { status: 404, body: { error: 'Record not found' } };
  let history = [];
  // 23 Dec 2026 (DEF-IS-24): audit_logs has actor_id (no user_id column), so the old query failed and returned nothing.
  // Actions and who did them only - no details (they can carry customer or commercial data).
  try { history = db.prepare("SELECT a.action, a.created_at, a.actor_id, u.name AS actor_name FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id WHERE a.entity_id = ? ORDER BY a.created_at DESC, a.id DESC LIMIT 20").all(key); } catch (_) { history = []; }
  return { status: 200, body: { type, record: rec, recent_actions: history } };
}

module.exports = {
  recordCheck,
  ensureSchema,
  getOverviewMetrics,
  getIntegrationStatuses,
  getTechnicalLogs,
  getBackupHistory,
  getDuplicateCandidates,
  formatBytes,
  formatIstDate
};
