'use strict';

/**
 * Marketing panels (24 Oct 2026): Digital Marketing Manager (spec 2.15) and Digital Marketing Executive / Sub Marketer
 * (spec 2.16). Read model over the existing campaigns (marketing_campaigns, spend logs), the content calendar and the
 * enquiries attributed to campaigns (leads.campaign_id), plus two writes the specs need:
 *   - assign work: the manager creates a content brief owned by an executive, with themselves as reviewer;
 *   - lead quality: marketing flags an enquiry as good, poor quality or duplicate (marketing_lead_quality), with a note.
 * Everything else (campaign request / decision / launch / spend / complete, content submit / review / publish) uses
 * /api/marketing, whose rules stay in force: no approving your own content, no publishing before approval, no spend
 * before approval or beyond the approved budget.
 *
 * Restrictions: no quotation margin, receivable or customer document is read. The manager sees campaign spend, cost per
 * lead and the order value won from campaign enquiries (ROI); the executive sees no financial figure at all.
 */

const db = require('../db');

const DAY = 86400000;
const MANAGER_TIERS = ['marketing_manager', 'super_admin'];
const PANEL_TIERS = ['marketing_manager', 'sub_marketer', 'super_admin','sales_manager','management_viewer'];
const QUALITY = { good: 'Good lead', poor: 'Poor quality', duplicate: 'Duplicate' };
const DIGITAL_SOURCES = ['Website', 'IndiaMART', 'JustDial', 'TradeIndia', 'Facebook', 'Instagram', 'Google Ads', 'LinkedIn', 'YouTube', 'WhatsApp', 'Social Media'];
const fail = (status, message) => { const e = new Error(message); e.status = status; throw e; };
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const txt = (v, max = 500) => String(v == null ? '' : v).trim().slice(0, max);
const isManager = (u) => !!u && (MANAGER_TIERS.includes(u.tier) || u.role === 'admin');
const mayUse = (u) => !!u && (PANEL_TIERS.includes(u.tier) || u.role === 'admin');
const names = () => new Map(db.prepare('SELECT id, name FROM users').all().map((u) => [u.id, u.name]));
const audit = (user, action, type, id, details) => { try { require('../routes/audit-log').audit(user.id, action, type, id, details); } catch (_) { /* never blocks */ } };

let ready = false;
function ensureSchema() {
  if (ready) return;
  db.exec(`CREATE TABLE IF NOT EXISTS marketing_lead_quality (
    lead_id TEXT PRIMARY KEY, quality TEXT NOT NULL, note TEXT, flagged_by INTEGER NOT NULL, flagged_at INTEGER NOT NULL)`);
  db.exec(`CREATE TABLE IF NOT EXISTS marketing_content_performance (
    content_id TEXT NOT NULL, metric_date TEXT NOT NULL, reach INTEGER NOT NULL DEFAULT 0, impressions INTEGER NOT NULL DEFAULT 0,
    views INTEGER NOT NULL DEFAULT 0, clicks INTEGER NOT NULL DEFAULT 0, engagements INTEGER NOT NULL DEFAULT 0,
    leads INTEGER NOT NULL DEFAULT 0, conversions INTEGER NOT NULL DEFAULT 0, watch_time_minutes REAL NOT NULL DEFAULT 0,
    notes TEXT, updated_by INTEGER NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY(content_id,metric_date))`);
  ready = true;
}
function guard(user) { ensureSchema(); if (!mayUse(user)) fail(403, 'The Marketing panel is for the Digital Marketing team'); }

