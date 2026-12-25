'use strict';
/**
 * Super Admin maintenance (owner, 17 Nov 2026: "super admin panel having all the maintenance features").
 * One place for the owner to keep the CRM healthy, without the IT console's technical detail:
 *   status()      app, database, storage, backups, background jobs, connections - each with a plain verdict
 *   backups       take one now, list, check that a backup opens and is complete (download stays in routes/export.js)
 *   checks()      data health checks, each with a count, why it matters, and (where safe) a one-click fix
 *   fix(key)      the safe fixes: hand over enquiries of inactive owners, deactivate test logins, clear old read
 *                 notifications. Every fix is audited and needs the owner's confirmation on screen.
 *   jobs          the background jobs with their last run, and "run now" for the safe ones
 *   signOutAll()  ends every other session (e.g. after a password leak)
 * Nothing here deletes business data. Restoring a backup is not offered on screen (it replaces the live database);
 * the steps are shown instead.
 */
const fs = require('fs');
const path = require('path');
const db = require('../db');
const { audit } = require('../routes/audit-log');

const ROOT = path.resolve(__dirname, '..');
const BACKUP_DIR = () => (process.env.BACKUP_DIR ? path.resolve(process.env.BACKUP_DIR) : path.join(ROOT, 'db', 'backups'));
const UPLOADS_DIR = () => (process.env.UPLOADS_DIR ? path.resolve(process.env.UPLOADS_DIR) : path.join(ROOT, 'uploads'));
const DAY = 24 * 3600e3;
const OPEN = "status NOT IN ('won','lost')";
const has = (t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
const one = (sql, ...a) => { try { return Number((db.prepare(sql).get(...a) || {}).n) || 0; } catch (_) { return 0; } };
const SAFE_BACKUP = /^[a-zA-Z0-9_.-]+\.(db|sqlite)$/;

function dirSize(dir, budget = { files: 20000 }) {
  let total = 0; let files = 0;
  const walk = (d) => {
    let entries = []; try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch (_) { return; }
    for (const e of entries) {
      if (budget.files-- <= 0) return;
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p); else { try { total += fs.statSync(p).size; files += 1; } catch (_) { /* gone */ } }
    }
  };
  walk(dir); return { bytes: total, files };
}

function dbFile() { return db.name; }
function fileSize(p) { try { return fs.statSync(p).size; } catch (_) { return 0; } }

// ------------------------------------------------------------------ backups
function listBackups() {
  const dir = BACKUP_DIR(); fs.mkdirSync(dir, { recursive: true });
  return fs.readdirSync(dir).filter((f) => SAFE_BACKUP.test(f)).map((f) => { const s = fs.statSync(path.join(dir, f)); return { file: f, size: s.size, created_at: s.mtimeMs }; })
    .sort((a, b) => b.created_at - a.created_at);
}
async function takeBackup(user) {
  const dir = BACKUP_DIR(); fs.mkdirSync(dir, { recursive: true });
  const file = `technopac-${new Date().toISOString().replace(/[:.]/g, '-')}.sqlite`;
  await db.backup(path.join(dir, file));
  const size = fileSize(path.join(dir, file));
  audit(user.id, 'maintenance_backup', 'system', file, { size });
  return { file, size, folder: dir };
}
// Opens the backup read-only and checks it is a complete, readable copy (integrity check + the main tables).
function checkBackup(file, user) {
  if (!SAFE_BACKUP.test(String(file || ''))) return { status: 400, body: { error: 'Invalid backup name' } };
  const p = path.join(BACKUP_DIR(), file); if (!fs.existsSync(p)) return { status: 404, body: { error: 'Backup not found' } };
  const Database = require('better-sqlite3');
  let b;
  try {
    b = new Database(p, { readonly: true, fileMustExist: true });
    const integrity = b.prepare('PRAGMA quick_check').pluck().all();
    const count = (t) => { try { return b.prepare(`SELECT COUNT(*) FROM ${t}`).pluck().get(); } catch (_) { return null; } };
    const tables = { enquiries: count('leads'), quotations: count('quotations'), orders: count('orders'), payments: count('order_payments'), users: count('users') };
    const ok = integrity.length === 1 && integrity[0] === 'ok' && tables.enquiries !== null && tables.users !== null;
    audit(user.id, 'maintenance_backup_checked', 'system', file, { ok });
    return { status: 200, body: { file, ok, integrity: integrity.slice(0, 5), tables, size: fileSize(p) } };
  } catch (e) {
    return { status: 200, body: { file, ok: false, integrity: [e.message], tables: {} } };
  } finally { try { b && b.close(); } catch (_) { /* closed */ } }
}

