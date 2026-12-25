'use strict';

// AMC Coordinator panel API (spec 2.11, 4 Dec 2026; services/amc-coordinator-panel.js). Behind requireAuth +
// requirePasswordChanged (server.js). AMC Coordinators (their state) and the Super Admin; renewal proposals are prepared /
// approved / finalised by managers (Service Manager, management) and Service Managers review maintenance handovers.
// Communication and follow-up done use /api/service-ops; contract documents use /api/amc/:id/files.
const { requireExportPermission: needExport } = require('../middleware/auth'); // 5 Dec 2026: downloads need the Export right
const express = require('express');
const svc = require('../services/amc-coordinator-panel');

const router = express.Router();
// 23 Dec 2026 (DEF-IS-17): AMC work moved out of Inside Sales (12 Dec); refused at the router for every endpoint.
router.use(require('../middleware/inside-sales-separation').blockInsideSales('amc'));
const send = (res, fn, what, code = 200) => {
  try { res.status(code).json(fn()); } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message, ...(e.extra || {}) });
    console.error('[amc-coordinator]', e.message);
    res.status(500).json({ error: `Could not ${what}` });
  }
};

router.get('/dashboard', (req, res) => send(res, () => svc.dashboard(req.user, req.query), 'load the dashboard'));
router.get('/contracts', (req, res) => send(res, () => svc.contracts(req.user, req.query), 'load the contracts'));
router.get('/contracts/:id', (req, res) => send(res, () => svc.contractDetail(req.user, req.params.id), 'load the contract'));
router.put('/contracts/:id/coordination', (req, res) => send(res, () => svc.saveCoordination(req.user, req.params.id, req.body || {}), 'save the coordination details'));
router.get('/expiry', (req, res) => send(res, () => svc.expiry(req.user, req.query), 'load the expiry list'));
router.get('/renewals', (req, res) => send(res, () => svc.renewals(req.user, req.query), 'load the renewals'));
router.post('/renewals/:amcId/followup', (req, res) => send(res, () => svc.updateRenewal(req.user, req.params.amcId, req.body || {}), 'save the renewal follow-up'));
router.post('/renewals/:amcId/request-proposal', (req, res) => send(res, () => svc.requestProposal(req.user, req.params.amcId, req.body || {}), 'request the proposal'));
router.get('/proposals', (req, res) => send(res, () => svc.proposals(req.user, req.query), 'load the proposals'));
router.post('/proposals/:id/prepare', (req, res) => send(res, () => svc.prepareProposal(req.user, req.params.id, req.body || {}), 'save the proposal'));
router.post('/proposals/:id/decision', (req, res) => send(res, () => svc.decideProposal(req.user, req.params.id, req.body || {}), 'record the decision'));
router.post('/proposals/:id/customer', (req, res) => send(res, () => svc.customerDecision(req.user, req.params.id, req.body || {}), 'record the customer decision'));
router.post('/proposals/:id/forward', (req, res) => send(res, () => svc.forwardRenewal(req.user, req.params.id, req.body || {}), 'forward the renewal'));
router.post('/proposals/:id/finalise', (req, res) => send(res, () => svc.finaliseRenewal(req.user, req.params.id, req.body || {}), 'create the renewal contract', 201));
router.get('/pm', (req, res) => send(res, () => svc.pm(req.user, req.query), 'load the maintenance schedule'));
router.post('/pm/:visitId/confirmation', (req, res) => send(res, () => svc.confirmVisit(req.user, req.params.visitId, req.body || {}), 'record the confirmation'));
router.post('/pm/:visitId/handover', (req, res) => send(res, () => svc.createHandover(req.user, req.params.visitId, req.body || {}), 'hand the visit over', 201));
router.post('/pm/:visitId/request-update', (req, res) => send(res, () => svc.requestUpdate(req.user, req.params.visitId, req.body || {}), 'request the update'));
router.get('/handovers', (req, res) => send(res, () => svc.handovers(req.user, req.query), 'load the handovers'));
router.post('/handovers/:id/review', (req, res) => send(res, () => svc.reviewHandover(req.user, req.params.id, req.body || {}), 'review the handover'));
router.get('/followups', (req, res) => send(res, () => svc.followups(req.user, req.query), 'load the follow-ups'));
router.get('/reports', (req, res) => send(res, () => svc.report(req.user, req.query), 'load the report'));
router.get('/reports/export', needExport(['amc_management', 'dashboards_reports']), (req, res) => {
  try {
    const out = svc.reportCsv(req.user, req.query);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${out.filename}"`);
    res.send(out.csv);
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message, ...(e.extra || {}) });
    console.error('[amc-coordinator]', e.message);
    res.status(500).json({ error: 'Could not export the report' });
  }
});

