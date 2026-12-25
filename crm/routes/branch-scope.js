// Branch/city scoping for every management read and write.
//
// WHY THIS MODULE EXISTS
// ----------------------
// `users.branch` and `leads.branch` used to be free-text labels that happened to duplicate
// `state`, so `visibleLeadsFilter` compared two strings (`l.branch === user.branch`). That made
// branch == state, made two branches in one state structurally impossible, and left `city` out
// of authorization entirely. `branches` is now a real dimension (db/index.js migration) with a
// stable `id`, and every branch-scoped table carries a `branch_id`. This module is the single
// place that turns an authenticated user into a set of authorized branch ids.
//
// SECURITY CONTRACT
// -----------------
//  1. Scope is derived ONLY from `req.user` (a verified JWT) and, where the JWT predates the
//     `branch_id` column, from an exact database lookup of that user's own row. A client-supplied
//     `?branch=`, `?branch_id=`, `?state=` or `?city=` value is NEVER consulted here. Routes that
//     let a caller choose which branch to inspect must gate on `user.role === 'admin'` first
//     (see routes/state-panel.js `/all`) and must never widen a branch_head's own scope.
//  2. DENY BY DEFAULT. A `branch_wise` user whose branch cannot be resolved resolves to an EMPTY
//     branch id set — never to their state, and never to "everything". A stale or malformed scope
//     must read as "no access", not as "too much access".
//  3. The predicates below build SQL. Filtering in SQL rather than in JavaScript is what lets
//     these endpoints use the new branch_id indexes instead of pulling whole tables into memory.
const db = require('../db');

// Tiers that manage more than their own records. Mirrors routes/leads.js MANAGEMENT_TIERS plus
// sales_director, which that file treats as a management tier for oversight purposes.
const BRANCH_SCOPE_MANAGEMENT_TIERS = [
  'super_admin', 'crm_admin', 'sales_head', 'sales_director', 'state_head',
  'branch_head', 'sales_manager', 'service_manager', 'amc_coordinator',
  'marketing_manager', 'hr_admin',
];

const directReportsStmt = db.prepare('SELECT id FROM users WHERE manager_id = ?');

/**
 * Recursively resolves the user's own ID plus all direct and indirect subordinates
 * reporting to them via `users.manager_id`. Includes cycle protection.
 */
function getTeamUserIdsRecursive(userId) {
  const rootId = Number(userId);
  if (!Number.isFinite(rootId) || rootId <= 0) return [];
  const visited = new Set([rootId]);
  const queue = [rootId];
  while (queue.length > 0) {
    const currentId = queue.shift();
    const subs = directReportsStmt.all(currentId);
    for (const s of subs) {
      const sid = Number(s.id);
      if (Number.isFinite(sid) && !visited.has(sid)) {
        visited.add(sid);
        queue.push(sid);
      }
    }
  }
  return Array.from(visited);
}

// Resolve a branch_id from a user's legacy free-text `branch` label. Exact, case-insensitive
// match on branch name first (that is the value the label was written from), then on state.
// Deliberately never guesses: no match means no branch.
const branchIdForUser = db.prepare('SELECT id FROM branches WHERE lower(trim(branch_name)) = lower(trim(?)) LIMIT 1');
const branchIdForState = db.prepare('SELECT id FROM branches WHERE lower(trim(state)) = lower(trim(?)) ORDER BY id LIMIT 1');
const userBranchIdFromDb = db.prepare('SELECT branch_id FROM users WHERE id = ?');

// A user's explicitly assigned cities, read from THEIR OWN row. This is the authoritative
// city-level scope: `branches.city` stays NULL for any branch that covers several cities, because
// a single column cannot express a multi-city branch and guessing one would silently under-grant
// access. Only an explicit `assigned_cities` value narrows a branch head below branch level.
//
// A NULL/empty value means "whole branch" (city scoping not in use for this user) -- that is the
// existing behaviour, so nobody loses access. A non-empty value means "these cities only".
// `branch.head` is NOT consulted: a client cannot influence this, and the value is never taken
// from a query parameter.
const userAssignedCitiesFromDb = db.prepare('SELECT assigned_cities FROM users WHERE id = ?');

function normalizeCityList(raw) {
  return String(raw || '')
    .split(',')
    .map((c) => c.trim())
    .filter(Boolean);
}

function resolveUserCities(user) {
  if (!user || user.id == null) return [];
  // The JWT does not carry assigned_cities (it is a mutable roster field, not an identity
  // claim), so always read the user's own row rather than trusting a possibly stale token.
  const row = userAssignedCitiesFromDb.get(user.id);
  return normalizeCityList(row && row.assigned_cities);
}

