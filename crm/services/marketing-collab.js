'use strict';
/**
 * Marketing team collaboration (owner plan item 5, 4 Nov 2026; requirement map "Digital marketers work approval &
 * communication"):
 *   Team board        updates from anyone in the marketing team; managers (and the Super Admin) can post an
 *                     announcement and pin it.
 *   Discussion        a comment thread on each campaign and each content item (task comments, client feedback).
 *   Budget increase   a running campaign can ask for more budget with a reason; a marketing manager or the Super Admin
 *                     (never the person who asked) approves or refuses it; only then does the approved budget grow, so
 *                     the existing rule "no spend beyond the approved budget" keeps holding.
 * Reminders for content due / waiting for review are in routes/notifications.js (marketing_content_due,
 * marketing_review_pending). Every write is in the audit log; budget requests and announcements reach the Super Admin
 * (services/sa-updates.js).
 */
const db = require('../db');

const MANAGER_TIERS = ['marketing_manager', 'super_admin'];
const PANEL_TIERS = ['marketing_manager', 'sub_marketer', 'super_admin'];
const fail = (status, message) => { const e = new Error(message); e.status = status; throw e; };
const txt = (v, max) => String(v == null ? '' : v).replace(/\s+$/g, '').trim().slice(0, max);
const isManager = (u) => !!u && (MANAGER_TIERS.includes(u.tier) || u.role === 'admin');
const audit = (u, action, type, id, details) => { try { require('../routes/audit-log').audit(u.id, action, type, id, details); } catch (_) {} };
const nameOf = (id) => { const r = db.prepare('SELECT name FROM users WHERE id = ?').get(id); return r ? r.name : null; };

