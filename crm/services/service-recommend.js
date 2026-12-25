'use strict';
/**
 * Engineer recommendation (20 Dec 2026, Support Coordinator 2.10 completion). One scoring for every screen: the Service
 * Manager's "Assign" list, the coordinator's assignment view and the recommendation written on a new ticket.
 * Looks at: territory (state, city cover, distance when the customer's place is known), machine skills, language, duty
 * and leave today, open tickets and visits today. The CRM only recommends; the Service Manager assigns.
 */
const db = require('../db');
const core = require('./service-ops-core');

const { num, same, inList, today } = core;
const words = (s) => String(s || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
const OPEN_SQL = "('new','assigned','visit_scheduled','in_progress')";

function workloadMap(ids) {
  if (!ids.length) return new Map();
  return new Map(db.prepare(`SELECT owner_id, COUNT(*) n FROM service_complaints WHERE status IN ${OPEN_SQL} AND owner_id IN (${inList(ids)}) GROUP BY owner_id`).all(...ids).map((r) => [Number(r.owner_id), r.n]));
}
function visitsOn(ids, day) {
  if (!ids.length) return new Map();
  return new Map(db.prepare(`SELECT owner_id, COUNT(*) n FROM service_visits WHERE scheduled_date = ? AND COALESCE(status,'') NOT IN ('cancelled','completed') AND owner_id IN (${inList(ids)}) GROUP BY owner_id`).all(day, ...ids).map((r) => [Number(r.owner_id), r.n]));
}

/** Every engineer of the pool scored for this ticket (best first). blocked = cannot be chosen; fit = skills match. */
function rank(t, pool, { emergency = false } = {}) {
  const rules = core.getRules();
  const ids = pool.map((e) => Number(e.id));
  const load = workloadMap(ids); const leave = core.leaveToday(ids); const visitsToday = visitsOn(ids, today());
  const { isEngineerAvailable } = require('./service-assignment');
  const languages = require('../config/languages');
  const att = new Map(); let attCount = 0;
  try { db.prepare('SELECT user_id, status FROM attendance WHERE work_date = ?').all(new Date().toISOString().slice(0, 10)).forEach((r) => { att.set(r.user_id, r.status); attCount += 1; }); } catch (_) { /* no attendance table */ }
  let dist = new Map();
  try {
    const near = require('./nearest-staff'); const loc = near.savedCustomerLocation(t.lead_id);
    if (loc) { const r = near.rank(loc, { role: 'service', limit: 500 }); if (r && r.candidates) dist = new Map(r.candidates.map((c) => [Number(c.user_id), c.distance_km])); }
  } catch (_) { dist = new Map(); }
  const info = core.machineInfo(t);
  const need = new Set([...words(t.product), ...words(info.machine && info.machine.category), ...words(info.machine && info.machine.model)]);
  const wants = t.preferred_language ? languages.canonicalLanguage(t.preferred_language) : null;
  return pool.map((e) => {
    const why = []; let score = 0; let eligible = true; let blocked = null; let fit = true;
    const skills = [...words(e.skills), ...words(e.assigned_products)];
    const hit = skills.filter((s) => need.has(s));
    if (!skills.length) { score += 15; why.push('General engineer (no skills listed)'); }
    else if (hit.length) { score += 40; why.push(`Skilled: ${[...new Set(hit)].join(', ')}`); }
    else { why.push('No matching machine skill'); if (need.size) fit = false; }
    if (wants) { if (languages.speaks(e, wants)) { score += 20; why.push(`Speaks ${wants}`); } else why.push(`${wants} not listed`); }
    const km = dist.get(Number(e.id));
    const cities = [...String(e.assigned_cities || '').split(','), e.base_city, e.city].map((c) => String(c || '').trim().toLowerCase()).filter(Boolean);
    if (km != null) { const p = Math.max(0, 30 - Math.round(km / 5)); score += p; why.push(`${Math.round(km)} km away`); }
    else if (t.city && cities.includes(String(t.city).trim().toLowerCase())) { score += 25; why.push(`Covers ${t.city}`); }
    else if (same(e.state, t.state)) { score += 10; why.push(`Works in ${t.state}`); }
    else { why.push('Outside the customer\'s state'); fit = false; }
    const open = load.get(Number(e.id)) || 0;
    score -= open * 3; why.push(`${open} open ticket${open === 1 ? '' : 's'}`);
    const vt = visitsToday.get(Number(e.id)) || 0;
    if (['urgent', 'high'].includes(t.priority) || emergency) { score -= vt * 5; if (vt) why.push(`${vt} visit${vt === 1 ? '' : 's'} today`); }
    const available = isEngineerAvailable({ ...e, is_active: e.is_active }, att, attCount);
    if (!available) { score -= emergency ? 25 : 10; why.push('Not on duty right now'); }
    const lv = leave.get(Number(e.id));
    if (e.is_active !== 1) { eligible = false; blocked = 'Inactive'; }
    else if (lv) { eligible = false; blocked = `On ${lv.leave_type || ''} leave until ${lv.end_date}`.replace('  ', ' '); }
    else if (open >= rules.overload_max) {
      if (emergency) { score -= 20; why.push(`Overloaded (${open}/${rules.overload_max}): emergency only`); }
      else { eligible = false; blocked = `Overloaded (${open} of ${rules.overload_max} open)`; }
    }
    return { id: e.id, name: e.name, state: e.state, city: e.base_city || e.city || null, skills: e.skills || e.assigned_products || null, open, visits_today: vt, available,
      distance_km: km != null ? Math.round(km) : null, score, eligible, fit, blocked, why, current: Number(t.owner_id) === Number(e.id), overloaded: open >= rules.overload_max, on_leave: !!lv };
  }).sort((a, b) => (b.eligible - a.eligible) || (b.fit - a.fit) || (b.score - a.score) || (a.open - b.open) || (a.id - b.id));
}

/** The recommendation for a ticket: { engineer, why, reason } - reason says in plain words why nobody can be recommended. */
function recommend(t) {
  if (!t.state) return { engineer: null, list: [], reason: 'The state is not known yet' };
  const pool = db.prepare("SELECT * FROM users WHERE tier = 'service_engineer' AND role = 'staff' AND is_active = 1").all().filter((e) => same(e.state, t.state));
  if (!pool.length) return { engineer: null, list: [], reason: `No active Service Engineer works in ${t.state}` };
  const list = rank(t, pool, { emergency: t.priority === 'urgent' });
  const good = list.filter((e) => e.eligible && e.fit);
  if (good.length) return { engineer: good[0], list: good.slice(0, 3), reason: null };
  const onLeave = list.filter((e) => e.on_leave).length; const full = list.filter((e) => !e.on_leave && e.overloaded).length; const noSkill = list.filter((e) => e.eligible && !e.fit).length;
  const parts = [onLeave ? `${onLeave} on leave` : '', full ? `${full} already full` : '', noSkill ? `${noSkill} without the skill for ${t.product || 'this machine'}` : ''].filter(Boolean);
  return { engineer: null, list: [], reason: `No Service Engineer in ${t.state} can take it now: ${parts.join(', ')}` };
}

/** Job: keeps the recommendation on waiting tickets up to date; rings the Service Manager when one becomes possible. */
function refresh() {
  core.ensureSchema();
  const rows = db.prepare(`SELECT * FROM service_complaints WHERE owner_id IS NULL AND status IN ${OPEN_SQL}`).all();
  let changed = 0; let rang = 0; const errors = [];
  rows.forEach((t) => {
    try {
      const r = recommend(t); const id = r.engineer ? Number(r.engineer.id) : null;
      if (num(t.recommended_engineer_id) === num(id) && (id || t.assignment_failure_reason === r.reason)) return;
      db.prepare('UPDATE service_complaints SET recommended_engineer_id = ?, recommended_at = ?, assignment_failure_reason = ? WHERE id = ? AND owner_id IS NULL').run(id, Date.now(), id ? WAITING : r.reason, t.id);
      changed += 1;
      if (id && !t.recommended_engineer_id) rang += core.ringOnce(core.managersFor(t.state), `rec:${t.id}:${t.reopen_count || 0}:${id}`, `Engineer now available for ${t.id}`, `${t.company || t.name}: the CRM recommends ${r.engineer.name}. Please confirm or choose another engineer.`, t.lead_id);
    } catch (e) { errors.push(`${t.id}: ${e.message}`); }
  });
  if (errors.length) throw new Error(`Recommendation failed for ${errors.length} ticket(s): ${errors.slice(0, 3).join('; ')}`);
  return { waiting: rows.length, changed, rang };
}
const WAITING = 'Waiting for the Service Manager to confirm the engineer';

module.exports = { rank, recommend, refresh, workloadMap, visitsOn, WAITING };
