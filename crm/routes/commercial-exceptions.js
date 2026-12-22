'use strict';

// Super Admin 2.1: exceptional credit terms, refunds and commercial deviations (see services/commercial-exceptions.js).
// Mounted behind requireAuth + requirePasswordChanged in server.js. Who may request and who may decide is
// checked in the service, so the same rules apply to any future caller.

const express = require('express');
const svc = require('../services/commercial-exceptions');
const { visibleOrder } = require('./orders');

const router = express.Router();

function handle(fn) {
  return (req, res) => {
    try { res.json(fn(req)); } catch (e) {
      if (e.status) return res.status(e.status).json({ error: e.message, code: e.code });
      console.error('[commercial-exceptions]', e.message);
      return res.status(500).json({ error: 'Could not complete the request' });
    }
  };
}

router.get('/', handle((req) => ({ ...svc.listRequests(req.user, req.query), can_request: svc.canRequest(req.user), can_decide: req.user.tier === 'super_admin' })));
router.get('/:id', handle((req) => svc.getRequest(req.user, req.params.id)));
router.post('/', handle((req) => svc.createRequest(req.user, req.body, { visibleOrder })));
router.post('/:id/decision', handle((req) => svc.decide(req.user, req.params.id, req.body)));
router.post('/:id/cancel', handle((req) => svc.cancel(req.user, req.params.id, req.body)));

module.exports = router;
