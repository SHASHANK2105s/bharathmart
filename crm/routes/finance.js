'use strict';

// Accounts / Finance panel API (spec 2.14, 4 Dec 2026; services/finance-panel.js). Behind requireAuth +
// requirePasswordChanged (server.js). Every action checks its own finance right, data scope and approval authority in
// the service; the Super Admin edits rights, scopes and the approval matrix.
const { requireExportPermission: needExport } = require('../middleware/auth'); // 5 Dec 2026: downloads need the Export right
const express = require('express');
const fs = require('fs');
const multer = require('multer');
const uploadPaths = require('../config/uploads');
const svc = require('../services/finance-panel');
const { requireControlCentreContext } = require('../services/rbac-discount-engine');

const router = express.Router();
// Resolve the existing panel/RBAC context before Finance service checks detailed feature actions.
router.use(requireControlCentreContext());
const send = (res, fn, what, code = 200) => {
  try { res.status(code).json(fn()); } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message, ...(e.extra || {}) });
    console.error('[finance]', e.message);
    res.status(500).json({ error: `Could not ${what}` });
  }
};
const b = (req) => req.body || {};
// Super Admin Control Centre sends the audit reason as the X-Change-Reason header (services/change-context.js); the Finance
// settings / approval-rule stores read body.reason, so the header is copied in when the body has none.
const br = (req) => { const x = { ...(req.body || {}) }; if (!x.reason && req.get('X-Change-Reason')) { try { x.reason = decodeURIComponent(req.get('X-Change-Reason')); } catch (_) { x.reason = req.get('X-Change-Reason'); } } return x; };
const safeName = (n) => String(n || 'file').replace(/[^a-zA-Z0-9.\-_]/g, '_').slice(-80);
const OK_MIME = /^(image\/(jpeg|png|webp)|application\/pdf)$/;
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => { const dir = uploadPaths.uploadPath('finance', safeName(req.params.entity)); fs.mkdirSync(dir, { recursive: true }); cb(null, dir); },
    filename: (req, file, cb) => cb(null, `${Date.now()}-${Math.random().toString(16).slice(2, 8)}-${safeName(file.originalname)}`),
  }),
  limits: { fileSize: 15 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => cb(null, OK_MIME.test(file.mimetype || '')),
});

router.get('/dashboard', (req, res) => send(res, () => svc.dashboard(req.user, req.query), 'load the dashboard'));

