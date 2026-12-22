const fs = require('fs');
const path = require('path');
const express = require('express');
const multer = require('multer');
const db = require('../db');
const { requireAuth, requireTier } = require('../middleware/auth');
const { managementScopeAllows, MANAGEMENT_TIERS } = require('./leads');
const { getTeamUserIdsRecursive } = require('./branch-scope');
const { checkModulePermission, requirePanelFeaturePermission } = require('../services/rbac-discount-engine');
const { canonicalState } = require('./settings');
const { audit } = require('./audit-log');
const {
  notifyMarketingCampaignRequested,
  notifyMarketingCampaignDecision,
  notifyMarketingCampaignActivated,
  notifyMarketingCampaignCompleted,
} = require('./notifications');

const router = express.Router();
router.use(requireAuth);
const marketingAccess = (managerFeature, executiveFeature, actions) => requirePanelFeaturePermission(
  'digital_marketing',
  {
    marketing_manager: managerFeature,
    sub_marketer: executiveFeature,
    marketing_exec: executiveFeature,
  },
  actions,
);

// The public URL is separate from the creative asset URL so publishing evidence can be audited.
const marketingContentColumns = new Set(db.prepare('PRAGMA table_info(marketing_content_calendar)').all().map((c) => c.name));
if (!marketingContentColumns.has('published_url')) db.exec('ALTER TABLE marketing_content_calendar ADD COLUMN published_url TEXT');
const marketingCampaignColumns = new Set(db.prepare('PRAGMA table_info(marketing_campaigns)').all().map((c) => c.name));
if (!marketingCampaignColumns.has('landing_page_url')) db.exec('ALTER TABLE marketing_campaigns ADD COLUMN landing_page_url TEXT');

const MARKETING_MGMT_TIERS = [...MANAGEMENT_TIERS, 'marketing_manager'];

// 13 Dec 2026: + Meta Ads, YouTube, Website, LinkedIn for the six Digital Marketing channel workspaces (services/marketing-hub-core.js).
const CHANNELS = ['Google Ads', 'Social Media', 'Email', 'SEO', 'Trade Show', 'Print', 'Other', 'Meta Ads', 'YouTube', 'Website', 'LinkedIn'];
const CAMPAIGN_TYPES = ['lead_generation', 'brand_awareness', 'product_launch', 'dealer_recruitment', 'exhibition'];
const DECISIONS = ['approved', 'rejected'];
// 5 Dec 2026 (Claude, image section 2 'Content & creative production'): the full list of content / creative types.
const CONTENT_TYPES = ['post', 'story', 'email', 'blog', 'ad', 'video', 'creative', 'other', 'content_brief', 'product_spec', 'landing_copy', 'reel', 'youtube_video', 'short', 'product_demo', 'process_video', 'testimonial', 'banner', 'brochure', 'caption', 'script', 'storyboard', 'subtitles_vo', 'language_version', 'design_template'];

const uploadPaths = require('../config/uploads');
const MARKETING_FILES_ROOT = uploadPaths.uploadPath('marketing');

const marketingUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const dir = path.join(MARKETING_FILES_ROOT, req.params.id);
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (req, file, cb) => {
      cb(null, `${Date.now()}-${file.originalname.replace(/[^a-zA-Z0-9.\-_]/g, '_')}`);
    },
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
});

function nextId() {
  return db.nextSequentialId('marketing_campaigns', 'MKT-');
}

function slugify(text) {
  return (text || '')
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function withNames(row) {
  if (!row) return null;
  const requester = db.prepare('SELECT name, email, state, branch FROM users WHERE id = ?').get(row.requested_by);
  const decider = row.decided_by ? db.prepare('SELECT name, email FROM users WHERE id = ?').get(row.decided_by) : null;
  const activator = row.activated_by ? db.prepare('SELECT name, email FROM users WHERE id = ?').get(row.activated_by) : null;
  const filesCount = db.prepare('SELECT COUNT(*) as count FROM marketing_campaign_files WHERE campaign_id = ?').get(row.id)?.count || 0;
  const spendsTotal = db.prepare('SELECT COALESCE(SUM(amount), 0) as total FROM marketing_spend_logs WHERE campaign_id = ?').get(row.id)?.total || 0;
  return {
    ...row,
    requested_by_name: requester ? requester.name : null,
    decided_by_name: decider ? decider.name : null,
    activated_by_name: activator ? activator.name : null,
    files_count: filesCount,
    spends_total: spendsTotal,
  };
}

function campaignVisible(c, user) {
  if (!checkModulePermission(user, 'digital_marketing', 'V')) return false;
  if (user.role === 'admin' || user.tier === 'super_admin') return true;
  const specialties=require('../services/marketing-specialties');
  if(specialties.isSpecialist(user)&&!specialties.canTakeWork(user,c.channel,'campaign'))return false;
  if (c.requested_by === user.id) return true;
  const requester = db.prepare('SELECT state, branch FROM users WHERE id = ?').get(c.requested_by);
  switch (user.access_scope) {
    case 'all_india': return true;
    case 'state_wise': return (requester && requester.state === user.state) || c.state === user.state;
    case 'branch_wise': return (requester && requester.branch === user.branch);
    case 'team_wise': {
      const teamIds = getTeamUserIdsRecursive(user.id);
      return teamIds.includes(Number(c.requested_by));
    }
    case 'self_leads_only': default: return c.requested_by === user.id;
  }
}

function getContentItem(id) {
  return db.prepare(`SELECT c.*, o.name AS owner_name, r.name AS reviewer_name, m.title AS campaign_title
    FROM marketing_content_calendar c JOIN users o ON o.id=c.owner_id
    LEFT JOIN users r ON r.id=c.reviewer_id LEFT JOIN marketing_campaigns m ON m.id=c.campaign_id
    WHERE c.id=?`).get(id);
}
function contentVisible(item, user) {
  if (!item) return false;
  const specialties=require('../services/marketing-specialties');
  if(specialties.isSpecialist(user)&&!specialties.canTakeWork(user,item.channel,specialties.contentWorkType(item.content_type)))return false;
  if (Number(item.owner_id) === Number(user.id) || Number(item.reviewer_id) === Number(user.id)) return true;
  const owner = db.prepare('SELECT state,branch FROM users WHERE id=?').get(item.owner_id);
  if (MARKETING_MGMT_TIERS.includes(user.tier) && owner && managementScopeAllows(user, owner.state, owner)) return true;
  if (item.campaign_id) {
    const campaign = db.prepare('SELECT * FROM marketing_campaigns WHERE id=?').get(item.campaign_id);
    return !!campaign && campaignVisible(campaign, user);
  }
  return false;
}
function validSchedule(value) {
  const raw = String(value || '').trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:\.\d{1,3})?)?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)?$/.exec(raw);
  if (!match || raw.length > 35 || !Number.isFinite(Date.parse(raw))) return false;
  const [, year, month, day] = match;
  const maxDay = new Date(Number(year), Number(month), 0).getDate();
  return Number(month) >= 1 && Number(month) <= 12 && Number(day) >= 1 && Number(day) <= maxDay;
}

