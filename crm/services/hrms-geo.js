/**
 * TECHNOPAC HRMS — GEOLOCATION & TIME SERVICES
 * - Haversine distance calculation in meters
 * - Branch Geofence validation with zero-seed support
 * - Coordinate bounds validation ([-90, 90], [-180, 180])
 * - Asia/Kolkata late-cutoff calculation with configurable threshold
 */

const R_EARTH_METERS = 6371000;

/**
 * Calculates great-circle distance between two GPS coordinates in meters.
 */
function calculateHaversineDistance(lat1, lon1, lat2, lon2) {
  const toRad = deg => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R_EARTH_METERS * c;
}

/**
 * Parses configurable late cutoff from env (format "HH:MM", default "09:45").
 */
function getLateCutoffMinutes() {
  // H4: shift start + grace from the HR attendance policy when HR has configured one;
  // otherwise the existing LATE_CUTOFF behaviour is unchanged.
  try { const fromPolicy = require('./hrms-policy').lateCutoffMinutes(); if (fromPolicy !== null) return fromPolicy; } catch (_) {}
  const cutoffStr = process.env.LATE_CUTOFF || '09:45';
  const parts = cutoffStr.split(':').map(Number);
  const h = isNaN(parts[0]) ? 9 : parts[0];
  const m = isNaN(parts[1]) ? 45 : parts[1];
  return h * 60 + m;
}

/**
 * Validates that GPS latitude is in [-90, 90] and longitude is in [-180, 180].
 */
function isValidCoordinates(lat, lng) {
  if (lat == null || lng == null) return false;
  const numLat = Number(lat);
  const numLng = Number(lng);
  if (isNaN(numLat) || isNaN(numLng)) return false;
  return numLat >= -90 && numLat <= 90 && numLng >= -180 && numLng <= 180;
}

/**
 * Checks whether a given timestamp (Date object or epoch ms) is past the late cutoff in Asia/Kolkata.
 */
function isLateInKolkata(dateInput = new Date()) {
  const dateObj = (dateInput instanceof Date) ? dateInput : new Date(dateInput);
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: 'numeric',
    hour12: false
  });
  const parts = formatter.formatToParts(dateObj);
  const hour = parseInt(parts.find(p => p.type === 'hour')?.value || '0', 10);
  const minute = parseInt(parts.find(p => p.type === 'minute')?.value || '0', 10);
  return (hour * 60 + minute) > getLateCutoffMinutes();
}

/**
 * Returns today's ISO date string ("YYYY-MM-DD") in Asia/Kolkata timezone.
 */
function getTodayKolkataISO(dateInput = new Date()) {
  const dateObj = (dateInput instanceof Date) ? dateInput : new Date(dateInput);
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });
  return formatter.format(dateObj);
}

/** Returns stable Asia/Kolkata calendar-day bounds for an instant. */
function getKolkataDayBounds(dateInput = new Date()) {
  const date = getTodayKolkataISO(dateInput);
  const start = new Date(`${date}T00:00:00+05:30`).getTime();
  return { date, start, end: start + 24 * 60 * 60 * 1000 - 1 };
}

/** Converts a CRM calendar date and wall-clock time into an epoch in Asia/Kolkata. */
function parseKolkataDateTime(date, time = '09:00') {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)
      || typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return NaN;
  const parsed = new Date(`${date}T${time}:00+05:30`);
  if (!Number.isFinite(parsed.getTime()) || getTodayKolkataISO(parsed) !== date) return NaN;
  return parsed.getTime();
}

/**
 * Validates check-in coordinates against a branch geofence record and accuracy.
 * 
 * Rules:
 * 1. Missing GPS -> geo_valid = 0, flag_reason = 'No Geo Location'
 * 2. Invalid coordinates (out of range) -> geo_valid = 0, flag_reason = 'Invalid GPS coordinates'
 * 3. Low accuracy (> 100m) -> flagged
 * 4. No geofence configured -> geo_valid = null, flag_reason = 'No geofence configured'
 * 5. Inside radius -> geo_valid = 1
 * 6. Outside radius -> geo_valid = 0, flag_reason = 'Outside geofence'
 */
function validateGeofence(lat, lng, geofenceRecord, accuracyMeters = null) {
  // 1. Missing coordinates
  if (lat == null || lng == null || lat === '' || lng === '') {
    return {
      geo_valid: 0,
      flag_reason: 'No Geo Location',
      distance_m: null
    };
  }

  // 2. Out of bounds coordinates
  if (!isValidCoordinates(lat, lng)) {
    return {
      geo_valid: 0,
      flag_reason: 'Invalid GPS coordinates',
      distance_m: null
    };
  }

  const numLat = Number(lat);
  const numLng = Number(lng);

  // 3. Accuracy check (> 100m flagged)
  if (accuracyMeters != null && !isNaN(Number(accuracyMeters)) && Number(accuracyMeters) > 100) {
    return {
      geo_valid: 0,
      flag_reason: `Low GPS accuracy (${Math.round(accuracyMeters)}m > 100m)`,
      distance_m: null
    };
  }

  // 4. Branch has no geofence configured
  if (!geofenceRecord || geofenceRecord.lat == null || geofenceRecord.lng == null) {
    return {
      geo_valid: null,
      flag_reason: 'No geofence configured',
      distance_m: null
    };
  }

  // 5. Distance calculation
  const distance = calculateHaversineDistance(
    numLat,
    numLng,
    Number(geofenceRecord.lat),
    Number(geofenceRecord.lng)
  );

  // B-5 (15 Oct 2026): default 200 m when the branch geofence has no radius of its own.
  const radius = Number(geofenceRecord.radius_m) || 200;

  if (distance <= radius) {
    return {
      geo_valid: 1,
      flag_reason: null,
      distance_m: Math.round(distance)
    };
  }

  return {
    geo_valid: 0,
    flag_reason: `Outside geofence (${Math.round(distance)}m from ${geofenceRecord.branch_name || 'branch'}, allowed ${radius}m)`,
    distance_m: Math.round(distance)
  };
}

module.exports = {
  calculateHaversineDistance,
  getLateCutoffMinutes,
  isValidCoordinates,
  isLateInKolkata,
  getTodayKolkataISO,
  getKolkataDayBounds,
  parseKolkataDateTime,
  validateGeofence
};

