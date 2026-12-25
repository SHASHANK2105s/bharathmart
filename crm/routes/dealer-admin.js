'use strict';

// Dealer portal administration API (services/dealer-admin.js, spec 2.18 s17). Internal staff only - the dealer
// firewall refuses every dealer login before this router is reached; each handler re-checks the right in the service.
const express = require('express');
const fs = require('fs');
const multer = require('multer');
const uploadPaths = require('../config/uploads');
const svc = require('../services/dealer-admin');
const { DEALER_TIERS } = require('../middleware/dealer-firewall');

const router = express.Router();
router.use((req, res, next) => (req.user && DEALER_TIERS.includes(req.user.tier) ? res.status(403).json({ error: 'Not available', code: 'DEALER_SCOPE' }) : next()));
const send = (res, fn, what, code = 200) => {
  try { res.status(code).json(fn()); } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message, ...(e.extra || {}) });
    console.error('[dealer-admin]', e.message);
    res.status(500).json({ error: `Could not ${what}` });
  }
};
const b = (req) => req.body || {};
const safeName = (n) => String(n || 'file').replace(/[^a-zA-Z0-9.\-_]/g, '_').slice(-80);
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => { const dir = uploadPaths.uploadPath('dealer-announcements'); fs.mkdirSync(dir, { recursive: true }); cb(null, dir); },
    filename: (req, file, cb) => cb(null, `${Date.now()}-${Math.random().toString(16).slice(2, 8)}-${safeName(file.originalname)}`),
  }),
  limits: { fileSize: 25 * 1024 * 1024, files: 1 },
  // 23 Dec 2026 (dealer QA DEF-01): extension + declared type + file signature.
  fileFilter: require('../services/attachment-security').uploadFilter(['pdf', 'jpg', 'jpeg', 'png', 'webp', 'mp4', 'webm']),
});

router.get('/overview', (req, res) => send(res, () => svc.overview(req.user), 'load the dealer overview'));
router.get('/dealers/:id', (req, res) => send(res, () => svc.dealerDetail(req.user, req.params.id), 'load the dealer'));
router.patch('/dealers/:id', (req, res) => send(res, () => svc.setDealerFields(req.user, req.params.id, b(req)), 'save the dealer'));
router.post('/dealers/:id/logins', (req, res) => send(res, () => svc.createLogin(req.user, req.params.id, b(req)), 'create the login', 201));
router.post('/dealers/:id/logins/:uid/:action', (req, res) => send(res, () => svc.loginAction(req.user, req.params.id, req.params.uid, req.params.action, b(req)), 'change the login'));
router.post('/dealers/:id/shares', (req, res) => send(res, () => svc.shareLead(req.user, req.params.id, b(req)), 'share the enquiry'));
router.put('/settings', (req, res) => send(res, () => svc.saveSettings(req.user, b(req)), 'save the portal settings'));
router.get('/claims', (req, res) => send(res, () => svc.claims(req.user, req.query), 'load the duplicate checks'));
router.post('/claims/:id/decide', (req, res) => send(res, () => svc.decideClaim(req.user, req.params.id, b(req)), 'decide the duplicate check'));
router.get('/profile-requests', (req, res) => send(res, () => svc.profileRequests(req.user, req.query), 'load the profile requests'));
router.post('/profile-requests/:id/decide', (req, res) => send(res, () => svc.decideProfile(req.user, req.params.id, b(req)), 'decide the profile request'));
// 23 Dec 2026 (dealer brief F): the dealer side of one enquiry, and the dealers waiting for this person (My Day).
router.get('/lead/:id', (req, res) => send(res, () => svc.leadDealerView(req.user, req.params.id), 'load the dealer requests'));
router.get('/my-waiting', (req, res) => send(res, () => svc.myDealerWaiting(req.user), 'load the dealer requests'));
// 23 Dec 2026 (owner decision H): staff open a file the dealer uploaded (general files have no enquiry to open them from).
router.get('/uploads/:id/download', (req, res) => {
  try {
    const row = svc.uploadFile(req.user, req.params.id);
    const safe = (n) => String(n || 'file').replace(/[^a-zA-Z0-9.\-_]/g, '_').slice(-80);
    const p = uploadPaths.readPath('dealer-portal', ...String(row.path || '').split('/').map(safe));
    if (!p || !uploadPaths.isInsideUploads(p) || !fs.existsSync(p)) return res.status(404).json({ error: 'The file is missing' });
    res.setHeader('Cache-Control', 'private, no-store'); res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.download(require('path').resolve(p), safe(row.original_name));
  } catch (e) { return res.status(e.status || 500).json({ error: e.status ? e.message : 'Could not open the file', code: e.code }); }
});
router.get('/messages', (req, res) => send(res, () => svc.messages(req.user, req.query), 'load the messages'));
router.post('/messages', (req, res) => send(res, () => svc.reply(req.user, b(req)), 'send the reply', 201));
router.get('/spares', (req, res) => send(res, () => svc.spareRows(req.user, req.query), 'load the spare parts requests'));
router.post('/spares/:id/status', (req, res) => send(res, () => svc.setSpare(req.user, req.params.id, b(req)), 'update the spare parts request'));
router.get('/announcements', (req, res) => send(res, () => svc.announcements(req.user), 'load the announcements'));
const annSave = (req, res) => upload.single('file')(req, res, (err) => {
  if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'The file is larger than 25 MB' : err.code === 'FILE_TYPE_NOT_ALLOWED' ? err.message : 'Could not read the file', ...(err.code === 'FILE_TYPE_NOT_ALLOWED' ? { code: 'BAD_FILE' } : {}) });
  if (req.file && !require('../services/attachment-security').keepIfGenuine(req.file)) return res.status(400).json({ error: 'The file content does not match its type', code: 'BAD_FILE' });
  try { res.status(req.params.id ? 200 : 201).json(svc.saveAnnouncement(req.user, req.params.id || null, b(req), req.file || null)); }
  catch (e) { if (req.file) fs.unlink(req.file.path, () => {}); res.status(e.status || 500).json({ error: e.status ? e.message : 'Could not save the announcement', ...(e.extra || {}) }); }
});
router.post('/announcements', annSave);
router.put('/announcements/:id', annSave);

module.exports = router;
