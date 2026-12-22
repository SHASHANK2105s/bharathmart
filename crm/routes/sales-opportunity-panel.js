'use strict';

// Separate API surface for the Sales Opportunity demo identity; individual actions delegate to existing CRM services.
const express = require('express');
const router = express.Router();
const { requireAuth, requirePasswordChanged } = require('../middleware/auth');
const panel = require('../services/sales-opportunity-panel');
const workflow = require('../services/sales-opportunity-workflow');
router.use(requireAuth, requirePasswordChanged);

function send(res, fn, status = 200) {
  try { const result = fn(); return res.status(status).json(result); }
  catch (e) { if (e.status) return res.status(e.status).json({ error: e.message, ...(e.code ? { code: e.code } : {}) }); console.error('[sales-opportunity-panel]', e); return res.status(500).json({ error: 'Could not complete this opportunity action' }); }
}
router.get('/dashboard', (req, res) => send(res, () => panel.dashboard(req.user)));
router.get('/enquiries', (req, res) => send(res, () => panel.enquiries(req.user)));
router.get('/enquiries/:leadId', (req, res) => send(res, () => panel.detail(req.user, req.params.leadId)));
router.get('/activity-history', (req, res) => send(res, () => panel.activities(req.user)));
router.put('/enquiries/:leadId/requirements', (req, res) => send(res, () => ({ workflow: workflow.saveQualification(req.user, req.params.leadId, req.body || {}) })));
router.post('/enquiries/:leadId/classification', (req, res) => send(res, () => ({ workflow: panel.saveClassification(req.user, req.params.leadId, req.body || {}) })));
router.post('/enquiries/:leadId/hot-handover', (req, res) => send(res, () => ({ workflow: workflow.submitHot(req.user, req.params.leadId, req.body || {}) }), 201));
router.post('/enquiries/:leadId/state-review', (req, res) => send(res, () => ({ workflow: workflow.updateCase(req.user, req.params.leadId, String((req.body || {}).action || ''), req.body || {}) })));
router.get('/requests', (req, res) => send(res, () => panel.requestsFor(req.user)));
router.post('/requests', (req, res) => send(res, () => panel.createRequest(req.user, req.body || {}), 201));
router.post('/requests/:requestId/review', (req, res) => send(res, () => panel.reviewRequest(req.user, req.params.requestId, req.body || {})));
router.get('/price-list-options', (req, res) => send(res, () => panel.productOptions(req.user)));
router.get('/admin/assignable-leads', (req, res) => send(res, () => panel.assignableLeads(req.user)));
router.get('/admin/assignable-employees', (req, res) => send(res, () => panel.assignableEmployees(req.user)));
router.post('/admin/assign', (req, res) => send(res, () => panel.assignDemoLead(req.user, req.body || {}), 201));

module.exports = router;
