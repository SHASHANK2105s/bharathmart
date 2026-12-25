'use strict';
// Daily IT Health Report (17 Dec 2026, owner request with a sample mail). One e-mail a day, from 09:00 IST, to every
// active IT Administrator (tier crm_admin), plus a bell notice so it is seen even before SMTP is set up. The Super
// Admin gets a copy when there is a critical incident (setting "super_admin_copy": when_critical | always | never).
//
// Every line is read from live CRM data; nothing is hard-coded as "Operational":
//   CRM server         running time of this process (a server that is down cannot send the mail: a MISSING 09:00
//                      report is itself the warning, and the mail says so)
//   Database           SQLite quick_check
//   Last backup        newest automatic backup copy and its age
//   Connections        services/integration-health.js: not implemented / not configured / configured but not verified /
//                      verified working / disabled / failed (23 Dec 2026)
//   Assignment / jobs  failure streaks (services/system-failure-alerts.js) and the automation monitor
//   Captures / support open failed captures, open Help & Support requests
//   Critical incidents unresolved failures already escalated, failing jobs, open critical help requests
const db = require('../db');

const IST = 5.5 * 3600 * 1000;
const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const istDay = (ts) => new Date(ts + IST).toISOString().slice(0, 10);
const DEFAULTS = { enabled: true, send_time: '09:00', super_admin_copy: 'when_critical' };

let ready = false;
function ensureSchema() {
  if (ready) return;
  db.exec(`CREATE TABLE IF NOT EXISTS it_health_report_runs (
    day TEXT PRIMARY KEY, sent_at INTEGER NOT NULL, recipients INTEGER NOT NULL DEFAULT 0, emailed INTEGER NOT NULL DEFAULT 0,
    attention INTEGER NOT NULL DEFAULT 0, critical INTEGER NOT NULL DEFAULT 0, summary_json TEXT)`);
  ready = true;
}

function getConfig() {
  try {
    const row = db.prepare("SELECT value FROM app_settings WHERE key='it_health_report'").get();
    const v = row ? JSON.parse(row.value) : {};
    return normalise({ ...DEFAULTS, ...v });
  } catch (_) { return { ...DEFAULTS }; }
}
function normalise(c) {
  const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(c.send_time || '')) ? c.send_time : DEFAULTS.send_time;
  const copy = ['when_critical', 'always', 'never'].includes(c.super_admin_copy) ? c.super_admin_copy : DEFAULTS.super_admin_copy;
  return { enabled: c.enabled !== false, send_time: time, super_admin_copy: copy };
}
function saveConfig(input, user) {
  const next = normalise({ ...getConfig(), ...(input || {}) });
  if (input && input.send_time !== undefined && next.send_time !== input.send_time) return { error: 'Send time must be HH:MM (24-hour, IST)' };
  const now = Date.now();
  db.prepare(`INSERT INTO app_settings (key, value, updated_at) VALUES ('it_health_report', ?, ?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`).run(JSON.stringify(next), now);
  try { require('../routes/audit-log').audit(user && user.id, 'it_health_report_settings', 'app_settings', 'it_health_report', next); } catch (_) { /* optional */ }
  return { config: next };
}

function ago(ms) {
  if (ms == null) return null;
  if (ms < HOUR) return `${Math.max(1, Math.round(ms / 60000))} min ago`;
  if (ms < 2 * DAY) return `${Math.round(ms / HOUR)} h ago`;
  return `${Math.round(ms / DAY)} days ago`;
}
function safe(fn, fallback) { try { return fn(); } catch (_) { return fallback; } }
function streak(source) {
  return safe(() => { require('./system-failure-alerts').ensureSchema(); return db.prepare('SELECT * FROM system_failure_streaks WHERE source=? AND consecutive_failures > 0').get(source); }, null);
}
const row = (key, label, status, value, detail) => ({ key, label, status, value, detail: detail || '' });