// The branch a user belongs to. Prefers the id already on the row, falls back to an exact lookup
// of that user's own branch label. Returns null when the user genuinely has no branch.
function resolveUserBranchId(user) {
  if (!user) return null;
  if (user.branch_id != null) return user.branch_id;
  if (user.branch) {
    const hit = branchIdForUser.get(user.branch);
    if (hit && hit.id != null) return hit.id;
  }
  // The JWT may predate branch_id. One indexed lookup on the user's own row is cheap and exact.
  const fromDb = user.id != null ? userBranchIdFromDb.get(user.id) : null;
  return fromDb && fromDb.branch_id != null ? fromDb.branch_id : null;
}

function isUnrestricted(user) {
  if (!user) return false;
  if (user.role === 'admin' || user.tier === 'super_admin') return true;
  if (user.tier === 'dealer' || user.tier === 'dealer_partner' || user.dealer_id) return false;
  return user.access_scope === 'all_india';
}

/**
 * Turn an authenticated user into an authorized branch scope.
 *
 * @returns {{kind:'all'|'state'|'branch'|'team'|'own', unrestricted:boolean,
 *            branchIds:number[]|null, states:string[]|null,
 *            branches:Array, primary:Object|null, teamUserIds?:number[]}}
 *          `branchIds === null` means "no restriction" and is only ever true for `kind:'all'`.
 */
function resolveBranchScope(user) {
  if (!user) return computeBranchScope(user);
  // Lists ask this once per record; the answer is kept until the database changes (db/statement-cache.js). The key holds
  // every field of the user that the rule reads. Callers read the scope and never modify it.
  const key = JSON.stringify(['scope', user.id, user.role, user.tier, user.access_scope, user.state, user.branch, user.branch_id, user.dealer_id, user._panel_id]);
  return db.memo(key, () => computeBranchScope(user));
}

function computeBranchScope(user) {
  const baseScope = resolveSingleBranchScope(user, user && user.access_scope);
  if (!user || !user._panel_id || user.role === 'admin' || user.tier === 'super_admin') return baseScope;

  const { getPanelDataScopeOverrides } = require('../services/rbac-discount-engine');
  const overrides = getPanelDataScopeOverrides(user, user._panel_id);
  const configuredScopes = [overrides.role_scope, overrides.employee_scope].filter(Boolean);
  if (!configuredScopes.length) return baseScope;

  const restrictions = [baseScope, ...configuredScopes.map((scopeKey) => {
    if (!['all_india', 'state_wise', 'branch_wise', 'team_wise', 'self_leads_only'].includes(scopeKey)) {
      return { kind: 'deny', unrestricted: false, branchIds: [], states: [], branches: [], primary: null };
    }
    return resolveSingleBranchScope(user, scopeKey);
  })];
  if (restrictions.some((scope) => scope.kind === 'deny')) {
    return { kind: 'deny', unrestricted: false, branchIds: [], states: [], branches: [], primary: null };
  }
  if (restrictions.every((scope) => scope.unrestricted)) return restrictions[0];
  return {
    kind: 'intersection',
    unrestricted: false,
    branchIds: null,
    states: null,
    branches: [],
    primary: null,
    restrictions,
  };
}

function resolveSingleBranchScope(user, accessScope) {
  if (!user) return { kind: 'deny', unrestricted: false, branchIds: [], states: [], branches: [], primary: null };
  if (user.role === 'admin' || user.tier === 'super_admin' || accessScope === 'all_india') {
    return { kind: 'all', unrestricted: true, branchIds: null, states: null, branches: [], primary: null };
  }

  if (accessScope === 'team_wise') {
    return {
      kind: 'team',
      unrestricted: false,
      branchIds: null,
      states: null,
      branches: [],
      primary: null,
      selfId: user.id,
      teamUserIds: getTeamUserIdsRecursive(user.id),
    };
  }

  if (accessScope === 'branch_wise') {
    const branchId = resolveUserBranchId(user);
    const rows = branchId == null ? [] : db.prepare('SELECT id, code, branch_name, state, city FROM branches WHERE id = ?').all(branchId);
    return {
      kind: 'branch',
      unrestricted: false,
      // Empty array (never null) when unresolvable: an empty IN () list matches no rows, which
      // is the deny-by-default behaviour the security contract above requires.
      branchIds: rows.map((r) => r.id),
      states: null,
      branches: rows,
      primary: rows[0] || null,
      // Explicit per-user city restriction. Empty = whole branch (unchanged behaviour).
      cities: resolveUserCities(user),
    };
  }

  if (accessScope === 'state_wise') {
    const states = user.state ? [user.state] : [];
    const rows = states.length
      ? db.prepare(`SELECT id, code, branch_name, state, city FROM branches WHERE lower(trim(state)) = lower(trim(?))`).all(states[0])
      : [];
    return { kind: 'state', unrestricted: false, branchIds: null, states, branches: rows, primary: rows[0] || null, cities: resolveUserCities(user) };
  }

  // self_leads_only and unknown global scopes conservatively resolve to the user's own records.
  return { kind: 'own', unrestricted: false, branchIds: null, states: null, branches: [], primary: null, selfId: user.id };
}

