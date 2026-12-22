'use strict';

// State Head Enquiries API (services/state-head-enquiries.js). Behind requireAuth + requirePasswordChanged (server.js).
// View needs the Enquiries view right; export uses the same gate as /api/export/leads.csv; setting a priority needs
// the Enquiries edit right. The service forces a State Head to their own state.
const express = require('express');
const { requireModulePermission } = require('../middleware/auth');
const { requireExportAccess, csvEscape } = require('./export');
const { audit } = require('./audit-log');
const { buildEnquiries, exportRows, setPriority } = require('../services/state-head-enquiries');

const router = express.Router();
const fail = (res, e, what) => {
  if (e.status) return res.status(e.status).json({ error: e.message });
  console.error('[state-head-enquiries]', e.message);
  return res.status(500).json({ error: `Could not ${what}` });
};

router.get('/', requireModulePermission('enquiries_leads', 'V'), (req, res) => {
  try { res.json(buildEnquiries(req.user, req.query)); } catch (e) { fail(res, e, 'load the enquiries'); }
});

router.get('/export.csv', requireModulePermission('enquiries_leads', 'V'), requireExportAccess('enquiries_leads'), (req, res) => {
  try {
    const out = exportRows(req.user, req.query);
    const cols = ['Enquiry ID', 'Created', 'Customer', 'Contact', 'Phone', 'Product Interest', 'Source', 'Branch', 'Status', 'Stage', 'Assigned To', 'Last Activity', 'Next Follow-up', 'Priority'];
    const lines = [cols.join(',')].concat(out.rows.map((r) => cols.map((c) => csvEscape(r[c])).join(',')));
    audit(req.user.id, 'enquiries_exported', 'lead', 'state-head-enquiries', { state: out.state, from: out.from, to: out.to, rows: out.rows.length });
    const safeState = String(out.state || 'state').replace(/[^A-Za-z0-9]+/g, '-');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="enquiries-${safeState}-${out.from}-to-${out.to}.csv"`);
    res.send(lines.join('\n'));
  } catch (e) { fail(res, e, 'export the enquiries'); }
});

router.patch('/:id/priority', requireModulePermission('enquiries_leads', 'E'), (req, res) => {
  try {
    const r = setPriority(req.user, req.params.id, req.body && req.body.priority, req.query.state);
    audit(req.user.id, 'enquiry_priority_set', 'lead', r.id, { previous: r.previous, priority: r.priority });
    res.json(r);
  } catch (e) { fail(res, e, 'set the priority'); }
});

// 3 Dec 2026 (owner, State Head review): enquiries without a customer city are updated by the person handling them. The
// State Head (and Branch Head / Sales Manager) sees how many there are and can remind the owners (bell notice listing
// their enquiries); unassigned ones are reported so they can be routed first.
function missingCity(user, q) {
  const db = require('../db');
  const { resolveState, scopeLeads } = require('../services/state-head-dashboard');
  const state = resolveState(user, q.state, { team: true });
  const leads = scopeLeads(user, state).filter((l) => { const c = String(l.city || '').trim(); return !c || c.toLowerCase() === String(l.state || state || '').trim().toLowerCase(); });
  const names = new Map(db.prepare('SELECT id, name FROM users').all().map((u) => [u.id, u.name]));
  const byOwner = new Map();
  for (const l of leads) { const k = l.owner_id || 0; const v = byOwner.get(k) || []; v.push(l.id); byOwner.set(k, v); }
  return { state, total: leads.length, owners: [...byOwner.entries()].map(([id, ids]) => ({ owner_id: id || null, owner: id ? (names.get(id) || `User ${id}`) : 'Unassigned', enquiries: ids })) };
}
const STATE_TIERS = ['state_head', 'branch_head', 'sales_manager', 'super_admin'];
router.get('/missing-city', requireModulePermission('enquiries_leads', 'V'), (req, res) => {
  if (!STATE_TIERS.includes(req.user.tier) && req.user.role !== 'admin') return res.status(403).json({ error: 'Not available for your role' });
  try { res.json(missingCity(req.user, req.query)); } catch (e) { fail(res, e, 'count the enquiries without a city'); }
});
router.post('/missing-city/remind', requireModulePermission('enquiries_leads', 'V'), (req, res) => {
  if (!STATE_TIERS.includes(req.user.tier) && req.user.role !== 'admin') return res.status(403).json({ error: 'Not available for your role' });
  try {
    const m = missingCity(req.user, req.query);
    const { insertNotification } = require('./notifications');
    const now = Date.now(); let told = 0;
    for (const o of m.owners) {
      if (!o.owner_id || Number(o.owner_id) === Number(req.user.id)) continue;
      insertNotification('missing_city_reminder', 0, { entity_id: `city:${o.owner_id}:${now}`, user_id: o.owner_id, lead_id: o.enquiries[0],
        title: `Add the customer city on ${o.enquiries.length} enquir${o.enquiries.length === 1 ? 'y' : 'ies'}`,
        message: `${req.user.name || 'Your State Head'} asks you to add the customer's city (open the enquiry - "City missing" box): ${o.enquiries.slice(0, 12).join(', ')}${o.enquiries.length > 12 ? ' ...' : ''}` });
      told += 1;
    }
    audit(req.user.id, 'missing_city_reminder_sent', 'lead', 'missing-city', { state: m.state, total: m.total, owners_told: told });
    const unassigned = (m.owners.find((o) => !o.owner_id) || { enquiries: [] }).enquiries.length;
    res.json({ ok: true, total: m.total, owners_told: told, unassigned });
  } catch (e) { fail(res, e, 'send the reminders'); }
});

module.exports = router;
