'use strict';

/**
 * Digital Marketing hub - channel execution, channel metrics, imports, integrations and webhooks (13 Dec 2026).
 * Six channels (management diagram 3A-3F), each with its own record types and fields (an SEO activity is not a Meta ad
 * set is not a YouTube video), its own metrics and derived figures, owner / due date / priority / status / evidence /
 * review history (audit_logs) on every record.
 * Data sources are always labelled: manual entry, CSV import, webhook or API. A provider shows "Connected and verified"
 * only after a real check succeeds; without credentials it says "Not configured" and the internal workflow carries on
 * with manual entry or import (brief s51). No live advertising account, website or social profile is changed here.
 */
const C = require('./marketing-hub-core');
const { db, fail, num, txt, money, isDate, isManager, isSA, isIT, guard, audit, notify, managerIds, saIds, CHANNELS } = C;

const S = (key, label, options, extra) => ({ key, label, type: 'select', options, ...(extra || {}) });
const T = (key, label, extra) => ({ key, label, type: 'text', ...(extra || {}) });
const N = (key, label, extra) => ({ key, label, type: 'number', ...(extra || {}) });
const U = (key, label, extra) => ({ key, label, type: 'url', ...(extra || {}) });
const A = (key, label, extra) => ({ key, label, type: 'textarea', ...(extra || {}) });
const VIDEO_STAGES = ['brief', 'script', 'recording', 'editing', 'thumbnail', 'review', 'approval', 'publishing', 'tracking'];
const VIDEO_STAGE_LABEL = { brief: 'Video brief', script: 'Script', recording: 'Recording', editing: 'Editing', thumbnail: 'Thumbnail', review: 'Review', approval: 'Approval', publishing: 'Publishing', tracking: 'Performance tracking' };

const RECORD_TYPES = {
  seo: {
    seo_activity: { label: 'SEO activity', evidence: true, fields: [S('activity', 'Activity', ['Technical SEO audit', 'Keyword mapping', 'Keyword research', 'Title & meta description', 'H1 optimisation', 'Schema markup', 'Page optimisation', 'Image alt text', 'Internal links', 'Blog', 'Landing page', 'Backlink building', 'Google Business Profile', 'Local SEO', 'Search Console review', 'Core Web Vitals', 'Organic traffic review'], { required: true }), U('page_url', 'Page URL', { required: true, column: 'page_url' }), T('keyword', 'Target keyword'), A('notes', 'What was done / found')] },
    keyword: { label: 'Keyword', fields: [T('keyword', 'Keyword', { required: true }), U('page_url', 'Mapped page', { column: 'page_url' }), N('search_volume', 'Monthly search volume'), N('current_rank', 'Current rank'), N('target_rank', 'Target rank'), S('intent', 'Intent', ['Commercial', 'Informational', 'Navigational', 'Local'])] },
    backlink: { label: 'Backlink', evidence: true, fields: [U('source_url', 'Linking page', { required: true }), U('page_url', 'Our page', { column: 'page_url' }), T('anchor', 'Anchor text'), N('domain_rating', 'Domain rating'), S('link_status', 'Link status', ['Live', 'Pending', 'Lost'])] },
  },
  meta: {
    account_ref: { label: 'Account & tracking', fields: [T('business_manager_id', 'Business Manager ID'), T('external_id', 'Ad account ID', { column: 'external_id', required: true }), S('pixel_status', 'Pixel / conversion tracking', ['Verified', 'Not verified', 'Not installed'], { required: true }), S('conversions_api', 'Conversions API', ['Connected', 'Not connected']), S('platform_spend_limit', 'Account spending limit in Meta', ['Set and verified', 'Set - not verified', 'Not set'], { required: true }), N('platform_spend_limit_amount', 'Spending limit (₹)', { financial: true }), S('access_review', 'User access reviewed', ['Reviewed', 'Needs review'])] },
    audience: { label: 'Audience', fields: [S('audience_type', 'Audience type', ['Core', 'Custom', 'Lookalike', 'Retargeting'], { required: true }), A('definition', 'Definition (interests, locations, exclusions)', { required: true }), N('estimated_size', 'Estimated size')] },
    ad_set: { label: 'Ad set', fields: [T('external_id', 'Ad set ID', { column: 'external_id' }), T('platform_campaign_id', 'Meta campaign ID'), T('placements', 'Placements'), N('daily_budget', 'Daily budget in Meta (₹)', { financial: true }), N('lifetime_budget', 'Lifetime budget in Meta (₹)', { financial: true }), T('optimisation_goal', 'Optimisation goal')] },
    ad: { label: 'Ad / creative variant', fields: [T('external_id', 'Ad ID', { column: 'external_id' }), T('creative_variant', 'Creative variant', { required: true }), S('ab_group', 'A/B group', ['A', 'B', 'C', 'Not in a test']), T('content_id', 'Approved content ID'), T('cta', 'Call to action')] },
    lead_form: { label: 'Lead form', fields: [T('external_id', 'Form ID', { column: 'external_id', required: true }), T('form_name', 'Form name'), S('crm_mapping', 'CRM intake mapping', ['Mapped to CRM intake', 'Not mapped'], { required: true }), T('fields', 'Questions asked')] },
    whatsapp_ref: { label: 'WhatsApp campaign', fields: [T('external_id', 'Campaign / ad reference', { column: 'external_id' }), S('click_to_whatsapp', 'Click-to-WhatsApp', ['Yes', 'No']), T('number_ref', 'Business number (last 4 digits)')] },
  },
  google: {
    campaign_ref: { label: 'Google campaign', fields: [S('google_campaign_type', 'Campaign type', ['Search', 'Display', 'YouTube', 'Performance Max'], { required: true }), T('external_id', 'Google campaign ID', { column: 'external_id' }), T('location_targeting', 'Location targeting'), S('device_targeting', 'Devices', ['All', 'Mobile', 'Desktop', 'Tablet']), T('bidding', 'Bidding strategy'), N('daily_budget', 'Daily budget in Google Ads (₹)', { financial: true }), S('conversion_tag', 'Conversion tag', ['Verified', 'Not verified', 'Missing'], { required: true })] },
    keyword: { label: 'Keyword', fields: [T('keyword', 'Keyword', { required: true }), S('match_type', 'Match type', ['Exact', 'Phrase', 'Broad'], { required: true }), N('quality_score', 'Quality Score (1-10)', { max: 10 }), N('max_cpc', 'Max CPC (₹)', { financial: true }), T('ad_group', 'Ad group')] },
    search_term: { label: 'Search term', fields: [T('term', 'Search term', { required: true }), S('action', 'Action', ['Add as keyword', 'Add as negative', 'No action'], { required: true }), N('clicks', 'Clicks'), N('cost', 'Cost (₹)', { financial: true })] },
    landing_page: { label: 'Landing page', evidence: true, fields: [U('page_url', 'Landing page', { required: true, column: 'page_url' }), S('page_status', 'Status', ['OK', 'Needs work']), S('lead_capture', 'Enquiry route', ['Website landing-page form', 'Google lead form'], { required: true })] },
    recommendation: { label: 'Optimisation note', fields: [A('recommendation', 'Recommendation', { required: true }), S('impact', 'Expected impact', ['High', 'Medium', 'Low'])] },
  },
  youtube: {
    video: { label: 'Video', pipeline: true, fields: [S('video_format', 'Format', ['Long video', 'Short'], { required: true }), T('seo_title', 'SEO title'), A('description', 'Description'), T('tags', 'Tags'), U('thumbnail_url', 'Thumbnail'), T('playlist', 'Playlist'), S('end_screen', 'End screen', ['Yes', 'No']), S('cards', 'Cards', ['Yes', 'No']), U('page_url', 'Published video URL', { column: 'page_url' })] },
    playlist: { label: 'Playlist', fields: [T('playlist_name', 'Playlist', { required: true }), U('page_url', 'Playlist URL', { column: 'page_url' })] },
    branding: { label: 'Channel branding', evidence: true, fields: [S('item', 'Branding item', ['Banner', 'Logo', 'About section', 'Links', 'Channel trailer'], { required: true }), A('notes', 'Change')] },
  },
  website: {
    change_request: { label: 'Website change request', approval: true, evidence: true, fields: [S('change_type', 'Change', ['Product update', 'Page update', 'Media update', 'Contact form', 'WhatsApp link', 'Broken link fix', 'Analytics / tracking tag', 'SEO improvement', 'Conversion (CRO) change', 'Speed', 'Security'], { required: true }), U('page_url', 'Page', { column: 'page_url' }), A('description', 'What should change', { required: true })] },
    health_check: { label: 'Health check', evidence: true, fields: [S('check_type', 'Check', ['Speed', 'Security', 'Uptime', 'Forms', 'Broken links', 'Tracking tags'], { required: true }), S('result', 'Result', ['OK', 'Issue found'], { required: true }), N('score', 'Score (0-100)', { max: 100 }), A('finding', 'Finding')] },
  },
  social: {
    profile: { label: 'Profile', fields: [S('platform', 'Platform', ['Facebook', 'Instagram', 'LinkedIn', 'X', 'Other'], { required: true }), U('page_url', 'Profile URL', { column: 'page_url' }), S('branding', 'Branding', ['Consistent', 'Needs update']), S('access_security', 'Access & security', ['Verified', 'Needs review'], { required: true }), S('two_factor', 'Two-factor login', ['On', 'Off'])] },
    post: { label: 'Post / story / reel', evidence: true, fields: [S('platform', 'Platform', ['Facebook', 'Instagram', 'LinkedIn', 'X', 'Other'], { required: true }), S('format', 'Format', ['Post', 'Story', 'Reel', 'Carousel', 'Video'], { required: true }), T('content_id', 'Approved content ID'), U('page_url', 'Published link', { column: 'page_url' })] },
    inbox_review: { label: 'Inbox & response SLA', fields: [S('platform', 'Platform', ['Facebook', 'Instagram', 'LinkedIn', 'X', 'Other'], { required: true }), N('messages', 'Messages'), N('avg_response_minutes', 'Average response (minutes)'), N('sla_minutes', 'Response SLA (minutes)'), N('reviews_answered', 'Reviews answered'), N('moderation_actions', 'Moderation actions'), N('genuine_enquiries', 'Genuine sales enquiries sent to CRM intake')] },
    review: { label: 'Customer review', fields: [S('platform', 'Platform', ['Google', 'Facebook', 'LinkedIn', 'Other'], { required: true }), N('rating', 'Rating (1-5)', { max: 5 }), S('response_status', 'Response', ['Responded', 'Pending'], { required: true })] },
  },
};

