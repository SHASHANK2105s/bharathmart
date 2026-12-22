/**
 * Role-based action segregation (17 Nov 2026, owner: "there is no role based action segregation").
 * The server must refuse an action when the permission matrix does not give the role that right, even when the role
 * is on the route's older tier list. Before this change:
 *   - a Sales Manager could add dealers (matrix: Dealers View + Edit only);
 *   - a State Head could add spare parts and change stock (matrix: Purchase & inventory View only);
 *   - a Sales Manager / AMC Coordinator could start an installation and record the customer's sign-off
 *     (matrix: Dispatch & installation View only).
 * Each check also confirms the right role is still let through (not refused by role), and the assigned installation
 * engineer can always run their own job.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'role-action-segregation', isolate: true });

const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

const results = [];
let server;
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); };
const row = (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(id);
const tokenFor = (u) => jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' });
async function call(method, route, body, user) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(user)}` }, body: body == null ? undefined : JSON.stringify(body) });
  let data = null; try { data = await res.json(); } catch (_) { /* no body */ }
  return { status: res.status, body: data };
}
const roleRefused = (r) => r.status === 403;
const msg = (r) => `HTTP ${r.status} ${r.body && (r.body.error || '')}`.slice(0, 120);

function addUser(key, tier, scope) {
  const id = Number(db.prepare(`INSERT INTO users (name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,created_at)
    VALUES (?,?,'x','staff',?,?,'Karnataka','Karnataka',1,0,?)`).run(`RS ${key}`, `rs-${key}@example.invalid`, tier, scope, Date.now()).lastInsertRowid);
  return row(id);
}

