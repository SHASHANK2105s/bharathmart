const jwt = require('jsonwebtoken');

const INSECURE_FALLBACK_SECRETS = new Set([
  'technopac-dev-secret-change-me',
  'technopac-webhook-dev-secret-change-me',
  'technopac-crm-secret-key-2026',
  'replace-with-a-strong-random-32-byte-secret',
  'your-secret-key',
  'your-jwt-secret',
  'change-me',
  'changeme',
  'placeholder',
  'secret',
]);

function resolveJwtSecret() {
  const envSecret = process.env.JWT_SECRET ? String(process.env.JWT_SECRET).trim() : '';
  if (process.env.NODE_ENV === 'production') {
    if (!envSecret || envSecret.length < 16 || INSECURE_FALLBACK_SECRETS.has(envSecret)) {
      console.error('[FATAL] Missing or insecure JWT_SECRET in production environment. Refusing to start.');
      process.exit(1);
    }
    return envSecret;
  }
  return envSecret || 'technopac-dev-secret-change-me';
}

const SECRET = resolveJwtSecret();

// Fine-grained role tiers (User Access & Roles).
const TIERS = [
  'super_admin', 'crm_admin', 'sales_head', 'sales_director', 'state_head', 'branch_head',
  'sales_manager', 'sales_engineer', 'sales_opportunity', 'inside_sales', 'service_manager',
  'service_engineer', 'support', 'amc_coordinator', 'production',
  'purchase_stores', 'accounts', 'marketing_manager', 'sub_marketer',
  'hr_admin', 'management_viewer', 'dealer', 'dealer_partner',
];
const ACCESS_SCOPES = ['all_india', 'state_wise', 'branch_wise', 'team_wise', 'self_leads_only'];

const DEFAULT_TIER_BY_ROLE = {
  admin: { tier: 'super_admin', access_scope: 'all_india' },
  staff: { tier: 'sales_engineer', access_scope: 'self_leads_only' },
};

function isMobileClientRequest(req) {
  if (!req || !req.headers) return false;
  const clientPlatform = String(req.headers['x-client-platform'] || req.headers['x-app-platform'] || '').toLowerCase();
  if (clientPlatform === 'mobile' || clientPlatform === 'android' || clientPlatform === 'ios') return true;
  const ua = String(req.headers['user-agent'] || '');
  return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|\bMobile\b/i.test(ua);
}

// Dealer logins (24 Oct 2026): a dealer user must be linked to a dealership that is active. A pending, suspended or
// inactive dealership (or a login with none) cannot sign in, and an open session ends on the next request.
const DEALER_TIERS = ['dealer', 'dealer_partner'];
function dealerAccessBlock(row) {
  if (!row || !DEALER_TIERS.includes(row.tier)) return null;
  const db = require('../db');
  const d = row.dealer_id ? db.prepare('SELECT status FROM dealers WHERE id = ?').get(row.dealer_id) : null;
  if (!d) return { code: 'DEALER_NOT_LINKED', error: 'This dealer login is not linked to a dealership. Contact your Technopac sales manager.' };
  if (d.status !== 'active') return { code: 'DEALER_INACTIVE', error: `Your dealership is ${d.status}. Sign-in is paused until it is active again; contact your Technopac sales manager.` };
  return null;
}

