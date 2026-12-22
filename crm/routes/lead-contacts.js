'use strict';
/**
 * Contact persons on an enquiry (services/lead-contacts.js), mounted at /api/leads/:leadId/contacts.
 *   GET     list           enquiry view permission + the enquiry in the user's scope
 *   POST    add            enquiry create or edit permission + scope
 *   PATCH   /:id edit      enquiry edit permission + scope
 *   DELETE  /:id remove    enquiry edit permission + scope (the row is kept, marked removed)
 * Every change is audited and shown on the enquiry's activity.
 */
const express = require('express');
const db = require('../db');
const { requireModulePermission } = require('../middleware/auth');
const contacts = require('../services/lead-contacts');
const { requireControlCentreContext } = require('../services/rbac-discount-engine');

const router = express.Router({ mergeParams: true });
router.use(requireControlCentreContext({ enquiries_leads: 'sales.customers' }));

function audit(userId, action, entityId, details) {
  try { db.prepare('INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(userId, action, 'lead', entityId, JSON.stringify(details), Date.now()); } catch (_) { /* audit is best effort */ }
}
function activity(leadId, userId, notes) {
  try { require('../services/lead-activity').recordLeadActivity({ leadId, eventType: 'contact_person_updated', userId, channel: 'CRM', notes }); } catch (_) { /* optional */ }
}
function leadFor(req, res) {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.leadId);
  if (!lead) { res.status(404).json({ error: 'Lead not found' }); return null; }
  const { isLeadVisible } = require('./leads');
  if (!isLeadVisible(lead, req.user)) { res.status(403).json({ error: 'This lead is outside your access scope' }); return null; }
  return lead;
}
const send = (res, fn) => {
  try { return fn(); } catch (e) {
    if (e && e.status) return res.status(e.status).json({ error: e.message });
    throw e;
  }
};

router.get('/', requireModulePermission('enquiries_leads', 'V'), (req, res) => {
  const lead = leadFor(req, res); if (!lead) return;
  res.json({ contacts: contacts.list(lead.id), max: contacts.MAX_PER_LEAD });
});

router.post('/', requireModulePermission('enquiries_leads', ['C', 'E']), (req, res) => send(res, () => {
  const lead = leadFor(req, res); if (!lead) return;
  const c = contacts.add(lead.id, req.body, req.user);
  audit(req.user.id, 'lead_contact_added', lead.id, { contact_id: c.id, name: c.name, role: c.role });
  activity(lead.id, req.user.id, `Contact person added: ${c.name}${c.role ? ` (${c.role})` : ''}`);
  res.status(201).json(c);
}));

router.patch('/:id', requireModulePermission('enquiries_leads', 'E'), (req, res) => send(res, () => {
  const lead = leadFor(req, res); if (!lead) return;
  const { before, after } = contacts.update(lead.id, Number(req.params.id), req.body, req.user);
  const changed = ['name', 'role', 'phone', 'email', 'notes'].filter((k) => (before[k] || null) !== (after[k] || null));
  audit(req.user.id, 'lead_contact_updated', lead.id, { contact_id: after.id, changed });
  activity(lead.id, req.user.id, `Contact person updated: ${after.name}`);
  res.json(after);
}));

router.delete('/:id', requireModulePermission('enquiries_leads', 'E'), (req, res) => send(res, () => {
  const lead = leadFor(req, res); if (!lead) return;
  const row = contacts.remove(lead.id, Number(req.params.id), req.user);
  audit(req.user.id, 'lead_contact_removed', lead.id, { contact_id: row.id, name: row.name });
  activity(lead.id, req.user.id, `Contact person removed: ${row.name}`);
  res.json({ ok: true });
}));

module.exports = router;