const M = (key, label, extra) => ({ key, label, ...(extra || {}) });
const METRICS = {
  seo: [M('impressions', 'Organic impressions'), M('clicks', 'Organic clicks'), M('organic_sessions', 'Organic sessions'), M('indexed_pages', 'Indexed pages', { last: true }), M('avg_position', 'Average position', { avg: true }), M('keywords_top10', 'Keywords in top 10', { last: true }), M('visibility_pct', 'Search visibility (%)', { avg: true, pct: true })],
  meta: [M('spend', 'Spend (₹)', { financial: true }), M('reach', 'Reach'), M('impressions', 'Impressions'), M('clicks', 'Clicks'), M('leads', 'Platform leads'), M('conversions', 'Conversions')],
  google: [M('spend', 'Spend (₹)', { financial: true }), M('impressions', 'Impressions'), M('clicks', 'Clicks'), M('leads', 'Platform leads'), M('conversions', 'Conversions')],
  youtube: [M('views', 'Views'), M('watch_time_minutes', 'Watch time (minutes)'), M('avg_view_duration_sec', 'Average view duration (s)', { avg: true }), M('retention_pct', 'Audience retention (%)', { avg: true, pct: true }), M('impressions', 'Impressions'), M('thumbnail_ctr_pct', 'Thumbnail CTR (%)', { avg: true, pct: true }), M('subscribers_gained', 'Subscribers gained'), M('engagements', 'Engagements')],
  website: [M('sessions', 'Sessions'), M('users', 'Users'), M('form_submissions', 'Form submissions'), M('uptime_pct', 'Availability (%)', { avg: true, pct: true }), M('page_speed_score', 'Page speed score', { avg: true }), M('broken_links', 'Broken links', { last: true })],
  social: [M('reach', 'Reach'), M('impressions', 'Impressions'), M('followers', 'Followers', { last: true }), M('engagements', 'Engagements'), M('clicks', 'Clicks'), M('messages', 'Messages'), M('avg_response_minutes', 'Average response (minutes)', { avg: true })],
};
const ratio = (a, b, k = 1) => (num(b) > 0 ? money(num(a) / num(b) * k) : null);

