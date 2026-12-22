'use strict';

// Digital Marketing work plan (5 Dec 2026): manual-first strategy, channel execution and measurement over
// the existing campaign, content-calendar and CRM attribution workflows. Platform data is
// entered by the team until the owner supplies integration credentials.
const db = require('../db');
const { audit } = require('../routes/audit-log');
const { checkModulePermission } = require('./rbac-discount-engine');

const CHANNELS = ['SEO & Organic', 'Meta Ads', 'Google Ads', 'YouTube', 'Website Maintenance & CRO', 'Meta & Social Profiles', 'SEO', 'Social Media', 'Website', 'Social Profiles', 'Email', 'Trade Show', 'Print', 'Other'];
const PRIMARY_CHANNELS = CHANNELS.slice(0, 6);
const CAMPAIGN_CHANNEL_ALIASES = { 'SEO & Organic':['SEO & Organic','SEO'], 'Meta Ads':['Meta Ads','Social Media'], 'Google Ads':['Google Ads'], YouTube:['YouTube'], 'Website Maintenance & CRO':['Website'], 'Meta & Social Profiles':['Social Profiles','Social Media'] };
const WORK_TYPES = ['strategy', 'audit', 'content', 'campaign', 'optimization', 'website', 'reporting', 'other'];
const STATUSES = ['planned', 'in_progress', 'in_review', 'done', 'blocked', 'cancelled'];
const PRIORITIES = ['low', 'medium', 'high'];
const COST_TYPES = ['agency', 'production', 'other'];
const OPT_TYPES = ['pause', 'scale', 'ab_test', 'seo_refresh', 'retargeting', 'conversion', 'other'];
const PLANNING_CYCLES = ['annual', 'quarterly', 'monthly'];
const CHECKLIST_TEMPLATES = {
  'SEO & Organic': ['Technical audit', 'Keyword mapping', 'Titles, meta descriptions and H1', 'Schema markup', 'Page optimization', 'Image alt text', 'Internal links', 'Blog and backlink review', 'Google Business Profile and local SEO', 'Search Console review', 'Core Web Vitals review', 'Organic traffic review'],
  'Meta Ads': ['Business Manager access and pixel', 'Audience and retargeting setup', 'Campaign, ad set and placement setup', 'Creative variants prepared', 'Daily budget and bid checked', 'Lead forms and WhatsApp checked', 'A/B test configured', 'CPM, CPC and CTR reviewed', 'Cost per lead and lead quality reviewed'],
  'Google Ads': ['Search, Display and YouTube campaigns reviewed', 'Keywords and match types checked', 'Location and audience settings checked', 'Conversion tags verified', 'Landing pages checked', 'Budget and bidding checked', 'Search terms reviewed', 'Quality score reviewed', 'CPC, CTR, conversion, CPA and ROAS reviewed'],
  YouTube: ['Channel branding checked', 'Playlists and publishing calendar updated', 'Long and short videos prepared', 'SEO titles and tags checked', 'Thumbnails approved', 'End screens and cards checked', 'Publish and engagement reviewed', 'Views and watch time recorded', 'Retention and CTR reviewed', 'Subscribers recorded'],
  'Website Maintenance & CRO': ['Product updates checked', 'Pages and media checked', 'Technical health audit', 'Speed and security checked', 'Forms and WhatsApp tested', 'Broken links checked', 'Analytics and tags checked', 'SEO checked', 'Conversion experiment reviewed', 'Change log updated'],
  'Meta & Social Profiles': ['Facebook, Instagram and LinkedIn profiles checked', 'Profile details current', 'Posts, stories and reels scheduled', 'Inbox and reviews checked', 'Response SLA reviewed', 'Moderation completed', 'Brand consistency checked', 'Access and security reviewed', 'Conversion actions reviewed', 'Change log updated'],
};
const METRIC_FIELDS = {
  'SEO & Organic': [
    ['organic_sessions','Organic sessions','number'],['keyword_rankings','Keyword rankings and movement','text'],['backlinks_added','Backlinks added','number'],['local_profile_actions','Google Business Profile actions','number'],['core_web_vitals','Core Web Vitals','select',['Good','Needs work','Poor']],['page_health_score','Page health score (0–100)','number'],
  ],
  'Meta Ads': [
    ['reach','Reach','number'],['frequency','Average frequency','number'],['ad_sets','Ad sets active','number'],['placements','Placements','text'],['creative_variants','Creative variants','number'],['lead_forms','Lead form leads','number'],['whatsapp_leads','WhatsApp leads','number'],['ab_tests','A/B tests running','number'],['quality_leads','Qualified leads','number'],
  ],
  'Google Ads': [
    ['search_terms_reviewed','Search terms reviewed','number'],['keywords_added','Keywords added','number'],['quality_score','Average quality score (0–10)','number'],['landing_pages','Landing pages checked','number'],['conversion_tags','Conversion tags verified','number'],['search_campaigns','Search campaigns','number'],['display_campaigns','Display campaigns','number'],['youtube_campaigns','YouTube campaigns','number'],
  ],
  YouTube: [
    ['views','Views','number'],['watch_time_minutes','Watch time (minutes)','number'],['average_view_duration_minutes','Average view duration (minutes)','number'],['retention_pct','Audience retention (%)','number'],['thumbnail_ctr_pct','Thumbnail click-through (%)','number'],['subscribers_gained','Subscribers gained','number'],['videos_published','Videos published','number'],
  ],
  'Website Maintenance & CRO': [
    ['sessions','Website sessions','number'],['website_conversions','Website conversions','number'],['conversion_rate_pct','Conversion rate (%)','number'],['page_speed_score','Page speed score (0–100)','number'],['broken_links','Broken links found','number'],['forms_tested','Forms tested','number'],['uptime_pct','Uptime (%)','number'],['security_findings','Security findings','number'],['change_log','Change log entry','text'],
  ],
  'Meta & Social Profiles': [
    ['reach','Reach','number'],['engagements','Engagements','number'],['shares','Shares','number'],['comments','Comments','number'],['inbox_response_minutes','Average inbox response (minutes)','number'],['reviews_answered','Reviews answered','number'],['moderation_actions','Moderation actions','number'],['brand_consistency_score','Brand consistency score (0–100)','number'],['profile_access_reviewed','Profile access reviewed','select',['Yes','No']],
  ],
};
for (const [alias, primary] of [['SEO','SEO & Organic'],['Website','Website Maintenance & CRO'],['Social Profiles','Meta & Social Profiles'],['Social Media','Meta & Social Profiles']]) METRIC_FIELDS[alias] = METRIC_FIELDS[primary];
// Manual-first health checks let the team raise tracking and uptime alerts without API credentials.
for (const fields of new Set(Object.values(METRIC_FIELDS))) {
  if (!fields.some((field) => field[0] === 'tracking_status')) fields.push(['tracking_status','Tracking status','select',['Healthy','Needs attention','Failed']]);
}
const MANAGERS = new Set(['marketing_manager', 'super_admin']);
const READ_ONLY_TIERS = new Set(['sales_manager','management_viewer']);
const MARKETERS = new Set(['marketing_manager', 'sub_marketer', 'super_admin','sales_manager','management_viewer']);
const fail = (status, message) => { const e = new Error(message); e.status = status; throw e; };
const num = (v) => Number.isFinite(Number(v)) ? Number(v) : 0;
const text = (v, max = 2000) => String(v == null ? '' : v).trim().slice(0, max);
const listJson = (v, max = 30) => JSON.stringify(Array.isArray(v) ? v.map((x) => text(x, 300)).filter(Boolean).slice(0, max) : []);
const jsonObject = (v) => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
const isMonth = (v) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(v || ''));
const roundMoney = (v) => Math.round((num(v) + Number.EPSILON) * 100) / 100;
let ready = false;

