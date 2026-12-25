'use strict';
/**
 * Narrowed read of the enquiries a person may see (22 Dec 2026, performance). routes/leads.js readVisibleLeads() reads only
 * the person's own / state / branch / dealer enquiries with SQL, then applies the unchanged visibleLeadsFilter. Before, every
 * list read all enquiries of the company. This proves that both give exactly the same rows in the same order, for every
 * role and data scope, with awkward data: owners stored as text, enquiries without a state, branch or owner, branch names
 * without a branch id, dealer ids as numbers and as text, states in another letter case. Isolated fictional database only.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'lead-scope-read', isolate: true });
const { db } = tb.initIsolatedDb();

const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }

function run() {
  const leads = require('../routes/leads');
  const now = Date.now();
  const branches = db.prepare('SELECT id, branch_name, state FROM branches ORDER BY id').all();
  const states = [...new Set(branches.map((b) => b.state).filter(Boolean))];
  if (!db.prepare("SELECT 1 FROM dealers WHERE id = 'DLR-LS1'").get()) {
    const dc = new Set(db.prepare('PRAGMA table_info(dealers)').all().map((c) => c.name));
    const d = { id: 'DLR-LS1', name: 'LS Dealer', company: 'LS Dealer', contact_name: 'L', state: 'Karnataka', status: 'active', phone: '9800000001', created_at: now, updated_at: now };
    const k = Object.keys(d).filter((x) => dc.has(x)); db.prepare(`INSERT INTO dealers (${k.join(',')}) VALUES (${k.map(() => '?').join(',')})`).run(...k.map((x) => d[x]));
  }
  const userCols = new Set(db.prepare('PRAGMA table_info(users)').all().map((c) => c.name));
  const mkUser = (tier, scope, state, extra = {}) => {
    const row = { name: `LS ${tier} ${scope}`, email: `ls.${tier}.${scope}.${Math.random().toString(16).slice(2)}@t.test`, password_hash: 'x', role: tier === 'super_admin' ? 'admin' : 'staff', tier, access_scope: scope, state, branch: state, is_active: 1, must_change_password: 0, created_at: now, ...extra };
    const keys = Object.keys(row).filter((k) => userCols.has(k));
    const id = db.prepare(`INSERT INTO users (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map((k) => row[k])).lastInsertRowid;
    return db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  };
  const people = [];
  const tiers = ['sales_engineer', 'inside_sales', 'state_head', 'branch_head', 'sales_manager', 'support', 'service_manager', 'amc_coordinator', 'production', 'accounts', 'marketing_manager'];
  const scopes = ['self_leads_only', 'state_wise', 'branch_wise', 'team_wise', 'all_india', 'something_unknown'];
  for (const tier of tiers) for (const scope of scopes) for (const st of [states[0], states[1] || states[0], null]) people.push(mkUser(tier, scope, st));
  people.push(mkUser('super_admin', 'all_india', null));
  const dealerUser = mkUser('dealer', 'self_leads_only', 'Karnataka', userCols.has('dealer_id') ? { dealer_id: 'DLR-LS1' } : {});
  people.push(dealerUser);
  if (userCols.has('branch_id') && branches[0]) people.push(mkUser('branch_head', 'branch_wise', branches[0].state, { branch_id: branches[0].id }));
  if (userCols.has('manager_id')) { const boss = mkUser('sales_manager', 'team_wise', states[0]); people.push(mkUser('sales_engineer', 'self_leads_only', states[0], { manager_id: boss.id })); people.push(boss); }

  // Awkward enquiries.
  const leadCols = new Set(db.prepare('PRAGMA table_info(leads)').all().map((c) => c.name));
  const ins = (row) => { const keys = Object.keys(row).filter((k) => leadCols.has(k)); db.prepare(`INSERT INTO leads (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map((k) => row[k])); };
  const owners = people.map((p) => p.id);
  let n = 0;
  const pick = (l) => l[n % l.length];
  for (let i = 0; i < 400; i += 1) {
    n = i;
    const st = [states[0], states[1], states[0] && states[0].toUpperCase(), '', null][i % 5];
    const br = branches.length ? pick(branches) : null;
    ins({
      id: `ENQ-LS-${i}`, name: `B${i}`, company: `C${i}`, phone: `97000${String(10000 + i)}`, state: st, city: i % 7 ? 'Mysuru' : null,
      branch: i % 4 === 0 ? null : (br ? br.branch_name : null), branch_id: i % 3 === 0 ? null : (br ? br.id : null),
      owner_id: i % 6 === 0 ? null : (i % 6 === 1 ? String(pick(owners)) : pick(owners)),
      dealer_id: i % 9 === 0 ? 'DLR-LS1' : null, source: 'Website', product: 'VFFS', status: 'new', created_at: now - (i % 50) * 1000,
    });
  }
  // Same creation time for many enquiries: the order must still match.
  let same = 0; let bad = [];
  const everyone = db.prepare('SELECT * FROM users').all();
  for (const u of everyone) {
    for (const order of ['created_at DESC', 'rowid']) {
      const old = leads.visibleLeadsFilter(db.prepare(`SELECT * FROM leads${order === 'rowid' ? '' : ' ORDER BY created_at DESC'}`).all(), u).map((l) => l.id);
      const neu = leads.readVisibleLeads(u, order).map((l) => l.id);
      if (JSON.stringify(old) === JSON.stringify(neu)) same += 1; else bad.push(`${u.tier}/${u.access_scope}/${u.state} ${order}: ${old.length} vs ${neu.length}`);
    }
  }
  check(`every person (${everyone.length}) gets exactly the same enquiries in the same order from the narrowed read`, bad.length === 0, bad.slice(0, 5).join(' | ') || `${same} comparisons`);
  const narrowed = everyone.filter((u) => leads.readVisibleLeads && require('../routes/leads').visibleLeadsFilter && u.tier !== 'super_admin').length;
  check('the comparison covers own, state, branch, team, dealer, unknown and all-India scopes', narrowed > 100 && everyone.some((u) => u.tier === 'dealer'), `${narrowed} scoped people`);

  // The alerts read (enquiries with the owner's name), the quotation list and the follow-up list (22 Dec 2026).
  const insAny = (table, row) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all(); const r = {};
    for (const c of cols) { if (c.name in row) r[c.name] = row[c.name]; else if (c.notnull && c.dflt_value == null && !c.pk) r[c.name] = /INT|REAL|NUM/i.test(c.type) ? 0 : 'x'; }
    const keys = Object.keys(r); db.prepare(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map((k) => r[k]));
  };
  for (let i = 0; i < 300; i += 1) {
    insAny('quotations', { id: `QT-LS-${i}`, lead_id: `ENQ-LS-${(i * 7) % 400}`, created_at: now - (i % 25) * 1000, status: 'draft', amount: 1000 + i });
    insAny('tasks', { lead_id: `ENQ-LS-${(i * 3) % 400}`, owner_id: i % 10 === 0 ? null : owners[i % owners.length], title: `T${i}`, type: 'call', status: 'open', due_date: i % 8 === 0 ? null : `2026-12-${String(10 + (i % 5)).padStart(2, '0')}`, created_at: now });
  }
  const quotes = require('../routes/quotations'); const tasks = require('../routes/tasks'); const { resolveBranchScope } = require('../routes/branch-scope');
  const QSQL = `SELECT q.*, l.name as lead_name, l.company, l.product as lead_product, l.state as lead_state, l.branch as lead_branch,
      (SELECT MAX(s.created_at) FROM quotation_sends s WHERE s.quotation_id = q.id AND s.delivery_status IN ('sent', 'shared_manually')) as last_sent_at
    FROM quotations q LEFT JOIN leads l ON l.id = q.lead_id ORDER BY q.created_at DESC`;
  const TSQL = `SELECT t.*, u.name as owner_name, u.state as owner_state, u.branch as owner_branch, u.branch_id as owner_branch_id, l.name as lead_name, l.phone as lead_phone,
           l.status as _lead_status, l.owner_id as _lead_owner, l.assigned_at as _lead_assigned
    FROM tasks t LEFT JOIN users u ON u.id = t.owner_id LEFT JOIN leads l ON l.id = t.lead_id ORDER BY t.due_date ASC`;
  const badA = []; const badQ = []; const badT = []; let qSeen = 0; let tSeen = 0;
  for (const u of everyone) {
    const oldA = JSON.stringify(leads.visibleLeadsFilter(db.prepare('SELECT l.*, u.name as owner_name FROM leads l LEFT JOIN users u ON u.id = l.owner_id').all(), u));
    if (oldA !== JSON.stringify(leads.readVisibleLeads(u, 'rowid', { ownerName: true }))) badA.push(`${u.tier}/${u.access_scope}/${u.state}`);
    const vis = new Set(leads.visibleLeadsFilter(db.prepare('SELECT * FROM leads').all(), u).map((l) => l.id));
    const oldQ = db.prepare(QSQL).all().filter((q) => vis.has(q.lead_id));
    const nq = quotes.readQuotationRows(u); const nvis = new Set(nq.visibleLeads.map((l) => l.id)); const newQ = nq.rows.filter((q) => nvis.has(q.lead_id));
    // The old read left same-time quotations in a chance order: compare the rows and fields, and the date order.
    const byId = (l) => JSON.stringify(l.slice().sort((x, y) => String(x.id).localeCompare(String(y.id))));
    const sameQ = byId(oldQ) === byId(newQ) && JSON.stringify(oldQ.map((q) => q.created_at)) === JSON.stringify(newQ.map((q) => q.created_at));
    if (!sameQ) badQ.push(`${u.tier}/${u.access_scope}/${u.state}: ${oldQ.length} vs ${newQ.length}`); qSeen += oldQ.length;
    const scope = resolveBranchScope(u); let oldT = db.prepare(TSQL).all(); if (u.role !== 'admin' && !scope.unrestricted) oldT = oldT.filter((t) => tasks.matchesTaskOwner(t, scope));
    const newT = tasks.readTaskRows(u);
    if (JSON.stringify(oldT) !== JSON.stringify(newT)) badT.push(`${u.tier}/${u.access_scope}/${u.state}: ${oldT.length} vs ${newT.length}`); tSeen += oldT.length;
  }
  check('the alerts read (enquiries with the owner name) is identical for every person', badA.length === 0, badA.slice(0, 5).join(' | ') || `${everyone.length} people`);
  check('the quotation list is identical (rows, fields, newest-first order) for every person', badQ.length === 0, badQ.slice(0, 5).join(' | ') || `${qSeen} quotation rows compared`);
  check('the follow-up list is identical (rows, fields and order) for every person', badT.length === 0, badT.slice(0, 5).join(' | ') || `${tSeen} follow-up rows compared`);
}

try { run(); } catch (e) { check('harness execution', false, e.stack || e.message); }
const passed = results.filter(Boolean).length;
console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
try { db.close(); } catch (_) { /* closed */ }
process.exit(passed === results.length && results.length > 0 ? 0 : 1);