/* ---------------------------------------------------------------- channel records */
function recordRow(id) { return db.prepare('SELECT * FROM marketing_channel_records WHERE id=?').get(String(id || '')); }
function cleanData(user, channel, type, body, old = {}) {
  const def = RECORD_TYPES[channel][type]; const data = { ...old }; const cols = {};
  for (const f of def.fields) {
    const raw = body[f.key]; if (raw === undefined) continue;
    if (f.financial && !isManager(user)) { if (raw !== '' && raw != null) fail(403, `${f.label} is a budget figure for the Marketing Manager`); continue; }
    let v = raw === null ? '' : raw;
    if (f.type === 'number') { if (v === '') v = null; else { v = Number(v); if (!Number.isFinite(v) || v < 0 || (f.max != null && v > f.max)) fail(400, `${f.label} must be a number${f.max != null ? ` from 0 to ${f.max}` : ' of 0 or more'}`); } }
    else if (f.type === 'select') { v = txt(v, 80); if (v && !f.options.includes(v)) fail(400, `Choose a valid ${f.label}`); }
    else if (f.type === 'url') v = v ? C.safeUrl(v, f.label) : '';
    else v = txt(v, f.type === 'textarea' ? 4000 : 300);
    if (f.column) cols[f.column] = v || null; else data[f.key] = v;
  }
  for (const f of def.fields.filter((x) => x.required)) { const v = f.column ? (cols[f.column] !== undefined ? cols[f.column] : old.__cols && old.__cols[f.column]) : data[f.key]; if (v == null || v === '') fail(400, `${f.label} is required`); }
  delete data.__cols;
  return { data, cols };
}
function visibleRecord(user, r) { return !!r && (isManager(user) || Number(r.owner_id) === Number(user.id) || Number(r.created_by) === Number(user.id)); }
function shapeRecord(user, r, names) {
  let data = {}; try { data = JSON.parse(r.data_json || '{}'); } catch (_) { data = {}; }
  const def = (RECORD_TYPES[r.channel] || {})[r.record_type] || { fields: [] };
  if (!isManager(user)) for (const f of def.fields) if (f.financial) delete data[f.key];
  return { ...r, data, data_json: undefined, owner: names.get(Number(r.owner_id)) || null, type_label: def.label || r.record_type, stage_label: r.stage ? VIDEO_STAGE_LABEL[r.stage] || r.stage : null, overdue: !!r.due_date && r.due_date < C.istToday() && !['done', 'cancelled', 'rejected'].includes(r.status) };
}
function listRecords(user, channel, q = {}) {
  guard(user); C.validChannel(channel); C.assertChannel(user, channel); const names = C.nameMap();
  let rows = db.prepare('SELECT * FROM marketing_channel_records WHERE channel=? ORDER BY COALESCE(due_date, \'9999\'), created_at DESC').all(channel).filter((r) => visibleRecord(user, r));
  if (q.type) rows = rows.filter((r) => r.record_type === q.type);
  if (q.status) rows = rows.filter((r) => r.status === q.status || (q.status === 'overdue' && r.due_date && r.due_date < C.istToday() && !['done', 'cancelled'].includes(r.status)));
  if (q.owner) rows = rows.filter((r) => String(r.owner_id) === String(q.owner));
  if (q.campaign) rows = rows.filter((r) => r.campaign_id === q.campaign);
  if (q.q) { const s = String(q.q).toLowerCase(); rows = rows.filter((r) => `${r.id} ${r.title} ${r.page_url || ''} ${r.external_id || ''} ${r.data_json}`.toLowerCase().includes(s)); }
  const page = Math.max(1, Number(q.page) || 1); const size = 25;
  return { total: rows.length, page, size, rows: rows.slice((page - 1) * size, page * size).map((r) => shapeRecord(user, r, names)) };
}
function createRecord(user, channel, body = {}) {
  guard(user, 'C'); C.validChannel(channel); C.assertChannel(user, channel);
  const type = txt(body.record_type, 40); const def = (RECORD_TYPES[channel] || {})[type]; if (!def) fail(400, 'Choose what you are recording for this channel');
  const title = txt(body.title, 180); if (title.length < 3) fail(400, 'Give the record a title');
  const { data, cols } = cleanData(user, channel, type, body);
  let ownerId = user.id;
  if (body.owner_id && Number(body.owner_id) !== Number(user.id)) {
    C.assertManager(user, 'Only the Marketing Manager assigns channel work to others');
    const o = db.prepare("SELECT id, name, tier, designation FROM users WHERE id=? AND is_active=1 AND tier IN ('marketing_manager','sub_marketer')").get(Number(body.owner_id));
    if (!o) fail(400, 'Choose an active marketing employee'); if (!C.userChannels(o).includes(channel)) fail(400, `${o.name}'s responsibilities do not include ${CHANNELS[channel].label}`); ownerId = o.id;
  }
  const due = txt(body.due_date, 10) || null; if (due && !isDate(due)) fail(400, 'Enter a valid due date');
  const campaignId = txt(body.campaign_id, 40) || null;
  if (campaignId) { const camp = db.prepare('SELECT * FROM marketing_campaigns WHERE id=?').get(campaignId); if (!camp || !require('../routes/marketing').campaignVisible(camp, user)) fail(404, 'Campaign not found'); }
  const id = C.nextId('marketing_channel_records', 'MCR-'); const now = Date.now();
  const status = def.approval ? 'requested' : 'planned'; const stage = def.pipeline ? 'brief' : null;
  db.prepare(`INSERT INTO marketing_channel_records (id,channel,record_type,title,campaign_id,owner_id,status,stage,priority,due_date,page_url,external_id,data_json,created_by,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, channel, type, title, campaignId, ownerId, status, stage, ['low', 'medium', 'high', 'urgent'].includes(body.priority) ? body.priority : 'medium', due,
    cols.page_url || null, cols.external_id || null, JSON.stringify(data), user.id, now, now);
  audit(user, 'marketing_channel_record_created', 'marketing_channel_record', id, { channel, record_type: type, owner_id: ownerId, title });
  if (ownerId !== user.id) notify([ownerId], `mcr:${id}:assigned`, `New ${CHANNELS[channel].label} work: ${title}`, `${def.label}${due ? `, due ${due}` : ''}`);
  if (def.approval) notify(managerIds().filter((m) => m !== user.id), `mcr:${id}:approve`, `Website change to approve: ${title}`, data.change_type || '');
  return { id, status, stage };
}
function updateRecord(user, id, body = {}) {
  guard(user, 'E'); const r = recordRow(id); if (!visibleRecord(user, r)) fail(404, 'Record not found');
  if (!isManager(user) && Number(r.owner_id) !== Number(user.id)) fail(403, 'This work belongs to another person');
  const def = RECORD_TYPES[r.channel][r.record_type]; let old = {}; try { old = JSON.parse(r.data_json || '{}'); } catch (_) { old = {}; }
  const { data, cols } = cleanData(user, r.channel, r.record_type, body, { ...old, __cols: { page_url: r.page_url, external_id: r.external_id } });
  const now = Date.now(); let status = r.status; const evidence = body.evidence_url === undefined ? r.evidence_url : C.safeUrl(body.evidence_url, 'evidence link');
  if (body.status != null && body.status !== r.status) {
    status = txt(body.status, 20);
    const allowed = def.approval ? ['in_progress', 'done', 'blocked', 'cancelled'] : ['planned', 'in_progress', 'in_review', 'done', 'blocked', 'cancelled'];
    if (!allowed.includes(status)) fail(400, 'Choose a valid status');
    if (def.pipeline) fail(409, 'Move a video through its stages with the stage buttons');
    if (def.approval && ['requested', 'rejected'].includes(r.status) && status !== 'cancelled') fail(409, 'A website change starts only after the Marketing Manager approves it', 'NOT_APPROVED');
    if (status === 'done' && def.evidence && !evidence && !(cols.page_url || r.page_url)) fail(400, 'Add the evidence link (screenshot, live page or report) before marking it done');
    if (!isManager(user) && status === 'cancelled') fail(403, 'Only the Marketing Manager cancels channel work');
  }
  let ownerId = r.owner_id;
  if (body.owner_id !== undefined && Number(body.owner_id) !== Number(r.owner_id)) {
    C.assertManager(user, 'Only the Marketing Manager reassigns work');
    const reason = txt(body.reason, 300); if (reason.length < 5) fail(400, 'Give a reason for the reassignment');
    const o = db.prepare("SELECT id, name, tier, designation FROM users WHERE id=? AND is_active=1 AND tier IN ('marketing_manager','sub_marketer')").get(Number(body.owner_id));
    if (!o) fail(400, 'Choose an active marketing employee'); if (!C.userChannels(o).includes(r.channel)) fail(400, `${o.name}'s responsibilities do not include ${CHANNELS[r.channel].label}`); ownerId = o.id;
    notify([o.id], `mcr:${r.id}:reassigned:${o.id}`, `Channel work reassigned to you: ${r.title}`, reason);
  }
  db.prepare(`UPDATE marketing_channel_records SET title=?, data_json=?, page_url=?, external_id=?, status=?, evidence_url=?, owner_id=?, due_date=?, priority=?, review_note=COALESCE(?, review_note), updated_at=?, completed_at=? WHERE id=?`)
    .run(txt(body.title, 180) || r.title, JSON.stringify(data), cols.page_url !== undefined ? cols.page_url : r.page_url, cols.external_id !== undefined ? cols.external_id : r.external_id, status, evidence, ownerId,
      body.due_date === undefined ? r.due_date : (isDate(body.due_date) ? body.due_date : null), ['low', 'medium', 'high', 'urgent'].includes(body.priority) ? body.priority : r.priority,
      body.review_note ? txt(body.review_note, 1000) : null, now, status === 'done' && r.status !== 'done' ? now : r.completed_at, r.id);
  audit(user, 'marketing_channel_record_updated', 'marketing_channel_record', r.id, { previous_status: r.status, status, owner: { old: r.owner_id, new: ownerId }, reason: body.reason || null });
  return { id: r.id, status };
}
function decideRecord(user, id, body = {}) {
  guard(user, 'A'); C.assertManager(user, 'Only the Marketing Manager approves website changes');
  const r = recordRow(id); if (!r) fail(404, 'Record not found');
  const def = RECORD_TYPES[r.channel][r.record_type]; if (!def.approval) fail(400, 'This record does not need approval');
  if (r.status !== 'requested') fail(409, 'This change is not waiting for approval');
  if (Number(r.created_by) === Number(user.id) && !isSA(user)) fail(403, 'You cannot approve your own change request', 'OWN_REQUEST');
  const decision = txt(body.decision, 20); if (!['approved', 'rejected'].includes(decision)) fail(400, 'Choose approve or reject');
  const note = txt(body.note, 1000); if (decision === 'rejected' && note.length < 5) fail(400, 'Give a reason');
  db.prepare('UPDATE marketing_channel_records SET status=?, approved_by=?, approved_at=?, review_note=?, updated_at=? WHERE id=?').run(decision, user.id, Date.now(), note || null, Date.now(), r.id);
  audit(user, `marketing_channel_record_${decision}`, 'marketing_channel_record', r.id, { note });
  notify([r.owner_id, r.created_by], `mcr:${r.id}:${decision}`, `Website change ${decision}: ${r.title}`, note || '');
  return { id: r.id, status: decision };
}
/** YouTube workflow: brief -> script -> recording -> editing -> thumbnail -> review -> approval -> publishing -> tracking. */
function advanceVideo(user, id, body = {}) {
  guard(user, 'E'); const r = recordRow(id); if (!visibleRecord(user, r)) fail(404, 'Record not found');
  const def = RECORD_TYPES[r.channel][r.record_type]; if (!def.pipeline) fail(400, 'Only videos move through stages');
  const i = VIDEO_STAGES.indexOf(r.stage); const to = VIDEO_STAGES[i + 1]; if (!to) fail(409, 'This video is already in performance tracking');
  if (r.stage === 'approval') {
    C.assertManager(user, 'The Marketing Manager approves the video before publishing');
    if (Number(r.owner_id) === Number(user.id) && !isSA(user)) fail(403, 'You cannot approve your own video', 'OWN_REQUEST');
  } else if (!isManager(user) && Number(r.owner_id) !== Number(user.id)) fail(403, 'This video belongs to another person');
  const pageUrl = body.page_url ? C.safeUrl(body.page_url, 'published video URL') : r.page_url;
  if (to === 'tracking' && !pageUrl) fail(400, 'Record the published video URL to finish publishing');
  const now = Date.now();
  db.prepare("UPDATE marketing_channel_records SET stage=?, status=?, page_url=?, approved_by=CASE WHEN ?='publishing' THEN ? ELSE approved_by END, approved_at=CASE WHEN ?='publishing' THEN ? ELSE approved_at END, updated_at=?, completed_at=CASE WHEN ?='tracking' THEN ? ELSE completed_at END WHERE id=?")
    .run(to, to === 'tracking' ? 'done' : to === 'approval' ? 'in_review' : 'in_progress', pageUrl, to, user.id, to, now, now, to, now, r.id);
  audit(user, 'marketing_video_stage_advanced', 'marketing_channel_record', r.id, { from: r.stage, to, note: txt(body.note, 500) || null });
  if (to === 'approval') notify(managerIds().filter((m) => m !== user.id), `mcr:${r.id}:approval`, `Video to approve: ${r.title}`, 'YouTube workflow');
  return { id: r.id, stage: to };
}
function recordHistory(user, id) {
  guard(user); const r = recordRow(id); if (!visibleRecord(user, r)) fail(404, 'Record not found');
  return db.prepare("SELECT a.action, a.details, a.created_at, u.name actor FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id WHERE a.entity_type='marketing_channel_record' AND a.entity_id=? ORDER BY a.created_at DESC").all(r.id);
}

