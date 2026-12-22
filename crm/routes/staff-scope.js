'use strict';
/**
 * Staff visibility helpers used by field visits and the secure file server (moved out of routes/hrms.js on
 * 29 Oct 2026 when the HRMS and onboarding portal moved to its own application, technopac-hrms). Logic unchanged.
 */
const db = require('../db');

// Additive user / target columns that used to be added when routes/hrms.js loaded. Kept so a new database still has
// them (GET /api/auth/me reads users.avatar_url). Unchanged.
try {
  const userCols = db.prepare('PRAGMA table_info(users)').all().map(c => c.name);
  if (!userCols.includes('avatar_url')) {
    db.prepare('ALTER TABLE users ADD COLUMN avatar_url TEXT').run();
  }
  const extraProfileCols = [
    'alternate_email',
    'office_landline',
    'current_address',
    'city',
    'pin_code',
    'emergency_contact_name',
    'emergency_contact_relation',
    'emergency_contact_phone',
    'emergency_contact_address'
  ];
  for (const colName of extraProfileCols) {
    if (!userCols.includes(colName)) {
      db.prepare(`ALTER TABLE users ADD COLUMN ${colName} TEXT`).run();
    }
  }

  const targetCols = db.prepare('PRAGMA table_info(user_targets)').all().map(c => c.name);
  if (!targetCols.includes('updated_by')) {
    db.prepare('ALTER TABLE user_targets ADD COLUMN updated_by INTEGER').run();
  }
  if (!targetCols.includes('status')) {
    db.prepare("ALTER TABLE user_targets ADD COLUMN status TEXT DEFAULT 'assigned'").run();
  }
  if (!targetCols.includes('revision_count')) {
    db.prepare('ALTER TABLE user_targets ADD COLUMN revision_count INTEGER DEFAULT 0').run();
  }
  if (!targetCols.includes('last_revision_reason')) {
    db.prepare('ALTER TABLE user_targets ADD COLUMN last_revision_reason TEXT').run();
  }
  db.prepare("UPDATE user_targets SET updated_by = COALESCE(updated_by, created_by), status = COALESCE(status, 'assigned'), revision_count = COALESCE(revision_count, 0)").run();

  db.exec(`
    CREATE TABLE IF NOT EXISTS user_target_revisions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      target_id INTEGER,
      user_id INTEGER NOT NULL,
      month TEXT NOT NULL,
      prev_won_deals INTEGER DEFAULT 0,
      new_won_deals INTEGER DEFAULT 0,
      prev_revenue REAL DEFAULT 0,
      new_revenue REAL DEFAULT 0,
      prev_collections REAL DEFAULT 0,
      new_collections REAL DEFAULT 0,
      prev_calls INTEGER DEFAULT 0,
      new_calls INTEGER DEFAULT 0,
      prev_service_sla INTEGER DEFAULT 0,
      new_service_sla INTEGER DEFAULT 0,
      reason TEXT NOT NULL,
      changed_by INTEGER NOT NULL,
      changed_at INTEGER NOT NULL,
      FOREIGN KEY(user_id) REFERENCES users(id),
      FOREIGN KEY(changed_by) REFERENCES users(id)
    );
    CREATE INDEX IF NOT EXISTS idx_user_target_revisions_user_month ON user_target_revisions(user_id, month);
  `);
} catch (_) {}
const { getTeamUserIdsRecursive } = require('./branch-scope');

const MANAGEMENT_TIERS = ['super_admin', 'sales_head', 'sales_director', 'state_head', 'branch_head', 'sales_manager', 'service_manager', 'hr_admin'];
const HR_ADMIN_TIERS = ['super_admin', 'hr_admin'];

function isManagerOrAdmin(user) {
  return user.role === 'admin' || user.role === 'hr_admin' || MANAGEMENT_TIERS.includes(user.tier);
}

function isSuperAdmin(user) {
  return user.role === 'admin' || user.tier === 'super_admin' || user.role === 'hr_admin' || user.tier === 'hr_admin';
}

function isTrueSuperAdmin(user) {
  return Boolean(user && (user.tier === 'super_admin' || (user.role === 'admin' && user.tier !== 'crm_admin' && user.tier !== 'hr_admin')));
}

