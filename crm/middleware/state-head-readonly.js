'use strict';
/**
 * State Head read-only guard (3 Dec 2026, owner's State Head requirements: "customer details and enquiry history in
 * read-only mode"; "enforce the restrictions on the backend/API as well"). A State Head may read every enquiry, customer
 * and follow-up of the state, but may not change them through /api/leads/... or /api/tasks/... - whatever the screen or
 * a hand-typed request does. Two writes stay with the permission matrix so the Super Admin can still grant them to a
 * named person: assigning an enquiry (lead_assignment) and moving its stage (enquiry_stage_change). Everything the
 * State Head does instead goes through /api/supervision (remarks, delay flags, update / corrective-action requests) and
 * /api/escalation-requests.
 */
const READ = new Set(['GET', 'HEAD', 'OPTIONS']);
const MESSAGE = 'The State Head monitors enquiries, customers and follow-ups (read only). Use Supervision to add a remark, flag a delay or ask the Branch Head for an update, or raise an escalation.';

function stateHeadReadOnly(req, res, next) {
  const u = req.user;
  if (!u || u.tier !== 'state_head' || READ.has(req.method)) return next();
  // Mounted at /api/leads: req.path is what follows it. The two routes below check their own permission.
  if (req.method === 'POST' && /^\/[^/]+\/assign\/?$/.test(req.path)) return next(); // lead_assignment
  if (req.method === 'PATCH' && /^\/[^/]+\/?$/.test(req.path) && req.baseUrl === '/api/leads') return next(); // enquiry_stage_change
  if (req.method === 'POST' && /^\/[^/]+\/activity\/?$/.test(req.path) && (req.body || {}).event_type === 'viewed') return next(); // a view is a read
  return res.status(403).json({ error: MESSAGE, code: 'state_head_read_only' });
}

module.exports = { stateHeadReadOnly };
