'use strict';
/**
 * Service Engineer dashboard and job sheet (1 Dec 2026, owner: "a dashboard showing all pending services, completed ones
 * and all the details the engineer needs", checked against the Service Engineer role sheet):
 *   - one list of the engineer's jobs (tickets, AMC / maintenance visits, installations) with the machine (model, serial,
 *     installation date, warranty, AMC status), the problem, the visit timings and the next step - no prices or margins;
 *   - parts used on a ticket; site photos, videos and the signed service report (several files per ticket);
 *   - recommend a follow-up visit (the Service Manager of the state is told);
 *   - GPS at check-out (check-in GPS already exists on /service-complaints/:id/visit/start);
 *   - approved manuals / troubleshooting guides / checklists, published by the Service Manager or Super Admin.
 * Ticket closure is unchanged: customer confirmation or a Service Manager's review (routes/service-complaints.js).
 *
 *   GET  /api/service-jobs/dashboard                      the engineer's jobs + counts (managers: ?user_id=)
 *   POST /api/service-jobs/tickets/:id/parts-used          { parts: [{ part_id?, name, qty }] }
 *   GET  /api/service-jobs/tickets/:id/files               photos / videos / reports on a ticket
 *   POST /api/service-jobs/tickets/:id/files               multipart files[] + kind (photo|video|report|other)
 *   GET  /api/service-jobs/files/:fid                      download (whoever may see the ticket)
 *   POST /api/service-jobs/tickets/:id/follow-up           { date, reason }
 *   POST /api/service-jobs/tickets/:id/check-out           { lat, lng }
 *   GET  /api/service-jobs/documents?model=                approved documents
 *   POST /api/service-jobs/documents                       Service Manager / Super Admin: multipart file + title, kind, machine_model
 *   GET  /api/service-jobs/documents/:id/file
 *   POST /api/service-jobs/documents/:id/archive           Service Manager / Super Admin
 */
const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { audit } = require('./audit-log');
const uploadPaths = require('../config/uploads');

const router = express.Router();
router.use(requireAuth);

const sc = () => require('./service-complaints');
const DOC_EDITORS = ['service_manager', 'super_admin'];
const DOC_READERS = ['service_engineer', 'service_manager', 'support', 'amc_coordinator', 'super_admin', 'state_head', 'branch_head', 'sales_head', 'sales_director', 'management_viewer'];
const isDocEditor = (u) => !!u && (u.role === 'admin' || DOC_EDITORS.includes(u.tier));
const isDocReader = (u) => !!u && (u.role === 'admin' || DOC_READERS.includes(u.tier));
const FILE_KINDS = { photo: 'Site photo', video: 'Video', report: 'Service report', other: 'Other', customer: 'Customer attachment' };
const DOC_KINDS = { manual: 'Manual', troubleshooting: 'Troubleshooting guide', checklist: 'Service checklist', other: 'Other document' };
const OK_MIME = /^(image\/(jpeg|png|webp|heic|heif)|video\/(mp4|quicktime|webm|3gpp)|application\/pdf)$/;
const OK_DOC_MIME = /^(image\/(jpeg|png|webp)|video\/(mp4|webm)|application\/pdf|application\/vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|spreadsheetml\.sheet)|application\/msword)$/;