router.get('/reviewers', marketingAccess('marketing.content_approval', 'marketing.content_creation', 'V'), (req, res) => {
  if (!checkModulePermission(req.user, 'digital_marketing', 'V')) return res.status(403).json({ error: 'Your role cannot assign creative reviewers' });
  const candidates = db.prepare(`SELECT id,name,tier,state,branch,access_scope FROM users
    WHERE is_active=1 AND tier IN ('marketing_manager','super_admin','state_head','branch_head','sales_head','sales_director') ORDER BY name`).all();
  const visible = candidates.filter((candidate) => {
    if (candidate.id === req.user.id || candidate.tier === 'super_admin' || req.user.role === 'admin') return true;
    if (MARKETING_MGMT_TIERS.includes(req.user.tier)) return managementScopeAllows(req.user, candidate.state, candidate);
    return candidate.tier === 'marketing_manager' && (!req.user.state || !candidate.state || req.user.state === candidate.state);
  });
  res.json(visible.map(({ id, name, tier, state, branch }) => ({ id, name, tier, state, branch })));
});

// Marketing content calendar and reviewer workflow. These routes precede /:id so "calendar"
// is never interpreted as a campaign id.
router.get('/calendar', marketingAccess('marketing.content_approval', 'marketing.content_creation', 'V'), (req, res) => {
  if (!checkModulePermission(req.user, 'digital_marketing', 'V')) return res.status(403).json({ error: 'Your role cannot view the content calendar' });
  let rows = db.prepare('SELECT id FROM marketing_content_calendar ORDER BY scheduled_at ASC').all().map((row) => getContentItem(row.id)).filter((item) => contentVisible(item, req.user));
  if (req.query.from) rows = rows.filter((item) => item.scheduled_at >= String(req.query.from));
  if (req.query.to) rows = rows.filter((item) => item.scheduled_at <= String(req.query.to));
  if (req.query.status) rows = rows.filter((item) => item.status === String(req.query.status));
  if (req.query.campaign_id) rows = rows.filter((item) => item.campaign_id === String(req.query.campaign_id));
  res.json(rows);
});

router.post('/calendar', marketingAccess('marketing.content_approval', 'marketing.content_creation', 'C'), (req, res) => {
  if (!checkModulePermission(req.user, 'digital_marketing', 'C')) return res.status(403).json({ error: 'Your role cannot schedule marketing content' });
  const title = String(req.body.title || '').trim();
  const channel = String(req.body.channel || '').trim();
  const contentType = String(req.body.content_type || 'post').toLowerCase();
  const scheduledAt = String(req.body.scheduled_at || '').trim();
  const campaignId = String(req.body.campaign_id || '').trim() || null;
  const reviewerId = req.body.reviewer_id == null || req.body.reviewer_id === '' ? null : Number(req.body.reviewer_id);
  const creativeUrl = String(req.body.creative_url || '').trim();
  if (!title || title.length > 180) return res.status(400).json({ error: 'Title is required and must be under 180 characters.' });
  if (!CHANNELS.includes(channel)) return res.status(400).json({ error: 'Select a supported marketing channel.' });
  if (!CONTENT_TYPES.includes(contentType)) return res.status(400).json({ error: 'Select a supported content type.' });
  try { const specialties=require('../services/marketing-specialties'); specialties.assertCanTakeWork(req.user,channel,specialties.contentWorkType(contentType)); } catch (e) { return res.status(e.status||400).json({ error:e.message }); }
  if (!validSchedule(scheduledAt)) return res.status(400).json({ error: 'Enter a valid publish date and time.' });
  if (creativeUrl) {
    try { const parsed = new URL(creativeUrl); if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('bad'); }
    catch (_) { return res.status(400).json({ error: 'Creative URL must be a valid HTTP or HTTPS link.' }); }
  }
  if (campaignId) {
    const campaign = db.prepare('SELECT * FROM marketing_campaigns WHERE id=?').get(campaignId);
    if (!campaign || !campaignVisible(campaign, req.user)) return res.status(404).json({ error: 'Campaign not found or outside your access scope.' });
  }
  if (reviewerId) {
    const reviewer = db.prepare('SELECT id,tier,state,branch,access_scope,is_active FROM users WHERE id=?').get(reviewerId);
    if (!reviewer || !reviewer.is_active || !['marketing_manager','super_admin','state_head','branch_head','sales_head','sales_director'].includes(reviewer.tier)) return res.status(400).json({ error: 'Select an active marketing manager or in-scope approver.' });
    const owner = db.prepare('SELECT state,branch FROM users WHERE id=?').get(req.user.id);
    if (reviewer.tier !== 'super_admin' && reviewer.access_scope !== 'all_india'
      && (!owner || (reviewer.state && owner.state !== reviewer.state) || (reviewer.branch && owner.branch && owner.branch !== reviewer.branch))) {
      return res.status(403).json({ error: 'Reviewer is outside your state or branch.' });
    }
  }
  const now = Date.now();
  const id = db.nextSequentialId('marketing_content_calendar', 'MC-');
  db.prepare(`INSERT INTO marketing_content_calendar
    (id,campaign_id,title,channel,content_type,copy_text,creative_url,scheduled_at,owner_id,reviewer_id,status,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,'draft',?,?)`).run(id,campaignId,title,channel,contentType,String(req.body.copy_text || '').trim().slice(0,10000)||null,creativeUrl||null,scheduledAt,req.user.id,reviewerId,now,now);
  audit(req.user.id, 'marketing_content_created', 'marketing_content_calendar', id, { campaign_id: campaignId, channel, scheduled_at: scheduledAt });
  res.status(201).json(getContentItem(id));
});