function campaigns(user) {
  const { campaignVisible } = require('../routes/marketing');
  const manager = isManager(user);
  const viewer = ['sales_manager','management_viewer'].includes(user.tier);
  const rows = db.prepare('SELECT * FROM marketing_campaigns ORDER BY created_at DESC').all().filter((c) => campaignVisible(c, user));
  const leadQ = db.prepare("SELECT l.id, l.status, q.quality FROM leads l LEFT JOIN marketing_lead_quality q ON q.lead_id = l.id WHERE l.campaign_id = ?");
  const quoteQ = db.prepare('SELECT amount,net_amount FROM quotations WHERE lead_id IN (SELECT id FROM leads WHERE campaign_id=?)');
  const wonQ = db.prepare("SELECT o.id, o.amount, o.net_amount FROM orders o JOIN leads l ON l.id = o.lead_id WHERE l.campaign_id = ? AND o.confirmation_status = 'confirmed'");
  const nm = names();
  return rows.map((c) => {
    const leads = leadQ.all(c.id);
    const confirmedOrders = wonQ.all(c.id);
    const quotations = quoteQ.all(c.id);
    const won = confirmedOrders.length;
    const base = {
      id: c.id, title: c.title, channel: c.channel, utm_campaign: c.utm_campaign || null, type: c.campaign_type, product: c.target_product, state: c.state || 'All India', status: c.status,
      start_date: c.start_date, end_date: c.end_date, requested_by_id: c.requested_by, requested_by: nm.get(c.requested_by) || null, decision_notes: c.decision_notes || null,
      leads: leads.length, qualified: leads.filter((l) => ['contacted', 'quoted', 'won'].includes(l.status)).length, quotations: quotations.length, won, confirmed_orders: won,
      poor: leads.filter((l) => l.quality === 'poor').length, duplicate: leads.filter((l) => l.quality === 'duplicate').length,
      expected_leads: c.expected_leads || null,
    };
    if (!manager) return base;
    const approved = c.approved_budget != null ? num(c.approved_budget) : null; const spent = num(c.actual_spend);
    const quotationValue=quotations.reduce((s,q)=>s+(num(q.net_amount)||num(q.amount)),0);
    const wonValue = confirmedOrders.reduce((s, o) => s + (num(o.net_amount) || num(o.amount)), 0);
    const qualified = base.qualified;
    return { ...base, expected_revenue:c.expected_revenue==null?null:num(c.expected_revenue), budget: c.budget != null ? num(c.budget) : null, approved_budget: approved, spent, utilisation: approved ? Math.round((spent / approved) * 100) : null,
      cost_per_lead: leads.length && spent ? Math.round(spent / leads.length) : null, cost_per_qualified_lead: qualified && spent ? Math.round(spent / qualified) : null,
      cost_per_acquisition: won ? Math.round(spent / won) : null, quotation_value:quotationValue, won_value: wonValue,
      roas: spent ? +(wonValue / spent).toFixed(2) : null, roi: spent ? Math.round(((wonValue - spent) / spent) * 100) : null };
  });
}

function content(user) {
  const { campaignVisible } = require('../routes/marketing');
  const specialties=require('./marketing-specialties');
  const manager = isManager(user), viewer=['sales_manager','management_viewer'].includes(user.tier); const nm = names();
  const rows = db.prepare(`SELECT c.*, m.title AS campaign_title, m.requested_by AS camp_req, m.state AS camp_state FROM marketing_content_calendar c LEFT JOIN marketing_campaigns m ON m.id = c.campaign_id ORDER BY c.scheduled_at`).all()
    .filter((c) => (Number(c.owner_id) === Number(user.id) || Number(c.reviewer_id) === Number(user.id) || ((manager||viewer) && (!c.campaign_id || campaignVisible({ id: c.campaign_id, requested_by: c.camp_req, state: c.camp_state, channel:c.channel }, user))))
      && (!specialties.isSpecialist(user) || specialties.canTakeWork(user,c.channel,specialties.contentWorkType(c.content_type))));
  const performanceById=rows.length?new Map(db.prepare(`SELECT p.content_id,p.metric_date,p.reach,p.impressions,p.views,p.clicks,p.engagements,p.leads,p.conversions,p.watch_time_minutes,p.notes,p.updated_by,p.updated_at FROM marketing_content_performance p WHERE p.content_id IN (${rows.map(()=>'?').join(',')}) AND p.metric_date=(SELECT MAX(p2.metric_date) FROM marketing_content_performance p2 WHERE p2.content_id=p.content_id)`).all(...rows.map((x)=>x.id)).map((x)=>[String(x.content_id),x])):new Map();
  return rows.map((c) => ({ id: c.id, title: c.title, channel: c.channel, type: c.content_type, brief: c.copy_text ? txt(c.copy_text, 300) : null, creative_url: c.creative_url || null, published_url: c.published_url || null, scheduled_at: c.scheduled_at, status: c.status,
    campaign: c.campaign_title || null, owner_id: c.owner_id, owner: nm.get(c.owner_id) || null, reviewer_id: c.reviewer_id, reviewer: nm.get(c.reviewer_id) || null, comments: c.review_comments || null,
    performance:performanceById.get(String(c.id))||null,
    mine: Number(c.owner_id) === Number(user.id), to_review: c.status === 'pending_approval' && Number(c.owner_id) !== Number(user.id) && manager && (!c.reviewer_id || Number(c.reviewer_id) === Number(user.id)) }));
}

