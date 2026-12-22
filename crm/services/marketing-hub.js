'use strict';

/**
 * Digital Marketing hub - workspace: dashboards, My Tasks, team & collaboration, profile, UTM links, reports A-F and the
 * marketing automation sweep (13 Dec 2026). Built on the 5 Dec marketing tables and the hub services; nothing here
 * changes an enquiry, quotation, payment or order.
 */
const C = require('./marketing-hub-core');
const { db, fail, num, txt, money, isDate, isSA, isManager, isExec, guard, audit, notify, managerIds, saIds, CHANNELS } = C;
const L = require('./marketing-hub-leads');

const lazy = { camp: () => require('./marketing-hub-campaigns'), content: () => require('./marketing-hub-content'), chan: () => require('./marketing-hub-channels'), wp: () => require('./marketing-workplan') };
const today = () => C.istToday();
const pct = (a, b) => (num(b) > 0 ? money(num(a) / num(b) * 100) : null);

/* ---------------------------------------------------------------- tasks */
const OPEN_WORK = ['planned', 'in_progress', 'review', 'blocked', 'todo', 'open', 'assigned', 'submitted', 'changes_requested'];
function workItems(user) {
  const wp = lazy.wp().list(user);
  return (wp.items || []).map((w) => ({ kind: 'work', id: w.id, title: w.title, channel_key: C.channelKey(w.channel), channel: w.channel, type: w.work_type, owner_id: w.owner_id, owner: w.owner,
    due: w.due_date, priority: w.priority, status: w.status, campaign_id: w.campaign_id, plan_id: w.plan_id, checklist: w.checklist, evidence_url: w.evidence_url,
    done: ['done', 'completed', 'cancelled'].includes(w.status) }));
}
function contentTasks(user) {
  return lazy.content().listContent(user).rows.map((c) => ({ kind: 'content', id: c.id, title: c.title, channel_key: c.channel_key, channel: c.channel, type: c.content_type, owner_id: c.owner_id, owner: c.owner,
    due: c.due_date || String(c.scheduled_at || '').slice(0, 10), priority: c.priority, status: c.status, status_label: c.status_label, campaign_id: c.campaign_id, campaign: c.campaign,
    reviewer: c.reviewer, version: c.version, review_comments: c.review_comments, done: ['published', 'archived'].includes(c.status), to_review: c.to_review }));
}
function recordTasks(user) {
  try {
    return db.prepare("SELECT * FROM marketing_channel_records WHERE status NOT IN ('done','cancelled','archived') ORDER BY due_date").all()
      .filter((r) => isManager(user) || Number(r.owner_id) === Number(user.id))
      .map((r) => ({ kind: 'channel', id: r.id, title: r.title, channel_key: r.channel, channel: CHANNELS[r.channel] ? CHANNELS[r.channel].label : r.channel, type: r.record_type, owner_id: r.owner_id,
        due: r.due_date, priority: r.priority, status: r.stage || r.status, done: false }));
  } catch (_) { return []; }
}
function tasks(user, q = {}) {
  guard(user);
  const names = C.nameMap(); const t = today();
  let rows = [...workItems(user), ...contentTasks(user), ...recordTasks(user)].map((r) => ({ ...r, owner: r.owner || names.get(Number(r.owner_id)) || null, overdue: !r.done && r.due && r.due < t }));
  if (!isManager(user) || q.mine === '1') rows = rows.filter((r) => Number(r.owner_id) === Number(user.id) || (r.kind === 'content' && r.to_review));
  const tab = q.tab || 'all';
  const tabs = {
    today: (r) => !r.done && r.due === t, upcoming: (r) => !r.done && r.due > t, overdue: (r) => r.overdue,
    submitted: (r) => ['pending_approval', 'review', 'in_review', 'submitted'].includes(r.status), changes: (r) => ['rejected', 'changes_requested'].includes(r.status),
    completed: (r) => r.done, review: (r) => r.to_review, all: () => true,
  };
  const counts = Object.fromEntries(Object.entries(tabs).map(([k, f]) => [k, rows.filter(f).length]));
  rows = rows.filter(tabs[tab] || tabs.all);
  if (q.channel) rows = rows.filter((r) => r.channel_key === q.channel);
  if (q.kind) rows = rows.filter((r) => r.kind === q.kind);
  if (q.owner && isManager(user)) rows = rows.filter((r) => String(r.owner_id) === String(q.owner));
  if (q.q) { const s = String(q.q).toLowerCase(); rows = rows.filter((r) => `${r.id} ${r.title}`.toLowerCase().includes(s)); }
  rows.sort((a, b) => String(a.due || '9999').localeCompare(String(b.due || '9999')));
  return { tab, counts, rows: rows.slice(0, 500), total: rows.length };
}
/** Manager reassigns a task with a reason (brief: "reassign with reason, keep history"). */
function reassign(user, kind, id, body = {}) {
  guard(user, 'E'); C.assertManager(user, 'Only the Digital Marketing Manager reassigns work');
  const reason = txt(body.reason, 500); if (reason.length < 5) fail(400, 'Give a reason for reassigning', 'REASON_REQUIRED');
  const to = db.prepare("SELECT id, name, tier FROM users WHERE id=? AND is_active=1 AND tier IN ('marketing_manager','sub_marketer')").get(Number(body.owner_id));
  if (!to) fail(400, 'Choose an active marketing employee');
  const table = { work: 'marketing_plan_work_items', content: 'marketing_content_calendar', channel: 'marketing_channel_records' }[kind]; if (!table) fail(400, 'Unknown task type');
  const row = db.prepare(`SELECT id, owner_id, title${kind === 'content' ? ', reviewer_id, status' : ''} FROM ${table} WHERE id=?`).get(String(id)); if (!row) fail(404, 'Task not found');
  if (kind === 'content' && Number(row.reviewer_id) === Number(to.id)) fail(400, 'The reviewer cannot also be the owner of this content');
  if (kind === 'content' && ['published', 'archived'].includes(row.status)) fail(409, 'Published content cannot be reassigned');
  if (Number(row.owner_id) === Number(to.id)) return { id: row.id, owner_id: to.id, unchanged: true };
  db.prepare(`UPDATE ${table} SET owner_id=?${kind === 'channel' ? '' : ', updated_at=?'} WHERE id=?`).run(...(kind === 'channel' ? [to.id, row.id] : [to.id, Date.now(), row.id]));
  audit(user, 'marketing_task_reassigned', table, row.id, { from: row.owner_id, to: to.id, reason });
  notify([to.id], `reassign:${kind}:${row.id}:${Date.now()}`, `Assigned to you: ${row.title}`, `Reassigned by ${user.name || 'the Marketing Manager'}: ${reason}`);
  return { id: row.id, owner_id: to.id, owner: to.name };
}