let ready = false;
function ensure() {
  if (ready) return;
  const cols = (t) => db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
  const add = (t, c, ddl) => { if (!cols(t).includes(c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${ddl}`); };
  add('service_complaints', 'parts_used', 'parts_used TEXT');
  add('service_complaints', 'follow_up_date', 'follow_up_date TEXT');
  add('service_complaints', 'follow_up_reason', 'follow_up_reason TEXT');
  add('service_complaints', 'follow_up_requested_at', 'follow_up_requested_at INTEGER');
  add('service_complaints', 'check_out_gps_lat', 'check_out_gps_lat REAL');
  add('service_complaints', 'check_out_gps_lng', 'check_out_gps_lng REAL');
  db.exec(`CREATE TABLE IF NOT EXISTS service_job_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT, complaint_id TEXT NOT NULL, kind TEXT NOT NULL, original_name TEXT, stored_name TEXT NOT NULL,
    mime TEXT, size INTEGER, uploaded_by INTEGER, created_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_service_job_files_complaint ON service_job_files(complaint_id);
  CREATE TABLE IF NOT EXISTS service_documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'manual', machine_model TEXT,
    original_name TEXT, stored_name TEXT NOT NULL, mime TEXT, size INTEGER, status TEXT NOT NULL DEFAULT 'approved',
    uploaded_by INTEGER, created_at INTEGER NOT NULL, archived_at INTEGER, archived_by INTEGER);`);
  ready = true;
}

const has = (t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
const safeName = (n) => String(n || 'file').replace(/[^a-zA-Z0-9.\-_]/g, '_').slice(-80);
const todayIst = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const dayOf = (v) => { if (v == null || v === '') return null; if (typeof v === 'number' || /^\d{12,}$/.test(String(v))) return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Number(v))); return String(v).slice(0, 10); };
const ts = (v) => { if (v == null || v === '') return null; const n = Number(v); if (Number.isFinite(n) && String(v).trim() !== '') return n; const t = Date.parse(v); return Number.isFinite(t) ? t : null; };

function loadTicket(req, res, { mutate } = {}) {
  ensure();
  const row = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(req.params.id);
  if (!row) { res.status(404).json({ error: 'Ticket not found' }); return null; }
  if (!sc().complaintVisible(row, req.user)) { res.status(403).json({ error: 'This ticket is outside your access scope' }); return null; }
  if (mutate && (!sc().complaintMutable(row, req.user) || req.user.tier === 'support')) { res.status(403).json({ error: 'Only the assigned Service Engineer or the service management can change this ticket' }); return null; }
  return row;
}

// ---------------------------------------------------------------- machine facts (no prices)
function machineFacts({ machineId, orderId, leadId, serial }) {
  const now = Date.now();
  let m = machineId ? db.prepare('SELECT * FROM machines WHERE id = ?').get(machineId) : null;
  if (!m && serial) m = db.prepare('SELECT * FROM machines WHERE serial_number = ?').get(serial);
  if (!m && orderId) m = db.prepare('SELECT * FROM machines WHERE order_id = ? ORDER BY id LIMIT 1').get(orderId);
  const oid = (m && m.order_id) || orderId || null;
  let order = oid ? db.prepare('SELECT id, item, installation_completed_at, installation_scheduled_date, installation_status FROM orders WHERE id = ?').get(oid) : null;
  if (!order && leadId) order = db.prepare("SELECT id, item, installation_completed_at, installation_scheduled_date, installation_status FROM orders WHERE lead_id = ? ORDER BY COALESCE(installation_completed_at, 0) DESC, id DESC LIMIT 1").get(leadId);
  const w = m && has('warranties') ? db.prepare('SELECT status, end_date FROM warranties WHERE machine_id = ? ORDER BY end_date DESC LIMIT 1').get(m.id) : null;
  const warranty = w && w.end_date ? { status: now <= Number(w.end_date) ? 'Active' : 'Expired', until: dayOf(w.end_date) } : { status: (w && w.status) || 'Not available', until: null };
  let amc = null;
  if (has('amc')) {
    const q = [];
    const p = [];
    if (order && order.id) { q.push('order_id = ?'); p.push(order.id); }
    if (leadId) { q.push('lead_id = ?'); p.push(leadId); }
    if (q.length) amc = db.prepare(`SELECT id, status, expiry_date, start_date, visits_per_year FROM amc WHERE ${q.join(' OR ')} ORDER BY expiry_date DESC LIMIT 1`).get(...p);
  }
  // 20 Dec 2026 (audit F1): for a known machine only its own contract counts, not any contract of the customer.
  if (m) { const own = require('../services/service-policy').machineCoverage({ machine_id: m.id, lead_id: leadId }).amc; amc = own ? db.prepare('SELECT id, status, expiry_date, start_date, visits_per_year FROM amc WHERE id = ?').get(own.id) : null; }
  const amcStatus = !amc ? { status: 'No AMC', until: null } : (amc.status === 'cancelled' ? { status: 'Cancelled', until: dayOf(amc.expiry_date), id: amc.id } : (ts(amc.expiry_date) && ts(amc.expiry_date) >= now && (!ts(amc.start_date) || ts(amc.start_date) <= now) ? { status: 'Active', until: dayOf(amc.expiry_date), id: amc.id, visits_per_year: amc.visits_per_year } : { status: 'Expired', until: dayOf(amc.expiry_date), id: amc.id }));
  return {
    model: (m && m.model_name) || (order && order.item) || null,
    serial: (m && m.serial_number) || serial || null,
    installed_on: order && order.installation_completed_at ? dayOf(order.installation_completed_at) : null,
    order_id: (order && order.id) || null,
    warranty, amc: amcStatus,
  };
}

function partsOf(row) { try { const p = JSON.parse(row.parts_used || '[]'); return Array.isArray(p) ? p : []; } catch (_) { return []; } }

// ---------------------------------------------------------------- dashboard
const TICKET_STEP = {
  new: ['schedule', 'Plan the visit'], assigned: ['schedule', 'Plan the visit'], visit_scheduled: ['start', 'Check in at site (GPS)'],
  resolved: ['close', 'Get customer OK & close'],
};
router.get('/dashboard', (req, res) => {
  ensure();
  const u = req.user;
  let uid = u.id;
  if (req.query.user_id && Number(req.query.user_id) !== Number(u.id)) {
    if (!(u.role === 'admin' || ['super_admin', 'service_manager'].includes(u.tier))) return res.status(403).json({ error: 'You can only see your own jobs' });
    uid = Number(req.query.user_id);
  }
  if (!(u.role === 'admin' || ['service_engineer', 'super_admin', 'service_manager'].includes(u.tier))) return res.status(403).json({ error: 'This dashboard is for Service Engineers' });
  const now = Date.now(); const today = todayIst(); const month = today.slice(0, 7); const since = now - 60 * 864e5;
  const jobs = [];
  const waitingParts = (where, p) => (has('spare_part_requests') ? db.prepare(`SELECT COUNT(*) n FROM spare_part_requests WHERE ${where} AND status IN ('pending', 'approved')`).get(...p).n : 0);

  // 1. tickets
  const tickets = db.prepare(`SELECT c.* FROM service_complaints c WHERE c.owner_id = ? AND (c.status NOT IN ('closed') OR COALESCE(c.closed_at, c.updated_at, 0) >= ?) ORDER BY c.created_at`).all(uid, since);
  for (const c of tickets) {
    const mf = machineFacts({ machineId: c.machine_id, leadId: c.lead_id, serial: c.machine_serial_number });
    const visit = db.prepare('SELECT * FROM service_visits WHERE service_complaint_id = ? ORDER BY scheduled_date DESC LIMIT 1').get(c.id);
    const started = ts(c.visit_started_at) || (visit && ts(visit.visit_started_at));
    const out = ts(c.check_out_at) || (visit && ts(visit.check_out_at));
    const parts = partsOf(c);
    let step = TICKET_STEP[c.status] || null;
    if (c.status === 'in_progress') step = c.action_taken || c.service_work_notes ? ['resolve', 'Submit the service report'] : ['work', 'Record the work done'];
    const completed = c.status === 'closed';
    const sched = c.visit_scheduled_date || (visit && visit.scheduled_date) || null;
    jobs.push({
      kind: 'ticket', id: c.id, ref: c.id, customer: c.name, company: c.company || null, phone: c.phone || null, place: [c.city, c.state].filter(Boolean).join(', '),
      address: c.address || null, problem: c.complaint || '', priority: c.priority || 'normal', status: c.status,
      bucket: completed ? 'completed' : c.status === 'resolved' ? 'awaiting_closure' : 'pending',
      scheduled: dayOf(sched), visit_id: visit ? visit.id : null,
      started_at: started || null, check_out_at: out || null, time_on_site_ms: started && out && out > started ? out - started : (started && c.status === 'in_progress' ? now - started : null),
      check_in_gps: c.check_in_gps_lat != null ? [c.check_in_gps_lat, c.check_in_gps_lng] : null, check_out_gps: c.check_out_gps_lat != null ? [c.check_out_gps_lat, c.check_out_gps_lng] : null,
      diagnosis: c.problem_cause || null, work_done: c.action_taken || null, notes: c.service_work_notes || null, resolution: c.resolution_notes || null,
      parts_used: parts, waiting_parts: waitingParts('service_complaint_id = ?', [c.id]),
      files: db.prepare('SELECT COUNT(*) n FROM service_job_files WHERE complaint_id = ?').get(c.id).n + (c.photo_path ? 1 : 0),
      signed: !!c.customer_signature_path, follow_up: c.follow_up_date ? { date: c.follow_up_date, reason: c.follow_up_reason } : null,
      completed_on: completed ? dayOf(c.closed_at || c.updated_at) : (c.status === 'resolved' ? dayOf(c.resolved_at || c.updated_at) : null),
      machine: mf, next: completed ? null : (step ? { key: step[0], label: step[1] } : { key: 'open', label: 'Open' }),
      repeat: (() => { try { return sx().repeatOf(c); } catch (_) { return null; } })(), resolution_mode: c.resolution_mode || null,
    });
  }
  // 2. visits without a ticket (AMC / maintenance / service visits)
  const visits = db.prepare(`SELECT v.*, COALESCE(l.name, 'Customer') AS lead_name, l.phone AS lead_phone, l.city AS lead_city, l.state AS lead_state, l.company AS lead_company
    FROM service_visits v LEFT JOIN leads l ON l.id = v.lead_id
    WHERE v.owner_id = ? AND v.service_complaint_id IS NULL AND COALESCE(v.status, '') != 'cancelled'
      AND (COALESCE(v.status, '') != 'completed' OR COALESCE(v.check_out_at, v.updated_at, 0) >= ?)`).all(uid, since);
  for (const v of visits) {
    const amc = v.amc_id && has('amc') ? db.prepare('SELECT order_id FROM amc WHERE id = ?').get(v.amc_id) : null;
    const mf = machineFacts({ machineId: v.machine_id, orderId: amc && amc.order_id, leadId: v.lead_id });
    const started = ts(v.visit_started_at); const out = ts(v.check_out_at); const completed = v.status === 'completed';
    jobs.push({
      kind: 'visit', id: v.id, ref: v.id, visit_type: v.visit_type || (v.amc_id ? 'amc' : 'service'), customer: v.lead_name, company: v.lead_company || null, phone: v.lead_phone || null,
      place: [v.lead_city, v.lead_state].filter(Boolean).join(', '), problem: v.purpose || v.notes || (v.amc_id ? 'AMC service visit' : 'Service visit'), priority: v.priority || 'normal', status: v.status,
      bucket: completed ? 'completed' : 'pending', scheduled: dayOf(v.scheduled_date), visit_id: v.id,
      started_at: started, check_out_at: out, time_on_site_ms: started && out && out > started ? out - started : (started && v.status === 'in_progress' ? now - started : null),
      diagnosis: v.problem_cause || v.diagnosis_notes || null, work_done: v.action_taken || null, notes: v.service_work_notes || null,
      parts_used: [], waiting_parts: waitingParts('service_visit_id = ?', [v.id]), files: v.photo_path ? 1 : 0, follow_up: null,
      completed_on: completed ? dayOf(v.check_out_at || v.updated_at) : null, machine: mf,
      next: completed ? null : (v.status === 'in_progress' ? { key: 'visit', label: 'Finish the visit' } : { key: 'visit', label: 'Open the visit' }),
    });
  }
  // 3. installations
  const inst = db.prepare(`SELECT o.id, o.item, o.lead_id, o.installation_status, o.installation_progress_status, o.installation_scheduled_date, o.installation_started_at,
      o.installation_completed_at, o.installation_customer_signoff_at, o.installation_notes_by_engineer, l.name AS lead_name, l.phone AS lead_phone, l.city AS lead_city, l.state AS lead_state, l.company AS lead_company
    FROM orders o LEFT JOIN leads l ON l.id = o.lead_id
    WHERE o.installation_engineer_id = ? AND (COALESCE(o.installation_status, '') != 'completed' OR COALESCE(o.installation_completed_at, 0) >= ?)`).all(uid, since);
  for (const o of inst) {
    const completed = o.installation_status === 'completed'; const started = ts(o.installation_started_at); const out = ts(o.installation_completed_at);
    const mf = machineFacts({ orderId: o.id, leadId: o.lead_id });
    jobs.push({
      kind: 'installation', id: o.id, ref: o.id, customer: o.lead_name || 'Customer', company: o.lead_company || null, phone: o.lead_phone || null, place: [o.lead_city, o.lead_state].filter(Boolean).join(', '),
      problem: `Installation & commissioning: ${o.item || 'machine'}`, priority: 'normal', status: completed ? 'completed' : (o.installation_progress_status || (started ? 'in_progress' : 'scheduled')),
      bucket: completed ? 'completed' : 'pending', scheduled: dayOf(o.installation_scheduled_date), started_at: started, check_out_at: out,
      time_on_site_ms: started && out && out > started ? out - started : null, notes: o.installation_notes_by_engineer || null, parts_used: [], waiting_parts: 0, files: 0, follow_up: null,
      signed: !!o.installation_customer_signoff_at, completed_on: completed ? dayOf(o.installation_completed_at) : null, machine: { ...mf, model: mf.model || o.item },
      next: completed ? null : (!started ? { key: 'commission', label: 'Start commissioning (GPS)' } : (!o.installation_customer_signoff_at ? { key: 'signoff', label: 'Customer sign-off' } : { key: 'complete', label: 'Complete commissioning' })),
    });
  }
  for (const j of jobs) {
    j.is_today = j.bucket !== 'completed' && j.scheduled === today;
    j.is_overdue = j.bucket === 'pending' && !!j.scheduled && j.scheduled < today;
  }
  const rank = (j) => (j.bucket === 'completed' ? 9 : j.is_overdue ? 0 : j.is_today ? 1 : j.bucket === 'awaiting_closure' ? 3 : j.priority === 'urgent' ? 2 : 4);
  jobs.sort((a, b) => rank(a) - rank(b) || String(a.scheduled || '9999').localeCompare(String(b.scheduled || '9999')) || String(b.completed_on || '').localeCompare(String(a.completed_on || '')));
  const open = jobs.filter((j) => j.bucket !== 'completed');
  const doneMonth = jobs.filter((j) => j.bucket === 'completed' && String(j.completed_on || '').slice(0, 7) === month);
  // 21 Dec 2026 (2.09): dispatched spares stay listed until the engineer confirms they arrived.
  try { sx().ensure(); } catch (_) { /* columns added on first use */ }
  const spareOpen = has('spare_part_requests') ? db.prepare(`SELECT r.id, r.status, r.qty, r.created_at, r.decided_at, r.received_at, r.service_complaint_id, p.name AS part_name FROM spare_part_requests r LEFT JOIN spare_parts p ON p.id = r.part_id
    WHERE r.requested_by = ? AND (r.status IN ('pending', 'approved') OR (r.status = 'dispatched' AND r.received_at IS NULL)) ORDER BY r.created_at DESC LIMIT 20`).all(uid) : [];
  let perf = null; let cbs = [];
  try { perf = sx().performance(u, uid); cbs = sx().callbacks(uid); } catch (e) { console.error('[service-jobs] month', e.message); }
  res.json({
    today, jobs,
    counts: {
      pending: open.filter((j) => j.bucket === 'pending').length, today: open.filter((j) => j.is_today).length, overdue: open.filter((j) => j.is_overdue).length,
      waiting_parts: open.filter((j) => j.waiting_parts > 0).length, awaiting_closure: open.filter((j) => j.bucket === 'awaiting_closure').length,
      completed_month: doneMonth.length, hours_on_site_month_ms: doneMonth.reduce((t, j) => t + (j.time_on_site_ms || 0), 0),
      callbacks_due: cbs.filter((c) => c.due <= today).length,
    },
    spare_requests: spareOpen, file_kinds: FILE_KINDS, performance: perf, callbacks: cbs,
  });
});

// ---------------------------------------------------------------- parts used
router.post('/tickets/:id/parts-used', (req, res) => {
  const row = loadTicket(req, res, { mutate: true }); if (!row) return;
  if (!['in_progress', 'resolved'].includes(row.status)) return res.status(409).json({ error: 'Check in at the site before recording parts used' });
  const list = Array.isArray((req.body || {}).parts) ? req.body.parts : null;
  if (!list) return res.status(400).json({ error: 'parts must be a list' });
  if (list.length > 30) return res.status(400).json({ error: 'At most 30 parts' });
  const parts = [];
  for (const p of list) {
    const qty = Number(p && p.qty);
    let name = String((p && p.name) || '').trim().slice(0, 120);
    const partId = p && p.part_id ? String(p.part_id).slice(0, 40) : null;
    if (partId && has('spare_parts')) { const sp = db.prepare('SELECT id, name, sku FROM spare_parts WHERE id = ?').get(partId); if (!sp) return res.status(400).json({ error: `Unknown part ${partId}` }); name = sp.name; }
    if (!name) return res.status(400).json({ error: 'Each part needs a name' });
    if (!Number.isFinite(qty) || qty <= 0 || qty > 1000) return res.status(400).json({ error: `Quantity for ${name} must be between 1 and 1000` });
    parts.push({ part_id: partId, name, qty });
  }
  db.prepare('UPDATE service_complaints SET parts_used = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(parts), Date.now(), row.id);
  audit(req.user.id, 'service_parts_used_recorded', 'service_complaint', row.id, { parts });
  res.json({ ok: true, parts_used: parts });
});

// ---------------------------------------------------------------- files: photos, videos, service report
const jobUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => { const dir = uploadPaths.uploadPath('service-complaints', String(req.params.id).replace(/[^A-Za-z0-9\-_]/g, ''), 'job-files'); fs.mkdirSync(dir, { recursive: true }); cb(null, dir); },
    filename: (req, file, cb) => cb(null, `${Date.now()}-${Math.random().toString(16).slice(2, 8)}-${safeName(file.originalname)}`),
  }),
  limits: { fileSize: 50 * 1024 * 1024, files: 6 },
  fileFilter: (req, file, cb) => cb(null, OK_MIME.test(file.mimetype || '')),
});
router.get('/tickets/:id/files', (req, res) => {
  const row = loadTicket(req, res); if (!row) return;
  const files = db.prepare('SELECT f.id, f.kind, f.original_name, f.mime, f.size, f.created_at, u.name AS uploaded_by_name FROM service_job_files f LEFT JOIN users u ON u.id = f.uploaded_by WHERE complaint_id = ? ORDER BY f.id DESC').all(row.id)
    .map((f) => ({ ...f, kind_label: FILE_KINDS[f.kind] || f.kind, url: `/api/service-jobs/files/${f.id}` }));
  if (row.photo_path) files.push({ id: 'legacy', kind: 'photo', kind_label: 'Site photo', original_name: row.photo_path, url: `/api/service-complaints/${encodeURIComponent(row.id)}/photo` });
  if (row.customer_signature_path) files.push({ id: 'signature', kind: 'report', kind_label: 'Customer signature', original_name: 'signature.png', url: `/api/service-complaints/${encodeURIComponent(row.id)}/signature` });
  res.json({ files, kinds: FILE_KINDS });
});
router.post('/tickets/:id/files', (req, res, next) => {
  // 4 Dec 2026 (spec 2.10): the Service Coordinator attaches what the customer sent (kind "customer" only, open tickets
  // in scope). Everyone else keeps the engineer / service-management rule.
  if (req.user.tier === 'support') {
    const row = loadTicket(req, res); if (!row) return;
    if (row.status === 'closed') return res.status(409).json({ error: 'This ticket is closed' });
    req.ticket = row; req.forceKind = 'customer'; return next();
  }
  const row = loadTicket(req, res, { mutate: true }); if (!row) return;
  req.ticket = row; next();
}, jobUpload.array('files', 6), (req, res) => {
  const row = req.ticket; const files = req.files || [];
  if (!files.length) return res.status(400).json({ error: 'Choose a photo (JPG/PNG), a video (MP4/MOV) or a PDF report, up to 50 MB each' });
  const asked = (req.body || {}).kind || req.query.kind;
  const kind = req.forceKind || (FILE_KINDS[asked] ? asked : null);
  const now = Date.now();
  const ins = db.prepare('INSERT INTO service_job_files (complaint_id, kind, original_name, stored_name, mime, size, uploaded_by, created_at) VALUES (?,?,?,?,?,?,?,?)');
  const saved = files.map((f) => {
    const k = kind || (/^image\//.test(f.mimetype) ? 'photo' : /^video\//.test(f.mimetype) ? 'video' : 'report');
    const id = ins.run(row.id, k, safeName(f.originalname), f.filename, f.mimetype, f.size, req.user.id, now).lastInsertRowid;
    return { id, kind: k, original_name: safeName(f.originalname) };
  });
  audit(req.user.id, 'service_job_files_uploaded', 'service_complaint', row.id, { files: saved.map((s) => `${s.kind}:${s.original_name}`) });
  res.status(201).json({ ok: true, files: saved });
});
router.get('/files/:fid', (req, res) => {
  ensure();
  const f = db.prepare('SELECT * FROM service_job_files WHERE id = ?').get(Number(req.params.fid));
  if (!f) return res.status(404).end();
  const row = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(f.complaint_id);
  if (!row || !sc().complaintVisible(row, req.user)) return res.status(403).end();
  const p = uploadPaths.readPath('service-complaints', String(row.id).replace(/[^A-Za-z0-9\-_]/g, ''), 'job-files', f.stored_name);
  if (!uploadPaths.isInsideUploads(p) || !fs.existsSync(p)) return res.status(404).end();
  res.type(f.mime || 'application/octet-stream');
  res.setHeader('Content-Disposition', `inline; filename="${safeName(f.original_name)}"`);
  res.sendFile(p);
});

// ---------------------------------------------------------------- follow-up visit recommendation
router.post('/tickets/:id/follow-up', (req, res) => {
  const row = loadTicket(req, res, { mutate: true }); if (!row) return;
  const date = String((req.body || {}).date || '').slice(0, 10); const reason = String((req.body || {}).reason || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) return res.status(400).json({ error: 'Choose the date for the follow-up visit' });
  if (date < todayIst()) return res.status(400).json({ error: 'The follow-up date cannot be in the past' });
  if (reason.length < 5) return res.status(400).json({ error: 'Write why a follow-up visit is needed' });
  db.prepare('UPDATE service_complaints SET follow_up_date = ?, follow_up_reason = ?, follow_up_requested_at = ?, updated_at = ? WHERE id = ?').run(date, reason.slice(0, 300), Date.now(), Date.now(), row.id);
  audit(req.user.id, 'service_follow_up_recommended', 'service_complaint', row.id, { date, reason });
  const managers = db.prepare(`SELECT id FROM users WHERE is_active = 1 AND tier = 'service_manager' AND (access_scope = 'all_india' OR state IS NULL OR LOWER(state) = LOWER(?))`).all(row.state || '').map((r) => r.id);
  const to = managers.length ? managers : db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'super_admin'").all().map((r) => r.id);
  try {
    const { insertNotification } = require('./notifications');
    to.forEach((uid) => insertNotification('service_follow_up_recommended', 0, { entity_id: `${row.id}:${uid}:${Date.now()}`, user_id: uid,
      title: `Follow-up visit recommended: ${row.id}`, message: `${req.user.name || 'The engineer'} recommends a follow-up visit to ${row.name || 'the customer'} on ${date}: ${reason.slice(0, 200)}` }));
  } catch (_) { /* best effort */ }
  res.json({ ok: true, follow_up: { date, reason }, notified: to.length });
});

// ---------------------------------------------------------------- GPS check-out
// ---------------------------------------------------------------- 21 Dec 2026 (2.09 completion): services/service-engineer-ext.js
const sx = () => require('../services/service-engineer-ext');
const sxSend = (res, fn, what, code = 200) => {
  try { res.status(code).json(fn()); } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message, ...(e.extra || {}) });
    console.error('[service-jobs]', e.message); res.status(500).json({ error: `Could not ${what}` });
  }
};
// History, repeat marker, contact log, confirmations and (AMC visit) checklist for the job sheet.
router.get('/context/:kind/:id', (req, res) => sxSend(res, () => sx().context(req.user, req.params.kind, req.params.id), 'load the job details'));
router.post('/visits/:id/checklist', (req, res) => sxSend(res, () => sx().saveChecklist(req.user, req.params.id, req.body || {}), 'save the checklist'));
router.post('/spares/:id/received', (req, res) => sxSend(res, () => sx().spareReceived(req.user, req.params.id), 'confirm the spare'));
router.post('/tickets/:id/remote-fix', (req, res) => sxSend(res, () => sx().remoteFix(req.user, req.params.id, req.body || {}), 'record the remote fix'));

router.post('/tickets/:id/check-out', (req, res) => {
  const row = loadTicket(req, res, { mutate: true }); if (!row) return;
  if (!row.visit_started_at) return res.status(409).json({ error: 'Check in at the site first' });
  const lat = Number((req.body || {}).lat); const lng = Number((req.body || {}).lng);
  const gps = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  const now = Date.now();
  db.prepare('UPDATE service_complaints SET check_out_at = COALESCE(check_out_at, ?), check_out_gps_lat = ?, check_out_gps_lng = ?, updated_at = ? WHERE id = ?').run(now, gps ? lat : null, gps ? lng : null, now, row.id);
  const visit = db.prepare("SELECT id FROM service_visits WHERE service_complaint_id = ? AND status NOT IN ('cancelled') ORDER BY scheduled_date DESC LIMIT 1").get(row.id);
  if (visit) {
    const vc = db.prepare('PRAGMA table_info(service_visits)').all().map((c) => c.name);
    db.prepare('UPDATE service_visits SET check_out_at = COALESCE(check_out_at, ?), updated_at = ? WHERE id = ?').run(now, now, visit.id);
    if (gps && vc.includes('check_out_lat') && vc.includes('check_out_lng')) db.prepare('UPDATE service_visits SET check_out_lat = ?, check_out_lng = ? WHERE id = ?').run(lat, lng, visit.id);
  }
  audit(req.user.id, 'service_check_out', 'service_complaint', row.id, { gps: gps ? [lat, lng] : null });
  const fresh = db.prepare('SELECT visit_started_at, check_out_at FROM service_complaints WHERE id = ?').get(row.id);
  res.json({ ok: true, check_out_at: fresh.check_out_at, gps: gps ? [lat, lng] : null, time_on_site_ms: fresh.check_out_at - ts(fresh.visit_started_at) });
});

// ---------------------------------------------------------------- approved documents (manuals, troubleshooting, checklists)
const docUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => { const dir = uploadPaths.uploadPath('service-documents'); fs.mkdirSync(dir, { recursive: true }); cb(null, dir); },
    filename: (req, file, cb) => cb(null, `${Date.now()}-${Math.random().toString(16).slice(2, 8)}-${safeName(file.originalname)}`),
  }),
  limits: { fileSize: 40 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => cb(null, OK_DOC_MIME.test(file.mimetype || '')),
});
router.get('/documents', (req, res) => {
  ensure();
  if (!isDocReader(req.user)) return res.status(403).json({ error: 'Service documents are for the service team' });
  const model = String(req.query.model || '').trim();
  const rows = db.prepare(`SELECT d.id, d.title, d.kind, d.machine_model, d.original_name, d.mime, d.size, d.created_at, u.name AS uploaded_by_name FROM service_documents d
    LEFT JOIN users u ON u.id = d.uploaded_by WHERE d.status = 'approved' ORDER BY d.machine_model IS NULL, d.machine_model, d.title`).all()
    .map((d) => ({ ...d, kind_label: DOC_KINDS[d.kind] || d.kind, url: `/api/service-jobs/documents/${d.id}/file`,
      matches: !!model && !!d.machine_model && (model.toLowerCase().includes(d.machine_model.toLowerCase()) || d.machine_model.toLowerCase().includes(model.toLowerCase())) }));
  rows.sort((a, b) => Number(b.matches) - Number(a.matches));
  res.json({ documents: rows, kinds: DOC_KINDS, can_edit: isDocEditor(req.user) });
});
router.post('/documents', (req, res, next) => {
  ensure();
  if (!isDocEditor(req.user)) return res.status(403).json({ error: 'Only the Service Manager or Super Admin can publish service documents' });
  next();
}, docUpload.single('file'), (req, res) => {
  const b = req.body || {};
  if (!req.file) return res.status(400).json({ error: 'Choose a PDF, Word/Excel file, image or video (up to 40 MB)' });
  const title = String(b.title || '').trim().slice(0, 120);
  if (title.length < 3) { fs.unlink(req.file.path, () => {}); return res.status(400).json({ error: 'Give the document a title' }); }
  const kind = DOC_KINDS[b.kind] ? b.kind : 'manual';
  const model = String(b.machine_model || '').trim().slice(0, 80) || null;
  const id = db.prepare('INSERT INTO service_documents (title, kind, machine_model, original_name, stored_name, mime, size, status, uploaded_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run(title, kind, model, safeName(req.file.originalname), req.file.filename, req.file.mimetype, req.file.size, 'approved', req.user.id, Date.now()).lastInsertRowid;
  audit(req.user.id, 'service_document_published', 'service_document', String(id), { title, kind, machine_model: model });
  res.status(201).json({ ok: true, id });
});
router.get('/documents/:id/file', (req, res) => {
  ensure();
  if (!isDocReader(req.user)) return res.status(403).end();
  const d = db.prepare("SELECT * FROM service_documents WHERE id = ? AND status = 'approved'").get(Number(req.params.id));
  if (!d) return res.status(404).end();
  const p = uploadPaths.readPath('service-documents', d.stored_name);
  if (!uploadPaths.isInsideUploads(p) || !fs.existsSync(p)) return res.status(404).end();
  res.type(d.mime || 'application/octet-stream');
  res.setHeader('Content-Disposition', `inline; filename="${safeName(d.original_name)}"`);
  res.sendFile(p);
});
router.post('/documents/:id/archive', (req, res) => {
  ensure();
  if (!isDocEditor(req.user)) return res.status(403).json({ error: 'Only the Service Manager or Super Admin can remove service documents' });
  const d = db.prepare("SELECT * FROM service_documents WHERE id = ? AND status = 'approved'").get(Number(req.params.id));
  if (!d) return res.status(404).json({ error: 'Document not found' });
  db.prepare("UPDATE service_documents SET status = 'archived', archived_at = ?, archived_by = ? WHERE id = ?").run(Date.now(), req.user.id, d.id);
  audit(req.user.id, 'service_document_archived', 'service_document', String(d.id), { title: d.title });
  res.json({ ok: true });
});

router.use((err, req, res, next) => {
  if (err && err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'The file is too large' });
  if (err && err.code === 'LIMIT_FILE_COUNT') return res.status(400).json({ error: 'At most 6 files at a time' });
  next(err);
});

module.exports = router;
module.exports.machineFacts = machineFacts;
