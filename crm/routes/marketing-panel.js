'use strict';

// Marketing panels API (services/marketing-desk.js): Digital Marketing Manager (spec 2.15) and Executive (spec 2.16).
// Mounted in server.js behind requireAuth + requirePasswordChanged. Campaign and content actions use /api/marketing.
const { requireExportPermission: needExport } = require('../middleware/auth'); // 5 Dec 2026: downloads need the Export right
const express = require('express');
const { requireModulePermission } = require('../middleware/auth');
const { requirePanelFeaturePermission } = require('../services/rbac-discount-engine');
const svc = require('../services/marketing-desk');
const workplan = require('../services/marketing-workplan');
const reportScheduler = require('../services/marketing-report-scheduler');

const router = express.Router();
const marketingAccess = (managerFeature, executiveFeature, actions) => requirePanelFeaturePermission(
  'digital_marketing',
  {
    marketing_manager: managerFeature,
    sub_marketer: executiveFeature,
    marketing_exec: executiveFeature,
  },
  actions,
);
try { svc.ensureSchema(); } catch (_) { /* created again on first use */ }
try { workplan.ensureSchema(); } catch (_) { /* additive tables are retried on first request */ }
try { reportScheduler.ensureSchema(); } catch (_) { /* added tables retry on first request */ }
router.use(requireModulePermission('digital_marketing', 'V'));
const send = (res, fn, what) => {
  try { res.json(fn()); } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    console.error('[marketing-panel]', e.message);
    res.status(500).json({ error: `Could not ${what}` });
  }
};

router.get('/', marketingAccess('marketing.analytics', 'marketing.tasks', 'V'), (req, res) => send(res, () => svc.desk(req.user, req.query), 'load the Marketing panel'));
router.post('/assign', marketingAccess('marketing.team', 'marketing.content_creation', ['C', 'E']), (req, res) => send(res, () => svc.assignWork(req.user, req.body || {}), 'assign the work'));
router.post('/leads/:id/quality', marketingAccess('marketing.campaigns', 'marketing.campaign_execution', ['C', 'E']), (req, res) => send(res, () => svc.flagLead(req.user, req.params.id, req.body || {}), 'save the lead quality'));
router.post('/content/:id/performance', marketingAccess('marketing.channels', 'marketing.tasks', 'E'), (req, res) => send(res, () => svc.saveContentPerformance(req.user, req.params.id, req.body || {}), 'save the content results'));

// Work planning and execution layer. Existing campaigns, content approval, and campaign spend
// routes stay intact; these endpoints add strategy, channel work, manual metrics, budgets, and reviews.
router.get('/workplan', marketingAccess('marketing.strategy', 'marketing.tasks', 'V'), (req, res) => send(res, () => workplan.list(req.user), 'load the marketing work plan'));
router.get('/reports', marketingAccess('marketing.reports', 'marketing.reports_view', 'V'), (req, res) => send(res, () => workplan.reports(req.user), 'load marketing reports'));
router.get('/reports/schedules', marketingAccess('marketing.reports', 'marketing.reports_view', 'V'), (req, res) => send(res, () => reportScheduler.list(req.user), 'load scheduled reports'));
router.post('/reports/schedules', marketingAccess('marketing.reports', 'marketing.reports_view', 'C'), requireModulePermission('scheduled_reports', 'C'), (req, res) => send(res, () => reportScheduler.create(req.user, req.body || {}), 'schedule a marketing report'));
router.patch('/reports/schedules/:id', marketingAccess('marketing.reports', 'marketing.reports_view', 'E'), requireModulePermission('scheduled_reports', 'E'), (req, res) => send(res, () => reportScheduler.update(req.user, req.params.id, req.body || {}), 'update the report schedule'));
router.post('/reports/schedules/:id/run', marketingAccess('marketing.reports', 'marketing.reports_view', 'E'), requireModulePermission('scheduled_reports', 'E'), async (req, res) => {
  try { res.json(await reportScheduler.runNow(req.user, req.params.id)); }
  catch (e) { res.status(e.status || 500).json({ error: e.message || 'Could not generate the marketing report' }); }
});
router.get('/report-runs/:id/download', marketingAccess('marketing.reports', 'marketing.reports_view', 'X'), needExport('digital_marketing'), (req, res) => {
  try { const file=reportScheduler.runDownload(req.user,req.params.id); res.setHeader('Content-Type',file.mime_type); res.setHeader('Content-Disposition',`attachment; filename="${file.file_name.replace(/["\\\r\n]/g,'_')}"`); res.send(file.buffer); }
  catch (e) { res.status(e.status || 500).json({ error:e.message || 'Could not download the marketing report' }); }
});
router.post('/plans', marketingAccess('marketing.strategy', 'marketing.tasks', 'C'), (req, res) => send(res, () => workplan.createPlan(req.user, req.body || {}), 'create the marketing plan'));
router.patch('/plans/:id', marketingAccess('marketing.strategy', 'marketing.tasks', 'E'), (req, res) => send(res, () => workplan.updatePlan(req.user, req.params.id, req.body || {}), 'update the marketing plan'));
router.post('/plans/:id/work-items', marketingAccess('marketing.team', 'marketing.tasks', 'C'), (req, res) => send(res, () => workplan.createWorkItem(req.user, req.params.id, req.body || {}), 'assign the marketing work'));
router.patch('/work-items/:id', marketingAccess('marketing.team', 'marketing.tasks', 'E'), (req, res) => send(res, () => workplan.updateWorkItem(req.user, req.params.id, req.body || {}), 'update the work item'));
router.post('/work-items/:id/metrics', marketingAccess('marketing.channels', 'marketing.tasks', 'E'), (req, res) => send(res, () => workplan.saveMetrics(req.user, req.params.id, req.body || {}), 'save the channel metrics'));
router.post('/plans/:id/budgets', marketingAccess('marketing.budgets', 'marketing.campaign_execution', 'C'), (req, res) => send(res, () => workplan.requestBudget(req.user, req.params.id, req.body || {}), 'request the channel budget'));
router.post('/budgets/:id/decision', marketingAccess('marketing.budgets', 'marketing.campaign_execution', 'A'), (req, res) => send(res, () => workplan.decideBudget(req.user, req.params.id, req.body || {}), 'decide the budget request'));
router.post('/budgets/:id/revisions', marketingAccess('marketing.budgets', 'marketing.campaign_execution', 'C'), (req, res) => send(res, () => workplan.requestBudgetRevision(req.user, req.params.id, req.body || {}), 'request a budget increase'));
router.post('/budget-revisions/:id/decision', marketingAccess('marketing.budgets', 'marketing.campaign_execution', 'A'), (req, res) => send(res, () => workplan.decideBudgetRevision(req.user, req.params.id, req.body || {}), 'decide the budget increase'));
router.post('/plans/:id/costs', marketingAccess('marketing.budgets', 'marketing.campaign_execution', 'E'), (req, res) => send(res, () => workplan.addCost(req.user, req.params.id, req.body || {}), 'record the marketing cost'));
router.post('/plans/:id/optimizations', marketingAccess('marketing.strategy', 'marketing.tasks', 'C'), (req, res) => send(res, () => workplan.createOptimization(req.user, req.params.id, req.body || {}), 'create the optimization review'));
router.patch('/optimizations/:id', marketingAccess('marketing.strategy', 'marketing.tasks', 'E'), (req, res) => send(res, () => workplan.updateOptimization(req.user, req.params.id, req.body || {}), 'update the optimization review'));
router.post('/plans/:id/campaigns/:campaignId', marketingAccess('marketing.campaigns', 'marketing.campaign_execution', 'E'), (req, res) => send(res, () => workplan.linkCampaign(req.user, req.params.id, req.params.campaignId), 'link the campaign'));


