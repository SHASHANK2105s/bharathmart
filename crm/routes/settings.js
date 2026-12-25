const express = require('express');
const db = require('../db');
const { requireAuth, requireTier, requireModulePermission } = require('../middleware/auth');
const { audit } = require('./audit-log');
const {
  encryptSecret,
  decryptSecret,
  isEncrypted,
  isEncryptionAvailable,
} = require('../services/secret-crypto');

const router = express.Router();
router.use(requireAuth);

// ---- Generic app_settings key/value store ----
function getSetting(key, defaultValue) {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key);
  return row ? JSON.parse(row.value) : defaultValue;
}
function getSettingAuditValue(key, value) {
  if (key !== 'integration_credentials' || !value || typeof value !== 'object') return value;
  return {
    indiamart_api_key_configured: Boolean(value.indiamart_api_key),
    justdial_webhook_secret_configured: Boolean(value.justdial_webhook_secret),
    alibaba_credentials_configured: Boolean(value.alibaba_credentials),
    linkedin_lead_gen_token_configured: Boolean(value.linkedin_lead_gen_token),
    google_ads_lead_key_configured: Boolean(value.google_ads_lead_key),
    meta_app_secret_configured: Boolean(value.meta_app_secret),
    meta_page_access_token_configured: Boolean(value.meta_page_access_token),
    meta_verify_token_configured: Boolean(value.meta_verify_token),
  };
}
// 23 Dec 2026 (Inside Sales audit DEF-IS-07): the direct Google Ads / Meta lead connectors (services/ad-lead-connectors.js)
// read these four from the stored credentials, but PATCH /integrations did not list them, so they were dropped silently.
const INTEGRATION_SECRET_FIELDS = [
  'indiamart_api_key',
  'justdial_webhook_secret',
  'alibaba_credentials',
  'linkedin_lead_gen_token',
  'google_ads_lead_key',
  'meta_app_secret',
  'meta_page_access_token',
  'meta_verify_token',
];
// What the screens and API answers show: configured yes / no and a mask - never the value.
function integrationStatus(cfg) {
  const out = {};
  for (const f of INTEGRATION_SECRET_FIELDS) out[f] = cfg[f] ? (f === 'alibaba_credentials' ? 'configured' : '••••••••') : null;
  return out;
}
function serializeIntegrationSecret(field, value) {
  if (field === 'alibaba_credentials') {
    if (typeof value === 'string') {
      try {
        const parsed = JSON.parse(value);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
        return JSON.stringify(parsed);
      } catch (_) {
        throw new TypeError('Alibaba credentials must be a valid JSON object');
      }
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new TypeError('Alibaba credentials must be a JSON object');
    }
    return JSON.stringify(value);
  }
  if (typeof value !== 'string') {
    throw new TypeError(`${field} must be text`);
  }
  return value;
}
function decodeIntegrationSecret(field, storedValue) {
  if (storedValue == null || storedValue === '') return null;
  let value = storedValue;
  if (typeof storedValue === 'string' && isEncrypted(storedValue)) {
    value = decryptSecret(storedValue);
    if (value === null) return null;
  }
  if (field !== 'alibaba_credentials' || typeof value === 'object') return value;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch (_) {
    return null;
  }
}
function encryptIntegrationSecret(field, value) {
  if (value == null || value === '') return null;
  if (typeof value === 'string' && isEncrypted(value)) return value;
  const serialized = serializeIntegrationSecret(field, value);
  const encrypted = encryptSecret(serialized);
  return encrypted || null;
}
function setSetting(key, value, updatedBy) {
  // `app_settings` itself only ever stamps the LAST writer (updated_by/updated_at get
  // overwritten by the next change); audit_logs is what preserves the full history of who
  // changed what, in one place, for every setting that flows through this function.
  const previous = getSetting(key, undefined);
  db.prepare(`INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES (?,?,?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_by=excluded.updated_by, updated_at=excluded.updated_at`)
    .run(key, JSON.stringify(value), updatedBy, Date.now());
  // Only a genuine value change is audited — resubmitting the same value (a retry, or saving
  // the form without editing anything) is a no-op, not a new event.
  if (JSON.stringify(previous) !== JSON.stringify(value)) {
    audit(updatedBy, 'settings_changed', 'app_settings', key, {
      previous_value: getSettingAuditValue(key, previous),
      new_value: getSettingAuditValue(key, value),
    });
  }
}

// ---- Branches: live source of truth for org structure (replaces config/organization.js's
// static BRANCH_STATES/BRANCH_COORDINATES at runtime — those stay as one-time seed defaults) ----
function activeBranches() {
  return db.prepare('SELECT * FROM branches WHERE is_active = 1 ORDER BY state ASC').all();
}
function canonicalState(value) {
  if (!value) return null;
  const normalized = String(value).trim().toLowerCase();
  // Asked once per enquiry by the location checks: the list is kept until the database changes (db/statement-cache.js).
  const states = db.memo('settings:states', () => { const m = new Map(); activeBranches().forEach((b) => { const k = b.state.toLowerCase(); if (!m.has(k)) m.set(k, b.state); }); return m; });
  return states.get(normalized) || null;
}
function branchForState(value) {
  const state = canonicalState(value);
  if (!state) return null;
  const row = db.prepare('SELECT branch_name FROM branches WHERE state = ?').get(state);
  return (row && row.branch_name) || state;
}
function getBranchCoordinates(branchOrState) {
  if (!branchOrState) return null;
  const row = db.prepare('SELECT lat, lng FROM branches WHERE state = ? OR branch_name = ?').get(branchOrState, branchOrState);
  return row && row.lat != null && row.lng != null ? { lat: row.lat, lng: row.lng } : null;
}

// ---- SLA hours (Stage 3 "SLA Based Assignment") ----
const DEFAULT_LEAD_RESPONSE_SLA_HOURS = 4;
const DEFAULT_SLA_HOURS_MAP = {
  'Website': 4, 'Website / Forms': 4, 'WhatsApp': 4, 'Phone Call': 4, 'Walk-in / Manual Entry': 4, 'Walk-in / Others': 4,
  'Existing Customer': 6, 'JustDial': 8, 'IndiaMART': 8, 'Alibaba': 8, 'Export Leads': 8,
  'Dealer / Distributor': 12, 'Referrals': 24, 'Trade Shows & Exhibitions': 24,
  'Social Media': 24, 'Email': 24, 'Google Ads': 24, 'LinkedIn': 24,
};
const DEFAULT_SLA_HOURS_FALLBACK = 24;
const DEFAULT_SERVICE_COMPLAINT_SLA_HOURS = 4;

function getDefaultLeadResponseSlaHours() {
  return getSetting('default_lead_response_sla_hours', DEFAULT_LEAD_RESPONSE_SLA_HOURS);
}

function getSlaHours(source, product) {
  const globalDefault = getSetting('default_lead_response_sla_hours', null);
  if (globalDefault != null && Number(globalDefault) > 0) {
    const base = Number(globalDefault);
    return product === 'AMC / Service Only' ? Math.min(base, 4) : base;
  }
  const map = getSetting('sla_hours', DEFAULT_SLA_HOURS_MAP);
  const base = map[source] ?? DEFAULT_SLA_HOURS_FALLBACK;
  return product === 'AMC / Service Only' ? Math.min(base, 4) : base;
}
function getServiceComplaintSlaHours() {
  return getSetting('service_complaint_sla_hours', DEFAULT_SERVICE_COMPLAINT_SLA_HOURS);
}

// ---- Reward point values (Stage: Rewards system) ----
// Defaults come from the one named config (config/points.js) so there is a single place to
// change "how many points is X worth".
const { AWARD_POINT_VALUES, ACHIEVEMENT_CATALOG, KUDOS_POINTS } = require('../config/points');
const DEFAULT_POINT_VALUES = AWARD_POINT_VALUES;
function getPointValue(reason) {
  const map = getSetting('point_values', DEFAULT_POINT_VALUES);
  return map[reason] ?? DEFAULT_POINT_VALUES[reason] ?? 0;
}

// ---- Incentive rates (per-deal bonus, per-point value, target bonus) ----
// SAFE DEFAULT: every rate is 0 and the whole scheme is disabled, so NOTHING accrues until
// management explicitly sets a rate in Settings. A staff member accruing a real rupee figure
// that the company has not agreed to pay is a payroll problem, not a rewards feature — so the
// engine has to be told a rate, not assume one.
const DEFAULT_INCENTIVE_RULES = {
  enabled: false,        // master switch — nothing accrues while this is false
  per_won_deal: 0,       // ₹ added for each deal won in the month
  per_point: 0,          // ₹ added for each reward point earned in the month
  target_bonus: 0,       // ₹ added once when 100% of monthly targets is met
  redemption_enabled: false, // staff-visible redemption stays off until management turns it on
};
function getIncentiveRules() {
  const stored = getSetting('incentive_rules', {});
  const merged = { ...DEFAULT_INCENTIVE_RULES, ...(stored && typeof stored === 'object' ? stored : {}) };
  // Coerce to sane types; a non-numeric or negative rate is treated as 0 (accrue nothing).
  for (const key of ['per_won_deal', 'per_point', 'target_bonus']) {
    const n = Number(merged[key]);
    merged[key] = Number.isFinite(n) && n > 0 ? n : 0;
  }
  merged.enabled = merged.enabled === true;
  merged.redemption_enabled = merged.redemption_enabled === true;
  return merged;
}
/**
 * True when no money is configured, so the UI must not show an amount or a redeem button to staff.
 *
 * Any single non-zero rate counts as "money is configured": a scheme that only pays per
 * reward point (or only grants a target-hit bonus) still shows a real amount, so checking
 * one rate alone would wrongly hide it.
 */
function incentiveAmountsHidden() {
  const r = getIncentiveRules();
  if (!r.enabled) return true;
  return r.per_won_deal === 0 && r.per_point === 0 && r.target_bonus === 0;
}

// ---- Inbound email attachment policy ----
// Extension allow-list and size caps for attachments arriving on inbound email enquiries.
// Skipped files are reported on the lead; a bad attachment never fails the whole email.
const DEFAULT_ATTACHMENT_POLICY = {
  allowed_extensions: ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'csv', 'txt', 'jpg', 'jpeg', 'png', 'dwg', 'dxf'],
  max_file_bytes: 10 * 1024 * 1024,  // 10 MB per file
  max_email_bytes: 25 * 1024 * 1024,  // 25 MB of attachments per email
};
function getAttachmentPolicy() {
  const stored = getSetting('email_attachment_policy', {});
  const merged = { ...DEFAULT_ATTACHMENT_POLICY, ...(stored && typeof stored === 'object' ? stored : {}) };
  if (!Array.isArray(merged.allowed_extensions) || !merged.allowed_extensions.length) {
    merged.allowed_extensions = [...DEFAULT_ATTACHMENT_POLICY.allowed_extensions];
  }
  merged.allowed_extensions = merged.allowed_extensions
    .map((e) => String(e).trim().replace(/^\./, '').toLowerCase())
    .filter(Boolean);
  for (const key of ['max_file_bytes', 'max_email_bytes']) {
    const n = Number(merged[key]);
    if (!Number.isFinite(n) || n <= 0) merged[key] = DEFAULT_ATTACHMENT_POLICY[key];
  }
  return merged;
}

// ---- Geofence radius (Stage: Attendance/HR) ----
// B-5 (15 Oct 2026): default geofence radius is 200 m; a branch geofence radius_m or saved setting overrides it.
const DEFAULT_GEOFENCE_RADIUS_KM = parseFloat(process.env.GEOFENCE_RADIUS_KM) || 0.2;
function getGeofenceRadiusKm() {
  return getSetting('geofence_radius_km', DEFAULT_GEOFENCE_RADIUS_KM);
}

// ---- Assignment rules (enterprise call-distribution engine) ----
// 10 Dec 2026 (owner): there is no workload cap. The old optional max_pending_workload was removed; assignment always
// goes to the eligible engineer with the lowest open workload, then fewest pending calls, then least recently assigned.
// no_connect_max_attempts / no_connect_retry_days: how many different reps a lead cycles
// through on RNR/Switched Off/Not Reachable/Busy/Not Interested before closing as lost, and
// the auto-retry spacing for the fully-automatic (Not Interested) case.
// no_answer_handover_after / no_answer_close_after (17 Nov 2026, the Log call card): after this many unanswered calls in
// a row the enquiry goes to another salesman of the state (a fresh voice); after the second number it closes as lost.
// Assignment is always strict coverage followed by lowest workload, pending calls, and fair rotation.
// The old distance keys stay stored/readable for backward compatibility but are never selectors.
// no_answer_retry_hours (18 Dec 2026, owner): after an unanswered call with no time chosen, the CRM sets the next try this
// many hours later inside office hours (services/contact-status.js), moving to the next working morning when needed.
const DEFAULT_ASSIGNMENT_RULES = { no_connect_max_attempts: 4, no_connect_retry_days: 1, no_answer_handover_after: 3, no_answer_close_after: 6, no_answer_retry_hours: 3, assign_by: 'least_busy', nearest_tie_km: 15,
  // 21 Dec 2026 (owner rule: never close an enquiry automatically; audit D3): 'propose' = the State Head decides.
  no_answer_close_mode: 'propose',
  // 21 Dec 2026 (owner decision D9: no automatic reassignment): the fresh-voice hand-over after unanswered calls is off.
  no_answer_handover_enabled: false };
function getAssignmentRules() {
  const rules = { ...DEFAULT_ASSIGNMENT_RULES, ...getSetting('assignment_rules', {}) };
  // Distance was historically selectable, but the current approved policy is strict
  // eligibility followed by lowest workload. Read legacy settings safely without letting
  // them change assignment behaviour or mislabel the suggestion.
  rules.assign_by = 'least_busy';
  // A cap saved before 10 Dec 2026 stays in the stored JSON but is never returned or used.
  delete rules.max_pending_workload;
  return rules;
}

// ---- Service Assignment rules (Smart Routing for CRM & Chatbot Complaints) ----
const DEFAULT_SERVICE_ASSIGNMENT_RULES = {
  method: 'workload', // 'workload' | 'round_robin'
  fallback_manager_id: 1, // Super Admin or Service Manager ID
  auto_assign_urgent: true,
  allow_cross_city_fallback: true,
};
function getServiceAssignmentRules() {
  return { ...DEFAULT_SERVICE_ASSIGNMENT_RULES, ...getSetting('service_assignment_rules', {}) };
}

