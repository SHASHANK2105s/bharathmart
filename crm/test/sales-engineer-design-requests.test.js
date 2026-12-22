'use strict';

// Design requests (12 Dec 2026, owner workflow "Designer Process"): Sales Engineer -> Designer -> technical approval ->
// Designer sends the approved customer-facing drawing -> Sales Engineer shares it -> customer approves / asks for changes.
// Isolated database, fictional customer, no messages sent.
const tb = require('./_bootstrap');
tb.setup({ name: 'se-design-requests', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

const results = []; let server;
function check(name, ok, detail = '') { results.push({ name, ok: Boolean(ok) }); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id=?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET); };
async function call(method, path, id, body) {
  const r = await fetch(`${server.baseUrl}/api${path}`, { method, headers: { Cookie: `tp_token=${tokenFor(id)}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await r.json(); } catch (_) { /* empty */ }
  return { status: r.status, body: data };
}
async function uploadDrawing(id, reqId, { name = 'layout.pdf', type = 'application/pdf', customerFacing = true, note = 'First layout' } = {}) {
  const fd = new FormData();
  fd.append('drawing', new Blob(['%PDF-1.4 fictional drawing'], { type }), name);
  fd.append('note', note); fd.append('customer_facing', customerFacing ? '1' : '0');
  const r = await fetch(`${server.baseUrl}/api/design-requests/${reqId}/versions`, { method: 'POST', headers: { Cookie: `tp_token=${tokenFor(id)}` }, body: fd });
  let data = null; try { data = await r.json(); } catch (_) { /* empty */ }
  return { status: r.status, body: data };
}
const row = (id) => db.prepare('SELECT * FROM design_requests WHERE id=?').get(id);

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now();
  db.prepare("UPDATE users SET designation='Design Engineer' WHERE id=?").run(users.production);
  const approver = db.prepare(`INSERT INTO users(name,email,password_hash,role,tier,access_scope,state,is_active,must_change_password,availability_status,designation,created_at)
    VALUES('Fictional Production Head','prodhead.design@example.invalid','x','staff','production','all_india','Karnataka',1,0,'Active','Production Head',?)`).run(now).lastInsertRowid;
  const ins = db.prepare(`INSERT INTO leads(id,name,phone,source,product,state,city,status,owner_id,created_at,company) VALUES(?,?,?,?,?,?,?,?,?,?,?)`);
  ins.run('ENQ-DR-1', 'Fictional Design Customer', '9000011111', 'Walk-in / Manual Entry', 'Custom Packing Line', 'Karnataka', 'Bengaluru', 'contacted', users.rajesh, now, 'Fictional Foods');
  ins.run('ENQ-DR-2', 'Other Engineer Customer', '9000011112', 'Walk-in / Manual Entry', 'Custom Packing Line', 'Tamil Nadu', 'Chennai', 'contacted', users.priya, now, 'Other Foods');
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });

  let r = await call('POST', '/design-requests', users.rajesh, { lead_id: 'ENQ-DR-1', requirement_note: 'short' });
  check('A request needs a real requirement note', r.status === 400, JSON.stringify(r.body));
  r = await call('POST', '/design-requests', users.rajesh, { lead_id: 'ENQ-DR-2', requirement_note: 'Customer needs a 3-head line for 500 g pouches' });
  check('A Sales Engineer cannot ask for a design on another engineer\'s enquiry', r.status === 403, String(r.status));
  r = await call('POST', '/design-requests', users.rajesh, { lead_id: 'ENQ-DR-1', requirement_note: 'Customer needs a custom line for 500 g pouches, 40 packs per minute', priority: 'urgent' });
  const id = r.body && r.body.id;
  check('Sales Engineer submits the requirement; it goes to the designer', r.status === 201 && !!id && row(id).assigned_to === users.production && row(id).status === 'requested', JSON.stringify(r.body));
  r = await call('POST', '/design-requests', users.rajesh, { lead_id: 'ENQ-DR-1', requirement_note: 'Second request for the same customer, should be refused' });
  check('A second open request for the same enquiry is refused (no duplicates)', r.status === 409 && r.body.id === id, JSON.stringify(r.body));
  check('The designer is notified', !!db.prepare("SELECT 1 FROM notifications WHERE type='design_request' AND user_id=?").get(users.production));

  r = await uploadDrawing(users.rajesh, id);
  check('A Sales Engineer cannot upload a drawing', r.status === 403, String(r.status));
  r = await call('POST', `/design-requests/${id}/start`, users.production);
  check('Designer starts the drawing', r.status === 200 && row(id).status === 'in_progress', JSON.stringify(r.body));
  r = await uploadDrawing(users.production, id, { name: 'internal-fabrication.pdf', customerFacing: false, note: 'Internal fabrication drawing' });
  check('Designer uploads an internal drawing (v1); it waits for technical approval', r.status === 201 && row(id).status === 'pending_approval' && r.body.version === 1, JSON.stringify(r.body));
  const v1 = db.prepare('SELECT id FROM design_request_versions WHERE request_id=? AND version=1').get(id).id;
  r = await call('POST', `/design-requests/${id}/versions/${v1}/review`, users.production, { decision: 'approve' });
  check('The person who drew it cannot approve it', r.status === 403, String(r.status));
  r = await call('POST', `/design-requests/${id}/versions/${v1}/review`, users.rajesh, { decision: 'approve' });
  check('A Sales Engineer cannot approve a drawing', r.status === 403, String(r.status));
  r = await call('POST', `/design-requests/${id}/versions/${v1}/review`, approver, { decision: 'reject' });
  check('Sending back needs a reason', r.status === 400, String(r.status));
  r = await call('POST', `/design-requests/${id}/versions/${v1}/review`, approver, { decision: 'approve', note: 'OK for fabrication' });
  check('Another Production user approves it', r.status === 200 && row(id).status === 'approved', JSON.stringify(r.body));
  r = await call('POST', `/design-requests/${id}/send`, users.production);
  check('An internal drawing can never be sent to the Sales Engineer', r.status === 409, JSON.stringify(r.body));
  r = await call('GET', `/design-requests/${id}`, users.rajesh);
  check('The Sales Engineer does not see the internal drawing', r.status === 200 && r.body.request.versions.length === 0, JSON.stringify(r.body).slice(0, 300));
  r = await call('GET', `/design-requests/${id}/versions/${v1}/file`, users.rajesh);
  check('The internal drawing file is refused to the Sales Engineer (direct link)', r.status === 403, String(r.status));

  // Approved internal drawing: the designer still must give a customer-facing version. Put the request back in progress
  // the authorised way (a new upload is only allowed before approval), so the approver sends it back first.
  db.prepare("UPDATE design_requests SET status='in_progress' WHERE id=?").run(id); // fixture shortcut: same state as "sent back"
  r = await uploadDrawing(users.production, id, { name: 'customer-layout.pdf', note: 'Customer layout v2' });
  check('Designer uploads the customer-facing layout (v2)', r.status === 201 && r.body.version === 2 && row(id).current_version === 2, JSON.stringify(r.body));
  const v2 = db.prepare('SELECT id FROM design_request_versions WHERE request_id=? AND version=2').get(id).id;
  r = await call('POST', `/design-requests/${id}/send`, users.production);
  check('An unapproved drawing cannot be sent', r.status === 409, String(r.status));
  r = await call('POST', `/design-requests/${id}/share`, users.rajesh, { via: 'WhatsApp' });
  check('The Sales Engineer cannot share before the designer sends it', r.status === 409, String(r.status));
  r = await call('POST', `/design-requests/${id}/versions/${v2}/review`, approver, { decision: 'approve' });
  r = await call('POST', `/design-requests/${id}/send`, users.production);
  check('Designer sends the approved customer-facing drawing to the Sales Engineer', r.status === 200 && row(id).status === 'sent_to_se', JSON.stringify(r.body));
  check('The Sales Engineer is notified', !!db.prepare("SELECT 1 FROM notifications WHERE type='design_request' AND user_id=?").get(users.rajesh));
  r = await call('GET', `/design-requests/${id}`, users.rajesh);
  check('The Sales Engineer sees only the sent customer-facing version', r.status === 200 && r.body.request.versions.length === 1 && r.body.request.versions[0].version === 2 && r.body.request.can.share === true, JSON.stringify(r.body.request.versions.map((v) => v.version)));
  r = await call('GET', `/design-requests/${id}/versions/${v2}/file`, users.rajesh);
  check('The Sales Engineer can download it', r.status === 200, String(r.status));
  r = await call('GET', `/design-requests/${id}`, users.priya);
  check('Another Sales Engineer cannot open the request', r.status === 403, String(r.status));
  r = await call('POST', `/design-requests/${id}/share`, users.rajesh, { via: 'Pigeon' });
  check('Share needs a valid way', r.status === 400, String(r.status));
  r = await call('POST', `/design-requests/${id}/share`, users.rajesh, { via: 'WhatsApp', note: 'Sent on customer group' });
  check('Sales Engineer records the sharing (nothing is sent by the CRM)', r.status === 200 && row(id).status === 'shared' && row(id).shared_via === 'WhatsApp', JSON.stringify(r.body));
  r = await call('POST', `/design-requests/${id}/share`, users.rajesh, { via: 'WhatsApp' });
  check('Sharing twice is refused (double submit)', r.status === 409, String(r.status));
  r = await call('POST', `/design-requests/${id}/customer-response`, users.rajesh, { decision: 'changes' });
  check('Changes need a description', r.status === 400, String(r.status));
  r = await call('POST', `/design-requests/${id}/customer-response`, users.rajesh, { decision: 'changes', note: 'Move the control panel to the left side' });
  check('Customer asks for changes: back to the designer as a revision', r.status === 200 && row(id).status === 'changes_requested', JSON.stringify(r.body));
  r = await call('POST', `/design-requests/${id}/start`, users.production);
  r = await uploadDrawing(users.production, id, { name: 'customer-layout-v3.pdf', note: 'Panel moved left' });
  const v3 = db.prepare('SELECT id FROM design_request_versions WHERE request_id=? AND version=3').get(id).id;
  await call('POST', `/design-requests/${id}/versions/${v3}/review`, approver, { decision: 'approve' });
  await call('POST', `/design-requests/${id}/send`, users.production);
  await call('POST', `/design-requests/${id}/share`, users.rajesh, { via: 'E-mail' });
  r = await call('POST', `/design-requests/${id}/customer-response`, users.rajesh, { decision: 'approved', note: 'Customer signed the layout' });
  check('Version 3 approved by the customer; the confirmation is recorded', r.status === 200 && row(id).status === 'customer_approved' && row(id).customer_response === 'approved' && row(id).current_version === 3, JSON.stringify(r.body));
  r = await call('GET', `/design-requests/${id}`, users.admin);
  check('Full version history is kept (3 versions) and every step is in the history', r.status === 200 && r.body.request.versions.length === 3 && r.body.request.history.length >= 12, `${r.body.request.versions.length} versions, ${r.body.request.history.length} events`);
  r = await call('POST', `/design-requests/${id}/customer-response`, users.rajesh, { decision: 'approved' });
  check('A closed request cannot be answered again', r.status === 409, String(r.status));

  // Rules: approval can be switched off by the Super Admin only.
  r = await call('PUT', '/design-requests/settings', users.rajesh, { approval_required: false, approver: 'production' });
  check('Only the Super Admin changes the approval rule', r.status === 403, String(r.status));
  r = await call('PUT', '/design-requests/settings', users.admin, { approval_required: false, approver: 'production' });
  check('Super Admin switches technical approval off (audited)', r.status === 200 && !!db.prepare("SELECT 1 FROM audit_logs WHERE action='design_rules_changed'").get(), JSON.stringify(r.body));
  ins.run('ENQ-DR-3', 'Second Design Customer', '9000011113', 'Walk-in / Manual Entry', 'Custom Packing Line', 'Karnataka', 'Bengaluru', 'contacted', users.rajesh, now, 'Second Foods');
  r = await call('POST', '/design-requests', users.rajesh, { lead_id: 'ENQ-DR-3', requirement_note: 'Customer needs a twin-lane layout for sachets' });
  const id2 = r.body.id;
  r = await uploadDrawing(users.production, id2, { name: 'twin-lane.pdf' });
  check('With approval off the drawing is ready to send straight away', r.status === 201 && row(id2).status === 'approved', JSON.stringify(r.body));
  r = await call('POST', `/design-requests/${id2}/cancel`, users.rajesh, { reason: 'x' });
  check('Cancel needs a reason', r.status === 400, String(r.status));
  r = await call('POST', `/design-requests/${id2}/cancel`, users.rajesh, { reason: 'Customer chose the standard machine' });
  check('The Sales Engineer can cancel with a reason', r.status === 200 && row(id2).status === 'cancelled', JSON.stringify(r.body));
  r = await uploadDrawing(users.production, id2, { name: 'bad.exe', type: 'application/x-msdownload' });
  check('Wrong file types are refused', r.status === 400, String(r.status));
}

run().catch((e) => { console.error(e); check('Suite ran without crashing', false, e.message); }).finally(async () => {
  try { if (server) await server.close(); } catch (_) { /* ignore */ }
  const failed = results.filter((x) => !x.ok).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  tb.teardown && tb.teardown();
  process.exit(failed ? 1 : 0);
});