router.patch('/calendar/:id', marketingAccess('marketing.content_approval', 'marketing.content_creation', 'E'), (req, res) => {
  const item = getContentItem(req.params.id);
  if (!item) return res.status(404).json({ error: 'Calendar item not found' });
  if (!contentVisible(item, req.user)) return res.status(403).json({ error: 'Calendar item outside your access scope' });
  if (Number(item.owner_id) !== Number(req.user.id) && !MARKETING_MGMT_TIERS.includes(req.user.tier)) return res.status(403).json({ error: 'Only the content owner or a marketing manager can edit this item' });
  if (!['draft','rejected'].includes(item.status)) return res.status(409).json({ error: 'Submitted content cannot be edited; create a revision after review.' });
  const title = String(req.body.title || '').trim();
  const channel = String(req.body.channel || '').trim();
  const contentType = String(req.body.content_type || '').toLowerCase();
  const scheduledAt = String(req.body.scheduled_at || '').trim();
  const creativeUrl = String(req.body.creative_url || '').trim();
  if (!title || title.length > 180 || !CHANNELS.includes(channel) || !CONTENT_TYPES.includes(contentType) || !validSchedule(scheduledAt)) return res.status(400).json({ error: 'Check the title, channel, content type and schedule fields.' });
  try { const specialties=require('../services/marketing-specialties'); specialties.assertCanTakeWork(req.user,channel,specialties.contentWorkType(contentType)); } catch (e) { return res.status(e.status||400).json({ error:e.message }); }
  if (creativeUrl) { try { const u = new URL(creativeUrl); if (!['http:','https:'].includes(u.protocol)) throw new Error('bad'); } catch (_) { return res.status(400).json({ error: 'Creative URL must be HTTP or HTTPS.' }); } }
  db.prepare(`UPDATE marketing_content_calendar SET title=?,channel=?,content_type=?,copy_text=?,creative_url=?,scheduled_at=?,updated_at=? WHERE id=?`)
    .run(title,channel,contentType,String(req.body.copy_text||'').trim().slice(0,10000)||null,creativeUrl||null,scheduledAt,Date.now(),item.id);
  audit(req.user.id, 'marketing_content_updated', 'marketing_content_calendar', item.id, { scheduled_at: scheduledAt });
  res.json(getContentItem(item.id));
});

router.post('/calendar/:id/submit', marketingAccess('marketing.content_approval', 'marketing.content_creation', 'E'), (req, res) => {
  const item = getContentItem(req.params.id);
  if (!item) return res.status(404).json({ error: 'Calendar item not found' });
  if (!contentVisible(item, req.user)) return res.status(403).json({ error: 'Calendar item outside your access scope' });
  if (Number(item.owner_id) !== Number(req.user.id)) return res.status(403).json({ error: 'Only the content owner can submit it for approval' });
  if (!['draft','rejected'].includes(item.status)) return res.status(409).json({ error: 'Only draft or rejected content can be submitted' });
  if (!item.reviewer_id) return res.status(400).json({ error: 'Assign a reviewer before submitting this creative.' });
  db.prepare(`UPDATE marketing_content_calendar SET status='pending_approval',submitted_at=?,review_comments=NULL,updated_at=? WHERE id=?`)
    .run(Date.now(),Date.now(),item.id);
  audit(req.user.id, 'marketing_content_submitted', 'marketing_content_calendar', item.id, { reviewer_id: item.reviewer_id });
  res.json(getContentItem(item.id));
});

router.post('/calendar/:id/review', marketingAccess('marketing.content_approval', 'marketing.content_creation', 'A'), (req, res) => {
  const item = getContentItem(req.params.id);
  if (!item) return res.status(404).json({ error: 'Calendar item not found' });
  if (!contentVisible(item, req.user)) return res.status(403).json({ error: 'Calendar item outside your access scope' });
  if ((!MARKETING_MGMT_TIERS.includes(req.user.tier) && req.user.role !== 'admin')
    || !checkModulePermission(req.user, 'digital_marketing', 'A')) return res.status(403).json({ error: 'Your role cannot approve marketing creatives' });
  if (item.reviewer_id && Number(item.reviewer_id) !== Number(req.user.id)) return res.status(403).json({ error: 'This creative is assigned to another reviewer' });
  if (Number(item.owner_id) === Number(req.user.id)) return res.status(403).json({ error: 'You cannot approve your own creative' });
  if (item.status !== 'pending_approval') return res.status(409).json({ error: 'Creative is not awaiting approval' });
  const decision = String(req.body.decision || '').toLowerCase();
  const comments = String(req.body.comments || '').trim().slice(0,2000);
  if (!['approved','rejected'].includes(decision)) return res.status(400).json({ error: 'Decision must be approved or rejected' });
  if (decision === 'rejected' && comments.length < 4) return res.status(400).json({ error: 'Add a short reason when rejecting a creative' });
  db.prepare(`UPDATE marketing_content_calendar SET status=?,reviewer_id=?,reviewed_at=?,review_comments=?,updated_at=? WHERE id=?`)
    .run(decision,req.user.id,Date.now(),comments||null,Date.now(),item.id);
  audit(req.user.id, `marketing_content_${decision}`, 'marketing_content_calendar', item.id, { comments });
  res.json(getContentItem(item.id));
});

router.post('/calendar/:id/publish', marketingAccess('marketing.content_approval', 'marketing.publishing', 'E'), (req, res) => {
  const item = getContentItem(req.params.id);
  if (!item) return res.status(404).json({ error: 'Calendar item not found' });
  if (!contentVisible(item, req.user)) return res.status(403).json({ error: 'Calendar item outside your access scope' });
  if (Number(item.owner_id) !== Number(req.user.id) && !MARKETING_MGMT_TIERS.includes(req.user.tier)) return res.status(403).json({ error: 'Only the content owner or an in-scope marketing manager can mark this published' });
  // 13 Dec 2026: publishing lifecycle (services/marketing-hub-content.js). Approved / scheduled / failed content can be
  // published; content types the Super Admin did not put under approval can be published from draft by their owner;
  // the Super Admin can switch executive publishing off (the Manager then publishes). Scheduled content is never
  // marked published without this explicit action and the live link.
  const hubPolicy = require('../services/marketing-hub-core').getPolicy();
  const needsApproval = hubPolicy.content_types_requiring_approval.includes(item.content_type);
  const publishable = ['approved', 'scheduled', 'publish_failed'].includes(item.status) || (!needsApproval && item.status === 'draft');
  if (!publishable) return res.status(409).json({ error: needsApproval ? 'This content needs approval before it is published' : 'Only approved content can be marked published', code: 'APPROVAL_REQUIRED' });
  if (req.user.tier === 'sub_marketer' && !hubPolicy.executive_can_publish) return res.status(403).json({ error: 'Publishing is done by the Marketing Manager (Super Admin rule)', code: 'EXECUTIVE_PUBLISH_OFF' });
  const publishedUrl=String(req.body.published_url||'').trim();
  if (!publishedUrl) return res.status(400).json({error:'Enter the live URL before marking content published.'});
  try { const u=new URL(publishedUrl); if(!['http:','https:'].includes(u.protocol)) throw new Error('bad'); }
  catch (_) { return res.status(400).json({error:'Published URL must be a valid HTTP or HTTPS link.'}); }
  let evidenceUrl = String(req.body.evidence_url || '').trim() || null;
  if (evidenceUrl) { try { const e = new URL(evidenceUrl); if (!['http:', 'https:'].includes(e.protocol) && !evidenceUrl.startsWith('/api/')) throw new Error('bad'); } catch (_) { if (!String(evidenceUrl).startsWith('/api/marketing-hub/assets/')) return res.status(400).json({ error: 'Evidence must be a link or an uploaded asset' }); } }
  db.prepare(`UPDATE marketing_content_calendar SET status='published',published_at=?,published_url=?,publish_mode='manual',publish_evidence_url=?,publish_failed_reason=NULL,work_stage='published',updated_at=? WHERE id=?`).run(Date.now(),publishedUrl,evidenceUrl,Date.now(),item.id);
  audit(req.user.id, 'marketing_content_published', 'marketing_content_calendar', item.id, { scheduled_at: item.scheduled_at, published_url: publishedUrl, mode: 'manual', evidence_url: evidenceUrl, previous_status: item.status });
  res.json(getContentItem(item.id));
});

