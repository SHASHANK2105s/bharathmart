'use strict';
// Product Resource Library API (19 Dec 2026) — one API for every panel; permissions come from the Super Admin's
// resource settings (services/resource-library.js), not from the panel.
//   use       preview / download / share approved resources        (Sales Engineer by default; Super Admin always)
//   approve   approve, hold, correct, withdraw customer content      (Super Admin by default; never IT)
//   maintain  upload / replace / regenerate / refresh / monitor      (Super Admin + IT Administrator)
const express = require('express');
const multer = require('multer');
const db = require('../db');
const { requireAuth, requirePasswordChanged } = require('../middleware/auth');
const rl = require('../services/resource-library');
const pdf = require('../services/resource-pdf');
const sharing = require('../services/resource-share');
const shareStatus = require('../services/share-status');

const router = express.Router();
router.use(requireAuth);
router.use(requirePasswordChanged);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 1 } });

const send = (res, e) => {
  if (!e.status) console.error('[resources]', e);
  res.status(e.status || 500).json({ error: e.status ? e.message : 'Something went wrong. IT has the details in the server log.', code: e.code, ...(e.extra || {}) });
};
const gate = (check, msg) => (req, res, next) => (rl.can[check](req.user) ? next() : res.status(403).json({ error: msg }));
const anyRole = (req, res, next) => (rl.can.use(req.user) || rl.can.maintain(req.user) || rl.can.approve(req.user) ? next() : res.status(403).json({ error: 'Your role has no access to product resources.' }));
const wrap = (fn) => async (req, res) => { try { const out = await fn(req, res); if (out !== undefined && !res.headersSent) res.json(out); } catch (e) { send(res, e); } };
const pdfOut = (res, buffer, name, inline = true) => {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${String(name).replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 90)}.pdf"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(buffer);
};

// ---- who am I here ----
router.get('/me', anyRole, wrap((req) => {
  const s = rl.getSettings();
  return { can_use: rl.can.use(req.user), can_approve: rl.can.approve(req.user), can_maintain: rl.can.maintain(req.user), can_settings: rl.can.settings(req.user), can_see_price: rl.can.seePrice(req.user),
    repeat_warn_days: s.repeat_warn_days, follow_up_days: s.follow_up_days,
    email_configured: require('../services/notify').emailConfigured(), whatsapp_configured: Boolean(process.env.WA_ACCESS_TOKEN && process.env.WA_PHONE_NUMBER_ID), public_links: Boolean(process.env.APP_BASE_URL) };
}));

// ---- settings (Super Admin) ----
router.get('/settings', gate('maintain', 'Only the Super Admin or IT can see resource settings.'), wrap(() => rl.getSettings()));
router.put('/settings', wrap((req) => rl.saveSettings(req.user, req.body || {})));

// ---- machines and families ----
router.get('/families', anyRole, wrap((req) => ({ families: rl.families(req.user) })));
router.get('/machines', anyRole, wrap((req) => ({ machines: rl.listMachines(req.user, { family: req.query.family || null, status: req.query.status || null, q: req.query.q || null }) })));
router.get('/machines/:id', anyRole, wrap((req, res) => {
  const d = rl.machineDetail(req.user, Number(req.params.id));
  if (!d || (!d.customer_ready && !(rl.can.maintain(req.user) || rl.can.approve(req.user)))) { res.status(404).json({ error: 'Machine not found or not approved yet' }); return undefined; }
  return d;
}));
router.get('/machines/:id/brochure', anyRole, wrap(async (req, res) => {
  const id = Number(req.params.id);
  const m = rl.machine(id); if (!m) { res.status(404).json({ error: 'Machine not found' }); return undefined; }
  const admin = rl.can.maintain(req.user) || rl.can.approve(req.user);
  if (req.query.preview === '1' || !(m.status === 'approved' && m.approved_version > 0)) {
    if (!admin) { res.status(409).json({ error: 'This machine is not approved for customers yet.', code: 'NOT_APPROVED' }); return undefined; }
    pdfOut(res, await pdf.machinePreview(req.user, id), `PREVIEW_${m.name}`); return undefined;
  }
  const f = await pdf.machineBrochure(req.user, id);
  return { file: fileOut(f) };
}));
router.get('/approval-preview', gate('approve', 'Only the content approver can review approvals.'), wrap((req) => ({
  machines: rl.approvalPreview({ family: req.query.family || null, machineIds: String(req.query.machine_ids || '').split(',').filter(Boolean) }) })));
