'use strict';
// 21 Dec 2026 (owner decision): an AMC renewal needs an authorised approval and the customer's acceptance, like a new
// contract. Isolated DB / server, fictional data. Also: coordinators never assign engineers (the Service Manager confirms).
const tb = require('./_bootstrap');
tb.setup({ name: 'amc-renewal-approval', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server; const results = []; const J = JSON.stringify; const DAY = 86400000;
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${!ok && detail ? ` - ${detail}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '2h' }); };
async function call(method, route, uid, body) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { ...(uid ? { Cookie: `tp_token=${tokenFor(uid)}` } : {}), 'content-type': 'application/json' }, body: body ? J(body) : undefined });
  let j = null; try { j = await res.json(); } catch (_) { /* no body */ } return { status: res.status, body: j || {} };
}
const n = (sql, ...a) => db.prepare(sql).get(...a).n;
const day = (ms) => new Date(Number(ms) + 5.5 * 3600000).toISOString().slice(0, 10);

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now(); const SA = users.admin; const SE = users.seKA; const OTHER = users.rajesh;
  const U = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at, availability_status, action_permissions) VALUES (?,?,'x','staff',?,?,?,?,1,0,?, 'Active', ?)");
  const add = (name, tier, state, perms = null) => U.run(name, `${name.replace(/\W/g, '').toLowerCase()}@renew.test`, tier, 'state_wise', state, state, now, perms).lastInsertRowid;
  const AC = add('KA AMC Coord', 'amc_coordinator', 'Karnataka'); const ACTN = add('TN AMC Coord', 'amc_coordinator', 'Tamil Nadu');
  const SM = add('KA Service Mgr', 'service_manager', 'Karnataka'); const SMTN = add('TN Service Mgr', 'service_manager', 'Tamil Nadu');
  const SUP = add('KA Support', 'support', 'Karnataka', J({ service_assignment: ['V', 'E', 'A'] })); const ENG = add('KA Eng', 'service_engineer', 'Karnataka');
  tb.checkInToday(db, [SE, OTHER]);
  require('../routes/amc').ensureAmcStages(); require('../services/amc-coordinator-panel').ensure(); require('../services/amc-payments').sync();
  const mk = (k, days, over = {}) => {
    db.prepare("INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, owner_id, created_at) VALUES (?,?,?,?,'Karnataka','Mysuru','Karnataka','Website','VFFS','won',?,?)").run(`ENQ-R${k}`, `Contact ${k}`, `Renewal Foods ${k} (test)`, `98110000${10 + k}`, SE, now - 500 * DAY);
    db.prepare("INSERT INTO orders (id, lead_id, item, amount, order_date, stage, installation_completed_at) VALUES (?,?,'VFFS 300','500000',?,'Installed',?)").run(`ORD-R${k}`, `ENQ-R${k}`, now - 450 * DAY, now - 400 * DAY);
    const end = new Date(`${day(now + days * DAY)}T00:00:00Z`); const start = new Date(end); start.setUTCFullYear(start.getUTCFullYear() - 1);
    db.prepare("INSERT INTO amc (id, order_id, lead_id, item, start_date, expiry_date, visits_per_year, status, amc_value, coverage, billing) VALUES (?,?,?,'VFFS 300',?,?,6,?,?,?,'half_yearly')")
      .run(`AMC-R${k}`, `ORD-R${k}`, `ENQ-R${k}`, start.getTime(), end.getTime(), over.status || 'active', over.value === undefined ? 48000 : over.value, 'comprehensive');
    return `AMC-R${k}`;
  };
  const A1 = mk(1, 20); const A2 = mk(2, 25); const A3 = mk(3, -15, { status: 'expired' }); const A4 = mk(4, 20, { value: null }); const A5 = mk(5, 200); const A6 = mk(6, 20); const A7 = mk(7, 22);
  const renewedOf = (id) => db.prepare('SELECT * FROM amc WHERE renewed_from_id = ?').all(id);
  const ren = (id) => db.prepare('SELECT * FROM amc_renewals WHERE amc_id = ? ORDER BY created_at DESC, id DESC LIMIT 1').get(id) || {};
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // 1. automatic drafts
  const sweep = require('../services/amc-coordinator-panel').runAmcCoordinatorSweep; sweep();
  const draft = JSON.parse(ren(A1).draft_json || '{}');
  check('R1 contracts near expiry get a renewal draft by themselves, with the customer, machine and present terms', ren(A1).status === 'following_up' && draft.value === 48000 && draft.coverage === 'comprehensive' && draft.visits_per_year === 6 && draft.duration_months === 12
    && draft.customer.company === 'Renewal Foods 1 (test)' && draft.machine.order_id === 'ORD-R1' && ren(A3).status === 'following_up', J(draft).slice(0, 300));
  const before = n('SELECT COUNT(*) n FROM amc_renewals'); sweep();
  check('R2 a second run makes no second draft; a contract far from expiry gets none; no contract is renewed', n('SELECT COUNT(*) n FROM amc_renewals') === before && !ren(A5).id && n('SELECT COUNT(*) n FROM amc WHERE renewed_from_id IS NOT NULL') === 0);

  // 2. the Sales Engineer asks; nothing is renewed
  const s0 = await call('POST', `/amc/${A1}/renew`, OTHER, {}); const s1 = await call('POST', `/amc/${A1}/renew`, SE, { accepted_how: 'signed_copy', accepted_ref: 'FORGED-1', approved_by: SE });
  const s2 = await call('POST', `/amc/${A1}/renew`, SE, {});
  check('R3 the Sales Engineer asks for the renewal of his own customer only; a claimed approval or acceptance in the request does nothing', s0.status === 403 && s1.status === 202 && s1.body.stage === 'requested' && renewedOf(A1).length === 0 && ren(A1).status === 'proposal_requested' && !ren(A1).accepted_ref, `${s0.status}/${s1.status} ${J(s1.body)}`);
  check('R4 a second request for the same contract is refused; the AMC Coordinator of the state was told', s2.status === 409 && s2.body.code === 'AMC_RENEWAL_OPEN' && n("SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND title LIKE 'AMC renewal requested%'", AC) === 1 && n("SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND title LIKE 'AMC renewal requested%'", ACTN) === 0, `${s2.status}`);

  // 3. bypass attempts
  const rid = ren(A1).id; const acc = { decision: 'accepted', accepted_how: 'purchase_order', accepted_ref: 'PO-R1' };
  const b = [await call('POST', `/amc-coordinator/proposals/${rid}/customer`, AC, acc), await call('POST', `/amc-coordinator/proposals/${rid}/finalise`, SM, {}), await call('POST', `/amc-coordinator/proposals/${rid}/finalise`, SA, {}),
    await call('POST', `/amc-coordinator/proposals/${rid}/prepare`, SE, {}), await call('POST', `/amc-coordinator/proposals/${rid}/decision`, SE, { decision: 'approve' }), await call('POST', `/amc/${A1}/renew`, null, {})];
  check('R5 no shortcut: acceptance, contract creation, preparation and approval are refused out of order or without the right', b.map((x) => x.status).join('/') === '409/409/409/403/403/401' && renewedOf(A1).length === 0, b.map((x) => x.status).join('/'));
  const ex1 = await call('PATCH', `/amc/${A3}/status`, SA, { status: 'active' }); const tn1 = await call('POST', `/amc/${A1}/renew`, ACTN, {});
  const sn = await call('POST', '/amc', SA, { order_id: 'ORD-R3', start_date: day(now), duration_months: 12, accepted_how: 'email', accepted_ref: 'Mail 1' });
  check('R6 an expired contract cannot be set to active or replaced by a "new" contract; another state\'s coordinator is refused', ex1.status === 409 && ex1.body.code === 'AMC_RENEWAL_REQUIRED' && sn.status === 409 && tn1.status === 403, `${ex1.status}/${sn.status}/${tn1.status}`);

  // 4. preparation: present terms by the coordinator, changes only by a manager with a reason
  const c1 = await call('POST', `/amc/${A1}/renew`, AC, { amc_value: 30000 }); const c2 = await call('POST', `/amc/${A1}/renew`, AC, { coverage: 'labour_only' });
  const c3 = await call('POST', `/amc/${A1}/renew`, AC, { start_date: day(now) }); const c4 = await call('POST', `/amc/${A4}/renew`, AC, {});
  check('R7 the coordinator cannot change price or coverage, cannot overlap the present contract, and needs the manager when no value is recorded', c1.status === 403 && c2.status === 403 && c1.body.code === 'AMC_TERMS_CHANGE_NEEDS_MANAGER' && c3.status === 400 && c3.body.code === 'AMC_RENEWAL_OVERLAP' && c4.status === 409, `${c1.status}/${c2.status}/${c3.status}/${c4.status}`);
  const p1 = await call('POST', `/amc/${A1}/renew`, AC, {}); const r1 = ren(A1);
  check('R8 the coordinator prepares it on the present terms and it goes to the Service Manager of the state and the Super Admin', p1.status === 202 && p1.body.stage === 'prepared' && r1.proposed_value === 48000 && r1.proposed_coverage === 'comprehensive' && r1.proposed_visits_per_year === 6 && r1.changes_json === '[]'
    && n("SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND title LIKE ?", SM, `Renewal proposal to approve: ${A1}%`) === 1 && n("SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND title LIKE ?", SMTN, `Renewal proposal to approve: ${A1}%`) === 0, `${p1.status} ${J(p1.body)}`);
  const m0 = await call('POST', `/amc/${A2}/renew`, SM, { amc_value: 52000 }); const m1 = await call('POST', `/amc/${A2}/renew`, SM, { amc_value: 52000, note: 'Price list 2027' });
  check('R9 a new price needs a manager and a written reason; old and new are kept for the approver', m0.status === 400 && m0.body.code === 'AMC_TERMS_CHANGE_REASON' && m1.status === 202 && m1.body.changes.length === 1 && m1.body.changes[0].from === 48000 && m1.body.changes[0].to === 52000, `${m0.status}/${m1.status} ${J(m1.body.changes)}`);

  // 5. approval
  const d = [await call('POST', `/amc-coordinator/proposals/${rid}/decision`, AC, { decision: 'approve' }), await call('POST', `/amc-coordinator/proposals/${ren(A2).id}/decision`, SM, { decision: 'approve' }), await call('POST', `/amc-coordinator/proposals/${rid}/decision`, SMTN, { decision: 'approve' })];
  const ok1 = await call('POST', `/amc-coordinator/proposals/${rid}/decision`, SM, { decision: 'approve' });
  check('R10 not approved by a coordinator, by the person who prepared it or from another state; approved by the Service Manager; still not active', [403, 403, 404].join() === d.map((x) => x.status).join() && ok1.status === 200 && renewedOf(A1).length === 0, `${d.map((x) => x.status).join('/')} ${ok1.status}`);

  // 6. acceptance -> automatic activation, once
  const a0 = await call('POST', `/amc-coordinator/proposals/${rid}/customer`, AC, { decision: 'accepted' });
  const both = await Promise.all([1, 2, 3, 4].map(() => call('POST', `/amc-coordinator/proposals/${rid}/customer`, AC, acc)));
  const old1 = db.prepare('SELECT * FROM amc WHERE id = ?').get(A1); const new1 = renewedOf(A1)[0] || {};
  check('R11 acceptance needs how and a reference; four clicks at the same moment make one contract', a0.status === 400 && a0.body.code === 'AMC_ACCEPTANCE_REQUIRED' && both.filter((x) => x.status === 200).length === 1 && both.filter((x) => x.status === 409).length === 3 && renewedOf(A1).length === 1, both.map((x) => x.status).join('/'));
  check('R12 the renewed contract starts by itself where the old one ends, on exactly the approved terms, with approval and acceptance kept', new1.status === 'active' && day(new1.start_date) === day(old1.expiry_date) && new1.amc_value === 48000 && new1.coverage === 'comprehensive' && new1.billing === 'half_yearly' && Number(new1.approved_by) === Number(SM) && new1.accepted_ref === 'PO-R1' && new1.request_id === rid, J(new1));
  const bills = db.prepare('SELECT * FROM amc_payments WHERE amc_id = ? ORDER BY period_no').all(new1.id);
  check('R13 the billing schedule (two half-yearly bills) and the six maintenance visits are made, without an engineer until the Service Manager confirms', bills.length === 2 && bills[0].amount === 24000 && n('SELECT COUNT(*) n FROM service_visits WHERE amc_id = ?', new1.id) === 6 && n('SELECT COUNT(*) n FROM service_visits WHERE amc_id = ? AND owner_id IS NOT NULL', new1.id) === 0, `${bills.length} bills ${n('SELECT COUNT(*) n FROM service_visits WHERE amc_id = ?', new1.id)} visits`);
  check('R14 the previous contract is kept unchanged (terms, dates) and marked renewed', old1.status === 'renewed' && old1.amc_value === 48000 && old1.visits_per_year === 6 && n("SELECT COUNT(*) n FROM audit_logs WHERE action = 'amc_renewed' AND entity_id = ?", new1.id) === 1);
  const again = [await call('POST', `/amc/${A1}/renew`, SM, {}), await call('POST', `/amc/${A1}/renew`, SE, {}), await call('PATCH', `/amc/${A1}/status`, SA, { status: 'active' })];
  let dbl = ''; try { db.prepare("INSERT INTO amc (id, order_id, lead_id, item, start_date, expiry_date, visits_per_year, renewed_from_id) VALUES ('AMC-DBL','ORD-R1','ENQ-R1','x',1,2,4,?)").run(A1); } catch (e) { dbl = e.message; }
  check('R15 a renewed contract cannot be renewed or reactivated again; the database refuses a second renewal too', again.every((x) => x.status === 409) && /UNIQUE/i.test(dbl), `${again.map((x) => x.status).join('/')} ${dbl}`);

  // 7. expired contract restarts today; nothing is billed for the gap
  await call('POST', `/amc/${A3}/renew`, AC, {}); await call('POST', `/amc-coordinator/proposals/${ren(A3).id}/decision`, SM, { decision: 'approve' });
  const a3 = await call('POST', `/amc-coordinator/proposals/${ren(A3).id}/customer`, AC, acc); const new3 = renewedOf(A3)[0] || {};
  check('R16 a contract that ended 15 days ago restarts today, not in the past', a3.body.status === 'renewed' && day(new3.start_date) === day(Date.now()), `${J(a3.body)} ${day(new3.start_date || 0)}`);

  // 8. overlap with another contract on the same machine, then recovery by the hourly job
  await call('POST', `/amc/${A6}/renew`, AC, {}); await call('POST', `/amc-coordinator/proposals/${ren(A6).id}/decision`, SM, { decision: 'approve' });
  db.prepare("INSERT INTO amc (id, order_id, lead_id, item, start_date, expiry_date, visits_per_year, status, renewed_from_id) SELECT 'AMC-OTHER', order_id, lead_id, item, start_date, ?, 4, 'active', 'AMC-R0' FROM amc WHERE id = ?").run(now + 300 * DAY, A6);
  const a6 = await call('POST', `/amc-coordinator/proposals/${ren(A6).id}/customer`, AC, acc);
  const held = ren(A6).status === 'customer_accepted' && renewedOf(A6).length === 0;
  db.prepare("UPDATE amc SET status = 'cancelled' WHERE id = 'AMC-OTHER'").run(); const sw = sweep(); sweep();
  check('R17 no overlapping coverage: the accepted renewal waits (manager told), then the hourly job starts it exactly once', a6.status === 200 && /covered/.test(a6.body.not_started || '') && held && sw.renewals_activated === 1 && renewedOf(A6).length === 1, `${J(a6.body)} held=${held} ${J(sw)}`);

  // 9. rejection keeps everything as it was
  await call('POST', `/amc/${A7}/renew`, AC, {}); await call('POST', `/amc-coordinator/proposals/${ren(A7).id}/decision`, SA, { decision: 'approve' });
  const rj = await call('POST', `/amc-coordinator/proposals/${ren(A7).id}/customer`, AC, { decision: 'rejected', note: 'Own maintenance team' }); sweep();
  check('R18 a refused renewal changes nothing and starts nothing', rj.status === 200 && renewedOf(A7).length === 0 && db.prepare('SELECT status FROM amc WHERE id = ?').get(A7).status === 'active');

  // 10. coordinators never assign engineers
  db.prepare("INSERT INTO app_settings (key, value, updated_at) VALUES ('service_ops_rules', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(J({ coordinator_auto_assign: true }), now);
  const tk = await call('POST', '/service-coordinator/tickets', SUP, { name: 'Contact 1', phone: '9811000011', state: 'Karnataka', city: 'Mysuru', product: 'VFFS 300', complaint: 'Sealing jaw is not heating', complaint_category: require('../services/service-coordinator-panel').dashboard(db.prepare('SELECT * FROM users WHERE id = ?').get(SUP)).options.categories[0], source: 'phone', priority: 'normal', assign_to: ENG, owner_id: ENG });
  const t = db.prepare('SELECT * FROM service_complaints ORDER BY created_at DESC LIMIT 1').get() || {};
  const visit = db.prepare('SELECT id FROM service_visits WHERE amc_id = ? LIMIT 1').get(new1.id).id;
  const g = [await call('PATCH', `/service-complaints/${t.id}/reassign`, SUP, { owner_id: ENG, reason: 'I choose' }), await call('PATCH', `/amc/visits/${visit}/reassign`, SUP, { owner_id: ENG, reason: 'I choose' }), await call('POST', '/service-manager/assign', SUP, { ticket_id: t.id, engineer_id: ENG, reason: 'I choose' })];
  check('S1 a Support Coordinator never assigns an engineer, also with the assign right and the old auto-assign switch on', tk.status < 300 && !t.owner_id && g.every((x) => x.status === 403) && !db.prepare('SELECT owner_id FROM service_visits WHERE id = ?').get(visit).owner_id, `${tk.status} ${J(tk.body).slice(0, 160)} owner=${t.owner_id} ${g.map((x) => x.status).join('/')}`);
  const smA = await call('PATCH', `/service-complaints/${t.id}/reassign`, SM, { owner_id: ENG, reason: 'Nearest free engineer' });
  check('S2 the Service Manager confirms the engineer', smA.status === 200 && Number(db.prepare('SELECT owner_id FROM service_complaints WHERE id = ?').get(t.id).owner_id) === Number(ENG), `${smA.status} ${J(smA.body).slice(0, 160)}`);
}

run().catch((e) => check('suite completed', false, e.stack || e.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { /* closed */ }
  const ok = results.filter(Boolean).length; console.log(`TOTAL: ${results.length} | PASSED: ${ok} | FAILED: ${results.length - ok}`);
  process.exitCode = results.length && ok === results.length ? 0 : 1;
});
