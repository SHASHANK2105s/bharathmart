'use strict';

// Who places customer calls (Inside Sales boundary, 10 Dec 2026): Sales Engineer, Service Engineer,
// Support / Service Coordinator and AMC Coordinator. Every other role (including Inside Sales, Super Admin, CRM Admin,
// Sales Head / Director, State / Branch Head, Sales Manager, Service Manager, Accounts, Production, Marketing, HR ...)
// maintains and oversees - read-only call history and reports, no dialler, and the server refuses their calls.
// One list, used by the telephony API (enforcement) and by GET /settings/my-permissions (screens).
const CALLING_TIERS = Object.freeze(['sales_engineer', 'service_engineer', 'support', 'amc_coordinator']);
const CALLING_ROLE_LABEL = 'Sales Engineers, Service Engineers, Service Coordinators and AMC Coordinators';

function canPlaceCalls(user) {
  return Boolean(user) && CALLING_TIERS.includes(user.tier);
}

module.exports = { CALLING_TIERS, CALLING_ROLE_LABEL, canPlaceCalls };