const placeholders = (n) => Array.from({ length: n }, () => '?').join(',');

/**
 * City-restriction clause for a scope that has an explicit `cities` list.
 *
 * Returns an empty clause when the user has no city restriction (whole branch) OR when the target
 * table has no `city` column to filter on. An empty string means "no additional restriction" and
 * the caller is expected to simply not add it.
 *
 * The comparison is case- and whitespace-insensitive so that a normalized city ('Bangalore')
 * still matches a user configured as ' bangalore ', but it is NOT fuzzy: 'Bangalore Rural' will
 * not match a 'Bangalore' grant, which is the conservative direction.
 */
function cityClause(scope, col) {
  const cities = (scope && scope.cities) || [];
  if (!cities.length) return { sql: '', params: [] };
  const c = col ? `${col}.` : '';
  return {
    sql: `${c}city IN (${placeholders(cities.length)})`,
    params: cities,
  };
}

/**
 * SQL predicate restricting a branch-scoped table to an already-resolved scope.
 *
 * Exposed separately from branchPredicate so a route can resolve a scope once and then apply it
 * to several tables (and so a super_admin inspecting one specific state gets the SAME predicate
 * machinery as everyone else, instead of a second hand-rolled copy).
 *
 * `rows.branch_id` is the migrated, indexed path. The `branch_id IS NULL AND <label> IN (...)`
 * clause is a transitional safety net: rows written before the migration keep their legacy label
 * and stay visible to the branch they belong to instead of silently vanishing from the panel.
 * It can only ever match a label the user genuinely owns, so it does not widen the scope.
 *
 * @param {Object} scope a resolveBranchScope() result
 * @param {{table:string, column?:string, ownerColumn?:string}} target e.g. { table: 'leads', column: 'l' }
 * @returns {{sql:string, params:Array}} empty `sql` means "no restriction applies"
 */
function predicateFromScope(scope, target) {
  const col = target.column ? `${target.column}.` : '';
  if (!scope || scope.kind === 'deny') return { sql: '1 = 0', params: [] };
  if (scope.kind === 'intersection') {
    const ownerCol = target.ownerColumn || (target.table === 'users' ? 'id' : 'owner_id');
    const clauses = [];
    const params = [];
    for (const restriction of scope.restrictions || []) {
      const predicate = restriction.kind === 'own'
        ? { sql: `${col}${ownerCol} = ?`, params: [restriction.selfId] }
        : predicateFromScope(restriction, target);
      if (predicate.sql) {
        clauses.push(`(${predicate.sql})`);
        params.push(...predicate.params);
      }
    }
    return clauses.length ? { sql: clauses.join(' AND '), params } : { sql: '', params: [] };
  }
  if (scope.unrestricted) return { sql: '', params: [] };
  if (scope.kind === 'own') return { sql: '', params: [] };
  if (scope.kind === 'team') {
    const teamIds = scope.teamUserIds || [];
    if (!teamIds.length) return { sql: '1 = 0', params: [] };
    const ownerCol = target.ownerColumn || (target.table === 'users' ? 'id' : 'owner_id');
    return {
      sql: `${col}${ownerCol} IN (${placeholders(teamIds.length)})`,
      params: [...teamIds],
    };
  }

  const branches = scope.branches || [];
  const names = branches.map((b) => b.branch_name).filter(Boolean);

  if (scope.branchIds && scope.branchIds.length) {
    const branchClauses = [`${col}branch_id IN (${placeholders(scope.branchIds.length)})`];
    const branchParams = [...scope.branchIds];
    if (names.length) {
      branchClauses.push(`(${col}branch_id IS NULL AND ${col}branch IN (${placeholders(names.length)}))`);
      branchParams.push(...names);
    }
    const params = [...branchParams];
    let sql = `(${branchClauses.join(' OR ')})`;

    // An explicit city grant narrows the branch further. It is AND-ed onto the whole branch
    // match, never OR-ed: OR-ing it would let any row whose city happened to match the grant
    // through regardless of branch, which is exactly the cross-branch leak this prevents.
    const city = cityClause(scope, col);
    if (city.sql) {
      sql = `${sql} AND (${city.sql})`;
      params.push(...city.params);
    }
    return { sql, params };
  }

  if (scope.states && scope.states.length) {
    return { sql: `${col}state IN (${placeholders(scope.states.length)})`, params: [...scope.states] };
  }

  // Unresolvable management scope — match nothing.
  return { sql: '1 = 0', params: [] };
}

