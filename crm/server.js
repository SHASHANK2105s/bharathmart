const fs = require('fs');
const path = require('path');

// Safe local .env loading in development/test (or when LOAD_DOTENV_IN_PROD=true)
const envPath = path.resolve(__dirname, '.env');
if (
  (process.env.NODE_ENV !== 'production' || process.env.LOAD_DOTENV_IN_PROD === 'true') &&
  fs.existsSync(envPath) &&
  typeof process.loadEnvFile === 'function'
) {
  try {
    process.loadEnvFile(envPath);
  } catch (_) {}
}

const express = require('express');
const cookieParser = require('cookie-parser');
const { requireAuth, requirePasswordChanged } = require('./middleware/auth');
const { jsonWithRawBody } = require('./middleware/raw-body');

const app = express();
app.disable('x-powered-by');

// Security headers (3 Nov 2026): no MIME sniffing, no framing by other sites, no referrer leaks, browser features
// limited to what the CRM uses (location for visits, camera / microphone for photos and calls), HTTPS-only in
// production, and no browser / proxy caching of API answers (they carry customer and price data).
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(self), microphone=(self), payment=(), usb=()');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'self'; object-src 'none'; base-uri 'self'; form-action 'self'");
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  if (process.env.NODE_ENV === 'production') res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
  next();
});

// CORS middleware — allow deployed chatbot domain, CRM, HRMS, localhost, or any configured ALLOWED_ORIGINS
const allowedOrigins = (process.env.ALLOWED_ORIGINS || 'https://technopac-chatbot.up.railway.app,https://crm.technopac.in,https://hrms.technopac.in,http://crm.localhost:5000,http://hrms.localhost:5000,http://localhost:3000,http://127.0.0.1:3000,http://localhost:4000,http://127.0.0.1:4000,http://localhost:5000,http://127.0.0.1:5000')
  .split(',')
  .map(s => s.trim())
  .filter(Boolean);

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin) {
    if (allowedOrigins.includes(origin) || allowedOrigins.includes('*') || process.env.NODE_ENV !== 'production') {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, PATCH, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Webhook-Secret, X-Hub-Signature-256');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
    }
  }
  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }
  next();
});

// Kept the raw request body alongside the parsed object: the inbound WhatsApp webhook verifies
// Meta's X-Hub-Signature-256 HMAC against these exact bytes (middleware/raw-body.js).
app.use(jsonWithRawBody());
// express.json() calls next(err) on malformed JSON; without this handler Express's default
// error handler serves an HTML page (with a stack trace outside production) to whoever sent the
// bad request — including external callers like the website webhook. Catch it here instead.
app.use((err, req, res, next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON in request body' });
  }
  next(err);
});
app.use(cookieParser());

// Compressed API answers (5 Nov 2026: the Super Admin screen downloaded about 1 MB of JSON on every open; the
// enquiry list alone was 194 KB and is about a seventh of that compressed). Only res.json bodies over 2 KB, only for
// browsers that accept gzip; Node's own zlib, asynchronous so the server keeps serving meanwhile.
const zlib = require('zlib');
app.use('/api', (req, res, next) => {
  if (!/\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''))) return next();
  const json = res.json.bind(res);
  res.json = (body) => {
    if (res.headersSent || res.getHeader('Content-Encoding')) return json(body);
    let text; try { text = JSON.stringify(body); } catch (_) { return json(body); }
    if (text === undefined || Buffer.byteLength(text) < 2048) return json(body);
    zlib.gzip(text, { level: 6 }, (err, gz) => {
      if (err || res.headersSent) return json(body);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Length', gz.length);
      res.end(gz);
    });
    return res;
  };
  next();
});
// 21 Dec 2026 (owner decision F): every settings change by a person needs a reason and is logged (db/config-change-guard.js).
// After the gzip wrapper, so its answer for a missing reason wins over the route's own answer.
app.use(require('./db/config-change-guard').middleware);

// Cross-site request check (3 Nov 2026): a change made with the sign-in cookie must come from the CRM's own pages
// (or an allowed origin). Another website cannot make a signed-in browser change data. Webhooks and API clients
// without the cookie are not affected.
app.use('/api', (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || !(req.cookies && req.cookies.tp_token)) return next();
  const source = req.headers.origin || (req.headers.referer ? (() => { try { return new URL(req.headers.referer).origin; } catch (_) { return 'invalid'; } })() : null);
  if (!source) return next();
  let host = null; try { host = new URL(source).host; } catch (_) { host = null; }
  if (host && host === req.headers.host) return next();
  if (allowedOrigins.includes(source)) return next();
  return res.status(403).json({ error: 'This request did not come from the CRM.', code: 'CROSS_SITE_BLOCKED' });
});

// HRMS and the onboarding portal moved to their own application (technopac-hrms) on 29 Oct 2026. Old HRMS
// addresses on this server are sent there (HRMS_PORTAL_URL, default http://localhost:5001 in development).
const HRMS_PORTAL_URL = String(process.env.HRMS_PORTAL_URL || 'http://localhost:5001').replace(/\/+$/, '');
function isHrmsRequest(req) {
  const host = (req.hostname || req.headers.host || '').toLowerCase();
  if (host.startsWith('hrms.') || host.includes('hrms.technopac.in')) return true;
  if (req.path === '/hrms' || req.path.startsWith('/hrms/') || req.path === '/hrms.html') return true;
  if (req.query && req.query.portal === 'hrms') return true;
  return false;
}
function sendToHrmsPortal(req, res) {
  let portalHost = '';
  try { portalHost = new URL(HRMS_PORTAL_URL).host.toLowerCase(); } catch (_) { /* not a URL */ }
  // Never redirect a host to itself (e.g. hrms.technopac.in still pointing at this server).
  if (!portalHost || portalHost === String(req.headers.host || '').toLowerCase()) {
    return res.status(410).type('text/plain').send('HRMS has moved to its own application. Please use the HRMS portal address given by your administrator.');
  }
  return res.redirect(302, HRMS_PORTAL_URL + '/');
}

