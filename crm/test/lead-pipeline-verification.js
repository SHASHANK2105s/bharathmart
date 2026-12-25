'use strict';

/**
 * Sales stage path on the call card (22 Nov 2026), isolated DB / server.
 * The stage is worked out from what happened (never set by hand):
 *   New enquiry -> Contacted (first call) -> Quotation sent (a quotation not in draft) -> Negotiation (lower price
 *   asked / approval / counter-offer / "price too high") -> Won (won quotation or an order) / Lost (closed as lost).
 * Also: a draft quotation does not count as sent; a skipped step is marked; GET /api/leads/:id carries the path.
 */

const tb = require('./_bootstrap');
tb.setup({ name: 'lead-pipeline', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function api(route, uid) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { headers: { Cookie: `tp_token=${tokenFor(uid)}` } });
  let data = null; try { data = await res.json(); } catch (_) { }
  return { status: res.status, body: data };
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const { leadPipeline } = require('../services/lead-pipeline');
  const DAY = 86400000; const now = Date.now();
  const mkLead = (id, extra = {}) => {
    const row = { id, name: `Pipe ${id}`, phone: `97000${String(Math.floor(Math.random() * 1e5)).padStart(5, '0')}`, source: 'Website', product: 'Pouch Packing Machine', state: 'Karnataka', status: 'assigned', owner_id: users.admin, created_at: now - 10 * DAY, ...extra };
    const cols = Object.keys(row);
    db.prepare(`INSERT INTO leads (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(...cols.map((c) => row[c]));
    return db.prepare('SELECT * FROM leads WHERE id = ?').get(id);
  };
  const mkQuote = (id, leadId, extra = {}) => {
    const row = { id, lead_id: leadId, item: 'Pouch Packing Machine', amount: 500000, status: 'sent', approval_status: 'not_required', created_at: now - 3 * DAY, ...extra };
    const cols = Object.keys(row);
    db.prepare(`INSERT INTO quotations (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(...cols.map((c) => row[c]));
  };
  const cur = (id) => leadPipeline(db.prepare('SELECT * FROM leads WHERE id = ?').get(id));
  const states = (p) => p.steps.map((s) => s.state + (s.skipped ? '*' : '')).join(',');

  let p = leadPipeline(mkLead('ENQ-PIPE-1'));
  check('new enquiry: stage New, next step "Call the customer", in it for 10 days', p.current === 'new' && /Call the customer/.test(p.next) && p.days === 10 && states(p) === 'current,todo,todo,todo,todo,todo,todo', JSON.stringify({ c: p.current, d: p.days, s: states(p) }));

  mkLead('ENQ-PIPE-2', { status: 'contacted', first_contacted_at: now - 2 * DAY });
  p = cur('ENQ-PIPE-2');
  check('after the first call: Contacted, dated, next "send the quotation"', p.current === 'contacted' && p.steps[1].at === now - 2 * DAY && /quotation/.test(p.next) && p.days === 2, JSON.stringify({ c: p.current, s: states(p) }));

  mkLead('ENQ-PIPE-3', { status: 'contacted', first_contacted_at: now - 5 * DAY });
  mkQuote('QT-PIPE-3D', 'ENQ-PIPE-3', { status: 'draft' });
  p = cur('ENQ-PIPE-3');
  check('a draft quotation is not "sent": still Contacted', p.current === 'contacted', p.current);
  mkQuote('QT-PIPE-3S', 'ENQ-PIPE-3', { status: 'sent', created_at: now - 1 * DAY });
  p = cur('ENQ-PIPE-3');
  check('quotation sent: stage Quotation sent, "not opened yet", next "Follow up"', p.current === 'quoted' && /1 quotation sent/.test(p.detail) && /Not opened/.test(p.detail) && /Follow up/.test(p.next), JSON.stringify({ c: p.current, d: p.detail }));
  db.prepare("UPDATE quotations SET status = 'viewed' WHERE id = 'QT-PIPE-3S'").run();
  check('the customer opened it: the card says so', /opened it/.test(cur('ENQ-PIPE-3').detail), cur('ENQ-PIPE-3').detail);

  mkLead('ENQ-PIPE-4', { status: 'quoted', first_contacted_at: now - 6 * DAY });
  mkQuote('QT-PIPE-4', 'ENQ-PIPE-4', { approval_status: 'pending', discount_pct: 10 });
  p = cur('ENQ-PIPE-4');
  check('lower price sent for approval: Negotiation', p.current === 'negotiation' && /approval/.test(p.detail) && states(p) === 'done,done,done*,done,current,todo,todo', JSON.stringify({ c: p.current, d: p.detail, s: states(p) }));
  mkLead('ENQ-PIPE-4B', { status: 'quoted', first_contacted_at: now - 6 * DAY });
  mkQuote('QT-PIPE-4B', 'ENQ-PIPE-4B', { customer_response: 'Price too high' });
  check('customer said "price too high": Negotiation', cur('ENQ-PIPE-4B').current === 'negotiation', cur('ENQ-PIPE-4B').current);
  mkLead('ENQ-PIPE-4C', { status: 'quoted', first_contacted_at: now - 6 * DAY });
  mkQuote('QT-PIPE-4C', 'ENQ-PIPE-4C', { customer_response: 'Requested changes' });
  check('customer reply "Requested changes" (what the Customer reply button saves): Negotiation', cur('ENQ-PIPE-4C').current === 'negotiation', cur('ENQ-PIPE-4C').current);

  mkLead('ENQ-PIPE-5', { status: 'won', first_contacted_at: now - 9 * DAY });
  mkQuote('QT-PIPE-5', 'ENQ-PIPE-5', { status: 'won' });
  try { db.prepare("INSERT INTO orders (id, lead_id, quote_id, stage, order_date) VALUES ('ORD-PIPE-5', 'ENQ-PIPE-5', 'QT-PIPE-5', 'Production & Dispatch', ?)").run(now - DAY); } catch (e) { check('setup: order row', false, e.message); }
  p = cur('ENQ-PIPE-5');
  check('won with an order: Won, the order and its stage shown, Negotiation marked skipped, next is collecting the payment', p.current === 'won' && /ORD-PIPE-5: Production & Dispatch/.test(p.detail) && p.steps[4].skipped && p.steps[5].label === 'Won' && p.steps[5].state === 'done' && /Collect/.test(p.next || ''), JSON.stringify({ d: p.detail, s: states(p) }));

  mkLead('ENQ-PIPE-6', { status: 'lost', first_contacted_at: now - 4 * DAY, disposition_updated_at: now - DAY });
  p = leadPipeline(db.prepare("SELECT * FROM leads WHERE id = 'ENQ-PIPE-6'").get(), { lossReason: 'Price too high' });
  check('lost: last step is "Lost" in red with the reason; steps never reached marked skipped', p.current === 'lost' && p.steps[5].label === 'Lost' && p.steps[5].state === 'lost' && /Price too high/.test(p.detail) && p.steps[3].skipped && !p.steps[1].skipped, JSON.stringify({ d: p.detail, s: states(p) }));

  // ---- Site visit step (22 Nov 2026, owner: "what about field visit")
  const ymd = (offsetDays) => new Date(now + 5.5 * 3600000 + offsetDays * DAY).toISOString().slice(0, 10); // India date
  const visit = (id, leadId, extra = {}) => {
    const row = { id, lead_id: leadId, item: 'Pouch Packing Machine', scheduled_date: ymd(3), owner_id: users.admin, status: 'scheduled', visit_type: 'sales_field', created_at: now - DAY, updated_at: now - DAY, ...extra };
    const cols = Object.keys(row);
    db.prepare(`INSERT INTO service_visits (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(...cols.map((c) => row[c]));
  };
  const step = (pp, key) => pp.steps.find((s) => s.key === key);
  mkLead('ENQ-PIPE-V1', { status: 'contacted', first_contacted_at: now - 2 * DAY });
  visit('SV-PIPE-V1', 'ENQ-PIPE-V1');
  p = cur('ENQ-PIPE-V1');
  check('visit booked: stage Site visit ("booked" + date), detail names the visit and the date, next "Visit the customer on …"', p.current === 'visit' && step(p, 'visit').state === 'current' && step(p, 'visit').note === 'booked' && /Visit SV-PIPE-V1 booked for/.test(p.detail) && /^Visit the customer on/.test(p.next) && !p.late,
    JSON.stringify({ c: p.current, d: p.detail, n: p.next, late: p.late }));
  check('the bar has 7 steps: New, Contacted, Site visit, Quoted, Negotiation, Won, Paid', p.steps.map((s) => s.label).join(',') === 'New,Contacted,Site visit,Quoted,Negotiation,Won,Paid', p.steps.map((s) => s.label).join(','));
  db.prepare("UPDATE service_visits SET scheduled_date = ? WHERE id = 'SV-PIPE-V1'").run(ymd(-2));
  p = cur('ENQ-PIPE-V1');
  check('visit date passed, not marked done: "was due … not marked done yet" in orange, next "Mark the visit done or book a new date"', p.current === 'visit' && /was due .*not marked done yet/.test(p.detail) && p.late === true && /Mark the visit done/.test(p.next), JSON.stringify({ d: p.detail, late: p.late }));
  db.prepare("UPDATE service_visits SET status = 'in_progress' WHERE id = 'SV-PIPE-V1'").run();
  check('engineer checked in: "is at the customer now"', /at the customer now/.test(cur('ENQ-PIPE-V1').detail), cur('ENQ-PIPE-V1').detail);
  db.prepare("UPDATE service_visits SET status = 'completed', check_out_at = ? WHERE id = 'SV-PIPE-V1'").run(now - 3600000);
  p = cur('ENQ-PIPE-V1');
  check('visit done: Site visit ticked and dated, next "Send the quotation from what you saw"', p.current === 'visit' && step(p, 'visit').at === now - 3600000 && !step(p, 'visit').note && /what you saw at the visit/.test(p.next) && /done/.test(p.detail), JSON.stringify({ d: p.detail, at: step(p, 'visit').at }));
  mkQuote('QT-PIPE-V1', 'ENQ-PIPE-V1', { created_at: now - 600000 });
  p = cur('ENQ-PIPE-V1');
  check('then the quotation is sent: Quoted, and the visit stays ticked', p.current === 'quoted' && step(p, 'visit').state === 'done' && !step(p, 'visit').skipped, states(p));

  mkLead('ENQ-PIPE-V2', { status: 'quoted', first_contacted_at: now - 6 * DAY });
  mkQuote('QT-PIPE-V2', 'ENQ-PIPE-V2', { customer_response: 'Price too high', created_at: now - 4 * DAY });
  visit('SV-PIPE-V2', 'ENQ-PIPE-V2', { purpose: 'Demo' });
  p = cur('ENQ-PIPE-V2');
  check('visit booked during negotiation (demo): stage stays Negotiation, visit step "booked" (not ticked), detail mentions the visit', p.current === 'negotiation' && step(p, 'visit').state === 'booked' && /visit booked for/.test(p.detail), JSON.stringify({ s: states(p), d: p.detail }));
  check('quotation sent without a visit: the visit step says "not needed"', step(cur('ENQ-PIPE-3'), 'visit').skipped && step(cur('ENQ-PIPE-3'), 'visit').note === 'not needed', JSON.stringify(step(cur('ENQ-PIPE-3'), 'visit')));

  mkLead('ENQ-PIPE-V3', { status: 'contacted', first_contacted_at: now - 2 * DAY });
  visit('SV-PIPE-V3C', 'ENQ-PIPE-V3', { status: 'cancelled' });
  // An AMC service visit: only its amc_id link matters here, so the contract row itself is not created.
  db.pragma('foreign_keys = OFF'); visit('SV-PIPE-V3A', 'ENQ-PIPE-V3', { visit_type: 'service', amc_id: 'AMC-PIPE' }); db.pragma('foreign_keys = ON');
  p = cur('ENQ-PIPE-V3');
  check('a cancelled visit and an after-sales (AMC) visit do not count: still Contacted', p.current === 'contacted' && !step(p, 'visit').at, JSON.stringify({ c: p.current, v: step(p, 'visit') }));

  mkLead('ENQ-PIPE-V4', { status: 'contacted', first_contacted_at: now - 2 * DAY, disposition: 'rnr' });
  visit('SV-PIPE-V4', 'ENQ-PIPE-V4', { visit_type: 'service', created_at: now - 3 * DAY });
  p = cur('ENQ-PIPE-V4');
  check('an engineer visit booked for the enquiry counts; a booked visit means the customer was reached (not "never answered")', p.current === 'visit' && step(p, 'contacted').state === 'done' && step(p, 'contacted').at === now - 3 * DAY, JSON.stringify({ c: p.current, s: states(p), at: step(p, 'contacted').at }));
  check('days in the Site visit stage count from the booking, not the future visit date', p.days === 3, String(p.days));

  // ---- Paid step (22 Nov 2026, owner: "where is the option to mark payment done")
  db.pragma('foreign_keys = OFF');
  const mkOrder = (id, leadId, extra = {}) => {
    const row = { id, lead_id: leadId, stage: 'Order Received', payment_status: 'pending', total_amount: 590000, order_date: now - DAY, ...extra };
    const cols = Object.keys(row);
    db.prepare(`INSERT INTO orders (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(...cols.map((c) => row[c]));
  };
  const payIn = (orderId, amount, t) => db.prepare("INSERT INTO order_payments (order_id, amount, type, created_at, payment_date, payment_method, reference_number, tally_exported) VALUES (?, ?, 'payment', ?, ?, 'NEFT', ?, 0)").run(orderId, amount, t, t, `UTR-${orderId}-${amount}`);
  mkLead('ENQ-PIPE-P1', { status: 'won', first_contacted_at: now - 9 * DAY });
  mkQuote('QT-PIPE-P1', 'ENQ-PIPE-P1', { status: 'won' });
  mkOrder('ORD-PIPE-P1', 'ENQ-PIPE-P1');
  p = cur('ENQ-PIPE-P1');
  check('won, nothing paid: 7 steps, Won ticked, Paid is the current step "₹5.9 L due"; next "Collect ₹5,90,000 … Record payment"', p.steps.length === 7 && step(p, 'closed').state === 'done' && step(p, 'paid').state === 'current' && step(p, 'paid').note === '₹5.9 L due' && /Collect ₹5,90,000/.test(p.next) && /Record payment/.test(p.next) && p.payment && p.payment.orders[0].id === 'ORD-PIPE-P1',
    JSON.stringify({ s: states(p), n: step(p, 'paid').note, next: p.next }));
  payIn('ORD-PIPE-P1', 200000, now - 3 * DAY);
  p = cur('ENQ-PIPE-P1');
  check('advance received: Paid shows what is left, "₹3.9 L due", detail "₹2,00,000 of ₹5,90,000 received", collect the rest', step(p, 'paid').note === '₹3.9 L due' && /₹2,00,000 of ₹5,90,000 received/.test(p.detail) && /Collect ₹3,90,000/.test(p.next), JSON.stringify({ n: step(p, 'paid').note, d: p.detail, next: p.next }));
  try {
    require('../services/collections').ensureSchema();
    db.prepare("INSERT INTO payment_reports (order_id, amount, payment_date, payment_method, reference_number, status, reported_by, reported_at) VALUES ('ORD-PIPE-P1', 390000, ?, 'NEFT', 'UTR-REPORTED-1', 'pending', ?, ?)").run(now - DAY, users.admin, now - DAY);
  } catch (e) { check('setup: payment report', false, e.message); }
  p = cur('ENQ-PIPE-P1');
  check('salesman recorded the rest: "waiting for the Accounts check", next says Accounts is checking (not "collect")', /₹3,90,000 waiting for the Accounts check/.test(p.detail) && /Accounts is checking/.test(p.next) && step(p, 'paid').state === 'current', JSON.stringify({ d: p.detail, next: p.next }));
  db.prepare("UPDATE payment_reports SET status = 'verified' WHERE order_id = 'ORD-PIPE-P1'").run();
  payIn('ORD-PIPE-P1', 390000, now - 3600000);
  p = cur('ENQ-PIPE-P1');
  check('Accounts verified it: fully paid, stage "Paid", Paid ticked and dated, no next step', p.current === 'paid' && p.stage_name === 'Paid' && step(p, 'paid').state === 'done' && step(p, 'paid').at === now - 3600000 && !p.next && /Fully paid/.test(p.detail), JSON.stringify({ c: p.current, s: states(p), d: p.detail }));
  mkLead('ENQ-PIPE-P2', { status: 'won', first_contacted_at: now - 9 * DAY });
  mkOrder('ORD-PIPE-P2', 'ENQ-PIPE-P2', { payment_status: 'received', total_amount: 300000, updated_at: now - 2 * DAY });
  // 23 Nov 2026: same rule as Orders & payments (18 Nov): paid = payment entries; an old stored "received" flag alone is not paid.
  check('an old "received" flag without payment entries is NOT paid (card and Orders page agree)', cur('ENQ-PIPE-P2').current === 'won' && cur('ENQ-PIPE-P2').steps.find((x) => x.key === 'paid').state === 'current', cur('ENQ-PIPE-P2').current);
  db.pragma('foreign_keys = ON');
  check('lost enquiry: no Paid step (6 steps, ends with Lost)', cur('ENQ-PIPE-6').steps.length === 6 && cur('ENQ-PIPE-6').steps[5].label === 'Lost', cur('ENQ-PIPE-6').steps.map((s) => s.label).join(','));
  check('open enquiry: Paid is the last, not-yet step', step(cur('ENQ-PIPE-3'), 'paid').state === 'todo' && cur('ENQ-PIPE-3').steps.length === 7, states(cur('ENQ-PIPE-3')));

  // ---- Dates and edge cases (audit of every enquiry, 22 Nov 2026)
  const call = (leadId, disposition, t) => db.prepare("INSERT INTO lead_actions (lead_id, user_id, type, notes, created_at, disposition) VALUES (?, ?, 'call', '', ?, ?)").run(leadId, users.admin, t, disposition);
  mkLead('ENQ-PIPE-7', { status: 'contacted', first_contacted_at: now - 3 * DAY, disposition: 'rnr', no_connect_count: 3 });
  call('ENQ-PIPE-7', 'rnr', now - 3 * DAY); call('ENQ-PIPE-7', 'switched_off', now - 2 * DAY); call('ENQ-PIPE-7', 'rnr', now - DAY);
  p = cur('ENQ-PIPE-7');
  check('never answered (status says "contacted"): stays New enquiry, "Called 3 times, not answered yet (last: RNR)", next "Try again"', p.current === 'new' && /Called 3 times, not answered yet \(last: RNR\)/.test(p.detail) && /Try again/.test(p.next), JSON.stringify({ c: p.current, d: p.detail }));
  call('ENQ-PIPE-7', 'interested', now - 3600000);
  p = cur('ENQ-PIPE-7');
  check('then the customer answers: Contacted', p.current === 'contacted', p.current);
  mkLead('ENQ-PIPE-8', { status: 'contacted', first_contacted_at: now - 5 * DAY, disposition: 'wrong_number' });
  check('wrong number: next step says Inside Sales is checking it, no calling meanwhile', /Inside Sales is checking the number/.test(cur('ENQ-PIPE-8').next || ''), cur('ENQ-PIPE-8').next);

  mkLead('ENQ-PIPE-9', { status: 'quoted', first_contacted_at: now - 1 * DAY });
  mkQuote('QT-PIPE-9', 'ENQ-PIPE-9', { created_at: now - 4 * DAY });
  p = cur('ENQ-PIPE-9');
  check('first call saved late: Contacted is dated no later than the first quotation sent', p.steps[1].at === now - 4 * DAY && p.steps[1].at <= p.steps[3].at, JSON.stringify(p.steps.map((s) => s.at)));

  mkLead('ENQ-PIPE-10', { status: 'lost', first_contacted_at: now - 8 * DAY, disposition_updated_at: now - 6 * DAY });
  mkQuote('QT-PIPE-10', 'ENQ-PIPE-10', { status: 'rejected', customer_response: 'Price too high', created_at: now - 2 * DAY });
  p = cur('ENQ-PIPE-10');
  check('a revised quotation after the close: Lost is not dated before Negotiation', p.current === 'lost' && p.steps[5].at >= p.steps[4].at, JSON.stringify(p.steps.map((s) => s.at)));

  mkLead('ENQ-PIPE-11', { status: 'quoted', created_at: Math.floor((now - 5 * DAY) / 1000), first_contacted_at: String(now - 4 * DAY) });
  mkQuote('QT-PIPE-11', 'ENQ-PIPE-11', { created_at: now - 3 * DAY });
  p = cur('ENQ-PIPE-11');
  check('dates saved in seconds or as text are read correctly (5 / 4 / 3 days ago)', p.steps[0].at === Math.floor((now - 5 * DAY) / 1000) * 1000 && p.steps[1].at === now - 4 * DAY && p.days === 3, JSON.stringify({ at: p.steps.map((s) => s.at), d: p.days }));

  mkLead('ENQ-PIPE-12', { status: 'contacted', created_at: now - DAY, first_contacted_at: now - 9 * DAY });
  p = cur('ENQ-PIPE-12');
  check('nothing is dated before the enquiry was created', p.steps[1].at >= p.steps[0].at && p.days >= 0, JSON.stringify(p.steps.map((s) => s.at)));

  mkLead('ENQ-PIPE-13', { status: 'quoted', disposition_updated_at: now - 2 * DAY });
  mkQuote('QT-PIPE-13', 'ENQ-PIPE-13', { status: 'draft', created_at: now - 3 * DAY });
  p = cur('ENQ-PIPE-13');
  check('status quoted with only a draft: Quotation sent, dated by when the quotation was made', p.current === 'quoted' && p.steps[3].at === now - 3 * DAY, JSON.stringify({ c: p.current, at: p.steps[3].at }));

  mkLead('ENQ-PIPE-14', { status: 'quoted' });
  mkQuote('QT-PIPE-14', 'ENQ-PIPE-14', { created_at: 0, status: 'sent', customer_response: 'Asked for changes' });
  p = cur('ENQ-PIPE-14');
  check('a quotation with an empty (zero) date does not break the path (Negotiation, no "Infinity")', p.current === 'negotiation' && !JSON.stringify(p).includes('Infinity') && p.days != null && p.days >= 0, JSON.stringify({ c: p.current, d: p.days }));
  check('an enquiry that does not exist returns nothing (no crash)', leadPipeline(null) === null);

  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const r = await api('/leads/ENQ-PIPE-4', users.admin);
  check('GET /api/leads/:id carries the path for the call card', r.status === 200 && r.body.pipeline && r.body.pipeline.current === 'negotiation' && r.body.pipeline.steps.length === 7, `${r.status} ${JSON.stringify(r.body && r.body.pipeline && r.body.pipeline.current)}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
