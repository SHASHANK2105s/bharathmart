'use strict';

// Quotation approval queue / details (services/quotation-approvals.js). Behind requireAuth + requirePasswordChanged
// (server.js) and the Quotations view right. Decisions: POST /api/quotations/:id/discount-decision (unchanged path).
const express = require('express');
const { requireModulePermission } = require('../middleware/auth');
const svc = require('../services/quotation-approvals');

const router = express.Router();
router.use(requireModulePermission('quotations', 'V'));
const handle = (fn) => (req, res) => {
  try { res.json(fn(req)); } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    console.error('[quotation-approvals]', e.message);
    res.status(500).json({ error: 'Could not load quotations' });
  }
};
router.get('/', handle((req) => svc.buildQueue(req.user, req.query)));
router.get('/:id', handle((req) => svc.buildDetail(req.user, req.params.id)));

module.exports = router;