// 12 Dec 2026 (Accounts brief): the 15-item Accounts panel. Reads the same records; decisions on clearance use the
// existing order-release / accounts-panel routes (POST /api/orders/:id/financial-clearance, /dispatch-clearance,
// /api/accounts-panel/orders/:id/credit-hold).
const v2 = require('../services/finance-v2');
// 20 Dec 2026: payment of accepted service estimates, confirmed by Accounts (services/service-support.js).
router.get('/service-payments', (req, res) => send(res, () => require('../services/service-support').clearances(req.user, req.query), 'load the service payments'));
router.post('/service-payments/:id/decision', (req, res) => send(res, () => require('../services/service-support').decideClearance(req.user, req.params.id, b(req)), 'save the decision'));
// 21 Dec 2026 (2.11): AMC instalments confirmed by Accounts (services/amc-payments.js).
router.get('/amc-payments', (req, res) => send(res, () => require('../services/amc-payments').list(req.user, req.query), 'load the AMC payments'));
router.post('/amc-payments/:id/invoice', (req, res) => send(res, () => svc.generateAmcInvoice(req.user, req.params.id, b(req)), 'generate the AMC invoice', 201));
router.post('/amc-payments/:id/decision', (req, res) => send(res, () => require('../services/amc-payments').decide(req.user, req.params.id, b(req)), 'save the decision'));
router.get('/v2/dashboard', (req, res) => send(res, () => v2.dashboard(req.user, req.query), 'load the dashboard'));
router.get('/v2/clearances', (req, res) => send(res, () => v2.clearances(req.user, req.query), 'load the clearance queue'));
router.post('/v2/clearances/:orderId/clarify', (req, res) => send(res, () => v2.clarify(req.user, req.params.orderId, b(req)), 'send the clarification request'));
router.post('/v2/clearances/:orderId/exception', (req, res) => send(res, () => v2.requestException(req.user, req.params.orderId, b(req)), 'request the exception approval', 201));
router.get('/v2/clearances/:orderId/history', (req, res) => send(res, () => v2.paymentHistory(req.user, req.params.orderId), 'load the payment history'));
router.get('/v2/exceptions', (req, res) => send(res, () => v2.exceptions(req.user), 'load the exception requests'));
router.post('/v2/exceptions/:id/decide', (req, res) => send(res, () => v2.decideException(req.user, req.params.id, b(req)), 'decide the exception request'));
router.get('/v2/ageing', (req, res) => send(res, () => v2.ageing(req.user, req.query), 'load the ageing'));
router.get('/v2/advances', (req, res) => send(res, () => v2.advances(req.user, req.query), 'load the advances'));
router.post('/v2/supplier-advances', (req, res) => send(res, () => v2.requestSupplierAdvance(req.user, b(req)), 'request the supplier advance', 201));
router.post('/v2/supplier-advances/:id/decide', (req, res) => send(res, () => v2.decideSupplierAdvance(req.user, req.params.id, b(req)), 'decide the supplier advance'));
router.post('/v2/supplier-advances/:id/pay', (req, res) => send(res, () => v2.paySupplierAdvance(req.user, req.params.id, b(req)), 'record the advance payment'));
router.post('/v2/supplier-advances/:id/adjust', (req, res) => send(res, () => v2.adjustSupplierAdvance(req.user, req.params.id, b(req)), 'adjust the advance'));
router.get('/v2/notifications', (req, res) => send(res, () => v2.notifications(req.user, req.query), 'load the notifications'));
router.post('/v2/notifications/read', (req, res) => send(res, () => v2.markRead(req.user, b(req)), 'mark the notifications read'));
router.get('/v2/reports', (req, res) => send(res, () => v2.report2(req.user, req.query), 'load the report'));
router.get('/v2/reports/export', needExport('accounts_payments'), (req, res) => {
  try { const r = v2.report2Csv(req.user, req.query); res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Content-Disposition', `attachment; filename="${r.filename}"`); res.send(`\uFEFF${r.csv}`); }
  catch (e) { res.status(e.status || 500).json({ error: e.status ? e.message : 'Could not export the report', ...(e.extra || {}) }); }
});
router.get('/v2/admin-overview', (req, res) => send(res, () => v2.adminOverview(req.user), 'load the Accounts overview'));
router.get('/settings', (req, res) => send(res, () => svc.settingsView(req.user), 'load the finance settings'));
router.put('/settings', (req, res) => send(res, () => svc.saveSettings(req.user, br(req)), 'save the finance settings'));
router.get('/approval-rules', (req, res) => send(res, () => { if (req.user.tier !== 'super_admin') { const e = new Error('Only the Super Admin sees the approval matrix'); e.status = 403; throw e; } return svc.rules(req.user); }, 'load the approval rules'));
router.post('/approval-rules', (req, res) => send(res, () => svc.saveRule(req.user, null, b(req)), 'save the approval rule', 201));
router.put('/approval-rules/:id', (req, res) => send(res, () => svc.saveRule(req.user, req.params.id, b(req)), 'save the approval rule'));
router.get('/approvals', (req, res) => send(res, () => svc.approvals(req.user), 'load the approvals'));
router.post('/approvals/:type/:id', (req, res) => send(res, () => svc.decideAny(req.user, req.params.type, req.params.id, b(req)), 'record the decision'));

router.get('/invoices', (req, res) => send(res, () => svc.invoices(req.user, req.query), 'load the invoices'));
router.post('/invoices', (req, res) => send(res, () => svc.generateInvoice(req.user, b(req)), 'generate the invoice', 201));
router.put('/invoices/:id/due-date', (req, res) => send(res, () => svc.setDueDate(req.user, req.params.id, b(req)), 'set the due date'));
router.get('/receivables', (req, res) => send(res, () => svc.receivables(req.user, req.query), 'load the receivables'));
router.post('/receivables/:id/notes', (req, res) => send(res, () => svc.addCollectionNote(req.user, req.params.id, b(req)), 'save the remark', 201));

router.get('/receipts', (req, res) => send(res, () => svc.receipts(req.user, req.query), 'load the receipts'));
router.post('/receipts', (req, res) => send(res, () => svc.recordReceipt(req.user, b(req)), 'record the receipt', 201));
router.post('/receipts/:id/verify', (req, res) => send(res, () => svc.verifyReceipt(req.user, req.params.id, b(req)), 'verify the receipt'));
router.post('/payment-reports/:id/verify', (req, res) => send(res, () => svc.verifyOtherReport(req.user, req.params.id, b(req)), 'verify the payment'));
router.get('/advances', (req, res) => send(res, () => svc.advances(req.user, req.query), 'load the advances'));

router.get('/supplier-invoices', (req, res) => send(res, () => svc.supplierBills(req.user, req.query), 'load the supplier invoices'));
router.post('/supplier-invoices', (req, res) => send(res, () => svc.recordBill(req.user, b(req)), 'record the supplier invoice', 201));
router.post('/supplier-invoices/:id/verify', (req, res) => send(res, () => svc.verifyBill(req.user, req.params.id, b(req)), 'verify the supplier invoice'));
router.post('/supplier-invoices/:id/clarify', (req, res) => send(res, () => svc.forwardBill(req.user, req.params.id, b(req)), 'send it for clarification'));
router.post('/supplier-invoices/:id/decision', (req, res) => send(res, () => svc.decideBill(req.user, req.params.id, b(req)), 'record the decision'));
router.get('/supplier-payments', (req, res) => send(res, () => svc.supplierPayments(req.user, req.query), 'load the supplier payments'));
router.post('/supplier-payments', (req, res) => send(res, () => svc.prepareRequest(req.user, b(req)), 'prepare the payment request', 201));
router.post('/supplier-payments/:id/decision', (req, res) => send(res, () => svc.decideRequest(req.user, req.params.id, b(req)), 'record the decision'));
router.post('/supplier-payments/:id/execute', (req, res) => send(res, () => svc.executeRequest(req.user, req.params.id, b(req)), 'record the payment'));
router.get('/supplier-payments/:id/bank', (req, res) => send(res, () => svc.requestBank(req.user, req.params.id), 'load the bank details'));

router.get('/adjustments', (req, res) => send(res, () => svc.adjustments(req.user), 'load the notes and refunds'));
router.post('/credit-notes', (req, res) => send(res, () => svc.requestCreditNote(req.user, b(req)), 'prepare the credit note', 201));
router.post('/credit-notes/:id/decision', (req, res) => send(res, () => svc.decideCreditNote(req.user, req.params.id, b(req)), 'record the decision'));
router.post('/debit-notes', (req, res) => send(res, () => svc.requestDebitNote(req.user, b(req)), 'prepare the debit note', 201));
router.post('/debit-notes/:id/decision', (req, res) => send(res, () => svc.decideDebitNote(req.user, req.params.id, b(req)), 'record the decision'));
router.post('/refunds', (req, res) => send(res, () => svc.requestRefund(req.user, b(req)), 'raise the refund', 201));
router.post('/refunds/:kind/:id/decision', (req, res) => send(res, () => svc.decideRefund(req.user, req.params.kind === 'vendor' ? 'vendor' : 'customer', req.params.id, b(req)), 'record the decision'));

router.get('/expenses', (req, res) => send(res, () => svc.expenses(req.user, req.query), 'load the expenses'));
router.post('/expenses/:id/verify', (req, res) => send(res, () => svc.verifyExpense(req.user, req.params.id, b(req)), 'verify the claim'));
router.post('/expenses/:id/decision', (req, res) => send(res, () => svc.decideExpense(req.user, req.params.id, b(req)), 'record the decision'));
router.post('/expenses/:id/pay', (req, res) => send(res, () => svc.payExpense(req.user, req.params.id, b(req)), 'record the payment'));

router.get('/bank', (req, res) => send(res, () => svc.bank(req.user, req.query), 'load the bank reconciliation'));
router.post('/bank/accounts', (req, res) => send(res, () => svc.addBankAccount(req.user, b(req)), 'add the bank account', 201));
router.post('/bank/import', (req, res) => send(res, () => svc.importBank(req.user, b(req)), 'import the statement', 201));
router.get('/bank/txns/:id/candidates', (req, res) => send(res, () => svc.bankCandidates(req.user, req.params.id), 'load the candidates'));
router.get('/bank/txns/:id/history', (req, res) => send(res, () => svc.bankHistory(req.user, req.params.id), 'load the history'));
router.post('/bank/txns/:id', (req, res) => send(res, () => svc.bankAction(req.user, req.params.id, b(req)), 'update the bank line'));

router.get('/gst', (req, res) => send(res, () => svc.gst(req.user, req.query), 'load the GST records'));
router.get('/reports', (req, res) => send(res, () => svc.report(req.user, req.query), 'load the report'));
router.get('/reports/export', needExport('accounts_payments'), (req, res) => {
  try {
    const out = svc.reportCsv(req.user, req.query);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${out.filename}"`);
    res.send(out.csv);
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message, ...(e.extra || {}) });
    console.error('[finance]', e.message);
    res.status(500).json({ error: 'Could not export the report' });
  }
});

