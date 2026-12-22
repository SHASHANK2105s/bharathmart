'use strict';
/**
 * Saved list views per user (7 Nov 2026, gap analysis: MNC CRMs let each user save list filters).
 * /api/saved-views
 *   GET    ?screen=leads          the user's own views for that screen
 *   POST   { screen, name, filters }  saves (same name replaces it)
 *   DELETE /:id                   removes one of the user's own views
 * A view only holds filter values (text / true-false); applying it still goes through the normal list and its access
 * rules, so a saved view never shows anyone more than they could already see. Each user sees only their own views.
 */
const express = require('express');
const db = require('../db');

const router = express.Router();
const SCREENS = new Set(['leads']);
const MAX_VIEWS = 20;

let ready = false;
function ensureTable() {
  if (ready) return;
  db.exec(`CREATE TABLE IF NOT EXISTS user_saved_views (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    screen TEXT NOT NULL,
    name TEXT NOT NULL,
    filters_json TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_user_saved_views_name ON user_saved_views(user_id, screen, name);`);
  ready = true;
}
const shape = (r) => ({ id: r.id, screen: r.screen, name: r.name, filters: JSON.parse(r.filters_json), updated_at: r.updated_at || r.created_at });

function cleanFilters(f) {
  if (!f || typeof f !== 'object' || Array.isArray(f)) return null;
  const out = {};
  const keys = Object.keys(f);
  if (keys.length > 20) return null;
  for (const k of keys) {
    if (!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(k)) return null;
    const v = f[k];
    if (typeof v === 'boolean') out[k] = v;
    else if (typeof v === 'string' && v.length <= 200) out[k] = v;
    else if (v === null) continue;
    else return null;
  }
  return out;
}

router.get('/', (req, res) => {
  ensureTable();
  const screen = String(req.query.screen || '');
  if (!SCREENS.has(screen)) return res.status(400).json({ error: 'Unknown screen' });
  const rows = db.prepare('SELECT * FROM user_saved_views WHERE user_id = ? AND screen = ? ORDER BY name COLLATE NOCASE').all(req.user.id, screen);
  res.json({ views: rows.map(shape), max: MAX_VIEWS });
});

router.post('/', (req, res) => {
  ensureTable();
  const b = req.body || {};
  const screen = String(b.screen || '');
  const name = String(b.name || '').replace(/\s+/g, ' ').trim();
  if (!SCREENS.has(screen)) return res.status(400).json({ error: 'Unknown screen' });
  if (!name || name.length > 40) return res.status(400).json({ error: 'Give the view a name of up to 40 characters.' });
  const filters = cleanFilters(b.filters);
  if (!filters) return res.status(400).json({ error: 'The filters could not be saved.' });
  const now = Date.now();
  const existing = db.prepare('SELECT id FROM user_saved_views WHERE user_id = ? AND screen = ? AND name = ?').get(req.user.id, screen, name);
  if (existing) {
    db.prepare('UPDATE user_saved_views SET filters_json = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(filters), now, existing.id);
    return res.json(shape(db.prepare('SELECT * FROM user_saved_views WHERE id = ?').get(existing.id)));
  }
  const n = db.prepare('SELECT COUNT(*) n FROM user_saved_views WHERE user_id = ? AND screen = ?').get(req.user.id, screen).n;
  if (n >= MAX_VIEWS) return res.status(400).json({ error: `You can keep up to ${MAX_VIEWS} saved views. Delete one first.` });
  const r = db.prepare('INSERT INTO user_saved_views (user_id, screen, name, filters_json, created_at) VALUES (?, ?, ?, ?, ?)').run(req.user.id, screen, name, JSON.stringify(filters), now);
  res.status(201).json(shape(db.prepare('SELECT * FROM user_saved_views WHERE id = ?').get(r.lastInsertRowid)));
});

router.delete('/:id', (req, res) => {
  ensureTable();
  const r = db.prepare('DELETE FROM user_saved_views WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user.id);
  if (!r.changes) return res.status(404).json({ error: 'View not found' });
  res.json({ ok: true });
});

module.exports = router;