/* ---------------------------------------------------------------- dashboard */
function approvalsFor(user) {
  if (!isManager(user)) return [];
  const out = [];
  for (const c of lazy.content().listContent(user, { status: 'pending_approval' }).rows) if (c.to_review) out.push({ kind: 'content', id: c.id, title: c.title, by: c.owner, since: c.submitted_at, label: 'Content to review' });
  for (const c of lazy.camp().listCampaigns(user).rows) if (c.status === 'requested' && Number(c.requested_by_id) !== Number(user.id)) out.push({ kind: 'campaign', id: c.id, title: c.title, by: c.requested_by, since: c.created_at, label: c.paid ? 'Paid campaign (recommend to Super Admin)' : 'Organic campaign to review' });
  for (const d of db.prepare("SELECT d.*, c.title, u.name FROM marketing_budget_delegations d JOIN marketing_campaigns c ON c.id=d.campaign_id JOIN users u ON u.id=d.user_id WHERE d.status='requested'").all()) out.push({ kind: 'delegation', id: d.id, title: `${d.name}: ₹${d.amount} on ${d.title}`, by: d.name, since: d.requested_at, label: 'Delegated budget request' });
  for (const o of db.prepare("SELECT o.id, o.title, o.owner_id, o.created_at FROM marketing_optimization_reviews o WHERE o.approval_status='pending'").all()) if (Number(o.owner_id) !== Number(user.id)) out.push({ kind: 'optimisation', id: o.id, title: o.title, since: o.created_at, label: 'Optimisation proposal' });
  for (const r of db.prepare("SELECT id, title, owner_id, created_at FROM marketing_channel_records WHERE status='awaiting_approval'").all()) if (Number(r.owner_id) !== Number(user.id)) out.push({ kind: 'channel', id: r.id, title: r.title, since: r.created_at, label: 'Website change to approve' });
  return out.sort((a, b) => num(a.since) - num(b.since));
}
function alertsFor(user) {
  const policy = C.getPolicy(); const out = []; const t = today();
  const tk = tasks(user, {}); if (tk.counts.overdue) out.push({ level: 'warn', text: `${tk.counts.overdue} overdue task(s)`, go: 'tasks' });
  if (tk.counts.changes) out.push({ level: 'info', text: `${tk.counts.changes} item(s) returned for changes`, go: 'tasks' });
  const pq = lazy.content().publishingQueue(user); if (pq.failed.length) out.push({ level: 'bad', text: `${pq.failed.length} publishing failure(s) to fix`, go: 'publishing' });
  if (isManager(user)) {
    const bo = lazy.camp().budgetOverview(user);
    const risky = bo.allocations.filter((a) => a.status === 'approved' && a.utilisation_pct != null && a.utilisation_pct >= bo.warn_pct);
    if (risky.length) out.push({ level: 'warn', text: `${risky.length} budget allocation(s) at or above ${bo.warn_pct}% used`, go: 'budget' });
    const over = bo.allocations.filter((a) => a.overspend_risk); if (over.length) out.push({ level: 'bad', text: `${over.length} allocation(s) forecast to overspend this month`, go: 'budget' });
  } else {
    for (const d of lazy.camp().myDelegations(user).filter((x) => x.status === 'active')) if (num(d.amount) && num(d.spent) / num(d.amount) * 100 >= 80) out.push({ level: 'warn', text: `Delegated budget on ${d.campaign} is ${pct(d.spent, d.amount)}% used`, go: 'campaigns' });
  }
  const integ = lazy.chan().integrationsList(user).rows || [];
  const failed = integ.filter((i) => ['sync_failed', 'permission_expired'].includes(i.status)); if (failed.length) out.push({ level: 'bad', text: `${failed.length} data source(s) failing: ${failed.map((i) => i.label).join(', ')}`, go: 'settings' });
  const since = Date.now() - 7 * C.DAY;
  const recent = db.prepare("SELECT COUNT(*) n FROM leads WHERE created_at>=? AND (campaign_id IS NOT NULL OR id IN (SELECT lead_id FROM marketing_attribution))").get(since).n;
  if (isManager(user) && recent < policy.low_lead_threshold_7d) out.push({ level: 'warn', text: `Only ${recent} marketing enquiries in the last 7 days (alert below ${policy.low_lead_threshold_7d})`, go: 'leads' });
  try { const cf = db.prepare("SELECT COUNT(*) n FROM enquiry_capture_failures WHERE status IN ('open','pending','failed')").get().n; if (cf && isManager(user)) out.push({ level: 'bad', text: `${cf} enquiry capture failure(s) waiting for recovery by Inside Sales`, go: 'leads' }); } catch (_) { /* optional */ }
  void t; return out;
}
function dashboard(user, q = {}) {
  guard(user); const manager = isManager(user);
  const an = L.analytics(user, q);
  const camps = lazy.camp().listCampaigns(user).rows; const tk = tasks(user, {});
  const content = lazy.content().listContent(user).rows;
  const mineContent = manager ? content : content.filter((c) => c.mine);
  const cards = [
    { key: 'active_campaigns', label: manager ? 'Active campaigns' : 'My active campaigns', value: camps.filter((c) => c.stage === 'active' && (manager || Number(c.requested_by_id) === Number(user.id) || c.my_delegation)).length, go: 'campaigns' },
    { key: 'tasks_today', label: 'Tasks due today', value: tk.counts.today, go: 'tasks' },
    { key: 'overdue', label: 'Overdue tasks', value: tk.counts.overdue, tone: tk.counts.overdue ? 'bad' : '', go: 'tasks' },
    { key: 'awaiting', label: manager ? 'Waiting for my approval' : 'Awaiting review', value: manager ? approvalsFor(user).length : mineContent.filter((c) => c.status === 'pending_approval').length, go: manager ? 'approvals' : 'tasks' },
    { key: 'changes', label: 'Changes requested', value: mineContent.filter((c) => c.status === 'rejected').length, go: 'tasks' },
    { key: 'scheduled', label: 'Scheduled posts', value: mineContent.filter((c) => c.status === 'scheduled').length, go: 'calendar' },
    { key: 'leads', label: manager ? 'Marketing enquiries' : 'Enquiries from my work', value: an.funnel.leads, go: 'leads' },
    { key: 'qualified', label: 'Qualified enquiries', value: an.funnel.qualified, go: 'leads' },
    { key: 'quotations', label: 'Quotations', value: an.funnel.quotations, go: 'leads' },
    { key: 'orders', label: 'Confirmed orders', value: an.funnel.orders, go: 'leads' },
  ];
  if (manager) {
    const bo = lazy.camp().budgetOverview(user);
    cards.push({ key: 'budget_approved', label: 'Approved budget (month)', value: bo.totals.approved, money: true, go: 'budget' },
      { key: 'budget_spent', label: 'Spent against plan budgets (month)', value: bo.totals.actual, money: true, go: 'budget' },
      { key: 'budget_left', label: 'Plan budget remaining (month)', value: bo.totals.remaining, money: true, go: 'budget' },
      { key: 'cpl', label: 'Cost per enquiry', value: an.money.cpl, money: true, go: 'analytics' },
      { key: 'cpql', label: 'Cost per qualified enquiry', value: an.money.cpql, money: true, go: 'analytics' },
      { key: 'order_value', label: 'Attributed confirmed order value', value: an.money.order_value, money: true, go: 'leads' });
  } else {
    const d = lazy.camp().myDelegations(user).filter((x) => x.status === 'active');
    cards.push({ key: 'delegated', label: 'My delegated ad budget', value: money(d.reduce((s, x) => s + num(x.delegated), 0)), money: true, go: 'campaigns' },
      { key: 'delegated_left', label: 'Delegated budget left', value: money(d.reduce((s, x) => s + num(x.remaining), 0)), money: true, go: 'campaigns' });
  }
  return { role: manager ? 'manager' : 'executive', from: an.from, to: an.to, cards, funnel: an.funnel, channels: an.channels, trend: an.trend,
    upcoming: tk.rows.filter((r) => !r.done).slice(0, 8), approvals: approvalsFor(user).slice(0, 10), alerts: alertsFor(user), unattributed: an.unattributed };
}

