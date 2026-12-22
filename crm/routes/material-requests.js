'use strict';

// Material Requests API (services/material-requests.js), shared by the Production and Purchase / Stores panels.
// Behind requireAuth + requirePasswordChanged (server.js). Who may raise, review, issue, inspect and approve is checked
// in the service (tier + permission matrix); there are no prices in any response.
const express = require('express');
const svc = require('../services/material-requests');

const router = express.Router();
try { svc.ensureSchema(); } catch (_) { /* created again on first use */ }

const send = (res, fn, what, created) => {
  try { const out = fn(); res.status(created && !(out && out.duplicate) ? 201 : 200).json(out); } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message, ...(e.extra || {}) });
    console.error('[material-requests]', e.message);
    res.status(500).json({ error: `Could not ${what}` });
  }
};
const b = (req) => req.body || {};

router.get('/', (req, res) => send(res, () => svc.list(req.user, req.query), 'load the material requests'));
router.get('/summary', (req, res) => send(res, () => svc.summary(req.user), 'load the material request counts'));
router.get('/options', (req, res) => send(res, () => svc.options(req.user), 'load the materials'));
router.get('/:id', (req, res) => send(res, () => svc.detail(req.user, req.params.id), 'load the material request'));

router.post('/', (req, res) => send(res, () => svc.create(req.user, b(req)), 'raise the material request', true));
router.post('/returns/:rid/inspect', (req, res) => send(res, () => svc.inspectReturn(req.user, req.params.rid, b(req)), 'save the inspection'));
router.post('/adjustments/:aid/decision', (req, res) => send(res, () => svc.decideAdjustment(req.user, req.params.aid, b(req)), 'save the decision'));
router.post('/:id/review', (req, res) => send(res, () => svc.review(req.user, req.params.id), 'start the review'));
router.post('/:id/lines/:lineId/decision', (req, res) => send(res, () => svc.decideLine(req.user, req.params.id, req.params.lineId, b(req)), 'save the decision'));
router.post('/:id/issue', (req, res) => send(res, () => svc.issue(req.user, req.params.id, b(req)), 'issue the material'));
router.post('/:id/returns', (req, res) => send(res, () => svc.createReturn(req.user, req.params.id, b(req)), 'record the return'));
router.post('/:id/adjustments', (req, res) => send(res, () => svc.requestAdjustment(req.user, req.params.id, b(req)), 'request the change'));
router.post('/:id/reject', (req, res) => send(res, () => svc.rejectMr(req.user, req.params.id, b(req)), 'reject the request'));
router.post('/:id/complete', (req, res) => send(res, () => svc.complete(req.user, req.params.id, b(req)), 'complete the request'));

module.exports = router;
