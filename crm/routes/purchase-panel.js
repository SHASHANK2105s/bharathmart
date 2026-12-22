'use strict';

// Purchase / Stores panel API (services/purchase-panel.js). Behind requireAuth + requirePasswordChanged (server.js) and
// the Purchase & inventory view right. Approvals are checked in the service (approve right, never your own PR / PO).
const { requireExportPermission: needExport } = require('../middleware/auth'); // 5 Dec 2026: downloads need the Export right
const express = require('express');
const { requireModulePermission } = require('../middleware/auth');
const { requireControlCentreContext } = require('../services/rbac-discount-engine');
const svc = require('../services/purchase-panel');

const router = express.Router();
try { svc.ensureSchema(); } catch (_) { /* created again on first use */ }
router.use(requireControlCentreContext({
  purchase_inventory: 'purchase.inventory',
  vendor_financials: 'purchase.suppliers',
  stock_valuation: 'purchase.inventory',
}));
router.use(requireModulePermission('purchase_inventory', 'V'));
const EDIT = requireModulePermission('purchase_inventory', ['C', 'E', 'A']);

const send = (res, fn, what) => {
  try { res.json(fn()); } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message, ...(e.extra || {}) });
    console.error('[purchase-panel]', e.message);
    res.status(500).json({ error: `Could not ${what}` });
  }
};
const b = (req) => req.body || {};

router.get('/', (req, res) => send(res, () => svc.summary(req.user), 'load the Purchase / Stores panel'));
router.get('/requirements', (req, res) => send(res, () => svc.requirements(req.user), 'load the requirements'));
router.get('/requests', (req, res) => send(res, () => svc.requests(req.user, req.query), 'load the purchase requests'));
router.get('/orders', (req, res) => send(res, () => svc.orders(req.user, req.query), 'load the purchase orders'));
router.get('/stock', (req, res) => send(res, () => svc.stock(req.user, req.query), 'load the stock'));
router.get('/stock/:id/movements', (req, res) => send(res, () => svc.movements(req.user, req.params.id), 'load the stock movements'));
router.get('/vendors', (req, res) => send(res, () => svc.vendors(req.user), 'load the vendors'));

router.post('/stock', EDIT, (req, res) => send(res, () => svc.addItem(req.user, b(req)), 'add the item'));
router.patch('/stock/:id', EDIT, (req, res) => send(res, () => svc.updateItem(req.user, req.params.id, b(req)), 'update the item'));
router.post('/stock/:id/adjust', EDIT, (req, res) => send(res, () => svc.adjust(req.user, req.params.id, b(req)), 'adjust the stock'));
router.post('/issue', EDIT, (req, res) => send(res, () => svc.issue(req.user, b(req)), 'issue the parts'));

router.post('/requests', EDIT, (req, res) => send(res, () => svc.createPr(req.user, b(req)), 'raise the purchase request'));
router.post('/requests/:id/submit', EDIT, (req, res) => send(res, () => svc.submitPr(req.user, req.params.id), 'submit the purchase request'));
router.post('/requests/:id/decision', (req, res) => send(res, () => svc.decidePr(req.user, req.params.id, b(req)), 'save the decision'));
router.post('/requests/:id/cancel', EDIT, (req, res) => send(res, () => svc.cancelPr(req.user, req.params.id, b(req)), 'cancel the purchase request'));

router.post('/orders', EDIT, (req, res) => send(res, () => svc.createPo(req.user, b(req)), 'raise the purchase order'));
router.post('/orders/:id/submit', EDIT, (req, res) => send(res, () => svc.submitPo(req.user, req.params.id), 'submit the purchase order'));
router.post('/orders/:id/decision', (req, res) => send(res, () => svc.decidePo(req.user, req.params.id, b(req)), 'save the decision'));
router.post('/orders/:id/sent', EDIT, (req, res) => send(res, () => svc.sendPo(req.user, req.params.id), 'mark the purchase order sent'));
router.post('/orders/:id/cancel', EDIT, (req, res) => send(res, () => svc.cancelPo(req.user, req.params.id, b(req)), 'cancel the purchase order'));
router.post('/orders/:id/receive', EDIT, (req, res) => send(res, () => svc.receive(req.user, req.params.id, b(req)), 'record the goods receipt'));

router.post('/vendors', EDIT, (req, res) => send(res, () => svc.addVendor(req.user, b(req)), 'add the vendor'));
router.patch('/vendors/:id', EDIT, (req, res) => send(res, () => svc.updateVendor(req.user, req.params.id, b(req)), 'update the vendor'));