/** Builds the report. Pure read; safe to call from a screen. */
function build(now = Date.now()) {
  const status = require('./system-status');
  const workers = safe(() => status.getWorkerStatuses(), []);
  const w = (k) => workers.find((x) => x.key === k);
  const rows = [];

  rows.push(row('server', 'CRM server', 'ok', 'Operational', `running for ${ago(process.uptime() * 1000).replace(' ago', '')}`));

  const qc = safe(() => Object.values(db.prepare('PRAGMA quick_check').get() || {})[0], 'check failed');
  rows.push(String(qc).toLowerCase() === 'ok' ? row('database', 'Database', 'ok', 'Connected', 'integrity check passed') : row('database', 'Database', 'bad', 'Attention', String(qc).slice(0, 200)));

  const ab = safe(() => require('./auto-backup'), null);
  const latest = ab ? safe(() => ab.latestBackup(), null) : null;
  const backupOn = ab ? safe(() => ab.enabled(), false) : false;
  const bs = streak('daily_backup');
  if (bs) rows.push(row('backup', 'Last database backup', 'bad', 'Failed', `${bs.last_error || ''}${latest ? ` · last good copy ${ago(now - latest.at)}` : ''}`));
  else if (!latest) rows.push(row('backup', 'Last database backup', backupOn ? 'bad' : 'warn', 'No backup found', backupOn ? 'the first copy is made within the hour' : 'automatic backup is switched off on this server'));
  else if (now - latest.at > 26 * HOUR) rows.push(row('backup', 'Last database backup', 'bad', 'Overdue', `last copy ${ago(now - latest.at)}`));
  else rows.push(row('backup', 'Last database backup', 'ok', 'Successful', ago(now - latest.at)));
  // 21 Dec 2026 (master automation audit): a copy on the same disk is lost with the server. GitHub holds code only, never
  // customer data, so the second copy must be a folder on another disk or machine (BACKUP_MIRROR_DIR).
  // 23 Dec 2026 (Inside Sales Batch D, DEF-IS-25): the newest copy is looked for in the second folder, not just the setting.
  const latestSize = latest ? safe(() => require('fs').statSync(require('path').join(require('../scripts/daily-backup').resolveBackupDir(), latest.file)).size, -1) : null;
  const ms = safe(() => require('./backup-status').mirrorStatus(latest ? { file: latest.file, bytes: latestSize, at: latest.at } : null), null);
  if (backupOn && ms) rows.push(row('backup_offsite', 'Second backup copy', ['verified', 'present'].includes(ms.state) ? 'ok' : ms.state === 'empty' ? 'off' : ms.state === 'not_set' ? 'warn' : 'bad', ms.label, ms.detail));
  // 21 Dec 2026 (owner decision): encrypted independent off-site copy, restore test and persistent storage.
  const off = safe(() => require('./backup-offsite'), null);
  if (off && backupOn) {
    const st = safe(() => off.status(), {});
    rows.push(st.configured ? row('backup_encrypted', 'Encrypted off-site backup', 'ok', 'Set', `${[st.offsite_dir ? 'off-site folder' : '', st.s3 ? 'object storage' : ''].filter(Boolean).join(' + ')}, kept ${st.retention_days} days`)
      : row('backup_encrypted', 'Encrypted off-site backup', 'warn', 'Not set', st.key_error || 'set BACKUP_ENCRYPTION_KEY and BACKUP_OFFSITE_DIR or BACKUP_S3_* (no purchase made yet)'));
    const rt = safe(() => off.lastRestoreTest(), null);
    rows.push(!rt ? row('backup_restore_test', 'Backup restore test', 'warn', 'Not run yet', 'runs weekly on a temporary copy')
      : rt.ok ? row('backup_restore_test', 'Backup restore test', now - rt.at > 8 * 24 * HOUR ? 'warn' : 'ok', 'Passed', `${ago(now - rt.at)} · ${rt.tables} tables · ${rt.encrypted ? 'encrypted off-site copy' : 'local copy'}`)
        : row('backup_restore_test', 'Backup restore test', 'bad', 'Failed', String(rt.error || '').slice(0, 160)));
  }
  const sw = off ? safe(() => off.storageWarning(), null) : null;
  if (sw) rows.push(row('storage', 'Persistent storage', 'bad', 'Not persistent', sw));

  // 23 Dec 2026 (Inside Sales Batch D, DEF-IS-26): every connection comes from services/integration-health.js (six
  // statuses; proof = a real delivery through the adapter). Before, Google Ads counted as "configured" when any old
  // enquiry said "Google Ads", and a channel without failures was reported "Operational" without any evidence.
  const integrations = safe(() => require('./integration-health').list(now), []);
  for (const i of integrations) {
    const key = i.key === 'email_smtp' ? 'smtp' : i.key;
    if (i.status === 'failed') rows.push(row(key, i.label, 'bad', i.open_failures ? `${i.open_failures} failed capture${i.open_failures > 1 ? 's' : ''} waiting` : 'Failed / degraded', i.detail));
    else if (i.status === 'verified') rows.push(row(key, i.label, 'ok', 'Verified working', i.last_success_at ? `last successful delivery ${ago(now - i.last_success_at)}` : ''));
    else rows.push(row(key, i.label, 'off', i.status_label, i.detail));
  }

  const as = streak('auto_assign');
  const waitingLong = safe(() => db.prepare("SELECT COUNT(*) c FROM leads WHERE owner_id IS NULL AND status NOT IN ('won','lost','invalid') AND created_at < ?").get(now - 2 * HOUR).c, 0);
  rows.push(as ? row('auto_assign', 'Automatic assignment', 'bad', `Failing (${as.consecutive_failures} in a row)`, as.last_error || '')
    : row('auto_assign', 'Automatic assignment', 'ok', 'Operational', waitingLong ? `${waitingLong} enquir${waitingLong > 1 ? 'ies' : 'y'} unassigned for over 2 h (business queue, see Exception Queues)` : 'no enquiry waiting over 2 h'));

  const failingJobs = safe(() => db.prepare('SELECT label FROM automation_jobs WHERE consecutive_failures > 0').all().map((r) => r.label), []);
  const erroredWorkers = workers.filter((x) => x.status === 'error').map((x) => x.name || x.key);
  const jobProblems = [...new Set([...failingJobs, ...erroredWorkers])];
  rows.push(jobProblems.length ? row('jobs', 'Background jobs', 'bad', `${jobProblems.length} failing`, jobProblems.slice(0, 5).join(', '))
    : row('jobs', 'Background jobs', 'ok', 'Operational', 'no job is failing'));

  const captures = safe(() => db.prepare("SELECT COUNT(*) c FROM enquiry_capture_failures WHERE status IN ('pending','failed','retrying')").get().c, 0);
  rows.push(row('captures', 'Failed enquiry captures', captures ? 'warn' : 'ok', captures ? `${captures} pending` : '0 pending', captures ? 'Inside Sales: Exception Queues > Failed captures' : ''));

  // 20 Dec 2026: service desk (panel 2.10): complaints that could not be stored, and its own jobs. Numbers only.
  const kept = safe(() => db.prepare("SELECT COUNT(*) c, MIN(created_at) t FROM service_intake_failures WHERE status='waiting'").get(), { c: 0, t: null });
  const deskJobs = safe(() => db.prepare("SELECT label FROM automation_jobs WHERE panel='support_coordinator' AND consecutive_failures > 0").all().map((r) => r.label), []);
  rows.push(kept.c ? row('service_desk', 'Service complaints intake', 'bad', `${kept.c} not stored yet`, `oldest ${ago(now - kept.t)}; kept and tried again automatically (IT Admin > Automation, panel 2.10)`)
    : deskJobs.length ? row('service_desk', 'Service complaints intake', 'warn', 'Complaints arrive, a service job is failing', deskJobs.slice(0, 3).join(', '))
      : row('service_desk', 'Service complaints intake', 'ok', 'Operational', 'every complaint is stored'));

  const help = safe(() => db.prepare("SELECT COUNT(*) c, SUM(CASE WHEN severity='critical' THEN 1 ELSE 0 END) crit FROM pilot_feedback WHERE status IN ('open','in_review')").get(), { c: 0, crit: 0 });
  rows.push(row('support', 'Technical support requests', help.c ? 'warn' : 'ok', `${help.c || 0} open`, help.crit ? `${help.crit} marked critical` : ''));

  const escalated = safe(() => { require('./system-failure-alerts').ensureSchema(); return db.prepare('SELECT COUNT(*) c FROM system_failure_streaks WHERE sa_alerted_at IS NOT NULL AND consecutive_failures > 0').get().c; }, 0);
  const longFailing = safe(() => db.prepare('SELECT COUNT(*) c FROM automation_jobs WHERE consecutive_failures >= 3').get().c, 0);
  const critical = escalated + longFailing + Number(help.crit || 0);
  rows.push(row('critical', 'Critical incidents', critical ? 'bad' : 'ok', String(critical), critical ? 'unresolved failures already escalated, jobs failing 3+ times, or critical help requests' : ''));

  const attention = rows.filter((r) => r.status === 'bad' || r.status === 'warn');
  return { day: istDay(now), generated_at: now, rows, attention: attention.length, critical, problems: attention.map((r) => `${r.label}: ${r.value}${r.detail ? ` (${r.detail})` : ''}`) };
}

