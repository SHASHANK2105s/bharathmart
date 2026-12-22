'use strict';

/**
 * Sales Manager panel (spec 2.5, 3 Dec 2026). Isolated DB / server.
 * Covers: who may open the panel, team / territory scope (another manager's data never shows), 14 dashboard cards with
 * their lists and date filters, enquiry flags (duplicate, incomplete), the four assignment methods + manual, availability
 * (leave / inactive), workload (no overload limit since 11 Dec 2026), duplicate prevention, reassignment reason + history + previous owner
 * told, assignment failure notice, the lead assignment right, pipeline (configurable stage names, stalled), the stage
 * right (Sales Manager cannot move stages by default), escalation with audit, performance + targets, read-only activity,
 * quotations (no cost / margin, can_decide within authority, decision through the existing endpoint, self-approval
 * refused, escalate above authority), revision / approval history, high value (threshold, risks, values need quotations V),
 * 13 reports, export right + CSV-safe + audited, Super Admin rules, hourly notifications without duplicates, audit.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'sales-manager', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function call(method, route, uid, body) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const ct = res.headers.get('content-type') || '';
  if (/csv/.test(ct)) return { status: res.status, text: await res.text(), headers: res.headers };
  let j = null; try { j = await res.json(); } catch (_) { }
  return { status: res.status, body: j || {} };
}
const notes = (uid, like) => db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND title LIKE ?').get(uid, like).n;
const owner = (id) => db.prepare('SELECT owner_id FROM leads WHERE id = ?').get(id).owner_id;
const istToday = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
const dayShift = (n) => new Date(Date.now() + 5.5 * 3600000 + n * 86400000).toISOString().slice(0, 10);

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now(); const DAY = 86400000;
  const U = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at, manager_id, assigned_cities, assigned_products, availability_status) VALUES (?,?,'x','staff',?,?,?,?,1,0,?,?,?,?,?)");
  const SM = U.run('KA Sales Manager', 'sm@sm.test', 'sales_manager', 'team_wise', 'Karnataka', 'Karnataka', now, null, null, null, 'Active').lastInsertRowid;
  const SM2 = U.run('TN Sales Manager', 'sm2@sm.test', 'sales_manager', 'team_wise', 'Tamil Nadu', 'Tamil Nadu', now, null, null, null, 'Active').lastInsertRowid;
  const SE1 = U.run('Mysuru Engineer', 'se1@sm.test', 'sales_engineer', 'self_leads_only', 'Karnataka', 'Karnataka', now, SM, 'Mysuru', 'Pouch Packing Machine', 'Active').lastInsertRowid;
  const SE2 = U.run('Hubli Engineer', 'se2@sm.test', 'sales_engineer', 'self_leads_only', 'Karnataka', 'Karnataka', now, SM, 'Hubli', 'Capping Machine', 'Active').lastInsertRowid;
  const SE3 = U.run('Leave Engineer', 'se3@sm.test', 'sales_engineer', 'self_leads_only', 'Karnataka', 'Karnataka', now, SM, 'Mysuru', 'Pouch Packing Machine', 'Active').lastInsertRowid;
  const SE4 = U.run('Inactive Engineer', 'se4@sm.test', 'sales_engineer', 'self_leads_only', 'Karnataka', 'Karnataka', now, SM, 'Mysuru', 'Pouch Packing Machine', 'Inactive').lastInsertRowid;
  const SET = U.run('Chennai Engineer', 'set@sm.test', 'sales_engineer', 'self_leads_only', 'Tamil Nadu', 'Tamil Nadu', now, SM2, 'Chennai', 'Pouch Packing Machine', 'Active').lastInsertRowid;
  const SH = U.run('KA State Head', 'sh@sm.test', 'state_head', 'state_wise', 'Karnataka', 'Karnataka', now, null, null, null, 'Active').lastInsertRowid;
  db.prepare("INSERT INTO employee_leaves (user_id, leave_type, start_date, end_date, status, applied_at) VALUES (?, 'casual', ?, ?, 'approved', ?)").run(SE3, dayShift(-1), dayShift(2), now);
  const SA = users.admin;
  require('../services/machine-type').ensureColumn();
  if (!db.prepare('PRAGMA table_info(leads)').all().some((c) => c.name === 'expected_close_date')) db.exec('ALTER TABLE leads ADD COLUMN expected_close_date TEXT');
  const L = db.prepare("INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at,disposition,expected_close_date) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
  L.run('ENQ-SM1', 'Ravi', 'Mysuru Foods', '9811100001', 'Karnataka', 'Mysuru', 'Karnataka', 'Inside Sales', 'Pouch Packing Machine', 'new', null, now - 2 * 3600000, null, null);
  L.run('ENQ-SM2', 'Asha', 'Hubli Oils', '9811100002', 'Karnataka', 'Hubli', 'Karnataka', 'Inside Sales', 'Capping Machine', 'new', null, now - 3600000, null, null);
  L.run('ENQ-SM3', 'Kiran', 'Unknown Widgets', '9811100003', 'Karnataka', 'Belagavi', 'Karnataka', 'Website', 'Widget Maker', 'new', null, now - 3600000, null, null);
  L.run('ENQ-SM4', 'Mani', 'Owned Snacks', '9811100004', 'Karnataka', 'Mysuru', 'Karnataka', 'Website', 'Pouch Packing Machine', 'contacted', SE1, now - 20 * DAY, 'interested', null);
  L.run('ENQ-SM5', 'Tamil', 'Chennai Spices', '9811100005', 'Tamil Nadu', 'Chennai', 'Tamil Nadu', 'Website', 'Pouch Packing Machine', 'new', null, now - 3600000, null, null);
  L.run('ENQ-SM6', 'Selvi', 'TN Owned', '9811100006', 'Tamil Nadu', 'Chennai', 'Tamil Nadu', 'Website', 'Pouch Packing Machine', 'contacted', SET, now - 5 * DAY, null, null);
  L.run('ENQ-SM7', 'Big', 'Big Dairy', '9811100007', 'Karnataka', 'Hubli', 'Karnataka', 'Expo', 'Capping Machine', 'quoted', SE2, now - 30 * DAY, null, dayShift(-3));
  L.run('ENQ-SM8', 'Dup', '=HYPERLINK("http://x")', '9811100001', 'Karnataka', '', 'Karnataka', 'Inside Sales', '', 'new', null, now - 1800000, null, null);
  L.run('ENQ-SM9', 'Won', 'Won Pickles', '9811100009', 'Karnataka', 'Mysuru', 'Karnataka', 'Website', 'Pouch Packing Machine', 'won', SE1, now - 40 * DAY, null, null);
  L.run('ENQ-SM10', 'Lost', 'Lost Chips', '9811100010', 'Karnataka', 'Mysuru', 'Karnataka', 'Website', 'Pouch Packing Machine', 'lost', SE1, now - 10 * DAY, 'went_with_competitor', null);
  db.prepare('UPDATE leads SET disposition_updated_at = ? WHERE id = ?').run(now - DAY, 'ENQ-SM10');
  db.prepare("INSERT INTO tasks (id, lead_id, type, owner_id, due_date, status, created_at) VALUES ('TSK-SM1','ENQ-SM4','Follow-up Call',?,?, 'open', ?)").run(SE1, dayShift(-2), now - 5 * DAY);
  db.prepare("INSERT INTO tasks (id, lead_id, type, owner_id, due_date, status, created_at) VALUES ('TSK-SM2','ENQ-SM7','Quotation Follow-up',?,?, 'open', ?)").run(SE2, istToday(), now - DAY);
  db.prepare("INSERT INTO lead_actions (lead_id, user_id, type, notes, created_at) VALUES ('ENQ-SM4', ?, 'call', 'Discussed pouch sizes', ?)").run(SE1, now - 15 * DAY);
  db.prepare("INSERT INTO lead_actions (lead_id, user_id, type, notes, created_at) VALUES ('ENQ-SM7', ?, 'meeting', 'Plant meeting', ?)").run(SE2, now - 2 * DAY);
  db.prepare("INSERT INTO orders (id, lead_id, item, amount, net_amount, order_date, stage) VALUES ('ORD-SM9','ENQ-SM9','VFFS','1200000',1200000,?, 'Order Received')").run(now - DAY);
  const Q = db.prepare(`INSERT INTO quotations (id, lead_id, item, amount, status, approval_status, discount_pct, discount_reason, created_by, created_at, updated_at, net_amount, total_amount, version_number, product_category, transaction_type, required_approver_tier, current_approver_tier, unit_cost, margin_pct)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,1,'Packaging Machinery','machine_quotation',?,?,?,?)`);
  Q.run('QT-SM1', 'ENQ-SM4', 'VFFS', '800000', 'draft', 'pending', 4, 'Repeat customer', SE1, now - 5 * DAY, now - 5 * DAY, 800000, 944000, 'sales_manager', 'sales_manager', 500000, 30);
  Q.run('QT-SM2', 'ENQ-SM7', 'Capper', '3000000', 'sent', 'pending', 6, 'Competition', SE2, now - 4 * DAY, now - 4 * DAY, 3000000, 3540000, 'state_head', 'state_head', 2000000, 25);
  Q.run('QT-SM3', 'ENQ-SM1', 'VFFS', '700000', 'draft', 'pending', 3, 'Own test', SM, now - DAY, now - DAY, 700000, 826000, 'sales_manager', 'sales_manager', 400000, 28);
  db.prepare("UPDATE quotations SET valid_till = ? WHERE id = 'QT-SM2'").run(dayShift(-1));
  db.prepare("INSERT INTO user_targets (user_id, month, target_won_deals, target_revenue, created_at, updated_at) VALUES (?, ?, 4, 4000000, ?, ?)").run(SE1, istToday().slice(0, 7), now, now);
  // 10 Dec 2026: since Inside Sales Batch 1/5 an engineer only receives an enquiry with verified structured coverage
  // (state + city + product) and a check-in today. Seed real coverage matching each engineer's territory; the
  // on-leave and inactive engineers get coverage too, so leave / inactive stay the reason they are refused.
  // All Products is used because the test enquiries carry item names, while catalogue matching is by family.
  const coverage = require('../services/sales-engineer-coverage');
  [SE1, SE2, SE3, SE4].forEach((id) => coverage.validateAndSave(id, { states: [{ state: 'Karnataka', cities: ['Mysuru', 'Hubballi', 'Belagavi'] }], product_families: [], all_products: true }));
  coverage.validateAndSave(SET, { states: [{ state: 'Tamil Nadu', cities: ['Chennai'] }], product_families: [], all_products: true });
  [SE1, SE2, SET].forEach((id) => db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')
    ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in'`).run(id, istToday(), now, now));
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // ---- who may open it
  const dSE = await call('GET', '/sales-manager/dashboard', SE1);
  const dSH = await call('GET', '/sales-manager/dashboard', SH);
  const dSM = await call('GET', '/sales-manager/dashboard?period=month', SM);
  const dSA = await call('GET', `/sales-manager/dashboard?manager_id=${SM2}`, SA);
  check('access: the panel is for Sales Managers (and the Super Admin, who picks a manager); a Sales Engineer or State Head gets 403', dSE.status === 403 && dSH.status === 403 && dSM.status === 200 && dSA.status === 200 && dSA.body.manager.id === SM2 && Array.isArray(dSA.body.managers), `${dSE.status} ${dSH.status} ${dSM.status} ${dSA.status}`);

  // ---- dashboard: 14 cards + lists + date filters
  const cards = Object.fromEntries((dSM.body.cards || []).map((c) => [c.key, c.count]));
  check('dashboard: 14 cards', (dSM.body.cards || []).length === 14, Object.keys(cards).join(','));
  check('dashboard: counts come from the team + territory (unassigned 4 KA incl. the duplicate, TN ones excluded; overdue 1; due today 1; won 1; lost 1; awaiting approval 3)',
    cards.unassigned === 4 && cards.overdue === 1 && cards.due_today === 1 && cards.won === 1 && cards.lost === 1 && cards.quote_approval === 3, JSON.stringify(cards));
  const cUn = await call('GET', '/sales-manager/dashboard?card=unassigned', SM);
  check('dashboard: a card returns its own list with the same count, never another manager\'s enquiry', cUn.body.items.length === cards.unassigned && !cUn.body.items.some((x) => ['ENQ-SM5', 'ENQ-SM6'].includes(x.id)));
  const dToday = await call('GET', '/sales-manager/dashboard?period=today', SM);
  const dBad = await call('GET', '/sales-manager/dashboard?period=custom&from=2026-12-10&to=2026-12-01', SM);
  const dCustom = await call('GET', `/sales-manager/dashboard?period=custom&from=${dayShift(-60)}&to=${istToday()}`, SM);
  const ct = Object.fromEntries(dToday.body.cards.map((c) => [c.key, c.count])); const cc = Object.fromEntries(dCustom.body.cards.map((c) => [c.key, c.count]));
  check('dashboard: date filters (today / custom) change the period cards; a reversed range is refused', dBad.status === 400 && ct.total < cc.total && cc.total >= 8, `today=${ct.total} custom=${cc.total} bad=${dBad.status}`);
  const dTN = await call('GET', '/sales-manager/dashboard?card=total&period=90d', SM2);
  check('scope: the Tamil Nadu manager sees only Tamil Nadu (never the Karnataka enquiries)', dTN.status === 200 && dTN.body.items.every((x) => x.state === 'Tamil Nadu') && dTN.body.items.some((x) => x.id === 'ENQ-SM6'), dTN.body.items.map((x) => x.id).join(','));

  // ---- enquiries
  const en = await call('GET', '/sales-manager/enquiries', SM);
  const e8 = en.body.items.find((x) => x.id === 'ENQ-SM8'); const e1 = en.body.items.find((x) => x.id === 'ENQ-SM1'); const e4 = en.body.items.find((x) => x.id === 'ENQ-SM4');
  check('enquiries: every spec column (number, customer, contact, city/state, source, product, value, priority, stage, engineer, last / next follow-up, age)',
    e4 && ['id', 'customer', 'phone', 'email', 'city', 'state', 'source', 'product', 'value', 'priority', 'stage_label', 'owner_name', 'last_followup_at', 'next_followup', 'age_days'].every((k) => k in e4) && e4.owner_name === 'Mysuru Engineer' && e4.overdue === true);
  check('enquiries: duplicate (same phone) and incomplete (no city / product) records are flagged', e8 && e8.duplicate_of.includes('ENQ-SM1') && e1.duplicate_of.includes('ENQ-SM8') && e8.incomplete.includes('city') && e8.incomplete.includes('product'));
  const enDup = await call('GET', '/sales-manager/enquiries?flag=duplicate', SM);
  check('enquiries: duplicate filter', enDup.body.items.length === 2, enDup.body.items.map((x) => x.id).join(','));
  const det6 = await call('GET', '/sales-manager/enquiries/ENQ-SM6', SM);
  check('enquiries: another team\'s enquiry cannot be opened (404)', det6.status === 404);

  // ---- assignment
  const board = await call('GET', '/sales-manager/assignment', SM);
  const w = Object.fromEntries(board.body.workload.map((x) => [x.name, x]));
  check('assignment: workload shows availability, leave, inactive and territory / products', w['Leave Engineer'].on_leave && !w['Leave Engineer'].available && w['Inactive Engineer'].inactive && !w['Inactive Engineer'].available && w['Mysuru Engineer'].territory.includes('mysuru') && w['Hubli Engineer'].products.includes('capping machine') && !w['Chennai Engineer']);
  check('assignment: the unassigned queue lists the territory\'s waiting enquiries only', board.body.queue.length === 4 && !board.body.queue.some((x) => x.id === 'ENQ-SM5'));
  const pv = await call('POST', '/sales-manager/assign', SM, { method: 'equal', lead_ids: ['ENQ-SM1', 'ENQ-SM2', 'ENQ-SM3'], preview: true });
  check('assignment: preview (equal distribution) spreads the batch and writes nothing; never to someone on leave / inactive', pv.status === 200 && pv.body.results.every((r) => r.ok && [SE1, SE2].includes(r.user_id)) && new Set(pv.body.results.map((r) => r.user_id)).size === 2 && owner('ENQ-SM1') == null, JSON.stringify(pv.body.results.map((r) => r.user_name)));
  const aLoc = await call('POST', '/sales-manager/assign', SM, { method: 'location', lead_ids: ['ENQ-SM1'] });
  check('assignment: location-based sends the Mysuru enquiry to the Mysuru engineer', aLoc.status === 200 && aLoc.body.assigned === 1 && owner('ENQ-SM1') === SE1, JSON.stringify(aLoc.body.results));
  const aExp = await call('POST', '/sales-manager/assign', SM, { method: 'expertise', lead_ids: ['ENQ-SM2'] });
  check('assignment: product expertise sends the capping enquiry to the capping engineer', aExp.body.assigned === 1 && owner('ENQ-SM2') === SE2, JSON.stringify(aExp.body.results));
  const aFail = await call('POST', '/sales-manager/assign', SM, { method: 'expertise', lead_ids: ['ENQ-SM3'] });
  check('assignment: when no engineer fits, nothing is written, the reason is returned and the manager is told (assignment failure)', aFail.body.failed === 1 && owner('ENQ-SM3') == null && /lists/.test(aFail.body.results[0].error) && notes(SM, 'Assignment failed%') === 1, JSON.stringify(aFail.body.results));
  const aComb = await call('POST', '/sales-manager/assign', SM, { method: 'combined', lead_ids: ['ENQ-SM3'] });
  check('assignment: all rules combined still places it (state match + lowest workload)', aComb.body.assigned === 1 && [SE1, SE2].includes(owner('ENQ-SM3')), JSON.stringify(aComb.body.results));
  const mLeave = await call('POST', '/sales-manager/assign', SM, { method: 'manual', user_id: SE3, lead_ids: ['ENQ-SM8'] });
  const mOut = await call('POST', '/sales-manager/assign', SM, { method: 'manual', user_id: SET, lead_ids: ['ENQ-SM8'] });
  check('assignment: manual assignment refuses someone on leave (409) or outside the team (400)', mLeave.status === 409 && mOut.status === 400, `${mLeave.status} ${mOut.status}`);
  const mDup = await call('POST', '/sales-manager/assign', SM, { method: 'manual', user_id: SE1, lead_ids: ['ENQ-SM1'], reason: 'again please' });
  check('assignment: duplicate assignment (same engineer again) is refused', mDup.body.assigned === 0 && mDup.body.results[0].duplicate === true);
  const hBefore = db.prepare("SELECT COUNT(*) n FROM assignment_history WHERE lead_id = 'ENQ-SM1'").get().n;
  const rNo = await call('POST', '/sales-manager/assign', SM, { method: 'manual', user_id: SE2, lead_ids: ['ENQ-SM1'] });
  const rYes = await call('POST', '/sales-manager/assign', SM, { method: 'manual', user_id: SE2, lead_ids: ['ENQ-SM1'], reason: 'Mysuru engineer is on a long site visit' });
  const hRow = db.prepare("SELECT * FROM assignment_history WHERE lead_id = 'ENQ-SM1' ORDER BY id DESC LIMIT 1").get();
  check('assignment: a reassignment needs a reason; with one it moves, history keeps from / to / reason, the previous engineer is told',
    rNo.body.assigned === 0 && /reason/.test(rNo.body.results[0].error) && rYes.body.assigned === 1 && owner('ENQ-SM1') === SE2 && hRow.previous_owner_id === SE1 && hRow.new_owner_id === SE2 && /long site visit/.test(hRow.detail) && hRow.reason === 'manager_reassign' && notes(SE1, 'Enquiry moved%') === 1 && hBefore + 1 === db.prepare("SELECT COUNT(*) n FROM assignment_history WHERE lead_id = 'ENQ-SM1'").get().n);
  // 10 Dec 2026: ENQ-SM8 has no city, and since Batch 1 an enquiry without a verified city goes to location
  // verification and cannot be assigned at all. Correct its city first (as Inside Sales would), so this check still
  // races two assignments of the same enquiry.
  db.prepare("UPDATE leads SET city = 'Mysuru' WHERE id = 'ENQ-SM8'").run();
  const [c1, c2] = await Promise.all([
    call('POST', '/sales-manager/assign', SM, { method: 'manual', user_id: SE1, lead_ids: ['ENQ-SM8'] }),
    call('POST', '/sales-manager/assign', SM, { method: 'manual', user_id: SE2, lead_ids: ['ENQ-SM8'] }),
  ]);
  check('assignment: two clicks at once assign the enquiry once only', c1.body.assigned + c2.body.assigned === 1 && db.prepare("SELECT COUNT(*) n FROM assignment_history WHERE lead_id = 'ENQ-SM8'").get().n === 1, `${c1.body.assigned}+${c2.body.assigned}`);
  const aOut = await call('POST', '/sales-manager/assign', SM, { method: 'equal', lead_ids: ['ENQ-SM5'] });
  check('assignment: an enquiry outside the area is refused', aOut.body.results[0].error === 'Not in your area' && owner('ENQ-SM5') == null);
  db.prepare('UPDATE users SET action_permissions = ? WHERE id = ?').run(JSON.stringify({ lead_assignment: ['V'] }), SM2);
  const aNoRight = await call('POST', '/sales-manager/assign', SM2, { method: 'equal', lead_ids: ['ENQ-SM5'] });
  db.prepare('UPDATE users SET action_permissions = NULL WHERE id = ?').run(SM2);
  check('assignment: only users with the lead assignment right (Edit) can assign', aNoRight.status === 403 && aNoRight.body.module === 'lead_assignment', `${aNoRight.status}`);
  // 11 Dec 2026 (owner decision): the Sales Manager's 25-enquiry overload limit was removed. Same situation as the old
  // check (every engineer already has 2+ open enquiries), but now the enquiry is assigned by workload, nobody is
  // skipped for being busy, there are no overload alerts and an old overload_max value has no effect.
  const loadsBefore = (await call('GET', '/sales-manager/assignment', SM)).body.workload;
  const rules1 = await call('PUT', '/sales-manager/config', SA, { overload_max: 2 });
  const L2 = db.prepare("INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)");
  L2.run('ENQ-SM11', 'Extra', 'Extra Co', '9811100011', 'Karnataka', 'Mysuru', 'Karnataka', 'Website', 'Pouch Packing Machine', 'new', null, now);
  const aFull = await call('POST', '/sales-manager/assign', SM, { method: 'equal', lead_ids: ['ENQ-SM11'] });
  const brd2 = await call('GET', '/sales-manager/assignment', SM);
  const cfg2 = await call('GET', '/sales-manager/config', SA);
  const chosen = loadsBefore.find((w) => Number(w.id) === Number(owner('ENQ-SM11')));
  const minOpen = Math.min(...loadsBefore.filter((w) => w.available).map((w) => w.open));
  check('assignment: no open-enquiry limit - a busy team still gets the enquiry, by lowest workload, with no overload alerts',
    rules1.status === 200 && aFull.body.assigned === 1 && chosen && chosen.open === minOpen && minOpen >= 2
      && brd2.body.alerts.length === 0 && !('overload_max' in (cfg2.body.rules || cfg2.body || {})) && !brd2.body.workload.some((w) => 'capacity' in w || 'overloaded' in w),
    JSON.stringify({ r: aFull.body.results, minOpen, chosen: chosen && chosen.open, cfg: cfg2.status }));

  // ---- pipeline + stage right + escalation
  const rulesSM = await call('PUT', '/sales-manager/config', SM, { stalled_days: 3 });
  const rulesSA = await call('PUT', '/sales-manager/config', SA, { stalled_days: 4, stages: [{ key: 'requirement', label: 'Needs captured' }, { key: 'technical', label: 'Tech talk', active: false }, { key: 'lost', label: 'Lost', active: false }] });
  check('rules: only the Super Admin sets the rules; stage names are configurable, New / Won / Lost cannot be switched off', rulesSM.status === 403 && rulesSA.status === 200 && rulesSA.body.rules.stalled_days === 4 && rulesSA.body.rules.stages.find((s) => s.key === 'lost').active === true && rulesSA.body.rules.stages.find((s) => s.key === 'technical').active === false);
  const pl = await call('GET', '/sales-manager/pipeline', SM);
  const labels = pl.body.columns.map((c) => c.label);
  check('pipeline: columns follow the configured stages (renamed, switched off), every enquiry counted once', labels.includes('Needs captured') && !labels.includes('Tech talk') && pl.body.columns.reduce((s, c) => s + c.count, 0) === en.body.total + 1, labels.join('|'));
  check('pipeline: stalled enquiries (no activity for the set days) are listed', pl.body.stalled.some((x) => x.id === 'ENQ-SM4') && !pl.body.stalled.some((x) => x.id === 'ENQ-SM7'), pl.body.stalled.map((x) => x.id).join(','));
  const stage = await call('PATCH', '/leads/ENQ-SM4', SM, { status: 'quoted' });
  check('stage: the Sales Manager cannot move a stage by default (enquiry_stage_change is View only)', stage.status === 403 && pl.body.can_stage === false, `${stage.status}`);
  const esc = await call('POST', '/escalation-requests', SM, { subject_type: 'enquiry', subject_id: 'ENQ-SM4', title: 'Stuck at follow-up', details: 'No response for 2 weeks, need State Head call', priority: 'high' });
  const escOut = await call('POST', '/escalation-requests', SM, { subject_type: 'enquiry', subject_id: 'ENQ-SM6', title: 'Not mine', details: 'Trying another team enquiry here' });
  const pl2 = await call('GET', '/sales-manager/pipeline', SM);
  check('escalation: raised with a reason, goes to the State Head, listed on the pipeline; another team\'s enquiry is refused', esc.status === 201 && notes(SH, 'Escalation%') >= 1 && escOut.status === 403 && pl2.body.escalations.some((x) => x.id === esc.body.id), `${esc.status} ${escOut.status}`);

  // ---- performance
  const pf = await call('GET', '/sales-manager/performance?period=month', SM);
  const p1 = pf.body.rows.find((x) => x.id === SE1);
  check('performance: per engineer, with every spec measure and target vs achievement', p1 && ['assigned', 'pending', 'followups_done', 'overdue_followups', 'calls', 'meetings', 'site_visits', 'quotes_prepared', 'quotes_sent', 'won', 'lost', 'conversion_pct', 'target', 'achievement_pct'].every((k) => k in p1) && p1.won === 1 && p1.lost === 1 && p1.conversion_pct === 50 && p1.target.won_deals === 4 && p1.achievement_pct === 30, JSON.stringify(p1));
  const pfF = await call('GET', `/sales-manager/performance?period=month&user_id=${SE2}`, SM);
  check('performance: filters (employee) narrow the rows; other teams never appear', pfF.body.rows.length === 1 && pfF.body.rows[0].id === SE2 && !pf.body.rows.some((x) => x.id === SET));

  // ---- activity
  const ac = await call('GET', '/sales-manager/activity?period=90d', SM);
  check('activity: team activity history (calls, meetings...), missing follow-ups and inactive enquiries; read-only', ac.status === 200 && ac.body.feed.some((x) => x.kind === 'call' && x.lead_id === 'ENQ-SM4') && ac.body.feed.some((x) => x.kind === 'meeting') && ac.body.missing_followups.length >= 1 && ac.body.inactive.some((x) => x.id === 'ENQ-SM4') && /read-only/.test(ac.body.note));

  // ---- quotations
  const qs = await call('GET', '/sales-manager/quotations', SM);
  const q1 = qs.body.items.find((x) => x.id === 'QT-SM1'); const q2 = qs.body.items.find((x) => x.id === 'QT-SM2'); const q3 = qs.body.items.find((x) => x.id === 'QT-SM3');
  check('quotations: the team\'s quotations without cost or margin', qs.status === 200 && q1 && !/unit_cost|margin_pct|500000/.test(JSON.stringify(qs.body)), Object.keys(q1 || {}).join(','));
  check('quotations: can decide within authority (4% ≤ 5%), not above it (6%: escalate), never their own', q1.can_decide === true && q2.can_decide === false && /escalate/i.test(q2.decide_note) && q3.can_decide === false && /own/i.test(q3.decide_note), `${q1.can_decide}/${q2.decide_note}/${q3.decide_note}`);
  const dec1 = await call('POST', '/quotations/QT-SM1/discount-decision', SM, { action: 'approved', reason: 'Within my limit' });
  const dec2 = await call('POST', '/quotations/QT-SM2/discount-decision', SM, { action: 'approved', reason: 'try' });
  const dec3 = await call('POST', '/quotations/QT-SM3/discount-decision', SM, { action: 'approved', reason: 'mine' });
  const esc2 = await call('POST', '/quotations/QT-SM2/discount-decision', SM, { action: 'escalated', reason: 'Above my 5%' });
  check('quotations: the existing approval endpoint approves within authority, refuses above it and refuses self-approval; escalation moves it up',
    dec1.status === 200 && dec2.status === 403 && dec3.status === 403 && esc2.status === 200 && db.prepare("SELECT approval_status FROM quotations WHERE id = 'QT-SM1'").get().approval_status === 'approved', `${dec1.status} ${dec2.status} ${dec3.status} ${esc2.status} ${JSON.stringify(dec2.body).slice(0, 120)}`);
  const qh = await call('GET', '/sales-manager/quotations/QT-SM1/history', SM);
  check('quotations: approval history is shown (without cost / margin)', qh.status === 200 && qh.body.approvals.length >= 1 && !/unit_cost|margin_pct/.test(JSON.stringify(qh.body)));

  // ---- high value
  await call('PUT', '/sales-manager/config', SA, { high_value_threshold: 2000000 });
  const hv = await call('GET', '/sales-manager/high-value', SM);
  const h7 = (hv.body.items || []).find((x) => x.id === 'ENQ-SM7');
  check('high value: the Super Admin threshold picks the opportunity, with risk indicators (expected close passed, quotation validity passed)', hv.status === 200 && hv.body.threshold === 2000000 && h7 && h7.risks.some((r) => /Expected close/.test(r)) && h7.risks.some((r) => /validity/.test(r)) && h7.risk === 'high' && /not orders/.test(hv.body.note), JSON.stringify(h7 && h7.risks));
  db.prepare('UPDATE users SET action_permissions = ? WHERE id = ?').run(JSON.stringify({ quotations: [] }), SM);
  const hvNo = await call('GET', '/sales-manager/high-value', SM);
  const enNo = await call('GET', '/sales-manager/enquiries', SM);
  db.prepare('UPDATE users SET action_permissions = NULL WHERE id = ?').run(SM);
  check('money: without quotations View, values are hidden and the high-value list is refused', hvNo.status === 403 && enNo.body.items.every((x) => x.value === undefined));

  // ---- reports + export
  const kinds = ['source', 'pipeline', 'performance', 'branch', 'city', 'product', 'assignment', 'followup', 'quotation', 'discount', 'high_value', 'won_lost', 'conversion'];
  const reps = await Promise.all(kinds.map((k) => call('GET', `/sales-manager/reports?kind=${k}&period=90d`, SM)));
  check('reports: all 13 reports load', reps.every((r) => r.status === 200 && Array.isArray(r.body.rows)), reps.map((r, i) => `${kinds[i]}:${r.status}/${(r.body.rows || []).length}`).join(' '));
  const br = reps[3].body; const cy = reps[4].body;
  check('reports: branch performance is grouped by branch; customer city is a separate report', br.columns[0] === 'branch' && cy.columns[0] === 'customer_city' && cy.rows.some((r) => r.customer_city === 'Mysuru'));
  check('reports: the assignment report shows the reassignment with its reason', reps[6].body.rows.some((r) => r.enquiry === 'ENQ-SM1' && /long site visit/.test(r.detail)));
  const x0 = await call('GET', '/sales-manager/reports/export?kind=source&period=90d', SM);
  db.prepare('UPDATE users SET action_permissions = ? WHERE id = ?').run(JSON.stringify({ dashboards_reports: ['V', 'X'] }), SM);
  const x1 = await call('GET', '/sales-manager/reports/export?kind=conversion&period=90d', SM);
  const x2 = await call('GET', '/sales-manager/reports/export?kind=quotation&period=90d', SM);
  db.prepare('UPDATE users SET action_permissions = NULL WHERE id = ?').run(SM);
  // 4 Dec 2026 (owner: State Head and Sales Manager rights interchanged): the Sales Manager now has Export by default.
  check('export: the Sales Manager exports by default (rights swapped with the State Head)', x0.status === 200 && x1.status === 200 && /text\/csv/.test(x1.headers.get('content-type')), `${x0.status} ${x1.status}`);
  const rs = await call('GET', '/sales-manager/reports?kind=won_lost&period=90d', SM);
  check('export: CSV cells cannot start a formula; exports are audited', !/(^|,)=HYPERLINK/m.test(x2.text || '') && db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'sales_manager_report_export'").get().n === 3 && rs.body.rows.some((r) => r.result === 'lost' && r.reason));

  // ---- notifications sweep
  const svc = require('../services/sales-manager');
  db.prepare("INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at) VALUES ('ENQ-SM12','New','Fresh Co','9811100012','Karnataka','Mysuru','Karnataka','Inside Sales','Pouch Packing Machine','new',NULL,?)").run(now - 6 * 3600000);
  db.prepare("INSERT INTO quotations (id, lead_id, item, amount, status, approval_status, discount_pct, created_by, created_at, net_amount) VALUES ('QT-SM4','ENQ-SM7','Old draft','100000','draft','not_required',0,?,?,100000)").run(SE2, now - 9 * DAY);
  db.prepare("INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at) VALUES ('ENQ-SM13','Quiet','Quiet Co','9811100013','Karnataka','Hubli','Karnataka','Website','Capping Machine','contacted',?,?)").run(SE2, now - 30 * DAY);
  db.prepare("INSERT INTO tasks (id, lead_id, type, owner_id, due_date, status, created_at) VALUES ('TSK-SM3','ENQ-SM13','Follow-up Call',?,?, 'open', ?)").run(SE2, dayShift(5), now - 30 * DAY);
  const s1 = svc.runSalesManagerSweep(); const before = db.prepare('SELECT COUNT(*) n FROM notifications WHERE user_id = ?').get(SM).n;
  const s2 = svc.runSalesManagerSweep(); const after = db.prepare('SELECT COUNT(*) n FROM notifications WHERE user_id = ?').get(SM).n;
  check('notifications: new + unassigned enquiry, high value, overdue follow-ups, delayed quotation, discount request, no recent activity; each once',
    s1.sent > 0 && notes(SM, 'New enquiry%') >= 1 && notes(SM, 'Still unassigned%') >= 1 && notes(SM, 'High-value opportunity%') >= 1 && notes(SM, '%overdue follow-up%') === 1 && notes(SM, 'Quotation delayed%') >= 1 && notes(SM, 'Discount approval request%') >= 1 && notes(SM, 'Discount approval request: QT-SM3') === 0 && notes(SM, '%no recent activity%') === 1 && s2.sent === 0 && before === after,
    `sent ${s1.sent}/${s2.sent}`);
  check('notifications: another manager never gets this team\'s alerts', notes(SM2, '%Fresh Co%') === 0 && notes(SM2, 'High-value opportunity: Big Dairy') === 0);

  // ---- permission default + audit
  const mx = require('../services/rbac-discount-engine').getPermissionMatrix();
  check('permissions: Sales Manager defaults (former State Head row) - stage change View only, export on, assignment Edit, discount Approve', JSON.stringify(mx.sales_manager.enquiry_stage_change) === '["V"]' && (mx.sales_manager.dashboards_reports || []).includes('X') && mx.sales_manager.lead_assignment.includes('E') && mx.sales_manager.discount_approvals.includes('A'), JSON.stringify(mx.sales_manager.enquiry_stage_change));
  const acts = new Set(db.prepare('SELECT DISTINCT action FROM audit_logs').all().map((a) => a.action));
  const need = ['lead_assigned', 'lead_reassigned', 'sales_manager_rules_saved', 'sales_manager_report_export', 'escalation_raised', 'quotation_discount_escalated'];
  const via = db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action IN ('lead_assigned','lead_reassigned') AND details LIKE '%sales_manager_panel%'").get().n;
  check('audit: assignments (with method and reason), rules, exports, escalations are logged', need.every((a) => acts.has(a)) && via >= 5, need.filter((a) => !acts.has(a)).join(',') || `via ${via}`);
}

run().catch((e) => check('harness execution', false, e.stack || e.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  try { db.close(); } catch (_) { }
  const p = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${p} | FAILED: ${results.length - p}`);
  process.exitCode = p === results.length && results.length ? 0 : 1;
});
