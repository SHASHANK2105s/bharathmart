'use strict';

/**
 * routes/it-admin.js
 *
 * Router for the CRM Administrator / IT Administrator Panel.
 * Mount path: /api/it-admin
 *
 * Gated strictly to crm_admin and super_admin tiers.
 * Enforces server-side separation between technical administration and confidential commercial data.
 */

const express = require('express');
const db = require('../db');
const { requireAuth, requirePasswordChanged, requireTier } = require('../middleware/auth');
const itAdminService = require('../services/it-admin-service');
const { getSystemHealthPayload, getWorkerStatuses } = require('../services/system-status');
const {
  ROLE_CATALOG,
  requirePanelFeaturePermission,
  requireFeaturePermissionOnly,
  requirePanelEnabled,
} = require('../services/rbac-discount-engine');
const { audit } = require('./audit-log');

const router = express.Router();

// Strict security baseline: Authenticated, password changed, and restricted to crm_admin or super_admin
router.use(requireAuth);
router.use(requirePasswordChanged);
router.use(requireTier('crm_admin', 'super_admin'));
router.use(requirePanelEnabled('2-2'));

/**
 * 1. Overview Dashboard Metrics
 */
router.get('/overview', requirePanelFeaturePermission('dashboards_reports', { crm_admin: 'it.system_operations' }, ['V']), (req, res) => {
  try {
    const data = itAdminService.getOverviewMetrics();
    res.json({ success: true, ...data });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve overview metrics: ' + err.message });
  }
});

/**
 * 2. System Health & Diagnostic Payload
 */
router.get('/health', requirePanelFeaturePermission('dashboards_reports', { crm_admin: 'it.system_operations' }, ['V']), (req, res) => {
  try {
    const payload = getSystemHealthPayload(db);
    res.json({ success: true, health: payload });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve system health diagnostics: ' + err.message });
  }
});

/**
 * 3. Background Workers & Sweepers Status
 */
router.get('/workers', requirePanelFeaturePermission('dashboards_reports', { crm_admin: 'it.system_operations' }, ['V']), (req, res) => {
  try {
    const workers = getWorkerStatuses();
    res.json({ success: true, count: workers.length, workers });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve worker status: ' + err.message });
  }
});

/**
 * 4. Integrations Status & Configuration Completeness
 */
router.get('/integrations', requirePanelFeaturePermission('product_master', { crm_admin: 'it.technical_modules' }, ['V']), (req, res) => {
  try {
    const integrations = itAdminService.getIntegrationStatuses();
    res.json({ success: true, count: integrations.length, integrations });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve integration status: ' + err.message });
  }
});

/**
 * 5. Technical & Security Logs (Sanitized & Redacted)
 */
router.get('/logs', requirePanelFeaturePermission('user_role_management', { crm_admin: 'it.security' }, ['V']), (req, res) => {
  try {
    const result = itAdminService.getTechnicalLogs(req.query || {});
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve technical logs: ' + err.message });
  }
});

/**
 * 6. Backup History (Read-Only)
 */
// 23 Dec 2026 (Inside Sales Batch D, DEF-IS-25): real check results, Back up now and the second-copy check
// (services/backup-status.js). The old list put a fixed "Header Validated" badge on every file.
router.get('/backups', requirePanelFeaturePermission('dashboards_reports', { crm_admin: 'it.system_operations' }, ['V']), (req, res) => {
  try { res.json({ success: true, ...require('../services/backup-status').status() }); }
  catch (err) { console.error('[it-admin backups]', err.message); res.status(500).json({ error: 'Could not read the backup folder.' }); }
});
router.post('/backups/verify', requireFeaturePermissionOnly('dashboards_reports', { crm_admin: 'it.system_operations' }, ['C']), (req, res) => {
  try { res.json({ ok: true, ...require('../services/backup-status').verify((req.body || {}).file, req.user.id) }); }
  catch (err) { res.status(err.status || 500).json({ error: err.status ? err.message : 'Could not check this copy.' }); }
});
router.post('/backups/run', requireFeaturePermissionOnly('dashboards_reports', { crm_admin: 'it.system_operations' }, ['C']), async (req, res) => {
  try { const r = await require('../services/backup-status').runNow(req.user.id); res.status(r.ok ? 200 : 502).json(r); }
  catch (err) { res.status(err.status || 500).json({ error: err.status ? err.message : 'The backup could not be started.' }); }
});

