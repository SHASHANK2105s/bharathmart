'use strict';

// Production panel API (services/production-panel.js). Behind requireAuth + requirePasswordChanged (server.js) and the
// Production & QC view right. Starting production, dispatch and installation still go through /api/orders.
const { requireExportPermission: needExport } = require('../middleware/auth'); // 5 Dec 2026: downloads need the Export right
const express = require('express');
const multer = require('multer');
const { requireModulePermission } = require('../middleware/auth');
const { requireControlCentreContext } = require('../services/rbac-discount-engine');
const svc = require('../services/production-panel');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });
try { svc.ensureSchema(); } catch (_) { /* created again on first use */ }
router.use(requireControlCentreContext({
  production_qc: 'production.qc',
  order_management: 'production.orders',
  production_release: 'production.dispatch',
  technical_data: 'production.technical',
  product_master: 'production.bom',
  purchase_inventory: 'production.material_requests',
}));
router.use(requireModulePermission('production_qc', 'V'));
const EDIT = requireModulePermission('production_qc', ['E', 'A']);

const send = (res, fn, what) => {
  try { res.json(fn()); } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message, ...(e.extra || {}) });
    console.error('[production-panel]', e.message);
    res.status(500).json({ error: `Could not ${what}` });
  }
};
const withFile = (req, res, next) => upload.single('file')(req, res, (err) => {
  if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'The file is larger than 10 MB' : (err.message || 'File upload error') });
  next();
});

