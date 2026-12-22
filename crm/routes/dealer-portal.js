'use strict';

// Dealer / Distributor portal API (services/dealer-portal.js, spec 2.18). Mounted in server.js behind requireAuth +
// requirePasswordChanged; middleware/auth.js refuses a dealer whose dealership is not active and
// middleware/dealer-firewall.js keeps dealer logins inside this API. Every handler starts from the signed-in user's
// own dealership; ids from the browser are re-checked in the service.
const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const uploadPaths = require('../config/uploads');
const svc = require('../services/dealer-portal');
const { requireFeaturePermissionOnly: requirePanelFeaturePermission, requirePanelEnabled } = require('../services/rbac-discount-engine');

const router = express.Router();
router.use(requirePanelEnabled('2-18'));
try { svc.ensureSchema(); } catch (_) { /* created again on first use */ }
const send = (res, fn, what, code = 200) => {
  try { res.status(code).json(fn()); } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message, ...(e.extra || (e.code ? { code: e.code } : {})) });
    console.error('[dealer-portal]', e.message);
    res.status(500).json({ error: `Could not ${what}` });
  }
};
const b = (req) => req.body || {};
const safeName = (n) => String(n || 'file').replace(/[^a-zA-Z0-9.\-_]/g, '_').slice(-80);
const OK_MIME = /^(image\/(jpeg|png|webp)|application\/pdf|video\/(mp4|quicktime|webm)|application\/(vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|spreadsheetml\.sheet)|msword|vnd\.ms-excel)|image\/vnd\.dwg|application\/(acad|dxf))$/;
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => { const dir = uploadPaths.uploadPath('dealer-portal', safeName(req.user && req.user.dealer_id)); fs.mkdirSync(dir, { recursive: true }); cb(null, dir); },
    filename: (req, file, cb) => cb(null, `${Date.now()}-${Math.random().toString(16).slice(2, 8)}-${safeName(file.originalname)}`),
  }),
  limits: { fileSize: 25 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => cb(null, OK_MIME.test(file.mimetype || '')),
});

router.get('/', requirePanelFeaturePermission('dealer_management', { dealer: 'dealer.access', dealer_partner: 'dealer.access' }, ['V']), (req, res) => send(res, () => svc.portal(req.user), 'load the dealer portal'));
router.get('/dashboard', requirePanelFeaturePermission('dealer_management', { dealer: 'dealer.access', dealer_partner: 'dealer.access' }, ['V']), (req, res) => send(res, () => svc.dashboard(req.user, req.query), 'load the dashboard'));

