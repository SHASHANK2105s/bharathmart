'use strict';

/**
 * /api/marketing-hub - Digital Marketing Manager (spec 2.15) and Executive (spec 2.16) workspace API (13 Dec 2026).
 * Mounted in server.js behind requireAuth + requirePasswordChanged. Every rule is enforced in the services
 * (services/marketing-hub*.js): role, module right, record scope, financial masking, self-approval blocks and budget caps,
 * so a direct API call cannot do more than the screen. The provider webhook (/webhooks/:provider) is exported separately
 * and mounted before requireAuth with the shared webhook secret.
 * Older endpoints stay in use: /api/marketing (campaign create/decide, content submit/review/publish, spend, files) and
 * /api/marketing-panel (plans, work items, allocations, costs, schedules).
 */
const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const C = require('../services/marketing-hub-core');
const hub = require('../services/marketing-hub');
const L = require('../services/marketing-hub-leads');
const CA = require('../services/marketing-hub-campaigns');
const CO = require('../services/marketing-hub-content');
const CH = require('../services/marketing-hub-channels');

const router = express.Router();
try { C.ensureSchema(); } catch (e) { console.error('[marketing-hub] schema', e.message); }

const send = (res, fn, what) => {
  try { const out = fn(); res.json(out === undefined ? { ok: true } : out); } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message, code: e.code || undefined });
    console.error('[marketing-hub]', what, e);
    res.status(500).json({ error: `Could not ${what}` });
  }
};
const asyncSend = async (res, fn, what) => {
  try { res.json(await fn()); } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message, code: e.code || undefined });
    console.error('[marketing-hub]', what, e);
    res.status(500).json({ error: `Could not ${what}` });
  }
};

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => { try { const d = CO.ASSET_ROOT(); fs.mkdirSync(d, { recursive: true }); cb(null, d); } catch (e) { cb(e); } },
    filename: (req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${path.extname(file.originalname || '').toLowerCase().slice(0, 8)}`),
  }),
  limits: { fileSize: 200 * 1024 * 1024, files: 1 },
});
const oneFile = (req, res, next) => upload.single('file')(req, res, (err) => {
  if (!err) return next();
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'The file is larger than 200 MB. Keep long videos on YouTube or Drive and add the link instead.' });
  return res.status(400).json({ error: 'The upload could not be read' });
});

/* ---------------------------------------------------------------- workspace */
router.get('/meta', (req, res) => send(res, () => {
  C.guard(req.user);
  const policy = C.getPolicy();
  return { role: C.isManager(req.user) ? 'manager' : 'executive', is_sa: C.isSA(req.user), channels: C.CHANNELS, my_channels: C.userChannels(req.user), content_types: C.CONTENT_TYPES,
    responsibilities: C.RESPONSIBILITIES, record_types: CH.RECORD_TYPES, metrics: CH.METRICS, video_stages: CH.VIDEO_STAGES, campaign_types: CA.CAMPAIGN_TYPES, campaign_status: CA.STATUS_LABEL,
    content_status: CO.STATUS, content_channels: CO.CONTENT_CHANNEL, libraries: CO.LIBRARIES, categories: CO.CATEGORIES, feedback_reasons: L.FEEDBACK, submit_sources: L.SUBMIT_SOURCES,
    reports: hub.REPORTS, team: C.team().map((m) => ({ id: m.id, name: m.name, tier: m.tier })), definitions: L.DEFINITIONS, optimisation_types: CA.OPT_TYPES,
    policy: { executive_can_publish: policy.executive_can_publish, content_types_requiring_approval: policy.content_types_requiring_approval, executive_can_export: policy.executive_can_export, cpa_event: policy.cpa_event } };
}, 'load marketing settings'));
router.get('/dashboard', (req, res) => send(res, () => hub.dashboard(req.user, req.query), 'load the dashboard'));
router.get('/tasks', (req, res) => send(res, () => hub.tasks(req.user, req.query), 'load tasks'));
router.post('/tasks/:kind/:id/reassign', (req, res) => send(res, () => hub.reassign(req.user, req.params.kind, req.params.id, req.body), 'reassign the task'));
router.get('/approvals', (req, res) => send(res, () => { C.guard(req.user); return { rows: hub.approvalsFor(req.user) }; }, 'load approvals'));
router.get('/team', (req, res) => send(res, () => hub.teamView(req.user), 'load the team'));
router.get('/activity', (req, res) => send(res, () => hub.activityLog(req.user, req.query), 'load the activity log'));
router.get('/profile', (req, res) => send(res, () => hub.profile(req.user), 'load the profile'));

/* ---------------------------------------------------------------- strategy & plans */
router.get('/plans', (req, res) => send(res, () => ({ plans: CA.visiblePlans(req.user) }), 'load plans'));
router.get('/plans/:id', (req, res) => send(res, () => CA.planDetail(req.user, req.params.id), 'load the plan'));
router.patch('/plans/:id', (req, res) => send(res, () => CA.updatePlanExtra(req.user, req.params.id, req.body), 'update the plan'));
router.post('/plans/:id/submit', (req, res) => send(res, () => CA.submitPlan(req.user, req.params.id), 'submit the plan'));
router.post('/plans/:id/decide', (req, res) => send(res, () => CA.decidePlan(req.user, req.params.id, req.body), 'decide the plan'));
router.post('/plans/:id/research', (req, res) => send(res, () => CA.addResearch(req.user, req.params.id, req.body), 'add research'));

/* ---------------------------------------------------------------- campaigns & delegated budgets */
router.get('/campaigns', (req, res) => send(res, () => CA.listCampaigns(req.user, req.query), 'load campaigns'));
router.post('/campaigns', (req, res) => send(res, () => CA.createCampaign(req.user, req.body), 'create the campaign'));
router.post('/campaigns/:id/submit', (req, res) => send(res, () => CA.submitCampaign(req.user, req.params.id), 'submit the campaign'));
router.post('/campaigns/:id/review', (req, res) => send(res, () => CA.reviewCampaign(req.user, req.params.id, req.body), 'review the campaign'));
router.post('/campaigns/:id/:action(pause|resume|review-performance|archive|link)', (req, res) => send(res, () => CA.setCampaignState(req.user, req.params.id, req.params.action === 'review-performance' ? 'review' : req.params.action, req.body), 'update the campaign'));
router.get('/delegations', (req, res) => send(res, () => ({ rows: CA.myDelegations(req.user) }), 'load delegations'));
router.post('/delegations', (req, res) => send(res, () => CA.grantDelegation(req.user, req.body), 'delegate the budget'));
router.post('/delegations/request', (req, res) => send(res, () => CA.requestDelegation(req.user, req.body), 'request a delegated budget'));
router.post('/delegations/:id/decide', (req, res) => send(res, () => CA.decideDelegation(req.user, req.params.id, req.body), 'decide the request'));
router.post('/delegations/:id/revoke', (req, res) => send(res, () => CA.revokeDelegation(req.user, req.params.id, req.body), 'revoke the delegation'));

/* ---------------------------------------------------------------- budget */
router.get('/budget', (req, res) => send(res, () => CA.budgetOverview(req.user, req.query), 'load the budget'));
router.post('/budget/allocations/:id/change', (req, res) => send(res, () => CA.requestBudgetChange(req.user, req.params.id, req.body), 'request the budget change'));
router.post('/budget/changes/:id/decide', (req, res) => send(res, () => CA.decideBudgetChange(req.user, req.params.id, req.body), 'decide the budget change'));
// Payment status of a marketing invoice: Accounts / Super Admin only (services check the tier).
router.post('/budget/costs/:id/payment', (req, res) => send(res, () => CA.setCostPayment(req.user, req.params.id, req.body), 'update the payment status'));

/* ---------------------------------------------------------------- optimisation */
router.get('/optimisations', (req, res) => send(res, () => CA.listOptimisations(req.user), 'load optimisations'));
router.post('/optimisations', (req, res) => send(res, () => CA.createOptimisation(req.user, req.body), 'record the optimisation'));
router.post('/optimisations/:id/decide', (req, res) => send(res, () => CA.decideOptimisation(req.user, req.params.id, req.body), 'decide the optimisation'));
router.patch('/optimisations/:id', (req, res) => send(res, () => CA.updateOptimisation(req.user, req.params.id, req.body), 'update the optimisation'));

/* ---------------------------------------------------------------- content, calendar, publishing */
router.get('/content', (req, res) => send(res, () => CO.listContent(req.user, req.query), 'load content'));
router.post('/content', (req, res) => send(res, () => CO.createBrief(req.user, req.body), 'create the content brief'));
router.get('/content/:id/history', (req, res) => send(res, () => CO.contentHistory(req.user, req.params.id), 'load the content history'));
router.post('/content/:id/:action(start|schedule|reschedule|revise|failed|performance|archive)', (req, res) => send(res, () => CO.contentAction(req.user, req.params.id, req.params.action, req.body), 'update the content'));
router.get('/calendar', (req, res) => send(res, () => CO.calendar(req.user, req.query), 'load the calendar'));
router.get('/publishing', (req, res) => send(res, () => CO.publishingQueue(req.user, req.query), 'load the publishing queue'));

/* ---------------------------------------------------------------- assets */
router.get('/assets', (req, res) => send(res, () => CO.listAssets(req.user, req.query), 'load assets'));
router.post('/assets', oneFile, (req, res) => send(res, () => CO.saveAsset(req.user, req.file, req.body), 'save the asset'));
router.get('/assets/:id/download', (req, res) => {
  try {
    const f = CO.assetFile(req.user, req.params.id);
    res.setHeader('Content-Type', f.mime); res.setHeader('X-Content-Type-Options', 'nosniff');
    const inline = req.query.inline === '1' && /^image\//.test(f.mime);
    res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${String(f.name).replace(/[^\w.\- ]+/g, '_')}"`);
    fs.createReadStream(f.path).pipe(res);
  } catch (e) { res.status(e.status || 500).json({ error: e.status ? e.message : 'Could not download the file' }); }
});
router.post('/assets/:id/decide', (req, res) => send(res, () => CO.decideAsset(req.user, req.params.id, req.body), 'decide the asset'));
router.post('/assets/:id/archive', (req, res) => send(res, () => CO.archiveAsset(req.user, req.params.id), 'archive the asset'));

