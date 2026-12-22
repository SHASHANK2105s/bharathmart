'use strict';

// HR / Attendance Administrator panel API (spec 2.15, 4 Dec 2026; services/hr-panel.js). Behind requireAuth +
// requirePasswordChanged (server.js). Every action checks its own HR right and state / branch scope in the service;
// reporting managers get their own team for leave; every employee gets /me (own attendance, leave, corrections).
const { requireExportPermission: needExport } = require('../middleware/auth'); // 5 Dec 2026: downloads need the Export right
const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const uploadPaths = require('../config/uploads');
const svc = require('../services/hr-panel');

const router = express.Router();
const send = (res, fn, what, code = 200) => {
  try { res.status(code).json(fn()); } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message, ...(e.extra || {}) });
    console.error('[hr]', e.message);
    res.status(500).json({ error: `Could not ${what}` });
  }
};
const b = (req) => req.body || {};
const safeName = (n) => String(n || 'file').replace(/[^a-zA-Z0-9.\-_]/g, '_').slice(-80);
const OK_MIME = /^(image\/(jpeg|png|webp)|application\/pdf)$/;
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => { const dir = uploadPaths.uploadPath('hr', String(parseInt(req.params.id, 10) || 0)); fs.mkdirSync(dir, { recursive: true }); cb(null, dir); },
    filename: (req, file, cb) => cb(null, `${Date.now()}-${Math.random().toString(16).slice(2, 8)}-${safeName(file.originalname)}`),
  }),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => cb(null, OK_MIME.test(file.mimetype || '')),
});

router.get('/navigation-access', (req, res) => res.json({ allowed: svc.hasPanelAccess(req.user) }));
router.get('/me', (req, res) => send(res, () => svc.me(req.user, req.query), 'load your HR page'));
router.get('/dashboard', (req, res) => send(res, () => svc.dashboard(req.user, req.query), 'load the HR dashboard'));
router.get('/settings', (req, res) => send(res, () => svc.settingsView(req.user), 'load the HR settings'));
router.put('/settings', (req, res) => send(res, () => svc.saveSettings(req.user, b(req)), 'save the HR settings'));

router.get('/employees', (req, res) => send(res, () => svc.employees(req.user, req.query), 'load the employees'));
router.post('/employees', (req, res) => send(res, () => svc.createEmployee(req.user, b(req)), 'create the employee', 201));
router.get('/employees/:id', (req, res) => send(res, () => svc.employee(req.user, req.params.id), 'load the employee'));
router.put('/employees/:id', (req, res) => send(res, () => svc.updateEmployee(req.user, req.params.id, b(req)), 'save the employee'));
router.post('/employees/:id/status', (req, res) => send(res, () => svc.setStatus(req.user, req.params.id, b(req)), 'change the status'));
router.post('/employees/:id/deactivate', (req, res) => send(res, () => svc.deactivateNow(req.user, req.params.id), 'deactivate the account'));
router.get('/exits', (req, res) => send(res, () => svc.exits(req.user, req.query), 'load the exits'));

router.get('/attendance', (req, res) => send(res, () => svc.attendance(req.user, req.query), 'load the attendance'));
router.get('/corrections', (req, res) => send(res, () => ({ rows: svc.correctionRows(req.user, req.query) }), 'load the corrections'));
router.post('/corrections', (req, res) => send(res, () => svc.requestCorrection(req.user, b(req)), 'send the correction', 201));
router.post('/corrections/:id/decision', (req, res) => send(res, () => svc.decideCorrection(req.user, req.params.id, b(req)), 'record the decision'));
router.post('/corrections/:id/reply', (req, res) => send(res, () => svc.replyCorrection(req.user, req.params.id, b(req)), 'send the reply'));

router.get('/leave', (req, res) => send(res, () => svc.leave(req.user, req.query), 'load the leave requests'));
router.post('/leave', (req, res) => send(res, () => svc.applyLeave(req.user, b(req), b(req).user_id), 'apply for leave', 201));
router.post('/leave/:id/decision', (req, res) => send(res, () => svc.decideLeave(req.user, req.params.id, b(req)), 'record the decision'));
router.post('/leave/:id/cancel', (req, res) => send(res, () => svc.cancelLeave(req.user, req.params.id), 'withdraw the request'));
router.get('/leave/balances/:userId', (req, res) => send(res, () => { const e = svc.employee(req.user, req.params.userId); return e.leave; }, 'load the balances'));
router.post('/leave/adjustments', (req, res) => send(res, () => svc.adjustBalance(req.user, b(req)), 'adjust the balance', 201));

