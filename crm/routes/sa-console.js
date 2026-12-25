'use strict';

// Super Admin Control Centre API (10 Dec 2026). Super Admin only, read-only: the panel registry, the company
// overview, the approval-matrix index and the Inside Sales administration pages (services/sa-console.js).
// Changes are made through the existing guarded endpoints; the only write here is the source on/off switch (23 Dec 2026).
const express = require('express');
const { requireAuth, requireTier } = require('../middleware/auth');
const svc = require('../services/sa-console');

const router = express.Router();
router.use(requireAuth);
router.use(requireTier('super_admin'));

const send = (fn) => (req, res) => {
  try { res.json(fn(req)); } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    console.error('[sa-console]', e.message);
    res.status(500).json({ error: 'Could not load this page' });
  }
};

router.get('/registry', send(() => svc.registry()));
router.get('/overview', send(() => svc.overview()));
router.get('/approval-matrix', send(() => svc.approvalMatrix()));
router.get('/integrations', send(() => ({ items: svc.integrationStatus() })));
// 23 Dec 2026 (Inside Sales Batch D): the one write here. Switches an enquiry source off / on (reason required, audited);
// the adapter then refuses deliveries with 503 (services/integration-health.js). Credentials stay with IT.
router.put('/integrations/:key/switch', express.json(), send((req) => require('../services/integration-health').setSwitch(String(req.params.key), (req.body || {}).enabled, (req.body || {}).reason, req.user)));

const IS = `/panels/${svc.INSIDE_SALES_PANEL}`;
router.get(`${IS}/dashboard`, send((req) => svc.isDashboard(req.user, req.query)));
router.get(`${IS}/access`, send(() => svc.isAccess()));
router.get(`${IS}/workflow`, send(() => svc.isWorkflow()));
router.get(`${IS}/coverage`, send(() => svc.isCoverage()));
router.get(`${IS}/assignment`, send(() => svc.isAssignment()));
router.get(`${IS}/assignment/preview`, send((req) => svc.assignmentPreview(req.query)));
router.get(`${IS}/sla`, send((req) => svc.isSla(req.user, req.query)));
router.get(`${IS}/sources`, send(() => svc.isSources()));
router.get(`${IS}/routing`, send(() => svc.isRouting()));
router.get(`${IS}/exceptions`, send((req) => svc.isExceptions(req.user)));
router.get(`${IS}/notifications`, send(() => svc.isNotifications()));
router.get(`${IS}/activity`, send((req) => svc.isActivity(req.query)));

// Sales Engineer administration (panel 2.6, 11 Dec 2026). Read-only; edits go through the existing guarded endpoints.
const SE = `/panels/${svc.SE_PANEL}`;
router.get(`${SE}/team`, send(() => svc.seTeam()));
router.get(`${SE}/calling`, send(() => svc.seCalling()));
router.get(`${SE}/sources`, send(() => svc.seSources()));
router.get(`${SE}/commercial`, send(() => svc.seCommercial()));
router.get(`${SE}/exceptions`, send(() => svc.seExceptions()));
router.get(`${SE}/activity`, send((req) => svc.seActivity(req.query)));

// A panel whose administration is not built yet answers with its status only (never a fake settings page).
router.get('/panels/:panelId/:section', (req, res) => {
  const reg = svc.registry();
  const panel = reg.panels.find((p) => p.id === req.params.panelId);
  if (!panel) return res.status(404).json({ error: 'Unknown panel' });
  if (!panel.sections.some((s) => s.id === req.params.section)) return res.status(404).json({ error: `${panel.name} has no "${req.params.section}" page` });
  res.json({ panel });
});

module.exports = router;
