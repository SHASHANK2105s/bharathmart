'use strict';

/**
 * Enquiry import report (2 Nov 2026), on an isolated database: one Excel file with every kind of row. The response says,
 * per row, why a row was not imported (missing name / phone, phone without 10 digits, already an enquiry in the last
 * 30 days, repeated in the same file) and why an imported enquiry was not assigned; phones are stored in one format, so
 * "+91 98765 00001" and "9876500001" are the same customer.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'lead-import-report', isolate: true });
const jwt = require('jsonwebtoken');
const XLSX = require('xlsx');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };

(async () => {
  let server;
  try {
    await db.stageMigrationsPromise;
    const SA = users.admin;
    db.prepare(`INSERT INTO leads (id, name, phone, state, city, status, created_at) VALUES ('ENQ-IMP-OLD', 'Existing Buyer', '9876500009', 'Karnataka', 'Bengaluru', 'new', ?)`).run(Date.now() - 86400e3);
    const rows = [
      { 'Full Name': 'Good Buyer', 'Phone Number': '+91 98765 00001', State: 'Karnataka', City: 'Bengaluru', 'Product Interest': 'Filling Machine' }, // row 2: imported, stored as 9876500001
      { 'Full Name': '', 'Phone Number': '9876500002', State: 'Karnataka', City: 'Bengaluru', 'Product Interest': 'Filling Machine' },                 // row 3: name missing
      { 'Full Name': 'Short Phone', 'Phone Number': '12345', State: 'Karnataka', City: 'Bengaluru', 'Product Interest': 'Filling Machine' },          // row 4: phone invalid
      { 'Full Name': 'Already There', 'Phone Number': '098765 00009', State: 'Karnataka', City: 'Bengaluru', 'Product Interest': 'Filling Machine' }, // row 5: same customer as open ENQ-IMP-OLD -> imported and held for duplicate review (11 Dec 2026)
      { 'Full Name': 'Good Buyer Again', 'Phone Number': '9876500001', State: 'Karnataka', City: 'Bengaluru', 'Product Interest': 'Filling Machine' },// row 6: same as row 2
      { 'Full Name': 'Far Away', 'Phone Number': '9876500003', State: 'Nagaland', City: 'Kohima', 'Product Interest': 'Filling Machine' },           // row 7: imported, nobody covers it
      { 'Full Name': 'No Product', 'Phone Number': '9876500004', State: 'Karnataka', City: 'Bengaluru', 'Product Interest': '' },                     // row 8: imported, held for details
    ];
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Meta Ads Leads');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    server = await tb.startTestServer();
    const form = new FormData(); form.append('file', new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'leads.xlsx');
    const res = await fetch(`${server.baseUrl}/api/leads/import`, { method: 'POST', headers: { Cookie: `tp_token=${tokenFor(SA)}` }, body: form });
    const d = await res.json();
    const rej = Object.fromEntries((d.rejected_rows || []).map((r) => [r.row, r.reason]));
    const un = Object.fromEntries((d.unassigned_rows || []).map((r) => [r.row, r.reason]));
    check('1 the file is read: 7 rows, 4 imported, 3 not imported', res.status === 200 && d.total_rows === 7 && d.imported === 4 && (d.rejected_rows || []).length === 3, JSON.stringify({ status: res.status, imported: d.imported, total: d.total_rows, rej: d.rejected_rows && d.rejected_rows.length }));
    check('2 row 3: "Name is missing"', /Name is missing/.test(rej[3] || ''), rej[3]);
    check('3 row 4: phone without 10 digits', /10 digits/.test(rej[4] || ''), rej[4]);
    // 11 Dec 2026 (owner-approved duplicate review): an earlier open enquiry no longer rejects the row; it is imported,
    // held for Inside Sales review before assignment, and the report names the open enquiry it may duplicate.
    const held5 = db.prepare("SELECT * FROM leads WHERE name = 'Already There'").get();
    check('4 row 5: "098765 00009" matches the open enquiry ENQ-IMP-OLD (same number, other format): imported and held for duplicate review',
      !rej[5] && /duplicate review/.test(un[5] || '') && /ENQ-IMP-OLD/.test(un[5] || '') && held5 && Number(held5.duplicate_hold) === 1 && held5.owner_id == null, `${rej[5] || ''} | ${un[5] || ''}`);
    check('5 row 6: repeated in the same file (row 2)', /row 2/.test(rej[6] || ''), rej[6]);
    const good = db.prepare("SELECT phone FROM leads WHERE name = 'Good Buyer'").get();
    check('6 the imported phone is stored in one format (9876500001)', good && good.phone === '9876500001', JSON.stringify(good));
    // 13 Dec 2026: a row without a product is no longer held; it becomes "Not Sure / Need Guidance" and goes through
    // normal assignment (here nobody covers it, so the report gives the assignment reason instead of "product missing").
    const row8 = db.prepare("SELECT * FROM leads WHERE product = 'Not Sure / Need Guidance' ORDER BY created_at DESC").get();
    check('7 imported but not assigned: "Nagaland" is not a state set up in the CRM; the row without a product is "Not Sure" and reports why it is not assigned',
      /State "Nagaland" is not one of the states set up/.test(un[7] || '') && !!un[8] && !/product missing/.test(un[8]) && row8 && Number(row8.details_missing || 0) === 0, JSON.stringify(un));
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
