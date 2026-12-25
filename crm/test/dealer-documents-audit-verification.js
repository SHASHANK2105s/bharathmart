'use strict';

/**
 * Dealer > Documents end-to-end audit (23 Dec 2026, dealer brief H). Isolated database and server, fictional data.
 * For every document a dealer can see or send: is it created in its source panel, does the dealer see and open it (only
 * with the right switch), and which internal screen receives what the dealer uploads. The FINDINGS are printed as
 * "AUDIT:" lines (Working / Partial / Missing); PASS / FAIL lines check the behaviour that exists today.
 */
const fs = require('fs'); const path = require('path');
const tb = require('./_bootstrap');
tb.setup({ name: 'dealer-documents-audit', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = []; const audit = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); };
const finding = (doc, source, visibility, receiver, status, evidence) => { audit.push({ doc, source, visibility, receiver, status, evidence }); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function http(method, route, uid, body, form) {
  const headers = { Cookie: `tp_token=${tokenFor(uid)}`, 'X-Change-Reason': 'Dealer documents audit (test)' };
  if (body && !form) headers['content-type'] = 'application/json';
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers, body: form || (body ? JSON.stringify(body) : undefined) });
  const type = res.headers.get('content-type') || ''; let j = null; let size = 0;
  if (/json/.test(type)) { try { j = await res.json(); } catch (_) { j = null; } } else { size = (await res.arrayBuffer()).byteLength; }
  return { status: res.status, body: j || {}, type, size };
}
const pdfBytes = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const formWith = (name, extra = {}) => { const f = new FormData(); f.append('file', new Blob([pdfBytes], { type: 'application/pdf' }), name); Object.entries(extra).forEach(([k, v]) => f.append(k, v)); return f; };
// Inserts a sample row; any other required column gets a neutral value (JSON columns '{}').
const insFill = (table, row) => {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all(); const r = {};
  for (const c of cols) { if (c.name in row) r[c.name] = row[c.name]; else if (c.notnull && c.dflt_value == null && !c.pk) r[c.name] = /json/i.test(c.name) ? '{}' : /INT|REAL|NUM/i.test(c.type) ? 0 : 'sample'; }
  const k = Object.keys(r); db.prepare(`INSERT INTO ${table} (${k.join(',')}) VALUES (${k.map(() => '?').join(',')})`).run(...k.map((c) => r[c]));
};
const docs = async (uid) => ((await http('GET', '/dealer-portal/documents?page_size=200', uid)).body.rows || []);

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now(); const SA = users.admin; const SE = users.rajesh;
  tb.checkInToday(db, [SE]);
  db.prepare("INSERT INTO dealers (id, name, type, status, state, contact_person, email, phone, assigned_sales_rep_id, created_at) VALUES ('DLR-DOC','Sample Omega Dealers','dealer','active','Karnataka','Omega Contact','omega.office@sample.test','9800005100',?,?)").run(SE, now);
  const UD = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, dealer_id, is_active, must_change_password, created_at) VALUES ('Sample Omega Login','omega.login@sample.test','x','staff','dealer','self_leads_only','Karnataka','Karnataka','DLR-DOC',1,0,?)").run(now).lastInsertRowid;
  db.prepare("INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, owner_id, dealer_id, created_at, assigned_at) VALUES ('ENQ-DOC1','Deepa Sample','Omega Customer Foods','9811500001','Karnataka','Mysuru','Karnataka','Dealer / Distributor','VFFS Machine','won',?, 'DLR-DOC', ?, ?)").run(SE, now - 9000, now - 8000);
  db.prepare("INSERT INTO quotations (id, lead_id, item, amount, total_amount, status, approval_status, created_at) VALUES ('QT-DOC1','ENQ-DOC1','VFFS 300','480000',566400,'sent','approved',?)").run(now - 6000);
  db.prepare("INSERT INTO quotation_sends (quotation_id, channel, sent_by, created_at, delivery_status) VALUES ('QT-DOC1','email',?,?,'sent')").run(SE, now - 5000);
  db.prepare("INSERT INTO orders (id, lead_id, item, amount, total_amount, order_date, confirmation_status, dispatch_status, dispatch_carrier, dispatch_reference, dispatch_date) VALUES ('ORD-DOC1','ENQ-DOC1','VFFS 300','480000',566400,?,'confirmed','dispatched','Sample Transport','LR-9001',?)").run(now - 4000, now - 2000);
  let ticket = null;
  try { ticket = 'SC-DOC1'; const cols = new Set(db.prepare('PRAGMA table_info(service_complaints)').all().map((c) => c.name)); const row = { id: ticket, lead_id: 'ENQ-DOC1', name: 'Deepa Sample', customer_name: 'Deepa Sample', phone: '9811500001', state: 'Karnataka', city: 'Mysuru', status: 'open', description: 'Sample sealing issue', created_at: now - 1000, source: 'Dealer' };
    insFill('service_complaints', Object.fromEntries(Object.entries({ ...row, complaint: 'Sample sealing issue', logged_by: SE, owner_id: SE }).filter(([c]) => cols.has(c)))); } catch (e) { ticket = null; console.log('service ticket sample not created:', e.message); }
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // 1. A file Technopac shares with the dealer (Dealers screen > dealer > Files)
  const up1 = await http('POST', '/dealers/DLR-DOC/files', SA, null, formWith('omega-agreement.pdf', { file_type: 'agreement' }));
  const hidden = !(await docs(UD)).some((r) => /omega-agreement/.test(r.name));
  const fid = (db.prepare("SELECT id FROM dealer_files WHERE original_name = 'omega-agreement.pdf'").get() || {}).id;
  const sh = await http('POST', `/dealers/DLR-DOC/files/${fid}/share`, SA, { share: true });
  const row1 = (await docs(UD)).find((r) => /omega-agreement/.test(r.name));
  const dl1 = row1 ? await http('GET', row1.url.replace(/^\/api/, ''), UD) : { status: 0 };
  check('1. a Technopac file stays internal until shared, then the dealer sees and opens it', up1.status < 300 && hidden && sh.status < 300 && row1 && dl1.status === 200, `upload ${up1.status} hidden ${hidden} share ${sh.status} open ${dl1.status}`);
  finding('Agreement / shared file', 'Dealers screen (Super Admin, dealer management)', 'Only when "Share with dealer" is ticked', '-', up1.status < 300 && row1 && dl1.status === 200 ? 'Working' : 'Partial', `upload ${up1.status}, hidden before share ${hidden}, open ${dl1.status}`);

  // 2. Approved quotation PDF (Sales Engineer > Quotations, sent)
  const row2 = (await docs(UD)).find((r) => r.key === 'quote-QT-DOC1');
  const dl2 = row2 ? await http('GET', row2.url.replace(/^\/api/, ''), UD) : { status: 0 };
  check('2. a sent, approved quotation is listed and opens as a PDF', row2 && dl2.status === 200 && /pdf/.test(dl2.type), `listed ${!!row2} open ${dl2.status} ${dl2.type}`);
  await http('PUT', '/dealer-admin/settings', SA, { dealer_id: 'DLR-DOC', perms: { allow_quote_pdf: false }, reason: 'Audit: PDF switched off' });
  const off2 = await http('GET', '/dealer-portal/documents/quote-QT-DOC1', UD);
  await http('PUT', '/dealer-admin/settings', SA, { dealer_id: 'DLR-DOC', perms: null, reason: 'Audit: back to defaults' });
  check('2b. with the quotation PDF switched off the dealer cannot open it', off2.status === 403, `${off2.status}`);
  finding('Quotation PDF', 'Sales Engineer > Quotations (approved and sent)', 'Default on; Super Admin switch "Allow quotation PDF download"', '-', row2 && dl2.status === 200 && off2.status === 403 ? 'Working' : 'Partial', `open ${dl2.status}, switched off ${off2.status}`);

  // 3. Order confirmation PDF (sent after the advance is verified)
  let oc = null;
  try {
    require('../services/order-confirmation').ensureSchema();
    const dir = require('../config/uploads').uploadPath('order-confirmations'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'OC-DOC1.pdf'), pdfBytes);
    const cols = new Set(db.prepare('PRAGMA table_info(order_confirmations)').all().map((c) => c.name)); const row = { id: 'OC-DOC1', order_id: 'ORD-DOC1', token: 'tok-audit-oc-doc1', version: 1, pdf_file: 'OC-DOC1.pdf', created_at: now, sent_at: now, status: 'sent' };
    insFill('order_confirmations', Object.fromEntries(Object.entries(row).filter(([c]) => cols.has(c)))); oc = 'OC-DOC1';
  } catch (e) { console.log('order confirmation sample not created:', e.message); }
  const offOc = !(await docs(UD)).some((r) => r.key === `oc-${oc}`);
  await http('PUT', '/dealer-admin/settings', SA, { dealer_id: 'DLR-DOC', perms: { show_order_value: true, show_payment_amounts: true }, reason: 'Audit: order value shared' });
  const row3 = (await docs(UD)).find((r) => r.key === `oc-${oc}`);
  const dl3 = row3 ? await http('GET', row3.url.replace(/^\/api/, ''), UD) : { status: 0 };
  check('3. the order confirmation is hidden by default and shown when order value and amounts are shared', !!oc && offOc && row3 && dl3.status === 200, `default hidden ${offOc}, listed ${!!row3}, open ${dl3.status}`);
  finding('Order confirmation', 'Accounts / order confirmation (after the advance is verified)', 'Off by default; needs "order value" AND "payment amounts"', '-', oc && offOc && row3 && dl3.status === 200 ? 'Working' : 'Partial', `hidden by default ${offOc}, open when allowed ${dl3.status}`);

  // 4. Dealer uploads: which internal screen receives each
  const before = db.prepare("SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND title LIKE 'File from dealer%'").get(SE).n;
  const targets = [['enquiry', 'ENQ-DOC1'], ['order', 'ORD-DOC1'], ...(ticket ? [['service', ticket]] : []), ['customer', null], ['general', '-']];
  const sent = {};
  for (const [type, id] of targets) {
    let target = id;
    if (type === 'customer') { const c = await http('GET', '/dealer-portal/customers', UD); target = ((c.body.rows || [])[0] || {}).id || '-'; }
    const r = await http('POST', `/dealer-portal/uploads/${type}/${encodeURIComponent(target)}`, UD, null, formWith(`dealer-${type}.pdf`, { category: 'Audit' }));
    sent[type] = r.status;
  }
  const after = db.prepare("SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND title LIKE 'File from dealer%'").get(SE).n;
  const staff = await http('GET', '/leads/ENQ-DOC1/documents', SE);
  const groups = staff.body.groups || staff.body.categories || [];
  const fromDealer = JSON.stringify(groups).toString();
  const seen = (t) => fromDealer.includes(`dealer-${t}.pdf`);
  check('4. the dealer can upload on an enquiry, order, service request, customer and the general area', Object.values(sent).every((s) => s === 201), JSON.stringify(sent));
  check('4b. the engineer is notified of each upload', after - before === Object.keys(sent).length, `${after - before} notices for ${Object.keys(sent).length} uploads`);
  check('4c. uploads on the enquiry, order and service request are in the enquiry\'s Documents ("From the dealer")', staff.status === 200 && seen('enquiry') && seen('order') && (!ticket || seen('service')), `docs ${staff.status} enquiry ${seen('enquiry')} order ${seen('order')} service ${ticket ? seen('service') : 'n/a'}`);
  finding('Dealer upload on an enquiry / order / service request', 'Dealer portal', 'Dealer: Documents ("Uploaded by your dealership")', 'Sales Engineer: customer window > Documents > From the dealer (+ bell)', seen('enquiry') && seen('order') ? 'Working' : 'Partial', `enquiry ${seen('enquiry')}, order ${seen('order')}, service ${ticket ? seen('service') : 'n/a'}`);
  finding('Dealer upload on a customer or the general area', 'Dealer portal', 'Dealer: Documents', 'Customer: Sales Engineer customer window > Documents > From the dealer; general: representative / dealer managers (Dealer admin > dealer page); both + bell', seen('customer') || seen('general') ? 'Working' : 'Missing', `customer listed internally ${seen('customer')}, general listed internally ${seen('general')}`);

  // 5. Dispatch document attached when the order is dispatched (LR / e-way bill)
  db.prepare("UPDATE orders SET dispatch_file = 'lr-ORD-DOC1.pdf' WHERE id = 'ORD-DOC1'").run();
  const dispListed = (await docs(UD)).some((r) => /lr-ORD-DOC1|dispatch/i.test(`${r.name} ${r.kind}`));
  const dispDirect = await http('GET', '/orders/ORD-DOC1/dispatch-file', UD);
  check('5. the dealer cannot reach the internal dispatch document directly (dealer firewall)', dispDirect.status === 403, `${dispDirect.status}`);
  finding('Dispatch document (LR / e-way bill)', 'Production / dispatch (file attached at dispatch)', dispListed ? 'Documents (Super Admin switch "Share dispatch documents", on by default)' : 'Not shared with the dealer', '-', dispListed ? 'Working' : 'Missing', `listed ${dispListed}; direct link ${dispDirect.status}`);

  // 6. Invoice copy and service report
  const invOff = await http('GET', '/dealer-portal/invoices', UD);
  const invInDocs = (await docs(UD)).some((r) => /invoice/i.test(`${r.name} ${r.kind}`));
  finding('Tax invoice copy', 'Accounts (invoices)', 'Documents and Invoices & Payments when the Super Admin shares invoices (off by default)', '-', invInDocs ? 'Working' : 'Partial', `invoices endpoint while off ${invOff.status}; listed in Documents ${invInDocs}`);
  check('6. invoices stay hidden while the Super Admin has not shared them', invOff.status === 403, `${invOff.status}`);
  const svcDocs = (await docs(UD)).some((r) => /service report|job sheet/i.test(`${r.name} ${r.kind}`));
  finding('Service report / job sheet', 'Service Engineer job sheet (approved by the Service Manager)', svcDocs ? 'Documents after approval (Super Admin switch "Share service reports", on by default)' : 'Not shared with the dealer', '-', svcDocs ? 'Working' : 'Missing', `listed in Documents ${svcDocs}`);

  // 7. Isolation: another dealer sees none of this
  db.prepare("INSERT INTO dealers (id, name, type, status, state, created_at) VALUES ('DLR-DOC2','Sample Psi Dealers','dealer','active','Karnataka',?)").run(now);
  const UD2 = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, dealer_id, is_active, must_change_password, created_at) VALUES ('Sample Psi Login','psi.login@sample.test','x','staff','dealer','self_leads_only','Karnataka','Karnataka','DLR-DOC2',1,0,?)").run(now).lastInsertRowid;
  const other = await docs(UD2); const steal = await http('GET', `/dealer-portal/documents/file-${fid}`, UD2);
  check('7. another dealer sees none of these documents and cannot open them by address', other.length === 0 && steal.status === 404, `${other.length} rows, open ${steal.status}`);

  console.log('\nAUDIT TABLE (document | source panel | dealer visibility | upload receiving panel | status | evidence)');
  audit.forEach((a) => console.log(`AUDIT: ${a.doc} | ${a.source} | ${a.visibility} | ${a.receiver} | ${a.status} | ${a.evidence}`));
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