router.post('/machines/:id/approve', wrap((req) => rl.approveMachine(req.user, Number(req.params.id), (req.body || {}).note)));
router.post('/families/approve', wrap((req) => rl.approveFamily(req.user, String((req.body || {}).family || ''), (req.body || {}).note)));
router.post('/machines/:id/fields/:key/approve', wrap((req) => rl.approveField(req.user, Number(req.params.id), req.params.key, (req.body || {}).note)));
router.post('/machines/:id/fields/:key/hold', wrap((req) => rl.holdField(req.user, Number(req.params.id), req.params.key, (req.body || {}).reason)));
router.put('/machines/:id/fields/:key', wrap((req) => rl.editField(req.user, Number(req.params.id), req.params.key, (req.body || {}).value, (req.body || {}).note)));
router.post('/machines/:id/withdraw', wrap((req) => rl.withdrawMachine(req.user, Number(req.params.id), (req.body || {}).reason)));
router.post('/machines/:id/restore', wrap((req) => rl.restoreMachine(req.user, Number(req.params.id))));

// ---- refresh product data (IT / Super Admin) ----
router.post('/import', gate('maintain', 'Only the Super Admin or IT can refresh product data.'), wrap((req) => rl.importSnapshot(req.user)));
router.post('/import/upload', gate('maintain', 'Only the Super Admin or IT can refresh product data.'), upload.single('file'), wrap((req) => {
  if (!req.file) throw Object.assign(new Error('Choose the snapshot file (.json).'), { status: 400 });
  let snap; try { snap = JSON.parse(req.file.buffer.toString('utf8')); } catch (_) { throw Object.assign(new Error('That file is not a product snapshot (JSON).'), { status: 400 }); }
  if (!snap || snap.kind !== 'technopac_product_snapshot' || !Array.isArray(snap.machines)) throw Object.assign(new Error('That file is not a product snapshot.'), { status: 400 });
  return rl.importSnapshot(req.user, snap);
}));

