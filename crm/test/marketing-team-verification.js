'use strict';
/**
 * Digital Marketing - parts of the owner's 5 Dec 2026 image added after the gap check (services/marketing-team.js,
 * public/js/marketing-extras-ui.js). Isolated DB / server, real API.
 *   Workflows: repeating tasks (next one created when done, once) and reminder / overdue bells
 *   F. Task & team report: per owner workload, overdue, due soon, output, on-time; approvals pending; own row only for an executive
 *   E. Budget vs actual by month and channel incl. agency / GST costs, daily budget and run-rate; managers only
 *   2. Content & creative production types (storyboard, testimonial, brochure, language version...) incl. specialist mapping
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'marketing-team', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function json(method, route, uid, body) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  let data = {}; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}
const ist = (ms) => new Date(ms + 5.5 * 3600000).toISOString().slice(0, 10);

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now(); const DAY = 86400000;
  const ins = db.prepare("INSERT INTO users (name,email,password_hash,role,tier,designation,access_scope,state,branch,is_active,must_change_password,availability_status,created_at) VALUES (?,?,'x','staff',?,?,'all_india','Karnataka','Karnataka',1,0,'Active',?)");
  const MGR = ins.run('Team Report Manager', 'mt.manager@test.invalid', 'marketing_manager', null, now).lastInsertRowid;
  const EXEC = ins.run('Team Report SEO', 'mt.seo@test.invalid', 'sub_marketer', 'SEO Executive', now).lastInsertRowid;
  const DESIGNER = ins.run('Team Report Designer', 'mt.designer@test.invalid', 'sub_marketer', 'Designer', now).lastInsertRowid;
  const VIEWER = ins.run('Team Report Sales Manager', 'mt.sm@test.invalid', 'sales_manager', null, now).lastInsertRowid;
  const SA = users.admin; const SE = users.rajesh;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });

  const today = ist(now); const tomorrow = ist(now + DAY); const yesterday = ist(now - DAY); const month = today.slice(0, 7);
  const plan = await json('POST', '/marketing-panel/plans', MGR, { title: 'Team report plan', start_date: `${today.slice(0, 4)}-01-01`, end_date: `${today.slice(0, 4)}-12-31`, planning_cycle: 'annual', lead_target: 100 });
  const planId = plan.body.id;
  const w1 = await json('POST', `/marketing-panel/plans/${planId}/work-items`, MGR, { channel: 'SEO & Organic', work_type: 'content', owner_id: EXEC, title: 'Weekly SEO blog', due_date: tomorrow, priority: 'medium' });
  const w2 = await json('POST', `/marketing-panel/plans/${planId}/work-items`, MGR, { channel: 'SEO & Organic', work_type: 'audit', owner_id: EXEC, title: 'Technical audit', due_date: yesterday, priority: 'high' });
  const w3 = await json('POST', `/marketing-panel/plans/${planId}/work-items`, MGR, { channel: 'SEO & Organic', work_type: 'content', owner_id: EXEC, title: 'No due date task' });
  check('setup: plan and three channel tasks', plan.status === 200 && w1.status === 200 && w2.status === 200 && w3.status === 200, `${plan.status} ${w1.status} ${w2.status} ${w3.status} ${w1.body.error || w2.body.error || ''}`);

  // Repeating tasks
  const execSet = await json('PUT', `/marketing-panel/work-items/${w1.body.id}/recurrence`, EXEC, { repeat: 'weekly', remind_days: 1 });
  const bad = await json('PUT', `/marketing-panel/work-items/${w1.body.id}/recurrence`, MGR, { repeat: 'hourly' });
  const noDue = await json('PUT', `/marketing-panel/work-items/${w3.body.id}/recurrence`, MGR, { repeat: 'weekly' });
  const set = await json('PUT', `/marketing-panel/work-items/${w1.body.id}/recurrence`, MGR, { repeat: 'weekly', remind_days: 2 });
  const read = await json('GET', `/marketing-panel/work-items/${w1.body.id}/recurrence`, EXEC);
  check('repeat: only a manager sets it (executive 403), valid values only (400), needs a due date (400)', execSet.status === 403 && bad.status === 400 && noDue.status === 400 && set.status === 200 && read.body.repeat === 'weekly' && read.body.remind_days === 2, `${execSet.status} ${bad.status} ${noDue.status} ${set.status} ${JSON.stringify(read.body)}`);
  check('audit: marketing_work_recurrence_set by the manager', !!db.prepare("SELECT 1 FROM audit_logs WHERE action = 'marketing_work_recurrence_set' AND entity_id = ? AND actor_id = ?").get(w1.body.id, MGR), '');

  const done = await json('PATCH', `/marketing-panel/work-items/${w1.body.id}`, EXEC, { status: 'done' });
  const nextId = done.body.next_item_id;
  const nx = nextId ? db.prepare('SELECT * FROM marketing_plan_work_items WHERE id = ?').get(nextId) : null;
  const want = ist(Date.parse(`${tomorrow}T00:00:00Z`) + 7 * DAY - 5.5 * 3600000);
  check('repeat: marking it done creates the next task a week later, same owner, planned', done.status === 200 && nx && nx.due_date === want && nx.owner_id === EXEC && nx.status === 'planned' && nx.title === 'Weekly SEO blog', `${done.status} ${JSON.stringify(nx && { due: nx.due_date, want, owner: nx.owner_id, status: nx.status })}`);
  const again = require('../services/marketing-team').onWorkItemDone(null, w1.body.id);
  const series = db.prepare("SELECT COUNT(*) n FROM marketing_plan_work_items WHERE title = 'Weekly SEO blog'").get().n;
  const nextRec = await json('GET', `/marketing-panel/work-items/${nextId}/recurrence`, MGR);
  check('repeat: only once per completion (no duplicate), and the new task keeps repeating', again === null && series === 2 && nextRec.body.repeat === 'weekly', `again=${again} series=${series} next=${nextRec.body.repeat}`);
  check('repeat: the owner gets a bell for the next task', !!db.prepare('SELECT 1 FROM notifications WHERE user_id = ? AND entity_id = ?').get(EXEC, `mkt:${nextId}:repeat`), '');

  // Reminders
  const team = require('../services/marketing-team');
  const r1 = team.runReminderSweep({ now });
  const r2 = team.runReminderSweep({ now });
  const overdueOwner = db.prepare('SELECT 1 FROM notifications WHERE user_id = ? AND entity_id = ?').get(EXEC, `mkt:${w2.body.id}:overdue:${yesterday}:${EXEC}`);
  const overdueMgr = db.prepare('SELECT 1 FROM notifications WHERE user_id = ? AND entity_id = ?').get(MGR, `mkt:${w2.body.id}:overdue:${yesterday}:${MGR}`);
  check('reminders: an overdue task rings the owner and the Marketing Manager; a second run sends nothing new', r1.sent >= 2 && r2.sent === 0 && overdueOwner && overdueMgr, JSON.stringify({ r1, r2 }));
  db.prepare('UPDATE marketing_plan_work_items SET due_date = ? WHERE id = ?').run(tomorrow, w3.body.id);
  const r3 = team.runReminderSweep({ now });
  check('reminders: a task due tomorrow rings its owner the day before (default 1 day)', r3.sent === 1 && !!db.prepare('SELECT 1 FROM notifications WHERE user_id = ? AND entity_id = ?').get(EXEC, `mkt:${w3.body.id}:due:${tomorrow}`), JSON.stringify(r3));

  // Team report
  const mgrRep = await json('GET', '/marketing-panel/team-report', MGR);
  const execRow = (mgrRep.body.people || []).find((p) => p.user_id === EXEC) || {};
  check('team report (manager): every marketing member; the executive shows open 3, overdue 1, done this month 1, on time 100%', mgrRep.status === 200 && mgrRep.body.people.length === 3 && execRow.open === 3 && execRow.overdue === 1 && execRow.done_this_month === 1 && execRow.on_time_pct === 100 && execRow.next_due.length === 3 && execRow.next_due[0].overdue === true, JSON.stringify(execRow));
  check('team report: totals with approvals pending (content / budget / campaigns)', mgrRep.body.totals && mgrRep.body.totals.open === 3 && mgrRep.body.totals.overdue === 1 && typeof mgrRep.body.totals.approvals_pending.budget === 'number', JSON.stringify(mgrRep.body.totals));
  const execRep = await json('GET', '/marketing-panel/team-report', EXEC);
  const viewRep = await json('GET', '/marketing-panel/team-report', VIEWER);
  const seRep = await json('GET', '/marketing-panel/team-report', SE);
  check('team report: an executive sees only their own row and no totals; Sales Manager (read-only) sees it; a Sales Engineer is refused', execRep.status === 200 && execRep.body.people.length === 1 && execRep.body.people[0].user_id === EXEC && execRep.body.totals === null && viewRep.status === 200 && seRep.status === 403, `${execRep.status} ${execRep.body.people && execRep.body.people.length} ${viewRep.status} ${seRep.status}`);

  // Budget by month and channel
  const req1 = await json('POST', `/marketing-panel/plans/${planId}/budgets`, MGR, { budget_month: month, channel: 'Google Ads', planned_amount: 10000, request_reason: 'Search campaign for pouch machines' });
  const dec = await json('POST', `/marketing-panel/budgets/${req1.body.id}/decision`, SA, { decision: 'approved', approved_amount: 10000 });
  const cost = await json('POST', `/marketing-panel/plans/${planId}/costs`, MGR, { budget_month: month, channel: 'Google Ads', cost_type: 'agency', amount: 2000, gst_amount: 360, notes: 'Agency fee', invoice_ref: 'INV-1' });
  const bm = await json('GET', `/marketing-panel/budget-by-month?year=${today.slice(0, 4)}`, MGR);
  const row = (bm.body.rows || []).find((x) => x.channel === 'Google Ads' && x.month === month) || {};
  const days = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  check('budget by month: approved 10,000, actual 2,360 (agency 2,000 + GST 360), variance 7,640, 24% used', req1.status === 200 && dec.status === 200 && cost.status === 200 && row.approved === 10000 && row.actual === 2360 && row.variance === 7640 && row.utilisation_pct === 24, JSON.stringify(row));
  check('budget by month: daily budget and run-rate, a status, and a month total', row.daily_budget === Math.round((10000 / days) * 100) / 100 && row.daily_run_rate > 0 && typeof row.state === 'string' && bm.body.months.some((m) => m.month === month && m.actual === 2360), JSON.stringify({ d: row.daily_budget, rr: row.daily_run_rate, s: row.state }));
  const bmExec = await json('GET', '/marketing-panel/budget-by-month', EXEC);
  const bmView = await json('GET', '/marketing-panel/budget-by-month', VIEWER);
  check('budget by month: money is for the Marketing Manager / Super Admin only (executive 403, Sales Manager 403)', bmExec.status === 403 && bmView.status === 403 && (await json('GET', '/marketing-panel/budget-by-month', SA)).status === 200, `${bmExec.status} ${bmView.status}`);

  // Content types
  const desk = await json('GET', '/marketing-panel', MGR);
  const types = desk.body.content_types || [];
  check('content types: the image list is offered (brief, landing copy, reel, Short, demo, process video, testimonial, banner, brochure, captions, script, storyboard, subtitles/VO, language version, template)', ['content_brief', 'landing_copy', 'reel', 'short', 'product_demo', 'process_video', 'testimonial', 'banner', 'brochure', 'caption', 'script', 'storyboard', 'subtitles_vo', 'language_version', 'design_template'].every((t) => types.includes(t)), types.join(','));
  const when = new Date(now + 3 * DAY).toISOString().slice(0, 16);
  const story = await json('POST', '/marketing/calendar', DESIGNER, { title: 'Brochure for VFFS', channel: 'Social Media', content_type: 'brochure', scheduled_at: when });
  const sb = await json('POST', '/marketing/calendar', MGR, { title: 'Storyboard: process line', channel: 'Social Media', content_type: 'storyboard', scheduled_at: when });
  const junk = await json('POST', '/marketing/calendar', MGR, { title: 'x', channel: 'Social Media', content_type: 'hologram', scheduled_at: when });
  check('content types: a Designer schedules a brochure, the manager a storyboard; an unknown type is refused (400)', [200, 201].includes(story.status) && [200, 201].includes(sb.status) && junk.status === 400, `${story.status} ${story.body.error || ''} ${sb.status} ${sb.body.error || ''} ${junk.status}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
