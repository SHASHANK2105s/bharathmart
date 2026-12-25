const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../db');
const { requireAuth, requireAdmin, requireTier, requireModulePermission, requirePasswordChanged, isMobileClientRequest, SECRET, DEFAULT_TIER_BY_ROLE, TIERS, ACCESS_SCOPES } = require('../middleware/auth');
const { canonicalState, branchForState } = require('./settings');
const { audit } = require('./audit-log');
const security = require('../services/security');

const router = express.Router();
const COOKIE_OPTS = {
  httpOnly: true,
  sameSite: 'lax',
  secure: process.env.NODE_ENV === 'production',
  maxAge: 1000 * 60 * 60 * 24 * 7,
  ...(process.env.COOKIE_DOMAIN ? { domain: process.env.COOKIE_DOMAIN } : {})
};

// Shared role/tier/access-scope/state/branch validation for creating or editing a user —
// used by POST/PATCH /users (super_admin, any tier) and POST/PATCH /users/state-team
// (state_head-restricted, layered on top of this). `existing` is the current user row when
// editing (undefined fields fall back to it), or null when creating (falls back to
// DEFAULT_TIER_BY_ROLE). Returns {ok:true, fields} or {ok:false, error}.
function resolveUserFields(input, existing) {
  const { role, tier, access_scope, state, branch } = input;
  const finalRole = existing
    ? (role === undefined ? existing.role : (role === 'admin' ? 'admin' : 'staff'))
    : (role === 'admin' ? 'admin' : 'staff');
  const defaults = DEFAULT_TIER_BY_ROLE[finalRole];
  const finalTier = existing ? (tier === undefined ? existing.tier : tier) : (tier || defaults.tier);
  const finalScope = existing ? (access_scope === undefined ? existing.access_scope : access_scope) : (access_scope || defaults.access_scope);
  if (!TIERS.includes(finalTier)) return { ok: false, error: 'Invalid role tier' };
  if (!ACCESS_SCOPES.includes(finalScope)) return { ok: false, error: 'Invalid access scope' };
  if ((finalTier === 'super_admin') !== (finalRole === 'admin')) {
    return { ok: false, error: 'Only an Admin account can be Super Admin; all other tiers must use Staff accounts' };
  }
  const finalState = existing
    ? (state === undefined ? existing.state : (state ? canonicalState(state) : null))
    : (state ? canonicalState(state) : null);
  if (state && !finalState) return { ok: false, error: "Select a valid operating branch state" };
  if (['state_wise', 'branch_wise'].includes(finalScope) && !finalState) {
    return { ok: false, error: 'State is required for state-wise or branch-wise access' };
  }
  const finalBranch = finalState
    ? branchForState(finalState)
    : (existing ? (branch === undefined ? existing.branch : (branch || null)) : (branch || null));
  return { ok: true, fields: { role: finalRole, tier: finalTier, access_scope: finalScope, state: finalState, branch: finalBranch } };
}

// Shared normalizer for the two free-form comma-separated territory fields below (not
// validated against a fixed list) — a trimmed, deduped-of-blanks comma string, or null to
// mean "unrestricted on this dimension" (today's default behavior either way).
function resolveCommaList(fieldName, input, existing) {
  if (input[fieldName] === undefined) return existing ? existing[fieldName] : null;
  const items = String(input[fieldName] || '').split(',').map((c) => c.trim()).filter(Boolean);
  return items.length ? items.join(', ') : null;
}
// Sales Engineer city-territory field.
function resolveAssignedCities(input, existing) {
  return resolveCommaList('assigned_cities', input, existing);
}
// Product/category-team field — shared by Sales and Service Engineers (routes/leads.js's
// stateSalesStaffIds/stateServiceStaffIds both narrow candidates by this same column, so
// giving several team members the same list forms an ad-hoc product/category team, e.g. a
// "processing machine team" or "turnkey project team").
function resolveAssignedProducts(input, existing) {
  return resolveCommaList('assigned_products', input, existing);
}

const { getTodayKolkataISO } = require('../services/hrms-geo');

function nextStableEmployeeCode() {
  const rows = db.prepare("SELECT employee_code FROM users WHERE employee_code IS NOT NULL AND TRIM(employee_code) != ''").all();
  let maxNum = 1000;
  for (const r of rows) {
    const m = String(r.employee_code).match(/(\d+)/);
    if (m) {
      const n = parseInt(m[1], 10);
      if (!isNaN(n) && n > maxNum) maxNum = n;
    }
  }
  return `EMP-${String(maxNum + 1).padStart(4, '0')}`;
}

function resolveBranchIdForStateOrBranch(state, branch, fallbackBranchId = null) {
  try {
    if (branch) {
      const b = db.prepare('SELECT id FROM branches WHERE LOWER(TRIM(branch_name)) = LOWER(TRIM(?)) LIMIT 1').get(branch);
      if (b) return b.id;
    }
    if (state) {
      const b = db.prepare('SELECT id FROM branches WHERE LOWER(TRIM(state)) = LOWER(TRIM(?)) LIMIT 1').get(state);
      if (b) return b.id;
    }
  } catch (_) {}
  return fallbackBranchId;
}

// Public employee self-registration is explicitly disabled per security policy.
router.all(['/register', '/signup', '/self-register'], (req, res) => {
  return res.status(403).json({
    error: 'Public employee self-registration is disabled. Employee accounts must be provisioned by an authorized administrator.',
    code: 'SELF_REGISTRATION_DISABLED'
  });
});

const HRMS_ALLOWED_TIERS = new Set([
  'super_admin', 'crm_admin', 'sales_head', 'sales_director', 'state_head', 'branch_head', 'sales_manager',
  'sales_engineer', 'sales_opportunity', 'inside_sales', 'service_manager', 'service_engineer', 'accounts', 'support',
  'amc_coordinator', 'sub_marketer', 'marketing_manager', 'production', 'purchase_stores', 'hr_admin',
  'management_viewer',
]);

const MAX_FAILED_LOGINS = 5;
const LOCKOUT_MINUTES = 15;

