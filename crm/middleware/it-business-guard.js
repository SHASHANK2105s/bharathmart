'use strict';

/**
 * 19 Dec 2026 (owner decision, cross-panel finding X2): the IT Administrator (tier crm_admin) runs the system - users,
 * health, logs, backups, integrations, dealer logins - but does not read the business: enquiries, customers' contact
 * details, quotations, orders and their values, payments, dealer business or business exports. Before this the
 * permission matrix could still open /api/leads (every enquiry) and /api/orders (values). The IT screen never uses these
 * addresses (it calls /api/it-admin, /api/auth, /api/pilot-feedback, /api/se-control, /api/resources). Minimum
 * diagnostics for a record are on GET /api/it-admin/record-check/:id (technical fields only).
 *
 * Mounted on '/api' (server.js). It reads the signed-in user itself, so it also covers routers mounted before the shared
 * requireAuth (order confirmations). Every refusal is audited. The Super Admin is never affected.
 */
const jwt = require('jsonwebtoken');
const db = require('../db');
const { SECRET } = require('./auth');

const BUSINESS = [
  /^\/leads(\/|$)/, /^\/tasks(\/|$)/, /^\/quotations(\/|$)/, /^\/quotation-approvals(\/|$)/, /^\/orders(\/|$)/, /^\/order-confirmations(\/|$)/,
  /^\/enquiry-desk(\/|$)/, /^\/first-contact(\/|$)/, /^\/approvals(\/|$)/, /^\/commercial-exceptions(\/|$)/, /^\/accounts(\/|$)/, /^\/accounts-panel(\/|$)/,
  /^\/collections(\/|$)/, /^\/finance(\/|$)/, /^\/reports(\/|$)/, /^\/dealers(\/|$)/, /^\/dealer-admin(\/|$)/, /^\/state-panel(\/|$)/, /^\/sh-enquiry(\/|$)/, /^\/sales-handover(\/|$)/,
  /^\/customers?(\/|$)/, /^\/requirements(\/|$)/, /^\/saved-views(\/|$)/, /^\/state-head\//, /^\/sales-manager(\/|$)/, /^\/se-workboard(\/|$)/,
  /^\/po-issues(\/|$)/, /^\/incentive-payouts(\/|$)/, /^\/amc(\/|$)/, /^\/service-complaints(\/|$)/, /^\/service-estimates(\/|$)/, /^\/spare-discounts(\/|$)/,
  // Business exports (CSV / Tally). Backups stay on /api/it-admin/backups (and /api/export/backup* is Super Admin only).
  /^\/export\/(?!backup)/,
];

function userOf(req) {
  if (req.user) return req.user;
  const token = req.cookies && req.cookies.tp_token; if (!token) return null;
  try { const d = jwt.verify(token, SECRET); return db.prepare('SELECT id, tier FROM users WHERE id = ?').get(d.id) || null; } catch (_) { return null; }
}

function itBusinessGuard(req, res, next) {
  const p = req.path;
  if (!BUSINESS.some((re) => re.test(p))) return next(); // cheap path test first; the user is read only for business paths
  const u = userOf(req);
  if (!u || u.tier !== 'crm_admin') return next();
  try { require('../routes/audit-log').audit(u.id, 'it_business_data_refused', 'system', 'api', { method: req.method, path: `/api${p}`.slice(0, 200) }); } catch (_) { /* never blocks */ }
  return res.status(403).json({ error: 'The IT Administrator works on the system, not on business records (enquiries, quotations, orders, payments). Use IT Admin › record check for technical diagnostics.', code: 'IT_NO_BUSINESS_DATA' });
}

module.exports = { itBusinessGuard, BUSINESS };