// ---- Export enquiries: who is accountable ----
// PENDING POLICY DECISION, made configurable rather than guessed.
//
// "Who owns export enquiries?" is a management call, not something the code should decide.
// So there is no default owner: getExportOwner() returns null until a Super Admin picks
// somebody in Setup. A null value means "nobody has claimed this yet", and every screen that
// consumes it falls back to the CURRENT TRIAGE QUEUE (leads sitting unowned in the normal
// queue) — which is the behaviour that exists today, so leaving it unset changes nothing.
//
// This setting never assigns, reassigns or re-queues a lead. It only names who the Export
// Leads view and the Export Sales report present as the accountable person, so switching
// between "one named owner" and "the shared triage queue" needs no code change.
function getExportOwner() {
  const raw = getSetting('export_owner_id', null);
  const id = parseInt(raw, 10);
  if (!Number.isInteger(id) || id < 1) return null;
  const user = db.prepare('SELECT id, name, tier, role, state, branch, is_active FROM users WHERE id = ?').get(id);
  // A deleted or deactivated user must not leave a dangling name on the export reports.
  if (!user || user.is_active === 0) return null;
  return user;
}

// For list/report filters: an explicit owner_id, or null meaning "the triage queue".
function getExportOwnerId() {
  const owner = getExportOwner();
  return owner ? owner.id : null;
}

// ---- Integration credentials & configuration scaffolding ----
// Empty/null by default. Management will configure live credentials later.
function getIntegrationConfig() {
  const stored = getSetting('integration_credentials', {});
  return {
    indiamart_api_key: decodeIntegrationSecret('indiamart_api_key', stored.indiamart_api_key) ?? process.env.INDIAMART_API_KEY ?? null,
    justdial_webhook_secret: decodeIntegrationSecret('justdial_webhook_secret', stored.justdial_webhook_secret) ?? process.env.JUSTDIAL_WEBHOOK_SECRET ?? null,
    alibaba_credentials: decodeIntegrationSecret('alibaba_credentials', stored.alibaba_credentials) ?? (process.env.ALIBABA_CREDENTIALS ? (typeof process.env.ALIBABA_CREDENTIALS === 'string' ? JSON.parse(process.env.ALIBABA_CREDENTIALS) : process.env.ALIBABA_CREDENTIALS) : null),
    linkedin_lead_gen_token: decodeIntegrationSecret('linkedin_lead_gen_token', stored.linkedin_lead_gen_token) ?? process.env.LINKEDIN_LEAD_GEN_TOKEN ?? null,
    // Direct ad-lead connectors (15 Dec 2026, services/ad-lead-connectors.js).
    google_ads_lead_key: decodeIntegrationSecret('google_ads_lead_key', stored.google_ads_lead_key) ?? process.env.GOOGLE_ADS_LEAD_KEY ?? null,
    meta_app_secret: decodeIntegrationSecret('meta_app_secret', stored.meta_app_secret) ?? process.env.META_APP_SECRET ?? null,
    meta_page_access_token: decodeIntegrationSecret('meta_page_access_token', stored.meta_page_access_token) ?? process.env.META_PAGE_ACCESS_TOKEN ?? null,
    meta_verify_token: decodeIntegrationSecret('meta_verify_token', stored.meta_verify_token) ?? process.env.META_VERIFY_TOKEN ?? null,
  };
}

// ================= Routes =================

// GET /api/settings/branches — any authenticated user (dropdowns need this app-wide)
router.get('/branches', (req, res) => {
  const branches = db.prepare('SELECT * FROM branches ORDER BY state ASC, branch_name ASC').all();
  const enriched = branches.map((b) => {
    const bh = db.prepare(`SELECT name, email FROM users WHERE (branch_id = ? OR lower(trim(branch)) = lower(trim(?))) AND tier = 'branch_head' AND is_active = 1 LIMIT 1`).get(b.id, b.branch_name);
    const staff = db.prepare(`SELECT COUNT(*) as c FROM users WHERE (branch_id = ? OR lower(trim(branch)) = lower(trim(?))) AND is_active = 1`).get(b.id, b.branch_name);
    return {
      ...b,
      branch_head_name: bh ? bh.name : 'Unassigned',
      branch_head_email: bh ? bh.email : null,
      staff_count: staff ? staff.c : 0,
    };
  });
  res.json(enriched);
});

