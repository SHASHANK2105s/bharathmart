'use strict';
// Persistent record of the background automation jobs (13 Dec 2026, owner brief "Automatic reminders, escalations
// and administration"). services/system-status keeps an in-memory view that is lost on restart; this module stores
// every run in the database so the IT Administrator can see the last success, next run, failures and retries, and
// can run a job again safely. Jobs are idempotent sweeps (each notice is recorded once), so a run after a restart
// catches up whatever fell due while the server was down without sending anything twice.
//
// IT Administrator scope: run-now / retry / acknowledge only. Business SLA timings, escalation authority, ownership
// and approvals are not changed from here.
const db = require('../db');

const jobs = new Map(); // key -> { key, label, panel, interval_ms, fn }
let ready = false;
function ensureSchema() {
  if (ready) return;
  db.exec(`CREATE TABLE IF NOT EXISTS automation_jobs (
      key TEXT PRIMARY KEY, label TEXT NOT NULL, panel TEXT NOT NULL, interval_ms INTEGER NOT NULL,
      last_started_at INTEGER, last_finished_at INTEGER, last_success_at INTEGER, last_failure_at INTEGER, last_error TEXT,
      consecutive_failures INTEGER NOT NULL DEFAULT 0, next_run_at INTEGER, runs INTEGER NOT NULL DEFAULT 0,
      it_alerted_at INTEGER, updated_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS automation_job_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT, job_key TEXT NOT NULL, trigger TEXT NOT NULL, actor_id INTEGER,
      started_at INTEGER NOT NULL, finished_at INTEGER, status TEXT NOT NULL, summary TEXT, error TEXT);
    CREATE INDEX IF NOT EXISTS idx_automation_job_runs_key ON automation_job_runs(job_key, started_at DESC);`);
  try { db.exec('ALTER TABLE automation_jobs ADD COLUMN sa_alerted_at INTEGER'); } catch (_) { /* already there */ }
  ready = true;
}

function register(key, { label, panel, intervalMs, fn, alertAfter = 3 }) {
  ensureSchema();
  jobs.set(key, { key, label, panel, interval_ms: intervalMs, fn, alertAfter: Math.max(1, Number(alertAfter) || 3) });
  const now = Date.now();
  db.prepare(`INSERT INTO automation_jobs (key,label,panel,interval_ms,updated_at) VALUES (?,?,?,?,?)
    ON CONFLICT(key) DO UPDATE SET label=excluded.label, panel=excluded.panel, interval_ms=excluded.interval_ms, updated_at=excluded.updated_at`)
    .run(key, label, panel, intervalMs, now);
}

function itAdmins() {
  return db.prepare("SELECT id FROM users WHERE is_active=1 AND tier='crm_admin'").all().map((u) => Number(u.id));
}
/** Tells the IT Administrator once per failure streak (3 failures in a row), and once when it recovers. */
function alertIt(job, row, kind) {
  try {
    const ids = itAdmins(); if (!ids.length) return;
    const { insertNotification } = require('../routes/notifications');
    const title = kind === 'failing' ? `Automation failing: ${job.label}` : `Automation recovered: ${job.label}`;
    const message = kind === 'failing'
      ? `${job.label} failed ${row.consecutive_failures} times in a row. Last error: ${String(row.last_error || '').slice(0, 200)}. Open IT Admin > Automation to retry.`
      : `${job.label} is running normally again.`;
    ids.forEach((uid) => insertNotification('automation_job_failed', 0, { entity_id: `automation:${job.key}:${kind}:${row.last_failure_at || row.last_success_at}:${uid}`, user_id: uid, title, message }));
  } catch (_) { /* alerting must never break the job */ }
}

// Unresolved critical technical issue -> Super Admin (17 Dec 2026 owner escalation table): a job still failing this long
// after IT was told is reported once to every Super Admin. Recovery is reported to them as well.
const SUPER_ADMIN_AFTER_MS = 4 * 60 * 60 * 1000;
function alertSuperAdmin(job, row, kind) {
  try {
    const ids = db.prepare("SELECT id FROM users WHERE is_active=1 AND tier='super_admin'").all().map((u) => Number(u.id));
    if (!ids.length) return;
    const { insertNotification } = require('../routes/notifications');
    const title = kind === 'failing' ? `Unresolved technical failure: ${job.label}` : `Automation recovered: ${job.label}`;
    const message = kind === 'failing'
      ? `${job.label} has failed ${row.consecutive_failures} times in a row and is still failing hours after IT was told. Last error: ${String(row.last_error || '').slice(0, 200)}.`
      : `${job.label} is running normally again.`;
    ids.forEach((uid) => insertNotification('automation_job_failed', 0, { entity_id: `automation:${job.key}:sa-${kind}:${row.it_alerted_at || row.last_success_at}:${uid}`, user_id: uid, title, message }));
  } catch (_) { /* alerting must never break the job */ }
}