function saveContentPerformance(user, contentId, body = {}) {
  guard(user);
  if(!require('../services/rbac-discount-engine').checkModulePermission(user,'digital_marketing','E')) fail(403,'Your role cannot record content results');
  const item=db.prepare('SELECT id,owner_id,status,channel,content_type FROM marketing_content_calendar WHERE id=?').get(String(contentId||''));
  if(!item)fail(404,'Content item not found');
  if(Number(item.owner_id)!==Number(user.id)&&!isManager(user))fail(403,'Only the content owner or Marketing Manager can record results');
  if(item.status!=='published')fail(409,'Record results after the content is published');
  const specialties=require('./marketing-specialties');
  specialties.assertCanTakeWork(user,item.channel,specialties.contentWorkType(item.content_type));
  const date=String(body.metric_date||new Date().toISOString().slice(0,10)).trim();
  const parsedDate=Date.parse(`${date}T00:00:00Z`);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(parsedDate)||new Date(parsedDate).toISOString().slice(0,10)!==date)fail(400,'Enter a valid measurement date');
  const integerFields=['reach','impressions','views','clicks','engagements','leads','conversions'];
  const values=integerFields.map((key)=>{
    const n=body[key]==null||body[key]===''?0:Number(body[key]);
    if(!Number.isSafeInteger(n)||n<0)fail(400,`${key} must be a non-negative whole number`);
    return n;
  });
  const watch=body.watch_time_minutes==null||body.watch_time_minutes===''?0:Number(body.watch_time_minutes);
  if(!Number.isFinite(watch)||watch<0||watch>1e9)fail(400,'Watch time must be a non-negative number');
  const notes=txt(body.notes,2000),now=Date.now();
  db.prepare(`INSERT INTO marketing_content_performance (content_id,metric_date,reach,impressions,views,clicks,engagements,leads,conversions,watch_time_minutes,notes,updated_by,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(content_id,metric_date) DO UPDATE SET reach=excluded.reach,impressions=excluded.impressions,views=excluded.views,clicks=excluded.clicks,engagements=excluded.engagements,leads=excluded.leads,conversions=excluded.conversions,watch_time_minutes=excluded.watch_time_minutes,notes=excluded.notes,updated_by=excluded.updated_by,updated_at=excluded.updated_at`)
    .run(item.id,date,...values,watch,notes||null,user.id,now);
  audit(user,'marketing_content_performance_saved','marketing_content_calendar',item.id,{metric_date:date,reach:values[0],impressions:values[1],views:values[2],clicks:values[3],engagements:values[4],leads:values[5],conversions:values[6]});
  return {content_id:item.id,metric_date:date,updated_at:now};
}