app.get('/', (req, res, next) => (isHrmsRequest(req) ? sendToHrmsPortal(req, res) : next()));
app.all(['/hrms', '/hrms/*', '/hrms.html'], sendToHrmsPortal);

app.get('/feedback/:token', (req, res) => {
  if (!/^[a-f0-9]{48}$/.test(String(req.params.token || ''))) {
    return res.status(404).send('Feedback link not found');
  }
  res.sendFile(path.join(__dirname, 'public', 'customer-feedback.html'));
});

// One sign-in address per panel (config/panels.js): /superadmin, /statehead, /salesengineer ... serve the CRM page;
// public/js/panel-entry.js titles the login for that panel and keeps other roles out of it. Permissions are unchanged.
const { PANELS: CRM_PANELS } = require('./config/panels');
// The page (530 KB) is checked with the server on every open (no-cache, so a release shows at once), but answered
// "not changed" (304) when the browser already has this version, and sent compressed (about 90 KB) when it has not
// (5 Nov 2026: it was re-sent in full on every open).
let pageCache = null;
function sendCrmPage(req, res) {
  const file = path.join(__dirname, 'public', 'index.html');
  let stat; try { stat = fs.statSync(file); } catch (_) { return res.status(404).end(); }
  const key = `${stat.mtimeMs}|${stat.size}`;
  if (!pageCache || pageCache.key !== key) {
    const raw = fs.readFileSync(file);
    pageCache = { key, raw, gz: require('zlib').gzipSync(raw, { level: 9 }), etag: `"crm-${stat.size.toString(16)}-${Math.round(stat.mtimeMs).toString(16)}"` };
  }
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('ETag', pageCache.etag);
  res.setHeader('Vary', 'Accept-Encoding');
  res.setHeader('Content-Type', 'text/html; charset=UTF-8');
  if (String(req.headers['if-none-match'] || '').split(/\s*,\s*/).includes(pageCache.etag)) return res.status(304).end();
  const gzip = /\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''));
  const body = gzip ? pageCache.gz : pageCache.raw;
  if (gzip) res.setHeader('Content-Encoding', 'gzip');
  res.setHeader('Content-Length', body.length);
  return req.method === 'HEAD' ? res.end() : res.end(body);
}
app.get(['/', '/index.html', ...Object.keys(CRM_PANELS).map((slug) => `/${slug}`)], sendCrmPage);
app.get('/js/panels-config.js', (req, res) => {
  res.type('application/javascript').send(`window.CRM_PANELS = ${JSON.stringify(CRM_PANELS)};`);
});

// Page assets with a version in the address (index.html: /js/app.js?v=2.10.3) never change under that address, so the
// browser keeps them for a year instead of re-checking each one on every open (30 Oct 2026: the app opened slowly and
// showed the old layout until its 1.3 MB of scripts were re-fetched). A new release changes the ?v= and is fetched at once.
const versionedStatic = express.static(path.join(__dirname, 'public'), { maxAge: '365d', immutable: true });
// Compressed copy for browsers that accept gzip (app.js 1.3 MB -> about a quarter), made once per file version with
// Node's own zlib and kept in memory; anything unusual falls back to the plain file.
const gzipCache = new Map();
function sendVersioned(req, res, next) {
  if (!/\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''))) return versionedStatic(req, res, next);
  const publicDir = path.join(__dirname, 'public');
  const file = path.resolve(publicDir, '.' + decodeURIComponent(req.path));
  if (!file.startsWith(publicDir + path.sep)) return next();
  let stat; try { stat = fs.statSync(file); } catch (_) { return next(); }
  if (!stat.isFile()) return next();
  const key = `${file}|${stat.mtimeMs}|${stat.size}`;
  let gz = gzipCache.get(key);
  if (!gz) {
    try { gz = require('zlib').gzipSync(fs.readFileSync(file), { level: 9 }); } catch (_) { return versionedStatic(req, res, next); }
    for (const k of gzipCache.keys()) if (k.startsWith(`${file}|`)) gzipCache.delete(k);
    gzipCache.set(key, gz);
  }
  res.setHeader('Content-Type', /\.css$/i.test(file) ? 'text/css; charset=UTF-8' : 'application/javascript; charset=UTF-8');
  res.setHeader('Content-Encoding', 'gzip');
  res.setHeader('Vary', 'Accept-Encoding');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.setHeader('Content-Length', gz.length);
  if (req.method === 'HEAD') return res.end();
  return res.end(gz);
}
app.use((req, res, next) => ((req.method === 'GET' || req.method === 'HEAD') && req.query && req.query.v && /\.(js|css)$/i.test(req.path) ? sendVersioned(req, res, next) : next()));
app.use(express.static(path.join(__dirname, 'public'), {
  // The page itself is always checked with the server, so a new release shows on the first open.
  setHeaders: (res, filePath) => { if (/\.html$/i.test(filePath)) res.setHeader('Cache-Control', 'no-cache'); },
}));
// 19 Dec 2026 (dealer audit F9): docs/ holds internal reports, audit evidence and screenshots. It used to be served to
// anyone who could reach the server. Now: signed in, and only the Super Admin or the IT Administrator. (The two files in
// public/docs - the website developer specification - are deliberately public and are served by the public folder above.)
const DOCS_TIERS = ['super_admin', 'crm_admin'];
// 19 Dec 2026 (owner decision D-5): development documentation is not part of a production deployment. With
// NODE_ENV=production (Render demo, live) /docs is not served at all unless SERVE_INTERNAL_DOCS=1 is set on purpose;
// SERVE_INTERNAL_DOCS=0 switches it off anywhere. The demo build also deletes docs/ (render.yaml).
const INTERNAL_DOCS_ON = process.env.SERVE_INTERNAL_DOCS ? process.env.SERVE_INTERNAL_DOCS === '1' : process.env.NODE_ENV !== 'production';
if (!INTERNAL_DOCS_ON) app.use('/docs', (req, res) => res.status(404).json({ error: 'Not found', code: 'DOCS_NOT_DEPLOYED' }));
app.use('/docs', requireAuth, (req, res, next) => (req.user && (req.user.role === 'admin' || DOCS_TIERS.includes(req.user.tier))
  ? next() : res.status(403).json({ error: 'Internal documentation is available to the Super Admin and IT Administrator only', code: 'DOCS_RESTRICTED' })),
(req, res, next) => { res.setHeader('Cache-Control', 'private, no-store'); res.setHeader('X-Content-Type-Options', 'nosniff'); next(); },
express.static(path.join(__dirname, 'docs'), { dotfiles: 'deny', index: false }));
app.get('/demo', (req, res) => res.redirect('/demo.html'));
app.get('/deck', (req, res) => res.redirect('/demo.html'));

