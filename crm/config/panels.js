'use strict';

// One sign-in address per panel (24 Oct 2026, owner request): http://<host>/<slug> opens the CRM login page titled for
// that panel, and only accounts whose tier belongs to the panel may stay signed in there. The address is a convenience
// only - every permission is still enforced on the server per user. Single source for server.js (routes) and the
// browser (served as /js/panels-config.js, read by public/js/panel-entry.js).
const PANELS = {
  superadmin: { label: 'Super Admin', tiers: ['super_admin'] },
  itadmin: { label: 'IT Administrator', tiers: ['crm_admin'] },
  management: { label: 'Management', tiers: ['sales_head', 'sales_director', 'management_viewer'] },
  statehead: { label: 'State Head', tiers: ['state_head'] },
  branchhead: { label: 'Branch Head', tiers: ['branch_head'] },
  salesmanager: { label: 'Sales Manager', tiers: ['sales_manager'] },
  salesengineer: { label: 'Sales Engineer', tiers: ['sales_engineer', 'sales_executive'] },
  // Separate demo role; shares CRM data/services but has no legacy Sales Engineer payment/order rights.
  salesopportunity: { label: 'Sales Opportunity Panel', tiers: ['sales_opportunity', 'super_admin'] },
  insidesales: { label: 'Inside Sales', tiers: ['inside_sales'] },
  servicemanager: { label: 'Service Manager', tiers: ['service_manager'] },
  serviceengineer: { label: 'Service Engineer', tiers: ['service_engineer'] },
  support: { label: 'Service Coordinator', tiers: ['support'] },
  amccoordinator: { label: 'AMC Coordinator', tiers: ['amc_coordinator'] },
  production: { label: 'Production', tiers: ['production'] },
  purchase: { label: 'Purchase & Stores', tiers: ['purchase_stores'] },
  accounts: { label: 'Accounts', tiers: ['accounts'] },
  marketing: { label: 'Marketing', tiers: ['marketing_manager', 'sub_marketer'] },
  hradmin: { label: 'HR Administrator', tiers: ['hr_admin'] },
  dealer: { label: 'Dealer', tiers: ['dealer', 'dealer_partner'] },
};

// The panel address for a tier (first match), or null.
function slugForTier(tier) {
  return Object.keys(PANELS).find((s) => PANELS[s].tiers.includes(tier)) || null;
}

module.exports = { PANELS, slugForTier };
