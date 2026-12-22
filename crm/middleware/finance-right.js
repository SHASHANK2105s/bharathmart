'use strict';

// Bridge the legacy Accounts payment/books routes to the same detailed Finance rights used by
// /api/finance. Sales-owned collection entry remains on its existing workflow and is not gated here.
const finance = require('../services/finance-panel');

function requireFinanceRight(right, { accountsOnly = false } = {}) {
  return (req, res, next) => {
    // The non-Accounts sales-collection bypass below is for sales-owned payment reports only;
    // Inside Sales must never use it to reach financial write or verification endpoints.
    if (req.user?.tier === 'inside_sales') {
      return res.status(403).json({ error: 'Inside Sales cannot access Finance or change financial records.', code: 'INSIDE_SALES_FINANCE_FORBIDDEN' });
    }
    if (accountsOnly && req.user?.tier !== 'accounts') return next();
    try {
      finance.assertRight(req.user, right);
      return next();
    } catch (error) {
      return res.status(error.status || 403).json({
        error: error.message || 'Finance permission denied',
        ...(error.code ? { code: error.code } : {}),
        ...(error.extra?.right ? { right: error.extra.right } : {}),
      });
    }
  };
}

module.exports = { requireFinanceRight };
