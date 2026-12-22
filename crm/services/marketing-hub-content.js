'use strict';

/**
 * Digital Marketing hub - content, publishing, shared calendar and the asset library (13 Dec 2026).
 * Content stays in marketing_content_calendar (one shared calendar). Lifecycle:
 *   Draft (work stage Assigned / In Progress) -> Submitted for Review (pending_approval) -> Changes Requested (rejected)
 *   or Approved -> Scheduled -> Published | Publish failed -> Performance Review -> Archived.
 * Submitting, reviewing and publishing keep using /api/marketing/calendar/* (its rules: a reviewer is needed, nobody
 * approves their own work, nothing unapproved is published). This file adds briefs, scheduling, authorised
 * rescheduling, material revisions (snapshot + version + approval again), failure records, archive and history.
 * Assets: marketing_assets rows over files in uploads/marketing-assets (never inside the database). The same file is
 * stored once (SHA-256); confidential files and invoices are for the Manager / Super Admin only; downloads are audited.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const C = require('./marketing-hub-core');
const { db, fail, txt, isDate, isManager, isExec, guard, assertManager, audit, notify, managerIds, CHANNELS } = C;
const uploads = require('../config/uploads');

const ASSET_ROOT = () => uploads.uploadPath('marketing-assets');
const LIBRARIES = { content: 'Content Library', brand: 'Brand Assets', design_template: 'Design Templates', ad_template: 'Advertising Templates', document_template: 'Document Templates', plan_document: 'Plan documents', invoice: 'Invoices' };
const CATEGORIES = ['image', 'video', 'blog', 'document', 'ad_creative', 'logo', 'brand_guideline', 'product_image', 'machine_video', 'brochure', 'social_template', 'email_template', 'video_template', 'presentation_template', 'product_description', 'technical_document', 'invoice', 'other'];
const TYPES = {
  image: { ext: ['jpg', 'jpeg', 'png', 'webp', 'gif'], max: 15 * 1024 * 1024 },
  document: { ext: ['pdf', 'doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'csv', 'txt', 'md'], max: 25 * 1024 * 1024 },
  video: { ext: ['mp4', 'webm', 'mov'], max: 200 * 1024 * 1024 },
};
const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', pdf: 'application/pdf', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', txt: 'text/plain', md: 'text/plain', csv: 'text/csv' };
const kindOf = (ext) => Object.keys(TYPES).find((k) => TYPES[k].ext.includes(ext)) || null;
// Content channels are the existing calendar channel names (routes/marketing.js CHANNELS).
const CONTENT_CHANNEL = { seo: 'SEO', meta: 'Meta Ads', google: 'Google Ads', youtube: 'YouTube', website: 'Website', social: 'Social Media' };
const STATUS = { draft: 'Draft', pending_approval: 'Submitted for review', rejected: 'Changes requested', approved: 'Approved', scheduled: 'Scheduled', published: 'Published', publish_failed: 'Publishing failed', archived: 'Archived' };

function item(id) { return db.prepare('SELECT * FROM marketing_content_calendar WHERE id=?').get(String(id || '')); }
function visibleIds(user) { return new Set((require('./marketing-desk').desk(user).content || []).map((c) => String(c.id))); }
function requireItem(user, id) {
  const c = item(id); if (!c) fail(404, 'Content item not found');
  if (!C.isSA(user) && !visibleIds(user).has(String(c.id))) fail(404, 'Content item not found');
  return c;
}
const ownerOrManager = (user, c) => Number(c.owner_id) === Number(user.id) || isManager(user);

function listContent(user, q = {}) {
  guard(user);
  const ids = [...visibleIds(user)]; if (!ids.length) return { rows: [], statuses: STATUS };
  const names = C.nameMap(); const today = C.istToday();
  let rows = [];
  for (let i = 0; i < ids.length; i += 500) {
    const part = ids.slice(i, i + 500);
    rows = rows.concat(db.prepare(`SELECT c.*, m.title AS campaign_title FROM marketing_content_calendar c LEFT JOIN marketing_campaigns m ON m.id=c.campaign_id WHERE c.id IN (${part.map(() => '?').join(',')})`).all(...part));
  }
  const ck = (ch) => C.channelKey(ch) || Object.keys(CONTENT_CHANNEL).find((k) => CONTENT_CHANNEL[k] === ch) || null;
  rows = rows.map((c) => ({ id: c.id, title: c.title, channel: c.channel, channel_key: ck(c.channel), content_type: c.content_type, status: c.status, status_label: STATUS[c.status] || c.status,
    work_stage: c.work_stage, version: c.version || 1, campaign_id: c.campaign_id, campaign: c.campaign_title || null, owner_id: c.owner_id, owner: names.get(Number(c.owner_id)) || null,
    reviewer_id: c.reviewer_id, reviewer: names.get(Number(c.reviewer_id)) || null, scheduled_at: c.scheduled_at, due_date: c.due_date, priority: c.priority || 'medium',
    language: c.language, objective: c.objective, audience: c.audience, geography: c.geography, product: c.product, instructions: c.instructions, reference_url: c.reference_url,
    copy_text: c.copy_text, creative_url: c.creative_url, published_url: c.published_url, publish_mode: c.publish_mode, publish_evidence_url: c.publish_evidence_url,
    publish_failed_reason: c.publish_failed_reason, review_comments: c.review_comments, submitted_at: c.submitted_at, reviewed_at: c.reviewed_at, published_at: c.published_at,
    performance_reviewed_at: c.performance_reviewed_at, archived_at: c.archived_at, created_at: c.created_at, assigned_at: c.assigned_at || c.created_at,
    delayed: !['published', 'archived', 'rejected'].includes(c.status) && String(c.scheduled_at || '').slice(0, 10) < today,
    mine: Number(c.owner_id) === Number(user.id), to_review: c.status === 'pending_approval' && isManager(user) && Number(c.owner_id) !== Number(user.id) && (!c.reviewer_id || Number(c.reviewer_id) === Number(user.id)),
    needs_approval: C.getPolicy().content_types_requiring_approval.includes(c.content_type) }));
  if (q.status) rows = rows.filter((r) => r.status === q.status || (q.status === 'delayed' && r.delayed));
  if (q.channel) rows = rows.filter((r) => r.channel_key === q.channel);
  if (q.type) rows = rows.filter((r) => r.content_type === q.type);
  if (q.owner) rows = rows.filter((r) => String(r.owner_id) === String(q.owner));
  if (q.campaign) rows = rows.filter((r) => r.campaign_id === q.campaign);
  if (q.from) rows = rows.filter((r) => String(r.scheduled_at).slice(0, 10) >= q.from);
  if (q.to) rows = rows.filter((r) => String(r.scheduled_at).slice(0, 10) <= q.to);
  if (q.q) { const s = String(q.q).toLowerCase(); rows = rows.filter((r) => `${r.id} ${r.title} ${r.campaign || ''}`.toLowerCase().includes(s)); }
  rows.sort((a, b) => String(a.scheduled_at).localeCompare(String(b.scheduled_at)));
  return { rows, statuses: STATUS, content_types: C.CONTENT_TYPES, channels: CONTENT_CHANNEL };
}

/** A content brief (brief s14). The Manager assigns it to an executive; an executive drafts their own. */
function createBrief(user, body = {}) {
  guard(user, 'C');
  const title = txt(body.title, 180); if (title.length < 3) fail(400, 'Give the brief a title');
  const ck = C.validChannel(txt(body.channel, 20)); const channel = CONTENT_CHANNEL[ck];
  const type = txt(body.content_type || 'post', 30).toLowerCase(); if (!C.CONTENT_TYPES.includes(type)) fail(400, 'Choose a content type');
  const when = txt(body.scheduled_at, 35);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(when) || !Number.isFinite(Date.parse(when))) fail(400, 'Enter the planned publish date and time');
  const due = txt(body.due_date, 10) || null; if (due && !isDate(due)) fail(400, 'Enter a valid due date');
  let ownerId = user.id;
  if (body.owner_id && Number(body.owner_id) !== Number(user.id)) {
    assertManager(user, 'Only the Digital Marketing Manager assigns briefs to others');
    const o = db.prepare("SELECT id, name, tier, designation FROM users WHERE id=? AND is_active=1 AND tier IN ('sub_marketer','marketing_manager')").get(Number(body.owner_id));
    if (!o) fail(400, 'Choose an active marketing employee'); if (!C.userChannels(o).includes(ck)) fail(400, `${o.name}'s responsibilities do not include ${CHANNELS[ck].label}`);
    ownerId = o.id;
  } else C.assertChannel(user, ck);
  let reviewerId = body.reviewer_id ? Number(body.reviewer_id) : null;
  if (!reviewerId && isManager(user) && ownerId !== user.id) reviewerId = user.id;
  if (reviewerId) {
    const r = db.prepare("SELECT id FROM users WHERE id=? AND is_active=1 AND tier IN ('marketing_manager','super_admin')").get(reviewerId);
    if (!r) fail(400, 'The approval authority must be a Marketing Manager or the Super Admin');
    if (reviewerId === ownerId) fail(400, 'The person doing the work cannot be its approver');
  }
  const campaignId = txt(body.campaign_id, 40) || null;
  if (campaignId) { const camp = db.prepare('SELECT * FROM marketing_campaigns WHERE id=?').get(campaignId); if (!camp || !require('../routes/marketing').campaignVisible(camp, user)) fail(404, 'Campaign not found or outside your access scope'); }
  const priority = ['low', 'medium', 'high', 'urgent'].includes(body.priority) ? body.priority : 'medium';
  const id = db.nextSequentialId('marketing_content_calendar', 'MC-'); const now = Date.now();
  db.prepare(`INSERT INTO marketing_content_calendar (id,campaign_id,title,channel,content_type,copy_text,creative_url,scheduled_at,owner_id,reviewer_id,status,created_at,updated_at,
      version,work_stage,language,objective,audience,geography,product,priority,due_date,instructions,reference_url,assigned_by,assigned_at)
    VALUES (?,?,?,?,?,?,NULL,?,?,?,'draft',?,?,1,'assigned',?,?,?,?,?,?,?,?,?,?,?)`).run(id, campaignId, title, channel, type, txt(body.copy_text, 10000) || null, when, ownerId, reviewerId, now, now,
    txt(body.language, 40) || null, txt(body.objective, 500) || null, txt(body.audience, 500) || null, txt(body.geography, 300) || null, txt(body.product, 200) || null, priority, due,
    txt(body.instructions, 4000) || null, C.safeUrl(body.reference_url, 'reference link'), user.id, now);
  audit(user, 'marketing_content_brief_created', 'marketing_content_calendar', id, { owner_id: ownerId, reviewer_id: reviewerId, channel: ck, content_type: type });
  if (ownerId !== user.id) notify([ownerId], `content:${id}:assigned`, `New content brief: ${title}`, `${CHANNELS[ck].label} ${type.replace(/_/g, ' ')}, due ${due || when.slice(0, 10)}`);
  return { id, status: 'draft' };
}