function marketingLeads(user) {
  const { visibleLeadsFilter } = require('../routes/leads');
  const since = Date.now() - 60 * DAY; const nm = names();
  const all = db.prepare(`SELECT l.*, q.quality, q.note AS quality_note, q.flagged_by, q.flagged_at, m.title AS campaign_title, m.channel AS campaign_channel, m.landing_page_url,
      (SELECT qt.loss_reason FROM quotations qt WHERE qt.lead_id=l.id AND qt.loss_reason IS NOT NULL AND qt.loss_reason!='' ORDER BY qt.created_at DESC LIMIT 1) AS quotation_loss_reason
    FROM leads l LEFT JOIN marketing_lead_quality q ON q.lead_id = l.id LEFT JOIN marketing_campaigns m ON m.id = l.campaign_id
    WHERE l.created_at >= ? AND (l.campaign_id IS NOT NULL OR l.source IN (${DIGITAL_SOURCES.map(() => '?').join(',')})) ORDER BY l.created_at DESC`).all(since, ...DIGITAL_SOURCES);
  // Marketing works across the funnel's entry point: managers and executives see the marketing-sourced enquiries in
  // their area (all India for all-India roles), but only the fields marketing needs - never quotation or order values.
  let visible = user.role === 'admin' || user.tier === 'super_admin' || user.access_scope === 'all_india' ? all : all.filter((l) => !user.state || l.state === user.state || visibleLeadsFilter([l], user).length);
  const specialties=require('./marketing-specialties');
  if(specialties.isSpecialist(user)) visible=visible.filter((l)=>{
    if(!l.campaign_id)return false;
    const campaign=db.prepare('SELECT channel FROM marketing_campaigns WHERE id=?').get(l.campaign_id);
    return !!campaign&&specialties.canTakeWork(user,campaign.channel,'campaign');
  });
  return visible.map((l) => {
    let lossReason=l.quotation_loss_reason||null;
    if(!lossReason&&String(l.status).toLowerCase()==='lost')try{const event=db.prepare("SELECT metadata FROM lead_activity_events WHERE lead_id=? AND metadata LIKE '%loss_reason%' ORDER BY created_at DESC,id DESC LIMIT 1").get(l.id);const meta=event&&JSON.parse(event.metadata||'{}');lossReason=meta?.loss_reason?String(meta.loss_reason):null;}catch(_){}
    return { id: l.id, company: l.company || l.name, city: l.city || null, state: l.state || null, source: l.source || null, source_detail:l.source_detail||null, campaign_id: l.campaign_id || null, campaign: l.campaign_title || null, campaign_channel:l.campaign_channel||null, landing_page_url:l.landing_page_url||null, product: l.product || null, loss_reason:lossReason,
    created_at: l.created_at, owner: l.owner_id ? (nm.get(l.owner_id) || 'Unknown user') : null, assigned: !!l.owner_id, contacted: !!l.first_contacted_at, status: l.status,
    hours_to_contact: l.first_contacted_at ? Math.round((num(l.first_contacted_at) - num(l.created_at)) / 3600000) : null,
    quality: l.quality || null, quality_label: l.quality ? QUALITY[l.quality] : null, quality_note: l.quality_note || null, flagged_by: l.flagged_by ? (nm.get(l.flagged_by) || null) : null };
  });
}

// 25 Nov 2026: the "near budget" share is the Super Admin's setting (Setup → Operations rules), 80% by default.
function warnPct() { try { return require('./ops-rules').getRules().marketing_budget_warn_pct; } catch (_) { return 80; } }

function recommendedBy(userId) {
  try { return new Set(db.prepare("SELECT entity_id FROM approval_recommendations WHERE entity_type = 'campaign' AND user_id = ?").all(userId).map((r) => String(r.entity_id))); } catch (_) { return new Set(); }
}

