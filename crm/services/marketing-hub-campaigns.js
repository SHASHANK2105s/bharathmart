'use strict';

/**
 * Digital Marketing hub - campaigns, budgets, strategy and optimisation (13 Dec 2026).
 * Extends the existing records instead of copying them:
 *   campaigns      marketing_campaigns (+ draft / manager review / pause / performance review / archive, external IDs)
 *   delegations    marketing_budget_delegations: the share of an approved campaign budget an executive may spend
 *   budget changes marketing_budget_revisions (+ kind: increase | reduction | reallocation | exception), Super Admin decides
 *   strategy       marketing_work_plans (+ approval, products, segments, revision history, research contributions)
 *   optimisation   marketing_optimization_reviews (+ supporting data, approval, before / after, A/B variants)
 * Rules: nobody approves their own request; paid campaigns and every budget change are decided by the Super Admin; an
 * organic campaign (no budget) is approved by the configured authority (policy organic_campaign_approver); an executive
 * never spends more than the amount delegated to them, even when the campaign budget is larger.
 */
const C = require('./marketing-hub-core');
const { db, fail, num, txt, money, isDate, isSA, isManager, isExec, guard, assertManager, audit, notify, managerIds, saIds, CHANNELS, channelKey } = C;

const CAMPAIGN_TYPES = ['lead_generation', 'brand_awareness', 'product_launch', 'dealer_recruitment', 'exhibition'];
const STATUS_LABEL = { draft: 'Draft', requested: 'Submitted', approved: 'Approved', rejected: 'Rejected', active: 'Active', paused: 'Paused', completed: 'Completed', cancelled: 'Cancelled', archived: 'Archived' };

function campaignRow(id) { return db.prepare('SELECT * FROM marketing_campaigns WHERE id=?').get(String(id || '')); }
function requireCampaign(user, id) {
  const c = campaignRow(id);
  if (!c || !require('../routes/marketing').campaignVisible(c, user)) fail(404, 'Campaign not found or outside your access scope');
  return c;
}
/** Display stage: Scheduled is an approved campaign whose start date is still ahead; Performance Review a completed one not yet reviewed. */
function stageOf(c, today = C.istToday()) {
  if (c.archived_at) return 'archived';
  if (c.status === 'approved' && c.start_date && c.start_date > today) return 'scheduled';
  if (c.status === 'completed' && !c.performance_reviewed_at) return 'performance_review';
  if (c.status === 'requested' && c.manager_reviewed_at) return 'budget_approval';
  if (c.status === 'requested') return 'manager_review';
  return c.status;
}
const isPaid = (c) => num(c.budget) > 0 || num(c.approved_budget) > 0;

function delegationTotals(campaignId, userId) {
  const granted = num(db.prepare("SELECT COALESCE(SUM(amount),0) n FROM marketing_budget_delegations WHERE campaign_id=? AND user_id=? AND status='active'").get(campaignId, userId).n);
  const spent = num(db.prepare('SELECT COALESCE(SUM(amount),0) n FROM marketing_spend_logs WHERE campaign_id=? AND logged_by=?').get(campaignId, userId).n);
  return { delegated: money(granted), spent: money(spent), remaining: money(granted - spent) };
}

function listCampaigns(user, q = {}) {
  guard(user);
  const desk = require('./marketing-desk').desk(user);
  const byId = new Map(db.prepare('SELECT * FROM marketing_campaigns').all().map((c) => [String(c.id), c]));
  const manager = isManager(user); const names = C.nameMap();
  let rows = (desk.campaigns || []).map((d) => {
    const c = byId.get(String(d.id)) || {};
    const ck = channelKey(c.channel, c.budget);
    const base = { ...d, channel_key: ck, channel_label: ck ? CHANNELS[ck].label : c.channel, stage: stageOf(c), stage_label: STATUS_LABEL[stageOf(c)] || stageOf(c).replace(/_/g, ' '),
      plan_id: c.plan_id || null, external_platform: c.external_platform || null, external_campaign_id: c.external_campaign_id || null,
      industry: c.industry || null, audience: c.target_audience || null, objective: c.objective || null, owner: c.owner_id ? names.get(Number(c.owner_id)) || null : d.requested_by,
      paid: isPaid(c), landing_page_url: c.landing_page_url || null, manager_review_note: c.manager_review_note || null, pause_reason: c.pause_reason || null };
    if (!manager) {
      const mine = delegationTotals(c.id, user.id);
      return { ...base, my_delegation: mine.delegated ? mine : null };
    }
    const dels = db.prepare("SELECT d.*, u.name FROM marketing_budget_delegations d JOIN users u ON u.id=d.user_id WHERE d.campaign_id=? AND d.status IN ('active','requested') ORDER BY d.id").all(c.id);
    return { ...base, delegations: dels.map((x) => ({ id: x.id, user_id: x.user_id, name: x.name, amount: x.amount, status: x.status, ...delegationTotals(c.id, x.user_id) })) };
  });
  if (q.status) rows = rows.filter((r) => r.status === q.status || r.stage === q.status);
  if (q.channel) rows = rows.filter((r) => r.channel_key === q.channel);
  if (q.q) { const s = String(q.q).toLowerCase(); rows = rows.filter((r) => `${r.id} ${r.title} ${r.product || ''}`.toLowerCase().includes(s)); }
  if (q.mine === '1') rows = rows.filter((r) => Number(r.requested_by_id) === Number(user.id) || (r.my_delegation && r.my_delegation.delegated));
  return { rows, statuses: STATUS_LABEL, financial: manager };
}