// ------------------------------------------------------------------ background jobs
// key -> how to run it now. Only jobs that are safe to run twice (each skips what it already did).
const RUNNABLE = {
  lead_sla: () => require('../routes/leads').runSlaBreachSweep(),
  followups: () => require('../routes/tasks').runFollowupSweep(),
  approval_sla: () => require('./approval-sla').runApprovalSlaSweep(),
  collections: () => require('./collections').runCollectionsSweep(),
  payment_calls: () => require('./payment-calls').runPaymentCallSweep(),
  quotations_expiry: () => require('../routes/quotations').runQuotationExpirySweep(),
  amc_reminders: () => { const amc = require('../routes/amc'); amc.runRenewalReminderSweep(); amc.runAmcExpirySweep(); require('./amc-payments').sweep(); },
  service_sla: () => require('../routes/service-complaints').runServiceComplaintSlaSweep(),
  visit_overdue: () => { require('../routes/amc').runVisitOverdueSweep(); require('./service-engineer-ext').callbackSweep(); },
  notifications: () => require('../routes/notifications').runReminderSweep(),
};
function jobs() {
  const { getWorkerStatuses } = require('./system-status');
  // HRMS moved to its own application on 29 Oct 2026: its job is not the CRM's to watch.
  return getWorkerStatuses().filter((w) => !/^hrms$/i.test(String(w.category || ''))).map((w) => ({ key: w.key, name: w.name, category: w.category, every: w.interval_label, last_run: w.last_run, last_run_ago: w.last_run_ago,
    status: w.health_label, error: w.error || null, items: w.items_processed || 0, can_run: !!RUNNABLE[w.key] }));
}
async function runJob(key, user) {
  const fn = RUNNABLE[key]; if (!fn) return { status: 400, body: { error: 'This job cannot be run by hand' } };
  const { recordSweep } = require('./system-status');
  try {
    const r = await fn();
    const items = r && typeof r === 'object' ? Object.values(r).filter((v) => typeof v === 'number').reduce((s, v) => s + v, 0) : 0;
    recordSweep(key, { items_processed: items });
    audit(user.id, 'maintenance_job_run', 'system', key, { items });
    return { status: 200, body: { key, ok: true, items } };
  } catch (e) {
    recordSweep(key, { error: e.message });
    return { status: 200, body: { key, ok: false, error: e.message } };
  }
}

// ------------------------------------------------------------------ status
function status() {
  const now = Date.now();
  const dbBytes = fileSize(dbFile()) + fileSize(`${dbFile()}-wal`);
  let quick = 'not checked'; try { quick = db.prepare('PRAGMA quick_check').pluck().get(); } catch (e) { quick = e.message; }
  const backups = listBackups(); const latest = backups[0] || null;
  const up = dirSize(UPLOADS_DIR());
  const js = jobs(); const failed = js.filter((j) => j.status === 'Failed').length; const delayed = js.filter((j) => j.status === 'Delayed').length;
  let integrations = [];
  try { integrations = require('./it-admin-service').getIntegrationStatuses() || []; } catch (_) { integrations = []; }
  const intList = Array.isArray(integrations) ? integrations : (integrations.integrations || []);
  const connected = intList.filter((i) => i.status === 'verified').length; // 23 Dec 2026: only a verified connection counts
  const pkg = (() => { try { return require('../package.json'); } catch (_) { return {}; } })();
  const backupAgeH = latest ? Math.round((now - latest.created_at) / 3600e3) : null;
  return {
    checked_at: now,
    app: { version: pkg.version || '', node: process.version, uptime_seconds: Math.round(process.uptime()), environment: process.env.NODE_ENV || 'development' },
    database: { bytes: dbBytes, check: quick, verdict: quick === 'ok' ? 'ok' : 'problem' },
    storage: { uploads_bytes: up.bytes, uploads_files: up.files },
    backups: { count: backups.length, latest, age_hours: backupAgeH, verdict: !latest ? 'problem' : backupAgeH > 30 ? 'warn' : 'ok', folder: BACKUP_DIR() },
    jobs: { total: js.length, failed, delayed, verdict: failed ? 'problem' : delayed ? 'warn' : 'ok' },
    connections: { total: intList.length, connected, verdict: 'info' },
  };
}

