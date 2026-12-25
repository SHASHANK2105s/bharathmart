'use strict';

// Enquiry Desk API for Inside Sales (services/enquiry-desk.js). Behind requireAuth + requirePasswordChanged
// (server.js). Read-only; actions go through the existing assign / call / complete-details / duplicate-review endpoints.
const express = require('express');
const { requireModulePermission } = require('../middleware/auth');
const { buildDesk } = require('../services/enquiry-desk');
const failures = require('../services/enquiry-capture-failures');
const { requireTier } = require('../middleware/auth');
const routerAccess = (req, res, next) => {
  if (req.user?.role === 'admin' || ['inside_sales', 'super_admin', 'crm_admin'].includes(req.user?.tier)) return next();
  return res.status(403).json({ error: 'Your role tier is not permitted to perform this action' });
};

const failureAdmin = (user) => user.role === 'admin' || ['super_admin','crm_admin'].includes(user.tier);
function failureVisible(row, user) {
  if (failureAdmin(user) || user.access_scope === 'all_india') return true;
  // 11 Dec 2026: a capture without a verified operating state goes to the central review queue every Inside Sales user sees.
  if (user.tier === 'inside_sales' && failures.isCentral(row)) return true;
  let payload = row.payload || {};
  if (!payload || Array.isArray(payload) || typeof payload !== 'object') payload = {};
  const state = payload.state || payload.customer_state || payload.region || payload.province;
  if (!state) return false;
  return require('./leads').isLeadVisible({ state, branch: payload.branch || null, branch_id: payload.branch_id || null, owner_id: null, dealer_id: null }, user);
}

const router = express.Router();
router.get('/', requireModulePermission('enquiries_leads', 'V'), (req, res) => {
  try { res.json(buildDesk(req.user, req.query)); } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    console.error('[enquiry-desk]', e.message);
    res.status(500).json({ error: 'Could not load the enquiry desk' });
  }
});

// ---- 11 Dec 2026 (owner-approved workflow corrections) --------------------------------------------------------------
// Possible duplicate held before assignment: genuine new / duplicate / link as repeat / keep pending (reason, audited).
router.post('/duplicates/:leadId/resolve', requireModulePermission('enquiries_leads', 'E'), (req, res) => {
  const { isLeadVisible } = require('./leads');
  const b = req.body || {};
  const r = require('../services/intake-workflow').resolveDuplicate(req.params.leadId, req.user, String(b.action || ''), b.reason, isLeadVisible);
  if (r.status !== 200) return res.status(r.status).json({ error: r.error });
  res.json(r);
});
// "Request type to confirm": authorised classification as Sales / Service / AMC (reason, audited). No technical work.
router.post('/routing/:leadId/classify', requireModulePermission('enquiries_leads', 'E'), (req, res) => {
  const { isLeadVisible } = require('./leads');
  const b = req.body || {};
  const r = require('../services/intake-workflow').classifyReview(req.params.leadId, req.user, String(b.type || ''), b.reason, isLeadVisible);
  if (r.status !== 200) return res.status(r.status).json({ error: r.error });
  res.json(r);
});
// Exception escalations: list (scope-filtered) and the manual Escalate action (reason >= 10 characters, audited).
function escalationVisible(item, user) {
  if (user.role === 'admin' || ['super_admin', 'crm_admin'].includes(user.tier) || user.access_scope === 'all_india') return true;
  const db = require('../db'); const { isLeadVisible } = require('./leads');
  if (item.lead_id) { const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(item.lead_id); if (lead) return isLeadVisible(lead, user); }
  if (!item.state) return user.tier === 'inside_sales'; // unknown state: the central Inside Sales review
  return isLeadVisible({ state: item.state, branch: null, branch_id: null, owner_id: null, dealer_id: null }, user);
}
router.get('/escalations', requireModulePermission('enquiries_leads', 'V'), (req, res) => {
  const esc = require('../services/exception-escalation');
  if (!esc.canEscalate(req.user)) return res.status(403).json({ error: 'Your role cannot see exception escalations' });
  res.json({ items: esc.list({ status: ['open', 'resolved', 'all'].includes(req.query.status) ? req.query.status : 'open', limit: 200, visible: escalationVisible, user: req.user }), types: esc.TYPES });
});
router.post('/escalations', requireModulePermission('enquiries_leads', 'V'), (req, res) => {
  const b = req.body || {};
  const r = require('../services/exception-escalation').escalateManual({ exception_type: String(b.exception_type || ''), entity_id: String(b.entity_id || '') }, req.user, b.reason, escalationVisible);
  if (r.status !== 200) return res.status(r.status).json({ error: r.error });
  res.json(r);
});

