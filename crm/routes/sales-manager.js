'use strict';

// Sales Manager panel API (spec 2.5, 3 Dec 2026; services/sales-manager.js). Behind requireAuth + requirePasswordChanged
// (server.js). Sales Managers (their own team) and the Super Admin (?manager_id= to open a manager's panel); the service
// refuses everyone else. Rights (lead assignment E, quotations V for values, dashboards & reports X for export) are
// checked in the service.
const { requireExportPermission: needExport } = require('../middleware/auth'); // 5 Dec 2026: downloads need the Export right
const express = require('express');
const svc = require('../services/sales-manager');

const router = express.Router();

const send = (res, fn, what) => {
  try { res.json(fn()); } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message, ...(e.extra || {}) });
    console.error('[sales-manager]', e.message);
    res.status(500).json({ error: `Could not ${what}` });
  }
};

router.get('/dashboard', (req, res) => send(res, () => svc.dashboard(req.user, req.query), 'load the dashboard'));
router.get('/enquiries', (req, res) => send(res, () => svc.enquiries(req.user, req.query), 'load the enquiries'));
router.get('/enquiries/:id', (req, res) => send(res, () => svc.enquiryDetail(req.user, req.params.id, req.query), 'load the enquiry'));
router.get('/assignment', (req, res) => send(res, () => svc.assignmentBoard(req.user, req.query), 'load the assignment board'));
router.post('/assign', (req, res) => send(res, () => svc.assign(req.user, req.body || {}, req.query), 'assign the enquiries'));
router.get('/pipeline', (req, res) => send(res, () => svc.pipeline(req.user, req.query), 'load the pipeline'));
router.get('/performance', (req, res) => send(res, () => svc.performance(req.user, req.query), 'load the performance'));
router.get('/activity', (req, res) => send(res, () => svc.activity(req.user, req.query), 'load the activity'));
router.get('/quotations', (req, res) => send(res, () => svc.quotations(req.user, req.query), 'load the quotations'));
router.get('/quotations/:id/history', (req, res) => send(res, () => svc.quotationHistory(req.user, req.params.id, req.query), 'load the quotation history'));
router.get('/high-value', (req, res) => send(res, () => svc.highValue(req.user, req.query), 'load the high-value opportunities'));
router.get('/reports', (req, res) => send(res, () => svc.report(req.user, req.query), 'load the report'));
router.get('/reports/export', needExport('dashboards_reports'), (req, res) => {
  try {
    const out = svc.reportCsv(req.user, req.query);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${out.filename}"`);
    res.send(out.csv);
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message, ...(e.extra || {}) });
    console.error('[sales-manager]', e.message);
    res.status(500).json({ error: 'Could not export the report' });
  }
});
router.get('/config', (req, res) => send(res, () => { if (!(req.user.tier === 'sales_manager' || req.user.tier === 'super_admin' || req.user.role === 'admin')) { const e = new Error('The Sales Manager rules are for Sales Managers and the Super Admin'); e.status = 403; throw e; } return { rules: svc.getRules(), methods: svc.METHODS, reports: svc.REPORTS }; }, 'load the rules'));
router.put('/config', (req, res) => send(res, () => ({ rules: svc.saveRules(req.user, req.body || {}) }), 'save the rules'));

module.exports = router;
