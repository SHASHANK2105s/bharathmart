// Technopac's current operating structure: one branch in each listed state.
// Keep this as the single source of truth for lead routing and user access setup.
const BRANCH_STATES = ['Telangana', 'Andhra Pradesh', 'Karnataka', 'Kerala', 'Tamil Nadu'];

function canonicalState(value) {
  if (!value) return null;
  const normalized = String(value).trim().toLowerCase();
  return BRANCH_STATES.find((state) => state.toLowerCase() === normalized) || null;
}

function branchForState(value) {
  return canonicalState(value); // Branch names intentionally match state names for now.
}

// Approximate branch-office coordinates (state capital, as a placeholder until real office
// addresses are geocoded) — used only to flag attendance check-ins as within/outside a radius,
// never to block one; field staff legitimately check in away from the office.
const BRANCH_COORDINATES = {
  'Telangana': { lat: 17.3850, lng: 78.4867 },        // Hyderabad
  'Andhra Pradesh': { lat: 16.5062, lng: 80.6480 },   // Vijayawada
  'Karnataka': { lat: 12.9716, lng: 77.5946 },        // Bengaluru
  'Kerala': { lat: 8.5241, lng: 76.9366 },            // Thiruvananthapuram
  'Tamil Nadu': { lat: 13.0827, lng: 80.2707 },       // Chennai
};
const GEOFENCE_RADIUS_KM = parseFloat(process.env.GEOFENCE_RADIUS_KM) || 5;

module.exports = { BRANCH_STATES, canonicalState, branchForState, BRANCH_COORDINATES, GEOFENCE_RADIUS_KM };