function contentAction(user, id, action, body = {}) {
  guard(user, 'E'); const c = requireItem(user, id); const now = Date.now(); const reason = txt(body.reason, 1000);
  if (!ownerOrManager(user, c)) fail(403, 'Only the content owner or the Marketing Manager can do this');
  let note = null;
  switch (action) {
    case 'start':
      if (c.status !== 'draft' && c.status !== 'rejected') fail(409, 'Start work on a draft or on content sent back for changes');
      db.prepare("UPDATE marketing_content_calendar SET work_stage='in_progress', updated_at=? WHERE id=?").run(now, c.id); break;
    case 'schedule': {
      if (c.status !== 'approved') fail(409, 'Only approved content can be scheduled', 'NOT_APPROVED');
      const when = txt(body.scheduled_at, 35) || c.scheduled_at;
      if (!Number.isFinite(Date.parse(when))) fail(400, 'Enter a valid publish date and time');
      db.prepare("UPDATE marketing_content_calendar SET status='scheduled', scheduled_at=?, scheduled_confirmed_at=?, updated_at=? WHERE id=?").run(when, now, now, c.id);
      note = { scheduled_at: when }; break;
    }
    case 'reschedule': {
      if (!['approved', 'scheduled', 'publish_failed'].includes(c.status)) fail(409, 'Use Edit for drafts; only approved or scheduled content is rescheduled here');
      const when = txt(body.scheduled_at, 35); if (!Number.isFinite(Date.parse(when)) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(when)) fail(400, 'Enter the new publish date and time');
      if (reason.length < 5) fail(400, 'Say why the date changes');
      db.prepare('UPDATE marketing_content_calendar SET scheduled_at=?, updated_at=? WHERE id=?').run(when, now, c.id);
      note = { from: c.scheduled_at, to: when, reason }; break;
    }
    case 'revise': {
      if (!['approved', 'scheduled', 'published', 'publish_failed'].includes(c.status)) fail(409, 'Only approved, scheduled or published content needs a revision; drafts are edited directly');
      if (reason.length < 5) fail(400, 'Describe the change; it will be approved again');
      db.transaction(() => {
        db.prepare('INSERT INTO marketing_content_versions (content_id, version, status_before, snapshot_json, reason, created_by, created_at) VALUES (?,?,?,?,?,?,?)')
          .run(c.id, c.version || 1, c.status, JSON.stringify(c), reason, user.id, now);
        db.prepare("UPDATE marketing_content_calendar SET status='draft', work_stage='in_progress', version=COALESCE(version,1)+1, submitted_at=NULL, reviewed_at=NULL, scheduled_confirmed_at=NULL, review_comments=?, updated_at=? WHERE id=?")
          .run(`Revision ${(c.version || 1) + 1}: ${reason}`, now, c.id);
      })();
      note = { version: (c.version || 1) + 1, previous_status: c.status, reason }; break;
    }
    case 'failed':
      if (!['approved', 'scheduled'].includes(c.status)) fail(409, 'Only approved or scheduled content can fail to publish');
      if (reason.length < 5) fail(400, 'Record what went wrong');
      db.prepare("UPDATE marketing_content_calendar SET status='publish_failed', publish_failed_reason=?, publish_failed_at=?, updated_at=? WHERE id=?").run(reason, now, now, c.id);
      notify(managerIds().filter((m) => m !== user.id).concat(Number(c.owner_id) !== Number(user.id) ? [c.owner_id] : []), `content:${c.id}:failed:${now}`, `Publishing failed: ${c.title}`, reason);
      note = { reason }; break;
    case 'performance':
      if (c.status !== 'published') fail(409, 'Review performance after the content is published');
      if (reason.length < 5) fail(400, 'Write the performance review');
      db.prepare('UPDATE marketing_content_calendar SET performance_reviewed_at=?, updated_at=? WHERE id=?').run(now, now, c.id);
      note = { review: reason }; break;
    case 'archive':
      if (!['published', 'rejected', 'draft', 'publish_failed'].includes(c.status)) fail(409, 'Archive published, failed, rejected or unused draft content');
      db.prepare("UPDATE marketing_content_calendar SET status='archived', archived_at=?, updated_at=? WHERE id=?").run(now, now, c.id);
      note = { previous_status: c.status }; break;
    default: fail(400, 'Unknown content action');
  }
  audit(user, `marketing_content_${action === 'failed' ? 'publish_failed' : action === 'performance' ? 'performance_reviewed' : action === 'archive' ? 'archived' : action + (action.endsWith('e') ? 'd' : 'ed')}`, 'marketing_content_calendar', c.id, note || {});
  return { id: c.id, status: item(c.id).status, version: item(c.id).version };
}