router.get('/shifts', (req, res) => send(res, () => svc.shifts(req.user), 'load the shifts'));
router.post('/shifts', (req, res) => send(res, () => svc.saveShift(req.user, null, b(req)), 'save the shift', 201));
router.put('/shifts/:id', (req, res) => send(res, () => svc.saveShift(req.user, req.params.id, b(req)), 'save the shift'));
router.post('/shift-assignments', (req, res) => send(res, () => svc.assignShift(req.user, b(req)), 'assign the shift', 201));
router.get('/holidays', (req, res) => send(res, () => svc.holidays(req.user, req.query), 'load the holidays'));
router.post('/holidays', (req, res) => send(res, () => svc.saveHoliday(req.user, null, b(req)), 'save the holiday', 201));
router.put('/holidays/:id', (req, res) => send(res, () => svc.saveHoliday(req.user, req.params.id, b(req)), 'save the holiday'));

// 12 Dec 2026 (HR panel completion): services/hr-ops.js - exceptions desk, GPS, field visits (read only), onboarding,
// exit checklist, login activation / deactivation requests (Super Admin decides), documents, HR notifications.
const ops = require('../services/hr-ops');
router.get('/exceptions', (req, res) => send(res, () => ops.exceptions(req.user, req.query), 'load the exceptions'));
router.post('/exceptions/attendance/:id/review', (req, res) => send(res, () => ops.reviewException(req.user, req.params.id, b(req)), 'record the review'));
router.get('/gps', (req, res) => send(res, () => ops.gps(req.user, req.query), 'load the GPS page'));
router.put('/gps/locations', (req, res) => send(res, () => ops.saveLocations(req.user, b(req)), 'save the locations'));
router.get('/visits', (req, res) => send(res, () => ops.visits(req.user, req.query), 'load the field visits'));
router.get('/onboarding', (req, res) => send(res, () => ops.onboardingList(req.user, req.query), 'load onboarding'));
router.post('/onboarding/:id/start', (req, res) => send(res, () => ops.onboardingStart(req.user, req.params.id), 'start onboarding', 201));
router.put('/onboarding/:id', (req, res) => send(res, () => ops.onboardingUpdate(req.user, req.params.id, b(req)), 'save the checklist'));
router.post('/onboarding/:id/complete', (req, res) => send(res, () => ops.onboardingComplete(req.user, req.params.id), 'complete onboarding'));
router.get('/account-requests', (req, res) => send(res, () => ops.accountRequests(req.user, req.query), 'load the requests'));
router.post('/employees/:id/account-request', (req, res) => send(res, () => ops.requestAccount(req.user, req.params.id, b(req)), 'send the request', 201));
router.post('/account-requests/:id/decision', (req, res) => send(res, () => ops.decideAccount(req.user, req.params.id, b(req)), 'record the decision'));
router.get('/exit-desk', (req, res) => send(res, () => ops.exitList(req.user, req.query), 'load the exits'));
router.put('/exit-desk/:id', (req, res) => send(res, () => ops.exitUpdate(req.user, req.params.id, b(req)), 'save the exit checklist'));
router.get('/documents', (req, res) => send(res, () => ops.documents(req.user, req.query), 'load the documents'));
router.get('/audit', (req, res) => send(res, () => ops.auditTrail(req.user, req.query), 'load the HR audit trail'));
router.get('/notifications', (req, res) => send(res, () => ops.notifications(req.user, req.query), 'load the notifications'));
router.post('/notifications/read', (req, res) => send(res, () => ops.markRead(req.user, b(req).ids), 'mark the notifications'));

router.get('/reports', (req, res) => send(res, () => svc.report(req.user, req.query), 'load the report'));
router.get('/reports/export', needExport('hr_attendance'), (req, res) => {
  try {
    const out = svc.reportExport(req.user, req.query);
    if (out.type === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${out.filename}"`);
      return res.send(out.body);
    }
    res.type('html').send(out.body);
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message, ...(e.extra || {}) });
    console.error('[hr export]', e.message);
    res.status(500).json({ error: 'Could not export the report' });
  }
});

router.post('/employees/:id/documents', (req, res) => {
  upload.single('file')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'The file is larger than 10 MB' : 'Could not read the file' });
    if (req.file) req.file.relPath = `${parseInt(req.params.id, 10) || 0}/${req.file.filename}`;
    try { send(res, () => svc.addDocument(req.user, req.params.id, b(req), req.file), 'upload the document', 201); }
    finally { if (req.file && res.statusCode >= 400) fs.unlink(req.file.path, () => {}); }
  });
});
router.get('/documents/:docId', (req, res) => {
  try {
    const d = svc.documentFile(req.user, req.params.docId);
    const p = uploadPaths.readPath('hr', ...String(d.path).split('/').map(safeName));
    if (!uploadPaths.isInsideUploads(p) || !fs.existsSync(p)) return res.status(404).json({ error: 'File not found' });
    res.type(d.mime || 'application/octet-stream');
    res.setHeader('Content-Disposition', `inline; filename="${safeName(d.original_name)}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.sendFile(path.resolve(p));
  } catch (e) { res.status(e.status || 500).json({ error: e.status ? e.message : 'Could not open the file' }); }
});

module.exports = router;