router.post('/login', async (req, res) => {
  const { email, password, portal, portal_context, mfa_code, otp, client_type } = req.body || {};
  // Per-IP limit (3 Nov 2026): one address cannot keep guessing passwords across many accounts.
  if (security.ipBlocked(req)) return res.status(429).json({ error: 'Too many failed attempts from this network. Wait 15 minutes and try again.', code: 'TOO_MANY_ATTEMPTS' });
  const cleanIdentifier = String(email || '').trim();
  const row = db.prepare(
    'SELECT * FROM users WHERE LOWER(TRIM(email)) = LOWER(?) OR UPPER(TRIM(employee_code)) = UPPER(?)'
  ).get(cleanIdentifier, cleanIdentifier);
  if (row && String(row.email || '').trim().toLowerCase() === 'chatbot-integration@technopac.com') {
    return res.status(403).json({
      error: 'System integration accounts cannot sign in interactively.',
      code: 'SYSTEM_ACCOUNT_LOGIN_FORBIDDEN',
    });
  }
  // Brute-force protection (C7 security fix, 25 Oct 2026): 5 consecutive wrong passwords lock the account for
  // LOCKOUT_MINUTES; while locked even the correct password is refused. An unknown email gets the same 401 as a wrong
  // password, so the response never reveals which accounts exist. A successful sign-in clears the counter.
  const nowMs = Date.now();
  if (row && Number(row.lockout_until) > nowMs) {
    return res.status(429).json({ error: `Too many failed sign-in attempts. Try again in ${Math.ceil((Number(row.lockout_until) - nowMs) / 60000)} minute(s) or ask your administrator to unlock the account.`, code: 'ACCOUNT_LOCKED' });
  }
  if (!row || !bcrypt.compareSync(String(password || ''), row.password_hash)) {
    if (row) {
      const fails = (Number(row.failed_login_attempts) || 0) + 1;
      if (fails >= MAX_FAILED_LOGINS) {
        db.prepare('UPDATE users SET failed_login_attempts = 0, lockout_until = ? WHERE id = ?').run(nowMs + LOCKOUT_MINUTES * 60000, row.id);
        audit(row.id, 'account_locked', 'user', row.id, { failed_attempts: fails, minutes: LOCKOUT_MINUTES });
        security.noteIpFailure(req);
        security.sendAlert(row, 'account_locked', req);
        require('../services/system-failure-alerts').accountLocked(row, LOCKOUT_MINUTES); // 17 Dec 2026: IT is told
        return res.status(429).json({ error: `Too many failed sign-in attempts. The account is locked for ${LOCKOUT_MINUTES} minutes.`, code: 'ACCOUNT_LOCKED' });
      }
      db.prepare('UPDATE users SET failed_login_attempts = ? WHERE id = ?').run(fails, row.id);
    }
    security.noteIpFailure(req);
    audit(row ? row.id : null, 'login_failed', 'user', row ? row.id : 'unknown', { ip: security.clientIp(req), known_account: Boolean(row) });
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  if (Number(row.failed_login_attempts) || row.lockout_until) db.prepare('UPDATE users SET failed_login_attempts = 0, lockout_until = NULL WHERE id = ?').run(row.id);
  if (row.account_status === 'invited') {
    return res.status(403).json({ error: 'This account invitation is pending activation. Please use your activation link.', code: 'ACCOUNT_INVITED' });
  }
  if (row.account_status === 'suspended') {
    return res.status(403).json({ error: 'This account has been temporarily suspended. Contact your administrator.', code: 'ACCOUNT_SUSPENDED' });
  }
  if (!row.is_active || row.account_status === 'deactivated') {
    return res.status(403).json({ error: 'This account has been deactivated. Contact your administrator.', code: 'ACCOUNT_DEACTIVATED' });
  }
  const dealerBlock = require('../middleware/auth').dealerAccessBlock(row);
  if (dealerBlock) return res.status(403).json(dealerBlock);
  const isMobileLogin = isMobileClientRequest(req) || String(client_type || '').toLowerCase() === 'mobile';
  if (row.mobile_access != null && Number(row.mobile_access) === 0 && isMobileLogin) {
    return res.status(403).json({
      error: 'Mobile device access is disabled for your account. Please sign in from a desktop browser.',
      code: 'MOBILE_ACCESS_DISABLED',
    });
  }
  const resolvedTier = row.tier || (row.role === 'admin' ? 'super_admin' : row.role);
  const hostHeader = String(req.headers.host || '').toLowerCase();
  const isHrmsAuth = portal === 'hrms' || portal_context === 'hrms' || hostHeader.startsWith('hrms.') || String(req.headers.referer || '').includes('/hrms');
  if (isHrmsAuth && !HRMS_ALLOWED_TIERS.has(resolvedTier) && row.role !== 'admin' && row.role !== 'accounts') {
    return res.status(403).json({ error: 'Your role is not authorized for direct HRMS portal access' });
  }

  // Second step (3 Nov 2026): a one-time code e-mailed to the user, when the security policy or the user's "MFA
  // required" flag asks for it and e-mail can be sent. A browser the user chose to trust skips it until it expires.
  let mfaVerified = false;
  let trustedDevice = null;
  if (security.codeRequiredFor(row) && security.emailCodesAvailable()) {
    trustedDevice = security.trustedDeviceFor(row.id, req);
    if (!trustedDevice) {
      const ch = await security.startChallenge(row, 'login', req);
      if (ch.error) return res.status(ch.status).json({ error: ch.error, code: ch.code });
      audit(row.id, 'login_code_sent', 'user', row.id, { ip: security.clientIp(req) });
      return res.json({ otp_required: true, challenge_id: ch.challengeId, email_hint: ch.emailHint, expires_in: ch.expiresIn,
        can_trust_device: security.getPolicy().trusted_device_days > 0, trusted_device_days: security.getPolicy().trusted_device_days });
    }
    mfaVerified = true;
  } else if (Number(row.mfa_required) === 1) {
    // No e-mail on this server: the older server-configured code (fails closed when none is set).
    const configuredCode = String(process.env.MFA_VERIFICATION_CODE || process.env.MFA_TEST_CODE || '').trim();
    if (!configuredCode) {
      console.error(`[MFA:FAIL_CLOSED] User ID ${row.id} (${row.email}) has mfa_required=1, but no MFA verification service or secret is configured.`);
      return res.status(503).json({
        error: 'Multi-factor authentication is required for this account, but the verification service is not configured on this server. Please contact your system administrator.',
        code: 'MFA_UNCONFIGURED',
        mfa_required: true,
      });
    }
    const suppliedCode = String(mfa_code || otp || req.headers['x-mfa-code'] || '').trim();
    if (!suppliedCode) {
      return res.status(403).json({
        error: 'Multi-factor authentication code is required to sign in.',
        code: 'MFA_REQUIRED',
        mfa_required: true,
      });
    }
    const a = Buffer.from(suppliedCode);
    const b = Buffer.from(configuredCode);
    const isValid = a.length === b.length && crypto.timingSafeEqual(a, b);
    if (!isValid) {
      return res.status(403).json({
        error: 'Invalid multi-factor authentication code.',
        code: 'INVALID_MFA_CODE',
        mfa_required: true,
      });
    }
    mfaVerified = true;
  }
  const user = issueSession(res, row, req, { mfaVerified, deviceId: trustedDevice ? trustedDevice.id : null, portal: isHrmsAuth ? 'hrms' : 'crm' });
  res.json({ user, must_change_password: !!row.must_change_password });
});

/** Signs the user in: a server session (user_sessions) and the cookie whose token carries its id. */
function issueSession(res, row, req, { mfaVerified = false, deviceId = null, portal = 'crm', method = 'password' } = {}) {
  db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(Date.now(), row.id);
  const session = security.createSession(row.id, req, { mfa: mfaVerified, deviceId });
  // Back after "Going out, keep my day open": the away period ends and the working day continues.
  try { require('../services/attendance-day').resumeAfterSignIn(row.id); } catch (_) { /* never blocks sign-in */ }
  const user = {
    id: row.id, name: row.name, email: row.email, role: row.role,
    tier: row.tier, access_scope: row.access_scope, state: row.state, branch: row.branch,
    branch_id: row.branch_id != null ? row.branch_id : null,
    department: row.department || null,
    designation: row.designation || null,
    employee_code: row.employee_code || null,
    avatar_url: row.avatar_url || null,
    account_status: row.account_status || 'active',
    max_discount_pct: row.max_discount_pct != null ? Number(row.max_discount_pct) : null,
    financial_approval_limit: row.financial_approval_limit != null ? Number(row.financial_approval_limit) : null,
    dealer_id: row.dealer_id || null,
    pcv: Number(row.password_changed_at) || 0,
    ...(mfaVerified ? { mfa_verified: true } : {}),
  };
  const ttlSec = Math.max(60, Math.floor((session.expiresAt - Date.now()) / 1000));
  const token = jwt.sign({ ...user, sid: session.sid }, SECRET, { expiresIn: ttlSec });
  res.cookie('tp_token', token, { ...COOKIE_OPTS, maxAge: ttlSec * 1000 });
  // A browser this account has not used before gets a "new sign-in" alert e-mail.
  const seenMark = crypto.createHmac('sha256', SECRET).update(`seen|${row.id}`).digest('hex').slice(0, 20);
  const seen = String((req.cookies && req.cookies.tp_seen) || '').split('.').filter(Boolean);
  if (!seen.includes(seenMark)) {
    if (seen.length || Number(row.last_login_at)) security.sendAlert(row, 'new_device', req);
    res.cookie('tp_seen', [seenMark, ...seen].slice(0, 6).join('.'), { ...COOKIE_OPTS, maxAge: 400 * 86400000 });
  }
  audit(row.id, 'login', 'user', row.id, {
    email: row.email,
    tier: row.tier,
    portal_context: portal,
    method,
    second_step: mfaVerified ? (deviceId ? 'trusted_browser' : 'email_code') : 'none',
    ip: security.clientIp(req),
    attendance_auto_marked: false
  });
  return user;
}

// ---------------------------------------------------------------- e-mail code, forgot password, sessions (3 Nov 2026)
const ACCOUNT_BLOCKED = (row) => !row || !row.is_active || ['invited', 'suspended', 'deactivated'].includes(row.account_status) || require('../middleware/auth').dealerAccessBlock(row);

router.post('/login/verify-otp', (req, res) => {
  if (security.ipBlocked(req)) return res.status(429).json({ error: 'Too many failed attempts from this network. Wait 15 minutes and try again.', code: 'TOO_MANY_ATTEMPTS' });
  const { challenge_id, code, trust_device } = req.body || {};
  const v = security.verifyChallenge(challenge_id, code, 'login');
  if (v.error) { security.noteIpFailure(req); return res.status(v.status).json({ error: v.error, code: v.code }); }
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(v.userId);
  if (ACCOUNT_BLOCKED(row)) return res.status(403).json({ error: 'This account cannot sign in. Contact your administrator.', code: 'ACCOUNT_DEACTIVATED' });
  let deviceId = null;
  if (trust_device) {
    const t = security.trustDevice(row.id, req);
    if (t) { res.cookie(security.DEVICE_COOKIE, t.cookie, { ...COOKIE_OPTS, maxAge: t.maxAge }); deviceId = t.id; }
  }
  const user = issueSession(res, row, req, { mfaVerified: true, deviceId, method: 'password+email_code' });
  res.json({ user, must_change_password: !!row.must_change_password });
});

router.post('/login/resend-otp', async (req, res) => {
  const r = await security.resendChallenge((req.body || {}).challenge_id, 'login');
  if (r.error) return res.status(r.status).json({ error: r.error, code: r.code, retry_in: r.retry_in });
  res.json({ ok: true, email_hint: r.emailHint });
});

const RESET_GENERIC = 'If this account exists and has an e-mail address, a security code has been sent to it.';
router.post('/forgot-password', async (req, res) => {
  if (security.ipBlocked(req)) return res.status(429).json({ error: 'Too many attempts from this network. Wait 15 minutes and try again.', code: 'TOO_MANY_ATTEMPTS' });
  if (!security.emailCodesAvailable()) return res.status(503).json({ error: 'Password reset by e-mail is not set up on this server. Ask your administrator to reset your password.', code: 'RESET_UNAVAILABLE' });
  const id = String((req.body || {}).email || '').trim();
  if (!id) return res.status(400).json({ error: 'Enter your e-mail or employee code' });
  const row = db.prepare('SELECT * FROM users WHERE LOWER(TRIM(email)) = LOWER(?) OR UPPER(TRIM(employee_code)) = UPPER(?)').get(id, id);
  security.noteIpFailure(req); // every reset request counts toward the per-IP limit
  let challengeId = null;
  if (row && !ACCOUNT_BLOCKED(row) && security.validEmail(row.email) && String(row.email).toLowerCase() !== 'chatbot-integration@technopac.com') {
    const ch = await security.startChallenge(row, 'reset', req);
    if (!ch.error) { challengeId = ch.challengeId; audit(row.id, 'password_reset_requested', 'user', row.id, { ip: security.clientIp(req) }); }
  }
  // The same answer whether or not the account exists.
  res.json({ ok: true, challenge_id: challengeId || security.decoyChallenge('reset', req), message: RESET_GENERIC });
});

function passwordProblem(pw, row) {
  const p = String(pw || '');
  if (p.length < 12) return 'The new password must have at least 12 characters';
  if (!/[A-Za-z]/.test(p) || !/\d/.test(p)) return 'Use letters and at least one number';
  if (row && row.email && p.toLowerCase().includes(String(row.email).split('@')[0].toLowerCase())) return 'The password must not contain your e-mail name';
  return null;
}

router.post('/reset-password', (req, res) => {
  if (security.ipBlocked(req)) return res.status(429).json({ error: 'Too many attempts from this network. Wait 15 minutes and try again.', code: 'TOO_MANY_ATTEMPTS' });
  const { challenge_id, code, new_password } = req.body || {};
  // The code is checked first but only used up once the new password is accepted (a weak password does not burn it).
  const v = security.verifyChallenge(challenge_id, code, 'reset', { consume: false });
  if (v.error || !v.userId) { security.noteIpFailure(req); return res.status((v && v.status) || 400).json({ error: (v && v.error) || 'This code is not right.', code: (v && v.code) || 'CODE_WRONG' }); }
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(v.userId);
  if (ACCOUNT_BLOCKED(row)) return res.status(403).json({ error: 'This account cannot sign in. Contact your administrator.', code: 'ACCOUNT_DEACTIVATED' });
  const problem = passwordProblem(new_password, row);
  if (problem) return res.status(400).json({ error: problem, code: 'WEAK_PASSWORD' });
  if (bcrypt.compareSync(String(new_password), row.password_hash)) return res.status(400).json({ error: 'Choose a password different from the current one', code: 'WEAK_PASSWORD' });
  const now = Date.now();
  security.consumeChallenge(challenge_id);
  db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0, password_changed_at = ?, failed_login_attempts = 0, lockout_until = NULL WHERE id = ?').run(bcrypt.hashSync(String(new_password), 10), now, row.id);
  const ended = security.endUserSessions(row.id, 'password_reset'); security.forgetDevices(row.id);
  audit(row.id, 'password_reset', 'user', row.id, { method: 'email_code', sessions_ended: ended, ip: security.clientIp(req) });
  security.sendAlert(row, 'password_reset', req);
  res.json({ ok: true, message: 'Your password has been changed. Sign in with the new password.' });
});

router.get('/sessions', requireAuth, (req, res) => {
  const mine = security.activeSessions(req.user.impersonated_by || req.user.id).map((s) => ({ ...s, current: s.id === req.user.sid }));
  res.json({ sessions: mine.map(({ id, ...rest }) => ({ id: id.slice(0, 12), ...rest })) });
});
router.post('/logout-all', requireAuth, (req, res) => {
  const uid = req.user.impersonated_by || req.user.id;
  const ended = security.endUserSessions(uid, 'signed_out_everywhere'); const devices = security.forgetDevices(uid);
  res.clearCookie('tp_token', COOKIE_OPTS); res.clearCookie(security.DEVICE_COOKIE, COOKIE_OPTS);
  audit(uid, 'logout_all_devices', 'user', uid, { sessions_ended: ended, trusted_browsers_forgotten: devices });
  res.json({ ok: true, sessions_ended: ended });
});

// Super Admin: security policy, every active session, sign a user out everywhere.
router.get('/security/policy', requireAuth, requirePasswordChanged, requireTier('super_admin'), (req, res) => {
  res.json({ policy: security.getPolicy(), email_available: security.emailCodesAvailable(), privileged_tiers: security.PRIVILEGED_TIERS, otp_modes: security.OTP_MODES, limits: security.LIMITS });
});
router.post('/security/policy/test-code', requireAuth, requirePasswordChanged, requireTier('super_admin'), async (req, res) => {
  if (!security.emailCodesAvailable()) return res.status(409).json({ error: 'E-mail is not configured on this server, so sign-in codes cannot be sent.', code: 'EMAIL_UNAVAILABLE' });
  const me = db.prepare('SELECT id, name, email FROM users WHERE id = ?').get(req.user.impersonated_by || req.user.id);
  const ch = await security.startChallenge(me, 'policy_test', req);
  if (ch.error) return res.status(ch.status).json({ error: ch.error, code: ch.code });
  res.json({ ok: true, challenge_id: ch.challengeId, email_hint: ch.emailHint });
});
router.put('/security/policy', requireAuth, requirePasswordChanged, requireTier('super_admin'), (req, res) => {
  if (req.user.impersonated_by) return res.status(403).json({ error: 'Not while viewing as another user' });
  const current = security.getPolicy();
  const n = security.normalisePolicy(req.body, current);
  if (n.error) return res.status(400).json({ error: n.error, code: n.code, field: n.field });
  const turningOn = current.otp_mode === 'off' && n.value.otp_mode !== 'off';
  if (n.value.otp_mode !== 'off' && !security.emailCodesAvailable()) return res.status(409).json({ error: 'E-mail is not configured on this server, so sign-in codes cannot be sent.', code: 'EMAIL_UNAVAILABLE' });
  if (turningOn) {
    // Switching codes on needs proof that this Super Admin receives them, so nobody is locked out.
    if (!(req.body || {}).test_challenge_id) return res.status(400).json({ error: 'Send yourself a test code first and enter it: this proves the codes reach you.', code: 'TEST_CODE_REQUIRED' });
    const v = security.verifyChallenge((req.body || {}).test_challenge_id, (req.body || {}).test_code, 'policy_test');
    if (v.error || Number(v.userId) !== Number(req.user.id)) return res.status(400).json({ error: v.error || 'Enter the test code sent to your e-mail first.', code: v.code || 'TEST_CODE_REQUIRED' });
  }
  security.savePolicy(n.value, req.user.id);
  const changed = Object.keys(n.value).filter((k) => JSON.stringify(n.value[k]) !== JSON.stringify(current[k]));
  // Turning codes on signs everyone else out, so the next sign-in asks for the code.
  let ended = 0;
  if (turningOn) ended = db.prepare("UPDATE user_sessions SET revoked_at = ?, revoked_reason = 'security_policy_changed' WHERE revoked_at IS NULL AND id <> ?").run(Date.now(), String(req.user.sid || '')).changes;
  // A shorter maximum session applies to sessions already open too (they end no later than the new limit).
  const shortened = security.applyMaximumToOpenSessions(security.getPolicy());
  audit(req.user.id, 'security_policy_updated', 'app_settings', 'security_policy', { changed, before: current, after: n.value, sessions_ended: ended, sessions_shortened: shortened });
  res.json({ policy: security.getPolicy(), sessions_ended: ended, sessions_shortened: shortened });
});
router.get('/security/sessions', requireAuth, requirePasswordChanged, requireTier('super_admin'), (req, res) => {
  res.json({ sessions: security.activeSessions().map((s) => ({ ...s, id: s.id.slice(0, 12), current: s.id === req.user.sid })) });
});
router.post('/users/:id/end-sessions', requireAuth, requirePasswordChanged, requireTier('super_admin'), (req, res) => {
  const target = db.prepare('SELECT id, name, email FROM users WHERE id = ?').get(req.params.id);
  if (!target) return res.status(404).json({ error: 'User not found' });
  const ended = security.endUserSessions(target.id, 'ended_by_admin', String(req.user.sid || '')); const devices = security.forgetDevices(target.id);
  audit(req.user.id, 'user_sessions_ended', 'user', target.id, { sessions_ended: ended, trusted_browsers_forgotten: devices });
  security.sendAlert(target, 'sessions_ended', req);
  res.json({ ok: true, sessions_ended: ended });
});

router.get('/logout-preflight', requireAuth, (req, res) => {
  const workDate = getTodayKolkataISO();
  const att = db.prepare('SELECT * FROM attendance WHERE user_id = ? AND work_date = ?').get(req.user.id, workDate);
  const isCheckedIn = Boolean(att && (att.status === 'checked_in' || att.status === 'on_break') && !att.check_out_at);
  let checkInIst = null;
  if (att && att.check_in_at) {
    try {
      checkInIst = new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
      }).format(new Date(Number(att.check_in_at))).toUpperCase();
    } catch (_) {}
  }
  const activeVisit = db.prepare(`
    SELECT v.id, v.lead_id, v.scheduled_date, v.visit_started_at, COALESCE(l.name, v.item, 'Customer Site') as customer_name
    FROM service_visits v
    LEFT JOIN leads l ON l.id = v.lead_id
    WHERE v.owner_id = ? AND v.status = 'in_progress'
    ORDER BY v.visit_started_at DESC LIMIT 1
  `).get(req.user.id);

  res.json({
    ok: true,
    checked_in: isCheckedIn,
    is_checked_in: isCheckedIn,
    requires_checkout_confirmation: isCheckedIn,
    work_date: workDate,
    check_in_at: att ? att.check_in_at : null,
    check_in_ist: checkInIst,
    worked_so_far: att ? require('../services/attendance-day').workedTime(att).label : null,
    has_active_visit: !!activeVisit,
    active_visit: activeVisit || null,
    attendance: att || null
  });
});

