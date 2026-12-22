'use strict';

/**
 * Dealer / Distributor panel completion (12 Dec 2026, brief "Complete Dealer / Distributor Panel"). Isolated DB / server,
 * two sample dealers and sample data only. Checks the new backend pieces: dashboard summary + status chart, enquiry
 * progress timeline, engineer name hidden by default (spec s16) and shown only when the Super Admin turns it on,
 * quotation and order summaries with customer-facing statuses, product catalogue (no prices, switchable, missing data
 * reported), 7 reports with dealer isolation + permissioned CSV export (audited, formula-safe), the customer-response
 * notification (once, never repeated), the reason rule on every dealer configuration change, and the Super Admin
 * Control Centre registry entry for panel 2.18.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'dealer-panel-completion', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function raw(method, route, uid, body) {
  return fetch(`${server.baseUrl}${route}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
}
async function call(method, route, uid, body) {
  const res = await raw(method, `/api${route}`, uid, body);
  let j = null; try { j = await res.json(); } catch (_) { /* not json */ }
  return { status: res.status, body: j || {} };
}
const notes = (uid, like) => db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND title LIKE ?').get(uid, like).n;

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now(); const SA = users.admin; const SE = users.rajesh;
  const D = db.prepare("INSERT INTO dealers (id, name, type, status, state, contact_person, email, phone, assigned_sales_rep_id, created_at) VALUES (?,?,'dealer','active',?,?,?,?,?,?)");
  D.run('DLR-CA', 'Sample Gamma Dealers', 'Karnataka', 'Gamma Contact', 'gamma.office@sample.test', '9800003001', SE, now);
  D.run('DLR-CB', 'Sample Delta Dealers', 'Kerala', 'Delta Contact', 'delta.office@sample.test', '9800003002', SE, now);
  const U = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, dealer_id, is_active, must_change_password, created_at) VALUES (?,?,'x','staff','dealer','self_leads_only',?,?,?,1,0,?)");
  const UA = U.run('Sample Gamma Login', 'gamma.login@sample.test', 'Karnataka', 'Karnataka', 'DLR-CA', now).lastInsertRowid;
  const UB = U.run('Sample Delta Login', 'delta.login@sample.test', 'Kerala', 'Kerala', 'DLR-CB', now).lastInsertRowid;
  const L = db.prepare("INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, owner_id, dealer_id, created_at, assigned_at) VALUES (?,?,?,?,?,?,?,'Dealer Referral','VFFS Machine',?,?,?,?,?)");
  L.run('ENQ-CA1', 'Ravi Sample', '=Gamma Customer Foods', '9811300001', 'Karnataka', 'Hubli', 'Karnataka', 'quoted', SE, 'DLR-CA', now - 9000, now - 8000);
  L.run('ENQ-CA2', 'Mala Sample', 'Gamma Second Customer', '9811300002', 'Karnataka', 'Mysuru', 'Karnataka', 'new', null, 'DLR-CA', now - 7000, null);
  L.run('ENQ-CB1', 'Suma Sample', 'Delta Customer Snacks', '9811300003', 'Kerala', 'Kochi', 'Kerala', 'contacted', SE, 'DLR-CB', now - 6000, now - 5500);
  const Q = db.prepare('INSERT INTO quotations (id, lead_id, item, amount, total_amount, status, approval_status, created_at) VALUES (?,?,?,?,?,?,?,?)');
  Q.run('QT-CA1', 'ENQ-CA1', 'VFFS 300', '500000', 590000, 'revised', 'approved', now - 5000);
  Q.run('QT-CA2', 'ENQ-CA1', 'VFFS 300 rev 2', '480000', 566400, 'sent', 'approved', now - 4000);
  Q.run('QT-CA3', 'ENQ-CA1', 'VFFS draft', '450000', 531000, 'draft', 'pending', now - 3500);
  Q.run('QT-CB1', 'ENQ-CB1', 'CSM 200', '300000', 354000, 'sent', 'approved', now - 3000);
  const O = db.prepare("INSERT INTO orders (id, lead_id, item, amount, total_amount, order_date, confirmation_status, dispatch_status, dispatch_carrier, dispatch_reference, dispatch_date) VALUES (?,?,?,?,?,?,'confirmed',?,?,?,?)");
  O.run('ORD-CA1', 'ENQ-CA1', 'VFFS 300', '480000', 566400, now - 2000, 'dispatched', 'Sample Transport', 'LR-2001', now - 1000);
  O.run('ORD-CB1', 'ENQ-CB1', 'CSM 200', '300000', 354000, now - 1500, 'pending', null, null, null);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  try {
    db.prepare("INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, description, is_active, created_at) VALUES ('SMP-VFFS-1','Sample VFFS 300','Form Fill Seal',555555,444444,'Sample vertical form fill seal machine',1,?)").run(now);
    db.prepare("INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, is_active, created_at) VALUES ('SMP-OFF-1','Sample Retired Machine','Form Fill Seal',1,1,0,?)").run(now);
  } catch (e) { console.log('price list sample insert failed:', e.message); }

  // ---------------- dashboard
  const dA = await call('GET', '/dealer-portal/dashboard?period=all', UA);
  const sum = Object.fromEntries((dA.body.summary || []).map((c) => [c.key, c.value]));
  check('Dashboard: 5 summary cards from dealer A\'s own records (2 enquiries, 1 quotation, 1 order)', dA.status === 200 && (dA.body.summary || []).length === 5 && sum.my_enquiries === 2 && sum.quotations === 1 && sum.orders === 1, JSON.stringify(sum));
  const chart = Object.fromEntries((dA.body.chart || []).map((c) => [c.key, c.value]));
  check('Dashboard: status chart has 5 parts adding up to the enquiries', (dA.body.chart || []).length === 5 && Object.values(chart).reduce((a, b) => a + b, 0) === 2, JSON.stringify(chart));
  const dB = await call('GET', '/dealer-portal/dashboard?period=all', UB);
  const sumB = Object.fromEntries((dB.body.summary || []).map((c) => [c.key, c.value]));
  check('Dashboard isolation: dealer B counts only its own enquiry', dB.status === 200 && sumB.my_enquiries === 1, JSON.stringify(sumB));

  // ---------------- enquiries: engineer + timeline
  const eA = await call('GET', '/dealer-portal/enquiries', UA);
  const row = (eA.body.rows || []).find((r) => r.id === 'ENQ-CA1') || {};
  const seName = db.prepare('SELECT name FROM users WHERE id = ?').get(SE).name;
  check('Enquiries: "Assigned To" shows the actual assigned Sales Engineer by default (owner decision 12 Dec), business number only', row.engineer && row.engineer.label === seName && !('email' in row.engineer), JSON.stringify(row.engineer));
  const det = await call('GET', '/dealer-portal/enquiries/ENQ-CA1', UA);
  const steps = (det.body.timeline || []).map((s) => s.key);
  check('Enquiry timeline: built from real records (registered, assigned, quotation sent, revised version, order confirmed)', det.status === 200 && ['registered', 'assigned', 'quotation', 'revised', 'order'].every((k) => steps.some((s) => s.startsWith(k))), steps.join());
  const det2 = await call('GET', '/dealer-portal/enquiries/ENQ-CA2', UA);
  const steps2 = (det2.body.timeline || []).filter((s) => s.done !== false).map((s) => s.key); const next2 = (det2.body.timeline || []).filter((s) => s.done === false).map((s) => s.key);
  check('Enquiry timeline: a fresh enquiry shows only "registered" plus the next step (nothing invented)', det2.status === 200 && steps2.join() === 'registered' && next2.length === 1, `${steps2.join()} | next ${next2.join()}`);
  const cross = await call('GET', '/dealer-portal/enquiries/ENQ-CB1', UA);
  check('Isolation: dealer A cannot open dealer B\'s enquiry (404)', cross.status === 404, String(cross.status));
  const noReason = await call('PUT', '/dealer-admin/settings', SA, { defaults: { show_engineer_name: false } });
  check('Reason rule: a portal permission change without a reason is refused (400 REASON_REQUIRED)', noReason.status === 400 && noReason.body.code === 'REASON_REQUIRED', `${noReason.status} ${noReason.body.code}`);
  const on = await call('PUT', '/dealer-admin/settings', SA, { defaults: { show_engineer_name: false }, reason: 'Hide engineer names for this test' });
  const eA2 = await call('GET', '/dealer-portal/enquiries', UA); const dA2 = await call('GET', '/dealer-portal/enquiries/ENQ-CA1', UA);
  const row2 = (eA2.body.rows || []).find((r) => r.id === 'ENQ-CA1') || {};
  check('Engineer name: switched off by the Super Admin (reason, audited) it disappears from the list and detail API responses', on.status === 200 && row2.engineer && row2.engineer.label === 'Technopac Sales Engineer' && !JSON.stringify(eA2.body).includes(seName) && !JSON.stringify(dA2.body.engineer || {}).includes(seName) && !!db.prepare("SELECT 1 FROM audit_logs WHERE action = 'dealer_portal_permissions_changed' AND details LIKE '%Hide engineer names for this test%'").get(), JSON.stringify(row2.engineer));
  await call('PUT', '/dealer-admin/settings', SA, { defaults: { show_engineer_name: true }, reason: 'Back to the approved default' });

  // ---------------- quotations + orders
  const qA = await call('GET', '/dealer-portal/quotations', UA);
  const qIds = (qA.body.rows || []).map((r) => r.id);
  const old = (qA.body.rows || []).find((r) => r.id === 'QT-CA1') || {};
  check('Quotations: only approved + sent versions (no draft), latest first, the older version marked', qIds[0] === 'QT-CA2' && qIds.includes('QT-CA1') && !qIds.includes('QT-CA3') && !qIds.includes('QT-CB1') && old.superseded === true, qIds.join());
  check('Quotations: summary counts (total, awaiting, revised)', qA.body.summary && qA.body.summary.total === 2 && qA.body.summary.revised === 1, JSON.stringify(qA.body.summary));
  const oA = await call('GET', '/dealer-portal/orders', UA);
  const o1 = (oA.body.rows || [])[0] || {};
  check('Orders: customer-facing status ("Dispatched") and summary; only dealer A\'s order', (oA.body.rows || []).length === 1 && o1.id === 'ORD-CA1' && [].concat(o1.customer_status).includes('Dispatched') && oA.body.summary && oA.body.summary.dispatched === 1, `${o1.customer_status} ${JSON.stringify(oA.body.summary)}`);

  // ---------------- catalogue
  const cat = await call('GET', '/dealer-portal/catalogue', UA);
  const cj = JSON.stringify(cat.body);
  check('Catalogue: active machines from the product master, no prices or costs, retired machines hidden', cat.status === 200 && (cat.body.rows || []).some((r) => r.code === 'SMP-VFFS-1') && !(cat.body.rows || []).some((r) => r.code === 'SMP-OFF-1') && !/555555|444444|base_selling_price|purchase_cost|margin/.test(cj), `${cat.status} ${(cat.body.rows || []).length}`);
  check('Catalogue: missing photos / specifications are reported, image is never invented', Array.isArray(cat.body.missing) && cat.body.missing.some((m) => /photograph/i.test(m)) && (cat.body.rows || []).every((r) => r.image === null));
  await call('PUT', '/dealer-admin/settings', SA, { dealer_id: 'DLR-CB', perms: { show_catalogue: false }, reason: 'Catalogue not agreed for Delta yet' });
  const catB = await call('GET', '/dealer-portal/catalogue', UB);
  check('Catalogue: switched off for one dealer -> 403 NO_CATALOGUE', catB.status === 403 && catB.body.code === 'NO_CATALOGUE', `${catB.status} ${catB.body.code}`);

  // ---------------- reports + export
  const rep = await call('GET', '/dealer-portal/reports?report=enquiries&period=all', UA);
  check('Reports: 7 reports offered; the enquiry report lists only dealer A\'s rows', rep.status === 200 && (rep.body.reports || []).length === 7 && (rep.body.rows || []).length === 2 && !JSON.stringify(rep.body.rows).includes('ENQ-CB1'), `${rep.status} ${(rep.body.rows || []).length}`);
  const conv = await call('GET', '/dealer-portal/reports?report=conversion&period=all', UA);
  check('Reports: conversion shown as counts (no percentage), no commission', conv.status === 200 && !/%|commission/i.test(JSON.stringify(conv.body.rows)) && JSON.stringify(conv.body.rows).includes('converted to a confirmed order') && conv.body.rows[0][1] === 2 && conv.body.rows[2][1] === 1, JSON.stringify(conv.body.rows));
  const csv = await raw('GET', '/api/dealer-portal/reports/export?report=enquiries&period=all', UA);
  const buf = Buffer.from(await csv.arrayBuffer()); const text = buf.toString('utf8');
  check('Export: CSV download with BOM, formula-safe cells, recorded in the audit log', csv.status === 200 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf && text.includes("\"'=Gamma Customer Foods\"") && !!db.prepare("SELECT 1 FROM audit_logs WHERE action = 'dealer_report_exported' AND entity_id = 'DLR-CA'").get(), `${csv.status}`);
  await call('PUT', '/dealer-admin/settings', SA, { dealer_id: 'DLR-CB', perms: { show_catalogue: false, allow_export: false }, reason: 'Exports not agreed for Delta yet' });
  const csvB = await raw('GET', '/api/dealer-portal/reports/export?report=enquiries&period=all', UB);
  const repB = await call('GET', '/dealer-portal/reports?report=enquiries&period=all', UB);
  check('Export: refused when the dealer\'s download permission is off (403); the screen is told can_export=false', csvB.status === 403 && repB.body.can_export === false, `${csvB.status} ${repB.body.can_export}`);

  // ---------------- customer response notification
  const before = notes(UA, 'Customer response updated%');
  db.prepare("UPDATE quotations SET status = 'accepted' WHERE id = 'QT-CA2'").run();
  await call('GET', '/dealer-portal/dashboard', UA); await call('GET', '/dealer-portal/dashboard', UA);
  const after = notes(UA, 'Customer response updated%');
  check('Notification: the customer accepting a quotation tells the dealer once (no repeat on the next refresh)', before === 0 && after === 1, `${before} -> ${after}`);
  check('Notification: dealer B is not told about dealer A\'s quotation', notes(UB, 'Customer response updated%') === 0);

  // ---------------- reason rule on admin actions
  const lg = await call('POST', '/dealer-admin/dealers/DLR-CA/logins', SA, { email: 'gamma.two@sample.test', name: 'Gamma Two' });
  const fld = await call('PATCH', '/dealer-admin/dealers/DLR-CA', SA, { territory: 'North Karnataka' });
  const dis = await call('POST', `/dealer-admin/dealers/DLR-CA/logins/${UA}/disable`, SA, {});
  check('Reason rule: create login, edit dealer details and disable login are refused without a reason', [lg, fld, dis].every((r) => r.status === 400 && r.body.code === 'REASON_REQUIRED'), [lg, fld, dis].map((r) => r.status).join());
  const fld2 = await call('PATCH', '/dealer-admin/dealers/DLR-CA', SA, { territory: 'North Karnataka', reason: 'Territory agreed in review' });
  check('Reason rule: with a reason the change saves and the reason is in the audit log', fld2.status === 200 && !!db.prepare("SELECT 1 FROM audit_logs WHERE action = 'dealer_details_updated' AND details LIKE '%Territory agreed in review%'").get(), String(fld2.status));
  const seTry = await call('PUT', '/dealer-admin/settings', SE, { defaults: { allow_export: false }, reason: 'Trying without the right' });
  check('Only the Super Admin changes portal permissions (Sales Engineer 403)', seTry.status === 403, String(seTry.status));

  // ---------------- dealer firewall on the new endpoints
  const intern = await call('GET', '/sa-console/registry', UA);
  check('Dealer firewall: a dealer cannot read the Control Centre registry', intern.status === 403 || intern.status === 401, String(intern.status));

  // ---------------- Control Centre registry
  const reg = await call('GET', '/sa-console/registry', SA);
  const p = (reg.body.panels || []).find((x) => x.id === '2-18') || {};
  check('Control Centre: panel 2.18 has its administration built (7 sections, opens the dealer admin screen)', reg.status === 200 && p.admin_status === 'implemented' && (p.sections || []).length === 7 && p.employee_view === 'dealeradmin', `${reg.status} ${p.admin_status} ${(p.sections || []).length}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { /* closed */ }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
