'use strict';
// Incentives -> payroll (5 Dec 2026, owner decision 3): calculate, manager review, approval, HR / Payroll verification.
// services/incentive-payroll.js holds the rules; behind requireAuth + requirePasswordChanged (server.js). Nothing is paid.
const express = require('express');
const svc = require('../services/incentive-payroll');

const router = express.Router();
const wrap = (fn) => (req, res) => {
  try { res.json(fn(req)); } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message, code: e.code });
    if (String(e.message || '').includes('INCENTIVE_LOCKED')) return res.status(409).json({ error: 'This incentive is approved or verified and can no longer be changed', code: 'INCENTIVE_LOCKED' });
    console.error('[incentive-payroll]', e.message);
    res.status(500).json({ error: 'Could not save' });
  }
};
router.get('/', wrap((req) => svc.list(req.user, req.query)));
router.get('/mine', wrap((req) => ({ items: svc.mine(req.user) })));
router.post('/calculate', wrap((req) => svc.calculate(req.user, req.body || {})));
router.post('/:id/review', wrap((req) => svc.review(req.user, req.params.id, req.body || {})));
router.post('/:id/approve', wrap((req) => svc.approve(req.user, req.params.id, req.body || {})));
router.post('/:id/verify', wrap((req) => svc.verify(req.user, req.params.id, req.body || {})));
router.post('/:id/send-back', wrap((req) => svc.sendBack(req.user, req.params.id, req.body || {})));
router.get('/payroll.csv', (req, res) => {
  try {
    const out = svc.payrollCsv(req.user, req.query);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${out.filename}"`);
    res.send(out.csv);
  } catch (e) { res.status(e.status || 500).json({ error: e.message || 'Could not build the payroll file', code: e.code }); }
});

module.exports = router;