// ---- files ----
function fileOut(f) {
  return { id: f.id, kind: f.kind, title: f.title, version_label: f.version_label, status: f.status, is_demo: Boolean(f.is_demo), customer_ready: Boolean(f.customer_ready), machine_id: f.machine_id,
    file_size: f.file_size, created_at: f.created_at, approved_at: f.approved_at, note: f.note, template_version: f.template_version,
    preview_url: `/api/resources/files/${encodeURIComponent(f.id)}/view`, download_url: `/api/resources/files/${encodeURIComponent(f.id)}/download` };
}
router.get('/files', gate('maintain', 'Only the Super Admin or IT can manage files.'), wrap((req) => {
  const where = []; const args = [];
  if (req.query.kind) { where.push('kind = ?'); args.push(req.query.kind); }
  if (req.query.status) { where.push('status = ?'); args.push(req.query.status); }
  const rows = db.prepare(`SELECT f.*, (SELECT name FROM users u WHERE u.id = f.created_by) AS created_by_name, (SELECT name FROM users u WHERE u.id = f.approved_by) AS approved_by_name
    FROM rl_files f ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY f.created_at DESC LIMIT 300`).all(...args);
  return { files: rows.map((f) => ({ ...fileOut(f), created_by_name: f.created_by_name, approved_by_name: f.approved_by_name, replaces_id: f.replaces_id })) };
}));
router.get('/company-brochure', anyRole, wrap(async (req) => {
  const f = await pdf.companyBrochure(req.user);
  const pending = rl.can.maintain(req.user) || rl.can.approve(req.user) ? db.prepare("SELECT * FROM rl_files WHERE kind = 'company_brochure' AND status = 'pending_approval' ORDER BY created_at DESC").all().map(fileOut) : [];
  const history = rl.can.maintain(req.user) || rl.can.approve(req.user) ? db.prepare("SELECT f.*, (SELECT name FROM users u WHERE u.id = f.created_by) AS by_name FROM rl_files f WHERE kind = 'company_brochure' ORDER BY created_at DESC LIMIT 50").all().map((x) => ({ ...fileOut(x), by_name: x.by_name })) : [];
  return { current: fileOut(f), pending, history };
}));
router.post('/company-brochure', gate('maintain', 'Only the Super Admin or the IT Administrator can upload the company brochure.'), upload.single('file'), wrap((req) => {
  if (!req.file) throw Object.assign(new Error('Choose a PDF file.'), { status: 400 });
  const f = pdf.uploadCompanyBrochure(req.user, { buffer: req.file.buffer, originalName: req.file.originalname, note: (req.body || {}).note, approveNow: String((req.body || {}).approve_now) === '1' });
  return { file: fileOut(f) };
}));
// 21 Dec 2026 (owner decision D6): Marketing uploads brochures, catalogues, photos and video links; the technical team checks
// the specifications; the authorised Sales Head (approver tiers) publishes. Sales Engineers share only the approved current version.
router.post('/assets', upload.single('file'), wrap((req) => {
  const b = req.body || {};
  const f = pdf.uploadAsset(req.user, { kind: b.kind, machineId: b.machine_id, buffer: req.file ? req.file.buffer : null, originalName: req.file ? req.file.originalname : '', linkUrl: b.link_url, title: b.title, note: b.note, expiresOn: b.expires_on });
  return { file: fileOut(f) };
}));
router.get('/assets/queue', wrap((req) => {
  pdf.ensureAssetCols();
  const u = req.user; const mine = Number(u.id);
  const rows = db.prepare(`SELECT f.*, (SELECT name FROM users x WHERE x.id = f.created_by) AS by_name, (SELECT name FROM rl_machines m WHERE m.id = f.machine_id) AS machine_name FROM rl_files f
    WHERE f.status IN ('pending_verification', 'pending_approval', 'returned') OR (f.created_by = ? AND f.verified_at IS NOT NULL) ORDER BY f.updated_at DESC LIMIT 200`).all(mine)
    .filter((f) => (f.status === 'pending_verification' && rl.can.verify(u)) || (f.status === 'pending_approval' && rl.can.approve(u)) || Number(f.created_by) === mine || rl.can.maintain(u));
  return { kinds: pdf.ASSET_KINDS, can: { upload: rl.can.upload(u), verify: rl.can.verify(u), approve: rl.can.approve(u) },
    files: rows.map((f) => ({ ...fileOut(f), by_name: f.by_name, machine_name: f.machine_name, verify_note: f.verify_note, verified_at: f.verified_at, expires_at: f.expires_at, link_url: f.link_url, expired: pdf.isExpired(f) })) };
}));
router.post('/files/:id/verify', wrap((req) => ({ file: fileOut(pdf.verifyFile(req.user, req.params.id, req.body || {})) })));
router.post('/files/:id/approve', wrap((req) => ({ file: fileOut(pdf.approveFile(req.user, req.params.id, (req.body || {}).note)) })));
router.post('/files/:id/withdraw', wrap((req) => ({ file: fileOut(pdf.withdrawFile(req.user, req.params.id, (req.body || {}).reason)) })));
router.post('/files/:id/regenerate', wrap(async (req) => ({ file: fileOut(await pdf.regenerate(req.user, req.params.id)) })));
router.post('/catalogue', anyRole, wrap(async (req) => ({ file: fileOut(await pdf.catalogue(req.user, { family: (req.body || {}).family || null, machineIds: Array.isArray((req.body || {}).machine_ids) ? req.body.machine_ids : null })) })));

