'use strict';

/** Enforce the approved Inside Sales role boundary at the API layer. */
function blockInsideSalesSalesActivity(req, res, next) {
  if (req.user && req.user.tier === 'inside_sales' && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    return res.status(403).json({ error: 'Inside Sales can monitor this work but cannot create or change Sales Engineer activities.', code: 'INSIDE_SALES_ACTIVITY_READ_ONLY' });
  }
  return next();
}

// Keep harmless view telemetry available, but do not let permission overrides allow Inside Sales
// to record customer-contact events that could resolve a Sales Engineer's first-contact SLA.
function blockInsideSalesCustomerActivity(req, res, next) {
  if (req.user && req.user.tier === 'inside_sales' && req.body && req.body.event_type !== 'viewed') {
    return res.status(403).json({ error: 'Inside Sales can read activity history but cannot record Sales Engineer customer interactions.', code: 'INSIDE_SALES_ACTIVITY_READ_ONLY' });
  }
  return next();
}

function blockInsideSalesTechnicalWrites(req, res, next) {
  if (req.user && req.user.tier === 'inside_sales') {
    return res.status(403).json({ error: 'Technical requirements are entered and maintained by the Sales Engineer.', code: 'INSIDE_SALES_TECHNICAL_DATA_READ_ONLY' });
  }
  return next();
}

function blockInsideSalesQuotationWrites(req, res, next) {
  if (req.user && req.user.tier === 'inside_sales' && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    return res.status(403).json({ error: 'Inside Sales can view quotations but cannot create or change them.', code: 'INSIDE_SALES_QUOTATIONS_READ_ONLY' });
  }
  return next();
}

module.exports = { blockInsideSalesSalesActivity, blockInsideSalesCustomerActivity, blockInsideSalesTechnicalWrites, blockInsideSalesQuotationWrites };
