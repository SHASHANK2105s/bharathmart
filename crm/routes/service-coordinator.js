'use strict';

// Support / Service Coordinator panel API (spec 2.10, 4 Dec 2026; services/service-coordinator-panel.js). Behind
// requireAuth + requirePasswordChanged (server.js). Coordinators (tier support, their state) and the Super Admin.
// Shared actions (communication, follow-ups, escalations) are under /api/service-ops; closing uses the existing
// /api/service-complaints/:id/close (closure gate) and attachments the existing /api/service-jobs/tickets/:id/files.
const { requireExportPermission: needExport } = require('../middleware/auth'); // 5 Dec 2026: downloads need the Export right
const express = require('express');
const svc = require('../services/service-coordinator-panel');

const router = express.Router();
const send = (res, fn, what, code = 200) => {
  try { res.status(code).json(fn()); } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message, ...(e.extra || {}) });
    console.error('[service-coordinator]', e.message);
    res.status(500).json({ error: `Could not ${what}` });
  }
};

router.get('/dashboard', (req, res) => send(res, () => svc.dashboard(req.user, req.query), 'load the dashboard'));
router.get('/tickets', (req, res) => send(res, () => svc.tickets(req.user, req.query), 'load the tickets'));
router.get('/tickets/:id', (req, res) => send(res, () => svc.ticketDetail(req.user, req.params.id), 'load the ticket'));
router.get('/search', (req, res) => send(res, () => svc.search(req.user, req.query), 'search'));
router.get('/duplicates', (req, res) => send(res, () => svc.duplicates(req.user, req.query), 'check for duplicates'));
router.post('/tickets', (req, res) => send(res, () => svc.createTicket(req.user, req.body || {}), 'create the ticket', 201));
router.post('/tickets/:id/verify', (req, res) => send(res, () => svc.verifyTicket(req.user, req.params.id, req.body || {}), 'verify the ticket'));
router.post('/tickets/:id/visit-confirmation', (req, res) => send(res, () => svc.confirmVisit(req.user, req.params.id, req.body || {}), 'record the confirmation'));
router.post('/tickets/:id/closure-confirmation', (req, res) => send(res, () => svc.recordClosure(req.user, req.params.id, req.body || {}), 'record the customer confirmation'));
router.get('/visits', (req, res) => send(res, () => svc.visits(req.user, req.query), 'load the visits'));
router.get('/followups', (req, res) => send(res, () => svc.followups(req.user, req.query), 'load the follow-ups'));
router.get('/reports', (req, res) => send(res, () => svc.report(req.user, req.query), 'load the report'));
router.get('/reports/export', needExport(['service_tickets', 'dashboards_reports']), (req, res) => {
  try {
    const out = svc.reportCsv(req.user, req.query);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${out.filename}"`);
    res.send(out.csv);
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message, ...(e.extra || {}) });
    console.error('[service-coordinator]', e.message);
    res.status(500).json({ error: 'Could not export the report' });
  }
});

// ---- 12 Dec 2026 (three-panel brief): Support Coordinator completion (services/service-coordinator-ext.js) ------------
{
const ext = (res, fn, what, code = 200) => {
  try { res.status(code).json(fn()); } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message, ...(e.extra || {}) });
    console.error('[panel]', e.message); res.status(500).json({ error: `Could not ${what}` });
  }
};
const csvOut = (res, fn) => { try { const o = fn(); res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Content-Disposition', `attachment; filename="${o.filename}"`); res.send(o.csv); } catch (e) { if (e.status) return res.status(e.status).json({ error: e.message }); console.error('[panel]', e.message); res.status(500).json({ error: 'Could not export the report' }); } };
  const x = () => require('../services/service-coordinator-ext');
  router.get('/v2/dashboard', (req, res) => ext(res, () => x().dashboard(req.user, req.query), 'load the dashboard'));
  router.get('/v2/list', (req, res) => ext(res, () => x().list(req.user, req.query), 'load the tickets'));
  router.get('/v2/validation', (req, res) => ext(res, () => x().validation(req.user, req.query), 'load the validation queue'));
  router.get('/v2/assignment', (req, res) => ext(res, () => x().assignment(req.user, req.query), 'load assignment monitoring'));
  router.get('/v2/visits', (req, res) => ext(res, () => x().visitBoard(req.user, req.query), 'load the visits'));
  router.get('/v2/coverage', (req, res) => ext(res, () => x().coverage(req.user, req.query), 'load the coverage list'));
  router.post('/v2/tickets/:id/correct-type', (req, res) => ext(res, () => x().correctType(req.user, req.params.id, req.body || {}), 'send the request to the right desk'));
  router.get('/v2/spares', (req, res) => ext(res, () => x().spares(req.user, req.query), 'load the spare requests'));
  router.get('/v2/service-reports', (req, res) => ext(res, () => x().serviceReports(req.user, req.query), 'load the service reports'));
  router.post('/v2/tickets/:id/remind-engineer', (req, res) => ext(res, () => x().remindEngineer(req.user, req.params.id, req.body || {}), 'send the reminder'));
  router.get('/v2/feedback', (req, res) => ext(res, () => x().feedback(req.user, req.query), 'load the feedback'));
  router.get('/v2/exceptions', (req, res) => ext(res, () => x().exceptions(req.user, req.query), 'load the exceptions'));
  router.get('/v2/history', (req, res) => ext(res, () => x().history(req.user, req.query), 'load the history'));
  router.get('/v2/reports', (req, res) => ext(res, () => ({ ...x().report(req.user, req.query), kinds: x().ALL_REPORTS() }), 'load the report'));
  router.get('/v2/reports/export', needExport(['service_tickets', 'dashboards_reports']), (req, res) => csvOut(res, () => x().reportCsv(req.user, req.query)));
  router.get('/v2/settings', (req, res) => ext(res, () => { if (!(req.user.role === 'admin' || req.user.tier === 'super_admin')) { const e = new Error('Only the Super Admin sees these settings'); e.status = 403; throw e; } return { rules: x().getRules(), defaults: x().DEFAULT_RULES }; }, 'load the settings'));
  router.put('/v2/settings', (req, res) => ext(res, () => ({ ok: true, rules: x().saveRules(req.user, req.body || {}) }), 'save the settings'));
}

module.exports = router;
