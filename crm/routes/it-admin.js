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
router.get('/backups', requirePanelFeaturePermission('dashboards_reports', { crm_admin: 'it.system_operations' }, ['V']), (req, res) => {
  try {
    const result = itAdminService.getBackupHistory();
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve backup history: ' + err.message });
  }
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
const AUTOMATION_PANELS = { '2-7': 'inside_sales' };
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
  const errors = db.prepare("SELECT job_key, trigger, started_at, error FROM automation_job_runs WHERE status='failed' ORDER BY id DESC LIMIT 50").all();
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
    failed_notices: failed, retry_history: retried, errors, integrations, alerts,
    business_settings_note: 'Deadlines, reminder times, escalation levels and recipients are business settings owned by the Super Admin (Control Centre > Inside Sales > SLA, Reminders & Escalation Rules). They are shown read-only here.',
    business_settings: { enabled: cfg.enabled, deadline_hours: cfg.deadline_hours, reminders: cfg.reminder_minutes_before_deadline, auto_escalation: cfg.escalate_on_overdue, levels: cfg.escalation.levels.map((l) => ({ label: l.label, enabled: l.enabled, wait_minutes: l.wait_minutes })), working_hours: cfg.escalation.working_hours },
  };
}
router.get('/automation/panels/:panelId', ITV, (req, res) => {
  if (!AUTOMATION_PANELS[req.params.panelId]) return res.json({ panel: { id: req.params.panelId }, monitored: false, message: 'Automation monitoring for this panel is not connected yet. Inside Sales (2.7) is connected.' });
  try { return res.json({ monitored: true, ...insideSalesAutomation() }); } catch (err) { console.error('[it-admin automation]', err); return res.status(500).json({ error: 'Could not load the automation status.' }); }
});
router.post('/automation/jobs/:key/run', ITC, (req, res) => {
  const monitor = require('../services/automation-monitor');
  const job = monitor.status('inside_sales').find((j) => j.key === req.params.key);
  if (!job) return res.status(404).json({ error: 'Unknown automation job.' });
  if (!job.registered) return res.status(409).json({ error: 'This job is not scheduled in this server process; restart the server to start it.' });
  const r = monitor.run(req.params.key, 'manual', req.user.id);
  audit(req.user.id, 'automation_job_run_manual', 'automation_job', req.params.key, { result: r.status, error: r.error || null });
  return res.status(r.status === 'success' ? 200 : 502).json(r.status === 'success' ? { ok: true, summary: r.summary } : { error: `The run failed: ${r.error}` });
});
router.post('/automation/failed-notices/retry', ITC, (req, res) => {
  const ids = Array.isArray((req.body || {}).ids) ? req.body.ids.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
  const r = require('../services/lead-first-contact-sla').retryFailed(ids, req.user.id);
  return res.json({ ok: true, ...r });
});

module.exports = router;
