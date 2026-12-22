'use strict';

// State Head Tracker API (services/state-head-tracker.js). Behind requireAuth + requirePasswordChanged (server.js).
// Read-only monitoring: needs the Calls / follow-ups view right; the service forces a State Head to their own state.
const express = require('express');
const { requireModulePermission } = require('../middleware/auth');
const { buildTracker } = require('../services/state-head-tracker');

const router = express.Router();
router.get('/', requireModulePermission('calls_whatsapp_followups', 'V'), (req, res) => {
  try { res.json(buildTracker(req.user, req.query)); } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    console.error('[state-head-tracker]', e.message);
    res.status(500).json({ error: 'Could not build the tracker' });
  }
});

module.exports = router;