// 21 Dec 2026 (master automation audit): every background job of the CRM runs through this module, not only the Inside
// Sales and service jobs. A job may be asynchronous (it returns a promise); a second run of the same job while one is still
// going is skipped instead of overlapping, so slow mail or provider calls never send anything twice.
const running = new Set();
const PROCESS_STARTED_AT = Date.now();
/**
 * 23 Dec 2026 (Batch B): a run cut off by a stop or crash of the server stays "running" in the history for ever. On start
 * such runs (begun before this process started) are closed as 'interrupted' and counted as a failure, so IT sees them and
 * the startup catch-up run does the work once (each job itself skips what it already processed).
 */
function closeInterruptedRuns(now = Date.now()) {
  ensureSchema();
  const rows = db.prepare("SELECT id, job_key FROM automation_job_runs WHERE status='running' AND started_at < ?").all(PROCESS_STARTED_AT);
  for (const r of rows) {
    db.prepare("UPDATE automation_job_runs SET status='interrupted', finished_at=?, error=? WHERE id=? AND status='running'")
      .run(now, 'The server stopped during this run; the next run picks up the work.', r.id);
    db.prepare('UPDATE automation_jobs SET last_failure_at=?, last_error=?, updated_at=? WHERE key=?')
      .run(now, 'Previous run interrupted by a server stop', now, r.job_key);
  }
  return rows.length;
}
function countsOf(result) {
  const out = {};
  Object.entries(result).forEach(([k, v]) => {
    if (typeof v === 'number' || typeof v === 'boolean') out[k] = v;
    else if (Array.isArray(v)) out[k] = v.length;
    else if (k === 'status' && typeof v === 'string') out[k] = v.slice(0, 40);
  });
  return out;
}
function errorOf(err) { return String(err && err.message ? err.message : err).slice(0, 500); }

/** Runs one job, records the run, and returns { status, summary | error } (a promise of it for an asynchronous job). */
function run(key, trigger = 'schedule', actorId = null) {
  ensureSchema();
  const job = jobs.get(key);
  if (!job) return { status: 'unknown', error: `No automation job "${key}"` };
  if (running.has(key)) return { status: 'skipped', error: 'The previous run of this job is still going.' };
  const started = Date.now();
  const runId = db.prepare("INSERT INTO automation_job_runs (job_key,trigger,actor_id,started_at,status) VALUES (?,?,?,?,'running')").run(key, trigger, actorId, started).lastInsertRowid;
  db.prepare('UPDATE automation_jobs SET last_started_at=?, updated_at=? WHERE key=?').run(started, started, key);
  let result; let error = null;
  try {
    if (process.env.AUTOMATION_FAIL_JOB && process.env.AUTOMATION_FAIL_JOB === key) throw new Error('Simulated job failure (test switch AUTOMATION_FAIL_JOB)');
    result = job.fn({ trigger, actorId }); // 23 Dec 2026: a job may tell a manual Run Now from a scheduled run
  } catch (err) { error = errorOf(err); }
  if (!error && result && typeof result.then === 'function') {
    running.add(key);
    return result.then((r) => finish(job, key, runId, r, null), (err) => finish(job, key, runId, null, errorOf(err)))
      .finally(() => running.delete(key));
  }
  return finish(job, key, runId, result, error);
}