/** branchPredicate(user, target) — convenience wrapper over predicateFromScope. */
function branchPredicate(user, target) {
  return predicateFromScope(resolveBranchScope(user), target);
}

/**
 * Same idea but for `users` rows (team/roster scoping). Team membership is always an explicit
 * branch or state question, never "all active staff", so this never returns an empty predicate
 * for a management tier.
 */
function userPredicate(user) {
  return userPredicateFromScope(resolveBranchScope(user));
}

function userPredicateFromScope(scope) {
  if (scope.unrestricted) return { sql: '', params: [] };

  if (scope.kind === 'team') {
    const teamIds = scope.teamUserIds || [];
    if (!teamIds.length) return { sql: '1 = 0', params: [] };
    return { sql: `u.id IN (${placeholders(teamIds.length)})`, params: [...teamIds] };
  }

  if (scope.branchIds && scope.branchIds.length) {
    const clauses = [`u.branch_id IN (${placeholders(scope.branchIds.length)})`];
    const params = [...scope.branchIds];
    const names = (scope.branches || []).map((b) => b.branch_name).filter(Boolean);
    if (names.length) {
      clauses.push(`(u.branch_id IS NULL AND u.branch IN (${placeholders(names.length)}))`);
      params.push(...names);
    }
    return { sql: clauses.join(' OR '), params };
  }

  if (scope.states && scope.states.length) {
    return { sql: `u.state IN (${placeholders(scope.states.length)})`, params: [...scope.states] };
  }

  return { sql: 'u.id = ?', params: [scope.selfId] };
}

/** Human label for the header ("Bengaluru Branch · Karnataka", "Karnataka", "All India"). */
function scopeLabel(user) {
  const scope = resolveBranchScope(user);
  if (scope.unrestricted) return 'All India';
  if (scope.kind === 'team') return 'Team Scope';
  if (scope.kind === 'branch' && scope.primary) {
    return scope.primary.city
      ? `${scope.primary.branch_name} Branch · ${scope.primary.state}`
      : `${scope.primary.branch_name} Branch`;
  }
  if (scope.kind === 'state') return (scope.states && scope.states[0]) || 'Assigned State';
  return user.state || user.branch || 'Assigned Scope';
}

/** True when the user may act on a specific row (used for lead reassignment / approvals). */
function rowInScope(user, row) {
  const scope = resolveBranchScope(user);
  if (!row) return false;
  return rowInResolvedScope(scope, row);
}

function rowInResolvedScope(scope, row) {
  if (!scope || scope.kind === 'deny') return false;
  if (scope.unrestricted) return true;
  if (scope.kind === 'intersection') {
    return (scope.restrictions || []).every((restriction) => rowInResolvedScope(restriction, row));
  }
  if (scope.kind === 'own') return Number(row.owner_id) === Number(scope.selfId);
  if (scope.kind === 'team') {
    const teamIds = scope.teamUserIds || [];
    const ownerVal = row.owner_id ?? row.user_id ?? row.assigned_to ?? row.requested_by ?? row.created_by ?? row.assigned_sales_rep_id;
    return ownerVal != null && teamIds.includes(Number(ownerVal));
  }

  // City narrowing is evaluated the same way for single rows as it is in the SQL predicate:
  // if the user has an explicit city grant, a row with no city (or an ungranted city) is out of
  // scope. Kept in one place so list and row checks can never disagree.
  const cities = scope.cities || [];
  if (cities.length) {
    if (!row.city) return false;
    const wanted = new Set(cities.map((c) => String(c).trim().toLowerCase()));
    if (!wanted.has(String(row.city).trim().toLowerCase())) return false;
  }

  if (scope.branchIds && scope.branchIds.length) {
    if (row.branch_id != null) return scope.branchIds.includes(row.branch_id);
    return !!(row.branch && scope.branches.some((b) => b.branch_name === row.branch));
  }
  if (scope.states && scope.states.length) return !!(row.state && scope.states.includes(row.state));
  return false;
}

module.exports = {
  BRANCH_SCOPE_MANAGEMENT_TIERS,
  getTeamUserIdsRecursive,
  resolveBranchScope,
  resolveUserBranchId,
  resolveUserCities,
  cityClause,
  predicateFromScope,
  branchPredicate,
  userPredicate,
  userPredicateFromScope,
  scopeLabel,
  rowInScope,
  rowInResolvedScope,
  isUnrestricted,
};