// Derive a stable, URL-safe branch code from its name. Stored on the row and referenced by
// imports/external callers, so it must be deterministic for a given name.
function branchCodeFrom(name) {
  return String(name || '').trim().toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// POST /api/settings/branches — creates a branch.
//
// Since the branch-dimension migration a state is no longer unique: one state may host several
// city branches, which is the whole reason `code`/`branch_id` exist. The old one-branch-per-state
// conflict check is deliberately gone, and uniqueness is enforced on `code` instead. The route
// parameter for PATCH below stays `:state` for backwards compatibility with the existing Setup
// console, so it matches on branch name and falls back to state.
router.post('/branches', requireTier('super_admin'), (req, res) => {
  const { state, branch_name, city, lat, lng } = req.body;
  if (!state) return res.status(400).json({ error: 'State is required' });
  const name = (branch_name || state).trim();
  const code = (req.body.code || branchCodeFrom(name)).trim();
  if (!code) return res.status(400).json({ error: 'Branch code is required' });
  const existing = db.prepare('SELECT id FROM branches WHERE lower(code) = lower(?)').get(code);
  if (existing) return res.status(409).json({ error: 'A branch with this code already exists' });
  const info = db.prepare('INSERT INTO branches (code, branch_name, state, city, lat, lng, is_active, created_at) VALUES (?,?,?,?,?,?,1,?)')
    .run(code, name, state.trim(), (city || null), lat != null ? parseFloat(lat) : null, lng != null ? parseFloat(lng) : null, Date.now());
  audit(req.user.id, 'branch_created', 'branch', info.lastInsertRowid, { code, branch_name: name, state: state.trim(), city: city || null });
  res.status(201).json(db.prepare('SELECT * FROM branches WHERE id = ?').get(info.lastInsertRowid));
});

router.patch('/branches/:state', requireTier('super_admin'), (req, res) => {
  const param = req.params.state;
  const b = db.prepare('SELECT * FROM branches WHERE id = ? OR state = ? OR branch_name = ? OR lower(code) = lower(?) ORDER BY id LIMIT 1').get(param, param, param, param);
  if (!b) return res.status(404).json({ error: 'Branch not found' });
  const { branch_name, code, state, city, lat, lng, is_active } = req.body;
  const next = {
    id: b.id,
    code: code === undefined ? b.code : (code ? code.trim().toLowerCase() : b.code),
    state: state === undefined ? b.state : state.trim(),
    branch_name: branch_name === undefined ? b.branch_name : branch_name.trim(),
    city: city === undefined ? b.city : (city || null),
    lat: lat === undefined ? b.lat : (lat != null ? parseFloat(lat) : null),
    lng: lng === undefined ? b.lng : (lng != null ? parseFloat(lng) : null),
    is_active: is_active === undefined ? b.is_active : (is_active ? 1 : 0),
  };
  db.prepare('UPDATE branches SET code=@code, state=@state, branch_name=@branch_name, city=@city, lat=@lat, lng=@lng, is_active=@is_active WHERE id=@id').run(next);
  if (next.is_active !== b.is_active || next.branch_name !== b.branch_name || next.city !== b.city) {
    audit(req.user.id, 'branch_updated', 'branch', b.id, { previous: { branch_name: b.branch_name, is_active: b.is_active, city: b.city }, new: { branch_name: next.branch_name, is_active: next.is_active, city: next.city } });
  }
  res.json(db.prepare('SELECT * FROM branches WHERE id = ?').get(b.id));
});

// GET /api/settings/assignment-rules — any authenticated user (the disposition-pill "(retry
// X/Y)" label and the no-connect rotation logic both need this, not just super_admin).
router.get('/assignment-rules', (req, res) => {
  res.json(getAssignmentRules());
});

// GET /api/settings — full settings object, super_admin only (backs the panel's Settings tab)
router.get('/', requireTier('super_admin'), (req, res) => {
  res.json({
    default_lead_response_sla_hours: getDefaultLeadResponseSlaHours(),
    default_lead_response_sla_hours_default: DEFAULT_LEAD_RESPONSE_SLA_HOURS,
    sla_hours: getSetting('sla_hours', DEFAULT_SLA_HOURS_MAP),
    sla_hours_defaults: DEFAULT_SLA_HOURS_MAP,
    service_complaint_sla_hours: getServiceComplaintSlaHours(),
    service_complaint_sla_hours_default: DEFAULT_SERVICE_COMPLAINT_SLA_HOURS,
    lost_reasons: getLostReasons(),
    lost_reasons_defaults: DEFAULT_LOST_REASONS,
    point_values: getSetting('point_values', DEFAULT_POINT_VALUES),
    point_values_defaults: DEFAULT_POINT_VALUES,
    achievement_catalog: ACHIEVEMENT_CATALOG,
    kudos_points: KUDOS_POINTS,
    incentive_rules: getIncentiveRules(),
    incentive_rules_defaults: DEFAULT_INCENTIVE_RULES,
    incentive_amounts_hidden: incentiveAmountsHidden(),
    attachment_policy: getAttachmentPolicy(),
    attachment_policy_defaults: DEFAULT_ATTACHMENT_POLICY,
    whatsapp_signature_check: require('../services/whatsapp-signature').getSignatureCheckStatus(),
    geofence_radius_km: getGeofenceRadiusKm(),
    assignment_rules: getAssignmentRules(),
    assignment_rules_defaults: DEFAULT_ASSIGNMENT_RULES,
    // Null export_owner_id is the deliberate safe default: no owner has been named, so the
    // Export Leads view and Export Sales report fall back to the current triage queue.
    export_owner_id: getExportOwnerId(),
    export_owner: getExportOwner(),
    export_owner_is_triage_queue: getExportOwnerId() === null,
    service_assignment_rules: getServiceAssignmentRules(),
    service_assignment_rules_defaults: DEFAULT_SERVICE_ASSIGNMENT_RULES,
    integrations: {
      smtp_configured: !!process.env.SMTP_HOST,
      whatsapp_configured: !!(process.env.WA_ACCESS_TOKEN && process.env.WA_PHONE_NUMBER_ID),
      indiamart_configured: !!getIntegrationConfig().indiamart_api_key,
      justdial_configured: !!getIntegrationConfig().justdial_webhook_secret,
      alibaba_configured: !!getIntegrationConfig().alibaba_credentials,
      linkedin_configured: !!getIntegrationConfig().linkedin_lead_gen_token,
      google_ads_configured: !!getIntegrationConfig().google_ads_lead_key,
      meta_ads_configured: !!(getIntegrationConfig().meta_app_secret && getIntegrationConfig().meta_page_access_token),
    },
    integration_config: {
      indiamart_configured: !!getIntegrationConfig().indiamart_api_key,
      justdial_configured: !!getIntegrationConfig().justdial_webhook_secret,
      alibaba_configured: !!getIntegrationConfig().alibaba_credentials,
      linkedin_configured: !!getIntegrationConfig().linkedin_lead_gen_token,
      indiamart_api_key: getIntegrationConfig().indiamart_api_key ? '••••••••' : null,
      justdial_webhook_secret: getIntegrationConfig().justdial_webhook_secret ? '••••••••' : null,
      alibaba_credentials: getIntegrationConfig().alibaba_credentials ? 'configured' : null,
      linkedin_lead_gen_token: getIntegrationConfig().linkedin_lead_gen_token ? '••••••••' : null,
      google_ads_configured: !!getIntegrationConfig().google_ads_lead_key,
      meta_ads_configured: !!(getIntegrationConfig().meta_app_secret && getIntegrationConfig().meta_page_access_token),
      ...integrationStatus(getIntegrationConfig()),
    },
  });
});

router.patch('/integrations', requireTier('super_admin'), (req, res) => {
  const current = getSetting('integration_credentials', {});
  const next = { ...current };
  const body = req.body || {};
  // 23 Dec 2026 (DEF-IS-07): a field this endpoint does not store is refused by name instead of a silent 200.
  const unknown = Object.keys(body).filter((k) => !INTEGRATION_SECRET_FIELDS.includes(k));
  if (unknown.length) return res.status(400).json({ error: `Unknown integration field(s): ${unknown.join(', ')}`, code: 'UNKNOWN_INTEGRATION_FIELD', allowed: INTEGRATION_SECRET_FIELDS });
  const suppliedFields = INTEGRATION_SECRET_FIELDS.filter((field) => body[field] !== undefined);
  const hasNewSecret = suppliedFields.some((field) => {
    const value = body[field];
    return value !== null && value !== '';
  });
  if (hasNewSecret && !isEncryptionAvailable()) {
    return res.status(503).json({
      error: 'Integration credentials cannot be saved securely until the server encryption key is configured.',
      code: 'INTEGRATION_ENCRYPTION_UNAVAILABLE',
    });
  }

  try {
    for (const field of INTEGRATION_SECRET_FIELDS) {
      if (body[field] !== undefined) {
        const value = body[field];
        if (typeof value === 'string' && isEncrypted(value)) {
          return res.status(400).json({ error: `${field} must be provided as its original value; encrypted values are generated server-side` });
        }
        const normalized = value == null || value === ''
          ? null
          : field === 'alibaba_credentials'
            ? value
            : String(value).trim();
        next[field] = encryptIntegrationSecret(field, normalized);
      } else if (next[field] != null && !isEncrypted(next[field]) && isEncryptionAvailable()) {
        next[field] = encryptIntegrationSecret(field, next[field]);
      }
    }
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }

  setSetting('integration_credentials', next, req.user.id);
  res.json({
    success: true,
    message: 'Integration credentials updated successfully',
    integrations: {
      indiamart_configured: !!next.indiamart_api_key,
      justdial_configured: !!next.justdial_webhook_secret,
      alibaba_configured: !!next.alibaba_credentials,
      linkedin_configured: !!next.linkedin_lead_gen_token,
      google_ads_configured: !!next.google_ads_lead_key,
      meta_ads_configured: !!(next.meta_app_secret && next.meta_page_access_token),
    },
    saved_fields: suppliedFields,
    masked: integrationStatus(next),
  });
});

router.patch('/default-lead-sla', requireTier('super_admin'), (req, res) => {
  // 23 Dec 2026 (Inside Sales Batch D, DEF-IS-32): the company-wide time REPLACES every source's own time (getSlaHours);
  // it can now be cleared (hours empty / null) so each source's own response time applies again.
  const raw = req.body ? req.body.hours : undefined;
  if (raw === null || raw === '') {
    setSetting('default_lead_response_sla_hours', null, req.user.id);
    return res.json({ default_lead_response_sla_hours: null, message: "Company-wide response time cleared: each source's own time applies" });
  }
  const hours = Number(raw);
  if (!Number.isFinite(hours) || hours <= 0 || hours > 168) {
    return res.status(400).json({ error: 'hours must be a positive number between 0.1 and 168' });
  }
  setSetting('default_lead_response_sla_hours', hours, req.user.id);
  res.json({ default_lead_response_sla_hours: hours, message: `Default lead response SLA updated to ${hours} hours` });
});

const MAX_SLA_HOURS = 168;
const validSlaHours = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= MAX_SLA_HOURS;
router.patch('/sla-hours', requireTier('super_admin'), (req, res) => {
  const body = req.body || {};
  // Super Admin 2.1 (configure enquiry sources): reject values that would silently break escalation timing.
  const bad = Object.entries(body).filter(([k, v]) => !String(k).trim() || !validSlaHours(Number(v)) || v === '' || v === null);
  if (bad.length) return res.status(400).json({ error: `Response hours must be more than 0 and at most ${MAX_SLA_HOURS} (check: ${bad.map(([k]) => k).join(', ')})` });
  const current = getSetting('sla_hours', DEFAULT_SLA_HOURS_MAP);
  const next = { ...current };
  for (const [k, v] of Object.entries(body)) next[k] = Number(v);
  setSetting('sla_hours', next, req.user.id);
  res.json(next);
});

// Super Admin 2.1: "Configure ... enquiry sources". The list offered when staff record an enquiry, whether each
// source is active, and its response hours (kept in the existing sla_hours map that getSlaHours() reads).
// Sources are never deleted - only switched off - so existing enquiries, reports and filters keep their source.
// Integrations (website forms, IndiaMART, JustDial, WhatsApp...) keep setting their own source names.
const DEFAULT_ENQUIRY_SOURCES = ['Website / Forms', 'Website Chatbot', 'WhatsApp', 'JustDial', 'IndiaMART', 'Alibaba', 'Export Leads',
  'Social Media', 'Meta Ads', 'Email', 'Phone Call', 'Walk-in / Manual Entry', 'Walk-in / Others', 'Existing Customer',
  'Dealer / Distributor', 'Referrals', 'Trade Shows & Exhibitions', 'Google Ads', 'LinkedIn'];
// Final completion (11 Dec 2026, decision 3.5): how each source may be recorded.
//   entry 'automatic' - arrives only through an integration; staff cannot type an enquiry in under this name.
//   entry 'manual'    - typed in by staff (integrations are never blocked by this setting).
//   entry 'both'      - either.
//   detail_required   - a typed-in enquiry must say more in "Source detail" (e.g. which exhibition).
// Defaults keep today's behaviour: the provider names a Sales Engineer could not type in (Batch 1) start as automatic;
// Inside Sales and Super Admin keep keying them in by hand while those integrations are not connected
// (MANUAL_PROVIDER_KEYERS) - a management decision documented in docs/SALES_ENGINEER_SUPER_ADMIN_CONFIGURATION_2026-12-11.md.
const AUTOMATIC_BY_DEFAULT = ['IndiaMART', 'JustDial', 'Alibaba', 'Website / Forms', 'Website Chatbot', 'Meta Ads', 'Google Ads', 'LinkedIn'];
const SOURCE_ENTRY = ['automatic', 'manual', 'both'];
const MANUAL_PROVIDER_KEYERS = ['inside_sales', 'super_admin', 'crm_admin'];
function getEnquirySources() {
  const configured = getSetting('enquiry_sources', null);
  const slaMap = getSetting('sla_hours', DEFAULT_SLA_HOURS_MAP);
  const base = Array.isArray(configured) ? configured : DEFAULT_ENQUIRY_SOURCES.map((name) => ({ name, active: true }));
  return base.map((s) => ({ name: s.name, active: s.active !== false, sla_hours: slaMap[s.name] ?? DEFAULT_SLA_HOURS_FALLBACK,
    entry: SOURCE_ENTRY.includes(s.entry) ? s.entry : (AUTOMATIC_BY_DEFAULT.includes(s.name) ? 'automatic' : 'both'),
    detail_required: s.detail_required === true }));
}
// Server check for an enquiry typed in by a person (POST /api/leads). Returns null when allowed, else {error, code, field}.
// Sources not in the list keep working as before (imports, tests and old names are not refused).
function manualSourceProblem(sourceName, user, detail) {
  const name = String(sourceName || '').trim();
  if (!name) return null;
  const s = getEnquirySources().find((x) => x.name.toLowerCase() === name.toLowerCase());
  if (!s) return null;
  const isAdmin = user && (user.role === 'admin' || user.tier === 'super_admin');
  if (!s.active && !isAdmin) return { error: `"${s.name}" is switched off as an enquiry source. Choose another source.`, code: 'SOURCE_INACTIVE', field: 'source' };
  if (s.entry === 'automatic' && !(user && (user.role === 'admin' || MANUAL_PROVIDER_KEYERS.includes(user.tier)))) {
    return { error: `${s.name} enquiries reach the CRM automatically. Choose how this customer contacted you (for example Phone Call, WhatsApp or Referrals) and write "${s.name}" in Source detail if they found us there.`, code: 'PROVIDER_SOURCE_MANUAL', field: 'source' };
  }
  if (s.detail_required && !String(detail || '').trim()) return { error: `Add the Source detail for ${s.name} (for example which exhibition or which customer referred them).`, code: 'SOURCE_DETAIL_REQUIRED', field: 'source_detail' };
  return null;
}
// Names a given employee cannot pick when typing in an enquiry (for the New Enquiry form).
function automaticOnlySourcesFor(user) {
  if (user && (user.role === 'admin' || MANUAL_PROVIDER_KEYERS.includes(user.tier))) return [];
  return getEnquirySources().filter((s) => s.entry === 'automatic' || !s.active).map((s) => s.name);
}
router.get('/enquiry-sources', (req, res) => {
  const globalDefault = getSetting('default_lead_response_sla_hours', null);
  res.json({
    sources: getEnquirySources(),
    configured: Array.isArray(getSetting('enquiry_sources', null)),
    // When a single default response time is set it overrides every per-source value (see getSlaHours).
    global_default_hours: globalDefault != null && Number(globalDefault) > 0 ? Number(globalDefault) : null,
    fallback_hours: DEFAULT_SLA_HOURS_FALLBACK,
  });
});
router.put('/enquiry-sources', requireTier('super_admin'), (req, res) => {
  const list = (req.body || {}).sources;
  if (!Array.isArray(list) || !list.length || list.length > 60) return res.status(400).json({ error: 'Send 1 to 60 sources' });
  const seen = new Set(); const clean = []; const hours = {};
  for (const s of list) {
    const name = String((s && s.name) || '').trim().replace(/\s+/g, ' ');
    if (!name || name.length > 60) return res.status(400).json({ error: 'Each source needs a name of at most 60 characters' });
    if (/[<>]/.test(name)) return res.status(400).json({ error: `Source names cannot contain < or > (${name})` });
    const key = name.toLowerCase();
    if (seen.has(key)) return res.status(400).json({ error: `"${name}" is listed twice` });
    seen.add(key);
    const h = Number(s.sla_hours);
    if (!validSlaHours(h)) return res.status(400).json({ error: `Response hours for "${name}" must be more than 0 and at most ${MAX_SLA_HOURS}` });
    if (s.entry != null && !SOURCE_ENTRY.includes(s.entry)) return res.status(400).json({ error: `Choose how "${name}" is recorded: automatic, manual or both` });
    const prev = getEnquirySources().find((x) => x.name.toLowerCase() === key);
    clean.push({ name, active: s.active !== false, entry: s.entry || (prev ? prev.entry : 'both'), detail_required: s.detail_required != null ? s.detail_required === true : !!(prev && prev.detail_required) });
    hours[name] = h;
  }
  const missing = getEnquirySources().filter((s) => !seen.has(s.name.toLowerCase())).map((s) => s.name);
  if (missing.length) return res.status(400).json({ error: `Sources cannot be removed, only switched off: ${missing.join(', ')}` });
  if (!clean.some((s) => s.active)) return res.status(400).json({ error: 'Keep at least one source active' });
  const before = getEnquirySources();
  setSetting('enquiry_sources', clean, req.user.id);
  { const changed = clean.filter((c) => { const b = before.find((x) => x.name.toLowerCase() === c.name.toLowerCase()); return !b || b.entry !== c.entry || b.active !== c.active || b.detail_required !== c.detail_required; });
    if (changed.length) audit(req.user.id, 'enquiry_source_rules_changed', 'app_settings', 'enquiry_sources', { changed: changed.map((c) => ({ ...c, previous: before.find((x) => x.name.toLowerCase() === c.name.toLowerCase()) || null })) }); }
  setSetting('sla_hours', { ...getSetting('sla_hours', DEFAULT_SLA_HOURS_MAP), ...hours }, req.user.id);
  res.json({ sources: getEnquirySources(), configured: true });
});

// ---- Lost reasons (Stage: Lead closure / outcome analysis) ----
const DEFAULT_LOST_REASONS = [
  'Price too high',
  'Bought from another supplier',
  'No requirement now',
  'Budget not approved',
  'Other',
];
function getLostReasons() {
  const configured = getSetting('lost_reasons', null);
  const base = Array.isArray(configured) ? configured : DEFAULT_LOST_REASONS.map((name) => ({ name, active: true }));
  return base.map((r) => {
    if (typeof r === 'string') return { name: r.trim(), active: true };
    return { name: String((r && r.name) || '').trim(), active: r.active !== false };
  }).filter((r) => r.name);
}

router.get('/lost-reasons', (req, res) => {
  res.json({
    reasons: getLostReasons(),
    configured: Array.isArray(getSetting('lost_reasons', null)),
  });
});

router.put('/lost-reasons', requireTier('super_admin'), (req, res) => {
  const list = (req.body || {}).reasons;
  if (!Array.isArray(list) || !list.length || list.length > 50) {
    return res.status(400).json({ error: 'Send 1 to 50 reasons' });
  }
  const seen = new Set();
  const clean = [];
  for (const item of list) {
    const rawName = typeof item === 'string' ? item : (item && item.name);
    const active = typeof item === 'object' && item !== null && 'active' in item ? item.active !== false : true;
    const name = String(rawName || '').trim().replace(/\s+/g, ' ');
    if (!name || name.length > 80) {
      return res.status(400).json({ error: 'Each reason needs a name of at most 80 characters' });
    }
    if (/[<>]/.test(name)) {
      return res.status(400).json({ error: `Reason names cannot contain < or > (${name})` });
    }
    const key = name.toLowerCase();
    if (seen.has(key)) {
      return res.status(400).json({ error: `"${name}" is listed twice` });
    }
    seen.add(key);
    clean.push({ name, active });
  }
  const existing = getLostReasons();
  const missing = existing.filter((r) => !seen.has(r.name.toLowerCase())).map((r) => r.name);
  if (missing.length) {
    return res.status(400).json({ error: `Reasons cannot be removed, only switched off: ${missing.join(', ')}` });
  }
  if (!clean.some((r) => r.active)) {
    return res.status(400).json({ error: 'Keep at least one reason active' });
  }
  setSetting('lost_reasons', clean, req.user.id);
  res.json({ reasons: getLostReasons(), configured: true });
});

// ---- Quotation follow-up rules (19 Nov 2026) ----
// These were fixed in code: the call-back after sending a quotation (11:00 the next day), the staff reminders before and
// after the validity date, and the manager escalation for a quotation with no reply. The defaults are those values, so
// nothing changes until the Super Admin edits them. Customer reminder messages have their own setting (client reminders).
const DEFAULT_QUOTATION_FOLLOWUP = { callback_after_days: 1, callback_time: '11:00', pre_expiry_days: [7, 3, 1], expired_days: [1, 3, 7], no_reply_escalation_days: 7, later_call_days: [5, 10] };
function getQuotationFollowupRules() {
  const s = getSetting('quotation_followup_rules', null) || {};
  const d = DEFAULT_QUOTATION_FOLLOWUP;
  const days = (v, def) => (Array.isArray(v) && v.length ? v.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 60) : def);
  const cad = Number(s.callback_after_days);
  const ned = Number(s.no_reply_escalation_days);
  return {
    callback_after_days: Number.isInteger(cad) && cad >= 0 && cad <= 14 ? cad : d.callback_after_days,
    callback_time: /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s.callback_time || '')) ? s.callback_time : d.callback_time,
    pre_expiry_days: days(s.pre_expiry_days, d.pre_expiry_days),
    expired_days: days(s.expired_days, d.expired_days),
    no_reply_escalation_days: Number.isInteger(ned) && ned >= 1 && ned <= 60 ? ned : d.no_reply_escalation_days,
    // 18 Dec 2026 (Sales Engineer Batch 4, B9): the later follow-up calls, in days after sending. An empty list = only the first call.
    later_call_days: Array.isArray(s.later_call_days) ? s.later_call_days.map(Number).filter((n) => Number.isInteger(n) && n >= 2 && n <= 60).sort((a, b) => a - b) : d.later_call_days,
  };
}

router.get('/quotation-followup', (req, res) => {
  res.json({ rules: getQuotationFollowupRules(), defaults: DEFAULT_QUOTATION_FOLLOWUP, configured: !!getSetting('quotation_followup_rules', null) });
});

// Payment follow-up rules (24 Nov 2026, services/payment-rules.js): when unpaid money counts as overdue, the reminder
// before an instalment and the escalation steps. Read by the Accounts team and managers; changed by the Super Admin.
router.get('/payment-rules', (req, res) => {
  const pr = require('../services/payment-rules');
  res.json({ rules: pr.getRules(), defaults: pr.DEFAULTS });
});
router.put('/payment-rules', requireTier('super_admin'), (req, res) => {
  const pr = require('../services/payment-rules');
  const before = pr.getRules();
  const out = pr.saveRules(req.body);
  if (out.error) return res.status(400).json({ error: out.error });
  try { require('./audit-log').audit(req.user.id, 'payment_rules_changed', 'settings', 'payment_rules', { before, after: out.rules }); } catch (_) { /* best effort */ }
  res.json(out);
});