// ---- Spec 2.13 Phase 2 (3 Dec 2026): services/stores-plan.js
const sp = require('../services/stores-plan');
const multer = require('multer');
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });
const withFile = (req, res, next) => upload.single('file')(req, res, (err) => {
  if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'The file is larger than 10 MB' : (err.message || 'File upload error') });
  next();
});
router.get('/dashboard', (req, res) => send(res, () => sp.dashboard(req.user, req.query), 'load the dashboard'));
router.get('/config', (req, res) => send(res, () => ({ rules: sp.rules() }), 'load the rules'));
router.put('/config', (req, res) => send(res, () => ({ rules: sp.saveRules(req.user, b(req)) }), 'save the rules'));
router.get('/reports', (req, res) => send(res, () => sp.report(req.user, req.query.kind || 'stock', req.query), 'load the report'));
router.get('/reports/export', needExport('purchase_inventory'), (req, res) => {
  try {
    const out = sp.reportCsv(req.user, req.query.kind || 'stock', req.query);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${out.filename}"`);
    res.send(`﻿${out.csv}`);
  } catch (e) { res.status(e.status || 500).json({ error: e.status ? e.message : 'Could not export the report' }); }
});
router.get('/stock/:id/locations', (req, res) => send(res, () => sp.partLocations(req.user, req.params.id), 'load the stock locations'));
router.get('/adjustments', (req, res) => send(res, () => sp.listAdjustments(req.user, req.query), 'load the adjustments'));
router.post('/adjustments/:id/decision', (req, res) => send(res, () => sp.decideAdjustment(req.user, req.params.id, b(req)), 'save the decision'));
router.get('/transfers', (req, res) => send(res, () => sp.listTransfers(req.user), 'load the transfers'));
router.post('/transfers', EDIT, (req, res) => send(res, () => sp.transfer(req.user, b(req)), 'transfer the stock'));
router.get('/reconciliations', (req, res) => send(res, () => sp.listReconciliations(req.user), 'load the stock counts'));
router.post('/reconciliations', EDIT, (req, res) => send(res, () => sp.createReconciliation(req.user, b(req)), 'save the stock count'));
router.post('/reconciliations/:id/decision', (req, res) => send(res, () => sp.decideReconciliation(req.user, req.params.id, b(req)), 'save the decision'));
router.post('/grn/:id/inspect', EDIT, (req, res) => send(res, () => svc.inspectGrn(req.user, req.params.id, b(req)), 'save the inspection'));
router.patch('/grn/:id/bill', (req, res) => send(res, () => sp.recordBill(req.user, req.params.id, b(req)), 'record the bill'));
router.get('/discrepancies', (req, res) => send(res, () => sp.listDiscrepancies(req.user, req.query), 'load the discrepancies'));
router.post('/discrepancies/:id/resolve', EDIT, (req, res) => send(res, () => sp.resolveDiscrepancy(req.user, req.params.id, b(req)), 'resolve the discrepancy'));
router.get('/vendors/:id', (req, res) => send(res, () => sp.vendorDetail(req.user, req.params.id), 'load the vendor'));
router.post('/documents', EDIT, withFile, (req, res) => send(res, () => sp.addDocument(req.user, b(req), req.file), 'upload the document'));
router.get('/documents/:id', (req, res) => {
  try { const f = sp.documentFile(req.user, req.params.id); res.download(f.path, f.name); } catch (e) { res.status(e.status || 500).json({ error: e.status ? e.message : 'Could not download the file' }); }
});