/* ---------------------------------------------------------------- team & profile */
function availability(ids) {
  const t = today(); const out = new Map();
  for (const id of ids) out.set(Number(id), 'Not checked in');
  try { for (const r of db.prepare('SELECT user_id, check_in_at, check_out_at FROM attendance WHERE work_date=?').all(t)) if (out.has(Number(r.user_id))) out.set(Number(r.user_id), r.check_out_at ? 'Checked out' : r.check_in_at ? 'Working' : 'Not checked in'); } catch (_) { /* attendance optional */ }
  try { for (const r of db.prepare("SELECT user_id FROM employee_leaves WHERE status IN ('approved','hr_verified') AND start_date<=? AND end_date>=?").all(t, t)) if (out.has(Number(r.user_id))) out.set(Number(r.user_id), 'On leave'); } catch (_) { /* leave optional */ }
  return out;
}
function teamView(user) {
  guard(user); const manager = isManager(user);
  const members = C.team(); const av = availability(members.map((m) => m.id));
  const all = manager ? tasks(user, {}).rows : [];
  const rows = members.map((m) => {
    const r = { id: m.id, name: m.name, role: m.tier === 'marketing_manager' ? 'Digital Marketing Manager' : 'Digital Marketing Executive', designation: m.designation, availability: av.get(Number(m.id)),
      responsibilities: C.responsibilitiesOf(m.id).map((k) => C.RESPONSIBILITIES[k].label) };
    if (manager) { const mine = all.filter((x) => Number(x.owner_id) === Number(m.id)); r.open = mine.filter((x) => !x.done).length; r.overdue = mine.filter((x) => x.overdue).length; r.awaiting_review = mine.filter((x) => x.status === 'pending_approval').length; r.completed = mine.filter((x) => x.done).length; }
    return r;
  });
  return { members: rows, workload_visible: manager };
}
function activityLog(user, q = {}) {
  guard(user);
  const size = Math.min(100, Math.max(10, Number(q.size) || 50)); const page = Math.max(1, Number(q.page) || 1);
  const where = ["(action LIKE 'marketing%' OR entity_type LIKE 'marketing%')"]; const args = [];
  if (!isManager(user)) { where.push('actor_id=?'); args.push(user.id); } else if (q.user) { where.push('actor_id=?'); args.push(Number(q.user)); }
  const names = C.nameMap();
  const rows = db.prepare(`SELECT id, actor_id, action, entity_type, entity_id, details, created_at FROM audit_logs WHERE ${where.join(' AND ')} ORDER BY created_at DESC LIMIT ? OFFSET ?`).all(...args, size, (page - 1) * size)
    .map((r) => { let d = {}; try { d = JSON.parse(r.details || '{}'); } catch (_) { /* legacy */ } if (!isManager(user)) { delete d.amount; delete d.approved_budget; } return { id: r.id, who: names.get(Number(r.actor_id)) || 'System', action: r.action.replace(/^marketing_/, '').replace(/_/g, ' '), entity: `${r.entity_type} ${r.entity_id}`, reason: d.reason || d.note || null, at: r.created_at }; });
  return { page, size, rows };
}
const RIGHTS = {
  manager: ['Approve or return content', 'Assign and reassign marketing work', 'Approve organic campaigns (where the Super Admin allows)', 'Recommend paid campaigns and budgets to the Super Admin', 'Delegate advertising budget to executives within approved budgets', 'Request budget increases, reductions and reallocations', 'View marketing spend, cost per enquiry and attributed order value', 'Export marketing reports'],
  manager_cannot: ['Approve own requests', 'Exceed the approved marketing budget', 'See quotation margins, receivables or confidential customer documents', 'Mark invoices as paid', 'Change sales stages, quotations, payments or orders', 'Change enquiry assignment'],
  executive: ['Draft and submit content for review', 'Work on assigned channels and tasks', 'Publish approved content and record the live link', 'Log advertising spend within the delegated budget', 'Submit genuine enquiries into the central intake', 'Give lead-quality feedback'],
  executive_cannot: ['Approve own content or budget', 'Publish content that needs approval before it is approved', 'Spend beyond the delegated budget', 'See financial records, margins or other team spend', 'Export the customer database', 'Change roles, limits or permissions'],
};
function profile(user) {
  guard(user); const manager = isManager(user);
  const me = db.prepare('SELECT id, name, email, tier, designation, state, branch FROM users WHERE id=?').get(user.id) || {};
  const integ = lazy.chan().integrationsList(user).rows.map((i) => ({ provider: i.provider, label: i.label, status: i.status, status_label: i.status_label, last_sync_at: i.last_sync_at }));
  return { id: me.id, name: me.name, email: me.email, role: manager ? 'Digital Marketing Manager' : isSA(user) ? 'Super Admin' : 'Digital Marketing Executive', designation: me.designation, state: me.state, branch: me.branch,
    responsibilities: C.responsibilitiesOf(user.id).map((k) => ({ key: k, label: C.RESPONSIBILITIES[k].label })), channels: C.userChannels(user).map((k) => CHANNELS[k].label),
    rights: manager ? RIGHTS.manager : RIGHTS.executive, restrictions: manager ? RIGHTS.manager_cannot : RIGHTS.executive_cannot,
    delegations: manager ? null : lazy.camp().myDelegations(user), integrations: integ,
    note: 'Your role, budget limits and permissions are set by the Super Admin and cannot be changed here.' };
}

