'use strict';
/**
 * Close requests (21 Dec 2026, owner rule "do not automatically close enquiries"; Sales Engineer audit decision D3).
 * After the set number of unanswered calls in a row (assignment rules, default 6) the CRM no longer closes an enquiry by
 * itself: it prepares a close request. The State Head of the enquiry's state (or the Super Admin) chooses:
 *   Close      -> lost, "not reachable", open call-backs cancelled (the same close as before, now a person's decision);
 *   Keep open  -> the count starts again, so a new request comes only after another full round of tries.
 * Both need a reason and are audited. The State Head read-only guard covers /api/leads; this is its own decision route.
 */
const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { audit } = require('./audit-log');

const router = express.Router();
router.use(requireAuth);

const isSa = (u) => u.tier === 'super_admin' || u.role === 'admin';
function mayDecide(u, lead) {
  if (isSa(u)) return true;
  return u.tier === 'state_head' && !!u.state && String(u.state).trim().toLowerCase() === String(lead.state || '').trim().toLowerCase();
}

router.get('/', (req, res) => {
  const u = req.user;
  if (!isSa(u) && u.tier !== 'state_head') return res.status(403).json({ error: 'Only the State Head or the Super Admin decides close requests.' });
  try { require('./leads').ensureCloseRequestCols(); } catch (_) { /* columns added on first use */ }
  const rows = db.prepare(`SELECT l.id, l.name, l.company, l.state, l.city, l.product, l.close_proposed_at, l.close_proposed_count, l.no_connect_count, u.name AS owner_name
    FROM leads l LEFT JOIN users u ON u.id = l.owner_id
    WHERE l.close_proposed_at IS NOT NULL AND COALESCE(l.status,'new') NOT IN ('won','lost') ORDER BY l.close_proposed_at`).all()
    .filter((l) => mayDecide(u, l));
  res.json({ requests: rows });
});

router.post('/:leadId', (req, res) => {
  const u = req.user;
  const decision = String((req.body || {}).decision || '');
  const reason = String((req.body || {}).reason || '').replace(/[<>]/g, '').trim().slice(0, 500);
  if (!['close', 'keep'].includes(decision)) return res.status(400).json({ error: 'Choose Close or Keep open.' });
  if (reason.length < 5) return res.status(400).json({ error: 'Give a reason (at least 5 characters).' });
  const leads = require('./leads'); leads.ensureCloseRequestCols();
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.leadId);
  if (!lead) return res.status(404).json({ error: 'Enquiry not found.' });
  if (!mayDecide(u, lead)) return res.status(403).json({ error: 'Only the State Head of this state or the Super Admin decides this close request.' });
  if (!lead.close_proposed_at || ['won', 'lost'].includes(lead.status)) return res.status(409).json({ error: 'There is no open close request for this enquiry.' });
  const now = Date.now();
  const out = db.transaction(() => {
    const fresh = db.prepare('SELECT * FROM leads WHERE id = ? AND close_proposed_at IS NOT NULL').get(lead.id);
    if (!fresh || ['won', 'lost'].includes(fresh.status)) return null; // decided at the same moment by someone else
    const count = Number(fresh.no_connect_count) || Number(fresh.close_proposed_count) || 0;
    if (decision === 'close') {
      leads.closeNotReachable(fresh, u.id, count, 'not_reachable', now, fresh.status, 'state_head_decision');
      db.prepare('UPDATE leads SET close_proposed_at = NULL WHERE id = ?').run(fresh.id);
    } else {
      db.prepare('UPDATE leads SET close_proposed_at = NULL, close_kept_at = ?, no_connect_count = 0 WHERE id = ?').run(now, fresh.id);
      db.prepare("INSERT INTO lead_actions (lead_id, user_id, type, notes, created_at) VALUES (?,?,'note',?,?)").run(fresh.id, u.id, `Close request: kept open. ${reason}`, now);
    }
    audit(u.id, 'lead_close_request_decided', 'lead', fresh.id, { decision, reason, unanswered_in_a_row: count });
    return { decision, status: db.prepare('SELECT status FROM leads WHERE id = ?').get(fresh.id).status };
  })();
  if (!out) return res.status(409).json({ error: 'This close request was already decided.' });
  return res.json({ ok: true, ...out });
});

module.exports = router;
