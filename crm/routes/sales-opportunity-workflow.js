'use strict';

const express = require('express');
const { requireAuth } = require('../middleware/auth');
const workflow = require('../services/sales-opportunity-workflow');
const router = express.Router();
router.use(requireAuth);

function send(res, fn) {
  try { return res.json(fn()); } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message, ...(e.code ? { code: e.code } : {}) });
    console.error('[sales-opportunity-workflow]', e);
    return res.status(500).json({ error: 'Could not complete this sales workflow action' });
  }
}

router.get('/queue', (req, res) => send(res, () => workflow.queue(req.user)));
router.get('/settings', (req, res) => send(res, () => {
  const canConfigure = req.user.tier === 'super_admin' || req.user.role === 'admin';
  return { settings: workflow.getConfig(), can_configure: canConfigure, ...(canConfigure ? { technical_evaluator_options: workflow.evaluatorOptions() } : {}) };
}));
router.put('/settings', (req, res) => send(res, () => ({ settings: workflow.saveConfig(req.user, req.body || {}) })));
router.get('/cases/:leadId', (req, res) => send(res, () => workflow.detail(req.user, req.params.leadId)));
router.put('/cases/:leadId/qualification', (req, res) => send(res, () => ({ case: workflow.saveQualification(req.user, req.params.leadId, req.body || {}) })));
router.post('/cases/:leadId/submit-hot', (req, res) => send(res, () => ({ case: workflow.submitHot(req.user, req.params.leadId, req.body || {}) })));
router.post('/cases/:leadId/actions', (req, res) => send(res, () => ({ case: workflow.updateCase(req.user, req.params.leadId, String((req.body || {}).action || ''), req.body || {}) })));

module.exports = router;