// Operations rules (25 Nov 2026, services/ops-rules.js): engineer punch-in for automatic tickets, target date before
// production stages, Purchase head's PO approval limit. Read by any signed-in user; changed by the Super Admin.
router.get('/ops-rules', (req, res) => {
  const r = require('../services/ops-rules');
  res.json({ rules: r.getRules(), defaults: r.DEFAULTS });
});
router.put('/ops-rules', requireTier('super_admin'), (req, res) => {
  const r = require('../services/ops-rules');
  const before = r.getRules();
  const out = r.saveRules(req.body);
  if (out.error) return res.status(400).json({ error: out.error });
  try { require('./audit-log').audit(req.user.id, 'ops_rules_changed', 'settings', 'ops_rules', { before, after: out.rules }); } catch (_) { /* best effort */ }
  res.json(out);
});

router.put('/quotation-followup', requireTier('super_admin'), (req, res) => {
  const b = req.body || {};
  const cad = Number(b.callback_after_days);
  if (!Number.isInteger(cad) || cad < 0 || cad > 14) return res.status(400).json({ error: 'Call-back after sending: 0 to 14 days (0 = the same day)' });
  const time = String(b.callback_time || '');
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!m) return res.status(400).json({ error: 'Call-back time: use HH:MM, for example 11:00' });
  const hour = Number(m[1]);
  if (hour < 8 || hour > 20) return res.status(400).json({ error: 'Call-back time must be in working hours, 08:00 to 20:59' });
  const dayList = (v, label) => {
    if (!Array.isArray(v) || v.length < 1 || v.length > 5) return { error: `${label}: give 1 to 5 days` };
    const n = v.map(Number);
    if (n.some((x) => !Number.isInteger(x) || x < 1 || x > 60)) return { error: `${label}: each day must be a whole number from 1 to 60` };
    if (new Set(n).size !== n.length) return { error: `${label}: a day is listed twice` };
    return { list: n.sort((a, x) => x - a) };
  };
  const pre = dayList(b.pre_expiry_days, 'Reminders before the quotation expires');
  if (pre.error) return res.status(400).json({ error: pre.error });
  const post = dayList(b.expired_days, 'Reminders after the quotation expired');
  if (post.error) return res.status(400).json({ error: post.error });
  const ned = Number(b.no_reply_escalation_days);
  if (!Number.isInteger(ned) || ned < 1 || ned > 60) return res.status(400).json({ error: 'Escalate a quotation with no reply after 1 to 60 days' });
  // Later follow-up calls (older callers leave it out and keep the current days).
  let later = getQuotationFollowupRules().later_call_days;
  if (b.later_call_days !== undefined) {
    if (!Array.isArray(b.later_call_days) || b.later_call_days.length > 4) return res.status(400).json({ error: 'Later follow-up calls: up to 4 days, or empty for none' });
    later = b.later_call_days.map(Number);
    if (later.some((x) => !Number.isInteger(x) || x < 2 || x > 60 || x <= cad)) return res.status(400).json({ error: 'Later follow-up calls: each day must be a whole number from 2 to 60, after the first call' });
    if (new Set(later).size !== later.length) return res.status(400).json({ error: 'Later follow-up calls: a day is listed twice' });
    later.sort((a, x) => a - x);
  }
  const rules = { callback_after_days: cad, callback_time: time, pre_expiry_days: pre.list, expired_days: post.list.sort((a, x) => a - x), no_reply_escalation_days: ned, later_call_days: later };
  setSetting('quotation_followup_rules', rules, req.user.id); // audited by setSetting
  res.json({ rules: getQuotationFollowupRules(), defaults: DEFAULT_QUOTATION_FOLLOWUP, configured: true });
});

// ---- Call outcomes on the Log call card (19 Nov 2026) ----
// The Super Admin can rename the outcome buttons and switch outcomes off. The codes are fixed: each one drives a rule
// (call-back required, enquiry closed, rotation to another salesman), so outcomes cannot be added or deleted here.
// Switching one off only stops it being offered on the card; existing calls and reports keep it.
// Keep the keys in sync with DISPOSITION_LIST in public/js/se-quick-ui.js.
// 12 Dec 2026 (owner brief §2-§4): simpler default names (Interested, Wants quotation, Call me later, Not reachable...).
const DEFAULT_CALL_OUTCOMES = [
  { key: 'quote', group: 'connected', label: 'Wants quotation' },
  { key: 'visit', group: 'connected', label: 'Wants a visit' },
  // 30 Nov 2026: the customer told the requirement (product, pack size, speed); it is saved with the call.
  { key: 'requirement', group: 'connected', label: 'Interested' },
  // 30 Nov 2026: technical questions, a dropped call, and a customer who needs another language.
  { key: 'tech_specs', group: 'connected', label: 'Wants technical specifications' },
  { key: 'interested', group: 'connected', label: 'Interested - call back later' },
  { key: 'cost_high', group: 'connected', label: 'Price too high' },
  { key: 'callback', group: 'connected', label: 'Call me later' },
  { key: 'disconnected', group: 'connected', label: 'Call got disconnected' },
  // 30 Nov 2026: a planned follow-up (date, how, why) for a call that connected and for one that did not.
  { key: 'followup', group: 'connected', label: 'Follow up later' },
  { key: 'language', group: 'connected', label: 'Language barrier' },
  { key: 'not_interested', group: 'connected', label: 'Not interested' },
  { key: 'rnr', group: 'not_connected', label: 'No answer' },
  { key: 'busy_callback', group: 'not_connected', label: 'Busy / call cut' },
  { key: 'switched_off', group: 'not_connected', label: 'Switched off' },
  { key: 'not_reachable', group: 'not_connected', label: 'Not reachable' },
  { key: 'nc_followup', group: 'not_connected', label: 'Plan a follow-up' },
  { key: 'wrong_number', group: 'not_connected', label: 'Invalid / wrong number' },
  // Shown instead of the sales outcomes when the customer already has an order (22 Nov 2026).
  // Shown only while a quotation has been sent and there is no order yet.
  { key: 'order_confirmed', group: 'order', label: 'Accepted - confirm the order' },
  { key: 'payment_done', group: 'payment', label: 'Payment made: report it' },
  { key: 'payment_promised', group: 'payment', label: 'Payment promised on a date' },
  { key: 'payment_issue', group: 'payment', label: 'Payment issue / problem' },
];
function getCallOutcomes() {
  const saved = getSetting('call_outcomes', null);
  const byKey = new Map((Array.isArray(saved) ? saved : []).filter((o) => o && o.key).map((o) => [o.key, o]));
  return DEFAULT_CALL_OUTCOMES.map((d) => {
    const s = byKey.get(d.key) || {};
    const label = typeof s.label === 'string' && s.label.trim() ? s.label.trim() : d.label;
    return { key: d.key, group: d.group, label, default_label: d.label, active: s.active !== false };
  });
}

// 17 Dec 2026: Dropdown lists (services/dropdown-lists.js). Everyone signed in reads them (forms and filters use them);
// the IT Administrator (feature it.technical_modules: Configure) and the Super Admin change them, with a reason.
{
  const { requireFeaturePermissionOnly } = require('../services/rbac-discount-engine');
  const dropdowns = () => require('../services/dropdown-lists');
  const canChange = (user) => dropdowns().canEdit(user);
  router.get('/dropdown-lists', (req, res) => res.json({ lists: dropdowns().describe(req.user), can_edit: canChange(req.user) }));
  router.get('/dropdown-lists/history', requireTier('super_admin', 'crm_admin'), (req, res) => res.json({ items: dropdowns().history(req.query.limit) }));
  // 23 Dec 2026 (DEF-IS-15): restore a list to how it was before one saved change (audited; later changes never silently lost).
  router.post('/dropdown-lists/history/:id/restore', requireTier('super_admin', 'crm_admin'), requireFeaturePermissionOnly({ crm_admin: 'it.technical_modules' }, ['E']), (req, res) => {
    const r = dropdowns().restore(req.params.id, req.body || {}, req.user);
    res.status(r.status).json(r.body);
  });
  router.put('/dropdown-lists/:key', requireTier('super_admin', 'crm_admin'), requireFeaturePermissionOnly({ crm_admin: 'it.technical_modules' }, ['E']), (req, res) => {
    const reason = (req.body && req.body.reason) || (req.get('X-Change-Reason') ? decodeURIComponent(req.get('X-Change-Reason')) : '');
    const r = dropdowns().save(req.params.key, { ...(req.body || {}), reason }, req.user);
    res.status(r.status).json(r.body);
  });
}

// 17 Dec 2026: Daily IT Health Report (services/it-health-report.js). IT Administrator and Super Admin see today's
// report and can mail it to themselves; who else receives it and when is the Super Admin's setting.
{
  const ihr = () => require('../services/it-health-report');
  router.get('/it-health-report', requireTier('super_admin', 'crm_admin'), (req, res) => {
    res.json({ report: ihr().build(), config: ihr().getConfig(), history: ihr().history(14), can_configure: req.user.tier === 'super_admin' || req.user.role === 'admin' });
  });
  router.post('/it-health-report/send-me', requireTier('super_admin', 'crm_admin'), async (req, res) => {
    try { const r = await ihr().sendTo(req.user); res.json({ ok: true, emailed: r.emailed, notified: r.rung, attention: r.report.attention }); }
    catch (e) { res.status(500).json({ error: 'The report could not be sent: ' + e.message }); }
  });
  router.put('/it-health-report/config', requireTier('super_admin'), (req, res) => {
    const r = ihr().saveConfig(req.body || {}, req.user);
    if (r.error) return res.status(400).json({ error: r.error });
    res.json(r);
  });
}

router.get('/call-outcomes', (req, res) => {
  res.json({ outcomes: getCallOutcomes(), configured: Array.isArray(getSetting('call_outcomes', null)) });
});

router.put('/call-outcomes', requireTier('super_admin'), (req, res) => {
  const list = (req.body || {}).outcomes;
  if (!Array.isArray(list)) return res.status(400).json({ error: 'Send the list of call outcomes' });
  const known = new Map(DEFAULT_CALL_OUTCOMES.map((d) => [d.key, d]));
  const seenKeys = new Set(); const seenLabels = new Set(); const clean = [];
  for (const item of list) {
    const key = String((item && item.key) || '');
    if (!known.has(key)) return res.status(400).json({ error: `Unknown call outcome: ${key || '(empty)'}. Outcomes cannot be added.` });
    if (seenKeys.has(key)) return res.status(400).json({ error: `"${known.get(key).label}" is listed twice` });
    seenKeys.add(key);
    const label = String((item && item.label) || '').trim().replace(/\s+/g, ' ');
    if (!label || label.length > 40) return res.status(400).json({ error: 'Each outcome needs a name of at most 40 characters' });
    if (/[<>]/.test(label)) return res.status(400).json({ error: `Outcome names cannot contain < or > (${label})` });
    const group = known.get(key).group;
    const lk = `${group}:${label.toLowerCase()}`;
    if (seenLabels.has(lk)) return res.status(400).json({ error: `Two outcomes are both called "${label}"` });
    seenLabels.add(lk);
    clean.push({ key, label, active: item.active !== false });
  }
  const missing = DEFAULT_CALL_OUTCOMES.filter((d) => !seenKeys.has(d.key)).map((d) => d.label);
  if (missing.length) return res.status(400).json({ error: `Outcomes cannot be removed, only switched off: ${missing.join(', ')}` });
  for (const [group, name] of [['connected', 'Connected'], ['not_connected', 'Not connected']]) {
    const keys = DEFAULT_CALL_OUTCOMES.filter((d) => d.group === group).map((d) => d.key);
    if (!clean.some((o) => keys.includes(o.key) && o.active)) return res.status(400).json({ error: `Keep at least one "${name}" outcome switched on` });
  }
  setSetting('call_outcomes', clean, req.user.id); // audited by setSetting
  res.json({ outcomes: getCallOutcomes(), configured: true });
});

router.patch('/service-complaint-sla', requireTier('super_admin'), (req, res) => {
  const hours = Number(req.body && req.body.hours);
  if (!Number.isFinite(hours) || hours <= 0) return res.status(400).json({ error: 'hours must be a positive number' });
  setSetting('service_complaint_sla_hours', hours, req.user.id);
  res.json({ service_complaint_sla_hours: hours });
});

router.patch('/point-values', requireTier('super_admin'), (req, res) => {
  const current = getSetting('point_values', DEFAULT_POINT_VALUES);
  const next = { ...current, ...(req.body || {}) };
  setSetting('point_values', next, req.user.id);
  res.json(next);
});

// GET /api/settings/incentives — any authenticated user (the dashboard pill and the rewards
// screen both need to know whether amounts are configured before rendering them).
router.get('/incentives', (req, res) => {
  res.json({
    rules: getIncentiveRules(),
    defaults: DEFAULT_INCENTIVE_RULES,
    amounts_hidden: incentiveAmountsHidden(),
  });
});

// PATCH /api/settings/incentives — management sets the money rates. Super Admin only.
router.patch('/incentives', requireTier('super_admin'), (req, res) => {
  const body = req.body || {};
  const current = getIncentiveRules();
  const next = { ...current };

  if (body.enabled !== undefined) next.enabled = body.enabled === true;
  if (body.redemption_enabled !== undefined) next.redemption_enabled = body.redemption_enabled === true;
  for (const key of ['per_won_deal', 'per_point', 'target_bonus']) {
    if (body[key] === undefined) continue;
    const n = Number(body[key]);
    if (!Number.isFinite(n) || n < 0) return res.status(400).json({ error: `${key} must be zero or a positive number` });
    next[key] = n;
  }
  // Refuse a "live" scheme with no rate behind it: that would show staff an enabled toggle
  // that never moves a number, which reads as a broken feature rather than a pending decision.
  if (next.enabled && next.per_won_deal === 0 && next.per_point === 0 && next.target_bonus === 0) {
    return res.status(400).json({
      error: 'Set at least one rate (per won deal, per point, or target bonus) before enabling incentives. With every rate at 0 nothing accrues, so the switch would do nothing.',
    });
  }

  setSetting('incentive_rules', next, req.user.id);
  res.json({ rules: next, defaults: DEFAULT_INCENTIVE_RULES, amounts_hidden: incentiveAmountsHidden() });
});

// GET /api/settings/attachment-policy — any authenticated user
router.get('/attachment-policy', (req, res) => {
  res.json({ policy: getAttachmentPolicy(), defaults: DEFAULT_ATTACHMENT_POLICY });
});