(async () => {
  try {
    const now = Date.now();
    const admin = row(users.admin); const sh = row(users.shKA); const eng = row(users.serviceKA); const prod = row(users.production); const se = row(users.rajesh);
    const sm = addUser('sm', 'sales_manager', 'branch_wise');
    const svcMgr = addUser('svcmgr', 'service_manager', 'state_wise');
    const amcc = addUser('amcc', 'amc_coordinator', 'all_india');
    const purchase = addUser('purchase', 'purchase_stores', 'all_india');

    db.prepare(`INSERT INTO leads (id,name,company,phone,state,branch,source,product,status,owner_id,created_at)
      VALUES ('ENQ-RS-1','RS Customer','RS Foods','9876502222','Karnataka','Karnataka','Website','Packing Machine','won',?,?)`).run(se.id, now);
    const addOrder = (id) => db.prepare(`INSERT INTO orders (id, lead_id, item, amount, order_date, confirmation_status, dispatch_status, installation_status, installation_engineer_id, installation_scheduled_date, stage)
      VALUES (?, 'ENQ-RS-1', 'Packing Machine', '500000', ?, 'confirmed', 'dispatched', 'scheduled', ?, ?, 'Installation')`).run(id, now, eng.id, now + 86400000);
    ['ORD-RS-1', 'ORD-RS-2', 'ORD-RS-3'].forEach(addOrder);
    db.prepare(`INSERT INTO spare_parts (id, name, sku, unit, stock_qty, reorder_level, created_at) VALUES ('SP-RS-1','RS Belt','RS-BELT','piece',10,2,?)`).run(now);

    server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

    // Dealers: Create needs Dealers "C" (State Head has it, Sales Manager does not).
    const dSm = await call('POST', '/api/dealers', { name: 'RS Dealer', state: 'Karnataka' }, sm);
    check('Sales Manager cannot add a dealer', roleRefused(dSm), msg(dSm));
    const dSh = await call('POST', '/api/dealers', { name: 'RS Dealer SH', state: 'Karnataka', phone: '9876503333' }, sh);
    check('State Head cannot add a dealer by default (3 Dec 2026, owner: dealer-onboarding workflow; the Super Admin may grant it)', roleRefused(dSh), msg(dSh));

    // Spare parts master and stock: Purchase & inventory "C" / "E".
    const pSh = await call('POST', '/api/spares/parts', { name: 'RS Part', sku: 'RS-P1', unit: 'piece', stock_qty: 1 }, sh);
    check('State Head cannot add a spare part (View only)', roleRefused(pSh), msg(pSh));
    const pProd = await call('POST', '/api/spares/parts', { name: 'RS Part P', sku: 'RS-P2', unit: 'piece', stock_qty: 1 }, prod);
    check('Production can still add a spare part', !roleRefused(pProd), msg(pProd));
    const sSvc = await call('PATCH', '/api/spares/parts/SP-RS-1/stock', { delta: 1 }, svcMgr);
    check('Service Manager cannot change stock (no Edit)', roleRefused(sSvc), msg(sSvc));
    const sPur = await call('PATCH', '/api/spares/parts/SP-RS-1/stock', { delta: 1 }, purchase);
    check('Purchase & Stores can still change stock', !roleRefused(sPur), msg(sPur));
    const rSh = await call('PATCH', '/api/spares/requests/SPR-NONE', { status: 'approved' }, sh);
    check('State Head cannot decide a spare-part request', roleRefused(rSh), msg(rSh));

    // Installation steps: Dispatch & installation "E"/"A", or the assigned engineer.
    const iSm = await call('POST', '/api/orders/ORD-RS-1/installation/start', {}, sm);
    check('Sales Manager cannot start an installation', roleRefused(iSm), msg(iSm));
    const iAmc = await call('POST', '/api/orders/ORD-RS-1/installation/sign-off', { customer_name: 'X' }, amcc);
    check('AMC Coordinator cannot record installation sign-off', roleRefused(iAmc), msg(iAmc));
    const iAcc = await call('POST', '/api/orders/ORD-RS-1/installation/start', {}, row(users.accounts));
    check('Accounts cannot start an installation', roleRefused(iAcc), msg(iAcc));
    const iEng = await call('POST', '/api/orders/ORD-RS-2/installation/start', { lat: 12.97, lng: 77.59 }, eng);
    check('The assigned engineer can start their own installation', !roleRefused(iEng), msg(iEng));
    const iSh = await call('POST', '/api/orders/ORD-RS-3/installation/start', { lat: 12.97, lng: 77.59 }, sh);
    check('State Head (Dispatch & installation Edit) can start an installation', !roleRefused(iSh), msg(iSh));
    const iAdm = await call('POST', '/api/orders/ORD-RS-3/installation/sign-off', { customer_name: 'RS Signer' }, admin);
    check('Super Admin is never refused by role', !roleRefused(iAdm), msg(iAdm));

    // Alerts (18 Nov 2026): each role is alerted only about its own work.
    db.prepare(`INSERT INTO leads (id,name,company,phone,state,branch,source,product,status,owner_id,created_at,assigned_at,sla_breached,sla_deadline)
      VALUES ('ENQ-RS-2','RS Late Call','RS Late Co','9876504444','Karnataka','Karnataka','Website','Packing Machine','assigned',?,?,?,1,?)`).run(se.id, now - 3 * 86400000, now - 3 * 86400000, now - 2 * 86400000);
    const acc = row(users.accounts);
    db.prepare(`INSERT INTO tasks (id, lead_id, type, due_date, status, owner_id, created_at) VALUES ('TSK-RS-1', 'ENQ-RS-2', 'Collect payment details', date('now','-2 day'), 'open', ?, ?)`).run(acc.id, now);
    const kinds = async (u) => { const r = await call('GET', '/api/reports/alerts', null, u); return Array.isArray(r.body) ? r.body : []; };
    const aSh = await kinds(sh);
    check('State Head is alerted that a first call is late', aSh.some((x) => x.kind === 'not_called' && x.lead_id === 'ENQ-RS-2'), `${aSh.length} alerts`);
    const aProd = await kinds(prod);
    check('Production gets no sales alerts', !aProd.some((x) => ['not_called', 'call_soon', 'callback_overdue', 'quotation_waiting'].includes(x.kind)), `${aProd.length} alerts`);
    const aAcc = await kinds(acc);
    check('Accounts gets no sales alerts, only its own overdue task', !aAcc.some((x) => x.kind === 'not_called') && aAcc.some((x) => x.kind === 'task_overdue'), aAcc.map((x) => x.kind).join(',') || 'none');
    const aPur = await kinds(purchase);
    check('Purchase gets no alerts about other teams', aPur.length === 0, `${aPur.length} alerts`);

    // Already enforced before: kept here so the role table is proved in one place.
    const aSe = await call('POST', '/api/amc', { order_id: 'ORD-RS-1', start_date: new Date().toISOString().slice(0, 10), duration_months: 12, visits_per_year: 2 }, eng);
    check('Service Engineer cannot create an AMC', roleRefused(aSe), msg(aSe));
    const asg = await call('POST', '/api/leads/ENQ-RS-1/assign', { owner_id: se.id }, se);
    check('Sales Engineer cannot assign enquiries', roleRefused(asg), msg(asg));
  } catch (e) {
    check('suite ran without crashing', false, e.stack);
  } finally {
    if (server) await server.stop();
    try { db.close(); } catch (_) { /* already closed */ }
    const passed = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
    process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
  }
})();