/**
 * Resolves the authenticated actor's canonical branch identity (branchId + normalized branch names).
 */
function getActorBranchInfo(actor) {
  if (!actor) return { branchId: null, branchName: '', branchNames: [] };
  let branchId = actor.branch_id != null && actor.branch_id !== '' ? Number(actor.branch_id) : null;
  if (Number.isNaN(branchId)) branchId = null;

  const namesSet = new Set();
  if (actor.branch && String(actor.branch).trim()) {
    namesSet.add(String(actor.branch).trim().toLowerCase());
  }
  if (branchId) {
    try {
      const bRow = db.prepare('SELECT id, branch_name FROM branches WHERE id = ?').get(branchId);
      if (bRow && bRow.branch_name && String(bRow.branch_name).trim()) {
        namesSet.add(String(bRow.branch_name).trim().toLowerCase());
      }
    } catch (_) {}
  } else if (actor.branch && String(actor.branch).trim()) {
    try {
      const bRow = db.prepare('SELECT id, branch_name FROM branches WHERE LOWER(TRIM(branch_name)) = LOWER(TRIM(?)) LIMIT 1').get(String(actor.branch).trim());
      if (bRow) {
        branchId = Number(bRow.id);
        if (bRow.branch_name && String(bRow.branch_name).trim()) {
          namesSet.add(String(bRow.branch_name).trim().toLowerCase());
        }
      }
    } catch (_) {}
  }
  const branchNames = Array.from(namesSet);
  const primaryBranchName = (actor.branch && String(actor.branch).trim()) || branchNames[0] || '';
  return { branchId, branchName: primaryBranchName, branchNames };
}

/**
 * Validates client-supplied branch_id / branch query parameters against the authenticated user's authorized scope.
 * Never trusts arbitrary branch_id / branch parameters.
 */
function validateBranchQueryParam(req, { allowSelfBranchForStaff = false } = {}) {
  const actor = req.user;
  const rawBranchId = req.query ? req.query.branch_id : undefined;
  const rawBranch = req.query ? req.query.branch : undefined;

  let requestedBranchId = null;
  let requestedBranchName = null;

  const hasBranchIdParam = rawBranchId !== undefined && rawBranchId !== null && String(rawBranchId).trim() !== '' && String(rawBranchId).trim().toLowerCase() !== 'all';
  const hasBranchNameParam = rawBranch !== undefined && rawBranch !== null && String(rawBranch).trim() !== '' && String(rawBranch).trim().toLowerCase() !== 'all';

  if (hasBranchIdParam) {
    const parsed = parseInt(String(rawBranchId).trim(), 10);
    if (Number.isNaN(parsed) || parsed <= 0) {
      return { ok: false, allowed: false, status: 400, error: 'Invalid branch_id query parameter' };
    }
    requestedBranchId = parsed;
  }

  if (hasBranchNameParam) {
    requestedBranchName = String(rawBranch).trim();
  }

  if (!hasBranchIdParam && !hasBranchNameParam) {
    return {
      ok: true,
      allowed: true,
      requestedBranchId: null,
      requestedBranchName: null,
      effectiveBranchId: null,
      effectiveBranchName: null
    };
  }

  if (isSuperAdmin(actor) || actor.access_scope === 'all_india') {
    if (requestedBranchId && !requestedBranchName) {
      try {
        const bRow = db.prepare('SELECT branch_name FROM branches WHERE id = ?').get(requestedBranchId);
        if (bRow && bRow.branch_name) requestedBranchName = bRow.branch_name;
      } catch (_) {}
    }
    return {
      ok: true,
      allowed: true,
      requestedBranchId,
      requestedBranchName,
      effectiveBranchId: requestedBranchId,
      effectiveBranchName: requestedBranchName
    };
  }

  if (!isManagerOrAdmin(actor) && !allowSelfBranchForStaff) {
    return { ok: false, allowed: false, status: 403, error: 'Access denied: Unauthorized branch filter parameter for your role' };
  }

  const actorInfo = getActorBranchInfo(actor);

  if (actor.tier === 'state_head' && actor.access_scope === 'state_wise' && actor.state) {
    if (requestedBranchId) {
      const bRow = db.prepare('SELECT id, branch_name, state FROM branches WHERE id = ?').get(requestedBranchId);
      if (!bRow || String(bRow.state || '').trim().toLowerCase() !== String(actor.state).trim().toLowerCase()) {
        return { ok: false, allowed: false, status: 403, error: 'Access denied: Branch is outside your authorized state scope' };
      }
      if (!requestedBranchName && bRow.branch_name) requestedBranchName = bRow.branch_name;
    }
    if (requestedBranchName) {
      const bNorm = requestedBranchName.toLowerCase();
      const sNorm = String(actor.state).trim().toLowerCase();
      if (bNorm !== sNorm && !actorInfo.branchNames.includes(bNorm)) {
        return { ok: false, allowed: false, status: 403, error: 'Access denied: Branch is outside your authorized state scope' };
      }
    }
    return {
      ok: true,
      allowed: true,
      requestedBranchId,
      requestedBranchName,
      effectiveBranchId: requestedBranchId,
      effectiveBranchName: requestedBranchName
    };
  }

  // Branch Head / branch-scoped manager (or staff when allowSelfBranchForStaff is true)
  if (requestedBranchId !== null) {
    if (!actorInfo.branchId || requestedBranchId !== actorInfo.branchId) {
      return { ok: false, allowed: false, status: 403, error: 'Access denied: Cannot access records for an unauthorized branch_id' };
    }
  }

  if (requestedBranchName !== null) {
    if (!actorInfo.branchNames.includes(requestedBranchName.toLowerCase())) {
      return { ok: false, allowed: false, status: 403, error: 'Access denied: Cannot access records for an unauthorized branch' };
    }
  }

  const effId = requestedBranchId || actorInfo.branchId;
  const effName = requestedBranchName || actorInfo.branchName;
  return {
    ok: true,
    allowed: true,
    requestedBranchId: effId,
    requestedBranchName: effName,
    effectiveBranchId: effId,
    effectiveBranchName: effName
  };
}

