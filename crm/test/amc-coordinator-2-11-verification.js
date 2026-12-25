'use strict';

/**
 * AMC Coordinator 2.11 completion (21 Dec 2026). Isolated DB / server.
 *  C  An overdue AMC maintenance visit is never reassigned automatically: the sweep keeps the engineer and reminds
 *     step 1 engineer + state AMC Coordinator, step 2 Service Manager, step 3 State Head + Super Admin, each once.
 *     Reassigning by hand needs a reason (audited); the coordinator without the assignment right is refused.
 *  P  AMC payments: instalments from the billing terms, Accounts confirms (reference / note rules, no double confirm),
 *     the coordinator sees own state only and cannot confirm, reminders once (due -> Accounts + coordinator,
 *     late -> Service Manager + Super Admin), optional hold of maintenance visits (default off), contract detail status.
 *  S  Super Admin settings: limits checked, coordinator refused, a change without a reason refused (decision F).
 */
process.env.WA_ACCESS_TOKEN = ''; process.env.SMTP_HOST = ''; // no real delivery from this process
const tb = require('./_bootstrap');
tb.setup({ name: 'amc-coordinator-2-11', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function call(method, route, uid, body, headers = {}) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await res.json(); } catch (_) { }
  return { status: res.status, body: j || {} };
}
const notes = (uid, like) => db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND title LIKE ?').get(uid, like).n;
const allNotes = (like) => db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE title LIKE ?').get(like).n;
const dayShift = (n) => new Date(Date.now() + 5.5 * 3600000 + n * 86400000).toISOString().slice(0, 10);

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now(); const DAY = 86400000;
  const U = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at, availability_status) VALUES (?,?,'x','staff',?,?,?,?,1,0,?, 'Active')");
  const AC = U.run('KA AMC Coordinator', 'ac211@t.test', 'amc_coordinator', 'state_wise', 'Karnataka', 'Karnataka', now).lastInsertRowid;
  const SM = U.run('KA Service Manager', 'sm211@t.test', 'service_manager', 'state_wise', 'Karnataka', 'Karnataka', now).lastInsertRowid;
  const SH = U.run('KA State Head 211', 'sh211@t.test', 'state_head', 'state_wise', 'Karnataka', 'Karnataka', now).lastInsertRowid;
  const E1 = U.run('KA Engineer One', 'e1211@t.test', 'service_engineer', 'self_leads_only', 'Karnataka', 'Karnataka', now).lastInsertRowid;
  const E2 = U.run('KA Engineer Two', 'e2211@t.test', 'service_engineer', 'self_leads_only', 'Karnataka', 'Karnataka', now).lastInsertRowid;
  const SA = users.admin; const ACC = users.accounts;
  const L = db.prepare("INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, created_at) VALUES (?,?,?,?,?,?,?,'Website','VFFS','won',?)");
  const O = db.prepare("INSERT INTO orders (id, lead_id, item, amount, order_date, stage, installation_completed_at) VALUES (?,?,'VFFS 300','100000',?,'Installed',?)");
  { const cols = db.prepare('PRAGMA table_info(amc)').all().map((c) => c.name); [['amc_value', 'REAL'], ['coverage', 'TEXT'], ['billing', 'TEXT'], ['amc_notes', 'TEXT'], ['created_by', 'INTEGER']].forEach(([c, t]) => { if (!cols.includes(c)) db.exec(`ALTER TABLE amc ADD COLUMN ${c} ${t}`); }); }
  require('../services/service-ops-core').ensureSchema();
  const A = db.prepare("INSERT INTO amc (id, order_id, lead_id, item, start_date, expiry_date, visits_per_year, status, amc_value, coverage, billing) VALUES (?,?,?,'VFFS 300',?,?,4,'active',?,'non_comprehensive',?)");
  const mk = (n, state, startDaysAgo, value, billing) => { const id = `B${n}`; L.run(`ENQ-${id}`, `Contact ${id}`, `Customer ${id}`, `98100002${n}${n}`, state, state === 'Karnataka' ? 'Mysuru' : 'Chennai', state, now - 500 * DAY); O.run(`ORD-${id}`, `ENQ-${id}`, now - 450 * DAY, now - 430 * DAY); A.run(`AMC-${id}`, `ORD-${id}`, `ENQ-${id}`, now - startDaysAgo * DAY, now + (365 - startDaysAgo) * DAY, value, billing); return `AMC-${id}`; };
  const AQ = mk(1, 'Karnataka', 100, 40000, 'quarterly');      // 4 x 10,000: two past due
  const AY = mk(2, 'Karnataka', 10, 24000, 'yearly_advance');   // 1 x 24,000, 10 days late
  const ATN = mk(3, 'Tamil Nadu', 30, 12000, 'half_yearly');    // other state
  const V = db.prepare("INSERT INTO service_visits (id, amc_id, lead_id, item, scheduled_date, owner_id, status, history, created_at, updated_at) VALUES (?,?,?,'VFFS 300',?,?,'upcoming','[]',?,?)");
  V.run('SV-O5', AY, 'ENQ-B2', dayShift(-5), E1, now, now);   // 5 days overdue: steps 1-3
  V.run('SV-O1', AY, 'ENQ-B2', dayShift(-1), E1, now, now);   // 1 day overdue: steps 1-2
  V.run('SV-F', AY, 'ENQ-B2', dayShift(4), E1, now, now);     // not overdue
  V.run('SV-P1', AQ, 'ENQ-B1', dayShift(0), E1, now, now);    // for the payment hold
  V.run('SV-P2', AQ, 'ENQ-B1', dayShift(0), E1, now, now);
  V.run('SV-P3', AQ, 'ENQ-B1', dayShift(0), E1, now, now);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // ---- C: overdue visits remind and escalate, never move
  const { runVisitOverdueSweep } = require('../routes/amc');
  const sent1 = runVisitOverdueSweep();
  const own = (id) => db.prepare('SELECT owner_id FROM service_visits WHERE id = ?').get(id).owner_id;
  check('C1 sweep keeps the engineer on every overdue visit', own('SV-O5') === E1 && own('SV-O1') === E1 && own('SV-F') === E1, `${own('SV-O5')}/${own('SV-O1')}`);
  check('C2 step 1: engineer and the state AMC Coordinator reminded', notes(E1, '%SV-O5 is overdue%') === 1 && notes(AC, '%SV-O5 is overdue%') === 1 && notes(AC, '%SV-O1 is overdue%') === 1);
  check('C3 step 2: the Service Manager is asked to decide (1+ day overdue)', notes(SM, '%SV-O5: please decide%') === 1 && notes(SM, '%SV-O1: please decide%') === 1);
  check('C4 step 3 only after 3 days: State Head and Super Admin', notes(SH, '%SV-O5 still overdue%') === 1 && notes(SA, '%SV-O5 still overdue%') === 1 && allNotes('%SV-O1 still overdue%') === 0);
  check('C5 a visit not yet due gets nothing', allNotes('%SV-F%') === 0);
  const sent2 = runVisitOverdueSweep();
  check('C6 the next sweep sends no duplicate', sent1 > 0 && sent2 === 0, `${sent1}/${sent2}`);
  check('C7 the reminder is audited with its step', db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'service_visit_overdue_reminded' AND entity_id = 'SV-O5' AND details LIKE '%\"step\":3%'").get().n === 1);
  const rNo = await call('PATCH', '/amc/visits/SV-O5/reassign', SM, { owner_id: E2 });
  const rShort = await call('PATCH', '/amc/visits/SV-O5/reassign', SM, { owner_id: E2, reason: 'no' });
  const rAc = await call('PATCH', '/amc/visits/SV-O5/reassign', AC, { owner_id: E2, reason: 'Engineer on leave this week' });
  check('C8 reassign without a reason refused (400); coordinator without the assignment right refused', rNo.status === 400 && rShort.status === 400 && rAc.status === 403, `${rNo.status}/${rShort.status}/${rAc.status}`);
  const rOk = await call('PATCH', '/amc/visits/SV-O5/reassign', SM, { owner_id: E2, reason: 'Engineer on leave this week' });
  const aud = db.prepare("SELECT details FROM audit_logs WHERE entity_id = 'SV-O5' AND details LIKE '%Engineer on leave this week%'").get();
  check('C9 Service Manager reassigns with a reason; reason audited', rOk.status === 200 && own('SV-O5') === E2 && !!aud, `${rOk.status} ${JSON.stringify(rOk.body).slice(0, 120)}`);

  // ---- S: settings
  const sAc = await call('PUT', '/amc-coordinator/v2/settings', AC, { payment_escalate_days: 10 });
  const sBad = await call('PUT', '/amc-coordinator/v2/settings', SA, { visit_overdue_top_days: 99 });
  const sBad2 = await call('PUT', '/amc-coordinator/v2/settings', SA, { payment_holds_pm: 2 });
  const sNoWhy = await call('PUT', '/amc-coordinator/v2/settings', SA, { payment_escalate_days: 10 }, { 'X-Change-Reason': '' });
  check('S1 coordinator refused, limits checked, no reason refused', sAc.status === 403 && sBad.status === 400 && sBad2.status === 400 && sNoWhy.status === 428, `${sAc.status}/${sBad.status}/${sBad2.status}/${sNoWhy.status}`);
  const sOk = await call('PUT', '/amc-coordinator/v2/settings', SA, { visit_overdue_manager_days: 2, visit_overdue_top_days: 5 }, { 'X-Change-Reason': encodeURIComponent('Agreed in the weekly service review') });
  const g = await call('GET', '/amc-coordinator/v2/settings', SA);
  check('S2 Super Admin saves with a reason; defaults for payments present', sOk.status === 200 && g.body.rules.visit_overdue_top_days === 5 && g.body.rules.payment_escalate_days === 15 && g.body.rules.payment_holds_pm === 0, JSON.stringify(g.body.rules || {}));

  // ---- P: AMC payments
  const accQ = await call('GET', '/finance/amc-payments?status=all', ACC);
  const rowsQ = (accQ.body.rows || []).filter((r) => r.contract === AQ);
  check('P1 instalments from billing: quarterly 4 x 10,000, yearly 1 x 24,000, half-yearly 2', rowsQ.length === 4 && rowsQ.every((r) => r.amount === 10000) && (accQ.body.rows || []).filter((r) => r.contract === AY).length === 1 && (accQ.body.rows || []).filter((r) => r.contract === ATN).length === 2, `${rowsQ.length}`);
  const pd = await call('GET', '/finance/amc-payments', ACC);
  check('P2 Accounts sees past-due instalments of all states (2 quarterly + 1 yearly + 1 TN)', pd.status === 200 && pd.body.counts.past_due === 4 && pd.body.can_decide === true, JSON.stringify(pd.body.counts));
  const acV = await call('GET', '/amc-coordinator/v2/payments?status=all', AC);
  const eV = await call('GET', '/finance/amc-payments', E1);
  check('P3 coordinator sees own state only, read-only; engineer refused', acV.status === 200 && acV.body.rows.length === 5 && !acV.body.rows.some((r) => r.contract === ATN) && acV.body.can_decide === false && eV.status === 403, `${acV.status}/${(acV.body.rows || []).length}/${eV.status}`);
  const first = rowsQ.find((r) => r.instalment === '1 of 4');
  const dAc = await call('POST', `/finance/amc-payments/${first.id}/decision`, AC, { action: 'received', reference: 'UTR-211' });
  const dNoRef = await call('POST', `/finance/amc-payments/${first.id}/decision`, ACC, { action: 'received' });
  const dNoNote = await call('POST', `/finance/amc-payments/${first.id}/decision`, ACC, { action: 'not_received' });
  check('P4 coordinator cannot confirm; reference / note required', dAc.status === 403 && dNoRef.status === 400 && dNoNote.status === 400, `${dAc.status}/${dNoRef.status}/${dNoNote.status}`);
  const dOk = await call('POST', `/finance/amc-payments/${first.id}/decision`, ACC, { action: 'received', reference: 'UTR-211-Q1' });
  const dAgain = await call('POST', `/finance/amc-payments/${first.id}/decision`, ACC, { action: 'received', reference: 'UTR-211-Q1' });
  check('P5 Accounts confirms once; coordinator told; audited', dOk.status === 200 && dAgain.status === 409 && notes(AC, `AMC payment received: ${AQ}`) === 1 && db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'amc_payment_received' AND entity_id = ?").get(AQ).n === 1, `${dOk.status}/${dAgain.status}`);
  const pay = require('../services/amc-payments');
  const p1 = pay.sweep();
  check('P6 due reminders to Accounts and the coordinator (own state only)', notes(ACC, `AMC payment due: ${AY}`) === 1 && notes(AC, `AMC payment due: ${AY}`) === 1 && notes(AC, `AMC payment due: ${ATN}`) === 0 && notes(ACC, `AMC payment due: ${ATN}`) === 1);
  check('P7 no escalation before the 15-day limit', allNotes(`AMC payment % days overdue: ${AY}`) === 0 && notes(SM, `AMC payment % days overdue: ${AQ}`) === 0 && notes(SA, `AMC payment % days overdue: ${AQ}`) === 0);
  db.prepare("UPDATE amc_payments SET due_date = ? WHERE amc_id = ? AND period_no = 2").run(dayShift(-20), AQ);
  const p2 = pay.sweep(); const p3 = pay.sweep();
  check('P8 20 days late: Service Manager and Super Admin told once', notes(SM, `AMC payment 20 days overdue: ${AQ}`) === 1 && notes(SA, `AMC payment 20 days overdue: ${AQ}`) === 1 && p1 > 0 && p2 > 0 && p3 === 0, `${p1}/${p2}/${p3}`);
  const det = await call('GET', `/amc-coordinator/contracts/${AQ}`, AC);
  check('P9 contract detail shows the payment status', det.status === 200 && det.body.payments && det.body.payments.total === 4 && det.body.payments.received === 1 && det.body.payments.past_due === 1, JSON.stringify(det.body.payments && { t: det.body.payments.total, r: det.body.payments.received, p: det.body.payments.past_due }));
  // ---- I: AMC invoices (decision 4)
  const pY = (await call('GET', '/finance/amc-payments?status=all', ACC)).body.rows.find((r) => r.contract === AY);
  const pT = (await call('GET', '/finance/amc-payments?status=all', ACC)).body.rows.find((r) => r.contract === ATN && r.instalment === '1 of 2');
  const iNoSeller = await call('POST', `/finance/amc-payments/${pY.id}/invoice`, ACC, { hsn_sac: '998719', gst_pct: 18, value_basis: 'excl_gst' });
  const seller = await call('PUT', '/accounts-panel/settings', ACC, { legal_name: 'Technopac Test Pvt Ltd (fictional)', address: 'Plot 12, Test Industrial Area', city: 'Bengaluru', state: 'Karnataka', pincode: '560058', gstin: '29AAACT1234A1ZX' });
  check('I1 no invoice until the seller billing settings are complete', iNoSeller.status === 409 && iNoSeller.body.code === 'BILLING_SETTINGS_INCOMPLETE' && seller.status === 200, `${iNoSeller.status}/${seller.status} ${JSON.stringify(seller.body).slice(0, 120)}`);
  const iAc = await call('POST', `/finance/amc-payments/${pY.id}/invoice`, AC, { hsn_sac: '998719', gst_pct: 18, value_basis: 'excl_gst' });
  const iNoSac = await call('POST', `/finance/amc-payments/${pY.id}/invoice`, ACC, { gst_pct: 18, value_basis: 'excl_gst' });
  const iNoPct = await call('POST', `/finance/amc-payments/${pY.id}/invoice`, ACC, { hsn_sac: '998719', value_basis: 'excl_gst' });
  const iNoBasis = await call('POST', `/finance/amc-payments/${pY.id}/invoice`, ACC, { hsn_sac: '998719', gst_pct: 18 });
  check('I2 coordinator refused; the CRM never assumes SAC, GST rate or basis', iAc.status === 403 && iNoSac.status === 400 && iNoPct.status === 400 && iNoBasis.status === 400, `${iAc.status}/${iNoSac.status}/${iNoPct.status}/${iNoBasis.status}`);
  const iOk = await call('POST', `/finance/amc-payments/${pY.id}/invoice`, ACC, { hsn_sac: '998719', gst_pct: 18, value_basis: 'excl_gst' });
  check('I3 invoice: 24,000 + 18% GST split CGST/SGST (same state), same series', iOk.status === 201 && iOk.body.taxable === 24000 && iOk.body.cgst === 2160 && iOk.body.sgst === 2160 && iOk.body.igst === 0 && iOk.body.total === 28320 && /^TP\//.test(iOk.body.invoice_no), `${iOk.status} ${JSON.stringify(iOk.body).slice(0, 200)}`);
  const iDup = await call('POST', `/finance/amc-payments/${pY.id}/invoice`, ACC, { hsn_sac: '998719', gst_pct: 18, value_basis: 'excl_gst' });
  check('I4 a second invoice for the same instalment is refused', iDup.status === 409 && iDup.body.code === 'DUPLICATE_INVOICE', String(iDup.status));
  const iInc = await call('POST', `/finance/amc-payments/${pT.id}/invoice`, ACC, { hsn_sac: '998719', gst_pct: 18, value_basis: 'incl_gst' });
  check('I5 amount including GST: 6,000 = 5,084.75 + 915.25 IGST (other state)', iInc.status === 201 && iInc.body.taxable === 5084.75 && iInc.body.igst === 915.25 && iInc.body.cgst === 0 && iInc.body.total === 6000, `${iInc.status} ${JSON.stringify(iInc.body).slice(0, 200)}`);
  const invRow = () => ((call('GET', '/finance/invoices?period=all', ACC)));
  const before = ((await invRow()).body.invoices || []).find((r) => r.invoice_no === iOk.body.invoice_no) || {};
  const refDup = await call('POST', `/finance/amc-payments/${pY.id}/decision`, ACC, { action: 'received', reference: 'UTR-211-Q1' });
  const refOk = await call('POST', `/finance/amc-payments/${pY.id}/decision`, ACC, { action: 'received', reference: 'UTR-211-Y1' });
  const after = ((await invRow()).body.invoices || []).find((r) => r.invoice_no === iOk.body.invoice_no) || {};
  check('I6 invoice open until Accounts confirms the instalment; a used bank reference is refused', before.outstanding === 28320 && refDup.status === 409 && refDup.body.code === 'DUPLICATE_REFERENCE' && refOk.status === 200 && after.status === 'paid' && after.outstanding === 0, `${before.outstanding}/${refDup.status}/${refOk.status}/${after.status}`);
  const lst = await call('GET', '/finance/amc-payments?status=all', ACC);
  check('I7 the AMC payments list shows the invoice; audit kept', ((lst.body.rows || []).find((r) => r.id === pY.id) || {}).invoice && db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'invoice_issued' AND details LIKE ?").get(`%amc:${pY.id}"%`).n === 1);

  // ---- R: customer payment reminders (decision 3)
  const cr = require('../services/client-reminders');
  const r0 = await cr.runCustomerRemindersSweep();
  const outN = () => db.prepare("SELECT COUNT(*) n FROM outbound_messages WHERE template = 'amc_payment'").get().n;
  check('R1 master switch off by default: nothing goes to customers', r0.status === 'disabled' && outN() === 0, r0.status);
  cr.setRemindersConfig({ enabled: true, dry_run: false }, SA);
  const r1 = await cr.runCustomerRemindersSweep({ force: true });
  const sentRows = db.prepare("SELECT entity_id, step_number, status FROM outbound_messages WHERE template = 'amc_payment'").all();
  check('R2 one reminder per unpaid late instalment (latest step only), none for paid ones; no provider = not delivered', sentRows.length === 2 && !sentRows.some((r) => r.entity_id === String(pY.id)) && sentRows.every((r) => r.step_number === 3 && r.status !== 'sent'), JSON.stringify(sentRows));
  const r2 = await cr.runCustomerRemindersSweep({ force: true });
  check('R3 the next run sends no duplicate', outN() === 2 && r1.status === 'completed' && r2.status === 'completed', `${outN()}`);
  cr.setRemindersConfig({ enabled: false, dry_run: true }, SA);

  const st1 = await call('POST', '/amc/visits/SV-P1/start', E1, {});
  check('P10 hold is off by default: visit starts while a payment is open', st1.status === 200, `${st1.status} ${JSON.stringify(st1.body).slice(0, 160)}`);
  await call('PUT', '/amc-coordinator/v2/settings', SA, { payment_holds_pm: 1 }, { 'X-Change-Reason': encodeURIComponent('Hold visits for unpaid AMC this quarter') });
  const st2 = await call('POST', '/amc/visits/SV-P2/start', E1, {});
  check('P11 hold on, but the contract terms do not ask payment first: the visit starts', st2.status === 200, `${st2.status} ${JSON.stringify(st2.body).slice(0, 160)}`);
  db.prepare('UPDATE amc SET payment_before_visit = 1 WHERE id = ?').run(AQ);
  const st3 = await call('POST', '/amc/visits/SV-P3/start', E1, {});
  check('P12 hold on and the contract says payment before the visit: refused with the reason', st3.status === 409 && st3.body.code === 'AMC_PAYMENT_HOLD', `${st3.status} ${JSON.stringify(st3.body).slice(0, 160)}`);
  db.prepare("UPDATE amc_payments SET status = 'received', reference = 'T' WHERE amc_id = ?").run(AQ);
  const st4 = await call('POST', '/amc/visits/SV-P3/start', E1, {});
  check('P13 once paid, the visit starts', st4.status === 200, String(st4.status));

  // ---- D: a new contract - the CRM recommends, the Service Manager confirms (decision 1)
  L.run('ENQ-B9', 'Contact B9', 'Customer B9', '9810000299', 'Karnataka', 'Mysuru', 'Karnataka', now - 400 * DAY);
  db.prepare("INSERT INTO orders (id, lead_id, item, amount, order_date, stage) VALUES ('ORD-B9','ENQ-B9','VFFS 300','100000',?,'Installed')").run(now - 300 * DAY);
  const st = new Date(Date.now() + 5.5 * 3600000); st.setUTCMonth(st.getUTCMonth() - 3); st.setUTCDate(st.getUTCDate() + 3);
  const mkA = await call('POST', '/amc', SA, { accepted_how: 'signed_copy', accepted_ref: 'TEST-SIGNED-1', order_id: 'ORD-B9', start_date: st.toISOString().slice(0, 10), duration_months: 12, visits_per_year: 4, amc_value: 40000, billing: 'quarterly', coverage: 'non_comprehensive', payment_before_visit: 1 });
  const nv = db.prepare('SELECT * FROM service_visits WHERE amc_id = ? ORDER BY scheduled_date').all(mkA.body.id || '');
  const recId = nv.length ? nv[0].recommended_engineer_id : null;
  check('D1 new contract: visits created without an engineer, with the CRM recommendation', mkA.status === 201 && nv.length >= 3 && nv.every((v) => v.owner_id == null) && !!db.prepare("SELECT id FROM users WHERE id = ? AND tier = 'service_engineer' AND state = 'Karnataka' AND is_active = 1").get(recId), `${mkA.status} ${nv.length} rec ${recId}`);
  check('D2 Service Manager asked to confirm; recommendation audited; contract term saved', notes(SM, `Confirm the engineer for AMC ${mkA.body.id}`) === 1 && db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'amc_engineer_recommended' AND entity_id = ?").get(mkA.body.id).n === 1 && db.prepare('SELECT payment_before_visit p FROM amc WHERE id = ?').get(mkA.body.id).p === 1);
  runVisitOverdueSweep();
  check('D3 a visit within 7 days without an engineer reminds the Service Manager once', notes(SM, `No engineer yet for maintenance visit ${nv[0].id}`) === 1 && (runVisitOverdueSweep(), notes(SM, `No engineer yet for maintenance visit ${nv[0].id}`)) === 1, nv[0].scheduled_date);
  const asAc = await call('PATCH', `/amc/visits/${nv[0].id}/reassign`, AC, { owner_id: recId });
  const asSm = await call('PATCH', `/amc/visits/${nv[0].id}/reassign`, SM, { owner_id: recId });
  const owners = db.prepare('SELECT DISTINCT owner_id FROM service_visits WHERE amc_id = ?').all(mkA.body.id).map((r) => r.owner_id);
  const aAud = db.prepare("SELECT details FROM audit_logs WHERE action = 'service_visit_assigned' AND entity_id = ?").get(nv[0].id);
  check('D4 coordinator cannot assign; the manager confirms without a reason and all open visits get the engineer', asAc.status === 403 && asSm.status === 200 && asSm.body.assigned_visits === nv.length && owners.length === 1 && owners[0] === recId && aAud && JSON.parse(aAud.details).followed_recommendation === true, `${asAc.status}/${asSm.status}/${JSON.stringify(owners)}`);
  check('D5 the engineer is told', notes(recId, `%${nv[0].id}%`) + notes(recId, '%AMC%') > 0);

  const passed = results.filter(Boolean).length;
  console.log(`\n${passed}/${results.length} passed`);
  if (passed !== results.length) process.exitCode = 1;
}
run().catch((e) => { console.error(e); process.exitCode = 1; }).finally(async () => { if (server) await server.stop(); });