router.post('/logout', requireAuth, (req, res) => {
  const workDate = getTodayKolkataISO();
  const att = db.prepare('SELECT id, status, check_in_at, check_out_at FROM attendance WHERE user_id = ? AND work_date = ?').get(req.user.id, workDate);
  const stillCheckedIn = Boolean(att && (att.status === 'checked_in' || att.status === 'on_break') && !att.check_out_at);
  const logoutChoice = (req.body && req.body.logout_choice) || (stillCheckedIn ? 'without_checkout' : 'normal');
  // Hours (4 Nov 2026, services/attendance-day.js): "Going out, keep my day open" (keep_day_open; the older
  // without_checkout means the same) starts an away period that is not counted and ends at the next sign-in. An idle
  // sign-out leaves the day running; the night close ends it at the last CRM activity.
  let away = false;
  if (stillCheckedIn && !req.user.impersonated_by && ['keep_day_open', 'without_checkout'].includes(logoutChoice)) {
    away = Boolean(require('../services/attendance-day').startAway(req.user.id));
  }
  if (req.user.sid) security.endSession(req.user.sid, 'signed_out');
  res.clearCookie('tp_token', COOKIE_OPTS);
  audit(req.user.id, 'logout', 'user', req.user.id, {
    logout_choice: logoutChoice,
    still_checked_in: stillCheckedIn,
    attendance_status: att ? att.status : 'none',
    check_out_fabricated: false
  });
  res.json({
    ok: true,
    still_checked_in: stillCheckedIn,
    attendance_left_open: stillCheckedIn,
    away_started: away,
    check_out_fabricated: false,
    logout_choice: logoutChoice
  });
});

