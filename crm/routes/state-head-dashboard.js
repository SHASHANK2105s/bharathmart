'use strict';

// State Head home dashboard API (services/state-head-dashboard.js). Behind requireAuth + requirePasswordChanged
// (server.js). Requires the Dashboards & reports view right; the service forces a State Head to their own state.
const express = require('express');
const { requireModulePermission } = require('../middleware/auth');
const { buildStateHeadDashboard } = require('../services/state-head-dashboard');

const router = express.Router();
router.get('/', requireModulePermission('dashboards_reports', 'V'), (req, res) => {
  try { res.json(buildStateHeadDashboard(req.user, req.query)); } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    console.error('[state-head-dashboard]', e.message);
    res.status(500).json({ error: 'Could not build the dashboard' });
  }
});

module.exports = router;
