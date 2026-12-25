'use strict';

/**
 * Dealer portal administration (spec 2.18 s17, 4 Dec 2026) - the internal side of the dealer portal.
 * Who:
 *  - Super Admin: everything, including dealer logins (create / reset / enable / disable), portal permissions per
 *    dealer, MFA for dealer logins, explicit record shares and profile-change approvals.
 *  - Managers with Dealer management "E" (existing permission matrix): the dealers they already see in the Dealers
 *    screen (routes/dealers.js isDealerVisible) - messages, duplicate checks, spare parts, activity and performance;
 *    profile approvals need Dealer management "A".
 *  - Purchase & Stores: the spare-parts queue only (status and a note; no stock reservation happens).
 * Dealer creation, approval, suspension and activation stay on the existing /api/dealers endpoints.
 */

const crypto = require('crypto');
const db = require('../db');
const portal = require('./dealer-portal');

const fail = (status, message, code) => { const e = new Error(message); e.status = status; if (code) e.code = code; e.extra = code ? { code } : {}; throw e; };
const txt = (v, max = 500) => String(v == null ? '' : v).trim().slice(0, max);
const audit = (u, action, type, id, details) => { try { require('../routes/audit-log').audit(u ? u.id : null, action, type, String(id), details || {}); } catch (_) { /* never blocks */ } };
const perm = (u, level) => { try { return require('./rbac-discount-engine').checkModulePermission(u, 'dealer_management', level); } catch (_) { return false; } };
const isSA = (u) => u && u.tier === 'super_admin';
const isStores = (u) => u && u.tier === 'purchase_stores';
// 19 Dec 2026 (owner decision D-6): the IT Administrator works on dealer logins (unlock / reset, IT screen), not on dealer
// business: no messages, duplicate checks, profile changes or dealer performance, whatever the module matrix says.
const isIT = (u) => u && u.tier === 'crm_admin';
const canManage = (u) => isSA(u) || (!isIT(u) && perm(u, 'E'));
// 19 Dec 2026 (owner decision D-2): Sales Engineers, the service desk, AMC coordinators and Stores answer the dealer
// messages that are theirs (portal.messageResponders); they get the Messages tab only.
// 23 Dec 2026: Inside Sales answers the dealer messages routed to it (duplicate checks, and sales messages nobody else owns).
// 23 Dec 2026 (owner decision G): Production and Accounts answer the delivery issues routed to them.
const ANSWER_TIERS = ['sales_engineer', 'support', 'service_manager', 'amc_coordinator', 'purchase_stores', 'inside_sales', 'production', 'accounts'];
const canAnswer = (u) => !!u && !isIT(u) && (ANSWER_TIERS.includes(u.tier) || !!db.prepare('SELECT 1 FROM dealers WHERE assigned_sales_rep_id = ? LIMIT 1').get(Number(u.id)));
function answersMessage(u, m) {
  const d = db.prepare('SELECT * FROM dealers WHERE id = ?').get(m.dealer_id); if (!d) return false;
  return portal.messageResponders(d, m).includes(Number(u.id));
}
function visibleDealer(u, d) { if (!d) return false; if (isSA(u)) return true; try { return require('../routes/dealers').isDealerVisible(d, u); } catch (_) { return false; } }
function dealers(u) { return db.prepare('SELECT * FROM dealers ORDER BY name').all().filter((d) => visibleDealer(u, d)); }
function need(u, what) {
  portal.ensureSchema();
  if (what === 'sa' && !isSA(u)) fail(403, 'Only the Super Admin can do this', 'DEALER_ADMIN_SA_ONLY');
  if (what === 'manage' && !canManage(u)) fail(403, 'You need the Dealer management edit right', 'DEALER_ADMIN_RIGHT');
  if (what === 'approve' && !(isSA(u) || (!isIT(u) && perm(u, 'A')))) fail(403, 'You need the Dealer management approve right', 'DEALER_ADMIN_RIGHT');
  if (what === 'spares' && !(canManage(u) || isStores(u))) fail(403, 'Not allowed', 'DEALER_ADMIN_RIGHT');
}
// 12 Dec 2026 (dealer panel completion, brief s19): every configuration change carries a reason, kept in the audit log.
function reasonOf(body) { const r = txt(body && body.reason, 300); if (r.length < 5) fail(400, 'Give the reason for this change (at least 5 characters)', 'REASON_REQUIRED'); return r; }
function dealerFor(u, id) { const d = db.prepare('SELECT * FROM dealers WHERE id = ?').get(String(id || '')); if (!d || !(visibleDealer(u, d) || isStores(u))) fail(404, 'Dealer not found', 'NOT_FOUND'); return d; }
const names = () => new Map(db.prepare('SELECT id, name FROM users').all().map((x) => [x.id, x.name]));