router.get('/failed-captures', routerAccess, requireModulePermission('enquiries_leads', 'V'), (req, res) => {
  const items = failures.list({ status: req.query.status || 'pending', search: req.query.search || '' }).filter((f) => failureVisible(f, req.user))
    .map((f) => failures.isCentral(f) ? (failureAdmin(req.user) ? { ...f, central: true } : failures.centralView(f)) : f);
  res.json({ items, total: items.length });
});
router.post('/failed-captures/:id/retry', routerAccess, requireModulePermission('enquiries_leads', 'E'), async (req, res) => {
  const row = failures.list({ status: 'all', limit: 5000 }).find((f) => Number(f.id) === Number(req.params.id));
  if (!row || !failureVisible(row, req.user)) return res.status(404).json({ error: 'Failed capture not found' });
  const userOverride = req.body && req.body.payload; let override = userOverride;
  // 15 Dec 2026: a Meta lead that could not be read when it arrived is read from Meta again before the retry.
  if (row.payload && row.payload.meta_fetch_pending && row.payload.leadgen_id && ['pending', 'failed'].includes(row.status)) {
    const adLeads = require('../services/ad-lead-connectors');
    const fetched = await adLeads.fetchMetaLead(row.payload.leadgen_id);
    if (!fetched.ok) return res.status(502).json({ resolved: false, error: fetched.error });
    override = { ...adLeads.metaLeadToPayload(fetched.lead, row.payload), meta_fetch_pending: false, ...(override && typeof override === 'object' ? override : {}) };
  }
  if (!failureAdmin(req.user) && failures.isCentral(row) && userOverride && typeof userOverride === 'object'
    && ['state', 'customer_state', 'region', 'province', 'city', 'customer_city', 'district', 'town'].some((k) => userOverride[k] !== undefined)) {
    return res.status(400).json({ error: 'Use Verify location to set the state and city of this capture (a reason is required).', code: 'LOCATION_VERIFICATION_REQUIRED' });
  }
  const result = failures.retry(req.params.id, req.user.id, override, (payload) => {
    if (row.source === 'Email') {
      if (payload.parse_failed) return { ok: false, httpStatus: 409, error: 'This message could not be parsed. The mailbox poller will retry it while it remains unread.' };
      const emailResult = require('../services/email-poller').ingestEmailMessage(payload);
      return { ok: Boolean(emailResult.success), httpStatus: emailResult.success ? 200 : 400, lead_id: emailResult.lead_id || null,
        duplicate: emailResult.action === 'skipped_duplicate' || emailResult.action === 'lead_updated_duplicate', error: emailResult.error };
    }
    return require('./webhook').ingestWithAttribution(payload); // DEF-IS-28: attribution kept on a manual retry
  });
  res.status(result.status).json(result);
});
// 11 Dec 2026: confirm the location of a capture that has no verified state, then retry it through the normal capture
// and shared assignment. Unverifiable input returns 400 and the capture stays in the review queue unchanged.
router.post('/failed-captures/:id/verify-location', routerAccess, requireModulePermission('enquiries_leads', 'E'), (req, res) => {
  const row = failures.list({ status: 'all', limit: 5000 }).find((f) => Number(f.id) === Number(req.params.id));
  if (!row || !failureVisible(row, req.user)) return res.status(404).json({ error: 'Failed capture not found' });
  if (row.source === 'Email') return res.status(409).json({ error: 'E-mail captures are retried from the mailbox. Add the enquiry manually if the location is known.' });
  const result = failures.verifyLocationAndRetry(req.params.id, req.body || {}, req.user, (payload) => require('./webhook').ingestWithAttribution(payload));
  res.status(result.status).json(result);
});
router.post('/failed-captures/:id/dismiss', routerAccess, requireModulePermission('enquiries_leads', 'E'), (req, res) => {
  const row = failures.list({ status: 'all', limit: 5000 }).find((f) => Number(f.id) === Number(req.params.id));
  if (!row || !failureVisible(row, req.user)) return res.status(404).json({ error: 'Failed capture not found' });
  const result = failures.dismiss(req.params.id, req.user.id, req.body && req.body.reason);
  res.status(result.status).json(result);
});
router.get('/language-reassignment', routerAccess, requireModulePermission('enquiries_leads', 'V'), (req, res) => {
  res.json({ items: require('../services/language-reassignment').listPending(req.user) });
});