function idsOfTier(tier) { return db.prepare('SELECT id, name, email FROM users WHERE is_active=1 AND tier=?').all(tier); }

function mailFor(report, person) {
  const when = new Date(report.generated_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  const mark = { ok: 'OK', warn: 'CHECK', bad: 'PROBLEM', off: '—' };
  const paragraphs = [
    report.attention ? `${report.attention} item(s) need attention today:` : 'Everything is working. No action is needed today.',
    ...report.problems.map((p) => `• ${p}`),
    'Please review pending technical issues in the IT Administrator panel.',
  ];
  const mail = require('./email-layout').render({
    kind: report.critical ? 'notice' : report.attention ? 'info' : 'success', name: person.name,
    title: `Daily IT Health Report · ${when}`, paragraphs,
    facts: report.rows.map((r) => ({ label: r.label, value: `${r.value}${r.status !== 'ok' && r.status !== 'off' ? ` [${mark[r.status]}]` : ''}${r.detail ? ` · ${r.detail}` : ''}` })),
    footnote: 'This report is sent by the CRM itself every morning. If it does not arrive by the usual time, the CRM server or its e-mail may be down: check it at once.',
  });
  const subject = `TECHNOPAC CRM – Daily IT Health Report${report.critical ? ` – ${report.critical} CRITICAL` : report.attention ? ` – ${report.attention} to check` : ''}`;
  return { subject, ...mail };
}

/** Sends the report to the given people (e-mail when possible, always a bell notice). */
async function deliver(report, people, tag) {
  const { insertNotification } = require('../routes/notifications');
  const notify = require('./notify');
  let emailed = 0; let rung = 0;
  for (const p of people) {
    const m = mailFor(report, p);
    if (p.email) { const r = await notify.sendEmail({ to: p.email, subject: m.subject, text: m.text, html: m.html, attachments: m.attachments }).catch(() => ({ sent: false })); if (r && r.sent) emailed += 1; }
    const msg = report.attention ? `${report.attention} item(s) need attention: ${report.problems.slice(0, 4).join('; ')}` : 'Everything is working. No action is needed today.';
    // 23 Dec 2026 (DEF-IS-26): its own notice type; a healthy report was filed as 'automation_job_failed'.
    if (insertNotification('it_health_report', 0, { entity_id: `it-health:${report.day}:${tag}:${p.id}`, user_id: p.id, title: m.subject.replace('TECHNOPAC CRM – ', ''), message: msg.slice(0, 900) })) rung += 1;
  }
  return { emailed, rung };
}

/** Timer entry: once per IST day, from the configured time. Safe to call often and after a restart. */
async function runDue(now = Date.now()) {
  ensureSchema();
  const cfg = getConfig();
  if (!cfg.enabled) return { skipped: 'disabled' };
  const ist = new Date(now + IST);
  const [hh, mm] = cfg.send_time.split(':').map(Number);
  if (ist.getUTCHours() * 60 + ist.getUTCMinutes() < hh * 60 + mm) return { skipped: 'not_yet' };
  const day = istDay(now);
  const claim = db.prepare('INSERT OR IGNORE INTO it_health_report_runs (day, sent_at) VALUES (?, ?)').run(day, now);
  if (!claim.changes) return { skipped: 'already_sent' };
  const report = build(now);
  let people = idsOfTier('crm_admin');
  const copySa = cfg.super_admin_copy === 'always' || (cfg.super_admin_copy === 'when_critical' && report.critical > 0);
  if (copySa || !people.length) people = people.concat(idsOfTier('super_admin'));
  const out = await deliver(report, people, 'daily');
  db.prepare('UPDATE it_health_report_runs SET recipients=?, emailed=?, attention=?, critical=?, summary_json=? WHERE day=?')
    .run(people.length, out.emailed, report.attention, report.critical, JSON.stringify(report.rows), day);
  return { sent: true, day, recipients: people.length, ...out, attention: report.attention, critical: report.critical };
}

/** "Send to me now" from the IT Admin screen: only the person asking, never the whole list. */
async function sendTo(user, now = Date.now()) {
  const p = db.prepare('SELECT id, name, email FROM users WHERE id=?').get(user.id);
  const report = build(now);
  const out = await deliver(report, [p], `manual-${now}`);
  return { report, ...out };
}

function history(limit = 14) {
  ensureSchema();
  return db.prepare('SELECT day, sent_at, recipients, emailed, attention, critical FROM it_health_report_runs ORDER BY day DESC LIMIT ?').all(limit);
}

module.exports = { build, runDue, sendTo, history, getConfig, saveConfig, ensureSchema, mailFor, DEFAULTS };