/* ---------------------------------------------------------------- UTM */
const UTM_PART = /^[a-z0-9][a-z0-9_\-.]{0,79}$/;
function createUtm(user, body = {}) {
  guard(user, 'C');
  const base = C.safeUrl(body.url, 'landing page link'); if (!base) fail(400, 'Enter the landing page link');
  const parts = {}; for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) { const v = txt(body[k], 80).toLowerCase().replace(/\s+/g, '_'); if (v && !UTM_PART.test(v)) fail(400, `${k.replace('_', ' ')}: use letters, numbers, - _ or .`); parts[k] = v || null; }
  if (!parts.utm_source || !parts.utm_medium || !parts.utm_campaign) fail(400, 'Source, medium and campaign are required');
  let campaignId = null;
  if (body.campaign_id) { const c = db.prepare('SELECT * FROM marketing_campaigns WHERE id=?').get(txt(body.campaign_id, 40)); if (!c || !require('../routes/marketing').campaignVisible(c, user)) fail(404, 'Campaign not found'); campaignId = c.id; }
  const u = new URL(base); for (const [k, v] of Object.entries(parts)) if (v) u.searchParams.set(k, v);
  const url = u.toString();
  db.prepare('INSERT OR IGNORE INTO marketing_utm_links (campaign_id,url,utm_source,utm_medium,utm_campaign,utm_content,utm_term,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(campaignId, url, parts.utm_source, parts.utm_medium, parts.utm_campaign, parts.utm_content, parts.utm_term, user.id, Date.now());
  if (campaignId) db.prepare("UPDATE marketing_campaigns SET utm_campaign=COALESCE(NULLIF(utm_campaign,''), ?) WHERE id=?").run(parts.utm_campaign, campaignId);
  return db.prepare('SELECT * FROM marketing_utm_links WHERE url=?').get(url);
}
function listUtm(user) {
  guard(user); const names = C.nameMap();
  return db.prepare('SELECT u.*, c.title FROM marketing_utm_links u LEFT JOIN marketing_campaigns c ON c.id=u.campaign_id ORDER BY u.created_at DESC LIMIT 200').all()
    .filter((r) => isManager(user) || Number(r.created_by) === Number(user.id) || (r.campaign_id && require('../routes/marketing').campaignVisible(db.prepare('SELECT * FROM marketing_campaigns WHERE id=?').get(r.campaign_id), user)))
    .map((r) => ({ ...r, created_by_name: names.get(Number(r.created_by)) || null }));
}

