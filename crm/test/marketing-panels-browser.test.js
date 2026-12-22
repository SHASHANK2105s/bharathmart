'use strict';

/**
 * Marketing panels (isolated DB / server): Digital Marketing Manager (spec 2.15) and Executive (spec 2.16).
 * API: no approving your own campaign budget; no spend before approval or beyond the approved budget; campaign
 * performance (leads, won, spend, cost per lead, won value, ROI) for the manager only; the executive sees no money;
 * assign work (executive owns, manager reviews); no publishing before approval; lead quality flags with reasons.
 * Screens (headless Chrome): both roles land on the panel (8 tiles on one row at 1366, focused menu), leads handover,
 * assign and submit from the screen, XSS-safe, no console errors, fits 390 px; a State Head keeps the existing screen.
 */

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('child_process');
const tb = require('./_bootstrap');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
tb.setup({ name: 'marketing-panels-browser', isolate: true });
const jwt = require('jsonwebtoken');

const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

let ws; let chrome; let server; let nextId = 0;
const pending = new Map();
let problems = [];
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, designation:u.designation, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function json(method, route, body, uid) {
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}
function cdp(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout ${method}`)); }, 30000);
    pending.set(id, (m) => { clearTimeout(timer); if (m.error) reject(new Error(JSON.stringify(m.error))); else resolve(m.result); });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result?.value;
}
async function waitFor(fn, label, timeout = 20000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { try { const v = await fn(); if (v) return v; } catch (_) {} await new Promise((r) => setTimeout(r, 100)); }
  throw new Error(`Timed out waiting for ${label}`);
}
async function openAs(userId) {
  await cdp('Page.navigate', { url: 'about:blank' }); await new Promise((r) => setTimeout(r, 200));
  // One disposable Chrome profile is reused through this suite. Setting the same host cookie
  // replaces the prior test account's token, so clearing every browser cookie is unnecessary.
  await cdp('Network.setCookie', { url: server.baseUrl, name: 'tp_token', value: tokenFor(userId), httpOnly: true, sameSite: 'Lax' });
  problems = [];
  await cdp('Page.navigate', { url: `${server.baseUrl}/` });
  await waitFor(() => evaluate('typeof initialLoadComplete !== "undefined" && initialLoadComplete === true'), 'CRM loaded', 60000);
}
async function shot(name) {
  const dir = process.env.QA_SHOT_DIR || path.join(process.env.TEST_TEMP_ROOT, 'screenshots');
  fs.mkdirSync(dir, { recursive: true });
  const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(dir, name), Buffer.from(data, 'base64'));
}
const notes = (uid, like) => db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND title LIKE ?').get(uid, like).n;

async function run() {
  const SE = users.rajesh; const SH = users.shKA; const ACC = users.accounts; const ADMIN = users.admin; const now = Date.now(); const DAYMS = 86400000;
  const U = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, availability_status, created_at) VALUES (?, ?, 'x', 'staff', ?, 'all_india', 'Karnataka', 'Karnataka', 1, 0, 'Active', ?)");
  const MGR = U.run('Marketing Manager', 'mktmgr@technopac.test', 'marketing_manager', now).lastInsertRowid;
  const EXE = U.run('Marketing Executive', 'mktexe@technopac.test', 'sub_marketer', now).lastInsertRowid;
  const SEO = db.prepare("INSERT INTO users (name,email,password_hash,role,tier,designation,access_scope,state,branch,is_active,must_change_password,availability_status,created_at) VALUES (? ,?,'x','staff','sub_marketer','SEO Executive','all_india','Karnataka','Karnataka',1,0,'Active',?)").run('SEO Specialist','mktseo@technopac.test',now).lastInsertRowid;
  const VIEWER = U.run('Marketing Read-only Viewer', 'mktviewer@technopac.test', 'management_viewer', now).lastInsertRowid;
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // Campaigns through the existing API.
  const c1 = await json('POST', '/api/marketing', { title: 'Diwali pouch machine ads', channel: 'Google Ads', campaign_type: 'lead_generation', target_product: 'Pouch Packing Machine', state: 'Karnataka', budget: 60000, expected_leads: 40, expected_revenue:1000000, landing_page_url:'https://example.test/pouch', start_date: new Date(now - 10 * DAYMS).toISOString().slice(0, 10), end_date: new Date(now + 20 * DAYMS).toISOString().slice(0, 10) }, EXE);
  const badLanding=await json('POST','/api/marketing',{title:'Bad landing URL',channel:'Google Ads',landing_page_url:'javascript:alert(1)'},EXE);
  const cId = c1.body && (c1.body.id || (c1.body.campaign && c1.body.campaign.id));
  const own = await json('POST', '/api/marketing', { title: 'Trade show stall', channel: 'Trade Show', campaign_type: 'exhibition', state: 'Karnataka', budget: 200000 }, MGR);
  const ownId = own.body && (own.body.id || (own.body.campaign && own.body.campaign.id));
  const selfDec = await json('PATCH', `/api/marketing/${ownId}/decision`, { status: 'approved', approved_budget: 200000 }, MGR);
  check('API: campaign request stores a safe landing page, rejects an unsafe URL and the manager cannot approve their own budget', c1.status === 201 && c1.body.landing_page_url==='https://example.test/pouch' && badLanding.status===400 && own.status === 201 && selfDec.status === 403 && selfDec.body.code === 'OWN_CAMPAIGN', `${c1.status} ${badLanding.status} ${own.status} ${selfDec.status}`);
  const dec = await json('PATCH', `/api/marketing/${cId}/decision`, { status: 'approved', approved_budget: 50000, decision_notes: 'Approved at 50k' }, MGR);
  const pre = await json('POST', `/api/marketing/${ownId}/spend`, { amount: 1000 }, MGR);
  await json('POST', `/api/marketing/${cId}/launch`, {}, MGR);
  // 13 Dec 2026 (spec 2.16): an executive logs spend only within a budget delegated by the Marketing Manager.
  const sx = await json('POST', `/api/marketing/${cId}/spend`, { amount: 1000, description: 'No delegation' }, EXE);
  const s1 = await json('POST', `/api/marketing/${cId}/spend`, { amount: 30000, description: 'Week 1' }, MGR);
  const s2 = await json('POST', `/api/marketing/${cId}/spend`, { amount: 25000, description: 'Week 2' }, MGR);
  check('API: spend is refused before approval, without a delegation for an executive, and beyond the approved budget (30k of 50k ok, 25k more refused)', dec.status === 200 && pre.status === 409 && pre.body.code === 'BUDGET_NOT_APPROVED' && sx.status === 403 && sx.body.code === 'NO_DELEGATED_BUDGET' && s1.status === 201 && s2.status === 409 && s2.body.code === 'BUDGET_EXCEEDED', `${dec.status} ${pre.status} ${sx.status} ${s1.status} ${s2.status}`);

  const L = db.prepare(`INSERT INTO leads (id,name,company,phone,state,city,branch,source,product,status,owner_id,campaign_id,first_contacted_at,created_at) VALUES (?,?,?,?,'Karnataka','Bengaluru','Karnataka',?,'Pouch Packing Machine',?,?,?,?,?)`);
  L.run('ENQ-M1', 'Ravi', 'Kaveri Foods', '9845500401', 'Google Ads', 'won', SE, cId, now - 9 * DAYMS, now - 10 * DAYMS);
  L.run('ENQ-M2', 'Asha', 'Spam Traders', '9845500402', 'Google Ads', 'new', null, cId, null, now - DAYMS);
  L.run('ENQ-M3', 'Kiran', 'Masala <img src=x onerror="window.__mktXss=1"> Co', '9845500403', 'IndiaMART', 'contacted', SE, null, now - 3 * DAYMS + 3600000, now - 3 * DAYMS);
  db.prepare("INSERT INTO orders (id, lead_id, item, amount, order_date, confirmation_status) VALUES ('ORD-M1','ENQ-M1','Pouch Packing Machine','300000',?,'confirmed')").run(now - 2 * DAYMS);
  db.prepare("UPDATE leads SET source_detail='utm_source=google&utm_medium=cpc&utm_content=ad-a' WHERE id IN ('ENQ-M1','ENQ-M2')").run();
  db.prepare("INSERT INTO quotations (id,lead_id,item,amount,status,created_by,created_at,updated_at) VALUES ('QT-M1','ENQ-M1','Pouch Packing Machine','300000','accepted',?, ?, ?)").run(SE,now-8*DAYMS,now-2*DAYMS);

  // ---------------- API: panel
  const m = await json('GET', '/api/marketing-panel', null, MGR); const mk = (m.body || {}).kpis || {};
  const camp = (m.body.campaigns || []).find((c) => c.id === cId) || {};
  check('API: manager tiles (1 active, 1 to approve, 3 marketing leads, 1 not contacted)', m.status === 200 && m.body.role === 'manager' && mk.active === 1 && mk.to_approve === 1 && mk.leads_30d === 3 && mk.not_contacted === 1, JSON.stringify(mk));
  db.prepare("UPDATE leads SET status='lost' WHERE id='ENQ-M2'").run();
  db.prepare("INSERT INTO lead_activity_events (lead_id,event_type,user_id,metadata,created_at) VALUES ('ENQ-M2','lost',?, ?, ?)").run(SE,JSON.stringify({loss_reason:'No budget'}),now);
  const rejected=await json('PATCH',`/api/marketing/${ownId}/decision`,{status:'rejected',decision_notes:'Outside the approved plan'},ADMIN);
  check('API: campaign performance for the manager: 2 leads, 1 won, spent 30k of 50k (60%), cost per lead 15k, won value 3 L, ROI 900%', camp.leads === 2 && camp.won === 1 && camp.spent === 30000 && camp.utilisation === 60 && camp.cost_per_lead === 15000 && camp.won_value === 300000 && camp.roi === 900, JSON.stringify(camp));
  const e = await json('GET', '/api/marketing-panel', null, EXE);
  const ecamp = (e.body.campaigns || []).find((c) => c.id === cId) || {};
  // 5 Dec 2026: owner decision defines conversion as confirmed-order count, never a percentage.
  check('API: the executive sees leads and confirmed-order count but no money (no budget, spend, won value or ROI)', e.status === 200 && e.body.role === 'executive' && ecamp.leads === 2 && ecamp.confirmed_orders === 1 && !('conversion' in ecamp) && !('spent' in ecamp) && !('won_value' in ecamp) && !('roi' in ecamp) && !('budget' in ecamp) && !/300000|50000|30000/.test(JSON.stringify(e.body)), JSON.stringify(ecamp));
  const ref = await Promise.all([SE, SH, ACC].map((u) => json('GET', '/api/marketing-panel', null, u)));
  check('API: the Marketing panel is refused to a Sales Engineer, a State Head and Accounts', ref.every((x) => x.status === 403), ref.map((x) => x.status).join(' '));

  const when = new Date(now + 2 * DAYMS).toISOString();
  const asg = await json('POST', '/api/marketing-panel/assign', { owner_id: EXE, title: 'Reel: pouch machine at 60 PPM', channel: 'Social Media', content_type: 'video', scheduled_at: when, campaign_id: cId, brief: '30-second reel, show the speed' }, MGR);
  const asgExe = await json('POST', '/api/marketing-panel/assign', { owner_id: EXE, title: 'x', channel: 'Social Media', content_type: 'post', scheduled_at: when }, EXE);
  const item = db.prepare('SELECT * FROM marketing_content_calendar WHERE id = ?').get(asg.body && asg.body.id);
  check('API: the manager assigns work to the executive (owner = executive, reviewer = manager, executive told); an executive cannot assign', asg.status === 200 && item && item.owner_id === EXE && item.reviewer_id === MGR && notes(EXE, 'New marketing task:%') === 1 && asgExe.status === 403, `${asg.status} ${asgExe.status}`);
  const sub = await json('POST', `/api/marketing/calendar/${item.id}/submit`, {}, EXE);
  const pubEarly = await json('POST', `/api/marketing/calendar/${item.id}/publish`, {}, EXE);
  const rev = await json('POST', `/api/marketing/calendar/${item.id}/review`, { decision: 'approved', comments: 'Good' }, MGR);
  const pub = await json('POST', `/api/marketing/calendar/${item.id}/publish`, { published_url: 'https://example.test/pouch-reel' }, EXE);
  check('API: the executive submits; publishing before approval is refused; after the manager approves it is published', sub.status === 200 && pubEarly.status === 409 && rev.status === 200 && pub.status === 200 && pub.body.status === 'published', `${sub.status} ${pubEarly.status} ${rev.status} ${pub.status}`);
  const contentMetrics=await json('POST',`/api/marketing-panel/content/${item.id}/performance`,{metric_date:new Date(now).toISOString().slice(0,10),reach:800,impressions:1000,views:900,clicks:50,engagements:80,leads:8,conversions:3,watch_time_minutes:240,notes:'Manual platform results'},EXE);
  const priorContentMetrics=await json('POST',`/api/marketing-panel/content/${item.id}/performance`,{metric_date:new Date(now-DAYMS).toISOString().slice(0,10),reach:100,impressions:150,views:120,clicks:5,engagements:20,leads:1,conversions:0,watch_time_minutes:30,notes:'Previous daily check'},EXE);
  const contentReport=await json('GET','/api/marketing-panel/reports',null,MGR);
  check('API: daily published-content results are retained, totaled, and ranked by engagement',contentMetrics.status===200&&priorContentMetrics.status===200&&contentReport.body.content_metrics?.results_recorded===1&&contentReport.body.content_metrics.measurement_entries===2&&contentReport.body.content_metrics.engagements===100&&contentReport.body.top_content?.[0]?.id===item.id&&contentReport.body.top_content[0].engagement_rate===11.11,`${contentMetrics.status}/${priorContentMetrics.status}/${JSON.stringify(contentReport.body.content_metrics)}`);
  const sourceFunnel=contentReport.body.attribution?.find(x=>x.source==='Google Ads'&&x.campaign==='Diwali pouch machine ads');
  check('API: source→campaign→ad/UTM→landing page funnel shows exact CRM counts, response and confirmed revenue',sourceFunnel?.leads===2&&sourceFunnel.qualified===1&&sourceFunnel.qualification_rate===50&&sourceFunnel.quotations===1&&sourceFunnel.lead_to_quotation_rate===50&&sourceFunnel.confirmed_orders===1&&sourceFunnel.revenue===300000&&sourceFunnel.average_response_hours===24&&sourceFunnel.ad_or_utm_detail.includes('utm_content=ad-a')&&sourceFunnel.landing_page_url==='https://example.test/pouch'&&contentReport.body.lost_reasons.some(x=>x.reason==='No budget'&&x.count===1),JSON.stringify({sourceFunnel,lost:contentReport.body.lost_reasons}));
  const fNo = await json('POST', '/api/marketing-panel/leads/ENQ-M2/quality', { quality: 'poor' }, EXE);
  const fOk = await json('POST', '/api/marketing-panel/leads/ENQ-M2/quality', { quality: 'poor', note: 'Fake number, no such company' }, EXE);
  const fDup = await json('POST', '/api/marketing-panel/leads/ENQ-M1/quality', { quality: 'duplicate', note: 'Same as ENQ-M3 contact' }, EXE);
  check('API: the executive flags lead quality (poor / duplicate need a reason); the sales owner is told about a duplicate', fNo.status === 400 && fOk.status === 200 && fDup.status === 200 && notes(SE, 'Marketing flagged ENQ-M1 as duplicate') === 1, `${fNo.status} ${fOk.status} ${fDup.status}`);
  const m2 = (await json('GET', '/api/marketing-panel', null, MGR)).body;
  check('API: the manager sees the flags (2 poor or duplicate) and the campaign counts 1 poor and 1 duplicate', m2.kpis.poor_or_duplicate === 2 && m2.campaigns.find((c) => c.id === cId).poor === 1 && m2.campaigns.find((c) => c.id === cId).duplicate === 1, JSON.stringify(m2.kpis));

  // Digital marketing work plan: exercise the real authenticated routes as well as service-level verification.
  const planStart=new Date(now).toISOString().slice(0,10), planEnd=new Date(now+60*DAYMS).toISOString().slice(0,10);
  const wpPlan=await json('POST','/api/marketing-panel/plans',{title:'HTTP QA campaign plan',planning_cycle:'quarterly',start_date:planStart,end_date:planEnd,product_category:'Pouch machines',industries:'Food',target_audience:'Food manufacturers',geography:'Karnataka',business_goals:'Grow qualified leads',lead_target:20,revenue_target:500000,channel_objectives:{YouTube:'Publish product demos'}},MGR);
  const wpId=wpPlan.body?.id;
  const linkedCampaign=await json('POST',`/api/marketing-panel/plans/${wpId}/campaigns/${cId}`,{},MGR);
  const linkedRejected=await json('POST',`/api/marketing-panel/plans/${wpId}/campaigns/${ownId}`,{},MGR);
  const wpWork=await json('POST',`/api/marketing-panel/plans/${wpId}/work-items`,{title:'HTTP QA demo video',channel:'YouTube',work_type:'content',owner_id:EXE,due_date:planEnd,brief:'Create a short machine demo'},MGR);
  const webWork=await json('POST',`/api/marketing-panel/plans/${wpId}/work-items`,{title:'Website uptime QA',channel:'Website Maintenance & CRO',work_type:'website',owner_id:EXE,due_date:planEnd},MGR);
  const seoWrong=await json('POST',`/api/marketing-panel/plans/${wpId}/work-items`,{title:'Wrongly routed paid campaign',channel:'Google Ads',work_type:'campaign',owner_id:SEO},MGR);
  const seoRight=await json('POST',`/api/marketing-panel/plans/${wpId}/work-items`,{title:'SEO specialist audit',channel:'SEO & Organic',work_type:'audit',owner_id:SEO},MGR);
  const seoContentWrong=await json('POST','/api/marketing-panel/assign',{owner_id:SEO,title:'Wrongly routed paid ad',channel:'Google Ads',content_type:'ad',scheduled_at:`${planStart}T12:00`},MGR);
  const seoContentRight=await json('POST','/api/marketing-panel/assign',{owner_id:SEO,title:'SEO specialist article',channel:'SEO',content_type:'blog',scheduled_at:`${planStart}T12:00`},MGR);
  check('API: SEO designation receives SEO work and is refused Google Ads assignments across plans and content',seoWrong.status===400&&seoRight.status===200&&seoContentWrong.status===400&&seoContentRight.status===200,`${seoWrong.status}/${seoRight.status}/${seoContentWrong.status}/${seoContentRight.status}`);
  const teamData=await json('GET','/api/marketing-panel',null,MGR);
  check('API: manager assignment list identifies specialist designation',teamData.body.executives?.some(x=>x.id===SEO&&x.marketing_specialty==='SEO Executive'));
  const seoWorkplan=await json('GET','/api/marketing-panel/workplan',null,SEO);
  const seoDesk=await json('GET','/api/marketing-panel',null,SEO);
  const seoCampaigns=await json('GET','/api/marketing',null,SEO);
  const seoCalendar=await json('GET','/api/marketing/calendar',null,SEO);
  const seoLeadAttempt=await json('POST','/api/marketing-panel/leads/ENQ-M2/quality',{quality:'poor',note:'Out of specialty test'},SEO);
  const seoChannels=['SEO','SEO & Organic','Website','Website Maintenance & CRO'];
  const seoVisibleCampaignIds=new Set((seoDesk.body.campaigns||[]).map(x=>String(x.id)));
  check('API: SEO specialist sees assigned SEO work, channel-matched campaigns/content/leads, and cannot flag an Ads lead',seoWorkplan.status===200&&seoWorkplan.body.specialty==='SEO Executive'&&seoWorkplan.body.items.every(x=>seoChannels.includes(x.channel))&&seoDesk.body.specialty==='SEO Executive'&&seoDesk.body.campaigns.every(x=>seoChannels.includes(x.channel))&&seoDesk.body.leads.every(x=>x.campaign_id&&seoVisibleCampaignIds.has(String(x.campaign_id)))&&seoCampaigns.body.every(x=>seoChannels.includes(x.channel))&&seoCalendar.body.every(x=>seoChannels.includes(x.channel))&&seoLeadAttempt.status===404);
  const wpMetric=await json('POST',`/api/marketing-panel/work-items/${wpWork.body?.id}/metrics`,{metric_date:planStart,views:500,leads:4,channel_metrics:{views:500,watch_time_minutes:120,retention_pct:60,tracking_status:'Failed'}},EXE);
  const webMetric=await json('POST',`/api/marketing-panel/work-items/${webWork.body?.id}/metrics`,{metric_date:planStart,channel_metrics:{uptime_pct:97,tracking_status:'Healthy'}},EXE);
  const overdueContent=await json('POST','/api/marketing-panel/assign',{owner_id:EXE,title:'Overdue content QA item',channel:'Social Media',content_type:'video',scheduled_at:`${new Date(now-3*DAYMS).toISOString().slice(0,10)}T10:00`},MGR);
  const wpBudget=await json('POST',`/api/marketing-panel/plans/${wpId}/budgets`,{budget_month:planStart.slice(0,7),channel:'YouTube',planned_amount:1000,request_reason:'Approved test media allocation'},MGR);
  const wpSelf=await json('POST',`/api/marketing-panel/budgets/${wpBudget.body?.id}/decision`,{decision:'approved',approved_amount:1000},MGR);
  const wpApproved=await json('POST',`/api/marketing-panel/budgets/${wpBudget.body?.id}/decision`,{decision:'approved',approved_amount:1000,reason:'Approved for the demo test'},ADMIN);
  const wpExec=await json('GET','/api/marketing-panel/workplan',null,EXE);
  const wpReport=await json('GET','/api/marketing-panel/reports',null,MGR);
  check('API: authenticated workplan routes create strategy, link campaigns, capture YouTube and website checks, and enforce independent budget approval',wpPlan.status===200&&linkedCampaign.status===200&&linkedRejected.status===200&&wpWork.status===200&&webWork.status===200&&wpMetric.status===200&&webMetric.status===200&&wpBudget.status===200&&wpSelf.status===403&&wpApproved.status===200,`${wpPlan.status}/${linkedCampaign.status}/${linkedRejected.status}/${wpWork.status}/${webWork.status}/${wpMetric.status}/${webMetric.status}/${wpBudget.status}/${wpSelf.status}/${wpApproved.status}`);
  check('API: executive sees assigned task and nonfinancial channel metrics; manager report carries annual target and manual channel values',wpExec.status===200&&wpExec.body.items.some(x=>x.id===wpWork.body.id)&&wpExec.body.metrics.some(x=>x.work_item_id===wpWork.body.id&&!('spend'in x))&&wpReport.status===200&&wpReport.body.plans.some(x=>x.id===wpId&&x.lead_target===20)&&wpReport.body.channels.find(x=>x.channel==='YouTube')?.custom_metrics?.views?.value===500,JSON.stringify({items:wpExec.body.items.length,plan:wpReport.body.plans.find(x=>x.id===wpId),channel:wpReport.body.channels.find(x=>x.channel==='YouTube')}));
  const forecast=wpReport.body.campaigns?.find(x=>x.id===cId);
  const alertTypes=new Set((wpReport.body.alerts||[]).map(x=>x.type));
  check('API: forecast includes lead, pipeline, confirmed revenue and spend variances; alert feed includes low leads, rejection, overdue content, tracking failure and website downtime',forecast?.expected_leads===40&&forecast.forecast_leads!=null&&forecast.lead_variance===forecast.forecast_leads-40&&forecast.forecast_pipeline_value!=null&&Math.abs(forecast.pipeline_variance-(forecast.forecast_pipeline_value-1000000))<0.005&&forecast.forecast_revenue!=null&&forecast.forecast_spend!=null&&Math.abs(forecast.spend_variance-(50000-forecast.forecast_spend))<0.005&&rejected.status===200&&overdueContent.status===200&&alertTypes.has('low_leads')&&alertTypes.has('tracking_health')&&alertTypes.has('website_uptime')&&alertTypes.has('overdue_content')&&alertTypes.has('rejected_campaign'),JSON.stringify({forecast,rejected:rejected.status,overdue:overdueContent.body,content:wpReport.body.content?.map(x=>({title:x.title,status:x.status,scheduled_at:x.scheduled_at})),alertTypes:[...alertTypes]}));
  const mktSchedule=await json('POST','/api/marketing-panel/reports/schedules',{frequency:'monthly',run_day:1,format:'xlsx',email_enabled:false},MGR);
  const mktRun=await json('POST',`/api/marketing-panel/reports/schedules/${mktSchedule.body?.id}/run`,{},MGR);
  const mktFile=await fetch(`${server.baseUrl}/api/marketing-panel/report-runs/${mktRun.body?.id}/download`,{headers:{Cookie:`tp_token=${tokenFor(MGR)}`}});
  const mktBytes=Buffer.from(await mktFile.arrayBuffer());
  const mktSchedules=await json('GET','/api/marketing-panel/reports/schedules',null,MGR);
  check('API: scheduled monthly Excel report runs now, stores an owner download, and lists the generated history',mktSchedule.status===200&&mktRun.status===200&&mktRun.body.status==='generated'&&mktFile.status===200&&mktBytes.subarray(0,2).toString()==='PK'&&mktSchedules.body.find(x=>x.id===mktSchedule.body.id)?.runs?.length===1,`${mktSchedule.status}/${mktRun.status}/${mktFile.status}/${mktBytes.length}`);
  const viewerData=await json('GET','/api/marketing-panel/workplan',null,VIEWER);
  const viewerDesk=await json('GET','/api/marketing-panel',null,VIEWER);
  check('API: Sales Manager / Viewer role sees scoped marketing counts without financial fields',viewerData.status===200&&viewerData.body.role==='viewer'&&viewerData.body.financial===false&&!('financial_totals'in viewerData.body)&&viewerDesk.status===200&&viewerDesk.body.role==='viewer'&&!(viewerDesk.body.campaigns||[]).some(c=>'spent'in c||'won_value'in c),`${viewerData.status}/${viewerDesk.status}`);

  // ---------------- screen
  const port = await tb.findFreePort();
  chrome = spawn(CHROME_PATH, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1366,900', `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(process.env.TEST_TEMP_ROOT, 'chrome-profile')}`], { stdio: 'ignore', windowsHide: true });
  let tabs;
  await waitFor(async () => { tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); return tabs?.find((t) => t.type === 'page'); }, 'Chrome CDP page', 60000);
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const mm = JSON.parse(event.data);
    if (mm.id && pending.has(mm.id)) { const rr = pending.get(mm.id); pending.delete(mm.id); rr(mm); return; }
    if (mm.method === 'Runtime.consoleAPICalled' && mm.params.type === 'error') problems.push(`console: ${(mm.params.args || []).map((x) => x.value || x.description || '').join(' ').slice(0, 160)}`);
    else if (mm.method === 'Runtime.exceptionThrown') problems.push(`uncaught: ${(mm.params.exceptionDetails?.exception?.description || mm.params.exceptionDetails?.text || '').slice(0, 160)}`);
    else if (mm.method === 'Network.responseReceived' && mm.params.response.status >= 400 && mm.params.response.url.startsWith(server.baseUrl)) problems.push(`${mm.params.response.status} ${mm.params.response.url.replace(server.baseUrl, '').split('?')[0]}`);
  };
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Network.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  const layout = () => evaluate(`(() => ({ rows: new Set([...document.querySelectorAll('#mktKpis .prod-kpi')].map((k) => Math.round(k.getBoundingClientRect().top))).size, tiles: document.querySelectorAll('#mktKpis .prod-kpi').length,
    page: document.documentElement.scrollWidth <= window.innerWidth + 1, cut: [...document.querySelectorAll('#mktRoot .prod-table')].filter((t) => t.offsetParent).some((t) => t.scrollWidth > t.parentElement.clientWidth + 2),
    rail: [...document.querySelectorAll('#shdNav [data-shd-view]')].filter((b) => b.offsetParent !== null).map((b) => b.dataset.shdView) }))()`);

  await openAs(MGR);
  // 13 Dec 2026: the manager lands on the 14-module workspace; the earlier Marketing screen opens from its dashboard link.
  await waitFor(() => evaluate(`(() => { const v = document.getElementById('view-mkmpanel'); return !!v && v.offsetParent !== null && !!document.querySelector('#tpMkm [data-classic]'); })()`), 'marketing manager workspace', 40000);
  await sleep(6500); // the workspace keeps the landing for ~6 s after sign-in
  await evaluate(`document.querySelector('#tpMkm [data-classic]').click(); true`);
  await waitFor(() => evaluate(`document.querySelectorAll('#mktKpis .prod-kpi:not(.prod-skel)').length === 8`), 'marketing manager panel tiles', 25000);
  const L1 = await layout();
  const managerText=await evaluate(`document.getElementById('mktPane')?.textContent||''`);
  const managerTotals=await evaluate(`fetch('/api/marketing-panel/workplan').then(r=>r.json()).then(x=>x.financial_totals)`);
  check('screen: the Marketing Manager workspace links to the earlier panel: 8 tiles on one row at 1366, revenue return visible (not called ROI), 14-module menu, nothing overflows', L1.tiles === 8 && L1.rows === 1 && /Revenue return[^0-9]*900%/.test(managerText) && L1.page && !L1.cut && L1.rail.filter((x) => x.startsWith('mkm>')).length === 14 && L1.rail.every((x) => x.startsWith('mkm>') || ['attendance', 'myhr'].includes(x)), JSON.stringify({...L1,roiVisible:/Revenue return[^0-9]*900%/.test(managerText),financialTotals:managerTotals,screenText:managerText.slice(0,400)}));
  await evaluate(`document.querySelector('#mktTabs [data-t="leads"]').click(); true`);
  await waitFor(() => evaluate(`/Spam Traders/.test(document.getElementById('mktPane').textContent)`), 'leads tab', 10000);
  check('screen: Leads show the handover (not assigned / not yet contacted) and the quality flags; script payload does not run', await evaluate(`/Not assigned/.test(document.getElementById('mktPane').textContent) && /Poor quality/.test(document.getElementById('mktPane').textContent) && window.__mktXss === undefined && !document.querySelector('#mktRoot img[src="x"]')`));
  await evaluate(`document.querySelector('#mktTabs [data-t="content"]').click(); true`);
  await waitFor(() => evaluate(`!!document.getElementById('mktAssign')`), 'content tab', 10000);
  check('screen: assign list shows each marketing specialist title',await evaluate(`/SEO Specialist · SEO Executive/.test(document.getElementById('maOwner').textContent)`));
  await evaluate(`document.getElementById('maOwner').value = '${EXE}'; document.getElementById('maTitle').value = 'Blog: choosing a filling machine'; document.getElementById('maChannel').value = 'SEO'; document.getElementById('maType').value = 'blog'; document.querySelector('#mktAssign button[type="submit"]').click(); true`);
  await waitFor(() => db.prepare("SELECT COUNT(*) AS n FROM marketing_content_calendar WHERE title = 'Blog: choosing a filling machine' AND owner_id = ?").get(EXE).n === 1, 'assigned on screen', 10000);
  await waitFor(()=>evaluate(`/Blog: choosing a filling machine/.test(document.getElementById('mktPane').textContent)`),'assigned content rendered',10000);
  check('screen: Assign work from the content tab creates the executive task', true);
  await waitFor(()=>evaluate(`!!document.querySelector('[data-content-performance="${item.id}"]')`),'published content performance form',10000);
  await evaluate(`(()=>{const f=document.querySelector('[data-content-performance="${item.id}"]');for(const [k,v] of Object.entries({reach:900,impressions:1100,views:950,clicks:60,engagements:99,leads:9,conversions:4,watch_time_minutes:250,notes:'Entered from screen'})){f.elements[k].value=v;}f.requestSubmit();return true;})()`);
  try { await waitFor(()=>db.prepare('SELECT engagements FROM marketing_content_performance WHERE content_id=? AND metric_date=?').get(item.id,new Date(now).toISOString().slice(0,10))?.engagements===99,'content results saved from screen',10000); }
  catch(e){const state=await evaluate(`({error:document.getElementById('mktErr')?.textContent,status:document.getElementById('mktStatus')?.textContent,forms:[...document.querySelectorAll('[data-content-performance]')].map(f=>({id:f.dataset.contentPerformance,values:Object.fromEntries(new FormData(f).entries())}))})`);throw new Error(`${e.message}; content-form=${JSON.stringify(state)}`);}
  await waitFor(()=>evaluate(`document.querySelector('[data-content-performance="${item.id}"]')?.elements.engagements.value==='99'&&/engagements 99/.test(document.getElementById('mktPane').textContent)`),'saved content results rendered',10000);
  check('screen: marketer can record published content performance in the calendar',true);
  await evaluate(`document.querySelector('#mktTabs [data-t="strategy"]').click(); true`);
  await waitFor(() => evaluate(`!!document.getElementById('mktPlanForm')`), 'strategy plan form', 10000);
  const planStartUi=new Date().toISOString().slice(0,10), planEndUi=new Date(Date.now()+30*DAYMS).toISOString().slice(0,10);
  await evaluate(`document.getElementById('mpTitle').value='Browser QA annual plan';document.getElementById('mpStart').value='${planStartUi}';document.getElementById('mpEnd').value='${planEndUi}';document.getElementById('mpCycle').value='annual';document.getElementById('mpLeadTarget').value='25';document.querySelector('#mktPlanForm button[type="submit"]').click();true`);
  await waitFor(() => db.prepare("SELECT COUNT(*) AS n FROM marketing_work_plans WHERE title='Browser QA annual plan'").get().n === 1, 'strategy plan created on screen', 10000);
  const planId=db.prepare("SELECT id FROM marketing_work_plans WHERE title='Browser QA annual plan'").get().id;
  check('screen: Strategy tab creates an annual master plan from the planning form', true);
  try { await waitFor(() => evaluate(`document.getElementById('mktPane')?.textContent.includes('Browser QA annual plan')`), 'created plan rendered', 20000); }
  catch (e) { const state=await evaluate(`({tab:document.querySelector('#mktTabs .on')?.dataset.t,status:document.getElementById('mktStatus')?.textContent,error:document.getElementById('mktErr')?.textContent,pane:document.getElementById('mktPane')?.textContent?.slice(0,600)})`); throw new Error(`${e.message}; screen=${JSON.stringify(state)}`); }
  await evaluate(`document.querySelector('#mktTabs [data-t="work"]').click(); true`);
  await waitFor(() => evaluate(`!!document.getElementById('mktWorkForm')`), 'channel work form', 10000);
  await evaluate(`document.getElementById('mwPlan').value='${planId}';document.getElementById('mwOwner').value='${EXE}';document.getElementById('mwChannel').value='YouTube';document.getElementById('mwTitle').value='Browser QA product video';document.getElementById('mwDue').value='${planEndUi}';document.querySelector('#mktWorkForm button[type="submit"]').click();true`);
  await waitFor(() => db.prepare("SELECT COUNT(*) AS n FROM marketing_plan_work_items WHERE title='Browser QA product video' AND channel='YouTube'").get().n === 1, 'channel task created on screen', 10000);
  const browserWork=db.prepare("SELECT checklist_json FROM marketing_plan_work_items WHERE title='Browser QA product video'").get();
  check('screen: Channel Work assigns a YouTube task with the channel checklist', JSON.parse(browserWork.checklist_json).length >= 8);
  await evaluate(`document.querySelector('#mktTabs [data-t="budget"]').click(); true`);
  await waitFor(() => evaluate(`!!document.getElementById('mktBudgetForm')`), 'budget controls', 10000);
  check('screen: Budget & Costs shows a monthly budget request form', await evaluate(`!!document.getElementById('mktBudgetForm')`));
  await evaluate(`document.querySelector('#mktTabs [data-t="optimization"]').click(); true`);
  check('screen: Optimization shows the review action form', await evaluate(`!!document.getElementById('mktOptForm')`));
  await evaluate(`document.querySelector('#mktTabs [data-t="reports"]').click(); true`);
  await waitFor(() => evaluate(`!!document.getElementById('mktReportCsv')`), 'marketing report', 10000);
  check('screen: Reports shows channel performance, source funnel, landing pages, lost reasons, forecast, alerts and content reporting', await evaluate(`/Channel performance/.test(document.getElementById('mktPane').textContent)&&/Lead → quotation → order funnel by source/.test(document.getElementById('mktPane').textContent)&&/Landing page contribution/.test(document.getElementById('mktPane').textContent)&&/Lost enquiry reasons/.test(document.getElementById('mktPane').textContent)&&/Campaign forecast and variance/.test(document.getElementById('mktPane').textContent)&&/Alerts and follow-up/.test(document.getElementById('mktPane').textContent)&&!!document.getElementById('mktReportCsv')`));
  await evaluate(`document.getElementById('mktScheduleFrequency').value='monthly';document.getElementById('mktScheduleMonthday').disabled=false;document.getElementById('mktScheduleMonthday').value='2';document.getElementById('mktScheduleFormat').value='pdf';document.querySelector('#mktScheduleForm button[type="submit"]').click();true`);
  await waitFor(() => db.prepare("SELECT COUNT(*) AS n FROM marketing_report_schedules WHERE owner_id=? AND frequency='monthly' AND run_day=2 AND format='pdf'").get(MGR).n === 1, 'report schedule created from screen', 10000);
  const uiSchedule=db.prepare("SELECT id FROM marketing_report_schedules WHERE owner_id=? AND frequency='monthly' AND run_day=2 AND format='pdf' ORDER BY created_at DESC").get(MGR).id;
  check('screen: Reports saves a monthly PDF schedule from the form', true);
  await waitFor(() => evaluate(`(()=>{const b=document.querySelector('[data-report-toggle="${uiSchedule}"]');if(!b)return false;b.click();return true})()`), 'schedule paused from screen', 10000);
  await waitFor(() => db.prepare('SELECT active FROM marketing_report_schedules WHERE id=?').get(uiSchedule).active === 0, 'schedule paused from screen', 10000);
  check('screen: report schedule can be paused', true);
  await waitFor(() => evaluate(`(()=>{const b=document.querySelector('[data-report-toggle="${uiSchedule}"]');if(!b||b.dataset.active!=='0')return false;b.click();return true})()`), 'schedule resumed from screen', 10000);
  await waitFor(() => db.prepare('SELECT active FROM marketing_report_schedules WHERE id=?').get(uiSchedule).active === 1, 'schedule resumed from screen', 10000);
  await waitFor(() => evaluate(`(()=>{const b=document.querySelector('[data-report-run="${uiSchedule}"]');if(!b)return false;b.click();return true})()`), 'report generated from screen', 10000);
  await waitFor(() => db.prepare("SELECT COUNT(*) AS n FROM marketing_report_runs WHERE schedule_id=? AND status='generated'").get(uiSchedule).n === 1, 'report generated from screen', 15000);
  check('screen: report schedule resumes and Generate now creates a downloadable report', true);
  await shot('marketing-manager-1366.png');
  check('screen: no console errors or refused requests (manager)', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));

  await openAs(EXE);
  await waitFor(() => evaluate(`document.querySelectorAll('#mktKpis .prod-kpi:not(.prod-skel)').length === 8`), 'executive panel', 25000);
  const L2 = await layout();
  check('screen: the executive lands on "My Marketing Work" with 8 tiles on one row and no money figure', L2.tiles === 8 && L2.rows === 1 && L2.page && /My Marketing Work/.test(await evaluate(`document.querySelector('#mktRoot h1').textContent`)) && !(await evaluate(`/₹/.test(document.getElementById('mktRoot').textContent)`)), JSON.stringify(L2));
  await evaluate(`document.querySelector('#mktKpis [data-k="drafts"]').click(); true`);
  await waitFor(() => evaluate(`/Blog: choosing a filling machine/.test(document.getElementById('mktPane').textContent) && !!document.querySelector('#mktPane [data-submit]')`), 'drafts', 10000);
  const assignedBlog=db.prepare("SELECT id FROM marketing_content_calendar WHERE title='Blog: choosing a filling machine' AND owner_id=?").get(EXE);
  await evaluate(`document.querySelector('#mktPane [data-submit="${assignedBlog.id}"]').click(); true`);
  await waitFor(() => db.prepare('SELECT status FROM marketing_content_calendar WHERE id=?').get(assignedBlog.id).status === 'pending_approval', 'submitted on screen', 10000);
  check('screen: the executive submits the assigned task for approval from the panel', true);
  await shot('marketing-executive-1366.png');
  check('screen: no console errors or refused requests (executive)', [...new Set(problems)].length === 0, JSON.stringify([...new Set(problems)]));

  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await new Promise((rr) => setTimeout(rr, 900));
  const w = await evaluate(`({ vw: window.innerWidth, doc: document.documentElement.scrollWidth, right: Math.round(document.getElementById('mktRoot').getBoundingClientRect().right) })`);
  check('screen: at 390 px the panel fits the screen', w.doc <= w.vw + 1 && w.right <= w.vw, JSON.stringify(w));
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });

  await openAs(SH);
  await evaluate(`document.querySelector('.nav-item[data-view="marketing"]')?.click(); true`);
  await new Promise((rr) => setTimeout(rr, 1200));
  check('screen: a State Head keeps the existing Marketing screen and navigation', await evaluate(`!document.getElementById('mktRoot') && !document.body.classList.contains('mkt-nav')`));
  await openAs(SEO);
  await waitFor(()=>evaluate(`document.querySelector('#mktRoot h1')?.textContent==='SEO Executive Work'`),'SEO specialty work panel',25000);
  await evaluate(`document.querySelector('#mktTabs [data-t="work"]').click();true`);
  await waitFor(()=>evaluate(`/SEO specialist audit/.test(document.getElementById('mktPane').textContent)`),'SEO-only work list',10000);
  check('screen: SEO specialist has a labeled workspace and only assigned SEO tasks',await evaluate(`/SEO specialist audit/.test(document.getElementById('mktPane').textContent)&&!/Wrongly routed|HTTP QA demo video/.test(document.getElementById('mktPane').textContent)`));
  await openAs(VIEWER);
  await waitFor(()=>evaluate(`document.querySelector('#mktRoot h1')?.textContent==='Marketing Overview'`),'read-only marketing viewer panel',25000);
  await evaluate(`document.querySelector('#mktTabs [data-t="reports"]').click();true`);
  await waitFor(()=>evaluate(`/Channel performance/.test(document.getElementById('mktPane').textContent)`),'read-only report view',10000);
  check('screen: read-only role can open Overview and Reports without financial figures or write actions',await evaluate(`!/[₹]|\bROI\b|\bROAS\b/.test(document.getElementById('mktRoot').textContent)&&!document.querySelector('#mktTabs [data-t="budget"]')&&!document.querySelector('#mktTabs [data-t="work"]')&&!document.getElementById('mktScheduleForm')`));
  void ADMIN;
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  try { ws?.close(); } catch (_) {}
  try { chrome?.kill(); } catch (_) {}
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