/* ------------------------------------------------------------------ overview + performance */
function performance(d, showValue) {
  const ids = portal.leadIds(d); const ph = ids.length ? ids.map(() => '?').join(',') : "''";
  const leads = ids.length ? db.prepare(`SELECT status, owner_id FROM leads WHERE id IN (${ph})`).all(...ids) : [];
  const quotes = ids.length ? db.prepare(`SELECT COUNT(*) n FROM quotations WHERE lead_id IN (${ph}) AND status IN ('sent','viewed','accepted','won','rejected','expired','revised')`).get(...ids).n : 0;
  const ords = ids.length ? db.prepare(`SELECT total_amount, amount FROM orders WHERE lead_id IN (${ph})`).all(...ids) : [];
  const tickets = db.prepare("SELECT COUNT(*) n FROM service_complaints sc WHERE (sc.lead_id IN (" + ph + ") OR sc.id IN (SELECT service_complaint_id FROM dealer_requests WHERE dealer_id = ?)) AND sc.status NOT IN ('resolved','closed')").get(...ids, d.id).n;
  const qualified = leads.filter((l) => ['contacted', 'quoted', 'won'].includes(l.status)).length;
  return { enquiries: leads.length, qualified, quotations: quotes, orders: ords.length, // 23 Dec 2026 (DEF-09, owner 17 Nov): counts only, no conversion %
    sales_value: showValue ? ords.reduce((a, o) => a + (Number(o.total_amount) || Number(o.amount) || 0), 0) : null, open_service: tickets };
}
function overview(u) {
  if (!(canManage(u) || isStores(u) || canAnnounce(u) || canAnswer(u) || isIS(u) || isSH(u))) fail(403, 'The dealer portal admin is for the Super Admin and dealer managers', 'DEALER_ADMIN_RIGHT');
  portal.ensureSchema();
  const ds = canManage(u) ? dealers(u) : []; const ids = ds.map((d) => d.id);
  const inIds = (sql, extra = []) => (ids.length ? db.prepare(sql.replace('@IDS', ids.map(() => '?').join(','))).get(...ids, ...extra).n : 0);
  const showValue = isSA(u) || ['sales_head', 'sales_director'].includes(u.tier);
  const nm = names();
  const mine = !canManage(u) && canAnswer(u) ? messageRows(u, { status: 'open' }).filter((m) => m.from_dealer).length : null;
  return { can: { sa: isSA(u), manage: canManage(u), approve: isSA(u) || (!isIT(u) && perm(u, 'A')), spares: canManage(u) || isStores(u), announce: canAnnounce(u), answer: canManage(u) || canAnswer(u), claims: canSeeClaims(u) },
    queues: {
      claims: (isIS(u) || isSH(u)) ? db.prepare("SELECT * FROM dealer_enquiry_claims WHERE status IN ('pending','disputed')").all().filter((c) => (isIS(u) ? c.status === 'pending' : c.status === 'disputed') && claimRole(u, c)).length
        : inIds("SELECT COUNT(*) n FROM dealer_enquiry_claims WHERE dealer_id IN (@IDS) AND status IN ('pending','disputed')"),
      profile: inIds("SELECT COUNT(*) n FROM dealer_profile_requests WHERE dealer_id IN (@IDS) AND status = 'pending'"),
      messages: mine != null ? mine : inIds("SELECT COUNT(*) n FROM dealer_messages WHERE dealer_id IN (@IDS) AND from_dealer = 1 AND status = 'open'"),
      spares: (canManage(u) || isStores(u)) ? db.prepare(`SELECT COUNT(*) n FROM dealer_requests WHERE type = 'spare_parts' AND COALESCE(status,'submitted') NOT IN ('dispatched','rejected','closed')${isStores(u) || isSA(u) ? '' : ` AND dealer_id IN (${ids.length ? ids.map(() => '?').join(',') : "''"})`}`).get(...(isStores(u) || isSA(u) ? [] : ids)).n : 0,
      pending_dealers: ds.filter((d) => d.status === 'pending_approval').length,
    },
    dealers: ds.map((d) => ({ id: d.id, name: d.name, type: d.type, state: d.state, territory: d.territory || null, category: d.category || null, status: d.status, representative: nm.get(d.assigned_sales_rep_id) || null,
      logins: db.prepare('SELECT COUNT(*) n FROM users WHERE dealer_id = ? AND is_active = 1').get(d.id).n, ...performance(d, showValue) })),
    show_value: showValue, portal_settings: isSA(u) ? portal.portalSettings() : null };
}
function dealerDetail(u, id) {
  need(u, 'manage'); const d = dealerFor(u, id); const nm = names();
  const logins = db.prepare('SELECT id, name, email, tier, is_active, account_status, must_change_password, mfa_required, created_at FROM users WHERE dealer_id = ? ORDER BY id').all(d.id);
  const userIds = logins.map((l) => l.id);
  let activity = []; try { activity = db.prepare(`SELECT action, entity_type, entity_id, details, user_id, created_at FROM audit_logs WHERE (entity_type = 'dealer' AND entity_id = ?)${userIds.length ? ` OR user_id IN (${userIds.map(() => '?').join(',')})` : ''} ORDER BY id DESC LIMIT 100`).all(d.id, ...userIds).map((a) => ({ ...a, user: nm.get(a.user_id) || 'System' })); } catch (_) { activity = []; }
  const s = portal.portalSettings();
  return { dealer: d, logins, perms: portal.permsFor(d), perm_overrides: s.per_dealer[d.id] || {}, performance: performance(d, isSA(u) || ['sales_head', 'sales_director'].includes(u.tier)), activity,
    enquiries: (portal.leadIds(d).length ? db.prepare(`SELECT id, company, name, city, status, created_at, dealer_id FROM leads WHERE id IN (${portal.leadIds(d).map(() => '?').join(',')}) ORDER BY created_at DESC LIMIT 200`).all(...portal.leadIds(d)) : []).map((l) => ({ ...l, shared: String(l.dealer_id) !== String(d.id), stage: portal.leadStage(l)[1] })),
    shares: db.prepare('SELECT s.*, l.company, l.name FROM dealer_shares s LEFT JOIN leads l ON l.id = s.lead_id WHERE s.dealer_id = ?').all(d.id).map((x) => ({ ...x, granted_by_name: nm.get(x.granted_by) })),
    // 23 Dec 2026 (owner decision H): every file the dealer uploaded, general ones included (they belong to no enquiry).
    uploads: db.prepare('SELECT id, entity_type, entity_id, category, original_name, size, uploaded_by, uploaded_at FROM dealer_uploads WHERE dealer_id = ? ORDER BY uploaded_at DESC LIMIT 200').all(d.id)
      .map((x) => ({ ...x, uploaded_by_name: nm.get(x.uploaded_by) || null, url: `/api/dealer-admin/uploads/${x.id}/download` })) };
}
/** A dealer's uploaded file for staff: dealer managers of a visible dealer, or the dealer's Technopac representative. */
function uploadFile(u, id) {
  portal.ensureSchema();
  const row = db.prepare('SELECT * FROM dealer_uploads WHERE id = ?').get(Number(id)); if (!row) fail(404, 'File not found', 'NOT_FOUND');
  const d = db.prepare('SELECT * FROM dealers WHERE id = ?').get(row.dealer_id);
  const rep = d && Number(d.assigned_sales_rep_id) === Number(u.id) && !isIT(u);
  if (!rep) { need(u, 'manage'); dealerFor(u, row.dealer_id); }
  audit(u, 'dealer_upload_downloaded', 'dealer', row.dealer_id, { upload_id: row.id });
  return row;
}
function setDealerFields(u, id, body = {}) {
  need(u, 'manage'); const d = dealerFor(u, id); const patch = {}; const reason = reasonOf(body);
  for (const [k, m] of [['legal_name', 160], ['city', 60], ['territory', 80], ['category', 40]]) if (body[k] !== undefined) patch[k] = txt(body[k], m) || null;
  if (!Object.keys(patch).length) fail(400, 'Nothing to change');
  db.prepare(`UPDATE dealers SET ${Object.keys(patch).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(patch), d.id);
  audit(u, 'dealer_details_updated', 'dealer', d.id, { old: Object.fromEntries(Object.keys(patch).map((k) => [k, d[k] == null ? null : d[k]])), new: patch, reason });
  portal.ring(portal.dealerUsers(d), `dlacc:${d.id}:${Date.now()}`, 'Your dealer account was updated', `Changed: ${Object.keys(patch).join(', ').replace(/_/g, ' ')}`, null);
  return dealerDetail(u, d.id);
}

/* ------------------------------------------------------------------ logins, permissions, MFA */
const tempPassword = () => `Tp-${crypto.randomBytes(6).toString('base64').replace(/[^a-zA-Z0-9]/g, 'x')}9!`;
function createLogin(u, id, body = {}) {
  need(u, 'sa'); const d = dealerFor(u, id); const reason = reasonOf(body);
  const email = txt(body.email, 120).toLowerCase(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail(400, 'Enter the login email');
  const name = txt(body.name, 100) || d.contact_person || d.name;
  if (db.prepare('SELECT id FROM users WHERE LOWER(TRIM(email)) = ?').get(email)) fail(409, 'A login with this email already exists', 'LOGIN_EXISTS');
  const pw = tempPassword(); const hash = require('bcryptjs').hashSync(pw, 10);
  const mfa = portal.portalSettings().mfa_required ? 1 : 0;
  const uid = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, account_status, dealer_id, mfa_required, created_at) VALUES (?,?,?,'staff',?,'self_leads_only',?,?,1,1,'active',?,?,?)")
    .run(name, email, hash, body.tier === 'dealer_partner' ? 'dealer_partner' : 'dealer', d.state || null, d.branch || d.state || null, d.id, mfa, Date.now()).lastInsertRowid;
  audit(u, 'dealer_login_created', 'dealer', d.id, { user_id: uid, email, reason });
  return { user_id: uid, email, temporary_password: pw, note: 'Give this temporary password to the dealer once; they must change it at first sign-in.' };
}
function loginAction(u, id, userId, action, body = {}) {
  need(u, 'sa'); const d = dealerFor(u, id); const reason = reasonOf(body);
  const row = db.prepare('SELECT * FROM users WHERE id = ? AND dealer_id = ?').get(Number(userId), d.id); if (!row) fail(404, 'Login not found for this dealer', 'NOT_FOUND');
  const sec = () => { try { require('./security').endUserSessions(row.id, 'dealer_access_changed'); } catch (_) { /* optional */ } };
  if (action === 'reset') {
    const pw = tempPassword(); db.prepare("UPDATE users SET password_hash = ?, must_change_password = 1, password_changed_at = ?, is_active = 1, account_status = 'active' WHERE id = ?").run(require('bcryptjs').hashSync(pw, 10), Date.now(), row.id); sec();
    audit(u, 'dealer_login_reset', 'dealer', d.id, { user_id: row.id, reason }); return { user_id: row.id, temporary_password: pw };
  }
  if (action === 'disable') { db.prepare("UPDATE users SET is_active = 0, account_status = 'deactivated' WHERE id = ?").run(row.id); sec(); audit(u, 'dealer_login_disabled', 'dealer', d.id, { user_id: row.id, reason }); return { user_id: row.id, active: false }; }
  if (action === 'enable') { db.prepare("UPDATE users SET is_active = 1, account_status = 'active' WHERE id = ?").run(row.id); audit(u, 'dealer_login_enabled', 'dealer', d.id, { user_id: row.id, reason }); return { user_id: row.id, active: true }; }
  fail(400, 'Action must be reset, disable or enable');
  return null;
}
/**
 * 19 Dec 2026 (owner decision D-6): the IT Administrator unlocks a dealer login locked after wrong passwords, or resets it
 * (temporary password, must change at sign-in, open sessions ended). A reason is required; both are audited. IT sees only
 * technical login fields - no enquiries, messages, money or dealer performance.
 */
function itDealerLogins(u, q = {}) {
  if (!(isIT(u) || isSA(u))) fail(403, 'For the IT Administrator', 'IT_ONLY');
  const now = Date.now(); const s = txt(q.search, 80).toLowerCase();
  const rows = db.prepare(`SELECT u.id, u.name, u.email, u.tier, u.dealer_id, d.name AS dealer_name, u.is_active, u.account_status, u.failed_login_attempts, u.lockout_until, u.last_login_at, u.must_change_password
    FROM users u LEFT JOIN dealers d ON d.id = u.dealer_id WHERE u.tier IN ('dealer','dealer_partner') ORDER BY d.name, u.name`).all()
    .filter((r) => !s || [r.name, r.email, r.dealer_id, r.dealer_name].some((x) => String(x || '').toLowerCase().includes(s)));
  return { rows: rows.map((r) => ({ ...r, locked: Number(r.lockout_until) > now, is_active: !!r.is_active, must_change_password: !!r.must_change_password })) };
}
function itDealerLoginAction(u, userId, action, body = {}) {
  if (!(isIT(u) || isSA(u))) fail(403, 'For the IT Administrator', 'IT_ONLY');
  if (!['unlock', 'reset'].includes(action)) fail(400, 'Action must be unlock or reset');
  const reason = reasonOf(body);
  const row = db.prepare("SELECT * FROM users WHERE id = ? AND tier IN ('dealer','dealer_partner')").get(Number(userId)); if (!row) fail(404, 'Dealer login not found', 'NOT_FOUND');
  if (action === 'unlock') {
    db.prepare('UPDATE users SET lockout_until = NULL, failed_login_attempts = 0 WHERE id = ?').run(row.id);
    audit(u, 'dealer_login_unlocked', 'dealer', row.dealer_id || '', { user_id: row.id, reason, by_tier: u.tier, was_locked: Number(row.lockout_until) > Date.now() });
    return { user_id: row.id, unlocked: true };
  }
  if (!row.is_active || row.account_status === 'deactivated') fail(409, 'This login is disabled. The Super Admin enables dealer logins.', 'LOGIN_DISABLED');
  const pw = tempPassword();
  db.prepare('UPDATE users SET password_hash = ?, must_change_password = 1, password_changed_at = ?, lockout_until = NULL, failed_login_attempts = 0 WHERE id = ?').run(require('bcryptjs').hashSync(pw, 10), Date.now(), row.id);
  try { require('./security').endUserSessions(row.id, 'dealer_access_changed'); } catch (_) { /* optional */ }
  audit(u, 'dealer_login_reset', 'dealer', row.dealer_id || '', { user_id: row.id, reason, by_tier: u.tier });
  return { user_id: row.id, temporary_password: pw, note: 'Give this temporary password to the dealer once; they must change it at sign-in.' };
}
function saveSettings(u, body = {}) {
  need(u, 'sa'); const reason = reasonOf(body); const cur = portal.portalSettings(); const next = { ...cur, per_dealer: { ...cur.per_dealer } };
  const clean = (p) => Object.fromEntries(Object.entries(p || {}).filter(([k]) => k in portal.DEFAULT_PERMS).map(([k, v]) => [k, !!v]));
  if (body.defaults) next.defaults = { ...cur.defaults, ...clean(body.defaults) };
  // 19 Dec 2026 (D-1, D-4): repeat-entry guard and reminder / escalation timings (bounded by portal.cleanRules).
  if (body.rules && typeof body.rules === 'object') next.rules = portal.cleanRules({ ...cur.rules, ...body.rules });
  if (body.dealer_id) { dealerFor(u, body.dealer_id); if (body.perms === null) delete next.per_dealer[body.dealer_id]; else next.per_dealer[body.dealer_id] = clean(body.perms); }
  if (body.mfa_required !== undefined) {
    next.mfa_required = !!body.mfa_required;
    db.prepare(`UPDATE users SET mfa_required = ? WHERE tier IN ('dealer','dealer_partner')`).run(next.mfa_required ? 1 : 0);
  }
  db.prepare("INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES ('dealer_portal_settings', ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at").run(JSON.stringify(next), u.id, Date.now());
  audit(u, 'dealer_portal_permissions_changed', 'app_settings', 'dealer_portal_settings', { old: cur, new: next, reason });
  return portal.portalSettings();
}
function shareLead(u, id, body = {}) {
  need(u, 'sa'); const d = dealerFor(u, id);
  const l = db.prepare('SELECT id, dealer_id FROM leads WHERE id = ?').get(txt(body.lead_id, 40)); if (!l) fail(404, 'Enquiry not found');
  if (body.remove) { const why = reasonOf(body); db.prepare('DELETE FROM dealer_shares WHERE dealer_id = ? AND lead_id = ?').run(d.id, l.id); audit(u, 'dealer_share_removed', 'dealer', d.id, { lead_id: l.id, reason: why }); return dealerDetail(u, d.id); }
  if (String(l.dealer_id) === String(d.id)) fail(409, 'This enquiry already belongs to the dealer');
  const reason = txt(body.reason, 300); if (reason.length < 5) fail(400, 'Give the reason for sharing (company-authorised sharing rule)');
  db.prepare('INSERT OR REPLACE INTO dealer_shares (dealer_id, lead_id, granted_by, reason, created_at) VALUES (?,?,?,?,?)').run(d.id, l.id, u.id, reason, Date.now());
  audit(u, 'dealer_share_granted', 'dealer', d.id, { lead_id: l.id, reason });
  return dealerDetail(u, d.id);
}

/* ------------------------------------------------------------------ queues */
/**
 * 19 Dec 2026 (owner decision D-3): Inside Sales of the state verifies routine duplicate checks (accept / reject) and
 * escalates a disputed one; a customer another dealer already registered is disputed automatically. The State Head of
 * the state decides disputed checks. Managers with the Dealer management edit right keep deciding everything.
 */
const low = (v) => String(v == null ? '' : v).trim().toLowerCase();
const isIS = (u) => u && u.tier === 'inside_sales';
const isSH = (u) => u && u.tier === 'state_head';
const claimState = (c) => { let p = {}; try { p = JSON.parse(c.payload || '{}'); } catch (_) { p = {}; } return p.state || (db.prepare('SELECT state FROM dealers WHERE id = ?').get(c.dealer_id) || {}).state || null; };
const inState = (u, state) => u.access_scope === 'all_india' || !u.state || !state || low(u.state) === low(state);
function claimRole(u, c) {
  if (isIS(u)) return inState(u, claimState(c)) ? 'routine' : null;
  if (isSH(u)) return inState(u, claimState(c)) && (c.status === 'disputed' || c.escalated_at) ? 'dispute' : null;
  if (canManage(u)) return dealers(u).some((d) => d.id === c.dealer_id) ? 'manage' : null;
  return null;
}
const canSeeClaims = (u) => isIS(u) || isSH(u) || canManage(u);
function claims(u, q = {}) {
  portal.ensureSchema();
  if (!canSeeClaims(u)) fail(403, 'You need the Dealer management edit right', 'DEALER_ADMIN_RIGHT');
  const nm = names();
  return { role: isIS(u) ? 'inside_sales' : isSH(u) ? 'state_head' : 'manager', rows: db.prepare('SELECT * FROM dealer_enquiry_claims ORDER BY created_at DESC').all().filter((c) => claimRole(u, c) && (!q.status || c.status === q.status)).map((c) => {
    const l = c.matched_lead_id ? db.prepare('SELECT id, company, name, phone, city, status, owner_id, dealer_id FROM leads WHERE id = ?').get(c.matched_lead_id) : null;
    const role = claimRole(u, c); const other = l && l.dealer_id && String(l.dealer_id) !== String(c.dealer_id) ? l.dealer_id : null;
    const can = c.status === 'pending' ? (role === 'routine' ? (other ? ['escalate'] : ['accept', 'reject', 'escalate']) : role === 'manage' ? ['accept', 'reject', 'escalate'] : [])
      : c.status === 'disputed' && ['dispute', 'manage'].includes(role) ? ['accept', 'reject'] : [];
    return { ...c, payload: JSON.parse(c.payload), dealer: (db.prepare('SELECT name FROM dealers WHERE id = ?').get(c.dealer_id) || {}).name, matched: l ? { ...l, owner: nm.get(l.owner_id) || null, other_dealer: other, other_dealer_name: other ? (db.prepare('SELECT name FROM dealers WHERE id = ?').get(other) || {}).name || null : null } : null, decided_by_name: nm.get(c.decided_by) || null, escalated_by_name: nm.get(c.escalated_by) || null, can };
  }) };
}
function decideClaim(u, id, body = {}) {
  portal.ensureSchema();
  if (!canSeeClaims(u)) fail(403, 'You need the Dealer management edit right', 'DEALER_ADMIN_RIGHT');
  const c = db.prepare('SELECT * FROM dealer_enquiry_claims WHERE id = ?').get(String(id)); if (!c) fail(404, 'Not found');
  const role = claimRole(u, c); if (!role) fail(404, 'Not found');
  const d = db.prepare('SELECT * FROM dealers WHERE id = ?').get(c.dealer_id); if (!d) fail(404, 'Dealer not found', 'NOT_FOUND');
  const note = txt(body.note, 500); const decision = body.decision;
  if (!['accept', 'reject', 'escalate'].includes(decision)) fail(400, 'Decision must be accept, reject or escalate');
  if (!['pending', 'disputed'].includes(c.status)) fail(409, `Already ${c.status}`);
  const ml = c.matched_lead_id ? db.prepare('SELECT dealer_id FROM leads WHERE id = ?').get(c.matched_lead_id) : null;
  const otherDealer = !!(ml && ml.dealer_id && String(ml.dealer_id) !== String(c.dealer_id));
  if (decision === 'escalate') {
    if (c.status !== 'pending' || !['routine', 'manage'].includes(role)) fail(409, 'Only a duplicate check waiting for verification can be escalated');
    if (note.length < 5) fail(400, 'Say why the dealer ownership is disputed (at least 5 characters)', 'REASON_REQUIRED');
    db.prepare("UPDATE dealer_enquiry_claims SET status = 'disputed', dispute_reason = ?, escalated_at = ?, escalated_by = ? WHERE id = ?").run(note, Date.now(), u.id, c.id);
    audit(u, 'dealer_claim_escalated', 'dealer', d.id, { claim_id: c.id, matched_lead_id: c.matched_lead_id, reason: note });
    portal.ring(portal.stateHeads(claimState(c)), `dlclaim:${c.id}:sh`, `Dealer ownership dispute: ${d.name}`, `Duplicate check ${c.id} was escalated by ${u.name || 'Inside Sales'}: ${note.slice(0, 160)}. Decide in Dealer admin › Duplicate checks.`, c.matched_lead_id);
    return claims(u, {});
  }
  if (c.status === 'pending' && role === 'routine' && otherDealer) fail(409, 'Another dealer already registered this customer. Escalate it: the State Head decides dealer ownership.', 'DISPUTE_STATE_HEAD');
  if (c.status === 'disputed' && !['dispute', 'manage'].includes(role)) fail(403, 'The State Head decides disputed dealer ownership', 'DISPUTE_STATE_HEAD');
  if (c.status === 'pending' && role === 'dispute') fail(409, 'Inside Sales verifies this duplicate check first');
  if (note.length < 3) fail(400, 'Write a note for the dealer');
  if (decision === 'accept') {
    const l = db.prepare('SELECT * FROM leads WHERE id = ?').get(c.matched_lead_id); if (!l) fail(409, 'The matched enquiry no longer exists');
    if (!l.dealer_id) { db.prepare('UPDATE leads SET dealer_id = ? WHERE id = ?').run(d.id, l.id); audit(u, 'lead_dealer_attributed', 'lead', l.id, { dealer_id: d.id, claim_id: c.id }); }
    else db.prepare('INSERT OR REPLACE INTO dealer_shares (dealer_id, lead_id, granted_by, reason, created_at) VALUES (?,?,?,?,?)').run(d.id, l.id, u.id, `Duplicate check ${c.id}: ${note}`, Date.now());
  }
  db.prepare('UPDATE dealer_enquiry_claims SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ?').run(decision === 'accept' ? 'accepted' : 'rejected', u.id, Date.now(), note, c.id);
  audit(u, `dealer_claim_${decision}ed`, 'dealer', d.id, { claim_id: c.id, matched_lead_id: c.matched_lead_id, note, decided_as: role, was: c.status });
  portal.ring(portal.dealerUsers(d), `dlclaimd:${c.id}`, decision === 'accept' ? `Enquiry linked: ${c.matched_lead_id}` : `Duplicate check closed: ${c.id}`, note, null);
  return claims(u, {});
}
function profileRequests(u, q = {}) {
  need(u, 'manage'); const ids = dealers(u).map((d) => d.id); const nm = names();
  return { rows: db.prepare('SELECT * FROM dealer_profile_requests ORDER BY id DESC').all().filter((r) => ids.includes(r.dealer_id) && (!q.status || r.status === q.status))
    .map((r) => ({ ...r, changes: JSON.parse(r.changes), dealer: (db.prepare('SELECT name FROM dealers WHERE id = ?').get(r.dealer_id) || {}).name, requested_by_name: nm.get(r.requested_by), decided_by_name: nm.get(r.decided_by) || null })) };
}
function decideProfile(u, id, body = {}) {
  need(u, 'approve');
  const r = db.prepare('SELECT * FROM dealer_profile_requests WHERE id = ?').get(Number(id)); if (!r) fail(404, 'Not found');
  const d = dealerFor(u, r.dealer_id); if (r.status !== 'pending') fail(409, `Already ${r.status}`);
  const decision = body.decision; const note = txt(body.note, 500);
  if (!['approve', 'reject'].includes(decision)) fail(400, 'Decision must be approve or reject');
  if (decision === 'reject' && note.length < 3) fail(400, 'Give the reason for rejecting');
  const changes = JSON.parse(r.changes);
  if (decision === 'approve') { const keys = Object.keys(changes); db.prepare(`UPDATE dealers SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((k) => changes[k].new), d.id); }
  db.prepare('UPDATE dealer_profile_requests SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ?').run(decision === 'approve' ? 'approved' : 'rejected', u.id, Date.now(), note || null, r.id);
  audit(u, decision === 'approve' ? 'dealer_profile_change_approved' : 'dealer_profile_change_rejected', 'dealer', d.id, { request_id: r.id, changes, note });
  portal.ring(portal.dealerUsers(d), `dlprofd:${r.id}`, `Profile change ${decision === 'approve' ? 'approved' : 'rejected'}`, `${Object.keys(changes).join(', ')}${note ? `: ${note}` : ''}`, null);
  return profileRequests(u, {});
}
// 23 Dec 2026 (Antigravity R3-DEF-01): what a responder (not a manager) may read. A dealer message only when it is theirs to
// answer (messageResponders); a Technopac message only when it answers one of those (its parent) or they wrote it. One
// order can carry a confidential sales question and an invoice issue: Accounts sees the invoice issue and its replies, never
// the sales question or the engineer's answer. Messages with no parent (manager information requests, old notes) stay
// with managers.
function responderVisible(u, list) {
  const known = new Map(list.map((m) => [Number(m.id), m])); const memo = new Map();
  const theirs = (m) => { const k = Number(m.id); if (!memo.has(k)) memo.set(k, answersMessage(u, m)); return memo.get(k); };
  const parentOf = (id) => known.get(Number(id)) || db.prepare('SELECT * FROM dealer_messages WHERE id = ?').get(Number(id));
  return list.filter((m) => {
    if (m.from_dealer) return theirs(m);
    if (m.author_id != null && Number(m.author_id) === Number(u.id)) return true;
    const p = m.parent_id ? parentOf(m.parent_id) : null;
    return !!(p && p.from_dealer && theirs(p));
  });
}
// Managers: every message of the dealers in their scope. Responders (D-2): see responderVisible.
function messageRows(u, q = {}) {
  const all = db.prepare('SELECT * FROM dealer_messages ORDER BY created_at DESC LIMIT 1000').all().filter((m) => (!q.status || m.status === q.status) && (!q.dealer_id || m.dealer_id === q.dealer_id));
  if (canManage(u)) { const ids = dealers(u).map((d) => d.id); return all.filter((m) => ids.includes(m.dealer_id)); }
  if (isIT(u) || !canAnswer(u)) return [];
  return responderVisible(u, all);
}
function messages(u, q = {}) {
  portal.ensureSchema();
  if (!canManage(u) && !canAnswer(u)) fail(403, 'You need the Dealer management edit right', 'DEALER_ADMIN_RIGHT');
  const nm = names();
  return { can_ask: canManage(u), rows: messageRows(u, q).map((m) => ({ ...m, kind_label: portal.MSG_KINDS[m.kind] || m.kind, topic_label: portal.MSG_TOPICS[m.topic || portal.topicFor(m.entity_type, m.kind)] || null, author: nm.get(m.author_id), dealer: (db.prepare('SELECT name FROM dealers WHERE id = ?').get(m.dealer_id) || {}).name, answered_by_name: nm.get(m.answered_by) || null })) };
}
function reply(u, body = {}) {
  portal.ensureSchema();
  const parent = body.parent_id ? db.prepare('SELECT * FROM dealer_messages WHERE id = ?').get(Number(body.parent_id)) : null;
  let d;
  if (canManage(u)) d = dealerFor(u, parent ? parent.dealer_id : txt(body.dealer_id, 40));
  else {
    // D-2: a responder answers a dealer's message that is theirs; asking a dealer for information stays with managers.
    if (!canAnswer(u)) fail(403, 'You need the Dealer management edit right', 'DEALER_ADMIN_RIGHT');
    if (!parent || !parent.from_dealer) fail(403, 'Reply to a dealer message from the Messages list', 'DEALER_ADMIN_RIGHT');
    if (!answersMessage(u, parent)) { audit(u, 'dealer_message_reply_refused', 'dealer', parent.dealer_id, { message_id: parent.id }); fail(403, 'This dealer message is answered by another team', 'DEALER_MESSAGE_NOT_YOURS'); }
    if (parent.status !== 'open') fail(409, 'This message has already been answered', 'ALREADY_ANSWERED');
    d = db.prepare('SELECT * FROM dealers WHERE id = ?').get(parent.dealer_id);
  }
  const type = parent ? parent.entity_type : txt(body.entity_type, 20); const entityId = parent ? parent.entity_id : txt(body.entity_id, 40) || null;
  if (!['enquiry', 'customer', 'quotation', 'order', 'service', 'spare', 'profile', 'general'].includes(type)) fail(400, 'Choose the record');
  if (!parent && entityId && type === 'enquiry' && !portal.leadIds(d).includes(entityId) && !String(entityId).startsWith('DCL-')) fail(404, 'That enquiry is not linked to this dealer');
  const text = txt(body.body, 2000); if (text.length < 2) fail(400, 'Write the reply');
  const kind = body.kind === 'info_request' && canManage(u) ? 'info_request' : 'reply';
  const mid = db.prepare('INSERT INTO dealer_messages (dealer_id, entity_type, entity_id, kind, body, from_dealer, author_id, status, parent_id, created_at, topic) VALUES (?,?,?,?,?,0,?,?,?,?,?)').run(d.id, type, entityId, kind, text, u.id, kind === 'info_request' ? 'open' : 'sent', parent ? parent.id : null, Date.now(), parent ? parent.topic || null : null).lastInsertRowid;
  if (parent) db.prepare("UPDATE dealer_messages SET status = 'answered', answered_by = ?, answered_at = ? WHERE id = ?").run(u.id, Date.now(), parent.id);
  audit(u, kind === 'info_request' ? 'dealer_info_requested' : 'dealer_message_replied', 'dealer', d.id, { message_id: mid, entity_type: type, entity_id: entityId });
  portal.ring(portal.dealerUsers(d), `dlrep:${mid}`, kind === 'info_request' ? `Technopac needs more information: ${entityId || type}` : `Reply from Technopac: ${entityId || type}`, text.slice(0, 200), null);
  return messages(u, {});
}
// 23 Dec 2026 (dealer brief F): the dealer side of one enquiry, for the Sales Engineer's customer workspace (and anyone
// who may see the enquiry): what a dealer is waiting for (open messages, open quotation requests) and the conversation.
// Who may answer is the same rule as the Messages list (messageResponders); nothing here bypasses it.
function leadDealerView(u, leadId) {
  portal.ensureSchema();
  // 23 Dec 2026 (Antigravity NEW-DEF-01): seeing the enquiry is not enough. Only people who handle dealers see the dealer
  // side: managers with the Dealer management right and the enquiry owner see it all; the teams that answer dealer
  // messages (Inside Sales, service, Stores, Production, Accounts...) see only the threads routed to them. IT never.
  if (isIT(u) || (!canManage(u) && !canAnswer(u))) fail(403, 'Dealer conversations are for the teams that handle dealers', 'DEALER_ADMIN_RIGHT');
  const l = db.prepare('SELECT * FROM leads WHERE id = ?').get(String(leadId || ''));
  if (!l || !require('../routes/leads').visibleLeadsFilter([l], u).length) fail(404, 'Enquiry not found', 'NOT_FOUND');
  let shared = []; try { shared = db.prepare('SELECT dealer_id FROM dealer_shares WHERE lead_id = ?').all(l.id).map((r) => r.dealer_id); } catch (_) { shared = []; }
  const dl = [...new Set([l.dealer_id, ...shared].filter(Boolean).map(String))].map((id) => db.prepare('SELECT * FROM dealers WHERE id = ?').get(id)).filter(Boolean);
  if (!dl.length) return { linked: false, dealers: [], pending: [], quote_requests: [], history: [] };
  const q = new Set(db.prepare('SELECT id FROM quotations WHERE lead_id = ?').all(l.id).map((r) => String(r.id)));
  const o = new Set(db.prepare('SELECT id FROM orders WHERE lead_id = ?').all(l.id).map((r) => String(r.id)));
  const about = (m) => (m.entity_type === 'enquiry' && String(m.entity_id) === l.id) || (m.entity_type === 'quotation' && q.has(String(m.entity_id))) || (m.entity_type === 'order' && o.has(String(m.entity_id)));
  const nm = names(); const dname = new Map(dl.map((d) => [d.id, d.name]));
  let msgs = db.prepare(`SELECT * FROM dealer_messages WHERE dealer_id IN (${dl.map(() => '?').join(',')}) ORDER BY created_at ASC, id ASC`).all(...dl.map((d) => d.id)).filter(about);
  const full = Number(l.owner_id) === Number(u.id) || (canManage(u) && dl.some((d) => visibleDealer(u, d)));
  if (!full) msgs = responderVisible(u, msgs); // R3-DEF-01: same rule as the Messages list
  const row = (m) => ({ id: m.id, dealer_id: m.dealer_id, dealer: dname.get(m.dealer_id), entity_type: m.entity_type, entity_id: m.entity_id, kind: m.kind, kind_label: portal.MSG_KINDS[m.kind] || m.kind,
    body: m.body, from_dealer: !!m.from_dealer, author: m.from_dealer ? dname.get(m.dealer_id) : (nm.get(m.author_id) || 'Technopac'), status: m.status, created_at: m.created_at });
  const mayReply = (m) => (canManage(u) && visibleDealer(u, dl.find((d) => d.id === m.dealer_id))) || (canAnswer(u) && answersMessage(u, m));
  const pending = msgs.filter((m) => m.from_dealer && m.status === 'open').map((m) => ({ ...row(m), can_reply: !!mayReply(m) }));
  const quoteRequests = !full ? [] : dl.flatMap((d) => portal.quoteRequestsFor(d, l.id).map((r) => ({ ...r, dealer_id: d.id, dealer: d.name, open: ['requested', 'preparing'].includes(r.key) })));
  return { linked: true, dealers: dl.map((d) => ({ id: d.id, name: d.name })), pending, quote_requests: quoteRequests, history: msgs.map(row) };
}
// 23 Dec 2026 (dealer brief F): dealers waiting for this person (My Day): open dealer messages they answer, and open
// quotation requests on enquiries they own.
function myDealerWaiting(u) {
  portal.ensureSchema();
  // 23 Dec 2026 (Antigravity NEW-DEF-05): only the teams that handle dealers (same rule as the Messages list).
  if (isIT(u) || (!canManage(u) && !canAnswer(u))) fail(403, 'Dealer requests are for the teams that handle dealers', 'DEALER_ADMIN_RIGHT');
  const items = [];
  const dn = new Map(db.prepare('SELECT id, name FROM dealers').all().map((d) => [d.id, d.name]));
  if (canAnswer(u) || canManage(u)) {
    for (const m of db.prepare("SELECT * FROM dealer_messages WHERE from_dealer = 1 AND status = 'open' ORDER BY created_at ASC").all()) {
      if (!answersMessage(u, m)) continue;
      const ctxLead = m.entity_type === 'enquiry' ? m.entity_id : m.entity_type === 'quotation' ? (db.prepare('SELECT lead_id FROM quotations WHERE id = ?').get(String(m.entity_id)) || {}).lead_id
        : m.entity_type === 'order' ? (db.prepare('SELECT lead_id FROM orders WHERE id = ?').get(String(m.entity_id)) || {}).lead_id : null;
      items.push({ type: 'message', id: m.id, dealer: dn.get(m.dealer_id), lead_id: ctxLead && !String(ctxLead).startsWith('DCL-') ? ctxLead : null, label: portal.MSG_KINDS[m.kind] || 'Message', text: String(m.body || '').slice(0, 160), since: m.created_at });
    }
  }
  for (const r of db.prepare("SELECT r.* FROM dealer_requests r JOIN leads l ON l.id = r.lead_id WHERE r.type = 'quotation' AND CAST(l.owner_id AS INTEGER) = ? AND l.status NOT IN ('won','lost')").all(Number(u.id))) {
    const d = db.prepare('SELECT * FROM dealers WHERE id = ?').get(r.dealer_id); if (!d) continue;
    const t = portal.quoteRequestsFor(d, r.lead_id).find((x) => x.id === r.id);
    if (t && t.key === 'requested') items.push({ type: 'quote_request', id: r.id, dealer: d.name, lead_id: r.lead_id, label: 'Quotation request', text: String(r.details || '').slice(0, 160), since: r.requested_at });
  }
  return { items: items.sort((a, b) => Number(a.since) - Number(b.since)) };
}
function spareRows(u, q = {}) {
  need(u, 'spares'); const ids = isSA(u) || isStores(u) ? null : dealers(u).map((d) => d.id);
  return { rows: db.prepare("SELECT * FROM dealer_requests WHERE type = 'spare_parts' ORDER BY requested_at DESC").all().filter((r) => (!ids || ids.includes(r.dealer_id)) && (!q.status || (r.status || 'submitted') === q.status))
    .map((r) => ({ id: r.id, dealer_id: r.dealer_id, dealer: (db.prepare('SELECT name FROM dealers WHERE id = ?').get(r.dealer_id) || {}).name, customer: r.customer, part_name: r.part_name, part_number: r.part_number, quantity: r.quantity, urgency: r.urgency,
      machine_serial: r.machine_serial, details: r.details, related_ticket: r.related_ticket, status: r.status || 'submitted', status_label: portal.SPARE_STATUS[r.status || 'submitted'], status_note: r.status_note, requested_at: r.requested_at })), statuses: portal.SPARE_STATUS };
}
function setSpare(u, id, body = {}) {
  need(u, 'spares');
  const r = db.prepare("SELECT * FROM dealer_requests WHERE id = ? AND type = 'spare_parts'").get(String(id)); if (!r) fail(404, 'Not found');
  const d = db.prepare('SELECT * FROM dealers WHERE id = ?').get(r.dealer_id); if (!(isSA(u) || isStores(u) || visibleDealer(u, d))) fail(404, 'Not found');
  const status = body.status; if (!portal.SPARE_STATUS[status] || status === 'submitted') fail(400, 'Choose the new status');
  const note = txt(body.note, 500); if (['rejected', 'quoted'].includes(status) && note.length < 3) fail(400, 'Write a note for the dealer (reason or the approval / quotation details)');
  db.prepare('UPDATE dealer_requests SET status = ?, status_note = ?, status_by = ?, status_at = ? WHERE id = ?').run(status, note || null, u.id, Date.now(), r.id);
  audit(u, 'dealer_spare_status_changed', 'dealer', r.dealer_id, { request_id: r.id, old: r.status || 'submitted', new: status, note });
  portal.watchSet(d, 'spare', r.id, status);
  portal.ring(portal.dealerUsers(d), `dlspared:${r.id}:${status}`, `Spare parts request ${r.id}: ${portal.SPARE_STATUS[status]}`, `${r.part_name || ''} × ${r.quantity || ''}${note ? `. ${note}` : ''}`, null);
  return spareRows(u, {});
}

