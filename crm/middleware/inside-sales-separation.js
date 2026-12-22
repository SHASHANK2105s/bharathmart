'use strict';

/**
 * Three-panel brief s5 (12 Dec 2026): Service and AMC work moved out of Inside Sales. Sales enquiries go to Inside Sales,
 * service requests to the Support / Service Coordinator and AMC requests to the AMC Coordinator.
 *
 * Enforced on the server, not only by hiding menus: an Inside Sales login is refused on the service ticket and AMC APIs
 * (read and write). Records, IDs and history are untouched; the Support / AMC Coordinator panels and the managers keep
 * full use of the same APIs. Inside Sales can still classify an unclear request on its Request Type Verification queue
 * (POST /api/enquiry-desk/routing/:leadId/classify), which hands a service request to the shared intake without these APIs.
 */
const MOVED = {
  service: 'Service requests are handled in the Support / Service Coordinator panel. Use Request Type Verification to send an unclear enquiry there.',
  amc: 'AMC requests are handled in the AMC Coordinator panel. Use Request Type Verification to send an unclear enquiry there.',
};
function blockInsideSales(kind) {
  return (req, res, next) => {
    if (req.user && req.user.tier === 'inside_sales' && req.user.role !== 'admin') {
      return res.status(403).json({ error: MOVED[kind], code: 'MOVED_OUT_OF_INSIDE_SALES' });
    }
    return next();
  };
}
module.exports = { blockInsideSales, MOVED };
