'use strict';
// Manager enquiry view (services/sh-enquiry-view.js, 4 Dec 2026): Pipeline / Enquiries "View" for State Head, Branch Head
// and senior management. Behind requireAuth + requirePasswordChanged (server.js); the service checks role and scope.
const express = require('express');
const svc = require('../services/sh-enquiry-view');

const router = express.Router();
const send = (res, fn, what, code = 200) => {
  try { res.status(code).json(fn()); } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    console.error('[sh-enquiry-view]', e.message);
    res.status(500).json({ error: `Could not ${what}` });
  }
};
router.get('/:id', (req, res) => send(res, () => svc.view(req.user, req.params.id), 'load the enquiry'));
router.post('/:id/sites', (req, res) => send(res, () => svc.addSite(req.user, req.params.id, req.body || {}), 'save the site', 201));
router.post('/:id/remarks', (req, res) => send(res, () => svc.addRemark(req.user, req.params.id, req.body || {}), 'save the remark', 201));

module.exports = router;