let ready = false;
function ensureSchema() {
  if (ready) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS marketing_team_posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT, author_id INTEGER NOT NULL, body TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'update',
      pinned INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS marketing_comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, author_id INTEGER NOT NULL,
      body TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_marketing_comments_entity ON marketing_comments(entity_type, entity_id);
    CREATE TABLE IF NOT EXISTS marketing_budget_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT, campaign_id TEXT NOT NULL, amount REAL NOT NULL, reason TEXT NOT NULL,
      requested_by INTEGER NOT NULL, requested_at INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
      decided_by INTEGER, decided_at INTEGER, decision_note TEXT);
  `);
  ready = true;
}
function guard(u) { ensureSchema(); if (!u || !(PANEL_TIERS.includes(u.tier) || u.role === 'admin')) fail(403, 'This is for the Digital Marketing team'); }

// ---------------------------------------------------------------- team board
function board(u) {
  guard(u);
  const rows = db.prepare('SELECT * FROM marketing_team_posts ORDER BY pinned DESC, created_at DESC LIMIT 60').all();
  return { posts: rows.map((p) => ({ id: p.id, body: p.body, kind: p.kind, pinned: !!p.pinned, at: p.created_at, author: nameOf(p.author_id), mine: Number(p.author_id) === Number(u.id) })), can_announce: isManager(u) };
}
function post(u, body) {
  guard(u);
  const text = txt(body.body, 2000);
  if (text.length < 2) fail(400, 'Write the update');
  const kind = body.kind === 'announcement' ? 'announcement' : 'update';
  if (kind === 'announcement' && !isManager(u)) fail(403, 'Only a marketing manager can post an announcement');
  const pinned = body.pinned && isManager(u) ? 1 : 0;
  const r = db.prepare('INSERT INTO marketing_team_posts (author_id, body, kind, pinned, created_at) VALUES (?,?,?,?,?)').run(u.id, text, kind, pinned, Date.now());
  audit(u, kind === 'announcement' ? 'marketing_announcement_posted' : 'marketing_update_posted', 'marketing_team_post', r.lastInsertRowid, { pinned: !!pinned });
  return board(u);
}
function pin(u, id, pinned) {
  guard(u); if (!isManager(u)) fail(403, 'Only a marketing manager can pin');
  const r = db.prepare('UPDATE marketing_team_posts SET pinned = ? WHERE id = ?').run(pinned ? 1 : 0, id);
  if (!r.changes) fail(404, 'Post not found');
  return board(u);
}

// ---------------------------------------------------------------- discussion threads
function entityExists(type, id) {
  if (type === 'campaign') return !!db.prepare('SELECT 1 FROM marketing_campaigns WHERE id = ?').get(String(id));
  if (type === 'content') return !!db.prepare('SELECT 1 FROM marketing_content_calendar WHERE id = ?').get(String(id));
  return false;
}
function comments(u, type, id) {
  guard(u);
  if (!entityExists(type, id)) fail(404, 'Not found');
  return { comments: db.prepare('SELECT * FROM marketing_comments WHERE entity_type = ? AND entity_id = ? ORDER BY created_at, id').all(type, String(id))
    .map((c) => ({ id: c.id, body: c.body, at: c.created_at, author: nameOf(c.author_id), mine: Number(c.author_id) === Number(u.id) })) };
}
function addComment(u, type, id, body) {
  guard(u);
  if (!entityExists(type, id)) fail(404, 'Not found');
  const text = txt(body.body, 2000);
  if (text.length < 1) fail(400, 'Write the comment');
  db.prepare('INSERT INTO marketing_comments (entity_type, entity_id, author_id, body, created_at) VALUES (?,?,?,?,?)').run(type, String(id), u.id, text, Date.now());
  audit(u, 'marketing_comment_added', type === 'campaign' ? 'marketing_campaign' : 'marketing_content', String(id), { length: text.length });
  return comments(u, type, id);
}
function commentCounts() {
  ensureSchema();
  const m = {};
  for (const r of db.prepare('SELECT entity_type, entity_id, COUNT(*) n FROM marketing_comments GROUP BY entity_type, entity_id').all()) m[`${r.entity_type}:${r.entity_id}`] = r.n;
  return m;
}

// ---------------------------------------------------------------- budget increase
function requestBudget(u, campaignId, body) {
  guard(u);
  const c = db.prepare('SELECT * FROM marketing_campaigns WHERE id = ?').get(String(campaignId));
  if (!c) fail(404, 'Campaign not found');
  if (!['approved', 'active'].includes(c.status)) fail(409, 'More budget can be asked only for an approved or running campaign');
  if (!isManager(u) && Number(c.requested_by) !== Number(u.id)) fail(403, 'Only the person who requested the campaign or a marketing manager can ask for more budget');
  const amount = Number(body.amount); const reason = txt(body.reason, 1000);
  if (!(amount > 0) || amount > 10000000) fail(400, 'Enter the extra amount (more than 0)');
  if (reason.length < 4) fail(400, 'Give the reason in a few words');
  if (db.prepare("SELECT 1 FROM marketing_budget_requests WHERE campaign_id = ? AND status = 'pending'").get(c.id)) fail(409, 'A budget request for this campaign is already waiting');
  const r = db.prepare('INSERT INTO marketing_budget_requests (campaign_id, amount, reason, requested_by, requested_at) VALUES (?,?,?,?,?)').run(c.id, amount, reason, u.id, Date.now());
  audit(u, 'marketing_budget_requested', 'marketing_campaign', c.id, { request_id: r.lastInsertRowid, amount, reason });
  return budgetRequests(u);
}
function decideBudget(u, requestId, body) {
  guard(u); if (!isManager(u)) fail(403, 'Only a marketing manager or the Super Admin can decide a budget request');
  const q = db.prepare('SELECT * FROM marketing_budget_requests WHERE id = ?').get(Number(requestId));
  if (!q) fail(404, 'Request not found');
  if (q.status !== 'pending') fail(409, 'This request was already decided');
  if (Number(q.requested_by) === Number(u.id)) fail(403, 'You cannot decide your own budget request');
  const approve = body.decision === 'approved'; const note = txt(body.note, 1000);
  if (!approve && note.length < 4) fail(400, 'Give a reason when refusing');
  const now = Date.now();
  db.transaction(() => {
    db.prepare('UPDATE marketing_budget_requests SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ?').run(approve ? 'approved' : 'rejected', u.id, now, note || null, q.id);
    if (approve) db.prepare('UPDATE marketing_campaigns SET approved_budget = COALESCE(approved_budget, 0) + ? WHERE id = ?').run(q.amount, q.campaign_id);
  })();
  audit(u, approve ? 'marketing_budget_increase_approved' : 'marketing_budget_increase_rejected', 'marketing_campaign', q.campaign_id, { request_id: q.id, amount: q.amount, note: note || null });
  return budgetRequests(u);
}
function budgetRequests(u) {
  guard(u);
  const rows = db.prepare(`SELECT r.*, c.title, c.approved_budget, c.actual_spend FROM marketing_budget_requests r JOIN marketing_campaigns c ON c.id = r.campaign_id
    ${isManager(u) ? '' : 'WHERE r.requested_by = ?'} ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END, r.requested_at DESC LIMIT 50`).all(...(isManager(u) ? [] : [u.id]));
  return { requests: rows.map((r) => ({ id: r.id, campaign_id: r.campaign_id, title: r.title, amount: r.amount, reason: r.reason, status: r.status, at: r.requested_at,
    requested_by: nameOf(r.requested_by), mine: Number(r.requested_by) === Number(u.id), decided_by: r.decided_by ? nameOf(r.decided_by) : null, note: r.decision_note,
    approved_budget: r.approved_budget, spent: r.actual_spend })), can_decide: isManager(u) };
}

module.exports = { ensureSchema, board, post, pin, comments, addComment, commentCounts, requestBudget, decideBudget, budgetRequests };