router.get('/me', requireAuth, (req, res) => {
  const row = db.prepare(`
    SELECT must_change_password, avatar_url, employee_code, role, tier, access_scope, state, branch, branch_id,
           department, designation, account_status, max_discount_pct, financial_approval_limit,
           action_permissions, mobile_access, export_allowed, mfa_required, manager_id, dealer_id,
           delegated_to_user_id, delegation_start_at, delegation_end_at, delegation_reason, availability_status, break_type
    FROM users WHERE id = ?
  `).get(req.user.id);
  const { getEffectiveDiscountPolicy, canViewConfidentialMargins } = require('../services/rbac-discount-engine');
  const effectivePolicy = getEffectiveDiscountPolicy(row || req.user);
  res.json({
    user: {
      ...req.user,
      role: row ? row.role : req.user.role,
      tier: row ? row.tier : req.user.tier,
      access_scope: row ? row.access_scope : req.user.access_scope,
      state: row ? row.state : req.user.state,
      branch: row ? row.branch : req.user.branch,
      branch_id: row && row.branch_id != null ? row.branch_id : req.user.branch_id,
      department: row?.department || req.user.department || null,
      designation: row?.designation || req.user.designation || null,
      employee_code: row?.employee_code || req.user.employee_code || null,
      avatar_url: row?.avatar_url || null,
      account_status: row?.account_status || 'active',
      // 23 Dec 2026 (Inside Sales Batch D, DEF-IS-32): the master administrator is the account designated in
      // Setup > Users (app_settings master_super_admin_user_id, Super Admin 2.1), never an e-mail address in the page.
      is_master_admin: (row ? row.tier : req.user.tier) === 'super_admin' && (() => {
        try { const m = db.prepare("SELECT value FROM app_settings WHERE key = 'master_super_admin_user_id'").get(); const id = m ? JSON.parse(m.value) : null; return id != null && Number(id) === Number(req.user.id); }
        catch (_) { return false; }
      })(),
      // 11 Dec 2026: the saved presence (Active / In Meeting / On Break ...), so the header and the call workspace show it after a reload.
      availability_status: row?.availability_status || 'Active',
      break_type: row?.break_type || null,
      max_discount_pct: row?.max_discount_pct != null ? Number(row.max_discount_pct) : null,
      effective_max_discount_pct: effectivePolicy.max_discount_pct,
      financial_approval_limit: row?.financial_approval_limit != null ? Number(row.financial_approval_limit) : null,
      can_view_margins: canViewConfidentialMargins(row || req.user),
      delegated_to_user_id: row?.delegated_to_user_id || null,
      delegation_start_at: row?.delegation_start_at || null,
      delegation_end_at: row?.delegation_end_at || null,
    },
    must_change_password: !!row?.must_change_password,
    // 5 Dec 2026 (owner decision 2): this person's own limits (privileged accounts have shorter ones) and the warning time.
    session: (() => {
      const lim = security.limitsFor(row || req.user);
      let expiresAt = null;
      try { const srow = req.user.sid ? db.prepare('SELECT expires_at FROM user_sessions WHERE id = ?').get(String(req.user.sid)) : null; expiresAt = srow ? srow.expires_at : null; } catch (_) { expiresAt = null; }
      return { idle_minutes: lim.idle_minutes, warn_minutes: lim.warn_minutes, absolute_hours: lim.absolute_hours, privileged: lim.privileged, expires_at: expiresAt };
    })(),
  });
});

// 3 Dec 2026 (owner, State Head review): the signed-in employee's own profile (read-only details for the profile page).
router.get('/my-profile', requireAuth, (req, res) => {
  const u = db.prepare(`SELECT id, name, email, employee_code, business_mobile_number AS phone, tier, role, state, branch, designation, department,
    manager_id, last_login_at, password_changed_at, created_at FROM users WHERE id = ?`).get(req.user.id);
  if (!u) return res.status(404).json({ error: 'Account not found' });
  const manager = u.manager_id ? (db.prepare('SELECT name FROM users WHERE id = ?').get(u.manager_id) || {}).name || null : null;
  let roleLabel = String(u.tier || u.role || '').replace(/_/g, ' ').replace(/\w/g, (c) => c.toUpperCase());
  try { const cat = require('../services/rbac-discount-engine').ROLE_CATALOG || []; const r = cat.find((x) => x.tier === u.tier); if (r && r.label) roleLabel = r.label; } catch (_) { /* label above */ }
  res.json({ ...u, manager_id: undefined, manager, role_label: roleLabel });
});

router.post('/change-password', requireAuth, (req, res) => {
  const current_password = req.body.current_password || req.body.currentPassword;
  const new_password = req.body.new_password || req.body.newPassword;
  if (!current_password || !new_password) return res.status(400).json({ error: 'Current and new password are required' });
  if (new_password.length < 12) return res.status(400).json({ error: 'New password must contain at least 12 characters' });
  if (!/[A-Za-z]/.test(new_password) || !/\d/.test(new_password)) return res.status(400).json({ error: 'Use letters and at least one number in the new password' });
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!user || !bcrypt.compareSync(current_password, user.password_hash)) return res.status(400).json({ error: 'Current password is incorrect' });
  if (bcrypt.compareSync(new_password, user.password_hash)) return res.status(400).json({ error: 'Choose a password different from the temporary password' });
  const wasPendingActivation = !!user.must_change_password;
  const changedAt = Date.now();
  db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0, password_changed_at = ?, failed_login_attempts = 0, lockout_until = NULL WHERE id = ?').run(bcrypt.hashSync(new_password, 10), changedAt, user.id);
  audit(user.id, 'password_changed', 'user', user.id);
  security.endUserSessions(user.id, 'password_changed', req.user.sid || null);
  security.sendAlert(user, 'password_changed', req);
  // Every other session (other devices, a stolen cookie) is now revoked; this one continues with a fresh token.
  { const { iat, exp, ...claims } = req.user; res.cookie('tp_token', jwt.sign({ ...claims, pcv: changedAt }, SECRET, { expiresIn: '7d' }), COOKIE_OPTS); }
  if (wasPendingActivation) {
    audit(user.id, 'account_activated', 'user', user.id, { method: 'temporary_password_change' });
  }
  res.json({ ok: true, account_activated: wasPendingActivation });
});

