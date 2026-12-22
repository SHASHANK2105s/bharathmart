'use strict';
/**
 * Sign-in security (owner, 3 Nov 2026: "the CRM holds secure data, tighten it end to end").
 *
 *   Server sessions   every sign-in is a row in user_sessions; the cookie's token carries its id (sid). Signing out
 *                     ends that row, so a copied cookie stops working at once. Sessions end after `idle_minutes`
 *                     without use and `absolute_hours` after sign-in; the Super Admin can end any user's sessions.
 *   E-mail code       a 6-digit one-time code sent to the user's own e-mail after the password: for everyone, for
 *                     privileged roles, or only for users marked "MFA required" (policy). Valid 5 minutes, 5 tries,
 *                     single use, stored only as an HMAC. "Trust this browser" skips it for `trusted_device_days`.
 *   Forgot password   the same code, sent to the registered e-mail, lets the user set a new password; every session
 *                     and trusted browser of that user then ends.
 *   Brute force       per-account lockout (routes/auth.js) plus a per-IP limit on failed sign-ins, codes and resets.
 *   Alerts            e-mail to the user on a password change / reset, an account lock and a sign-in from a new browser.
 *
 * Policy (app_settings 'security_policy', Super Admin, Setup > Security). Codes are never logged or returned; a test
 * build (NODE_ENV=test with OTP_TEST_CAPTURE_FILE) writes them to that file so automated tests can sign in.
 */
const crypto = require('crypto');
const fs = require('fs');
const db = require('../db');

const POLICY_KEY = 'security_policy';
// 5 Dec 2026 (owner decision 2): separate limits for privileged accounts (PRIVILEGED_TIERS), a warning before the automatic
// sign-out, and sign-in again after a role change. Only the Super Admin sets them, within fixed minimum / maximum limits
// (LIMITS); no one can switch the timeouts off - a session always ends after the idle and the maximum time.
const DEFAULT_POLICY = { otp_mode: 'off', trusted_device_days: 30, idle_minutes: 60, absolute_hours: 12, alert_emails: true,
  privileged_idle_minutes: 30, privileged_absolute_hours: 8, warn_minutes: 2, relogin_on_role_change: true };
const LIMITS = { idle_minutes: [5, 480], absolute_hours: [1, 72], privileged_idle_minutes: [5, 240], privileged_absolute_hours: [1, 24], warn_minutes: [1, 10] };
const OTP_MODES = ['off', 'privileged', 'all'];
// Roles that see money, margins, all-India data or user administration.
const PRIVILEGED_TIERS = ['super_admin', 'crm_admin', 'sales_head', 'sales_director', 'state_head', 'accounts', 'hr_admin', 'management_viewer'];
const CODE_TTL_MS = 5 * 60 * 1000;
const CODE_MAX_TRIES = 5;
const RESEND_COOLDOWN_MS = 30 * 1000;
const MAX_RESENDS = 3;
const MAX_CODES_PER_USER_15MIN = 6;
const IP_WINDOW_MS = 15 * 60 * 1000;
const IP_MAX_FAILURES = 20;
const SEEN_WRITE_EVERY_MS = 60 * 1000;

