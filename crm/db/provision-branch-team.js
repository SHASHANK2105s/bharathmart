// One-time local setup helper for Technopac's five-branch pilot team.
// Usage (PowerShell): $env:TP_CRM_INITIAL_PASSWORD='temporary-password'; node db/provision-branch-team.js
const bcrypt = require('bcryptjs');
const db = require('./index');
const { BRANCH_STATES } = require('../config/organization');

const password = process.env.TP_CRM_INITIAL_PASSWORD;
if (!password || password.length < 12) {
  throw new Error('Set TP_CRM_INITIAL_PASSWORD to a temporary password of at least 12 characters before running this script.');
}

let created = 0;
let skipped = 0;
const hash = bcrypt.hashSync(password, 10);

for (const state of BRANCH_STATES) {
  const slug = state.toLowerCase().replace(/\s+/g, '.');
  const accounts = [
    { name: `${state} Branch Head`, email: `branch.${slug}@technopac.com`, tier: 'branch_head', access_scope: 'branch_wise' },
    { name: `${state} Sales Engineer`, email: `sales.${slug}@technopac.com`, tier: 'sales_engineer', access_scope: 'self_leads_only' },
  ];
  for (const account of accounts) {
    if (db.prepare('SELECT id FROM users WHERE email = ?').get(account.email)) { skipped++; continue; }
    const result = db.prepare(`
      INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at)
      VALUES (?, ?, ?, 'staff', ?, ?, ?, ?, 1, 1, ?)
    `).run(account.name, account.email, hash, account.tier, account.access_scope, state, state, Date.now());
    db.prepare(`INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details, created_at)
      VALUES (NULL, 'provisioned', 'user', ?, ?, ?)`)
      .run(String(result.lastInsertRowid), JSON.stringify({ email: account.email, state, tier: account.tier }), Date.now());
    created++;
  }
}

console.log(`Branch team ready: ${created} accounts created, ${skipped} existing accounts left unchanged.`);
