'use strict';
/**
 * Owner decisions of 19 Dec 2026 (second set), on an isolated database:
 *   Q  quotation discounts: Sales Engineer up to 3%, Branch Head up to 5%, State Head up to 7%, Super Admin above 7%
 *      (configurable); a missing Branch Head passes the request to the State Head
 *   D  dispatch clearance is ON unless the Super Admin turns it off
 *   A  AMC notices (option B): renewal notices to the AMC Coordinator of the customer's state only (Super Admin when the
 *      state has none), once per contract and day; the Sales Engineer only at 30 days; expired contracts escalate to the
 *      state's Service Manager; nothing for renewed contracts
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'owner-decisions-1219', isolate: true });
const { db, users } = tb.initIsolatedDb();

let pass = 0; let fail = 0;
function check(label, ok, detail) {
  if (ok) { pass += 1; console.log(`PASS: ${label}`); } else { fail += 1; console.log(`FAIL: ${label}${detail !== undefined ? ` - ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const addUser = (tier, email, state) => Number(db.prepare(`INSERT INTO users (name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,created_at)
  VALUES (?,?,?,'staff',?,'state_wise',?,?,1,0,?)`).run(`Test ${tier} ${state}`, email, 'x', tier, state, state, Date.now()).lastInsertRowid);

(async () => {
  try {
    if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
    const now = Date.now(); const DAY = 86400000;
    db.prepare(`INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at) VALUES ('ENQ-OD-1','Buyer','OD Foods','9876555561','Karnataka','Bengaluru','Karnataka','Website','Machine','quoted',?,?)`).run(users.rajesh, now);
    const lead = db.prepare("SELECT * FROM leads WHERE id = 'ENQ-OD-1'").get();

    /* ---------------- Q: discount routing ---------------- */
    const rule = require('../services/salesman-discount-rule');
    // The owner's limits are a Super Admin setting (Setup > Price list & discounts), stored as configuration.
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)").run(rule.KEY, JSON.stringify(rule.validate({ self_max_pct: 3, branch_head_max_pct: 5, state_head_max_pct: 7 })), now);
    const cfg = rule.get();
    check('Q1 configured limits: Sales Engineer 3%, Branch Head 5%, State Head 7% (Super Admin above)', cfg.self_max_pct === 3 && cfg.branch_head_max_pct === 5 && cfg.state_head_max_pct === 7, cfg);
    const r = (pct) => rule.route({ pct, lead, creatorId: users.rajesh });
    const t2 = r(2); const t4 = r(4); const t6 = r(6); const t8 = r(8);
    check('Q2 3% or less needs no approval; 4% goes to the Branch Head; 6% to the State Head; 8% to the Super Admin',
      !t2.needs && t4.tier === 'branch_head' && t6.tier === 'state_head' && t8.tier === 'super_admin', [t2.needs, t4.tier, t6.tier, t8.tier]);
    db.prepare("UPDATE users SET is_active = 0 WHERE id = ?").run(users.bhKA);
    const noBh = r(4);
    db.prepare("UPDATE users SET is_active = 1 WHERE id = ?").run(users.bhKA);
    check('Q3 without an active Branch Head for the branch, a 4% request goes to the State Head (nothing stuck)', noBh.tier === 'state_head', noBh.tier);
    let bad = null; try { rule.validate({ branch_head_max_pct: 9, state_head_max_pct: 7 }); } catch (e) { bad = e.status; }
    const ok = rule.validate({ self_max_pct: 2, branch_head_max_pct: 4, state_head_max_pct: 6 });
    check('Q4 the limits stay configurable and consistent (Branch Head above State Head refused)', bad === 400 && ok.branch_head_max_pct === 4 && ok.state_head_max_pct === 6, { bad, ok });

    /* ---------------- D: dispatch clearance switch ---------------- */
    const rel = require('../services/order-release');
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('require_dispatch_clearance', 'true', ?)").run(now);
    const onWhenSet = rel.dispatchClearanceRequired();
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('require_dispatch_clearance', 'false', ?)").run(now);
    const offWhenSet = rel.dispatchClearanceRequired();
    check('D1 the dispatch clearance switch is a Super Admin setting: ON blocks dispatch until Accounts clears, OFF does not', onWhenSet === true && offWhenSet === false, [onWhenSet, offWhenSet]);

    /* ---------------- A: AMC notices by territory ---------------- */
    const acKA = addUser('amc_coordinator', 'ac.ka@example.invalid', 'Karnataka');
    const acTN = addUser('amc_coordinator', 'ac.tn@example.invalid', 'Tamil Nadu');
    const smKA = addUser('service_manager', 'sm.ka@example.invalid', 'Karnataka');
    const smTN = addUser('service_manager', 'sm.tn@example.invalid', 'Tamil Nadu');
    db.prepare(`INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,created_at) VALUES ('ENQ-OD-2','Kerala Buyer','KL Foods','9876555562','Kerala','Kochi','Kerala','Website','Machine','won',?,?)`).run(users.rajesh, now);
    const amc = (id, leadId, days, status = 'active') => db.prepare('INSERT INTO orders (id, lead_id, order_date) VALUES (?, ?, ?)').run('ORD-' + id, leadId, now) && db.prepare(`INSERT INTO amc (id, order_id, lead_id, start_date, expiry_date, visits_per_year, status, item)
      VALUES (?, ?, ?, ?, ?, 4, ?, 'Test VFFS')`).run(id, 'ORD-' + id, leadId, now - 300 * DAY, now + days * DAY - 3600000, status);
    amc('AMC-OD-50', 'ENQ-OD-1', 50); amc('AMC-OD-25', 'ENQ-OD-1', 25); amc('AMC-OD-KL', 'ENQ-OD-2', 20); amc('AMC-OD-RN', 'ENQ-OD-1', 10, 'renewed');
    const amcRoutes = require('../routes/amc');
    amcRoutes.runRenewalReminderSweep(); amcRoutes.runRenewalReminderSweep();
    const notes = (uid, like) => db.prepare('SELECT title FROM notifications WHERE user_id = ? AND title LIKE ?').all(uid, like).map((x) => x.title);
    const kaCoord = notes(acKA, 'AMC renewal due%');
    check('A1 the Karnataka AMC Coordinator gets one notice per Karnataka contract (not repeated, none for the renewed one)',
      kaCoord.length === 2 && kaCoord.some((t) => /AMC-OD-50/.test(t)) && kaCoord.some((t) => /AMC-OD-25/.test(t)), kaCoord);
    check('A2 the Tamil Nadu AMC Coordinator gets nothing about Karnataka or Kerala customers', notes(acTN, 'AMC%').length === 0, notes(acTN, 'AMC%'));
    const saNotes = notes(users.admin, 'AMC renewal due%');
    check('A3 a state without an AMC Coordinator (Kerala) reaches the Super Admin, not every coordinator', saNotes.length === 1 && /AMC-OD-KL/.test(saNotes[0]), saNotes);
    const seNotes = notes(users.rajesh, 'AMC renewal due%');
    check('A4 the Sales Engineer is told only for contracts within 30 days (not at 50 days)', seNotes.every((t) => !/AMC-OD-50/.test(t)) && seNotes.some((t) => /AMC-OD-25/.test(t) || /AMC-OD-KL/.test(t)), seNotes);
    db.prepare("UPDATE amc SET expiry_date = ? WHERE id = 'AMC-OD-25'").run(now - DAY);
    amcRoutes.runAmcExpirySweep();
    const smK = notes(smKA, 'AMC expired%'); const smT = notes(smTN, 'AMC expired%');
    check('A5 an expired, unrenewed contract escalates to the Service Manager of that state only', smK.length === 1 && smT.length === 0, { smK, smT });
  } catch (e) {
    check('harness', false, e.stack);
  }
  console.log(`TOTAL: ${pass + fail} | PASSED: ${pass} | FAILED: ${fail}`);
  process.exit(fail ? 1 : 0);
})();