function mayOpenFile(user, f) {
  if (rl.can.maintain(user) || rl.can.approve(user)) return true;   // admins see every version, demo included
  if ((rl.can.verify(user) || rl.can.upload(user)) && ['pending_verification', 'pending_approval', 'returned', 'current'].includes(f.status)) return true; // D6: checkers / uploaders
  if (!rl.can.use(user)) return false;
  if (f.is_demo) return true;                                        // the demo can be previewed (never shared)
  return Boolean(f.customer_ready) && ['current', 'outdated', 'replaced'].includes(f.status);
}
async function serveFile(req, res, inline) {
  const f = pdf.fileRow(req.params.id);
  if (!mayOpenFile(req.user, f)) { res.status(403).json({ error: 'This file is not available to your role.' }); return; }
  if (f.kind === 'video' && f.link_url) { rl.audit(req.user, 'resource_file_viewed', 'resource_file', f.id, {}); res.redirect(302, f.link_url); return; }
  const buf = pdf.fileBuffer(f);
  if (!inline && req.query.lead && rl.can.use(req.user)) { // a download for a customer is recorded on the enquiry
    try { await sharing.share(req.user, String(req.query.lead), { file_id: f.id, channel: 'download' }); } catch (_) { /* the file is still given */ }
  }
  rl.audit(req.user, inline ? 'resource_file_viewed' : 'resource_file_downloaded', 'resource_file', f.id, { lead_id: req.query.lead || null });
  if (f.kind === 'photo') { res.setHeader('Content-Type', f.mime_type || 'image/jpeg'); res.setHeader('Cache-Control', 'private, no-store'); res.send(buf); return; }
  pdfOut(res, buf, `TECHNOPAC_${f.title}${f.is_demo ? '_DEMO' : ''}`, inline);
}
router.get('/files/:id/view', anyRole, wrap((req, res) => serveFile(req, res, true)));
router.get('/files/:id/download', anyRole, wrap((req, res) => serveFile(req, res, false)));

// ---- a customer's enquiry: suggestions, history, sharing ----
router.get('/leads/:leadId', gate('use', 'Your role cannot share product resources.'), wrap(async (req) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.leadId);
  if (!lead) throw Object.assign(new Error('Enquiry not found'), { status: 404 });
  const shares = sharing.sharesForLead(req.user, lead.id);
  const sug = rl.suggestForLead(lead);
  const company = await pdf.companyBrochure(req.user);
  const lastByMachine = {};
  shares.filter((s) => s.machine_id && shareStatus.isSuccess(s.status)).forEach((s) => { if (!lastByMachine[s.machine_id]) lastByMachine[s.machine_id] = { at: s.created_at, status_label: s.status_label }; });
  return { requirement_text: sug.text, suggestions: sug.suggestions.map((x) => ({ ...x, last_shared: lastByMachine[x.machine_id] || null })), company_brochure: fileOut(company), shares,
    families: rl.families(req.user) };
}));
router.post('/leads/:leadId/share', wrap((req) => sharing.share(req.user, req.params.leadId, req.body || {})));
router.post('/shares/:id/confirm', wrap((req) => sharing.confirm(req.user, Number(req.params.id), Boolean((req.body || {}).sent), (req.body || {}).follow_up_at)));