function contentHistory(user, id) {
  guard(user); const c = requireItem(user, id); const names = C.nameMap();
  const versions = db.prepare('SELECT id, version, status_before, reason, created_by, created_at, snapshot_json FROM marketing_content_versions WHERE content_id=? ORDER BY version DESC').all(c.id)
    .map((v) => { let s = {}; try { s = JSON.parse(v.snapshot_json); } catch (_) { /* old row */ } return { id: v.id, version: v.version, status_before: v.status_before, reason: v.reason, by: names.get(Number(v.created_by)) || null, at: v.created_at, title: s.title, copy_text: s.copy_text, creative_url: s.creative_url, published_url: s.published_url }; });
  const events = db.prepare("SELECT a.action, a.details, a.created_at, u.name actor FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id WHERE a.entity_type='marketing_content_calendar' AND a.entity_id=? ORDER BY a.created_at DESC").all(c.id);
  const comments = (() => { try { return db.prepare("SELECT body, author_id, created_at FROM marketing_comments WHERE entity_type IN ('content','marketing_content_calendar') AND entity_id=? ORDER BY created_at").all(c.id).map((x) => ({ ...x, author: names.get(Number(x.author_id)) || null })); } catch (_) { return []; } })();
  return { id: c.id, version: c.version || 1, versions, events, comments };
}

