'use strict';

/**
 * Create / reset one TEST account per panel (config/panels.js) on a DEVELOPMENT database, all with the same test
 * password, and reset admin@technopac.com to that password. For local testing only (owner request, 24 Oct 2026).
 *
 *   node scripts/create-test-accounts.js            (uses DATABASE_PATH / DB_PATH from .env, else db/technopac.db)
 *
 * Safety: refuses to run when NODE_ENV=production; makes a full backup in db/backups/ first; never deletes anyone;
 * re-running only resets the same test accounts. Test accounts are in Karnataka, have no MFA and no forced password
 * change, and are clearly named "TEST ...". Remove them (or deactivate them in Users) before any real go-live.
 */

const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const { PANELS } = require('../config/panels');

const ROOT = path.join(__dirname, '..');
try { process.loadEnvFile(path.join(ROOT, '.env')); } catch (_) { /* no .env */ }
// 25 Nov 2026: a hosted DEMO site (DEMO_SITE=1, scripts/demo-site-start.js) runs in production mode on its own demo
// database and may create the test accounts; a real production database never sets DEMO_SITE.
if (String(process.env.NODE_ENV || '').toLowerCase() === 'production' && process.env.DEMO_SITE !== '1') {
  console.error('Refusing to run: NODE_ENV is production. Test accounts are for development only.');
  process.exit(1);
}

// A hosted demo sets its own password (TEST_ACCOUNTS_PASSWORD) so the published local one does not open it.
const TEST_PASSWORD = process.env.TEST_ACCOUNTS_PASSWORD && String(process.env.TEST_ACCOUNTS_PASSWORD).length >= 8 ? String(process.env.TEST_ACCOUNTS_PASSWORD) : 'Test@1234';
const STATE = 'Karnataka';
const DB_PATH = path.resolve(process.env.DATABASE_PATH || process.env.DB_PATH || path.join(ROOT, 'db', 'technopac.db'));

// tier -> [role, access scope], from the role templates in services/rbac-discount-engine.js (Sales Manager uses the
// team scope so the test Sales Engineer below is their team).
const DEFAULTS = {
  super_admin: ['admin', 'all_india'], crm_admin: ['staff', 'all_india'], sales_head: ['staff', 'all_india'],
  state_head: ['staff', 'state_wise'], branch_head: ['staff', 'branch_wise'], sales_manager: ['staff', 'team_wise'],
  sales_engineer: ['staff', 'self_leads_only'], inside_sales: ['staff', 'state_wise'], service_manager: ['staff', 'state_wise'],
  service_engineer: ['staff', 'self_leads_only'], support: ['staff', 'state_wise'], amc_coordinator: ['staff', 'all_india'],
  production: ['staff', 'all_india'], purchase_stores: ['staff', 'all_india'], accounts: ['staff', 'all_india'],
  marketing_manager: ['staff', 'all_india'], hr_admin: ['staff', 'all_india'], dealer: ['staff', 'self_leads_only'],
};

// Extra logins beyond one per panel: a second Production user (Production Head) approves technical change requests and a
// second Purchase user (Purchase Head) approves purchase requests and orders, which their requester never can; same
// panel addresses.
const EXTRA = [{ slug: 'production', key: 'productionhead', label: 'Production Head', tier: 'production' }, { slug: 'purchase', key: 'purchasehead', label: 'Purchase Head', tier: 'purchase_stores' },
  { slug: 'marketing', key: 'marketingexec', label: 'Marketing Executive', tier: 'sub_marketer' }];