/**
 * Builds consistent SQL predicate for scoping `users` rows (with legacy null-branch_id fallback to branch name).
 */
function buildUserBranchSqlPredicate(actor, tableAlias = 'u', requestedBranchId = null, requestedBranchName = null) {
  if (typeof requestedBranchId === 'object' && requestedBranchId !== null) {
    const opts = requestedBranchId;
    requestedBranchId = opts.branchId !== undefined ? opts.branchId : (opts.requestedBranchId !== undefined ? opts.requestedBranchId : null);
    requestedBranchName = opts.branchName !== undefined ? opts.branchName : (opts.requestedBranchName !== undefined ? opts.requestedBranchName : null);
  }
  const col = tableAlias ? `${tableAlias}.` : '';

  if (isSuperAdmin(actor) || actor.access_scope === 'all_india') {
    if (requestedBranchId != null) {
      let bName = requestedBranchName;
      if (!bName) {
        try {
          const bRow = db.prepare('SELECT branch_name FROM branches WHERE id = ?').get(requestedBranchId);
          if (bRow && bRow.branch_name) bName = bRow.branch_name;
        } catch (_) {}
      }
      if (bName) {
        return {
          sql: `(${col}branch_id = ? OR (${col}branch_id IS NULL AND LOWER(TRIM(COALESCE(${col}branch, ''))) = LOWER(TRIM(?))))`,
          params: [requestedBranchId, bName]
        };
      }
      return { sql: `${col}branch_id = ?`, params: [requestedBranchId] };
    }
    if (requestedBranchName) {
      let bId = null;
      try {
        const bRow = db.prepare('SELECT id FROM branches WHERE LOWER(TRIM(branch_name)) = LOWER(TRIM(?)) OR LOWER(TRIM(state)) = LOWER(TRIM(?)) LIMIT 1').get(requestedBranchName, requestedBranchName);
        if (bRow && bRow.id) bId = bRow.id;
      } catch (_) {}
      if (bId != null) {
        return {
          sql: `(${col}branch_id = ? OR LOWER(TRIM(COALESCE(${col}branch, ''))) = LOWER(TRIM(?)))`,
          params: [bId, requestedBranchName]
        };
      }
      return {
        sql: `LOWER(TRIM(COALESCE(${col}branch, ''))) = LOWER(TRIM(?))`,
        params: [requestedBranchName]
      };
    }
    return { sql: '1=1', params: [] };
  }

  if (!isManagerOrAdmin(actor)) {
    if (actor.access_scope === 'team_wise') {
      const teamIds = getTeamUserIdsRecursive(actor.id);
      return {
        sql: `${col}id IN (${teamIds.map(() => '?').join(',')})`,
        params: teamIds
      };
    }
    return { sql: `${col}id = ?`, params: [actor.id] };
  }

  if (actor.access_scope === 'team_wise') {
    const teamIds = getTeamUserIdsRecursive(actor.id);
    return {
      sql: `${col}id IN (${teamIds.map(() => '?').join(',')})`,
      params: teamIds
    };
  }

  if (actor.tier === 'state_head' && actor.access_scope === 'state_wise' && actor.state && !actor.branch_id) {
    return {
      sql: `LOWER(TRIM(COALESCE(${col}state, ${col}branch, ''))) = LOWER(TRIM(?))`,
      params: [actor.state]
    };
  }

  const actorInfo = getActorBranchInfo(actor);
  if (actorInfo.branchId != null) {
    if (actorInfo.branchName) {
      return {
        sql: `(${col}branch_id = ? OR (${col}branch_id IS NULL AND LOWER(TRIM(COALESCE(${col}branch, ''))) = LOWER(TRIM(?))))`,
        params: [actorInfo.branchId, actorInfo.branchName]
      };
    }
    return { sql: `${col}branch_id = ?`, params: [actorInfo.branchId] };
  }

  if (actorInfo.branchName) {
    return {
      sql: `LOWER(TRIM(COALESCE(${col}branch, ''))) = LOWER(TRIM(?))`,
      params: [actorInfo.branchName]
    };
  }

  return { sql: '1 = 0', params: [] };
}