function publishingQueue(user, q = {}) {
  const all = listContent(user, q).rows;
  const since = Date.now() - 30 * C.DAY;
  return {
    approved: all.filter((r) => r.status === 'approved'), scheduled: all.filter((r) => r.status === 'scheduled'), failed: all.filter((r) => r.status === 'publish_failed'),
    awaiting_approval: all.filter((r) => r.status === 'pending_approval'), published: all.filter((r) => r.status === 'published' && Number(r.published_at) >= since),
    rule: 'Content that needs approval is published only after approval. Where no publishing integration is connected, the employee publishes on the platform and records the live URL and evidence here (Manual). Scheduled content is never marked published automatically.',
  };
}

/** Shared calendar: content, campaign start / end dates, task due dates and channel work due dates. */
function calendar(user, q = {}) {
  guard(user);
  const from = isDate(q.from) ? q.from : `${C.istToday().slice(0, 7)}-01`;
  const to = isDate(q.to) ? q.to : new Date(Date.parse(`${from}T00:00:00Z`) + 41 * C.DAY).toISOString().slice(0, 10);
  const events = [];
  for (const r of listContent(user, { ...q, from, to }).rows) events.push({ date: String(r.scheduled_at).slice(0, 10), time: String(r.scheduled_at).slice(11, 16), kind: 'content', id: r.id, title: r.title, channel: r.channel_key, status: r.status, label: r.status_label, delayed: r.delayed, owner: r.owner, type: r.content_type, campaign: r.campaign });
  if (!q.type && (!q.status || ['campaign'].includes(q.status))) {
    for (const c of require('./marketing-hub-campaigns').listCampaigns(user, { channel: q.channel }).rows) {
      if (c.start_date && c.start_date >= from && c.start_date <= to) events.push({ date: c.start_date, kind: 'campaign_start', id: c.id, title: `Starts: ${c.title}`, channel: c.channel_key, status: c.status, label: 'Campaign start' });
      if (c.end_date && c.end_date >= from && c.end_date <= to) events.push({ date: c.end_date, kind: 'campaign_end', id: c.id, title: `Ends: ${c.title}`, channel: c.channel_key, status: c.status, label: 'Campaign end' });
    }
  }
  if (!q.type && !q.status) {
    const wp = require('./marketing-workplan').list(user);
    for (const w of wp.items) if (w.due_date && w.due_date >= from && w.due_date <= to && (!q.owner || String(w.owner_id) === String(q.owner))) events.push({ date: w.due_date, kind: 'task', id: w.id, title: w.title, channel: C.channelKey(w.channel), status: w.status, label: 'Task due', owner: w.owner });
  }
  events.sort((a, b) => `${a.date}${a.time || ''}`.localeCompare(`${b.date}${b.time || ''}`));
  return { from, to, events };
}