function ensureSchema() {
  if (ready) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS marketing_work_plans (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft',
      start_date TEXT NOT NULL, end_date TEXT NOT NULL, product_category TEXT, industries TEXT,
      target_audience TEXT, geography TEXT, competitor_research TEXT, keyword_research TEXT,
      business_goals TEXT, lead_target INTEGER, revenue_target REAL, owner_id INTEGER NOT NULL,
      planning_cycle TEXT NOT NULL DEFAULT 'monthly', channel_objectives_json TEXT NOT NULL DEFAULT '{}',
      created_by INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS marketing_plan_work_items (
      id TEXT PRIMARY KEY, plan_id TEXT NOT NULL, campaign_id TEXT, channel TEXT NOT NULL,
      work_type TEXT NOT NULL DEFAULT 'other', title TEXT NOT NULL, brief TEXT, checklist_json TEXT NOT NULL DEFAULT '[]',
      owner_id INTEGER, due_date TEXT, priority TEXT NOT NULL DEFAULT 'medium', status TEXT NOT NULL DEFAULT 'planned',
      source_url TEXT, evidence_url TEXT, created_by INTEGER NOT NULL, created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL, completed_at INTEGER,
      FOREIGN KEY(plan_id) REFERENCES marketing_work_plans(id)
    );
    CREATE TABLE IF NOT EXISTS marketing_plan_metrics (
      id INTEGER PRIMARY KEY AUTOINCREMENT, work_item_id TEXT NOT NULL, metric_date TEXT NOT NULL,
      impressions REAL NOT NULL DEFAULT 0, clicks REAL NOT NULL DEFAULT 0, leads REAL NOT NULL DEFAULT 0,
      conversions REAL NOT NULL DEFAULT 0, spend REAL NOT NULL DEFAULT 0, metrics_json TEXT NOT NULL DEFAULT '{}', notes TEXT,
      entered_by INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
      UNIQUE(work_item_id, metric_date), FOREIGN KEY(work_item_id) REFERENCES marketing_plan_work_items(id)
    );
    CREATE TABLE IF NOT EXISTS marketing_budget_allocations (
      id TEXT PRIMARY KEY, plan_id TEXT NOT NULL, budget_month TEXT NOT NULL, channel TEXT NOT NULL,
      planned_amount REAL NOT NULL, approved_amount REAL, status TEXT NOT NULL DEFAULT 'requested',
      request_reason TEXT NOT NULL, decision_reason TEXT, requested_by INTEGER NOT NULL,
      decided_by INTEGER, decided_at INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
      UNIQUE(plan_id, budget_month, channel), FOREIGN KEY(plan_id) REFERENCES marketing_work_plans(id)
    );
    CREATE TABLE IF NOT EXISTS marketing_plan_costs (
      id TEXT PRIMARY KEY, plan_id TEXT NOT NULL, budget_month TEXT NOT NULL, channel TEXT NOT NULL,
      cost_type TEXT NOT NULL, amount REAL NOT NULL, gst_amount REAL NOT NULL DEFAULT 0, invoice_ref TEXT, paid_date TEXT, notes TEXT,
      entered_by INTEGER NOT NULL, created_at INTEGER NOT NULL,
      FOREIGN KEY(plan_id) REFERENCES marketing_work_plans(id)
    );
    CREATE TABLE IF NOT EXISTS marketing_budget_revisions (
      id TEXT PRIMARY KEY, allocation_id TEXT NOT NULL, requested_amount REAL NOT NULL,
      approved_amount REAL, status TEXT NOT NULL DEFAULT 'requested', reason TEXT NOT NULL,
      decision_reason TEXT, requested_by INTEGER NOT NULL, decided_by INTEGER, decided_at INTEGER,
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
      FOREIGN KEY(allocation_id) REFERENCES marketing_budget_allocations(id)
    );
    CREATE TABLE IF NOT EXISTS marketing_optimization_reviews (
      id TEXT PRIMARY KEY, plan_id TEXT NOT NULL, campaign_id TEXT, review_period TEXT NOT NULL,
      review_date TEXT NOT NULL, action_type TEXT NOT NULL, title TEXT NOT NULL, hypothesis TEXT,
      decision TEXT, result TEXT, owner_id INTEGER, due_date TEXT, status TEXT NOT NULL DEFAULT 'planned',
      created_by INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
      FOREIGN KEY(plan_id) REFERENCES marketing_work_plans(id)
    );
    CREATE TABLE IF NOT EXISTS marketing_plan_campaigns (
      plan_id TEXT NOT NULL, campaign_id TEXT NOT NULL, linked_by INTEGER NOT NULL, linked_at INTEGER NOT NULL,
      PRIMARY KEY(plan_id, campaign_id), FOREIGN KEY(plan_id) REFERENCES marketing_work_plans(id)
    );
    CREATE INDEX IF NOT EXISTS idx_mwp_owner_status ON marketing_work_plans(owner_id, status);
    CREATE INDEX IF NOT EXISTS idx_mwpi_plan_due ON marketing_plan_work_items(plan_id, due_date, status);
    CREATE INDEX IF NOT EXISTS idx_mwpi_owner_status ON marketing_plan_work_items(owner_id, status);
    CREATE INDEX IF NOT EXISTS idx_mpm_date ON marketing_plan_metrics(metric_date);
    CREATE INDEX IF NOT EXISTS idx_mba_month_status ON marketing_budget_allocations(budget_month, status);
    CREATE INDEX IF NOT EXISTS idx_mpc_plan_month ON marketing_plan_costs(plan_id, budget_month);
    CREATE INDEX IF NOT EXISTS idx_mor_plan_date ON marketing_optimization_reviews(plan_id, review_date);
  `);
  const costColumns = new Set(db.prepare('PRAGMA table_info(marketing_plan_costs)').all().map((c) => c.name));
  if (!costColumns.has('gst_amount')) db.exec('ALTER TABLE marketing_plan_costs ADD COLUMN gst_amount REAL NOT NULL DEFAULT 0');
  if (!costColumns.has('payment_status')) db.exec("ALTER TABLE marketing_plan_costs ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'unpaid'");
  const planColumns = new Set(db.prepare('PRAGMA table_info(marketing_work_plans)').all().map((c) => c.name));
  if (!planColumns.has('planning_cycle')) db.exec("ALTER TABLE marketing_work_plans ADD COLUMN planning_cycle TEXT NOT NULL DEFAULT 'monthly'");
  if (!planColumns.has('channel_objectives_json')) db.exec("ALTER TABLE marketing_work_plans ADD COLUMN channel_objectives_json TEXT NOT NULL DEFAULT '{}'");
  const metricColumns = new Set(db.prepare('PRAGMA table_info(marketing_plan_metrics)').all().map((c) => c.name));
  if (!metricColumns.has('metrics_json')) db.exec("ALTER TABLE marketing_plan_metrics ADD COLUMN metrics_json TEXT NOT NULL DEFAULT '{}'");
  ready = true;
}

function guard(user, action = 'V') {
  ensureSchema();
  if (!user || !MARKETERS.has(user.tier) || !checkModulePermission(user, 'digital_marketing', action)) fail(403, 'You do not have access to Marketing work plans');
}
function manager(user) { return !!user && (MANAGERS.has(user.tier) || user.role === 'admin'); }
function assertManager(user) { if (!manager(user)) fail(403, 'Only a Marketing Manager or Super Admin can do this'); }
function auditRow(user, action, entity, id, details) { audit(user.id, action, entity, String(id), details); }
function next(table, prefix) { return db.nextSequentialId(table, prefix); }
function userName(id) { if (!id) return null; return db.prepare('SELECT name FROM users WHERE id = ?').get(id)?.name || null; }
function plan(id) { return db.prepare('SELECT * FROM marketing_work_plans WHERE id = ?').get(String(id || '')); }
function canSeePlan(user, p) {
  if (!p) return false;
  if (manager(user)) {
    if (user.tier === 'super_admin' || user.role === 'admin' || user.access_scope === 'all_india' || !user.access_scope) return true;
    if (user.access_scope === 'state_wise') {
      const state = text(user.state, 100).toLowerCase();
      const areas = String(p.geography || '').split(/[,;|/]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
      return areas.includes('all india') || (!!state && areas.includes(state));
    }
    if (user.access_scope === 'team_wise') return Number(p.created_by) === Number(user.id) || require('../routes/branch-scope').getTeamUserIdsRecursive(user.id).includes(Number(p.created_by));
    return Number(p.created_by) === Number(user.id);
  }
  if(READ_ONLY_TIERS.has(user.tier)){
    const scope=text(user.access_scope,40),state=text(user.state,100).toLowerCase(),branch=text(user.branch,100).toLowerCase();
    const areas=String(p.geography||'').split(/[,;|/]+/).map(x=>x.trim().toLowerCase()).filter(Boolean);
    if(scope==='all_india'||!scope)return true;
    if(scope==='state_wise')return areas.includes('all india')||!!state&&areas.includes(state);
    if(scope==='branch_wise')return areas.includes('all india')||!!branch&&areas.includes(branch)||!!state&&areas.includes(state);
    if(scope==='team_wise')return Number(p.created_by)===Number(user.id)||require('../routes/branch-scope').getTeamUserIdsRecursive(user.id).includes(Number(p.created_by));
  }
  const assigned=db.prepare('SELECT channel,work_type FROM marketing_plan_work_items WHERE plan_id = ? AND owner_id = ?').all(p.id,user.id);
  const specialties=require('./marketing-specialties');
  return specialties.isSpecialist(user)?assigned.some((x)=>specialties.canTakeWork(user,x.channel,x.work_type)):assigned.length>0;
}
function requirePlan(user, id) { const p = plan(id); if (!p || !canSeePlan(user, p)) fail(404, 'Work plan not found'); return p; }
function requireItem(user, id) {
  const item = db.prepare('SELECT * FROM marketing_plan_work_items WHERE id = ?').get(String(id || ''));
  if (!item) fail(404, 'Work item not found');
  requirePlan(user, item.plan_id);
  if (!manager(user) && Number(item.owner_id) !== Number(user.id)) fail(403, 'This work item is assigned to another person');
  return item;
}
function validChannel(v) { if (!CHANNELS.includes(v)) fail(400, 'Choose a valid marketing channel'); return v; }
function validStatus(v) { if (!STATUSES.includes(v)) fail(400, 'Choose a valid work status'); return v; }
function amount(v, label) { const n = Number(v); if (!Number.isFinite(n) || n < 0 || n > 1e12) fail(400, `${label} must be a non-negative amount`); return roundMoney(n); }
function safeUrl(v, label) {
  const value = text(v, 500); if (!value) return null;
  try { const u = new URL(value); if (!['http:', 'https:'].includes(u.protocol)) fail(400, `${label} must use an http or https URL`); return u.toString(); }
  catch (e) { if (e.status) throw e; fail(400, `Enter a valid ${label}`); }
}
function allocationActual(planId,channel,month) {
  const aliases=CAMPAIGN_CHANNEL_ALIASES[channel]||[channel];
  const media=db.prepare(`SELECT COALESCE(SUM(s.amount),0) n FROM marketing_spend_logs s JOIN marketing_plan_campaigns pc ON pc.campaign_id=s.campaign_id JOIN marketing_campaigns c ON c.id=s.campaign_id WHERE pc.plan_id=? AND c.channel IN (${aliases.map(()=>'?').join(',')}) AND substr(s.spend_date,1,7)=?`).get(planId,...aliases,month)?.n||0;
  const manual=db.prepare(`SELECT COALESCE(SUM(m.spend),0) n FROM marketing_plan_metrics m JOIN marketing_plan_work_items w ON w.id=m.work_item_id WHERE w.plan_id=? AND w.channel=? AND w.campaign_id IS NULL AND substr(m.metric_date,1,7)=?`).get(planId,channel,month)?.n||0;
  const costs=db.prepare('SELECT COALESCE(SUM(amount+gst_amount),0) n FROM marketing_plan_costs WHERE plan_id=? AND channel=? AND budget_month=?').get(planId,channel,month)?.n||0;
  return roundMoney(num(media)+num(manual)+num(costs));
}
function budgetWarningPct(){try{return require('./ops-rules').getRules().marketing_budget_warn_pct;}catch(_){return 80;}}
function notifyAllocationThreshold(allocation,before,after){
  if(!allocation||!Number(allocation.approved_amount)) return;
  const pct=budgetWarningPct(),beforePct=before/Number(allocation.approved_amount)*100,afterPct=after/Number(allocation.approved_amount)*100;
  if(beforePct>=pct||afterPct<pct) return;
  try { const {insertNotification}=require('../routes/notifications'); const planTitle=plan(allocation.plan_id)?.title||allocation.plan_id;
    for(const u of db.prepare("SELECT id FROM users WHERE is_active=1 AND tier='super_admin'").all()) insertNotification('order_event',0,{entity_id:`${allocation.id}:allocation-warning:${u.id}`,lead_id:null,user_id:u.id,due_at:null,title:`Marketing ${allocation.channel} budget is at ${Math.round(afterPct)}%`,message:`${planTitle}, ${allocation.budget_month}: ₹${after.toLocaleString('en-IN')} of ₹${Number(allocation.approved_amount).toLocaleString('en-IN')} used`});
  } catch(_) { /* budget logging must not fail because a notification channel is unavailable */ }
}
function requireApprovedAllocation(planId,channel,month) {
  const row=db.prepare('SELECT * FROM marketing_budget_allocations WHERE plan_id=? AND channel=? AND budget_month=?').get(planId,channel,month);
  if(!row) fail(409,'An approved monthly channel allocation is required before logging spend');
  if(row.status!=='approved'||row.approved_amount==null) fail(409,'This monthly channel allocation is waiting for approval or was rejected');
  return row;
}
function checkCampaignSpend(campaignId,date,amountToAdd) {
  ensureSchema(); const campaign=db.prepare('SELECT channel FROM marketing_campaigns WHERE id=?').get(String(campaignId||''));
  if(!campaign||!isDate(date)) return [];
  const month=date.slice(0,7); const aliases=Object.entries(CAMPAIGN_CHANNEL_ALIASES).filter(([,values])=>values.includes(campaign.channel)).map(([key])=>key);
  if(!aliases.length) aliases.push(campaign.channel);
  const links=db.prepare(`SELECT b.* FROM marketing_plan_campaigns pc JOIN marketing_budget_allocations b ON b.plan_id=pc.plan_id WHERE pc.campaign_id=? AND b.budget_month=?`).all(String(campaignId),month).filter((b)=>aliases.includes(b.channel));
  const checks=[];
  for(const allocation of links){
    if(allocation.status!=='approved'||allocation.approved_amount==null) fail(409,'The linked monthly channel allocation is not approved');
    const before=allocationActual(allocation.plan_id,allocation.channel,month),after=roundMoney(before+Number(amountToAdd));
    if(after>Number(allocation.approved_amount)+0.005) fail(409,`This spend would exceed the approved monthly ${allocation.channel} allocation`);
    checks.push({allocation,before,after});
  }
  return checks;
}
function notifyCampaignAllocationSpend(checks){for(const x of checks||[])notifyAllocationThreshold(x.allocation,x.before,x.after);}
function normalizeChecklist(value, channel, useTemplate = true) {
  const input = Array.isArray(value) && value.length ? value : (useTemplate ? CHECKLIST_TEMPLATES[channel] || [] : []);
  return input.slice(0, 40).map((row) => {
    const item = typeof row === 'string' ? { text: row, done: false } : row || {};
    const label = text(item.text || item.label, 300);
    return label ? { text: label, done: item.done === true } : null;
  }).filter(Boolean);
}
function normalizeObjectives(value) {
  const input = jsonObject(value); const output = {};
  for (const channel of PRIMARY_CHANNELS) {
    const objective = text(input[channel], 500);
    if (objective) output[channel] = objective;
  }
  return output;
}
function validateChannelMetrics(channel, input) {
  const fields = METRIC_FIELDS[channel] || [];
  const allowed = new Map(fields.map((field) => [field[0], field]));
  const out = {};
  for (const [key, raw] of Object.entries(jsonObject(input))) {
    if (raw == null || raw === '') continue;
    const field = allowed.get(key); if (!field) fail(400, 'One or more channel metrics are not valid for this channel');
    if (field[2] === 'number') {
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0 || n > 1e12) fail(400, `${field[1]} must be a non-negative number`);
      if (key.endsWith('_pct') && n > 100) fail(400, `${field[1]} cannot be above 100`);
      if (key === 'quality_score' && n > 10) fail(400, 'Quality score cannot be above 10');
      if (['page_health_score','brand_consistency_score','page_speed_score'].includes(key) && n > 100) fail(400, `${field[1]} cannot be above 100`);
      out[key] = n;
    } else if (field[2] === 'select') {
      const v = text(raw, 40); if (!field[3].includes(v)) fail(400, `Choose a valid ${field[1]}`); out[key] = v;
    } else out[key] = text(raw, 1000);
  }
  return out;
}

function list(user) {
  guard(user);
  const desk = require('../services/marketing-desk').desk(user);
  const plans = db.prepare('SELECT * FROM marketing_work_plans ORDER BY start_date DESC, created_at DESC').all().filter((p) => canSeePlan(user, p));
  const pids = new Set(plans.map((p) => p.id));
  const rowsFor = (sql) => pids.size ? db.prepare(sql).all(...pids) : [];
  const items = rowsFor(`SELECT * FROM marketing_plan_work_items WHERE plan_id IN (${[...pids].map(() => '?').join(',')}) ORDER BY due_date, created_at DESC`);
  const optimizations = rowsFor(`SELECT * FROM marketing_optimization_reviews WHERE plan_id IN (${[...pids].map(() => '?').join(',')}) ORDER BY review_date DESC, created_at DESC`);
  const allocations = rowsFor(`SELECT * FROM marketing_budget_allocations WHERE plan_id IN (${[...pids].map(() => '?').join(',')}) ORDER BY budget_month DESC, channel`);
  const revisions = pids.size ? db.prepare(`SELECT r.*,a.plan_id,a.budget_month,a.channel,a.approved_amount FROM marketing_budget_revisions r JOIN marketing_budget_allocations a ON a.id=r.allocation_id WHERE a.plan_id IN (${[...pids].map(()=>'?').join(',')}) ORDER BY r.created_at DESC`).all(...pids) : [];
  const costs = rowsFor(`SELECT * FROM marketing_plan_costs WHERE plan_id IN (${[...pids].map(() => '?').join(',')}) ORDER BY paid_date DESC, created_at DESC`);
  const metrics = items.length ? db.prepare(`SELECT m.* FROM marketing_plan_metrics m JOIN marketing_plan_work_items w ON w.id=m.work_item_id WHERE w.plan_id IN (${[...pids].map(() => '?').join(',')}) ORDER BY metric_date DESC`).all(...pids) : [];
  const staff = new Map(db.prepare('SELECT id, name, designation FROM users').all().map((x) => [Number(x.id), x]));
  const now = new Date(); const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const financial = manager(user);
  const specialties=require('./marketing-specialties');
  const visibleItems = manager(user)||READ_ONLY_TIERS.has(user.tier) ? items : items.filter((x) => Number(x.owner_id) === Number(user.id)&&(!specialties.isSpecialist(user)||specialties.canTakeWork(user,x.channel,x.work_type)));
  const safeItems = visibleItems.map((x) => ({ ...x, owner: staff.get(Number(x.owner_id))?.name || null, owner_designation:staff.get(Number(x.owner_id))?.designation||null, checklist: normalizeChecklist(JSON.parse(x.checklist_json || '[]'), x.channel, false) }));
  const safeMetrics = metrics.map((m) => {
    const { metrics_json, ...values } = m;
    let channel_metrics = {}; try { channel_metrics = JSON.parse(metrics_json || '{}'); } catch (_) { /* legacy row */ }
    return financial ? { ...values, channel_metrics } : (({ spend, ...safe }) => ({ ...safe, channel_metrics }))(values);
  });
  const safeOptimizations = (manager(user)||READ_ONLY_TIERS.has(user.tier) ? optimizations : optimizations.filter((x) => Number(x.owner_id) === Number(user.id))).map((x) => ({ ...x, owner: staff.get(Number(x.owner_id))?.name || null }));
  const allocationsVisible = financial ? allocations.map((x) => {
    const actual=allocationActual(x.plan_id,x.channel,x.budget_month);
    return { ...x, actual_spend: actual, remaining: x.approved_amount == null ? null : roundMoney(num(x.approved_amount)-actual) };
  }) : [];
  const costsVisible = financial ? costs.map((x) => ({ ...x, entered_by_name: staff.get(Number(x.entered_by))?.name || null })) : [];
  const visibleCampaignIds = new Set((desk.campaigns || []).map((c) => String(c.id)));
  const campaignSpendTotal = (desk.campaigns || []).reduce((s,c)=>s+num(c.spent),0);
  const campaignRevenueTotal = (desk.campaigns || []).reduce((s,c)=>s+num(c.won_value),0);
  const manualSpendTotal = financial ? metrics.filter((m)=>{const item=items.find((x)=>x.id===m.work_item_id);return item&&!item.campaign_id;}).reduce((s,m)=>s+num(m.spend),0) : 0;
  const vendorCostTotal = financial ? costs.reduce((s,c)=>s+num(c.amount)+num(c.gst_amount),0) : 0;
  const linkedCampaigns = pids.size ? db.prepare(`SELECT pc.plan_id, c.id, c.title, c.channel, c.status, c.start_date, c.end_date, c.requested_by, c.state FROM marketing_plan_campaigns pc JOIN marketing_campaigns c ON c.id=pc.campaign_id WHERE pc.plan_id IN (${[...pids].map(() => '?').join(',')})`).all(...pids)
    .filter((c) => visibleCampaignIds.has(String(c.id))).map(({ requested_by, state, ...c }) => c) : [];
  const linkedCampaignIds=new Set(linkedCampaigns.map((c)=>String(c.id)));
  const allocatedBudget=allocations.filter((a)=>a.status==='approved').reduce((s,a)=>s+num(a.approved_amount),0);
  const unplannedCampaignBudget=(desk.campaigns||[]).filter((c)=>!linkedCampaignIds.has(String(c.id))).reduce((s,c)=>s+num(c.approved_budget),0);
  const planLeadTarget=plans.reduce((s,p)=>s+num(p.lead_target),0),planRevenueTarget=plans.reduce((s,p)=>s+num(p.revenue_target),0);
  const kpis = {
    plans: plans.length, active_plans: plans.filter((x) => x.status === 'active').length,
    work_open: safeItems.filter((x) => ['planned', 'in_progress', 'in_review', 'blocked'].includes(x.status)).length,
    overdue: safeItems.filter((x) => x.due_date && x.due_date < new Date().toISOString().slice(0, 10) && !['done', 'cancelled'].includes(x.status)).length,
    content_due: (() => {
      try {
        const visible = desk.content || [];
        const cutoff = Date.now() + 7 * 86400000;
        return visible.filter((x) => ['approved', 'pending_approval'].includes(x.status) && Date.parse(x.scheduled_at) <= cutoff).length;
      } catch (_) { return 0; }
    })(),
    budget_requests: financial ? allocations.filter((x) => x.status === 'requested').length + revisions.filter((x) => x.status === 'requested').length : null,
    budget_planned: financial ? allocations.filter((x) => x.budget_month === month).reduce((s, x) => s + num(x.planned_amount), 0) : null,
    cost_month: financial ? costs.filter((x) => x.budget_month === month).reduce((s, x) => s + num(x.amount) + num(x.gst_amount), 0) : null,
    optimizations_open: safeOptimizations.filter((x) => !['done', 'cancelled'].includes(x.status)).length,
  };
  return { role: financial ? 'manager' : READ_ONLY_TIERS.has(user.tier)?'viewer':'executive', specialty:specialties.profile(user)?.label||null, financial, channels: CHANNELS, work_types: WORK_TYPES,
    statuses: STATUSES, priorities: PRIORITIES, cost_types: COST_TYPES, optimization_types: OPT_TYPES,
    planning_cycles: PLANNING_CYCLES, primary_channels: PRIMARY_CHANNELS, checklist_templates: CHECKLIST_TEMPLATES, metric_fields: METRIC_FIELDS,
    kpis, ...(financial ? { financial_totals:{spend:roundMoney(campaignSpendTotal+manualSpendTotal+vendorCostTotal),revenue:roundMoney(campaignRevenueTotal),approved_budget:roundMoney(allocatedBudget+unplannedCampaignBudget),lead_target:planLeadTarget||null,revenue_target:planRevenueTarget||null} } : {}),
    plans: financial ? plans.map((p) => ({ ...p, channel_objectives: normalizeObjectives(JSON.parse(p.channel_objectives_json || '{}')) })) : plans.map(({ revenue_target, ...p }) => ({ ...p, channel_objectives: normalizeObjectives(JSON.parse(p.channel_objectives_json || '{}')) })), items: safeItems, allocations: allocationsVisible, revisions: financial ? revisions : [], costs: costsVisible,
    metrics: financial ? safeMetrics : safeMetrics.filter((m) => visibleItems.some((x) => x.id === m.work_item_id)),
    optimizations: safeOptimizations, linked_campaigns: linkedCampaigns, campaigns: (desk.campaigns || []).map(({ id, title, channel, status }) => ({ id, title, channel, status })) };
}

function createPlan(user, body = {}) {
  guard(user, 'C'); assertManager(user);
  const title = text(body.title, 180); const start = text(body.start_date, 10); const end = text(body.end_date, 10);
  if (title.length < 3) fail(400, 'Enter a plan name');
  if (!isDate(start) || !isDate(end) || end < start) fail(400, 'Enter a valid plan date range');
  const planningCycle = text(body.planning_cycle || 'monthly', 20);
  if (!PLANNING_CYCLES.includes(planningCycle)) fail(400, 'Choose an annual, quarterly, or monthly planning cycle');
  const channelObjectives = normalizeObjectives(body.channel_objectives);
  const leadTarget = body.lead_target == null || body.lead_target === '' ? null : Math.round(amount(body.lead_target, 'Lead target'));
  const revenueTarget = body.revenue_target == null || body.revenue_target === '' ? null : amount(body.revenue_target, 'Revenue target');
  const id = next('marketing_work_plans', 'MWP-'); const now = Date.now();
  const row = { id, title, status: 'draft', start_date: start, end_date: end, product_category: text(body.product_category, 300), industries: text(body.industries, 1000), target_audience: text(body.target_audience, 2000), geography: text(body.geography, 300) || (user.state || 'All India'), competitor_research: text(body.competitor_research, 4000), keyword_research: text(body.keyword_research, 4000), business_goals: text(body.business_goals, 4000), lead_target: leadTarget, revenue_target: revenueTarget, planning_cycle: planningCycle, channel_objectives_json: JSON.stringify(channelObjectives), owner_id: Number(user.id), created_by: Number(user.id), created_at: now, updated_at: now };
  db.prepare(`INSERT INTO marketing_work_plans (id,title,status,start_date,end_date,product_category,industries,target_audience,geography,competitor_research,keyword_research,business_goals,lead_target,revenue_target,planning_cycle,channel_objectives_json,owner_id,created_by,created_at,updated_at)
    VALUES (@id,@title,@status,@start_date,@end_date,@product_category,@industries,@target_audience,@geography,@competitor_research,@keyword_research,@business_goals,@lead_target,@revenue_target,@planning_cycle,@channel_objectives_json,@owner_id,@created_by,@created_at,@updated_at)`).run(row);
  auditRow(user, 'marketing_plan_created', 'marketing_work_plan', id, { title, start_date: start, end_date: end, planning_cycle: planningCycle, channel_objectives: channelObjectives });
  return { id, title, status: 'draft' };
}

function updatePlan(user, id, body = {}) {
  guard(user, 'E'); assertManager(user); const old = requirePlan(user, id);
  const allowedStatus = ['draft', 'active', 'paused', 'completed'];
  const status = body.status == null ? old.status : text(body.status, 20);
  if (!allowedStatus.includes(status)) fail(400, 'Choose draft, active, paused, or completed');
  const title = body.title == null ? old.title : text(body.title, 180);
  const start = body.start_date == null ? old.start_date : text(body.start_date, 10);
  const end = body.end_date == null ? old.end_date : text(body.end_date, 10);
  if (title.length < 3 || !isDate(start) || !isDate(end) || end < start) fail(400, 'Check the plan name and date range');
  const planningCycle = body.planning_cycle == null ? old.planning_cycle : text(body.planning_cycle,20);
  if (!PLANNING_CYCLES.includes(planningCycle)) fail(400,'Choose an annual, quarterly, or monthly planning cycle');
  const channelObjectives = body.channel_objectives == null ? (()=>{try{return normalizeObjectives(JSON.parse(old.channel_objectives_json||'{}'));}catch(_){return {};}})() : normalizeObjectives(body.channel_objectives);
  const cols = ['product_category','industries','target_audience','geography','competitor_research','keyword_research','business_goals'];
  const extra = Object.fromEntries(cols.map((k) => [k, body[k] == null ? old[k] : text(body[k], 4000)]));
  const now = Date.now();
  db.prepare(`UPDATE marketing_work_plans SET title=?, status=?, start_date=?, end_date=?, product_category=?, industries=?, target_audience=?, geography=?, competitor_research=?, keyword_research=?, business_goals=?, lead_target=?, revenue_target=?, planning_cycle=?, channel_objectives_json=?, updated_at=? WHERE id=?`)
    .run(title,status,start,end,extra.product_category,extra.industries,extra.target_audience,extra.geography,extra.competitor_research,extra.keyword_research,extra.business_goals,
      body.lead_target == null ? old.lead_target : (body.lead_target === '' ? null : Math.round(amount(body.lead_target,'Lead target'))),
      body.revenue_target == null ? old.revenue_target : (body.revenue_target === '' ? null : amount(body.revenue_target,'Revenue target')),planningCycle,JSON.stringify(channelObjectives),now,old.id);
  auditRow(user, 'marketing_plan_updated', 'marketing_work_plan', id, { previous_status: old.status, status, previous_title: old.title, title });
  return { id, status, title };
}

function createWorkItem(user, planId, body = {}) {
  guard(user, 'C'); assertManager(user); const p = requirePlan(user, planId);
  const title = text(body.title, 180); const channel = validChannel(body.channel); const type = text(body.work_type || 'other', 30);
  if (title.length < 3 || !WORK_TYPES.includes(type)) fail(400, 'Enter a task title and valid work type');
  const due = text(body.due_date, 10); if (due && !isDate(due)) fail(400, 'Enter a valid due date');
  const priority = text(body.priority || 'medium', 20); if (!PRIORITIES.includes(priority)) fail(400, 'Choose a valid priority');
  const owner = body.owner_id ? db.prepare("SELECT id,designation FROM users WHERE id=? AND is_active=1 AND tier IN ('marketing_manager','sub_marketer')").get(Number(body.owner_id)) : null;
  if (body.owner_id && !owner) fail(400, 'Choose an active marketing team member');
  if (owner) require('./marketing-specialties').assertCanTakeWork(owner, channel, type);
  const campaignId=text(body.campaign_id,40)||null;
  if(campaignId && !require('../services/marketing-desk').desk(user).campaigns.some((c)=>String(c.id)===campaignId)) fail(404,'Campaign not found or outside your access scope');
  const checklist = normalizeChecklist(body.checklist, channel);
  const id = next('marketing_plan_work_items','MWI-'); const now = Date.now();
  db.prepare(`INSERT INTO marketing_plan_work_items (id,plan_id,campaign_id,channel,work_type,title,brief,checklist_json,owner_id,due_date,priority,status,source_url,evidence_url,created_by,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,'planned',?,?,?,?,?)`).run(id,p.id,campaignId,channel,type,title,text(body.brief,4000),JSON.stringify(checklist),owner ? owner.id : null,due || null,priority,safeUrl(body.source_url,'source URL'),safeUrl(body.evidence_url,'evidence URL'),user.id,now,now);
  if(campaignId) db.prepare('INSERT OR IGNORE INTO marketing_plan_campaigns (plan_id,campaign_id,linked_by,linked_at) VALUES (?,?,?,?)').run(p.id,campaignId,user.id,now);
  auditRow(user, 'marketing_work_item_created', 'marketing_plan_work_item', id, { plan_id:p.id, owner_id: owner?.id || null, channel, due_date: due || null });
  return { id, plan_id:p.id, status:'planned' };
}

function updateWorkItem(user, id, body = {}) {
  guard(user, 'E'); const old = requireItem(user,id); const own = !manager(user);
  const status = body.status == null ? old.status : validStatus(text(body.status,20));
  if (own && body.status != null && !['in_progress','in_review','done','blocked'].includes(status)) fail(403, 'You cannot set this work status');
  const allowed = ['planned','in_progress','in_review','done','blocked','cancelled'];
  if (!allowed.includes(status)) fail(400, 'Choose a valid work status');
  const now = Date.now(); const evidence = body.evidence_url == null ? old.evidence_url : safeUrl(body.evidence_url,'evidence URL');
  const brief = !own && body.brief != null ? text(body.brief,4000) : old.brief;
  const ownerId = !own && body.owner_id !== undefined ? (body.owner_id ? Number(body.owner_id) : null) : old.owner_id;
  const checklistJson = body.checklist == null ? old.checklist_json : JSON.stringify(normalizeChecklist(body.checklist,old.channel,false));
  if (!own && ownerId) {
    const owner=db.prepare("SELECT id,designation FROM users WHERE id=? AND is_active=1 AND tier IN ('marketing_manager','sub_marketer')").get(ownerId);
    if (!owner) fail(400,'Choose an active marketing team member');
    require('./marketing-specialties').assertCanTakeWork(owner,old.channel,old.work_type);
  }
  db.prepare('UPDATE marketing_plan_work_items SET status=?, evidence_url=?, brief=?, owner_id=?, checklist_json=?, updated_at=?, completed_at=? WHERE id=?').run(status,evidence || null,brief,ownerId,checklistJson,now,status === 'done' ? now : (old.status === 'done' ? old.completed_at : null),old.id);
  auditRow(user,'marketing_work_item_updated','marketing_plan_work_item',id,{previous_status:old.status,status,previous_owner:old.owner_id,owner_id:ownerId,checklist_updated:body.checklist != null});
  // 5 Dec 2026 (Claude, image gap check): a repeating task creates its next one when it is done (services/marketing-team.js).
  let next_item_id=null; if(status==='done'&&old.status!=='done'){try{next_item_id=require('./marketing-team').onWorkItemDone(user,old.id);}catch(e){console.error('[marketing repeat]',e.message);}}
  return {id,status,next_item_id};
}

function saveMetrics(user, id, body = {}) {
  guard(user, 'E'); const item = requireItem(user,id); const date = text(body.metric_date,10);
  if (!isDate(date)) fail(400,'Enter a valid date for the metrics');
  const now=Date.now(); const old=db.prepare('SELECT * FROM marketing_plan_metrics WHERE work_item_id=? AND metric_date=?').get(item.id,date);
  if (!manager(user) && body.spend != null && num(body.spend) > 0) fail(403,'Only Marketing Managers can enter spend figures');
  if (item.campaign_id && body.spend != null && num(body.spend)>0) fail(400,'Log spend on the linked campaign so it stays within its approved campaign and channel budgets');
  const fields = ['impressions','clicks','leads','conversions','spend']; const values = fields.map((k) => k === 'spend' && !manager(user) ? num(old?.spend) : amount(body[k] == null ? (old?.[k] || 0) : body[k], k));
  let allocation = null, spendBefore = 0;
  if (manager(user) && values[4] > 0) {
    allocation = requireApprovedAllocation(item.plan_id,item.channel,date.slice(0,7));
    spendBefore = allocationActual(item.plan_id,item.channel,date.slice(0,7)) - num(old?.spend);
    if (spendBefore + values[4] > Number(allocation.approved_amount) + 0.005) fail(409,'This daily spend would exceed the approved monthly channel allocation');
  }
  const previousCustom = (()=>{try{return JSON.parse(old?.metrics_json||'{}');}catch(_){return {};}})();
  const channelMetrics = { ...previousCustom, ...validateChannelMetrics(item.channel, body.channel_metrics) };
  db.prepare(`INSERT INTO marketing_plan_metrics (work_item_id,metric_date,impressions,clicks,leads,conversions,spend,metrics_json,notes,entered_by,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(work_item_id,metric_date) DO UPDATE SET impressions=excluded.impressions, clicks=excluded.clicks, leads=excluded.leads, conversions=excluded.conversions, spend=excluded.spend, metrics_json=excluded.metrics_json, notes=excluded.notes, entered_by=excluded.entered_by, updated_at=excluded.updated_at`)
    .run(item.id,date,...values,JSON.stringify(channelMetrics),text(body.notes,1000),user.id,old?.created_at || now,now);
  auditRow(user,'marketing_daily_metrics_saved','marketing_plan_metrics',`${item.id}:${date}`,{previous:old ? Object.fromEntries(fields.map((k)=>[k,num(old[k])])) : null,current:Object.fromEntries(fields.map((k,i)=>[k,values[i]])),channel_metrics:channelMetrics});
  if (allocation) notifyAllocationThreshold(allocation,spendBefore,spendBefore+values[4]);
  return {work_item_id:item.id,metric_date:date};
}

function requestBudget(user, planId, body = {}) {
  guard(user,'C'); assertManager(user); if (user.tier === 'super_admin' || user.role === 'admin') fail(403,'Super Admin decides budget requests and cannot request their own approval'); const p=requirePlan(user,planId); const month=text(body.budget_month,7); const channel=validChannel(body.channel);
  if (!isMonth(month)) fail(400,'Choose a budget month');
  const planned=amount(body.planned_amount,'Planned budget'); const reason=text(body.request_reason,1000);
  if (!(planned>0) || reason.length<5) fail(400,'Enter a positive budget and a reason');
  const old=db.prepare('SELECT * FROM marketing_budget_allocations WHERE plan_id=? AND budget_month=? AND channel=?').get(p.id,month,channel);
  if (old && old.status==='approved') fail(409,'An approved allocation cannot be overwritten; request a separate revision');
  const now=Date.now(); const id=old?.id || next('marketing_budget_allocations','MBA-');
  if (old) db.prepare("UPDATE marketing_budget_allocations SET planned_amount=?,status='requested',approved_amount=NULL,request_reason=?,decision_reason=NULL,requested_by=?,decided_by=NULL,decided_at=NULL,updated_at=? WHERE id=?").run(planned,reason,user.id,now,id);
  else db.prepare("INSERT INTO marketing_budget_allocations (id,plan_id,budget_month,channel,planned_amount,status,request_reason,requested_by,created_at,updated_at) VALUES (?,?,?, ?,?,'requested',?,?,?,?)").run(id,p.id,month,channel,planned,reason,user.id,now,now);
  auditRow(user,'marketing_budget_requested','marketing_budget_allocation',id,{plan_id:p.id,month,channel,planned_amount:planned,reason});
  return {id,status:'requested'};
}

function decideBudget(user,id,body={}) {
  guard(user,'A'); if (user.tier!=='super_admin' && user.role!=='admin') fail(403,'Only Super Admin can approve a marketing budget');
  const old=db.prepare('SELECT * FROM marketing_budget_allocations WHERE id=?').get(String(id||'')); if (!old) fail(404,'Budget request not found');
  if (old.status!=='requested') fail(409,'This budget request has already been decided');
  const decision=text(body.decision,20); if (!['approved','rejected'].includes(decision)) fail(400,'Choose approve or reject');
  const reason=text(body.reason,1000); if (decision==='rejected' && reason.length<5) fail(400,'Give a reason for rejecting the budget');
  const approved=decision==='approved' ? amount(body.approved_amount == null ? old.planned_amount : body.approved_amount,'Approved budget') : null;
  if (decision==='approved' && !(approved>0)) fail(400,'Approved budget must be positive');
  const now=Date.now(); db.prepare('UPDATE marketing_budget_allocations SET status=?,approved_amount=?,decision_reason=?,decided_by=?,decided_at=?,updated_at=? WHERE id=?').run(decision,approved,reason || 'Approved',user.id,now,now,old.id);
  auditRow(user,`marketing_budget_${decision}`,'marketing_budget_allocation',id,{previous_status:old.status,status:decision,approved_amount:approved,reason});
  return {id,status:decision,approved_amount:approved};
}

function addCost(user,planId,body={}) {
  guard(user,'E'); assertManager(user); const p=requirePlan(user,planId); const month=text(body.budget_month,7),channel=validChannel(body.channel),type=text(body.cost_type,20);
  if (!isMonth(month) || !COST_TYPES.includes(type)) fail(400,'Choose a valid month and cost type');
  const value=amount(body.amount,'Cost'); if (!(value>0)) fail(400,'Enter a positive cost');
  const reason=text(body.notes,1000); if (reason.length<3) fail(400,'Add a short note for this cost');
  const allocation=requireApprovedAllocation(p.id,channel,month);
  const gst=amount(body.gst_amount == null || body.gst_amount === '' ? 0 : body.gst_amount,'GST');
  const before=allocationActual(p.id,channel,month);
  if (before+value+gst > Number(allocation.approved_amount)+0.005) fail(409,`This cost would exceed the approved allocation of ₹${num(allocation.approved_amount).toLocaleString('en-IN')}`);
  const id=next('marketing_plan_costs','MPC-'),now=Date.now();
  // 13 Dec 2026 (spec 2.15): marketing records the invoice; only Accounts / the Super Admin mark it paid
  // (services/marketing-hub-campaigns.js setCostPayment). A marketing user's cost is always saved unpaid.
  const mayMarkPaid=user && (user.role==='admin'||user.tier==='super_admin'||user.tier==='accounts');
  if (!mayMarkPaid && (body.payment_status==='paid'||body.paid_date)) fail(403,'Only Accounts marks a marketing invoice as paid. Save it unpaid; Accounts updates the payment.');
  const paymentStatus=text(body.payment_status || (body.paid_date?'paid':'unpaid'),20);
  if (!['unpaid','paid'].includes(paymentStatus)) fail(400,'Choose unpaid or paid');
  const paidDate=body.paid_date ? text(body.paid_date,10) : null;
  if (paidDate && !isDate(paidDate)) fail(400,'Enter a valid paid date');
  if (paymentStatus==='paid' && !paidDate) fail(400,'Enter the paid date for a paid cost');
  db.prepare('INSERT INTO marketing_plan_costs (id,plan_id,budget_month,channel,cost_type,amount,gst_amount,invoice_ref,paid_date,notes,entered_by,created_at,payment_status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id,p.id,month,channel,type,value,gst,text(body.invoice_ref,120)||null,paidDate,reason,user.id,now,paymentStatus);
  auditRow(user,'marketing_cost_recorded','marketing_plan_cost',id,{plan_id:p.id,month,channel,cost_type:type,amount:value,gst_amount:gst,payment_status:paymentStatus,invoice_ref:text(body.invoice_ref,120)||null});
  notifyAllocationThreshold(allocation,before,before+value+gst);
  return {id,amount:value,gst_amount:gst,payment_status:paymentStatus};
}

function requestBudgetRevision(user,id,body={}) {
  guard(user,'C'); assertManager(user);
  if (user.tier==='super_admin' || user.role==='admin') fail(403,'Super Admin cannot request approval for their own budget change');
  const allocation=db.prepare('SELECT * FROM marketing_budget_allocations WHERE id=?').get(String(id||''));
  if (!allocation || !requirePlan(user,allocation.plan_id)) fail(404,'Approved allocation not found');
  if (allocation.status!=='approved') fail(409,'Only an approved allocation can be increased');
  const existing=db.prepare("SELECT id FROM marketing_budget_revisions WHERE allocation_id=? AND status='requested'").get(allocation.id);
  if (existing) fail(409,'A budget increase request is already waiting for a decision');
  const requested=amount(body.requested_amount,'Requested increase'),reason=text(body.reason,1000);
  if (!(requested>0) || reason.length<5) fail(400,'Enter a positive increase and explain why it is needed');
  const revisionId=next('marketing_budget_revisions','MBR-'),now=Date.now();
  db.prepare("INSERT INTO marketing_budget_revisions (id,allocation_id,requested_amount,status,reason,requested_by,created_at,updated_at) VALUES (?,?,?,'requested',?,?,?,?)").run(revisionId,allocation.id,requested,reason,user.id,now,now);
  auditRow(user,'marketing_budget_increase_requested','marketing_budget_revision',revisionId,{allocation_id:allocation.id,requested_amount:requested,reason});
  return {id:revisionId,status:'requested'};
}

function decideBudgetRevision(user,id,body={}) {
  guard(user,'A'); if (user.tier!=='super_admin' && user.role!=='admin') fail(403,'Only Super Admin can approve a marketing budget increase');
  const revision=db.prepare('SELECT * FROM marketing_budget_revisions WHERE id=?').get(String(id||''));
  if (!revision) fail(404,'Budget increase request not found');
  if (revision.status!=='requested') fail(409,'This budget increase has already been decided');
  if (Number(revision.requested_by)===Number(user.id)) fail(403,'You cannot approve your own budget request');
  const decision=text(body.decision,20); if (!['approved','rejected'].includes(decision)) fail(400,'Choose approve or reject');
  const reason=text(body.reason,1000); if (decision==='rejected' && reason.length<5) fail(400,'Give a reason for rejecting the budget increase');
  const approved=decision==='approved'?amount(body.approved_amount==null?revision.requested_amount:body.approved_amount,'Approved increase'):null;
  if (decision==='approved' && !(approved>0)) fail(400,'Approved increase must be positive');
  const now=Date.now();
  const tx=db.transaction(()=>{
    db.prepare('UPDATE marketing_budget_revisions SET status=?,approved_amount=?,decision_reason=?,decided_by=?,decided_at=?,updated_at=? WHERE id=?').run(decision,approved,reason||'Approved',user.id,now,now,revision.id);
    if (decision==='approved') db.prepare('UPDATE marketing_budget_allocations SET approved_amount=approved_amount+?,updated_at=? WHERE id=?').run(approved,now,revision.allocation_id);
  });
  tx(); auditRow(user,`marketing_budget_increase_${decision}`,'marketing_budget_revision',revision.id,{allocation_id:revision.allocation_id,approved_amount:approved,reason});
  return {id:revision.id,status:decision,approved_amount:approved};
}

function createOptimization(user,planId,body={}) {
  guard(user,'C'); assertManager(user); const p=requirePlan(user,planId); const title=text(body.title,180), type=text(body.action_type,30), reviewDate=text(body.review_date,10);
  if (title.length<3 || !OPT_TYPES.includes(type) || !isDate(reviewDate)) fail(400,'Enter a title, action type, and review date');
  const due=text(body.due_date,10); if (due && !isDate(due)) fail(400,'Enter a valid due date');
  const owner=body.owner_id ? db.prepare("SELECT id FROM users WHERE id=? AND is_active=1 AND tier IN ('marketing_manager','sub_marketer')").get(Number(body.owner_id)) : null;
  if (body.owner_id && !owner) fail(400,'Choose an active marketing team member');
  const id=next('marketing_optimization_reviews','MOR-'),now=Date.now();
  db.prepare(`INSERT INTO marketing_optimization_reviews (id,plan_id,campaign_id,review_period,review_date,action_type,title,hypothesis,owner_id,due_date,status,created_by,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,'planned',?,?,?)`).run(id,p.id,text(body.campaign_id,40)||null,text(body.review_period,20)||'weekly',reviewDate,type,title,text(body.hypothesis,2000),owner?.id||null,due||null,user.id,now,now);
  auditRow(user,'marketing_optimization_created','marketing_optimization_review',id,{plan_id:p.id,action_type:type,owner_id:owner?.id||null,due_date:due||null});
  return {id,status:'planned'};
}

function updateOptimization(user,id,body={}) {
  guard(user,'E'); const row=db.prepare('SELECT * FROM marketing_optimization_reviews WHERE id=?').get(String(id||''));
  if (!row || !canSeePlan(user,plan(row.plan_id))) fail(404,'Optimization review not found');
  if (!manager(user) && Number(row.owner_id)!==Number(user.id)) fail(403,'This review is assigned to another person');
  const status=text(body.status == null ? row.status : body.status,20); if (!['planned','in_progress','done','blocked','cancelled'].includes(status)) fail(400,'Choose a valid review status');
  const result=body.result == null ? row.result : text(body.result,4000); const decision=body.decision == null ? row.decision : text(body.decision,2000);
  const now=Date.now(); db.prepare('UPDATE marketing_optimization_reviews SET status=?,result=?,decision=?,updated_at=? WHERE id=?').run(status,result,decision,now,row.id);
  auditRow(user,'marketing_optimization_updated','marketing_optimization_review',id,{previous_status:row.status,status}); return {id,status};
}

function linkCampaign(user,planId,campaignId) {
  guard(user,'E'); assertManager(user); const p=requirePlan(user,planId); const c=db.prepare('SELECT * FROM marketing_campaigns WHERE id=?').get(String(campaignId||''));
  if (!c || !require('../routes/marketing').campaignVisible(c,user)) fail(404,'Campaign not found');
  const now=Date.now(); db.prepare('INSERT OR IGNORE INTO marketing_plan_campaigns (plan_id,campaign_id,linked_by,linked_at) VALUES (?,?,?,?)').run(p.id,c.id,user.id,now);
  auditRow(user,'marketing_campaign_linked','marketing_campaign',c.id,{plan_id:p.id}); return {plan_id:p.id,campaign_id:c.id};
}

function reports(user) {
  const data=list(user); const byChannel=new Map(CHANNELS.map((x)=>[x,{channel:x,work:0,done:0,leads:0,clicks:0,impressions:0,conversions:0,spend:0,custom_metrics:{}}]));
  for (const w of data.items) { const x=byChannel.get(w.channel); if (x) { x.work++; if (w.status==='done') x.done++; } }
  for (const m of data.metrics) {
    const w=data.items.find((i)=>i.id===m.work_item_id); if (!w) continue; const x=byChannel.get(w.channel); if (!x) continue;
    for (const k of ['leads','clicks','impressions','conversions']) x[k]+=num(m[k]); if (data.financial) x.spend+=num(m.spend);
    for(const [key,value] of Object.entries(m.channel_metrics||{})){
      const def=(METRIC_FIELDS[w.channel]||[]).find((f)=>f[0]===key); if(!def) continue;
      const current=x.custom_metrics[key]||{value:0,count:0,type:def[2],label:def[1]};
      if(def[2]==='number'){current.value+=num(value);current.count++;}
      else {current.value=value;current.count=1;}
      x.custom_metrics[key]=current;
    }
  }
  for(const x of byChannel.values()) for(const [key,metric] of Object.entries(x.custom_metrics)) if(metric.type==='number' && (key.endsWith('_pct')||['quality_score','page_speed_score','page_health_score','brand_consistency_score','average_view_duration_minutes','inbox_response_minutes','frequency'].includes(key))) metric.value=metric.count?roundMoney(metric.value/metric.count):0;
  const pids=new Set(data.plans.map((p)=>p.id));
  const desk = require('../services/marketing-desk').desk(user);
  const campaignRows=pids.size?db.prepare(`SELECT pc.plan_id,c.* FROM marketing_plan_campaigns pc JOIN marketing_campaigns c ON c.id=pc.campaign_id WHERE pc.plan_id IN (${[...pids].map(()=>'?').join(',')})`).all(...pids):[];
  const visibleCampaignIds = new Set((desk.campaigns || []).map((c) => String(c.id)));
  const campaignStats=new Map((desk.campaigns||[]).map((c)=>[String(c.id),c]));
  const campaignIdsByPlan = new Map();
  for (const c of campaignRows) { if (!campaignIdsByPlan.has(c.plan_id)) campaignIdsByPlan.set(c.plan_id, new Set()); campaignIdsByPlan.get(c.plan_id).add(String(c.id)); }
  const leads = data.plans.map((p) => {
    const ids = campaignIdsByPlan.get(p.id) || new Set();
    const visibleLeads = (desk.leads || []).filter((l) => ids.has(String(l.campaign_id)));
    const stats=[...ids].map((id)=>campaignStats.get(id)).filter(Boolean);
    const row={ id:p.id,title:p.title,leads:visibleLeads.length,qualified:visibleLeads.filter((l)=>['contacted','quoted','won'].includes(l.status)).length,
      quotations:stats.reduce((s,c)=>s+(Number(c.quotations)||0),0),confirmed_orders:stats.reduce((s,c)=>s+(Number(c.confirmed_orders)||0),0),lead_target:p.lead_target||null };
    if(data.financial){
      const manualSpend=data.metrics.filter((m)=>{const item=data.items.find((i)=>i.id===m.work_item_id);return item&&item.plan_id===p.id&&!item.campaign_id;}).reduce((s,m)=>s+num(m.spend),0);
      const vendorSpend=data.costs.filter((c)=>c.plan_id===p.id).reduce((s,c)=>s+num(c.amount)+num(c.gst_amount),0);
      row.lead_target_pct=row.lead_target?roundMoney(row.leads/row.lead_target*100):null;row.revenue_target=p.revenue_target||null;row.revenue=stats.reduce((s,c)=>s+(Number(c.won_value)||0),0);row.spend=roundMoney(stats.reduce((s,c)=>s+(Number(c.spent)||0),0)+manualSpend+vendorSpend);row.roas=row.spend?roundMoney(row.revenue/row.spend):null;row.roi=row.spend?roundMoney((row.revenue-row.spend)/row.spend*100):null;
    }
    return row;
  });
  const content = desk.content || [];
  const contentIds = content.map((x) => x.id);
  const contentRows = contentIds.length ? db.prepare(`SELECT id, scheduled_at, submitted_at, reviewed_at, published_at FROM marketing_content_calendar WHERE id IN (${contentIds.map(() => '?').join(',')})`).all(...contentIds) : [];
  const published = contentRows.filter((x) => x.published_at != null);
  const reviewed = contentRows.filter((x) => x.submitted_at != null && x.reviewed_at != null);
  const publishedContentIds=content.filter((x)=>x.status==='published').map((x)=>String(x.id));
  const performanceRows=publishedContentIds.length?db.prepare(`SELECT p.content_id,p.reach,p.impressions,p.views,p.clicks,p.engagements,p.leads,p.conversions,p.watch_time_minutes,c.title,c.channel FROM marketing_content_performance p JOIN marketing_content_calendar c ON c.id=p.content_id WHERE c.status='published' AND p.content_id IN (${publishedContentIds.map(()=>'?').join(',')})`).all(...publishedContentIds):[];
  const performanceByContent=new Map();
  for(const row of performanceRows){
    const x=performanceByContent.get(String(row.content_id))||{id:row.content_id,title:row.title,channel:row.channel,reach:0,impressions:0,views:0,clicks:0,engagements:0,leads:0,conversions:0,watch_time_minutes:0};
    for(const key of ['reach','impressions','views','clicks','engagements','leads','conversions','watch_time_minutes'])x[key]+=num(row[key]);
    performanceByContent.set(String(row.content_id),x);
  }
  const contentPerformance=[...performanceByContent.values()];
  const rankedContent=contentPerformance.map((x)=>{const base=Number(x.reach)||Number(x.impressions)||0;return {...x,engagement_rate:base?roundMoney(Number(x.engagements||0)/base*100):null};})
    .filter((x)=>x.engagement_rate!==null).sort((a,b)=>b.engagement_rate-a.engagement_rate||b.engagements-a.engagements);
  const contentMetrics = {
    planned: content.length,
    published: published.length,
    on_time: published.filter((x) => Number(x.published_at) <= Date.parse(x.scheduled_at)).length,
    approval_turnaround_hours: reviewed.length ? roundMoney(reviewed.reduce((s, x) => s + Math.max(0, Number(x.reviewed_at) - Number(x.submitted_at)), 0) / reviewed.length / 3600000) : null,
    results_recorded:contentPerformance.length,
    measurement_entries:performanceRows.length,
    reach:contentPerformance.reduce((s,x)=>s+num(x.reach),0),
    views:contentPerformance.reduce((s,x)=>s+num(x.views),0),
    clicks:contentPerformance.reduce((s,x)=>s+num(x.clicks),0),
    engagements:contentPerformance.reduce((s,x)=>s+num(x.engagements),0),
    leads:contentPerformance.reduce((s,x)=>s+num(x.leads),0),
    conversions:contentPerformance.reduce((s,x)=>s+num(x.conversions),0),
    watch_time_minutes:roundMoney(contentPerformance.reduce((s,x)=>s+num(x.watch_time_minutes),0)),
  };
  const uniqueCampaignRows=[...new Map(campaignRows.map((c)=>[String(c.id),c])).values()];
  const safeCampaigns = uniqueCampaignRows.filter((c)=>visibleCampaignIds.has(String(c.id))).map((c)=>{
    const stats=campaignStats.get(String(c.id))||{};
    const row=data.financial?{...c,leads:num(stats.leads),qualified:num(stats.qualified),quotations:num(stats.quotations),quotation_value:num(stats.quotation_value),confirmed_orders:num(stats.confirmed_orders),spent:num(stats.spent),won_value:num(stats.won_value),utilisation:Number(c.approved_budget)?Math.round(num(stats.spent)/Number(c.approved_budget)*100):null,roas:stats.roas,roi:stats.roi}
      :{id:c.id,title:c.title,channel:c.channel,status:c.status,leads:num(stats.leads),qualified:num(stats.qualified),confirmed_orders:num(stats.confirmed_orders)};
    if (data.financial) {
      const start=Date.parse(`${c.start_date||''}T00:00:00`), end=Date.parse(`${c.end_date||''}T23:59:59`), now=Date.now();
      const duration=Number.isFinite(start)&&Number.isFinite(end)&&end>start?end-start:null;
      const elapsed=duration?Math.max(0,Math.min(duration,now-start)):null;
      const pace=elapsed>0?duration/elapsed:null;
      row.forecast_leads=pace==null?null:roundMoney(num(stats.leads)*pace);
      row.forecast_revenue=pace==null?null:roundMoney(num(stats.won_value)*pace);
      row.forecast_pipeline_value=pace==null?null:roundMoney(num(stats.quotation_value)*pace);
      row.forecast_spend=pace==null?null:roundMoney(num(stats.spent)*pace);
      row.lead_variance=c.expected_leads==null||row.forecast_leads==null?null:roundMoney(row.forecast_leads-num(c.expected_leads));
      row.pipeline_variance=c.expected_revenue==null||row.forecast_pipeline_value==null?null:roundMoney(row.forecast_pipeline_value-num(c.expected_revenue));
      row.spend_variance=c.approved_budget==null||row.forecast_spend==null?null:roundMoney(Number(c.approved_budget)-row.forecast_spend);
    }
    return row;
  });
  if(data.financial){
    const primary=(channel)=>PRIMARY_CHANNELS.find((x)=>(CAMPAIGN_CHANNEL_ALIASES[x]||[x]).includes(channel));
    const campaignsSeen=new Set();
    for(const c of campaignRows){
      if(campaignsSeen.has(String(c.id))) continue; campaignsSeen.add(String(c.id));
      const channel=primary(c.channel),row=channel&&byChannel.get(channel),stats=campaignStats.get(String(c.id));
      if(row&&stats) row.spend+=num(stats.spent);
    }
    for(const cost of data.costs){const row=byChannel.get(primary(cost.channel)||cost.channel);if(row)row.spend+=num(cost.amount)+num(cost.gst_amount);}
  }
  for(const row of byChannel.values()) row.spend=roundMoney(row.spend);

  // CRM attribution uses its native lead, quotation, and confirmed-order records. The report is scoped
  // to the same marketing leads visible to this user; monetary totals follow the existing finance gate.
  const leadIds=(desk.leads||[]).map((l)=>String(l.id));
  const quoteCounts=new Map(), orderRows=new Map();
  if(leadIds.length){
    for(let offset=0;offset<leadIds.length;offset+=500){
      const batch=leadIds.slice(offset,offset+500),marks=batch.map(()=>'?').join(',');
      for(const r of db.prepare(`SELECT lead_id,COUNT(*) AS n FROM quotations WHERE lead_id IN (${marks}) GROUP BY lead_id`).all(...batch)) quoteCounts.set(String(r.lead_id),num(r.n));
      for(const r of db.prepare(`SELECT lead_id,COUNT(*) AS n,COALESCE(SUM(COALESCE(net_amount,amount)),0) AS revenue FROM orders WHERE confirmation_status='confirmed' AND lead_id IN (${marks}) GROUP BY lead_id`).all(...batch)) orderRows.set(String(r.lead_id),{count:num(r.n),revenue:num(r.revenue)});
    }
  }
  const funnelMap=new Map(), lostMap=new Map(), landingMap=new Map();
  for(const l of desk.leads||[]){
    const key=`${l.source||'Unknown source'}|${l.campaign||'Unattributed'}|${l.source_detail||''}`;
    const f=funnelMap.get(key)||{source:l.source||'Unknown source',campaign:l.campaign||'Unattributed',campaign_channel:l.campaign_channel||null,ad_or_utm_detail:l.source_detail||null,landing_page_url:l.landing_page_url||null,leads:0,qualified:0,quotations:0,confirmed_orders:0,response_hours_total:0,response_count:0,revenue:0};
    f.leads++; if(['contacted','quoted','won'].includes(String(l.status).toLowerCase()))f.qualified++;
    f.quotations+=quoteCounts.get(String(l.id))||0;
    const order=orderRows.get(String(l.id)); if(order){f.confirmed_orders+=order.count;f.revenue+=order.revenue;}
    if(l.hours_to_contact!=null){f.response_hours_total+=num(l.hours_to_contact);f.response_count++;}
    funnelMap.set(key,f);
    if(String(l.status).toLowerCase()==='lost'){
      const reason=(l.loss_reason||'Reason not recorded').trim();lostMap.set(reason,(lostMap.get(reason)||0)+1);
    }
    if(l.campaign&&l.landing_page_url){const k=`${l.campaign}|${l.landing_page_url}`;const x=landingMap.get(k)||{campaign:l.campaign,landing_page_url:l.landing_page_url,leads:0,qualified:0,quotations:0,confirmed_orders:0};x.leads++;if(['contacted','quoted','won'].includes(String(l.status).toLowerCase()))x.qualified++;x.quotations+=quoteCounts.get(String(l.id))||0;x.confirmed_orders+=(order?.count||0);landingMap.set(k,x);}
  }
  const attribution=[...funnelMap.values()].map((x)=>({...x,qualification_rate:x.leads?roundMoney(x.qualified/x.leads*100):0,lead_to_quotation_rate:x.leads?roundMoney(x.quotations/x.leads*100):0,average_response_hours:x.response_count?roundMoney(x.response_hours_total/x.response_count):null,revenue:data.financial?roundMoney(x.revenue):undefined}));
  const alerts=[]; const today=new Date().toISOString().slice(0,10);
  for(const c of safeCampaigns){
    if(c.status==='rejected')alerts.push({type:'rejected_campaign',severity:'attention',title:`Campaign rejected: ${c.title}`,detail:'Review the decision notes and revise or close the request.'});
    if(data.financial&&c.utilisation!=null&&c.utilisation>= (desk.budget_warn_pct||80)&&['approved','active'].includes(c.status))alerts.push({type:'budget_threshold',severity:'warning',title:`Budget threshold reached: ${c.title}`,detail:`${c.utilisation}% of the approved budget is used.`});
    if(data.financial&&c.expected_leads&&c.forecast_leads!=null&&c.forecast_leads<c.expected_leads&&c.status==='active')alerts.push({type:'low_leads',severity:'warning',title:`Lead target at risk: ${c.title}`,detail:`Run-rate forecast ${c.forecast_leads} vs target ${c.expected_leads}.`});
  }
  for(const c of content){if(c.status!=='published'&&c.status!=='rejected'&&c.status!=='cancelled'&&String(c.scheduled_at||'').slice(0,10)<today)alerts.push({type:'overdue_content',severity:'warning',title:`Content overdue: ${c.title}`,detail:`Scheduled ${String(c.scheduled_at).slice(0,10)}; current status ${c.status}.`});}
  const latestMetric=new Map();
  for(const m of data.metrics){const old=latestMetric.get(String(m.work_item_id));if(!old||String(m.metric_date)>String(old.metric_date))latestMetric.set(String(m.work_item_id),m);}
  for(const w of data.items){
    if(w.due_date&&w.due_date<today&&!['done','cancelled'].includes(w.status))alerts.push({type:'overdue_task',severity:'warning',title:`Work overdue: ${w.title}`,detail:`Due ${w.due_date}; assigned to ${w.owner||'unassigned'}.`});
    const m=latestMetric.get(String(w.id));if(!m)continue;const status=m.channel_metrics?.tracking_status;
    if(status==='Failed'||status==='Needs attention')alerts.push({type:'tracking_health',severity:status==='Failed'?'critical':'attention',title:`Tracking ${status==='Failed'?'failure':'check'}: ${w.title}`,detail:`${w.channel} · measurement date ${m.metric_date}.`});
    const uptime=Number(m.channel_metrics?.uptime_pct);if(w.channel==='Website Maintenance & CRO'&&Number.isFinite(uptime)&&uptime<100)alerts.push({type:'website_uptime',severity:uptime<99?'critical':'warning',title:'Website uptime below 100%',detail:`Reported uptime ${uptime}% on ${m.metric_date}.`});
  }
  const reports={financial:data.financial,kpis:data.kpis,channels:[...byChannel.values()],plans:leads,campaigns:safeCampaigns,content,content_metrics:contentMetrics,top_content:rankedContent.slice(0,5),bottom_content:rankedContent.slice(-5).reverse(),attribution,landing_pages:[...landingMap.values()],lost_reasons:[...lostMap.entries()].map(([reason,count])=>({reason,count})),alerts,forecast_basis:'Straight-line run rate from campaign actuals over elapsed campaign days; shown only to Marketing Manager / Super Admin. It is an estimate, not a platform forecast.'};
  return reports;
}

module.exports = { allocationActual, ensureSchema, list, reports, createPlan, updatePlan, createWorkItem, updateWorkItem, saveMetrics, requestBudget, decideBudget, requestBudgetRevision, decideBudgetRevision, addCost, createOptimization, updateOptimization, linkCampaign, checkCampaignSpend, notifyCampaignAllocationSpend, CHANNELS, WORK_TYPES, STATUSES, PRIORITIES, COST_TYPES, OPT_TYPES, PRIMARY_CHANNELS, CHECKLIST_TEMPLATES, METRIC_FIELDS };
