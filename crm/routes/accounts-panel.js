'use strict';

// Accounts panel API (services/accounts-panel.js). Behind requireAuth + requirePasswordChanged (server.js) and the
// Accounts & payments view right. Payments are still recorded / verified through /api/accounts and /api/collections.
const { requireExportPermission: needExport } = require('../middleware/auth'); // 5 Dec 2026: downloads need the Export right
const express = require('express');
const { requireModulePermission } = require('../middleware/auth');
const { requireControlCentreContext } = require('../services/rbac-discount-engine');
const { buildAccountsPanel, orderDetail, setCreditHold } = require('../services/accounts-panel');
const finance = require('../services/finance-panel');

const financeRight = (right) => (req, res, next) => {
  try { finance.assertRight(req.user, right); next(); }
  catch (e) { res.status(e.status || 403).json({ error: e.message, ...(e.code ? { code: e.code } : {}) }); }
};
const financeAnyRight = (rights) => (req, res, next) => {
  try { finance.assertAnyRight(req.user, rights); next(); }
  catch (e) { res.status(e.status || 403).json({ error: e.message, ...(e.code ? { code: e.code } : {}) }); }
};
const refundDecisionRight = (req, res, next) => financeRight(req.body?.decision === 'paid' ? 'execute_payments' : 'approve_refunds')(req, res, next);
const refundCreateRight = (req, res, next) => financeRight(req.body?.party_type === 'vendor' ? 'prepare_supplier_payments' : 'record_receipts')(req, res, next);

const router = express.Router();
router.use(requireControlCentreContext());
router.use(requireModulePermission('accounts_payments', 'V'));
const send = (res, fn, what) => {
  try { res.json(fn()); } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message, ...(e.code ? { code: e.code } : {}) });
    console.error('[accounts-panel]', e.message);
    res.status(500).json({ error: `Could not ${what}` });
  }
};

router.get('/', financeAnyRight(Object.keys(finance.RIGHTS)), (req, res) => send(res, () => buildAccountsPanel(req.user, req.query), 'load the Accounts panel'));
router.get('/orders/:id', financeAnyRight(Object.keys(finance.RIGHTS)), (req, res) => send(res, () => orderDetail(req.user, req.params.id), 'load the order'));
router.post('/orders/:id/credit-hold', requireModulePermission('accounts_payments', ['E', 'A']), (req, res) => send(res, () => setCreditHold(req.user, req.params.id, req.body || {}), 'change the credit hold'));

// Accounts books (services/accounts-books.js, spec 2.14): billing settings, invoices, credit notes, refunds, supplier
// bills / payables and the GST and cash-flow reports. Approvals are checked in the service (never your own request).
const books = require('../services/accounts-books');
try { books.ensureSchema(); } catch (_) { /* created again on first use */ }
const EDIT = requireModulePermission('accounts_payments', ['C', 'E', 'A']);
const b = (req) => req.body || {};

router.get('/settings', financeAnyRight(Object.keys(finance.RIGHTS)), (req, res) => send(res, () => { if (!books.mayUse(req.user)) { const e = new Error('Accounts books are for the Accounts team'); e.status = 403; throw e; } return books.getSettings(); }, 'load the billing settings'));
router.put('/settings', EDIT, financeRight('create_invoices'), (req, res) => send(res, () => books.saveSettings(req.user, b(req)), 'save the billing settings'));
router.get('/invoices', financeRight('view_invoices'), (req, res) => send(res, () => ({ invoices: books.listInvoices(req.user), billable: books.billable(req.user), settings: books.getSettings() }), 'load the invoices'));
router.post('/invoices', EDIT, financeRight('create_invoices'), (req, res) => send(res, () => books.issueInvoice(req.user, b(req)), 'issue the invoice'));
router.post('/invoices/:id/cancel', EDIT, financeRight('create_invoices'), (req, res) => send(res, () => books.cancelInvoice(req.user, req.params.id, b(req)), 'cancel the invoice'));
router.get('/invoices/:id/print', financeRight('view_invoices'), (req, res) => {
  try { res.type('html').send(books.printInvoice(req.user, req.params.id)); } catch (e) { res.status(e.status || 500).json({ error: e.status ? e.message : 'Could not open the invoice' }); }
});
router.get('/adjustments', financeAnyRight(Object.keys(finance.RIGHTS)), (req, res) => send(res, () => books.listAdjustments(req.user), 'load the credit notes and refunds'));
router.post('/credit-notes', EDIT, financeRight('create_invoices'), (req, res) => send(res, () => books.requestCreditNote(req.user, b(req)), 'raise the credit note'));
router.post('/credit-notes/:id/decision', financeRight('post_adjustments'), (req, res) => send(res, () => books.decideCreditNote(req.user, req.params.id, b(req)), 'save the decision'));
router.post('/refunds', EDIT, refundCreateRight, (req, res) => send(res, () => books.requestRefund(req.user, b(req)), 'raise the refund'));
router.post('/refunds/:id/decision', refundDecisionRight, (req, res) => send(res, () => books.decideRefund(req.user, req.params.id, b(req)), 'save the decision'));
router.get('/payables', financeAnyRight(['prepare_supplier_payments', 'approve_supplier_payments']), (req, res) => send(res, () => books.payables(req.user), 'load the payables'));
router.post('/bills', EDIT, financeRight('prepare_supplier_payments'), (req, res) => send(res, () => books.addBill(req.user, b(req)), 'record the bill'));
router.post('/bills/:id/payments', EDIT, financeRight('execute_payments'), (req, res) => send(res, () => books.payBill(req.user, req.params.id, b(req)), 'record the payment'));
router.get('/reports', financeRight('view_reports'), (req, res) => send(res, () => books.reports(req.user, req.query), 'load the reports'));
router.get('/reports/:kind.csv', financeRight('export_data'), needExport('accounts_payments'), (req, res) => {
  try {
    const csv = books.reportCsv(req.user, req.params.kind === 'gst' ? 'gst' : 'cash', req.query);
    res.setHeader('Content-Disposition', `attachment; filename="${req.params.kind === 'gst' ? 'gst-report' : 'cash-flow'}.csv"`);
    res.type('text/csv').send(csv);
  } catch (e) { res.status(e.status || 500).json({ error: e.status ? e.message : 'Could not build the report' }); }
});

module.exports = router;