// ------------------------------------------------------------------ data health checks
const TEST_EMAIL = '%@technopac.test';
function inactiveOwnerLeads() {
  return db.prepare(`SELECT l.owner_id, u.name, COUNT(*) n FROM leads l JOIN users u ON u.id = l.owner_id
    WHERE l.${OPEN} AND (u.is_active = 0 OR COALESCE(u.account_status, 'active') IN ('deactivated', 'suspended')) GROUP BY l.owner_id`).all();
}
function checks(user) {
  const inactive = inactiveOwnerLeads();
  const openNoStep = one(`SELECT COUNT(*) n FROM leads l WHERE l.${OPEN} AND l.callback_at IS NULL
    ${has('tasks') ? "AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.lead_id = l.id AND t.status IN ('open','scheduled','overdue'))" : ''}`);
  const dupGroups = one(`SELECT COUNT(*) n FROM (SELECT substr(replace(replace(replace(phone,' ',''),'-',''),'+',''), -10) p FROM leads
    WHERE ${OPEN} AND phone IS NOT NULL AND length(phone) >= 10 GROUP BY p HAVING COUNT(*) > 1)`);
  const staleTasks = has('tasks') ? one("SELECT COUNT(*) n FROM tasks WHERE status IN ('open','scheduled','overdue') AND COALESCE(due_at, 0) > 0 AND due_at < ?", Date.now() - 30 * DAY) : 0;
  const orphanOrders = one('SELECT COUNT(*) n FROM orders o WHERE NOT EXISTS (SELECT 1 FROM leads l WHERE l.id = o.lead_id)');
  const noState = one(`SELECT COUNT(*) n FROM leads WHERE ${OPEN} AND (state IS NULL OR trim(state) = '')`);
  const testAccounts = one("SELECT COUNT(*) n FROM users WHERE is_active = 1 AND lower(email) LIKE ? AND id != ?", TEST_EMAIL, user.id);
  const oldRead = has('notifications') ? one("SELECT COUNT(*) n FROM notifications WHERE read_at IS NOT NULL AND read_at < ?", Date.now() - 90 * DAY) : 0;
  let quick = 'ok'; try { quick = db.prepare('PRAGMA quick_check').pluck().get(); } catch (e) { quick = e.message; }
  const row = (key, label, count, why, severity, extra = {}) => ({ key, label, count, why, severity: count ? severity : 'ok', ...extra });
  return [
    row('database', 'Database check', quick === 'ok' ? 0 : 1, quick === 'ok' ? 'The database file is complete and readable.' : `The database check reported: ${quick}. Take a backup now and contact IT.`, 'problem'),
    row('inactive_owner_enquiries', 'Open enquiries owned by people who left', inactive.reduce((s, r) => s + r.n, 0),
      'Nobody calls these customers. The fix hands them to each person\'s manager (or the unassigned queue).', 'problem',
      { fix: 'Hand them over', detail: inactive.map((r) => `${r.name}: ${r.n}`).join(', ') }),
    row('unassigned_enquiries', 'Open enquiries without an owner', one(`SELECT COUNT(*) n FROM leads WHERE ${OPEN} AND owner_id IS NULL`),
      'Assign them from Enquiries, or use "Share new enquiries by state" on the Dashboard.', 'warn', { open: 'enquiries' }),
    row('no_next_step', 'Open enquiries with no next step', openNoStep, 'No call-back and no open task: they can be forgotten. The salesman should log a call with a call-back.', 'warn', { open: 'salessheet' }),
    row('no_state', 'Open enquiries without a state', noState, 'They cannot be assigned or reported by state. Add the state on the enquiry.', 'warn', { open: 'enquiries' }),
    row('duplicate_phones', 'Possible duplicate enquiries (same phone)', dupGroups, 'The same customer may be called by two people. Review them in Customers.', 'warn', { open: 'customers' }),
    row('stale_tasks', 'Call-backs more than 30 days overdue', staleTasks, 'Old call-backs clutter My Day and the figures. The salesman should call or close the enquiry.', 'warn', { open: 'salessheet' }),
    row('orphan_orders', 'Orders without an enquiry', orphanOrders, 'An order whose enquiry no longer exists. Tell IT; nothing is changed automatically.', 'problem'),
    row('test_accounts', 'Test logins still active (*@technopac.test)', testAccounts, 'Test logins must be switched off before go-live. Your own login is never switched off here.', 'warn', { fix: 'Switch them off' }),
    row('old_notifications', 'Read notifications older than 90 days', oldRead, 'Already read and old. Clearing them keeps notification lists fast. Unread ones are never removed.', 'info', { fix: 'Clear them' }),
  ];
}

