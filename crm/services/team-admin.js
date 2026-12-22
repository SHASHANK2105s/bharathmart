'use strict';
/**
 * State Head / Branch Head team administration (4 Dec 2026, owner's testing sheet: "the State Head, like the Super Admin,
 * can add a user and set incentives; all the same for the Branch Head").
 *
 * Kept narrow on purpose - the Super Admin's Users screen stays the full tool:
 *   - add a team member: the State Head adds Sales Engineers and Branch Heads of the OWN state; the Branch Head adds Sales
 *     Engineers of the OWN branch. State / branch are forced from the manager's own record (never taken from the form),
 *     the account must change its password on first sign-in, the Super Admin is told, and it is audited. No other role,
 *     no discount limit, no approval limit, no permission changes.
 *   - set an incentive for a month: a team member in scope gets one incentive scheme per month (per order won, a fixed
 *     amount when the month's target is met, or a % of the month's sales), with an optional target and a note. The person
 *     is told. It is a record for payroll / Accounts - nothing is paid from here.
 */
const bcrypt = require('bcryptjs');
const db = require('../db');

const fail = (status, message) => { const e = new Error(message); e.status = status; throw e; };
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const MANAGERS = ['state_head', 'branch_head'];
// The Super Admin may do the same for every state (management actions are never refused to the Super Admin).
const isSA = (u) => !!u && (u.tier === 'super_admin' || u.role === 'admin');
const ADDABLE = { state_head: ['sales_engineer', 'branch_head'], branch_head: ['sales_engineer'], super_admin: ['sales_engineer', 'branch_head'] };
const TIER_NAME = { sales_engineer: 'Sales Engineer', branch_head: 'Branch Head' };
const BASIS = { per_order: 'Per order won (₹ each)', fixed_on_target: 'Fixed amount when the target is met (₹)', percent_of_sales: '% of the month\'s sales' };

let ready = false;
function ensure() {
  if (ready) return;
  db.exec(`CREATE TABLE IF NOT EXISTS team_incentives (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, month TEXT NOT NULL, basis TEXT NOT NULL, amount REAL NOT NULL,
    target_inr REAL, note TEXT, set_by INTEGER NOT NULL, set_by_tier TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
    UNIQUE(user_id, month));
  CREATE INDEX IF NOT EXISTS idx_team_incentives_month ON team_incentives(month);`);
  ready = true;
}

