'use strict';

/**
 * Master automation audit (21 Dec 2026). Isolated DB / server, fictional people. No real messages are sent.
 *  E  One shared job engine: counts-only run history (no customer data for IT), async jobs, no overlapping runs,
 *     { success:false } is a failure, catch-up run after start (restart recovery); IT sees every panel's jobs and can
 *     run one again; others cannot.
 *  F  First-contact deadline passed with no call (audit D5, owner rule): the enquiry stays with its engineer, it is marked
 *     overdue, managers get ONE notice with the suggested engineer; moving by itself only when the Super Admin switches it on.
 *  N  Unanswered calls (audit D3, owner rule): no automatic close; a close request for the State Head of the state, who
 *     closes or keeps it open with a reason; other states / roles refused; double decisions refused; 'auto' mode optional.
 *  B  Backups: every copy is checked (a damaged copy is refused), and a second copy goes to BACKUP_MIRROR_DIR when set.
 */
process.env.WA_ACCESS_TOKEN = ''; process.env.SMTP_HOST = '';
const fs = require('fs');
const path = require('path');
const tb = require('./_bootstrap');
tb.setup({ name: 'automation-audit', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${String(detail).slice(0, 400)}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function call(method, route, uid, body, headers = {}) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await res.json(); } catch (_) { }
  return { status: res.status, body: j || {} };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const HOUR = 3600e3;
const row = (id) => db.prepare('SELECT * FROM leads WHERE id = ?').get(id);
const addLead = (id, owner, extra = {}) => db.prepare(`INSERT INTO leads (id, name, company, phone, source, product, state, city, branch, status, owner_id, assigned_at, sla_hours, sla_deadline, created_at)
  VALUES (?, ?, ?, ?, 'Website', 'Filling Machine', 'Karnataka', 'Bengaluru', 'Karnataka', ?, ?, ?, ?, ?, ?)`).run(id, `${id} Buyer`, `${id} Foods`, extra.phone || `98${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`,
  extra.status || 'assigned', owner, extra.assigned_at || Date.now() - 48 * HOUR, extra.sla_hours || null, extra.sla_deadline || null, Date.now() - 49 * HOUR);

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const SA = users.admin; const A = users.rajesh; const B = users.seKA; const SHKA = users.shKA; const SHTN = users.shTN;
  const IT = Number(db.prepare("INSERT INTO users (name,email,password_hash,role,tier,access_scope,is_active,must_change_password,created_at) VALUES ('Demo IT Admin','aa-it@t.test','x','staff','crm_admin','all_india',1,0,?)").run(Date.now()).lastInsertRowid);
  // Only two Karnataka sellers, both with verified coverage and checked in (hand-over and suggestion rules).
  db.prepare("UPDATE users SET is_active = 0 WHERE tier = 'sales_engineer' AND lower(state) = 'karnataka' AND id NOT IN (?, ?)").run(A, B);
  const coverage = require('../services/sales-engineer-coverage');
  [A, B].forEach((id) => coverage.validateAndSave(id, { states: [{ state: 'Karnataka', all_cities: true }], product_families: [], all_products: true }));
  tb.checkInToday(db, [A, B]);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // ---------------------------------------------------------------- E. shared job engine
  const monitor = require('../services/automation-monitor');
  monitor.register('aa_sync', { label: 'Demo sync job', panel: 'aa_demo', intervalMs: HOUR, fn: () => ({ sent: 2, items: [{ customer: 'Demo Customer Ravi', phone: '9800000001' }], status: 'done', note: 'Demo Customer Ravi' }) });
  const r1 = monitor.run('aa_sync', 'manual', SA);
  const run1 = db.prepare("SELECT summary FROM automation_job_runs WHERE job_key = 'aa_sync' ORDER BY id DESC").get();
  check('E1 the run history keeps counts only: no customer names, numbers or notes reach IT', r1.status === 'success' && /"sent":2/.test(run1.summary) && /"items":1/.test(run1.summary) && !/Ravi|9800000001/.test(run1.summary), run1.summary);
  let release; monitor.register('aa_async', { label: 'Demo async job', panel: 'aa_demo', intervalMs: HOUR, fn: () => new Promise((res) => { release = () => res({ sent: 1 }); }) });
  const pA = monitor.run('aa_async', 'manual', SA); const pB = monitor.run('aa_async', 'manual', SA);
  release(); const ra = await pA;
  check('E2 an asynchronous job is awaited and recorded; a second run while it is going is skipped (no double sending)', ra.status === 'success' && pB.status === 'skipped' && db.prepare("SELECT COUNT(*) n FROM automation_job_runs WHERE job_key = 'aa_async'").get().n === 1, JSON.stringify({ ra: ra.status, pB }));
  monitor.register('aa_soft', { label: 'Demo soft failure', panel: 'aa_demo', intervalMs: HOUR, fn: async () => ({ success: false, error: 'Provider not reachable' }) });
  const rs = await monitor.run('aa_soft', 'manual', SA);
  check('E3 a job that reports success:false is recorded as a failure (IT alert counting starts)', rs.status === 'failed' && db.prepare("SELECT consecutive_failures c FROM automation_jobs WHERE key = 'aa_soft'").get().c === 1, JSON.stringify(rs));
  let ran = 0; monitor.register('aa_catchup', { label: 'Demo catch-up', panel: 'aa_demo', intervalMs: HOUR, fn: () => { ran += 1; return { done: 1 }; } });
  monitor.start({ only: ['aa_catchup'], startupDelayMs: 50 });
  await sleep(400);
  const cu = db.prepare("SELECT trigger FROM automation_job_runs WHERE job_key = 'aa_catchup'").all();
  check('E4 after a (re)start every job runs once soon (catch-up of what fell due while down), not only after its full interval', ran === 1 && cu.length === 1 && cu[0].trigger === 'startup', JSON.stringify(cu));
  monitor.stopAll();

  const pl = await call('GET', '/it-admin/automation/panels', IT);
  const v211 = await call('GET', '/it-admin/automation/panels/2-11', IT);
  const v214 = await call('GET', '/it-admin/automation/panels/2-14', IT);
  const keys211 = (v211.body.jobs || []).map((j) => j.key); const keys214 = (v214.body.jobs || []).map((j) => j.key);
  check('E5 IT sees every panel as monitored, with that panel\'s jobs (AMC: payments, renewals, overdue visits; Accounts: collections, finance)',
    pl.status === 200 && pl.body.panels.length >= 18 && pl.body.panels.every((p) => p.monitored) && ['amc_payments', 'amc_reminders', 'visit_overdue'].every((k) => keys211.includes(k)) && ['collections', 'finance'].every((k) => keys214.includes(k)),
    JSON.stringify({ n: pl.body.panels && pl.body.panels.length, keys211, keys214 }));
  const rn = await call('POST', '/it-admin/automation/jobs/amc_expiry/run', IT, {});
  const rnSe = await call('POST', '/it-admin/automation/jobs/amc_expiry/run', A, {});
  const vSe = await call('GET', '/it-admin/automation/panels/2-11', A);
  const saved = db.prepare("SELECT runs, last_success_at FROM automation_jobs WHERE key = 'amc_expiry'").get();
  check('E6 IT runs a job again; the run is stored (survives a restart); a Sales Engineer can neither run nor view', rn.status === 200 && rnSe.status === 403 && vSe.status === 403 && saved.runs >= 1 && !!saved.last_success_at, `${rn.status}/${rnSe.status}/${vSe.status} ${JSON.stringify(saved)}`);

  // ---------------------------------------------------------------- F. first-contact deadline: no automatic move (D5)
  const past = Date.now() - 3 * HOUR;
  addLead('ENQ-AA-F1', B, { assigned_at: past, sla_hours: 1, sla_deadline: past + HOUR });
  const leads = require('../routes/leads');
  leads.runSlaBreachSweep(); leads.runSlaBreachSweep();
  const f1 = row('ENQ-AA-F1');
  const fNotes = db.prepare("SELECT * FROM notifications WHERE lead_id = 'ENQ-AA-F1' AND title LIKE 'Overdue first contact%'").all();
  check('F1 deadline passed with no call: the enquiry stays with its engineer and is marked overdue (no automatic move)', f1.owner_id === B && f1.sla_breached === 1 && !db.prepare("SELECT 1 FROM assignment_history WHERE lead_id = 'ENQ-AA-F1' AND reason = 'sla_breach'").get(), JSON.stringify({ owner: f1.owner_id, breached: f1.sla_breached }));
  check('F2 the State Head gets ONE notice naming the suggested engineer, even after two sweeps', fNotes.filter((x) => x.user_id === SHKA).length === 1 && /Suggested engineer if you decide to move it: Rajesh Kumar/.test(fNotes.find((x) => x.user_id === SHKA).message), JSON.stringify(fNotes.map((x) => [x.user_id, x.message])));
  const cfgBad = await call('PUT', '/first-contact/config', SA, { enabled: true, escalate_on_overdue: true, reminder_minutes_before_deadline: [], auto_move_on_overdue: 'yes', reason: 'Testing the move switch' });
  const cfg0 = (await call('GET', '/first-contact/config', SA)).body.config;
  check('F3 the move switch is a Super Admin setting, off by default, on/off only', cfgBad.status === 400 && cfg0 && cfg0.auto_move_on_overdue === false, `${cfgBad.status} ${cfg0 && cfg0.auto_move_on_overdue}`);
  const cfgOn = await call('PUT', '/first-contact/config', SA, { enabled: true, escalate_on_overdue: true, reminder_minutes_before_deadline: [], auto_move_on_overdue: true, reason: 'Managers agreed to automatic moves' });
  addLead('ENQ-AA-F2', B, { assigned_at: past, sla_hours: 1, sla_deadline: past + HOUR });
  leads.runSlaBreachSweep();
  // 23 Dec 2026 (owner, Inside Sales Batch C): the switch was removed. Switching it on is refused and a late enquiry still
  // stays with its engineer (managers get the overdue notice with the suggested engineer and reassign by hand).
  check('F4 the removed move switch cannot be switched on (400) and the late enquiry stays with its engineer', cfgOn.status === 400 && row('ENQ-AA-F2').owner_id === B && row('ENQ-AA-F2').sla_breached === 1, `${cfgOn.status} owner=${row('ENQ-AA-F2').owner_id}`);
  await call('PUT', '/first-contact/config', SA, { enabled: true, escalate_on_overdue: true, reminder_minutes_before_deadline: [], auto_move_on_overdue: false, reason: 'Back to managers deciding' });

  // ---------------------------------------------------------------- N. unanswered calls: close request (D3)
  let cb = 1;
  const logRnr = (id) => { const owner = row(id).owner_id; return call('POST', `/leads/${id}/call-log`, owner, { direction: 'Outgoing', disposition: 'rnr', callback_at: new Date(Date.now() + (cb++) * HOUR).toISOString() }); };
  const six = async (id) => { const out = []; for (let i = 0; i < 6; i += 1) { const r = await logRnr(id); out.push(r.body && r.body.no_answer); } return out; };
  addLead('ENQ-AA-N1', A, { status: 'contacted' });
  const n1 = await six('ENQ-AA-N1');
  const p1 = row('ENQ-AA-N1');
  check('N1 the 6th unanswered call does not close the enquiry: it raises a close request (recorded)', n1[5] && n1[5].closed === false && n1[5].close_proposed === true && p1.status !== 'lost' && !!p1.close_proposed_at && !!db.prepare("SELECT 1 FROM audit_logs WHERE action = 'lead_close_proposed' AND entity_id = 'ENQ-AA-N1'").get(), JSON.stringify(n1.map((x) => x && [x.count, x.closed, x.close_proposed])));
  check('N2 the Karnataka State Head is told once', db.prepare("SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND lead_id = 'ENQ-AA-N1' AND type = 'lead_close_request'").get(SHKA).n === 1);
  const lKA = await call('GET', '/close-requests', SHKA); const lTN = await call('GET', '/close-requests', SHTN); const lSE = await call('GET', '/close-requests', A);
  check('N3 the list: the Karnataka State Head sees it, the Telangana State Head does not, a Sales Engineer is refused', lKA.status === 200 && lKA.body.requests.some((x) => x.id === 'ENQ-AA-N1') && lTN.status === 200 && !lTN.body.requests.some((x) => x.id === 'ENQ-AA-N1') && lSE.status === 403, `${lKA.status}/${lTN.status}/${lSE.status}`);
  const dTN = await call('POST', '/close-requests/ENQ-AA-N1', SHTN, { decision: 'close', reason: 'Not my state at all' });
  const dNoReason = await call('POST', '/close-requests/ENQ-AA-N1', SHKA, { decision: 'close', reason: 'no' });
  const dSE = await call('POST', '/close-requests/ENQ-AA-N1', A, { decision: 'close', reason: 'I want to close it' });
  check('N4 another state\'s head and the engineer are refused (403); a decision needs a reason (400)', dTN.status === 403 && dSE.status === 403 && dNoReason.status === 400, `${dTN.status}/${dSE.status}/${dNoReason.status}`);
  const keep = await call('POST', '/close-requests/ENQ-AA-N1', SHKA, { decision: 'keep', reason: 'Customer is at a trade fair this week' });
  const k1 = row('ENQ-AA-N1');
  check('N5 Keep open: stays open, the count starts again, the decision is recorded', keep.status === 200 && k1.status !== 'lost' && !k1.close_proposed_at && Number(k1.no_connect_count) === 0 && !!db.prepare("SELECT 1 FROM audit_logs WHERE action = 'lead_close_request_decided' AND entity_id = 'ENQ-AA-N1' AND details LIKE '%trade fair%'").get(), JSON.stringify({ s: k1.status, c: k1.no_connect_count }));
  await six('ENQ-AA-N1');
  const again = row('ENQ-AA-N1');
  const close = await call('POST', '/close-requests/ENQ-AA-N1', SHKA, { decision: 'close', reason: 'Twelve tries over two weeks, no answer' });
  const twice = await call('POST', '/close-requests/ENQ-AA-N1', SA, { decision: 'keep', reason: 'Second decision should fail' });
  const c1 = row('ENQ-AA-N1');
  const openCb = db.prepare("SELECT COUNT(*) n FROM tasks WHERE lead_id = 'ENQ-AA-N1' AND status IN ('open','scheduled','overdue')").get().n;
  check('N6 after another full round a new request comes; Close makes it lost (not reachable), cancels call-backs; a second decision is refused (409)',
    !!again.close_proposed_at && close.status === 200 && c1.status === 'lost' && openCb === 0 && twice.status === 409, `${close.status}/${twice.status} status=${c1.status} open=${openCb}`);
  const modeBad = await call('PATCH', '/settings/assignment-rules', SA, { no_answer_close_mode: 'sometimes' });
  const modeAuto = await call('PATCH', '/settings/assignment-rules', SA, { no_answer_close_mode: 'auto' });
  addLead('ENQ-AA-N2', A, { status: 'contacted' });
  const n2 = await six('ENQ-AA-N2');
  check('N7 the Super Admin may choose the old automatic close ("auto"); anything else is refused', modeBad.status === 400 && modeAuto.status === 200 && n2[5] && n2[5].closed === true && row('ENQ-AA-N2').status === 'lost', `${modeBad.status}/${modeAuto.status} ${JSON.stringify(n2[5])}`);

  // ---------------------------------------------------------------- B. backups
  const root = process.env.TEST_TEMP_ROOT || path.join(require('os').tmpdir(), 'tp-aa');
  process.env.BACKUP_DIR = path.join(root, 'aa-backups'); process.env.BACKUP_MIRROR_DIR = path.join(root, 'aa-mirror');
  delete require.cache[require.resolve('../scripts/daily-backup')];
  const backup = require('../scripts/daily-backup');
  const out = await backup.runDailyBackup();
  check('B1 the backup copy is checked (opens, quick_check ok, every table) and a second copy is written to BACKUP_MIRROR_DIR',
    out.verified === true && out.tables > 50 && out.mirrored === true && fs.existsSync(path.join(process.env.BACKUP_MIRROR_DIR, out.file)) && fs.existsSync(path.join(process.env.BACKUP_DIR, out.file)), JSON.stringify({ v: out.verified, t: out.tables, m: out.mirrored }));
  const bad = path.join(root, 'aa-bad.sqlite'); fs.writeFileSync(bad, 'this is not a database');
  let refused = false; try { backup.verifyCopy(bad); } catch (_) { refused = true; }
  check('B2 a damaged copy is refused (the run fails and IT is told instead of trusting it)', refused);

  const passed = results.filter(Boolean).length;
  console.log(`\n${passed}/${results.length} passed`);
  if (passed !== results.length) process.exitCode = 1;
}
run().catch((e) => { console.error(e); process.exitCode = 1; }).finally(async () => { try { require('../services/automation-monitor').stopAll(); } catch (_) { } if (server) await server.stop(); });