const USER_SELECT_COLS = `
  id, name, email, employee_code, role, tier, access_scope, state, branch, branch_id,
  department, designation, assigned_cities, assigned_products, manager_id, dealer_id,
  max_discount_pct, financial_approval_limit, action_permissions, mobile_access,
  export_allowed, mfa_required, account_status,
  delegated_to_user_id, delegation_start_at, delegation_end_at, delegation_reason,
  is_active, must_change_password, last_login_at, created_at, base_city, languages
`;

// Admin / CRM-Admin / HR-Admin user directory and account management.
router.get('/users',
  requireAuth,
  requirePasswordChanged,
  requireTier('super_admin', 'crm_admin', 'hr_admin'),
  requireModulePermission('user_role_management', 'V'),
  (req, res) => {
  const rows = db.prepare(`SELECT ${USER_SELECT_COLS} FROM users ORDER BY name COLLATE NOCASE`).all();
  res.json(rows);
});

// Sales Engineer coverage is a separate, validated Super Admin setting. Keeping it separate
// from user profile edits prevents older forms from silently rewriting structured territory.
router.get('/users/:id/sales-coverage', requireAuth, requirePasswordChanged, requireTier('super_admin'), (req, res) => {
  const coverage = require('../services/sales-engineer-coverage');
  const user = db.prepare('SELECT id,name,tier,is_active,availability_status FROM users WHERE id=?').get(req.params.id);
  if (!user || user.tier !== 'sales_engineer') return res.status(404).json({ error: 'Sales Engineer not found' });
  try { res.json({ employee: user, coverage: coverage.get(user.id), options: coverage.options() }); }
  catch (err) { res.status(500).json({ error: 'Could not load Sales Engineer coverage.' }); }
});

router.get('/sales-engineer-coverage-options', requireAuth, requirePasswordChanged, requireTier('super_admin'), (req, res) => {
  try { res.json(require('../services/sales-engineer-coverage').options()); }
  catch (_) { res.status(500).json({ error: 'Could not load state, city and product choices.' }); }
});

router.put('/users/:id/sales-coverage', requireAuth, requirePasswordChanged, requireTier('super_admin'), (req, res) => {
  const coverage = require('../services/sales-engineer-coverage');
  const user = db.prepare('SELECT id,name,tier FROM users WHERE id=?').get(req.params.id);
  if (!user || user.tier !== 'sales_engineer') return res.status(404).json({ error: 'Sales Engineer not found' });
  try {
    let headerReason = ''; try { headerReason = decodeURIComponent(req.get('X-Change-Reason') || ''); } catch (_) { headerReason = req.get('X-Change-Reason') || ''; }
    const changeReason = String((req.body && req.body.reason) || headerReason || '').replace(/[<>]/g, '').trim().slice(0, 500);
    const saved = coverage.validateAndSave(user.id, { ...(req.body || {}), reason: changeReason });
    audit(req.user.id, 'sales_engineer_coverage_changed', 'user', user.id, {
      employee_name: user.name, previous: saved.before, new: saved.after, reason: changeReason || null,
    });
    res.json({ ok: true, coverage: saved.after, message: 'Coverage saved. New assignments will use these state, city and product rules.' });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message || 'Coverage could not be saved.' });
  }
});

router.post('/users',
  requireAuth,
  requirePasswordChanged,
  requireTier('super_admin', 'crm_admin'),
  requireModulePermission('user_role_management', 'C'),
  (req, res) => {
  const { name, email, password, employee_code, department, designation } = req.body;
  if (!name || !email || !password) return res.status(400).json({ error: 'Name, email and password are required' });
  if (req.user.tier === 'crm_admin' && (req.body.tier === 'super_admin' || req.body.role === 'admin')) {
    return res.status(403).json({ error: 'CRM / IT Administrator cannot provision Super Admin accounts' });
  }
  const cleanEmail = String(email).trim().toLowerCase();
  if (db.prepare('SELECT id FROM users WHERE LOWER(TRIM(email)) = ?').get(cleanEmail)) {
    return res.status(409).json({ error: 'An account with that email already exists' });
  }
  let finalEmpCode = employee_code ? String(employee_code).trim().toUpperCase() : null;
  if (finalEmpCode) {
    if (db.prepare('SELECT id FROM users WHERE UPPER(TRIM(employee_code)) = ?').get(finalEmpCode)) {
      return res.status(409).json({ error: 'An account with that employee code already exists' });
    }
  } else {
    finalEmpCode = nextStableEmployeeCode();
  }
  const resolved = resolveUserFields(req.body, null);
  if (!resolved.ok) return res.status(400).json({ error: resolved.error });
  const { role, tier, access_scope, state, branch } = resolved.fields;
  const branchId = resolveBranchIdForStateOrBranch(state, branch, req.body.branch_id || null);
  const assignedCities = resolveAssignedCities(req.body, null);
  const assignedProducts = resolveAssignedProducts(req.body, null);
  const maxDiscountPct = (req.user.tier === 'super_admin' && req.body.max_discount_pct !== undefined && req.body.max_discount_pct !== null && req.body.max_discount_pct !== '')
    ? Math.max(0, Math.min(100, parseFloat(req.body.max_discount_pct)))
    : null;
  const finLimit = (req.user.tier === 'super_admin' && req.body.financial_approval_limit !== undefined && req.body.financial_approval_limit !== null && req.body.financial_approval_limit !== '')
    ? Math.max(0, parseFloat(req.body.financial_approval_limit))
    : null;
  const actionPerms = req.body.action_permissions
    ? (typeof req.body.action_permissions === 'string' ? req.body.action_permissions : JSON.stringify(req.body.action_permissions))
    : null;
  const mobileAccess = req.body.mobile_access === undefined ? 1 : (req.body.mobile_access ? 1 : 0);
  const exportAllowed = req.body.export_allowed === undefined || req.body.export_allowed === null ? null : (req.body.export_allowed ? 1 : 0);
  const mfaRequired = req.body.mfa_required ? 1 : 0;
  const managerId = req.body.manager_id ? Number(req.body.manager_id) : null;
  const dealerId = req.body.dealer_id ? String(req.body.dealer_id).trim() : null;

  const info = db.prepare(`
    INSERT INTO users (
      name, email, employee_code, password_hash, role, tier, access_scope, state, branch, branch_id,
      department, designation, assigned_cities, assigned_products, manager_id, dealer_id,
      max_discount_pct, financial_approval_limit, action_permissions, mobile_access, export_allowed, mfa_required,
      account_status, is_active, must_change_password, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 1, 1, ?)
  `).run(
    name.trim(), cleanEmail, finalEmpCode, bcrypt.hashSync(password, 10),
    role, tier, access_scope, state, branch, branchId,
    department ? String(department).trim() : null,
    designation ? String(designation).trim() : null,
    assignedCities, assignedProducts, managerId, dealerId,
    maxDiscountPct, finLimit, actionPerms, mobileAccess, exportAllowed, mfaRequired,
    Date.now()
  );
  saveBaseCity(info.lastInsertRowid, req.body); saveLanguages(info.lastInsertRowid, req.body);
  audit(req.user.id, 'created', 'user', info.lastInsertRowid, { name: name.trim(), email: cleanEmail, employee_code: finalEmpCode, role, tier, access_scope, state, branch, max_discount_pct: maxDiscountPct });
  res.status(201).json(db.prepare(`SELECT ${USER_SELECT_COLS} FROM users WHERE id = ?`).get(info.lastInsertRowid));
});

// Base city / PIN code of a field person (20 Nov 2026, nearest-salesman assignment). Optional; blank clears it.
function saveBaseCity(userId, body) {
  if (!body || body.base_city === undefined) return;
  const v = String(body.base_city || '').trim().replace(/[<>]/g, '').slice(0, 80);
  db.prepare('UPDATE users SET base_city = ? WHERE id = ?').run(v || null, userId);
}
// Languages the person speaks (30 Nov 2026): known names only (config/languages.js); blank clears them.
function saveLanguages(userId, body) {
  if (!body || body.languages === undefined) return;
  const list = require('../config/languages').normalizeLanguages(body.languages);
  db.prepare('UPDATE users SET languages = ? WHERE id = ?').run(list.length ? list.join(', ') : null, userId);
}

