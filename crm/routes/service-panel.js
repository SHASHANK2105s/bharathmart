'use strict';

// Service panels API (services/service-desk.js): Service Desk for the Service Manager and Support (spec 2.8 / 2.10) and
// the AMC Desk for the AMC Coordinator (spec 2.11). Mounted in server.js behind requireAuth + requirePasswordChanged.
// Scope is enforced in the service through the existing complaintVisible / amcVisible / visitVisible rules; every other
// action uses the existing /api/service-complaints, /api/amc, /api/spares and /api/service-estimates routes.
const express = require('express');
const { requireModulePermission } = require('../middleware/auth');
const svc = require('../services/service-desk');

const router = express.Router();
const send = (res, fn, what) => {
  try { res.json(fn()); } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    console.error('[service-panel]', e.message);
    res.status(500).json({ error: `Could not ${what}` });
  }
};

router.get('/desk', requireModulePermission('service_tickets', 'V'), (req, res) => send(res, () => svc.desk(req.user, req.query), 'load the Service Desk'));
router.get('/tickets/:id', requireModulePermission('service_tickets', 'V'), (req, res) => send(res, () => svc.ticketDetail(req.user, req.params.id), 'load the ticket'));
router.patch('/tickets/:id/priority', requireModulePermission('service_tickets', ['C', 'E', 'A']), (req, res) => send(res, () => svc.setPriority(req.user, req.params.id, req.body || {}), 'change the priority'));
router.get('/amc', requireModulePermission('amc_management', 'V'), (req, res) => send(res, () => svc.amcDesk(req.user, req.query), 'load the AMC Desk'));

module.exports = router;