function me(user) {
  if (isSA(user)) { const r = db.prepare('SELECT id, name FROM users WHERE id = ?').get(user.id) || {}; return { id: user.id, name: r.name || user.name || 'Super Admin', tier: 'super_admin', state: null, sa: true }; }
  if (!user || !MANAGERS.includes(user.tier)) fail(403, 'Only the State Head or the Branch Head manages the team here');
  const r = db.prepare('SELECT u.id, u.name, u.tier, u.state, u.branch, u.branch_id, b.branch_name FROM users u LEFT JOIN branches b ON b.id = u.branch_id WHERE u.id = ?').get(user.id);
  if (!r || !r.state) fail(400, 'Your account has no state yet - ask the Super Admin to set it');
  return r;
}
function inScope(mgr, u) {
  if (mgr.sa) return !!u && ['sales_engineer', 'branch_head'].includes(u.tier);
  if (!u || !same(u.state, mgr.state)) return false;
  if (mgr.tier === 'state_head') return ['sales_engineer', 'branch_head'].includes(u.tier);
  return u.tier === 'sales_engineer' && ((mgr.branch_id != null && Number(u.branch_id) === Number(mgr.branch_id)) || (!!mgr.branch && same(u.branch, mgr.branch)));
}
function team(mgr) {
  return db.prepare("SELECT id, name, email, tier, state, branch, branch_id, is_active FROM users WHERE tier IN ('sales_engineer', 'branch_head')").all().filter((u) => inScope(mgr, u));
}
function branchesOf(mgr) {
  if (mgr.sa) return db.prepare('SELECT id, branch_name AS name, state FROM branches WHERE is_active = 1 ORDER BY state, branch_name').all().map((b) => ({ id: b.id, name: b.name, state: b.state }));
  if (mgr.tier === 'branch_head') return [{ id: mgr.branch_id, name: mgr.branch_name || mgr.branch || mgr.state }];
  return db.prepare('SELECT id, branch_name AS name, state FROM branches WHERE is_active = 1').all().filter((b) => same(b.state, mgr.state)).map((b) => ({ id: b.id, name: b.name }));
}
function nextEmployeeCode() {
  let max = 1000;
  for (const r of db.prepare("SELECT employee_code FROM users WHERE employee_code IS NOT NULL AND TRIM(employee_code) != ''").all()) {
    const m = String(r.employee_code).match(/(\d+)/); if (m) max = Math.max(max, parseInt(m[1], 10) || 0);
  }
  return `EMP-${String(max + 1).padStart(4, '0')}`;
}
function audit(actorId, action, entityId, details) {
  try { db.prepare('INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(actorId, action, 'user', String(entityId), JSON.stringify(details), Date.now()); } catch (_) { /* audit optional */ }
}
function ring(userIds, title, message, key) {
  try {
    const { insertNotification } = require('../routes/notifications'); const now = Date.now();
    [...new Set(userIds.map(Number))].forEach((uid) => insertNotification('supervision_request', 0, { entity_id: `${key}:${uid}:${now}`, user_id: uid, title, message }));
  } catch (_) { /* best effort */ }
}
const thisMonth = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 7);

/** What the manager may do + the team with this month's incentive. */
function overview(user, q = {}) {
  ensure();
  const mgr = me(user);
  const month = /^\d{4}-\d{2}$/.test(String(q.month || '')) ? q.month : thisMonth();
  const inc = new Map(db.prepare('SELECT * FROM team_incentives WHERE month = ?').all(month).map((r) => [r.user_id, r]));
  const nameOf = (id) => (db.prepare('SELECT name FROM users WHERE id = ?').get(id) || {}).name || '';
  return {
    month, can_add: ADDABLE[mgr.tier].map((t) => ({ tier: t, label: TIER_NAME[t] })), branches: branchesOf(mgr), basis: BASIS,
    scope: mgr.sa ? 'all states' : mgr.tier === 'branch_head' ? `${mgr.branch_name || mgr.branch || mgr.state} branch` : mgr.state,
    members: team(mgr).sort((a, b) => a.name.localeCompare(b.name)).map((u) => {
      const i = inc.get(u.id);
      return { id: u.id, name: u.name, email: u.email, tier: u.tier, tier_label: TIER_NAME[u.tier] || u.tier, branch: u.branch || '', active: !!u.is_active,
        incentive: i ? { basis: i.basis, basis_label: BASIS[i.basis], amount: i.amount, target_inr: i.target_inr, note: i.note, set_by: nameOf(i.set_by), updated_at: i.updated_at } : null };
    }),
  };
}

/** Add a Sales Engineer (or, for the State Head, a Branch Head) to the own state / branch. */
function addMember(user, b = {}) {
  const mgr = me(user);
  if (!TIER_NAME[b.tier]) fail(400, 'Choose the role: Sales Engineer or Branch Head');
  const tier = ADDABLE[mgr.tier].includes(b.tier) ? b.tier : null;
  if (!tier) fail(403, mgr.tier === 'branch_head' ? 'The Branch Head adds Sales Engineers only' : 'The State Head adds Sales Engineers and Branch Heads only');
  const name = String(b.name || '').trim().replace(/[<>]/g, '').slice(0, 80);
  const email = String(b.email || '').trim().toLowerCase();
  const password = String(b.password || '');
  const phone = String(b.phone || '').replace(/[^\d+]/g, '').slice(0, 15) || null;
  if (name.length < 2) fail(400, 'Enter the full name');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Enter a valid e-mail address');
  if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) fail(400, 'The temporary password needs 8+ characters with letters and numbers');
  if (db.prepare('SELECT id FROM users WHERE LOWER(TRIM(email)) = ?').get(email)) fail(409, 'An account with that e-mail already exists');
  // Branch: the Branch Head's own; the State Head picks one of the state's branches (default: the state's first branch).
  let branch = null;
  const list = branchesOf(mgr);
  if (mgr.tier === 'branch_head') branch = list[0];
  else branch = list.find((x) => Number(x.id) === Number(b.branch_id)) || (list.length === 1 ? list[0] : null);
  if (!branch || branch.id == null) fail(400, 'Choose the branch');
  const state = mgr.sa ? branch.state : mgr.state;
  const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  const code = nextEmployeeCode(); const now = Date.now();
  const scope = tier === 'branch_head' ? 'branch_wise' : 'self_leads_only';
  const fields = { name, email, employee_code: code, password_hash: bcrypt.hashSync(password, 10), role: 'staff', tier, access_scope: scope, state, branch: branch.name, branch_id: branch.id,
    department: tier === 'branch_head' ? 'Branch Operations' : 'Sales', designation: TIER_NAME[tier], manager_id: mgr.id, account_status: 'active', is_active: 1, must_change_password: 1, created_at: now };
  if (phone && cols.includes('phone')) fields.phone = phone;
  if (b.base_city && cols.includes('base_city')) fields.base_city = String(b.base_city).trim().replace(/[<>]/g, '').slice(0, 80);
  const keys = Object.keys(fields).filter((k) => cols.includes(k));
  const info = db.prepare(`INSERT INTO users (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`).run(...keys.map((k) => fields[k]));
  const id = Number(info.lastInsertRowid);
  audit(mgr.id, 'created_by_manager', id, { name, email, tier, state, branch: branch.name, by_tier: mgr.tier });
  const admins = db.prepare("SELECT id FROM users WHERE is_active = 1 AND (tier = 'super_admin' OR role = 'admin')").all().map((r) => r.id);
  ring(admins, `New ${TIER_NAME[tier]} added by ${mgr.name}`, `${name} (${email}) was added to ${branch.name}, ${state} by the ${({ branch_head: 'Branch Head', super_admin: 'Super Admin' })[mgr.tier] || 'State Head'}. Review the account in Users if needed.`, `team-add-${id}`);
  return { ok: true, id, name, email, tier, tier_label: TIER_NAME[tier], branch: branch.name, state, employee_code: code, must_change_password: true };
}