router.patch('/users/:id',
  requireAuth,
  requirePasswordChanged,
  requireTier('super_admin', 'crm_admin'),
  requireModulePermission('user_role_management', 'E'),
  (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  if (req.user.tier === 'crm_admin' && (user.tier === 'super_admin' || req.body.tier === 'super_admin' || req.body.role === 'admin')) {
    return res.status(403).json({ error: 'CRM / IT Administrator cannot modify Super Admin accounts' });
  }
  if (req.body.email !== undefined) {
    const cleanEmail = String(req.body.email).trim().toLowerCase();
    const dupEmail = db.prepare('SELECT id FROM users WHERE LOWER(TRIM(email)) = ? AND id != ?').get(cleanEmail, user.id);
    if (dupEmail) return res.status(409).json({ error: 'An account with that email already exists' });
  }
  let finalEmpCode = user.employee_code;
  if (req.body.employee_code !== undefined && String(req.body.employee_code).trim() !== '') {
    finalEmpCode = String(req.body.employee_code).trim().toUpperCase();
    const dupCode = db.prepare('SELECT id FROM users WHERE UPPER(TRIM(employee_code)) = ? AND id != ?').get(finalEmpCode, user.id);
    if (dupCode) return res.status(409).json({ error: 'An account with that employee code already exists' });
  }
  const resolved = resolveUserFields(req.body, user);
  if (!resolved.ok) return res.status(400).json({ error: resolved.error });
  const { role, tier, access_scope, state, branch } = resolved.fields;
  const branchId = resolveBranchIdForStateOrBranch(state, branch, req.body.branch_id !== undefined ? req.body.branch_id : user.branch_id);
  const assignedCities = resolveAssignedCities(req.body, user);
  const assignedProducts = resolveAssignedProducts(req.body, user);
  const { name, password, is_active, account_status, department, designation } = req.body;

  let active = is_active === undefined ? user.is_active : (is_active ? 1 : 0);
  let finalStatus = account_status || (active ? 'active' : 'deactivated');
  if (account_status === 'suspended' || account_status === 'deactivated') {
    active = 0;
  } else if (account_status === 'active' && is_active === undefined) {
    active = 1;
  }
  if (!active && finalStatus === 'active') finalStatus = 'deactivated';

  if (user.id === req.user.id && (!active || finalStatus !== 'active')) {
    return res.status(400).json({ error: 'You cannot deactivate or suspend your own account' });
  }

  const removesActiveSuperAdmin = user.tier === 'super_admin' &&
    (tier !== 'super_admin' || role !== 'admin' || !active || finalStatus !== 'active');
  if (removesActiveSuperAdmin) {
    const otherActiveAdmins = db.prepare(`
      SELECT COUNT(*) AS count FROM users
      WHERE tier = 'super_admin' AND is_active = 1
        AND COALESCE(account_status, 'active') NOT IN ('suspended', 'deactivated')
        AND id != ?
    `).get(user.id).count;
    if (otherActiveAdmins === 0) {
      return res.status(409).json({
        error: 'At least one active Super Admin account must remain. Create or activate another Super Admin before changing this account.',
      });
    }
  }
  const finalEmail = req.body.email !== undefined ? String(req.body.email).trim().toLowerCase() : user.email;

  const maxDiscountPct = req.body.max_discount_pct !== undefined
    ? (req.user.tier === 'super_admin'
      ? (req.body.max_discount_pct === null || req.body.max_discount_pct === '' ? null : Math.max(0, Math.min(100, parseFloat(req.body.max_discount_pct))))
      : user.max_discount_pct)
    : user.max_discount_pct;
  const finLimit = req.body.financial_approval_limit !== undefined
    ? (req.user.tier === 'super_admin'
      ? (req.body.financial_approval_limit === null || req.body.financial_approval_limit === '' ? null : Math.max(0, parseFloat(req.body.financial_approval_limit)))
      : user.financial_approval_limit)
    : user.financial_approval_limit;
  const actionPerms = req.body.action_permissions !== undefined
    ? (req.body.action_permissions ? (typeof req.body.action_permissions === 'string' ? req.body.action_permissions : JSON.stringify(req.body.action_permissions)) : null)
    : user.action_permissions;
  const mobileAccess = req.body.mobile_access === undefined ? (user.mobile_access ?? 1) : (req.body.mobile_access ? 1 : 0);
  const exportAllowed = req.body.export_allowed === undefined
    ? (user.export_allowed ?? null)
    : (req.body.export_allowed === null ? null : (req.body.export_allowed ? 1 : 0));
  const mfaRequired = req.body.mfa_required === undefined ? (user.mfa_required ?? 0) : (req.body.mfa_required ? 1 : 0);
  const managerId = req.body.manager_id === undefined ? user.manager_id : (req.body.manager_id ? Number(req.body.manager_id) : null);
  const dealerId = req.body.dealer_id === undefined ? user.dealer_id : (req.body.dealer_id ? String(req.body.dealer_id).trim() : null);
  const finalDept = department === undefined ? user.department : (department ? String(department).trim() : null);
  const finalDesig = designation === undefined ? user.designation : (designation ? String(designation).trim() : null);

  db.prepare(`
    UPDATE users SET
      name = ?, email = ?, employee_code = ?, role = ?, tier = ?, access_scope = ?,
      state = ?, branch = ?, branch_id = ?, department = ?, designation = ?,
      assigned_cities = ?, assigned_products = ?, manager_id = ?, dealer_id = ?,
      max_discount_pct = ?, financial_approval_limit = ?, action_permissions = ?,
      mobile_access = ?, export_allowed = ?, mfa_required = ?, account_status = ?,
      is_active = ?, must_change_password = ?, password_hash = ?
    WHERE id = ?
  `).run(
    name === undefined ? user.name : name.trim(), finalEmail, finalEmpCode, role, tier, access_scope,
    state, branch, branchId, finalDept, finalDesig,
    assignedCities, assignedProducts, managerId, dealerId,
    maxDiscountPct, finLimit, actionPerms,
    mobileAccess, exportAllowed, mfaRequired, finalStatus,
    active, password ? 1 : user.must_change_password, password ? bcrypt.hashSync(password, 10) : user.password_hash, user.id
  );
  if (password) {
    db.prepare('UPDATE users SET password_changed_at = ?, failed_login_attempts = 0, lockout_until = NULL WHERE id = ?').run(Date.now(), user.id);
    security.endUserSessions(user.id, 'password_reset_by_admin'); security.forgetDevices(user.id);
  }
  saveBaseCity(user.id, req.body); saveLanguages(user.id, req.body);

  // Super Admin 2.1 / G5: "all sensitive changes must be logged" - one entry with before / after for every
  // access, authority or control setting that changed (never the password or its hash).
  const sensitiveAfter = {
    financial_approval_limit: finLimit, max_discount_pct: maxDiscountPct, action_permissions: actionPerms,
    export_allowed: exportAllowed, mfa_required: mfaRequired, mobile_access: mobileAccess,
    manager_id: managerId, dealer_id: dealerId, state, branch, branch_id: branchId, access_scope,
    assigned_cities: assignedCities, assigned_products: assignedProducts,
  };
  const sensitiveChanges = {};
  for (const [field, after] of Object.entries(sensitiveAfter)) {
    const before = user[field] === undefined ? null : user[field];
    const norm = (v) => (v === undefined || v === '' ? null : v);
    if (String(norm(before)) !== String(norm(after))) sensitiveChanges[field] = { before: norm(before), after: norm(after) };
  }
  if (Object.keys(sensitiveChanges).length) {
    audit(req.user.id, 'access_settings_changed', 'user', user.id, { name: user.name, changes: sensitiveChanges });
  }

  if (user.role !== role || user.tier !== tier || user.access_scope !== access_scope || user.max_discount_pct !== maxDiscountPct) {
    audit(req.user.id, 'role_changed', 'user', user.id, {
      prev_role: user.role, new_role: role,
      prev_tier: user.tier, new_tier: tier,
      prev_scope: user.access_scope, new_scope: access_scope,
      prev_max_discount_pct: user.max_discount_pct, new_max_discount_pct: maxDiscountPct,
    });
  }
  // 5 Dec 2026 (owner decision 2): a new role means signing in again (Super Admin setting, on by default).
  const roleSwitched = user.role !== role || user.tier !== tier;
  let handover = null;
  if (user.is_active && !active) {
    audit(req.user.id, finalStatus === 'suspended' ? 'suspended' : 'deactivated', 'user', user.id, { name: user.name, email: finalEmail, is_active: 0, account_status: finalStatus });
    // A leaver's (deactivated) open enquiries go to their reporting manager (or the unassigned queue). A suspension is
    // temporary (6 Nov 2026): the person keeps their customers, only their sessions end now.
    if (finalStatus === 'suspended') {
      try { require('../services/security').endUserSessions(user.id, 'account_suspended'); } catch (e) { console.error('[suspend sessions]', e.message); }
    } else {
      try { handover = require('../services/leaver-handover').handOver(user.id, req.user.id); } catch (e) { console.error('[leaver hand-over]', e.message); }
    }
  } else if (!user.is_active && active) {
    audit(req.user.id, 'reactivated', 'user', user.id, { name: user.name, email: finalEmail, is_active: 1, account_status: 'active' });
  } else {
    audit(req.user.id, password ? 'password_reset' : 'updated', 'user', user.id, { name, role, tier, access_scope, is_active: active, account_status: finalStatus });
  }

  let sessionsEnded = 0;
  if (roleSwitched && security.getPolicy().relogin_on_role_change !== false) {
    sessionsEnded = security.endUserSessions(user.id, 'role_changed', Number(user.id) === Number(req.user.id) ? String(req.user.sid || '') : null);
    if (sessionsEnded) audit(req.user.id, 'sessions_ended_role_change', 'user', user.id, { sessions_ended: sessionsEnded, prev_tier: user.tier, new_tier: tier });
  }
  res.json({ ...db.prepare(`SELECT ${USER_SELECT_COLS} FROM users WHERE id = ?`).get(user.id), ...(handover ? { handover } : {}) });
});