// ---- monitoring and audit (IT / Super Admin) ----
router.get('/monitor', gate('maintain', 'Only the Super Admin or IT can see monitoring.'), wrap(() => {
  const streaks = (() => { try { return db.prepare("SELECT * FROM system_failure_streaks WHERE source LIKE 'resource_%'").all(); } catch (_) { return []; } })();
  const count = (sql, ...a) => db.prepare(sql).get(...a).n;
  return {
    imports: db.prepare('SELECT i.*, (SELECT name FROM users u WHERE u.id = i.run_by) AS run_by_name FROM rl_imports i ORDER BY id DESC LIMIT 10').all(),
    failures: streaks,
    photo_failures: db.prepare("SELECT entity_id AS url, details, created_at FROM audit_logs WHERE action = 'resource_photo_failed' ORDER BY id DESC LIMIT 20").all(),
    counts: {
      machines: count('SELECT COUNT(*) n FROM rl_machines'), approved: count("SELECT COUNT(*) n FROM rl_machines WHERE status = 'approved' AND approved_version > 0"),
      to_review: count("SELECT COUNT(*) n FROM rl_machines WHERE status = 'needs_review'"), with_changes: count('SELECT COUNT(*) n FROM rl_machines WHERE pending_changes > 0'),
      not_in_source: count('SELECT COUNT(*) n FROM rl_machines WHERE in_source = 0'), without_photo: count("SELECT COUNT(*) n FROM rl_machines m WHERE NOT EXISTS (SELECT 1 FROM rl_fields f WHERE f.machine_id = m.id AND f.kind = 'image' AND f.status != 'gone')"),
      held_fields: count("SELECT COUNT(*) n FROM rl_fields WHERE status = 'held'"), ai_drafts: count("SELECT COUNT(*) n FROM rl_fields WHERE status = 'ai_draft'"),
      files_current: count("SELECT COUNT(*) n FROM rl_files WHERE status = 'current'"), files_outdated: count("SELECT COUNT(*) n FROM rl_files WHERE status = 'outdated'"),
      shares_failed_7d: count("SELECT COUNT(*) n FROM rl_shares WHERE status IN ('failed', 'not_sent', 'blocked') AND created_at > ?", Date.now() - 7 * 86400000),
      shares_7d: count("SELECT COUNT(*) n FROM rl_shares WHERE channel != 'download' AND created_at > ?", Date.now() - 7 * 86400000),
    },
    failed_shares: db.prepare("SELECT s.id, s.lead_id, s.channel, s.status, s.error, s.created_at, u.name AS by_name FROM rl_shares s LEFT JOIN users u ON u.id = s.shared_by WHERE s.status IN ('failed', 'not_sent', 'blocked') ORDER BY s.created_at DESC LIMIT 20").all()
      .map((s) => ({ ...s, status_label: shareStatus.label(s.status) })),
  };
}));
router.get('/audit', gate('maintain', 'Only the Super Admin or IT can see the audit history.'), wrap((req) => ({
  entries: db.prepare(`SELECT a.id, a.action, a.entity_type, a.entity_id, a.details, a.created_at, u.name AS by_name FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
    WHERE a.entity_type LIKE 'resource%' ${req.query.entity_id ? 'AND a.entity_id = ?' : ''} ORDER BY a.id DESC LIMIT 200`).all(...(req.query.entity_id ? [String(req.query.entity_id)] : []))
    .map((a) => ({ ...a, details: (() => { try { return JSON.parse(a.details); } catch (_) { return a.details; } })() })) })));

// ---- public link a customer opens (no login) ----
const publicRouter = express.Router();
publicRouter.get('/:token', (req, res) => {
  const hit = sharing.fileForToken(req.params.token);
  if (!hit) return res.status(404).send('This link is not valid.');
  if (hit.gone) return res.status(410).send('This document is no longer available. Please ask your TECHNOPAC contact for the current version.');
  try {
    // 21 Dec 2026 (D6): the customer opened the link -> "Delivered (customer opened the link)" (first open), counted every time.
    // Preview robots (WhatsApp, mail scanners fetch a link while it is being typed or delivered) are not the customer.
    pdf.ensureAssetCols(); const now = Date.now();
    const robot = req.method !== 'GET' || /bot|crawl|spider|preview|whatsapp|facebookexternalhit|telegram|slack|skype|outlook|safelinks|proofpoint|mimecast|barracuda/i.test(String(req.headers['user-agent'] || ''));
    if (!robot) db.prepare(`UPDATE rl_shares SET opened_at = COALESCE(opened_at, ?), open_count = COALESCE(open_count, 0) + 1, updated_at = ?,
      status = CASE WHEN status IN ('sharing_initiated', 'sent_confirmed', 'sent') THEN 'opened_by_customer' ELSE status END WHERE id = ?`).run(now, now, hit.share.id);
    if (hit.file.kind === 'video' && hit.file.link_url) { try { require('../routes/audit-log').audit(null, 'resource_link_opened', 'resource_share', String(hit.share.id), { file_id: hit.file.id }); } catch (_) { /* optional */ } return res.redirect(302, hit.file.link_url); }
    const buf = pdf.fileBuffer(hit.file);
    if (hit.file.kind === 'photo') { res.setHeader('Content-Type', hit.file.mime_type || 'image/jpeg'); res.setHeader('Cache-Control', 'private, no-store'); return res.send(buf); }
    try { require('../routes/audit-log').audit(null, 'resource_link_opened', 'resource_share', String(hit.share.id), { file_id: hit.file.id }); } catch (_) { /* optional */ }
    return pdfOut(res, buf, `TECHNOPAC_${hit.file.title}`);
  } catch (_) { return res.status(410).send('This document is not available just now. Please ask your TECHNOPAC contact.'); }
});

module.exports = router;
module.exports.publicRouter = publicRouter;