const corrections = require('../services/inside-sales-corrections');
const dateBound = (value,end=false) => {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(value||'')))return null;
  const start=Date.parse(`${value}T00:00:00Z`)-5.5*3600000;
  return start+(end?86400000-1:0);
};
router.get('/location-verifications',routerAccess,requireModulePermission('enquiries_leads','V'),(req,res)=>{
  try { res.json(corrections.listLocationQueue(req.user,{...req.query,fromMs:dateBound(req.query.from),toMs:dateBound(req.query.to,true)})); }
  catch(err){res.status(500).json({error:'Could not load location verification work.'});}
});
router.post('/location-verifications/:id/verify',routerAccess,requireModulePermission('enquiries_leads','E'),(req,res)=>{
  const result=corrections.verifyLocation(Number(req.params.id),req.body||{},req.user);
  if(result.status!==200)return res.status(result.status).json(result.body);res.json(result.body);
});
router.post('/location-verifications/:id/follow-up',routerAccess,requireModulePermission('enquiries_leads','E'),(req,res)=>{
  const result=corrections.requestLocationFollowUp(Number(req.params.id),req.body?.reason,req.user);
  if(result.status!==200)return res.status(result.status).json(result.body);res.json(result.body);
});
router.patch('/leads/:id/customer-details',routerAccess,requireModulePermission('enquiries_leads','E'),requireModulePermission('customer_database','E'),(req,res)=>{
  const result=corrections.correctCustomerDetails(req.params.id,req.body||{},req.user);
  if(result.status!==200)return res.status(result.status).json(result.body);res.json(result.body);
});
// Final completion (11 Dec 2026, decision 3.2): confirm a number a Sales Engineer marked wrong (Inside Sales does not call).
router.post('/leads/:id/number-confirmed',routerAccess,requireModulePermission('enquiries_leads','E'),requireModulePermission('customer_database','E'),(req,res)=>{
  const result=corrections.confirmNumber(req.params.id,req.body||{},req.user);
  if(result.status!==200)return res.status(result.status).json(result.body);res.json(result.body);
});
router.post('/leads/:id/invalid',routerAccess,requireModulePermission('enquiries_leads','E'),(req,res)=>{
  const result=corrections.markInvalid(req.params.id,req.body||{},req.user);
  if(result.status!==200)return res.status(result.status).json(result.body);res.json(result.body);
});
router.post('/leads/:id/invalid/restore',routerAccess,requireModulePermission('enquiries_leads','E'),(req,res)=>{
  const result=corrections.restoreInvalid(req.params.id,req.body?.reason,req.user);
  if(result.status!==200)return res.status(result.status).json(result.body);res.json(result.body);
});
router.get('/leads/:id/correction-history',routerAccess,requireModulePermission('enquiries_leads','V'),(req,res)=>{
  const result=corrections.history(req.params.id,req.user);
  if(result.error)return res.status(404).json(result);res.json(result);
});
router.get('/invalid-enquiries',routerAccess,requireModulePermission('enquiries_leads','V'),(req,res)=>{
  try { const items=corrections.listInvalid(req.user);res.json({items,total:items.length}); }
  catch(_){res.status(500).json({error:'Could not load invalid enquiries.'});}
});
router.get('/assignment-exceptions',routerAccess,requireModulePermission('enquiries_leads','V'),(req,res)=>{
  try { const items=corrections.listAssignmentExceptions(req.user);res.json({items,total:items.length}); }
  catch(_){res.status(500).json({error:'Could not load assignment exceptions.'});}
});
router.get('/first-contact-sla-report',routerAccess,requireModulePermission('enquiries_leads','V'),(req,res)=>{
  try { res.json(require('../services/inside-sales-analytics').build(req.user,req.query).reports.sla); }
  catch(e){res.status(e.status||500).json({error:e.status?e.message:'Could not load first-contact SLA report.'});}
});