/**
 * Helper to enforce visibility scoping for users (including legacy null-branch_id fallback to branch name)
 */
function canAccessEmployee(actor, targetUserId) {
  if (!actor || targetUserId == null) return false;
  if (Number(actor.id) === Number(targetUserId)) return true;
  if (isSuperAdmin(actor) && actor.access_scope !== 'branch_wise' && actor.access_scope !== 'team_wise') return true;
  if (actor.access_scope === 'team_wise') {
    const teamIds = getTeamUserIdsRecursive(actor.id);
    return teamIds.includes(Number(targetUserId));
  }
  if (isManagerOrAdmin(actor)) {
    const target = db.prepare('SELECT id, branch, branch_id, state FROM users WHERE id = ?').get(targetUserId);
    if (!target) return false;
    const actorInfo = getActorBranchInfo(actor);
    if (actor.tier === 'branch_head' || actor.role === 'branch_head' || actor.access_scope === 'branch_wise') {
      if (actorInfo.branchId != null && target.branch_id != null) {
        return Number(actorInfo.branchId) === Number(target.branch_id);
      }
      if (target.branch_id == null && target.branch) {
        return actorInfo.branchNames.includes(String(target.branch).trim().toLowerCase());
      }
      if (actorInfo.branchId == null && target.branch) {
        return actorInfo.branchNames.includes(String(target.branch).trim().toLowerCase());
      }
      return false;
    }
    if (actor.access_scope === 'all_india') return true;
    if (actor.access_scope === 'state_wise' && actor.state && target.state && String(actor.state).trim().toLowerCase() === String(target.state).trim().toLowerCase()) return true;
    if (actorInfo.branchId != null && target.branch_id != null) {
      return Number(actorInfo.branchId) === Number(target.branch_id);
    }
    if (target.branch_id == null && target.branch && actorInfo.branchNames.includes(String(target.branch).trim().toLowerCase())) {
      return true;
    }
  }
  return false;
}

module.exports = { MANAGEMENT_TIERS, isManagerOrAdmin, isSuperAdmin, isTrueSuperAdmin, getActorBranchInfo, validateBranchQueryParam, buildUserBranchSqlPredicate, canAccessEmployee };
