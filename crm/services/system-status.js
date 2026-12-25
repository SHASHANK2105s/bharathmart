/**
 * Technopac CRM - System Health, Background Operations & Diagnostic Status
 * Provides safe, truthful telemetry on database integrity, gateway connectivity,
 * and background worker sweep executions for the Super Admin Control Tower.
 */

const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.join(__dirname, '..');
const DB_FILE = path.join(ROOT_DIR, 'db', 'technopac.db');
const WAL_FILE = path.join(ROOT_DIR, 'db', 'technopac.db-wal');
const BACKUP_DIR = path.join(ROOT_DIR, 'db', 'backups');
const activeTrackedSweeps = new Map();

// In-memory registry of background workers and their execution state
const workerRegistry = {
  lead_sla: {
    key: 'lead_sla',
    name: 'Lead Response SLA Sweep',
    category: 'Sales SLA',
    interval_ms: 15 * 60 * 1000,
    interval_label: '15 min',
    last_run: null,
    status: 'idle',
    items_processed: 0,
    error: null,
  },
  service_sla: {
    key: 'service_sla',
    name: 'Service Complaint SLA Sweep',
    category: 'Service SLA',
    interval_ms: 15 * 60 * 1000,
    interval_label: '15 min',
    last_run: null,
    status: 'idle',
    items_processed: 0,
    error: null,
  },
  amc_reminders: {
    key: 'amc_reminders',
    name: 'AMC Renewal Reminder Sweep',
    category: 'AMC Contracts',
    interval_ms: 15 * 60 * 1000,
    interval_label: '15 min',
    last_run: null,
    status: 'idle',
    items_processed: 0,
    error: null,
  },
  amc_expiry: {
    key: 'amc_expiry',
    name: 'AMC Expiry Sweep',
    category: 'AMC Contracts',
    interval_ms: 15 * 60 * 1000,
    interval_label: '15 min',
    last_run: null,
    status: 'idle',
    items_processed: 0,
    error: null,
  },
  hrms_work_reminders: {
    key: 'hrms_work_reminders',
    name: 'HR Task & Daily Report Reminders',
    category: 'HRMS',
    interval_ms: 15 * 60 * 1000,
    interval_label: '15 min',
    last_run: null,
    status: 'idle',
    items_processed: 0,
    error: null,
  },
  collections: {
    key: 'collections',
    name: 'Payment Collection Reminders & Escalation',
    category: 'Accounts',
    interval_ms: 60 * 60 * 1000,
    interval_label: '1 hour',
    last_run: null,
    status: 'idle',
    items_processed: 0,
    error: null,
  },
  // lead_details_missing retired 23 Dec 2026 (Inside Sales Batch C, DEF-IS-19).
  approval_sla: {
    key: 'approval_sla',
    name: 'Discount Approval Reminder & Escalation Sweep',
    category: 'Quotations',
    interval_ms: 15 * 60 * 1000,
    interval_label: '15 min',
    last_run: null,
    status: 'idle',
    items_processed: 0,
    error: null,
  },
  visit_overdue: {
    key: 'visit_overdue',
    name: 'Overdue AMC Visit Reminders, Escalation and Engineer Callbacks',
    category: 'Field Service',
    interval_ms: 15 * 60 * 1000,
    interval_label: '15 min',
    last_run: null,
    status: 'idle',
    items_processed: 0,
    error: null,
  },
  notifications: {
    key: 'notifications',
    name: 'Scheduled Notifications Sweep',
    category: 'Notifications',
    interval_ms: 5 * 60 * 1000,
    interval_label: '5 min',
    last_run: null,
    status: 'idle',
    items_processed: 0,
    error: null,
  },
  quotations_expiry: {
    key: 'quotations_expiry',
    name: 'Quotation Expiry Sweep',
    category: 'Quotations',
    interval_ms: 5 * 60 * 1000,
    interval_label: '5 min',
    last_run: null,
    status: 'idle',
    items_processed: 0,
    error: null,
  },
  followups: {
    key: 'followups',
    name: 'Overdue Follow-ups Sweep',
    category: 'Tasks & Follow-ups',
    interval_ms: 5 * 60 * 1000,
    interval_label: '5 min',
    last_run: null,
    status: 'idle',
    items_processed: 0,
    error: null,
  },
  client_reminders: {
    key: 'client_reminders',
    name: 'Client Reminders Ladder Sweep',
    category: 'Customer Messaging',
    interval_ms: 15 * 60 * 1000,
    interval_label: '15 min',
    last_run: null,
    status: 'idle',
    items_processed: 0,
    error: null,
  },
  visit_reminders: {
    key: 'visit_reminders',
    name: 'Visit Reminder E-mails (day before / on the day)',
    category: 'Customer Messaging',
    interval_ms: 15 * 60 * 1000,
    interval_label: '15 min',
    last_run: null,
    status: 'idle',
    items_processed: 0,
    error: null,
  },
  auto_assign: {
    key: 'auto_assign',
    name: 'Automatic Enquiry Assignment',
    category: 'Sales Assignment',
    interval_ms: 5 * 60 * 1000,
    interval_label: '5 min (and at every check-in)',
    last_run: null,
    status: 'idle',
    items_processed: 0,
    error: null,
  },
  capture_auto_retry: {
    key: 'capture_auto_retry',
    name: 'Failed Capture Automatic Retry (temporary errors only)',
    category: 'Lead Capture',
    interval_ms: 5 * 60 * 1000,
    interval_label: '5 min',
    last_run: null,
    status: 'idle',
    items_processed: 0,
    error: null,
  },
  inside_sales_automation: {
    key: 'inside_sales_automation',
    name: 'Inside Sales Automation (location fixed from PIN code, ad test leads dismissed)',
    category: 'Lead Capture',
    interval_ms: 2 * 60 * 1000,
    interval_label: '2 min',
    last_run: null,
    status: 'idle',
    items_processed: 0,
    error: null,
  },
  se_day_plan: {
    key: 'se_day_plan',
    name: 'Sales Engineer Day Summaries (team summary for managers, missed check-outs)',
    category: 'Sales Assignment',
    interval_ms: 10 * 60 * 1000,
    interval_label: '10 min (sent once a day)',
    last_run: null,
    status: 'idle',
    items_processed: 0,
    error: null,
  },
  daily_backup: {
    key: 'daily_backup',
    name: 'Automatic Daily Backup (database + uploaded files)',
    category: 'Data Safety',
    interval_ms: 60 * 60 * 1000,
    interval_label: 'hourly check, one copy a day',
    last_run: null,
    status: 'idle',
    items_processed: 0,
    error: null,
  },
  attendance_missed_checkout: {
    key: 'attendance_missed_checkout',
    name: 'Missed Check-out Close (last activity)',
    category: 'Attendance',
    interval_ms: 15 * 60 * 1000,
    interval_label: '15 min',
    last_run: null,
    status: 'idle',
    items_processed: 0,
    error: null,
  },
  email_imap: {
    key: 'email_imap',
    name: 'Inbound Email IMAP Poller',
    category: 'Lead Ingestion',
    interval_ms: 15 * 60 * 1000,
    interval_label: '15 min',
    last_run: null,
    status: 'idle',
    items_processed: 0,
    error: null,
  },
  indiamart_poller: {
    key: 'indiamart_poller',
    name: 'IndiaMART CRM Poller',
    category: 'Lead Ingestion',
    interval_ms: 15 * 60 * 1000,
    interval_label: '15 min',
    last_run: null,
    status: 'idle',
    items_processed: 0,
    error: null,
  },
  bharatmart_poller: {
    key: 'bharatmart_poller',
    name: 'Bharat Mart Enquiry Poller',
    category: 'Lead Ingestion',
    interval_ms: 15 * 60 * 1000,
    interval_label: '15 min',
    last_run: null,
    status: 'idle',
    items_processed: 0,
    error: null,
  },
};