router.get('/', (req, res) => send(res, () => svc.buildProductionPanel(req.user, req.query), 'load the Production panel'));
router.get('/jobs/:id', (req, res) => send(res, () => svc.jobDetail(req.user, req.params.id), 'load the job'));
router.post('/jobs/:id/started', EDIT, (req, res) => send(res, () => svc.markStarted(req.user, req.params.id), 'record the start'));
router.patch('/jobs/:id', EDIT, (req, res) => send(res, () => svc.updateJob(req.user, req.params.id, req.body || {}), 'update the job'));
router.patch('/jobs/:id/stages/:stage', EDIT, (req, res) => send(res, () => svc.setStage(req.user, req.params.id, req.params.stage, req.body || {}), 'update the stage'));
router.post('/jobs/:id/materials', EDIT, (req, res) => send(res, () => svc.addMaterial(req.user, req.params.id, req.body || {}), 'add the material'));
router.patch('/jobs/:id/materials/:mid', EDIT, (req, res) => send(res, () => svc.updateMaterial(req.user, req.params.id, req.params.mid, req.body || {}), 'update the material'));
router.post('/jobs/:id/qc', EDIT, withFile, (req, res) => send(res, () => svc.addQc(req.user, req.params.id, req.body || {}, req.file), 'record the test'));
router.post('/jobs/:id/issues', EDIT, (req, res) => send(res, () => svc.addIssue(req.user, req.params.id, req.body || {}), 'report the issue'));
router.post('/jobs/:id/issues/:iid/resolve', EDIT, (req, res) => send(res, () => svc.resolveIssue(req.user, req.params.id, req.params.iid, req.body || {}), 'resolve the issue'));
router.post('/jobs/:id/changes', EDIT, (req, res) => send(res, () => svc.addChange(req.user, req.params.id, req.body || {}), 'raise the change request'));
// Approve / reject is checked in the service (approve right, never your own request); customer approval needs edit.
router.patch('/jobs/:id/changes/:cid', (req, res) => send(res, () => svc.updateChange(req.user, req.params.id, req.params.cid, req.body || {}), 'update the change request'));
router.post('/jobs/:id/documents', EDIT, withFile, (req, res) => send(res, () => svc.addDocument(req.user, req.params.id, req.body || {}, req.file), 'upload the document'));
// 3 Dec 2026 (spec 2.12 rebuild, services/production-plan.js): configuration, planning, tasks, inspections, machine tests,
// completion, workload and reports. Approvals are checked in the service (approve right, never your own record).
const plan = require('../services/production-plan');
router.get('/config', (req, res) => send(res, () => plan.stageConfig(req.user), 'load the production settings'));
router.put('/config/stages', (req, res) => send(res, () => plan.saveStageConfig(req.user, req.body || {}), 'save the stages'));
router.put('/config/dispatch', (req, res) => send(res, () => plan.saveDispatchSettings(req.user, req.body || {}), 'save the dispatch rules'));
router.get('/workload', (req, res) => send(res, () => plan.workload(req.user), 'load the workload'));
router.get('/reports', (req, res) => send(res, () => plan.report(req.user, req.query), 'load the report'));
router.get('/reports/export', needExport('production_qc'), (req, res) => {
  try { const f = plan.reportCsv(req.user, req.query); res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Content-Disposition', `attachment; filename="${f.name}"`); res.send(f.body); }
  catch (e) { res.status(e.status || 500).json({ error: e.status ? e.message : 'Could not export the report' }); }
});
router.patch('/jobs/:id/plan', EDIT, (req, res) => send(res, () => plan.updatePlan(req.user, req.params.id, req.body || {}), 'save the plan'));
router.patch('/jobs/:id/stages/:stage/plan', EDIT, (req, res) => send(res, () => plan.planStage(req.user, req.params.id, req.params.stage, req.body || {}), 'save the stage plan'));
router.post('/jobs/:id/tasks', EDIT, (req, res) => send(res, () => plan.addTask(req.user, req.params.id, req.body || {}), 'add the task'));
router.patch('/jobs/:id/tasks/:tid', (req, res) => send(res, () => plan.updateTask(req.user, req.params.id, req.params.tid, req.body || {}), 'update the task'));
router.post('/jobs/:id/inspections', EDIT, (req, res) => send(res, () => plan.addInspection(req.user, req.params.id, req.body || {}), 'record the inspection'));
router.post('/jobs/:id/tests', EDIT, (req, res) => send(res, () => plan.addTest(req.user, req.params.id, req.body || {}), 'record the machine test'));
router.post('/jobs/:id/tests/:tid/decision', (req, res) => send(res, () => plan.decideTest(req.user, req.params.id, req.params.tid, req.body || {}), 'save the decision'));
router.post('/jobs/:id/completion', EDIT, (req, res) => send(res, () => plan.submitCompletion(req.user, req.params.id, req.body || {}), 'submit for completion'));
router.post('/jobs/:id/completion/decision', (req, res) => send(res, () => plan.decideCompletion(req.user, req.params.id, req.body || {}), 'save the decision'));

router.get('/jobs/:id/files/:kind/:fid', (req, res) => {
  try {
    const f = svc.fileFor(req.user, req.params.id, req.params.kind === 'qc' ? 'qc' : 'doc', req.params.fid);
    res.download(f.path, f.name);
  } catch (e) { res.status(e.status || 500).json({ error: e.status ? e.message : 'Could not open the file' }); }
});

// 12 Dec 2026 (Production brief): v2 panel screens (services/production-v2.js). Every write re-checks its own right in the
// service; EDIT here is only the first gate. Super Admin rules need a reason (X-Change-Reason header or body.reason).
const v2 = require('../services/production-v2');
try { v2.ensure(); } catch (_) { /* created again on first use */ }
const reasonOf = (req) => { const h = req.get('X-Change-Reason'); let r = (req.body && req.body.reason) || ''; try { if (h) r = decodeURIComponent(h); } catch (_) { r = h; } return r; };
router.get('/v2/dashboard', (req, res) => send(res, () => v2.dashboard(req.user, req.query), 'load the dashboard'));
router.get('/v2/orders', (req, res) => send(res, () => v2.orders(req.user, req.query), 'load the production orders'));
router.get('/v2/orders/:id', (req, res) => send(res, () => v2.orderDetail(req.user, req.params.id), 'load the production order'));
router.post('/v2/orders/:id/accept', EDIT, (req, res) => send(res, () => v2.acceptOrder(req.user, req.params.id, req.body || {}), 'accept the order'));
router.patch('/v2/orders/:id/location', EDIT, (req, res) => send(res, () => v2.setLocation(req.user, req.params.id, req.body || {}), 'save the location'));
router.post('/v2/orders/:id/units/:unit/serial', EDIT, (req, res) => send(res, () => v2.setSerial(req.user, req.params.id, req.params.unit, req.body || {}), 'save the serial number'));
router.post('/v2/orders/:id/units/:unit/complete', EDIT, (req, res) => send(res, () => v2.completeUnit(req.user, req.params.id, req.params.unit, req.body || {}), 'complete the machine'));
router.post('/v2/orders/:id/bom/submit', EDIT, (req, res) => send(res, () => v2.submitBom(req.user, req.params.id, req.body || {}), 'submit the BOM'));
router.post('/v2/orders/:id/bom/decision', (req, res) => send(res, () => v2.decideBom(req.user, req.params.id, req.body || {}), 'save the BOM decision'));
router.post('/v2/orders/:id/bom/request', EDIT, (req, res) => send(res, () => v2.requestFromBom(req.user, req.params.id, req.body || {}), 'raise the material request'));
router.post('/v2/orders/:id/inspections', EDIT, (req, res) => send(res, () => v2.recordInspection(req.user, req.params.id, req.body || {}), 'record the inspection'));
router.post('/v2/orders/:id/tests', EDIT, (req, res) => send(res, () => v2.recordTest(req.user, req.params.id, req.body || {}), 'record the machine test'));
router.post('/v2/orders/:id/issues', EDIT, (req, res) => send(res, () => v2.createIssue(req.user, req.params.id, req.body || {}), 'report the issue'));
router.post('/v2/issues/:iid', (req, res) => send(res, () => v2.issueAction(req.user, req.params.iid, req.body || {}), 'update the issue'));
router.post('/v2/orders/:id/packed', EDIT, (req, res) => send(res, () => v2.markPacked(req.user, req.params.id, req.body || {}), 'confirm packing'));
router.post('/v2/orders/:id/dispatch-release', (req, res) => send(res, () => v2.releaseDispatch(req.user, req.params.id, req.body || {}), 'approve the dispatch'));
router.get('/v2/orders/:id/handover-pack', (req, res) => send(res, () => v2.handoverPack(req.user, req.params.id), 'load the handover pack'));
router.post('/v2/orders/:id/handover', EDIT, (req, res) => send(res, () => v2.handover(req.user, req.params.id, req.body || {}), 'hand over to Service'));
router.get('/v2/cards', (req, res) => send(res, () => v2.cards(req.user, req.query), 'load the job cards'));
router.get('/v2/cards/:cid', (req, res) => send(res, () => v2.cardDetail(req.user, req.params.cid), 'load the job card'));
router.post('/v2/orders/:id/cards', EDIT, (req, res) => send(res, () => v2.createCard(req.user, req.params.id, req.body || {}), 'create the job card'));
router.post('/v2/cards/:cid/action', (req, res) => send(res, () => v2.cardAction(req.user, req.params.cid, req.body || {}), 'update the job card'));
router.get('/v2/work-orders', (req, res) => send(res, () => v2.workOrders(req.user, req.query), 'load the work orders'));
router.patch('/v2/orders/:id/work-orders/:stage', EDIT, (req, res) => send(res, () => v2.planWorkOrder(req.user, req.params.id, req.params.stage, req.body || {}), 'save the work order'));
router.get('/v2/stages', (req, res) => send(res, () => v2.stagesList(req.user, req.query), 'load the stages'));
router.get('/v2/quality', (req, res) => send(res, () => v2.qualityList(req.user, req.query), 'load the quality list'));
router.get('/v2/dispatch', (req, res) => send(res, () => v2.dispatchList(req.user, req.query), 'load dispatch readiness'));
router.get('/v2/reports', (req, res) => send(res, () => v2.report(req.user, req.query), 'load the report'));
router.get('/v2/reports/export', needExport('production_qc'), (req, res) => {
  try { const out = v2.reportCsv(req.user, req.query); res.set('Content-Type', 'text/csv; charset=utf-8'); res.set('Content-Disposition', `attachment; filename="${out.name}"`); res.send(out.body); } catch (e) { res.status(e.status || 500).json({ error: e.status ? e.message : 'Could not export the report' }); }
});
router.get('/v2/notifications', (req, res) => send(res, () => v2.notifications(req.user, req.query), 'load the notifications'));
router.post('/v2/notifications/read', (req, res) => send(res, () => v2.markRead(req.user, req.body || {}), 'mark the notifications'));
router.get('/v2/settings', (req, res) => send(res, () => v2.adminSettings(req.user), 'load the Production rules'));
router.put('/v2/settings', (req, res) => send(res, () => v2.saveSettings(req.user, req.body || {}, reasonOf(req)), 'save the Production rules'));

module.exports = router;