// PATCH /api/settings/attachment-policy — Super Admin only
router.patch('/attachment-policy', requireTier('super_admin'), (req, res) => {
  const body = req.body || {};
  const current = getAttachmentPolicy();
  const next = { ...current };

  if (body.allowed_extensions !== undefined) {
    if (!Array.isArray(body.allowed_extensions)) {
      return res.status(400).json({ error: 'allowed_extensions must be an array of extensions' });
    }
    const exts = body.allowed_extensions.map((e) => String(e).trim().replace(/^\./, '').toLowerCase()).filter(Boolean);
    if (!exts.length) return res.status(400).json({ error: 'allowed_extensions cannot be empty' });
    if (exts.some((e) => !/^[a-z0-9]{1,10}$/.test(e))) {
      return res.status(400).json({ error: 'Each extension must be 1-10 letters or digits, without a leading dot' });
    }
    next.allowed_extensions = exts;
  }
  for (const key of ['max_file_bytes', 'max_email_bytes']) {
    if (body[key] === undefined) continue;
    const n = Number(body[key]);
    if (!Number.isFinite(n) || n <= 0) return res.status(400).json({ error: `${key} must be a positive number of bytes` });
    next[key] = n;
  }
  if (next.max_email_bytes < next.max_file_bytes) {
    return res.status(400).json({ error: 'The per-email total cannot be smaller than the per-file limit' });
  }

  setSetting('email_attachment_policy', next, req.user.id);
  res.json({ policy: next, defaults: DEFAULT_ATTACHMENT_POLICY });
});

// GET /api/settings/whatsapp — WhatsApp app secret status. The secret value is NEVER returned;
// only whether one is configured and whether production requires it.
router.get('/whatsapp', (req, res) => {
  const sig = require('../services/whatsapp-signature');
  res.json({ whatsapp_signature_check: sig.getSignatureCheckStatus() });
});

// PATCH /api/settings/whatsapp — set or clear the WhatsApp app secret used to verify
// X-Hub-Signature-256. Super Admin only. Clearing it disables checks outside production and
// blocks the inbound endpoint in production.
router.patch('/whatsapp', requireTier('super_admin'), (req, res) => {
  const sig = require('../services/whatsapp-signature');
  const body = req.body || {};
  const current = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(sig.SETTINGS_KEY);
  let existing = {};
  if (current && current.value) {
    try { existing = JSON.parse(current.value) || {}; } catch (_) { existing = {}; }
  }

  if (body.app_secret !== undefined) {
    const next = String(body.app_secret || '').trim();
    if (next === '' || next === '••••••••') {
      db.prepare('DELETE FROM app_settings WHERE key = ?').run(sig.SETTINGS_KEY);
      audit(req.user.id, 'whatsapp_app_secret_cleared', 'app_settings', sig.SETTINGS_KEY, {});
      return res.json({
        whatsapp_signature_check: sig.getSignatureCheckStatus(),
        message: process.env.NODE_ENV === 'production'
          ? 'App secret cleared. Production now blocks inbound WhatsApp messages until the secret is configured again.'
          : 'App secret cleared. Signature verification is OFF and non-production accepts unverified payloads.',
      });
    }
    if (next.length < 16) {
      return res.status(400).json({ error: 'The WhatsApp app secret must be at least 16 characters' });
    }
    // Deliberately NOT routed through setSetting(): its audit trail records previous and new
    // values, which would copy the secret into audit_logs. The row is written directly and the
    // audit entry records only that the secret changed.
    db.prepare(`
      INSERT INTO app_settings (key, value, updated_by, updated_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_by=excluded.updated_by, updated_at=excluded.updated_at
    `).run(sig.SETTINGS_KEY, JSON.stringify({ app_secret: next }), req.user.id, Date.now());
    audit(req.user.id, 'whatsapp_app_secret_updated', 'app_settings', sig.SETTINGS_KEY, { app_secret: '••••••••' });
    return res.json({
      whatsapp_signature_check: sig.getSignatureCheckStatus(),
      message: 'App secret saved. Unsigned or badly signed POSTs to /api/webhook/whatsapp are now rejected with 403.',
    });
  }

  res.json({ whatsapp_signature_check: sig.getSignatureCheckStatus(), app_secret_configured: Boolean(existing && existing.app_secret) });
});

router.patch('/geofence-radius', requireTier('super_admin'), (req, res) => {
  const radius = parseFloat(req.body.radius_km);
  if (!Number.isFinite(radius) || radius <= 0) return res.status(400).json({ error: 'radius_km must be a positive number' });
  setSetting('geofence_radius_km', radius, req.user.id);
  res.json({ geofence_radius_km: radius });
});

router.patch('/assignment-rules', requireTier('super_admin'), (req, res) => {
  const current = getAssignmentRules();
  const next = { ...current };
  // No workload cap exists (10 Dec 2026). A blank value from an old screen is ignored; a number is refused so nobody
  // believes a cap is in force.
  const capIn = req.body.max_pending_workload;
  if (capIn !== undefined && capIn !== null && String(capIn).trim() !== '') return res.status(400).json({ error: 'There is no workload cap: enquiries always go to the eligible Sales Engineer with the lowest workload.' });
  for (const key of ['no_connect_max_attempts', 'no_connect_retry_days', 'no_answer_handover_after', 'no_answer_close_after']) {
    if (req.body[key] === undefined) continue;
    const value = parseInt(req.body[key], 10);
    if (!Number.isInteger(value) || value < 1) return res.status(400).json({ error: `${key} must be a positive whole number` });
    next[key] = value;
  }
  if (req.body.no_answer_retry_hours !== undefined && req.body.no_answer_retry_hours !== null && String(req.body.no_answer_retry_hours).trim() !== '') {
    const value = parseInt(req.body.no_answer_retry_hours, 10);
    if (!Number.isInteger(value) || value < 1 || value > 48) return res.status(400).json({ error: 'Next try after an unanswered call must be 1 to 48 hours' });
    next.no_answer_retry_hours = value;
  }
  if (req.body.assign_by !== undefined) {
    if (!['nearest', 'least_busy'].includes(req.body.assign_by)) return res.status(400).json({ error: 'assign_by must be least_busy' });
    // Accept the legacy value during rollout but persist the approved workload-first rule.
    next.assign_by = 'least_busy';
  }
  if (req.body.nearest_tie_km !== undefined) {
    const v = Number(req.body.nearest_tie_km);
    if (!Number.isFinite(v) || v < 0 || v > 200) return res.status(400).json({ error: 'nearest_tie_km must be 0 to 200 km' });
    next.nearest_tie_km = Math.round(v);
  }
  if (req.body.no_answer_handover_enabled !== undefined) {
    if (typeof req.body.no_answer_handover_enabled !== 'boolean') return res.status(400).json({ error: 'Hand-over after unanswered calls: on or off' });
    next.no_answer_handover_enabled = req.body.no_answer_handover_enabled;
  }
  if (req.body.retry_ladder !== undefined) {
    const v = require('../services/contact-status').validateLadder(req.body.retry_ladder);
    if (v.error) return res.status(400).json({ error: v.error });
    next.retry_ladder = v.ladder;
  }
  if (req.body.no_answer_close_mode !== undefined) {
    if (!['propose', 'auto'].includes(req.body.no_answer_close_mode)) return res.status(400).json({ error: 'After the last unanswered call: choose propose (State Head decides) or auto' });
    next.no_answer_close_mode = req.body.no_answer_close_mode;
  }
  if (next.no_answer_close_after <= next.no_answer_handover_after) return res.status(400).json({ error: 'Close after must be more unanswered calls than Hand over after' });
  // 13 Dec 2026 (startup automation brief s7B): "Allow State-Level Fallback When City Is Unknown". Off unless management
  // switches it on; every change needs a reason, recorded in the audit history.
  let fallbackReason = null;
  if (req.body.state_level_fallback !== undefined) {
    if (typeof req.body.state_level_fallback !== 'boolean') return res.status(400).json({ error: 'state_level_fallback must be on or off' });
    let headerReason = ''; try { headerReason = decodeURIComponent(req.get('X-Change-Reason') || ''); } catch (_) { headerReason = req.get('X-Change-Reason') || ''; }
    fallbackReason = String(req.body.reason || headerReason || '').replace(/[<>]/g, '').trim().slice(0, 500);
    if ((current.state_level_fallback === true) !== req.body.state_level_fallback && fallbackReason.length < 5) {
      return res.status(400).json({ error: 'Give a reason (at least 5 characters) for changing the state-level fallback.' });
    }
    next.state_level_fallback = req.body.state_level_fallback;
  }
  if ((current.state_level_fallback === true) !== (next.state_level_fallback === true)) {
    audit(req.user.id, 'assignment_state_fallback_changed', 'app_settings', 'assignment_rules', { previous: current.state_level_fallback === true, new: next.state_level_fallback === true, reason: fallbackReason });
  }
  setSetting('assignment_rules', next, req.user.id);
  res.json(next);
});

// 13 Dec 2026 (startup automation brief s23): enquiries held earlier ONLY because the machine or city was missing.
// GET = read-only preview (who would receive each one now); POST = apply it, Super Admin, with a reason. Original
// references and the earlier history are kept; enquiries that are already assigned are never touched.
router.get('/assignment-rules/held-preview', requireTier('super_admin'), (req, res) => {
  res.json({ items: require('../services/assignment-policy').heldPreview() });
});
router.post('/assignment-rules/reevaluate-held', requireTier('super_admin'), (req, res) => {
  let headerReason = ''; try { headerReason = decodeURIComponent(req.get('X-Change-Reason') || ''); } catch (_) { headerReason = req.get('X-Change-Reason') || ''; }
  const reason = String((req.body && req.body.reason) || headerReason || '').replace(/[<>]/g, '').trim().slice(0, 500);
  if (reason.length < 5) return res.status(400).json({ error: 'Give a reason (at least 5 characters) for re-evaluating held enquiries.' });
  if (req.body && req.body.confirm !== true) return res.status(400).json({ error: 'Confirm the re-evaluation (confirm: true) after checking the preview.' });
  const done = require('../services/assignment-policy').reevaluateHeld(req.user.id, reason);
  audit(req.user.id, 'held_enquiries_reevaluated', 'app_settings', 'assignment_rules', { reason, count: done.length, assigned: done.filter((x) => x.assigned).length });
  res.json({ items: done, assigned: done.filter((x) => x.assigned).length });
});

// GET /api/settings/export-owner — read-only, any authenticated user (the leads list and both
// report screens need to know whether an owner is set before they can word anything).
router.get('/export-owner', (req, res) => {
  const owner = getExportOwner();
  res.json({
    export_owner_id: owner ? owner.id : null,
    export_owner: owner,
    export_owner_is_triage_queue: !owner,
    note: owner
      ? `${owner.name} is accountable for export enquiries.`
      : 'No export owner is set, so export enquiries are handled by the current triage queue.',
  });
});

// PATCH /api/settings/export-owner — name (or un-name) the person accountable for export
// enquiries. Super Admin only, because it is a management decision.
//
// An empty value is meaningful and is NOT an error: it hands the queue back to the current
// triage queue, so management can return to today's behaviour without touching code.
router.patch('/export-owner', requireTier('super_admin'), (req, res) => {
  const body = req.body || {};
  if (body.export_owner_id === undefined) {
    return res.status(400).json({ error: 'export_owner_id is required (use null or 0 to clear it)' });
  }

  // null / '' / 0 all mean "no named owner" -> fall back to the current triage queue.
  const raw = body.export_owner_id;
  const cleared = raw === null || raw === '' || raw === 0 || raw === '0';
  if (cleared) {
    setSetting('export_owner_id', null, req.user.id);
    return res.json({ export_owner_id: null, export_owner: null, export_owner_is_triage_queue: true });
  }

  const id = parseInt(raw, 10);
  if (!Number.isInteger(id) || id < 1) {
    return res.status(400).json({ error: 'export_owner_id must be a valid user ID, or empty to use the current triage queue' });
  }
  const user = db.prepare('SELECT id, name, tier, role, is_active FROM users WHERE id = ?').get(id);
  if (!user) return res.status(400).json({ error: 'Export owner user not found' });
  if (user.is_active === 0) return res.status(400).json({ error: 'That user is deactivated and cannot own the export queue' });

  setSetting('export_owner_id', id, req.user.id);
  res.json({ export_owner_id: id, export_owner: getExportOwner(), export_owner_is_triage_queue: false });
});

// ---- Break configuration (configurable break types & schedules) ----
const DEFAULT_BREAK_CONFIG = {
  types: [
    { type: 'Lunch', duration_minutes: 45, default_window: '13:00-14:30' },
    { type: 'Tea Break', duration_minutes: 15, default_window: null },
    { type: 'Personal', duration_minutes: 30, default_window: null },
    { type: 'Other', duration_minutes: 15, default_window: null },
  ],
  auto_expiry: false,
};
function getBreakConfig() {
  return { ...DEFAULT_BREAK_CONFIG, ...getSetting('break_config', {}) };
}

// GET /api/settings/breaks — any authenticated user
router.get('/breaks', (req, res) => {
  res.json(getBreakConfig());
});

// PATCH /api/settings/breaks — Super Admin or Management
router.patch('/breaks', requireTier('super_admin'), (req, res) => {
  const current = getBreakConfig();
  const next = { ...current };
  if (req.body.types && Array.isArray(req.body.types)) {
    next.types = req.body.types;
  }
  if (req.body.auto_expiry !== undefined) {
    next.auto_expiry = !!req.body.auto_expiry;
  }
  setSetting('break_config', next, req.user.id);
  res.json(next);
});

// GET /api/settings/service-assignment — any authenticated user
router.get('/service-assignment', (req, res) => {
  res.json(getServiceAssignmentRules());
});

// PATCH /api/settings/service-assignment — Super Admin only
router.patch('/service-assignment', requireTier('super_admin'), (req, res) => {
  const current = getServiceAssignmentRules();
  const next = { ...current };
  if (req.body.method !== undefined) {
    if (!['workload', 'round_robin'].includes(req.body.method)) {
      return res.status(400).json({ error: "method must be 'workload' or 'round_robin'" });
    }
    next.method = req.body.method;
  }
  if (req.body.fallback_manager_id !== undefined) {
    const mgrId = parseInt(req.body.fallback_manager_id, 10);
    if (!Number.isInteger(mgrId) || mgrId < 1) {
      return res.status(400).json({ error: 'fallback_manager_id must be a valid user ID' });
    }
    const mgr = db.prepare('SELECT id, name, role, tier FROM users WHERE id = ?').get(mgrId);
    if (!mgr) return res.status(400).json({ error: 'Fallback manager user not found' });
    next.fallback_manager_id = mgrId;
  }
  if (req.body.auto_assign_urgent !== undefined) {
    next.auto_assign_urgent = !!req.body.auto_assign_urgent;
  }
  if (req.body.allow_cross_city_fallback !== undefined) {
    next.allow_cross_city_fallback = !!req.body.allow_cross_city_fallback;
  }
  setSetting('service_assignment_rules', next, req.user.id);
  res.json(next);
});