router.get('/documents/:entity/:id', (req, res) => send(res, () => svc.documents(req.user, req.params.entity, req.params.id), 'load the documents'));
router.post('/documents/:entity/:id', (req, res, next) => {
  try { svc.mayUse(req.user) || (() => { const e = new Error('No finance access'); e.status = 403; throw e; })(); } catch (e) { return res.status(e.status || 500).json({ error: e.message }); }
  upload.single('file')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'The file is larger than 15 MB' : 'Could not read the file' });
    if (req.file) req.file.relPath = req.file.filename;
    send(res, () => svc.addDocument(req.user, req.params.entity, req.params.id, req.file), 'upload the document', 201);
  });
});
router.get('/documents/file/:docId', (req, res) => {
  try {
    const d = svc.documentFile(req.user, req.params.docId);
    const p = uploadPaths.readPath('finance', safeName(d.entity), d.path);
    if (!uploadPaths.isInsideUploads(p) || !fs.existsSync(p)) return res.status(404).json({ error: 'File not found' });
    res.type(d.mime || 'application/octet-stream');
    res.setHeader('Content-Disposition', `inline; filename="${safeName(d.original_name)}"`);
    res.sendFile(p);
  } catch (e) { res.status(e.status || 500).json({ error: e.status ? e.message : 'Could not open the file' }); }
});

module.exports = router;