/* ------------------------------------------------------------------ announcements */
const canAnnounce = (u) => isSA(u) || u.tier === 'marketing_manager' || (!isIT(u) && perm(u, 'E'));
function announcements(u) {
  if (!canAnnounce(u)) fail(403, 'Not allowed', 'DEALER_ADMIN_RIGHT'); portal.ensureSchema(); const nm = names();
  return { rows: db.prepare('SELECT * FROM dealer_announcements ORDER BY id DESC').all().map((a) => ({ ...a, target: JSON.parse(a.target || '{}'), created_by_name: nm.get(a.created_by), audience: db.prepare("SELECT * FROM dealers WHERE status = 'active'").all().filter((d) => portal.targets(a, d)).length })) };
}
function saveAnnouncement(u, id, body = {}, file) {
  if (!canAnnounce(u)) fail(403, 'Not allowed', 'DEALER_ADMIN_RIGHT'); portal.ensureSchema();
  const cur = id ? db.prepare('SELECT * FROM dealer_announcements WHERE id = ?').get(Number(id)) : null; if (id && !cur) fail(404, 'Not found');
  const title = txt(body.title !== undefined ? body.title : cur && cur.title, 160); if (title.length < 3) fail(400, 'Enter the title');
  const text = txt(body.body !== undefined ? body.body : cur && cur.body, 5000); if (text.length < 5) fail(400, 'Write the announcement');
  const kind = ['product_update', 'new_product', 'technical', 'campaign', 'training', 'circular', 'brochure', 'promotion'].includes(body.kind) ? body.kind : (cur ? cur.kind : 'circular');
  const list = (v) => (Array.isArray(v) ? v : String(v || '').split(',')).map((x) => txt(x, 80)).filter(Boolean);
  let target = cur ? JSON.parse(cur.target) : { all: true };
  if (body.target !== undefined || body.audience !== undefined) {
    const t = typeof body.target === 'string' ? (() => { try { return JSON.parse(body.target); } catch (_) { return {}; } })() : (body.target || {});
    target = body.audience === 'all' || t.all ? { all: true } : { states: list(t.states || body.states), territories: list(t.territories || body.territories), categories: list(t.categories || body.categories), dealer_ids: list(t.dealer_ids || body.dealer_ids) };
    if (!target.all && !Object.values(target).some((x) => x.length)) fail(400, 'Choose who sees it: all dealers, states, territories, categories or selected dealers');
  }
  const status = ['published', 'draft', 'withdrawn'].includes(body.status) ? body.status : (cur ? cur.status : 'published');
  const pub = body.publish_at ? Date.parse(body.publish_at) || null : (cur ? cur.publish_at : null); const exp = body.expires_at ? Date.parse(body.expires_at) || null : (cur ? cur.expires_at : null);
  const vals = [title, text, kind, JSON.stringify(target), status, pub, exp];
  let aid = cur && cur.id;
  if (cur) db.prepare('UPDATE dealer_announcements SET title=?, body=?, kind=?, target=?, status=?, publish_at=?, expires_at=?, updated_at=? WHERE id=?').run(...vals, Date.now(), cur.id);
  else aid = db.prepare('INSERT INTO dealer_announcements (title, body, kind, target, status, publish_at, expires_at, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)').run(...vals, u.id, Date.now()).lastInsertRowid;
  if (file) db.prepare('UPDATE dealer_announcements SET file_path = ?, file_name = ?, file_mime = ? WHERE id = ?').run(file.filename, file.originalname, file.mimetype, aid);
  audit(u, cur ? 'dealer_announcement_updated' : 'dealer_announcement_published', 'dealer_announcement', aid, { title, target, status });
  const a = db.prepare('SELECT * FROM dealer_announcements WHERE id = ?').get(aid);
  if (status === 'published' && (!cur || cur.status !== 'published') && (!pub || pub <= Date.now())) {
    for (const d of db.prepare("SELECT * FROM dealers WHERE status = 'active'").all().filter((x) => portal.targets(a, x))) portal.ring(portal.dealerUsers(d), `dlann:${aid}`, `Technopac announcement: ${title}`, text.slice(0, 200), null);
  }
  return announcements(u);
}

module.exports = {
  uploadFile,
  leadDealerView, myDealerWaiting, itDealerLogins, itDealerLoginAction, overview, dealerDetail, setDealerFields, createLogin, loginAction, saveSettings, shareLead, claims, decideClaim, profileRequests, decideProfile, messages, reply, spareRows, setSpare, announcements, saveAnnouncement, canManage };
