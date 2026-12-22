'use strict';

/**
 * State Head supervision role (3 Dec 2026, owner's State Head requirements). Isolated DB / server.
 *  - Removed: calling, creating quotations, adding dealers, assigning / reassigning, changing enquiry stages, and any
 *    edit of enquiries / customers / follow-ups (API-enforced: middleware/state-head-readonly.js + the permission matrix).
 *  - Added: monitoring remarks, delayed-enquiry flags, explanation and corrective-action requests to a Branch Head, the
 *    Branch Head's reply, resolve / send back, history and audit (routes/supervision.js); escalation to the Sales Head.
 *  - Branch Performance per branch with its 10 figures; other-state data stays out.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'state-head-supervision', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function call(method, route, uid, body) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await res.json(); } catch (_) { }
  return { status: res.status, body: j || {} };
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now(); const DAY = 86400000;
  const SH = users.shKA; const BH = users.bhKA; const SE = users.seKA; const SA = users.admin;
  const old = now - 20 * DAY;
  const L = db.prepare("INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,assigned_at,created_at) VALUES (?,?,?,?,?,?,?,'Website','Pouch Packing Machine',?,?,?,?)");
  L.run('ENQ-SV-1', 'Delayed Buyer', 'Delayed Foods', '9810000001', 'Karnataka', 'Mysuru', 'Karnataka', 'assigned', SE, old, old);
  L.run('ENQ-SV-2', 'Fresh Buyer', 'Fresh Foods', '9810000002', 'Karnataka', 'Hassan', 'Karnataka', 'contacted', SE, now, now);
  L.run('ENQ-SV-3', 'Grant Buyer', 'Grant Foods', '9810000004', 'Karnataka', 'Udupi', 'Karnataka', 'new', null, now, now);
  L.run('ENQ-SV-TN', 'Other State', 'TN Foods', '9810000003', 'Tamil Nadu', 'Chennai', 'Tamil Nadu', 'assigned', null, now, now);
  db.prepare("INSERT INTO lead_actions (lead_id, user_id, type, notes, created_at) VALUES ('ENQ-SV-2', ?, 'call', 'spoke today', ?)").run(SE, now);
  db.prepare("INSERT INTO orders (id, lead_id, item, amount, stage, order_date, total_amount) VALUES ('ORD-SV-1','ENQ-SV-2','machine','500000','Order Received',?,500000)").run(now);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // ---- removed actions are refused by the server
  const r = {
    call: await call('POST', '/leads/ENQ-SV-1/call-log', SH, { outcome: 'connected' }),
    action: await call('POST', '/leads/ENQ-SV-1/actions', SH, { type: 'call', notes: 'x' }),
    quote: await call('POST', '/quotations', SH, { lead_id: 'ENQ-SV-2', items: [{ product: 'X', qty: 1, unit_price: 1000 }] }),
    dealer: await call('POST', '/dealers', SH, { name: 'SV Dealer', state: 'Karnataka', phone: '9810000009' }),
    assign: await call('POST', '/leads/ENQ-SV-2/assign', SH, { owner_id: SE }),
    reassign: await call('POST', '/state-panel/reassign', SH, { lead_id: 'ENQ-SV-1', owner_id: SE, reason: 'x' }),
    stage: await call('PATCH', '/leads/ENQ-SV-1', SH, { status: 'contacted' }),
    city: await call('POST', '/leads/ENQ-SV-1/city', SH, { city: 'Mandya' }),
    task: await call('POST', '/tasks', SH, { lead_id: 'ENQ-SV-1', type: 'Call', due_date: '2026-12-30' }),
    contact: await call('POST', '/leads/ENQ-SV-1/contacts', SH, { name: 'x', phone: '9810000010' }),
  };
  // 4 Dec 2026: reassigning is back for the State Head (owner's testing sheet: "reassign SE"), and the State Head now has
  // the former Sales Manager rights (quotations create) after the owner's rights swap - the rest stays refused.
  const stillRefused = ['call', 'action', 'dealer', 'stage', 'city', 'task', 'contact'];
  check('removed actions refused: call, call action, dealer, stage, city, follow-up, contact; assign / reassign / quotation now allowed', stillRefused.every((k2) => r[k2].status === 403) && r.assign.status !== 403 && r.reassign.status !== 403 && r.quote.status !== 403, JSON.stringify(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.status]))));
  check('the State Head guard says what to do instead', r.city.body.code === 'state_head_read_only' && /Supervision/.test(r.city.body.error || ''), r.city.body.error);
  const reads = await Promise.all(['/leads/ENQ-SV-1', '/state-head/enquiries', '/state-head/lists/customers', '/state-head/lists/orders', '/state-head/lists/followups', '/quotation-approvals', '/state-head/lists/history'].map((x) => call('GET', x, SH)));
  check('read access kept (enquiry, enquiries, customers, orders, follow-ups, quotations, history)', reads.every((x) => x.status === 200), reads.map((x) => x.status).join(','));
  const seTask = await call('POST', '/tasks', SE, { lead_id: 'ENQ-SV-1', type: 'Call', due_date: '2026-12-30', due_time: '10:00', notes: 'owner follow-up' });
  check('control: the Sales Engineer still schedules a follow-up on their own enquiry', seTask.status !== 403, `${seTask.status} ${seTask.body.error || ''}`);
  db.prepare("UPDATE users SET action_permissions = ? WHERE id = ?").run(JSON.stringify({ lead_assignment: ['V', 'C', 'E', 'A'] }), SH);
  const granted = await call('POST', '/leads/ENQ-SV-3/assign', SH, { owner_id: SE });
  check('a Super Admin grant of lead assignment still passes the guard (configurable exception)', granted.status !== 403, String(granted.status));
  db.prepare('UPDATE users SET action_permissions = NULL WHERE id = ?').run(SH);

  // ---- remarks
  const rm = await call('POST', '/supervision', SH, { kind: 'remark', subject_type: 'enquiry', subject_id: 'ENQ-SV-2', title: 'Remark on fresh enquiry', details: 'Good first call; keep the follow-up tight.' });
  const rmd = await call('GET', `/supervision/${rm.body.id}`, SH);
  const a0 = (rmd.body.activity || [])[0] || {};
  check('monitoring remark: saved as noted with user, date-time, comment', rm.status === 201 && rm.body.status === 'noted' && a0.user_name && a0.created_at && a0.note && a0.status_after === 'noted', JSON.stringify(a0));
  const rmBranch = await call('POST', '/supervision', SH, { kind: 'remark', subject_type: 'branch', branch: 'Karnataka', title: 'Branch remark', details: 'Overdue follow-ups are rising this month.' });
  check('remark about a branch', rmBranch.status === 201, String(rmBranch.status));
  check('audit log: supervision entries', db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action LIKE 'supervision_%'").get().n >= 2);
  const rmReply = await call('POST', `/supervision/${rm.body.id}/respond`, BH, { note: 'trying to reply to a remark' });
  check('a remark needs no reply (nobody can answer it)', [403, 404, 409].includes(rmReply.status), String(rmReply.status));

  // ---- delayed flag
  const dl = await call('GET', '/supervision/delayed', SH);
  const ids = (dl.body.items || []).map((x) => x.id);
  check('delayed enquiries: the 20-day-idle one is listed, the one called today is not, other states never', ids.includes('ENQ-SV-1') && !ids.includes('ENQ-SV-2') && !ids.includes('ENQ-SV-TN'), `${dl.status} [${ids.join(',')}] ${JSON.stringify(dl.body).slice(0, 240)}`);
  const fl = await call('POST', '/supervision', SH, { kind: 'flag', subject_id: 'ENQ-SV-1', assignee_id: BH, title: 'No follow-up for 20 days', details: 'Please make sure the customer is called.' });
  const seNote = db.prepare("SELECT COUNT(*) n FROM notifications WHERE type = 'supervision_request' AND user_id = ?").get(SE).n;
  const bhNote = db.prepare("SELECT COUNT(*) n FROM notifications WHERE type = 'supervision_request' AND user_id = ?").get(BH).n;
  check('flag: the owner and the chosen Branch Head are told', fl.status === 201 && fl.body.sent_to === 2 && seNote >= 1 && bhNote >= 1, `${fl.status} sent_to=${fl.body.sent_to} se=${seNote} bh=${bhNote}`);
  const fl2 = await call('POST', '/supervision', SH, { kind: 'flag', subject_id: 'ENQ-SV-1', title: 'Second flag', details: 'Should be refused while open.' });
  check('flag: not twice while open', fl2.status === 409, String(fl2.status));
  const ownerReply = await call('POST', `/supervision/${fl.body.id}/respond`, SE, { note: 'Called the customer today; demo next week.' });
  check('flag: the enquiry owner can reply', ownerReply.status === 200, String(ownerReply.status));

  // ---- explanation / corrective to the Branch Head
  const ex = await call('POST', '/supervision', SH, { kind: 'explanation', subject_type: 'branch', branch: 'Karnataka', assignee_id: BH, due_date: '2099-01-01', title: 'Explain overdue follow-ups', details: 'Why are follow-ups overdue this week?' });
  const co = await call('POST', '/supervision', SH, { kind: 'corrective', subject_type: 'enquiry', subject_id: 'ENQ-SV-1', assignee_id: BH, title: 'Corrective action', details: 'Make sure this enquiry is called daily.' });
  const noHead = await call('POST', '/supervision', SH, { kind: 'corrective', subject_type: 'other', title: 'No head chosen', details: 'Goes to the Branch Heads of the state.' });
  const past = await call('POST', '/supervision', SH, { kind: 'explanation', subject_type: 'other', assignee_id: BH, due_date: '2020-01-01', title: 'Past date', details: 'Reply-by date in the past.' });
  // 4 Dec 2026 (owner's testing sheet: requests did not reach the Branch Head): without a pick it goes to the Branch Head(s).
  check('explanation / corrective requests: sent to the Branch Head; no pick -> the Branch Heads of the state; no past reply-by date', ex.status === 201 && co.status === 201 && noHead.status === 201 && noHead.body.sent_to >= 1 && past.status === 400, `${ex.status} ${co.status} ${noHead.status} ${past.status}`);
  const inbox = await call('GET', '/supervision?box=incoming&status=open', BH);
  const got = (inbox.body.items || []).map((x) => x.id);
  check('the Branch Head sees both under "Sent to me"', got.includes(ex.body.id) && got.includes(co.body.id), got.join(','));
  const rep = await call('POST', `/supervision/${ex.body.id}/respond`, BH, { note: 'Two engineers on leave; clearing by Friday.' });
  const rep2 = await call('POST', `/supervision/${co.body.id}/respond`, BH, { note: 'Owner now calls daily.' });
  check('the Branch Head replies; the State Head is told', rep.status === 200 && rep2.status === 200 && db.prepare("SELECT COUNT(*) n FROM notifications WHERE type = 'supervision_request' AND user_id = ?").get(SH).n >= 2);
  const stranger = await call('POST', `/supervision/${ex.body.id}/respond`, users.seTN || SA, { note: 'not addressed to me at all' });
  check('someone it was not sent to cannot reply', [403, 404].includes(stranger.status) || stranger.status === 403, String(stranger.status));
  const bhRaise = await call('POST', '/supervision', BH, { kind: 'remark', subject_type: 'other', title: 'BH remark', details: 'Branch Head raises these too now.' });
  const seRaise = await call('POST', '/supervision', SE, { kind: 'remark', subject_type: 'other', title: 'SE remark', details: 'Sales Engineer cannot raise these.' });
  check('the State Head and the Branch Head raise supervision records; a Sales Engineer cannot', bhRaise.status === 201 && seRaise.status === 403, `${bhRaise.status} ${seRaise.status}`);

  // ---- track resolution
  const back = await call('POST', `/supervision/${co.body.id}/reopen`, SH, { note: 'Please confirm after a week of daily calls.' });
  const res1 = await call('POST', `/supervision/${ex.body.id}/resolve`, SH, { note: 'Accepted; review next week.' });
  const bhResolve = await call('POST', `/supervision/${co.body.id}/resolve`, BH, { note: 'Branch Head tries to close it.' });
  const exd = await call('GET', `/supervision/${ex.body.id}`, SH); const cod = await call('GET', `/supervision/${co.body.id}`, SH);
  check('resolve / send back: statuses and full history', back.status === 200 && res1.status === 200 && exd.body.status === 'resolved' && cod.body.status === 'open'
    && exd.body.activity.map((a) => a.action).join('>') === 'created>responded>resolved' && cod.body.activity.map((a) => a.action).join('>') === 'created>responded>sent_back', `${exd.body.status} ${cod.body.status}`);
  check('only the State Head who raised it (or the Super Admin) closes it', bhResolve.status === 403, String(bhResolve.status));
  const list = await call('GET', '/supervision?status=all', SH);
  check('tracking counts', list.status === 200 && list.body.counts.total >= 5 && list.body.counts.resolved >= 1, JSON.stringify(list.body.counts));
  const saList = await call('GET', '/supervision?status=all', SA);
  check('the Super Admin sees every record', saList.status === 200 && saList.body.counts.total === list.body.counts.total, `${saList.body.counts && saList.body.counts.total}`);

  // ---- escalation to the Sales Head
  const esc = await call('POST', '/escalation-requests', SH, { subject_type: 'enquiry', subject_id: 'ENQ-SV-1', title: 'Needs a decision', details: 'Stage looks wrong, needs the Sales Head.', priority: 'high' });
  check('the State Head escalates to the Sales Head (or the Super Admin if none)', esc.status === 201 && esc.body.target === 'sales_head', `${esc.status} ${esc.body.target}`);

  // ---- other state
  const tnSup = await call('POST', '/supervision', SH, { kind: 'remark', subject_type: 'enquiry', subject_id: 'ENQ-SV-TN', title: 'Other state', details: 'Must be refused for another state.' });
  const tnHead = await call('POST', '/supervision', SH, { kind: 'explanation', subject_type: 'other', assignee_id: users.shTN, title: 'Other state head', details: 'Not a Branch Head of Karnataka.' });
  const otherSH = await call('GET', `/supervision/${ex.body.id}`, users.shTN);
  check('other state: enquiry refused, addressee must be a Branch Head of the same state, another state head cannot open it', tnSup.status === 403 && tnHead.status === 403 && otherSH.status === 404, `${tnSup.status} ${tnHead.status} ${otherSH.status}`);

  // ---- Branch Performance per branch
  const dash = await call('GET', '/state-head/dashboard', SH);
  const b = (dash.body.branches || []).find((x) => x.name === 'Karnataka') || {};
  const keys = ['name', 'enquiries', 'pending_enquiries', 'quotations', 'orders', 'sales_achieved', 'sales_target', 'target_pct', 'overdue_followups', 'branch_head'];
  check('Branch Performance: per branch with the 10 figures and the Branch Head', keys.every((k) => k in b) && b.orders === 1 && /Karnataka Branch Head/.test(b.branch_head) && !(dash.body.branches || []).some((x) => /Tamil/.test(x.name)), JSON.stringify(dash.body.branches));
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