// GET /api/settings/reminders — view automated reminder settings
router.get('/reminders', (req, res) => {
  const { getRemindersConfig } = require('../services/client-reminders');
  res.json(getRemindersConfig());
});

// PATCH /api/settings/reminders — update reminder configuration (Super Admin / Management)
router.patch('/reminders', (req, res) => {
  const isSuperAdmin = req.user.role === 'admin' || req.user.tier === 'super_admin';
  const isManagement = ['branch_head', 'state_head', 'sales_manager', 'service_manager'].includes(req.user.tier);
  if (!isSuperAdmin && !isManagement) {
    return res.status(403).json({ error: 'Only administrators or management can update reminder settings' });
  }
  const { setRemindersConfig } = require('../services/client-reminders');
  const updated = setRemindersConfig(req.body, req.user.id);
  res.json(updated);
});

// POST /api/settings/reminders/sweep — trigger reminder sweep
router.post('/reminders/sweep', async (req, res) => {
  const isSuperAdmin = req.user.role === 'admin' || req.user.tier === 'super_admin';
  const isManagement = ['branch_head', 'state_head', 'sales_manager', 'service_manager'].includes(req.user.tier);
  if (!isSuperAdmin && !isManagement) {
    return res.status(403).json({ error: 'Only administrators or management can trigger reminder sweeps' });
  }
  const { runCustomerRemindersSweep } = require('../services/client-reminders');
  const force = !!req.body?.force;
  const dryRun = req.body?.dry_run !== undefined ? !!req.body.dry_run : undefined;
  try {
    const result = await runCustomerRemindersSweep({ force, dryRun });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message || 'Error running reminders sweep' });
  }
});

// GET /api/settings/imap — view IMAP poller configuration (with masked password)
router.get('/imap', (req, res) => {
  const { getImapConfig } = require('../services/email-poller');
  res.json(getImapConfig(true));
});

// PATCH /api/settings/imap — update IMAP poller configuration (Super Admin only)
router.patch('/imap', requireTier('super_admin'), (req, res) => {
  const { setImapConfig } = require('../services/email-poller');
  const updated = setImapConfig(req.body, req.user.id);
  res.json(updated);
});

// POST /api/settings/imap/poll — trigger IMAP poller sweep or test poll with mock messages
router.post('/imap/poll', requireTier('super_admin'), async (req, res) => {
  const { executeImapPoll } = require('../services/email-poller');
  const mockMessages = req.body?.mock_messages || req.body?.mockMessages;
  try {
    const result = await executeImapPoll({ mockMessages });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message || 'Error executing IMAP poll' });
  }
});

// ============================================================================
// RBAC 4-Level Role Catalog & 21-Module Permission Matrix (Section 1, 2, 4)
// ============================================================================
// 3 Dec 2026 (State Head QA): every role's permissions and discount limits are Super Admin configuration - read by the
// Setup screens only (Super Admin / IT Admin, the same roles that edit it). Everyone else reads their own rights from
// GET /settings/my-permissions.
router.get('/rbac-matrix', requireTier('super_admin', 'crm_admin'), (req, res) => {
  const {
    ROLE_CATALOG,
    CRM_MODULES,
    DEFAULT_PERMISSION_MATRIX,
    getPermissionMatrix,
    canViewConfidentialMargins,
  } = require('../services/rbac-discount-engine');
  const matrix = getPermissionMatrix();
  res.json({
    roles: ROLE_CATALOG,
    modules: CRM_MODULES,
    matrix,
    default_matrix: DEFAULT_PERMISSION_MATRIX,
    my_tier: req.user.tier,
    my_permissions: matrix[req.user.tier] || {},
    can_view_confidential_margins: canViewConfidentialMargins(req.user),
  });
});

router.put('/rbac-matrix', requireTier('super_admin', 'crm_admin'), (req, res) => {
  const { setPermissionMatrix, DEFAULT_PERMISSION_MATRIX, CRM_MODULES } = require('../services/rbac-discount-engine');
  const incoming = req.body?.matrix || req.body || {};

  // Only known roles and modules: an unknown key would be saved but never enforced.
  const knownModules = new Set(CRM_MODULES.map((m) => m.key));
  for (const [tier, mods] of Object.entries(incoming)) {
    if (!DEFAULT_PERMISSION_MATRIX[tier]) return res.status(400).json({ error: `Unknown role: ${tier}` });
    for (const modKey of Object.keys(mods || {})) {
      if (!knownModules.has(modKey)) return res.status(400).json({ error: `Unknown module: ${modKey}` });
    }
  }

  // Section 2.2: the CRM/IT Administrator configures the system but holds no business authority. It cannot change the
  // Super Admin's or its own row (no self-escalation). 23 Dec 2026 (DEF-IS-05): for every other role it may change only
  // the technical modules below (an allow-list, so a new business module is protected by default); enquiries, assignment,
  // quotations, orders, payments, clearance, vendor finance, stock valuation and every other business right stay with
  // the Super Admin. A cell sent unchanged (the matrix screen sends the whole role) is not reported as ignored.
  const IT_TECHNICAL_MODULES = new Set(['user_role_management', 'scheduled_reports']);
  const ignored = [];
  if (req.user.tier === 'crm_admin') {
    const { getPermissionMatrix } = require('../services/rbac-discount-engine');
    const current = getPermissionMatrix();
    const same = (a, b) => JSON.stringify([...(a || [])].sort()) === JSON.stringify([...(b || [])].sort());
    for (const tier of Object.keys(incoming)) {
      const locked = tier === 'super_admin' || tier === 'crm_admin';
      for (const modKey of Object.keys(incoming[tier] || {})) {
        if (!locked && IT_TECHNICAL_MODULES.has(modKey)) continue;
        if (!same(incoming[tier][modKey], current[tier] && current[tier][modKey])) ignored.push(`${tier}.${modKey}`);
        delete incoming[tier][modKey];
      }
      if (!Object.keys(incoming[tier] || {}).length) delete incoming[tier];
    }
  }

  const updated = setPermissionMatrix(incoming, req.user.id);
  res.json({ ok: true, matrix: updated, ignored });
});

// ============================================================================
// Product Price List & Confidential Margin Controls (Section 2.2, 3.3, 4, 7)
// ============================================================================
// GET /api/settings/price-list/:id/history - the price changes of one price-list item, newest first, from the audit
// trail (price_list_item_created / _updated / _deactivated, with the before / after values). Same rights as the price
// list; the minimum margin is shown only to roles that may see confidential margins. Quotations keep the price they
// were made with, so a change here never alters an existing quotation.
router.get('/price-list/:id/history',
  requireModulePermission('product_master', 'V'),
  requireModulePermission('price_list_margins', 'V'),
  (req, res) => {
    const item = db.prepare('SELECT id, product_code, product_name, base_selling_price, min_margin_pct, created_at FROM product_price_list WHERE id = ?').get(req.params.id);
    if (!item) return res.status(404).json({ error: 'Price list item not found' });
    const { canViewConfidentialMargins } = require('../services/rbac-discount-engine');
    const showMargin = canViewConfidentialMargins(req.user);
    const rows = db.prepare(`SELECT a.action, a.details, a.created_at, u.name AS actor_name FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
      WHERE a.entity_type = 'product_price_list' AND a.entity_id = ? AND a.action IN ('price_list_item_created', 'price_list_item_updated', 'price_list_item_deactivated')
      ORDER BY a.created_at DESC, a.id DESC LIMIT 200`).all(String(item.id));
    const parse = (t) => { try { return JSON.parse(t || '{}') || {}; } catch (_) { return {}; } };
    const history = rows.map((r) => {
      const d = parse(r.details); const prev = d.previous || {}; const next = d.updated || {};
      const priceChanged = prev.base_selling_price !== undefined && Number(prev.base_selling_price) !== Number(next.base_selling_price);
      const marginChanged = prev.min_margin_pct !== undefined && Number(prev.min_margin_pct) !== Number(next.min_margin_pct);
      const kind = r.action === 'price_list_item_created' ? 'created' : r.action === 'price_list_item_deactivated' ? 'deactivated'
        : priceChanged ? 'price_changed' : (marginChanged && showMargin ? 'margin_changed' : 'details_changed');
      return { at: r.created_at, by: r.actor_name || null, kind,
        from_price: priceChanged ? Number(prev.base_selling_price) : null, to_price: priceChanged ? Number(next.base_selling_price) : (kind === 'created' ? Number(d.base_selling_price) || null : null),
        ...(showMargin && marginChanged ? { from_margin_pct: Number(prev.min_margin_pct), to_margin_pct: Number(next.min_margin_pct) } : {}) };
    });
    res.json({ item: { id: item.id, product_code: item.product_code, product_name: item.product_name, base_selling_price: item.base_selling_price }, history });
  });

router.get('/price-list',
  // Super Admin audit S4 (reviewed, kept): the price list belongs to the "Price list and cost/margins" module
  // (doc 4: Production, Service Engineer, Marketing "-"); the CRM Administrator gets business data only when
  // granted separately (doc 2.2). Cost and margin are still masked below unless confidential-margin rights apply.
  requireModulePermission('product_master', 'V'),
  requireModulePermission('price_list_margins', 'V'),
  (req, res) => {
  const { canViewConfidentialMargins } = require('../services/rbac-discount-engine');
  const showConfidential = canViewConfidentialMargins(req.user);
  const includeInactive = req.query.include_inactive === '1' && (req.user.tier === 'super_admin' || req.user.tier === 'sales_head');
  const rows = db.prepare(`
    SELECT * FROM product_price_list
    ${includeInactive ? '' : 'WHERE is_active = 1'}
    ORDER BY category ASC, product_name ASC
  `).all();

  const sanitized = rows.map((r) => {
    if (showConfidential) return r;
    const { purchase_cost, min_margin_pct, ...publicFields } = r;
    return {
      ...publicFields,
      purchase_cost: null,
      min_margin_pct: null,
      confidential_masked: true,
    };
  });
  res.json({
    items: sanitized,
    can_view_confidential_margins: showConfidential,
  });
});

router.post('/price-list',
  requireTier('super_admin', 'sales_head'),
  requireModulePermission('product_master', 'C'),
  requireModulePermission('price_list_margins', 'C'),
  (req, res) => {
  const {
    product_code,
    product_name,
    transaction_type,
    base_selling_price,
    purchase_cost,
    min_margin_pct,
    gst_pct,
  } = req.body || {};
  // The column is hsn_sac; accept hsn_code as the older input name. product_category is accepted as
  // an alias of category (the UI used it).
  const category = req.body?.category ?? req.body?.product_category;
  const hsnSac = req.body?.hsn_sac ?? req.body?.hsn_code;
  // Machine specifications printed as bullets on the quotation (one per line), 26 Oct 2026.
  const cleanSpecs = (v) => (v === undefined ? undefined : (String(v || '').split(/\r?\n/).map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 24).join('\n').slice(0, 2000) || null));
  const specs = cleanSpecs(req.body?.description);

  if (!product_code || !product_name || base_selling_price === undefined) {
    return res.status(400).json({ error: 'product_code, product_name, and base_selling_price are required' });
  }
  const cleanCode = String(product_code).trim().toUpperCase();
  const existing = db.prepare('SELECT id FROM product_price_list WHERE UPPER(TRIM(product_code)) = ?').get(cleanCode);
  if (existing) return res.status(409).json({ error: 'A price list item with this product_code already exists' });

  const now = Date.now();
  const basePrice = Math.max(0, parseFloat(base_selling_price) || 0);
  const costVal = Math.max(0, parseFloat(purchase_cost) || 0);
  const minMargin = min_margin_pct !== undefined ? Math.max(0, parseFloat(min_margin_pct) || 0) : 15;
  const gstVal = gst_pct !== undefined ? Math.max(0, parseFloat(gst_pct) || 0) : 18;

  const info = db.prepare(`
    INSERT INTO product_price_list (
      product_code, product_name, category, transaction_type,
      base_selling_price, purchase_cost, min_margin_pct, gst_pct, hsn_sac, description,
      is_active, updated_by, updated_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
  `).run(
    cleanCode,
    String(product_name).trim(),
    category ? String(category).trim() : 'General Packaging Machinery',
    transaction_type || 'machine_quotation',
    basePrice,
    costVal,
    minMargin,
    gstVal,
    // HSN/SAC is a tax classification: store what was entered, never a guessed code.
    hsnSac ? String(hsnSac).trim() : null,
    specs || null,
    req.user.id,
    now,
    now
  );

  audit(req.user.id, 'price_list_item_created', 'product_price_list', info.lastInsertRowid, {
    product_code: cleanCode,
    product_name: String(product_name).trim(),
    base_selling_price: basePrice,
    min_margin_pct: minMargin,
  });

  res.status(201).json(db.prepare('SELECT * FROM product_price_list WHERE id = ?').get(info.lastInsertRowid));
});

router.put('/price-list/:id',
  requireTier('super_admin', 'sales_head'),
  requireModulePermission('product_master', 'E'),
  requireModulePermission('price_list_margins', 'E'),
  (req, res) => {
  const existing = db.prepare('SELECT * FROM product_price_list WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Price list item not found' });

  const {
    product_name,
    transaction_type,
    base_selling_price,
    purchase_cost,
    min_margin_pct,
    gst_pct,
    is_active,
  } = req.body || {};
  const category = req.body?.category ?? req.body?.product_category;
  const hsnSac = req.body?.hsn_sac ?? req.body?.hsn_code;
  const cleanSpecs = (v) => (v === undefined ? undefined : (String(v || '').split(/\r?\n/).map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 24).join('\n').slice(0, 2000) || null));
  const specs = cleanSpecs(req.body?.description);

  const next = {
    id: existing.id,
    product_name: product_name !== undefined ? String(product_name).trim() : existing.product_name,
    category: category !== undefined ? String(category).trim() : existing.category,
    transaction_type: transaction_type !== undefined ? String(transaction_type).trim() : existing.transaction_type,
    base_selling_price: base_selling_price !== undefined ? Math.max(0, parseFloat(base_selling_price) || 0) : existing.base_selling_price,
    purchase_cost: purchase_cost !== undefined ? Math.max(0, parseFloat(purchase_cost) || 0) : existing.purchase_cost,
    min_margin_pct: min_margin_pct !== undefined ? Math.max(0, parseFloat(min_margin_pct) || 0) : existing.min_margin_pct,
    gst_pct: gst_pct !== undefined ? Math.max(0, parseFloat(gst_pct) || 0) : existing.gst_pct,
    hsn_sac: hsnSac !== undefined ? (String(hsnSac).trim() || null) : existing.hsn_sac,
    description: specs !== undefined ? specs : existing.description,
    is_active: is_active !== undefined ? (is_active ? 1 : 0) : existing.is_active,
    updated_by: req.user.id,
    updated_at: Date.now(),
  };

  db.prepare(`
    UPDATE product_price_list SET
      product_name = @product_name,
      category = @category,
      transaction_type = @transaction_type,
      base_selling_price = @base_selling_price,
      purchase_cost = @purchase_cost,
      min_margin_pct = @min_margin_pct,
      gst_pct = @gst_pct,
      hsn_sac = @hsn_sac,
      description = @description,
      is_active = @is_active,
      updated_by = @updated_by,
      updated_at = @updated_at
    WHERE id = @id
  `).run(next);

  audit(req.user.id, 'price_list_item_updated', 'product_price_list', existing.id, {
    product_code: existing.product_code,
    previous: { base_selling_price: existing.base_selling_price, min_margin_pct: existing.min_margin_pct },
    updated: { base_selling_price: next.base_selling_price, min_margin_pct: next.min_margin_pct },
  });

  res.json(db.prepare('SELECT * FROM product_price_list WHERE id = ?').get(existing.id));
});