// -- Section 5.3: Temporary Role Delegation During Leave or Absence --
router.post('/users/:id/delegate', requireAuth, requirePasswordChanged, (req, res) => {
  const targetUser = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!targetUser) return res.status(404).json({ error: 'User not found' });

  const isAdmin = req.user.tier === 'super_admin' || req.user.tier === 'crm_admin' || req.user.role === 'admin';
  const isSelfManager = req.user.id === targetUser.id && ['sales_head', 'state_head', 'branch_head', 'sales_manager', 'service_manager'].includes(req.user.tier);
  if (!isAdmin && !isSelfManager) {
    return res.status(403).json({ error: 'Only Super Admin, CRM Admin, or the manager themselves can configure temporary delegation' });
  }

  const { delegated_to_user_id, delegation_start_at, delegation_end_at, valid_from, valid_to, delegation_reason } = req.body || {};
  const delegateId = parseInt(delegated_to_user_id, 10);
  if (!delegateId || delegateId === targetUser.id) {
    return res.status(400).json({ error: 'A valid delegate user (different from the delegating user) is required' });
  }
  const delegateUser = db.prepare('SELECT id, name, tier, is_active FROM users WHERE id = ?').get(delegateId);
  if (!delegateUser || !delegateUser.is_active) {
    return res.status(400).json({ error: 'Delegate user must be an active employee account' });
  }

  const rawStart = delegation_start_at || valid_from;
  const rawEnd = delegation_end_at || valid_to;
  const startTs = rawStart ? (Number.isFinite(Number(rawStart)) ? Number(rawStart) : new Date(rawStart).getTime()) : Date.now();
  const endTs = rawEnd ? (Number.isFinite(Number(rawEnd)) ? Number(rawEnd) : new Date(rawEnd).getTime()) : (Date.now() + 7 * 86400000);
  if (!Number.isFinite(startTs) || !Number.isFinite(endTs) || endTs <= startTs) {
    return res.status(400).json({ error: 'delegation_end_at must be a valid timestamp after delegation_start_at' });
  }

  db.prepare(`
    UPDATE users SET delegated_to_user_id = ?, delegation_start_at = ?, delegation_end_at = ?, delegation_reason = ?
    WHERE id = ?
  `).run(delegateUser.id, startTs, endTs, delegation_reason ? String(delegation_reason).trim() : 'Temporary leave/absence delegation', targetUser.id);

  audit(req.user.id, 'temporary_delegation_assigned', 'user', targetUser.id, {
    delegated_from: targetUser.name,
    delegated_to_user_id: delegateUser.id,
    delegated_to_name: delegateUser.name,
    delegation_start_at: startTs,
    delegation_end_at: endTs,
    delegation_reason: delegation_reason || null,
  });

  res.json(db.prepare(`SELECT ${USER_SELECT_COLS} FROM users WHERE id = ?`).get(targetUser.id));
});

router.delete('/users/:id/delegate', requireAuth, requirePasswordChanged, (req, res) => {
  const targetUser = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!targetUser) return res.status(404).json({ error: 'User not found' });

  const isAdmin = req.user.tier === 'super_admin' || req.user.tier === 'crm_admin' || req.user.role === 'admin';
  const isSelf = req.user.id === targetUser.id;
  if (!isAdmin && !isSelf) {
    return res.status(403).json({ error: 'Not authorized to revoke this delegation' });
  }

  db.prepare(`
    UPDATE users SET delegated_to_user_id = NULL, delegation_start_at = NULL, delegation_end_at = NULL, delegation_reason = NULL
    WHERE id = ?
  `).run(targetUser.id);

  audit(req.user.id, 'temporary_delegation_revoked', 'user', targetUser.id, {
    previous_delegate_id: targetUser.delegated_to_user_id,
  });

  res.json(db.prepare(`SELECT ${USER_SELECT_COLS} FROM users WHERE id = ?`).get(targetUser.id));
});

// -- State team management (state_head-scoped subset of the admin user routes above) --
const STATE_TEAM_TIERS = ['sales_engineer', 'service_engineer', 'branch_head', 'sales_manager'];
const STATE_HEAD_ALLOWED_SCOPES = ['self_leads_only', 'state_wise', 'branch_wise'];

router.post('/users/state-team', requireAuth, requirePasswordChanged, requireTier('state_head', 'super_admin'), (req, res) => {
  const body = { ...req.body };
  if (!STATE_TEAM_TIERS.includes(body.tier)) {
    return res.status(400).json({ error: 'tier must be one of: ' + STATE_TEAM_TIERS.join(', ') });
  }
  if (req.user.tier === 'state_head') {
    if (body.state && canonicalState(body.state) !== req.user.state) {
      return res.status(400).json({ error: 'You can only add team members in your own state' });
    }
    body.state = req.user.state;
    if (body.access_scope !== undefined && !STATE_HEAD_ALLOWED_SCOPES.includes(body.access_scope)) {
      return res.status(403).json({ error: 'A State Head cannot grant an access scope broader than their own state' });
    }
  }
  const { name, email, password, employee_code } = body;
  if (!name || !email || !password) return res.status(400).json({ error: 'Name, email and password are required' });
  const cleanEmail = String(email).trim().toLowerCase();
  if (db.prepare('SELECT id FROM users WHERE LOWER(TRIM(email)) = ?').get(cleanEmail)) {
    return res.status(409).json({ error: 'An account with that email already exists' });
  }
  let finalEmpCode = employee_code ? String(employee_code).trim().toUpperCase() : null;
  if (finalEmpCode) {
    if (db.prepare('SELECT id FROM users WHERE UPPER(TRIM(employee_code)) = ?').get(finalEmpCode)) {
      return res.status(409).json({ error: 'An account with that employee code already exists' });
    }
  } else {
    finalEmpCode = nextStableEmployeeCode();
  }

  const resolved = resolveUserFields(body, null);
  if (!resolved.ok) return res.status(400).json({ error: resolved.error });
  const { role, tier, access_scope, state, branch } = resolved.fields;
  const branchId = resolveBranchIdForStateOrBranch(state, branch, body.branch_id || null);
  const assignedCities = resolveAssignedCities(body, null);
  const assignedProducts = resolveAssignedProducts(body, null);
  let managerId = null;
  if (body.manager_id) {
    const mgr = db.prepare("SELECT id, state FROM users WHERE id = ? AND tier = 'sales_manager' AND is_active = 1").get(body.manager_id);
    if (!mgr || mgr.state !== state) return res.status(400).json({ error: 'manager_id must be an active Sales Manager in the same state' });
    managerId = mgr.id;
  }
  const info = db.prepare(`
    INSERT INTO users (name, email, employee_code, password_hash, role, tier, access_scope, state, branch, branch_id, assigned_cities, assigned_products, manager_id, is_active, must_change_password, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?)
  `).run(name.trim(), cleanEmail, finalEmpCode, bcrypt.hashSync(password, 10), role, tier, access_scope, state, branch, branchId, assignedCities, assignedProducts, managerId, Date.now());
  saveBaseCity(info.lastInsertRowid, req.body); saveLanguages(info.lastInsertRowid, req.body);
  audit(req.user.id, 'created', 'user', info.lastInsertRowid, { name: name.trim(), email: cleanEmail, employee_code: finalEmpCode, tier, access_scope, manager_id: managerId, via: 'state-team' });
  res.status(201).json(db.prepare('SELECT id, name, email, employee_code, role, tier, access_scope, state, branch, branch_id, assigned_cities, assigned_products, manager_id, is_active, must_change_password, last_login_at, created_at FROM users WHERE id = ?').get(info.lastInsertRowid));
});