router.get('/reports',routerAccess,requireModulePermission('enquiries_leads','V'),(req,res)=>{
  try{const d=require('../services/inside-sales-analytics').build(req.user,req.query);d.can_export=require('../middleware/auth').canExport(req.user,'enquiries_leads');res.json(d);}
  catch(e){res.status(e.status||500).json({error:e.status?e.message:'Could not build the Inside Sales reports.'});}
});
router.get('/reports.csv',routerAccess,requireModulePermission('enquiries_leads','V'),(req,res,next)=>{
  const {canExport,exportDenied,auditExport}=require('../middleware/auth');
  if(!canExport(req.user,'enquiries_leads'))return res.status(403).json(exportDenied(req.user,'enquiries_leads'));
  try{
    const data=require('../services/inside-sales-analytics').build(req.user,req.query);
    const lines=[['Report','Group','Name','Count','Details']];
    const add=(report,group,items,label)=>{for(const x of items||[])lines.push([report,group,x[label]||'',x.count||0,'']);};
    add('Enquiries','Source',data.reports.enquiries.by_source,'source');add('Enquiries','State',data.reports.enquiries.by_state,'state');add('Enquiries','City',data.reports.enquiries.by_city,'city');add('Enquiries','Status',data.reports.enquiries.by_status,'status');
    for(const x of data.reports.assignments.by_engineer)lines.push(['Assignments','Sales Engineer',x.employee,x.enquiries!=null?x.enquiries:x.assigned,`Distinct enquiries; assignment events ${x.assigned}; automatic ${x.automatic}; manual ${x.manual}; current open ${x.open}`]);
    for(const [label,key] of [['Within SLA','contacted_within_sla'],['After SLA','contacted_after_sla'],['Overdue','still_overdue']])lines.push(['First Contact SLA','Summary',label,data.reports.sla[key],'']);
    for(const x of data.reports.failed_captures.by_reason)lines.push(['Failed capture','Failure reason',x.reason,x.count,'']);
    const v=data.reports.duplicate_verification;for(const [label,value] of Object.entries(v))lines.push(['Duplicate and verification','Summary',label,value,'']);
    for(const [label,value] of Object.entries(data.reports.service_amc))lines.push(['Service and AMC','Summary',label,value,'']);
    const csv=lines.map(row=>row.map(v=>{let s=String(v==null?'':v);if(/^[=+@\-]/.test(s))s=`'${s}`;return `"${s.replace(/"/g,'""')}"`;}).join(',')).join('\r\n');
    auditExport(req.user,'enquiries_leads','Inside Sales filtered reports',{filters:data.filters,format:'csv'});
    res.setHeader('Content-Type','text/csv; charset=utf-8');res.setHeader('Content-Disposition',`attachment; filename="inside-sales-reports-${data.filters.from}-${data.filters.to}.csv"`);res.send(`\uFEFF${csv}`);
  }catch(e){res.status(e.status||500).json({error:e.status?e.message:'Could not export Inside Sales reports.'});}
});
router.get('/daily-summary/settings',requireTier('super_admin'),(req,res)=>{const s=require('../services/inside-sales-daily-summary');res.json({...s.getConfig(),recipients:s.recipientOptions()});});
router.put('/daily-summary/settings',requireTier('super_admin'),(req,res)=>{const r=require('../services/inside-sales-daily-summary').saveConfig(req.body||{},req.user.id);res.status(r.status).json(r.status===200?r:{error:r.error});});
router.get('/daily-summary/history',requireTier('super_admin'),(req,res)=>res.json({items:require('../services/inside-sales-daily-summary').history(req.query.limit)}));