let ready = false;
function ensureSchema() {
  if (ready) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS user_sessions (
      id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created_at INTEGER NOT NULL, last_seen_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL, ip TEXT, user_agent TEXT, mfa INTEGER NOT NULL DEFAULT 0, device_id TEXT,
      revoked_at INTEGER, revoked_reason TEXT);
    CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions(user_id, revoked_at);
    CREATE TABLE IF NOT EXISTS login_challenges (
      id TEXT PRIMARY KEY, user_id INTEGER, purpose TEXT NOT NULL, code_hash TEXT, created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, resends INTEGER NOT NULL DEFAULT 0,
      last_sent_at INTEGER, used_at INTEGER, ip TEXT);
    CREATE INDEX IF NOT EXISTS idx_login_challenges_user ON login_challenges(user_id, created_at);
    CREATE TABLE IF NOT EXISTS trusted_devices (
      id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, token_hash TEXT NOT NULL, created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL, last_used_at INTEGER, user_agent TEXT, revoked_at INTEGER);
    CREATE INDEX IF NOT EXISTS idx_trusted_devices_user ON trusted_devices(user_id);
  `);
  ready = true;
}

const secret = () => require('../middleware/auth').SECRET;
const hmac = (...parts) => crypto.createHmac('sha256', secret()).update(parts.join('|')).digest('hex');
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const sameHex = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));

// ---------------------------------------------------------------- policy
function getPolicy() {
  let saved = {};
  try { const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(POLICY_KEY); if (row) saved = JSON.parse(row.value) || {}; } catch (_) { saved = {}; }
  const p = { ...DEFAULT_POLICY, ...saved };
  // A stored value outside the limits (edited by hand, older version) is brought back inside them - never "off".
  for (const [k, [min, max]] of Object.entries(LIMITS)) { const n = Number(p[k]); p[k] = Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : DEFAULT_POLICY[k]; }
  if (p.privileged_idle_minutes > p.idle_minutes) p.privileged_idle_minutes = p.idle_minutes;
  if (p.privileged_absolute_hours > p.absolute_hours) p.privileged_absolute_hours = p.absolute_hours;
  return p;
}
/** Is this account privileged (money, margins, all-India data or user administration)? */
function isPrivileged(user) { return !!user && (PRIVILEGED_TIERS.includes(user.tier) || user.role === 'admin'); }
/** The session limits that apply to one user: { privileged, idle_minutes, absolute_hours, warn_minutes }. */
function limitsFor(userOrId, policy = getPolicy()) {
  let u = userOrId;
  if (u == null || typeof u !== 'object') { try { u = db.prepare('SELECT id, tier, role FROM users WHERE id = ?').get(Number(userOrId)); } catch (_) { u = null; } }
  const priv = isPrivileged(u);
  return { privileged: priv, idle_minutes: priv ? policy.privileged_idle_minutes : policy.idle_minutes, absolute_hours: priv ? policy.privileged_absolute_hours : policy.absolute_hours, warn_minutes: policy.warn_minutes };
}
function normalisePolicy(input, current = getPolicy()) {
  const b = input || {};
  const int = (v, min, max, dflt) => { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt; };
  const next = {
    otp_mode: b.otp_mode === undefined ? current.otp_mode : String(b.otp_mode),
    trusted_device_days: b.trusted_device_days === undefined ? current.trusted_device_days : int(b.trusted_device_days, 0, 90, current.trusted_device_days),
    alert_emails: b.alert_emails === undefined ? current.alert_emails : !!b.alert_emails,
    relogin_on_role_change: b.relogin_on_role_change === undefined ? current.relogin_on_role_change !== false : !!b.relogin_on_role_change,
  };
  // Numbers: outside the fixed limits is refused (not silently changed), so the Super Admin sees what was wrong.
  const NAMES = { idle_minutes: 'Idle sign-out (normal accounts)', absolute_hours: 'Maximum session (normal accounts)', privileged_idle_minutes: 'Idle sign-out (privileged accounts)',
    privileged_absolute_hours: 'Maximum session (privileged accounts)', warn_minutes: 'Warning before sign-out' };
  for (const [k, [min, max]] of Object.entries(LIMITS)) {
    if (b[k] === undefined || b[k] === null || b[k] === '') { next[k] = current[k]; continue; }
    const n = Number(b[k]);
    if (!Number.isInteger(n) || n < min || n > max) return { error: `${NAMES[k]} must be a whole number from ${min} to ${max}`, code: 'OUT_OF_RANGE', field: k };
    next[k] = n;
  }
  // Only the normal limit was sent: the privileged limit follows it down (privileged is never the longer one).
  const given = (k) => !(b[k] === undefined || b[k] === null || b[k] === '');
  if (!given('privileged_idle_minutes') && next.privileged_idle_minutes > next.idle_minutes) next.privileged_idle_minutes = next.idle_minutes;
  if (!given('privileged_absolute_hours') && next.privileged_absolute_hours > next.absolute_hours) next.privileged_absolute_hours = next.absolute_hours;
  if (!given('warn_minutes') && next.warn_minutes >= Math.min(next.idle_minutes, next.privileged_idle_minutes)) next.warn_minutes = Math.max(1, Math.min(next.idle_minutes, next.privileged_idle_minutes) - 1);
  if (next.privileged_idle_minutes > next.idle_minutes) return { error: 'Privileged accounts cannot be allowed longer without use than normal accounts', code: 'PRIVILEGED_LONGER', field: 'privileged_idle_minutes' };
  if (next.privileged_absolute_hours > next.absolute_hours) return { error: 'Privileged accounts cannot have a longer maximum session than normal accounts', code: 'PRIVILEGED_LONGER', field: 'privileged_absolute_hours' };
  if (next.warn_minutes >= Math.min(next.idle_minutes, next.privileged_idle_minutes)) return { error: 'The warning must come before the sign-out: make it shorter than the idle sign-out time', code: 'WARN_TOO_LONG', field: 'warn_minutes' };
  if (!OTP_MODES.includes(next.otp_mode)) return { error: `otp_mode must be one of: ${OTP_MODES.join(', ')}` };
  return { value: next };
}
function savePolicy(value, userId) {
  db.prepare(`INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES (?,?,?,?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
    .run(POLICY_KEY, JSON.stringify(value), userId, Date.now());
}

/** E-mail codes can be delivered: an SMTP account is configured (or a test build captures codes). */
function emailCodesAvailable() {
  return Boolean(process.env.SMTP_HOST) || (process.env.NODE_ENV === 'test' && Boolean(process.env.OTP_TEST_CAPTURE_FILE));
}
const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || '').trim());
function maskEmail(e) {
  const [u, d] = String(e || '').trim().split('@');
  if (!u || !d) return '';
  return `${u.slice(0, 2)}${'*'.repeat(Math.max(3, u.length - 2))}@${d}`;
}
/** Does this user need the e-mail code at sign-in (before any trusted-browser check)? */
function codeRequiredFor(user, policy = getPolicy()) {
  if (Number(user.mfa_required) === 1) return true;
  if (policy.otp_mode === 'all') return true;
  if (policy.otp_mode === 'privileged') return PRIVILEGED_TIERS.includes(user.tier) || user.role === 'admin';
  return false;
}