/**
 * Record a sweep execution
 * @param {string} key Worker key
 * @param {object} [result] Optional sweep stats
 */
function recordSweep(key, result = {}) {
  // 17 Dec 2026: watched sources (auto-assign, backup, e-mail inbox) alert IT, then Super Admin
  try { const a = require('./system-failure-alerts'); if (result.error) a.noteFailure(key, result.error); else a.noteSuccess(key); } catch (_) { /* never break the sweep */ }
  const worker = workerRegistry[key];
  if (!worker) return;
  worker.last_run = Date.now();
  if (result.error) {
    worker.status = 'error';
    worker.error = String(result.error);
  } else {
    worker.status = 'healthy';
    worker.error = null;
    if (result.items_processed !== undefined) {
      worker.items_processed = result.items_processed;
    }
  }
}

function runTrackedSweep(key, sweep) {
  const active = activeTrackedSweeps.get(key);
  if (active) return active;

  const execution = Promise.resolve().then(async () => {
    let result;
    try {
      result = await sweep();
    } catch (err) {
      recordSweep(key, { error: err && err.message ? err.message : String(err) });
      throw err;
    }

    if (result == null) return result;
    if (result.success === true && !result.error) {
      recordSweep(key, {
        items_processed: result.items_processed ?? result.polled,
      });
    } else {
      recordSweep(key, { error: result.error || 'Sweep did not report success' });
    }
    return result;
  });

  let tracked;
  tracked = execution.finally(() => {
    if (activeTrackedSweeps.get(key) === tracked) activeTrackedSweeps.delete(key);
  });
  activeTrackedSweeps.set(key, tracked);
  return tracked;
}

