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
    live_or_active: integrations.filter(i => i.status === 'live' || i.status === 'connected').length,
    unconfigured: integrations.filter(i => i.status === 'unconfigured').length,
    simulation_or_default: integrations.filter(i => i.status === 'simulation' || i.status === 'default_secret').length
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
function getIntegrationStatuses() {
  let storedCredentials = {};
  try {
    const settingRow = db.prepare("SELECT value FROM app_settings WHERE key = 'integration_credentials'").get();
    if (settingRow && settingRow.value) {
      storedCredentials = JSON.parse(settingRow.value);
    }
  } catch (_) {}

  // 1. Website Lead Webhook (Inbound)
  const webhookSecret = process.env.LEAD_WEBHOOK_SECRET;
  const webhookConfigured = Boolean(webhookSecret && webhookSecret !== 'default-webhook-secret-change-in-production');

  // 2. WhatsApp Cloud API
  const waToken = process.env.WA_ACCESS_TOKEN;
  const waPhoneId = process.env.WA_PHONE_NUMBER_ID;
  const waConfigured = Boolean(waToken && waPhoneId);
  const waSig = getSignatureCheckStatus();

  // 3. SMTP Gateway
  const smtpHost = process.env.SMTP_HOST;
  const smtpPort = process.env.SMTP_PORT || '587';
  const smtpUser = process.env.SMTP_USER;
  const smtpConfigured = Boolean(smtpHost && smtpUser);

  // 4. Cloud Telephony (CTI)
  const isTelephonyConfigured = telephonyConfig.isConfigured();
  const telephonyProvider = telephonyConfig.provider || 'simulation';

  // 5. IndiaMART Poller
  const imKey = storedCredentials.indiamart_api_key || process.env.INDIAMART_API_KEY;
  const imConfigured = Boolean(imKey);

  // 6. Justdial Webhook
  const jdSecret = storedCredentials.justdial_webhook_secret || process.env.JUSTDIAL_WEBHOOK_SECRET;
  const jdConfigured = Boolean(jdSecret);

  // 7. Alibaba RFQ Sync
  const alibabaCreds = storedCredentials.alibaba_credentials || process.env.ALIBABA_CREDENTIALS;
  const alibabaConfigured = Boolean(alibabaCreds);

  // 8. LinkedIn Lead Gen
  const liToken = storedCredentials.linkedin_lead_gen_token || process.env.LINKEDIN_LEAD_GEN_TOKEN;
  const liConfigured = Boolean(liToken);

  // Worker last run times for integration pollers
  const workers = getWorkerStatuses();
  const imWorker = workers.find(w => w.key === 'indiamart_poller');
  const emailWorker = workers.find(w => w.key === 'email_poller');

  return [
    {
      id: 'website_webhook',
      name: 'Website Enquiry Webhook (Inbound)',
      category: 'website',
      provider: 'Technopac Web Platform / Custom Form',
      status: webhookConfigured ? 'live' : 'default_secret',
      status_label: webhookConfigured ? 'Live (Protected with Secret)' : 'Using Default Secret (Attention Required)',
      is_configured: webhookConfigured,
      completeness: webhookConfigured ? '100%' : '50%',
      secrets_masked: {
        signing_secret: webhookSecret ? 'configured (masked)' : 'not configured'
      },
      health_indicator: webhookConfigured ? 'green' : 'amber',
      notes: 'Receives customer machine inquiries and sample requests from technopac.in.'
    },
    {
      id: 'whatsapp_cloud_api',
      name: 'WhatsApp Cloud API',
      category: 'messaging',
      provider: 'Meta Business / WhatsApp Cloud API',
      status: waConfigured ? 'connected' : 'simulation',
      status_label: waConfigured ? 'Connected (Live API)' : 'Simulation / Console Mode',
      is_configured: waConfigured,
      completeness: waConfigured ? '100%' : '0%',
      secrets_masked: {
        access_token: waToken ? 'configured (masked)' : 'not configured',
        phone_number_id: waPhoneId ? 'configured (masked)' : 'not configured',
        signature_verification: waSig.signature_check ? 'active (ON)' : 'disabled'
      },
      health_indicator: waConfigured ? 'green' : 'amber',
      notes: 'Sends quotation PDFs, order notifications, and service engineer dispatch alerts.'
    },
    {
      id: 'smtp_email',
      name: 'SMTP Email Service',
      category: 'email',
      provider: smtpHost || 'Internal SMTP Dispatcher',
      status: smtpConfigured ? 'connected' : 'simulation',
      status_label: smtpConfigured ? `Connected (${smtpHost}:${smtpPort})` : 'Simulation / Console Mode',
      is_configured: smtpConfigured,
      completeness: smtpConfigured ? '100%' : '0%',
      secrets_masked: {
        host: smtpHost || 'not configured',
        username: smtpUser ? 'configured (masked)' : 'not configured',
        password: process.env.SMTP_PASS ? 'configured (masked)' : 'not configured'
      },
      health_indicator: smtpConfigured ? 'green' : 'amber',
      notes: 'Transactional quotation mailings, payslips, and customer notifications.'
    },
    {
      id: 'cloud_telephony',
      name: 'Cloud Telephony & Click-to-Call (CTI)',
      category: 'telephony',
      provider: telephonyProvider === 'myoperator' ? 'MyOperator' : (telephonyProvider === 'exotel' ? 'Exotel' : 'Simulation Engine'),
      status: isTelephonyConfigured ? 'connected' : 'simulation',
      status_label: isTelephonyConfigured ? `Live (${telephonyProvider})` : 'Simulation Mode (Self-Hosted)',
      is_configured: isTelephonyConfigured,
      completeness: isTelephonyConfigured ? '100%' : '20%',
      secrets_masked: {
        api_key: isTelephonyConfigured ? 'configured (masked)' : 'not configured',
        api_token: isTelephonyConfigured ? 'configured (masked)' : 'not configured'
      },
      health_indicator: isTelephonyConfigured ? 'green' : 'blue',
      notes: 'Outbound sales engineer click-to-dial, call recording, and disposition logging.'
    },
    {
      id: 'indiamart',
      name: 'IndiaMART Lead Poller',
      category: 'b2b_leads',
      provider: 'IndiaMART B2B Portal',
      status: imConfigured ? 'connected' : 'unconfigured',
      status_label: imConfigured ? 'Configured & Polling' : 'Awaiting Configuration (Credentials Required)',
      is_configured: imConfigured,
      completeness: imConfigured ? '100%' : '0%',
      secrets_masked: {
        api_key: imKey ? 'configured (masked)' : 'not configured'
      },
      last_sync: imWorker?.last_run ? formatIstDate(imWorker.last_run) : null,
      health_indicator: imConfigured ? 'green' : 'slate',
      notes: 'Automatically captures incoming packaging machinery leads from IndiaMART portal.'
    },
    {
      id: 'justdial',
      name: 'Justdial Lead Webhook',
      category: 'b2b_leads',
      provider: 'Justdial B2B Ingestion',
      status: jdConfigured ? 'connected' : 'unconfigured',
      status_label: jdConfigured ? 'Configured & Listening' : 'Awaiting Configuration (Credentials Required)',
      is_configured: jdConfigured,
      completeness: jdConfigured ? '100%' : '0%',
      secrets_masked: {
        webhook_secret: jdSecret ? 'configured (masked)' : 'not configured'
      },
      health_indicator: jdConfigured ? 'green' : 'slate',
      notes: 'Direct webhook ingest for buyer queries on Justdial packaging equipment listings.'
    },
    {
      id: 'alibaba',
      name: 'Alibaba RFQ Synchronizer',
      category: 'b2b_leads',
      provider: 'Alibaba International Trade',
      status: alibabaConfigured ? 'connected' : 'unconfigured',
      status_label: alibabaConfigured ? 'Configured (Live)' : 'Awaiting Configuration (Credentials Required)',
      is_configured: alibabaConfigured,
      completeness: alibabaConfigured ? '100%' : '0%',
      secrets_masked: {
        credentials: alibabaCreds ? 'configured (masked)' : 'not configured'
      },
      health_indicator: alibabaConfigured ? 'green' : 'slate',
      notes: 'Export inquiry sync from Technopac Gold Supplier storefront on Alibaba.'
    },
    {
      id: 'linkedin',
      name: 'LinkedIn Lead Gen Forms',
      category: 'b2b_leads',
      provider: 'LinkedIn Marketing Solutions',
      status: liConfigured ? 'connected' : 'unconfigured',
      status_label: liConfigured ? 'Configured (Live)' : 'Awaiting Configuration (Credentials Required)',
      is_configured: liConfigured,
      completeness: liConfigured ? '100%' : '0%',
      secrets_masked: {
        access_token: liToken ? 'configured (masked)' : 'not configured'
      },
      health_indicator: liConfigured ? 'green' : 'slate',
      notes: 'B2B sponsored content lead form sync into CRM lead queue.'
    }
  ];
}