router.get('/calendar/:id/history', marketingAccess('marketing.content_approval', 'marketing.content_creation', 'V'), (req, res) => {
  const item = getContentItem(req.params.id);
  if (!item) return res.status(404).json({ error: 'Calendar item not found' });
  if (!contentVisible(item, req.user)) return res.status(403).json({ error: 'Calendar item outside your access scope' });
  res.json(db.prepare(`SELECT a.id,a.action,a.details,a.created_at,u.name AS actor_name
    FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id
    WHERE a.entity_type='marketing_content_calendar' AND a.entity_id=? ORDER BY a.created_at`).all(item.id));
});

// GET /api/marketing — list campaigns with filtering and access scope enforcement
router.get('/', marketingAccess('marketing.campaigns', 'marketing.campaign_execution', 'V'), (req, res) => {
  if (!checkModulePermission(req.user, 'digital_marketing', 'V')) {
    return res.status(403).json({ error: 'Your role tier is not permitted to view marketing campaigns' });
  }
  let rows = db.prepare('SELECT * FROM marketing_campaigns ORDER BY created_at DESC').all();
  const fullVisibility = req.user.role === 'admin' || req.user.tier === 'super_admin';
  if (!fullVisibility) {
    rows = rows.filter((c) => campaignVisible(c, req.user));
  }
  if (req.query.state) rows = rows.filter((r) => r.state === req.query.state);
  if (req.query.status) rows = rows.filter((r) => r.status === req.query.status);
  if (req.query.channel) rows = rows.filter((r) => r.channel === req.query.channel);
  if (req.query.campaign_type) rows = rows.filter((r) => r.campaign_type === req.query.campaign_type);
  res.json(rows.map(withNames));
});

// GET /api/marketing/:id — single campaign details
router.get('/:id', marketingAccess('marketing.campaigns', 'marketing.campaign_execution', 'V'), (req, res) => {
  const row = db.prepare('SELECT * FROM marketing_campaigns WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Campaign not found' });
  if (!campaignVisible(row, req.user)) return res.status(403).json({ error: 'This campaign is outside your access scope' });
  res.json(withNames(row));
});

// POST /api/marketing — request/plan a marketing campaign
router.post('/', marketingAccess('marketing.campaigns', 'marketing.campaign_execution', 'C'), (req, res) => {
  if (!checkModulePermission(req.user, 'digital_marketing', 'V') && !checkModulePermission(req.user, 'digital_marketing', 'C')) {
    return res.status(403).json({ error: 'Your role tier is not permitted to request marketing campaigns' });
  }
  const {
    title, channel, campaign_type, target_product, target_audience,
    objective, state, budget, expected_leads, expected_revenue,
    utm_campaign, landing_page_url, start_date, end_date,
  } = req.body;

  if (!title || !title.trim()) return res.status(400).json({ error: 'Campaign title is required' });
  if (!CHANNELS.includes(channel)) return res.status(400).json({ error: 'channel must be one of: ' + CHANNELS.join(', ') });
  try { require('../services/marketing-specialties').assertCanTakeWork(req.user,channel,'campaign'); } catch (e) { return res.status(e.status||400).json({ error:e.message }); }
  const type = campaign_type || 'lead_generation';
  if (!CAMPAIGN_TYPES.includes(type)) return res.status(400).json({ error: 'campaign_type must be one of: ' + CAMPAIGN_TYPES.join(', ') });

  const finalState = state ? canonicalState(state) : null;
  if (state && !finalState) return res.status(400).json({ error: "Select one of Technopac's operating branch states" });

  let landingUrl = null;
  if (landing_page_url) {
    try { const parsed=new URL(String(landing_page_url)); if(!['http:','https:'].includes(parsed.protocol)) throw new Error('scheme'); landingUrl=parsed.toString(); }
    catch (_) { return res.status(400).json({ error: 'Landing page must be a valid http or https URL' }); }
  }

  let numBudget = null;
  if (budget !== undefined && budget !== null && budget !== '') {
    numBudget = Number(budget);
    if (isNaN(numBudget) || numBudget < 0) return res.status(400).json({ error: 'budget must be a non-negative number' });
  }

  let numExpectedLeads = null;
  if (expected_leads !== undefined && expected_leads !== null && expected_leads !== '') {
    numExpectedLeads = parseInt(expected_leads, 10);
    if (isNaN(numExpectedLeads) || numExpectedLeads < 0) return res.status(400).json({ error: 'expected_leads must be a non-negative integer' });
  }

  let numExpectedRevenue = null;
  if (expected_revenue !== undefined && expected_revenue !== null && expected_revenue !== '') {
    numExpectedRevenue = Number(expected_revenue);
    if (isNaN(numExpectedRevenue) || numExpectedRevenue < 0) return res.status(400).json({ error: 'expected_revenue must be a non-negative number' });
  }

  const id = nextId();
  const utm = (utm_campaign && String(utm_campaign).trim()) || `${slugify(title)}-${id.toLowerCase()}`;

  const row = {
    id,
    title: title.trim(),
    channel,
    campaign_type: type,
    target_product: target_product ? String(target_product).trim() : null,
    target_audience: target_audience ? String(target_audience).trim() : null,
    objective: objective ? String(objective).trim() : '',
    state: finalState,
    budget: numBudget,
    approved_budget: null,
    actual_spend: 0,
    expected_leads: numExpectedLeads,
    expected_revenue: numExpectedRevenue,
    utm_campaign: utm,
    landing_page_url: landingUrl,
    start_date: start_date || null,
    end_date: end_date || null,
    status: 'requested',
    requested_by: req.user.id,
    decided_by: null,
    decided_at: null,
    decision_notes: null,
    activated_at: null,
    activated_by: null,
    completed_at: null,
    results_notes: null,
    created_at: Date.now(),
  };

  db.prepare(`INSERT INTO marketing_campaigns (
    id, title, channel, campaign_type, target_product, target_audience,
    objective, state, budget, approved_budget, actual_spend, expected_leads, expected_revenue,
    utm_campaign, landing_page_url, start_date, end_date, status, requested_by, decided_by, decided_at,
    decision_notes, activated_at, activated_by, completed_at, results_notes, created_at
  ) VALUES (
    @id, @title, @channel, @campaign_type, @target_product, @target_audience,
    @objective, @state, @budget, @approved_budget, @actual_spend, @expected_leads, @expected_revenue,
    @utm_campaign, @landing_page_url, @start_date, @end_date, @status, @requested_by, @decided_by, @decided_at,
    @decision_notes, @activated_at, @activated_by, @completed_at, @results_notes, @created_at
  )`).run(row);

  audit(req.user.id, 'marketing_campaign_requested', 'marketing_campaign', row.id, {
    title: row.title, channel: row.channel, campaign_type: row.campaign_type, budget: row.budget, state: row.state,
  });
  notifyMarketingCampaignRequested(row);

  res.status(201).json(withNames(row));
});