/** Set (or replace) one team member's incentive for a month. */
function setIncentive(user, userId, b = {}) {
  ensure();
  const mgr = me(user);
  const u = db.prepare('SELECT id, name, tier, state, branch, branch_id, is_active FROM users WHERE id = ?').get(Number(userId));
  if (!u || !inScope(mgr, u)) fail(403, mgr.tier === 'branch_head' ? 'That person is not a Sales Engineer of your branch' : 'That person is not in your state team');
  if (Number(u.id) === Number(mgr.id)) fail(403, 'You cannot set your own incentive');
  const month = /^\d{4}-\d{2}$/.test(String(b.month || '')) ? b.month : thisMonth();
  if (month < thisMonth()) fail(400, 'Incentives are set for this month or a later one');
  const basis = BASIS[b.basis] ? b.basis : null; if (!basis) fail(400, 'Choose how the incentive is earned');
  const amount = Number(b.amount);
  if (!Number.isFinite(amount) || amount <= 0) fail(400, 'Enter the incentive amount');
  if (basis === 'percent_of_sales' && amount > 20) fail(400, 'A % of sales above 20% is not allowed here - ask the Super Admin');
  if (basis !== 'percent_of_sales' && amount > 1000000) fail(400, 'That amount is too large');
  const target = b.target_inr === '' || b.target_inr == null ? null : Number(b.target_inr);
  if (target != null && (!Number.isFinite(target) || target < 0)) fail(400, 'The target must be a positive amount');
  if (basis === 'fixed_on_target' && !target) fail(400, 'A fixed amount on target needs the target (₹)');
  const note = String(b.note || '').trim().slice(0, 300) || null; const now = Date.now();
  db.prepare(`INSERT INTO team_incentives (user_id, month, basis, amount, target_inr, note, set_by, set_by_tier, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(user_id, month) DO UPDATE SET basis = excluded.basis, amount = excluded.amount, target_inr = excluded.target_inr, note = excluded.note, set_by = excluded.set_by, set_by_tier = excluded.set_by_tier, updated_at = excluded.updated_at`)
    .run(u.id, month, basis, amount, target, note, mgr.id, mgr.tier, now, now);
  audit(mgr.id, 'incentive_set', u.id, { month, basis, amount, target_inr: target, note });
  const what = basis === 'per_order' ? `₹${amount.toLocaleString('en-IN')} per order won` : basis === 'fixed_on_target' ? `₹${amount.toLocaleString('en-IN')} when you reach ₹${Number(target).toLocaleString('en-IN')}` : `${amount}% of your sales`;
  ring([u.id], `Your incentive for ${month}`, `${mgr.name} set your incentive: ${what}${target && basis !== 'fixed_on_target' ? ` (target ₹${Number(target).toLocaleString('en-IN')})` : ''}.${note ? ` ${note}` : ''}`, `incentive-${u.id}-${month}`);
  return { ok: true, user_id: u.id, month, basis, amount, target_inr: target };
}

/** The signed-in person's own incentives (any tier: read-only). */
function mine(user) {
  ensure();
  return db.prepare('SELECT month, basis, amount, target_inr, note, updated_at FROM team_incentives WHERE user_id = ? ORDER BY month DESC LIMIT 12').all(user.id).map((r) => ({ ...r, basis_label: BASIS[r.basis] }));
}

module.exports = { overview, addMember, setIncentive, mine, BASIS };