/* ---------------------------------------------------------------- channel execution */
router.get('/channels/:channel', (req, res) => send(res, () => CH.channelSummary(req.user, req.params.channel, req.query), 'load the channel'));
router.get('/channels/:channel/records', (req, res) => send(res, () => CH.listRecords(req.user, req.params.channel, req.query), 'load channel work'));
router.post('/channels/:channel/records', (req, res) => send(res, () => CH.createRecord(req.user, req.params.channel, req.body), 'save the channel work'));
router.patch('/records/:id', (req, res) => send(res, () => CH.updateRecord(req.user, req.params.id, req.body), 'update the channel work'));
router.post('/records/:id/decide', (req, res) => send(res, () => CH.decideRecord(req.user, req.params.id, req.body), 'decide the change'));
router.post('/records/:id/advance', (req, res) => send(res, () => CH.advanceVideo(req.user, req.params.id, req.body), 'move the video on'));
router.get('/records/:id/history', (req, res) => send(res, () => CH.recordHistory(req.user, req.params.id), 'load the history'));
router.post('/channels/:channel/metrics', (req, res) => send(res, () => CH.saveMetrics(req.user, req.params.channel, req.body), 'save metrics'));
router.post('/channels/:channel/import', (req, res) => send(res, () => CH.importMetrics(req.user, req.params.channel, req.body), 'import metrics'));

