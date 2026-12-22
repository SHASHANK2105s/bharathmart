const db = require('../db');
const { canonicalState, getServiceAssignmentRules } = require('../routes/settings');

/**
 * Evaluates whether a service engineer is actively available for new assignments right now.
 * Strictly excludes staff 'On Break' or 'Not Checked In'.
 */
function isEngineerAvailable(user, todayAttendanceMap, totalAttendanceRecordsToday) {
  if (user.is_active !== 1) return false;
  // 12 Dec 2026 (HR panel completion): approved leave covering today blocks NEW automatic assignments.
  try { const day = require('./hrms-geo').getTodayKolkataISO(); if (db.prepare("SELECT 1 FROM employee_leaves WHERE user_id = ? AND status = 'approved' AND start_date <= ? AND end_date >= ?").get(user.id, day, day)) return false; } catch (_) { /* no leave table yet */ }

  const attStatus = todayAttendanceMap ? todayAttendanceMap.get(user.id) : null;

  // 1. Explicitly on break (either in user status or attendance log)
  if (user.availability_status === 'On Break' || attStatus === 'on_break') {
    return false;
  }

  // 25 Nov 2026: the Super Admin can switch off the punch-in rule (Setup → Operations rules, services/ops-rules.js).
  // Off: anyone not on a break and not checked out for the day is considered.
  let requirePunch = true;
  try { requirePunch = require('./ops-rules').getRules().service_require_punch_in; } catch (_) { requirePunch = true; }
  if (!requirePunch) return attStatus !== 'checked_out';

  // 2. Explicitly not checked in / checked out
  if (user.availability_status === 'Not Checked In' || attStatus === 'checked_out') {
    return false;
  }

  // 3. Checked in today
  if (attStatus === 'checked_in') {
    return true;
  }

  // 4. If attendance tracking has records today but this engineer didn't check in
  if (totalAttendanceRecordsToday > 0) {
    return false;
  }

  // 5. Test/simulation fallback when no attendance records exist for today
  return user.availability_status === 'Active' || !user.availability_status;
}

/**
 * Counts open service complaints currently assigned to an engineer.
 */
function countOpenServiceComplaints(engineerId) {
  const row = db.prepare(
    "SELECT COUNT(*) as count FROM service_complaints WHERE owner_id = ? AND status NOT IN ('resolved', 'closed')"
  ).get(engineerId);
  return row ? row.count : 0;
}

/**
 * Finds the best Service Engineer to handle a complaint based on:
 * 1. Geographical territory: City match preferred, fallback to State match
 * 2. Product specialization: Product match preferred, fallback to generalists
 * 3. Real-time availability: Excludes staff on break / not checked in
 * 4. Selection method: 'workload' (lowest open tickets) or 'round_robin' (longest unassigned)
 *
 * If no engineer qualifies or is available, returns { engineer: null, failureReason }
 */