const uploadPaths = require('./config/uploads');
const UPLOAD_ROOT = uploadPaths.UPLOAD_ROOT;

const leadsRouter = require('./routes/leads');
const amcRouter = require('./routes/amc');
const serviceComplaintsRouter = require('./routes/service-complaints');
const serviceRepairEstimatesRouter = require('./routes/service-estimates');
const fieldRoutesRouter = require('./routes/field-routes');
const notificationsRouter = require('./routes/notifications');
const tasksRouter = require('./routes/tasks');
const feedbackRouter = require('./routes/feedback');
const quotationsRouter = require('./routes/quotations');
const ordersRouter = require('./routes/orders');
const dealersRouter = require('./routes/dealers');
const marketingRouter = require('./routes/marketing');
const webhookRouter = require('./routes/webhook');

// Strict RBAC & path-traversal protected handler for all /uploads/* routes (no unrestricted express.static)
app.use('/uploads', require('./middleware/dealer-firewall').uploadsFirewall); // dealers get files only via /api/dealer-portal/documents
app.use('/uploads', requireAuth, (req, res) => {
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return res.status(405).json({ error: 'Method not allowed' });
    }

    const rawUrl = String(req.originalUrl || req.url || '').split('?')[0];
    let decodedUrl = rawUrl;
    try {
      decodedUrl = decodeURIComponent(rawUrl);
    } catch (_) {
      return res.status(400).json({ error: 'Malformed URL path' });
    }

    // Reject any path traversal attempt (.., backslashes, null bytes)
    if (
      rawUrl.includes('..') ||
      decodedUrl.includes('..') ||
      decodedUrl.includes('\\') ||
      decodedUrl.includes('\0')
    ) {
      return res.status(403).json({ error: 'Access denied: path traversal attempt blocked' });
    }

    const relPath = decodedUrl.replace(/^\/uploads\/?/, '');
    const segments = relPath.split('/').filter(Boolean);
    if (segments.length < 2) {
      return res.status(403).json({ error: 'Access denied' });
    }

    for (const seg of segments) {
      if (seg === '.' || seg === '..' || seg.includes('..') || path.basename(seg) !== seg) {
        return res.status(403).json({ error: 'Access denied' });
      }
    }

    if (!path.resolve(UPLOAD_ROOT, ...segments).startsWith(UPLOAD_ROOT + path.sep)) {
      return res.status(403).json({ error: 'Access denied' });
    }
    // Files stored before UPLOAD_DIR was set are still found in <app>/uploads (config/uploads.js).
    const resolvedFile = path.resolve(uploadPaths.readPath(...segments));

    // 1. HRMS uploads: /uploads/hrms/:subfolder/:filename or /uploads/:subfolder/:filename
    const hrmsSubfolders = ['selfies', 'bills', 'avatars', 'resumes', 'expenses', 'banners'];
    if (segments[0] === 'hrms' && segments.length === 3 && hrmsSubfolders.includes(segments[1])) {
      req.params = { subfolder: segments[1], filename: segments[2] };
      return require('./routes/secure-uploads').handleSecureUpload(req, res);
    }
    if (segments.length === 2 && hrmsSubfolders.includes(segments[0])) {
      req.params = { subfolder: segments[0], filename: segments[1] };
      return require('./routes/secure-uploads').handleSecureUpload(req, res);
    }

    if (!fs.existsSync(resolvedFile) || !fs.statSync(resolvedFile).isFile()) {
      return res.status(404).json({ error: 'File not found' });
    }

    const dbInstance = require('./db');

    // 2. Quotations: /uploads/quotations/:quoteId/:filename
    if (segments[0] === 'quotations' && segments.length === 3) {
      const quote = dbInstance.prepare('SELECT * FROM quotations WHERE id = ?').get(segments[1]);
      if (!quote) return res.status(404).json({ error: 'Parent quotation not found' });
      const quoteLead = dbInstance.prepare('SELECT * FROM leads WHERE id = ?').get(quote.lead_id);
      if (!quotationsRouter.quotationVisible(quoteLead, req.user)) {
        return res.status(403).json({ error: 'Access denied: quotation outside your authorized scope' });
      }
      return res.sendFile(resolvedFile);
    }

    // 3. Orders: /uploads/orders/po/:orderId/:filename, /uploads/orders/dispatch/:orderId/:filename, /uploads/order-approvals/:orderId/:filename
    if (
      (segments[0] === 'orders' && (segments[1] === 'po' || segments[1] === 'dispatch') && segments.length === 4) ||
      (segments[0] === 'order-approvals' && segments.length === 3)
    ) {
      const orderId = segments[0] === 'orders' ? segments[2] : segments[1];
      const order = dbInstance.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
      if (!order) return res.status(404).json({ error: 'Parent order not found' });
      // 19 Dec 2026 (X4): the original customer PO and order-approval files carry prices: not for roles without order money.
      if (segments[1] !== 'dispatch' && require('./services/money-visibility').hidesOrderMoney(req.user)) return res.status(403).json({ error: 'This document contains prices and is not available to your role', code: 'PO_PRICES_RESTRICTED' });
      if (!ordersRouter.visibleOrder(order, req.user)) {
        return res.status(403).json({ error: 'Access denied: order outside your authorized scope' });
      }
      return res.sendFile(resolvedFile);
    }

    // 4. Leads: /uploads/lead-documents/:leadId/:filename, /uploads/technical-data/:leadId/:filename
    if ((segments[0] === 'lead-documents' || segments[0] === 'technical-data') && segments.length === 3) {
      const lead = dbInstance.prepare('SELECT * FROM leads WHERE id = ?').get(segments[1]);
      if (!lead) return res.status(404).json({ error: 'Parent lead not found' });
      if (!leadsRouter.isLeadVisible(lead, req.user)) {
        return res.status(403).json({ error: 'Access denied: lead outside your authorized scope' });
      }
      return res.sendFile(resolvedFile);
    }

    // 5. Service Complaints: /uploads/service-complaints/:complaintId/:filename
    if (segments[0] === 'service-complaints' && segments.length === 3) {
      const complaint = dbInstance.prepare('SELECT * FROM service_complaints WHERE id = ?').get(segments[1]);
      if (!complaint) return res.status(404).json({ error: 'Parent service complaint not found' });
      if (!serviceComplaintsRouter.complaintVisible(complaint, req.user)) {
        return res.status(403).json({ error: 'Access denied: service complaint outside your authorized scope' });
      }
      return res.sendFile(resolvedFile);
    }

    // 6. Service Visits: /uploads/service-visits/:visitId/:filename
    if (segments[0] === 'service-visits' && segments.length === 3) {
      const visit = dbInstance.prepare('SELECT * FROM service_visits WHERE id = ?').get(segments[1]);
      if (!visit) return res.status(404).json({ error: 'Parent service visit not found' });
      if (!amcRouter.visitVisible(visit, req.user)) {
        return res.status(403).json({ error: 'Access denied: service visit outside your authorized scope' });
      }
      return res.sendFile(resolvedFile);
    }

    // 7. AMC Contracts: /uploads/amc/:amcId/:filename
    if (segments[0] === 'amc' && segments.length === 3) {
      const amc = dbInstance.prepare('SELECT * FROM amc WHERE id = ?').get(segments[1]);
      if (!amc) return res.status(404).json({ error: 'Parent AMC contract not found' });
      if (!amcRouter.amcVisible(amc, req.user)) {
        return res.status(403).json({ error: 'Access denied: AMC contract outside your authorized scope' });
      }
      return res.sendFile(resolvedFile);
    }

    // 8. Dealers: /uploads/dealers/:dealerId/:filename
    if (segments[0] === 'dealers' && segments.length === 3) {
      const dealer = dbInstance.prepare('SELECT * FROM dealers WHERE id = ?').get(segments[1]);
      if (!dealer) return res.status(404).json({ error: 'Parent dealer not found' });
      if (!dealersRouter.isDealerVisible(dealer, req.user)) {
        return res.status(403).json({ error: 'Access denied: dealer outside your authorized scope' });
      }
      return res.sendFile(resolvedFile);
    }

    // 9. Marketing Campaigns: /uploads/marketing/:campaignId/:filename
    if (segments[0] === 'marketing' && segments.length === 3) {
      const campaign = dbInstance.prepare('SELECT * FROM marketing_campaigns WHERE id = ?').get(segments[1]);
      if (!campaign) return res.status(404).json({ error: 'Parent campaign not found' });
      if (!marketingRouter.campaignVisible(campaign, req.user)) {
        return res.status(403).json({ error: 'Access denied: marketing campaign outside your authorized scope' });
      }
      return res.sendFile(resolvedFile);
    }

    // 10. Signatures: /uploads/signatures/:filename
    if (segments[0] === 'signatures' && segments.length === 2) {
      const sigFilename = segments[1];
      const sigRelPath = `/uploads/signatures/${sigFilename}`;
      const ord = dbInstance.prepare('SELECT * FROM orders WHERE installation_customer_signature_path IN (?, ?)').get(sigRelPath, sigFilename);
      if (ord) {
        if (!ordersRouter.visibleOrder(ord, req.user)) {
          return res.status(403).json({ error: 'Access denied' });
        }
        return res.sendFile(resolvedFile);
      }
      const comp = dbInstance.prepare('SELECT * FROM service_complaints WHERE customer_signature_path IN (?, ?)').get(sigRelPath, sigFilename);
      if (comp) {
        if (!serviceComplaintsRouter.complaintVisible(comp, req.user)) {
          return res.status(403).json({ error: 'Access denied' });
        }
        return res.sendFile(resolvedFile);
      }
      const vis = dbInstance.prepare('SELECT * FROM service_visits WHERE customer_signature_path IN (?, ?)').get(sigRelPath, sigFilename);
      if (vis) {
        if (!amcRouter.visitVisible(vis, req.user)) {
          return res.status(403).json({ error: 'Access denied' });
        }
        return res.sendFile(resolvedFile);
      }
      return res.status(404).json({ error: 'Signature record not found' });
    }

    return res.status(403).json({ error: 'Access denied' });
  } catch (err) {
    console.error('[Protected Upload Error]', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

// Super Admin Control Centre (10 Dec 2026): a write marked "X-Change-Source: control-centre" must carry a reason; the
// reason and source are added to the audit rows the existing routes write (services/change-context.js).
app.use('/api', require('./services/change-context').middleware);
app.use('/api/auth', require('./routes/auth'));
// Dealer firewall (spec 2.18, 4 Dec 2026): a dealer login may reach only /api/dealer-portal and its own notifications.
app.use('/api', require('./middleware/dealer-firewall').apiFirewall);
app.use('/api', require('./middleware/it-business-guard').itBusinessGuard); // 19 Dec 2026 (X2): IT works on the system, not business records
// External callers (Google Ads Lead Form, a Zapier/Make zap) can't hold a login cookie, so this
// one route is mounted BEFORE the blanket requireAuth below and gates itself with a shared
// secret instead (routes/webhook.js's own checkSecret). It was previously mounted after
// requireAuth, so every external call 401'd before ever reaching checkSecret — the documented
// integration was non-functional. Fixed here by reordering only; the route's own auth (the
// secret check) is unchanged.
app.use('/api/leads/webhook', webhookRouter);
// Digital Marketing provider deliveries (13 Dec 2026): same shared secret as the leads webhook; deduplicated per delivery id.
app.use('/api/marketing-hub/webhooks', require('./routes/marketing-hub').webhook);
app.use('/api/amc/webhook', webhookRouter);
// Same reasoning as the leads webhook above — the DocIntel AI chatbot forwards a general
// support ticket here and can't hold a login cookie either. Must be mounted before both the
// blanket requireAuth below AND before /api/service-complaints itself (line further down),
// so this specific path is matched first and never reaches either requireAuth.
app.use('/api/service-complaints/webhook', require('./routes/service-complaints-webhook'));
// Inbound WhatsApp Cloud API webhook — handles customer self-service, quote acceptance, and status queries
app.use('/api/webhook/whatsapp', require('./routes/whatsapp-webhook'));
// Cloud Telephony module (internal APIs are requireAuth-protected, /webhook is public/secret-verified).
// 23 Dec 2026 (Inside Sales audit, Batch A follow-up): the staff call APIs get the same account checks as every other API
// (deactivated / suspended account, pending password change); only the provider's /webhook and /route (call routing
// asked by the telephony provider, secret-checked in routes/telephony.js) stay without a login.
const TELEPHONY_PROVIDER_PATHS = new Set(['/webhook', '/route']);
app.use('/api/telephony', (req, res, next) => (TELEPHONY_PROVIDER_PATHS.has(req.path.replace(/\/+$/, '') || '/')
  ? next() : requireAuth(req, res, () => requirePasswordChanged(req, res, next))), require('./routes/telephony'));
// Customer-facing Chatbot endpoints (service ticket creation & status lookup)
app.use('/api/chatbot', require('./routes/chatbot'));
// Client Quotation Portal — tokenized proposal view and online acceptance (public unauthenticated customer access)
const quotePortalRouter = require('./routes/quote-portal');
app.use('/q', quotePortalRouter);
app.use('/r', require('./routes/resources').publicRouter); // Product Resource Library: link a customer opens (19 Dec 2026)
// Order confirmation (1 Dec 2026): the customer's confirm / dispute page (public, token only) and the staff API.
app.use('/oc', require('./routes/order-confirmations').portal);
// 19 Dec 2026 (X3/X4): the order confirmation (values, payments) is not for roles without order money.
// 23 Dec 2026 (DEF-IS-29): mounted before the app-wide /api guards, so it takes the same guards itself: a forced
// password change and the Inside Sales work lock apply here too (the public /oc customer page is unaffected).
app.use('/api/order-confirmations', requireAuth, requirePasswordChanged, require('./middleware/inside-sales-presence').requireInsideSalesActive, require('./services/money-visibility').refuseForRole);
app.use('/api/order-confirmations', require('./routes/order-confirmations').staff);
// Unsubscribe link in customer reminder e-mails (7 Nov 2026, routes/unsubscribe.js): public, token only.
app.use('/u', require('./routes/unsubscribe'));
app.use('/api/quotations/view', quotePortalRouter);
// Only the tokenized customer feedback endpoints are public. Staff feedback APIs remain behind
// the global authenticated /api middleware below.
app.use('/api/feedback', feedbackRouter.publicRouter);
// Every non-auth API call is blocked until a newly provisioned account changes its
// temporary password. Individual routers retain requireAuth for defence in depth.
app.use('/api', requireAuth, requirePasswordChanged);
// 11 Dec 2026 (owner): Inside Sales makes changes only while Active (not before starting work, on a break, in a meeting,
// Inactive or checked out). Own status / attendance / sign-out stay open. middleware/inside-sales-presence.js
app.use('/api', require('./middleware/inside-sales-presence').requireInsideSalesActive);
// 3 Dec 2026 (owner): the State Head reads enquiries, customers and follow-ups but does not change them (API-enforced).
app.use(['/api/leads', '/api/tasks'], require('./middleware/state-head-readonly').stateHeadReadOnly);
// 19 Dec 2026 (owner decision X3/X4, services/money-visibility.js): Production, Stores, the Support and AMC coordinators, the
// Service Engineer and IT get no customer prices, order values, GST or payments from the business APIs; whole money screens are refused.
app.use(['/api/collections', '/api/reports/discount-approvals', '/api/proforma-invoices'], require('./services/money-visibility').refuseForRole);
app.use(['/api/leads', '/api/quotations', '/api/quotation-approvals', '/api/reports', '/api/orders', '/api/tasks'], require('./services/money-visibility').scrubForRole);
app.use('/api/leads/:leadId/actions', require('./routes/actions'));
app.use('/api/leads/:leadId/contacts', require('./routes/lead-contacts'));
app.use('/api/leads/:leadId/expected-close', require('./routes/lead-expected-close'));
app.use('/api/leads/:leadId/score', require('./routes/lead-expected-close').scoreRouter);
app.use('/api/saved-views', require('./routes/saved-views'));
app.use('/api/approvals', require('./routes/approvals'));
app.use('/api/leads/import', require('./routes/import'));
app.use('/api/leads', leadsRouter);
app.use('/api/tasks', tasksRouter);
app.use('/api/quotations', quotationsRouter);
app.use('/api/orders', require('./routes/orders'));
app.use('/api/commercial-exceptions', require('./routes/commercial-exceptions')); // Super Admin 2.1
app.use('/api/state-head/dashboard', require('./routes/state-head-dashboard')); // State Head home dashboard
app.use('/api/state-head/enquiries', require('./routes/state-head-enquiries')); // State Head Enquiries screen
app.use('/api/state-head/tracker', require('./routes/state-head-tracker')); // State Head activity Tracker
app.use('/api/state-head/lists', require('./routes/state-head-lists')); // State Head customers / orders / follow-ups / visits / targets / reports
app.use('/api/enquiry-desk', require('./routes/enquiry-desk')); // Inside Sales enquiry desk
app.use('/api/first-contact', require('./routes/first-contact')); // first-contact deadlines, reminders, escalation ladder (13 Dec 2026)
app.use('/api/accounts-panel', require('./routes/accounts-panel')); // Accounts panel (receivables, credit hold)
app.use('/api/production-panel', require('./routes/production-panel')); // Production panel (jobs, stages, BOM, QC, issues, changes, documents)
app.use('/api/purchase-panel', require('./routes/purchase-panel')); // Purchase / Stores panel (requirements, PR, PO, goods receipt, stock, vendors)
app.use('/api/sales-manager', require('./routes/sales-manager')); // Sales Manager panel (spec 2.5): dashboard, assignment, pipeline, performance, reports
app.use('/api/sales-opportunity-workflow', require('./routes/sales-opportunity-workflow')); // governed HOT lead, pre-sales technical and commercial hand-offs within existing panels
app.use('/api/sales-opportunity-panel', require('./routes/sales-opportunity-panel')); // separate demo panel API with a limited employee tier
app.use('/api/service-manager', require('./routes/service-manager')); // Service Manager panel (spec 2.8): tickets, assignment, visits, report review, spares, quotations, AMC, reports
app.use('/api/service-coordinator', require('./routes/service-coordinator')); // Service Coordinator panel (spec 2.10): intake, tickets, visit confirmation, follow-ups, closure confirmation, reports
app.use('/api/amc-coordinator', require('./routes/amc-coordinator')); // AMC Coordinator panel (spec 2.11): contracts, expiry, renewals + proposals, preventive maintenance, handover, reports
app.use('/api/finance', require('./routes/finance')); // Accounts / Finance panel (spec 2.14): invoices, receipts + verification, receivables, supplier invoices + payment requests, notes / refunds, expenses, bank reconciliation, GST, approval matrix, reports
app.use('/api/hr', require('./routes/hr')); // HR / Attendance panel (spec 2.15): employees, attendance status, corrections, leave workflow + balances, shifts, holidays, exits, reports; /me self-service
app.use('/api/service-ops', require('./routes/service-ops')); // shared service panels (2.8 / 2.10 / 2.11): communication, follow-ups, escalations, confirmations, rules
app.use('/api/material-requests', require('./routes/material-requests')); // Material Requests shared by Production and Stores (3 Dec 2026)
app.use('/api/dealer-portal', require('./routes/dealer-portal')); // Dealer / Distributor portal (own enquiries, quotations, orders, requests, documents)
app.use('/api/dealer-admin', require('./routes/dealer-admin')); // Dealer portal administration (spec 2.18 s17): logins, permissions, duplicate checks, profile changes, messages, spares, announcements
app.use('/api/quotation-approvals', require('./routes/quotation-approvals')); // approval queue / details
app.use('/api/service-panel', require('./routes/service-panel')); // Service group panels (panel agent)
app.use('/api/marketing-panel', require('./routes/marketing-panel')); // Marketing panels (panel agent)
app.use('/api/marketing-hub', require('./routes/marketing-hub')); // Digital Marketing Manager 2.15 / Executive 2.16 workspace (13 Dec 2026)
app.use('/api/amc', amcRouter);
app.use('/api/service-complaints', serviceComplaintsRouter);
app.use('/api/service-estimates', serviceRepairEstimatesRouter);
app.use('/api/field-routes', fieldRoutesRouter);
app.use('/api/reports', require('./routes/reports'));
app.use('/api/notifications', notificationsRouter);
app.use('/api/feedback', feedbackRouter);
app.use('/api/dealers', require('./routes/dealers'));
app.use('/api/rewards', require('./routes/rewards'));
app.use('/api/spares', require('./routes/spares'));
app.use('/api/spare-discounts', require('./routes/spare-discounts'));
app.use('/api/machines', require('./routes/machines'));
app.use('/api/marketing', require('./routes/marketing'));
app.use('/api/attendance', require('./routes/attendance'));
app.use('/api/portal', require('./routes/portal'));
app.use('/api/settings', require('./routes/settings'));
app.use('/api/reminders', require('./routes/reminders'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api/sa-console', require('./routes/sa-console')); // Super Admin Control Centre: panel registry + Inside Sales administration (10 Dec 2026)
app.use('/api/it-admin', require('./routes/it-admin'));
// Super Admin maintenance (17 Nov 2026): status, backups, data health checks with safe fixes, jobs, sign-out-all.
app.use('/api/maintenance', require('./routes/maintenance'));
app.use('/api/resources', require('./routes/resources')); // Product Resource Library: brochures, catalogues, company brochure, sharing (19 Dec 2026)
app.use('/api/requirements', require('./routes/requirements')); // customer requirement -> machine suggestions (18 Nov 2026)
app.use('/api/state-panel', require('./routes/state-panel'));
app.use('/api/accounts', require('./routes/accounts'));
app.use('/api/collections', require('./routes/collections'));
app.use('/api/export', require('./routes/export'));
app.use('/api/expenses', require('./routes/expenses'));
app.use('/api/pilot-feedback', require('./routes/pilot-feedback'));
app.use('/api/staff-feedback', require('./routes/staff-feedback')); // Send Feedback -> digital marketing (1 Dec 2026)
app.use('/api/service-jobs', require('./routes/service-jobs')); // Service Engineer dashboard + job sheet (1 Dec 2026)
app.use('/api/po-issues', require('./routes/po-issues')); // customer PO mismatch issues -> Super Admin + State Head (1 Dec 2026)
app.use('/api/team-admin', require('./routes/team-admin')); // State Head / Branch Head: add team members, set incentives (4 Dec 2026)
app.use('/api/incentive-payouts', require('./routes/incentive-payroll')); // incentives -> manager review -> approval -> HR / Payroll verification (5 Dec 2026)
app.use('/api/sh-enquiry', require('./routes/sh-enquiry-view')); // manager enquiry view: final quotation, technical details, sites, remarks (4 Dec 2026)
app.use('/api/supervision', require('./routes/supervision')); // State Head remarks, delay flags, update / corrective-action requests (3 Dec 2026)
app.use('/api/demos', require('./routes/demos')); // 21 Dec 2026 (owner decision D7): demonstrations
app.use('/api/close-requests', require('./routes/close-requests')); // 21 Dec 2026 (audit D3): State Head decides Close / Keep open after unanswered calls
app.use('/api/escalation-requests', require('./routes/escalation-requests')); // Branch Head escalations -> State Head / configured authority (3 Dec 2026)
app.use('/api/design-requests', require('./routes/design-requests')); // Sales Engineer -> Designer -> approval -> customer (12 Dec 2026)
app.use('/api/sales-handover', require('./routes/sales-handover')); // Sales Engineer responsibility completion + remaining payment owner (12 Dec 2026)
app.use('/api/se-control', require('./routes/se-control')); // managers' and IT's controls over the Sales Engineer panel (19 Dec 2026)
app.use('/api/se-workboard', require('./routes/se-workboard')); // Sales Engineer My Day cards + work queue (12 Dec 2026)
// What the CRM still needs from the old /api/hrms address: field visits, branch geofences (field attendance) and the
// /api/hrms/uploads/... file addresses. Everything else there moved to the HRMS application.
// Sales Engineer workflow (29 Oct 2026): pipeline, proforma invoices, nearest field person, expense advances.
app.use('/api', require('./routes/sales-workflow'));
app.use('/api/hrms', require('./routes/field-visits'));
app.use('/api/hrms', require('./routes/geofences'));
app.use('/api/hrms', require('./routes/secure-uploads'));
app.all(['/api/hrms', '/api/hrms/*', '/api/recruitment', '/api/recruitment/*'], (req, res) => {
  res.status(410).json({ error: 'HRMS has moved to its own application.', code: 'HRMS_MOVED', hrms_portal: HRMS_PORTAL_URL });
});

// Unexpected server errors on the API (7 Nov 2026): before, Express answered with its own HTML page (with the code
// path outside production) and the screen could only say "Request failed". Now the screen gets a plain message with a
// reference, and the technical detail goes to the console and logs/server-errors.log (method, path, user id and the
// error only; never the request body, cookies or headers, so no passwords, codes or customer data are written).
app.use('/api', (err, req, res, next) => {
  if (res.headersSent) return next(err);
  const ref = `E${Date.now().toString(36).toUpperCase()}`;
  const line = `${new Date().toISOString()} ${ref} ${req.method} ${req.originalUrl.split('?')[0]} user=${(req.user && req.user.id) || '-'} ${err && err.stack ? err.stack : String(err)}\n`;
  console.error(`[api-error] ${line.trim()}`);
  try {
    // A test server writes into its own temporary folder, never into the real log.
    const dir = process.env.NODE_ENV === 'test' && process.env.TEST_TEMP_ROOT ? path.join(process.env.TEST_TEMP_ROOT, 'logs') : path.join(__dirname, 'logs');
    require('fs').mkdirSync(dir, { recursive: true });
    require('fs').appendFileSync(path.join(dir, 'server-errors.log'), line);
  } catch (_) { /* the console line above is enough */ }
  const status = Number(err && (err.status || err.statusCode)) >= 400 && Number(err.status || err.statusCode) < 500 ? Number(err.status || err.statusCode) : 500;
  res.status(status).json({
    error: status === 500 ? `Something went wrong on the server, so this was not saved. Please try again; if it happens again, tell IT the reference ${ref}.` : (err.expose && err.message) || 'The request could not be processed.',
    code: 'SERVER_ERROR', ref,
  });
});

// Host-based SPA fallback
app.get('*', (req, res) => {
  // 23 Dec 2026 (dealer QA): an unknown API address answers JSON 404, not the CRM page with 200 (a typo or a stale client is
  // then visible at once instead of failing on an HTML body).
  if (req.path === '/api' || req.path.startsWith('/api/')) return res.status(404).json({ error: 'Unknown API address', code: 'UNKNOWN_API_PATH' });
  if (isHrmsRequest(req)) return sendToHrmsPortal(req, res);
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const PORT = parseInt(process.env.PORT) || 5000;
const HOST = process.env.HOST || '0.0.0.0';
const db = require('./db');

(async () => {
  try {
    if (db.stageMigrationsPromise) {
      await db.stageMigrationsPromise;
    }
    app.listen(PORT, HOST, () => console.log(`Technopac CRM running on http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`));
  } catch (err) {
    console.error('[CRITICAL] Startup migration failed:', err);
    process.exit(1);
  }
})();


// 11 Dec 2026 (owner-approved workflow): the additive request-type / duplicate-hold columns on leads and the escalation
// tables exist from start-up, so every screen and job can read them (idempotent ALTER / CREATE IF NOT EXISTS).
try { require('./services/intake-workflow').ensureSchema(); require('./services/exception-escalation').ensureSchema(); } catch (e) { console.error('[intake schema]', e.message); }
require('./db/indexes').ensureIndexes(db); // 21 Dec 2026: indexes for lookups made once per record in lists

/*
 * Background automation (21 Dec 2026, master automation audit). Every scheduled job of the CRM is registered in ONE shared
 * engine, services/automation-monitor.js, instead of ~30 bare timers. Each job therefore has:
 *   - a catch-up run shortly after every start (each job is an idempotent sweep: a notice, task or step is recorded once,
 *     so anything that fell due while the server was down or asleep is done without sending anything twice);
 *   - its run history in the database (survives restarts), failure alerts to IT after 3 failures, then the Super Admin;
 *   - no overlapping runs; Run now for the IT Administrator (IT Admin > Automation, by panel).
 * Business timings, recipients and on/off switches stay Super Admin settings read by each job; nothing here changes them.
 * Panels: the Control Centre panel each job belongs to (IT Admin > Automation shows them per panel).
 * Test runs keep the old behaviour: jobs marked live-only start only when their switch is set, and no catch-up run.
 */
{
  const monitor = require('./services/automation-monitor');
  const live = process.env.NODE_ENV !== 'test';
  const ms = (v, d) => (Number(v) >= 5000 ? Number(v) : d);
  const MIN = 60 * 1000; const HOUR = 60 * MIN;
  const { legacy, switched } = require('./services/automation-jobs').registerAll({ live });
  // Test runs start only the jobs of the panel they ask for.
  const panels = [live || process.env.EXCEPTION_ESCALATION_SWEEP === '1' || process.env.FIRST_CONTACT_SWEEP === '1' ? 'inside_sales' : null, live || process.env.SERVICE_AUTOMATION === '1' ? 'support_coordinator' : null].filter(Boolean);
  if (panels.length) monitor.start({ panels, only: ['first_contact_sla', 'exception_escalation', ...[...monitor.jobs.values()].filter((j) => j.panel === 'support_coordinator').map((j) => j.key)], startupDelayMs: ms(process.env.AUTOMATION_STARTUP_DELAY_MS, MIN) });
  // Every other job: catch-up run after start (spread 3 s apart) on a live server; interval only in test runs.
  monitor.start({ only: legacy, startupRun: live, startupDelayMs: ms(process.env.AUTOMATION_STARTUP_DELAY_MS, MIN), staggerMs: 3000 });
  switched.forEach((s) => monitor.start({ only: [s.key], startupDelayMs: s.first }));
}

process.on('uncaughtException', (err) => {
  console.error('[CRITICAL] Uncaught exception:', err);
});
process.on('unhandledRejection', (reason) => {
  console.error('[CRITICAL] Unhandled rejection:', reason);
});

// Email Enquiries (IMAP) poller: 23 Dec 2026 (Inside Sales audit DEF-IS-13) it runs as the automation job 'email_imap'
// (services/automation-jobs.js -> services/email-poller.js runScheduledEmailPoll), with run history, alerts and Run Now.

// HRMS work reminders and the HRMS reward sweep moved with HRMS to the technopac-hrms application (29 Oct 2026).