async function main() {
  if (!fs.existsSync(DB_PATH)) { console.error(`Database not found: ${DB_PATH}`); process.exit(1); }
  const db = new Database(DB_PATH);
  db.pragma('busy_timeout = 10000');

  // 1. Backup first.
  const backupDir = path.join(path.dirname(DB_PATH), 'backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const backupFile = path.join(backupDir, `before-test-accounts-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
  await db.backup(backupFile);
  console.log(`Backup written: ${backupFile}`);

  const hash = bcrypt.hashSync(TEST_PASSWORD, 10);
  const now = Date.now();
  const branch = db.prepare('SELECT id FROM branches WHERE lower(trim(branch_name)) = lower(?) LIMIT 1').get(STATE);
  const cols = new Set(db.prepare('PRAGMA table_info(users)').all().map((c) => c.name));
  const has = (c) => cols.has(c);

  const upsert = db.transaction(() => {
    const out = [];
    const list = [...Object.entries(PANELS).map(([slug, panel]) => ({ slug, key: slug, label: panel.label, tier: panel.tiers[0] })), ...EXTRA];
    for (const { slug, key, label, tier } of list) {
      const [role, scope] = DEFAULTS[tier] || ['staff', 'self_leads_only'];
      const email = `${key}@technopac.test`;
      const name = `TEST ${label}`;
      const code = `TEST-${key.toUpperCase()}`;
      const existing = db.prepare('SELECT id FROM users WHERE lower(trim(email)) = ?').get(email);
      if (existing) {
        db.prepare(`UPDATE users SET name = ?, password_hash = ?, role = ?, tier = ?, access_scope = ?, state = ?, branch = ?, is_active = 1,
          must_change_password = 0${has('mfa_required') ? ', mfa_required = 0' : ''}${has('account_status') ? ", account_status = 'active'" : ''}${has('branch_id') ? ', branch_id = ?' : ''} WHERE id = ?`)
          .run(...[name, hash, role, tier, scope, STATE, STATE, ...(has('branch_id') ? [branch ? branch.id : null] : []), existing.id]);
        out.push({ slug, email, id: existing.id, action: 'reset' });
      } else {
        const fields = ['name', 'email', 'password_hash', 'role', 'tier', 'access_scope', 'state', 'branch', 'is_active', 'must_change_password', 'created_at'];
        const values = [name, email, hash, role, tier, scope, STATE, STATE, 1, 0, now];
        if (has('employee_code') && !db.prepare('SELECT id FROM users WHERE upper(trim(employee_code)) = ?').get(code)) { fields.push('employee_code'); values.push(code); }
        if (has('branch_id')) { fields.push('branch_id'); values.push(branch ? branch.id : null); }
        if (has('mfa_required')) { fields.push('mfa_required'); values.push(0); }
        if (has('account_status')) { fields.push('account_status'); values.push('active'); }
        const id = db.prepare(`INSERT INTO users (${fields.join(', ')}) VALUES (${fields.map(() => '?').join(', ')})`).run(...values).lastInsertRowid;
        out.push({ slug, email, id, action: 'created' });
      }
    }
    // A dealer login must belong to an active dealership (middleware/auth.js dealerAccessBlock): link the test dealer.
    const dealerAcc = out.find((x) => x.slug === 'dealer');
    if (dealerAcc && has('dealer_id')) {
      const dCols = new Set(db.prepare('PRAGMA table_info(dealers)').all().map((c) => c.name));
      if (dCols.size) {
        if (!db.prepare("SELECT id FROM dealers WHERE id = 'DLR-TEST-01'").get()) {
          const row = { id: 'DLR-TEST-01', name: 'TEST Dealer (test account)', type: 'dealer', status: 'active', state: STATE, branch: STATE, created_at: now };
          const keys = Object.keys(row).filter((k) => dCols.has(k));
          db.prepare(`INSERT INTO dealers (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`).run(...keys.map((k) => row[k]));
        } else db.prepare("UPDATE dealers SET status = 'active' WHERE id = 'DLR-TEST-01'").run();
        db.prepare("UPDATE users SET dealer_id = 'DLR-TEST-01' WHERE id = ?").run(dealerAcc.id);
      }
    }
    // The test Sales Engineer reports to the test Sales Manager (team scope).
    const sm = out.find((x) => x.slug === 'salesmanager'); const se = out.find((x) => x.slug === 'salesengineer');
    if (sm && se && has('manager_id')) db.prepare('UPDATE users SET manager_id = ? WHERE id = ?').run(sm.id, se.id);
    // 1 Dec 2026: base city (nearest-salesman assignment) and languages (language hand-over), only when blank.
    if (se && has('base_city')) db.prepare("UPDATE users SET base_city = 'Bengaluru' WHERE id = ? AND COALESCE(trim(base_city), '') = ''").run(se.id);
    if (se && has('languages')) db.prepare("UPDATE users SET languages = 'English, Hindi, Kannada' WHERE id = ? AND COALESCE(trim(languages), '') = ''").run(se.id);
    // Old admin login: same test password, active, no forced change.
    const admin = db.prepare("SELECT id FROM users WHERE lower(trim(email)) = 'admin@technopac.com'").get();
    if (admin) {
      db.prepare(`UPDATE users SET password_hash = ?, is_active = 1, must_change_password = 0${has('mfa_required') ? ', mfa_required = 0' : ''}${has('account_status') ? ", account_status = 'active'" : ''} WHERE id = ?`).run(hash, admin.id);
      out.push({ slug: 'superadmin', email: 'admin@technopac.com', id: admin.id, action: 'password reset' });
    }
    try {
      db.prepare('INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(admin ? admin.id : null, 'test_accounts_provisioned', 'user', 'test-accounts', JSON.stringify({ accounts: out.map((x) => ({ email: x.email, action: x.action })), backup: path.basename(backupFile) }), now);
    } catch (_) { /* audit table optional */ }
    return out;
  });

  const done = upsert();
  db.close();
  console.log(`\nTest password for every account below: ${TEST_PASSWORD}\n`);
  for (const r of done) console.log(`  ${r.action.padEnd(15)} ${r.email.padEnd(34)} -> http://localhost:${process.env.PORT || 5000}/${r.slug}`);
  console.log('\nTo undo everything: stop the server, then copy the backup above over the database file.');
}

main().catch((e) => { console.error('Failed:', e.message); process.exit(1); });
