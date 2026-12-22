'use strict';
/**
 * Live location of field staff (owner plan item 7, 4 Nov 2026), with privacy built in:
 *   - OFF until the Super Admin switches it on (app_settings 'gps_tracking');
 *   - each person gives (or withdraws) consent once in the browser (users.location_consent_at / _withdrawn_at);
 *   - a reading is stored only while the person is checked in and working: never before check-in, after check-out,
 *     on a break or while signed out "keeping the day open";
 *   - the browser sends one reading every `interval_minutes` (default 5); readings older than `retention_days`
 *     (default 30) are deleted;
 *   - managers see only the last known location of people in their own scope (services/team-status.js).
 * Roles that are tracked: field and calling staff (TRACKED_TIERS); nobody else is asked.
 */
const db = require('../db');

const KEY = 'gps_tracking';
// 1 Dec 2026 (owner: "location sharing is not working"): on by default; each person still gives consent once and can stop.
const DEFAULTS = { enabled: true, interval_minutes: 5, retention_days: 30 };
const TRACKED_TIERS = ['sales_engineer', 'service_engineer', 'inside_sales', 'amc_coordinator'];

let ready = false;
function ensureSchema() {
  if (ready) return;
  db.exec(`CREATE TABLE IF NOT EXISTS staff_locations (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, lat REAL NOT NULL, lng REAL NOT NULL, accuracy_m REAL, recorded_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_staff_locations_user ON staff_locations(user_id, recorded_at);`);
  const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!cols.includes('location_consent_at')) { try { db.exec('ALTER TABLE users ADD COLUMN location_consent_at INTEGER'); } catch (_) {} }
  if (!cols.includes('location_consent_withdrawn_at')) { try { db.exec('ALTER TABLE users ADD COLUMN location_consent_withdrawn_at INTEGER'); } catch (_) {} }
  ready = true;
}
function getSettings() {
  let saved = {};
  try { const r = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(KEY); if (r) saved = JSON.parse(r.value) || {}; } catch (_) {}
  return { ...DEFAULTS, ...saved };
}
function saveSettings(body, userId) {
  const cur = getSettings();
  const int = (v, lo, hi, d) => { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
  const next = { enabled: body.enabled === undefined ? cur.enabled : !!body.enabled,
    interval_minutes: body.interval_minutes === undefined ? cur.interval_minutes : int(body.interval_minutes, 2, 60, cur.interval_minutes),
    retention_days: body.retention_days === undefined ? cur.retention_days : int(body.retention_days, 1, 90, cur.retention_days) };
  db.prepare(`INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES (?,?,?,?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`).run(KEY, JSON.stringify(next), userId, Date.now());
  try { require('../routes/audit-log').audit(userId, 'gps_tracking_settings_changed', 'app_settings', KEY, { before: cur, after: next }); } catch (_) {}
  return next;
}
const tracked = (u) => !!u && TRACKED_TIERS.includes(u.tier);

/** What the browser should do: { enabled, tracked, consent, interval_minutes, working }. */
function myStatus(user) {
  ensureSchema();
  const s = getSettings(); const u = db.prepare('SELECT tier, location_consent_at, location_consent_withdrawn_at FROM users WHERE id = ?').get(user.id) || {};
  const consent = !!(u.location_consent_at && !(u.location_consent_withdrawn_at > u.location_consent_at));
  return { enabled: s.enabled, tracked: tracked(u), consent, consent_asked: !!(u.location_consent_at || u.location_consent_withdrawn_at), interval_minutes: s.interval_minutes, working: isWorking(user.id) };
}
function setConsent(user, give) {
  ensureSchema();
  db.prepare(`UPDATE users SET ${give ? 'location_consent_at' : 'location_consent_withdrawn_at'} = ? WHERE id = ?`).run(Date.now(), user.id);
  try { require('../routes/audit-log').audit(user.id, give ? 'location_consent_given' : 'location_consent_withdrawn', 'user', user.id, {}); } catch (_) {}
  return myStatus(user);
}
function isWorking(userId) {
  const today = require('./hrms-geo').getTodayKolkataISO();
  const a = db.prepare('SELECT status, check_out_at FROM attendance WHERE user_id = ? AND work_date = ?').get(userId, today);
  return !!(a && a.status === 'checked_in' && !a.check_out_at);
}
const fail = (status, message) => { const e = new Error(message); e.status = status; throw e; };
/** Stores one reading, only when every condition holds. */
function record(user, body) {
  ensureSchema();
  const st = myStatus(user);
  if (!st.enabled) fail(409, 'Live location is switched off');
  if (!st.tracked) fail(409, 'Live location is not used for this account (field and calling staff only)'); // 1 Dec 2026: 409 like 'switched off' - not applicable, not a permission refusal
  if (!st.consent) fail(409, 'You have not agreed to share your location');
  if (!st.working) fail(409, 'Location is recorded only while you are checked in and working');
  const lat = Number(body.lat); const lng = Number(body.lng); const acc = body.accuracy_m == null ? null : Number(body.accuracy_m);
  if (!(lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180)) fail(400, 'Invalid location');
  const last = db.prepare('SELECT recorded_at FROM staff_locations WHERE user_id = ? ORDER BY recorded_at DESC LIMIT 1').get(user.id);
  if (last && Date.now() - last.recorded_at < 60 * 1000) return { ok: true, skipped: 'too soon' };
  db.prepare('INSERT INTO staff_locations (user_id, lat, lng, accuracy_m, recorded_at) VALUES (?,?,?,?,?)').run(user.id, lat, lng, Number.isFinite(acc) ? acc : null, Date.now());
  const days = getSettings().retention_days;
  db.prepare('DELETE FROM staff_locations WHERE recorded_at < ?').run(Date.now() - days * 86400000);
  return { ok: true };
}
/** Last known location today for a set of users: Map(userId -> {lat,lng,accuracy_m,recorded_at}). */
function lastToday(userIds) {
  ensureSchema();
  const m = new Map(); if (!userIds.length || !getSettings().enabled) return m;
  const IST = 5.5 * 3600000; const start = Date.parse(`${new Date(Date.now() + IST).toISOString().slice(0, 10)}T00:00:00Z`) - IST;
  for (const id of userIds) {
    const r = db.prepare('SELECT lat, lng, accuracy_m, recorded_at FROM staff_locations WHERE user_id = ? AND recorded_at >= ? ORDER BY recorded_at DESC LIMIT 1').get(id, start);
    if (r) m.set(Number(id), r);
  }
  return m;
}

module.exports = { KEY, DEFAULTS, TRACKED_TIERS, ensureSchema, getSettings, saveSettings, myStatus, setConsent, record, lastToday, isWorking };
