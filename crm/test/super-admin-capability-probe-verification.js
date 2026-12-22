'use strict';

/**
 * Two-panel operating model (owner, 2 Nov 2026): when only the Super Admin and the calling Sales Engineer use the CRM,
 * every management action must be open to the Super Admin. This suite reads every write route in routes/*.js, calls
 * each once as the Super Admin on an isolated database with an empty body, and fails on any refusal by role
 * ("Your role tier is not permitted..." / 403 tier). Validation errors (400 / 404 / 409 / 422) are fine: they mean the
 * Super Admin passed the role gate. Routes that are by design for one other person (the Sales Engineer's own work,
 * a dealer's own portal, webhooks) are listed in OWN_WORK and skipped, with the reason.
 */
const fs = require('fs');
const path = require('path');
const tb = require('./_bootstrap');
tb.setup({ name: 'super-admin-capability-probe', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' });
};

const ROOT = path.join(__dirname, '..');
// API prefix of each route file (server.js); sales-workflow is mounted on /api itself.
function mounts() {
  const src = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  const vars = {}; for (const m of src.matchAll(/const (\w+) = require\('\.\/routes\/([\w-]+)'\)/g)) vars[m[1]] = m[2];
  const out = [];
  for (const m of src.matchAll(/app\.use\('([^']+)'[^;\n]*?(?:require\('\.\/routes\/([\w-]+)'\)|(\w+Router)(?:\.\w+)?)\)/g)) {
    const file = m[2] || vars[m[3]]; if (file) out.push([m[1], file]);
  }
  return out;
}
// Webhooks, public links and screens that belong to one other person by design.
const SKIP_FILES = new Set(['auth', 'webhook', 'whatsapp-webhook', 'service-complaints-webhook', 'chatbot', 'quote-portal', 'dealer-portal', 'portal', 'pilot-feedback']);
const OWN_WORK = [
  [/^POST \/api\/attendance\/(check-in|check-out|break|clock)/, 'an employee punches their own attendance'],
  [/^POST \/api\/telephony\/(click-to-call|dial)/, 'calls are placed by the calling roles (product owner, 23 Oct)'],
  [/^POST \/api\/telephony\/calls\/[^/]+\/(answer|decline|wrapup|link-complaint)$/, 'live call controls belong to the person on the call (calling roles only, 24 Oct)'],
  [/^POST \/api\/spare-discounts\/requests$/, 'a Service Engineer raises a discount request for their assigned complaint'],
  [/^POST \/api\/spare-discounts\/requests\/[^/]+\/state-head-decision$/, 'a same-state State Head performs the policy tier before Super Admin escalation'],
  [/^POST \/api\/spare-discounts\/requests\/[^/]+\/customer-response$/, 'the requesting Service Engineer records the customer response'],
];
// 11 Dec 2026 (owner): Sales Opportunity is a separate employee panel. Super Admin administers it from the Control
// Centre but must NOT work inside the employee workspace. These routes are asserted to stay refused (403), not skipped.
const MUST_REFUSE_SA = [
  [/^POST \/api\/sales-opportunity-panel\/enquiries\/[^/]+\/classification$/, 'Sales Opportunity employee classifies an enquiry in their own workspace'],
  [/^POST \/api\/sales-opportunity-panel\/requests$/, 'Sales Opportunity employee raises a request from their own workspace'],
];

(async () => {
  try {
    await db.stageMigrationsPromise;
    const server = await tb.startTestServer();
    const SA = users.admin;
    const routes = [];
    for (const [prefix, file] of mounts()) {
      if (SKIP_FILES.has(file)) continue;
      const p = path.join(ROOT, 'routes', `${file}.js`); if (!fs.existsSync(p)) continue;
      const src = fs.readFileSync(p, 'utf8');
      for (const m of src.matchAll(/router\.(post|patch|put|delete)\(\s*'([^']+)'/g)) {
        const route = `${prefix}${m[2] === '/' ? '' : m[2]}`.replace(/:(\w+)/g, 'PROBE-$1');
        routes.push({ method: m[1].toUpperCase(), route, file });
      }
    }
    const seen = new Set(); const refused = []; let probed = 0; const mustRefuse = [];
    for (const r of routes) {
      const key = `${r.method} ${r.route}`; if (seen.has(key)) continue; seen.add(key);
      const own = OWN_WORK.find(([re]) => re.test(key)); if (own) continue;
      const employeeOnly = MUST_REFUSE_SA.find(([re]) => re.test(key));
      let status = 0; let body = null;
      try {
        // State-scoped screens take the state as ?state= (the Super Admin works across states).
        const qs = r.route.startsWith('/api/state-panel') ? '?state=Karnataka' : '';
        const res = await fetch(`${server.baseUrl}${r.route}${qs}`, { method: r.method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(SA)}` }, body: r.method === 'DELETE' ? undefined : '{}' });
        status = res.status; try { body = await res.json(); } catch (_) { body = null; }
      } catch (e) { status = -1; body = { error: e.message }; }
      probed += 1;
      const msg = String((body && (body.error || body.message)) || '');
      if (employeeOnly) { mustRefuse.push({ key, status }); continue; }
      if (status === 403 && /tier|role|not permitted|only/i.test(msg)) refused.push(`${key} (${r.file}): ${msg.slice(0, 120)}`);
    }
    check(`probed ${probed} write actions as the Super Admin`, probed > 100, `routes=${routes.length}`);
    check('Sales Opportunity employee-workspace actions stay refused to the Super Admin (403)', mustRefuse.length === MUST_REFUSE_SA.length && mustRefuse.every((x) => x.status === 403), mustRefuse.map((x) => `${x.key}=${x.status}`).join(', ') || 'routes not found');
    check('no management action is refused to the Super Admin because of role', refused.length === 0, refused.length ? `\n    ${refused.join('\n    ')}` : '');
    await server.stop();
  } catch (err) {
    check('harness execution', false, err.stack || err.message);
  } finally {
    const passed = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
    await tb.runCleanups();
    process.exit(passed === results.length ? 0 : 1);
  }
})();