router.patch('/users/state-team/:id', requireAuth, requirePasswordChanged, requireTier('state_head', 'super_admin'), (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!user) return res.status(404).json({ error: 'User not found' });

  if (req.user.tier === 'state_head') {
    if (user.state !== req.user.state) return res.status(403).json({ error: 'You can only edit team members in your own state' });
    // 10 Dec 2026 (owner: State Head must not manage Inside Sales or other teams): a State Head edits only people who are
    // already in a state-team role. Before this, an Inside Sales (or other) account in the same state could be re-tiered
    // to a Sales Engineer here, because only the requested tier was checked.
    if (!STATE_TEAM_TIERS.includes(user.tier)) return res.status(403).json({ error: 'You can only edit Sales Engineers, Service Engineers, Branch Heads and Sales Managers in your state' });
    if (req.body.state !== undefined && canonicalState(req.body.state) !== req.user.state) {
      return res.status(400).json({ error: 'You cannot move a team member to another state' });
    }
    if (req.body.access_scope !== undefined && !STATE_HEAD_ALLOWED_SCOPES.includes(req.body.access_scope)) {
      return res.status(403).json({ error: 'A State Head cannot grant an access scope broader than their own state' });
    }
  }
  const requestedTier = req.body.tier === undefined ? user.tier : req.body.tier;
  if (!STATE_TEAM_TIERS.includes(requestedTier)) {
    return res.status(400).json({ error: 'tier must be one of: ' + STATE_TEAM_TIERS.join(', ') });
  }

  const resolved = resolveUserFields(req.body, user);
  if (!resolved.ok) return res.status(400).json({ error: resolved.error });
  const { role, tier, access_scope, state, branch } = resolved.fields;
  const branchId = resolveBranchIdForStateOrBranch(state, branch, user.branch_id);
  const assignedCities = resolveAssignedCities(req.body, user);
  const assignedProducts = resolveAssignedProducts(req.body, user);
  const { name, password, is_active } = req.body;
  const active = is_active === undefined ? user.is_active : (is_active ? 1 : 0);
  if (user.id === req.user.id && !active) return res.status(400).json({ error: 'You cannot deactivate your own account' });

  let managerId = user.manager_id;
  if (req.body.manager_id !== undefined) {
    if (!req.body.manager_id) managerId = null;
    else {
      const mgr = db.prepare("SELECT id, state FROM users WHERE id = ? AND tier = 'sales_manager' AND is_active = 1").get(req.body.manager_id);
      if (!mgr || mgr.state !== state) return res.status(400).json({ error: 'manager_id must be an active Sales Manager in the same state' });
      managerId = mgr.id;
    }
  }

  db.prepare(`UPDATE users SET name = ?, role = ?, tier = ?, access_scope = ?, state = ?, branch = ?, branch_id = ?, assigned_cities = ?, assigned_products = ?, manager_id = ?, is_active = ?, must_change_password = ?, password_hash = ? WHERE id = ?`).run(
    name === undefined ? user.name : name.trim(), role, tier, access_scope, state, branch, branchId, assignedCities, assignedProducts, managerId,
    active, password ? 1 : user.must_change_password, password ? bcrypt.hashSync(password, 10) : user.password_hash, user.id,
  );
  if (user.role !== role || user.tier !== tier || user.access_scope !== access_scope) {
    audit(req.user.id, 'role_changed', 'user', user.id, { prev_tier: user.tier, new_tier: tier, prev_scope: user.access_scope, new_scope: access_scope, via: 'state-team' });
  }
  if ((user.role !== role || user.tier !== tier) && security.getPolicy().relogin_on_role_change !== false) {
    const n = security.endUserSessions(user.id, 'role_changed');
    if (n) audit(req.user.id, 'sessions_ended_role_change', 'user', user.id, { sessions_ended: n, prev_tier: user.tier, new_tier: tier, via: 'state-team' });
  }
  let handover = null;
  if (user.is_active && !active) {
    audit(req.user.id, 'deactivated', 'user', user.id, { name: user.name, is_active: 0, via: 'state-team' });
    // Gap fix (17 Nov 2026): a leaver deactivated from the State team screen kept their open enquiries (only the main
    // Users screen handed them over). The same hand-over now runs here: reporting manager, else the unassigned queue.
    try { handover = require('../services/leaver-handover').handOver(user.id, req.user.id); } catch (e) { console.error('[leaver hand-over]', e.message); }
  } else if (!user.is_active && active) {
    audit(req.user.id, 'reactivated', 'user', user.id, { name: user.name, is_active: 1, via: 'state-team' });
  } else {
    saveBaseCity(user.id, req.body); saveLanguages(user.id, req.body);
    audit(req.user.id, password ? 'password_reset' : 'updated', 'user', user.id, { name, tier, access_scope, is_active: active, manager_id: managerId, via: 'state-team' });
  }
  res.json({ ...db.prepare('SELECT id, name, email, employee_code, role, tier, access_scope, state, branch, branch_id, assigned_cities, assigned_products, manager_id, is_active, must_change_password, last_login_at, created_at FROM users WHERE id = ?').get(user.id), ...(handover ? { handover } : {}) });
});

// -- View as (impersonation) --
const IMPERSONATION_MAX_SECONDS = 60 * 60; // a view-as session lasts at most 1 hour
// Signs a token for the target user with one extra claim (impersonated_by), using the same
// signing/cookie pattern as /login. A super admin can act as any non-admin staff account for
// support/debugging; the switch and the return are both audit-logged.
router.post('/users/:id/impersonate', requireAuth, requirePasswordChanged, requireAdmin, requireTier('super_admin'), (req, res) => {
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!target) return res.status(404).json({ error: 'User not found' });
  if (target.role === 'admin') return res.status(400).json({ error: 'Cannot impersonate another admin account' });
  if (!target.is_active) return res.status(400).json({ error: 'Cannot impersonate a deactivated account' });

  // Session security (23 Oct): the view-as session is short (at most IMPERSONATION_MAX_SECONDS) and never outlives
  // the administrator's own session. It records that session's expiry, issue time and MFA state so exit can restore
  // exactly that session - not mint a fresh 7-day Super Admin session.
  const nowSec = Math.floor(Date.now() / 1000);
  const adminExp = Number(req.user.exp) || 0;
  if (!adminExp || adminExp <= nowSec) return res.status(401).json({ error: 'Your session has ended. Please sign in again.', code: 'SESSION_EXPIRED' });
  const exp = Math.min(adminExp, nowSec + IMPERSONATION_MAX_SECONDS);
  const user = {
    id: target.id, name: target.name, role: target.role,
    tier: target.tier, access_scope: target.access_scope, state: target.state, branch: target.branch,
    impersonated_by: req.user.id,
  };
  const token = jwt.sign({
    ...user,
    admin_session_exp: adminExp,
    admin_session_iat: Number(req.user.iat) || nowSec,
    ...(req.user.mfa_verified ? { admin_mfa_verified: true } : {}),
    ...(req.user.sid ? { sid: req.user.sid } : {}),
    exp,
  }, SECRET);
  res.cookie('tp_token', token, { ...COOKIE_OPTS, maxAge: (exp - nowSec) * 1000 });
  audit(req.user.id, 'impersonation_started', 'user', target.id, { admin_name: req.user.name, expires_at: exp * 1000 });
  res.json({ user, must_change_password: !!target.must_change_password, expires_at: exp * 1000 });
});

router.post('/exit-impersonation', requireAuth, (req, res) => {
  const adminId = req.user.impersonated_by;
  if (!adminId) return res.status(400).json({ error: 'Not currently viewing as another user' });
  // Exit restores the administrator's ORIGINAL session (same expiry, issue time and MFA state). It is refused - and
  // the cookie cleared, so the person signs in again - when that session has ended or was never recorded (tokens
  // issued before this fix), the password changed since, or the account is no longer an active Super Admin.
  const refuse = (reason) => {
    res.clearCookie('tp_token', COOKIE_OPTS);
    audit(adminId, 'impersonation_exit_refused', 'user', req.user.id, { reason });
    return res.status(401).json({ error: 'Your administrator session has ended. Please sign in again.', code: 'ADMIN_SESSION_ENDED' });
  };
  const nowSec = Math.floor(Date.now() / 1000);
  const adminExp = Number(req.user.admin_session_exp) || 0;
  const adminIat = Number(req.user.admin_session_iat) || 0;
  if (!adminExp || !adminIat) return refuse('original session not recorded');
  if (adminExp <= nowSec) return refuse('original session expired');
  const admin = db.prepare('SELECT * FROM users WHERE id = ?').get(adminId);
  if (!admin || !admin.is_active || ['suspended', 'deactivated', 'invited'].includes(admin.account_status)) return refuse('administrator account inactive');
  if (admin.tier !== 'super_admin' || admin.role !== 'admin') return refuse('administrator no longer a Super Admin');
  if (admin.password_changed_at && adminIat < Math.floor(Number(admin.password_changed_at) / 1000)) return refuse('administrator password changed');

  const user = {
    id: admin.id, name: admin.name, role: admin.role,
    tier: admin.tier, access_scope: admin.access_scope, state: admin.state, branch: admin.branch,
  };
  const token = jwt.sign({ ...user, ...(req.user.admin_mfa_verified ? { mfa_verified: true } : {}), ...(req.user.sid ? { sid: req.user.sid } : {}), iat: adminIat, exp: adminExp }, SECRET);
  res.cookie('tp_token', token, { ...COOKIE_OPTS, maxAge: (adminExp - nowSec) * 1000 });
  audit(admin.id, 'impersonation_ended', 'user', req.user.id, { returned_from: req.user.name });
  res.json({ user, must_change_password: !!admin.must_change_password });
});

router.get('/audit-logs', requireAuth, requirePasswordChanged, requireAdmin, requireTier('super_admin'), (req, res) => {
  res.json(db.prepare(`
    SELECT a.*, u.name AS actor_name FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
    ORDER BY a.created_at DESC LIMIT 100
  `).all());
});

module.exports = router;
module.exports.audit = audit;