function findBestServiceEngineer({ state, city, product, priority, excludeUserIds = [] } = {}) {
  const rules = getServiceAssignmentRules();
  const method = rules.method || 'workload';

  const finalState = canonicalState(state);
  if (!finalState) {
    return {
      engineer: null,
      method,
      failureReason: `State "${state || ''}" is not within Technopac operating territory`,
    };
  }

  // 1. Candidate pool: active service engineers in the state
  const stateEngineers = db.prepare(`
    SELECT id, name, email, state, branch, assigned_cities, assigned_products, last_assigned_at, availability_status, is_active
    FROM users
    WHERE role = 'staff' AND tier = 'service_engineer' AND is_active = 1 AND lower(trim(state)) = lower(trim(?))
  `).all(finalState).filter((u) => !excludeUserIds.includes(u.id));

  if (!stateEngineers.length) {
    return {
      engineer: null,
      method,
      failureReason: `No active service engineer found covering state "${finalState}"`,
    };
  }

  // 2. City-level matching
  let geoPool = stateEngineers;
  let cityMatched = false;

  if (city && city.trim()) {
    const wantedCity = city.trim().toLowerCase();
    const cityMatches = stateEngineers.filter((u) => {
      const cities = (u.assigned_cities || '').split(',').map((c) => c.trim().toLowerCase()).filter(Boolean);
      return cities.includes(wantedCity);
    });

    if (cityMatches.length > 0) {
      geoPool = cityMatches;
      cityMatched = true;
    } else if (!rules.allow_cross_city_fallback) {
      return {
        engineer: null,
        method,
        failureReason: `No service engineer specifically covers city "${city.trim()}" in ${finalState} (cross-city fallback disabled)`,
      };
    }
  }

  // 3. Product / Machine specialization matching
  let productPool = geoPool;
  if (product && product.trim()) {
    const wantedProduct = product.trim().toLowerCase();
    const specialists = geoPool.filter((u) => {
      const products = (u.assigned_products || '').split(',').map((p) => p.trim().toLowerCase()).filter(Boolean);
      return products.includes(wantedProduct);
    });

    if (specialists.length > 0) {
      productPool = specialists;
    } else {
      // Check for generalists (blank assigned_products covers all machines)
      const generalists = geoPool.filter((u) => !u.assigned_products || !u.assigned_products.trim());
      if (generalists.length > 0) {
        productPool = generalists;
      } else {
        return {
          engineer: null,
          method,
          failureReason: `No service engineer certified for product "${product.trim()}" in ${finalState}`,
        };
      }
    }
  }

  // 4. Availability check (attendance & break status)
  const today = new Date().toISOString().slice(0, 10);
  const attendanceRows = db.prepare('SELECT user_id, status FROM attendance WHERE work_date = ?').all(today);
  const attendanceMap = new Map(attendanceRows.map((r) => [r.user_id, r.status]));
  const totalAttendanceToday = attendanceRows.length;

  const availableEngineers = productPool.filter((u) =>
    isEngineerAvailable(u, attendanceMap, totalAttendanceToday)
  );

  if (!availableEngineers.length) {
    const locDescription = cityMatched ? `city "${city.trim()}"` : `state "${finalState}"`;
    return {
      engineer: null,
      method,
      failureReason: `All qualified service engineers for ${locDescription} are currently unavailable (On Break or Not Checked In)`,
    };
  }

  // 5. Selection algorithm
  let chosen = null;
  if (method === 'round_robin') {
    // Round-robin: engineer who has waited longest since last assignment
    availableEngineers.sort((a, b) => (a.last_assigned_at || 0) - (b.last_assigned_at || 0) || a.id - b.id);
    chosen = availableEngineers[0];
  } else {
    // Workload mode (default): engineer with lowest open complaints, tiebreak with last_assigned_at
    const withWorkload = availableEngineers.map((e) => ({
      ...e,
      openComplaints: countOpenServiceComplaints(e.id),
    }));

    withWorkload.sort((a, b) =>
      a.openComplaints - b.openComplaints || (a.last_assigned_at || 0) - (b.last_assigned_at || 0) || a.id - b.id
    );
    chosen = withWorkload[0];
  }

  return {
    engineer: chosen,
    method,
    failureReason: null,
  };
}

/**
 * Lists eligible engineers for a given complaint context, along with current workload and availability.
 * Useful for the UI reassignment dialog and Super Admin inspection.
 */
function listEligibleServiceEngineers({ state, city, product } = {}) {
  const finalState = canonicalState(state);
  if (!finalState) return [];

  const engineers = db.prepare(`
    SELECT id, name, email, state, branch, assigned_cities, assigned_products, last_assigned_at, availability_status, is_active
    FROM users
    WHERE role = 'staff' AND tier = 'service_engineer' AND is_active = 1 AND lower(trim(state)) = lower(trim(?))
    ORDER BY name ASC
  `).all(finalState);

  const today = new Date().toISOString().slice(0, 10);
  const attendanceRows = db.prepare('SELECT user_id, status FROM attendance WHERE work_date = ?').all(today);
  const attendanceMap = new Map(attendanceRows.map((r) => [r.user_id, r.status]));
  const totalAttendanceToday = attendanceRows.length;

  return engineers.map((eng) => {
    const available = isEngineerAvailable(eng, attendanceMap, totalAttendanceToday);
    const openCount = countOpenServiceComplaints(eng.id);
    const cities = (eng.assigned_cities || '').split(',').map((c) => c.trim()).filter(Boolean);
    const products = (eng.assigned_products || '').split(',').map((p) => p.trim()).filter(Boolean);

    const matchesCity = !city || !cities.length || cities.map((c) => c.toLowerCase()).includes(city.trim().toLowerCase());
    const matchesProduct = !product || !products.length || products.map((p) => p.toLowerCase()).includes(product.trim().toLowerCase());

    return {
      ...eng,
      available,
      open_complaints_count: openCount,
      matches_city: matchesCity,
      matches_product: matchesProduct,
      is_qualified: matchesCity && matchesProduct,
    };
  });
}

module.exports = {
  findBestServiceEngineer,
  listEligibleServiceEngineers,
  countOpenServiceComplaints,
  isEngineerAvailable,
};