// PATCH /api/marketing/:id/decision — approve or reject campaign
router.patch('/:id/decision', marketingAccess('marketing.campaigns', 'marketing.campaign_execution', 'A'), requireTier(...MARKETING_MGMT_TIERS), (req, res) => {
  // Company approval policy (services/approval-policy.js, 10 Nov 2026): only the Super Admin gives the final decision.
  { const ap = require('../services/approval-policy'); if (true && !ap.mayDecide(req.user, true)) return res.status(403).json({ error: ap.DENY_MESSAGE, code: ap.DENY_CODE }); }
  const row = db.prepare('SELECT * FROM marketing_campaigns WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Campaign not found' });
  if (row.state && !managementScopeAllows(req.user, row.state, { owner_id: row.requested_by, state: row.state })) {
    return res.status(403).json({ error: 'This campaign request is outside your state' });
  }

  const { status, decision_notes, approved_budget } = req.body;
  if (!DECISIONS.includes(status)) {
    return res.status(400).json({ error: 'status must be one of: ' + DECISIONS.join(', ') });
  }

  // Idempotency: re-submitting same decision
  if (row.status === status) {
    return res.json({ ...withNames(row), already_decided: true });
  }

  if (row.status !== 'requested') {
    return res.status(409).json({ error: `Campaign is already ${row.status}, not pending a decision` });
  }
  // Spec 2.15: the approved budget is set by someone other than the requester (maker-checker).
  if (Number(row.requested_by) === Number(req.user.id)) {
    return res.status(403).json({ error: 'You cannot approve or reject your own campaign request', code: 'OWN_CAMPAIGN' });
  }

  if (status === 'rejected' && (!decision_notes || !String(decision_notes).trim())) {
    return res.status(400).json({ error: 'Rejection requires a decision_notes explanation' });
  }

  let finalApprovedBudget = null;
  if (status === 'approved') {
    finalApprovedBudget = approved_budget !== undefined && approved_budget !== null && approved_budget !== ''
      ? Number(approved_budget)
      : row.budget;
    if (finalApprovedBudget !== null && (isNaN(finalApprovedBudget) || finalApprovedBudget < 0)) {
      return res.status(400).json({ error: 'approved_budget must be a non-negative number' });
    }
    const finLimit = req.user.financial_approval_limit;
    if (
      req.user.role !== 'admin' && req.user.tier !== 'super_admin' &&
      finLimit !== null && finLimit !== undefined && Number.isFinite(Number(finLimit)) && Number(finLimit) >= 0 &&
      Number(finalApprovedBudget || 0) > Number(finLimit)
    ) {
      return res.status(403).json({
        error: `Campaign budget ₹${Number(finalApprovedBudget || 0).toLocaleString('en-IN')} exceeds your financial approval limit of ₹${Number(finLimit).toLocaleString('en-IN')}.`,
        code: 'EXCEEDS_FINANCIAL_APPROVAL_LIMIT',
      });
    }
  }

  const now = Date.now();
  db.prepare(`UPDATE marketing_campaigns SET
    status = ?, decided_by = ?, decided_at = ?, decision_notes = ?, approved_budget = ?
    WHERE id = ?`).run(status, req.user.id, now, decision_notes ? String(decision_notes).trim() : null, finalApprovedBudget, row.id);

  audit(req.user.id, 'marketing_campaign_' + status, 'marketing_campaign', row.id, {
    title: row.title, previous_status: row.status, approved_budget: finalApprovedBudget, decision_notes,
  });

  notifyMarketingCampaignDecision({ ...row, status, decision_notes }, req.user.id);
  const updated = db.prepare('SELECT * FROM marketing_campaigns WHERE id = ?').get(row.id);
  res.json(withNames(updated));
});

// POST /api/marketing/:id/launch (or activate) — transition approved campaign to active
function handleLaunch(req, res) {
  const row = db.prepare('SELECT * FROM marketing_campaigns WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Campaign not found' });
  if (!campaignVisible(row, req.user)) return res.status(403).json({ error: 'This campaign is outside your access scope' });

  const canLaunch = row.requested_by === req.user.id || MARKETING_MGMT_TIERS.includes(req.user.tier) || req.user.role === 'admin';
  if (!canLaunch) return res.status(403).json({ error: 'Only the requester or management can launch this campaign' });

  // Idempotent
  if (row.status === 'active') {
    return res.json({ ...withNames(row), ok: true, already_active: true });
  }

  if (row.status !== 'approved') {
    return res.status(409).json({ error: `Cannot launch a campaign with status '${row.status}'. It must be approved first.` });
  }

  const now = Date.now();
  db.prepare('UPDATE marketing_campaigns SET status = ?, activated_at = ?, activated_by = ? WHERE id = ?')
    .run('active', now, req.user.id, row.id);

  audit(req.user.id, 'marketing_campaign_activated', 'marketing_campaign', row.id, { title: row.title, utm_campaign: row.utm_campaign });
  notifyMarketingCampaignActivated(row, req.user.id);

  const updated = db.prepare('SELECT * FROM marketing_campaigns WHERE id = ?').get(row.id);
  res.json(withNames(updated));
}
router.post('/:id/launch', marketingAccess('marketing.campaigns', 'marketing.campaign_execution', 'E'), handleLaunch);
router.post('/:id/activate', marketingAccess('marketing.campaigns', 'marketing.campaign_execution', 'E'), handleLaunch);

