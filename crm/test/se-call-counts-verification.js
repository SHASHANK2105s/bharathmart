'use strict';

// 13 Dec 2026 - SE final corrections D2 (missed first contacts on the engineer's own screens, automatic task, cleared
// only by a real conversation) and D3 (one per-customer call rule for every Sales Engineer screen).
// ISOLATED disposable database, fictional customers, sweep called in-process. No real messages are sent.
const tb = require('./_bootstrap');
tb.setup({ name: 'se-call-counts', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${String(detail).slice(0, 400)}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id=?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
let server;
async function api(method, path, uid, body) {
  const res = await fetch(`${server.baseUrl}/api${path}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text(); let data = null; try { data = JSON.parse(text); } catch (_) { data = text; } return { status: res.status, body: data };
}
const MIN = 60000; const HOUR = 3600000; const DAY = 86400000;
const istDay = (ms) => new Date(ms + 5.5 * HOUR).toISOString().slice(0, 10);
let n = 0;
function addLead(owner, over = {}) {
  n += 1; const id = `ENQ-CC-${String(n).padStart(2, '0')}`; const at = over.assigned_at || Date.now();
  db.prepare(`INSERT INTO leads (id,name,company,phone,source,product,state,city,branch,status,owner_id,assigned_at,sla_hours,sla_deadline,created_at,request_type,disposition,first_contacted_at,callback_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, `Count Buyer ${n}`, `Count Foods ${n}`, over.phone === undefined ? `91000${String(n).padStart(5, '0')}` : over.phone, 'Website', 'Filling Machine',
    'Karnataka', 'Bengaluru', 'Karnataka', over.status || 'assigned', owner, at, 1, at + HOUR, at - MIN, 'sales', over.disposition || null, over.first_contacted_at || null, over.callback_at || null);
  return id;
}
function addTask(leadId, owner, dueMs, type = 'Follow-up Call') {
  const id = db.nextSequentialId ? db.nextSequentialId('tasks', 'TSK-') : `TSK-CC-${Math.random().toString(36).slice(2, 7)}`;
  db.prepare("INSERT INTO tasks (id, lead_id, type, owner_id, due_date, due_at, status, created_at, updated_at) VALUES (?,?,?,?,?,?, 'scheduled', ?, ?)").run(id, leadId, type, owner, istDay(dueMs), dueMs, Date.now(), Date.now());
  return id;
}
const fcTasks = (leadId) => db.prepare("SELECT * FROM tasks WHERE lead_id = ? AND type = 'First Contact Call' ORDER BY created_at").all(leadId);

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const sla = require('../services/lead-first-contact-sla'); sla.ensureSchema();
  const SE = users.seKA; const OTHER = users.rajesh; const SH = users.shKA;
  server = await tb.startTestServer();
  tb.checkInToday(db, [SE, OTHER]);
  const now = Date.now();
  // L1 never called, deadline missed 2 h ago.  L2 called, NOT answered (rnr), call-back tomorrow, deadline missed.
  // L3 spoken to, follow-up later today.        L4 spoken to, follow-up from yesterday (overdue).
  // L5 fresh, assigned just now (deadline ahead). L6 spoken to, wrong number waiting for verification, follow-up today.
  const L1 = addLead(SE, { assigned_at: now - 3 * HOUR });
  const L2 = addLead(SE, { assigned_at: now - 3 * HOUR, disposition: 'rnr', first_contacted_at: now - 2.5 * HOUR, callback_at: now + DAY, status: 'contacted' });
  const L3 = addLead(SE, { status: 'contacted', disposition: 'interested', first_contacted_at: now - DAY, assigned_at: now - 2 * DAY });
  const L4 = addLead(SE, { status: 'contacted', disposition: 'interested', first_contacted_at: now - 3 * DAY, assigned_at: now - 4 * DAY });
  const L5 = addLead(SE, { assigned_at: now - MIN });
  const L6 = addLead(SE, { status: 'contacted', disposition: 'wrong_number', first_contacted_at: now - DAY, assigned_at: now - 2 * DAY });
  db.prepare('UPDATE leads SET first_valid_contact_at = first_contacted_at WHERE id IN (?,?,?)').run(L3, L4, L6);
  const endToday = new Date(`${istDay(now)}T23:00:00+05:30`).getTime();
  addTask(L3, SE, Math.max(now + 10 * MIN, Math.min(endToday, now + HOUR)));
  addTask(L4, SE, now - DAY);
  addTask(L6, SE, Math.min(endToday, now + 30 * MIN));

  // D2: the sweep marks L1 and L2 overdue (unanswered call does not count) and gives the engineer ONE task each.
  const s1 = sla.runSweep(now); const s2 = sla.runSweep(now + MIN);
  check('D2 sweep: L1 (never called) and L2 (unanswered call) are first-contact overdue; L3-L6 are not',
    ['L1', 'L2'].every((k) => db.prepare('SELECT status FROM lead_first_contact_sla_cycles WHERE lead_id = ?').get({ L1, L2 }[k]).status === 'overdue')
      && !db.prepare("SELECT 1 FROM lead_first_contact_sla_cycles WHERE lead_id = ? AND status = 'overdue'").get(L5), JSON.stringify([s1, s2]));
  check('D2 automatic task: one "First Contact Call" task each for L1 and L2 on the engineer, not repeated by a second sweep',
    fcTasks(L1).length === 1 && fcTasks(L2).length === 1 && fcTasks(L1)[0].owner_id === SE && fcTasks(L5).length === 0, JSON.stringify([fcTasks(L1).length, fcTasks(L2).length]));

  // My Day data (server) - the engineer's own list carries the missed first contacts; a State Head sees the same rule.
  const mw = await api('GET', '/leads/my-work', SE);
  const mwIds = (mw.body.first_contact_overdue || []).map((x) => x.lead_id).sort();
  const shMw = await api('GET', '/leads/my-work', SH);
  check('D2 My Day data: the engineer gets L1 and L2 as missed first contacts; the State Head sees the same two',
    JSON.stringify(mwIds) === JSON.stringify([L1, L2].sort()) && [L1, L2].every((id) => (shMw.body.first_contact_overdue || []).some((x) => x.lead_id === id)), `${mwIds} / ${(shMw.body.first_contact_overdue || []).map((x) => x.lead_id)}`);

  // D3: one per-customer rule on the work board (My Day cards and Calls & Follow-ups).
  const wb = await api('GET', '/se-workboard', SE);
  const row = (id) => (wb.body.rows || []).find((r) => r.lead_id === id) || {};
  const c = wb.body.counters || {};
  check('D3 rows: L1, L2, L4 overdue (L2 despite its call-back tomorrow); L3, L5, L6 due today; L2 marked "first contact overdue"',
    row(L1).overdue && row(L2).overdue && row(L4).overdue && row(L2).first_contact_overdue && row(L3).today && row(L5).today && row(L6).today && !row(L3).overdue,
    JSON.stringify([L1, L2, L3, L4, L5, L6].map((id) => [id, row(id).overdue, row(id).today, row(id).due_date])));
  check('D3 counters by customer: overdue 3, due today 3, to call now 6, missed first contacts 2, new enquiries 2',
    c.overdue === 3 && c.calls_today === 3 && c.due_now === 6 && c.first_contact_overdue === 2 && c.new_enquiries === 2, JSON.stringify(c));
  const startCalling = (wb.body.rows || []).filter((r) => (r.overdue || r.today) && !r.cannot_call).map((r) => r.lead_id);
  check('D3 Start calling: 5 customers (the wrong number waiting for verification is left out, with its reason)',
    startCalling.length === 5 && !startCalling.includes(L6) && row(L6).cannot_call === 'number to verify', JSON.stringify(startCalling));
  const tasksDue = db.prepare("SELECT COUNT(*) n FROM tasks WHERE owner_id = ? AND status IN ('open','scheduled','overdue')").get(SE).n;
  check('D3 counters count customers, not tasks (5 open tasks, 6 customers due)', tasksDue === 5 && c.due_now === 6, `tasks=${tasksDue}`);

  // D2 resolution: only a real conversation clears it; an unanswered attempt does not.
  const rnrAgain = await api('POST', `/leads/${L1}/call-log`, SE, { direction: 'Outgoing', disposition: 'rnr', remarks: 'No answer again', callback_at: new Date(now + 2 * HOUR).toISOString() });
  sla.runSweep(now + 2 * MIN);
  // The existing "one open follow-up per customer" rule turns the open task into the call-back; the missed first contact
  // stays on the SLA cycle, so the customer is still shown as "first contact overdue".
  const openL1 = db.prepare("SELECT COUNT(*) n FROM tasks WHERE lead_id = ? AND status IN ('open','scheduled','overdue')").get(L1).n;
  const wbR = await api('GET', '/se-workboard', SE); const rr = (wbR.body.rows || []).find((r) => r.lead_id === L1) || {};
  check('D2 an unanswered call (rnr) does not clear the missed first contact: still overdue, still one open call for the customer',
    rnrAgain.status < 300 && db.prepare('SELECT status FROM lead_first_contact_sla_cycles WHERE lead_id = ?').get(L1).status === 'overdue' && openL1 === 1 && rr.first_contact_overdue === true && rr.overdue === true,
    `${rnrAgain.status} open=${openL1} row=${JSON.stringify(rr).slice(0, 160)}`);
  const ok = await api('POST', `/leads/${L1}/call-log`, SE, { direction: 'Outgoing', disposition: 'interested', next_action: 'Send Product Details', remarks: 'Spoke to the customer' });
  const tAfter = fcTasks(L1)[0] || { status: 'completed' }; // already turned into the call-back above
  sla.runSweep(now + 3 * MIN);
  const wb2 = await api('GET', '/se-workboard', SE);
  const r1 = (wb2.body.rows || []).find((r) => r.lead_id === L1) || {};
  check('D2 a connected call completes the task at once and the sweep closes the SLA (contacted late); L1 is no longer "first contact overdue"',
    ok.status < 300 && tAfter.status === 'completed' && db.prepare('SELECT status FROM lead_first_contact_sla_cycles WHERE lead_id = ? ORDER BY id DESC').get(L1).status === 'contacted_late' && !r1.first_contact_overdue,
    `${ok.status} task=${tAfter.status} row=${JSON.stringify(r1).slice(0, 160)}`);

  // D2 reassignment: the old engineer's task is cancelled; the new engineer starts a fresh cycle.
  db.prepare('UPDATE leads SET owner_id = ?, assigned_at = ?, sla_deadline = ? WHERE id = ?').run(OTHER, now + 4 * MIN, now + 4 * MIN + HOUR, L2); // as the assign route does
  sla.startAssignmentCycle(L2, OTHER, now + 4 * MIN);
  check('D2 reassignment cancels the previous engineer\'s first-contact task (history kept, not deleted)', fcTasks(L2).length === 1 && fcTasks(L2)[0].status === 'cancelled', JSON.stringify(fcTasks(L2).map((t) => t.status)));
  // A missed first contact answered straight away: the connected call itself completes the task.
  const L7 = addLead(SE, { assigned_at: now - 3 * HOUR });
  sla.runSweep(now + 5 * MIN);
  const before7 = fcTasks(L7).map((t) => t.status).join();
  const ok7 = await api('POST', `/leads/${L7}/call-log`, SE, { direction: 'Outgoing', disposition: 'interested', next_action: 'Send Product Details', remarks: 'Spoke to the customer' });
  const after7 = fcTasks(L7)[0] || {};
  check('D2 a connected call completes the "First Contact Call" task itself (outcome recorded)', before7 === 'scheduled' && ok7.status < 300 && after7.status === 'completed' && /Valid customer contact/.test(after7.outcome || ''), `${before7} -> ${after7.status} ${after7.outcome}`);
  const audits = db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'first_contact_task_created'").get().n;
  check('D2 each automatic task is recorded in the audit log', audits === 3, `audits=${audits}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