/**
 * 19 Dec 2026 (owner decision D-6): dealer logins - unlock after wrong passwords, or reset; reason required, audited.
 * Technical fields only (services/dealer-admin.js itDealerLogins).
 */
const dealerAdmin = require('../services/dealer-admin');
const itSend = (res, fn) => { try { res.json(fn()); } catch (e) { if (e.status) return res.status(e.status).json({ error: e.message, ...(e.extra || {}) }); console.error('[it-admin dealer logins]', e.message); res.status(500).json({ error: 'Could not complete the request' }); } };
router.get('/dealer-logins', requirePanelFeaturePermission('user_role_management', { crm_admin: 'it.account_administration' }, ['V']), (req, res) => itSend(res, () => dealerAdmin.itDealerLogins(req.user, req.query)));
router.post('/dealer-logins/:uid/:action', requirePanelFeaturePermission('user_role_management', { crm_admin: 'it.account_administration' }, ['E']), (req, res) => itSend(res, () => dealerAdmin.itDealerLoginAction(req.user, req.params.uid, req.params.action, req.body || {})));

// 19 Dec 2026 (X2): minimum diagnostics for one record (technical fields only); every look is audited.
router.get('/record-check/:id', requirePanelFeaturePermission('dashboards_reports', { crm_admin: 'it.system_operations' }, ['V']), (req, res) => {
  const out = itAdminService.recordCheck(req.params.id);
  if (out.status === 200) audit(req.user.id, 'it_record_check', out.body.type, String(req.params.id), {});
  res.status(out.status).json(out.body);
});

/**
 * 7. Duplicate Record Review Candidates
 */
router.get('/duplicates', requirePanelFeaturePermission('user_role_management', { crm_admin: 'it.account_administration' }, ['V']), (req, res) => {
  try {
    const result = itAdminService.getDuplicateCandidates(req.user);
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve duplicate candidates: ' + err.message });
  }
});

/**
 * 8. Permitted Role Templates for User Provisioning
 * Non-privileged list: IT Administrator cannot assign super_admin or admin roles.
 */
