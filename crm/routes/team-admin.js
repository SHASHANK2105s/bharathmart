'use strict';
// State Head / Branch Head: add team members and set monthly incentives (services/team-admin.js, 4 Dec 2026).
// Behind requireAuth + requirePasswordChanged (server.js); the service checks the tier and the state / branch scope.
const express = require('express');
const svc = require('../services/team-admin');

const router = express.Router();
const wrap = (fn) => (req, res) => {
  try { res.status(req.method === 'POST' && req.path === '/members' ? 201 : 200).json(fn(req)); } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    console.error('[team-admin]', e.message);
    res.status(500).json({ error: 'Could not save' });
  }
};
router.get('/', wrap((req) => svc.overview(req.user, req.query)));
router.get('/my-incentives', wrap((req) => ({ items: svc.mine(req.user) })));
router.post('/members', wrap((req) => svc.addMember(req.user, req.body || {})));
router.put('/members/:id/incentive', wrap((req) => svc.setIncentive(req.user, req.params.id, req.body || {})));

module.exports = router;
