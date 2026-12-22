'use strict';

/**
 * Digital Marketing hub - shared core (13 Dec 2026, owner's MARKETING_MASTER_IMPLEMENTATION brief).
 * One marketing backend for the Digital Marketing Manager (spec 2.15, tier marketing_manager) and the Digital Marketing
 * Executive / Sub Marketer (spec 2.16, tier sub_marketer). The other hub services (content, channels, leads, budget,
 * workspace) build on the existing marketing tables (marketing_campaigns, marketing_content_calendar, marketing_work_plans,
 * marketing_plan_work_items, marketing_budget_allocations ...) - nothing here is a second campaign or enquiry store.
 *
 * This file: additive schema, the Super Admin marketing policy (app_settings 'marketing_policy'; every key is read by a
 * backend rule), role helpers, executive responsibilities (SEO / Ads / Content Writer / Designer / Video Editor /
 * Website Administrator / Social Media), channel keys and de-duplicated notifications.
 */
const db = require('../db');
const { checkModulePermission } = require('./rbac-discount-engine');

const fail = (status, message, code) => { const e = new Error(message); e.status = status; if (code) e.code = code; throw e; };
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const txt = (v, max = 2000) => String(v == null ? '' : v).trim().slice(0, max);
const money = (v) => Math.round((num(v) + Number.EPSILON) * 100) / 100;
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
const istToday = (now = Date.now()) => new Date(now + 5.5 * 3600000).toISOString().slice(0, 10);
const DAY = 86400000;

const isSA = (u) => !!u && (u.role === 'admin' || u.tier === 'super_admin');
const isManager = (u) => !!u && (u.tier === 'marketing_manager' || isSA(u));
const isExec = (u) => !!u && u.tier === 'sub_marketer';
const isMarketing = (u) => isManager(u) || isExec(u);
const isIT = (u) => !!u && u.tier === 'crm_admin';
const isAccounts = (u) => !!u && (u.tier === 'accounts' || isSA(u));

// The six marketing channels of the management diagram (sections 3A-3F). Older campaign / plan channel names map here.
const CHANNELS = {
  seo: { label: 'SEO & Organic', campaign: ['SEO'], plan: ['SEO & Organic', 'SEO'] },
  meta: { label: 'Meta Ads', campaign: ['Meta Ads'], plan: ['Meta Ads'] },
  google: { label: 'Google Ads', campaign: ['Google Ads'], plan: ['Google Ads'] },
  youtube: { label: 'YouTube', campaign: ['YouTube'], plan: ['YouTube'] },
  website: { label: 'Website & CRO', campaign: ['Website'], plan: ['Website Maintenance & CRO', 'Website'] },
  social: { label: 'Social Media', campaign: ['Social Media', 'LinkedIn'], plan: ['Meta & Social Profiles', 'Social Profiles', 'Social Media'] },
};
const CHANNEL_KEYS = Object.keys(CHANNELS);
function channelKey(name, budget) {
  const n = String(name || '').trim();
  if (CHANNELS[n]) return n;
  // An older "Social Media" campaign with an advertising budget is Meta advertising; without one it is organic social.
  if (n === 'Social Media' && num(budget) > 0) return 'meta';
  for (const [k, c] of Object.entries(CHANNELS)) if (c.campaign.includes(n) || c.plan.includes(n) || c.label === n) return k;
  return null;
}
function validChannel(k) { if (!CHANNELS[k]) fail(400, 'Choose one of the six marketing channels'); return k; }

// Startup responsibilities (brief s9). One executive may hold several. Super Admin assigns them (Marketing policy page).
const RESPONSIBILITIES = {
  seo: { label: 'SEO Executive', channels: ['seo', 'website'] },
  ads: { label: 'Ads Executive', channels: ['meta', 'google'] },
  content_writer: { label: 'Content Writer', channels: CHANNEL_KEYS },
  designer: { label: 'Designer', channels: CHANNEL_KEYS },
  video_editor: { label: 'Video Editor', channels: ['youtube', 'social'] },
  website_admin: { label: 'Website Administrator', channels: ['website'] },
  social_media: { label: 'Social Media Executive', channels: ['social', 'meta'] },
};