router.get('/roles', requirePanelFeaturePermission('user_role_management', { crm_admin: 'it.account_administration' }, ['V']), (req, res) => {
  try {
    const isSuper = req.user.tier === 'super_admin';
    // If crm_admin, filter out super_admin role template
    const allowed = ROLE_CATALOG.filter(r => isSuper || r.tier !== 'super_admin');
    res.json({
      success: true,
      roles: allowed.map(r => ({
        tier: r.tier,
        label: r.label,
        department: r.department,
        default_scope: r.default_scope
      }))
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve role templates: ' + err.message });
  }
});

/**
 * 9. Branches for Assignment
 */
router.get('/branches', requirePanelFeaturePermission('user_role_management', { crm_admin: 'it.account_administration' }, ['V']), (req, res) => {
  try {
    const branches = db.prepare('SELECT id, branch_name, state, city, is_active FROM branches ORDER BY branch_name ASC').all();
    res.json({ success: true, branches });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve branches: ' + err.message });
  }
});

/**
 * 10. Technical Notes & Incident Log
 */
router.get('/notes', requirePanelFeaturePermission('dashboards_reports', { crm_admin: 'it.system_operations' }, ['V']), (req, res) => {
  try {
    const notes = db.prepare(`
      SELECT n.*, u.name as logged_by_name, u.email as logged_by_email
      FROM it_admin_audit_notes n
      LEFT JOIN users u ON u.id = n.logged_by
      ORDER BY n.created_at DESC
      LIMIT 100
    `).all();
    res.json({
      success: true,
      notes: notes.map(n => ({
        ...n,
        created_at_formatted: itAdminService.formatIstDate(n.created_at)
      }))
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve incident notes: ' + err.message });
  }
});

router.post('/notes', requireFeaturePermissionOnly('dashboards_reports', { crm_admin: 'it.system_operations' }, ['C']), (req, res) => {
  try {
    const { title, message, content, category, severity } = req.body || {};
    const noteMsg = (message || content || '').trim();
    if (!title || !noteMsg) {
      return res.status(400).json({ error: 'Title and message/content are required' });
    }
    const cleanCategory = ['maintenance', 'incident', 'change_window', 'operational'].includes(category)
      ? category
      : 'maintenance';
    const cleanSeverity = ['info', 'warning', 'critical'].includes(severity)
      ? severity
      : 'info';

    const now = Date.now();
    const info = db.prepare(`
      INSERT INTO it_admin_audit_notes (title, message, category, severity, logged_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(title.trim(), noteMsg, cleanCategory, cleanSeverity, req.user.id, now);

    audit(req.user.id, 'it_admin_note_created', 'it_admin_audit_notes', info.lastInsertRowid, {
      title: title.trim(),
      category: cleanCategory,
      severity: cleanSeverity
    });

    res.status(201).json({
      success: true,
      id: info.lastInsertRowid,
      note: {
        id: info.lastInsertRowid,
        title: title.trim(),
        message: noteMsg,
        category: cleanCategory,
        severity: cleanSeverity,
        created_at: now
      },
      message: 'Operational note recorded successfully'
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to record note: ' + err.message });
  }
});

/**
 * 13 Dec 2026 — Automation monitoring by panel (owner brief "Automatic reminders, escalations and administration").
 * Technical view only: job health, last success, next run, pending reminders / escalations, failed notices, retries,
 * errors and health alerts, with safe Run-now and Retry. The IT Administrator cannot change business SLA timings,
 * escalation authority, ownership or approvals from here (those stay with the Super Admin).
 */
const ITV = requirePanelFeaturePermission('dashboards_reports', { crm_admin: 'it.system_operations' }, ['V']);
const ITC = requireFeaturePermissionOnly('dashboards_reports', { crm_admin: 'it.system_operations' }, ['C']);
// 21 Dec 2026 (master automation audit): every panel's jobs are in the shared engine, so every panel is monitored.
const AUTOMATION_PANELS = { '2-1': 'super_admin', '2-2': 'it_admin', '2-3': 'state_head', '2-4': 'state_head', '2-5': 'sales_manager', '2-6': 'sales_engineer',
  '2-7': 'inside_sales', '2-8': 'support_coordinator', '2-9': 'service_engineer', '2-10': 'support_coordinator', '2-11': 'amc_coordinator', '2-12': 'production',
  '2-13': 'purchase', '2-14': 'accounts', '2-15': 'hr', '2-16': 'marketing', '2-17': 'marketing', '2-18': 'dealer' };
const PANEL_NAMES = { '2-1': 'Super Admin', '2-2': 'CRM / IT Administrator', '2-3': 'State Head', '2-4': 'Branch / Regional Head', '2-5': 'Sales Manager', '2-6': 'Sales Engineer',
  '2-8': 'Service Manager', '2-9': 'Service Engineer', '2-11': 'AMC Coordinator', '2-12': 'Production / Project Team', '2-13': 'Purchase / Stores / Spare Parts', '2-14': 'Accounts / Finance',
  '2-15': 'HR / Attendance', '2-16': 'Digital Marketing Manager', '2-17': 'Digital Marketing Executive', '2-18': 'Dealer / Distributor' };
/** Technical view of any other panel's jobs: health, last run, errors (no customer or commercial data). */
// 23 Dec 2026 (Inside Sales Batch D, DEF-IS-25): run history (every run, not only failures) for a panel's jobs.
function runHistory(panelKey, limit = 40) {
  try { return db.prepare("SELECT job_key, trigger, started_at, finished_at, status, error FROM automation_job_runs WHERE job_key IN (SELECT key FROM automation_jobs WHERE panel=?) ORDER BY id DESC LIMIT ?").all(panelKey, limit); }
  catch (_) { return []; }
}
function genericAutomation(panelId) {
  const monitor = require('../services/automation-monitor');
  const key = AUTOMATION_PANELS[panelId];
  const jobs = monitor.status(key);
  const errors = db.prepare("SELECT job_key, trigger, started_at, error FROM automation_job_runs WHERE status='failed' AND job_key IN (SELECT key FROM automation_jobs WHERE panel=?) ORDER BY id DESC LIMIT 50").all(key);
  const alerts = jobAlerts(jobs);
  if (!jobs.length) alerts.push({ level: 'grey', text: 'This panel has no background job of its own; it uses the shared jobs of the panels it works with.' });
  return { panel: { id: panelId, name: PANEL_NAMES[panelId] || panelId }, generated_at: Date.now(), jobs, errors, runs: runHistory(key), integrations: [], alerts,
    business_settings_note: 'Timings, recipients and on/off switches of these jobs are business settings of the Super Admin (Control Centre). IT can only run a job again.' };
}
/**
 * 23 Dec 2026 (Inside Sales Batch D, DEF-IS-25): technical Inside Sales tools for IT (services/it-inside-sales.js).
 * Failed captures without customer details (retry only), location master maintenance (rows wait for the Super Admin's
 * approval) and notification delivery health. No business decision is taken here.
 */
const itIs = require('../services/it-inside-sales');
router.get('/inside-sales/failed-captures', ITV, (req, res) => { try { res.json(itIs.captures({ status: String(req.query.status || 'open') })); } catch (e) { console.error('[it-admin captures]', e.message); res.status(500).json({ error: 'Could not load failed captures.' }); } });
router.post('/inside-sales/failed-captures/:id/retry', ITC, async (req, res) => {
  try { const r = await itIs.retryCapture(Number(req.params.id), req.user.id); const { status, ...body } = r; res.status(status).json(body); }
  catch (e) { console.error('[it-admin capture retry]', e.message); res.status(500).json({ error: 'The retry could not be run.' }); }
});
router.get('/inside-sales/locations', ITV, (req, res) => { try { res.json(itIs.locations(req.query || {})); } catch (e) { console.error('[it-admin locations]', e.message); res.status(500).json({ error: 'Could not load the location master.' }); } });
router.post('/inside-sales/locations', ITC, (req, res) => {
  try {
    const entries = (req.body || {}).entries;
    const r = require('../services/verified-india-locations').stageImport(entries, req.user.id);
    audit(req.user.id, 'location_master_import_staged', 'india_location_import_batch', r.batch_id, { staged: r.staged, by: 'it_admin', rows: entries.map((x) => ({ state: x.state, city: x.city, source: x.source, last_updated: x.last_updated, pincodes: x.pincodes })) });
    res.status(201).json({ ok: true, ...r, message: 'Saved for the Super Admin\'s approval. Assignment does not use these rows until they are approved.' });
  } catch (e) { res.status(e.status || 500).json({ error: e.status ? e.message : 'Could not save this location update.' }); }
});
router.get('/inside-sales/notifications', ITV, (req, res) => { try { res.json(itIs.notificationHealth()); } catch (e) { console.error('[it-admin notifications]', e.message); res.status(500).json({ error: 'Could not load notification delivery health.' }); } });

router.get('/automation/panels', ITV, (req, res) => {
  let panels = [];
  try { panels = require('../services/admin-control-centre').getControlCentreSnapshot().panels.map((p) => ({ id: p.id, number: p.number, name: p.name })); } catch (_) { panels = []; }
  res.json({ panels: panels.map((p) => ({ ...p, monitored: !!AUTOMATION_PANELS[p.id] })), default_panel: '2-7' });
});
function insideSalesAutomation() {
  const sla = require('../services/lead-first-contact-sla');
  const monitor = require('../services/automation-monitor');
  sla.ensureSchema(); monitor.ensureSchema();
  const now = Date.now();
  const cfg = sla.getConfig();
  const jobs = monitor.status('inside_sales');
  const active = db.prepare("SELECT c.id, c.lead_id, c.deadline_at FROM lead_first_contact_sla_cycles c JOIN leads l ON l.id=c.lead_id AND l.owner_id=c.owner_id AND l.assigned_at=c.assigned_at WHERE c.status='active'").all();
  const pendingReminders = [];
  active.forEach((c) => cfg.reminder_minutes_before_deadline.forEach((m) => {
    const sent = db.prepare('SELECT 1 FROM lead_first_contact_sla_events WHERE cycle_id=? AND event_type=?').get(c.id, `reminder_${m}`);
    if (!sent) pendingReminders.push({ lead_id: c.lead_id, due_at: Number(c.deadline_at) - m * 60000, kind: `${m} min before deadline` });
  }));
  pendingReminders.sort((a, b) => a.due_at - b.due_at);
  const pendingEscalations = db.prepare(`SELECT c.lead_id, c.escalation_level, c.next_escalation_at FROM lead_first_contact_sla_cycles c
    JOIN leads l ON l.id=c.lead_id AND l.owner_id=c.owner_id AND l.assigned_at=c.assigned_at WHERE c.status='overdue' AND c.ladder=1 AND c.next_escalation_at IS NOT NULL ORDER BY c.next_escalation_at`).all();
  const failed = sla.failedNotices(200);
  const retried = db.prepare("SELECT e.id, e.lead_id, e.event_type, e.delivery_status, e.retry_count, e.retried_at, e.failure_detail, u.name AS recipient FROM lead_first_contact_sla_events e LEFT JOIN users u ON u.id=e.recipient_id WHERE e.retry_count > 0 ORDER BY e.retried_at DESC LIMIT 50").all();
  // 23 Dec 2026 (DEF-IS-24): only this panel's jobs (the 2.7 page listed every panel's failures).
  const errors = db.prepare("SELECT job_key, trigger, started_at, error FROM automation_job_runs WHERE status='failed' AND job_key IN (SELECT key FROM automation_jobs WHERE panel='inside_sales') ORDER BY id DESC LIMIT 50").all();
  let integrations = [];
  try { integrations = itAdminService.getIntegrationStatuses().filter((i) => /notif|mail|whatsapp|sms|webhook|website|indiamart|tradeindia|meta|google|justdial/i.test(`${i.key || ''} ${i.name || ''}`)).slice(0, 12); } catch (_) { integrations = []; }
  const alerts = [];
  jobs.forEach((j) => {
    if (j.health === 'failing') alerts.push({ level: 'red', text: `${j.label} has failed ${j.consecutive_failures} times in a row. Use Run now after checking the error.` });
    else if (j.health === 'stalled') alerts.push({ level: 'red', text: `${j.label} has not run since ${new Date(Number(j.last_finished_at || j.last_started_at || 0) + 19800000).toISOString().slice(0, 16).replace('T', ' ')} IST. The scheduler may have stopped.` });
    else if (j.health === 'not_running') alerts.push({ level: 'red', text: `${j.label} is not scheduled in this server process.` });
    else if (j.health === 'warning') alerts.push({ level: 'amber', text: `${j.label} failed on its last run; it will try again at the next run.` });
  });
  if (failed.length) alerts.push({ level: 'amber', text: `${failed.length} reminder / escalation notice(s) could not be delivered. Use Retry failed notices.` });
  if (!cfg.enabled) alerts.push({ level: 'grey', text: 'First-contact deadlines are switched off by the Super Admin (business setting, not changed here).' });
  return {
    panel: { id: '2-7', name: 'Inside Sales' }, generated_at: now, jobs,
    pending: { reminders: pendingReminders.length, escalations: pendingEscalations.length, reminder_list: pendingReminders.slice(0, 50), escalation_list: pendingEscalations.slice(0, 50) },
    failed_notices: failed, retry_history: retried, errors, runs: runHistory('inside_sales'), integrations, alerts,
    business_settings_note: 'Deadlines, reminder times, escalation levels and recipients are business settings owned by the Super Admin (Control Centre > Inside Sales > SLA, Reminders & Escalation Rules). They are shown read-only here.',
    business_settings: { enabled: cfg.enabled, deadline_hours: cfg.deadline_hours, reminders: cfg.reminder_minutes_before_deadline, auto_escalation: cfg.escalate_on_overdue, levels: cfg.escalation.levels.map((l) => ({ label: l.label, enabled: l.enabled, wait_minutes: l.wait_minutes })), working_hours: cfg.escalation.working_hours },
  };
}
/**
 * 20 Dec 2026: technical view of the service desk (panel 2.10): its jobs, complaints that could not be stored, and the
 * chatbot / WhatsApp / mail connections. No customer names, numbers or complaint texts are sent to IT.
 */
function jobAlerts(jobs) {
  return jobs.map((j) => (j.health === 'failing' ? { level: 'red', text: `${j.label} has failed ${j.consecutive_failures} times in a row. Use Run now after checking the error.` }
    : j.health === 'stalled' ? { level: 'red', text: `${j.label} has not run in time. The scheduler may have stopped.` }
      : j.health === 'not_running' ? { level: 'red', text: `${j.label} is not scheduled in this server process.` }
        : j.health === 'warning' ? { level: 'amber', text: `${j.label} failed on its last run; it will try again at the next run.` } : null)).filter(Boolean);
}
function supportAutomation() {
  const monitor = require('../services/automation-monitor'); const support = require('../services/service-support'); const rules = require('../services/service-policy').getRules();
  const jobs = monitor.status('support_coordinator'); const intake = support.intakeHealth();
  const errors = db.prepare("SELECT job_key, trigger, started_at, error FROM automation_job_runs WHERE status='failed' AND job_key IN (SELECT key FROM automation_jobs WHERE panel='support_coordinator') ORDER BY id DESC LIMIT 50").all();
  let integrations = [];
  try { integrations = itAdminService.getIntegrationStatuses().filter((i) => /notif|mail|whatsapp|sms|webhook|website|chatbot|telephon|call/i.test(`${i.key || ''} ${i.name || ''}`)).slice(0, 12); } catch (_) { integrations = []; }
  const alerts = jobAlerts(jobs);
  if (intake.waiting) alerts.push({ level: 'red', text: `${intake.waiting} service complaint(s) could not be stored yet. The CRM keeps them and tries again; use Try again now after the problem is solved.` });
  return { panel: { id: '2-10', name: 'Support / Service Coordinator' }, generated_at: Date.now(), jobs, intake, errors, integrations, alerts,
    business_settings_note: 'Deadlines, escalation levels, call rules and closing rules are business settings of the Super Admin (Control Centre > Support / Service Coordinator). They are shown read-only here.',
    business_settings: { work_hours: `${rules.work_start}-${rules.work_end}`, first_response: { emergency_hours: rules.first_response_hours_urgent, high_hours: rules.first_response_hours_high, normal_days: rules.first_response_days_normal }, escalate_after_hours: rules.escalate_after_hours, escalate_sa_after_hours: rules.escalate_sa_after_hours } };
}
router.get('/automation/panels/:panelId', ITV, (req, res) => {
  if (!AUTOMATION_PANELS[req.params.panelId]) return res.json({ panel: { id: req.params.panelId }, monitored: false, message: 'Automation monitoring for this panel is not connected yet. Inside Sales (2.7) and Support / Service Coordinator (2.10) are connected.' });
  try { return res.json({ monitored: true, ...(req.params.panelId === '2-10' ? supportAutomation() : req.params.panelId === '2-7' ? insideSalesAutomation() : genericAutomation(req.params.panelId)) }); } catch (err) { console.error('[it-admin automation]', err); return res.status(500).json({ error: 'Could not load the automation status.' }); }
});
router.post('/automation/jobs/:key/run', ITC, async (req, res) => {
  const monitor = require('../services/automation-monitor');
  const job = [...new Set(Object.values(AUTOMATION_PANELS))].flatMap((panel) => monitor.status(panel)).find((j) => j.key === req.params.key);
  if (!job) return res.status(404).json({ error: 'Unknown automation job.' });
  if (!job.registered) return res.status(409).json({ error: 'This job is not scheduled in this server process; restart the server to start it.' });
  const r = await monitor.run(req.params.key, 'manual', req.user.id);
  if (r.status === 'skipped') return res.status(409).json({ error: r.error });
  audit(req.user.id, 'automation_job_run_manual', 'automation_job', req.params.key, { result: r.status, error: r.error || null });
  return res.status(r.status === 'success' ? 200 : 502).json(r.status === 'success' ? { ok: true, summary: r.summary } : { error: `The run failed: ${r.error}` });
});
router.post('/automation/service-intake/retry', ITC, (req, res) => {
  let out; try { out = { ok: true, ...require('../services/service-support').retryIntake({ all: true }) }; } catch (e) { out = { ok: false, error: e.message }; }
  audit(req.user.id, 'service_intake_retry_manual', 'automation_job', 'service_intake_retry', out);
  return res.status(out.ok ? 200 : 502).json(out);
});
router.post('/automation/failed-notices/retry', ITC, (req, res) => {
  const ids = Array.isArray((req.body || {}).ids) ? req.body.ids.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
  const r = require('../services/lead-first-contact-sla').retryFailed(ids, req.user.id);
  return res.json({ ok: true, ...r });
});

module.exports = router;
module.exports.AUTOMATION_PANELS = AUTOMATION_PANELS; // test/automation-completion-verification.js: every job sits on a panel IT can see
