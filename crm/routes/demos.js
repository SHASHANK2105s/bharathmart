'use strict';
// Machine demonstrations (owner decision D7, 21 Dec 2026): see services/demonstrations.js.
const express = require('express');
const { requireAuth } = require('../middleware/auth');
const demos = require('../services/demonstrations');

const router = express.Router();
router.use(requireAuth);
const send = (res, fn, what, ok = 200) => {
  try { res.status(ok).json(fn()); } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message, ...(e.extra || {}) });
    console.error('[demos]', e.message); res.status(500).json({ error: `Could not ${what}` });
  }
};
router.get('/', (req, res) => send(res, () => demos.list(req.user, req.query || {}), 'load the demonstrations'));
router.get('/rules', (req, res) => send(res, () => ({ rules: demos.rules(), modes: demos.MODES }), 'load the rules'));
router.patch('/rules', (req, res) => send(res, () => ({ rules: demos.saveRules(req.user, req.body || {}) }), 'save the rules'));
router.post('/', (req, res) => send(res, () => demos.create(req.user, req.body || {}), 'book the demonstration', 201));
router.post('/:id/decision', (req, res) => send(res, () => demos.decide(req.user, req.params.id, req.body || {}), 'save the decision'));
router.post('/:id/complete', (req, res) => send(res, () => demos.complete(req.user, req.params.id, req.body || {}), 'close the demonstration'));
module.exports = router;