/* ---------------------------------------------------------------- channel metrics */
function cleanMetrics(user, channel, raw) {
  const out = {}; const defs = METRICS[channel];
  for (const d of defs) {
    const v = raw ? raw[d.key] : undefined; if (v === undefined || v === null || v === '') continue;
    if (d.financial && !isManager(user)) fail(403, 'Spend figures are entered by the Marketing Manager');
    const n = Number(v); if (!Number.isFinite(n) || n < 0 || (d.pct && n > 100)) fail(400, `${d.label} must be ${d.pct ? 'between 0 and 100' : 'zero or more'}`);
    out[d.key] = n;
  }
  return out;
}
function upsertMetric(user, channel, date, campaignKey, refKey, metrics, source, batchId) {
  const old = db.prepare('SELECT * FROM marketing_channel_metrics WHERE channel=? AND metric_date=? AND campaign_key=? AND ref_key=?').get(channel, date, campaignKey, refKey);
  const now = Date.now();
  if (!old) {
    db.prepare('INSERT INTO marketing_channel_metrics (channel,metric_date,campaign_key,ref_key,source,metrics_json,import_batch_id,entered_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(channel, date, campaignKey, refKey, source, JSON.stringify(metrics), batchId || null, user ? user.id : null, now, now);
    return 'inserted';
  }
  let prev = {}; try { prev = JSON.parse(old.metrics_json || '{}'); } catch (_) { prev = {}; }
  // Empty values never overwrite a reliable figure; identical rows are skipped (duplicate import protection).
  const merged = { ...prev, ...metrics };
  if (JSON.stringify(merged) === JSON.stringify(prev)) return 'skipped';
  db.prepare('UPDATE marketing_channel_metrics SET metrics_json=?, source=?, import_batch_id=COALESCE(?, import_batch_id), entered_by=?, updated_at=? WHERE id=?').run(JSON.stringify(merged), source, batchId || null, user ? user.id : null, now, old.id);
  return 'updated';
}
function campaignKeyFor(user, id) {
  const cid = txt(id, 40); if (!cid) return '';
  const camp = db.prepare('SELECT * FROM marketing_campaigns WHERE id=?').get(cid);
  if (!camp || !require('../routes/marketing').campaignVisible(camp, user)) fail(404, `Campaign ${cid} not found`);
  return cid;
}
function saveMetrics(user, channel, body = {}) {
  guard(user, 'E'); C.validChannel(channel); C.assertChannel(user, channel);
  const date = txt(body.metric_date, 10); if (!isDate(date) || date > C.istToday()) fail(400, 'Enter a valid reporting date (not in the future)');
  const metrics = cleanMetrics(user, channel, body.metrics || body); if (!Object.keys(metrics).length) fail(400, 'Enter at least one figure');
  const result = upsertMetric(user, channel, date, campaignKeyFor(user, body.campaign_id), txt(body.ref_key, 80), metrics, 'manual');
  audit(user, 'marketing_channel_metrics_saved', 'marketing_channel_metrics', `${channel}:${date}:${txt(body.campaign_id, 40)}`, { metrics, result, source: 'manual' });
  return { result };
}
function importMetrics(user, channel, body = {}, source = 'import') {
  guard(user, 'E'); C.validChannel(channel); if (source === 'import') C.assertChannel(user, channel);
  const rows = Array.isArray(body.rows) ? body.rows : []; if (!rows.length) fail(400, 'The file has no rows'); if (rows.length > 5000) fail(413, 'Import up to 5,000 rows at a time');
  const id = C.nextId('marketing_import_batches', 'MIB-'); const counts = { inserted: 0, updated: 0, skipped: 0 }; const errors = [];
  db.transaction(() => {
    rows.forEach((r, i) => {
      try {
        const date = txt(r.date || r.metric_date || r.day, 10); if (!isDate(date)) fail(400, 'date must be YYYY-MM-DD');
        const metrics = cleanMetrics(user, channel, r); if (!Object.keys(metrics).length) { counts.skipped += 1; return; }
        counts[upsertMetric(user, channel, date, campaignKeyFor(user, r.campaign_id), txt(r.ref || r.ref_key || r.ad_id || r.keyword, 80), metrics, source, id)] += 1;
      } catch (e) { errors.push({ row: i + 1, error: e.message }); counts.skipped += 1; }
    });
    db.prepare('INSERT INTO marketing_import_batches (id,channel,file_name,rows_total,inserted,updated,skipped,errors_json,imported_by,imported_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(id, channel, txt(body.file_name, 200) || null, rows.length, counts.inserted, counts.updated, counts.skipped, JSON.stringify(errors.slice(0, 50)), (user && user.id) || 0, Date.now());
  })();
  audit(user, 'marketing_metrics_imported', 'marketing_import_batch', id, { channel, source, ...counts, errors: errors.length });
  return { batch_id: id, ...counts, errors };
}
function aggregate(channel, rows) {
  const defs = METRICS[channel]; const t = {}; const cnt = {}; const lastDate = {};
  for (const r of rows) { let m = {}; try { m = JSON.parse(r.metrics_json || '{}'); } catch (_) { m = {}; }
    for (const d of defs) { if (m[d.key] == null) continue; if (d.last) { if (!lastDate[d.key] || r.metric_date >= lastDate[d.key]) { t[d.key] = num(m[d.key]); lastDate[d.key] = r.metric_date; } } else { t[d.key] = num(t[d.key]) + num(m[d.key]); cnt[d.key] = (cnt[d.key] || 0) + 1; } } }
  for (const d of defs) if (d.avg && cnt[d.key]) t[d.key] = money(t[d.key] / cnt[d.key]);
  return t;
}
function derived(channel, t, crm, financial) {
  const out = {};
  if (t.impressions != null && t.clicks != null) out.ctr_pct = ratio(t.clicks, t.impressions, 100);
  if (financial && t.spend != null) { out.cpc = ratio(t.spend, t.clicks); out.cpm = ratio(t.spend, t.impressions, 1000); out.cpl = ratio(t.spend, crm.leads); out.cpql = ratio(t.spend, crm.qualified); out.cpa = ratio(t.spend, crm.orders); out.roas = financial && crm.order_value != null ? ratio(crm.order_value, t.spend) : null; }
  if (t.conversions != null && t.clicks) out.conversion_rate_pct = ratio(t.conversions, t.clicks, 100);
  if (channel === 'website' && t.sessions) out.conversion_rate_pct = ratio(t.form_submissions, t.sessions, 100);
  if (channel === 'social' && t.reach) out.engagement_rate_pct = ratio(t.engagements, t.reach, 100);
  return out;
}
function channelSummary(user, channel, q = {}) {
  guard(user); C.validChannel(channel); C.assertChannel(user, channel); // executives see only their own channels' metrics
  const to = isDate(q.to) ? q.to : C.istToday(); const from = isDate(q.from) ? q.from : new Date(Date.parse(`${to}T00:00:00Z`) - 29 * C.DAY).toISOString().slice(0, 10);
  const financial = isManager(user);
  let rows = db.prepare('SELECT * FROM marketing_channel_metrics WHERE channel=? AND metric_date BETWEEN ? AND ? ORDER BY metric_date').all(channel, from, to);
  if (q.campaign) rows = rows.filter((r) => r.campaign_key === q.campaign);
  const totals = aggregate(channel, rows); if (!financial) delete totals.spend;
  const crm = require('./marketing-hub-leads').channelFunnel(user, channel, { from, to, campaign: q.campaign });
  const last = db.prepare('SELECT MAX(updated_at) at FROM marketing_channel_metrics WHERE channel=?').get(channel).at;
  const sources = db.prepare('SELECT source, COUNT(*) n, MAX(updated_at) at FROM marketing_channel_metrics WHERE channel=? GROUP BY source').all(channel);
  const recs = db.prepare('SELECT record_type, status, COUNT(*) n FROM marketing_channel_records WHERE channel=? GROUP BY record_type, status').all(channel);
  const wp = require('./marketing-workplan').list(user); const items = wp.items.filter((w) => C.channelKey(w.channel) === channel);
  const providers = integrationsList(user).rows.filter((p) => (p.channels || []).includes(channel)).map((p) => ({ provider: p.provider, label: p.label, status: p.status, status_label: p.status_label, last_success_at: p.last_success_at }));
  const trend = rows.reduce((acc, r) => { let m = {}; try { m = JSON.parse(r.metrics_json); } catch (_) { m = {}; } const k = r.metric_date; const x = acc.get(k) || { date: k }; for (const d of METRICS[channel]) if (m[d.key] != null && (!d.financial || financial)) x[d.key] = num(x[d.key]) + num(m[d.key]); acc.set(k, x); return acc; }, new Map());
  const opt = (() => { try { return require('./marketing-hub-campaigns').listOptimisations(user).rows.filter((o) => o.channel === channel && !['done', 'cancelled'].includes(o.status)).slice(0, 10); } catch (_) { return []; } })();
  return { channel, label: CHANNELS[channel].label, from, to, financial, metric_defs: METRICS[channel].filter((d) => !d.financial || financial), totals, derived: derived(channel, totals, crm, financial), crm,
    data_source: { last_updated_at: last || null, sources, freshness_days: last ? Math.floor((Date.now() - last) / C.DAY) : null }, providers,
    record_counts: recs, record_types: Object.fromEntries(Object.entries(RECORD_TYPES[channel]).map(([k, v]) => [k, { label: v.label, pipeline: !!v.pipeline, approval: !!v.approval, evidence: !!v.evidence, fields: v.fields.filter((f) => !f.financial || financial) }])),
    tasks: { total: items.length, done: items.filter((w) => w.status === 'done').length, open: items.filter((w) => !['done', 'cancelled'].includes(w.status)).length, overdue: items.filter((w) => w.due_date && w.due_date < C.istToday() && !['done', 'cancelled'].includes(w.status)).length, items: items.slice(0, 12).map((w) => ({ id: w.id, title: w.title, owner: w.owner, due_date: w.due_date, status: w.status })) },
    trend: [...trend.values()], optimisations: opt, video_stages: channel === 'youtube' ? VIDEO_STAGES.map((s) => ({ key: s, label: VIDEO_STAGE_LABEL[s] })) : undefined };
}

/* ---------------------------------------------------------------- integrations */
const PROVIDERS = [
  { provider: 'google_ads', label: 'Google Ads', channels: ['google'], env: ['GOOGLE_ADS_DEVELOPER_TOKEN', 'GOOGLE_ADS_CLIENT_ID', 'GOOGLE_ADS_CLIENT_SECRET', 'GOOGLE_ADS_REFRESH_TOKEN', 'GOOGLE_ADS_CUSTOMER_ID'], existing: 'None (no API client). Spend and metrics: manual entry or CSV import; enquiries: website landing-page forms via the central webhook.', capabilities: 'Campaign, ad group, keyword and search-term reports; spend; conversions', access: 'Google Ads account admin, Manager (MCC) account', permissions: 'Standard or Basic developer-token access; OAuth consent for the ads scope', approval: 'Google Ads API developer-token approval', method: 'Scheduled polling (daily report)', fallback: 'CSV export from Google Ads -> Channel Execution > Google Ads > Import' },
  { provider: 'meta_ads', label: 'Meta Ads Manager', channels: ['meta', 'social'], env: ['META_APP_ID', 'META_APP_SECRET', 'META_ACCESS_TOKEN', 'META_AD_ACCOUNT_ID'], existing: 'None for spend / insights. Spend: manual entry or CSV import.', capabilities: 'Campaign / ad set / ad insights: spend, reach, impressions, clicks, leads', access: 'Business Manager admin; ad account admin', permissions: 'ads_read; business_management (system-user token)', approval: 'Meta App Review for ads_read when used beyond development', method: 'Scheduled polling (Insights API)', fallback: 'Ads Manager export -> Import' },
  { provider: 'meta_lead_ads', label: 'Meta Lead Ads', channels: ['meta'], env: ['LEAD_WEBHOOK_SECRET', 'META_ACCESS_TOKEN'], existing: 'Built: GET /api/leads/webhook (subscription handshake) and POST /api/leads/webhook (lead intake with campaign / form / ad mapping).', capabilities: 'Real-time lead delivery into the central CRM intake', access: 'Page admin; app subscribed to the page leadgen field', permissions: 'leads_retrieval, pages_manage_metadata, pages_show_list', approval: 'Meta App Review for leads_retrieval', method: 'Webhook', fallback: 'Leads Center CSV -> Inside Sales import' },
  { provider: 'ga4', label: 'Google Analytics 4', channels: ['website', 'seo'], env: ['GA4_PROPERTY_ID', 'GOOGLE_APPLICATION_CREDENTIALS'], existing: 'None. Website sessions / users / conversions: manual entry or CSV import.', capabilities: 'Sessions, users, traffic sources, landing pages, conversions', access: 'GA4 property Viewer for a service account', permissions: 'analytics.readonly', approval: 'None (Google Cloud project with the Analytics Data API enabled)', method: 'Scheduled polling', fallback: 'GA4 Explore export -> Import' },
  { provider: 'search_console', label: 'Google Search Console', channels: ['seo'], env: ['GSC_SITE_URL', 'GOOGLE_APPLICATION_CREDENTIALS'], existing: 'None. Impressions / clicks / position: manual or import.', capabilities: 'Search impressions, clicks, CTR, average position, indexed pages', access: 'Search Console property user (service account)', permissions: 'webmasters.readonly', approval: 'None', method: 'Scheduled polling', fallback: 'Performance report export -> Import' },
  { provider: 'youtube_data', label: 'YouTube Data API', channels: ['youtube'], env: ['YOUTUBE_API_KEY', 'YOUTUBE_CHANNEL_ID'], existing: 'None. No video is uploaded or published from the CRM.', capabilities: 'Video list, titles, public statistics', access: 'Channel ID; API key', permissions: 'youtube.readonly', approval: 'Quota within the default 10,000 units/day', method: 'Scheduled polling', fallback: 'YouTube Studio export -> Import' },
  { provider: 'youtube_analytics', label: 'YouTube Analytics API', channels: ['youtube'], env: ['YOUTUBE_OAUTH_CLIENT_ID', 'YOUTUBE_OAUTH_CLIENT_SECRET', 'YOUTUBE_OAUTH_REFRESH_TOKEN'], existing: 'None.', capabilities: 'Watch time, retention, impressions CTR, subscribers', access: 'Channel owner OAuth consent', permissions: 'yt-analytics.readonly', approval: 'OAuth consent screen verification', method: 'Scheduled polling', fallback: 'YouTube Studio export -> Import' },
  { provider: 'linkedin', label: 'LinkedIn', channels: ['social'], env: ['LINKEDIN_ACCESS_TOKEN'], existing: 'Built: POST /api/leads/webhook/linkedin (Lead Gen Forms intake scaffold).', capabilities: 'Lead Gen Form leads; page statistics', access: 'Company page admin', permissions: 'r_organization_social, r_ads_leadgen_automation', approval: 'LinkedIn Marketing Developer Platform access', method: 'Webhook / polling', fallback: 'Manual entry / CSV' },
  { provider: 'google_business', label: 'Google Business Profile', channels: ['seo', 'social'], env: ['GBP_ACCOUNT_ID', 'GOOGLE_APPLICATION_CREDENTIALS'], existing: 'None.', capabilities: 'Profile insights, reviews', access: 'Profile owner / manager', permissions: 'business.manage', approval: 'Google Business Profile API access request', method: 'Scheduled polling', fallback: 'Manual entry' },
  { provider: 'website_cms', label: 'Website CMS', channels: ['website'], env: ['WEBSITE_CMS_URL', 'WEBSITE_CMS_TOKEN'], existing: 'None by design: website changes are requested, approved and evidenced in the CRM; the live site is edited in its own CMS.', capabilities: 'Change log reference only', access: 'CMS admin', permissions: 'Read-only API token', approval: 'None', method: 'Manual evidence', fallback: 'Change requests with evidence links' },
  { provider: 'website_forms', label: 'Website lead forms', channels: ['website', 'seo', 'google'], env: ['LEAD_WEBHOOK_SECRET'], existing: 'Built: POST /api/leads/webhook (central intake: validation, duplicate check, location, automatic assignment).', capabilities: 'Enquiries with UTM, landing page and click identifiers', access: 'Website developer adds the webhook call', permissions: 'Shared webhook secret', approval: 'None', method: 'Webhook', fallback: 'Inside Sales manual entry' },
  { provider: 'whatsapp', label: 'WhatsApp', channels: ['meta', 'social'], env: ['WA_ACCESS_TOKEN', 'WA_PHONE_NUMBER_ID'], existing: 'Built for sending (services/notify.js); click-to-WhatsApp enquiries are recorded by Inside Sales.', capabilities: 'Message sending; enquiry source tracking', access: 'WhatsApp Business Account', permissions: 'whatsapp_business_messaging', approval: 'Meta business verification', method: 'API', fallback: 'Manual enquiry entry' },
  { provider: 'crm_capture', label: 'CRM enquiry capture (internal)', channels: [], env: [], internal: true, existing: 'Built: central intake (routes/webhook.js ingestLeadRecord) with duplicate holding, location check, automatic Sales Engineer assignment and failed-capture recovery.', capabilities: 'Every marketing enquiry enters Inside Sales automation', access: 'Internal', permissions: 'Internal', approval: 'None', method: 'In-process', fallback: 'Not needed' },
  { provider: 'crm_sales', label: 'CRM sales & finance records (internal)', channels: [], env: [], internal: true, existing: 'Built: quotations, confirmed orders, invoices and verified payments read for attribution (no margins).', capabilities: 'Quotation, order, invoice and payment linkage', access: 'Internal', permissions: 'Internal', approval: 'None', method: 'In-process', fallback: 'Not needed' },
];
const STATUS_LABEL = { not_configured: 'Not configured', configured_unverified: 'Configured but not verified', connected_verified: 'Connected and verified', sync_failed: 'Synchronisation failed', permission_expired: 'Permission expired', manual: 'Manual data source' };
function seedIntegrations() {
  const now = Date.now();
  for (const p of PROVIDERS) db.prepare('INSERT OR IGNORE INTO marketing_integrations (provider,label,status,updated_at) VALUES (?,?,?,?)').run(p.provider, p.label, 'not_configured', now);
}
function envReady(p) { return p.env.length > 0 && p.env.every((k) => !!process.env[k]); }
function computeStatus(p, row) {
  if (p.internal) return row.last_success_at ? 'connected_verified' : 'configured_unverified';
  if (row.status === 'sync_failed' || row.status === 'permission_expired') return row.status;
  if (row.manual_source) return 'manual';
  if (!envReady(p)) return 'not_configured';
  return row.last_verified_at && row.status === 'connected_verified' ? 'connected_verified' : 'configured_unverified';
}
function integrationsList(user) {
  C.ensureSchema(); seedIntegrations();
  if (!C.isMarketing(user) && !isIT(user)) fail(403, 'Integration status is for the marketing team, the Super Admin and IT');
  const rows = db.prepare('SELECT * FROM marketing_integrations').all(); const by = new Map(rows.map((r) => [r.provider, r]));
  return { status_labels: STATUS_LABEL, rows: PROVIDERS.map((p) => { const r = by.get(p.provider) || {}; const status = computeStatus(p, r);
    const runs = db.prepare('SELECT id, kind, started_at, finished_at, result, records, error, attempt, retry_of FROM marketing_sync_runs WHERE provider=? ORDER BY id DESC LIMIT 5').all(p.provider);
    return { provider: p.provider, label: p.label, channels: p.channels, status, status_label: STATUS_LABEL[status], internal: !!p.internal, existing: p.existing, capabilities: p.capabilities, account_access: p.access,
      credentials: p.env.map((k) => ({ name: k, present: !!process.env[k] })), permissions: p.permissions, provider_approval: p.approval, sync_method: p.method, fallback: p.fallback,
      account_ref: r.account_ref || null, last_verified_at: r.last_verified_at || null, last_sync_at: r.last_sync_at || null, last_success_at: r.last_success_at || null, last_error: r.last_error || null,
      failure_count: r.failure_count || 0, recent_runs: runs, live_verification: p.internal ? 'Verified in-process' : 'Pending: needs the credentials listed and a live check in production' }; }) };
}
function runInternal(provider) {
  if (provider === 'crm_capture') { db.prepare('SELECT COUNT(*) n FROM leads').get(); return require('./marketing-hub-leads').backfillAttribution(); }
  if (provider === 'crm_sales') { db.prepare("SELECT COUNT(*) n FROM orders WHERE confirmation_status='confirmed'").get(); db.prepare('SELECT COUNT(*) n FROM quotations').get(); return 0; }
  return 0;
}
function runSync(user, provider, kind = 'sync', retryOf = null) {
  C.ensureSchema(); seedIntegrations();
  if (!isManager(user) && !isIT(user)) fail(403, 'Only the Marketing Manager, the Super Admin or IT runs a synchronisation');
  const p = PROVIDERS.find((x) => x.provider === provider); if (!p) fail(404, 'Unknown integration');
  const prev = retryOf ? db.prepare('SELECT * FROM marketing_sync_runs WHERE id=? AND provider=?').get(Number(retryOf), provider) : null;
  if (retryOf && !prev) fail(404, 'Run to retry not found');
  if (prev && prev.result === 'success') fail(409, 'This run succeeded; nothing to retry');
  const attempt = prev ? prev.attempt + 1 : 1; if (attempt > 3) fail(409, 'Three attempts made: check the credentials and permissions, then start a new synchronisation');
  const started = Date.now(); let result = 'success'; let error = null; let records = 0;
  try {
    if (p.internal) records = runInternal(provider);
    else if (!envReady(p)) { result = 'failed'; error = `Not configured: missing ${p.env.filter((k) => !process.env[k]).join(', ')}`; }
    else { result = 'failed'; error = 'Live provider synchronisation is pending verification; no data was requested from the provider in this environment.'; }
  } catch (e) { result = 'failed'; error = e.message; }
  const info = db.prepare('INSERT INTO marketing_sync_runs (provider,kind,started_at,finished_at,result,records,error,attempt,retry_of,triggered_by) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run(provider, kind, started, Date.now(), result, records, error, attempt, prev ? prev.id : null, user.id);
  if (result === 'success') db.prepare("UPDATE marketing_integrations SET last_sync_at=?, last_success_at=?, last_error=NULL, failure_count=0, status=?, last_verified_at=CASE WHEN ?=1 THEN ? ELSE last_verified_at END, updated_at=? WHERE provider=?").run(started, started, p.internal ? 'connected_verified' : 'configured_unverified', p.internal ? 1 : 0, started, started, provider);
  else db.prepare("UPDATE marketing_integrations SET last_sync_at=?, last_error=?, failure_count=failure_count+1, status=CASE WHEN ?=1 THEN 'sync_failed' ELSE status END, updated_at=? WHERE provider=?").run(started, error, envReady(p) ? 1 : 0, started, provider);
  audit(user, `marketing_integration_${kind}`, 'marketing_integration', provider, { result, error, attempt, retry_of: prev ? prev.id : null });
  return { run_id: info.lastInsertRowid, provider, result, error, attempt, records };
}
function setManualSource(user, provider, on, reason) {
  C.ensureSchema(); seedIntegrations(); if (!isSA(user)) fail(403, 'Only the Super Admin changes integration settings');
  const why = txt(reason, 500); if (why.length < 10) fail(400, 'Give a reason of at least 10 characters', 'REASON_REQUIRED');
  const p = PROVIDERS.find((x) => x.provider === provider); if (!p || p.internal) fail(400, 'Choose an external provider');
  const old = db.prepare('SELECT manual_source, account_ref FROM marketing_integrations WHERE provider=?').get(provider);
  db.prepare('UPDATE marketing_integrations SET manual_source=?, status=CASE WHEN ?=1 THEN \'manual\' ELSE \'not_configured\' END, updated_by=?, updated_at=? WHERE provider=?').run(on ? 1 : 0, on ? 1 : 0, user.id, Date.now(), provider);
  audit(user, 'marketing_integration_settings_changed', 'marketing_integration', provider, { old: { manual_source: !!(old && old.manual_source) }, new: { manual_source: !!on }, reason: why });
  return { provider, manual_source: !!on };
}
/** Provider webhook (lead or metrics). Same delivery id twice = processed once (duplicate webhook protection). */
function receiveWebhook(provider, body = {}) {
  C.ensureSchema(); seedIntegrations();
  const p = PROVIDERS.find((x) => x.provider === provider && !x.internal); if (!p) return { status: 404, body: { error: 'Unknown provider' } };
  const deliveryId = txt(body.delivery_id || body.event_id || body.id, 120); if (!deliveryId) return { status: 400, body: { error: 'delivery_id is required' } };
  const seen = db.prepare('SELECT * FROM marketing_webhook_deliveries WHERE provider=? AND delivery_id=?').get(provider, deliveryId);
  if (seen) return { status: 200, body: { duplicate: true, lead_id: seen.lead_id, result: seen.result } };
  const now = Date.now(); let result = 'processed'; let leadId = null; let detail = null; let records = 0;
  try {
    if (body.type === 'metrics') {
      const ch = txt(body.channel, 20); if (!CHANNELS[ch] || !p.channels.includes(ch)) throw new Error('Metrics channel does not match this provider');
      const r = importMetrics({ id: null, tier: 'super_admin', role: 'admin', name: `${p.label} webhook`, system: true }, ch, { rows: body.rows || [], file_name: `${provider} webhook ${deliveryId}` }, 'webhook');
      records = r.inserted + r.updated; detail = JSON.stringify(r);
    } else {
      const lead = body.lead && typeof body.lead === 'object' ? body.lead : body;
      const sourceName = { google_ads: 'Google Ads', meta_lead_ads: 'Social Media', meta_ads: 'Social Media', linkedin: 'LinkedIn', website_forms: lead.source || 'Website / Website Wizard', youtube_data: 'YouTube', google_business: 'Google Business Profile', whatsapp: 'WhatsApp' }[provider] || lead.source;
      const out = require('../routes/webhook').ingestLeadRecord({ ...lead, source: lead.source || sourceName, external_lead_id: lead.external_lead_id || lead.lead_id || `${provider}:${deliveryId}` });
      if (!out.ok) { result = 'failed'; detail = out.error; try { require('./enquiry-capture-failures').recordFailure({ source: sourceName, payload: lead, reason: out.error }); } catch (_) { /* failure list optional */ } }
      else { leadId = out.lead_id; records = out.created ? 1 : 0; require('./marketing-hub-leads').recordAttribution(leadId, lead, 'webhook'); detail = out.duplicate ? 'already recorded' : out.status; }
    }
  } catch (e) { result = 'failed'; detail = e.message; }
  db.prepare('INSERT INTO marketing_webhook_deliveries (provider,delivery_id,received_at,result,lead_id,detail) VALUES (?,?,?,?,?,?)').run(provider, deliveryId, now, result, leadId, txt(detail, 1000));
  db.prepare('INSERT INTO marketing_sync_runs (provider,kind,started_at,finished_at,result,records,error,attempt,triggered_by) VALUES (?,?,?,?,?,?,?,1,NULL)').run(provider, 'webhook', now, Date.now(), result === 'processed' ? 'success' : 'failed', records, result === 'processed' ? null : detail);
  if (result === 'processed') db.prepare('UPDATE marketing_integrations SET last_sync_at=?, last_success_at=?, updated_at=? WHERE provider=?').run(now, now, now, provider);
  else db.prepare('UPDATE marketing_integrations SET last_sync_at=?, last_error=?, failure_count=failure_count+1, updated_at=? WHERE provider=?').run(now, detail, now, provider);
  return { status: result === 'processed' ? 201 : 422, body: { result, lead_id: leadId, detail } };
}
/** IT Administrator monitoring view: technical health only (no budgets, strategy or approvals). */
function health(user) {
  if (!isIT(user) && !isSA(user) && !isManager(user)) fail(403, 'Technical health is for IT, the Super Admin and the Marketing Manager');
  const since = Date.now() - C.DAY;
  const list = integrationsList({ ...user, tier: isIT(user) ? 'crm_admin' : user.tier });
  return { integrations: list.rows.map((r) => ({ provider: r.provider, label: r.label, status: r.status_label, last_success_at: r.last_success_at, failure_count: r.failure_count, last_error: r.last_error })),
    webhooks_24h: db.prepare('SELECT provider, result, COUNT(*) n FROM marketing_webhook_deliveries WHERE received_at>=? GROUP BY provider, result').all(since),
    failed_runs_24h: db.prepare("SELECT provider, COUNT(*) n FROM marketing_sync_runs WHERE result='failed' AND started_at>=? GROUP BY provider").all(since),
    capture_failures_open: (() => { try { return db.prepare("SELECT COUNT(*) n FROM enquiry_capture_failures WHERE status IN ('pending','failed','retrying')").get().n; } catch (_) { return null; } })(),
    storage: db.prepare('SELECT COUNT(*) files, COALESCE(SUM(size_bytes),0) bytes FROM marketing_assets WHERE stored_name IS NOT NULL').get() };
}

module.exports = { RECORD_TYPES, METRICS, VIDEO_STAGES, PROVIDERS, STATUS_LABEL, listRecords, createRecord, updateRecord, decideRecord, advanceVideo, recordHistory, saveMetrics, importMetrics, channelSummary, aggregate, integrationsList, runSync, setManualSource, receiveWebhook, health, seedIntegrations };