/* ---------------------------------------------------------------- leads, attribution, feedback */
router.get('/leads', (req, res) => send(res, () => L.listLeads(req.user, req.query), 'load marketing enquiries'));
router.post('/leads', (req, res) => send(res, () => L.submitLead(req.user, req.body), 'submit the enquiry'));
router.post('/leads/:id/feedback', (req, res) => send(res, () => L.submitFeedback(req.user, req.params.id, req.body), 'record the feedback'));
router.get('/feedback', (req, res) => send(res, () => L.feedbackSummary(req.user, req.query), 'load feedback'));
router.get('/utm', (req, res) => send(res, () => ({ rows: hub.listUtm(req.user) }), 'load tracking links'));
router.post('/utm', (req, res) => send(res, () => hub.createUtm(req.user, req.body), 'create the tracking link'));

/* ---------------------------------------------------------------- analytics & reports */
router.get('/analytics', (req, res) => send(res, () => L.analytics(req.user, req.query), 'load analytics'));
router.get('/reports/:kind', (req, res) => send(res, () => hub.report(req.user, req.params.kind, req.query), 'build the report'));
router.get('/reports/:kind/export', (req, res) => {
  try {
    if (!C.isManager(req.user) && !C.getPolicy().executive_can_export) return res.status(403).json({ error: 'Report download is not enabled for your role', code: 'EXPORT_NOT_ALLOWED' });
    if (!C.isSA(req.user) && !require('../services/rbac-discount-engine').checkModulePermission(req.user, 'digital_marketing', 'X')) return res.status(403).json({ error: 'Your role does not have the Export right', code: 'EXPORT_NOT_ALLOWED' });
    const f = hub.exportReport(req.user, req.params.kind, req.query);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Content-Disposition', `attachment; filename="${f.name}"`); res.send(f.body);
  } catch (e) { res.status(e.status || 500).json({ error: e.status ? e.message : 'Could not export the report' }); }
});