// Team collaboration (services/marketing-collab.js, 4 Nov 2026): team board, discussion threads, budget increases.
const collab = require('../services/marketing-collab');
// 5 Dec 2026 (Claude, image gap check): task & team report, budget by month / channel, repeating tasks (services/marketing-team.js).
const mteam = () => require('../services/marketing-team');
router.get('/team-report', marketingAccess('marketing.reports', 'marketing.reports_view', 'V'), (req, res) => send(res, () => mteam().teamReport(req.user), 'load the team report'));
router.get('/budget-by-month', marketingAccess('marketing.reports', 'marketing.reports_view', 'V'), (req, res) => send(res, () => mteam().budgetByMonth(req.user, req.query), 'load the budget report'));
router.get('/work-items/:id/recurrence', marketingAccess('marketing.team', 'marketing.tasks', 'V'), (req, res) => send(res, () => mteam().recurrenceOf(req.params.id), 'load the repeat'));
router.put('/work-items/:id/recurrence', marketingAccess('marketing.team', 'marketing.tasks', 'E'), (req, res) => send(res, () => mteam().setRecurrence(req.user, req.params.id, req.body || {}), 'save the repeat'));
router.get('/team', marketingAccess('marketing.team', 'marketing.tasks', 'V'), (req, res) => send(res, () => ({ ...collab.board(req.user), ...collab.budgetRequests(req.user) }), 'load the team board'));
router.post('/team', marketingAccess('marketing.team', 'marketing.tasks', ['C', 'E']), (req, res) => send(res, () => collab.post(req.user, req.body || {}), 'post the update'));
router.post('/team/:id/pin', marketingAccess('marketing.team', 'marketing.tasks', 'E'), (req, res) => send(res, () => collab.pin(req.user, Number(req.params.id), !!(req.body || {}).pinned), 'pin the post'));
router.get('/comments/:type/:id', marketingAccess('marketing.team', 'marketing.tasks', 'V'), (req, res) => send(res, () => collab.comments(req.user, req.params.type, req.params.id), 'load the comments'));
router.post('/comments/:type/:id', marketingAccess('marketing.team', 'marketing.tasks', ['C', 'E']), (req, res) => send(res, () => collab.addComment(req.user, req.params.type, req.params.id, req.body || {}), 'add the comment'));
router.post('/campaigns/:id/budget-request', marketingAccess('marketing.budgets', 'marketing.campaign_execution', 'C'), (req, res) => send(res, () => collab.requestBudget(req.user, req.params.id, req.body || {}), 'send the budget request'));
router.post('/budget-requests/:id/decision', marketingAccess('marketing.budgets', 'marketing.campaign_execution', 'A'), (req, res) => send(res, () => collab.decideBudget(req.user, req.params.id, req.body || {}), 'decide the budget request'));

module.exports = router;