// Enquiries: validate, check duplicates, then create through the existing POST /api/leads handler.
router.post('/enquiries/check', requirePanelFeaturePermission('dealer_management', { dealer: 'dealer.enquiries', dealer_partner: 'dealer.enquiries' }, ['V']), (req, res) => send(res, () => { const v = svc.validateEnquiry(b(req)); const r = svc.duplicateCheck(req.user, v); delete r.lead_id_internal; return r; }, 'check the enquiry'));
router.post('/enquiries', requirePanelFeaturePermission('dealer_management', { dealer: 'dealer.enquiries', dealer_partner: 'dealer.enquiries' }, ['C']), (req, res, next) => {
  let v; let dup;
  try { svc.me(req.user); v = svc.validateEnquiry(b(req)); dup = svc.duplicateCheck(req.user, v); }
  catch (e) { return res.status(e.status || 500).json({ error: e.status ? e.message : 'Could not register the enquiry', ...(e.extra || {}) }); }
  if (dup.possible_duplicate && dup.yours) return res.status(409).json({ error: `This customer is already one of your enquiries (${dup.your_enquiry}). Add the new requirement there.`, code: 'DUPLICATE_YOURS', your_enquiry: dup.your_enquiry, matched_on: dup.matched_on });
  if (dup.possible_duplicate && !b(req).confirm_duplicate) return res.status(409).json({ error: 'This customer may already be registered with Technopac. You can still send it: Technopac will check it and tell you.', code: 'POSSIBLE_DUPLICATE', matched_on: dup.matched_on });
  if (dup.possible_duplicate) return send(res, () => svc.claimEnquiry(req.user, v, dup), 'send the enquiry', 201);
  const d = svc.me(req.user);
  const notes = [`Dealer enquiry from ${d.name} (${d.id}).`, v.contact_person && `Contact person: ${v.contact_person}`, v.address && `Address: ${v.address}`, v.industry && `Industry: ${v.industry}`,
    v.machine_type && `Machine type: ${v.machine_type}`, v.application && `Application: ${v.application}`, v.capacity && `Capacity: ${v.capacity}`, v.quantity && `Quantity: ${v.quantity}`,
    v.timeline && `Timeline: ${v.timeline}`, v.budget && `Budget: ${v.budget}`, `Description: ${v.description}`, v.requirements && `Requirements: ${v.requirements}`].filter(Boolean).join('\n');
  const original = res.json.bind(res);
  res.json = (body) => {
    res.json = original;
    if (res.statusCode === 201 && body && body.id) { try { return original(svc.afterEnquiryCreated(req.user, body.id, v)); } catch (e) { console.error('[dealer-portal] after create', e.message); return original({ id: body.id, reference: body.id }); } }
    return original({ error: (body && body.error) || 'Could not register the enquiry', ...(body && body.code ? { code: body.code } : {}) });
  };
  req.body = { name: v.name, company: v.company, phone: v.phone, email: v.email || undefined, city: v.city, state: v.state, pincode: v.pincode || undefined, product: v.product, notes };
  req.url = '/';
  return require('./leads').handle(req, res, next);
});
router.get('/enquiries', requirePanelFeaturePermission('dealer_management', { dealer: 'dealer.enquiries', dealer_partner: 'dealer.enquiries' }, ['V']), (req, res) => send(res, () => svc.enquiries(req.user, req.query), 'load the enquiries'));
router.get('/enquiries/:id', requirePanelFeaturePermission('dealer_management', { dealer: 'dealer.enquiries', dealer_partner: 'dealer.enquiries' }, ['V']), (req, res) => send(res, () => svc.enquiry(req.user, req.params.id), 'load the enquiry'));
router.get('/customers', (req, res) => send(res, () => svc.customers(req.user, req.query), 'load the customers'));
router.get('/customers/:id', (req, res) => send(res, () => svc.customerDetail(req.user, req.params.id), 'load the customer'));
router.get('/quotations', requirePanelFeaturePermission('dealer_management', { dealer: 'dealer.quotations', dealer_partner: 'dealer.quotations' }, ['V']), (req, res) => send(res, () => svc.quotations(req.user, req.query), 'load the quotations'));
router.get('/quotations/:id', requirePanelFeaturePermission('dealer_management', { dealer: 'dealer.quotations', dealer_partner: 'dealer.quotations' }, ['V']), (req, res) => send(res, () => svc.quotation(req.user, req.params.id), 'load the quotation'));
router.get('/orders', requirePanelFeaturePermission('dealer_management', { dealer: 'dealer.orders', dealer_partner: 'dealer.orders' }, ['V']), (req, res) => send(res, () => svc.orders(req.user, req.query), 'load the orders'));
router.get('/orders/:id', requirePanelFeaturePermission('dealer_management', { dealer: 'dealer.orders', dealer_partner: 'dealer.orders' }, ['V']), (req, res) => send(res, () => svc.order(req.user, req.params.id), 'load the order'));
router.get('/dispatch', requirePanelFeaturePermission('dealer_management', { dealer: 'dealer.orders', dealer_partner: 'dealer.orders' }, ['V']), (req, res) => send(res, () => svc.dispatches(req.user, req.query), 'load the dispatches'));
router.get('/service', requirePanelFeaturePermission('dealer_management', { dealer: 'dealer.service', dealer_partner: 'dealer.service' }, ['V']), (req, res) => send(res, () => svc.services(req.user, req.query), 'load the service requests'));
router.get('/service/:id', requirePanelFeaturePermission('dealer_management', { dealer: 'dealer.service', dealer_partner: 'dealer.service' }, ['V']), (req, res) => send(res, () => svc.serviceDetail(req.user, req.params.id), 'load the service request'));
router.post('/service', requirePanelFeaturePermission('dealer_management', { dealer: 'dealer.service', dealer_partner: 'dealer.service' }, ['C']), (req, res) => send(res, () => svc.createService(req.user, b(req)), 'send the service request', 201));
router.get('/spares', requirePanelFeaturePermission('purchase_inventory', { dealer: 'dealer.service', dealer_partner: 'dealer.service' }, ['V']), (req, res) => send(res, () => svc.spares(req.user, req.query), 'load the spare parts requests'));
router.post('/spares', requirePanelFeaturePermission('purchase_inventory', { dealer: 'dealer.service', dealer_partner: 'dealer.service' }, ['C']), (req, res) => send(res, () => svc.createSpare(req.user, b(req)), 'send the spare parts request', 201));
router.get('/amc', requirePanelFeaturePermission('dealer_management', { dealer: 'dealer.service', dealer_partner: 'dealer.service' }, ['V']), (req, res) => send(res, () => svc.amcList(req.user, req.query), 'load the AMC enquiries'));
router.post('/amc', requirePanelFeaturePermission('dealer_management', { dealer: 'dealer.service', dealer_partner: 'dealer.service' }, ['C']), (req, res) => send(res, () => svc.createAmc(req.user, b(req)), 'send the AMC enquiry', 201));
router.post('/requests', (req, res) => send(res, () => svc.createRequest(req.user, b(req)), 'send the request'));
// 12 Dec 2026 (spec 2.18 audit): machine quotation request, customer machines + warranty, invoices & payments, own permissions.
router.get('/permissions', (req, res) => send(res, () => svc.permissions(req.user), 'load the portal permissions'));
router.post('/enquiries/:id/quote-request', requirePanelFeaturePermission('dealer_management', { dealer: 'dealer.enquiries', dealer_partner: 'dealer.enquiries' }, ['C']), (req, res) => send(res, () => svc.createQuoteRequest(req.user, req.params.id, b(req)), 'send the quotation request', 201));
router.get('/machines', requirePanelFeaturePermission('dealer_management', { dealer: 'dealer.service', dealer_partner: 'dealer.service' }, ['V']), (req, res) => send(res, () => svc.machines(req.user, req.query), 'load the machines'));
router.get('/invoices', requirePanelFeaturePermission('dealer_management', { dealer: 'dealer.orders', dealer_partner: 'dealer.orders' }, ['V']), (req, res) => send(res, () => svc.invoices(req.user, req.query), 'load the invoices'));
const invoiceDoc = (download) => (req, res) => {
  try { const out = svc.invoiceDocument(req.user, req.params.id, download); res.set('Cache-Control', 'no-store'); if (download) res.attachment(out.name); res.type('html').send(out.html); }
  catch (e) { res.status(e.status || 500).json({ error: e.status ? e.message : 'Could not open the invoice', code: e.code }); }
};
router.get('/invoices/:id/view', requirePanelFeaturePermission('dealer_management', { dealer: 'dealer.orders', dealer_partner: 'dealer.orders' }, ['V']), invoiceDoc(false));
router.get('/invoices/:id/download', requirePanelFeaturePermission('dealer_management', { dealer: 'dealer.orders', dealer_partner: 'dealer.orders' }, ['V']), invoiceDoc(true));

