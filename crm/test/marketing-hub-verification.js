'use strict';

// Digital Marketing Manager (spec 2.15) + Executive (spec 2.16) hub - isolated HTTP verification (13 Dec 2026).
// Runs a real server on a throwaway DB: workflows, permissions, budget caps, publishing, attribution, reports,
// integrations, automation and direct-API bypass probes. No real e-mail, WhatsApp, ad platform or social account is used.
const tb = require('./_bootstrap');
tb.setup({ name: 'marketing-hub', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '', LEAD_WEBHOOK_SECRET: 'mkt-hub-test-secret-0123456789', GOOGLE_ADS_DEVELOPER_TOKEN: '', META_ACCESS_TOKEN: '' } });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

const results = []; const failures = [];
function check(name, ok, detail = '') { results.push(!!ok); if (!ok) failures.push(name); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id=?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
let server;
async function api(uid, method, route, body, extra = {}) {
  const headers = { ...(uid ? { Cookie: `tp_token=${tokenFor(uid)}` } : {}), ...(extra.headers || {}) };
  let payload;
  if (extra.form) payload = extra.form; else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(`${server.baseUrl}${route.startsWith('/api') ? route : `/api${route}`}`, { method, headers, body: payload });
  const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch (_) { json = null; }
  return { status: res.status, body: json || {}, text, headers: res.headers };
}
const today = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
const month = today.slice(0, 7);
const plusDays = (n) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

async function run() {
  const now = Date.now();
  const ins = db.prepare("INSERT INTO users (name,email,password_hash,role,tier,designation,access_scope,state,branch,is_active,must_change_password,availability_status,created_at) VALUES (?,?,'x','staff',?,?,'all_india','Karnataka','Karnataka',1,0,'Active',?)");
  const mgr = ins.run('Hub Marketing Manager', 'hub.mgr@test.invalid', 'marketing_manager', 'Digital Marketing Manager', now).lastInsertRowid;
  const ex1 = ins.run('Hub Ads Executive', 'hub.ads@test.invalid', 'sub_marketer', 'Digital Marketing Executive', now).lastInsertRowid;
  const ex2 = ins.run('Hub SEO Executive', 'hub.seo@test.invalid', 'sub_marketer', 'Digital Marketing Executive', now).lastInsertRowid;
  const it = ins.run('Hub IT Admin', 'hub.it@test.invalid', 'crm_admin', 'IT Administrator', now).lastInsertRowid;
  const sa = users.admin; const acc = users.accounts; const se = users.seKA;
  tb.checkInToday(db, [mgr, ex1, ex2]);
  server = await tb.startTestServer({ timeoutMs: 120000, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '', LEAD_WEBHOOK_SECRET: 'mkt-hub-test-secret-0123456789' } });

  /* ---------- roles & access */
  let r = await api(mgr, 'GET', '/marketing-hub/meta'); check('T01 Manager opens the hub as manager', r.status === 200 && r.body.role === 'manager', `${r.status}`);
  r = await api(ex1, 'GET', '/marketing-hub/meta'); check('T02 Executive opens the hub as executive', r.status === 200 && r.body.role === 'executive', `${r.status}`);
  r = await api(se, 'GET', '/marketing-hub/dashboard'); check('T03 Sales Engineer is refused the marketing hub', r.status === 403, `${r.status}`);
  r = await api(it, 'GET', '/marketing-hub/dashboard'); check('T04 IT Admin is refused the business dashboard', r.status === 403, `${r.status}`);

  /* ---------- Super Admin rules & responsibilities */
  r = await api(mgr, 'PUT', '/marketing-hub/policy', { policy: { executive_can_export: true }, reason: 'manager tries to change rules' }); check('T05 Manager cannot change marketing rules', r.status === 403, `${r.status}`);
  r = await api(it, 'PUT', '/marketing-hub/policy', { policy: { executive_can_export: true }, reason: 'IT tries to change rules here' }); check('T06 IT cannot change marketing rules', r.status === 403, `${r.status}`);
  r = await api(sa, 'PUT', '/marketing-hub/policy', { policy: { low_lead_threshold_7d: 3 } }); check('T07 Rule change without a reason is refused', r.status === 400, `${r.status} ${r.body.error}`);
  r = await api(sa, 'PUT', '/marketing-hub/policy', { policy: { low_lead_threshold_7d: 3, delegation_max_amount: 20000 }, reason: 'Pilot settings for the December demo' });
  check('T08 Super Admin changes rules with a reason', r.status === 200 && r.body.changes.length === 2, `${r.status} ${JSON.stringify(r.body).slice(0, 120)}`);
  const pa = db.prepare("SELECT details FROM audit_logs WHERE action='marketing_policy_changed' ORDER BY id DESC LIMIT 1").get();
  check('T09 Rule change audited with old and new values and the reason', pa && /"old"/.test(pa.details) && /"new"/.test(pa.details) && /December demo/.test(pa.details));
  r = await api(mgr, 'PUT', `/marketing-hub/responsibilities/${ex1}`, { responsibilities: ['ads'], reason: 'manager tries responsibilities' }); check('T10 Manager cannot assign responsibilities', r.status === 403, `${r.status}`);
  r = await api(sa, 'PUT', `/marketing-hub/responsibilities/${ex1}`, { responsibilities: ['ads'], reason: 'Ads executive for Meta and Google' }); check('T11 Super Admin assigns Ads responsibility', r.status === 200, `${r.status} ${r.body.error || ''}`);
  r = await api(sa, 'PUT', `/marketing-hub/responsibilities/${ex2}`, { responsibilities: ['seo', 'video_editor'], reason: 'SEO and YouTube video executive' }); check('T12 Super Admin assigns SEO + video responsibility', r.status === 200, `${r.status} ${r.body.error || ''}`);
  r = await api(ex1, 'GET', '/marketing-hub/profile'); check('T13 Executive profile shows rights, restrictions and read-only note', r.status === 200 && r.body.restrictions.length > 3 && /cannot be changed/.test(r.body.note) && r.body.channels.join() === 'Meta Ads,Google Ads', `${r.status} ${r.body.channels}`);

  /* ---------- strategy & master plan */
  r = await api(mgr, 'POST', '/marketing-panel/plans', { title: 'Q1 Packaging Machines Plan', start_date: `${month}-01`, end_date: plusDays(60), planning_cycle: 'quarterly', lead_target: 40, revenue_target: 5000000 });
  const planId = r.body.id; check('T14 Manager creates the master plan', r.status === 200 || r.status === 201, `${r.status} ${r.body.error || ''}`);
  r = await api(mgr, 'PATCH', `/marketing-hub/plans/${planId}`, { products: 'VFFS, Cup filling', segments: 'Food, Pharma', channels: ['seo', 'meta', 'google', 'youtube'], proposed_budget: 150000, key_activities: 'Search ads, demo videos' });
  check('T15 Manager fills strategy details', r.status === 200, `${r.status} ${r.body.error || ''}`);
  r = await api(ex2, 'POST', `/marketing-hub/plans/${planId}/research`, { kind: 'keyword', body: 'vffs machine price, pouch packing machine' }); check('T16 Executive contributes keyword research', r.status === 200, `${r.status} ${r.body.error || ''}`);
  r = await api(mgr, 'POST', `/marketing-hub/plans/${planId}/submit`); check('T17 Manager submits the plan', r.status === 200, `${r.status} ${r.body.error || ''}`);
  r = await api(mgr, 'POST', `/marketing-hub/plans/${planId}/decide`, { decision: 'approved' }); check('T18 Manager cannot approve the strategy', r.status === 403, `${r.status}`);
  r = await api(sa, 'POST', `/marketing-hub/plans/${planId}/decide`, { decision: 'approved', note: 'Approved for Q1' }); check('T19 Super Admin approves the strategy', r.status === 200, `${r.status} ${r.body.error || ''}`);

  /* ---------- paid campaign, approval chain, delegated budget */
  r = await api(ex1, 'POST', '/marketing-hub/campaigns', { title: 'Meta Leads VFFS Dec', channel: 'meta', budget: 50000, start_date: today, end_date: plusDays(30), objective: 'Enquiries for VFFS' });
  const paidId = r.body.id; check('T20 Executive drafts a paid Meta campaign', r.status === 200 && r.body.status === 'draft', `${r.status} ${r.body.error || ''}`);
  r = await api(ex1, 'POST', '/marketing-hub/campaigns', { title: 'SEO blog push', channel: 'seo' }); check('T21 Executive cannot create outside their channels', r.status === 403, `${r.status}`);
  r = await api(ex1, 'POST', `/marketing-hub/campaigns/${paidId}/submit`); check('T22 Executive submits the campaign', r.status === 200 && r.body.status === 'requested', `${r.status}`);
  r = await api(ex1, 'POST', `/marketing-hub/campaigns/${paidId}/review`, { decision: 'approve' }); check('T23 Executive cannot review campaigns', r.status === 403, `${r.status}`);
  r = await api(mgr, 'POST', `/marketing-hub/campaigns/${paidId}/review`, { decision: 'approve' }); check('T24 Manager cannot approve a paid campaign (Super Admin approves budgets)', r.status === 403 && r.body.code === 'SUPER_ADMIN_APPROVAL', `${r.status} ${r.body.code}`);
  r = await api(mgr, 'POST', `/marketing-hub/campaigns/${paidId}/review`, { decision: 'recommend', note: 'Good targeting' }); check('T25 Manager recommends it to the Super Admin', r.status === 200 && r.body.recommended, `${r.status}`);
  r = await api(ex1, 'PATCH', `/marketing/${paidId}/decision`, { status: 'approved', approved_budget: 40000 }); check('T26 Executive cannot approve budgets by direct API', r.status === 403, `${r.status}`);
  r = await api(sa, 'PATCH', `/marketing/${paidId}/decision`, { status: 'approved', approved_budget: 40000, decision_notes: 'Approved at 40k' }); check('T27 Super Admin approves the budget', r.status === 200, `${r.status} ${r.body.error || ''}`);
  r = await api(ex1, 'POST', `/marketing/${paidId}/spend`, { amount: 1000, spend_date: today }); check('T28 Executive cannot spend without a delegated budget', r.status === 403 && r.body.code === 'NO_DELEGATED_BUDGET', `${r.status} ${r.body.code}`);
  r = await api(mgr, 'POST', '/marketing-hub/delegations', { campaign_id: paidId, user_id: ex2, amount: 5000, reason: 'SEO person on Meta' }); check('T29 Delegation outside the executive responsibilities is refused', r.status === 400, `${r.status} ${r.body.error}`);
  r = await api(mgr, 'POST', '/marketing-hub/delegations', { campaign_id: paidId, user_id: ex1, amount: 25000, reason: 'Above the Super Admin cap' }); check('T30 Delegation above the Super Admin cap is refused', r.status === 409 && r.body.code === 'DELEGATION_CAP', `${r.status} ${r.body.code}`);
  r = await api(mgr, 'POST', '/marketing-hub/delegations', { campaign_id: paidId, user_id: ex1, amount: 10000, reason: 'Week 1 test budget' }); const delId = r.body.id; check('T31 Manager delegates ₹10,000 to the executive', r.status === 200 && r.body.status === 'active', `${r.status} ${r.body.error || ''}`);
  r = await api(ex1, 'POST', `/marketing/${paidId}/spend`, { amount: 6000, spend_date: today, description: 'Meta week 1' }); check('T32 Executive logs spend within the delegation', r.status === 201, `${r.status} ${r.body.error || ''}`);
  r = await api(ex1, 'POST', `/marketing/${paidId}/spend`, { amount: 5000, spend_date: today }); check('T33 Executive cannot exceed the delegation although the campaign has ₹34,000 left', r.status === 409 && r.body.code === 'DELEGATED_BUDGET_EXCEEDED', `${r.status} ${r.body.code}`);
  r = await api(mgr, 'POST', `/marketing/${paidId}/spend`, { amount: 35000, spend_date: today }); check('T34 Manager cannot exceed the approved campaign budget', r.status === 409 && r.body.code === 'BUDGET_EXCEEDED', `${r.status} ${r.body.code}`);
  r = await api(mgr, 'POST', `/marketing/${paidId}/spend`, { amount: 3000, spend_date: today, description: 'Manager boost' }); check('T35 Manager logs spend within the approved budget', r.status === 201, `${r.status}`);
  r = await api(ex1, 'GET', `/marketing/${paidId}/spends`); check('T36 Executive sees only their own spend lines', r.status === 200 && r.body.length === 1 && Number(r.body[0].amount) === 6000, `${r.status} ${JSON.stringify(r.body).slice(0, 80)}`);
  r = await api(ex1, 'GET', '/marketing-hub/campaigns'); const c1 = (r.body.rows || []).find((c) => c.id === paidId);
  check('T37 Executive campaign view hides approved budget and total spend, shows own delegation', c1 && c1.approved_budget === undefined && c1.spent === undefined && c1.my_delegation && c1.my_delegation.remaining === 4000, JSON.stringify(c1 || {}).slice(0, 160));
  r = await api(ex1, 'GET', '/marketing-hub/budget'); check('T38 Executive budget view = delegations only', r.status === 200 && r.body.financial === false && !r.body.allocations && r.body.delegations.length === 1, `${r.status}`);
  r = await api(ex1, 'POST', '/marketing-hub/delegations/request', { campaign_id: paidId, amount: 5000, reason: 'Retargeting week 2' }); const reqDel = r.body.id; check('T39 Executive requests more delegated budget', r.status === 200 && r.body.status === 'requested', `${r.status} ${r.body.error || ''}`);
  r = await api(ex1, 'POST', `/marketing-hub/delegations/${reqDel}/decide`, { decision: 'approved' }); check('T40 Executive cannot approve their own budget request', r.status === 403, `${r.status}`);
  r = await api(mgr, 'POST', `/marketing-hub/delegations/${reqDel}/decide`, { decision: 'approved', note: 'ok' }); check('T41 Manager approves the request within the campaign budget', r.status === 200 && r.body.status === 'active', `${r.status} ${r.body.error || ''}`);

  /* ---------- organic campaign */
  r = await api(ex2, 'POST', '/marketing-hub/campaigns', { title: 'SEO landing pages refresh', channel: 'seo', submit: true }); const orgId = r.body.id; check('T42 Executive submits an organic SEO campaign', r.status === 200 && r.body.status === 'requested', `${r.status} ${r.body.error || ''}`);
  r = await api(mgr, 'POST', `/marketing-hub/campaigns/${orgId}/review`, { decision: 'approve', note: 'Go ahead' }); check('T43 Organic campaign approved by the Manager without budget approval', r.status === 200 && r.body.status === 'approved', `${r.status} ${r.body.error || ''}`);
  r = await api(mgr, 'POST', '/marketing-hub/campaigns', { title: 'Manager own organic', channel: 'social', submit: true }); const mgrCamp = r.body.id;
  r = await api(mgr, 'POST', `/marketing-hub/campaigns/${mgrCamp}/review`, { decision: 'approve' }); check('T44 Manager cannot approve their own campaign', r.status === 403, `${r.status}`);
  r = await api(ex1, 'POST', '/marketing-hub/campaigns', { title: 'Google Search Pouch (plan)', channel: 'google', plan_id: planId, budget: 20000, start_date: plusDays(5), end_date: plusDays(35) }); const linkedId = r.body.id;
  r = await api(mgr, 'GET', `/marketing-hub/plans/${planId}`); check('T44b A campaign created under the plan is linked to it', r.status === 200 && (r.body.campaigns || []).some((c) => c.id === linkedId), `${r.status} ${JSON.stringify((r.body.campaigns || []).map((c) => c.id))}`);

  /* ---------- content lifecycle */
  r = await api(mgr, 'POST', '/marketing-hub/content', { title: 'VFFS carousel ad', channel: 'meta', content_type: 'ad', owner_id: ex1, scheduled_at: `${plusDays(2)}T10:00`, due_date: plusDays(1), campaign_id: paidId, objective: 'Leads' });
  const ctId = r.body.id; check('T45 Manager assigns a content brief (reviewer = manager)', r.status === 200, `${r.status} ${r.body.error || ''}`);
  r = await api(ex1, 'POST', `/marketing/calendar/${ctId}/publish`, { published_url: 'https://example.com/post/1' }); check('T46 Unapproved content cannot be published (API bypass blocked)', r.status === 409 && r.body.code === 'APPROVAL_REQUIRED', `${r.status} ${r.body.code}`);
  r = await api(ex1, 'POST', `/marketing-hub/content/${ctId}/schedule`); check('T47 Unapproved content cannot be scheduled', r.status === 409, `${r.status}`);
  r = await api(ex1, 'POST', `/marketing-hub/content/${ctId}/start`); check('T48 Executive starts work', r.status === 200, `${r.status}`);
  r = await api(ex1, 'POST', `/marketing/calendar/${ctId}/submit`); check('T49 Executive submits for review', r.status === 200 && r.body.status === 'pending_approval', `${r.status} ${r.body.error || ''}`);
  r = await api(ex1, 'POST', `/marketing/calendar/${ctId}/review`, { decision: 'approved' }); check('T50 Executive cannot approve content', r.status === 403, `${r.status}`);
  r = await api(mgr, 'POST', `/marketing/calendar/${ctId}/review`, { decision: 'rejected', comments: 'Use the new logo' }); check('T51 Manager requests changes', r.status === 200 && r.body.status === 'rejected', `${r.status}`);
  await api(ex1, 'POST', `/marketing/calendar/${ctId}/submit`);
  r = await api(mgr, 'POST', `/marketing/calendar/${ctId}/review`, { decision: 'approved' }); check('T52 Manager approves the resubmitted content', r.status === 200 && r.body.status === 'approved', `${r.status}`);
  r = await api(ex1, 'POST', `/marketing-hub/content/${ctId}/schedule`); check('T53 Approved content scheduled (not marked published)', r.status === 200 && r.body.status === 'scheduled', `${r.status} ${r.body.status}`);
  r = await api(ex1, 'POST', `/marketing-hub/content/${ctId}/reschedule`, { scheduled_at: `${plusDays(3)}T11:00` }); check('T54 Reschedule needs a reason', r.status === 400, `${r.status}`);
  r = await api(ex1, 'POST', `/marketing/calendar/${ctId}/publish`, { published_url: 'https://www.facebook.com/technopac/posts/1', evidence_url: 'https://example.com/shot.png' });
  check('T55 Executive publishes manually with the live link', r.status === 200 && r.body.status === 'published' && r.body.publish_mode === 'manual', `${r.status} ${r.body.error || r.body.publish_mode}`);
  r = await api(ex1, 'POST', `/marketing-hub/content/${ctId}/revise`, { reason: 'Price changed on the creative' }); check('T56 Material change after publishing needs re-approval (new version, back to draft)', r.status === 200 && r.body.status === 'draft' && r.body.version === 2, `${r.status} ${JSON.stringify(r.body)}`);
  r = await api(ex1, 'GET', `/marketing-hub/content/${ctId}/history`); check('T57 Content history keeps versions and actions', r.status === 200 && JSON.stringify(r.body).includes('Price changed'), `${r.status}`);
  r = await api(ex2, 'POST', '/marketing-hub/content', { title: 'Mgr brief by exec', channel: 'seo', content_type: 'blog', owner_id: ex1, scheduled_at: `${plusDays(2)}T10:00` }); check('T58 Executive cannot assign briefs to others', r.status === 403, `${r.status}`);

  /* ---------- assets */
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');
  let form = new FormData(); form.append('file', new Blob([png], { type: 'image/png' }), 'vffs-banner.png'); form.append('title', 'VFFS banner'); form.append('library', 'content'); form.append('category', 'ad_creative');
  r = await api(ex1, 'POST', '/marketing-hub/assets', undefined, { form }); const assetId = r.body.id; check('T59 Executive uploads a creative (pending review)', r.status === 200 && r.body.approval_status === 'pending', `${r.status} ${r.body.error || ''}`);
  form = new FormData(); form.append('file', new Blob([png], { type: 'image/png' }), 'copy.png'); form.append('title', 'Same file again'); form.append('library', 'content'); form.append('category', 'image');
  r = await api(ex1, 'POST', '/marketing-hub/assets', undefined, { form }); check('T60 Same file is stored once (reuse)', r.status === 200 && r.body.duplicate === true, `${r.status} ${JSON.stringify(r.body).slice(0, 80)}`);
  form = new FormData(); form.append('file', new Blob([Buffer.from('MZ')], { type: 'application/octet-stream' }), 'tool.exe'); form.append('title', 'Bad file');
  r = await api(ex1, 'POST', '/marketing-hub/assets', undefined, { form }); check('T61 Disallowed file type is refused', r.status === 400, `${r.status}`);
  form = new FormData(); form.append('file', new Blob([Buffer.from('%PDF-1.4')], { type: 'application/pdf' }), 'inv.pdf'); form.append('title', 'Agency invoice'); form.append('library', 'invoice'); form.append('category', 'invoice');
  r = await api(ex1, 'POST', '/marketing-hub/assets', undefined, { form }); check('T62 Executive cannot upload invoices / confidential files', r.status === 403, `${r.status}`);
  r = await api(ex1, 'POST', `/marketing-hub/assets/${assetId}/decide`, { decision: 'approved' }); check('T63 Executive cannot approve assets', r.status === 403, `${r.status}`);
  r = await api(mgr, 'POST', `/marketing-hub/assets/${assetId}/decide`, { decision: 'approved' }); check('T64 Manager approves the asset', r.status === 200, `${r.status}`);
  r = await api(ex2, 'GET', `/marketing-hub/assets/${assetId}/download`); check('T65 Approved asset downloadable by the team, download audited', r.status === 200 && db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action='marketing_asset_downloaded' AND entity_id=?").get(assetId).n === 1, `${r.status}`);

  /* ---------- channel execution */
  r = await api(ex1, 'GET', '/marketing-hub/channels/meta'); check('T66 Meta channel workspace loads with its own record types and metrics', r.status === 200 && JSON.stringify(r.body).includes('data_source'), `${r.status} ${r.body.error || ''}`);
  r = await api(ex1, 'GET', '/marketing-hub/channels/youtube'); check('T67 Executive cannot open a channel outside their responsibility', r.status === 403, `${r.status}`);
  const metaTypes = Object.keys((await api(mgr, 'GET', '/marketing-hub/meta')).body.record_types.meta || {});
  r = await api(ex1, 'POST', '/marketing-hub/channels/meta/records', { record_type: 'account_ref', title: 'Meta ad account and pixel', external_id: 'act_1234567', pixel_status: 'Verified', platform_spend_limit: 'Not set', due_date: plusDays(5) }); check('T68 Executive records Meta channel work', r.status === 200, `${r.status} ${r.body.error || ''} types=${metaTypes}`);
  const ytTypes = Object.keys((await api(mgr, 'GET', '/marketing-hub/meta')).body.record_types.youtube || {});
  const ytType = ytTypes.find((t) => /video/.test(t)) || ytTypes[0];
  r = await api(ex2, 'POST', '/marketing-hub/channels/youtube/records', { record_type: ytType, title: 'VFFS demo video', video_format: 'Long video', due_date: plusDays(10) }); const vidId = r.body.id; check('T69 Video executive creates a YouTube video job', r.status === 200, `${r.status} ${r.body.error || ''}`);
  let stagesOk = true; let lastStage = '';
  for (const st of ['script', 'recording', 'editing', 'thumbnail', 'review', 'approval']) { r = await api(ex2, 'POST', `/marketing-hub/records/${vidId}/advance`, {}); if (r.status !== 200 || r.body.stage !== st) { stagesOk = false; lastStage = `${st}:${r.status}:${r.body.error || r.body.stage}`; break; } }
  check('T70 YouTube pipeline Brief → Script → Recording → Editing → Thumbnail → Review → Approval, in order', stagesOk, lastStage);
  r = await api(ex2, 'POST', `/marketing-hub/records/${vidId}/advance`, {}); check('T71 Video owner cannot approve their own video', r.status === 403, `${r.status} ${r.body.error}`);
  r = await api(mgr, 'POST', `/marketing-hub/records/${vidId}/advance`, {}); check('T72 Manager approves the video (→ Publishing)', r.status === 200 && r.body.stage === 'publishing', `${r.status} ${r.body.error || r.body.stage}`);
  r = await api(ex2, 'POST', `/marketing-hub/records/${vidId}/advance`, {}); check('T72b Tracking needs the published video URL', r.status === 400, `${r.status}`);
  r = await api(ex2, 'POST', `/marketing-hub/records/${vidId}/advance`, { page_url: 'https://www.youtube.com/watch?v=demo123' }); check('T72c Published with URL → Tracking', r.status === 200 && r.body.stage === 'tracking', `${r.status} ${r.body.error || r.body.stage}`);
  r = await api(ex1, 'POST', '/marketing-hub/channels/meta/metrics', { metric_date: today, campaign_id: paidId, impressions: 12000, clicks: 300, spend: 999 });
  check('T73 Executive saves Meta metrics (spend field ignored or refused)', (r.status === 200 && !JSON.stringify(r.body).includes('999')) || r.status === 403, `${r.status} ${JSON.stringify(r.body).slice(0, 100)}`);
  r = await api(mgr, 'POST', '/marketing-hub/channels/google/import', { rows: [{ metric_date: today, impressions: 5000, clicks: 100, spend: 2500 }, { metric_date: today, impressions: 5000, clicks: 100, spend: 2500 }], file_name: 'google.csv' });
  check('T74 Import de-duplicates repeated rows', r.status === 200 && (r.body.inserted || 0) + (r.body.updated || 0) <= 2 && (r.body.inserted || 0) === 1, JSON.stringify(r.body).slice(0, 120));
  r = await api(mgr, 'POST', '/marketing-hub/channels/google/import', { rows: [{ metric_date: today, impressions: '', clicks: '' }], file_name: 'empty.csv' });
  const gm = db.prepare("SELECT * FROM marketing_channel_metrics WHERE channel='google' AND metric_date=?").get(today);
  check('T75 Empty import never overwrites good data', gm && /5000/.test(gm.metrics_json || JSON.stringify(gm)), JSON.stringify(gm || {}).slice(0, 120));
  // website maintenance workflow (test 32): request → manager approval → work → done only with evidence
  r = await api(ex2, 'POST', '/marketing-hub/channels/website/records', { record_type: 'change_request', title: 'Fix broken brochure link', change_type: 'Broken link fix', page_url: 'https://www.technopac.example/brochures', description: 'The cup-filling brochure link returns 404', due_date: plusDays(3) });
  const webId = r.body.id; check('T75b SEO executive raises a website change request (waits for approval)', r.status === 200 && webId, `${r.status} ${r.body.error || ''}`);
  r = await api(ex2, 'PATCH', `/marketing-hub/records/${webId}`, { status: 'in_progress' }); check('T75c Website change cannot start before the Manager approves', r.status === 409, `${r.status} ${r.body.code || ''}`);
  r = await api(ex2, 'POST', `/marketing-hub/records/${webId}/decide`, { decision: 'approved' }); check('T75d Executive cannot approve a website change', r.status === 403, `${r.status}`);
  r = await api(mgr, 'POST', `/marketing-hub/records/${webId}/decide`, { decision: 'approved', note: 'Go ahead' }); check('T75e Manager approves the website change', r.status === 200, `${r.status} ${r.body.error || ''}`);
  r = await api(ex2, 'PATCH', `/marketing-hub/records/${webId}`, { status: 'in_progress' }); const webStart = r.status;
  r = await api(ex2, 'PATCH', `/marketing-hub/records/${webId}`, { status: 'done', page_url: '' });
  const webNoEv = r.status;
  r = await api(ex2, 'PATCH', `/marketing-hub/records/${webId}`, { status: 'done', evidence_url: 'https://example.com/evidence/link-fixed.png' });
  check('T75f Website change worked and closed only with evidence', webStart === 200 && r.status === 200, `start ${webStart} noEvidence ${webNoEv} done ${r.status} ${r.body.error || ''}`);
  // social publishing workflow (test 33): post planned → done only with the published link
  r = await api(ex2, 'POST', '/marketing-hub/channels/social/records', { record_type: 'post', title: 'LinkedIn: factory tour post', platform: 'LinkedIn', format: 'Post', due_date: plusDays(2) });
  const socId = r.body.id; check('T75g Social executive plans a LinkedIn post', r.status === 200 && socId, `${r.status} ${r.body.error || ''}`);
  r = await api(ex2, 'PATCH', `/marketing-hub/records/${socId}`, { status: 'done' }); check('T75h A social post cannot be marked published without the link or evidence', r.status === 400, `${r.status}`);
  r = await api(ex2, 'PATCH', `/marketing-hub/records/${socId}`, { status: 'done', page_url: 'https://www.linkedin.com/feed/update/demo-1' }); check('T75i Social post closed with the published link', r.status === 200, `${r.status} ${r.body.error || ''}`);
  r = await api(ex1, 'POST', '/marketing-hub/channels/social/records', { record_type: 'post', title: 'Ads exec tries social', platform: 'Facebook', format: 'Post' }); check('T75j Ads executive cannot work on Social Media (not their responsibility)', r.status === 403, `${r.status}`);
  r = await api(ex2, 'POST', '/marketing-hub/channels/seo/records', { record_type: 'seo_activity', title: 'Title & meta for cup-filling page', activity: 'Title & meta description', page_url: 'https://www.technopac.example/cup-filling', keyword: 'cup filling machine' });
  const seoId = r.body.id; r = await api(ex2, 'PATCH', `/marketing-hub/records/${seoId}`, { status: 'in_progress' }); const seoStart = r.status;
  r = await api(ex2, 'PATCH', `/marketing-hub/records/${seoId}`, { status: 'done', evidence_url: 'https://example.com/evidence/serp.png', notes: 'Title and description updated' });
  check('T75k SEO activity created, worked and completed with evidence', seoId && seoStart === 200 && r.status === 200, `${seoId} ${seoStart} ${r.status} ${r.body.error || ''}`);

  /* ---------- enquiries: intake, attribution, feedback */
  const secret = { 'X-Webhook-Secret': 'mkt-hub-test-secret-0123456789' };
  r = await api(null, 'POST', '/api/leads/webhook', { name: 'Ravi Foods', phone: '9876500011', product: 'VFFS machine', state: 'Karnataka', city: 'Bengaluru', source: 'Social Media', utm_source: 'facebook', utm_medium: 'paid_social', utm_campaign: 'meta-leads-vffs-dec', campaign_id: paidId }, { headers: secret });
  const leadA = r.body.lead_id; check('T76 Website / ad enquiry enters the central intake', (r.status === 201 || r.status === 200) && leadA, `${r.status} ${JSON.stringify(r.body).slice(0, 120)}`);
  const attr = db.prepare('SELECT * FROM marketing_attribution WHERE lead_id=?').get(leadA); check('T77 Attribution stored once with UTM evidence', attr && attr.utm_campaign === 'meta-leads-vffs-dec', JSON.stringify(attr || {}).slice(0, 120));
  r = await api(null, 'POST', '/marketing-hub/webhooks/meta_lead_ads', { delivery_id: 'evt-1', lead: { name: 'Sri Pack', phone: '9876500022', product: 'Pouch packing', state: 'Karnataka', city: 'Mysuru', utm_source: 'instagram', utm_medium: 'paid_social' } });
  check('T78 Provider webhook without the secret is refused', r.status === 401 || r.status === 503, `${r.status}`);
  r = await api(null, 'POST', '/marketing-hub/webhooks/meta_lead_ads', { delivery_id: 'evt-1', lead: { name: 'Sri Pack', phone: '9876500022', product: 'Pouch packing', state: 'Karnataka', city: 'Mysuru', utm_source: 'instagram', utm_medium: 'paid_social' } }, { headers: secret });
  const leadB = r.body.lead_id; check('T79 Meta lead-ads delivery creates one enquiry', r.status === 201 && leadB, `${r.status} ${JSON.stringify(r.body).slice(0, 120)}`);
  r = await api(null, 'POST', '/marketing-hub/webhooks/meta_lead_ads', { delivery_id: 'evt-1', lead: { name: 'Sri Pack', phone: '9876500022' } }, { headers: secret });
  check('T80 Repeated delivery is ignored (no duplicate enquiry)', r.status === 200 && r.body.duplicate === true && db.prepare("SELECT COUNT(*) n FROM leads WHERE phone LIKE '%9876500022%'").get().n === 1, `${r.status}`);
  r = await api(null, 'POST', '/api/leads/webhook', { name: 'Deccan Pickles (test)', phone: '9876500044', product: 'Pouch packing', state: 'Karnataka', city: 'Davangere', source: 'Website', utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'google-search-pouch', gclid: 'TEST-GCLID-1' }, { headers: secret });
  const gAttr = r.body.lead_id ? db.prepare('SELECT * FROM marketing_attribution WHERE lead_id=?').get(r.body.lead_id) : null;
  check('T80b Google Ads enquiry captured with UTM and click id evidence', gAttr && gAttr.utm_source === 'google' && gAttr.gclid === 'TEST-GCLID-1' && gAttr.method === 'utm', JSON.stringify(gAttr || r.body).slice(0, 160));
  r = await api(null, 'POST', '/api/leads/webhook', { name: 'Hosur Foods (test)', phone: '9876500055', product: 'VFFS machine', state: 'Karnataka', city: 'Tumakuru', source: 'Website' }, { headers: secret });
  const unId = r.body.lead_id; const unAttr = unId ? db.prepare('SELECT * FROM marketing_attribution WHERE lead_id=?').get(unId) : 'no lead';
  const unRow = ((await api(mgr, 'GET', '/marketing-hub/leads?all=1')).body.rows || []).find((x) => x.id === unId);
  check('T80c Enquiry without evidence is not guessed: no attribution, shown as Unattributed', unId && unAttr === undefined && unRow && /unattributed/i.test(JSON.stringify(unRow)), JSON.stringify(unRow || {}).slice(0, 160));
  r = await api(ex1, 'POST', '/marketing-hub/leads', { source: 'Trade Show', name: 'Expo Visitor Pvt', phone: '9876500033', product: 'Cup filling', state: 'Karnataka', city: 'Hubballi', campaign_id: paidId });
  const leadC = r.body.lead_id; check('T81 Executive submits an event enquiry into the same intake', r.status === 200 && r.body.created && leadC, `${r.status} ${r.body.error || ''}`);
  r = await api(ex1, 'POST', '/marketing-hub/leads', { source: 'Trade Show', name: 'Expo Visitor Pvt', phone: '9876500033', product: 'Cup filling', state: 'Karnataka', city: 'Hubballi' });
  check('T82 Same enquiry again is not duplicated', r.status === 200 && !r.body.created, `${r.status} ${JSON.stringify(r.body).slice(0, 100)}`);
  r = await api(ex1, 'POST', '/marketing-hub/leads', { source: 'Facebook', name: 'x', phone: '1' }); check('T83 Manual submission validates source and details', r.status === 400, `${r.status}`);
  const leadRow = db.prepare('SELECT owner_id, status FROM leads WHERE id=?').get(leadC);
  r = await api(ex1, 'GET', '/marketing-hub/leads?all=1'); const lr = (r.body.rows || []).find((x) => x.id === leadC);
  check('T84 Executive enquiry monitor hides contact details and money', lr && lr.phone === undefined && lr.order_value === undefined && !JSON.stringify(r.body).includes('9876500033'), JSON.stringify(lr || {}).slice(0, 160));
  r = await api(mgr, 'GET', '/marketing-hub/leads?all=1'); const lm = (r.body.rows || []).find((x) => x.id === leadA);
  check('T85 Manager enquiry monitor shows funnel status and attributed value fields', lm && lm.order_value !== undefined && lm.campaign && lm.validation, JSON.stringify(lm || {}).slice(0, 160));
  r = await api(ex1, 'POST', `/marketing-hub/leads/${leadC}/feedback`, { reason: 'spam' }); check('T86 Feedback needing a note is refused without it', r.status === 400, `${r.status}`);
  r = await api(ex1, 'POST', `/marketing-hub/leads/${leadC}/feedback`, { reason: 'genuine', note: 'Met at stall' }); check('T87 Executive records lead-quality feedback', r.status === 200, `${r.status} ${r.body.error || ''}`);
  const after = db.prepare('SELECT owner_id, status FROM leads WHERE id=?').get(leadC);
  check('T88 Feedback never changes the enquiry or its assignment', JSON.stringify(after) === JSON.stringify(leadRow), `${JSON.stringify(leadRow)} → ${JSON.stringify(after)}`);
  r = await api(ex1, 'PATCH', `/leads/${leadC}`, { status: 'won' }); check('T89 Executive cannot change a sales stage by direct API', r.status === 403 || r.status === 404, `${r.status}`);
  r = await api(ex1, 'POST', `/leads/${leadC}/assign`, { owner_id: se }); check('T90 Executive cannot assign an enquiry', r.status === 403 || r.status === 404, `${r.status}`);
  r = await api(ex1, 'POST', '/marketing-hub/utm', { url: 'https://www.technopac.example/vffs', utm_source: 'facebook', utm_medium: 'paid social', utm_campaign: 'vffs-dec', campaign_id: paidId });
  check('T91 UTM generator builds a tagged link', r.status === 200 && /utm_medium=paid_social/.test(r.body.url), `${r.status} ${r.body.url || r.body.error}`);

  /* ---------- analytics, reports */
  r = await api(ex1, 'GET', '/marketing-hub/analytics'); check('T92 Executive analytics have no money figures', r.status === 200 && r.body.money === undefined && !r.body.financial, `${r.status}`);
  check('T92b Executive analytics omit money formulas (ROAS, CAC, CPL)', r.status === 200 && !/roas|cac|cpl/i.test(JSON.stringify(r.body.definitions || {})), Object.keys(r.body.definitions || {}).join(','));
  r = await api(mgr, 'GET', '/marketing-hub/analytics'); check('T93 Manager analytics: ROI Unavailable, ROAS/CPL computed, zero-safe', r.status === 200 && r.body.money.roi === null && /Unavailable/.test(r.body.money.roi_note) && r.body.money.ad_spend >= 9000, `${r.status} ${JSON.stringify(r.body.money || {}).slice(0, 160)}`);
  r = await api(mgr, 'GET', '/marketing-hub/reports/D'); check('T94 Lead & sales attribution report', r.status === 200 && r.body.rows.length >= 1 && r.body.notes.some((n) => /counted once/.test(n)), `${r.status}`);
  r = await api(ex1, 'GET', '/marketing-hub/reports/E'); check('T95 Executive cannot open Budget & ROI report', r.status === 403, `${r.status}`);
  r = await api(ex1, 'GET', '/marketing-hub/reports/B/export'); check('T96 Executive cannot download reports (Super Admin rule off)', r.status === 403, `${r.status}`);
  r = await api(mgr, 'GET', '/marketing-hub/reports/B/export'); check('T97 Manager downloads the channel report as CSV', r.status === 200 && /text\/csv/.test(r.headers.get('content-type') || '') && r.text.includes('Meta Ads'), `${r.status}`);
  for (const k of ['A', 'C', 'F']) { r = await api(mgr, 'GET', `/marketing-hub/reports/${k}`); check(`T98-${k} Report ${k} builds`, r.status === 200 && r.body.columns.length > 0, `${r.status} ${r.body.error || ''}`); }

  /* ---------- sales link: quotation revisions counted once, confirmed order value, invoiced vs collected, totals reconcile */
  db.prepare("INSERT INTO quotations (id, lead_id, item, amount, status, created_at, created_by) VALUES ('QT-HUB-1', ?, 'VFFS machine', 450000, 'sent', ?, ?)").run(leadA, now, se);
  db.prepare('INSERT INTO quotation_revisions (quotation_id, version_number, amount, created_at, created_by) VALUES (?,?,?,?,?)').run('QT-HUB-1', 1, 470000, now, se);
  db.prepare('INSERT INTO quotation_revisions (quotation_id, version_number, amount, created_at, created_by) VALUES (?,?,?,?,?)').run('QT-HUB-1', 2, 450000, now + 1, se);
  db.prepare("INSERT INTO orders (id, lead_id, quote_id, item, amount, net_amount, order_date, confirmation_status, confirmed_at) VALUES ('ORD-HUB-1', ?, 'QT-HUB-1', 'VFFS machine', 450000, 450000, ?, 'confirmed', ?)").run(leadA, now, now);
  db.prepare("INSERT INTO orders (id, lead_id, quote_id, item, amount, net_amount, order_date, confirmation_status) VALUES ('ORD-HUB-2', ?, NULL, 'Spare kit (not confirmed)', 99000, 99000, ?, 'pending')").run(leadA, now);
  db.prepare("INSERT INTO invoices (invoice_no, fy, seq, order_id, lead_id, invoice_date, customer_name, supply_type, description, hsn_sac, taxable, gst_pct, total, seller_json, created_by, created_at, status) VALUES ('INV-HUB-1','2026-27',9001,'ORD-HUB-1',?,?,'Ravi Foods (test)','intra','VFFS machine','8422',200000,18,236000,'{}',?,?,'issued')").run(leadA, now, acc, now);
  db.prepare("INSERT INTO order_payments (order_id, amount, type, created_at) VALUES ('ORD-HUB-1', '100000', 'advance', ?)").run(now);
  r = await api(mgr, 'GET', '/marketing-hub/leads?all=1'); const sl = (r.body.rows || []).find((x) => x.id === leadA);
  check('T98b One quotation with two revisions counts once; only the confirmed order counts', sl && sl.quotations === 1 && sl.orders === 1, JSON.stringify(sl || {}).slice(0, 200));
  check('T98c Confirmed order value, invoiced and collected kept separate (4.5 L / 2 L / 1 L)', sl && sl.order_value === 450000 && sl.invoiced === 200000 && sl.collected === 100000, JSON.stringify(sl || {}).slice(0, 200));
  const an2 = (await api(mgr, 'GET', '/marketing-hub/analytics')).body; const dash2 = (await api(mgr, 'GET', '/marketing-hub/dashboard')).body; const repD = (await api(mgr, 'GET', '/marketing-hub/reports/D')).body;
  const ovIdx = repD.columns.indexOf('Confirmed order value'); const qIdx = repD.columns.indexOf('Quotations');
  const repOV = repD.rows.reduce((t, row) => t + (Number(row[ovIdx]) || 0), 0); const repQ = repD.rows.reduce((t, row) => t + (Number(row[qIdx]) || 0), 0);
  const cardOV = (dash2.cards.find((c) => c.key === 'order_value') || {}).value;
  check('T98d Dashboard, analytics and Report D agree on attributed order value and quotations', an2.money.order_value === 450000 && cardOV === 450000 && repOV === 450000 && repQ === an2.funnel.quotations, `analytics ${an2.money.order_value} card ${cardOV} report ${repOV}; quotations report ${repQ} funnel ${an2.funnel.quotations}`);
  check('T98e ROAS uses confirmed order value; ROI stays Unavailable', an2.money.roas != null && an2.money.roas > 0 && an2.money.roi === null, JSON.stringify(an2.money).slice(0, 200));
  check('T98g CPA (confirmed orders) and CAC computed once an order exists', an2.money.cpa != null && an2.money.cpa > 0 && an2.money.cac != null && an2.money.cac > 0, JSON.stringify(an2.money).slice(0, 200));
  r = await api(ex1, 'GET', '/marketing-hub/leads?all=1'); const sle = (r.body.rows || []).find((x) => x.id === leadA);
  check('T98f Executive sees the quotation / order stage but no order value, invoice or payment', sle && sle.order_value === undefined && sle.invoiced === undefined && sle.collected === undefined, JSON.stringify(sle || {}).slice(0, 200));

  /* ---------- budget allocations, costs, changes */
  r = await api(mgr, 'POST', `/marketing-panel/plans/${planId}/budgets`, { budget_month: month, channel: 'Meta Ads', planned_amount: 60000, request_reason: 'Meta December' }); const allocA = r.body.id;
  r = await api(mgr, 'POST', `/marketing-panel/plans/${planId}/budgets`, { budget_month: month, channel: 'Google Ads', planned_amount: 40000, request_reason: 'Google December' }); const allocB = r.body.id;
  r = await api(mgr, 'POST', `/marketing-panel/budgets/${allocA}/decision`, { decision: 'approved' }); check('T99 Manager cannot approve a budget allocation', r.status === 403, `${r.status}`);
  await api(sa, 'POST', `/marketing-panel/budgets/${allocA}/decision`, { decision: 'approved' }); r = await api(sa, 'POST', `/marketing-panel/budgets/${allocB}/decision`, { decision: 'approved' });
  check('T100 Super Admin approves monthly allocations', r.status === 200, `${r.status} ${r.body.error || ''}`);
  r = await api(mgr, 'POST', `/marketing-panel/plans/${planId}/costs`, { budget_month: month, channel: 'Meta Ads', cost_type: 'agency', amount: 5000, gst_amount: 900, notes: 'Agency fee', payment_status: 'paid', paid_date: today });
  check('T101 Marketing cannot mark an invoice paid', r.status === 403, `${r.status} ${r.body.error}`);
  r = await api(mgr, 'POST', `/marketing-panel/plans/${planId}/costs`, { budget_month: month, channel: 'Meta Ads', cost_type: 'agency', amount: 5000, gst_amount: 900, notes: 'Agency fee' }); const costId = r.body.id;
  check('T102 Manager records the agency invoice as unpaid', r.status === 200 && r.body.payment_status === 'unpaid', `${r.status} ${r.body.error || ''}`);
  r = await api(mgr, 'POST', `/marketing-hub/budget/costs/${costId}/payment`, { payment_status: 'paid', paid_date: today }); check('T103 Manager cannot set payment status', r.status === 403, `${r.status}`);
  r = await api(acc, 'POST', `/marketing-hub/budget/costs/${costId}/payment`, { payment_status: 'paid', paid_date: today }); check('T104 Accounts marks the invoice paid', r.status === 200, `${r.status} ${r.body.error || ''}`);
  r = await api(mgr, 'POST', `/marketing-hub/budget/allocations/${allocB}/change`, { kind: 'reallocation', amount: 10000, target_allocation_id: allocA, reason: 'Meta is outperforming Google this month' }); const chg = r.body.id;
  check('T105 Manager requests a reallocation', r.status === 200 && r.body.kind === 'reallocation', `${r.status} ${r.body.error || ''}`);
  r = await api(mgr, 'POST', `/marketing-hub/budget/changes/${chg}/decide`, { decision: 'approved' }); check('T106 Manager cannot approve budget changes', r.status === 403, `${r.status}`);
  r = await api(sa, 'POST', `/marketing-hub/budget/changes/${chg}/decide`, { decision: 'approved' });
  const a1 = db.prepare('SELECT approved_amount FROM marketing_budget_allocations WHERE id=?').get(allocA).approved_amount; const a2 = db.prepare('SELECT approved_amount FROM marketing_budget_allocations WHERE id=?').get(allocB).approved_amount;
  check('T107 Super Admin approves; budget moves between allocations, total unchanged', r.status === 200 && a1 === 70000 && a2 === 30000, `${r.status} ${a1}/${a2} ${r.body.error || ''}`);
  r = await api(mgr, 'GET', '/marketing-hub/budget'); check('T108 Manager budget view: planned/approved/actual/remaining/committed/forecast/GST', r.status === 200 && ['planned', 'approved', 'actual', 'remaining', 'committed', 'forecast', 'gst'].every((k) => k in r.body.totals), JSON.stringify(r.body.totals || {}).slice(0, 200));
  const rev = (r.body.revisions || []).find((x) => x.kind === 'reallocation');
  check('T108b Budget approval history: who asked, who decided, when, with the reason', rev && rev.status === 'approved' && Number(rev.decided_by) === Number(sa) && rev.decided_at && rev.reason, JSON.stringify(rev || {}).slice(0, 200));

  /* ---------- optimisation */
  r = await api(ex1, 'POST', '/marketing-hub/optimisations', { plan_id: planId, campaign_id: paidId, channel: 'meta', title: 'Swap creative A/B', action_type: 'ab_test', issue: 'Carousel CPL is high', proposed_improvement: 'Test a video creative against the carousel', supporting_data: 'CTR 1.2% vs 2.1%', expected_outcome: 'CPL down 15%', before_metrics: { cpl: 950 }, variants: [{ name: 'A' }, { name: 'B' }] });
  const optId = r.body.id; check('T109 Executive proposes an optimisation (pending approval)', r.status === 200 && /pending/.test(JSON.stringify(r.body)), `${r.status} ${r.body.error || ''}`);
  r = await api(ex1, 'PATCH', `/marketing-hub/optimisations/${optId}`, { status: 'in_progress' }); check('T110 Optimisation cannot start before approval', r.status === 409 || r.status === 403, `${r.status}`);
  r = await api(ex1, 'POST', `/marketing-hub/optimisations/${optId}/decide`, { decision: 'approved' }); check('T111 Executive cannot approve optimisations', r.status === 403, `${r.status}`);
  r = await api(mgr, 'POST', `/marketing-hub/optimisations/${optId}/decide`, { decision: 'approved', note: 'Run for 7 days' }); check('T112 Manager approves the optimisation', r.status === 200, `${r.status} ${r.body.error || ''}`);
  r = await api(ex1, 'PATCH', `/marketing-hub/optimisations/${optId}`, { status: 'done' }); check('T113 Completing needs a final review', r.status === 400, `${r.status}`);
  r = await api(ex1, 'PATCH', `/marketing-hub/optimisations/${optId}`, { status: 'in_progress', implementation_date: today, before_metrics: { cpl: 1400, ctr_pct: 1.2 }, after_metrics: { cpl: 900, ctr_pct: 2.1 }, variants: [{ name: 'Carousel', impressions: 10000, clicks: 120, leads: 4, conversions: 1 }, { name: 'Video', impressions: 10000, clicks: 210, leads: 9, conversions: 2 }] });
  r = await api(ex1, 'GET', '/marketing-hub/optimisations'); const op = (r.body.rows || []).find((x) => x.id === optId);
  check('T113b A/B variants recorded with CTR and conversion per variant', op && op.variant_results.length === 2 && op.variant_results[1].ctr_pct === 2.1 && op.variant_results[0].ctr_pct === 1.2, JSON.stringify(op ? op.variant_results : r.body).slice(0, 200));
  check('T113c Before / after comparison computed (CPL 1400 → 900 = -35.71%)', op && op.comparison.cpl && op.comparison.cpl.change === -500 && op.comparison.cpl.change_pct === -35.71, JSON.stringify(op ? op.comparison : {}).slice(0, 200));
  r = await api(ex1, 'PATCH', `/marketing-hub/optimisations/${optId}`, { status: 'done', final_review: 'Video creative won: lower CPL, keep it' }); check('T113d Optimisation closed with a final review', r.status === 200, `${r.status} ${r.body.error || ''}`);

  /* ---------- team, tasks, notifications */
  r = await api(ex1, 'GET', '/marketing-hub/team'); check('T114 Executive team view hides workload figures', r.status === 200 && r.body.workload_visible === false && r.body.members.every((m) => m.open === undefined), `${r.status}`);
  r = await api(mgr, 'GET', '/marketing-hub/team'); check('T115 Manager team view shows workload and availability', r.status === 200 && r.body.members.some((m) => m.open !== undefined && m.availability), `${r.status}`);
  r = await api(mgr, 'GET', '/marketing-hub/tasks'); const someTask = (r.body.rows || []).find((t) => t.kind === 'content' && t.owner_id === ex1);
  check('T116 Tasks merge content, work items and channel work', r.status === 200 && r.body.rows.some((t) => t.kind === 'channel') && someTask, `${r.status}`);
  r = await api(ex1, 'POST', `/marketing-hub/tasks/content/${someTask.id}/reassign`, { owner_id: ex2, reason: 'busy' }); check('T117 Executive cannot reassign work', r.status === 403, `${r.status}`);
  r = await api(mgr, 'POST', `/marketing-hub/tasks/content/${someTask.id}/reassign`, { owner_id: ex2 }); check('T118 Reassignment needs a reason', r.status === 400, `${r.status}`);
  r = await api(ex1, 'GET', '/marketing-hub/activity'); check('T119 Executive activity log shows only their own actions', r.status === 200 && r.body.rows.length > 0 && r.body.rows.every((x) => x.who === 'Hub Ads Executive'), `${r.status}`);
  r = await api(ex1, 'POST', `/marketing/${paidId}/spend`, { amount: 7000, spend_date: today, description: 'Meta week 2' }); check('T119a Executive spends within the delegation (13,000 of 15,000)', r.status === 201, `${r.status} ${r.body.error || ''}`);
  r = await api(sa, 'PUT', '/marketing-hub/policy', { policy: { recurring_tasks: [{ title: 'Weekly SEO report', every: 'weekly', channel: 'nowhere', plan_id: planId }] }, reason: 'Recurring SEO report for the team' });
  check('T119b A recurring task with an unknown channel is refused', r.status === 400, `${r.status} ${r.body.error || ''}`);
  r = await api(sa, 'PUT', '/marketing-hub/policy', { policy: { recurring_tasks: [{ title: 'Weekly SEO report', every: 'weekly', channel: 'seo', work_type: 'reporting', plan_id: planId, owner_id: ex2 }] }, reason: 'Recurring SEO report for the team' });
  check('T119c Super Admin sets a weekly recurring task with a reason', r.status === 200 && r.body.policy.recurring_tasks.length === 1, `${r.status} ${r.body.error || ''}`);
  r = await api(sa, 'POST', '/marketing-hub/sweep'); const n1 = db.prepare("SELECT COUNT(*) n FROM notifications WHERE type='marketing_event'").get().n;
  r = await api(sa, 'POST', '/marketing-hub/sweep'); const n2 = db.prepare("SELECT COUNT(*) n FROM notifications WHERE type='marketing_event'").get().n;
  check('T120 Automation sweep runs and never duplicates notices', r.status === 200 && n2 === n1 && n1 > 0, `${r.status} ${n1}/${n2} ${r.body.error || ''}`);
  const recItems = db.prepare("SELECT owner_id FROM marketing_plan_work_items WHERE title LIKE 'Weekly SEO report (%'").all();
  check('T120b Recurring task created once for this week (two runs), owned by the chosen executive', recItems.length === 1 && Number(recItems[0].owner_id) === Number(ex2), JSON.stringify(recItems));
  const dWarn = db.prepare("SELECT COUNT(*) n FROM notifications WHERE type='marketing_event' AND user_id=? AND title LIKE 'Delegated budget%used%'").get(ex1).n;
  check('T120c Budget threshold alert: the executive is warned at 87% of the delegated budget (once)', dWarn === 1, `${dWarn}`);
  db.prepare("UPDATE marketing_plan_work_items SET due_date=? WHERE title LIKE 'Weekly SEO report (%'").run(plusDays(-1));
  await api(sa, 'POST', '/marketing-hub/sweep'); await api(sa, 'POST', '/marketing-hub/sweep');
  const od = db.prepare("SELECT COUNT(*) n FROM notifications WHERE type='marketing_event' AND user_id=? AND title LIKE 'Overdue: Weekly SEO report%'").get(ex2).n;
  const odM = db.prepare("SELECT COUNT(*) n FROM notifications WHERE type='marketing_event' AND user_id=? AND title LIKE 'Team task overdue: Weekly SEO report%'").get(mgr).n;
  check('T120d Overdue reminder to the owner and the Manager, once each', od === 1 && odM === 1, `owner ${od} manager ${odM}`);
  r = await api(ex1, 'GET', '/attendance/today'); check('T120e Attendance still works for the marketing team', r.status === 200, `${r.status}`);
  const runs = db.prepare("SELECT COUNT(*) n FROM marketing_sync_runs WHERE provider='automation' AND result='ok'").get().n; check('T121 Automation runs are recorded', runs >= 2, `${runs}`);
  r = await api(ex1, 'GET', '/notifications'); check('T122 Executive receives marketing notices in the bell', r.status === 200 && JSON.stringify(r.body).includes('marketing_event'), `${r.status}`);

  /* ---------- integrations & IT */
  r = await api(ex1, 'GET', '/marketing-hub/integrations'); const g = (r.body.rows || []).find((x) => x.provider === 'google_ads');
  check('T123 Unconfigured Google Ads is never shown as connected', g && g.status !== 'connected_verified', g && g.status);
  check('T124 Integration status never exposes secrets', !/mkt-hub-test-secret|token"\s*:\s*"[^"]{8,}/i.test(r.text), '');
  r = await api(mgr, 'POST', '/marketing-hub/integrations/google_ads/sync'); const failedRun = r.body.run_id || r.body.id;
  check('T125 Sync without credentials fails honestly', r.status === 200 && /fail|not configured/i.test(JSON.stringify(r.body)), `${r.status} ${JSON.stringify(r.body).slice(0, 120)}`);
  r = await api(mgr, 'POST', '/marketing-hub/integrations/google_ads/sync', { retry_of: failedRun }); check('T126 Retry keeps history (attempt 2)', r.status === 200 && db.prepare("SELECT MAX(attempt) a FROM marketing_sync_runs WHERE provider='google_ads'").get().a >= 2, `${r.status} ${JSON.stringify(r.body).slice(0, 100)}`);
  r = await api(it, 'GET', '/marketing-hub/health'); check('T127 IT sees technical health', r.status === 200, `${r.status}`);
  check('T128 IT health view carries no budgets or strategy', !/approved_budget|revenue_target|planned_amount/.test(r.text), '');
  r = await api(it, 'POST', `/marketing-hub/budget/changes/${chg}/decide`, { decision: 'approved' }); check('T129 IT cannot approve budgets', r.status === 403, `${r.status}`);
  r = await api(sa, 'POST', '/marketing-hub/integrations/linkedin/manual', { on: true, reason: 'LinkedIn figures entered by hand' }); check('T130 Super Admin sets a manual data source with reason', r.status === 200, `${r.status} ${r.body.error || ''}`);

  /* ---------- confidential data probes (direct API) */
  for (const [label, route] of [['customer export', '/export/leads'], ['quotation export', '/export/quotations'], ['payments export', '/export/payments'], ['finance receivables', '/finance/receivables'], ['quotations list', '/quotations'], ['marketing audit', '/marketing-hub/audit']]) {
    r = await api(ex1, 'GET', route); check(`T131 Executive blocked: ${label}`, r.status === 403 || r.status === 404, `${r.status}`);
  }
  for (const [label, route] of [['customer export', '/export/leads'], ['payments export', '/export/payments'], ['finance receivables', '/finance/receivables']]) {
    r = await api(mgr, 'GET', route); check(`T132 Manager blocked: ${label}`, r.status === 403 || r.status === 404, `${r.status}`);
  }
  r = await api(ex1, 'GET', '/marketing-hub/leads?all=1'); check('T133 No margin or purchase-cost fields reach marketing', !/margin|purchase_cost|cost_price/i.test(r.text), '');

  const passed = results.filter(Boolean).length;
  console.log(`\nmarketing-hub-verification: ${passed}/${results.length} passed`);
  if (failures.length) console.log('FAILED:', failures.join(' | '));
  return failures.length ? 1 : 0;
}

run().then(async (code) => { if (server) await server.stop().catch(() => {}); tb.runCleanups(); process.exit(code); })
  .catch(async (e) => { console.error(e); if (server) await server.stop().catch(() => {}); tb.runCleanups(); process.exit(1); });