/**
 * Filter and Sanitize Technical & Security Logs
 * Strictly strips confidential pricing, profit margins, bank details, passwords, and tokens.
 */
function getTechnicalLogs({ limit = 50, offset = 0, action = null, search = null, date_from = null, date_to = null } = {}) {
  const safeLimit = Math.min(200, Math.max(1, parseInt(limit, 10) || 50));
  const safeOffset = Math.max(0, parseInt(offset, 10) || 0);

  // Technical & security-relevant action whitelist (strictly technical; commercial/pricing events excluded)
  const TECHNICAL_ACTIONS = [
    'login', 'logout', 'account_locked',
    'created', 'updated', 'deactivated', 'reactivated', 'suspended', 'password_reset', 'role_changed',
    'rbac_permission_matrix_updated', 'setting_updated',
    'integration_credentials_updated', 'audit_log_exported', 'system_event'
  ];

  const cleanAction = action && typeof action === 'string' ? action.trim() : null;
  // Strict authorization: non-technical/commercial actions cannot be queried via technical logs
  if (cleanAction && !TECHNICAL_ACTIONS.includes(cleanAction)) {
    return {
      total: 0,
      limit: safeLimit,
      offset: safeOffset,
      items: []
    };
  }

  let whereClauses = ['1=1'];
  const params = [];

  if (cleanAction) {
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
  const flags = leadDuplicates.listFlags(user, () => true, { status: 'open' });
  return {
    count: flags.length,
    candidates: flags,
    duplicates: flags
  };
}

module.exports = {
  ensureSchema,
  getOverviewMetrics,
  getIntegrationStatuses,
  getTechnicalLogs,
  getBackupHistory,
  getDuplicateCandidates,
  formatBytes,
  formatIstDate
};