/**
 * Get all background worker statuses
 */
function getWorkerStatuses() {
  const now = Date.now();
  // 21 Dec 2026: the in-memory view is empty after a restart; the shared engine keeps every run in the database, so the
  // last run and error come from there until the job runs again, and jobs not listed above are shown too.
  let saved = {};
  try {
    const d = require('../db');
    d.prepare('SELECT key, label, panel, interval_ms, last_finished_at, last_error, consecutive_failures FROM automation_jobs').all().forEach((r) => { saved[r.key] = r; });
  } catch (_) { saved = {}; }
  const rows = Object.values(workerRegistry).map((w) => {
    const s = saved[w.key];
    if (!w.last_run && s && s.last_finished_at) return { ...w, last_run: Number(s.last_finished_at), status: s.consecutive_failures ? 'error' : 'healthy', error: s.consecutive_failures ? s.last_error : null };
    return w;
  });
  Object.values(saved).forEach((s) => {
    if (workerRegistry[s.key]) return;
    const mins = Math.round(Number(s.interval_ms) / 60000);
    rows.push({ key: s.key, name: s.label, category: s.panel, interval_ms: Number(s.interval_ms), interval_label: mins >= 60 ? `${Math.round(mins / 60)} hour` : `${mins} min`,
      last_run: s.last_finished_at ? Number(s.last_finished_at) : null, status: s.consecutive_failures ? 'error' : (s.last_finished_at ? 'healthy' : 'idle'), items_processed: 0, error: s.consecutive_failures ? s.last_error : null });
  });
  return rows.map((w) => {
    let healthLabel = 'Healthy';
    let healthColor = '#16a34a';

    if (!w.last_run) {
      healthLabel = 'Standby / Scheduled';
      healthColor = '#64748b';
    } else if (w.status === 'error') {
      healthLabel = 'Failed';
      healthColor = '#dc2626';
    } else {
      // If elapsed > 2x interval, mark as delayed
      const elapsed = now - w.last_run;
      if (elapsed > w.interval_ms * 2.5) {
        healthLabel = 'Delayed';
        healthColor = '#d97706';
      }
    }

    return {
      ...w,
      health_label: healthLabel,
      health_color: healthColor,
      last_run_ago: w.last_run ? formatDurationAgo(now - w.last_run) : 'Pending first sweep',
    };
  });
}

