'use strict';
/**
 * Design requests API (12 Dec 2026). Rules: services/design-requests.js.
 *   GET  /api/design-requests?box=all|open|approvals
 *   GET  /api/design-requests/settings                 PUT (Super Admin) { approval_required, approver }
 *   GET  /api/design-requests/:id
 *   POST /api/design-requests                          Sales Engineer { lead_id, requirement_note, priority?, needed_by? }
 *   POST /api/design-requests/:id/start                Designer
 *   POST /api/design-requests/:id/versions             Designer, multipart: drawing + note + customer_facing
 *   POST /api/design-requests/:id/versions/:vid/review Approver { decision: approve|reject, note }
 *   POST /api/design-requests/:id/send                 Designer: approved drawing -> Sales Engineer
 *   POST /api/design-requests/:id/share                Sales Engineer { via, note }   (recorded only, nothing is sent)
 *   POST /api/design-requests/:id/customer-response    Sales Engineer { decision: approved|changes|pending, note }
 *   POST /api/design-requests/:id/cancel               Sales Engineer / Super Admin { reason }
 *   GET  /api/design-requests/:id/versions/:vid/file
 */
const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const { requireAuth } = require('../middleware/auth');
const svc = require('../services/design-requests');
const uploadPaths = require('../config/uploads');

const router = express.Router();
router.use(requireAuth);

const TYPES = { 'application/pdf': '.pdf', 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp' };
const CAD_EXT = new Set(['.dwg', '.dxf']);
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const dir = uploadPaths.uploadPath('design-requests', String(req.params.id).replace(/[^A-Za-z0-9_-]/g, '_'));
      fs.mkdirSync(dir, { recursive: true }); cb(null, dir);
    },
    filename: (req, file, cb) => {
      const ext = TYPES[file.mimetype] || path.extname(String(file.originalname || '')).toLowerCase();
      cb(null, `drawing-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
    },
  }),
  limits: { fileSize: 15 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => (TYPES[file.mimetype] || CAD_EXT.has(path.extname(String(file.originalname || '')).toLowerCase())
    ? cb(null, true) : cb(new Error('The drawing must be a PDF, PNG, JPEG, WebP, DWG or DXF file'))),
});
const acceptDrawing = (req, res, next) => upload.single('drawing')(req, res, (err) => (err ? res.status(400).json({ error: err.message }) : next()));

function send(res, out) {
  if (!out) return res.status(500).json({ error: 'Something went wrong' });
  if (out.error) return res.status(out.status || 400).json({ error: out.error, id: out.id });
  const { status, ...body } = out;
  return res.status(status || 200).json(body);
}
const guard = (fn) => (req, res) => { try { send(res, fn(req)); } catch (e) { console.error('[design-requests]', e); res.status(500).json({ error: 'Could not complete the design request action', detail: process.env.NODE_ENV === 'production' ? undefined : String(e.message) }); } };

router.get('/settings', (req, res) => res.json({ rules: svc.rules(), designers: svc.designers().map((d) => ({ id: d.id, name: d.name, designation: d.designation })), can_edit: req.user.role === 'admin' || req.user.tier === 'super_admin' }));
router.put('/settings', guard((req) => svc.saveRules(req.body, req.user)));
router.get('/', guard((req) => svc.list(req.user, ['open', 'approvals'].includes(req.query.box) ? req.query.box : 'all')));
router.get('/:id', guard((req) => svc.get(req.params.id, req.user)));
router.post('/', guard((req) => svc.create(req.body, req.user)));
router.post('/:id/start', guard((req) => svc.start(req.params.id, req.user)));
router.post('/:id/versions', (req, res, next) => {
  // Refuse before writing anything to disk when the caller is not a designer.
  if (!svc.isDesigner(req.user) && !(req.user.role === 'admin' || req.user.tier === 'super_admin')) return res.status(403).json({ error: 'Only a designer can upload a drawing' });
  next();
}, acceptDrawing, guard((req) => {
  const file = req.file ? { ...req.file, stored: uploadPaths.toStoredUploadsPath ? uploadPaths.toStoredUploadsPath(req.file.path) : req.file.path } : null;
  const out = svc.addVersion(req.params.id, file, req.body, req.user);
  if (out.error && req.file) { try { fs.unlinkSync(req.file.path); } catch (_) { /* ignore */ } }
  return out;
}));
router.post('/:id/versions/:vid/review', guard((req) => svc.review(req.params.id, Number(req.params.vid), req.body, req.user)));
router.post('/:id/send', guard((req) => svc.sendToSe(req.params.id, req.user)));
router.post('/:id/share', guard((req) => svc.share(req.params.id, req.body, req.user)));
router.post('/:id/customer-response', guard((req) => svc.customerResponse(req.params.id, req.body, req.user)));
router.post('/:id/cancel', guard((req) => svc.cancel(req.params.id, req.body, req.user)));
router.get('/:id/versions/:vid/file', (req, res) => {
  const out = svc.fileFor(req.params.id, Number(req.params.vid), req.user);
  if (out.error) return res.status(out.status).json({ error: out.error });
  const v = out.version;
  const abs = uploadPaths.resolveStoredUploadsPath ? uploadPaths.resolveStoredUploadsPath(v.file_path) : v.file_path;
  if (!abs || !fs.existsSync(abs)) return res.status(404).json({ error: 'The file is missing on the server' });
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.download(abs, v.original_name || path.basename(abs));
});

module.exports = router;