const CONTENT_TYPES = ['post', 'story', 'email', 'blog', 'ad', 'video', 'creative', 'other', 'content_brief', 'product_spec', 'landing_copy', 'reel', 'youtube_video', 'short', 'product_demo', 'process_video', 'testimonial', 'banner', 'brochure', 'caption', 'script', 'storyboard', 'subtitles_vo', 'language_version', 'design_template'];

const DEFAULT_POLICY = {
  content_types_requiring_approval: CONTENT_TYPES.slice(),
  executive_can_publish: true,
  material_change_requires_reapproval: true,
  executive_sees_assignee: true,
  executive_lead_scope: 'own_campaigns',
  executive_can_export: false,
  delegation_max_amount: 0,
  delegation_sa_approval_above: 0,
  organic_campaign_approver: 'marketing_manager',
  strategy_approver: 'super_admin',
  low_lead_threshold_7d: 0,
  publish_reminder_hours: 24,
  approval_reminder_hours: 24,
  revision_reminder_days: 2,
  campaign_reminder_days: 1,
  attribution_window_days: 90,
  cpa_event: 'confirmed_order',
  roi_method: 'not_configured',
  recurring_tasks: [],
  report_recipients: [],
};
const POLICY_KEY = 'marketing_policy';
const POLICY_RULES = {
  content_types_requiring_approval: (v) => Array.isArray(v) && v.every((x) => CONTENT_TYPES.includes(x)),
  executive_can_publish: (v) => typeof v === 'boolean',
  material_change_requires_reapproval: (v) => v === true, // a material change always needs approval again (brief s15); kept visible, cannot be switched off
  executive_sees_assignee: (v) => typeof v === 'boolean',
  executive_lead_scope: (v) => ['own_campaigns', 'all_marketing'].includes(v),
  executive_can_export: (v) => typeof v === 'boolean',
  delegation_max_amount: (v) => Number.isFinite(v) && v >= 0 && v <= 1e10,
  delegation_sa_approval_above: (v) => Number.isFinite(v) && v >= 0 && v <= 1e10,
  organic_campaign_approver: (v) => ['marketing_manager', 'super_admin'].includes(v),
  strategy_approver: (v) => ['super_admin'].includes(v), // the manager cannot approve their own plan
  low_lead_threshold_7d: (v) => Number.isInteger(v) && v >= 0 && v <= 100000,
  publish_reminder_hours: (v) => Number.isInteger(v) && v >= 1 && v <= 720,
  approval_reminder_hours: (v) => Number.isInteger(v) && v >= 1 && v <= 720,
  revision_reminder_days: (v) => Number.isInteger(v) && v >= 1 && v <= 60,
  campaign_reminder_days: (v) => Number.isInteger(v) && v >= 0 && v <= 30,
  attribution_window_days: (v) => Number.isInteger(v) && v >= 1 && v <= 730,
  cpa_event: (v) => ['confirmed_order', 'quotation', 'qualified'].includes(v),
  roi_method: (v) => ['not_configured'].includes(v), // profit-based ROI needs gross margin, which stays restricted for marketing
  recurring_tasks: (v) => Array.isArray(v) && v.length <= 50,
  report_recipients: (v) => Array.isArray(v) && v.length <= 20 && v.every((x) => Number.isInteger(x) && x > 0),
};

