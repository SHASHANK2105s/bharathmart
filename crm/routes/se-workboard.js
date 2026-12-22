'use strict';
// GET /api/se-workboard - the signed-in engineer's My Day counters and work queue (services/se-workboard.js). Own data only.
const express = require('express');
const { requireAuth } = require('../middleware/auth');
const router = express.Router();
router.use(requireAuth);
router.get('/', (req, res) => {
  try { res.json(require('../services/se-workboard').board(req.user)); } catch (e) { console.error('[se-workboard]', e); res.status(500).json({ error: 'Could not load your work for today' }); }
});
module.exports = router;