// POST /api/marketing/:id/spend — record actual expenditure on the campaign
router.post('/:id/spend', marketingAccess('marketing.budgets', 'marketing.campaign_execution', 'E'), (req, res) => {
  const row = db.prepare('SELECT * FROM marketing_campaigns WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Campaign not found' });
  if (!campaignVisible(row, req.user)) return res.status(403).json({ error: 'This campaign is outside your access scope' });

  // 13 Dec 2026 (spec 2.16): an executive logs advertising spend only against a budget the Manager delegated to them,
  // and never beyond it, even when the campaign itself has more approved budget left.
  const hubCampaigns = require('../services/marketing-hub-campaigns');
  const isExecutive = req.user.tier === 'sub_marketer';
  const canLog = MARKETING_MGMT_TIERS.includes(req.user.tier) || req.user.role === 'admin' || (isExecutive ? hubCampaigns.delegationTotals(row.id, req.user.id).delegated > 0 : row.requested_by === req.user.id);
  if (!canLog) return res.status(403).json({ error: isExecutive ? 'No advertising budget is delegated to you for this campaign' : 'Only the requester or management can log spend', code: isExecutive ? 'NO_DELEGATED_BUDGET' : undefined });

  if (row.status === 'rejected' || row.status === 'cancelled') {
    return res.status(409).json({ error: `Cannot log expenditure on a ${row.status} campaign` });
  }

  const { amount, spend_date, description } = req.body;
  const numAmount = Number(amount);
  if (isNaN(numAmount) || numAmount <= 0) {
    return res.status(400).json({ error: 'amount must be a positive number' });
  }

  // Spec 2.15 / 2.16: nobody spends beyond the approved (delegated) budget, and nothing is spent before approval.
  if (!['approved', 'active', 'completed'].includes(row.status)) {
    return res.status(409).json({ error: 'Spend can be logged only after the campaign budget is approved', code: 'BUDGET_NOT_APPROVED' });
  }
  const approved = Number(row.approved_budget);
  if (!Number.isFinite(approved) || approved <= 0) {
    return res.status(409).json({ error: 'This campaign has no approved budget', code: 'BUDGET_NOT_APPROVED' });
  }
  const spent = Number(row.actual_spend) || 0;
  if (spent + numAmount > approved + 0.005) {
    return res.status(409).json({
      error: `This would exceed the approved budget of ₹${approved.toLocaleString('en-IN')} (already spent ₹${spent.toLocaleString('en-IN')}, ₹${Math.max(0, approved - spent).toLocaleString('en-IN')} left)`,
      code: 'BUDGET_EXCEEDED', approved_budget: approved, actual_spend: spent,
    });
  }

  try { hubCampaigns.assertExecutiveSpend(req.user, row, numAmount); }
  catch (error) { return res.status(error.status || 409).json({ error: error.message, code: error.code }); }
  const date = spend_date || new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) return res.status(400).json({ error: 'spend_date must be YYYY-MM-DD' });
  let channelAllocationChecks = [];
  try { channelAllocationChecks = require('../services/marketing-workplan').checkCampaignSpend(row.id,date,numAmount); }
  catch (error) { return res.status(error.status || 400).json({ error: error.message || 'Could not validate the monthly channel allocation' }); }
  const now = Date.now();

  const insertInfo = db.prepare(`INSERT INTO marketing_spend_logs (
    campaign_id, amount, spend_date, description, logged_by, created_at
  ) VALUES (?,?,?,?,?,?)`).run(row.id, numAmount, date, description || null, req.user.id, now);

  db.prepare('UPDATE marketing_campaigns SET actual_spend = actual_spend + ? WHERE id = ?').run(numAmount, row.id);
  require('../services/marketing-workplan').notifyCampaignAllocationSpend(channelAllocationChecks);

  audit(req.user.id, 'marketing_spend_recorded', 'marketing_campaign', row.id, {
    amount: numAmount, spend_date: date, description, spend_id: insertInfo.lastInsertRowid,
  });

  const updated = db.prepare('SELECT * FROM marketing_campaigns WHERE id = ?').get(row.id);
  // 25 Nov 2026 (Super Admin rule, Setup → Operations rules): tell the Super Admin once, when this spend crosses the
  // campaign-budget warning share.
  try {
    const pct = require('../services/ops-rules').getRules().marketing_budget_warn_pct;
    const before = (spent / approved) * 100; const after = ((spent + numAmount) / approved) * 100;
    if (before < pct && after >= pct) {
      const { insertNotification } = require('./notifications');
      for (const u of db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'super_admin'").all()) {
        insertNotification('order_event', 0, { entity_id: `${row.id}:budget-warn:${u.id}`, lead_id: null, user_id: u.id, due_at: null,
          title: `Campaign ${row.id} has used ${Math.round(after)}% of its budget`, message: `${row.title || row.id}: ₹${(spent + numAmount).toLocaleString('en-IN')} of ₹${approved.toLocaleString('en-IN')} spent` });
      }
    }
  } catch (_) { /* never blocks the spend */ }
  res.status(201).json({
    ok: true,
    spend: { id: insertInfo.lastInsertRowid, campaign_id: row.id, amount: numAmount, spend_date: date, description },
    campaign: withNames(updated),
  });
});

// GET /api/marketing/:id/spends — list all logged expenditures
router.get('/:id/spends', marketingAccess('marketing.budgets', 'marketing.campaign_execution', 'V'), (req, res) => {
  const row = db.prepare('SELECT * FROM marketing_campaigns WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Campaign not found' });
  if (!campaignVisible(row, req.user)) return res.status(403).json({ error: 'This campaign is outside your access scope' });

  const spends = db.prepare(`
    SELECT s.*, u.name as logged_by_name FROM marketing_spend_logs s
    LEFT JOIN users u ON u.id = s.logged_by
    WHERE s.campaign_id = ?
    ORDER BY s.created_at DESC
  `).all(row.id);
  // 13 Dec 2026 (spec 2.16): an executive sees only their own logged spend, never the campaign's full spend.
  res.json(req.user.tier === 'sub_marketer' ? spends.filter((x) => Number(x.logged_by) === Number(req.user.id)) : spends);
});