function createCampaign(user, body = {}) {
  guard(user, 'C');
  const title = txt(body.title, 180); if (title.length < 3) fail(400, 'Enter the campaign name');
  const ck = C.validChannel(txt(body.channel, 20)); C.assertChannel(user, ck);
  const type = txt(body.campaign_type || 'lead_generation', 30); if (!CAMPAIGN_TYPES.includes(type)) fail(400, 'Choose the campaign objective type');
  const start = txt(body.start_date, 10) || null; const end = txt(body.end_date, 10) || null;
  if ((start && !isDate(start)) || (end && !isDate(end)) || (start && end && end < start)) fail(400, 'Check the campaign dates');
  const budget = body.budget === '' || body.budget == null ? null : Number(body.budget);
  if (budget != null && (!Number.isFinite(budget) || budget < 0)) fail(400, 'Proposed budget must be zero or more');
  const leadsT = body.expected_leads === '' || body.expected_leads == null ? null : Math.round(Number(body.expected_leads));
  const revT = body.expected_revenue === '' || body.expected_revenue == null ? null : Number(body.expected_revenue);
  if ((leadsT != null && !(leadsT >= 0)) || (revT != null && !(revT >= 0))) fail(400, 'Targets must be zero or more');
  let state = null;
  if (body.state) { state = require('../routes/settings').canonicalState(body.state); if (!state) fail(400, "Select one of Technopac's operating branch states"); }
  const planId = txt(body.plan_id, 40) || null;
  if (planId && !db.prepare('SELECT id FROM marketing_work_plans WHERE id=?').get(planId)) fail(400, 'Marketing plan not found');
  const landing = C.safeUrl(body.landing_page_url, 'landing page');
  const extPlatform = body.external_campaign_id ? txt(body.external_platform || CHANNELS[ck].label, 40) : null;
  const extId = txt(body.external_campaign_id, 80) || null;
  if (extId && db.prepare('SELECT id FROM marketing_campaigns WHERE external_platform=? AND external_campaign_id=?').get(extPlatform, extId)) fail(409, 'This external campaign is already linked to another CRM campaign');
  const id = db.nextSequentialId('marketing_campaigns', 'MKT-'); const now = Date.now();
  const slug = `${title.toLowerCase().replace(/[^\w\s-]/g, '').replace(/[\s_-]+/g, '-').replace(/^-+|-+$/g, '')}-${id.toLowerCase()}`;
  const submit = body.submit === true || body.submit === '1' || body.submit === 'true';
  db.prepare(`INSERT INTO marketing_campaigns (id,title,channel,campaign_type,target_product,target_audience,objective,state,budget,approved_budget,actual_spend,expected_leads,expected_revenue,
      utm_campaign,landing_page_url,start_date,end_date,status,requested_by,created_at,plan_id,owner_id,industry,geography,external_platform,external_campaign_id,submitted_at)
    VALUES (?,?,?,?,?,?,?,?,?,NULL,0,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, title, CHANNELS[ck].campaign[0], type, txt(body.target_product, 200) || null, txt(body.target_audience, 1000) || null,
    txt(body.objective, 2000), state, budget, leadsT, revT, txt(body.utm_campaign, 120) || slug, landing, start, end, submit ? 'requested' : 'draft', user.id, now, planId, user.id,
    txt(body.industry, 300) || null, txt(body.geography, 300) || null, extPlatform, extId, submit ? now : null);
  if (planId) db.prepare('INSERT OR IGNORE INTO marketing_plan_campaigns (plan_id,campaign_id,linked_by,linked_at) VALUES (?,?,?,?)').run(planId, id, user.id, now);
  audit(user, submit ? 'marketing_campaign_requested' : 'marketing_campaign_drafted', 'marketing_campaign', id, { title, channel: ck, budget, plan_id: planId, external_campaign_id: extId });
  if (submit) { try { require('../routes/notifications').notifyMarketingCampaignRequested(campaignRow(id)); } catch (_) { /* notice only */ } notify(managerIds().filter((m) => m !== user.id), `camp:${id}:submitted`, `Campaign to review: ${title}`, `${CHANNELS[ck].label} campaign submitted by ${user.name || 'a team member'}`); }
  return { id, status: submit ? 'requested' : 'draft' };
}

function submitCampaign(user, id) {
  guard(user, 'E'); const c = requireCampaign(user, id);
  if (Number(c.requested_by) !== Number(user.id) && !isManager(user)) fail(403, 'Only the person who drafted the campaign submits it');
  if (c.status !== 'draft') fail(409, 'Only a draft campaign can be submitted');
  db.prepare("UPDATE marketing_campaigns SET status='requested', submitted_at=? WHERE id=?").run(Date.now(), c.id);
  audit(user, 'marketing_campaign_requested', 'marketing_campaign', c.id, { from: 'draft' });
  try { require('../routes/notifications').notifyMarketingCampaignRequested(campaignRow(c.id)); } catch (_) { /* notice only */ }
  notify(managerIds().filter((m) => m !== user.id), `camp:${c.id}:submitted`, `Campaign to review: ${c.title}`, 'Submitted for manager review');
  return { id: c.id, status: 'requested' };
}

/** Manager review. Organic campaigns are approved here when the policy names the Marketing Manager; paid ones go on to the Super Admin. */
function reviewCampaign(user, id, body = {}) {
  guard(user, 'A'); assertManager(user, 'Only the Digital Marketing Manager reviews campaigns');
  const c = requireCampaign(user, id);
  if (c.status !== 'requested') fail(409, 'This campaign is not waiting for review');
  if (Number(c.requested_by) === Number(user.id) && !isSA(user)) fail(403, 'You cannot review your own campaign', 'OWN_CAMPAIGN');
  const decision = txt(body.decision, 20); const note = txt(body.note, 1000);
  if (!['recommend', 'approve', 'changes', 'reject'].includes(decision)) fail(400, 'Choose recommend, approve, changes or reject');
  if (['changes', 'reject'].includes(decision) && note.length < 5) fail(400, 'Give a short reason');
  const now = Date.now(); const policy = C.getPolicy();
  if (decision === 'changes') {
    db.prepare("UPDATE marketing_campaigns SET status='draft', manager_reviewed_by=?, manager_reviewed_at=?, manager_review_note=? WHERE id=?").run(user.id, now, note, c.id);
    audit(user, 'marketing_campaign_changes_requested', 'marketing_campaign', c.id, { note });
    notify([c.requested_by], `camp:${c.id}:changes:${now}`, `Changes requested: ${c.title}`, note);
    return { id: c.id, status: 'draft' };
  }
  if (decision === 'reject') {
    db.prepare("UPDATE marketing_campaigns SET status='rejected', decided_by=?, decided_at=?, decision_notes=?, manager_reviewed_by=?, manager_reviewed_at=?, manager_review_note=? WHERE id=?").run(user.id, now, note, user.id, now, note, c.id);
    audit(user, 'marketing_campaign_rejected', 'marketing_campaign', c.id, { note, by: 'marketing_manager' });
    notify([c.requested_by], `camp:${c.id}:rejected`, `Campaign rejected: ${c.title}`, note);
    return { id: c.id, status: 'rejected' };
  }
  if (decision === 'approve') {
    if (isPaid(c)) fail(403, 'A campaign with an advertising budget is approved by the Super Admin. Recommend it instead.', 'SUPER_ADMIN_APPROVAL');
    if (policy.organic_campaign_approver !== 'marketing_manager' && !isSA(user)) fail(403, 'The Super Admin approves organic campaigns under the current rules', 'SUPER_ADMIN_APPROVAL');
    db.prepare("UPDATE marketing_campaigns SET status='approved', decided_by=?, decided_at=?, decision_notes=?, approved_budget=NULL, manager_reviewed_by=?, manager_reviewed_at=?, manager_review_note=? WHERE id=?").run(user.id, now, note || 'Organic campaign approved', user.id, now, note || null, c.id);
    audit(user, 'marketing_campaign_approved', 'marketing_campaign', c.id, { organic: true, note });
    notify([c.requested_by], `camp:${c.id}:approved`, `Campaign approved: ${c.title}`, 'Organic campaign - no advertising budget');
    return { id: c.id, status: 'approved' };
  }
  db.prepare('UPDATE marketing_campaigns SET manager_reviewed_by=?, manager_reviewed_at=?, manager_review_note=? WHERE id=?').run(user.id, now, note || 'Recommended', c.id);
  audit(user, 'marketing_campaign_recommended', 'marketing_campaign', c.id, { note });
  notify(saIds(), `camp:${c.id}:recommended`, `Campaign budget to approve: ${c.title}`, `Recommended by ${user.name || 'the Marketing Manager'}; proposed ₹${num(c.budget).toLocaleString('en-IN')}`);
  return { id: c.id, status: 'requested', recommended: true };
}

function setCampaignState(user, id, action, body = {}) {
  guard(user, 'E'); const c = requireCampaign(user, id);
  const owner = Number(c.requested_by) === Number(user.id) || Number(c.owner_id) === Number(user.id);
  if (!owner && !isManager(user)) fail(403, 'Only the campaign owner or the Marketing Manager can do this');
  const now = Date.now(); const note = txt(body.reason || body.note, 1000);
  if (action === 'pause') {
    if (c.status !== 'active') fail(409, 'Only an active campaign can be paused');
    if (note.length < 5) fail(400, 'Say why the campaign is paused');
    db.prepare("UPDATE marketing_campaigns SET status='paused', paused_at=?, pause_reason=? WHERE id=?").run(now, note, c.id);
  } else if (action === 'resume') {
    if (c.status !== 'paused') fail(409, 'Only a paused campaign can be resumed');
    db.prepare("UPDATE marketing_campaigns SET status='active', pause_reason=NULL WHERE id=?").run(c.id);
  } else if (action === 'review') {
    if (c.status !== 'completed') fail(409, 'Review the performance after the campaign is completed');
    if (note.length < 5) fail(400, 'Write the performance review');
    db.prepare('UPDATE marketing_campaigns SET performance_reviewed_at=?, performance_review_note=? WHERE id=?').run(now, note, c.id);
  } else if (action === 'archive') {
    if (!['completed', 'cancelled', 'rejected'].includes(c.status)) fail(409, 'Archive a campaign only after it is completed, cancelled or rejected');
    if (c.status === 'completed' && !c.performance_reviewed_at) fail(409, 'Record the performance review before archiving');
    db.prepare('UPDATE marketing_campaigns SET archived_at=? WHERE id=?').run(now, c.id);
  } else if (action === 'link') {
    const ext = txt(body.external_campaign_id, 80); const platform = txt(body.external_platform, 40);
    if (!ext || !platform) fail(400, 'Enter the platform and its campaign ID');
    const other = db.prepare('SELECT id FROM marketing_campaigns WHERE external_platform=? AND external_campaign_id=? AND id<>?').get(platform, ext, c.id);
    if (other) fail(409, `This external campaign is already linked to ${other.id}`);
    db.prepare('UPDATE marketing_campaigns SET external_platform=?, external_campaign_id=? WHERE id=?').run(platform, ext, c.id);
  } else fail(400, 'Unknown campaign action');
  audit(user, `marketing_campaign_${action === 'review' ? 'performance_reviewed' : action === 'link' ? 'external_linked' : action + 'd'}`, 'marketing_campaign', c.id, { note: note || null, external: body.external_campaign_id || null });
  return { id: c.id, status: campaignRow(c.id).status, stage: stageOf(campaignRow(c.id)) };
}

/* ---------------------------------------------------------------- delegated budgets */
function delegationRow(id) { return db.prepare('SELECT * FROM marketing_budget_delegations WHERE id=?').get(String(id || '')); }
function checkDelegationRoom(c, amount, excludeId) {
  if (!['approved', 'active', 'paused'].includes(c.status) || !(num(c.approved_budget) > 0)) fail(409, 'Delegate only from a campaign with an approved advertising budget', 'BUDGET_NOT_APPROVED');
  const used = num(db.prepare("SELECT COALESCE(SUM(amount),0) n FROM marketing_budget_delegations WHERE campaign_id=? AND status IN ('active','requested') AND id<>?").get(c.id, excludeId || '').n);
  if (used + amount > num(c.approved_budget) + 0.005) fail(409, `Delegations would exceed the approved campaign budget of ₹${num(c.approved_budget).toLocaleString('en-IN')} (₹${money(num(c.approved_budget) - used).toLocaleString('en-IN')} left to delegate)`, 'BUDGET_EXCEEDED');
  const cap = C.getPolicy().delegation_max_amount;
  if (cap > 0 && amount > cap) fail(409, `One delegation may not exceed ₹${cap.toLocaleString('en-IN')} (Super Admin rule)`, 'DELEGATION_CAP');
}
function grantDelegation(user, body = {}) {
  guard(user, 'E'); assertManager(user, 'Only the Digital Marketing Manager delegates budget');
  const c = requireCampaign(user, body.campaign_id);
  const exec = db.prepare("SELECT id, name, tier, designation FROM users WHERE id=? AND is_active=1 AND tier='sub_marketer'").get(Number(body.user_id));
  if (!exec) fail(400, 'Choose an active Digital Marketing Executive');
  const ck = channelKey(c.channel, c.budget); if (ck && !C.userChannels(exec).includes(ck)) fail(400, `${exec.name}'s responsibilities do not include ${CHANNELS[ck].label}`);
  const amount = money(body.amount); if (!(amount > 0)) fail(400, 'Enter a positive amount');
  const reason = txt(body.reason, 500); if (reason.length < 5) fail(400, 'Give a reason for the delegation');
  checkDelegationRoom(c, amount);
  const saAbove = C.getPolicy().delegation_sa_approval_above;
  const needsSA = saAbove > 0 && amount > saAbove && !isSA(user);
  const id = C.nextId('marketing_budget_delegations', 'MBD-'); const now = Date.now();
  db.prepare(`INSERT INTO marketing_budget_delegations (id,campaign_id,user_id,amount,reason,status,granted_by,granted_at,requested_by,requested_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run(id, c.id, exec.id, amount, reason, needsSA ? 'requested' : 'active', needsSA ? null : user.id, needsSA ? null : now, user.id, now);
  audit(user, needsSA ? 'marketing_delegation_requested' : 'marketing_delegation_granted', 'marketing_budget_delegation', id, { campaign_id: c.id, user_id: exec.id, amount, reason });
  if (needsSA) notify(saIds(), `del:${id}:request`, `Budget delegation to approve: ₹${amount.toLocaleString('en-IN')}`, `${c.title} → ${exec.name}`);
  else notify([exec.id], `del:${id}:granted`, `Advertising budget delegated: ₹${amount.toLocaleString('en-IN')}`, `${c.title}. You may log spend up to this amount.`);
  return { id, status: needsSA ? 'requested' : 'active' };
}
function requestDelegation(user, body = {}) {
  guard(user, 'C'); if (!isExec(user)) fail(403, 'Executives request delegated budget; the Manager grants it');
  const c = requireCampaign(user, body.campaign_id);
  const amount = money(body.amount); if (!(amount > 0)) fail(400, 'Enter a positive amount');
  const reason = txt(body.reason, 500); if (reason.length < 5) fail(400, 'Say why you need this budget');
  checkDelegationRoom(c, amount);
  const id = C.nextId('marketing_budget_delegations', 'MBD-'); const now = Date.now();
  db.prepare("INSERT INTO marketing_budget_delegations (id,campaign_id,user_id,amount,reason,status,requested_by,requested_at) VALUES (?,?,?,?,?,'requested',?,?)").run(id, c.id, user.id, amount, reason, user.id, now);
  audit(user, 'marketing_delegation_requested', 'marketing_budget_delegation', id, { campaign_id: c.id, amount, reason });
  notify(managerIds(), `del:${id}:request`, `Budget delegation request: ₹${amount.toLocaleString('en-IN')}`, `${user.name || 'An executive'} - ${c.title}`);
  return { id, status: 'requested' };
}
function decideDelegation(user, id, body = {}) {
  guard(user, 'A'); const d = delegationRow(id); if (!d) fail(404, 'Delegation request not found');
  if (d.status !== 'requested') fail(409, 'This request has already been decided');
  if (Number(d.requested_by) === Number(user.id) || Number(d.user_id) === Number(user.id)) fail(403, 'You cannot approve your own budget request', 'OWN_REQUEST');
  const saAbove = C.getPolicy().delegation_sa_approval_above;
  if (!isSA(user)) { assertManager(user); if (saAbove > 0 && num(d.amount) > saAbove) fail(403, 'This amount is decided by the Super Admin', 'SUPER_ADMIN_APPROVAL'); }
  const decision = txt(body.decision, 20); const note = txt(body.note, 500);
  if (!['approved', 'rejected'].includes(decision)) fail(400, 'Choose approve or reject');
  if (decision === 'rejected' && note.length < 5) fail(400, 'Give a reason for rejecting');
  const c = campaignRow(d.campaign_id); const now = Date.now();
  if (decision === 'approved') checkDelegationRoom(c, num(d.amount), d.id);
  db.prepare('UPDATE marketing_budget_delegations SET status=?, decided_by=?, decided_at=?, decision_note=?, granted_by=?, granted_at=? WHERE id=?')
    .run(decision === 'approved' ? 'active' : 'rejected', user.id, now, note || null, decision === 'approved' ? user.id : null, decision === 'approved' ? now : null, d.id);
  audit(user, `marketing_delegation_${decision}`, 'marketing_budget_delegation', d.id, { amount: d.amount, note });
  notify([d.user_id], `del:${d.id}:${decision}`, `Budget delegation ${decision}: ₹${num(d.amount).toLocaleString('en-IN')}`, `${c ? c.title : d.campaign_id}${note ? ` - ${note}` : ''}`);
  return { id: d.id, status: decision === 'approved' ? 'active' : 'rejected' };
}
function revokeDelegation(user, id, body = {}) {
  guard(user, 'E'); assertManager(user); const d = delegationRow(id); if (!d) fail(404, 'Delegation not found');
  if (d.status !== 'active') fail(409, 'Only an active delegation can be withdrawn');
  const reason = txt(body.reason, 500); if (reason.length < 5) fail(400, 'Give a reason');
  db.prepare("UPDATE marketing_budget_delegations SET status='revoked', revoked_by=?, revoked_at=?, revoke_reason=? WHERE id=?").run(user.id, Date.now(), reason, d.id);
  audit(user, 'marketing_delegation_revoked', 'marketing_budget_delegation', d.id, { reason });
  notify([d.user_id], `del:${d.id}:revoked`, 'Delegated budget withdrawn', reason);
  return { id: d.id, status: 'revoked' };
}
/** Called by POST /api/marketing/:id/spend: an executive spends only within their own delegation. */
function assertExecutiveSpend(user, campaign, amount) {
  if (!isExec(user)) return;
  const t = delegationTotals(campaign.id, user.id);
  if (!(t.delegated > 0)) { const e = new Error('No advertising budget is delegated to you for this campaign'); e.status = 403; e.code = 'NO_DELEGATED_BUDGET'; throw e; }
  if (t.spent + num(amount) > t.delegated + 0.005) { const e = new Error(`This exceeds your delegated budget of ₹${t.delegated.toLocaleString('en-IN')} (₹${Math.max(0, t.remaining).toLocaleString('en-IN')} left)`); e.status = 409; e.code = 'DELEGATED_BUDGET_EXCEEDED'; throw e; }
}
function myDelegations(user) {
  guard(user);
  const rows = db.prepare('SELECT d.*, c.title, c.channel, c.status AS campaign_status FROM marketing_budget_delegations d JOIN marketing_campaigns c ON c.id=d.campaign_id WHERE d.user_id=? ORDER BY d.requested_at DESC').all(user.id);
  return rows.map((d) => ({ id: d.id, campaign_id: d.campaign_id, campaign: d.title, channel: d.channel, status: d.status, amount: d.amount, reason: d.reason, decision_note: d.decision_note, ...(d.status === 'active' ? delegationTotals(d.campaign_id, user.id) : {}) }));
}

/* ---------------------------------------------------------------- budget changes (Super Admin decides) */
function allocationRemaining(a) { const wp = require('./marketing-workplan'); const actual = wp.allocationActual(a.plan_id, a.channel, a.budget_month); return { actual, remaining: money(num(a.approved_amount) - actual) }; }
function requestBudgetChange(user, allocationId, body = {}) {
  guard(user, 'C'); assertManager(user, 'Budget changes are requested by the Digital Marketing Manager');
  if (isSA(user)) fail(403, 'The Super Admin decides budget changes and cannot request their own');
  const a = db.prepare('SELECT * FROM marketing_budget_allocations WHERE id=?').get(String(allocationId || ''));
  if (!a) fail(404, 'Budget allocation not found');
  if (a.status !== 'approved') fail(409, 'Change only an approved allocation; a new allocation is requested from the plan');
  if (db.prepare("SELECT id FROM marketing_budget_revisions WHERE allocation_id=? AND status='requested'").get(a.id)) fail(409, 'A change to this allocation is already waiting for a decision');
  const kind = txt(body.kind, 20); if (!['increase', 'reduction', 'reallocation', 'exception'].includes(kind)) fail(400, 'Choose increase, reduction, reallocation or exception');
  const amount = money(body.amount); if (!(amount > 0)) fail(400, 'Enter a positive amount');
  const reason = txt(body.reason, 1000); if (reason.length < 10) fail(400, 'Explain the change (at least 10 characters)');
  const { remaining } = allocationRemaining(a);
  let target = null;
  if (['reduction', 'reallocation'].includes(kind) && amount > remaining + 0.005) fail(409, `Only ₹${Math.max(0, remaining).toLocaleString('en-IN')} of this allocation is unspent`);
  if (kind === 'reallocation') {
    target = db.prepare('SELECT * FROM marketing_budget_allocations WHERE id=?').get(txt(body.target_allocation_id, 40));
    if (!target || target.id === a.id || target.status !== 'approved') fail(400, 'Choose another approved allocation to move the budget to');
  }
  const id = C.nextId('marketing_budget_revisions', 'MBR-'); const now = Date.now();
  db.prepare(`INSERT INTO marketing_budget_revisions (id,allocation_id,requested_amount,status,reason,requested_by,created_at,updated_at,kind,target_allocation_id)
    VALUES (?,?,?,'requested',?,?,?,?,?,?)`).run(id, a.id, amount, reason, user.id, now, now, kind, target ? target.id : null);
  audit(user, `marketing_budget_${kind}_requested`, 'marketing_budget_revision', id, { allocation_id: a.id, amount, target_allocation_id: target ? target.id : null, reason });
  notify(saIds(), `brev:${id}`, `Marketing budget ${kind} to decide: ₹${amount.toLocaleString('en-IN')}`, `${a.channel} ${a.budget_month}: ${reason}`);
  return { id, status: 'requested', kind };
}
function decideBudgetChange(user, id, body = {}) {
  guard(user, 'A'); if (!isSA(user)) fail(403, 'Only the Super Admin decides marketing budget changes', 'SUPER_ADMIN_APPROVAL');
  const r = db.prepare('SELECT * FROM marketing_budget_revisions WHERE id=?').get(String(id || '')); if (!r) fail(404, 'Budget change not found');
  if (r.status !== 'requested') fail(409, 'This change has already been decided');
  if (Number(r.requested_by) === Number(user.id)) fail(403, 'You cannot approve your own budget request', 'OWN_REQUEST');
  const decision = txt(body.decision, 20); const note = txt(body.reason || body.note, 1000);
  if (!['approved', 'rejected'].includes(decision)) fail(400, 'Choose approve or reject');
  if (decision === 'rejected' && note.length < 5) fail(400, 'Give a reason for rejecting');
  const a = db.prepare('SELECT * FROM marketing_budget_allocations WHERE id=?').get(r.allocation_id);
  const amount = decision === 'approved' ? money(body.approved_amount == null || body.approved_amount === '' ? r.requested_amount : body.approved_amount) : null;
  if (decision === 'approved' && !(amount > 0 && amount <= num(r.requested_amount) + 0.005)) fail(400, 'Approve a positive amount, not more than requested');
  const now = Date.now(); const kind = r.kind || 'increase';
  db.transaction(() => {
    if (decision === 'approved') {
      if (kind === 'increase' || kind === 'exception') db.prepare('UPDATE marketing_budget_allocations SET approved_amount=approved_amount+?, updated_at=? WHERE id=?').run(amount, now, a.id);
      else {
        const { remaining } = allocationRemaining(a);
        if (amount > remaining + 0.005) fail(409, 'The unspent amount is now lower than this change');
        db.prepare('UPDATE marketing_budget_allocations SET approved_amount=approved_amount-?, updated_at=? WHERE id=?').run(amount, now, a.id);
        if (kind === 'reallocation') db.prepare('UPDATE marketing_budget_allocations SET approved_amount=approved_amount+?, updated_at=? WHERE id=?').run(amount, now, r.target_allocation_id);
      }
    }
    db.prepare('UPDATE marketing_budget_revisions SET status=?, approved_amount=?, decision_reason=?, decided_by=?, decided_at=?, updated_at=? WHERE id=?').run(decision, amount, note || 'Approved', user.id, now, now, r.id);
  })();
  audit(user, `marketing_budget_${kind}_${decision}`, 'marketing_budget_revision', r.id, { allocation_id: a.id, target_allocation_id: r.target_allocation_id, amount, note });
  notify([r.requested_by], `brev:${r.id}:${decision}`, `Budget ${kind} ${decision}`, `${a.channel} ${a.budget_month}${note ? `: ${note}` : ''}`);
  return { id: r.id, status: decision, kind, approved_amount: amount };
}

/** Accounts / Finance (or Super Admin) records an invoice's payment; Marketing never marks invoices paid (brief s32). */
function setCostPayment(user, costId, body = {}) {
  C.ensureSchema();
  if (!C.isAccounts(user)) fail(403, 'Only Accounts / Finance records invoice payments', 'ACCOUNTS_ONLY');
  const cost = db.prepare('SELECT * FROM marketing_plan_costs WHERE id=?').get(String(costId || '')); if (!cost) fail(404, 'Marketing cost not found');
  const status = txt(body.payment_status, 20); if (!['unpaid', 'paid'].includes(status)) fail(400, 'Choose unpaid or paid');
  const paid = status === 'paid' ? txt(body.paid_date, 10) : null; if (status === 'paid' && !isDate(paid)) fail(400, 'Enter the payment date');
  db.prepare('UPDATE marketing_plan_costs SET payment_status=?, paid_date=?, payment_updated_by=?, payment_updated_at=? WHERE id=?').run(status, paid, user.id, Date.now(), cost.id);
  audit(user, 'marketing_cost_payment_updated', 'marketing_plan_cost', cost.id, { old: cost.payment_status, new: status, paid_date: paid });
  return { id: cost.id, payment_status: status, paid_date: paid };
}

function budgetOverview(user, q = {}) {
  guard(user);
  if (!isManager(user)) return { financial: false, delegations: myDelegations(user) };
  const wp = require('./marketing-workplan'); const data = wp.list(user);
  const month = /^\d{4}-\d{2}$/.test(String(q.month || '')) ? q.month : C.istToday().slice(0, 7);
  const today = C.istToday(); const daysInMonth = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();
  const elapsed = month < today.slice(0, 7) ? daysInMonth : month > today.slice(0, 7) ? 0 : Number(today.slice(8, 10));
  const allocations = (data.allocations || []).map((a) => {
    const util = num(a.approved_amount) ? money(num(a.actual_spend) / num(a.approved_amount) * 100) : null;
    const forecast = a.budget_month === month && elapsed > 0 ? money(num(a.actual_spend) / elapsed * daysInMonth) : a.budget_month < month ? num(a.actual_spend) : null;
    return { ...a, utilisation_pct: util, variance: a.approved_amount == null ? null : money(num(a.approved_amount) - num(a.actual_spend)), forecast, overspend_risk: forecast != null && a.approved_amount != null && forecast > num(a.approved_amount) };
  });
  const revisions = db.prepare(`SELECT r.*, a.plan_id, a.channel, a.budget_month, u.name AS requested_by_name FROM marketing_budget_revisions r JOIN marketing_budget_allocations a ON a.id=r.allocation_id LEFT JOIN users u ON u.id=r.requested_by ORDER BY r.created_at DESC LIMIT 200`).all();
  const delegations = db.prepare('SELECT d.*, c.title, u.name FROM marketing_budget_delegations d JOIN marketing_campaigns c ON c.id=d.campaign_id JOIN users u ON u.id=d.user_id ORDER BY d.requested_at DESC LIMIT 200').all()
    .map((d) => ({ ...d, ...(d.status === 'active' ? delegationTotals(d.campaign_id, d.user_id) : {}) }));
  const costs = (data.costs || []).map((c) => ({ ...c, total: money(num(c.amount) + num(c.gst_amount)) }));
  const monthRows = allocations.filter((a) => a.budget_month === month);
  const sum = (rows, k) => money(rows.reduce((s, x) => s + num(x[k]), 0));
  return {
    financial: true, month, allocations, revisions, delegations, costs, plans: data.plans.map((p) => ({ id: p.id, title: p.title })),
    totals: { planned: sum(monthRows, 'planned_amount'), approved: sum(monthRows.filter((a) => a.status === 'approved'), 'approved_amount'), actual: sum(monthRows, 'actual_spend'),
      remaining: sum(monthRows.filter((a) => a.status === 'approved'), 'remaining'), requested: monthRows.filter((a) => a.status === 'requested').length + revisions.filter((r) => r.status === 'requested').length,
      committed: sum(delegations.filter((d) => d.status === 'active'), 'remaining'), forecast: sum(monthRows, 'forecast'),
      agency: money(costs.filter((c) => c.cost_type === 'agency' && c.budget_month === month).reduce((s, c) => s + c.total, 0)),
      production: money(costs.filter((c) => c.cost_type === 'production' && c.budget_month === month).reduce((s, c) => s + c.total, 0)),
      gst: money(costs.filter((c) => c.budget_month === month).reduce((s, c) => s + num(c.gst_amount), 0)),
      unpaid_invoices: costs.filter((c) => c.payment_status !== 'paid').length },
    warn_pct: (() => { try { return require('./ops-rules').getRules().marketing_budget_warn_pct; } catch (_) { return 80; } })(),
  };
}

/* ---------------------------------------------------------------- strategy & master plan */
/** Plans the user can open: executives see the shared (non-archived) master plans without money; managers keep the workplan scope. */
function visiblePlans(user) {
  guard(user);
  if (isExec(user)) return db.prepare("SELECT * FROM marketing_work_plans WHERE status<>'archived' ORDER BY start_date DESC, created_at DESC").all()
    .map((p) => { const { revenue_target, proposed_budget, channels_json, channel_objectives_json, ...rest } = p; void revenue_target; void proposed_budget; void channels_json; void channel_objectives_json; return rest; });
  return require('./marketing-workplan').list(user).plans;
}
function planVisible(user, id) {
  const wp = require('./marketing-workplan'); const p = db.prepare('SELECT * FROM marketing_work_plans WHERE id=?').get(String(id || ''));
  if (!p) fail(404, 'Marketing plan not found');
  // The master plan is shared with the marketing team (spec 2.16: executives contribute research and optimisation
  // proposals); executives see it without money fields (planDetail). Managers keep the workplan's own scope rule.
  const seen = (isExec(user) && p.status !== 'archived') || wp.list(user).plans.some((x) => x.id === p.id); if (!seen) fail(404, 'Marketing plan not found');
  return p;
}
function planDetail(user, id) {
  guard(user); const p = planVisible(user, id); const manager = isManager(user); const names = C.nameMap();
  const items = db.prepare('SELECT status FROM marketing_plan_work_items WHERE plan_id=?').all(p.id);
  const done = items.filter((x) => x.status === 'done').length;
  const research = db.prepare('SELECT * FROM marketing_plan_research WHERE plan_id=? ORDER BY created_at DESC').all(p.id).map((r) => ({ ...r, author: names.get(Number(r.created_by)) || null }));
  const versions = db.prepare('SELECT id, reason, created_by, created_at FROM marketing_plan_versions WHERE plan_id=? ORDER BY created_at DESC LIMIT 50').all(p.id).map((v) => ({ ...v, author: names.get(Number(v.created_by)) || null }));
  const campaigns = db.prepare('SELECT c.id, c.title, c.channel, c.status FROM marketing_plan_campaigns pc JOIN marketing_campaigns c ON c.id=pc.campaign_id WHERE pc.plan_id=?').all(p.id);
  const history = db.prepare("SELECT a.action, a.details, a.created_at, u.name actor FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id WHERE a.entity_type='marketing_work_plan' AND a.entity_id=? ORDER BY a.created_at DESC LIMIT 60").all(p.id);
  let channels = []; try { channels = JSON.parse(p.channels_json || '[]'); } catch (_) { channels = []; }
  let objectives = {}; try { objectives = JSON.parse(p.channel_objectives_json || '{}'); } catch (_) { objectives = {}; }
  const out = { ...p, channels, channel_objectives: objectives, progress_pct: items.length ? Math.round(done / items.length * 100) : 0, work_total: items.length, work_done: done,
    research, versions, campaigns, history, owner: names.get(Number(p.owner_id)) || null, approver: p.approved_by ? names.get(Number(p.approved_by)) || null : null };
  if (!manager) { delete out.revenue_target; delete out.proposed_budget; delete out.channels_json; delete out.channel_objectives_json; out.history = history.map((h) => ({ action: h.action, actor: h.actor, created_at: h.created_at })); out.versions = versions.map((v) => ({ id: v.id, author: v.author, created_at: v.created_at })); }
  return out;
}
function snapshotPlan(user, p, reason) {
  db.prepare('INSERT INTO marketing_plan_versions (plan_id, snapshot_json, reason, created_by, created_at) VALUES (?,?,?,?,?)').run(p.id, JSON.stringify(p), txt(reason, 300) || null, user.id, Date.now());
}
function updatePlanExtra(user, id, body = {}) {
  guard(user, 'E'); assertManager(user); const p = planVisible(user, id);
  const fields = ['products', 'segments', 'states_cities', 'key_activities', 'personas'];
  const next = Object.fromEntries(fields.map((k) => [k, body[k] == null ? p[k] : txt(body[k], 4000)]));
  let channels = p.channels_json;
  if (body.channels != null) { const list = (Array.isArray(body.channels) ? body.channels : String(body.channels).split(',')).map((x) => String(x).trim()).filter(Boolean); if (list.some((k) => !CHANNELS[k])) fail(400, 'Unknown channel in the plan'); channels = JSON.stringify(list); }
  const proposed = body.proposed_budget == null ? p.proposed_budget : (body.proposed_budget === '' ? null : money(body.proposed_budget));
  if (proposed != null && proposed < 0) fail(400, 'Proposed budget must be zero or more');
  snapshotPlan(user, p, txt(body.reason, 300) || 'Plan details updated');
  const targetsChanged = p.approval_status === 'approved' && num(proposed) !== num(p.proposed_budget);
  db.prepare(`UPDATE marketing_work_plans SET products=?, segments=?, states_cities=?, key_activities=?, personas=?, channels_json=?, proposed_budget=?, approval_status=?, updated_at=? WHERE id=?`)
    .run(next.products, next.segments, next.states_cities, next.key_activities, next.personas, channels, proposed, targetsChanged ? 'submitted' : p.approval_status, Date.now(), p.id);
  audit(user, targetsChanged ? 'marketing_plan_reapproval_required' : 'marketing_plan_details_updated', 'marketing_work_plan', p.id, { proposed_budget: { old: p.proposed_budget, new: proposed } });
  if (targetsChanged) notify(saIds(), `plan:${p.id}:resubmit:${Date.now()}`, `Marketing plan to re-approve: ${p.title}`, 'The proposed budget changed after approval');
  return { id: p.id, approval_status: targetsChanged ? 'submitted' : p.approval_status };
}
function submitPlan(user, id) {
  guard(user, 'E'); assertManager(user); const p = planVisible(user, id);
  if (!['draft', 'rejected', 'changes_requested'].includes(p.approval_status || 'draft')) fail(409, 'This plan is already submitted or approved');
  snapshotPlan(user, p, 'Submitted for approval');
  db.prepare("UPDATE marketing_work_plans SET approval_status='submitted', submitted_at=?, updated_at=? WHERE id=?").run(Date.now(), Date.now(), p.id);
  audit(user, 'marketing_plan_submitted', 'marketing_work_plan', p.id, {});
  notify(saIds(), `plan:${p.id}:submitted:${Date.now()}`, `Marketing plan to approve: ${p.title}`, `${p.start_date} to ${p.end_date}`);
  return { id: p.id, approval_status: 'submitted' };
}
function decidePlan(user, id, body = {}) {
  guard(user, 'A'); if (!isSA(user)) fail(403, 'The Super Admin approves the marketing master plan', 'SUPER_ADMIN_APPROVAL');
  const p = db.prepare('SELECT * FROM marketing_work_plans WHERE id=?').get(String(id || '')); if (!p) fail(404, 'Marketing plan not found');
  if (p.approval_status !== 'submitted') fail(409, 'This plan is not waiting for approval');
  if (Number(p.created_by) === Number(user.id)) fail(403, 'You cannot approve your own plan', 'OWN_REQUEST');
  const decision = txt(body.decision, 30); const note = txt(body.note, 1000);
  if (!['approved', 'rejected', 'changes_requested'].includes(decision)) fail(400, 'Choose approve, reject or ask for changes');
  if (decision !== 'approved' && note.length < 5) fail(400, 'Give a reason');
  db.prepare('UPDATE marketing_work_plans SET approval_status=?, approved_by=?, approved_at=?, approval_note=?, updated_at=? WHERE id=?').run(decision, user.id, Date.now(), note || null, Date.now(), p.id);
  audit(user, `marketing_plan_${decision}`, 'marketing_work_plan', p.id, { note });
  notify([p.created_by], `plan:${p.id}:${decision}:${Date.now()}`, `Marketing plan ${decision.replace('_', ' ')}: ${p.title}`, note || '');
  return { id: p.id, approval_status: decision };
}
function addResearch(user, planId, body = {}) {
  guard(user, 'C'); const p = planVisible(user, planId);
  const kind = txt(body.kind, 20); if (!['competitor', 'keyword', 'audience', 'other'].includes(kind)) fail(400, 'Choose competitor, keyword, audience or other research');
  const text = txt(body.body, 4000); if (text.length < 5) fail(400, 'Write the research note');
  const r = db.prepare('INSERT INTO marketing_plan_research (plan_id, kind, body, created_by, created_at) VALUES (?,?,?,?,?)').run(p.id, kind, text, user.id, Date.now());
  audit(user, 'marketing_plan_research_added', 'marketing_work_plan', p.id, { kind, research_id: r.lastInsertRowid });
  return { id: r.lastInsertRowid };
}

/* ---------------------------------------------------------------- feedback & optimisation */
const OPT_TYPES = ['pause', 'scale', 'ab_test', 'seo_refresh', 'retargeting', 'conversion', 'landing_page', 'other'];
const jsonNum = (v) => { const o = v && typeof v === 'object' && !Array.isArray(v) ? v : {}; const out = {}; for (const [k, x] of Object.entries(o)) { const n = Number(x); if (txt(k, 40) && Number.isFinite(n)) out[txt(k, 40)] = n; } return out; };
const variantsOf = (v) => (Array.isArray(v) ? v : []).slice(0, 6).map((x) => ({ name: txt(x && x.name, 60) || 'Variant', impressions: num(x && x.impressions), clicks: num(x && x.clicks), leads: num(x && x.leads), conversions: num(x && x.conversions) }));
function compare(before, after) {
  const out = {}; for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (before[k] == null || after[k] == null) continue; const d = money(after[k] - before[k]);
    out[k] = { before: before[k], after: after[k], change: d, change_pct: before[k] ? money(d / before[k] * 100) : null };
  } return out;
}
function listOptimisations(user) {
  guard(user); const names = C.nameMap();
  const plans = visiblePlans(user).map((p) => p.id);
  if (!plans.length) return { rows: [], types: OPT_TYPES };
  let rows = db.prepare(`SELECT * FROM marketing_optimization_reviews WHERE plan_id IN (${plans.map(() => '?').join(',')}) ORDER BY review_date DESC, created_at DESC`).all(...plans);
  if (!isManager(user)) rows = rows.filter((r) => Number(r.owner_id) === Number(user.id) || Number(r.created_by) === Number(user.id));
  return { types: OPT_TYPES, rows: rows.map((r) => {
    let before = {}; let after = {}; let variants = []; try { before = JSON.parse(r.before_metrics_json || '{}'); after = JSON.parse(r.after_metrics_json || '{}'); variants = JSON.parse(r.variants_json || '[]'); } catch (_) { /* legacy */ }
    return { ...r, owner: names.get(Number(r.owner_id)) || null, creator: names.get(Number(r.created_by)) || null, issue: r.hypothesis, proposed_improvement: r.decision, before, after, variants,
      comparison: compare(before, after), variant_results: variants.map((v) => ({ ...v, ctr_pct: v.impressions ? money(v.clicks / v.impressions * 100) : null, conversion_pct: v.clicks ? money(v.conversions / v.clicks * 100) : null })) };
  }) };
}
function createOptimisation(user, body = {}) {
  guard(user, 'C'); planVisible(user, body.plan_id);
  const title = txt(body.title, 180); const type = txt(body.action_type, 30); const reviewDate = txt(body.review_date, 10) || C.istToday();
  if (title.length < 3 || !OPT_TYPES.includes(type) || !isDate(reviewDate)) fail(400, 'Enter a title, the improvement type and the review date');
  const issue = txt(body.issue, 2000); const proposed = txt(body.proposed_improvement, 2000); const support = txt(body.supporting_data, 2000);
  if (issue.length < 5 || proposed.length < 5 || support.length < 3) fail(400, 'Describe the issue, the supporting data and the proposed improvement');
  if (body.campaign_id) requireCampaign(user, body.campaign_id);
  const owner = body.owner_id ? db.prepare("SELECT id FROM users WHERE id=? AND is_active=1 AND tier IN ('marketing_manager','sub_marketer')").get(Number(body.owner_id)) : { id: user.id };
  if (!owner) fail(400, 'Choose an active marketing employee');
  if (!isManager(user) && Number(owner.id) !== Number(user.id)) fail(403, 'Executives record their own recommendations');
  const id = C.nextId('marketing_optimization_reviews', 'MOR-'); const now = Date.now();
  const approval = isManager(user) ? 'approved' : 'pending';
  db.prepare(`INSERT INTO marketing_optimization_reviews (id,plan_id,campaign_id,review_period,review_date,action_type,title,hypothesis,decision,owner_id,due_date,status,created_by,created_at,updated_at,
      channel,supporting_data,expected_outcome,before_metrics_json,approval_status,approved_by,approved_at,variants_json) VALUES (?,?,?,?,?,?,?,?,?,?,?,'planned',?,?,?,?,?,?,?,?,?,?,?)`)
    .run(id, txt(body.plan_id, 40), txt(body.campaign_id, 40) || null, ['daily', 'weekly', 'monthly'].includes(body.review_period) ? body.review_period : 'weekly', reviewDate, type, title, issue, proposed, owner.id,
      isDate(body.due_date) ? body.due_date : null, user.id, now, now, C.CHANNELS[body.channel] ? body.channel : null, support, txt(body.expected_outcome, 1000) || null,
      JSON.stringify(jsonNum(body.before_metrics)), approval, isManager(user) ? user.id : null, isManager(user) ? now : null, JSON.stringify(variantsOf(body.variants)));
  audit(user, 'marketing_optimization_created', 'marketing_optimization_review', id, { action_type: type, approval_status: approval });
  if (approval === 'pending') notify(managerIds(), `opt:${id}:review`, `Optimisation to approve: ${title}`, proposed);
  return { id, approval_status: approval };
}
function decideOptimisation(user, id, body = {}) {
  guard(user, 'A'); assertManager(user);
  const r = db.prepare('SELECT * FROM marketing_optimization_reviews WHERE id=?').get(String(id || '')); if (!r) fail(404, 'Optimisation not found');
  if (r.approval_status !== 'pending') fail(409, 'This recommendation is not waiting for approval');
  if (Number(r.created_by) === Number(user.id)) fail(403, 'You cannot approve your own recommendation', 'OWN_REQUEST');
  const decision = txt(body.decision, 20); if (!['approved', 'rejected'].includes(decision)) fail(400, 'Choose approve or reject');
  const note = txt(body.note, 1000); if (decision === 'rejected' && note.length < 5) fail(400, 'Give a reason');
  db.prepare("UPDATE marketing_optimization_reviews SET approval_status=?, approved_by=?, approved_at=?, status=CASE WHEN ?='rejected' THEN 'cancelled' ELSE status END, final_review=COALESCE(final_review, ?), updated_at=? WHERE id=?")
    .run(decision, user.id, Date.now(), decision, decision === 'rejected' ? note : null, Date.now(), r.id);
  audit(user, `marketing_optimization_${decision}`, 'marketing_optimization_review', r.id, { note });
  notify([r.created_by], `opt:${r.id}:${decision}`, `Optimisation ${decision}: ${r.title}`, note || '');
  return { id: r.id, approval_status: decision };
}
function updateOptimisation(user, id, body = {}) {
  guard(user, 'E');
  const r = db.prepare('SELECT * FROM marketing_optimization_reviews WHERE id=?').get(String(id || '')); if (!r) fail(404, 'Optimisation not found');
  if (!isManager(user) && Number(r.owner_id) !== Number(user.id)) fail(403, 'This recommendation belongs to another person');
  const status = body.status == null ? r.status : txt(body.status, 20);
  if (!['planned', 'in_progress', 'done', 'blocked', 'cancelled'].includes(status)) fail(400, 'Choose a valid status');
  if (['in_progress', 'done'].includes(status) && !['approved', 'not_required'].includes(r.approval_status)) fail(409, 'Implement a recommendation only after it is approved', 'NOT_APPROVED');
  const impl = body.implementation_date == null ? r.implementation_date : (isDate(body.implementation_date) ? body.implementation_date : fail(400, 'Enter a valid implementation date'));
  const after = body.after_metrics == null ? r.after_metrics_json : JSON.stringify(jsonNum(body.after_metrics));
  const before = body.before_metrics == null ? r.before_metrics_json : JSON.stringify(jsonNum(body.before_metrics));
  const variants = body.variants == null ? r.variants_json : JSON.stringify(variantsOf(body.variants));
  const finalReview = body.final_review == null ? r.final_review : txt(body.final_review, 2000);
  if (status === 'done' && (!finalReview || finalReview.length < 5)) fail(400, 'Write the final review before closing');
  db.prepare('UPDATE marketing_optimization_reviews SET status=?, implementation_date=?, after_metrics_json=?, before_metrics_json=?, variants_json=?, final_review=?, result=COALESCE(?, result), updated_at=? WHERE id=?')
    .run(status, impl, after, before, variants, finalReview, body.result == null ? null : txt(body.result, 2000), Date.now(), r.id);
  audit(user, 'marketing_optimization_updated', 'marketing_optimization_review', r.id, { previous_status: r.status, status });
  return { id: r.id, status };
}

module.exports = {
  CAMPAIGN_TYPES, STATUS_LABEL, stageOf, isPaid, delegationTotals, listCampaigns, createCampaign, submitCampaign, reviewCampaign, setCampaignState,
  grantDelegation, requestDelegation, decideDelegation, revokeDelegation, assertExecutiveSpend, myDelegations,
  requestBudgetChange, decideBudgetChange, setCostPayment, budgetOverview,
  planDetail, updatePlanExtra, submitPlan, decidePlan, addResearch, planVisible, visiblePlans,
  OPT_TYPES, listOptimisations, createOptimisation, decideOptimisation, updateOptimisation,
};
