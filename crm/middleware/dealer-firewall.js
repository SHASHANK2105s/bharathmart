'use strict';

/**
 * Dealer firewall (spec 2.18 s16, 4 Dec 2026). A dealer / distributor login may call only:
 *   /api/auth/*            sign-in, sign-out, password, MFA (mounted before this middleware)
 *   /api/dealer-portal/*   the portal, which re-checks the dealership on every record
 *   /api/notifications     their own notifications (the route already returns only the user's own rows)
 * Everything else under /api (enquiries, quotations, orders, reports, users, settings, purchase, stock, HR, ...) and
 * every /uploads file is refused with 403 DEALER_SCOPE, whatever the browser sends. The identity comes from the
 * signed session cookie and a fresh users row - never from the request body or URL.
 */
const jwt = require('jsonwebtoken');
const db = require('../db');
const { SECRET } = require('./auth');

const DEALER_TIERS = ['dealer', 'dealer_partner'];
const ALLOW = [
  [/^\/dealer-portal(\/|$)/, null],
  [/^\/notifications\/?$/, ['GET']],
  [/^\/notifications\/unread-count$/, ['GET']],
  [/^\/notifications\/mark-all-read$/, ['POST']],
  [/^\/notifications\/\d+\/(read|open)$/, ['PATCH']],
];

function dealerOf(req) {
  const token = req.cookies && req.cookies.tp_token;
  if (!token) return null;
  let decoded; try { decoded = jwt.verify(token, SECRET); } catch (_) { return null; }
  const row = db.prepare('SELECT id, tier, dealer_id FROM users WHERE id = ?').get(decoded.id);
  return row && DEALER_TIERS.includes(row.tier) ? row : null;
}
const refuse = (res) => res.status(403).json({ error: 'This part of the CRM is not available in the dealer portal.', code: 'DEALER_SCOPE' });

/** Mount on '/api' after '/api/auth'. */
function apiFirewall(req, res, next) {
  const dealer = dealerOf(req); if (!dealer) return next();
  const p = req.path;
  const ok = ALLOW.some(([re, methods]) => re.test(p) && (!methods || methods.includes(req.method)));
  if (ok) return next();
  try { require('../routes/audit-log').audit(dealer.id, 'dealer_scope_refused', 'dealer', String(dealer.dealer_id || ''), { method: req.method, path: `/api${p}`.slice(0, 200) }); } catch (_) { /* never blocks */ }
  return refuse(res);
}
/** Mount on '/uploads': dealers get files only through /api/dealer-portal/documents (ownership checked there). */
function uploadsFirewall(req, res, next) { return dealerOf(req) ? refuse(res) : next(); }

module.exports = { apiFirewall, uploadsFirewall, DEALER_TIERS };