router.post('/messages', requirePanelFeaturePermission('dealer_management', { dealer: 'dealer.access', dealer_partner: 'dealer.access' }, ['E']), (req, res) => send(res, () => svc.postMessage(req.user, b(req)), 'send the message', 201));
// 12 Dec 2026: Product Catalogue and Reports (services/dealer-portal.js). Same dealer scoping; the CSV download is audited.
const DV = requirePanelFeaturePermission('dealer_management', { dealer: 'dealer.access', dealer_partner: 'dealer.access' }, ['V']);
router.get('/catalogue', DV, (req, res) => send(res, () => svc.catalogue(req.user, req.query), 'load the product catalogue'));
router.get('/reports', DV, (req, res) => send(res, () => svc.reports(req.user, req.query), 'load the report'));
router.get('/reports/export', DV, (req, res) => {
  try { const out = svc.reportCsv(req.user, req.query); res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Content-Disposition', `attachment; filename="${out.name}"`); res.send(out.csv); }
  catch (e) { if (e.status) return res.status(e.status).json({ error: e.message, code: e.code }); console.error('[dealer-portal]', e.message); res.status(500).json({ error: 'Could not download the report' }); }
});
router.get('/documents', requirePanelFeaturePermission('dealer_management', { dealer: 'dealer.access', dealer_partner: 'dealer.access' }, ['V']), (req, res) => send(res, () => svc.documents(req.user, req.query), 'load the documents'));
router.get('/announcements', requirePanelFeaturePermission('dealer_management', { dealer: 'dealer.access', dealer_partner: 'dealer.access' }, ['V']), (req, res) => send(res, () => svc.announcements(req.user), 'load the announcements'));
router.get('/profile', requirePanelFeaturePermission('dealer_management', { dealer: 'dealer.administration', dealer_partner: 'dealer.administration' }, ['V']), (req, res) => send(res, () => svc.profile(req.user), 'load the profile'));
router.put('/profile', requirePanelFeaturePermission('dealer_management', { dealer: 'dealer.administration', dealer_partner: 'dealer.administration' }, ['E']), (req, res) => send(res, () => svc.updateProfile(req.user, b(req)), 'save the profile'));

router.post('/uploads/:type/:id', requirePanelFeaturePermission('dealer_management', { dealer: 'dealer.access', dealer_partner: 'dealer.access' }, ['C']), (req, res) => {
  try { svc.me(req.user); } catch (e) { return res.status(e.status || 403).json({ error: e.message }); }
  upload.single('file')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'The file is larger than 25 MB' : 'Could not read the file' });
    if (!req.file) return res.status(400).json({ error: 'Choose a PDF, image, video, drawing or Office file', code: 'BAD_FILE' });
    req.file.relPath = `${safeName(req.user.dealer_id)}/${req.file.filename}`;
    try { res.status(201).json(svc.addUpload(req.user, req.params.type, req.params.id === '-' ? null : req.params.id, req.file, (req.body || {}).category)); }
    catch (e) { fs.unlink(req.file.path, () => {}); res.status(e.status || 500).json({ error: e.status ? e.message : 'Could not save the file', ...(e.extra || {}) }); }
  });
});

