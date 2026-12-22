'use strict';
/**
 * /api/first-contact — first-contact deadline monitoring, reminders and escalations (13 Dec 2026).
 *
 *  GET  /followups              Follow-up Monitoring rows (scope = the user's visible enquiries)
 *  GET  /followups.csv          same rows as CSV (Export right on Enquiries & Leads; audited)
 *  GET  /leads/:id/history      deadline cycles, reminders and escalations of one enquiry
 *  POST /leads/:id/remind       internal reminder to the assigned Sales Engineer (once per enquiry per day)
 *  POST /leads/:id/escalate     move a missed first contact to the next escalation level now (reason required)
 *  GET  /config                 SLA, reminder and escalation rules (Super Admin edits; managers read)
 *  PUT  /config                 Super Admin only, reason required, audited
 *
 * Escalation is a notice to the next level. It never approves anything and never changes the enquiry's owner.
 */
const express = require('express');
const { requireAuth, requireTier, requireExportPermission } = require('../middleware/auth');
const sla = require('../services/lead-first-contact-sla');
const monitor = require('../services/first-contact-monitor');

const router = express.Router();
router.use(requireAuth);
const VIEW_TIERS = ['inside_sales', 'sales_manager', 'state_head', 'branch_head', 'sales_head', 'sales_director', 'super_admin'];
const viewers = (req, res, next) => (VIEW_TIERS.includes(req.user.tier) || req.user.role === 'admin' ? next() : res.status(403).json({ error: 'Follow-up monitoring is for Inside Sales, sales managers and the Super Admin.' }));
const wrap = (res, fn, what) => {
  try { return res.json(fn()); } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error(`[first-contact] ${what}`, err); return res.status(500).json({ error: `Could not ${what}.` });
  }
};
const visible = (req, id) => {
  const db = require('../db');
  const l = db.prepare('SELECT * FROM leads WHERE id = ?').get(String(id));
  return l && require('./leads').isLeadVisible(l, req.user) ? l : null;
};

router.get('/followups', viewers, (req, res) => wrap(res, () => monitor.list(req.user, req.query), 'load the follow-ups'));
router.get('/followups.csv', viewers, requireExportPermission('enquiries_leads'), (req, res) => {
  try {
    const body = monitor.csv(req.user, req.query);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="follow-up-monitoring-${new Date().toISOString().slice(0, 10)}.csv"`);
    return res.send(`﻿${body}`);
  } catch (err) { return res.status(err.status || 500).json({ error: err.status ? err.message : 'Could not export.' }); }
});
router.get('/leads/:id/history', viewers, (req, res) => wrap(res, () => monitor.history(req.user, req.params.id), 'load the history'));
router.post('/leads/:id/remind', viewers, (req, res) => {
  if (!visible(req, req.params.id)) return res.status(404).json({ error: 'Enquiry not found' });
  const r = sla.remindManual(req.params.id, req.user, (req.body || {}).note);
  return res.status(r.status).json(r.status === 200 ? r : { error: r.error });
});
router.post('/leads/:id/escalate', viewers, (req, res) => {
  if (!visible(req, req.params.id)) return res.status(404).json({ error: 'Enquiry not found' });
  const r = sla.escalateManual(req.params.id, req.user, (req.body || {}).reason);
  return res.status(r.status).json(r.status === 200 ? r : { error: r.error });
});

router.get('/config', viewers, (req, res) => {
  const cfg = sla.getConfig();
  const db = require('../db');
  const holidays = (() => { try { return db.prepare("SELECT event_date, title FROM company_events WHERE is_corporate_holiday = 1 AND event_date >= date('now','-1 day') ORDER BY event_date LIMIT 30").all(); } catch (_) { return []; } })();
  const people = db.prepare("SELECT id, name, tier, state FROM users WHERE is_active = 1 AND tier IN ('sales_manager','state_head','branch_head','sales_head','super_admin') ORDER BY name").all();
  const history = (() => { try { return db.prepare("SELECT a.created_at, a.details, u.name AS actor FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id WHERE a.action = 'lead_first_contact_sla_config_changed' ORDER BY a.created_at DESC LIMIT 20").all().map((r) => { let d = {}; try { d = JSON.parse(r.details || '{}'); } catch (_) { /* ignore */ } return { at: r.created_at, actor: r.actor, reason: d.reason || null }; }); } catch (_) { return []; } })();
  res.json({ config: cfg, can_edit: req.user.tier === 'super_admin' || req.user.role === 'admin', hr_holidays: holidays, fallback_people: people, history,
    manual_tiers: sla.MANUAL_TIERS, levels: sla.LEVEL_KEYS.map((k) => ({ key: k, label: sla.LEVEL_LABEL[k] })) });
});
router.put('/config', requireTier('super_admin'), (req, res) => {
  const { reason, ...input } = req.body || {};
  if (String(reason || '').trim().length < 5) return res.status(400).json({ error: 'Give a reason for this change (at least 5 characters).' });
  const r = sla.saveConfig(input, req.user.id, reason);
  return res.status(r.status).json(r.status === 200 ? { config: r.config } : { error: r.error });
});

module.exports = router;