function requireAuth(req, res, next) {
  const token = req.cookies && req.cookies.tp_token;
  if (!token) return res.status(401).json({ error: 'Not signed in' });
  try {
    const decoded = jwt.verify(token, SECRET);
    // Server session (3 Nov 2026, services/security.js): the token names its session, which ends on sign-out, after
    // the idle limit, at the absolute limit or when an administrator ends it. A token without one (issued before
    // server sessions) is refused, except tokens made directly by the automated test suites (NODE_ENV=test).
    if (decoded.sid) {
      const chk = require('../services/security').checkSession(decoded.sid, decoded.impersonated_by || decoded.id);
      if (!chk.ok) { res.clearCookie('tp_token'); return res.status(401).json({ error: chk.error, code: chk.code }); }
    } else if (process.env.NODE_ENV !== 'test') {
      res.clearCookie('tp_token');
      return res.status(401).json({ error: 'Please sign in again.', code: 'SESSION_UPGRADE' });
    }
    const db = require('../db');
    const row = db.prepare(`
      SELECT id, name, email, role, tier, designation, access_scope, state, branch, branch_id,
             is_active, account_status, must_change_password, employee_code,
             max_discount_pct, financial_approval_limit, action_permissions,
             mobile_access, export_allowed, mfa_required, manager_id, dealer_id,
             delegated_to_user_id, delegation_start_at, delegation_end_at,
             password_changed_at
      FROM users WHERE id = ?
    `).get(decoded.id);
    const isExitImpersonation = Boolean(decoded.impersonated_by && req.originalUrl && req.originalUrl.includes('/exit-impersonation'));

    // Session Revocation: Invalidate sessions issued strictly prior to the last password change / reset
    if (!isExitImpersonation && row && row.password_changed_at) {
      // Tokens issued since 25 Oct carry pcv (the password-change time they were issued for): exact, so a token from
      // the same second as the change is still revoked. Older tokens fall back to their issue time.
      const pwdChangedSec = Math.floor(row.password_changed_at / 1000);
      const revoked = decoded.pcv !== undefined ? Number(decoded.pcv) < Number(row.password_changed_at) : (decoded.iat && decoded.iat < pwdChangedSec);
      if (revoked) {
        res.clearCookie('tp_token');
        return res.status(401).json({
          error: 'Your password was changed. Please sign in again.',
          code: 'SESSION_REVOKED',
        });
      }
    }

    const isBlockedStatus = row && (row.account_status === 'suspended' || row.account_status === 'deactivated' || row.account_status === 'invited');
    if (!isExitImpersonation && (!row || !row.is_active || isBlockedStatus)) {
      res.clearCookie('tp_token');
      let statusMsg = 'This account has been deactivated. Contact your administrator.';
      let statusCode = 'ACCOUNT_DEACTIVATED';
      if (row && row.account_status === 'suspended') {
        statusMsg = 'This account has been temporarily suspended. Contact your administrator.';
        statusCode = 'ACCOUNT_SUSPENDED';
      } else if (row && row.account_status === 'invited') {
        statusMsg = 'This account invitation is pending activation. Please use your activation link.';
        statusCode = 'ACCOUNT_INVITED';
      }
      return res.status(403).json({ error: statusMsg, code: statusCode });
    }
    const dealerBlock = isExitImpersonation ? null : dealerAccessBlock(row);
    if (dealerBlock) {
      res.clearCookie('tp_token');
      return res.status(403).json(dealerBlock);
    }
    if (decoded.impersonated_by) {
      const adminRow = db.prepare('SELECT id, is_active, tier, role, account_status, password_changed_at FROM users WHERE id = ?').get(decoded.impersonated_by);
      if (!adminRow || !adminRow.is_active) {
        res.clearCookie('tp_token');
        return res.status(403).json({ error: 'Original administrator account has been deactivated.', code: 'ACCOUNT_DEACTIVATED' });
      }
      // Session security (23 Oct): a view-as session ends as soon as the administrator who started it is no longer an
      // active Super Admin, or changes / has reset their password.
      if (adminRow.tier !== 'super_admin' || adminRow.role !== 'admin' || ['suspended', 'deactivated', 'invited'].includes(adminRow.account_status)) {
        res.clearCookie('tp_token');
        return res.status(403).json({ error: 'The administrator who started this view no longer has Super Admin access.', code: 'IMPERSONATION_ENDED' });
      }
      const startedAt = Number(decoded.admin_session_iat || decoded.iat) || 0;
      if (adminRow.password_changed_at && startedAt < Math.floor(Number(adminRow.password_changed_at) / 1000)) {
        res.clearCookie('tp_token');
        return res.status(401).json({ error: 'The administrator password was changed. Please sign in again.', code: 'SESSION_REVOKED' });
      }
    }
    if (row) {
      if (row.mobile_access != null && Number(row.mobile_access) === 0 && isMobileClientRequest(req)) {
        return res.status(403).json({
          error: 'Mobile device access is disabled for your account. Please sign in from a desktop browser.',
          code: 'MOBILE_ACCESS_DISABLED',
        });
      }
      if (Number(row.mfa_required) === 1 && !decoded.mfa_verified && !decoded.impersonated_by) {
        return res.status(403).json({
          error: 'Multi-factor authentication verification is required for this account.',
          code: 'MFA_REQUIRED',
        });
      }
      req.user = {
        ...decoded,
        id: row.id,
        name: row.name,
        email: row.email,
        role: row.role,
        tier: row.tier,
        designation: row.designation || null,
        access_scope: row.access_scope,
        state: row.state,
        branch: row.branch,
        branch_id: row.branch_id != null ? row.branch_id : null,
        employee_code: row.employee_code || null,
        must_change_password: !!row.must_change_password,
        account_status: row.account_status || (row.is_active ? 'active' : 'deactivated'),
        max_discount_pct: row.max_discount_pct != null ? Number(row.max_discount_pct) : null,
        financial_approval_limit: row.financial_approval_limit != null ? Number(row.financial_approval_limit) : null,
        action_permissions: row.action_permissions || null,
        mobile_access: row.mobile_access != null ? !!row.mobile_access : true,
        export_allowed_raw: row.export_allowed != null ? Number(row.export_allowed) : null,
        export_allowed: row.export_allowed != null ? !!row.export_allowed : false,
        mfa_required: row.mfa_required != null ? !!row.mfa_required : false,
        manager_id: row.manager_id || null,
        dealer_id: row.dealer_id || null,
        delegated_to_user_id: row.delegated_to_user_id || null,
        delegation_start_at: row.delegation_start_at || null,
        delegation_end_at: row.delegation_end_at || null,
      };
    } else {
      req.user = decoded;
    }
    next();
  } catch (e) {
    return res.status(401).json({ error: 'Session expired, please sign in again' });
  }
}

function requireAdmin(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admins only' });
  next();
}