router.get('/documents/:key', requirePanelFeaturePermission('dealer_management', { dealer: 'dealer.access', dealer_partner: 'dealer.access' }, ['V']), async (req, res) => {
  try {
    const doc = svc.documentFor(req.user, req.params.key);
    res.setHeader('Cache-Control', 'private, no-store');
    if (doc.type === 'quote') {
      const pdf = await require('../services/pdf-generator').generateQuotationPdf(doc.id);
      res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', `inline; filename="Technopac_Quotation_${doc.id}.pdf"`); return res.send(pdf);
    }
    if (doc.type === 'oc') {
      const p = require('../services/order-confirmation').pdfPath(doc.row); if (!fs.existsSync(p)) return res.status(404).json({ error: 'The file is missing' });
      res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', `inline; filename="${safeName(doc.row.id)}.pdf"`); return fs.createReadStream(p).pipe(res);
    }
    let p;
    if (doc.type === 'file') { p = doc.path; if (!p || !fs.existsSync(p)) p = uploadPaths.readPath('dealers', String(doc.dealer_id), path.basename(String(doc.stored || ''))); }
    else p = uploadPaths.readPath('dealer-portal', ...String(doc.path).split('/').map(safeName));
    if (!p || (doc.type !== 'file' && !uploadPaths.isInsideUploads(p)) || !fs.existsSync(p)) return res.status(404).json({ error: 'The file is missing' });
    return res.download(path.resolve(p), doc.name);
  } catch (e) { res.status(e.status || 500).json({ error: e.status ? e.message : 'Could not open the document', ...(e.extra || {}) }); }
});
router.get('/announcements/:id/file', (req, res) => {
  try {
    const a = svc.announcementFile(req.user, req.params.id);
    const p = uploadPaths.readPath('dealer-announcements', path.basename(a.file_path));
    if (!uploadPaths.isInsideUploads(p) || !fs.existsSync(p)) return res.status(404).json({ error: 'The file is missing' });
    res.setHeader('Cache-Control', 'private, no-store'); return res.download(path.resolve(p), a.file_name || 'attachment');
  } catch (e) { res.status(e.status || 500).json({ error: e.status ? e.message : 'Could not open the file' }); }
});

module.exports = router;