function desk(user, q = {}) {
  guard(user);
  const manager = isManager(user);
  const viewer = ['sales_manager','management_viewer'].includes(user.tier);
  const camps = campaigns(user); const items = content(user); const leads = marketingLeads(user);
  const now = Date.now(); const week = new Date(now + 7 * DAY).toISOString();
  const mine = items.filter((c) => c.mine);
  const kpis = manager ? {
    active: camps.filter((c) => c.status === 'active').length, to_approve: camps.filter((c) => c.status === 'requested').length,
    // 25 Nov 2026 (Marketing review): only the Super Admin approves budgets, so a manager's work is to recommend. Count the
    // requests this manager has not yet recommended on (the tile shows this when they cannot give the final approval).
    to_recommend: (() => { const done = recommendedBy(user.id); return camps.filter((c) => c.status === 'requested' && !done.has(String(c.id))).length; })(),
    content_to_review: items.filter((c) => c.to_review).length, scheduled_week: items.filter((c) => c.status === 'approved' && c.scheduled_at <= week).length,
    leads_30d: leads.filter((l) => l.created_at >= now - 30 * DAY).length, not_contacted: leads.filter((l) => !l.contacted && !['lost', 'won'].includes(l.status)).length,
    poor_or_duplicate: leads.filter((l) => ['poor', 'duplicate'].includes(l.quality)).length, near_budget: camps.filter((c) => c.utilisation != null && c.utilisation >= warnPct() && ['approved', 'active'].includes(c.status)).length,
    spend_active: camps.filter((c) => ['approved', 'active'].includes(c.status)).reduce((s, c) => s + num(c.spent), 0),
  } : viewer ? {
    campaigns: camps.length,
    active_campaigns: camps.filter((c)=>['approved','active'].includes(c.status)).length,
    leads_30d: leads.filter((l)=>l.created_at>=now-30*DAY).length,
    quotations: camps.reduce((s,c)=>s+(Number(c.quotations)||0),0),
    confirmed_orders: camps.reduce((s,c)=>s+(Number(c.confirmed_orders)||0),0),
    content_published: items.filter((c)=>c.status==='published').length,
  } : {
    drafts: mine.filter((c) => c.status === 'draft').length, waiting: mine.filter((c) => c.status === 'pending_approval').length,
    to_publish: mine.filter((c) => c.status === 'approved').length, rejected: mine.filter((c) => c.status === 'rejected').length,
    published: mine.filter((c) => c.status === 'published').length, my_campaigns: camps.filter((c) => Number(c.requested_by_id) === Number(user.id)).length,
    leads_to_review: leads.filter((l) => !l.quality).length, flagged: leads.filter((l) => ['poor', 'duplicate'].includes(l.quality)).length,
  };
  let executives = [];
  if (manager) executives = db.prepare("SELECT id, name, designation FROM users WHERE is_active = 1 AND tier = 'sub_marketer' ORDER BY name").all()
    .map((x) => ({ ...x, marketing_specialty: require('./marketing-specialties').profile(x)?.label || 'Marketing Executive' }));
  const channels = require('../routes/marketing').CHANNELS;
  return { role: manager ? 'manager' : viewer?'viewer':'executive', specialty:require('./marketing-specialties').profile(user)?.label||null, budget_warn_pct: warnPct(), kpis, campaigns: camps, content: items, leads, executives, channels, content_types: ['post', 'story', 'email', 'blog', 'ad', 'video', 'creative', 'other', 'content_brief', 'product_spec', 'landing_copy', 'reel', 'youtube_video', 'short', 'product_demo', 'process_video', 'testimonial', 'banner', 'brochure', 'caption', 'script', 'storyboard', 'subtitles_vo', 'language_version', 'design_template'], quality: QUALITY,
    comment_counts: (() => { try { return require('./marketing-collab').commentCounts(); } catch (_) { return {}; } })() };
}

