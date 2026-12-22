'use strict';

const tb = require('./_bootstrap');
tb.setup({ name: 'codex-manager-scope-workbook-team-admin', isolate: true });
const jwt = require('jsonwebtoken');
const XLSX = require('xlsx');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let server;
const results = [];
const check = (name, ok, detail = '') => {
  results.push(Boolean(ok));
  console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`);
};
const tokenFor = (id) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return jwt.sign({
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    tier: u.tier,
    access_scope: u.access_scope,
    state: u.state,
    branch: u.branch,
    branch_id: u.branch_id,
    mfa_verified: true,
  }, SECRET, { expiresIn: '1h' });
};
async function call(method, route, uid, body) {
  const res = await fetch(`${server.baseUrl}/api${route}`, {
    method,
    headers: {
      Cookie: `tp_token=${tokenFor(uid)}`,
      'content-type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let response = {};
  try { response = await res.json(); } catch (_) {}
  return { status: res.status, body: response };
}
async function workbook(uid) {
  const res = await fetch(`${server.baseUrl}/api/state-head/lists/reports-all.xlsx`, {
    headers: { Cookie: `tp_token=${tokenFor(uid)}` },
  });
  const buffer = Buffer.from(await res.arrayBuffer());
  if (!res.ok) return { status: res.status, text: buffer.toString('utf8') };
  const book = XLSX.read(buffer, { type: 'buffer' });
  const text = book.SheetNames.map((name) => XLSX.utils.sheet_to_json(book.Sheets[name], { header: 1 })
    .flat().join(' ')).join(' ');
  return { status: res.status, names: book.SheetNames, text };
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now();
  const addBranch = (code, name, state, city) => Number(db.prepare(`INSERT INTO branches
    (code, branch_name, state, city, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)`)
    .run(code, name, state, city, now).lastInsertRowid);
  const blr = addBranch('CODEX-BLR', 'Bengaluru Branch', 'Karnataka', 'Bengaluru');
  const mys = addBranch('CODEX-MYS', 'Mysuru Branch', 'Karnataka', 'Mysuru');
  const tn = addBranch('CODEX-TN', 'Chennai Branch', 'Tamil Nadu', 'Chennai');
  db.prepare('UPDATE users SET branch = ?, branch_id = ?, access_scope = ? WHERE id = ?')
    .run('Mysuru Branch', mys, 'branch_wise', users.bhKA);
  db.prepare('UPDATE users SET branch = ?, branch_id = ?, state = ? WHERE id = ?')
    .run('Bengaluru Branch', blr, 'Karnataka', users.rajesh);
  db.prepare('UPDATE users SET branch = ?, branch_id = ?, state = ? WHERE id = ?')
    .run('Mysuru Branch', mys, 'Karnataka', users.seKA);
  db.prepare('UPDATE users SET branch = ?, branch_id = ?, state = ? WHERE id = ?')
    .run('Chennai Branch', tn, 'Tamil Nadu', users.seTN);

  const lead = db.prepare(`INSERT INTO leads
    (id, name, company, phone, state, city, branch, branch_id, source, product, status, owner_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Website', 'Pouch Packing Machine', 'contacted', ?, ?)`);
  lead.run('ENQ-CODEX-MYS', 'Mysuru Codex Buyer', 'CODEX_MYSURU_ONLY', '9811111001',
    'Karnataka', 'Mysuru', 'Mysuru Branch', mys, users.seKA, now);
  lead.run('ENQ-CODEX-BLR', 'Bengaluru Codex Buyer', 'CODEX_BENGALURU_ONLY', '9811111002',
    'Karnataka', 'Bengaluru', 'Bengaluru Branch', blr, users.rajesh, now);
  lead.run('ENQ-CODEX-TN', 'Chennai Codex Buyer', 'CODEX_TAMIL_NADU_ONLY', '9811111003',
    'Tamil Nadu', 'Chennai', 'Chennai Branch', tn, users.seTN, now);
  const order = db.prepare(`INSERT INTO orders (id, lead_id, item, amount, stage, order_date, total_amount)
    VALUES (?, ?, 'Pouch Packing Machine', 100000, 'Order Received', ?, 100000)`);
  order.run('ORD-CODEX-MYS', 'ENQ-CODEX-MYS', now);
  order.run('ORD-CODEX-BLR', 'ENQ-CODEX-BLR', now);
  order.run('ORD-CODEX-TN', 'ENQ-CODEX-TN', now);

  const complaint = db.prepare(`INSERT INTO service_complaints
    (id, name, phone, state, city, branch, complaint, priority, status, created_at, logged_by, source, product)
    VALUES (?, ?, ?, ?, ?, ?, 'Codex scope test complaint', 'normal', 'new', ?, ?, 'Phone', 'Pouch')`);
  complaint.run('SC-CODEX-MYS', 'Mysuru Codex Buyer', '9811111001', 'Karnataka', 'Mysuru', 'Mysuru Branch', now, users.shKA);
  complaint.run('SC-CODEX-BLR', 'Bengaluru Codex Buyer', '9811111002', 'Karnataka', 'Bengaluru', 'Bengaluru Branch', now, users.shKA);
  complaint.run('SC-CODEX-TN', 'Chennai Codex Buyer', '9811111003', 'Tamil Nadu', 'Chennai', 'Chennai Branch', now, users.shTN);

  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // 5 Dec 2026 (owner decision 1 + 4 Dec swap): the reports workbook needs Reports Export, off by default for the State Head
  // and Branch Head - refused first, then the Super Admin allows both to export (Users > Data export) and the scope is checked.
  const shNo = await workbook(users.shKA);
  check('State Head workbook refused without the Export right', shNo.status === 403, String(shNo.status));
  db.prepare('UPDATE users SET export_allowed = 1 WHERE id IN (?, ?)').run(users.shKA, users.bhKA);
  const shBook = await workbook(users.shKA);
  const bhBook = await workbook(users.bhKA);
  check('State Head workbook includes both Karnataka branches and excludes Tamil Nadu',
    shBook.status === 200 && shBook.names.length >= 2
      && shBook.text.includes('Mysuru Branch')
      && shBook.text.includes('Bengaluru Branch')
      && !shBook.text.includes('Chennai Branch'),
    `${shBook.status} sheets=${shBook.names && shBook.names.length} branches=${['Mysuru Branch', 'Bengaluru Branch', 'Chennai Branch'].map((x) => `${x}:${shBook.text.includes(x)}`).join(',')}`);
  check('Branch Head workbook includes only the own branch and excludes other branches and states',
    bhBook.status === 200 && bhBook.names.length >= 2
      && bhBook.text.includes('Mysuru Branch')
      && !bhBook.text.includes('Bengaluru Branch')
      && !bhBook.text.includes('Chennai Branch'),
    `${bhBook.status} sheets=${bhBook.names && bhBook.names.length} branches=${['Mysuru Branch', 'Bengaluru Branch', 'Chennai Branch'].map((x) => `${x}:${bhBook.text.includes(x)}`).join(',')}`);

  const shService = await call('GET', '/state-head/lists/service?tab=complaints', users.shKA);
  const bhService = await call('GET', '/state-head/lists/service?tab=complaints', users.bhKA);
  const shIds = (shService.body.items || []).map((x) => x.id);
  const bhIds = (bhService.body.items || []).map((x) => x.id);
  check('State Head service list is state-scoped; Branch Head service list is branch-scoped',
    shService.status === 200 && shIds.includes('SC-CODEX-MYS') && shIds.includes('SC-CODEX-BLR')
      && !shIds.includes('SC-CODEX-TN')
      && bhService.status === 200 && bhIds.includes('SC-CODEX-MYS')
      && !bhIds.includes('SC-CODEX-BLR') && !bhIds.includes('SC-CODEX-TN'),
    `SH=${shService.status}:${shIds.join(',')} BH=${bhService.status}:${bhIds.join(',')}`);

  const addShBh = await call('POST', '/team-admin/members', users.shKA, {
    tier: 'branch_head', name: 'Codex Karnataka Branch Head', email: 'codex.sh.branch@example.test',
    password: 'Temp12345', branch_id: mys,
  });
  const addedShBh = addShBh.body.id
    ? db.prepare('SELECT tier, state, branch_id, manager_id, must_change_password FROM users WHERE id = ?').get(addShBh.body.id)
    : {};
  const addShTn = await call('POST', '/team-admin/members', users.shKA, {
    tier: 'branch_head', name: 'Codex Out of State Head', email: 'codex.sh.tn@example.test',
    password: 'Temp12345', branch_id: tn,
  });
  check('State Head may add a Branch Head in-state but cannot select another state',
    addShBh.status === 201 && addedShBh.tier === 'branch_head' && addedShBh.state === 'Karnataka'
      && Number(addedShBh.branch_id) === mys && Number(addedShBh.manager_id) === Number(users.shKA)
      && Number(addedShBh.must_change_password) === 1 && addShTn.status === 400,
    `${addShBh.status}/${addShTn.status} ${JSON.stringify(addedShBh)}`);

  const addBhSe = await call('POST', '/team-admin/members', users.bhKA, {
    tier: 'sales_engineer', name: 'Codex Mysuru Engineer', email: 'codex.bh.se@example.test',
    password: 'Temp12345', branch_id: blr,
  });
  const addedBhSe = addBhSe.body.id
    ? db.prepare('SELECT tier, state, branch_id, manager_id, must_change_password FROM users WHERE id = ?').get(addBhSe.body.id)
    : {};
  const addBhHead = await call('POST', '/team-admin/members', users.bhKA, {
    tier: 'branch_head', name: 'Codex Extra Branch Head', email: 'codex.bh.head@example.test',
    password: 'Temp12345',
  });
  const ownIncentive = addBhSe.body.id
    ? await call('PUT', `/team-admin/members/${addBhSe.body.id}/incentive`, users.bhKA, { basis: 'per_order', amount: 1500 })
    : { status: 0, body: {} };
  const crossIncentive = await call('PUT', `/team-admin/members/${users.rajesh}/incentive`, users.bhKA, { basis: 'per_order', amount: 1500 });
  const overLimit = addBhSe.body.id
    ? await call('PUT', `/team-admin/members/${addBhSe.body.id}/incentive`, users.bhKA, { basis: 'percent_of_sales', amount: 21 })
    : { status: 0, body: {} };
  check('Branch Head can add and incentivise only own-branch Sales Engineers; role and incentive limits are enforced',
    addBhSe.status === 201 && addedBhSe.tier === 'sales_engineer' && addedBhSe.state === 'Karnataka'
      && Number(addedBhSe.branch_id) === mys && Number(addedBhSe.manager_id) === Number(users.bhKA)
      && Number(addedBhSe.must_change_password) === 1
      && addBhHead.status === 403 && ownIncentive.status === 200
      && crossIncentive.status === 403 && overLimit.status === 400,
    `${addBhSe.status}/${addBhHead.status}/${ownIncentive.status}/${crossIncentive.status}/${overLimit.status} ${JSON.stringify(addedBhSe)}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