let ready = false;
function addCols(table, defs) {
  const have = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
  for (const [name, def] of defs) if (!have.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${def}`);
}
function ensureSchema() {
  if (ready) return;
  try { require('./marketing-workplan').ensureSchema(); } catch (_) { /* workplan creates its tables on first use */ }
  try { require('./marketing-desk').ensureSchema(); } catch (_) { /* same */ }
  try { require('./marketing-collab').board; } catch (_) { /* optional */ }
  db.exec(`
    CREATE TABLE IF NOT EXISTS marketing_responsibilities (
      user_id INTEGER NOT NULL, responsibility TEXT NOT NULL, assigned_by INTEGER NOT NULL, assigned_at INTEGER NOT NULL,
      PRIMARY KEY(user_id, responsibility));
    CREATE TABLE IF NOT EXISTS marketing_budget_delegations (
      id TEXT PRIMARY KEY, campaign_id TEXT NOT NULL, user_id INTEGER NOT NULL, amount REAL NOT NULL, reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active', granted_by INTEGER, granted_at INTEGER, requested_by INTEGER, requested_at INTEGER,
      decided_by INTEGER, decided_at INTEGER, decision_note TEXT, revoked_by INTEGER, revoked_at INTEGER, revoke_reason TEXT);
    CREATE INDEX IF NOT EXISTS idx_mbd_campaign_user ON marketing_budget_delegations(campaign_id, user_id, status);
    CREATE TABLE IF NOT EXISTS marketing_content_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT, content_id TEXT NOT NULL, version INTEGER NOT NULL, status_before TEXT,
      snapshot_json TEXT NOT NULL, reason TEXT, created_by INTEGER NOT NULL, created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_mcv_content ON marketing_content_versions(content_id, version);
    CREATE TABLE IF NOT EXISTS marketing_channel_records (
      id TEXT PRIMARY KEY, channel TEXT NOT NULL, record_type TEXT NOT NULL, title TEXT NOT NULL, campaign_id TEXT,
      owner_id INTEGER, status TEXT NOT NULL DEFAULT 'planned', stage TEXT, priority TEXT NOT NULL DEFAULT 'medium',
      due_date TEXT, page_url TEXT, external_id TEXT, data_json TEXT NOT NULL DEFAULT '{}', evidence_url TEXT,
      review_note TEXT, approved_by INTEGER, approved_at INTEGER, created_by INTEGER NOT NULL, created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL, completed_at INTEGER);
    CREATE INDEX IF NOT EXISTS idx_mcr_channel ON marketing_channel_records(channel, record_type, status);
    CREATE INDEX IF NOT EXISTS idx_mcr_owner ON marketing_channel_records(owner_id, status);
    CREATE TABLE IF NOT EXISTS marketing_channel_metrics (
      id INTEGER PRIMARY KEY AUTOINCREMENT, channel TEXT NOT NULL, metric_date TEXT NOT NULL, campaign_key TEXT NOT NULL DEFAULT '',
      ref_key TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT 'manual', provider TEXT, metrics_json TEXT NOT NULL DEFAULT '{}',
      import_batch_id TEXT, entered_by INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
      UNIQUE(channel, metric_date, campaign_key, ref_key));
    CREATE INDEX IF NOT EXISTS idx_mcm_date ON marketing_channel_metrics(channel, metric_date);
    CREATE TABLE IF NOT EXISTS marketing_import_batches (
      id TEXT PRIMARY KEY, channel TEXT NOT NULL, file_name TEXT, rows_total INTEGER NOT NULL, inserted INTEGER NOT NULL,
      updated INTEGER NOT NULL, skipped INTEGER NOT NULL, errors_json TEXT, imported_by INTEGER NOT NULL, imported_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS marketing_integrations (
      provider TEXT PRIMARY KEY, label TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'not_configured', account_ref TEXT,
      manual_source INTEGER NOT NULL DEFAULT 0, last_verified_at INTEGER, last_sync_at INTEGER, last_success_at INTEGER,
      last_error TEXT, failure_count INTEGER NOT NULL DEFAULT 0, updated_by INTEGER, updated_at INTEGER);
    CREATE TABLE IF NOT EXISTS marketing_sync_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT, provider TEXT NOT NULL, kind TEXT NOT NULL, started_at INTEGER NOT NULL,
      finished_at INTEGER, result TEXT NOT NULL, records INTEGER NOT NULL DEFAULT 0, error TEXT, attempt INTEGER NOT NULL DEFAULT 1,
      retry_of INTEGER, triggered_by INTEGER);
    CREATE INDEX IF NOT EXISTS idx_msr_provider ON marketing_sync_runs(provider, started_at);
    CREATE TABLE IF NOT EXISTS marketing_webhook_deliveries (
      provider TEXT NOT NULL, delivery_id TEXT NOT NULL, received_at INTEGER NOT NULL, result TEXT NOT NULL, lead_id TEXT, detail TEXT,
      PRIMARY KEY(provider, delivery_id));
    CREATE TABLE IF NOT EXISTS marketing_attribution (
      lead_id TEXT PRIMARY KEY, method TEXT NOT NULL, campaign_id TEXT, utm_source TEXT, utm_medium TEXT, utm_campaign TEXT,
      utm_content TEXT, utm_term TEXT, landing_page TEXT, external_campaign_id TEXT, external_ad_id TEXT, lead_form_id TEXT,
      gclid TEXT, fbclid TEXT, original_source TEXT, captured_at INTEGER NOT NULL, submitted_by INTEGER, recorded_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_mattr_campaign ON marketing_attribution(campaign_id);
    CREATE TABLE IF NOT EXISTS marketing_utm_links (
      id INTEGER PRIMARY KEY AUTOINCREMENT, campaign_id TEXT, url TEXT NOT NULL, utm_source TEXT NOT NULL, utm_medium TEXT NOT NULL,
      utm_campaign TEXT NOT NULL, utm_content TEXT, utm_term TEXT, created_by INTEGER NOT NULL, created_at INTEGER NOT NULL,
      UNIQUE(url));
    CREATE TABLE IF NOT EXISTS marketing_lead_feedback (
      id INTEGER PRIMARY KEY AUTOINCREMENT, lead_id TEXT NOT NULL, reason TEXT NOT NULL, note TEXT, campaign_id TEXT,
      ad_ref TEXT, keyword TEXT, audience TEXT, landing_page TEXT, lead_form_id TEXT, submitted_by INTEGER NOT NULL, submitted_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_mlf_lead ON marketing_lead_feedback(lead_id);
    CREATE TABLE IF NOT EXISTS marketing_assets (
      id TEXT PRIMARY KEY, library TEXT NOT NULL, category TEXT NOT NULL, title TEXT NOT NULL, description TEXT,
      campaign_id TEXT, content_id TEXT, plan_id TEXT, file_name TEXT, stored_name TEXT, mime TEXT, size_bytes INTEGER,
      sha256 TEXT, external_url TEXT, version INTEGER NOT NULL DEFAULT 1, parent_id TEXT, approval_status TEXT NOT NULL DEFAULT 'pending',
      confidential INTEGER NOT NULL DEFAULT 0, uploaded_by INTEGER NOT NULL, approved_by INTEGER, approved_at INTEGER,
      review_note TEXT, archived INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_masset_lib ON marketing_assets(library, category, archived);
    CREATE INDEX IF NOT EXISTS idx_masset_sha ON marketing_assets(sha256);
    CREATE TABLE IF NOT EXISTS marketing_plan_research (
      id INTEGER PRIMARY KEY AUTOINCREMENT, plan_id TEXT NOT NULL, kind TEXT NOT NULL, body TEXT NOT NULL,
      created_by INTEGER NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS marketing_plan_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT, plan_id TEXT NOT NULL, snapshot_json TEXT NOT NULL, reason TEXT,
      created_by INTEGER NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS marketing_recurring_runs (
      template_key TEXT NOT NULL, period TEXT NOT NULL, item_id TEXT, created_at INTEGER NOT NULL, PRIMARY KEY(template_key, period));
  `);
  addCols('marketing_content_calendar', [['version', 'INTEGER NOT NULL DEFAULT 1'], ['work_stage', "TEXT NOT NULL DEFAULT 'assigned'"], ['publish_mode', 'TEXT'],
    ['publish_evidence_url', 'TEXT'], ['publish_failed_reason', 'TEXT'], ['publish_failed_at', 'INTEGER'], ['scheduled_confirmed_at', 'INTEGER'],
    ['performance_reviewed_at', 'INTEGER'], ['archived_at', 'INTEGER'], ['language', 'TEXT'], ['objective', 'TEXT'], ['audience', 'TEXT'],
    ['geography', 'TEXT'], ['product', 'TEXT'], ['priority', "TEXT NOT NULL DEFAULT 'medium'"], ['due_date', 'TEXT'], ['instructions', 'TEXT'],
    ['reference_url', 'TEXT'], ['assigned_by', 'INTEGER'], ['assigned_at', 'INTEGER']]);
  addCols('marketing_campaigns', [['plan_id', 'TEXT'], ['owner_id', 'INTEGER'], ['assignees_json', "TEXT NOT NULL DEFAULT '[]'"], ['industry', 'TEXT'],
    ['geography', 'TEXT'], ['external_platform', 'TEXT'], ['external_campaign_id', 'TEXT'], ['paused_at', 'INTEGER'], ['pause_reason', 'TEXT'],
    ['manager_reviewed_by', 'INTEGER'], ['manager_reviewed_at', 'INTEGER'], ['manager_review_note', 'TEXT'], ['performance_reviewed_at', 'INTEGER'],
    ['performance_review_note', 'TEXT'], ['archived_at', 'INTEGER'], ['submitted_at', 'INTEGER']]);
  addCols('marketing_work_plans', [['approval_status', "TEXT NOT NULL DEFAULT 'draft'"], ['submitted_at', 'INTEGER'], ['approved_by', 'INTEGER'],
    ['approved_at', 'INTEGER'], ['approval_note', 'TEXT'], ['products', 'TEXT'], ['segments', 'TEXT'], ['states_cities', 'TEXT'],
    ['channels_json', "TEXT NOT NULL DEFAULT '[]'"], ['proposed_budget', 'REAL'], ['key_activities', 'TEXT'], ['personas', 'TEXT']]);
  addCols('marketing_budget_revisions', [['kind', "TEXT NOT NULL DEFAULT 'increase'"], ['target_allocation_id', 'TEXT'], ['recommended_by', 'INTEGER'],
    ['recommendation', 'TEXT']]);
  addCols('marketing_plan_costs', [['payment_updated_by', 'INTEGER'], ['payment_updated_at', 'INTEGER'], ['invoice_asset_id', 'TEXT'], ['campaign_id', 'TEXT']]);
  addCols('marketing_optimization_reviews', [['channel', 'TEXT'], ['supporting_data', 'TEXT'], ['expected_outcome', 'TEXT'], ['before_metrics_json', "TEXT NOT NULL DEFAULT '{}'"],
    ['after_metrics_json', "TEXT NOT NULL DEFAULT '{}'"], ['approval_status', "TEXT NOT NULL DEFAULT 'not_required'"], ['approved_by', 'INTEGER'],
    ['approved_at', 'INTEGER'], ['implementation_date', 'TEXT'], ['final_review', 'TEXT'], ['variants_json', "TEXT NOT NULL DEFAULT '[]'"]]);
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_mkt_campaign_external ON marketing_campaigns(external_platform, external_campaign_id) WHERE external_campaign_id IS NOT NULL AND external_campaign_id <> ''");
  ready = true;
}

/* ---------------------------------------------------------------- policy */
function getPolicy() {
  ensureSchema();
  let stored = {};
  try { const row = db.prepare('SELECT value FROM app_settings WHERE key=?').get(POLICY_KEY); stored = row ? JSON.parse(row.value || '{}') : {}; } catch (_) { stored = {}; }
  const out = { ...DEFAULT_POLICY };
  for (const k of Object.keys(DEFAULT_POLICY)) if (stored[k] !== undefined && POLICY_RULES[k](stored[k])) out[k] = stored[k];
  return out;
}
function cleanRecurring(list) {
  const { CHANNELS: C } = module.exports;
  return list.map((t, i) => {
    const title = txt(t && t.title, 160); const channel = txt(t && t.channel, 20); const every = txt(t && t.every, 10);
    if (title.length < 3 || !C[channel] || !['weekly', 'monthly'].includes(every)) fail(400, `Recurring task ${i + 1}: give a title, one of the six channels and weekly or monthly`);
    const planId = txt(t.plan_id, 40); if (!planId || !db.prepare('SELECT id FROM marketing_work_plans WHERE id=?').get(planId)) fail(400, `Recurring task ${i + 1}: choose an existing marketing plan`);
    const ownerId = t.owner_id ? Number(t.owner_id) : null;
    if (ownerId && !db.prepare("SELECT id FROM users WHERE id=? AND is_active=1 AND tier IN ('marketing_manager','sub_marketer')").get(ownerId)) fail(400, `Recurring task ${i + 1}: choose an active marketing employee`);
    const key = txt(t.key, 40) || `rt${i + 1}-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24)}`;
    return { key, title, channel, every, plan_id: planId, owner_id: ownerId, work_type: ['content', 'campaign', 'audit', 'reporting', 'optimization', 'website', 'other'].includes(t.work_type) ? t.work_type : 'other' };
  });
}
function setPolicy(user, input = {}, reason) {
  ensureSchema();
  if (!isSA(user)) fail(403, 'Only the Super Admin changes marketing rules');
  const why = txt(reason, 500); if (why.length < 10) fail(400, 'Give a reason of at least 10 characters for this change', 'REASON_REQUIRED');
  const old = getPolicy(); const next = { ...old }; const changes = [];
  for (const [k, raw] of Object.entries(input || {})) {
    if (!(k in DEFAULT_POLICY)) fail(400, `Unknown marketing rule: ${k}`);
    let v = raw;
    if (['delegation_max_amount', 'delegation_sa_approval_above'].includes(k)) v = Number(raw);
    if (['low_lead_threshold_7d', 'publish_reminder_hours', 'approval_reminder_hours', 'revision_reminder_days', 'campaign_reminder_days', 'attribution_window_days'].includes(k)) v = Number(raw);
    if (k === 'report_recipients' && Array.isArray(raw)) v = raw.map(Number);
    if (k === 'recurring_tasks' && Array.isArray(raw)) v = cleanRecurring(raw);
    if (!POLICY_RULES[k](v)) fail(400, `The value for ${k.replace(/_/g, ' ')} is not allowed`);
    if (JSON.stringify(old[k]) !== JSON.stringify(v)) { changes.push({ key: k, old: old[k], new: v }); next[k] = v; }
  }
  if (!changes.length) return { policy: old, changes: [] };
  db.prepare(`INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES (?,?,?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_by=excluded.updated_by, updated_at=excluded.updated_at`).run(POLICY_KEY, JSON.stringify(next), user.id, Date.now());
  audit(user, 'marketing_policy_changed', 'app_settings', POLICY_KEY, { changes, reason: why });
  return { policy: next, changes };
}

/* ---------------------------------------------------------------- people */
function audit(user, action, type, id, details) {
  try { require('../routes/audit-log').audit(user ? user.id : null, action, type, String(id), details || {}); } catch (_) { /* audit never blocks */ }
}
function guard(u, action = 'V') {
  ensureSchema();
  if (!isMarketing(u)) fail(403, 'This is for the Digital Marketing team');
  if (!isSA(u) && !checkModulePermission(u, 'digital_marketing', action)) fail(403, 'Your role does not have this Digital Marketing right');
}
function assertManager(u, what) { if (!isManager(u)) fail(403, what || 'Only the Digital Marketing Manager can do this'); }
const nameMap = () => new Map(db.prepare('SELECT id, name FROM users').all().map((u) => [Number(u.id), u.name]));
function team() {
  return db.prepare("SELECT id, name, tier, designation, state, branch, email FROM users WHERE is_active=1 AND tier IN ('marketing_manager','sub_marketer') ORDER BY tier, name").all();
}
function responsibilitiesOf(userId) {
  ensureSchema();
  return db.prepare('SELECT responsibility FROM marketing_responsibilities WHERE user_id=? ORDER BY responsibility').all(Number(userId)).map((r) => r.responsibility);
}
function setResponsibilities(user, userId, list, reason) {
  ensureSchema();
  if (!isSA(user)) fail(403, 'Only the Super Admin assigns marketing responsibilities');
  const why = txt(reason, 500); if (why.length < 10) fail(400, 'Give a reason of at least 10 characters', 'REASON_REQUIRED');
  const target = db.prepare("SELECT id, name, tier FROM users WHERE id=? AND is_active=1 AND tier IN ('marketing_manager','sub_marketer')").get(Number(userId));
  if (!target) fail(404, 'Choose an active marketing employee');
  const next = [...new Set((list || []).map(String))];
  if (next.some((r) => !RESPONSIBILITIES[r])) fail(400, 'Unknown responsibility');
  const old = responsibilitiesOf(target.id);
  const now = Date.now();
  db.transaction(() => {
    db.prepare('DELETE FROM marketing_responsibilities WHERE user_id=?').run(target.id);
    for (const r of next) db.prepare('INSERT INTO marketing_responsibilities (user_id, responsibility, assigned_by, assigned_at) VALUES (?,?,?,?)').run(target.id, r, user.id, now);
  })();
  audit(user, 'marketing_responsibilities_changed', 'user', target.id, { old, new: next, reason: why });
  return { user_id: target.id, responsibilities: next };
}
/** Channels an employee may work on: configured responsibilities first, then the older designation specialty, else all. */
function userChannels(u) {
  if (!u || isManager(u)) return CHANNEL_KEYS.slice();
  const resp = responsibilitiesOf(u.id);
  if (resp.length) return [...new Set(resp.flatMap((r) => RESPONSIBILITIES[r].channels))];
  try {
    const sp = require('./marketing-specialties');
    if (sp.isSpecialist(u)) return CHANNEL_KEYS.filter((k) => CHANNELS[k].plan.some((p) => sp.canTakeWork(u, p, 'campaign')) || CHANNELS[k].campaign.some((p) => sp.canTakeWork(u, p, 'campaign')));
  } catch (_) { /* designation-free accounts work on every channel */ }
  return CHANNEL_KEYS.slice();
}
function assertChannel(u, k) { if (!userChannels(u).includes(k)) fail(403, `${CHANNELS[k] ? CHANNELS[k].label : 'This channel'} is outside your marketing responsibilities`); }

/* ---------------------------------------------------------------- notifications */
// One notice per key and person (notifications UNIQUE(type, entity_type, entity_id, day_offset)): repeated sweeps never duplicate.
function notify(userIds, key, title, message, leadId) {
  let sent = 0;
  const { insertNotification } = require('../routes/notifications');
  for (const uid of [...new Set((userIds || []).map(Number).filter(Boolean))]) {
    try { if (insertNotification('marketing_event', 0, { entity_id: `mkt:${key}:${uid}`, lead_id: leadId || null, user_id: uid, due_at: null, title: txt(title, 200), message: txt(message, 1000) })) sent += 1; } catch (_) { /* a notice never blocks the action */ }
  }
  return sent;
}
const managerIds = () => db.prepare("SELECT id FROM users WHERE is_active=1 AND tier='marketing_manager'").all().map((r) => r.id);
const saIds = () => db.prepare("SELECT id FROM users WHERE is_active=1 AND tier='super_admin'").all().map((r) => r.id);
const maskPhone = (p) => { const d = String(p || '').replace(/\D/g, ''); return d ? `•••••${d.slice(-3)}` : null; };
function nextId(table, prefix) { return db.nextSequentialId(table, prefix); }
function safeUrl(v, label) {
  const value = txt(v, 1000); if (!value) return null;
  let u; try { u = new URL(value); } catch (_) { fail(400, `Enter a valid ${label}`); }
  if (!['http:', 'https:'].includes(u.protocol)) fail(400, `${label} must be an http or https link`);
  return u.toString();
}

module.exports = {
  db, fail, num, txt, money, isDate, istToday, DAY, isSA, isManager, isExec, isMarketing, isIT, isAccounts,
  CHANNELS, CHANNEL_KEYS, channelKey, validChannel, RESPONSIBILITIES, CONTENT_TYPES, DEFAULT_POLICY, POLICY_KEY,
  ensureSchema, getPolicy, setPolicy, audit, guard, assertManager, nameMap, team, responsibilitiesOf, setResponsibilities,
  userChannels, assertChannel, notify, managerIds, saIds, maskPhone, nextId, safeUrl, addCols,
};
