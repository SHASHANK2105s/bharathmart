'use strict';

// Service Manager panel API (spec 2.8, 3 Dec 2026; services/service-manager-panel.js). Behind requireAuth +
// requirePasswordChanged (server.js). Service Managers (their configured scope) and the Super Admin; the service
// refuses everyone else and checks each right (service_tickets, service_assignment, amc_management, export).
const { requireExportPermission: needExport } = require('../middleware/auth'); // 5 Dec 2026: downloads need the Export right
const express = require('express');
const svc = require('../services/service-manager-panel');

const router = express.Router();
const send = (res, fn, what) => {
  try { res.json(fn()); } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message, ...(e.extra || {}) });
    console.error('[service-manager]', e.message);
    res.status(500).json({ error: `Could not ${what}` });
  }
};

router.get('/dashboard', (req, res) => send(res, () => svc.dashboard(req.user, req.query), 'load the dashboard'));
router.get('/tickets', (req, res) => send(res, () => svc.tickets(req.user, req.query), 'load the tickets'));
router.get('/tickets/:id', (req, res) => send(res, () => svc.ticketDetail(req.user, req.params.id), 'load the ticket'));
router.get('/tickets/:id/candidates', (req, res) => send(res, () => svc.candidates(req.user, req.params.id, req.query), 'load the engineers'));
router.post('/assign', (req, res) => send(res, () => svc.assign(req.user, req.body || {}), 'assign the ticket'));
router.post('/tickets/:id/priority', (req, res) => send(res, () => svc.setPriority(req.user, req.params.id, req.body || {}), 'change the priority'));
// 21 Dec 2026 (owner decision E): the Service Manager decides warranty / AMC / chargeable with evidence; records the customer's acceptance.
router.post('/tickets/:id/coverage', (req, res) => send(res, () => require('../services/service-support').checkCoverage(req.user, req.params.id, req.body || {}), 'save the coverage'));
router.post('/tickets/:id/accept-charges', (req, res) => send(res, () => require('../services/service-support').acceptCharges(req.user, req.params.id, req.body || {}), 'save the acceptance'));
router.post('/tickets/:id/review', (req, res) => send(res, () => svc.review(req.user, req.params.id, req.body || {}), 'save the review'));
// 20 Dec 2026: reopening asked by the coordinator; the Service Manager decides (services/service-support.js).
router.get('/reopen-requests', (req, res) => send(res, () => ({ rows: require('../services/service-support').reopenRequests(req.user) }), 'load the requests'));
router.post('/reopen-requests/:id/decision', (req, res) => send(res, () => require('../services/service-support').decideReopen(req.user, req.params.id, req.body || {}), 'save the decision'));
router.get('/workload', (req, res) => send(res, () => svc.workload(req.user, req.query), 'load the workload'));
router.get('/performance', (req, res) => send(res, () => svc.performance(req.user, req.query), 'load the performance'));
router.get('/visits', (req, res) => send(res, () => svc.visits(req.user, req.query), 'load the visits'));
router.get('/reviews', (req, res) => send(res, () => svc.reviews(req.user, req.query), 'load the reports'));
router.get('/spares', (req, res) => send(res, () => svc.spares(req.user, req.query), 'load the spare requests'));
router.post('/spares/:id/forward', (req, res) => send(res, () => svc.forwardSpare(req.user, req.params.id, req.body || {}), 'forward the request'));
router.get('/quotations', (req, res) => send(res, () => svc.quotations(req.user, req.query), 'load the service quotations'));
router.post('/exceptions', (req, res) => send(res, () => svc.requestException(req.user, req.body || {}), 'save the request'));
router.post('/exceptions/:id/decision', (req, res) => send(res, () => svc.decideException(req.user, req.params.id, req.body || {}), 'save the decision'));
router.get('/amc', (req, res) => send(res, () => svc.amc(req.user, req.query), 'load the AMC contracts'));
router.get('/complaints', (req, res) => send(res, () => svc.complaints(req.user, req.query), 'load the complaints'));
router.get('/reports', (req, res) => send(res, () => svc.report(req.user, req.query), 'load the report'));
router.get('/reports/export', needExport(['service_tickets', 'dashboards_reports']), (req, res) => {
  try {
    const out = svc.reportCsv(req.user, req.query);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${out.filename}"`);
    res.send(out.csv);
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message, ...(e.extra || {}) });
    console.error('[service-manager]', e.message);
    res.status(500).json({ error: 'Could not export the report' });
  }
});

module.exports = router;