function formatDurationAgo(ms) {
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m ago`;
}

/**
 * Perform SQLite integrity check and gather database stats
 * @param {import('better-sqlite3').Database} db
 */
function getDatabaseDiagnostics(db) {
  let integrity = 'unknown';
  try {
    const row = db.prepare('PRAGMA integrity_check').get();
    integrity = row ? Object.values(row)[0] : 'ok';
  } catch (err) {
    integrity = 'error: ' + (err.message || 'check failed');
  }

  // File size metrics
  let dbSizeBytes = 0;
  let walSizeBytes = 0;
  try {
    const targetDb = process.env.TEST_DB_PATH || DB_FILE;
    if (fs.existsSync(targetDb)) {
      dbSizeBytes = fs.statSync(targetDb).size;
    }
    const targetWal = targetDb + '-wal';
    if (fs.existsSync(targetWal)) {
      walSizeBytes = fs.statSync(targetWal).size;
    }
  } catch (_) {}

  // Backup files stats
  let backupFiles = [];
  try {
    if (fs.existsSync(BACKUP_DIR)) {
      backupFiles = fs.readdirSync(BACKUP_DIR)
        .filter((f) => f.endsWith('.db') || f.endsWith('.sqlite'))
        .map((f) => {
          const stat = fs.statSync(path.join(BACKUP_DIR, f));
          return { filename: f, size_bytes: stat.size, created_at: stat.mtimeMs };
        })
        .sort((a, b) => b.created_at - a.created_at);
    }
  } catch (_) {}

  // Key table row counts
  const tables = ['leads', 'users', 'orders', 'quotations', 'service_complaints', 'amc', 'attendance', 'branches', 'audit_logs'];
  const tableCounts = {};
  for (const t of tables) {
    try {
      tableCounts[t] = db.prepare(`SELECT COUNT(*) as c FROM ${t}`).get().c;
    } catch (_) {
      tableCounts[t] = 0;
    }
  }

  const isHealthy = integrity === 'ok' || integrity.toLowerCase().includes('ok');
  return {
    integrity: isHealthy ? 'Healthy (Passed)' : integrity,
    integrity_check: isHealthy ? 'ok' : integrity,
    status: isHealthy ? 'Operational' : 'Attention',
    is_healthy: isHealthy,
    db_size_mb: +(dbSizeBytes / (1024 * 1024)).toFixed(2),
    file_size_formatted: `${(dbSizeBytes / (1024 * 1024)).toFixed(2)} MB`,
    wal_size_kb: +(walSizeBytes / 1024).toFixed(1),
    wal_size_formatted: `${(walSizeBytes / 1024).toFixed(1)} KB`,
    backups_count: backupFiles.length,
    backup_files_count: backupFiles.length,
    latest_backup: backupFiles.length > 0 ? backupFiles[0] : null,
    tables: tableCounts,
    table_counts: tableCounts,
  };
}

/**
 * Returns safe diagnostic payload (zero secrets exposed)
 * @param {import('better-sqlite3').Database} db
 */
function getSystemHealthPayload(db) {
  const dbDiag = getDatabaseDiagnostics(db);
  const workers = getWorkerStatuses();

  // Communication Gateways status (Safe, boolean / safe label only)
  const telephonyConfig = require('../config/telephony');
  const sigStatus = require('./whatsapp-signature').getSignatureCheckStatus();

  let smtpConfigured = !!process.env.SMTP_HOST;
  let waConfigured = !!(process.env.WA_ACCESS_TOKEN && process.env.WA_PHONE_NUMBER_ID);
  let webhookConfigured = !!process.env.LEAD_WEBHOOK_SECRET;

  const gateways = {
    smtp: {
      name: 'SMTP Email Gateway',
      status: smtpConfigured ? 'Connected (Live)' : 'Simulation / Console Mode',
      is_configured: smtpConfigured,
      indicator: smtpConfigured ? 'green' : 'amber',
    },
    whatsapp: {
      name: 'WhatsApp Cloud API',
      status: waConfigured ? 'Connected (Live API)' : 'Simulation / Log Mode',
      is_configured: waConfigured,
      signature_check: sigStatus.signature_check ? 'Active (ON)' : 'Disabled (OFF)',
      indicator: waConfigured ? 'green' : 'amber',
    },
    telephony: {
      name: 'Cloud Telephony (CTI)',
      status: telephonyConfig.provider === 'myoperator' ? 'Live (MyOperator)' : (telephonyConfig.provider === 'exotel' ? 'Live (Exotel)' : 'Simulation / Self-Hosted'),
      provider: telephonyConfig.provider,
      mode: telephonyConfig.mode,
      channels: '5×2 Channels',
      indicator: telephonyConfig.isConfigured() ? 'green' : 'blue',
    },
    inbound_webhook: {
      name: 'B2B Inbound Webhooks',
      status: webhookConfigured ? 'Active (Secret Secured)' : 'Default Secret Active',
      is_configured: webhookConfigured,
      indicator: 'green',
    },
  };

  // Node runtime & system memory
  const mem = process.memoryUsage();
  const runtime = {
    node_version: process.version,
    uptime_seconds: Math.floor(process.uptime()),
    uptime_formatted: formatDurationAgo(Math.floor(process.uptime() * 1000)),
    rss_mb: +(mem.rss / (1024 * 1024)).toFixed(1),
    memory_rss_mb: +(mem.rss / (1024 * 1024)).toFixed(1),
    heap_used_mb: +(mem.heapUsed / (1024 * 1024)).toFixed(1),
    memory_heap_mb: +(mem.heapUsed / (1024 * 1024)).toFixed(1),
    heap_total_mb: +(mem.heapTotal / (1024 * 1024)).toFixed(1),
  };

  return {
    database: dbDiag,
    gateways,
    workers,
    background_workers: workers,
    runtime,
    system: runtime,
    timestamp: Date.now(),
  };
}

module.exports = {
  recordSweep,
  runTrackedSweep,
  getWorkerStatuses,
  getDatabaseDiagnostics,
  getSystemHealthPayload,
};
