'use strict';
/**
 * Branch geofences for CRM field attendance (check-in inside / outside the branch radius, routes/attendance.js).
 * Kept at /api/hrms/geofences when HRMS moved to its own application (29 Oct 2026); logic unchanged.
 */
const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { isValidCoordinates } = require('../services/hrms-geo');
const { audit } = require('./audit-log');
const { isSuperAdmin } = require('./staff-scope');

const router = express.Router();

// 2. Geofences Management (Super Admin only for write)
router.get('/geofences', requireAuth, (req, res) => {
  try {
    const rows = db.prepare(`
      SELECT b.id as branch_id, b.branch_name, b.state, b.city,
             g.id as geofence_id, g.lat, g.lng, g.radius_m, g.updated_at
      FROM branches b
      LEFT JOIN geofences g ON b.id = g.branch_id
      WHERE b.is_active = 1
      ORDER BY b.branch_name ASC
    `).all();

    res.json({ success: true, branches: rows });
  } catch (err) {
    console.error('[Geofence Fetch Error]', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

const handleSaveGeofence = (req, res) => {
  try {
    if (!isSuperAdmin(req.user)) {
      return res.status(403).json({ error: 'Only Super Admin can configure branch geofences' });
    }

    const branch_id = req.params.branchId || req.body?.branch_id;
    const rawLat = req.body?.lat !== undefined ? req.body.lat : req.body?.latitude;
    const rawLng = req.body?.lng !== undefined ? req.body.lng : req.body?.longitude;
    const rawRadius = req.body?.radius_m !== undefined ? req.body.radius_m : req.body?.geofence_radius_m;
    const lat = rawLat;
    const lng = rawLng;
    const radius_m = rawRadius;
    if (!branch_id || lat == null || lng == null || isNaN(Number(lat)) || isNaN(Number(lng))) {
      return res.status(400).json({ error: 'branch_id, valid lat, and valid lng are required' });
    }

    if (!isValidCoordinates(lat, lng)) {
      return res.status(400).json({ error: 'Coordinates out of valid range: lat [-90, 90], lng [-180, 180]' });
    }

    const branch = db.prepare('SELECT * FROM branches WHERE id = ?').get(branch_id);
    if (!branch) {
      return res.status(404).json({ error: 'Branch not found' });
    }

    const radius = Number(radius_m) > 0 ? Number(radius_m) : 200; // B-5: 200 m default (15 Oct 2026)
    const now = Date.now();

    db.prepare(`
      INSERT INTO geofences (branch_id, branch_name, lat, lng, radius_m, updated_by, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(branch_id) DO UPDATE SET
        lat = excluded.lat,
        lng = excluded.lng,
        radius_m = excluded.radius_m,
        updated_by = excluded.updated_by,
        updated_at = excluded.updated_at
    `).run(branch.id, branch.branch_name, Number(lat), Number(lng), radius, req.user.id, now);

    audit(req.user.id, 'set_geofence', 'geofences', branch.id, `Set geofence for branch ${branch.branch_name} (${lat}, ${lng}, ${radius}m)`);

    const updated = db.prepare('SELECT * FROM geofences WHERE branch_id = ?').get(branch.id);
    res.json({
      success: true,
      geofence: updated ? {
        ...updated,
        latitude: updated.lat,
        longitude: updated.lng,
        geofence_radius_m: updated.radius_m,
      } : null,
    });
  } catch (err) {
    console.error('[Geofence Save Error]', err);
    res.status(500).json({ error: 'Internal server error' });
  }
};

router.post('/geofences', requireAuth, handleSaveGeofence);
router.put('/geofences/:branchId', requireAuth, handleSaveGeofence);
router.patch('/geofences/:branchId', requireAuth, handleSaveGeofence);

module.exports = router;