router.delete('/price-list/:id',
  requireTier('super_admin'),
  requireModulePermission('product_master', 'R'),
  requireModulePermission('price_list_margins', 'R'),
  (req, res) => {
  const existing = db.prepare('SELECT * FROM product_price_list WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Price list item not found' });
  db.prepare('UPDATE product_price_list SET is_active = 0, updated_by = ?, updated_at = ? WHERE id = ?').run(req.user.id, Date.now(), existing.id);
  audit(req.user.id, 'price_list_item_deactivated', 'product_price_list', existing.id, { product_code: existing.product_code });
  res.json({ ok: true, id: existing.id });
});

// ============================================================================
// Customisable Percentage-Based Discount Approval Policies (Section 3.1 - 3.6)
// ============================================================================
// Quotation letterhead and standard terms (owner's quotation format, 26 Oct 2026). Everyone signed in learns whether it
// is complete (the Sales Engineer's share buttons depend on it); the full record, including the bank account printed on
// quotations, is for the Super Admin, Sales Head and Accounts; only the Super Admin changes it.
router.get('/quotation-letterhead', (req, res) => {
  const lh = require('../services/quotation-letterhead');
  const value = lh.get(); const problems = lh.problems(value);
  const full = req.user.role === 'admin' || ['super_admin', 'sales_head', 'accounts'].includes(req.user.tier);
  // The factory address is public (it is on every quotation): salesmen send it to a customer coming for a visit.
  const addrLines = (Array.isArray(value.address_lines) ? value.address_lines : []).join(' ');
  const factory_address = [addrLines, value.state && !addrLines.toLowerCase().includes(String(value.state).toLowerCase()) ? value.state : ''].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim() || null;
  if (!full) return res.json({ complete: problems.length === 0, problems, company_name: value.company_name || null, factory_address, can_edit: false });
  res.json({ complete: problems.length === 0, problems, value, defaults: lh.DEFAULTS, can_edit: req.user.tier === 'super_admin' || req.user.role === 'admin' });
});
router.put('/quotation-letterhead', requireTier('super_admin'), (req, res) => {
  const out = require('../services/quotation-letterhead').save(req.body, req.user.id);
  if (out.error) return res.status(400).json({ error: out.error, code: out.code || 'INVALID_LETTERHEAD' });
  res.json({ complete: out.problems.length === 0, problems: out.problems, value: out.value });
});

// Customer messages after each step (owner, 3 Nov 2026): on/off per step, the wording, and which channels.
router.get('/customer-messages', requireTier('super_admin'), (req, res) => {
  const tp = require('../services/customer-touchpoints');
  res.json({ ...tp.getConfig(), defaults: tp.DEFAULTS, email_configured: !!process.env.SMTP_HOST,
    whatsapp_mode: process.env.WA_ACCESS_TOKEN && process.env.WA_PHONE_NUMBER_ID ? 'automatic' : 'one_tap' });
});
router.put('/customer-messages', requireTier('super_admin'), (req, res) => {
  const out = require('../services/customer-touchpoints').saveConfig(req.body || {}, req.user.id);
  if (out.error) return res.status(400).json({ error: out.error });
  res.json(out.config);
});

// Visit reminder e-mails (owner, 5 Nov 2026): day before / on the day, to the customer, engineer and Super Admin.
router.get('/visit-reminders', requireTier('super_admin'), (req, res) => {
  const vr = require('../services/visit-reminders');
  res.json({ ...vr.getConfig(), email_configured: !!process.env.SMTP_HOST });
});
router.put('/visit-reminders', requireTier('super_admin'), (req, res) => {
  res.json(require('../services/visit-reminders').saveConfig(req.body || {}, req.user.id));
});

// Lead scoring rules (7 Nov 2026, services/lead-scoring.js): the owner's rules; off and empty until set.
router.get('/lead-scoring', requireTier('super_admin'), (req, res) => {
  const ls = require('../services/lead-scoring');
  res.json({ ...ls.getConfig(), fields: ls.FIELDS.map((k) => ({ key: k, label: ls.LABELS[k] })) });
});
router.put('/lead-scoring', requireTier('super_admin'), (req, res) => {
  try { res.json(require('../services/lead-scoring').saveConfig(req.body || {}, req.user.id)); }
  catch (e) { if (e.status) return res.status(e.status).json({ error: e.message }); throw e; }
});

// Who approves discount requests above the requester's own limit (owner setting, 26 Oct 2026):
// "hierarchy" = the lowest authority whose limit covers it (spec 3.3, default); "super_admin" = always the Super Admin.
router.get('/discount-approval-route', (req, res) => {
  res.json({ route: require('../services/rbac-discount-engine').discountApprovalRoute() });
});
router.put('/discount-approval-route', requireTier('super_admin'), (req, res) => {
  const route = req.body && req.body.route;
  if (!['hierarchy', 'super_admin'].includes(route)) return res.status(400).json({ error: 'route must be "hierarchy" or "super_admin"' });
  setSetting(require('../services/rbac-discount-engine').DISCOUNT_ROUTE_KEY, route, req.user.id);
  res.json({ route });
});

// Salesman discount rule (1 Dec 2026): how much a Sales Engineer may give himself; above it the State Head decides.
router.get('/salesman-discount-rule', (req, res) => { res.json(require('../services/salesman-discount-rule').get()); });
router.put('/salesman-discount-rule', requireTier('super_admin'), (req, res) => {
  const sdr = require('../services/salesman-discount-rule');
  let v; try { v = sdr.validate(req.body || {}); } catch (e) { return res.status(e.status || 400).json({ error: e.message }); }
  setSetting(sdr.KEY, v, req.user.id);
  res.json(v);
});

router.get('/my-discount-authority', (req, res) => {
  const { getEffectiveDiscountPolicy, resolveRequiredApproverTier, canViewConfidentialMargins } = require('../services/rbac-discount-engine');
  const { product_category, branch_or_state, transaction_type, requested_discount_pct } = req.query || {};
  const policy = getEffectiveDiscountPolicy(req.user, {
    product_category: product_category || null,
    branch_or_state: branch_or_state || req.user.state || req.user.branch || null,
    transaction_type: transaction_type || 'machine_quotation',
  });
  let routing = null;
  if (requested_discount_pct !== undefined) {
    const reqPct = parseFloat(requested_discount_pct) || 0;
    const withinOwnLimit = reqPct <= policy.max_discount_pct;
    routing = withinOwnLimit
      ? { requires_approval: false, required_approver_tier: null, within_own_limit: true }
      : {
          requires_approval: true,
          within_own_limit: false,
          ...resolveRequiredApproverTier(reqPct, {
            product_category: product_category || null,
            branch_or_state: branch_or_state || req.user.state || req.user.branch || null,
            transaction_type: transaction_type || 'machine_quotation',
            creatorTier: req.user.tier,
          }),
        };
  }
  res.json({
    user_id: req.user.id,
    tier: req.user.tier,
    max_discount_pct: policy.max_discount_pct,
    policy,
    routing,
    can_view_confidential_margins: canViewConfidentialMargins(req.user),
  });
});

// Pending discount-approval SLA (RBAC doc 3.5). Both values are policy, so they start unset and
// the sweep (services/approval-sla.js) does nothing until the Super Admin sets them. null disables.
router.get('/approval-sla', (req, res) => {
  const { getApprovalSlaConfig } = require('../services/approval-sla');
  res.json(getApprovalSlaConfig());
});

router.put('/approval-sla', requireTier('super_admin'), (req, res) => {
  const { getApprovalSlaConfig, validateApprovalSlaConfig } = require('../services/approval-sla');
  const current = getApprovalSlaConfig();
  const body = req.body || {};
  const next = {
    reminder_hours: body.reminder_hours !== undefined ? body.reminder_hours : current.reminder_hours,
    escalation_hours: body.escalation_hours !== undefined ? body.escalation_hours : current.escalation_hours,
  };
  const error = validateApprovalSlaConfig(next);
  if (error) return res.status(400).json({ error });
  // setSetting audits each genuine change (who, before, after).
  setSetting('approval_reminder_hours', next.reminder_hours == null ? null : Number(next.reminder_hours), req.user.id);
  setSetting('approval_escalation_hours', next.escalation_hours == null ? null : Number(next.escalation_hours), req.user.id);
  res.json(getApprovalSlaConfig());
});

// First-contact reminders extend the existing assignment timestamp and source/product SLA.
router.get('/lead-first-contact-sla', (req,res)=>{
  res.json(require('../services/lead-first-contact-sla').getConfig());
});
// 11 Dec 2026 (owner-approved workflow corrections): duplicate review + request-type routing policy, and exception
// escalation rules. Read by the Enquiry Desk and the Control Centre; changed by the Super Admin only (reason + audit via
// services/change-context.js when sent from the Control Centre).
router.get('/inside-sales-intake-policy', (req, res) => res.json(require('../services/intake-workflow').getPolicy()));
router.put('/inside-sales-intake-policy', requireTier('super_admin'), (req, res) => {
  const r = require('../services/intake-workflow').savePolicy(req.body || {}, req.user.id);
  if (r.status !== 200) return res.status(r.status).json({ error: r.error });
  res.json(r.policy);
});
router.get('/inside-sales-escalation', (req, res) => res.json(require('../services/exception-escalation').getConfig()));
router.put('/inside-sales-escalation', requireTier('super_admin'), (req, res) => {
  const r = require('../services/exception-escalation').saveConfig(req.body || {}, req.user.id);
  if (r.status !== 200) return res.status(r.status).json({ error: r.error });
  res.json(r.config);
});
router.put('/lead-first-contact-sla', requireTier('super_admin'), (req,res)=>{
  const result=require('../services/lead-first-contact-sla').saveConfig(req.body||{},req.user.id);
  if(result.status!==200)return res.status(result.status).json({error:result.error});
  res.json(result.config);
});

// SP-22c: the signed-in user's OWN effective module rights (same checkModulePermission the route
// guards use), so the front end can skip list endpoints the role cannot view instead of calling
// them and getting a 403. Read-only; grants nothing; exposes only the caller's own rights.
// 5 Dec 2026 (owner decision 1): a CSV built in the browser from a list on screen is still a download - the screen asks
// here first; refused without the Export right, recorded in the audit log when allowed.
router.post('/export-log', (req, res) => {
  const { CRM_MODULES } = require('../services/rbac-discount-engine');
  const { canExport, exportDenied, auditExport } = require('../middleware/auth');
  const mod = String((req.body && req.body.module) || '');
  if (!CRM_MODULES.some((m) => m.key === mod)) return res.status(400).json({ error: 'Unknown module' });
  if (!canExport(req.user, mod)) return res.status(403).json(exportDenied(req.user, mod));
  auditExport(req.user, mod, String((req.body && req.body.report) || 'screen export').slice(0, 120), { source: 'screen' });
  res.json({ ok: true });
});

router.get('/my-permissions', (req, res) => {
  const { CRM_MODULES, checkModulePermission } = require('../services/rbac-discount-engine');
  const modules = {};
  for (const m of CRM_MODULES) {
    modules[m.key] = ['V', 'C', 'E', 'A', 'X', 'R', 'D'].filter((a) => checkModulePermission(req.user, m.key, a));
    // 5 Dec 2026 (owner decision 1): Export as the download routes decide it (the employee's own allow / deny included).
    const x = require('../middleware/auth').canExport(req.user, m.key);
    if (x && !modules[m.key].includes('X') && modules[m.key].includes('V')) modules[m.key].push('X');
    if (!x) modules[m.key] = modules[m.key].filter((c) => c !== 'X');
  }
  // Tier-guarded screens: the same tier list the route guard uses (requireTier checks tier only).
  const panels = {
    state_panel: require('./state-panel').STATE_PANEL_TIERS.includes(req.user.tier),
    // GET /api/attendance/available-agents (team pickers) is requireTier(...WORKFORCE_HUB_TIERS).
    workforce_hub: require('./leads').WORKFORCE_HUB_TIERS.includes(req.user.tier),
    // Super Admin audit (doc 4): screens whose routes check a tier list as well as the matrix, computed with the
    // same two checks the routes use, so a screen only loads data its user may see (no 403s on landing pages).
    production_queue: require('./orders').APPROVAL_TIERS.includes(req.user.tier) && checkModulePermission(req.user, 'production_qc', 'V'),
    accounts: require('./accounts').ACCOUNTS_TIERS.includes(req.user.tier) && checkModulePermission(req.user, 'accounts_payments', 'V'),
    executive_reports: require('./reports').REPORT_MANAGEMENT_TIERS.includes(req.user.tier) && checkModulePermission(req.user, 'dashboards_reports', 'V'),
    // Only the calling roles (services/calling-policy.js) place customer calls; the screens hide the dialler otherwise.
    calling: require('../services/calling-policy').canPlaceCalls(req.user),
  };
  // Super Admin 2.1: true when this is the designated master Super Admin account (the UI warns that routine
  // work belongs on the owner's separate everyday account).
  const masterId = getSetting(MASTER_ACCOUNT_KEY, null);
  res.json({ tier: req.user.tier, modules, panels, master_account: masterId != null && Number(masterId) === Number(req.user.id) });
});

