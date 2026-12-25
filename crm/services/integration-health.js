'use strict';
// Integration status (23 Dec 2026, Inside Sales Batch D, DEF-IS-14 / DEF-IS-26). One place decides the status of every
// enquiry source and message channel, for the Super Admin (Control Centre), the IT Administrator and the daily IT
// health report. Before this, three screens each had their own list: Google Ads, Meta, Chatbot, Bharat Mart and
// Telephony were missing, and Google Ads was shown as "configured" because old enquiries said "Google Ads".
//
// Six statuses, in this order of precedence:
//   not_implemented        the CRM has no adapter for it (Bharat Mart; Chatbot for sales enquiries)
//   disabled               switched off (Super Admin switch below, or the mailbox's own "polling on" switch)
//   not_configured         the adapter exists but a required key / secret / server is missing
//   failed                 configured, and the newest evidence is a failure (failed delivery, failure streak, failed
//                          job, or a failed capture newer than the last success)
//   verified               configured, and a real delivery through the adapter succeeded within VERIFY_DAYS with the
//                          CURRENT settings (a changed key needs a new delivery)
//   configured_unverified  configured, but nothing has been delivered through it yet with these settings
//
// Evidence is recorded only by the adapters themselves (integration_events): a provider delivery that passed the
// adapter's own key / signature check, a successful provider poll, or a live send that the provider accepted.
// Enquiries typed in or imported with a source name are history, never proof. No key, token or password is returned:
// only whether it is set, and the NAMES of what is missing.
const crypto = require('crypto');

// The database is opened lazily: services/notify.js calls record() and may run inside a script that never opened the
// database; then nothing is recorded (same rule as services/system-failure-alerts.js).
let dbHandle = null;
const dbLoaded = () => { try { return Boolean(require.cache[require.resolve('../db')]); } catch (_) { return false; } };
const db = new Proxy({}, { get(_, prop) { if (!dbHandle) dbHandle = require('../db'); const v = dbHandle[prop]; return typeof v === 'function' ? v.bind(dbHandle) : v; } });

const DAY = 86400000;
const VERIFY_DAYS = 30;
const STATUS_LABELS = {
  not_implemented: 'Not implemented', not_configured: 'Not configured', configured_unverified: 'Configured but not verified',
  verified: 'Verified working', disabled: 'Disabled', failed: 'Failed / degraded',
};
// Sources the Super Admin can switch off. The adapter then refuses deliveries (HTTP 503, so the provider keeps them
// and tries again later) or the poller skips its run. Messaging, telephony and the mailbox have their own settings.
const SWITCHABLE = ['google_ads', 'meta_ads', 'website', 'bharat_mart', 'indiamart', 'justdial', 'alibaba', 'linkedin'];

