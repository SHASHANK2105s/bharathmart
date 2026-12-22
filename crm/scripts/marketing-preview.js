'use strict';
// Run: node scripts/marketing-preview.js  (TEST ONLY; never against the live DB)
// Digital Marketing Manager (2.15) + Executive (2.16) preview for manual testing (13 Dec 2026): isolated throw-away DB,
// fictional data, port 5075 (PREVIEW_PORT overrides). Nothing is e-mailed, posted, uploaded or spent: SMTP / WhatsApp are
// blanked and no ad platform, social account or YouTube channel is contacted. Ctrl+C stops it; the temp folder is removed.
const REPO = require('path').join(__dirname, '..');
const tb = require(`${REPO}/test/_bootstrap`);
const SECRET_HOOK = 'mkt-preview-secret-0123456789';
tb.setup({ name: 'marketing-preview', isolate: true, env: { LEAD_WEBHOOK_SECRET: SECRET_HOOK } });
const bcrypt = require(`${REPO}/node_modules/bcryptjs`);
const jwt = require(`${REPO}/node_modules/jsonwebtoken`);
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require(`${REPO}/middleware/auth`);
const PORT = Number(process.env.PREVIEW_PORT || 5075);
const PASS = 'MktPreview@2026';
let server;
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '2h' }); };
async function api(uid, method, route, body, extra = {}) {
  const headers = { ...(uid ? { Cookie: `tp_token=${tokenFor(uid)}` } : {}), ...(extra.headers || {}) };
  let payload;
  if (extra.form) payload = extra.form; else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(`${server.baseUrl}${route.startsWith('/api') ? route : `/api${route}`}`, { method, headers, body: payload });
  let j = {}; try { j = await res.json(); } catch (_) { j = {}; }
  if (res.status >= 400) console.log('seed warning', method, route, res.status, JSON.stringify(j).slice(0, 200));
  return { status: res.status, body: j };
}
const today = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
const month = today.slice(0, 7);
const plusDays = (n) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const hash = bcrypt.hashSync(PASS, 10);
  const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  const now = Date.now();
  const ins = db.prepare("INSERT INTO users (name,email,password_hash,role,tier,designation,access_scope,state,branch,is_active,must_change_password,availability_status,created_at) VALUES (?,?,?,'staff',?,?,'all_india','Karnataka','Karnataka',1,0,'Active',?)");
  const mgr = ins.run('Meera Marketing (demo)', 'mkt.manager.preview@technopac.test', hash, 'marketing_manager', 'Digital Marketing Manager', now).lastInsertRowid;
  const ex1 = ins.run('Arun Ads (demo)', 'mkt.ads.preview@technopac.test', hash, 'sub_marketer', 'Digital Marketing Executive', now).lastInsertRowid;
  const ex2 = ins.run('Sana SEO (demo)', 'mkt.seo.preview@technopac.test', hash, 'sub_marketer', 'Digital Marketing Executive', now).lastInsertRowid;
  const it = ins.run('Ivan IT (demo)', 'it.preview@technopac.test', hash, 'crm_admin', 'IT Administrator', now).lastInsertRowid;
  const setLogin = (id, email) => db.prepare(`UPDATE users SET email = ?, password_hash = ?, must_change_password = 0, is_active = 1 WHERE id = ?`).run(email, hash, id);
  setLogin(users.admin, 'sa.preview@technopac.test'); setLogin(users.accounts, 'accounts.preview@technopac.test'); setLogin(users.seKA, 'se.preview@technopac.test');
  if (cols.includes('mfa_required')) db.prepare("UPDATE users SET mfa_required = 0 WHERE email LIKE '%.preview@technopac.test'").run();
  tb.checkInToday(db, [mgr, ex1, ex2]);
  tb.findFreePort = async () => PORT;
  server = await tb.startTestServer({ timeoutMs: 180000, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '', LEAD_WEBHOOK_SECRET: SECRET_HOOK } });
  const t0 = Date.now(); const sa = users.admin;

  // Super Admin rules + responsibilities
  await api(sa, 'PUT', '/marketing-hub/policy', { policy: { delegation_max_amount: 20000, low_lead_threshold_7d: 3 }, reason: 'Preview settings for the December demo' });
  await api(sa, 'PUT', `/marketing-hub/responsibilities/${ex1}`, { responsibilities: ['ads'], reason: 'Ads executive for Meta and Google' });
  await api(sa, 'PUT', `/marketing-hub/responsibilities/${ex2}`, { responsibilities: ['seo', 'video_editor'], reason: 'SEO, YouTube video and social executive' });

  // Master plan
  let r = await api(mgr, 'POST', '/marketing-panel/plans', { title: 'Q1 Packaging Machines Plan (demo)', start_date: `${month}-01`, end_date: plusDays(75), planning_cycle: 'quarterly', lead_target: 40, revenue_target: 5000000 });
  const planId = r.body.id;
  await api(mgr, 'PATCH', `/marketing-hub/plans/${planId}`, { products: 'VFFS, Cup filling, Pouch packing', segments: 'Food, Pharma, FMCG', regions: 'Karnataka, Tamil Nadu, Maharashtra', channels: ['seo', 'meta', 'google', 'youtube', 'social'], proposed_budget: 150000, key_activities: 'Search ads, demo videos, trade-show follow-up' });
  await api(ex2, 'POST', `/marketing-hub/plans/${planId}/research`, { kind: 'keyword', body: 'vffs machine price, pouch packing machine, cup filling machine' });
  await api(mgr, 'POST', `/marketing-hub/plans/${planId}/submit`);
  await api(sa, 'POST', `/marketing-hub/plans/${planId}/decide`, { decision: 'approved', note: 'Approved for Q1 (demo)' });
  r = await api(mgr, 'POST', `/marketing-panel/plans/${planId}/budgets`, { budget_month: month, channel: 'Meta Ads', planned_amount: 60000, request_reason: 'Meta December' }); const allocA = r.body.id;
  r = await api(mgr, 'POST', `/marketing-panel/plans/${planId}/budgets`, { budget_month: month, channel: 'Google Ads', planned_amount: 40000, request_reason: 'Google December' }); const allocB = r.body.id;
  await api(sa, 'POST', `/marketing-panel/budgets/${allocA}/decision`, { decision: 'approved' });
  await api(sa, 'POST', `/marketing-panel/budgets/${allocB}/decision`, { decision: 'approved' });
  await api(mgr, 'POST', `/marketing-hub/budget/allocations/${allocB}/change`, { kind: 'increase', amount: 10000, reason: 'Search demand higher than planned' });

  // Paid campaign with delegation and spend
  r = await api(ex1, 'POST', '/marketing-hub/campaigns', { title: 'Meta Leads VFFS Dec (demo)', plan_id: planId, channel: 'meta', budget: 50000, start_date: today, end_date: plusDays(30), objective: 'Enquiries for VFFS' }); const paidId = r.body.id;
  await api(ex1, 'POST', `/marketing-hub/campaigns/${paidId}/submit`);
  await api(mgr, 'POST', `/marketing-hub/campaigns/${paidId}/review`, { decision: 'recommend', note: 'Good targeting' });
  await api(sa, 'PATCH', `/marketing/${paidId}/decision`, { status: 'approved', approved_budget: 40000, decision_notes: 'Approved at 40k' });
  await api(mgr, 'POST', '/marketing-hub/delegations', { campaign_id: paidId, user_id: ex1, amount: 10000, reason: 'Week 1 test budget' });
  await api(ex1, 'POST', `/marketing/${paidId}/spend`, { amount: 6000, spend_date: today, description: 'Meta week 1' });
  await api(mgr, 'POST', `/marketing/${paidId}/spend`, { amount: 3000, spend_date: today, description: 'Manager boost' });
  await api(ex1, 'POST', '/marketing-hub/delegations/request', { campaign_id: paidId, amount: 5000, reason: 'Retargeting week 2' });
  // Google campaign waiting for the Super Admin
  r = await api(ex1, 'POST', '/marketing-hub/campaigns', { title: 'Google Search Cup Filling (demo)', plan_id: planId, channel: 'google', budget: 30000, start_date: plusDays(3), end_date: plusDays(40), objective: 'Search enquiries' });
  await api(ex1, 'POST', `/marketing-hub/campaigns/${r.body.id}/submit`);
  // Organic campaigns
  r = await api(ex2, 'POST', '/marketing-hub/campaigns', { title: 'SEO landing pages refresh (demo)', plan_id: planId, channel: 'seo', submit: true }); const orgId = r.body.id;
  await api(mgr, 'POST', `/marketing-hub/campaigns/${orgId}/review`, { decision: 'approve', note: 'Go ahead' });
  await api(ex2, 'POST', '/marketing-hub/campaigns', { title: 'LinkedIn case studies (demo)', channel: 'social', submit: true });

  // Content
  r = await api(mgr, 'POST', '/marketing-hub/content', { title: 'VFFS carousel ad (demo)', channel: 'meta', content_type: 'ad', owner_id: ex1, scheduled_at: `${plusDays(2)}T10:00`, due_date: plusDays(1), campaign_id: paidId, objective: 'Leads' }); const c1 = r.body.id;
  await api(ex1, 'POST', `/marketing-hub/content/${c1}/start`); await api(ex1, 'POST', `/marketing/calendar/${c1}/submit`);
  await api(mgr, 'POST', `/marketing/calendar/${c1}/review`, { decision: 'approved' });
  await api(ex1, 'POST', `/marketing-hub/content/${c1}/schedule`);
  r = await api(mgr, 'POST', '/marketing-hub/content', { title: 'Cup filling blog post (demo)', channel: 'seo', content_type: 'blog', owner_id: ex2, scheduled_at: `${plusDays(5)}T09:00`, due_date: plusDays(4), campaign_id: orgId }); const c2 = r.body.id;
  await api(ex2, 'POST', `/marketing-hub/content/${c2}/start`); await api(ex2, 'POST', `/marketing/calendar/${c2}/submit`);
  r = await api(mgr, 'POST', '/marketing-hub/content', { title: 'Factory tour reel (demo)', channel: 'social', content_type: 'video', owner_id: ex2, scheduled_at: `${plusDays(8)}T17:00`, due_date: plusDays(6) }); const c3 = r.body.id;
  await api(ex2, 'POST', `/marketing-hub/content/${c3}/start`); await api(ex2, 'POST', `/marketing/calendar/${c3}/submit`);
  await api(mgr, 'POST', `/marketing/calendar/${c3}/review`, { decision: 'rejected', comments: 'Add the safety caption' });
  await api(mgr, 'POST', '/marketing-hub/content', { title: 'Pouch packing ad copy (demo)', channel: 'google', content_type: 'ad', owner_id: ex1, scheduled_at: `${plusDays(-1)}T10:00`, due_date: plusDays(-1) });

  // Assets
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');
  let form = new FormData(); form.append('file', new Blob([png], { type: 'image/png' }), 'vffs-banner.png'); form.append('title', 'VFFS banner (demo)'); form.append('library', 'content'); form.append('category', 'ad_creative');
  r = await api(ex1, 'POST', '/marketing-hub/assets', undefined, { form }); if (r.body.id) await api(mgr, 'POST', `/marketing-hub/assets/${r.body.id}/decide`, { decision: 'approved' });
  form = new FormData(); form.append('file', new Blob([Buffer.from('%PDF-1.4 demo brochure')], { type: 'application/pdf' }), 'brochure.pdf'); form.append('title', 'Cup filling brochure (demo)'); form.append('library', 'brand'); form.append('category', 'brochure');
  await api(ex2, 'POST', '/marketing-hub/assets', undefined, { form });

  // Channels
  await api(ex1, 'POST', '/marketing-hub/channels/meta/records', { record_type: 'account_ref', title: 'Meta ad account and pixel (demo)', external_id: 'act_DEMO123', pixel_status: 'Verified', platform_spend_limit: 'Not set', due_date: plusDays(5) });
  const ytTypes = Object.keys((await api(mgr, 'GET', '/marketing-hub/meta')).body.record_types.youtube || {});
  r = await api(ex2, 'POST', '/marketing-hub/channels/youtube/records', { record_type: ytTypes.find((t) => /video/.test(t)) || ytTypes[0], title: 'VFFS demo video (demo)', video_format: 'Long video', due_date: plusDays(10) });
  if (r.body.id) for (let i = 0; i < 3; i++) await api(ex2, 'POST', `/marketing-hub/records/${r.body.id}/advance`, {});
  for (let d = 6; d >= 0; d--) {
    await api(ex1, 'POST', '/marketing-hub/channels/meta/metrics', { metric_date: plusDays(-d), campaign_id: paidId, impressions: 9000 + d * 700, clicks: 220 + d * 15, leads: 2 + (d % 3) });
    await api(mgr, 'POST', '/marketing-hub/channels/google/metrics', { metric_date: plusDays(-d), impressions: 4000 + d * 300, clicks: 120 + d * 9, spend: 1100 + d * 40, leads: 1 + (d % 2) });
    await api(ex2, 'POST', '/marketing-hub/channels/seo/metrics', { metric_date: plusDays(-d), organic_sessions: 600 + d * 25, clicks: 180 + d * 6, impressions: 5200 + d * 100 });
  }

  // Enquiries through the central intake + feedback + UTM
  const hook = { 'X-Webhook-Secret': SECRET_HOOK };
  const leads = [];
  const demoLeads = [['Ravi Foods (demo)', '9000000011', 'VFFS machine', 'Bengaluru', 'facebook', 'paid_social', 'meta-leads-vffs-dec'], ['Kaveri Snacks (demo)', '9000000012', 'Pouch packing', 'Mysuru', 'google', 'cpc', 'google-search-cup'], ['Nandi Dairy (demo)', '9000000013', 'Cup filling', 'Hubballi', 'organic', 'seo', ''], ['Coastal Spices (demo)', '9000000014', 'VFFS machine', 'Mangaluru', '', '', '']];
  for (const [name, phone, product, city, src, med, camp] of demoLeads) {
    r = await api(null, 'POST', '/api/leads/webhook', { name, phone, product, state: 'Karnataka', city, source: 'Website', utm_source: src, utm_medium: med, utm_campaign: camp, campaign_id: src === 'facebook' ? paidId : undefined }, { headers: hook });
    if (r.body.lead_id) leads.push(r.body.lead_id);
  }
  r = await api(ex1, 'POST', '/marketing-hub/leads', { source: 'Trade Show', name: 'Expo Visitor Pvt (demo)', phone: '9000000015', product: 'Cup filling', state: 'Karnataka', city: 'Belagavi', campaign_id: paidId });
  if (leads[0]) await api(ex1, 'POST', `/marketing-hub/leads/${leads[0]}/feedback`, { reason: 'genuine', note: 'Asked for a demo video' });
  if (leads[3]) await api(mgr, 'POST', `/marketing-hub/leads/${leads[3]}/feedback`, { reason: 'irrelevant', note: 'Wanted a spare part only' });
  await api(ex1, 'POST', '/marketing-hub/utm', { url: 'https://www.technopac.example/vffs', utm_source: 'facebook', utm_medium: 'paid social', utm_campaign: 'vffs-dec', campaign_id: paidId });

  // Optimisation
  await api(ex1, 'POST', '/marketing-hub/optimisations', { plan_id: planId, title: 'Carousel vs single image (demo)', action_type: 'ab_test', review_date: plusDays(7), campaign_id: paidId, channel: 'meta', issue: 'High cost per lead on the carousel', supporting_data: 'CPL rose from 900 to 1400 in week 1', proposed_improvement: 'Test a single-image variant with the price band', variant_a: 'Carousel', variant_b: 'Single image' });

  await api(sa, 'POST', '/marketing-hub/sweep');
  const li = await fetch(`${server.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'mkt.manager.preview@technopac.test', password: PASS }) });
  console.log(`seeded in ${Math.round((Date.now() - t0) / 1000)} s; login check: ${li.status}; ids mgr=${mgr} ex1=${ex1} ex2=${ex2} it=${it}`);
  console.log(`PREVIEW READY ${server.baseUrl.replace('127.0.0.1', 'localhost')}/ (Ctrl+C to stop)`);
  setInterval(() => {}, 1 << 30);
}
run().catch((e) => { console.error(e); process.exit(1); });
