'use strict';
/**
 * Reason for every settings change, for all panels (owner decision F, 21 Dec 2026).
 *
 * Every panel keeps its settings in app_settings. Instead of changing each of the 40 places that save a setting, the database
 * layer watches every statement that writes app_settings:
 *   - it compares the settings before and after the statement;
 *   - a change made by a person (updated_by filled, or made inside a signed-in person's change request) inside a
 *     request needs a reason of at least 5 characters: header X-Change-Reason (URI-encoded) or body.reason / change_reason.
 *     Without it the statement is undone and the request answers 428 { code: 'REASON_REQUIRED' } (the browser then asks
 *     for the reason once and sends the request again, public/js/change-reason.js);
 *   - every change by a person is written to config_change_log: setting, old value, new value, employee, time, reason and
 *     the request (method and address).
 * A value the program itself keeps next to the settings (the running number of the proforma invoices) is not a settings
 * change: it is saved through asSystem() and needs no reason.
 * Work without a request (scheduled jobs, scripts, start-up) is not refused. Version markers (…_v1, …_since) are system writes.
 * No trigger is added to the database file, so other tools that open it keep working.
 */
const { AsyncLocalStorage } = require('async_hooks');

const als = new AsyncLocalStorage();
const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const SYSTEM_KEY = /(_v\d+|_since|_last_[a-z_]+|_cursor|_marker)$/i;
const MIN_REASON = 5;

function reasonOf(req) {
  if (!req) return '';
  let r = '';
  const h = req.headers && req.headers['x-change-reason'];
  if (h) { try { r = decodeURIComponent(String(h)); } catch (_) { r = String(h); } }
  const b = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  if (!r) r = b.change_reason || b.reason || '';
  return String(r || '').replace(/\s+/g, ' ').trim().slice(0, 500);
}
/** The person's write request in which this code runs, or null (jobs, scripts, reading requests). */
function personRequest() {
  const s = als.getStore();
  const req = s && s.req;
  if (!req || !WRITE_METHODS.has(String(req.method).toUpperCase()) || !req.user || !req.user.id) return null;
  return s;
}

/** Runs a write of the program itself (a running number, not a setting) without asking the person for a reason. */
function asSystem(fn) { return als.run({ req: null, system: true }, fn); }

/** Express middleware: put after the body parser, before the routes. */
function middleware(req, res, next) {
  const store = { req, blocked: null };
  als.run(store, () => {
    const json = res.json.bind(res);
    res.json = (body) => {
      if (store.blocked && !store.answered) {
        store.answered = true;
        res.status(428);
        return json({ error: `Write the reason for this change (at least ${MIN_REASON} characters).`, code: 'REASON_REQUIRED', setting: store.blocked });
      }
      return json(body);
    };
    next();
  });
}

function install(db) {
  if (!db || db.__tpConfigGuard) return;
  db.__tpConfigGuard = true;
  db.exec(`CREATE TABLE IF NOT EXISTS config_change_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT, setting_key TEXT NOT NULL, old_value TEXT, new_value TEXT, changed_by INTEGER, reason TEXT,
    request TEXT, changed_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_config_change_log_key ON config_change_log (setting_key, changed_at);`);
  const prepare = db.prepare.bind(db);
  let snap = null; let logIns = null;
  const snapshot = () => {
    try { snap = snap || prepare('SELECT key, value, updated_by FROM app_settings'); return snap.all(); } catch (_) { return null; }
  };
  const guarded = (stmt) => (...args) => {
    const store = als.getStore();
    if (store && store.system) return stmt.run(...args);
    const before = snapshot();
    if (!before) return stmt.run(...args);
    const ctx = personRequest();
    return db.transaction(() => {
      const out = stmt.run(...args);
      const after = snapshot() || [];
      const was = new Map(before.map((r) => [r.key, r])); const now = new Map(after.map((r) => [r.key, r]));
      const changes = [];
      now.forEach((r, k) => { const b = was.get(k); if (!b || b.value !== r.value) changes.push({ key: k, old: b ? b.value : null, next: r.value, by: r.updated_by, isNew: !b }); });
      was.forEach((b, k) => { if (!now.has(k)) changes.push({ key: k, old: b.value, next: null, by: null, isNew: false }); });
      const person = changes.filter((c) => !SYSTEM_KEY.test(c.key) && (c.by != null || !!ctx));
      if (!person.length) return out;
      const reason = ctx ? reasonOf(ctx.req) : '';
      if (ctx && reason.length < MIN_REASON) {
        ctx.blocked = person[0].key;
        const e = new Error(`Write the reason for this change (at least ${MIN_REASON} characters).`);
        e.status = 428; e.extra = { code: 'REASON_REQUIRED', setting: person[0].key }; e.code = 'REASON_REQUIRED';
        throw e;
      }
      logIns = logIns || prepare('INSERT INTO config_change_log (setting_key, old_value, new_value, changed_by, reason, request, changed_at) VALUES (?,?,?,?,?,?,?)');
      const at = Date.now(); const reqText = ctx ? `${ctx.req.method} ${String(ctx.req.originalUrl || ctx.req.url || '').slice(0, 200)}` : null;
      person.forEach((c) => logIns.run(c.key, c.old, c.next, c.by != null ? c.by : (ctx ? ctx.req.user.id : null), reason || null, reqText, at));
      return out;
    })();
  };
  db.prepare = function guardedPrepare(sql, ...rest) {
    const stmt = prepare(sql, ...rest);
    if (typeof sql !== 'string' || !/^\s*(INSERT|UPDATE|REPLACE|DELETE)\b/i.test(sql) || !/\bapp_settings\b/i.test(sql)) return stmt;
    const run = guarded(stmt);
    return new Proxy(stmt, { get(t, p) { if (p === 'run') return run; const v = t[p]; return typeof v === 'function' ? v.bind(t) : v; } });
  };
}

/** Changes of one setting (newest first), for screens and tests. */
function history(db, key, limit = 50) {
  try { return db.prepare('SELECT * FROM config_change_log WHERE setting_key = ? ORDER BY id DESC LIMIT ?').all(key, limit); } catch (_) { return []; }
}

module.exports = { install, middleware, asSystem, history, reasonOf, MIN_REASON };