/* ---------------------------------------------------------------- assets */
function assetRow(id) { return db.prepare('SELECT * FROM marketing_assets WHERE id=?').get(String(id || '')); }
function assetVisible(user, a) {
  if (!a) return false;
  if (isManager(user)) return true;
  if (a.confidential || a.library === 'invoice') return false;
  if (Number(a.uploaded_by) === Number(user.id)) return true;
  if (a.content_id) return visibleIds(user).has(String(a.content_id));
  return a.approval_status === 'approved';
}
function shaFile(file) { const h = crypto.createHash('sha256'); h.update(fs.readFileSync(file)); return h.digest('hex'); }
function saveAsset(user, file, body = {}) {
  guard(user, 'C');
  const cleanup = () => { if (file && file.path) fs.unlink(file.path, () => {}); };
  try {
    const library = txt(body.library || 'content', 30); if (!LIBRARIES[library]) fail(400, 'Choose the library');
    if (['invoice', 'plan_document'].includes(library) || body.confidential === '1' || body.confidential === true) assertManager(user, 'Only the Marketing Manager uploads invoices and confidential files');
    const category = txt(body.category || 'other', 30); if (!CATEGORIES.includes(category)) fail(400, 'Choose the category');
    const title = txt(body.title, 180) || (file ? file.originalname : '');
    if (title.length < 2) fail(400, 'Give the asset a title');
    const externalUrl = C.safeUrl(body.external_url, 'link');
    if (!file && !externalUrl) fail(400, 'Choose a file or give a link (large videos can stay on YouTube or Drive)');
    let ext = null; let sha = null; let size = null;
    if (file) {
      ext = path.extname(file.originalname || '').replace('.', '').toLowerCase();
      const kind = kindOf(ext); if (!kind) fail(400, `This file type (.${ext || '?'}) is not allowed. Use images, PDF / Office documents or MP4 / WebM / MOV video.`);
      if (file.size > TYPES[kind].max) fail(413, `${kind === 'video' ? 'Videos' : kind === 'image' ? 'Images' : 'Documents'} may be up to ${Math.round(TYPES[kind].max / 1048576)} MB`);
      sha = shaFile(file.path); size = file.size;
    }
    const parent = body.parent_id ? assetRow(body.parent_id) : null;
    if (body.parent_id && (!parent || !assetVisible(user, parent))) fail(404, 'The asset to add a version to was not found');
    if (body.content_id) { const c = requireItem(user, body.content_id); if (!ownerOrManager(user, c)) fail(403, 'Upload to your own content only'); if (!['draft', 'rejected'].includes(c.status)) fail(409, 'Approved content is not changed silently: start a revision first', 'REVISION_REQUIRED'); }
    if (body.campaign_id) { const camp = db.prepare('SELECT * FROM marketing_campaigns WHERE id=?').get(txt(body.campaign_id, 40)); if (!camp || !require('../routes/marketing').campaignVisible(camp, user)) fail(404, 'Campaign not found'); }
    // The same file is stored once: reuse the existing copy (brief s45 / s55 media reuse).
    let storedName = file ? path.basename(file.path) : null;
    const same = sha ? db.prepare('SELECT * FROM marketing_assets WHERE sha256=? AND archived=0 ORDER BY created_at LIMIT 1').get(sha) : null;
    if (same && !parent && !body.content_id) { cleanup(); return { id: same.id, duplicate: true, message: `This file is already in the library as ${same.id} (${same.title})` }; }
    if (same && same.stored_name) { cleanup(); storedName = same.stored_name; }
    const root = parent ? (parent.parent_id || parent.id) : null;
    const version = root ? (db.prepare('SELECT MAX(version) v FROM marketing_assets WHERE id=? OR parent_id=?').get(root, root).v || 1) + 1 : 1;
    const approved = isManager(user) && library !== 'content';
    const id = C.nextId('marketing_assets', 'MAS-'); const now = Date.now();
    db.prepare(`INSERT INTO marketing_assets (id,library,category,title,description,campaign_id,content_id,plan_id,file_name,stored_name,mime,size_bytes,sha256,external_url,version,parent_id,approval_status,confidential,uploaded_by,approved_by,approved_at,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, library, category, title, txt(body.description, 1000) || null, txt(body.campaign_id, 40) || null, txt(body.content_id, 40) || null,
      txt(body.plan_id, 40) || null, file ? txt(file.originalname, 200) : null, storedName, file ? (MIME[ext] || 'application/octet-stream') : null, size, sha, externalUrl, version, root,
      approved || library === 'invoice' || library === 'plan_document' ? 'approved' : 'pending', ['invoice', 'plan_document'].includes(library) || body.confidential === '1' || body.confidential === true ? 1 : 0,
      user.id, approved ? user.id : null, approved ? now : null, now);
    if (body.content_id) db.prepare("UPDATE marketing_content_calendar SET creative_url=?, work_stage='in_progress', updated_at=? WHERE id=?").run(`/api/marketing-hub/assets/${id}/download`, now, txt(body.content_id, 40));
    if (body.cost_id && library === 'invoice') db.prepare('UPDATE marketing_plan_costs SET invoice_asset_id=? WHERE id=?').run(id, txt(body.cost_id, 40));
    audit(user, 'marketing_asset_uploaded', 'marketing_asset', id, { library, category, version, reused_file: !!same, size_bytes: size });
    if (!approved && library !== 'invoice') notify(managerIds().filter((m) => m !== user.id), `asset:${id}:review`, `Asset to review: ${title}`, LIBRARIES[library]);
    return { id, version, approval_status: approved ? 'approved' : 'pending', reused_file: !!same };
  } catch (e) { cleanup(); throw e; }
}
function listAssets(user, q = {}) {
  guard(user); const names = C.nameMap();
  let rows = db.prepare('SELECT * FROM marketing_assets WHERE archived=0 ORDER BY created_at DESC LIMIT 2000').all().filter((a) => assetVisible(user, a));
  if (q.library) rows = rows.filter((a) => a.library === q.library);
  if (q.libraries) { const set = String(q.libraries).split(','); rows = rows.filter((a) => set.includes(a.library)); }
  if (q.category) rows = rows.filter((a) => a.category === q.category);
  if (q.status) rows = rows.filter((a) => a.approval_status === q.status);
  if (q.campaign) rows = rows.filter((a) => a.campaign_id === q.campaign);
  if (q.q) { const s = String(q.q).toLowerCase(); rows = rows.filter((a) => `${a.id} ${a.title} ${a.description || ''} ${a.file_name || ''}`.toLowerCase().includes(s)); }
  const page = Math.max(1, Number(q.page) || 1); const size = 25;
  return { total: rows.length, page, size, libraries: LIBRARIES, categories: CATEGORIES,
    rows: rows.slice((page - 1) * size, page * size).map((a) => ({ id: a.id, library: a.library, category: a.category, title: a.title, description: a.description, version: a.version, parent_id: a.parent_id,
      approval_status: a.approval_status, confidential: !!a.confidential, campaign_id: a.campaign_id, content_id: a.content_id, file_name: a.file_name, mime: a.mime, size_bytes: a.size_bytes,
      external_url: a.external_url, uploaded_by: names.get(Number(a.uploaded_by)) || null, created_at: a.created_at, review_note: a.review_note, has_file: !!a.stored_name,
      preview: a.stored_name && /^image\//.test(a.mime || '') ? `/api/marketing-hub/assets/${a.id}/download?inline=1` : null })) };
}
function assetFile(user, id) {
  guard(user); const a = assetRow(id); if (!assetVisible(user, a)) fail(404, 'Asset not found');
  if (!a.stored_name) fail(404, 'This asset is a link, not a stored file');
  const p = uploads.readPath('marketing-assets', a.stored_name);
  if (!fs.existsSync(p)) fail(404, 'The file is missing from storage');
  audit(user, 'marketing_asset_downloaded', 'marketing_asset', a.id, { title: a.title });
  return { path: p, name: a.file_name || `${a.id}`, mime: a.mime || 'application/octet-stream' };
}
function decideAsset(user, id, body = {}) {
  guard(user, 'A'); assertManager(user, 'Only the Marketing Manager approves assets');
  const a = assetRow(id); if (!a) fail(404, 'Asset not found');
  if (Number(a.uploaded_by) === Number(user.id) && !C.isSA(user)) fail(403, 'You cannot approve your own upload', 'OWN_REQUEST');
  const decision = txt(body.decision, 20); if (!['approved', 'rejected'].includes(decision)) fail(400, 'Choose approve or reject');
  const note = txt(body.note, 500); if (decision === 'rejected' && note.length < 4) fail(400, 'Give a reason');
  db.prepare('UPDATE marketing_assets SET approval_status=?, approved_by=?, approved_at=?, review_note=? WHERE id=?').run(decision, user.id, Date.now(), note || null, a.id);
  audit(user, `marketing_asset_${decision}`, 'marketing_asset', a.id, { note });
  notify([a.uploaded_by], `asset:${a.id}:${decision}`, `Asset ${decision}: ${a.title}`, note || '');
  return { id: a.id, approval_status: decision };
}
function archiveAsset(user, id) {
  guard(user, 'E'); assertManager(user); const a = assetRow(id); if (!a) fail(404, 'Asset not found');
  db.prepare('UPDATE marketing_assets SET archived=1 WHERE id=?').run(a.id); audit(user, 'marketing_asset_archived', 'marketing_asset', a.id, {});
  return { id: a.id, archived: true };
}

module.exports = { ASSET_ROOT, LIBRARIES, CATEGORIES, CONTENT_CHANNEL, STATUS, listContent, createBrief, contentAction, contentHistory, publishingQueue, calendar, saveAsset, listAssets, assetFile, decideAsset, archiveAsset, assetVisible };