// ---- 12 Dec 2026 (three-panel brief): AMC Coordinator completion (services/amc-coordinator-ext.js) --------------------
{
const ext = (res, fn, what, code = 200) => {
  try { res.status(code).json(fn()); } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message, ...(e.extra || {}) });
    console.error('[panel]', e.message); res.status(500).json({ error: `Could not ${what}` });
  }
};
const csvOut = (res, fn) => { try { const o = fn(); res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Content-Disposition', `attachment; filename="${o.filename}"`); res.send(o.csv); } catch (e) { if (e.status) return res.status(e.status).json({ error: e.message }); console.error('[panel]', e.message); res.status(500).json({ error: 'Could not export the report' }); } };
  const x = () => require('../services/amc-coordinator-ext');
  router.get('/v2/dashboard', (req, res) => ext(res, () => x().dashboard(req.user, req.query), 'load the dashboard'));
  router.get('/v2/list', (req, res) => ext(res, () => x().list(req.user, req.query), 'load the list'));
  // 21 Dec 2026: AMC payment status, read-only for the coordinator (Accounts confirms; services/amc-payments.js).
  router.get('/v2/payments', (req, res) => ext(res, () => require('../services/amc-payments').list(req.user, req.query), 'load the AMC payments'));
  router.get('/v2/requests', (req, res) => ext(res, () => x().requests(req.user, req.query), 'load the AMC requests'));
  router.post('/v2/requests/:id/validate', (req, res) => ext(res, () => x().validateRequest(req.user, req.params.id, req.body || {}), 'validate the request'));
  router.post('/v2/requests/:id/correct-type', (req, res) => ext(res, () => x().correctRequestType(req.user, req.params.id, req.body || {}), 'send the request to the right desk'));
  router.post('/v2/intake/:id/handled', (req, res) => ext(res, () => x().intakeHandled(req.user, req.params.id, req.body || {}), 'record what was done'));
  router.post('/v2/intake/:id/not-amc', (req, res) => ext(res, () => x().intakeNotAmc(req.user, req.params.id, req.body || {}), 'send the enquiry back for checking'));
  router.get('/v2/machines', (req, res) => ext(res, () => x().machines(req.user, req.query), 'search the machines'));
  router.get('/v2/quotations', (req, res) => ext(res, () => x().quotations(req.user, req.query), 'load the quotations'));
  router.get('/v2/visits', (req, res) => ext(res, () => x().visitTracking(req.user, req.query), 'load the maintenance visits'));
  router.get('/v2/exceptions', (req, res) => ext(res, () => x().exceptions(req.user, req.query), 'load the exceptions'));
  router.get('/v2/history', (req, res) => ext(res, () => x().history(req.user, req.query), 'load the history'));
  router.get('/v2/reports', (req, res) => ext(res, () => ({ ...x().report(req.user, req.query), kinds: x().ALL_REPORTS() }), 'load the report'));
  router.get('/v2/reports/export', needExport(['amc_management', 'dashboards_reports']), (req, res) => csvOut(res, () => x().reportCsv(req.user, req.query)));
  router.get('/v2/settings', (req, res) => ext(res, () => { if (!(req.user.role === 'admin' || req.user.tier === 'super_admin')) { const e = new Error('Only the Super Admin sees these settings'); e.status = 403; throw e; } return { rules: x().getRules(), defaults: x().DEFAULT_RULES, reminder_days: require('../services/service-ops-core').getRules().amc_reminder_days, visit_notice_days: require('../services/service-ops-core').getRules().amc_visit_notice_days }; }, 'load the settings'));
  router.put('/v2/settings', (req, res) => ext(res, () => { const out = x().saveRules(req.user, req.body || {}); const b = req.body || {}; const shared = {}; if (b.amc_reminder_days !== undefined) shared.amc_reminder_days = b.amc_reminder_days; if (b.amc_visit_notice_days !== undefined && b.amc_visit_notice_days !== '') shared.amc_visit_notice_days = b.amc_visit_notice_days; if (Object.keys(shared).length) require('../services/service-ops-core').saveRules(req.user, shared); const r = require('../services/service-ops-core').getRules(); return { ok: true, rules: out, reminder_days: r.amc_reminder_days, visit_notice_days: r.amc_visit_notice_days }; }, 'save the settings'));
}

module.exports = router;