// POST /api/marketing/:id/files — upload campaign collateral / briefs
router.post('/:id/files', marketingAccess('marketing.campaigns', 'marketing.campaign_execution', 'C'), marketingUpload.single('file'), (req, res) => {
  const row = db.prepare('SELECT * FROM marketing_campaigns WHERE id = ?').get(req.params.id);
  if (!row) {
    if (req.file) fs.unlink(req.file.path, () => fs.rmdir(path.dirname(req.file.path), () => {}));
    return res.status(404).json({ error: 'Campaign not found' });
  }
  if (!campaignVisible(row, req.user)) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(403).json({ error: 'This campaign is outside your access scope' });
  }
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

  const fileRow = {
    campaign_id: row.id,
    original_name: req.file.originalname,
    file_path: req.file.filename,
    file_type: req.body.file_type || path.extname(req.file.originalname).replace('.', '') || 'document',
    uploaded_by: req.user.id,
    created_at: Date.now(),
  };

  const info = db.prepare(`INSERT INTO marketing_campaign_files
    (campaign_id, original_name, file_path, file_type, uploaded_by, created_at)
    VALUES (@campaign_id, @original_name, @file_path, @file_type, @uploaded_by, @created_at)`).run(fileRow);

  audit(req.user.id, 'marketing_file_uploaded', 'marketing_campaign', row.id, {
    original_name: fileRow.original_name, file_id: info.lastInsertRowid,
  });

  res.status(201).json({ ...fileRow, id: info.lastInsertRowid });
});

// GET /api/marketing/:id/files — list campaign files
router.get('/:id/files', marketingAccess('marketing.campaigns', 'marketing.campaign_execution', 'V'), (req, res) => {
  const row = db.prepare('SELECT * FROM marketing_campaigns WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Campaign not found' });
  if (!campaignVisible(row, req.user)) return res.status(403).json({ error: 'This campaign is outside your access scope' });

  const files = db.prepare(`
    SELECT f.*, u.name as uploaded_by_name FROM marketing_campaign_files f
    LEFT JOIN users u ON u.id = f.uploaded_by
    WHERE f.campaign_id = ?
    ORDER BY f.created_at DESC
  `).all(row.id);
  res.json(files);
});

// GET /api/marketing/:id/files/:fileId/download — download file
router.get('/:id/files/:fileId/download', marketingAccess('marketing.campaigns', 'marketing.campaign_execution', 'V'), (req, res) => {
  const row = db.prepare('SELECT * FROM marketing_campaigns WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Campaign not found' });
  if (!campaignVisible(row, req.user)) return res.status(403).json({ error: 'This campaign is outside your access scope' });

  const file = db.prepare('SELECT * FROM marketing_campaign_files WHERE id = ? AND campaign_id = ?').get(req.params.fileId, row.id);
  if (!file) return res.status(404).json({ error: 'File not found' });

  const diskPath = uploadPaths.readPath('marketing', row.id, file.file_path);
  if (!fs.existsSync(diskPath)) return res.status(404).json({ error: 'File missing from storage' });
  res.download(diskPath, file.original_name);
});

// PATCH /api/marketing/:id/complete — conclude campaign with results
router.patch('/:id/complete', marketingAccess('marketing.campaigns', 'marketing.campaign_execution', 'E'), (req, res) => {
  const row = db.prepare('SELECT * FROM marketing_campaigns WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Campaign not found' });
  if (!campaignVisible(row, req.user)) return res.status(403).json({ error: 'This campaign is outside your access scope' });

  const canComplete = row.requested_by === req.user.id || MARKETING_MGMT_TIERS.includes(req.user.tier) || req.user.role === 'admin';
  if (!canComplete) return res.status(403).json({ error: 'Only the requester or a management tier can mark this complete' });

  // Idempotent
  if (row.status === 'completed') {
    return res.json({ ...withNames(row), ok: true, already_completed: true });
  }

  if (row.status === 'requested') {
    return res.status(409).json({ error: 'Cannot complete an unapproved campaign' });
  }

  const now = Date.now();
  const results = req.body.results_notes ? String(req.body.results_notes).trim() : (row.results_notes || '');

  db.prepare('UPDATE marketing_campaigns SET status = ?, completed_at = ?, results_notes = ? WHERE id = ?')
    .run('completed', now, results, row.id);

  audit(req.user.id, 'marketing_campaign_completed', 'marketing_campaign', row.id, {
    title: row.title, results_notes: results, actual_spend: row.actual_spend,
  });

  notifyMarketingCampaignCompleted({ ...row, results_notes: results }, req.user.id);
  const updated = db.prepare('SELECT * FROM marketing_campaigns WHERE id = ?').get(row.id);
  res.json(withNames(updated));
});

// POST /api/marketing/:id/cancel — cancel campaign
router.post('/:id/cancel', marketingAccess('marketing.campaigns', 'marketing.campaign_execution', 'E'), (req, res) => {
  const row = db.prepare('SELECT * FROM marketing_campaigns WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Campaign not found' });
  if (!campaignVisible(row, req.user)) return res.status(403).json({ error: 'This campaign is outside your access scope' });

  const canCancel = row.requested_by === req.user.id || MARKETING_MGMT_TIERS.includes(req.user.tier) || req.user.role === 'admin';
  if (!canCancel) return res.status(403).json({ error: 'Only the requester or management can cancel this campaign' });

  if (row.status === 'completed' || row.status === 'cancelled') {
    return res.status(409).json({ error: `Campaign is already ${row.status}` });
  }

  const reason = req.body.reason ? String(req.body.reason).trim() : 'Cancelled by user';
  db.prepare('UPDATE marketing_campaigns SET status = ?, results_notes = ? WHERE id = ?')
    .run('cancelled', reason, row.id);

  audit(req.user.id, 'marketing_campaign_cancelled', 'marketing_campaign', row.id, {
    title: row.title, reason,
  });

  const updated = db.prepare('SELECT * FROM marketing_campaigns WHERE id = ?').get(row.id);
  res.json(withNames(updated));
});