// ---------------------------------------------------------------- per-IP limit
const ipFailures = new Map();
function clientIp(req) { return String((req && (req.ip || (req.socket && req.socket.remoteAddress))) || 'unknown'); }
function ipBlocked(req) {
  const list = (ipFailures.get(clientIp(req)) || []).filter((t) => t > Date.now() - IP_WINDOW_MS);
  ipFailures.set(clientIp(req), list);
  return list.length >= IP_MAX_FAILURES;
}
function noteIpFailure(req) {
  const ip = clientIp(req); const list = (ipFailures.get(ip) || []).filter((t) => t > Date.now() - IP_WINDOW_MS);
  list.push(Date.now()); ipFailures.set(ip, list);
  if (ipFailures.size > 5000) { for (const k of ipFailures.keys()) { ipFailures.delete(k); if (ipFailures.size < 4000) break; } }
}
function resetIpLimits() { ipFailures.clear(); }

// ---------------------------------------------------------------- sessions
function createSession(userId, req, { mfa = false, deviceId = null } = {}) {
  ensureSchema();
  const lim = limitsFor(userId);
  const now = Date.now();
  const id = crypto.randomBytes(24).toString('hex');
  const expiresAt = now + lim.absolute_hours * 3600 * 1000;
  db.prepare('INSERT INTO user_sessions (id, user_id, created_at, last_seen_at, expires_at, ip, user_agent, mfa, device_id) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(id, userId, now, now, expiresAt, clientIp(req).slice(0, 64), String((req && req.headers && req.headers['user-agent']) || '').slice(0, 300), mfa ? 1 : 0, deviceId);
  return { sid: id, expiresAt };
}
/** Checks a session for a request: { ok } or { ok:false, code, error }. Touches last_seen_at at most once a minute. */
function checkSession(sid, userId) {
  ensureSchema();
  const s = db.prepare('SELECT * FROM user_sessions WHERE id = ?').get(String(sid));
  const now = Date.now();
  if (!s || Number(s.user_id) !== Number(userId)) return { ok: false, code: 'SESSION_INVALID', error: 'Please sign in again.' };
  if (s.revoked_at && s.revoked_reason === 'role_changed') return { ok: false, code: 'SESSION_ROLE_CHANGED', error: 'Your role in the CRM was changed. Please sign in again.' };
  if (s.revoked_at) return { ok: false, code: s.revoked_reason === 'idle' ? 'SESSION_IDLE' : 'SESSION_ENDED', error: s.revoked_reason === 'idle' ? 'You were signed out because the CRM was not used for a while. Please sign in again.' : 'This session was signed out. Please sign in again.' };
  if (s.expires_at <= now) { endSession(s.id, 'expired'); return { ok: false, code: 'SESSION_EXPIRED', error: 'Your session has ended. Please sign in again.' }; }
  const idleMs = limitsFor(s.user_id).idle_minutes * 60 * 1000;
  if (now - s.last_seen_at > idleMs) { endSession(s.id, 'idle'); return { ok: false, code: 'SESSION_IDLE', error: 'You were signed out because the CRM was not used for a while. Please sign in again.' }; }
  if (now - s.last_seen_at > SEEN_WRITE_EVERY_MS) db.prepare('UPDATE user_sessions SET last_seen_at = ? WHERE id = ?').run(now, s.id);
  return { ok: true, session: s };
}
function endSession(sid, reason) {
  ensureSchema();
  return db.prepare('UPDATE user_sessions SET revoked_at = ?, revoked_reason = ? WHERE id = ? AND revoked_at IS NULL').run(Date.now(), reason, String(sid)).changes;
}
function endUserSessions(userId, reason, exceptSid = null) {
  ensureSchema();
  return db.prepare('UPDATE user_sessions SET revoked_at = ?, revoked_reason = ? WHERE user_id = ? AND revoked_at IS NULL AND (? IS NULL OR id <> ?)')
    .run(Date.now(), reason, userId, exceptSid, exceptSid).changes;
}
function activeSessions(userId = null) {
  ensureSchema();
  const now = Date.now(); const policy = getPolicy(); const idleMs = Math.max(policy.idle_minutes, policy.privileged_idle_minutes) * 60 * 1000;
  const rows = db.prepare(`SELECT s.id, s.user_id, u.name AS user_name, u.email AS user_email, u.tier, s.created_at, s.last_seen_at, s.expires_at, s.ip, s.user_agent, s.mfa
    FROM user_sessions s LEFT JOIN users u ON u.id = s.user_id
    WHERE s.revoked_at IS NULL AND s.expires_at > ? AND s.last_seen_at > ? ${userId ? 'AND s.user_id = ?' : ''} ORDER BY s.last_seen_at DESC LIMIT 500`)
    .all(...[now, now - idleMs, ...(userId ? [userId] : [])]);
  return rows.filter((r) => now - r.last_seen_at <= limitsFor({ tier: r.tier, role: null }, policy).idle_minutes * 60 * 1000);
}
/** After the Super Admin shortens the maximum session time: open sessions end no later than the new limit allows. */
function applyMaximumToOpenSessions(policy = getPolicy()) {
  ensureSchema();
  const open = db.prepare('SELECT s.id, s.user_id, s.created_at, s.expires_at, u.tier, u.role FROM user_sessions s LEFT JOIN users u ON u.id = s.user_id WHERE s.revoked_at IS NULL AND s.expires_at > ?').all(Date.now());
  let changed = 0;
  for (const s of open) {
    const cap = s.created_at + limitsFor({ tier: s.tier, role: s.role }, policy).absolute_hours * 3600 * 1000;
    if (cap < s.expires_at) { db.prepare('UPDATE user_sessions SET expires_at = ? WHERE id = ?').run(cap, s.id); changed += 1; }
  }
  return changed;
}

// ---------------------------------------------------------------- one-time codes
function captureForTests(code, purpose, userId) {
  if (process.env.NODE_ENV !== 'test' || !process.env.OTP_TEST_CAPTURE_FILE) return;
  try { fs.appendFileSync(process.env.OTP_TEST_CAPTURE_FILE, `${JSON.stringify({ purpose, user_id: userId, code, at: Date.now() })}\n`); } catch (_) {}
}
function codeEmail(user, purpose, code) {
  const layout = require('./email-layout');
  const what = { login: 'sign in to the Technopac CRM', reset: 'reset your Technopac CRM password', policy_test: 'confirm the sign-in code setting' }[purpose] || 'continue';
  const mail = layout.render({
    kind: 'info', name: user.name, title: 'Your security code',
    paragraphs: [`Use this code to ${what}:`],
    facts: [{ label: 'Security code', value: code.split('').join(' '), big: true }, { label: 'Valid for', value: '5 minutes' }],
    stepsTitle: 'Keep your account safe',
    steps: ['Enter the code only on the Technopac CRM sign-in page.', 'Never share this code with anyone, including Technopac staff.', 'If you did not try to sign in, change your password and tell your administrator.'],
    footnote: 'This is an automated security e-mail from the Technopac CRM. Do not reply with the code.',
  });
  return { subject: `${code} is your Technopac CRM security code`, ...mail };
}
async function deliverCode(user, purpose, code) {
  captureForTests(code, purpose, user.id);
  if (!process.env.SMTP_HOST) return { sent: process.env.NODE_ENV === 'test' && Boolean(process.env.OTP_TEST_CAPTURE_FILE), mode: 'test' };
  const mail = codeEmail(user, purpose, code);
  return require('./notify').sendEmail({ to: user.email, subject: mail.subject, text: mail.text, html: mail.html, attachments: mail.attachments });
}
/** Starts a challenge and e-mails the code. Returns { challengeId, emailHint } or { error, code, status }. */
async function startChallenge(user, purpose, req) {
  ensureSchema();
  const now = Date.now();
  if (!validEmail(user.email)) return { status: 403, code: 'NO_EMAIL_FOR_CODE', error: 'Your account has no e-mail address for the security code. Contact your administrator.' };
  const recent = db.prepare('SELECT COUNT(*) n FROM login_challenges WHERE user_id = ? AND created_at > ?').get(user.id, now - 15 * 60 * 1000).n;
  if (recent >= MAX_CODES_PER_USER_15MIN) return { status: 429, code: 'TOO_MANY_CODES', error: 'Too many security codes were requested. Wait 15 minutes and try again.' };
  const id = crypto.randomBytes(18).toString('hex');
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  db.prepare('INSERT INTO login_challenges (id, user_id, purpose, code_hash, created_at, expires_at, last_sent_at, ip) VALUES (?,?,?,?,?,?,?,?)')
    .run(id, user.id, purpose, hmac(id, code), now, now + CODE_TTL_MS, now, clientIp(req).slice(0, 64));
  const r = await deliverCode(user, purpose, code);
  if (!r || !r.sent) {
    db.prepare('UPDATE login_challenges SET used_at = ? WHERE id = ?').run(now, id);
    return { status: 503, code: 'CODE_NOT_SENT', error: 'The security code e-mail could not be sent. Try again in a minute or contact your administrator.' };
  }
  return { challengeId: id, emailHint: maskEmail(user.email), expiresIn: CODE_TTL_MS / 1000 };
}
/** A decoy challenge id for an unknown e-mail (forgot password), so the answer never reveals which accounts exist. */
function decoyChallenge(purpose, req) {
  ensureSchema();
  const id = crypto.randomBytes(18).toString('hex'); const now = Date.now();
  db.prepare('INSERT INTO login_challenges (id, user_id, purpose, code_hash, created_at, expires_at, ip) VALUES (?,?,?,?,?,?,?)').run(id, null, purpose, null, now, now + CODE_TTL_MS, clientIp(req).slice(0, 64));
  return id;
}
async function resendChallenge(challengeId, purpose) {
  ensureSchema();
  const c = db.prepare('SELECT * FROM login_challenges WHERE id = ? AND purpose = ?').get(String(challengeId || ''), purpose);
  const now = Date.now();
  if (!c || c.used_at || c.expires_at <= now) return { status: 400, code: 'CODE_EXPIRED', error: 'This code has expired. Start again.' };
  if (c.resends >= MAX_RESENDS) return { status: 429, code: 'TOO_MANY_RESENDS', error: 'The code was already sent several times. Start again.' };
  if (now - (c.last_sent_at || 0) < RESEND_COOLDOWN_MS) return { status: 429, code: 'RESEND_WAIT', error: 'Wait a few seconds before asking for a new code.', retry_in: Math.ceil((RESEND_COOLDOWN_MS - (now - c.last_sent_at)) / 1000) };
  if (!c.user_id) { db.prepare('UPDATE login_challenges SET resends = resends + 1, last_sent_at = ? WHERE id = ?').run(now, c.id); return { ok: true }; }
  const user = db.prepare('SELECT id, name, email FROM users WHERE id = ?').get(c.user_id);
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  db.prepare('UPDATE login_challenges SET code_hash = ?, resends = resends + 1, attempts = 0, last_sent_at = ?, expires_at = ? WHERE id = ?').run(hmac(c.id, code), now, now + CODE_TTL_MS, c.id);
  const r = await deliverCode(user, purpose, code);
  if (!r || !r.sent) return { status: 503, code: 'CODE_NOT_SENT', error: 'The security code e-mail could not be sent. Try again in a minute.' };
  return { ok: true, emailHint: maskEmail(user.email) };
}
/**
 * Checks a code: { userId } or { error, code, status }. A code works once; 5 wrong tries end the challenge.
 * { consume: false } checks without using it up (the caller then calls consumeChallenge once its own checks pass).
 */
function verifyChallenge(challengeId, code, purpose, { consume = true } = {}) {
  ensureSchema();
  const c = db.prepare('SELECT * FROM login_challenges WHERE id = ? AND purpose = ?').get(String(challengeId || ''), purpose);
  const now = Date.now();
  const clean = String(code || '').replace(/\s/g, '');
  if (!c || c.used_at || c.expires_at <= now) return { status: 400, code: 'CODE_EXPIRED', error: 'This code has expired or was already used. Ask for a new code.' };
  if (c.attempts >= CODE_MAX_TRIES) return { status: 429, code: 'CODE_LOCKED', error: 'Too many wrong codes. Start again.' };
  if (!/^\d{6}$/.test(clean) || !c.code_hash || !sameHex(hmac(c.id, clean), c.code_hash)) {
    const tries = c.attempts + 1;
    db.prepare('UPDATE login_challenges SET attempts = ?, used_at = CASE WHEN ? >= ? THEN ? ELSE used_at END WHERE id = ?').run(tries, tries, CODE_MAX_TRIES, now, c.id);
    return tries >= CODE_MAX_TRIES ? { status: 429, code: 'CODE_LOCKED', error: 'Too many wrong codes. Start again.' }
      : { status: 400, code: 'CODE_WRONG', error: `That code is not right. ${CODE_MAX_TRIES - tries} tr${CODE_MAX_TRIES - tries === 1 ? 'y' : 'ies'} left.` };
  }
  if (consume) db.prepare('UPDATE login_challenges SET used_at = ? WHERE id = ?').run(now, c.id);
  return { userId: c.user_id };
}
function consumeChallenge(challengeId) { ensureSchema(); db.prepare('UPDATE login_challenges SET used_at = ? WHERE id = ? AND used_at IS NULL').run(Date.now(), String(challengeId || '')); }

// ---------------------------------------------------------------- trusted browsers
const DEVICE_COOKIE = 'tp_device';
function trustDevice(userId, req) {
  ensureSchema();
  const days = getPolicy().trusted_device_days;
  if (!(days > 0)) return null;
  const id = crypto.randomBytes(12).toString('hex'); const token = crypto.randomBytes(32).toString('hex'); const now = Date.now();
  db.prepare('INSERT INTO trusted_devices (id, user_id, token_hash, created_at, expires_at, user_agent) VALUES (?,?,?,?,?,?)')
    .run(id, userId, sha(token), now, now + days * 86400000, String((req && req.headers && req.headers['user-agent']) || '').slice(0, 300));
  return { cookie: `${id}.${token}`, maxAge: days * 86400000, id };
}
function trustedDeviceFor(userId, req) {
  ensureSchema();
  const raw = String((req && req.cookies && req.cookies[DEVICE_COOKIE]) || '');
  const [id, token] = raw.split('.');
  if (!id || !token) return null;
  const d = db.prepare('SELECT * FROM trusted_devices WHERE id = ? AND user_id = ? AND revoked_at IS NULL').get(id, userId);
  if (!d || d.expires_at <= Date.now() || !sameHex(sha(token), d.token_hash)) return null;
  db.prepare('UPDATE trusted_devices SET last_used_at = ? WHERE id = ?').run(Date.now(), d.id);
  return d;
}
function forgetDevices(userId) { ensureSchema(); return db.prepare('UPDATE trusted_devices SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(Date.now(), userId).changes; }

// ---------------------------------------------------------------- alert e-mails
const ALERTS = {
  password_changed: { title: 'Your password was changed', text: 'The password of your Technopac CRM account was just changed, and every other signed-in device was signed out.' },
  password_reset: { title: 'Your password was reset', text: 'The password of your Technopac CRM account was reset with a security code sent to this e-mail. Every signed-in device was signed out.' },
  account_locked: { title: 'Your account was locked', text: 'There were several wrong password attempts on your Technopac CRM account, so it is locked for 15 minutes.' },
  new_device: { title: 'New sign-in to your account', text: 'Your Technopac CRM account was just signed in from a browser we have not seen before.' },
  sessions_ended: { title: 'You were signed out everywhere', text: 'All sessions of your Technopac CRM account were signed out.' },
};
function sendAlert(user, kind, req) {
  try {
    if (!getPolicy().alert_emails || !validEmail(user.email) || !process.env.SMTP_HOST) return;
    const a = ALERTS[kind]; if (!a) return;
    const when = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
    const ua = String((req && req.headers && req.headers['user-agent']) || '');
    const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'a browser';
    const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone / iPad' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
    const mail = require('./email-layout').render({
      kind: 'notice', name: user.name, title: a.title, paragraphs: [a.text],
      facts: [{ label: 'When', value: `${when} (IST)` }, { label: 'Device', value: [browser, os].filter(Boolean).join(' on ') }, { label: 'IP address', value: clientIp(req) }],
      stepsTitle: 'Was this not you?',
      steps: ['Change your password at once (Forgot password on the sign-in page).', 'Tell your administrator so they can sign out all sessions of your account.'],
      footnote: 'This is an automated security e-mail from the Technopac CRM.',
    });
    require('./notify').sendEmail({ to: user.email, subject: `Security alert: ${a.title.toLowerCase()} - Technopac CRM`, text: mail.text, html: mail.html, attachments: mail.attachments }).catch(() => {});
  } catch (_) { /* an alert never blocks the action */ }
}

module.exports = {
  DEFAULT_POLICY, OTP_MODES, PRIVILEGED_TIERS, DEVICE_COOKIE, ensureSchema,
  getPolicy, normalisePolicy, savePolicy, emailCodesAvailable, codeRequiredFor, maskEmail, validEmail,
  ipBlocked, noteIpFailure, resetIpLimits, clientIp,
  createSession, checkSession, endSession, endUserSessions, activeSessions, limitsFor, isPrivileged, applyMaximumToOpenSessions, LIMITS,
  startChallenge, decoyChallenge, resendChallenge, verifyChallenge, consumeChallenge,
  trustDevice, trustedDeviceFor, forgetDevices, sendAlert, codeEmail,
};
