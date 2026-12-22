const db = require('./db');
const P = (l, v) => console.log('\n--- ' + l + ' ---\n' + JSON.stringify(v, null, 1));

P('row counts', ['users', 'leads', 'quotations', 'orders', 'service_complaints', 'amc', 'attendance', 'notifications', 'tasks', 'dealers', 'pilot_feedback', 'branches', 'audit_logs']
  .map((t) => `${t}=${db.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c}`).join('  '));

P('branch_id integrity', ['users', 'leads', 'service_complaints', 'dealers', 'pilot_feedback'].map((t) => {
  const r = db.prepare(`SELECT COUNT(*) total, SUM(branch_id IS NOT NULL) with_bid FROM ${t}`).get();
  return `${t}: ${r.with_bid}/${r.total}`;
}));

// No user may hold a branch_id that points at a row which does not exist.
P('orphan branch_id references (must be 0)',
  ['users', 'leads', 'service_complaints', 'dealers', 'pilot_feedback'].map((t) => {
    const c = db.prepare(`SELECT COUNT(*) c FROM ${t} x WHERE x.branch_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM branches b WHERE b.id = x.branch_id)`).get().c;
    return `${t}=${c}`;
  }));

// A branch_wise user with an unresolvable branch must have NO branch_id (deny, not over-scope).
P('branch_wise users and their resolved branch', db.prepare(`
  SELECT u.id, u.name, u.branch, u.branch_id, b.branch_name AS resolved
    FROM users u LEFT JOIN branches b ON b.id = u.branch_id
   WHERE u.access_scope = 'branch_wise' ORDER BY u.id`).all());

P('branch_wise users with NO branch (must be 0 for active users)',
  db.prepare(`SELECT COUNT(*) c FROM users WHERE access_scope='branch_wise' AND is_active=1 AND branch_id IS NULL`).get().c);

P('branch_heads (tier) mapped to a branch', db.prepare(`
  SELECT u.id, u.name, u.tier, u.access_scope, u.branch, b.branch_name AS resolved_branch
    FROM users u LEFT JOIN branches b ON b.id = u.branch_id
   WHERE u.tier IN ('branch_head','state_head') ORDER BY u.id`).all());

P('leads per branch', db.prepare(`
  SELECT b.id, b.branch_name, b.state,
    (SELECT COUNT(*) FROM leads l WHERE l.branch_id=b.id) leads,
    (SELECT COUNT(*) FROM service_complaints c WHERE c.branch_id=b.id) complaints
  FROM branches b ORDER BY b.id`).all());

P('leads with no branch (expected: outside operating structure only)', db.prepare(
  "SELECT id, state, branch FROM leads WHERE branch_id IS NULL ORDER BY id").all().map((r) => `${r.id}/${r.state}`));
