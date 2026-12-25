'use strict';

// Shared service-panel API (3 Dec 2026; services/service-ops-core.js) used by the Service Manager (2.8), Support /
// Service Coordinator (2.10) and AMC Coordinator (2.11) panels: communication log, follow-ups, escalations, visit
// confirmations, report detail and the Super Admin's service rules. Every call checks the record's scope.
const express = require('express');
const core = require('../services/service-ops-core');

const router = express.Router();
// 23 Dec 2026 (DEF-IS-17): Inside Sales uses only the hand-back queue here ("this is not a service request",
// /corrections); communication, follow-ups, escalations and visit confirmations on service / AMC records are refused.
{
  const block = require('../middleware/inside-sales-separation').blockInsideSales('service');
  router.use((req, res, next) => (req.path === '/corrections' || req.path.startsWith('/corrections/') ? next() : block(req, res, next)));
}
const send = (res, fn, what) => {
  try { res.json(fn()); } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message, ...(e.extra || {}) });
    console.error('[service-ops]', e.message);
    res.status(500).json({ error: `Could not ${what}` });
  }
};

router.get('/comms', (req, res) => send(res, () => core.commsFor(req.user, String(req.query.entity_type || ''), String(req.query.entity_id || '')), 'load the communication'));
router.post('/comms', (req, res) => send(res, () => core.addComm(req.user, req.body || {}), 'record the communication'));
router.get('/followups', (req, res) => send(res, () => core.openFollowups(req.user, req.query.entity_type || null), 'load the follow-ups'));
router.post('/followups/:id/done', (req, res) => send(res, () => core.closeFollowup(req.user, req.params.id, req.body || {}), 'close the follow-up'));
router.get('/escalations', (req, res) => send(res, () => core.escalations(req.user, req.query), 'load the escalations'));
router.post('/escalations', (req, res) => send(res, () => core.raiseEscalation(req.user, req.body || {}), 'raise the escalation'));
router.post('/escalations/:id/respond', (req, res) => send(res, () => core.respondEscalation(req.user, req.params.id, req.body || {}), 'answer the escalation'));
router.post('/visit-confirmations', (req, res) => send(res, () => core.recordVisitConfirmation(req.user, req.body || {}), 'record the confirmation'));
// 20 Dec 2026: "this is not a service request" answered by the AMC desk / Inside Sales (services/service-support.js).
router.get('/corrections', (req, res) => send(res, () => ({ rows: require('../services/service-support').corrections(req.user, req.query) }), 'load the requests'));
router.post('/corrections/:id/decision', (req, res) => send(res, () => require('../services/service-support').decideCorrection(req.user, req.params.id, req.body || {}), 'save the answer'));
router.get('/tickets/:id/report', (req, res) => send(res, () => core.reportDetail(req.user, req.params.id), 'load the report'));
router.get('/rules', (req, res) => send(res, () => {
  if (!(core.isSA(req.user) || ['service_manager', 'support', 'amc_coordinator'].includes(req.user.tier))) { const e = new Error('The service rules are for the service teams and the Super Admin'); e.status = 403; throw e; }
  return { rules: core.getRules(), editable: core.isSA(req.user) };
}, 'load the rules'));
router.put('/rules', (req, res) => send(res, () => ({ rules: core.saveRules(req.user, req.body || {}) }), 'save the rules'));

module.exports = router;
