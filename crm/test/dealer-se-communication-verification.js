'use strict';

/**
 * Dealer <-> Sales Engineer communication (23 Dec 2026, dealer briefs D, E, F). Isolated database and server, fictional data.
 *  D  a dealer's sales message that nobody owns (no engineer on the enquiry, no representative for the dealer) reaches
 *     Inside Sales of the state, who may answer it; another engineer may not. Inside Sales has a Duplicate checks menu item.
 *  E  Dealer > My Enquiries > View: engineer name, designation, state / branch and assignment status; official contact
 *     only when the Super Admin allows it; "Awaiting Sales Engineer assignment"; requests go to the CURRENT engineer.
 *  F  the engineer's workspace sees what the dealer waits for (GET /dealer-admin/lead/:id), replies once (a second reply to
 *     the same message is refused), My Day lists it (GET /dealer-admin/my-waiting); the first-call sentence follows the
 *     configured rule (default: no automatic reassignment).
 */
const fs = require('fs'); const path = require('path');
const tb = require('./_bootstrap');
tb.setup({ name: 'dealer-se-communication', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function call(method, route, uid, body) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await res.json(); } catch (_) { /* not json */ }
  return { status: res.status, body: j || {} };
}
const notes = (uid, like) => db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND title LIKE ?').get(uid, like).n;

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now(); const SA = users.admin; const SE1 = users.rajesh; const SE2 = users.seKA;
  db.prepare("UPDATE users SET designation = 'Senior Sales Engineer', business_mobile_number = '9800004001' WHERE id = ?").run(SE2);
  const IS = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at) VALUES ('Sample Inside Sales KA','is.ka@sample.test','x','staff','inside_sales','state_wise','Karnataka','Karnataka',1,0,?)").run(now).lastInsertRowid;
  tb.checkInToday(db, [IS, SE1, SE2]);
  db.prepare("INSERT INTO dealers (id, name, type, status, state, contact_person, email, phone, assigned_sales_rep_id, created_at) VALUES ('DLR-SC1','Sample Sigma Dealers','dealer','active','Karnataka','Sigma Contact','sigma.office@sample.test','9800004100',NULL,?)").run(now);
  const UD = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, dealer_id, is_active, must_change_password, created_at) VALUES ('Sample Sigma Login','sigma.login@sample.test','x','staff','dealer','self_leads_only','Karnataka','Karnataka','DLR-SC1',1,0,?)").run(now).lastInsertRowid;
  const L = db.prepare("INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, owner_id, dealer_id, created_at, assigned_at, sla_deadline) VALUES (?,?,?,?,'Karnataka','Mysuru','Karnataka','Dealer / Distributor','VFFS Machine',?,?, 'DLR-SC1', ?, ?, ?)");
  L.run('ENQ-SC1', 'Asha Sample', 'Sigma Customer Foods', '9811400001', 'contacted', SE1, now - 9000, now - 8000, null);
  L.run('ENQ-SC2', 'Bala Sample', 'Sigma Second Customer', '9811400002', 'new', null, now - 7000, null, null);
  L.run('ENQ-SC3', 'Chitra Sample', 'Sigma Third Customer', '9811400003', 'assigned', SE1, now - 6000, now - 5000, now + 3 * 3600000);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // ---------------- E: who handles the enquiry
  let det = await call('GET', '/dealer-portal/enquiries/ENQ-SC1', UD);
  const g = det.body.engineer || {};
  check('E: the dealer sees the engineer name and assignment status', det.status === 200 && g.name === 'Rajesh Kumar' && g.status === 'assigned' && /assigned/i.test(g.status_label || ''), JSON.stringify(g));
  check('E: designation and state / branch are shown', !!g.designation && g.state === 'Karnataka' && !!g.branch, `${g.designation} · ${g.branch}, ${g.state}`);
  check('E: no official contact by default (no phone, no e-mail)', !('phone' in g) && !('email' in g), JSON.stringify(g));
  det = await call('GET', '/dealer-portal/enquiries/ENQ-SC2', UD);
  check('E: an enquiry without an engineer says "Awaiting Sales Engineer assignment"', det.status === 200 && det.body.engineer === null && det.body.assignment && det.body.assignment.status_label === 'Awaiting Sales Engineer assignment', JSON.stringify(det.body.assignment));
  const on = await call('PUT', '/dealer-admin/settings', SA, { dealer_id: 'DLR-SC1', perms: { show_engineer_contact: true }, reason: 'Dealer may call the engineer directly (test)' });
  // reassign ENQ-SC1 to the second engineer: the dealer sees the new one at once, with the official contact now allowed
  db.prepare('UPDATE leads SET owner_id = ?, assigned_at = ? WHERE id = ?').run(SE2, Date.now(), 'ENQ-SC1');
  det = await call('GET', '/dealer-portal/enquiries/ENQ-SC1', UD);
  const g2 = det.body.engineer || {};
  check('E: the Super Admin switch shows the official contact (business phone, work e-mail)', on.status === 200 && g2.phone === '9800004001' && /@/.test(g2.email || ''), `${on.status} ${JSON.stringify(g2)}`);
  check('E: after a reassignment the dealer sees the current engineer with the configured designation', g2.name === 'Karnataka Sales Engineer' && g2.designation === 'Senior Sales Engineer', JSON.stringify(g2));
  const qr = await call('POST', '/dealer-portal/enquiries/ENQ-SC1/quote-request', UD, { notes: 'Customer wants 2 lines' });
  check('E: a quotation request goes to the current engineer, not the previous one', [200, 201].includes(qr.status) && notes(SE2, 'Quotation request from dealer%') === 1 && notes(SE1, 'Quotation request from dealer%') === 0, `${qr.status} ${JSON.stringify(qr.body).slice(0, 120)}`);

  // ---------------- D: nobody owns it -> Inside Sales of the state
  const m2 = await call('POST', '/dealer-portal/messages', UD, { entity_type: 'enquiry', entity_id: 'ENQ-SC2', kind: 'update_request', body: 'Any news on this customer?' });
  const mid2 = db.prepare("SELECT id FROM dealer_messages WHERE entity_id = 'ENQ-SC2' AND from_dealer = 1 ORDER BY id DESC").get();
  check('D: a sales message nobody owns notifies Inside Sales of the state', [200, 201].includes(m2.status) && mid2 && notes(IS, '%from dealer%') >= 1, `${m2.status} notices=${notes(IS, '%from dealer%')}`);
  const se1Try = await call('POST', '/dealer-admin/messages', SE1, { parent_id: mid2 && mid2.id, body: 'Not mine to answer' });
  check('D: an engineer who does not own it cannot answer it', se1Try.status === 403, `${se1Try.status} ${se1Try.body.code || ''}`);
  const isReply = await call('POST', '/dealer-admin/messages', IS, { parent_id: mid2 && mid2.id, body: 'We are assigning an engineer today.' });
  check('D: Inside Sales answers it and the dealer is told', isReply.status === 201 && notes(UD, 'Reply from Technopac%') >= 1, `${isReply.status} ${isReply.body.error || ''}`);
  const nav = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'sh-nav-ui.js'), 'utf8');
  const claimsIS = await call('GET', '/dealer-admin/claims', IS);
  // 23 Dec 2026 (Inside Sales Batch C, DEF-IS-22): the item is now "Dealer Desk" (duplicate checks + dealer messages tabs).
  check('D: Inside Sales has a "Dealer Desk" menu item (duplicate checks) and may load the queue', /\['dealeradmin>claims', 'Dealer Desk'/.test(nav) && claimsIS.status === 200, `${claimsIS.status}`);

  // ---------------- F: the engineer's workspace
  const m1 = await call('POST', '/dealer-portal/messages', UD, { entity_type: 'enquiry', entity_id: 'ENQ-SC1', kind: 'additional_info', body: 'Customer also needs a printer.' });
  let v = await call('GET', '/dealer-admin/lead/ENQ-SC1', SE2);
  const pend = (v.body.pending || [])[0] || {};
  check('F: the workspace lists what the dealer waits for (message to answer and the open quotation request)', [200, 201].includes(m1.status) && v.status === 200 && v.body.linked && pend.can_reply === true && (v.body.quote_requests || []).some((r) => r.open), JSON.stringify({ s: v.status, p: (v.body.pending || []).length, q: (v.body.quote_requests || []).map((r) => r.key) }));
  let mine = await call('GET', '/dealer-admin/my-waiting', SE2);
  check('F: My Day lists both items for the engineer', mine.status === 200 && (mine.body.items || []).length === 2 && mine.body.items.every((i) => i.lead_id === 'ENQ-SC1'), JSON.stringify((mine.body.items || []).map((i) => i.type)));
  const r1 = await call('POST', '/dealer-admin/messages', SE2, { parent_id: pend.id, body: 'Noted, I will add the printer.' });
  const r2 = await call('POST', '/dealer-admin/messages', SE2, { parent_id: pend.id, body: 'Noted again.' });
  check('F: the engineer replies once; a second reply to the same message is refused (no duplicates)', r1.status === 201 && r2.status === 409, `${r1.status} ${r2.status} ${r2.body.code || ''}`);
  v = await call('GET', '/dealer-admin/lead/ENQ-SC1', SE2);
  check('F: the reply is in the history and the message is no longer waiting', (v.body.pending || []).length === 0 && (v.body.history || []).some((h) => !h.from_dealer && /printer/.test(h.body)), JSON.stringify((v.body.history || []).map((h) => h.kind)));
  mine = await call('GET', '/dealer-admin/my-waiting', SE2);
  check('F: My Day keeps only the quotation request', (mine.body.items || []).length === 1 && mine.body.items[0].type === 'quote_request', JSON.stringify(mine.body.items));
  const other = await call('GET', '/dealer-admin/lead/ENQ-SC1', SE1);
  check('F: the previous engineer no longer sees this enquiry\'s dealer requests', other.status === 404, `${other.status}`);
  const dealerBlocked = await call('GET', '/dealer-admin/lead/ENQ-SC1', UD);
  check('F: a dealer login cannot use the internal view', dealerBlocked.status === 403, `${dealerBlocked.status}`);

  // ---------------- F / D5: the first-call sentence follows the configured rule
  const na = require('../services/next-action').forLead(db.prepare('SELECT * FROM users WHERE id = ?').get(SE1), 'ENQ-SC3');
  const auto = ((na && na.auto) || []).join(' | ');
  check('F (D5): by default the first-call sentence says the enquiry is not reassigned automatically', /not reassigned automatically/.test(auto) && !/may be given to another Sales Engineer/.test(auto), auto.slice(0, 220));
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