// New accounts are created with a temporary password. Until it is changed, they may only
// use the auth endpoints needed to inspect their session, change the password, or log out.
function requirePasswordChanged(req, res, next) {
  const db = require('../db'); // lazy import avoids the db <-> auth startup cycle
  const user = db.prepare('SELECT is_active, account_status, must_change_password FROM users WHERE id = ?').get(req.user.id);
  if (!user || !user.is_active || user.account_status === 'suspended' || user.account_status === 'deactivated' || user.account_status === 'invited') {
    let msg = 'This account has been deactivated or suspended. Contact your administrator.';
    if (user && user.account_status === 'invited') msg = 'This account invitation is pending activation. Please use your activation link.';
    return res.status(403).json({ error: msg });
  }
  if (user.must_change_password) return res.status(403).json({ error: 'Password change required', code: 'PASSWORD_CHANGE_REQUIRED' });
  next();
}

// Gate an action to specific role tiers, e.g. requireTier('super_admin', 'state_head', 'branch_head', 'sales_manager')
function requireTier(...allowed) {
  const tiers = allowed.flat();
  return (req, res, next) => {
    if (!tiers.includes(req.user.tier)) {
      return res.status(403).json({ error: 'Your role tier is not permitted to perform this action' });
    }
    next();
  };
}

// Gate an action using the dynamic 21-module permission matrix + per-user action_permissions overrides
function requireModulePermission(moduleKey, action = 'V') {
  const actions = Array.isArray(action) ? action : [action];
  return (req, res, next) => {
    const { checkModulePermission } = require('../services/rbac-discount-engine');
    if (actions.some((requiredAction) => checkModulePermission(req.user, moduleKey, requiredAction))) return next();
    return res.status(403).json({ error: 'Your role tier is not permitted to perform this action' });
  };
}

// Gate data exports using explicit per-user export_allowed flag (0 = always deny, 1 = allow)
// or fallback to module 'X' permission in the dynamic matrix when export_allowed is NULL.
// 5 Dec 2026 (owner decision 1: "viewing a report should not automatically allow downloading it"): every Excel / CSV /
// PDF report download goes through canExport - no role list lets anyone past it. The Super Admin grants Export per role
// (Roles & access, X) or per employee (Users > "Data export": allow / deny).
function canExport(user, moduleKey = 'dashboards_reports') {
  if (!user) return false;
  if (user.export_allowed_raw === 0) return false;
  if (user.role === 'admin' || user.tier === 'super_admin') return true;
  const { checkModulePermission } = require('../services/rbac-discount-engine');
  // 23 Dec 2026 (Inside Sales audit DEF-IS-03): the employee's "Data export: allow" switch lets them download what they
  // may already see (View on that module); it no longer opens modules their role cannot see at all.
  if (user.export_allowed_raw === 1) return checkModulePermission(user, moduleKey, 'V') || checkModulePermission(user, moduleKey, 'X');
  return checkModulePermission(user, moduleKey, 'X');
}
function moduleLabel(key) {
  try { const m = require('../services/rbac-discount-engine').CRM_MODULES.find((x) => x.key === key); return m ? m.label : key; } catch (_) { return key; }
}
function exportDenied(user, moduleKey) {
  return user && user.export_allowed_raw === 0
    ? { error: 'Data export is disabled for your account. Ask the Super Admin.', code: 'EXPORT_NOT_ALLOWED' }
    : { error: `Downloading needs the Export right on "${moduleLabel(moduleKey)}". Ask the Super Admin to grant it.`, code: 'EXPORT_NOT_ALLOWED', module: moduleKey };
}
/** Records a download (who, which module, which report) in the audit log - best effort. */
function auditExport(user, moduleKey, what, details = {}) {
  try {
    require('../db').prepare('INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(user.id, 'report_downloaded', 'export', String(moduleKey), JSON.stringify({ report: String(what || '').slice(0, 200), ...details }), Date.now());
  } catch (_) { /* audit is optional */ }
}
/** Route guard: Export on the module (or on any one of a list of modules). Every pass is audited as a download,
 *  except for routes that only report a status (opts.audit === false, 10 Dec 2026): the Accounts screen's Tally status
 *  check ran at every Super Admin sign-in and was logged as a "report downloaded". The permission check is unchanged. */
function requireExportPermission(moduleKey = 'dashboards_reports', opts = {}) {
  const keys = Array.isArray(moduleKey) ? moduleKey : [moduleKey];
  const auditIt = opts.audit !== false;
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Not signed in' });
    const ok = keys.find((k) => canExport(req.user, k));
    if (!ok) return res.status(403).json(exportDenied(req.user, keys[0]));
    if (auditIt) auditExport(req.user, ok, req.originalUrl ? req.originalUrl.split('?')[0] : '');
    return next();
  };
}

module.exports = {
  dealerAccessBlock,
  requireAuth,
  requireAdmin,
  requirePasswordChanged,
  requireTier,
  requireModulePermission,
  requireExportPermission,
  canExport,
  exportDenied,
  auditExport,
  isMobileClientRequest,
  TIERS,
  ACCESS_SCOPES,
  DEFAULT_TIER_BY_ROLE,
  SECRET,
};
 