function computeCampaignMetrics(row) {
  // Attributed leads query: matches campaign_id directly or source_detail matching id / utm / title
  const leads = db.prepare(`
    SELECT l.*, u.name as owner_name FROM leads l
    LEFT JOIN users u ON u.id = l.owner_id
    WHERE l.campaign_id = ?
       OR (l.source_detail IS NOT NULL AND (l.source_detail = ? OR l.source_detail = ? OR l.source_detail = ?))
    ORDER BY l.created_at DESC
  `).all(row.id, row.id, row.utm_campaign, row.title);

  const totalLeads = leads.length;
  const leadsByStatus = { new: 0, assigned: 0, contacted: 0, quoted: 0, won: 0, lost: 0 };
  leads.forEach((l) => {
    if (leadsByStatus[l.status] !== undefined) leadsByStatus[l.status]++;
  });

  const leadIds = leads.map((l) => l.id);
  let quotationsCount = 0;
  let quotationsValue = 0;
  let wonOrdersCount = 0;
  let wonRevenue = 0;

  if (leadIds.length > 0) {
    const placeholders = leadIds.map(() => '?').join(',');
    const quotes = db.prepare(`SELECT * FROM quotations WHERE lead_id IN (${placeholders})`).all(...leadIds);
    quotationsCount = quotes.length;
    // Business rule (15 Oct 2026): quotation value, won revenue and therefore ROAS are measured
    // BEFORE GST (net_amount); legacy rows without net_amount fall back to amount.
    const beforeGst = (row) => Number(row.net_amount) || parseFloat(row.amount) || 0;
    quotationsValue = quotes.reduce((acc, q) => acc + beforeGst(q), 0);

    const orders = db.prepare(`SELECT * FROM orders WHERE lead_id IN (${placeholders})`).all(...leadIds);
    wonOrdersCount = orders.length;
    wonRevenue = orders.reduce((acc, o) => acc + beforeGst(o), 0);
  }

  const effectiveBudget = row.approved_budget != null ? row.approved_budget : (row.budget || 0);
  const spend = row.actual_spend || 0;
  const costPerLead = totalLeads > 0 ? +(spend / totalLeads).toFixed(2) : 0;
  const costPerAcquisition = wonOrdersCount > 0 ? +(spend / wonOrdersCount).toFixed(2) : 0;
  const roas = spend > 0 ? +(wonRevenue / spend).toFixed(2) : (wonRevenue > 0 ? 999 : 0);
  const conversionRate = totalLeads > 0 ? +((wonOrdersCount / totalLeads) * 100).toFixed(1) : 0;
  const budgetUtilization = effectiveBudget > 0 ? +((spend / effectiveBudget) * 100).toFixed(1) : 0;

  return {
    summary: {
      budget: row.budget,
      approved_budget: row.approved_budget,
      actual_spend: spend,
      budget_utilization_pct: budgetUtilization,
      total_leads: totalLeads,
      leads_by_status: leadsByStatus,
      quotations_count: quotationsCount,
      quotations_value: quotationsValue,
      won_orders_count: wonOrdersCount,
      won_revenue: wonRevenue,
      cost_per_lead: costPerLead,
      cost_per_acquisition: costPerAcquisition,
      roas,
      conversion_rate: conversionRate,
    },
    leads,
  };
}

// GET /api/marketing/:id/analytics — closed-loop lead attribution and ROI metrics
router.get('/:id/analytics', marketingAccess('marketing.analytics', 'marketing.campaign_execution', 'V'), (req, res) => {
  const row = db.prepare('SELECT * FROM marketing_campaigns WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Campaign not found' });
  if (!campaignVisible(row, req.user)) return res.status(403).json({ error: 'This campaign is outside your access scope' });

  const { summary, leads } = computeCampaignMetrics(row);

  res.json({
    campaign: withNames(row),
    summary,
    leads,
  });
});

// GET /api/marketing/:id/history — comprehensive audit and lifecycle activity timeline
router.get('/:id/history', marketingAccess('marketing.campaigns', 'marketing.campaign_execution', 'V'), (req, res) => {
  const row = db.prepare('SELECT * FROM marketing_campaigns WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Campaign not found' });
  if (!campaignVisible(row, req.user)) return res.status(403).json({ error: 'This campaign is outside your access scope' });

  const audits = db.prepare(`
    SELECT a.*, u.name as actor_name FROM audit_logs a
    LEFT JOIN users u ON u.id = a.actor_id
    WHERE a.entity_type = 'marketing_campaign' AND a.entity_id = ?
    ORDER BY a.created_at ASC
  `).all(row.id);

  const spends = db.prepare(`
    SELECT s.*, u.name as logged_by_name FROM marketing_spend_logs s
    LEFT JOIN users u ON u.id = s.logged_by
    WHERE s.campaign_id = ?
    ORDER BY s.created_at ASC
  `).all(row.id);

  const files = db.prepare(`
    SELECT f.*, u.name as uploaded_by_name FROM marketing_campaign_files f
    LEFT JOIN users u ON u.id = f.uploaded_by
    WHERE f.campaign_id = ?
    ORDER BY f.created_at ASC
  `).all(row.id);

  const leads = db.prepare(`
    SELECT id, name, company, product, state, status, created_at FROM leads
    WHERE campaign_id = ? OR (source_detail IS NOT NULL AND (source_detail = ? OR source_detail = ? OR source_detail = ?))
    ORDER BY created_at ASC
  `).all(row.id, row.id, row.utm_campaign, row.title);

  // Synthesize events into a unified chronological timeline
  const timeline = [];
  timeline.push({ kind: 'campaign_requested', created_at: row.created_at, actor_id: row.requested_by });
  if (row.decided_at) {
    timeline.push({ kind: 'campaign_' + row.status, created_at: row.decided_at, actor_id: row.decided_by, notes: row.decision_notes });
  }
  if (row.activated_at) {
    timeline.push({ kind: 'campaign_activated', created_at: row.activated_at, actor_id: row.activated_by });
  }
  spends.forEach((s) => {
    timeline.push({ kind: 'spend_recorded', created_at: s.created_at, amount: s.amount, date: s.spend_date, description: s.description });
  });
  files.forEach((f) => {
    timeline.push({ kind: 'file_uploaded', created_at: f.created_at, file_name: f.original_name });
  });
  leads.forEach((l) => {
    timeline.push({ kind: 'lead_generated', created_at: l.created_at, lead_id: l.id, customer: l.name, product: l.product });
  });
  if (row.completed_at) {
    timeline.push({ kind: 'campaign_completed', created_at: row.completed_at, notes: row.results_notes });
  }

  timeline.sort((a, b) => (b.created_at || 0) - (a.created_at || 0));

  res.json({
    campaign: withNames(row),
    timeline,
    spends,
    files,
    audits,
  });
});

module.exports = router;
module.exports.CHANNELS = CHANNELS;
module.exports.CAMPAIGN_TYPES = CAMPAIGN_TYPES;
module.exports.computeCampaignMetrics = computeCampaignMetrics;
module.exports.campaignVisible = campaignVisible;
