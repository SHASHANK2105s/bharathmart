'use strict';
/**
 * Super Admin maintenance API (17 Nov 2026), mounted at /api/maintenance. Super Admin only (the IT Administrator keeps
 * the technical console at /api/it-admin). See services/maintenance.js.
 *   GET  /status                      app, database, storage, backups, jobs, connections
 *   GET  /backups                     backup files, newest first
 *   POST /backups                     take a backup now
 *   POST /backups/:file/check         open the backup read-only and check it is complete
 *   GET  /checks                      data health checks
 *   POST /checks/:key/fix             run a safe fix; body { confirm: true } is required
 *   GET  /jobs                        background jobs and their last run
 *   POST /jobs/:key/run               run a job now
 *   POST /sessions/sign-out-all       end every other session; body { confirm: true } is required
 * Backups are downloaded through GET /api/export/backups/:file/download (unchanged).
 */
const express = require('express');
const { requireAuth, requirePasswordChanged, requireTier } = require('../middleware/auth');
const m = require('../services/maintenance');

const router = express.Router();
router.use(requireAuth, requirePasswordChanged, requireTier('super_admin'));

const send = (res, fn) => { try { const r = fn(); if (r && r.status) return res.status(r.status).json(r.body); return res.json(r); } catch (e) { return res.status(500).json({ error: e.message }); } };

router.get('/status', (req, res) => send(res, () => m.status()));
router.get('/backups', (req, res) => send(res, () => m.listBackups()));
router.post('/backups', async (req, res) => {
  try { res.status(201).json(await m.takeBackup(req.user)); } catch (e) { res.status(500).json({ error: `Backup failed: ${e.message}` }); }
});
router.post('/backups/:file/check', (req, res) => send(res, () => m.checkBackup(req.params.file, req.user)));
router.get('/checks', (req, res) => send(res, () => m.checks(req.user)));
router.post('/checks/:key/fix', (req, res) => {
  if (!(req.body && req.body.confirm === true)) return res.status(400).json({ error: 'Confirm the fix first' });
  return send(res, () => { const r = m.fix(req.params.key, req.user); return r || { status: 400, body: { error: 'This check has no automatic fix' } }; });
});
router.get('/jobs', (req, res) => send(res, () => m.jobs()));
router.post('/jobs/:key/run', async (req, res) => {
  const r = await m.runJob(req.params.key, req.user); res.status(r.status).json(r.body);
});
router.post('/sessions/sign-out-all', (req, res) => {
  if (!(req.body && req.body.confirm === true)) return res.status(400).json({ error: 'Confirm first' });
  return send(res, () => m.signOutAll(req.user));
});

module.exports = router;