// ---- Owner's Purchase / Stores brief (12 Dec 2026): the ten-section panel (services/purchase-panel-v2.js)
const v2 = require('../services/purchase-panel-v2');
try { v2.ensure(); } catch (_) { /* created again on first use */ }
const pdf = (fn, what) => async (req, res) => {
  try { const out = await fn(req); res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', `inline; filename="${out.name}"`); res.send(out.buf); } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    console.error('[purchase-panel v2]', e.message); res.status(500).json({ error: `Could not make the ${what}` });
  }
};
router.get('/v2/dashboard', (req, res) => send(res, () => v2.dashboard(req.user, req.query), 'load the dashboard'));
router.get('/v2/requests', (req, res) => send(res, () => v2.prList(req.user, req.query), 'load the purchase requests'));
router.get('/v2/requests/:id', (req, res) => send(res, () => v2.prDetail(req.user, req.params.id), 'load the purchase request'));
router.post('/v2/requests', EDIT, (req, res) => send(res, () => v2.createPr(req.user, b(req)), 'raise the purchase request'));
router.get('/v2/stock-check', (req, res) => send(res, () => v2.stockCheck(req.user, req.query), 'check the stock'));
router.get('/v2/orders', (req, res) => send(res, () => v2.poList(req.user, req.query), 'load the purchase orders'));
router.get('/v2/orders/:id', (req, res) => send(res, () => v2.poDetail(req.user, req.params.id), 'load the purchase order'));
router.post('/v2/orders/:id/amend', EDIT, (req, res) => send(res, () => v2.amendPo(req.user, req.params.id, b(req)), 'amend the purchase order'));
router.post('/v2/orders/:id/receive', EDIT, (req, res) => send(res, () => v2.receive(req.user, req.params.id, b(req)), 'record the goods receipt'));
router.get('/v2/orders/:id/pdf', pdf((req) => v2.poPdf(req.user, req.params.id), 'purchase order document'));
router.get('/v2/grn', (req, res) => send(res, () => v2.grnList(req.user, req.query), 'load the goods receipts'));
router.get('/v2/grn/:id', (req, res) => send(res, () => v2.grnDetail(req.user, req.params.id), 'load the goods receipt'));
router.post('/v2/grn/:id/inspect', EDIT, (req, res) => send(res, () => v2.inspect(req.user, req.params.id, b(req)), 'save the inspection'));
router.post('/v2/excess/:id', EDIT, (req, res) => send(res, () => v2.resolveExcess(req.user, req.params.id, b(req)), 'decide the excess delivery'));
router.get('/v2/grn/:id/pdf', pdf((req) => v2.grnPdf(req.user, req.params.id), 'goods receipt document'));
router.get('/v2/stock', (req, res) => send(res, () => v2.stockList(req.user, req.query), 'load the stock'));
router.get('/v2/stock/:id', (req, res) => send(res, () => v2.itemDetail(req.user, req.params.id), 'load the item'));
router.get('/v2/movements', (req, res) => send(res, () => v2.movementList(req.user, req.query), 'load the stock movements'));
router.get('/v2/transfers', (req, res) => send(res, () => v2.transferList(req.user, req.query), 'load the transfers'));
router.post('/v2/transfers', EDIT, (req, res) => send(res, () => v2.transfer(req.user, b(req)), 'transfer the stock'));
router.post('/v2/transfers/:id/receive', EDIT, (req, res) => send(res, () => v2.receiveTransfer(req.user, req.params.id, b(req)), 'receive the transfer'));
router.get('/v2/spares', (req, res) => send(res, () => v2.sparesList(req.user, req.query), 'load the spare parts'));
router.get('/v2/spare-requests', (req, res) => send(res, () => v2.spareRequests(req.user, req.query), 'load the spare requests'));
router.post('/v2/dealer-spares/:id/dispatch', EDIT, (req, res) => send(res, () => v2.dispatchDealerSpare(req.user, req.params.id, b(req)), 'dispatch the dealer spare'));
router.get('/v2/issues', (req, res) => send(res, () => v2.issueList(req.user, req.query), 'load the issues'));
router.post('/v2/issues/dispatch', EDIT, (req, res) => send(res, () => v2.recordDispatch(req.user, b(req)), 'save the dispatch details'));
router.post('/v2/issues/acknowledge', EDIT, (req, res) => send(res, () => v2.acknowledge(req.user, b(req)), 'record the receipt'));
router.get('/v2/issues/slip', pdf((req) => v2.issuePdf(req.user, String(req.query.ref_type || ''), String(req.query.ref_id || '')), 'issue slip'));
router.get('/v2/reports', (req, res) => send(res, () => v2.report(req.user, req.query.kind || 'stock', req.query), 'load the report'));
router.get('/v2/reports/export', needExport('purchase_inventory'), (req, res) => {
  try { const out = v2.reportCsv(req.user, String(req.query.kind || 'stock'), req.query); res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Content-Disposition', `attachment; filename="${out.filename}"`); res.send(`\ufeff${out.csv}`); } catch (e) { res.status(e.status || 500).json({ error: e.status ? e.message : 'Could not export the report' }); }
});
router.get('/v2/notifications', (req, res) => send(res, () => v2.notifications(req.user, req.query), 'load the notifications'));
router.get('/v2/settings', (req, res) => send(res, () => v2.settings(req.user), 'load the rules'));
router.put('/v2/settings', (req, res) => send(res, () => {
  // Every rule change carries a reason (Control Centre header, or body.reason for other callers); audited with it.
  let cc = null; try { cc = require('../services/change-context').current(); } catch (_) { cc = null; }
  const why = String((cc && cc.reason) || (req.body && req.body.reason) || '').trim();
  if (why.length < 5) { const e = new Error('Give a reason for this change (at least 5 characters)'); e.status = 400; throw e; }
  const out = {};
  if (req.body && req.body.panel) out.rules = v2.saveRules(req.user, req.body.panel, why);
  if (req.body && req.body.stores) { out.stores = sp.saveRules(req.user, req.body.stores); try { require('./audit-log').audit(req.user.id, 'stores_rules_reason', 'settings', 'stores_rules', { reason: why }); } catch (_) { /* audited above */ } }
  return { ...v2.settings(req.user), saved: Object.keys(out) };
}, 'save the rules'));

module.exports = router;
