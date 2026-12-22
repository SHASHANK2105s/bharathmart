'use strict';

/**
 * Sales Engineer data isolation (2 Nov 2026), API level on an isolated database. Engineer A owns an enquiry with a
 * call, a follow-up, a quotation (approved, sent), an order, a payment report, a visit, an expense claim and a proforma
 * invoice. Engineer B (same state, same role) must not read or change any of it, and A must not reach Super Admin data.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'se-data-isolation', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };

(async () => {
  let server;
  try {
    await db.stageMigrationsPromise;
    require('../services/collections').ensureSchema();
    const A = users.rajesh; const B = users.seKA; const SA = users.admin; const now = Date.now();
    const sameState = db.prepare('SELECT state FROM users WHERE id = ?').get(A).state === db.prepare('SELECT state FROM users WHERE id = ?').get(B).state;
    db.prepare(`INSERT INTO leads (id, name, company, phone, state, city, branch, status, owner_id, created_at, first_contacted_at, callback_at) VALUES ('ENQ-ISO-A', 'Iso Buyer', 'Iso Foods', '9811200001', 'Karnataka', 'Bengaluru', 'Karnataka', 'won', ?, ?, ?, ?)`).run(A, now - 5 * 86400e3, now - 4 * 86400e3, now + 86400e3);
    db.prepare(`INSERT INTO lead_actions (lead_id, user_id, type, notes, created_at) VALUES ('ENQ-ISO-A', ?, 'call', 'Outgoing Call: Interested', ?)`).run(A, now - 4 * 86400e3);
    db.prepare(`INSERT INTO tasks (id, lead_id, type, owner_id, due_date, due_at, notes, status, created_at, updated_at) VALUES ('TSK-ISO-A', 'ENQ-ISO-A', 'Follow-up Call', ?, ?, ?, 'call', 'scheduled', ?, ?)`).run(A, new Date(now + 86400e3).toISOString().slice(0, 10), now + 86400e3, now, now);
    db.prepare(`INSERT INTO quotations (id, lead_id, item, amount, status, created_at, created_by, approval_status, total_amount, valid_till) VALUES ('QT-ISO-A', 'ENQ-ISO-A', 'Sealer', '400000', 'won', ?, ?, 'approved', 472000, '2099-12-31')`).run(now - 3 * 86400e3, A);
    db.prepare(`INSERT INTO orders (id, lead_id, quote_id, item, amount, stage, order_date, confirmation_status, total_amount) VALUES ('ORD-ISO-A', 'ENQ-ISO-A', 'QT-ISO-A', 'Sealer', '472000', 'Order Received', ?, 'confirmed', 472000)`).run(now - 86400e3);
    db.prepare(`INSERT INTO payment_reports (order_id, amount, payment_date, payment_method, status, reported_by, reported_at) VALUES ('ORD-ISO-A', 100000, ?, 'NEFT', 'pending', ?, ?)`).run(now, A, now);
    const rep = db.prepare("SELECT id FROM payment_reports WHERE order_id = 'ORD-ISO-A'").get().id;
    db.prepare(`INSERT INTO field_expenses (id, user_id, visit_date, category, amount, status, created_at) VALUES ('EXP-ISO-A', ?, ?, 'Fuel', 300, 'pending', ?)`).run(A, new Date().toISOString().slice(0, 10), now);
    tb.checkInToday(db, [A, B]); // Batch 1: both engineers are at work, so B's refused writes test ownership (403), not attendance
    server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
    const call = async (method, route, body, uid) => { const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined }); let d = null; try { d = await res.json(); } catch (_) {} return { status: res.status, body: d }; };
    db.prepare(`INSERT INTO technical_data (lead_id, product_sample_details, status, created_at, updated_at, updated_by)
      VALUES ('ENQ-ISO-A', 'Customer packs product in pouches', 'draft', ?, ?, ?)`).run(now, now, A);
    const v = await call('POST', '/api/hrms/visits', { lead_id: 'ENQ-ISO-A', scheduled_date: new Date(now + 86400e3).toISOString().slice(0, 10), visit_type: 'sales_field', purpose: 'Machine demo' }, A);
    const visitId = v.body && v.body.visit && v.body.visit.id;
    const pi = await call('POST', '/api/proforma-invoices', { quotation_id: 'QT-ISO-A', consignee: 'Iso Foods\nPeenya, Bengaluru 560058', buyer: 'Iso Foods\nPeenya, Bengaluru 560058' }, A);
    const piId = pi.body && pi.body.proforma && pi.body.proforma.id;
    check('setup: engineer A has an enquiry, call, follow-up, quotation, order, payment report, expense, visit and proforma invoice (both engineers in the same state)', sameState && !!visitId && !!piId, `visit=${v.status} pi=${pi.status} ${pi.body && pi.body.error}`);

    // ---------------- B cannot read A's records
    const reads = {
      enquiry: await call('GET', '/api/leads/ENQ-ISO-A', null, B),
      history: await call('GET', '/api/leads/ENQ-ISO-A/customer-history', null, B),
      tasks_of_lead: await call('GET', '/api/tasks/lead/ENQ-ISO-A', null, B),
      quotation: await call('GET', '/api/quotations/QT-ISO-A', null, B),
      quotation_pdf: await call('GET', '/api/quotations/QT-ISO-A/pdf', null, B),
      order_payments: await call('GET', '/api/collections/orders/ORD-ISO-A', null, B),
      proforma: await call('GET', `/api/proforma-invoices/${piId}`, null, B),
      proforma_pdf: await call('GET', `/api/proforma-invoices/${piId}/pdf`, null, B),
    };
    const refused = Object.entries(reads).filter(([, r]) => ![403, 404].includes(r.status)).map(([k, r]) => `${k}:${r.status}`);
    check('reads: B is refused A\'s enquiry, customer history, follow-ups, quotation and its PDF, order payments, proforma invoice and its PDF', refused.length === 0, refused.join(', ') || 'all refused');
    const lists = {
      leads: await call('GET', '/api/leads', null, B), quotes: await call('GET', '/api/quotations', null, B), tasks: await call('GET', '/api/tasks', null, B),
      orders: await call('GET', '/api/orders', null, B), visits: await call('GET', '/api/hrms/visits', null, B), expenses: await call('GET', '/api/expenses', null, B),
      collections: await call('GET', '/api/collections/mine', null, B),
    };
    const flat = (b) => JSON.stringify(b || {});
    const leaks = Object.entries(lists).filter(([, r]) => /ENQ-ISO-A|QT-ISO-A|ORD-ISO-A|TSK-ISO-A|EXP-ISO-A/.test(flat(r.body)) || (visitId && flat(r.body).includes(`"${visitId}"`))).map(([k]) => k);
    check('lists: none of A\'s records appear in B\'s enquiries, quotations, follow-ups, orders, visits, expenses or collections', leaks.length === 0, leaks.join(', ') || 'no leaks');

    // ---------------- B cannot change A's records
    const writes = {
      log_call: await call('POST', '/api/leads/ENQ-ISO-A/call-log', { direction: 'Outgoing', disposition: 'interested', remarks: 'x' }, B),
      disposition: await call('PATCH', '/api/leads/ENQ-ISO-A/disposition', { disposition: 'interested', remarks: 'x' }, B),
      reschedule: await call('PATCH', '/api/tasks/TSK-ISO-A/reschedule', { due_date: new Date(now + 2 * 86400e3).toISOString().slice(0, 10), due_time: '10:00' }, B),
      complete: await call('PATCH', '/api/tasks/TSK-ISO-A/complete', { outcome: 'Customer Interested' }, B),
      quote_send: await call('POST', '/api/quotations/QT-ISO-A/send', { channel: 'Email', delivery: 'manual' }, B),
      quote_edit: await call('PATCH', '/api/quotations/QT-ISO-A', { expected_price: '300000', expected_price_reason: 'x' }, B),
      payment: await call('POST', '/api/collections/orders/ORD-ISO-A/payments', { amount: 1000, payment_date: new Date().toISOString().slice(0, 10), payment_method: 'Cash' }, B),
      verify: await call('POST', `/api/collections/reports/${rep}/review`, { decision: 'verify' }, B),
      expense_approve: await call('PATCH', '/api/expenses/EXP-ISO-A/status', { status: 'approved' }, B),
      proforma: await call('POST', '/api/proforma-invoices', { quotation_id: 'QT-ISO-A', consignee: 'Someone Else\nAddress line 1', buyer: 'Someone Else\nAddress line 1' }, B),
      reassign: await call('POST', '/api/leads/ENQ-ISO-A/assign', { owner_id: B }, B),
    };
    const allowed = Object.entries(writes).filter(([, r]) => ![400, 403, 404, 409].includes(r.status)).map(([k, r]) => `${k}:${r.status}`);
    const unchanged = db.prepare("SELECT owner_id FROM leads WHERE id = 'ENQ-ISO-A'").get().owner_id === A
      && db.prepare("SELECT status FROM payment_reports WHERE id = ?").get(rep).status === 'pending'
      && db.prepare("SELECT status FROM field_expenses WHERE id = 'EXP-ISO-A'").get().status === 'pending'
      && db.prepare("SELECT status FROM tasks WHERE id = 'TSK-ISO-A'").get().status === 'scheduled'
      && db.prepare("SELECT COUNT(*) n FROM lead_actions WHERE lead_id = 'ENQ-ISO-A' AND user_id = ?").get(B).n === 0;
    check('writes: B cannot log calls on, reschedule, complete, send, edit, report or verify payments, approve expenses, issue a proforma or reassign A\'s records; nothing changed',
      allowed.length === 0 && unchanged, `${allowed.join(', ') || 'all refused'} unchanged=${unchanged}`);

    // ---------------- A cannot reach Super Admin data or other people's money
    const adminReads = ['/api/admin/today', '/api/admin/customers', '/api/admin/analytics', '/api/admin/overview', '/api/admin/approvals', '/api/admin/audit-logs', '/api/accounts/overview', '/api/collections/verification-queue'];
    const adminRes = [];
    for (const r of adminReads) adminRes.push([r, (await call('GET', r, null, A)).status]);
    const open = adminRes.filter(([, s]) => s !== 403);
    check('A gets 403 on every Super Admin and Accounts screen (Control Tower figures, customers, analytics, approvals, audit trail, accounts, payment checks)', open.length === 0, JSON.stringify(open));
    const selfVerify = await call('POST', `/api/collections/reports/${rep}/review`, { decision: 'verify' }, A);
    const selfExp = await call('PATCH', '/api/expenses/EXP-ISO-A/status', { status: 'approved' }, A);
    check('maker-checker: A cannot verify their own payment report or approve their own expense', selfVerify.status === 403 && selfExp.status === 403, `${selfVerify.status} ${selfExp.status}`);
    const sa = await call('GET', '/api/leads/ENQ-ISO-A', null, SA);
    check('the Super Admin sees everything (A\'s enquiry 200)', sa.status === 200);
  } catch (e) {
    check('harness execution', false, e.stack || e.message);
  } finally {
    if (server) await server.stop();
    const passed = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
    await tb.runCleanups();
    process.exit(passed === results.length ? 0 : 1);
  }
})();