function finish(job, key, runId, result, error) {
  // A job that reports { success: false, error } did not do its work, even though it did not throw.
  if (!error && result && typeof result === 'object' && result.success === false) error = String(result.error || 'The job did not report success').slice(0, 500);
  const finished = Date.now();
  const next = finished + job.interval_ms;
  if (error) {
    db.prepare("UPDATE automation_job_runs SET finished_at=?, status='failed', error=? WHERE id=?").run(finished, error, runId);
    db.prepare('UPDATE automation_jobs SET last_finished_at=?, last_failure_at=?, last_error=?, consecutive_failures=consecutive_failures+1, next_run_at=?, runs=runs+1, updated_at=? WHERE key=?')
      .run(finished, finished, error, next, finished, key);
    const row = db.prepare('SELECT * FROM automation_jobs WHERE key=?').get(key);
    if (row.consecutive_failures >= (job.alertAfter || 3) && !row.it_alerted_at) { alertIt(job, row, 'failing'); db.prepare('UPDATE automation_jobs SET it_alerted_at=? WHERE key=?').run(finished, key); }
    else if (row.it_alerted_at && !row.sa_alerted_at && finished - Number(row.it_alerted_at) >= SUPER_ADMIN_AFTER_MS) { alertSuperAdmin(job, row, 'failing'); db.prepare('UPDATE automation_jobs SET sa_alerted_at=? WHERE key=?').run(finished, key); }
    try { require('./system-status').recordSweep(key, { error }); } catch (_) { /* optional */ }
    return { status: 'failed', error };
  }
  // IT sees counts only: lists a job returns (customers, enquiries, messages) never go into the run history.
  const summary = result && typeof result === 'object' ? JSON.stringify(countsOf(result)).slice(0, 1000) : (typeof result === 'number' ? JSON.stringify({ items: result }) : null);
  db.prepare("UPDATE automation_job_runs SET finished_at=?, status='success', summary=? WHERE id=?").run(finished, summary, runId);
  const before = db.prepare('SELECT it_alerted_at, sa_alerted_at FROM automation_jobs WHERE key=?').get(key);
  db.prepare('UPDATE automation_jobs SET last_finished_at=?, last_success_at=?, consecutive_failures=0, last_error=NULL, it_alerted_at=NULL, sa_alerted_at=NULL, next_run_at=?, runs=runs+1, updated_at=? WHERE key=?')
    .run(finished, finished, next, finished, key);
  if (before && before.it_alerted_at) alertIt(job, db.prepare('SELECT * FROM automation_jobs WHERE key=?').get(key), 'recovered');
  if (before && before.sa_alerted_at) alertSuperAdmin(job, db.prepare('SELECT * FROM automation_jobs WHERE key=?').get(key), 'recovered');
  try { require('./system-status').recordSweep(key, { items_processed: result && typeof result === 'object' ? Object.values(result).filter((v) => typeof v === 'number').reduce((a, b) => a + b, 0) : 0 }); } catch (_) { /* optional */ }
  // keep the run log small: last 500 runs per job
  db.prepare('DELETE FROM automation_job_runs WHERE job_key=? AND id NOT IN (SELECT id FROM automation_job_runs WHERE job_key=? ORDER BY id DESC LIMIT 500)').run(key, key);
  return { status: 'success', summary: result };
}

const timers = [];
const started = new Set();
const safeRun = (key, trigger) => { try { const r = run(key, trigger); if (r && typeof r.catch === 'function') r.catch(() => {}); } catch (_) { /* recorded by run */ } };
/**
 * Starts the registered jobs (all, or only those of the named panels): one catch-up run shortly after start (recovery of
 * anything that fell due while the server was down), then on its interval. startupRun=false keeps only the interval (test
 * runs); staggerMs spreads the catch-up runs so a restart does not run every job in the same second. A job is started once.
 */
function start({ startupDelayMs = 20000, panels = null, startupRun = true, staggerMs = 0, only = null } = {}) {
  ensureSchema();
  try { closeInterruptedRuns(); } catch (e) { console.error('[automation] interrupted runs not closed:', e.message); }
  let i = 0;
  for (const job of jobs.values()) {
    if (panels && !panels.includes(job.panel)) continue;
    if (only && !only.includes(job.key)) continue;
    if (started.has(job.key)) continue;
    started.add(job.key);
    const now = Date.now();
    const delay = startupDelayMs + staggerMs * i; i += 1;
    db.prepare('UPDATE automation_jobs SET next_run_at=?, updated_at=? WHERE key=?').run(startupRun ? now + delay : now + job.interval_ms, now, job.key);
    if (startupRun) timers.push(setTimeout(() => safeRun(job.key, 'startup'), delay));
    timers.push(setInterval(() => safeRun(job.key, 'schedule'), job.interval_ms));
  }
  timers.forEach((t) => t.unref && t.unref());
}

/** IT view of the jobs on one panel. */
function status(panel) {
  ensureSchema();
  const now = Date.now();
  const rows = db.prepare(`SELECT * FROM automation_jobs ${panel ? 'WHERE panel=?' : ''} ORDER BY label`).all(...(panel ? [panel] : []));
  return rows.map((r) => {
    const registered = jobs.has(r.key);
    const lateBy = r.next_run_at ? now - Number(r.next_run_at) : 0;
    const health = !registered ? 'not_running'
      : r.consecutive_failures >= 3 ? 'failing'
        : r.consecutive_failures > 0 ? 'warning'
          : lateBy > 2 * Number(r.interval_ms) ? 'stalled'
            : r.last_success_at ? 'healthy' : 'waiting';
    return { ...r, registered, health, recent: db.prepare('SELECT id, trigger, actor_id, started_at, finished_at, status, summary, error FROM automation_job_runs WHERE job_key=? ORDER BY id DESC LIMIT 15').all(r.key) };
  });
}

function stopAll() { while (timers.length) { const t = timers.pop(); clearTimeout(t); clearInterval(t); } started.clear(); }

module.exports = { ensureSchema, register, run, start, status, stopAll, jobs, countsOf, closeInterruptedRuns };
