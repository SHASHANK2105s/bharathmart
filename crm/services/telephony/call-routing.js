'use strict';
/**
 * Live inbound routing for the phone provider (8 Nov 2026): sticky agent + automatic call distribution (ACD).
 * The provider's call flow (for example Exotel's Connect applet with a dynamic URL) asks the CRM whom to ring for an
 * incoming call; the CRM answers with phone numbers in the order to try:
 *   1. Sticky agent: a known caller's own salesperson, when Active.
 *   2. ACD: Active people of that department, in the caller's state first, taking turns (least recently given a call),
 *      up to the limit.
 *   3. The fallback desk number (settings / config) last.
 * People on a break, offline or without a business mobile number are skipped. The same priorities as
 * routeInboundCall (services/telephony/index.js), which the simulator uses.
 */
const db = require('../../db');
const telephonyConfig = require('../../config/telephony');

function digits(n) { return String(n || '').replace(/\D/g, ''); }
function e164(n) {
  const d = digits(n);
  if (d.length === 10 && /^[6-9]/.test(d)) return `+91${d}`;
  if (d.length === 12 && d.startsWith('91')) return `+${d}`;
  if (d.length === 11 && d.startsWith('0')) return `+91${d.slice(1)}`;
  return d.length >= 8 ? `+${d}` : null;
}

function matchLead(callerNumber) {
  const d = digits(callerNumber);
  if (d.length < 7) return null;
  return db.prepare("SELECT * FROM leads WHERE phone LIKE ? ORDER BY CASE WHEN status IN ('won','lost') THEN 1 ELSE 0 END, created_at DESC LIMIT 1").get(`%${d.slice(-10)}%`) || null;
}

const COLS = 'id, name, tier, state, branch, availability_status, business_mobile_number';
const SALES_TIERS = ['sales_engineer'];
const SALES_BACKUP = ['branch_head', 'sales_manager', 'inside_sales'];
const SERVICE_TIERS = ['service_engineer', 'support', 'service_manager'];

function activeOf(tiers, state) {
  const params = [...tiers];
  let sql = `SELECT ${COLS} FROM users WHERE is_active = 1 AND availability_status = 'Active' AND business_mobile_number IS NOT NULL AND TRIM(business_mobile_number) != ''
    AND tier IN (${tiers.map(() => '?').join(',')})`;
  if (state) { sql += ' AND state = ?'; params.push(state); }
  sql += ' ORDER BY COALESCE(last_assigned_at, 0) ASC, id ASC';
  return db.prepare(sql).all(...params);
}

/**
 * @returns {{ department, lead, agents: [{id,name,tier,number,reason}], fallback: {id,name,number}|null, note }}
 */
function rankInboundAgents({ callerNumber, dialedNumber, department, limit = 3 } = {}) {
  const dept = String(department || telephonyConfig.getDepartmentByNumber(dialedNumber) || 'sales').toLowerCase() === 'service' ? 'service' : 'sales';
  const lead = matchLead(callerNumber);
  const agents = []; const seen = new Set();
  const add = (u, reason) => {
    if (!u || seen.has(u.id) || agents.length >= limit) return;
    const number = e164(u.business_mobile_number); if (!number) return;
    seen.add(u.id); agents.push({ id: u.id, name: u.name, tier: u.tier, number, reason });
  };
  const notes = [];
  if (dept === 'sales' && lead && lead.owner_id) {
    const owner = db.prepare(`SELECT ${COLS} FROM users WHERE id = ? AND is_active = 1`).get(lead.owner_id);
    if (owner && owner.availability_status === 'Active') add(owner, 'own salesperson');
    else if (owner) notes.push(`${owner.name} is ${owner.availability_status || 'not available'}`);
  }
  const state = lead && lead.state ? lead.state : null;
  const primary = dept === 'service' ? SERVICE_TIERS : SALES_TIERS;
  if (state) activeOf(primary, state).forEach((u) => add(u, `on duty in ${state}`));
  activeOf(primary, null).forEach((u) => add(u, 'on duty'));
  if (dept === 'sales') {
    if (state) activeOf(SALES_BACKUP, state).forEach((u) => add(u, `backup in ${state}`));
    activeOf(SALES_BACKUP, null).forEach((u) => add(u, 'backup'));
  }
  const fbId = telephonyConfig.fallbackAgentId || 1;
  const fb = db.prepare(`SELECT ${COLS} FROM users WHERE id = ?`).get(fbId);
  const fallback = fb && e164(fb.business_mobile_number) && !seen.has(fb.id) ? { id: fb.id, name: fb.name, number: e164(fb.business_mobile_number) } : null;
  return { department: dept, lead, agents, fallback, note: notes.join('; ') };
}

/** Marks the first non-owner agent as just given a call, so the next call goes to the next person (taking turns). */
function markTurn(ranked) {
  const first = ranked.agents.find((a) => a.reason !== 'own salesperson');
  if (first) { try { db.prepare('UPDATE users SET last_assigned_at = ? WHERE id = ?').run(Date.now(), first.id); } catch (_) { /* optional */ } }
}

/**
 * Registers the incoming call (status ringing) for the first person to ring, so their screen shows the caller and the
 * provider's later status webhook (same CallSid) updates this record. Returns the call id.
 */
function registerRinging({ providerCallId, callerNumber, dialedNumber, ranked }) {
  if (!providerCallId) return null;
  const existing = db.prepare('SELECT id FROM telephony_calls WHERE provider_call_id = ?').get(providerCallId);
  if (existing) return existing.id;
  const now = Date.now();
  const target = ranked.agents[0] || ranked.fallback || { id: telephonyConfig.fallbackAgentId || 1 };
  const id = db.nextSequentialId ? db.nextSequentialId('telephony_calls', 'CALL-') : `CALL-${now}`;
  db.prepare(`INSERT INTO telephony_calls (id, lead_id, salesperson_id, department, direction, provider, provider_call_id, caller_number, recipient_number,
      business_number, status, started_at, duration_seconds, recording_status, notes, metadata, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'inbound', ?, ?, ?, ?, ?, 'ringing', ?, 0, 'none', ?, ?, ?, ?)`).run(
    id, ranked.lead ? ranked.lead.id : null, target.id, ranked.department, telephonyConfig.provider || 'unconfigured', providerCallId,
    e164(callerNumber) || String(callerNumber || 'Unknown'), target.number || null, dialedNumber || telephonyConfig.getDepartmentNumber(ranked.department),
    now, `Routed: ${ranked.agents.map((a) => `${a.name} (${a.reason})`).join(' > ') || 'no one on duty'}${ranked.fallback ? ` > ${ranked.fallback.name} (fallback)` : ''}`,
    JSON.stringify({ routing: { agents: ranked.agents.map((a) => a.id), fallback: ranked.fallback && ranked.fallback.id, note: ranked.note } }), now, now);
  return id;
}

module.exports = { rankInboundAgents, markTurn, registerRinging, e164, matchLead };