let ready = false;
function ensureSchema() {
  if (ready) return;
  db.exec(`CREATE TABLE IF NOT EXISTS integration_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT, integration_key TEXT NOT NULL, ok INTEGER NOT NULL, detail TEXT, config_fp TEXT, at INTEGER NOT NULL)`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_integration_events_key ON integration_events(integration_key, at)');
  ready = true;
}

const safe = (fn, fallback) => { try { return fn(); } catch (_) { return fallback; } };
const has = (v) => v != null && String(v).trim() !== '';
const stored = () => safe(() => require('../routes/settings').getIntegrationConfig() || {}, {});
const leadSecret = () => { const s = String(process.env.LEAD_WEBHOOK_SECRET || '').trim(); return s.length >= 16 && s !== 'default-webhook-secret-change-in-production' ? s : null; };

/** Removes anything that looks like a credential from a provider error before it is stored or shown. */
function clean(text) {
  return String(text || '').replace(/((?:api[_-]?key|key|token|secret|password|pass|authorization|bearer|signature|glusms_key)\s*[=:]\s*)[^\s&,;]+/gi, '$1[hidden]')
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [hidden]').slice(0, 300);
}

// HMAC of the current settings: a delivery proves the settings it was made with. Never the settings themselves.
function fingerprint(parts) {
  const key = safe(() => require('../middleware/auth').SECRET, null) || 'technopac-integration-fp';
  return crypto.createHmac('sha256', String(key)).update(parts.map((p) => String(p == null ? '' : p)).join('\u0001')).digest('hex').slice(0, 16);
}

/** Definitions: what each integration needs, read fresh every time (no restart needed after a change). */
function definitions() {
  const cfg = stored();
  const ads = safe(() => require('./ad-lead-connectors').config(), {});
  const imap = safe(() => require('./email-poller').getImapConfig(true), {}) || {};
  const tel = safe(() => require('../config/telephony'), {});
  const telConfigured = safe(() => tel.isConfigured(), false);
  const wa = [process.env.WA_ACCESS_TOKEN, process.env.WA_PHONE_NUMBER_ID];
  // getIntegrationConfig already falls back to the environment variables (routes/settings.js).
  const im = cfg.indiamart_api_key; const jd = cfg.justdial_webhook_secret; const li = cfg.linkedin_lead_gen_token;
  const ali = cfg.alibaba_credentials && typeof cfg.alibaba_credentials === 'object' ? JSON.stringify(cfg.alibaba_credentials) : cfg.alibaba_credentials;
  return [
    { key: 'google_ads', label: 'Google Ads lead forms', kind: 'enquiry_source', implemented: true, source_like: /google/i, failure_like: /google/i, job: null,
      needs: [['Google Ads lead key (or the lead webhook secret)', has(ads.googleKey)]], fp: [ads.googleKey],
      how_to_verify: 'Send a test lead from the Google Ads lead form settings ("Send test data").' },
    { key: 'meta_ads', label: 'Meta (Facebook / Instagram) lead ads', kind: 'enquiry_source', implemented: true, source_like: /meta|facebook|instagram/i, failure_like: /meta|facebook|instagram/i, job: null,
      needs: [['Meta app secret', has(ads.metaAppSecret)], ['Meta page access token', has(ads.metaPageToken)], ['Meta verify token (or the lead webhook secret)', has(ads.metaVerifyToken)]],
      fp: [ads.metaAppSecret, ads.metaPageToken, ads.metaVerifyToken], how_to_verify: 'Send a lead from the Meta Lead Ads Testing Tool.' },
    { key: 'website', label: 'Website / lead webhook', kind: 'enquiry_source', implemented: true, source_like: /website|web form|webhook/i, failure_like: /website|webhook|form/i, job: null,
      needs: [['Lead webhook secret (LEAD_WEBHOOK_SECRET, 16+ characters)', !!leadSecret()]], fp: [leadSecret()],
      how_to_verify: 'Submit the enquiry form on the website once.' },
    { key: 'chatbot', label: 'Chatbot (sales enquiries)', kind: 'enquiry_source', implemented: false, source_like: /chatbot|docintel/i, failure_like: null, job: null, needs: [], fp: [],
      not_implemented_reason: 'The chatbot connection creates service tickets only (Service Desk, panel 2.10). It has no sales-enquiry adapter. A chatbot that posts sales enquiries to the website webhook is counted under Website / lead webhook.' },
    { key: 'bharat_mart', label: 'Bharat Mart', kind: 'enquiry_source', implemented: true, source_like: /bharath?\s*mart/i, failure_like: /bharath?\s*mart/i, job: 'bharatmart_poller',
      needs: [['Lead webhook secret (LEAD_WEBHOOK_SECRET, 16+ characters)', !!leadSecret()],
        // 24 Dec 2026 (merge review): the webhook refuses Bharat Mart without the seller allowlist, so the card says so.
        ['Bharat Mart seller allowlist (BHARAT_MART_ALLOWED_SELLER_IDS or BHARAT_MART_ALLOWED_SELLER_EMAILS)',
          has(process.env.BHARAT_MART_ALLOWED_SELLER_IDS) || has(process.env.BHARAT_MART_ALLOWED_SELLER_EMAILS)]],
      fp: [leadSecret(), process.env.BHARAT_MART_ALLOWED_SELLER_IDS || '', process.env.BHARAT_MART_ALLOWED_SELLER_EMAILS || '', process.env.BHARAT_MART_POLL_URL || ''],
      how_to_verify: 'Send a test enquiry from BharathMart or run the Bharat Mart enquiry pull job.' },
    { key: 'indiamart', label: 'IndiaMART', kind: 'enquiry_source', implemented: true, source_like: /indiamart/i, failure_like: /indiamart/i, job: 'indiamart_poller',
      needs: [['IndiaMART CRM API key', has(im)]], fp: [im], how_to_verify: 'Use Run now on the "IndiaMART enquiry pull" job (IT Admin > Automation); a successful pull verifies the key.' },
    { key: 'justdial', label: 'JustDial', kind: 'enquiry_source', implemented: true, source_like: /justdial/i, failure_like: /justdial/i, job: null,
      needs: [['JustDial webhook secret', has(jd)]], fp: [jd], how_to_verify: 'Ask JustDial to push one test enquiry.' },
    { key: 'whatsapp', label: 'WhatsApp Business', kind: 'messaging', implemented: true, source_like: /whatsapp/i, failure_like: /whatsapp/i, job: null, streak: 'whatsapp',
      needs: [['WhatsApp access token', has(wa[0])], ['WhatsApp phone number id', has(wa[1])]], fp: wa, how_to_verify: 'Send one WhatsApp message from the CRM, or receive one from a customer.' },
    { key: 'email_inbox', label: 'E-mail enquiry inbox (IMAP)', kind: 'enquiry_source', implemented: true, source_like: /^e-?mail$/i, failure_like: /^e-?mail$/i, job: 'email_imap', streak: 'email_imap',
      needs: [['Mailbox server', has(imap.host)], ['Mailbox user', has(imap.user)]], fp: [imap.host, imap.user, imap.port],
      disabled: has(imap.host) && !imap.enabled ? 'Mailbox polling is switched off in the mailbox settings.' : null,
      how_to_verify: 'Use Run now on the "Email enquiries (IMAP mailbox) pull" job.' },
    { key: 'email_smtp', label: 'Outgoing e-mail (SMTP)', kind: 'messaging', implemented: true, source_like: null, failure_like: null, job: null, streak: 'email_send',
      needs: [['Mail server (SMTP_HOST)', has(process.env.SMTP_HOST)]], fp: [process.env.SMTP_HOST, process.env.SMTP_USER, process.env.SMTP_PORT],
      how_to_verify: 'Use "Send test e-mail" in IT Admin, or wait for the next notice e-mail.' },
    { key: 'telephony', label: 'Telephony (calls and missed calls)', kind: 'telephony', implemented: true, source_like: /phone|call/i, failure_like: null, job: null,
      needs: [['Telephony provider account (TELEPHONY_PROVIDER and its keys)', !!telConfigured]], fp: [tel.provider, tel.mode, telConfigured],
      note: telConfigured ? null : `Mode: ${tel.mode === 'simulation' || tel.provider === 'self_hosted' ? 'simulation (no real calls)' : 'no provider set'}.`,
      how_to_verify: 'Place one call through the provider; its call event verifies the connection.' },
    { key: 'alibaba', label: 'Alibaba', kind: 'enquiry_source', implemented: true, source_like: /alibaba/i, failure_like: /alibaba/i, job: null,
      needs: [['Alibaba credentials', has(ali)]], fp: [ali], how_to_verify: 'Ask Alibaba to push one test enquiry.' },
    { key: 'linkedin', label: 'LinkedIn lead forms', kind: 'enquiry_source', implemented: true, source_like: /linkedin/i, failure_like: /linkedin/i, job: null,
      needs: [['LinkedIn lead-gen token', has(li)]], fp: [li], how_to_verify: 'Send a test lead from LinkedIn Campaign Manager.' },
  ];
}
const KEYS = () => definitions().map((d) => d.key);

/** Super Admin switches: { key: { enabled, reason, by, at } }. */
function switches() {
  const row = safe(() => db.prepare("SELECT value FROM app_settings WHERE key='integration_switches'").get(), null);
  const v = row ? safe(() => JSON.parse(row.value), {}) : {};
  return v && typeof v === 'object' ? v : {};
}
function isDisabled(key) { const s = switches()[key]; return !!(s && s.enabled === false); }
function setSwitch(key, enabled, reason, user) {
  if (!SWITCHABLE.includes(key)) { const e = new Error('This connection has no on/off switch here.'); e.status = 400; throw e; }
  if (typeof enabled !== 'boolean') { const e = new Error('Choose on or off.'); e.status = 400; throw e; }
  const why = String(reason || '').trim();
  if (why.length < 5) { const e = new Error('Give a reason (at least 5 characters).'); e.status = 400; throw e; }
  const all = switches(); const before = all[key] ? all[key].enabled !== false : true;
  if (before === enabled) { const e = new Error(`It is already ${enabled ? 'on' : 'off'}.`); e.status = 409; throw e; }
  all[key] = { enabled, reason: why.slice(0, 300), by: user && user.id, at: Date.now() };
  db.prepare(`INSERT INTO app_settings (key, value, updated_at) VALUES ('integration_switches', ?, ?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`).run(JSON.stringify(all), Date.now());
  safe(() => require('../routes/audit-log').audit(user && user.id, 'integration_switch_changed', 'integration', key,
    { previous_value: before ? 'on' : 'off', new_value: enabled ? 'on' : 'off', reason: why.slice(0, 300) }), null);
  return item(key);
}

/** Called by an adapter after a real provider delivery / poll / send. Never throws. */
function record(key, ok, detail) {
  try {
    if (!dbLoaded()) return false;
    ensureSchema();
    const def = definitions().find((d) => d.key === key);
    if (!def || !def.implemented) return false;
    const now = Date.now();
    db.prepare('INSERT INTO integration_events (integration_key, ok, detail, config_fp, at) VALUES (?,?,?,?,?)').run(key, ok ? 1 : 0, clean(detail), fingerprint(def.fp), now);
    // keep the newest 200 per integration
    db.prepare('DELETE FROM integration_events WHERE integration_key=? AND id NOT IN (SELECT id FROM integration_events WHERE integration_key=? ORDER BY id DESC LIMIT 200)').run(key, key);
    return true;
  } catch (_) { return false; }
}

function evidence(def) {
  ensureSchema();
  const fp = fingerprint(def.fp);
  const lastOk = db.prepare('SELECT at, detail FROM integration_events WHERE integration_key=? AND ok=1 AND config_fp=? ORDER BY at DESC, id DESC LIMIT 1').get(def.key, fp) || null;
  const lastOkAny = db.prepare('SELECT at FROM integration_events WHERE integration_key=? AND ok=1 ORDER BY at DESC, id DESC LIMIT 1').get(def.key) || null;
  const lastFail = db.prepare('SELECT at, detail FROM integration_events WHERE integration_key=? AND ok=0 ORDER BY at DESC, id DESC LIMIT 1').get(def.key) || null;
  return { lastOk, lastOkAny, lastFail };
}

function captureFailures(def) {
  if (!def.failure_like) return { open: 0, newest_at: null, newest_reason: null };
  const rows = safe(() => db.prepare("SELECT source, status, failure_reason, created_at FROM enquiry_capture_failures WHERE status IN ('pending','failed','retrying') ORDER BY created_at DESC").all(), []);
  const mine = rows.filter((r) => def.failure_like.test(String(r.source || '')));
  return { open: mine.length, newest_at: mine[0] ? mine[0].created_at : null, newest_reason: mine[0] ? clean(mine[0].failure_reason) : null };
}

function history(def) {
  if (!def.source_like) return { enquiries: 0, last_at: null };
  const rows = safe(() => db.prepare('SELECT source, COUNT(*) n, MAX(created_at) t FROM leads GROUP BY source').all(), []);
  const mine = rows.filter((r) => def.source_like.test(String(r.source || '')));
  return { enquiries: mine.reduce((a, r) => a + r.n, 0), last_at: mine.reduce((a, r) => Math.max(a, Number(r.t) || 0), 0) || null };
}

function build(def, now = Date.now()) {
  const sw = switches()[def.key];
  const missing = def.needs.filter(([, ok]) => !ok).map(([name]) => name);
  const configured = def.implemented && missing.length === 0;
  const ev = def.implemented ? evidence(def) : { lastOk: null, lastOkAny: null, lastFail: null };
  const fails = captureFailures(def);
  const hist = history(def);
  const streak = def.streak ? safe(() => { require('./system-failure-alerts').ensureSchema(); return db.prepare('SELECT consecutive_failures, last_error, last_failure_at FROM system_failure_streaks WHERE source=? AND consecutive_failures > 0').get(def.streak); }, null) : null;
  const job = def.job ? safe(() => db.prepare('SELECT consecutive_failures, last_error, last_finished_at FROM automation_jobs WHERE key=?').get(def.job), null) : null;
  const okAt = ev.lastOk ? ev.lastOk.at : 0;
  let status; let detail;
  if (!def.implemented) { status = 'not_implemented'; detail = def.not_implemented_reason; }
  else if (sw && sw.enabled === false) { status = 'disabled'; detail = `Switched off by the Super Admin: ${sw.reason}`; }
  else if (def.disabled) { status = 'disabled'; detail = def.disabled; }
  else if (!configured) { status = 'not_configured'; detail = `Missing: ${missing.join(', ')}.${def.note ? ` ${def.note}` : ''}`; }
  else if (streak) { status = 'failed'; detail = `Failing (${streak.consecutive_failures} in a row): ${clean(streak.last_error)}`; }
  else if (job && Number(job.consecutive_failures) > 0) { status = 'failed'; detail = `Its job is failing (${job.consecutive_failures} in a row): ${clean(job.last_error)}`; }
  else if (ev.lastFail && ev.lastFail.at > okAt) { status = 'failed'; detail = `Last delivery failed: ${ev.lastFail.detail || 'no detail'}`; }
  else if (fails.newest_at && fails.newest_at > okAt) { status = 'failed'; detail = `${fails.open} failed capture(s) waiting; newest: ${fails.newest_reason || 'no reason'}`; }
  else if (ev.lastOk && now - ev.lastOk.at <= VERIFY_DAYS * DAY) { status = 'verified'; detail = `Last successful delivery through the connection: ${ev.lastOk.detail || 'received'}.`; }
  else {
    status = 'configured_unverified';
    detail = ev.lastOk ? `Last successful delivery was over ${VERIFY_DAYS} days ago. ${def.how_to_verify || ''}`
      : ev.lastOkAny ? `The settings changed after the last successful delivery. ${def.how_to_verify || ''}` : `Nothing has been received through it yet. ${def.how_to_verify || ''}`;
  }
  return {
    key: def.key, label: def.label, kind: def.kind, implemented: def.implemented, configured, missing,
    status, status_label: STATUS_LABELS[status], detail: String(detail || '').trim(),
    can_switch: SWITCHABLE.includes(def.key), switched_off: !!(sw && sw.enabled === false), switch_reason: sw && sw.enabled === false ? sw.reason : null,
    last_success_at: ev.lastOk ? ev.lastOk.at : null, last_failure_at: Math.max(ev.lastFail ? ev.lastFail.at : 0, fails.newest_at || 0, streak ? Number(streak.last_failure_at) || 0 : 0) || null,
    last_failure_reason: ev.lastFail ? ev.lastFail.detail : fails.newest_reason || (streak ? clean(streak.last_error) : null),
    open_failures: fails.open, history_enquiries: hist.enquiries, history_last_at: hist.last_at,
    history_note: 'Enquiries recorded with this source name. History only: they may have been typed in or imported, so they never prove the connection works.',
    how_to_verify: def.how_to_verify || null,
  };
}

function list(now = Date.now()) { return definitions().map((d) => build(d, now)); }
function item(key, now = Date.now()) { const d = definitions().find((x) => x.key === key); return d ? build(d, now) : null; }
function summary(items = list()) {
  const by = {}; Object.keys(STATUS_LABELS).forEach((k) => { by[k] = 0; });
  items.forEach((i) => { by[i.status] += 1; });
  return { total: items.length, by_status: by, attention: by.failed };
}

module.exports = { ensureSchema, list, item, summary, record, isDisabled, setSwitch, switches, clean, STATUS_LABELS, SWITCHABLE, VERIFY_DAYS, KEYS };