// Super Admin 2.1: "The administrator should use a separate everyday account instead of using the master
// administrator account for routine work." The Super Admin designates which account is the master; actions
// taken with it are tagged in the audit trail (routes/audit-log.js) and the UI shows a reminder. It warns, it
// never blocks, so the owner cannot be locked out of the CRM.
const MASTER_ACCOUNT_KEY = 'master_super_admin_user_id';
router.get('/master-account', requireTier('super_admin'), (req, res) => {
  const id = getSetting(MASTER_ACCOUNT_KEY, null);
  const user = id != null ? db.prepare('SELECT id, name, email, tier, is_active FROM users WHERE id = ?').get(Number(id)) : null;
  const candidates = db.prepare("SELECT id, name, email FROM users WHERE tier = 'super_admin' AND is_active = 1 ORDER BY name COLLATE NOCASE").all();
  res.json({ user_id: user ? user.id : null, user: user || null, candidates });
});
router.put('/master-account', requireTier('super_admin'), (req, res) => {
  const raw = (req.body || {}).user_id;
  if (raw === null || raw === '' || raw === undefined) {
    setSetting(MASTER_ACCOUNT_KEY, null, req.user.id);
    return res.json({ user_id: null });
  }
  const id = Number(raw);
  const u = Number.isInteger(id) ? db.prepare('SELECT id, tier, is_active FROM users WHERE id = ?').get(id) : null;
  if (!u) return res.status(400).json({ error: 'Choose an existing user account' });
  if (u.tier !== 'super_admin' || !u.is_active) return res.status(400).json({ error: 'The master account must be an active Super Admin account' });
  setSetting(MASTER_ACCOUNT_KEY, id, req.user.id);
  res.json({ user_id: id });
});

// FT-2: approved payment-terms templates. Everyone signed in may read them (the quote form lists
// them); only Super Admin edits. NONE are seeded - percentages come from management. setSetting
// audits each change (before/after).
router.get('/payment-terms-templates', (req, res) => {
  res.json({ templates: require('../services/payment-terms-templates').getTemplates() });
});
router.put('/payment-terms-templates', requireTier('super_admin'), (req, res) => {
  const ptt = require('../services/payment-terms-templates');
  const r = ptt.validateTemplates((req.body || {}).templates);
  if (r.error) return res.status(400).json({ error: r.error });
  setSetting(ptt.KEY, r.templates, req.user.id);
  res.json({ templates: ptt.getTemplates() });
});

// D1: working hours inside sales has to complete a "details missing" enquiry (default 2) and the
// IST working calendar they are counted in (default Mon-Sat 09:30-18:30; PM proposal, to be confirmed).
router.get('/lead-details', (req, res) => {
  res.json(require('../services/lead-details-intake').getConfig());
});

router.put('/lead-details', requireTier('super_admin'), (req, res) => {
  const intake = require('../services/lead-details-intake');
  const body = req.body || {};
  const error = intake.validateConfig(body);
  if (error) return res.status(400).json({ error });
  if (body.completion_hours !== undefined) setSetting('lead_details_completion_hours', Number(body.completion_hours), req.user.id);
  if (body.working_hours !== undefined) {
    setSetting('lead_details_working_hours', { start: body.working_hours.start, end: body.working_hours.end, days: body.working_hours.days.map(Number) }, req.user.id);
  }
  res.json(intake.getConfig());
});

router.get('/discount-policies', (req, res) => {
  const { getEffectiveDiscountPolicy } = require('../services/rbac-discount-engine');
  const rows = db.prepare(`
    SELECT p.*, u.name AS user_name, u.email AS user_email
    FROM discount_approval_policies p
    LEFT JOIN users u ON u.id = p.user_id
    ORDER BY p.max_discount_pct ASC, p.id ASC
  `).all();
  res.json({
    policies: rows,
    my_effective_policy: getEffectiveDiscountPolicy(req.user),
  });
});

router.post('/discount-policies', requireTier('super_admin'), (req, res) => {
  const {
    policy_name,
    role_tier,
    user_id,
    branch_or_state,
    product_category,
    transaction_type,
    max_discount_pct,
    next_approver_tier,
    next_approver_max_pct,
    further_escalation_tier,
    final_approver_tier,
    mandatory_intermediate,
    min_margin_pct,
    high_value_threshold,
    status,
    effective_from,
  } = req.body || {};

  if (!role_tier && !user_id) {
    return res.status(400).json({ error: 'Either role_tier or user_id is required for a discount policy rule' });
  }
  // Super Admin audit G2: refuse unknown roles, non-numeric %, a lower next-level limit, missing employees,
  // bad dates and duplicate active rules (services/discount-policy-validation.js).
  const checked = require('../services/discount-policy-validation').validateDiscountPolicy(req.body || {}, null);
  if (!checked.ok) return res.status(checked.status).json({ error: checked.error });
  const maxPct = Math.max(0, Math.min(100, parseFloat(max_discount_pct) || 0));
  const now = Date.now();
  const info = db.prepare(`
    INSERT INTO discount_approval_policies (
      policy_name, role_tier, user_id, branch_or_state, product_category, transaction_type,
      max_discount_pct, next_approver_tier, next_approver_max_pct, further_escalation_tier,
      final_approver_tier, mandatory_intermediate, min_margin_pct, high_value_threshold, status, effective_from,
      updated_by, updated_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    policy_name ? String(policy_name).trim() : `${role_tier || 'User'} Discount Policy`,
    role_tier || 'sales_engineer',
    user_id ? Number(user_id) : null,
    branch_or_state ? String(branch_or_state).trim() : null,
    product_category ? String(product_category).trim() : null,
    transaction_type || 'all',
    maxPct,
    next_approver_tier || 'branch_head',
    next_approver_max_pct !== undefined ? parseFloat(next_approver_max_pct) : 5,
    further_escalation_tier || 'state_head',
    final_approver_tier || 'super_admin',
    mandatory_intermediate === true || mandatory_intermediate === 1 ? 1 : 0,
    min_margin_pct !== undefined ? parseFloat(min_margin_pct) : 15,
    high_value_threshold !== undefined ? parseFloat(high_value_threshold) : 2500000,
    status === 'inactive' ? 'inactive' : 'active',
    effective_from || new Date().toISOString().slice(0, 10),
    req.user.id,
    now,
    now
  );

  const created = db.prepare('SELECT * FROM discount_approval_policies WHERE id = ?').get(info.lastInsertRowid);
  audit(req.user.id, 'discount_policy_created', 'discount_approval_policies', created.id, {
    policy_name: created.policy_name,
    role_tier: created.role_tier,
    user_id: created.user_id,
    max_discount_pct: created.max_discount_pct,
    mandatory_intermediate: Number(created.mandatory_intermediate) === 1,
  });
  res.status(201).json(created);
});

router.put('/discount-policies/:id', requireTier('super_admin'), (req, res) => {
  const existing = db.prepare('SELECT * FROM discount_approval_policies WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Discount policy rule not found' });

  const body = req.body || {};
  const checked = require('../services/discount-policy-validation').validateDiscountPolicy(body, existing); // Super Admin audit G2
  if (!checked.ok) return res.status(checked.status).json({ error: checked.error });
  const next = {
    id: existing.id,
    policy_name: body.policy_name !== undefined ? String(body.policy_name).trim() : existing.policy_name,
    role_tier: body.role_tier !== undefined ? String(body.role_tier).trim() : existing.role_tier,
    user_id: body.user_id !== undefined ? (body.user_id ? Number(body.user_id) : null) : existing.user_id,
    branch_or_state: body.branch_or_state !== undefined ? (body.branch_or_state ? String(body.branch_or_state).trim() : null) : existing.branch_or_state,
    product_category: body.product_category !== undefined ? (body.product_category ? String(body.product_category).trim() : null) : existing.product_category,
    transaction_type: body.transaction_type !== undefined ? String(body.transaction_type).trim() : existing.transaction_type,
    max_discount_pct: body.max_discount_pct !== undefined ? Math.max(0, Math.min(100, parseFloat(body.max_discount_pct) || 0)) : existing.max_discount_pct,
    next_approver_tier: body.next_approver_tier !== undefined ? (body.next_approver_tier || null) : existing.next_approver_tier,
    next_approver_max_pct: body.next_approver_max_pct !== undefined ? (body.next_approver_max_pct != null ? parseFloat(body.next_approver_max_pct) : null) : existing.next_approver_max_pct,
    further_escalation_tier: body.further_escalation_tier !== undefined ? (body.further_escalation_tier || null) : existing.further_escalation_tier,
    final_approver_tier: body.final_approver_tier !== undefined ? (body.final_approver_tier || 'super_admin') : existing.final_approver_tier,
    mandatory_intermediate: body.mandatory_intermediate !== undefined ? (body.mandatory_intermediate === true || body.mandatory_intermediate === 1 ? 1 : 0) : Number(existing.mandatory_intermediate) || 0,
    min_margin_pct: body.min_margin_pct !== undefined ? Math.max(0, parseFloat(body.min_margin_pct) || 0) : existing.min_margin_pct,
    high_value_threshold: body.high_value_threshold !== undefined ? Math.max(0, parseFloat(body.high_value_threshold) || 0) : existing.high_value_threshold,
    status: body.status !== undefined ? (body.status === 'inactive' ? 'inactive' : 'active') : existing.status,
    effective_from: body.effective_from !== undefined ? body.effective_from : existing.effective_from,
    updated_by: req.user.id,
    updated_at: Date.now(),
  };

  db.prepare(`
    UPDATE discount_approval_policies SET
      policy_name = @policy_name,
      role_tier = @role_tier,
      user_id = @user_id,
      branch_or_state = @branch_or_state,
      product_category = @product_category,
      transaction_type = @transaction_type,
      max_discount_pct = @max_discount_pct,
      next_approver_tier = @next_approver_tier,
      next_approver_max_pct = @next_approver_max_pct,
      further_escalation_tier = @further_escalation_tier,
      final_approver_tier = @final_approver_tier,
      mandatory_intermediate = @mandatory_intermediate,
      min_margin_pct = @min_margin_pct,
      high_value_threshold = @high_value_threshold,
      status = @status,
      effective_from = @effective_from,
      updated_by = @updated_by,
      updated_at = @updated_at
    WHERE id = @id
  `).run(next);

  audit(req.user.id, 'discount_policy_updated', 'discount_approval_policies', existing.id, {
    previous_max_discount_pct: existing.max_discount_pct,
    new_max_discount_pct: next.max_discount_pct,
    role_tier: next.role_tier,
    user_id: next.user_id,
    status: next.status,
    previous_mandatory_intermediate: Number(existing.mandatory_intermediate) || 0,
    new_mandatory_intermediate: next.mandatory_intermediate,
  });

  res.json(db.prepare('SELECT * FROM discount_approval_policies WHERE id = ?').get(existing.id));
});

router.delete('/discount-policies/:id', requireTier('super_admin'), (req, res) => {
  const existing = db.prepare('SELECT * FROM discount_approval_policies WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Discount policy rule not found' });
  db.prepare("UPDATE discount_approval_policies SET status = 'inactive', updated_by = ?, updated_at = ? WHERE id = ?")
    .run(req.user.id, Date.now(), existing.id);
  audit(req.user.id, 'discount_policy_deactivated', 'discount_approval_policies', existing.id, {
    policy_name: existing.policy_name,
    role_tier: existing.role_tier,
  });
  res.json({ ok: true, id: existing.id });
});

// D-E: "require verified advance before production" (default ON; applies to orders created while on).
router.get('/production-advance-gate', (req, res) => {
  const gate = require('../services/production-advance-gate');
  res.json({ enabled: gate.isEnabled(), applies_to: 'orders created while the setting is on; existing orders are never changed' });
});
router.put('/production-advance-gate', requireTier('super_admin'), (req, res) => {
  if (typeof (req.body && req.body.enabled) !== 'boolean') return res.status(400).json({ error: 'enabled must be true or false' });
  const gate = require('../services/production-advance-gate');
  setSetting(gate.SETTING_KEY, req.body.enabled, req.user.id);
  res.json({ enabled: gate.isEnabled() });
});
// 5 Dec 2026 (owner): "financial clearance by Accounts before production" (default ON; orders created while on).
router.get('/financial-clearance-gate', (req, res) => {
  res.json({ enabled: require('../services/order-release').isEnabled(), applies_to: 'orders created while the setting is on; existing orders are never changed' });
});
router.put('/financial-clearance-gate', requireTier('super_admin'), (req, res) => {
  if (typeof (req.body && req.body.enabled) !== 'boolean') return res.status(400).json({ error: 'enabled must be true or false' });
  const rel = require('../services/order-release');
  setSetting(rel.SETTING_KEY, req.body.enabled, req.user.id);
  res.json({ enabled: rel.isEnabled() });
});

module.exports = router;
module.exports.canonicalState = canonicalState;
module.exports.branchForState = branchForState;
module.exports.getBranchCoordinates = getBranchCoordinates;
module.exports.getDefaultLeadResponseSlaHours = getDefaultLeadResponseSlaHours;
module.exports.getSlaHours = getSlaHours;
module.exports.getServiceComplaintSlaHours = getServiceComplaintSlaHours;
module.exports.getPointValue = getPointValue;
module.exports.getIncentiveRules = getIncentiveRules;
module.exports.incentiveAmountsHidden = incentiveAmountsHidden;
module.exports.DEFAULT_INCENTIVE_RULES = DEFAULT_INCENTIVE_RULES;
module.exports.getAttachmentPolicy = getAttachmentPolicy;
module.exports.DEFAULT_ATTACHMENT_POLICY = DEFAULT_ATTACHMENT_POLICY;
module.exports.getExportOwner = getExportOwner;
module.exports.getExportOwnerId = getExportOwnerId;
module.exports.getGeofenceRadiusKm = getGeofenceRadiusKm;
module.exports.getAssignmentRules = getAssignmentRules;
module.exports.getServiceAssignmentRules = getServiceAssignmentRules;
module.exports.getBreakConfig = getBreakConfig;
module.exports.getIntegrationConfig = getIntegrationConfig;
module.exports.getSetting = getSetting;
module.exports.setSetting = setSetting;
module.exports.getLostReasons = getLostReasons;
module.exports.getCallOutcomes = getCallOutcomes;
module.exports.getEnquirySources = getEnquirySources;
module.exports.manualSourceProblem = manualSourceProblem;
module.exports.automaticOnlySourcesFor = automaticOnlySourcesFor; // 10 Dec 2026: Super Admin Control Centre (Inside Sales > Sources)
module.exports.getQuotationFollowupRules = getQuotationFollowupRules;
module.exports.DEFAULT_QUOTATION_FOLLOWUP = DEFAULT_QUOTATION_FOLLOWUP;
module.exports.DEFAULT_LOST_REASONS = DEFAULT_LOST_REASONS;