// ------------------------------------------------------------------ fixes (each confirmed on screen, audited)
function fix(key, user) {
  const now = Date.now();
  if (key === 'inactive_owner_enquiries') {
    const handOver = require('./leaver-handover').handOver; let moved = 0; const people = [];
    for (const r of inactiveOwnerLeads()) { const h = handOver(r.owner_id, user.id) || {}; moved += h.moved || 0; people.push({ user: r.name, moved: h.moved || 0, to: h.to ? h.to.name : 'unassigned queue' }); }
    audit(user.id, 'maintenance_fix', 'system', key, { moved });
    return { key, done: true, message: `${moved} enquir${moved === 1 ? 'y' : 'ies'} handed over.`, people };
  }
  if (key === 'test_accounts') {
    const list = db.prepare("SELECT id, name, email FROM users WHERE is_active = 1 AND lower(email) LIKE ? AND id != ?").all(TEST_EMAIL, user.id);
    const sec = (() => { try { return require('./security'); } catch (_) { return null; } })();
    let moved = 0;
    for (const u of list) {
      db.prepare("UPDATE users SET is_active = 0, account_status = 'deactivated' WHERE id = ?").run(u.id);
      if (sec) try { sec.endUserSessions(u.id, 'test_account_switched_off'); } catch (_) { /* no sessions table */ }
      try { moved += (require('./leaver-handover').handOver(u.id, user.id) || {}).moved || 0; } catch (_) { /* nothing to hand over */ }
      audit(user.id, 'deactivated', 'user', u.id, { name: u.name, email: u.email, via: 'maintenance_test_accounts' });
    }
    audit(user.id, 'maintenance_fix', 'system', key, { switched_off: list.length, enquiries_moved: moved });
    return { key, done: true, message: `${list.length} test login${list.length === 1 ? '' : 's'} switched off${moved ? `; ${moved} of their open enquiries handed over` : ''}.` };
  }
  if (key === 'old_notifications') {
    const n = has('notifications') ? db.prepare('DELETE FROM notifications WHERE read_at IS NOT NULL AND read_at < ?').run(now - 90 * DAY).changes : 0;
    audit(user.id, 'maintenance_fix', 'system', key, { removed: n });
    return { key, done: true, message: `${n} old read notification${n === 1 ? '' : 's'} cleared.` };
  }
  return null;
}

// ------------------------------------------------------------------ sessions
function signOutAll(user) {
  const sec = require('./security');
  const ids = db.prepare('SELECT id FROM users WHERE id != ?').pluck().all(user.id);
  let ended = 0; for (const id of ids) ended += sec.endUserSessions(id, 'signed_out_by_super_admin');
  audit(user.id, 'maintenance_sign_out_all', 'system', 'sessions', { sessions_ended: ended });
  return { ended };
}

module.exports = { status, listBackups, takeBackup, checkBackup, jobs, runJob, checks, fix, signOutAll, RUNNABLE };