/* ---------------------------------------------------------------- reports A-F */
const REPORTS = { A: 'Executive dashboard', B: 'Channel performance', C: 'Content performance', D: 'Lead & sales attribution funnel', E: 'Budget & ROI', F: 'Task & team productivity' };
function report(user, kind, q = {}) {
  guard(user); const manager = isManager(user); kind = String(kind || '').toUpperCase();
  if (!REPORTS[kind]) fail(404, 'Unknown report');
  if (kind === 'E' && !manager) fail(403, 'Budget & ROI is for the Digital Marketing Manager and the Super Admin');
  const an = L.analytics(user, q); let columns = []; let rows = []; const notes = [];
  if (kind === 'A') {
    const d = dashboard(user, q);
    columns = ['Measure', 'Value']; rows = d.cards.map((c) => [c.label, c.value == null ? 'Unavailable' : c.value]);
    rows.push(['Lead → quotation %', an.funnel.lead_to_quotation_pct ?? '—'], ['Quotation → order %', an.funnel.quotation_to_order_pct ?? '—'], ['Average first response (h)', an.funnel.avg_response_hours ?? 'Unavailable']);
  } else if (kind === 'B') {
    columns = ['Channel', 'Impressions', 'Clicks', 'CTR %', 'Enquiries', 'Qualified', 'Quotations', 'Orders', ...(manager ? ['Spend', 'CPL', 'CPQL', 'Order value', 'ROAS'] : [])];
    rows = an.channels.map((c) => [c.label, c.impressions ?? 'Unavailable', c.clicks ?? 'Unavailable', c.ctr_pct ?? '—', c.leads, c.qualified, c.quotations, c.orders, ...(manager ? [c.spend, c.cpl ?? '—', c.cpql ?? '—', c.order_value, c.roas ?? '—'] : [])]);
    rows.push(['Unattributed', '', '', '', an.unattributed, '', '', '', ...(manager ? ['', '', '', '', ''] : [])]);
  } else if (kind === 'C') {
    const content = lazy.content().listContent(user, { from: an.from, to: an.to }).rows;
    const perf = new Map(); try { for (const p of db.prepare('SELECT content_id, SUM(COALESCE(reach,0)) reach, SUM(COALESCE(engagements,0)) eng, SUM(COALESCE(clicks,0)) clicks, SUM(COALESCE(leads,0)) leads FROM marketing_content_performance GROUP BY content_id').all()) perf.set(p.content_id, p); } catch (_) { /* table differs */ }
    columns = ['Content', 'Channel', 'Type', 'Owner', 'Status', 'Version', 'Scheduled', 'Reach', 'Engagements', 'Clicks', 'Enquiries'];
    rows = content.map((c) => { const p = perf.get(c.id) || {}; return [c.title, c.channel, c.content_type, c.owner || '', c.status_label, c.version, String(c.scheduled_at || '').slice(0, 16), p.reach ?? 'Unavailable', p.eng ?? 'Unavailable', p.clicks ?? 'Unavailable', p.leads ?? 'Unavailable']; });
  } else if (kind === 'D') {
    columns = ['Campaign', 'Channel', 'Enquiries', 'Qualified', 'Quotations', 'Orders', ...(manager ? ['Spend', 'CPL', 'Confirmed order value', 'ROAS'] : [])];
    rows = an.campaigns.map((c) => [c.campaign, c.channel, c.leads, c.qualified, c.quotations, c.orders, ...(manager ? [c.spend, c.cpl ?? '—', c.order_value, c.roas ?? '—'] : [])]);
    notes.push('Each quotation is counted once even if it was revised (revisions are versions of one quotation). Each confirmed order belongs to one enquiry and one attribution.');
    if (manager) notes.push(`Confirmed order value ₹${an.money.order_value}; invoiced ₹${an.money.invoiced}; collected ₹${an.money.collected}. These are different figures.`);
  } else if (kind === 'E') {
    const bo = lazy.camp().budgetOverview(user, { month: q.month });
    columns = ['Plan', 'Channel', 'Month', 'Planned', 'Approved', 'Actual', 'Remaining', 'Used %', 'Forecast', 'Variance', 'Status'];
    rows = bo.allocations.map((a) => [a.plan_id, a.channel, a.budget_month, a.planned_amount, a.approved_amount ?? '', a.actual_spend, a.remaining ?? '', a.utilisation_pct ?? '—', a.forecast ?? '—', a.variance ?? '—', a.status]);
    const m = an.money;
    rows.push([], ['Advertising spend (period)', '', '', '', '', m.ad_spend], ['Agency & production cost', '', '', '', '', m.other_costs], ['CPL', '', '', '', '', m.cpl ?? '—'], ['CPQL', '', '', '', '', m.cpql ?? '—'],
      [`CPA (${m.cpa_event.replace('_', ' ')})`, '', '', '', '', m.cpa ?? '—'], ['CAC', '', '', '', '', m.cac ?? '—'], ['ROAS', '', '', '', '', m.roas ?? '—'], ['ROI', '', '', '', '', 'Unavailable']);
    notes.push(m.roi_note);
  } else if (kind === 'F') {
    const tk = tasks(user, {}).rows; const team = teamView(user).members;
    columns = ['Employee', 'Open', 'Overdue', 'Awaiting review', 'Completed', 'On-time %'];
    rows = team.filter((m) => manager || Number(m.id) === Number(user.id)).map((m) => { const mine = tk.filter((x) => Number(x.owner_id) === Number(m.id)); const done = mine.filter((x) => x.done); const late = mine.filter((x) => x.overdue).length; return [m.name, mine.filter((x) => !x.done).length, late, mine.filter((x) => x.status === 'pending_approval').length, done.length, pct(done.length, done.length + late) ?? '—']; });
  }
  return { kind, title: REPORTS[kind], from: an.from, to: an.to, columns, rows, notes, financial: manager, generated_at: Date.now() };
}
function csvOf(rep) {
  const cell = (v) => { let s = v == null ? '' : String(v); if (/^[=+\-@]/.test(s)) s = `'${s}`; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [`${rep.title} ${rep.from} to ${rep.to}`, rep.columns.map(cell).join(','), ...rep.rows.map((r) => (r || []).map(cell).join(',')), ...rep.notes.map((n) => cell(`Note: ${n}`))].join('\r\n');
}
function exportReport(user, kind, q = {}) {
  const rep = report(user, kind, q);
  if (!isManager(user) && !C.getPolicy().executive_can_export) fail(403, 'Report download is not enabled for your role', 'EXPORT_NOT_ALLOWED');
  audit(user, 'marketing_report_exported', 'marketing_report', rep.kind, { from: rep.from, to: rep.to, rows: rep.rows.length });
  return { name: `marketing-report-${rep.kind}-${rep.from}-to-${rep.to}.csv`, body: `﻿${csvOf(rep)}` };
}

/* ---------------------------------------------------------------- automation sweep */
function isoWeek(d) { const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); const day = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - day); const y = t.getUTCFullYear(); const w = Math.ceil(((t - Date.UTC(y, 0, 1)) / C.DAY + 1) / 7); return `${y}-W${String(w).padStart(2, '0')}`; }
function runSweep(now = Date.now()) {
  C.ensureSchema();
  const policy = C.getPolicy(); const t = new Date(now + 5.5 * 3600000).toISOString().slice(0, 10); const out = { reminders: 0, approvals: 0, revisions: 0, overdue: 0, campaigns: 0, budget: 0, low_leads: 0, sync: 0, capture: 0, optimisation: 0, recurring: 0 };
  const mgr = managerIds(); const sa = saIds();
  const startRun = db.prepare("INSERT INTO marketing_sync_runs (provider, kind, started_at, result) VALUES ('automation','sweep',?, 'running')").run(now).lastInsertRowid;
  try {
    for (const c of db.prepare("SELECT id, title, owner_id, scheduled_at, status FROM marketing_content_calendar WHERE status IN ('approved','scheduled')").all()) {
      const at = Date.parse(`${String(c.scheduled_at).replace(' ', 'T')}${/[+Z]/.test(String(c.scheduled_at).slice(10)) ? '' : '+05:30'}`);
      if (Number.isFinite(at) && at > now && at - now <= policy.publish_reminder_hours * 3600000) out.reminders += notify([c.owner_id], `pubrem:${c.id}:${String(c.scheduled_at).slice(0, 16)}`, `Publish soon: ${c.title}`, `Due ${String(c.scheduled_at).slice(0, 16)}. After publishing, record the live link and evidence.`);
      if (c.status === 'approved' && Number.isFinite(at) && at < now) out.reminders += notify([c.owner_id, ...mgr], `pubmiss:${c.id}:${t}`, `Not published yet: ${c.title}`, 'The scheduled time has passed. Publish it, reschedule it with a reason, or record a publishing failure.');
    }
    for (const c of db.prepare("SELECT id, title, reviewer_id, submitted_at FROM marketing_content_calendar WHERE status='pending_approval' AND submitted_at < ?").all(now - policy.approval_reminder_hours * 3600000))
      out.approvals += notify(c.reviewer_id ? [c.reviewer_id] : mgr, `apprem:${c.id}:${t}`, `Waiting for your review: ${c.title}`, `Submitted ${Math.round((now - num(c.submitted_at)) / 3600000)} h ago.`);
    for (const c of db.prepare("SELECT id, title, owner_id, reviewed_at FROM marketing_content_calendar WHERE status='rejected' AND reviewed_at < ?").all(now - policy.revision_reminder_days * C.DAY))
      out.revisions += notify([c.owner_id], `revrem:${c.id}:${t}`, `Changes still pending: ${c.title}`, 'The reviewer asked for changes. Revise and resubmit it.');
    for (const w of db.prepare("SELECT id, title, owner_id, due_date FROM marketing_plan_work_items WHERE due_date < ? AND status NOT IN ('done','completed','cancelled')").all(t))
      out.overdue += notify([w.owner_id], `overdue:${w.id}:${t}`, `Overdue: ${w.title}`, `Due ${w.due_date}.`) + notify(mgr.filter((m) => Number(m) !== Number(w.owner_id)), `overdue-m:${w.id}:${w.due_date}`, `Team task overdue: ${w.title}`, `Due ${w.due_date}.`);
    const soon = new Date(Date.parse(`${t}T00:00:00Z`) + policy.campaign_reminder_days * C.DAY).toISOString().slice(0, 10);
    for (const c of db.prepare("SELECT id, title, requested_by, owner_id, start_date, end_date, status FROM marketing_campaigns WHERE status IN ('approved','active')").all()) {
      const who = [c.owner_id || c.requested_by];
      if (c.status === 'approved' && c.start_date >= t && c.start_date <= soon) out.campaigns += notify(who, `cstart:${c.id}:${c.start_date}`, `Campaign starts ${c.start_date}: ${c.title}`, 'Check creatives, tracking links and the landing page before launch.');
      if (c.end_date >= t && c.end_date <= soon) out.campaigns += notify([...who, ...mgr], `cend:${c.id}:${c.end_date}`, `Campaign ends ${c.end_date}: ${c.title}`, 'Plan the performance review after it ends.');
      if (c.end_date && c.end_date < t && c.status === 'active') out.campaigns += notify([...who, ...mgr], `cover:${c.id}:${c.end_date}`, `Campaign past its end date: ${c.title}`, 'Mark it completed and record the performance review.');
    }
    const warn = (() => { try { return require('./ops-rules').getRules().marketing_budget_warn_pct; } catch (_) { return 80; } })();
    const month = t.slice(0, 7); const wp = lazy.wp();
    for (const a of db.prepare("SELECT * FROM marketing_budget_allocations WHERE status='approved' AND budget_month=?").all(month)) {
      const actual = wp.allocationActual(a.plan_id, a.channel, a.budget_month); const used = num(a.approved_amount) ? actual / num(a.approved_amount) * 100 : 0;
      if (used >= 100) out.budget += notify([...mgr, ...sa], `over:${a.id}:${month}`, `Over budget: ${a.channel} ${month}`, `Spent ${money(used)}% of the approved amount. No further spend should be logged without an approved increase.`);
      else if (used >= warn) out.budget += notify(mgr, `warn:${a.id}:${month}`, `Budget ${money(used)}% used: ${a.channel} ${month}`, `Warning level is ${warn}%.`);
    }
    // One alert per executive per campaign: several delegations to the same person on one campaign share one total.
    for (const d of db.prepare("SELECT d.campaign_id, d.user_id, MIN(c.title) title FROM marketing_budget_delegations d JOIN marketing_campaigns c ON c.id=d.campaign_id WHERE d.status='active' GROUP BY d.campaign_id, d.user_id").all()) {
      const tot = lazy.camp().delegationTotals(d.campaign_id, d.user_id); const used = num(tot.delegated) ? num(tot.spent) / num(tot.delegated) * 100 : 0;
      if (used >= warn) out.budget += notify([d.user_id, ...mgr], `dwarn:${d.campaign_id}:${d.user_id}:${used >= 100 ? 'full' : 'warn'}`, `Delegated budget ${money(used)}% used: ${d.title}`, used >= 100 ? 'Fully used. Ask the Marketing Manager before any further spend.' : `Warning level is ${warn}%.`);
    }
    const recent = db.prepare("SELECT COUNT(*) n FROM leads WHERE created_at>=? AND (campaign_id IS NOT NULL OR id IN (SELECT lead_id FROM marketing_attribution))").get(now - 7 * C.DAY).n;
    if (recent < policy.low_lead_threshold_7d) out.low_leads += notify(mgr, `lowleads:${isoWeek(new Date(now))}`, 'Low marketing enquiries', `${recent} attributable enquiries in the last 7 days (alert below ${policy.low_lead_threshold_7d}).`);
    for (const i of db.prepare("SELECT * FROM marketing_integrations WHERE status IN ('sync_failed','permission_expired')").all()) {
      const it = db.prepare("SELECT id FROM users WHERE is_active=1 AND tier='crm_admin'").all().map((r) => r.id);
      out.sync += notify([...mgr, ...it], `sync:${i.provider}:${t}`, `Data source problem: ${i.label}`, `${i.status === 'permission_expired' ? 'Permission expired' : 'Sync failed'}${i.last_error ? `: ${i.last_error}` : ''}. Figures from this source may be stale.`);
    }
    try { const cf = db.prepare("SELECT COUNT(*) n FROM enquiry_capture_failures WHERE status IN ('open','pending','failed') AND created_at>=?").get(now - C.DAY).n; if (cf) out.capture += notify(mgr, `capture:${t}`, `${cf} enquiry capture failure(s) today`, 'Inside Sales recovers them from the capture-failures queue; check the form or webhook that sends them.'); } catch (_) { /* optional */ }
    for (const o of db.prepare("SELECT id, title, owner_id, implementation_date FROM marketing_optimization_reviews WHERE approval_status='approved' AND COALESCE(final_review,'')='' AND implementation_date IS NOT NULL AND implementation_date <= ?").all(new Date(now - 14 * C.DAY + 5.5 * 3600000).toISOString().slice(0, 10)))
      out.optimisation += notify([o.owner_id, ...mgr], `optrev:${o.id}`, `Review the result: ${o.title}`, `Implemented ${o.implementation_date}. Record the after-metrics and the final review.`);
    for (const r of policy.recurring_tasks || []) {
      const period = r.every === 'weekly' ? isoWeek(new Date(now)) : t.slice(0, 7);
      const claim = db.prepare('INSERT OR IGNORE INTO marketing_recurring_runs (template_key, period, created_at) VALUES (?,?,?)').run(r.key, period, now);
      if (!claim.changes) continue; // already created for this period: no duplicate job
      const plan = db.prepare('SELECT id FROM marketing_work_plans WHERE id=?').get(r.plan_id); if (!plan) continue;
      const owner = r.owner_id || mgr[0] || null; if (!owner) continue;
      const id = db.nextSequentialId('marketing_plan_work_items', 'MWI-');
      const due = r.every === 'weekly' ? new Date(Date.parse(`${t}T00:00:00Z`) + 6 * C.DAY).toISOString().slice(0, 10) : new Date(Date.UTC(Number(t.slice(0, 4)), Number(t.slice(5, 7)), 0)).toISOString().slice(0, 10);
      db.prepare(`INSERT INTO marketing_plan_work_items (id,plan_id,campaign_id,channel,work_type,title,brief,checklist_json,owner_id,due_date,priority,status,created_by,created_at,updated_at) VALUES (?,?,NULL,?,?,?,?,'[]',?,?, 'medium','planned',?,?,?)`)
        .run(id, plan.id, CHANNELS[r.channel].plan[0], r.work_type, `${r.title} (${period})`, 'Recurring task created by the marketing automation.', owner, due, owner, now, now);
      db.prepare('UPDATE marketing_recurring_runs SET item_id=? WHERE template_key=? AND period=?').run(id, r.key, period);
      out.recurring += 1; notify([owner], `recur:${r.key}:${period}`, `New recurring task: ${r.title}`, `Due ${due}.`);
    }
    db.prepare("UPDATE marketing_sync_runs SET finished_at=?, result='ok', records=? WHERE id=?").run(Date.now(), Object.values(out).reduce((s, v) => s + v, 0), startRun);
  } catch (e) {
    db.prepare("UPDATE marketing_sync_runs SET finished_at=?, result='failed', error=? WHERE id=?").run(Date.now(), String(e.message || e).slice(0, 500), startRun);
    throw e;
  }
  return out;
}

module.exports = { REPORTS, RIGHTS, tasks, reassign, approvalsFor, alertsFor, dashboard, teamView, activityLog, profile, createUtm, listUtm, report, csvOf, exportReport, runSweep, availability };