/* ---------------------------------------------------------------- integrations & settings */
router.get('/integrations', (req, res) => send(res, () => CH.integrationsList(req.user), 'load integrations'));
router.post('/integrations/:provider/sync', (req, res) => send(res, () => CH.runSync(req.user, req.params.provider, 'sync', req.body && req.body.retry_of), 'run the sync'));
router.post('/integrations/:provider/manual', (req, res) => send(res, () => CH.setManualSource(req.user, req.params.provider, !!(req.body && req.body.on), req.body && req.body.reason), 'change the data source'));
router.get('/health', (req, res) => send(res, () => CH.health(req.user), 'load technical health'));
router.get('/policy', (req, res) => send(res, () => { if (!C.isSA(req.user) && !C.isManager(req.user)) C.fail(403, 'Marketing rules are for the Super Admin'); return { policy: C.getPolicy(), defaults: C.DEFAULT_POLICY, editable: C.isSA(req.user) }; }, 'load marketing rules'));
router.put('/policy', (req, res) => send(res, () => C.setPolicy(req.user, req.body && req.body.policy, req.body && req.body.reason), 'save marketing rules'));
router.get('/responsibilities', (req, res) => send(res, () => { if (!C.isSA(req.user) && !C.isManager(req.user)) C.fail(403, 'Not available for your role'); return { options: C.RESPONSIBILITIES, rows: C.team().map((m) => ({ id: m.id, name: m.name, tier: m.tier, responsibilities: C.responsibilitiesOf(m.id) })) }; }, 'load responsibilities'));
router.put('/responsibilities/:userId', (req, res) => send(res, () => C.setResponsibilities(req.user, req.params.userId, req.body && req.body.responsibilities, req.body && req.body.reason), 'save responsibilities'));
router.get('/audit', (req, res) => send(res, () => {
  if (!C.isSA(req.user) && !C.isIT(req.user)) C.fail(403, 'Marketing audit history is for the Super Admin and IT');
  const size = Math.min(200, Math.max(20, Number(req.query.size) || 100));
  const names = C.nameMap();
  return { rows: C.db.prepare("SELECT * FROM audit_logs WHERE action LIKE 'marketing%' ORDER BY created_at DESC LIMIT ?").all(size).map((r) => ({ ...r, actor: names.get(Number(r.actor_id)) || 'System' })) };
}, 'load the audit history'));
router.post('/sweep', (req, res) => send(res, () => { if (!C.isSA(req.user)) C.fail(403, 'Only the Super Admin runs the marketing automation by hand'); return hub.runSweep(); }, 'run the automation'));

/* ---------------------------------------------------------------- provider webhook (public, secret) */
const webhook = express.Router();
webhook.post('/:provider', require('./webhook').checkSecret, (req, res) => {
  try { const out = CH.receiveWebhook(req.params.provider, req.body || {}); res.status(out.status || 200).json(out.body || out); } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    console.error('[marketing-hub webhook]', e.message); res.status(500).json({ error: 'Could not process the delivery' });
  }
});

module.exports = router;
module.exports.webhook = webhook;
void asyncSend;
