'use strict';

/**
 * Dealer owner decisions D-1 to D-6 (approved 19 Dec 2026). Isolated DB / server, fictional dealers and customers only;
 * e-mail and WhatsApp switched off.
 *   D-1 returning customers: a genuine new requirement is a NEW enquiry linked to the earlier one (dealer credit kept);
 *       an accidental double entry is refused; the same machine while still open needs a reason and is held for
 *       Inside Sales; the previous Sales Engineer is preferred only when eligible and available.
 *   D-2 the Sales Engineer answers sales messages that are theirs; Service, AMC and spare parts questions go to those
 *       departments; the IT Administrator has no dealer conversations.
 *   D-3 Inside Sales verifies routine duplicate checks; a customer another dealer has goes to the State Head.
 *   D-4 one reminder after 1 working day, one escalation after 2 (configurable), never twice, stops when resolved.
 *   D-5 /docs is not served at all when internal docs are switched off (production); the demo build deletes docs/.
 *   D-6 the IT Administrator unlocks / resets dealer logins with a reason (audited); no business access.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'dealer-decisions', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let server; let prod;
const fs = require('fs'); const path = require('path');
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); };
const tok = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, dealer_id: u.dealer_id, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function raw(method, route, uid, body) {
  const headers = uid ? { Cookie: `tp_token=${tok(uid)}` } : {};
  if (body) headers['content-type'] = 'application/json';
  return fetch(`${server.baseUrl}${route}`, { method, headers, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
}
async function call(method, route, uid, body) {
  const res = await raw(method, `/api${route}`, uid, body);
  let j = {}; try { j = await res.json(); } catch (_) { /* not json */ }
  return { status: res.status, body: j || {} };
}
const add = (name, email, tier, o = {}) => db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, availability_status, created_at, dealer_id) VALUES (?,?,'x',?,?,?,'Karnataka','Karnataka',1,0,'Active',?,?)")
  .run(name, email, o.role || 'staff', tier, o.scope || 'self_leads_only', Date.now(), o.dealer || null).lastInsertRowid;