// ---- 12 Dec 2026 (three-panel brief): Inside Sales panel dashboard + read-only Follow-up Monitoring --------------------
{
const ext = (res, fn, what, code = 200) => {
  try { res.status(code).json(fn()); } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message, ...(e.extra || {}) });
    console.error('[panel]', e.message); res.status(500).json({ error: `Could not ${what}` });
  }
};
const csvOut = (res, fn) => { try { const o = fn(); res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Content-Disposition', `attachment; filename="${o.filename}"`); res.send(o.csv); } catch (e) { if (e.status) return res.status(e.status).json({ error: e.message }); console.error('[panel]', e.message); res.status(500).json({ error: 'Could not export the report' }); } };
  const isp = () => require('../services/inside-sales-panel');
  router.get('/panel/dashboard', routerAccess, requireModulePermission('enquiries_leads', 'V'), (req, res) => ext(res, () => isp().dashboard(req.user, req.query), 'load the dashboard'));
  router.get('/panel/action-queue', routerAccess, requireModulePermission('enquiries_leads', 'V'), (req, res) => ext(res, () => isp().actionQueue(req.user, req.query), 'load the Action Queue'));
  router.get('/panel/assignments', routerAccess, requireModulePermission('enquiries_leads', 'V'), (req, res) => ext(res, () => isp().assignments(req.user, req.query), 'load the assignment history'));
  router.get('/panel/followups', routerAccess, requireModulePermission('enquiries_leads', 'V'), (req, res) => ext(res, () => isp().followups(req.user, req.query), 'load the follow-ups'));
  router.post('/panel/followups/:leadId/remind', routerAccess, requireModulePermission('enquiries_leads', 'V'), (req, res) => ext(res, () => isp().remind(req.user, req.params.leadId, req.body || {}), 'send the reminder'));
  // 13 Dec 2026: Escalate (missed first contact; reason required; a notice, never a reassignment), History and CSV.
  router.post('/panel/followups/:leadId/escalate', routerAccess, requireModulePermission('enquiries_leads', 'V'), (req, res) => ext(res, () => {
    const { isLeadVisible } = require('./leads');
    const l = require('../db').prepare('SELECT * FROM leads WHERE id = ?').get(String(req.params.leadId));
    if (!l || !isLeadVisible(l, req.user)) { const e = new Error('Enquiry not found'); e.status = 404; throw e; }
    const r = require('../services/lead-first-contact-sla').escalateManual(l.id, req.user, (req.body || {}).reason);
    if (r.status !== 200) { const e = new Error(r.error); e.status = r.status; throw e; }
    return r;
  }, 'escalate'));
  router.get('/panel/followups/:leadId/history', routerAccess, requireModulePermission('enquiries_leads', 'V'), (req, res) => ext(res, () => require('../services/first-contact-monitor').history(req.user, req.params.leadId), 'load the history'));
  router.get('/panel/followups.csv', routerAccess, requireModulePermission('enquiries_leads', 'V'), require('../middleware/auth').requireExportPermission('enquiries_leads'),
    (req, res) => csvOut(res, () => ({ filename: `follow-up-monitoring-${new Date().toISOString().slice(0, 10)}.csv`, csv: `\ufeff${require('../services/first-contact-monitor').csv(req.user, req.query)}` })));
}

module.exports = router;
module.exports.escalationVisible = escalationVisible;
