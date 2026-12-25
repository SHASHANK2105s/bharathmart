'use strict';
// 17 Dec 2026: Dropdown lists (IT Administrator + Super Admin). Isolated DB and test server only.
// Covers who may read / change the lists, every validation rule, the audit trail, and that a change reaches the
// places that use the list (Inside Sales invalid / correction dialogs, languages, products, sources, lost reasons, call outcomes).
const tb = require('./_bootstrap');
tb.setup({ name: 'dropdown-lists', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail && !ok ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id=?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function api(method, route, uid, body) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) { /* not json */ }
  return { status: res.status, body: data };
}
const todayIst = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
const list = (d, key) => (d.lists || []).find((l) => l.key === key);
const items = (d, key) => (list(d, key) || {}).items || [];
const put = (uid, key, its, reason = 'Dropdown test change for the owner review') => api('PUT', `/settings/dropdown-lists/${key}`, uid, { reason, items: its });

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now();
  const U = db.prepare(`INSERT INTO users (name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,availability_status,created_at)
    VALUES (?,?,'x','staff',?,?,?,?,1,0,'Active',?)`);
  const it = U.run('Test IT Administrator', 'it-dd@example.invalid', 'crm_admin', 'all_india', null, null, now).lastInsertRowid;
  const it2 = U.run('Test IT Administrator Two', 'it-dd2@example.invalid', 'crm_admin', 'all_india', null, null, now).lastInsertRowid;
  const inside = U.run('Test Inside Sales', 'is-dd@example.invalid', 'inside_sales', 'state_wise', 'Karnataka', 'Karnataka', now).lastInsertRowid;
  db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')`).run(inside, todayIst(), now, now);
  const SA = users.admin;

  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  /* ---------------- reading */
  let r = await api('GET', '/settings/dropdown-lists', inside);
  check('any signed-in user (Inside Sales) can read the dropdown lists', r.status === 200 && Array.isArray(r.body.lists) && r.body.lists.length === 8, JSON.stringify(r.body).slice(0, 200));
  check('Inside Sales cannot edit (can_edit false)', r.body.can_edit === false);
  const keys = r.body.lists.map((l) => l.key).sort().join(',');
  check('the eight lists are offered', keys === 'call_outcomes,correction_sources,enquiry_sources,invalid_reasons,languages,lost_reasons,product_categories,service_sources', keys);
  check('built-in defaults are shown before anything is saved', items(r.body, 'product_categories').length === 8 && items(r.body, 'languages').some((i) => i.value === 'Kannada') && items(r.body, 'invalid_reasons').length === 5);
  r = await api('GET', '/settings/dropdown-lists', it);
  check('IT Administrator can edit (can_edit true)', r.status === 200 && r.body.can_edit === true);
  const before = r.body;

  /* ---------------- who may change */
  const prod = items(before, 'product_categories').map((i) => ({ value: i.value, label: i.label, active: i.active }));
  r = await put(inside, 'product_categories', [...prod, { label: 'Vacuum Packing Machine', active: true }]);
  check('Inside Sales cannot change a list (403)', r.status === 403, JSON.stringify(r.body));
  r = await put(users.seKA, 'product_categories', [...prod, { label: 'Vacuum Packing Machine', active: true }]);
  check('a Sales Engineer cannot change a list (403)', r.status === 403);
  // An IT Administrator whose "Technical Modules" right is view-only is refused.
  const { PANEL_CATALOG } = require('../services/admin-control-centre');
  const panel = PANEL_CATALOG.find((p) => p.tiers.includes('crm_admin'));
  const feature = panel && panel.features.find((f) => f.api_feature_key === 'it.technical_modules');
  if (panel && feature) {
    db.prepare(`INSERT INTO rbac_feature_permissions (target_type,target_id,panel_id,feature_id,actions_json,reason,updated_by,updated_at) VALUES ('employee',?,?,?,?, 'test view only', ?, ?)`)
      .run(String(it2), panel.id, feature.id, JSON.stringify(['V']), SA, now);
    r = await put(it2, 'product_categories', [...prod, { label: 'Vacuum Packing Machine', active: true }]);
    check('an IT Administrator with view-only Technical Modules right is refused', r.status === 403, JSON.stringify(r.body));
  } else check('IT panel feature it.technical_modules is registered', false, 'not found');

  /* ---------------- validation */
  r = await put(it, 'product_categories', [...prod, { label: 'Vacuum Packing Machine', active: true }], 'abc');
  check('a reason of at least 5 characters is required', r.status === 400 && /reason|why/i.test(r.body.error), JSON.stringify(r.body));
  r = await put(it, 'product_categories', prod.slice(1));
  check('an option cannot be removed (only switched off)', r.status === 400 && /cannot be removed/.test(r.body.error), JSON.stringify(r.body));
  r = await put(it, 'product_categories', prod.map((p, i) => (i === 0 ? { ...p, label: 'Pouch Machine' } : p)));
  check('a name option cannot be renamed (records store the name)', r.status === 400 && /cannot be renamed/.test(r.body.error), JSON.stringify(r.body));
  r = await put(it, 'product_categories', [...prod, { label: 'filling machine', active: true }]);
  check('a duplicate name (any case) is refused', r.status === 400 && /twice/.test(r.body.error), JSON.stringify(r.body));
  r = await put(it, 'product_categories', prod.map((p) => ({ ...p, active: false })));
  check('at least one option must stay on', r.status === 400 && /at least one/i.test(r.body.error));
  r = await put(it, 'product_categories', [...prod, { label: 'Bad <script>', active: true }]);
  check('< and > are refused in option names', r.status === 400 && /< or >/.test(r.body.error));
  r = await put(it, 'product_categories', prod);
  check('saving with no change is refused', r.status === 400 && /no changes/i.test(r.body.error));
  r = await put(it, 'unknown_list', prod);
  check('an unknown list is 404', r.status === 404);
  const outcomes = items(before, 'call_outcomes');
  r = await put(SA, 'call_outcomes', [...outcomes.map((o) => ({ value: o.value, label: o.label, active: o.active })), { label: 'New outcome', active: true }]);
  check('call outcomes cannot be added (built-in rules)', r.status === 400 && /cannot be added/.test(r.body.error), JSON.stringify(r.body));
  r = await put(SA, 'call_outcomes', outcomes.map((o) => ({ value: o.value, label: o.label, active: o.group === 'not_connected' ? false : o.active })));
  check('one not-connected call outcome must stay on', r.status === 400 && /Not connected/.test(r.body.error), JSON.stringify(r.body));

  /* ---------------- product categories: IT adds, switches off, reorders */
  r = await put(it, 'product_categories', [{ label: 'Vacuum Packing Machine', active: true }, ...prod.map((p) => (p.value === 'Shrink Wrap Machine' ? { ...p, active: false } : p))]);
  check('IT Administrator adds a product category, reorders and switches one off', r.status === 200 && r.body.items[0].value === 'Vacuum Packing Machine' && r.body.items.find((i) => i.value === 'Shrink Wrap Machine').active === false, JSON.stringify(r.body).slice(0, 300));
  check('the save message says what changed', /1 added/.test(r.body.message) && /1 switched off/.test(r.body.message), r.body.message);
  const auditRow = db.prepare("SELECT * FROM audit_logs WHERE action='dropdown_list_changed' AND entity_id='product_categories' ORDER BY id DESC LIMIT 1").get();
  const det = auditRow ? JSON.parse(auditRow.details) : {};
  check('the change is in the audit log with who, reason, previous and new list', auditRow && auditRow.actor_id === it && det.reason && det.added.includes('Vacuum Packing Machine') && det.switched_off.includes('Shrink Wrap Machine') && det.previous_value.length === 8 && det.new_value.length === 9);
  r = await api('GET', '/settings/dropdown-lists/history', SA);
  check('Super Admin sees the change in Recent changes', r.status === 200 && r.body.items[0] && r.body.items[0].list_key === 'product_categories' && r.body.items[0].by === 'Test IT Administrator');
  r = await api('GET', '/settings/dropdown-lists/history', inside);
  check('Inside Sales cannot read the change history', r.status === 403);
  const ap = require('../services/assignment-policy');
  check('a new product category is a known machine for the machine-type check', ap.machineKind('Vacuum Packing Machine') === 'specific' && ap.machineKind('Zebra Wrapping Gadget') === 'unlisted', ap.machineKind('Vacuum Packing Machine'));

  /* ---------------- languages */
  const langs = items(before, 'languages').map((i) => ({ value: i.value, label: i.label, active: i.active }));
  r = await put(SA, 'languages', [...langs.map((l) => (l.value === 'Tulu' ? { ...l, active: false } : l)), { label: 'Sindhi', active: true }]);
  check('Super Admin adds a language and switches one off', r.status === 200, JSON.stringify(r.body));
  const L = require('../config/languages');
  check('a new language is recognised when saving an employee', L.normalizeLanguages('sindhi, kannada').join(',') === 'Kannada,Sindhi', L.normalizeLanguages('sindhi, kannada').join(','));
  check('a switched-off language is still recognised on old employees', L.normalizeLanguages('Tulu').join(',') === 'Tulu');
  check('a switched-off language is not offered for new choices', !L.activeLanguages().includes('Tulu') && L.activeLanguages().includes('Sindhi'));

  /* ---------------- invalid reasons and correction sources (Inside Sales dialogs) */
  const inv = items(before, 'invalid_reasons').map((i) => ({ value: i.value, label: i.label, active: i.active }));
  r = await put(it, 'invalid_reasons', [...inv.map((x) => (x.value === 'unrelated' ? { ...x, label: 'Not a packing-machine enquiry' } : x.value === 'spam_or_promotion' ? { ...x, active: false } : x)), { label: 'Job seeker / vendor enquiry', active: true }]);
  const added = r.body && r.body.items && r.body.items.find((i) => i.label === 'Job seeker / vendor enquiry');
  check('a coded list allows rename, switch-off and a new reason (code generated)', r.status === 200 && added && /^custom_job_seeker/.test(added.value) && r.body.items.find((i) => i.value === 'unrelated').label === 'Not a packing-machine enquiry', JSON.stringify(r.body).slice(0, 300));
  db.prepare(`INSERT INTO leads (id,name,phone,source,product,state,city,branch,status,created_at) VALUES ('ENQ-DD-1','Dd Customer','9811122233','Phone Call','Filling Machine','Karnataka','Bengaluru','Karnataka','new',?)`).run(now);
  db.prepare(`INSERT INTO leads (id,name,phone,source,product,state,city,branch,status,created_at) VALUES ('ENQ-DD-2','Dd Customer Two','9811122234','Phone Call','Filling Machine','Karnataka','Bengaluru','Karnataka','new',?)`).run(now);
  r = await api('POST', '/enquiry-desk/leads/ENQ-DD-1/invalid', inside, { reason_code: 'spam_or_promotion', reason: 'Promotional message from a vendor' });
  check('Inside Sales cannot use a switched-off invalid reason', r.status === 400, JSON.stringify(r.body));
  r = await api('POST', '/enquiry-desk/leads/ENQ-DD-1/invalid', inside, { reason_code: added.value, reason: 'Applicant asking for a job, not a customer' });
  check('Inside Sales can use the new invalid reason', r.status === 200, JSON.stringify(r.body));
  r = await api('GET', '/enquiry-desk/invalid-enquiries', inside);
  const row = r.body && (r.body.items || r.body).find && (r.body.items || r.body).find((x) => x.lead_id === 'ENQ-DD-1');
  check('the invalid list shows the reason name from the dropdown list', row && row.reason_label === 'Job seeker / vendor enquiry', JSON.stringify(row || r.body).slice(0, 300));
  const cs = items(before, 'correction_sources').map((i) => ({ value: i.value, label: i.label, active: i.active }));
  r = await put(it, 'correction_sources', [...cs, { label: 'Visiting card from exhibition', active: true }]);
  const csNew = r.body.items.find((i) => i.label === 'Visiting card from exhibition');
  r = await api('PATCH', '/enquiry-desk/leads/ENQ-DD-2/customer-details', inside, { changes: { email: 'dd.two@example.invalid' }, source: csNew.value, reason: 'E-mail on the visiting card' });
  check('Inside Sales can correct details with the new "came from" option', r.status === 200, JSON.stringify(r.body));
  r = await api('PATCH', '/enquiry-desk/leads/ENQ-DD-2/customer-details', inside, { changes: { email: 'dd.three@example.invalid' }, source: 'made_up_source', reason: 'Should be refused' });
  check('an unknown "came from" code is refused', r.status === 400);

  /* ---------------- enquiry sources keep their Super Admin rules */
  const srcBefore = require('../routes/settings').getEnquirySources();
  const im = srcBefore.find((s) => s.name === 'IndiaMART');
  const src = items(before, 'enquiry_sources').map((i) => ({ value: i.value, label: i.label, active: i.active }));
  // 23 Dec 2026 (DEF-IS-04): enquiry sources, lost reasons and call outcomes are Super Admin business lists. IT is refused
  // with a valid payload; the Super Admin makes the same change.
  const srcPayload = [...src.map((s) => (s.value === 'Alibaba' ? { ...s, active: false } : s)), { label: 'Tradeindia', active: true }];
  r = await put(it, 'enquiry_sources', srcPayload);
  check('IT Administrator cannot change enquiry sources (Super Admin business list)', r.status === 403 && r.body.code === 'SUPER_ADMIN_LIST' && !require('../routes/settings').getEnquirySources().some((s) => s.name === 'Tradeindia'), JSON.stringify(r.body));
  r = await put(SA, 'enquiry_sources', srcPayload);
  const srcAfter = require('../routes/settings').getEnquirySources();
  check('Super Admin adds an enquiry source and switches one off', r.status === 200 && srcAfter.some((s) => s.name === 'Tradeindia' && s.active) && srcAfter.find((s) => s.name === 'Alibaba').active === false, JSON.stringify(r.body).slice(0, 200));
  check('existing source rules (entry, response hours) are kept', srcAfter.find((s) => s.name === 'IndiaMART').entry === im.entry && srcAfter.find((s) => s.name === 'IndiaMART').sla_hours === im.sla_hours);
  r = await api('GET', '/settings/enquiry-sources', inside);
  check('the New Enquiry source list (GET enquiry-sources) shows the change', r.status === 200 && r.body.sources.some((s) => s.name === 'Tradeindia'));

  /* ---------------- lost reasons + call outcomes reach the call card */
  const lost = items(before, 'lost_reasons').map((i) => ({ value: i.value, label: i.label, active: i.active }));
  r = await put(it, 'lost_reasons', [...lost, { label: 'Delivery time too long', active: true }]);
  check('IT Administrator cannot change lost reasons (Super Admin business list)', r.status === 403 && r.body.code === 'SUPER_ADMIN_LIST', JSON.stringify(r.body));
  r = await put(SA, 'lost_reasons', [...lost, { label: 'Delivery time too long', active: true }]);
  const lr = await api('GET', '/settings/lost-reasons', users.seKA);
  check('a new lost reason reaches the call card list', r.status === 200 && lr.body.reasons.some((x) => x.name === 'Delivery time too long' && x.active));
  r = await put(it, 'call_outcomes', outcomes.map((o) => ({ value: o.value, label: o.value === 'rnr' ? 'Ringing, no answer' : o.label, active: o.active })));
  check('IT Administrator cannot change call outcomes (Super Admin business list)', r.status === 403 && r.body.code === 'SUPER_ADMIN_LIST', JSON.stringify(r.body));
  r = await put(SA, 'call_outcomes', outcomes.map((o) => ({ value: o.value, label: o.value === 'rnr' ? 'Ringing, no answer' : o.label, active: o.active })));
  const co = await api('GET', '/settings/call-outcomes', users.seKA);
  check('a renamed call outcome reaches the call card (code unchanged)', r.status === 200 && co.body.outcomes.find((o) => o.key === 'rnr').label === 'Ringing, no answer');

  /* ---------------- service sources */
  const ss = items(before, 'service_sources').map((i) => ({ value: i.value, label: i.label, active: i.active }));
  r = await put(it, 'service_sources', [...ss, { label: 'Customer portal', active: true }]);
  check('a service complaint source can be added', r.status === 200 && r.body.items.some((i) => i.value === 'Customer portal'));

  /* ---------------- UI files are wired */
  const fs = require('fs'); const path = require('path'); const pub = (f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8');
  check('IT Administration has a Dropdown lists tab', /data-tab="dropdowns"/.test(pub('js/it-admin.js')) && /tpDropdownListsUI/.test(pub('js/it-admin.js')));
  check('Super Admin System Settings has a Dropdown lists tab', /\['dropdowns', 'Dropdown lists'\]/.test(pub('js/sa-console-ui.js')));
  check('the page loads the dropdown editor script', /dropdown-lists-ui\.js/.test(pub('index.html')));
}
run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { /* closed */ }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
