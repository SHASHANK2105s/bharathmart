'use strict';

/*
 * Change reason + source for administrative changes (Super Admin Control Centre, 10 Dec 2026).
 *
 * WHY: the owner asked that every Control Centre change records actor, previous value, new value,
 * reason, time and source. The existing save endpoints (settings, coverage, SLA, daily summary,
 * user edits, location imports...) already audit the actor and old/new values, but have no
 * reason field. Rather than add a second set of "Control Centre" write APIs, the Control Centre
 * sends two headers on its writes:
 *     X-Change-Source: control-centre
 *     X-Change-Reason: <URI-encoded text>
 * This middleware keeps them in an AsyncLocalStorage context for the duration of the request, and
 * routes/audit-log.js adds { reason, change_source } to every audit row written while it runs.
 *
 * A write that says it comes from the Control Centre must carry a reason (5-500 characters); the
 * server answers 400 otherwise, before the route runs. Older callers (no header) are unchanged.
 */
const { AsyncLocalStorage } = require('async_hooks');

const store = new AsyncLocalStorage();
const SOURCE_LABEL = 'Super Admin Control Centre';
const WRITE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function decode(value) {
  if (!value) return '';
  try { return decodeURIComponent(String(value)); } catch (_) { return String(value); }
}

function middleware(req, res, next) {
  if (!WRITE.has(req.method)) return next();
  const source = String(req.get('x-change-source') || '').trim().toLowerCase();
  if (source !== 'control-centre') return next();
  const reason = decode(req.get('x-change-reason')).replace(/\s+/g, ' ').trim();
  if (reason.length < 5) return res.status(400).json({ error: 'Give a reason for this change (at least 5 characters).' });
  if (reason.length > 500) return res.status(400).json({ error: 'Keep the reason under 500 characters.' });
  return store.run({ reason, source: SOURCE_LABEL }, () => next());
}

function current() {
  return store.getStore() || null;
}

module.exports = { middleware, current, SOURCE_LABEL };
