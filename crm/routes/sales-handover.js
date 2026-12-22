'use strict';
/**
 * Sales Engineer responsibility completion + remaining payment follow-up (12 Dec 2026). Rules: services/sales-handover.js.
 *   GET /api/sales-handover/settings      everyone signed in may read the rule (the order screen explains it)
 *   PUT /api/sales-handover/settings      Super Admin only, audited
 *   GET /api/sales-handover/remaining     remaining payment follow-ups owned by me after hand-over
 */
const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const svc = require('../services/sales-handover');

const router = express.Router();
router.use(requireAuth);
router.get('/settings', (req, res) => {
  const r = svc.rules();
  const designated = r.designated_user_id ? (db.prepare('SELECT name FROM users WHERE id = ?').get(r.designated_user_id) || {}).name || '' : '';
  res.json({ rules: r, designated_name: designated, completions: svc.COMPLETIONS, owners: svc.OWNERS, can_edit: req.user.role === 'admin' || req.user.tier === 'super_admin' });
});
router.put('/settings', (req, res) => {
  const out = svc.saveRules(req.body, req.user);
  if (out.error) return res.status(out.status || 400).json({ error: out.error });
  res.json(out);
});
router.get('/remaining', (req, res) => {
  try { res.json(svc.remainingFor(req.user)); } catch (e) { console.error('[sales-handover]', e); res.status(500).json({ error: 'Could not load the remaining payment follow-ups' }); }
});
module.exports = router;
