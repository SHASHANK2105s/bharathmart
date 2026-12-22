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
const canManage = (u) => isSA(u) || perm(u, 'E');
function visibleDealer(u, d) { if (!d) return false; if (isSA(u)) return true; try { return require('../routes/dealers').isDealerVisible(d, u); } catch (_) { return false; } }
function dealers(u) { return db.prepare('SELECT * FROM dealers ORDER BY name').all().filter((d) => visibleDealer(u, d)); }
function need(u, what) {
  portal.ensureSchema();
  if (what === 'sa' && !isSA(u)) fail(403, 'Only the Super Admin can do this', 'DEALER_ADMIN_SA_ONLY');
  if (what === 'manage' && !canManage(u)) fail(403, 'You need the Dealer management edit right', 'DEALER_ADMIN_RIGHT');
  if (what === 'approve' && !(isSA(u) || perm(u, 'A'))) fail(403, 'You need the Dealer management approve right', 'DEALER_ADMIN_RIGHT');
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
  return { enquiries: leads.length, qualified, quotations: quotes, orders: ords.length, conversion_pct: leads.length ? Math.round((ords.length / leads.length) * 1000) / 10 : 0,
    sales_value: showValue ? ords.reduce((a, o) => a + (Number(o.total_amount) || Number(o.amount) || 0), 0) : null, open_service: tickets };
}
function overview(u) {
  if (!(canManage(u) || isStores(u) || canAnnounce(u))) fail(403, 'The dealer portal admin is for the Super Admin and dealer managers', 'DEALER_ADMIN_RIGHT');
  portal.ensureSchema();
  const ds = canManage(u) ? dealers(u) : []; const ids = ds.map((d) => d.id);
  const inIds = (sql, extra = []) => (ids.length ? db.prepare(sql.replace('@IDS', ids.map(() => '?').join(','))).get(...ids, ...extra).n : 0);
  const showValue = isSA(u) || ['sales_head', 'sales_director'].includes(u.tier);
  const nm = names();
  return { can: { sa: isSA(u), manage: canManage(u), approve: isSA(u) || perm(u, 'A'), spares: canManage(u) || isStores(u), announce: canAnnounce(u) },
    queues: {
      claims: inIds("SELECT COUNT(*) n FROM dealer_enquiry_claims WHERE dealer_id IN (@IDS) AND status = 'pending'"),
      profile: inIds("SELECT COUNT(*) n FROM dealer_profile_requests WHERE dealer_id IN (@IDS) AND status = 'pending'"),
      messages: inIds("SELECT COUNT(*) n FROM dealer_messages WHERE dealer_id IN (@IDS) AND from_dealer = 1 AND status = 'open'"),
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
    shares: db.prepare('SELECT s.*, l.company, l.name FROM dealer_shares s LEFT JOIN leads l ON l.id = s.lead_id WHERE s.dealer_id = ?').all(d.id).map((x) => ({ ...x, granted_by_name: nm.get(x.granted_by) })) };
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
function saveSettings(u, body = {}) {
  need(u, 'sa'); const reason = reasonOf(body); const cur = portal.portalSettings(); const next = { ...cur, per_dealer: { ...cur.per_dealer } };
  const clean = (p) => Object.fromEntries(Object.entries(p || {}).filter(([k]) => k in portal.DEFAULT_PERMS).map(([k, v]) => [k, !!v]));
  if (body.defaults) next.defaults = { ...cur.defaults, ...clean(body.defaults) };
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
function claims(u, q = {}) {
  need(u, 'manage'); const ids = dealers(u).map((d) => d.id); const nm = names();
  return { rows: db.prepare('SELECT * FROM dealer_enquiry_claims ORDER BY created_at DESC').all().filter((c) => ids.includes(c.dealer_id) && (!q.status || c.status === q.status)).map((c) => {
    const l = c.matched_lead_id ? db.prepare('SELECT id, company, name, phone, city, status, owner_id, dealer_id FROM leads WHERE id = ?').get(c.matched_lead_id) : null;
    return { ...c, payload: JSON.parse(c.payload), dealer: (db.prepare('SELECT name FROM dealers WHERE id = ?').get(c.dealer_id) || {}).name, matched: l ? { ...l, owner: nm.get(l.owner_id) || null, other_dealer: l.dealer_id && String(l.dealer_id) !== String(c.dealer_id) ? l.dealer_id : null } : null, decided_by_name: nm.get(c.decided_by) || null };
  }) };
}
function decideClaim(u, id, body = {}) {
  need(u, 'manage');
  const c = db.prepare('SELECT * FROM dealer_enquiry_claims WHERE id = ?').get(String(id)); if (!c) fail(404, 'Not found');
  const d = dealerFor(u, c.dealer_id); if (c.status !== 'pending') fail(409, `Already ${c.status}`);
  const note = txt(body.note, 500); const decision = body.decision;
  if (!['accept', 'reject'].includes(decision)) fail(400, 'Decision must be accept or reject');
  if (note.length < 3) fail(400, 'Write a note for the dealer');
  if (decision === 'accept') {
    const l = db.prepare('SELECT * FROM leads WHERE id = ?').get(c.matched_lead_id); if (!l) fail(409, 'The matched enquiry no longer exists');
    if (!l.dealer_id) { db.prepare('UPDATE leads SET dealer_id = ? WHERE id = ?').run(d.id, l.id); audit(u, 'lead_dealer_attributed', 'lead', l.id, { dealer_id: d.id, claim_id: c.id }); }
    else db.prepare('INSERT OR REPLACE INTO dealer_shares (dealer_id, lead_id, granted_by, reason, created_at) VALUES (?,?,?,?,?)').run(d.id, l.id, u.id, `Duplicate check ${c.id}: ${note}`, Date.now());
  }
  db.prepare('UPDATE dealer_enquiry_claims SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ?').run(decision === 'accept' ? 'accepted' : 'rejected', u.id, Date.now(), note, c.id);
  audit(u, `dealer_claim_${decision}ed`, 'dealer', d.id, { claim_id: c.id, matched_lead_id: c.matched_lead_id, note });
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
function messages(u, q = {}) {
  need(u, 'manage'); const ids = dealers(u).map((d) => d.id); const nm = names();
  const rows = db.prepare('SELECT * FROM dealer_messages ORDER BY created_at DESC LIMIT 1000').all().filter((m) => ids.includes(m.dealer_id) && (!q.status || m.status === q.status) && (!q.dealer_id || m.dealer_id === q.dealer_id));
  return { rows: rows.map((m) => ({ ...m, kind_label: portal.MSG_KINDS[m.kind] || m.kind, author: nm.get(m.author_id), dealer: (db.prepare('SELECT name FROM dealers WHERE id = ?').get(m.dealer_id) || {}).name, answered_by_name: nm.get(m.answered_by) || null })) };
}
function reply(u, body = {}) {
  need(u, 'manage');
  const parent = body.parent_id ? db.prepare('SELECT * FROM dealer_messages WHERE id = ?').get(Number(body.parent_id)) : null;
  const dealerId = parent ? parent.dealer_id : txt(body.dealer_id, 40); const d = dealerFor(u, dealerId);
  const type = parent ? parent.entity_type : txt(body.entity_type, 20); const entityId = parent ? parent.entity_id : txt(body.entity_id, 40) || null;
  if (!['enquiry', 'customer', 'quotation', 'order', 'service', 'spare', 'profile', 'general'].includes(type)) fail(400, 'Choose the record');
  if (!parent && entityId && type === 'enquiry' && !portal.leadIds(d).includes(entityId) && !String(entityId).startsWith('DCL-')) fail(404, 'That enquiry is not linked to this dealer');
  const text = txt(body.body, 2000); if (text.length < 2) fail(400, 'Write the reply');
  const kind = body.kind === 'info_request' ? 'info_request' : 'reply';
  const mid = db.prepare('INSERT INTO dealer_messages (dealer_id, entity_type, entity_id, kind, body, from_dealer, author_id, status, parent_id, created_at) VALUES (?,?,?,?,?,0,?,?,?,?)').run(d.id, type, entityId, kind, text, u.id, kind === 'info_request' ? 'open' : 'sent', parent ? parent.id : null, Date.now()).lastInsertRowid;
  if (parent) db.prepare("UPDATE dealer_messages SET status = 'answered', answered_by = ?, answered_at = ? WHERE id = ?").run(u.id, Date.now(), parent.id);
  audit(u, kind === 'info_request' ? 'dealer_info_requested' : 'dealer_message_replied', 'dealer', d.id, { message_id: mid, entity_type: type, entity_id: entityId });
  portal.ring(portal.dealerUsers(d), `dlrep:${mid}`, kind === 'info_request' ? `Technopac needs more information: ${entityId || type}` : `Reply from Technopac: ${entityId || type}`, text.slice(0, 200), null);
  return messages(u, {});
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
const canAnnounce = (u) => isSA(u) || u.tier === 'marketing_manager' || perm(u, 'E');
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

module.exports = { overview, dealerDetail, setDealerFields, createLogin, loginAction, saveSettings, shareLead, claims, decideClaim, profileRequests, decideProfile, messages, reply, spareRows, setSpare, announcements, saveAnnouncement, canManage };