// Manager assigns a content brief to an executive (spec 2.15 "assign work"); the manager reviews it.
function assignWork(user, body = {}) {
  guard(user);
  if (!isManager(user)) fail(403, 'Only the Marketing Manager assigns work');
  const exec = db.prepare("SELECT id, name, designation FROM users WHERE id = ? AND is_active = 1 AND tier = 'sub_marketer'").get(Number(body.owner_id));
  if (!exec) fail(400, 'Choose a Digital Marketing Executive');
  const title = txt(body.title, 180); const channel = txt(body.channel, 40); const type = txt(body.content_type || 'post', 20).toLowerCase();
  const { CHANNELS } = require('../routes/marketing');
  if (title.length < 3) fail(400, 'Give the task a title');
  if (!CHANNELS.includes(channel)) fail(400, 'Choose the channel');
  if (!['post', 'story', 'email', 'blog', 'ad', 'video', 'creative', 'other'].includes(type)) fail(400, 'Choose the content type');
  const specialtyWorkType = ['post','story','email','blog','video'].includes(type) ? 'content' : ['creative','ad'].includes(type) ? 'creative' : type;
  require('./marketing-specialties').assertCanTakeWork(exec, channel, specialtyWorkType);
  const when = txt(body.scheduled_at, 35);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(when) || !Number.isFinite(Date.parse(when))) fail(400, 'Enter the publish date and time');
  let campaignId = txt(body.campaign_id, 40) || null;
  if (campaignId && !db.prepare('SELECT id FROM marketing_campaigns WHERE id = ?').get(campaignId)) fail(400, 'Campaign not found');
  const id = db.nextSequentialId('marketing_content_calendar', 'MCC-'); const now = Date.now();
  db.prepare(`INSERT INTO marketing_content_calendar (id, campaign_id, title, channel, content_type, copy_text, scheduled_at, owner_id, reviewer_id, status, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,'draft',?,?)`).run(id, campaignId, title, channel, type, txt(body.brief, 4000) || null, when, exec.id, user.id, now, now);
  audit(user, 'marketing_work_assigned', 'marketing_content_calendar', id, { owner_id: exec.id, title });
  try { require('../routes/notifications').insertNotification('order_event', 0, { entity_id: `mkt:${id}:assigned:${exec.id}`, lead_id: null, user_id: exec.id, due_at: null, title: `New marketing task: ${title}`, message: `${channel} ${type}, publish ${when.replace('T', ' ')}. Brief from ${user.name || 'your manager'}.` }); } catch (_) { /* never blocks */ }
  return { id, owner: exec.name };
}

// Marketing flags an enquiry's quality (spec 2.16); the sales owner is told about poor / duplicate flags.
function flagLead(user, leadId, body = {}) {
  guard(user);
  const lead = marketingLeads(user).find((l) => l.id === String(leadId || ''));
  if (!lead) fail(404, 'Marketing enquiry not found');
  if (!QUALITY[body.quality]) fail(400, 'Quality must be good, poor or duplicate');
  const note = txt(body.note, 300);
  if (body.quality !== 'good' && note.length < 3) fail(400, 'Say why (for example "wrong number" or "same as ENQ-0042")');
  const now = Date.now();
  db.prepare(`INSERT INTO marketing_lead_quality (lead_id, quality, note, flagged_by, flagged_at) VALUES (?,?,?,?,?)
    ON CONFLICT(lead_id) DO UPDATE SET quality = excluded.quality, note = excluded.note, flagged_by = excluded.flagged_by, flagged_at = excluded.flagged_at`).run(lead.id, body.quality, note || null, user.id, now);
  audit(user, 'marketing_lead_quality_flagged', 'lead', lead.id, { quality: body.quality, note: note || null });
  if (body.quality !== 'good') {
    const ownerId = (db.prepare('SELECT owner_id FROM leads WHERE id = ?').get(lead.id) || {}).owner_id;
    if (ownerId) { try { require('../routes/notifications').insertNotification('order_event', 0, { entity_id: `mkt:${lead.id}:quality:${now}`, lead_id: lead.id, user_id: ownerId, due_at: null, title: `Marketing flagged ${lead.id} as ${QUALITY[body.quality].toLowerCase()}`, message: note }); } catch (_) { /* never blocks */ } }
  }
  return { lead_id: lead.id, quality: body.quality };
}

module.exports = { ensureSchema, desk, assignWork, flagLead, saveContentPerformance, PANEL_TIERS };
