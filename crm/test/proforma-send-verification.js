'use strict';

/**
 * Send the proforma invoice to the customer (16 Nov 2026), API level on an isolated database:
 *   1. the channel must be email or whatsapp;
 *   2. e-mail without a mail server is NOT recorded as sent and says to use WhatsApp;
 *   3. e-mail to a customer with no address is refused with a clear message;
 *   4. WhatsApp is recorded as sent (when, how, by whom) and returns the message and the customer's phone;
 *   5. the enquiry's one open call-back moves to 11:00 IST next day, "collect the advance" (no second call-back);
 *   6. a chosen call-back time within 60 days is used;
 *   7. the send is in the audit log and in the Super Admin's Recent activity as "sent proforma invoice";
 *   8. another Sales Engineer (outside scope) and a cancelled PI are refused.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'proforma-send', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' });
};
let server;
async function call(method, route, body, userId) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(userId)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}
const now = Date.now();
const SE = users.rajesh; const OTHER_SE = users.seTN; const ADMIN = users.admin;

function lead(id, email) {
  db.prepare(`INSERT INTO leads (id, name, company, phone, email, city, state, branch, status, owner_id, created_at, assigned_at)
    VALUES (?, ?, ?, '9876500011', ?, 'Bengaluru', 'Karnataka', 'Karnataka', 'quoted', ?, ?, ?)`)
    .run(id, `${id} Buyer`, `${id} Foods`, email, SE, now - 3600e3, now - 3600e3);
}
function quote(id, leadId) {
  db.prepare(`INSERT INTO quotations (id, lead_id, item, amount, status, created_at, created_by, approval_status, base_selling_price, quantity,
    gross_amount, discount_pct, discount_amount, net_amount, gst_pct, gst_amount, total_amount, transaction_type)
    VALUES (?, ?, 'L Sealer', '385000', 'sent', ?, ?, 'not_required', 385000, 1, 385000, 0, 0, 385000, 18, 69300, 454300, 'machine_quotation')`)
    .run(id, leadId, now - 1800e3, SE);
}
const ship = 'Buyer Foods, 16/403 Main Road, Bengaluru 560001, Ph: 9876500011';
const istNext11 = (t) => { const IST = 5.5 * 3600e3; const d = new Date(t + IST + 24 * 3600e3); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 11, 0) - IST; };
const openCallbacks = (leadId) => db.prepare("SELECT * FROM tasks WHERE lead_id = ? AND status IN ('open','scheduled','overdue') AND type = 'Follow-up Call'").all(leadId);

(async () => {
  try {
    server = await tb.startTestServer();
    lead('ENQ-PS-1', 'buyer@example.test'); quote('Q-PS-1', 'ENQ-PS-1');
    lead('ENQ-PS-2', null); quote('Q-PS-2', 'ENQ-PS-2');
    // An existing call-back on the enquiry: sending the PI must move it, not add a second one.
    require('../routes/leads').upsertFollowUpTask('ENQ-PS-1', SE, now + 3 * 24 * 3600e3, 'Quotation follow-up', 'Follow-up Call');

    let r = await call('POST', '/api/proforma-invoices', { quotation_id: 'Q-PS-1', consignee: ship }, SE);
    const pi = r.body && r.body.proforma;
    // 21 Dec 2026 acceptance: the running number is kept next to the settings; issuing must not ask for a settings reason. An empty
    // X-Change-Reason header stops the test kit from adding one, as a real screen sends none.
    lead('ENQ-PS-9', null); quote('Q-PS-9', 'ENQ-PS-9');
    const plain = async (route, body, id, method = 'POST') => { const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', 'x-change-reason': '', Cookie: `tp_token=${tokenFor(id)}` }, body: JSON.stringify(body) }); return { status: res.status, body: await res.json().catch(() => null) }; };
    const r9 = await plain('/api/proforma-invoices', { quotation_id: 'Q-PS-9', consignee: ship }, SE);
    const n1 = pi && pi.pi_number; const n9 = r9.body && r9.body.proforma && r9.body.proforma.pi_number;
    check('issuing a proforma asks for no settings reason and takes the next number', r9.status === 201 && !!n9 && n9 !== n1, `${r9.status} ${n1} -> ${n9} ${r9.status === 201 ? '' : JSON.stringify(r9.body)}`);
    check('the running number is not written in the settings change history', db.prepare("SELECT COUNT(*) AS n FROM config_change_log WHERE request LIKE '%/api/proforma-invoices%'").get().n === 0);
    check('setup: PI issued', r.status === 201 && !!pi && !pi.sent_at, `status=${r.status}`);
    r = await call('POST', '/api/proforma-invoices', { quotation_id: 'Q-PS-2', consignee: ship }, SE);
    const pi2 = r.body && r.body.proforma;

    r = await call('POST', `/api/proforma-invoices/${pi.id}/send`, { channel: 'fax' }, SE);
    check('1 the channel must be email or whatsapp (400)', r.status === 400, `status=${r.status}`);

    r = await call('POST', `/api/proforma-invoices/${pi.id}/send`, { channel: 'email' }, SE);
    const row0 = db.prepare('SELECT sent_at FROM proforma_invoices WHERE id = ?').get(pi.id);
    check('2 e-mail without a mail server is not recorded as sent and says to use WhatsApp', r.status === 200 && r.body.sent === false && /WhatsApp/.test(r.body.reason) && !row0.sent_at, JSON.stringify(r.body));

    r = await call('POST', `/api/proforma-invoices/${pi2.id}/send`, { channel: 'email' }, SE);
    check('3 e-mail to a customer with no address is refused with a clear message (400)', r.status === 400 && /no e-mail address/.test(r.body.error), JSON.stringify(r.body));

    const before = Date.now();
    r = await call('POST', `/api/proforma-invoices/${pi.id}/send`, { channel: 'whatsapp' }, SE);
    const row = db.prepare('SELECT sent_at, sent_via, sent_by FROM proforma_invoices WHERE id = ?').get(pi.id);
    check('4 WhatsApp is recorded as sent (when, how, by whom) and returns the message and phone',
      r.status === 200 && r.body.sent === true && row.sent_via === 'whatsapp' && Number(row.sent_by) === Number(SE) && row.sent_at >= before
        && r.body.phone === '9876500011' && /PI\/MAC\/0001/.test(r.body.whatsapp_text) && /advance/.test(r.body.whatsapp_text), JSON.stringify({ row, phone: r.body.phone }));

    const cbs = openCallbacks('ENQ-PS-1');
    check('5 the enquiry keeps one open call-back, moved to 11:00 IST next day to collect the advance',
      cbs.length === 1 && cbs[0].due_at === istNext11(before) && r.body.follow_up_at === cbs[0].due_at && /collect the advance/.test(cbs[0].notes) && /PI\/MAC\/0001/.test(cbs[0].notes),
      JSON.stringify(cbs.map((t) => ({ due: t.due_at, notes: t.notes }))));

    const chosen = new Date(now + 2 * 24 * 3600e3); chosen.setUTCHours(6, 30, 0, 0);
    r = await call('POST', `/api/proforma-invoices/${pi.id}/send`, { channel: 'whatsapp', follow_up_at: chosen.toISOString() }, SE);
    const cbs2 = openCallbacks('ENQ-PS-1');
    check('6 a chosen call-back time (within 60 days) is used', r.status === 200 && cbs2.length === 1 && cbs2[0].due_at === chosen.getTime(), JSON.stringify(cbs2.map((t) => t.due_at)));

    const auditRow = db.prepare("SELECT * FROM audit_logs WHERE action = 'proforma_sent' AND entity_id = ? ORDER BY id DESC").get(pi.id);
    const dash = await call('GET', '/api/admin/dashboard', null, ADMIN);
    const act = (dash.body && dash.body.activity || []).find((a) => a.ref === pi.id);
    check('7 the send is in the audit log and in the Super Admin\'s Recent activity as "sent proforma invoice"',
      !!auditRow && JSON.parse(auditRow.details).channel === 'whatsapp' && act && act.what === 'sent proforma invoice', JSON.stringify({ audit: !!auditRow, act }));

    r = await call('POST', `/api/proforma-invoices/${pi.id}/send`, { channel: 'whatsapp' }, OTHER_SE);
    const other = r.status;
    db.prepare("UPDATE proforma_invoices SET status = 'cancelled', cancel_reason = 'test' WHERE id = ?").run(pi2.id);
    r = await call('POST', `/api/proforma-invoices/${pi2.id}/send`, { channel: 'whatsapp' }, SE);
    check('8 another Sales Engineer (outside scope) is refused (403) and a cancelled PI cannot be sent (409)', other === 403 && r.status === 409, `other=${other} cancelled=${r.status}`);

    r = await call('GET', '/api/proforma-invoices/recent', null, SE);
    const listed = (r.body.proforma_invoices || []).find((p) => p.id === pi.id);
    check('9 the PI list shows when and how it was sent', listed && listed.sent_via === 'whatsapp' && listed.sent_at > 0, JSON.stringify(listed && { sent_via: listed.sent_via, sent_at: listed.sent_at }));
  } catch (err) {
    check('harness execution', false, err.stack || err.message);
  } finally {
    if (server) await server.stop();
    const passed = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
    await tb.runCleanups();
    process.exit(passed === results.length ? 0 : 1);
  }
})();