const leadCount = () => db.prepare('SELECT COUNT(*) n FROM leads').get().n;
const audits = (action) => db.prepare('SELECT COUNT(*) n FROM audit_logs WHERE action = ?').get(action).n;

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now(); const DAY = 86400000;
  const SE1 = users.rajesh; const SE2 = add('Second Engineer', 'se2@dd.test', db.prepare('SELECT tier FROM users WHERE id = ?').get(SE1).tier);
  const IS = add('Inside Sample', 'is@dd.test', 'inside_sales', { scope: 'state' });
  const SUP = add('Desk Sample', 'sup@dd.test', 'support', { scope: 'state' }); const SM = add('Service Boss', 'sm@dd.test', 'service_manager', { scope: 'state' });
  const AMC = add('Amc Sample', 'amc@dd.test', 'amc_coordinator', { scope: 'state' }); const STO = add('Stores Sample', 'sto@dd.test', 'purchase_stores', { scope: 'all_india' });
  const SH = add('State Boss', 'sh@dd.test', 'state_head', { scope: 'state' }); const IT = add('IT Sample', 'it@dd.test', 'crm_admin', { scope: 'all_india' });
  const ACC = add('Accounts Sample', 'acc@dd.test', 'accounts', { scope: 'all_india' }); const SA = users.admin;
  const cov = require('../services/sales-engineer-coverage');
  for (const id of [SE1, SE2]) cov.validateAndSave(id, { states: [{ state: 'Karnataka', all_cities: true }], product_families: [], all_products: true });
  tb.checkInToday(db, [SE1, SE2, IS]); // Inside Sales acts only while Active (11 Dec 2026 rule)
  const D = db.prepare("INSERT INTO dealers (id, name, type, status, state, assigned_sales_rep_id, created_at) VALUES (?,?,'dealer','active','Karnataka',?,?)");
  D.run('DLR-DA', 'Decision Alpha Dealers', SE2, now); D.run('DLR-DB', 'Decision Beta Dealers', SE2, now);
  const A = add('Alpha Login', 'a@dd.test', 'dealer', { dealer: 'DLR-DA' }); const B = add('Beta Login', 'b@dd.test', 'dealer', { dealer: 'DLR-DB' });
  require('../services/dealer-portal').ensureSchema();
  const L = db.prepare("INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, owner_id, dealer_id, created_at, assigned_at) VALUES (?,?,?,?,'Karnataka','Mysuru','Karnataka','Dealer / Distributor',?,?,?,'DLR-DA',?,?)");
  const E = db.prepare('INSERT INTO dealer_enquiry_details (lead_id, dealer_id, product_category, machine_type, description, registered_by, created_at) VALUES (?,?,?,?,?,?,?)');
  L.run('ENQ-R1', 'Ravi Return', 'Return Foods', '9811500001', 'VFFS', 'won', SE1, now - 60 * DAY, now - 60 * DAY); E.run('ENQ-R1', 'DLR-DA', 'VFFS', 'VFFS', 'First machine', A, now - 60 * DAY);
  L.run('ENQ-R2', 'Mala Return', 'Return Masala', '9811500002', 'VFFS', 'quoted', SE1, now - 5 * DAY, now - 5 * DAY); E.run('ENQ-R2', 'DLR-DA', 'VFFS', 'VFFS', 'Pouch line', A, now - 5 * DAY);
  L.run('ENQ-R3', 'Gopal Return', 'Return Grains', '9811500003', 'VFFS', 'lost', SE1, now - 90 * DAY, now - 90 * DAY); E.run('ENQ-R3', 'DLR-DA', 'VFFS', 'VFFS', 'Lost earlier', A, now - 90 * DAY);
  db.prepare("INSERT INTO orders (id, lead_id, item, amount, total_amount, order_date, confirmation_status, confirmed_at) VALUES ('ORD-R1','ENQ-R1','VFFS Machine','500000',590000,?,'confirmed',?)").run(now - 50 * DAY, now - 50 * DAY);
  L.run('ENQ-X1', 'Direct One', 'Direct Pickles', '9811500009', 'VFFS', 'assigned', SE1, now - 3 * DAY, now - 3 * DAY); db.prepare("UPDATE leads SET dealer_id = NULL, source = 'Phone Call' WHERE id = 'ENQ-X1'").run();
  L.run('ENQ-X2', 'Direct Two', 'Direct Papads', '9811500010', 'VFFS', 'assigned', SE1, now - 3 * DAY, now - 3 * DAY); db.prepare("UPDATE leads SET dealer_id = NULL, source = 'Phone Call' WHERE id = 'ENQ-X2'").run();
  server = await tb.startTestServer({ timeoutMs: 120000, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });

  // ---------------- D-1 returning customers
  const base = { name: 'Ravi Return', company: 'Return Foods', phone: '9811500001', city: 'Mysuru', state: 'Karnataka', product_category: 'Band Sealer', description: 'Needs a band sealer for the new carton line', quantity: 1 };
  const before = leadCount();
  const chk = await call('POST', '/dealer-portal/enquiries/check', A, base);
  const ask = await call('POST', '/dealer-portal/enquiries', A, base);
  check('D-1: a returning customer is recognised (check + register say "earlier enquiry ENQ-R1"); nothing is created until the dealer confirms a new requirement',
    chk.status === 200 && chk.body.returning_customer && chk.body.returning_customer.previous_enquiry === 'ENQ-R1' && ask.status === 409 && ask.body.code === 'RETURNING_CUSTOMER' && ask.body.previous_enquiry === 'ENQ-R1' && ask.body.reason_required === false && leadCount() === before,
    `${chk.status} ${JSON.stringify(chk.body.returning_customer)} ${ask.status} ${ask.body.code}`);
  const forged = await call('POST', '/dealer-portal/enquiries', A, { ...base, allow_duplicate: true, force_new: true });
  check('D-1: allow_duplicate / force_new in the request body change nothing (still asks to confirm)', forged.status === 409 && forged.body.code === 'RETURNING_CUSTOMER' && leadCount() === before, `${forged.status} ${forged.body.code}`);
  const nr = await call('POST', '/dealer-portal/enquiries', A, { ...base, new_requirement: true }); const N1 = nr.body.id;
  const n1 = N1 ? db.prepare('SELECT * FROM leads WHERE id = ?').get(N1) : {}; const d1 = N1 ? db.prepare('SELECT * FROM dealer_enquiry_details WHERE lead_id = ?').get(N1) : {};
  check('D-1: a different machine for a returning customer becomes a NEW enquiry with dealer credit, linked to the earlier one; the earlier enquiry is untouched',
    nr.status === 201 && /^ENQ-/.test(N1) && N1 !== 'ENQ-R1' && n1.dealer_id === 'DLR-DA' && d1.previous_lead_id === 'ENQ-R1' && leadCount() === before + 1 && db.prepare("SELECT status FROM leads WHERE id = 'ENQ-R1'").get().status === 'won' && audits('dealer_returning_customer_enquiry') === 1,
    `${nr.status} ${N1} ${n1.dealer_id} ${d1 && d1.previous_lead_id}`);
  const hist = N1 ? db.prepare('SELECT * FROM assignment_history WHERE lead_id = ? ORDER BY id DESC LIMIT 1').get(N1) : null;
  check('D-1: the previous Sales Engineer (eligible and available) gets it ahead of the dealer\'s representative, with the reason recorded',
    Number(n1.owner_id) === Number(SE1) && /previous Sales Engineer/i.test(JSON.stringify(hist || {})), `${n1.owner_id} vs SE1 ${SE1}; ${JSON.stringify(hist || {}).slice(0, 200)}`);
  const again = await call('POST', '/dealer-portal/enquiries', A, { ...base, new_requirement: true });
  check('D-1: the same customer + machine again within the guard time is an accidental double entry: refused with the reference, nothing created',
    again.status === 409 && again.body.code === 'DUPLICATE_SUBMISSION' && again.body.your_enquiry === N1 && leadCount() === before + 1, `${again.status} ${again.body.code} ${again.body.your_enquiry}`);

  const same = { name: 'Mala Return', company: 'Return Masala', phone: '9811500002', city: 'Mysuru', state: 'Karnataka', product_category: 'VFFS', description: 'Second pouch packing line', quantity: 1 };
  const s0 = await call('POST', '/dealer-portal/enquiries', A, same);
  const s1 = await call('POST', '/dealer-portal/enquiries', A, { ...same, new_requirement: true, repeat_reason: 'short' });
  check('D-1: the same machine while the earlier enquiry is open asks for a reason (at least 10 characters) before anything is created',
    s0.status === 409 && s0.body.code === 'RETURNING_CUSTOMER' && s0.body.reason_required === true && s0.body.same_machine_open === 'ENQ-R2' && s1.status === 400 && s1.body.code === 'REPEAT_REASON_REQUIRED' && leadCount() === before + 1,
    `${s0.status} ${s0.body.code} ${s0.body.reason_required} ${s1.status} ${s1.body.code}`);
  const s2 = await call('POST', '/dealer-portal/enquiries', A, { ...same, new_requirement: true, repeat_reason: 'Second machine for the new Mysuru plant' }); const N2 = s2.body.id;
  const n2 = N2 ? db.prepare('SELECT * FROM leads WHERE id = ?').get(N2) : {}; const d2 = N2 ? db.prepare('SELECT * FROM dealer_enquiry_details WHERE lead_id = ?').get(N2) : {};
  const isNote = db.prepare("SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND (title LIKE 'Possible duplicate to review%' OR message LIKE '%Returning customer%')").get(IS).n;
  check('D-1: with a reason it is a NEW enquiry (dealer credit, reason kept, linked to ENQ-R2), held for Inside Sales duplicate verification, not auto-assigned',
    s2.status === 201 && n2.dealer_id === 'DLR-DA' && d2.previous_lead_id === 'ENQ-R2' && /new Mysuru plant/.test(d2.repeat_reason || '') && Number(n2.duplicate_hold) === 1 && !n2.owner_id && isNote >= 1,
    `${s2.status} ${N2} hold=${n2.duplicate_hold} owner=${n2.owner_id} notes=${isNote}`);

  db.prepare("UPDATE users SET availability_status = 'On Break' WHERE id = ?").run(SE1);
  const gone = await call('POST', '/dealer-portal/enquiries', A, { name: 'Gopal Return', company: 'Return Grains', phone: '9811500003', city: 'Mysuru', state: 'Karnataka', product_category: 'Cup Filling', description: 'Cup filling machine for curd', quantity: 1, new_requirement: true });
  const n3 = gone.body.id ? db.prepare('SELECT * FROM leads WHERE id = ?').get(gone.body.id) : {};
  const h3 = gone.body.id ? db.prepare('SELECT * FROM assignment_history WHERE lead_id = ? ORDER BY id DESC LIMIT 1').get(gone.body.id) : null;
  check('D-1: when the previous Sales Engineer is not available the normal rule assigns it (dealer\'s representative) and says why',
    gone.status === 201 && Number(n3.owner_id) === Number(SE2) && /previous Sales Engineer not eligible or not available/i.test(JSON.stringify(h3 || {})), `${gone.status} owner=${n3.owner_id} ${JSON.stringify(h3 || {}).slice(0, 200)}`);
  db.prepare("UPDATE users SET availability_status = 'Active' WHERE id = ?").run(SE1);

  const other = await call('POST', '/dealer-portal/enquiries', B, base);
  check('D-1: another dealer registering the same customer is NOT told about dealer A\'s enquiry (normal possible-duplicate check, no id or owner)',
    other.status === 409 && other.body.code === 'POSSIBLE_DUPLICATE' && !/ENQ-R1|Rajesh|DLR-DA|Decision Alpha/i.test(JSON.stringify(other.body)), JSON.stringify(other.body).slice(0, 200));
  const vA = await call('GET', `/dealer-portal/enquiries/${N1}`, A); const vB = await call('GET', `/dealer-portal/enquiries/${N1}`, B);
  check('D-1: the new enquiry is in dealer A\'s list with its own history; dealer B cannot open it', vA.status === 200 && vB.status === 404, `${vA.status} ${vB.status}`);

  // ---------------- D-2 who answers dealer messages
  const notesFor = (uid, like) => db.prepare('SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND (title LIKE ? OR message LIKE ?)').get(uid, like, like).n;
  const m1 = await call('POST', '/dealer-portal/messages', A, { entity_type: 'enquiry', entity_id: 'ENQ-R2', kind: 'update_request', body: 'Any update on the pouch line quotation?' });
  const M1 = m1.body.id;
  const seList = await call('GET', '/dealer-admin/messages', SE1); const supList = await call('GET', '/dealer-admin/messages', SUP);
  check('D-2: a sales message reaches the enquiry\'s Sales Engineer (bell + Messages list); the service desk does not see it',
    m1.status === 201 && notesFor(SE1, '%pouch line%') >= 1 && (seList.body.rows || []).some((m) => m.id === M1) && supList.status === 200 && !(supList.body.rows || []).some((m) => m.id === M1),
    `${m1.status} se=${(seList.body.rows || []).length} sup=${(supList.body.rows || []).length}`);
  const supRep = await call('POST', '/dealer-admin/messages', SUP, { parent_id: M1, body: 'Not ours' });
  const seRep = await call('POST', '/dealer-admin/messages', SE1, { parent_id: M1, body: 'Quotation goes out tomorrow morning' });
  const seAgain = await call('POST', '/dealer-admin/messages', SE1, { parent_id: M1, body: 'Again' });
  const seAsk = await call('POST', '/dealer-admin/messages', SE1, { dealer_id: 'DLR-DA', entity_type: 'general', body: 'Send me your stock list', kind: 'info_request' });
  check('D-2: the Sales Engineer answers it (dealer told, message closed); another team is refused and audited; no second answer; asking a dealer for information stays with managers',
    supRep.status === 403 && supRep.body.code === 'DEALER_MESSAGE_NOT_YOURS' && seRep.status === 201 && db.prepare('SELECT status FROM dealer_messages WHERE id = ?').get(M1).status === 'answered'
    && notesFor(A, 'Reply from Technopac%') >= 1 && seAgain.status === 409 && seAsk.status === 403 && audits('dealer_message_reply_refused') === 1,
    `${supRep.status} ${seRep.status} ${seAgain.status} ${seAsk.status}`);
  const mA = await call('POST', '/dealer-portal/messages', A, { entity_type: 'order', entity_id: 'ORD-R1', kind: 'message', topic: 'amc', body: 'Customer wants an AMC quote for this machine' });
  const mS = await call('POST', '/dealer-portal/messages', A, { entity_type: 'order', entity_id: 'ORD-R1', kind: 'message', topic: 'service', body: 'Sealing jaw is noisy, please check' });
  const mP = await call('POST', '/dealer-portal/messages', A, { entity_type: 'order', entity_id: 'ORD-R1', kind: 'message', topic: 'spares', body: 'Need two spare cutter blades' });
  const seAmc = await call('POST', '/dealer-admin/messages', SE1, { parent_id: mA.body.id, body: 'x1' });
  const amcRep = await call('POST', '/dealer-admin/messages', AMC, { parent_id: mA.body.id, body: 'AMC proposal will follow' });
  const supRep2 = await call('POST', '/dealer-admin/messages', SUP, { parent_id: mS.body.id, body: 'Engineer visit on Monday' });
  const stoRep = await call('POST', '/dealer-admin/messages', STO, { parent_id: mP.body.id, body: 'Blades in stock' });
  check('D-2: AMC, service and spare parts questions on an order go to the AMC coordinator, the service desk and Stores (told and answer); the Sales Engineer cannot answer the AMC one',
    mA.status === 201 && notesFor(AMC, '%AMC quote%') >= 1 && notesFor(SUP, '%Sealing jaw%') >= 1 && notesFor(STO, '%cutter blades%') >= 1 && seAmc.status === 403 && amcRep.status === 201 && supRep2.status === 201 && stoRep.status === 201,
    `amc=${notesFor(AMC, '%AMC quote%')} sup=${notesFor(SUP, '%Sealing jaw%')} sto=${notesFor(STO, '%cutter blades%')} se=${seAmc.status} ${amcRep.status} ${supRep2.status} ${stoRep.status}`);
  const seOv = await call('GET', '/dealer-admin/overview', SE1); const seClaims = await call('GET', '/dealer-admin/claims', SE1); const seDealer = await call('GET', '/dealer-admin/dealers/DLR-DA', SE1);
  check('D-2: the Sales Engineer gets the Messages tab only - no dealer list, performance, duplicate checks or dealer pages',
    seOv.status === 200 && seOv.body.can.answer === true && seOv.body.can.manage === false && seOv.body.dealers.length === 0 && seClaims.status === 403 && seDealer.status === 403, `${seOv.status} ${JSON.stringify(seOv.body.can)} ${seClaims.status} ${seDealer.status}`);
  const itPaths = await Promise.all(['/dealer-admin/overview', '/dealer-admin/messages', '/dealer-admin/claims', '/dealer-admin/profile-requests', '/dealer-admin/dealers/DLR-DA'].map((p) => call('GET', p, IT)));
  const itReply = await call('POST', '/dealer-admin/messages', IT, { parent_id: mA.body.id, body: 'x' }); const accMsgs = await call('GET', '/dealer-admin/messages', ACC);
  check('D-2/D-6: the IT Administrator has no dealer conversations, duplicate checks, profile changes or dealer pages (403); Accounts sees only messages routed to it (none here)',
    itPaths.every((r) => r.status === 403) && itReply.status === 403 && accMsgs.status === 200 && !(accMsgs.body.rows || []).length, itPaths.map((r) => r.status).join() + ` ${itReply.status} ${accMsgs.status} ${(accMsgs.body.rows || []).length}`);

  // ---------------- D-3 duplicate checks: Inside Sales routine, State Head disputes
  const regB = (o) => call('POST', '/dealer-portal/enquiries', B, { city: 'Mysuru', state: 'Karnataka', product_category: 'VFFS', description: 'Pouch packing machine needed', quantity: 1, confirm_duplicate: true, ...o });
  const cDisp = await regB({ name: 'Ravi Return', company: 'Return Foods', phone: '9811500001' });
  const cR1 = await regB({ name: 'Direct One', company: 'Direct Pickles', phone: '9811500009' });
  const cR2 = await regB({ name: 'Direct Two', company: 'Direct Papads', phone: '9811500010' });
  const st = (id) => db.prepare('SELECT * FROM dealer_enquiry_claims WHERE id = ?').get(id) || {};
  const bView = await call('GET', `/dealer-portal/enquiries/${cDisp.body.id}`, B);
  check('D-3: a customer another dealer already registered is a dispute for the State Head at once (State Head told); the dealer only sees "Duplicate check"; a direct customer waits for Inside Sales',
    cDisp.status === 201 && st(cDisp.body.id).status === 'disputed' && notesFor(SH, 'Dealer ownership dispute%') >= 1 && bView.body.status === 'pending' && !/disput|Return Foods.*another|DLR-DA/i.test(JSON.stringify(bView.body).replace(/"Return Foods"/g, '')) && st(cR1.body.id).status === 'pending',
    `${cDisp.status} ${st(cDisp.body.id).status} sh=${notesFor(SH, 'Dealer ownership dispute%')} view=${bView.body.status} ${st(cR1.body.id).status}`);
  const isList = await call('GET', '/dealer-admin/claims', IS); const rowOf = (r, id) => (r.body.rows || []).find((c) => c.id === id) || {};
  const isDisp = await call('POST', `/dealer-admin/claims/${cDisp.body.id}/decide`, IS, { decision: 'accept', note: 'Looks fine' });
  const isAcc = await call('POST', `/dealer-admin/claims/${cR1.body.id}/decide`, IS, { decision: 'accept', note: 'Same customer, linked to your dealership' });
  check('D-3: Inside Sales sees the checks of its state, accepts a routine one (enquiry linked to the dealer) but cannot decide a dispute',
    isList.status === 200 && JSON.stringify(rowOf(isList, cR1.body.id).can) === JSON.stringify(['accept', 'reject', 'escalate']) && rowOf(isList, cDisp.body.id).can.length === 0
    && isDisp.status === 403 && isDisp.body.code === 'DISPUTE_STATE_HEAD' && isAcc.status === 200 && st(cR1.body.id).status === 'accepted' && db.prepare("SELECT dealer_id FROM leads WHERE id = 'ENQ-X1'").get().dealer_id === 'DLR-DB',
    `${isList.status} ${JSON.stringify(rowOf(isList, cR1.body.id).can)} ${isDisp.status} ${isAcc.status} ${st(cR1.body.id).status}`);
  const escNo = await call('POST', `/dealer-admin/claims/${cR2.body.id}/decide`, IS, { decision: 'escalate', note: '' });
  const esc = await call('POST', `/dealer-admin/claims/${cR2.body.id}/decide`, IS, { decision: 'escalate', note: 'Our engineer met this customer first through a trade fair' });
  check('D-3: Inside Sales escalates a doubtful one with a reason (required): it becomes a dispute and the State Head is told',
    escNo.status === 400 && esc.status === 200 && st(cR2.body.id).status === 'disputed' && Number(st(cR2.body.id).escalated_by) === Number(IS) && notesFor(SH, '%trade fair%') >= 1 && audits('dealer_claim_escalated') === 1,
    `${escNo.status} ${esc.status} ${st(cR2.body.id).status}`);
  const shList = await call('GET', '/dealer-admin/claims', SH);
  const shA = await call('POST', `/dealer-admin/claims/${cDisp.body.id}/decide`, SH, { decision: 'accept', note: 'Both dealers worked this customer; shared with dealer B' });
  const shR = await call('POST', `/dealer-admin/claims/${cR2.body.id}/decide`, SH, { decision: 'reject', note: 'The enquiry stays with Technopac direct sales' });
  check('D-3: the State Head sees only the disputes and decides them (accept shares the enquiry, reject keeps it); the dealer is told',
    shList.status === 200 && (shList.body.rows || []).length === 2 && shA.status === 200 && st(cDisp.body.id).status === 'accepted' && !!db.prepare("SELECT 1 FROM dealer_shares WHERE dealer_id = 'DLR-DB' AND lead_id = 'ENQ-R1'").get()
    && shR.status === 200 && st(cR2.body.id).status === 'rejected' && notesFor(B, '%stays with Technopac%') >= 1,
    `${shList.status} n=${(shList.body.rows || []).length} ${shA.status} ${shR.status}`);

  // ---------------- D-4 reminders and escalation (working days, once each, stop when resolved)
  const fu = require('../services/dealer-portal');
  const bad = await call('PUT', '/dealer-admin/settings', SA, { rules: { remind_after_working_days: 3, escalate_after_working_days: 2 }, reason: 'Test: reminder timings' });
  check('D-4: the Super Admin sets the timings; an escalation not after the reminder is corrected (reminder 3 -> escalation 4)', bad.status === 200 && bad.body.rules.remind_after_working_days === 3 && bad.body.rules.escalate_after_working_days === 4, JSON.stringify(bad.body.rules));
  await call('PUT', '/dealer-admin/settings', SA, { rules: { remind_after_working_days: 1, escalate_after_working_days: 2 }, reason: 'Test: reminder timings back' });
  const T = Date.parse('2026-12-14T05:00:00Z'); // a Monday, 10:30 IST
  const mk = db.prepare("INSERT INTO dealer_messages (dealer_id, entity_type, entity_id, kind, body, from_dealer, author_id, status, created_at, topic) VALUES ('DLR-DA','enquiry','ENQ-R2','update_request',?,1,?,'open',?,'sales')");
  const F1 = mk.run('Reminder test: price confirmation needed', A, T).lastInsertRowid; const F2 = mk.run('Reminder test: answered quickly', A, T).lastInsertRowid;
  db.prepare("UPDATE dealer_messages SET status = 'answered' WHERE id = ?").run(F2);
  const rows = (id) => db.prepare("SELECT stage FROM dealer_followups WHERE item_type = 'msg' AND item_id = ? ORDER BY stage").all(String(id)).map((r) => r.stage).join(',');
  const rem = (uid) => db.prepare("SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND title LIKE 'Reminder:%Update requested%'").get(uid).n;
  const escN = (uid) => db.prepare("SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND title LIKE 'Escalation:%Update requested%'").get(uid).n;
  fu.runFollowups(T + 6 * 3600000);
  const early = rows(F1);
  fu.runFollowups(fu.addWorkingDays(T, 1) + 60000); fu.runFollowups(fu.addWorkingDays(T, 1) + 120000);
  const day1 = rows(F1); const se1 = rem(SE1); const sh1 = escN(SH);
  fu.runFollowups(fu.addWorkingDays(T, 2) + 60000); fu.runFollowups(fu.addWorkingDays(T, 2) + 3600000);
  check('D-4: nothing on the same day; ONE reminder to the Sales Engineer after 1 working day; ONE escalation to the State Head after 2; repeated sweeps add nothing',
    early === '' && day1 === 'remind' && se1 === 1 && sh1 === 0 && rows(F1) === 'escalate,remind' && rem(SE1) === 1 && escN(SH) === 1, `early=${early} day1=${day1} se=${se1}/${rem(SE1)} sh=${sh1}/${escN(SH)}`);
  check('D-4: an item answered in time gets no reminder or escalation', rows(F2) === '', rows(F2));
  const sat = Date.parse('2026-12-19T05:00:00Z'); // Saturday 10:30 IST: Sunday is not a working day
  check('D-4: working days skip Sunday (Saturday + 1 working day = Monday)', new Date(fu.addWorkingDays(sat, 1) + 5.5 * 3600000).getUTCDay() === 1, new Date(fu.addWorkingDays(sat, 1)).toISOString());
  await call('PUT', '/dealer-admin/settings', SA, { rules: { reminders_on: false }, reason: 'Test: reminders off' });
  const F3 = mk.run('Reminder test: switched off', A, T).lastInsertRowid; const off = fu.runFollowups(fu.addWorkingDays(T, 3));
  check('D-4: with reminders switched off nothing is sent', off.off === true && rows(F3) === '', JSON.stringify(off));
  await call('PUT', '/dealer-admin/settings', SA, { rules: { reminders_on: true }, reason: 'Test: reminders on' });
  db.prepare("UPDATE dealer_messages SET status = 'answered' WHERE id = ?").run(F3);

  // ---------------- D-6 IT unlocks / resets dealer logins
  db.prepare('UPDATE users SET lockout_until = ?, failed_login_attempts = 4 WHERE id = ?').run(Date.now() + 30 * 60000, A);
  const itList = await call('GET', '/it-admin/dealer-logins', IT); const rowA = (itList.body.rows || []).find((r) => r.id === A) || {};
  const seList2 = await call('GET', '/it-admin/dealer-logins', SE1);
  check('D-6: IT lists dealer logins with technical fields only (locked shown; no enquiries, amounts or messages); a Sales Engineer is refused',
    itList.status === 200 && rowA.locked === true && !/amount|enquir|quotation|price|message/i.test(Object.keys(rowA).join(',')) && seList2.status === 403, `${itList.status} ${Object.keys(rowA).join(',')} ${seList2.status}`);
  const unNo = await call('POST', `/it-admin/dealer-logins/${A}/unlock`, IT, {}); const unSE = await call('POST', `/it-admin/dealer-logins/${SE1}/unlock`, IT, { reason: 'Locked after typos' });
  const un = await call('POST', `/it-admin/dealer-logins/${A}/unlock`, IT, { reason: 'Dealer called: locked after typos' });
  const ua = db.prepare('SELECT lockout_until, failed_login_attempts FROM users WHERE id = ?').get(A);
  check('D-6: unlock needs a reason, works only on dealer logins, clears the lock and is audited with the reason',
    unNo.status === 400 && unSE.status === 404 && un.status === 200 && !ua.lockout_until && Number(ua.failed_login_attempts) === 0 && db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'dealer_login_unlocked' AND details LIKE '%locked after typos%'").get().n === 1,
    `${unNo.status} ${unSE.status} ${un.status} ${JSON.stringify(ua)}`);
  const rs = await call('POST', `/it-admin/dealer-logins/${A}/reset`, IT, { reason: 'Dealer forgot the password' });
  const li = await fetch(`${server.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'a@dd.test', password: rs.body.temporary_password }) });
  const lij = await li.json().catch(() => ({}));
  check('D-6: reset gives a one-time temporary password (must change at sign-in), audited',
    rs.status === 200 && !!rs.body.temporary_password && li.status === 200 && Number(db.prepare('SELECT must_change_password m FROM users WHERE id = ?').get(A).m) === 1 && audits('dealer_login_reset') === 1, `${rs.status} login=${li.status} ${JSON.stringify(lij).slice(0, 80)}`);
  const itSA = await call('POST', '/dealer-admin/dealers/DLR-DA/logins/' + A + '/disable', IT, { reason: 'Trying to disable' });
  check('D-6: creating, disabling or enabling dealer logins stays with the Super Admin (IT refused)', itSA.status === 403, String(itSA.status));

  // ---------------- D-5 development documentation is not deployed
  const docPath = '/docs/TECHNOPAC_CRM_PANEL_DOCUMENTATION/READINESS_TRACKER_2026-12-19.md';
  const here = await raw('GET', docPath, SA);
  prod = await tb.startTestServer({ timeoutMs: 120000, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '', SERVE_INTERNAL_DOCS: '0' } });
  const prodGet = (p, uid) => fetch(`${prod.baseUrl}${p}`, { headers: uid ? { Cookie: `tp_token=${tok(uid)}` } : {}, redirect: 'manual' });
  const offSA = await prodGet(docPath, SA); const offAnon = await prodGet(docPath); const offEnc = await prodGet('/docs/%2e%2e/package.json', SA); const pub = await prodGet('/docs/WEBSITE_DEVELOPER_INTEGRATION_SPECIFICATION.pdf');
  const offBody = await offSA.text();
  const yaml = fs.readFileSync(path.join(__dirname, '..', 'render.yaml'), 'utf8');
  check('D-5: with internal docs off (production) /docs answers 404 even for the Super Admin, nothing leaks; the public website specification stays; the demo build deletes docs/',
    here.status === 200 && offSA.status === 404 && /DOCS_NOT_DEPLOYED/.test(offBody) && offAnon.status === 404 && !/"dependencies"/.test(await offEnc.text()) && pub.status === 200 && /buildCommand:\s*npm ci && rm -rf docs/.test(yaml),
    `dev=${here.status} prod=${offSA.status}/${offAnon.status}/${offEnc.status} public=${pub.status}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (prod) await tb.stopChild(prod.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { /* closed */ }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
