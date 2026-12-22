'use strict';
/**
 * Staff feedback -> digital marketing (1 Dec 2026, owner: "the Send Feedback option must send the feedback to the
 * digital marketer"). Anyone in the CRM sends feedback from the profile menu (what customers say about our products,
 * campaigns, lead quality, the website / brochures...). Every active Marketing Manager and Marketing Executive gets a bell
 * notice (the Super Admin when there is none); they read it in Marketing > Feedback, reply and mark it done, and the
 * sender is told. Help & Support (the ? button) stays with the IT team (routes/pilot-feedback.js).
 *   POST  /api/staff-feedback            { topic, message, rating? }
 *   GET   /api/staff-feedback            marketing + Super Admin: everything; others: their own
 *   PATCH /api/staff-feedback/:id        marketing + Super Admin: { status, reply }
 */
const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

const MKT_TIERS = ['marketing_manager', 'sub_marketer'];
const TOPICS = { product: 'Product / machine', campaign: 'Campaign or advert', leads: 'Lead quality', customer: 'What customers say', website: 'Website / brochure / social media', other: 'Other' };
const STATUSES = ['new', 'seen', 'done'];

let ready = false;
function ensure() {
  if (ready) return;
  db.exec(`CREATE TABLE IF NOT EXISTS staff_feedback (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, user_name TEXT, user_tier TEXT, state TEXT,
    topic TEXT NOT NULL, message TEXT NOT NULL, rating INTEGER, status TEXT NOT NULL DEFAULT 'new',
    reply TEXT, replied_by INTEGER, replied_at INTEGER, created_at INTEGER NOT NULL)`);
  ready = true;
}
const isMarketing = (u) => !!u && (MKT_TIERS.includes(u.tier) || u.tier === 'super_admin');
function marketers() {
  const ids = db.prepare(`SELECT id FROM users WHERE is_active = 1 AND tier IN (${MKT_TIERS.map(() => '?').join(',')})`).all(...MKT_TIERS).map((r) => r.id);
  return ids.length ? ids : db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'super_admin'").all().map((r) => r.id);
}
function ring(type, id, uids, title, message) {
  try {
    const { insertNotification } = require('./notifications');
    const stamp = Date.now();
    uids.forEach((uid) => insertNotification(type, 0, { entity_id: `SFB-${id}:${uid}:${stamp}`, user_id: uid, title, message }));
  } catch (_) { /* best-effort */ }
}

router.get('/topics', (req, res) => res.json({ topics: TOPICS }));

router.post('/', (req, res) => {
  ensure();
  const b = req.body || {};
  const topic = TOPICS[b.topic] ? b.topic : 'other';
  const message = String(b.message || '').trim();
  if (message.length < 5) return res.status(400).json({ error: 'Write your feedback (at least a few words).' });
  if (message.length > 2000) return res.status(400).json({ error: 'Keep it under 2000 characters.' });
  const rating = Number.isInteger(Number(b.rating)) && Number(b.rating) >= 1 && Number(b.rating) <= 5 ? Number(b.rating) : null;
  const id = db.prepare('INSERT INTO staff_feedback (user_id, user_name, user_tier, state, topic, message, rating, created_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(req.user.id, req.user.name || null, req.user.tier || null, req.user.state || null, topic, message, rating, Date.now()).lastInsertRowid;
  const to = marketers().filter((u) => Number(u) !== Number(req.user.id));
  ring('staff_feedback', id, to, `Feedback from ${req.user.name || 'a colleague'}: ${TOPICS[topic]}`, message.slice(0, 280));
  res.status(201).json({ ok: true, id, sent_to: to.length, message: 'Thank you. Your feedback went to the digital marketing team.' });
});

router.get('/', (req, res) => {
  ensure();
  const all = isMarketing(req.user);
  const rows = all ? db.prepare('SELECT f.*, u.name AS replied_by_name FROM staff_feedback f LEFT JOIN users u ON u.id = f.replied_by ORDER BY f.created_at DESC LIMIT 300').all()
    : db.prepare('SELECT f.*, u.name AS replied_by_name FROM staff_feedback f LEFT JOIN users u ON u.id = f.replied_by WHERE f.user_id = ? ORDER BY f.created_at DESC LIMIT 100').all(req.user.id);
  res.json({ items: rows.map((r) => ({ ...r, topic_label: TOPICS[r.topic] || r.topic })), topics: TOPICS, can_manage: all,
    counts: { new: rows.filter((r) => r.status === 'new').length, seen: rows.filter((r) => r.status === 'seen').length, done: rows.filter((r) => r.status === 'done').length } });
});

router.patch('/:id', (req, res) => {
  ensure();
  if (!isMarketing(req.user)) return res.status(403).json({ error: 'Only the digital marketing team answers feedback.' });
  const f = db.prepare('SELECT * FROM staff_feedback WHERE id = ?').get(Number(req.params.id));
  if (!f) return res.status(404).json({ error: 'Feedback not found' });
  const b = req.body || {};
  const status = STATUSES.includes(b.status) ? b.status : f.status;
  const reply = b.reply !== undefined ? String(b.reply || '').trim().slice(0, 1000) : f.reply;
  const now = Date.now();
  db.prepare('UPDATE staff_feedback SET status = ?, reply = ?, replied_by = CASE WHEN ? THEN ? ELSE replied_by END, replied_at = CASE WHEN ? THEN ? ELSE replied_at END WHERE id = ?')
    .run(status, reply || null, reply !== f.reply ? 1 : 0, req.user.id, reply !== f.reply ? 1 : 0, now, f.id);
  if ((reply && reply !== f.reply) || (status === 'done' && f.status !== 'done')) {
    ring('staff_feedback_reply', f.id, [f.user_id].filter((u) => Number(u) !== Number(req.user.id)),
      status === 'done' ? 'Marketing has handled your feedback' : 'Marketing replied to your feedback', `${reply ? reply : TOPICS[f.topic] || ''}`.slice(0, 280));
  }
  res.json({ ok: true, item: db.prepare('SELECT * FROM staff_feedback WHERE id = ?').get(f.id) });
});

module.exports = router;
module.exports.TOPICS = TOPICS;
