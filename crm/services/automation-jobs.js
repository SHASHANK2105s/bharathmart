'use strict';
/**
 * The registry of every scheduled job of the CRM (21 Dec 2026, master automation audit). server.js calls registerAll()
 * once at start-up; test/automation-jobs-verification.js calls it on an isolated database to check that every job is
 * registered once, belongs to a Control Centre panel and runs without errors.
 *
 * Business timings, recipients and on/off switches stay Super Admin settings read by each job; nothing here changes them.
 * liveOnly: not in test runs unless the named environment switch is '1' (then with its own first run after `first` ms).
 * Each fn returns counts for the run history (services/automation-monitor.js keeps counts only, never customer data).
 */
const monitor = require('./automation-monitor');

const MIN = 60 * 1000; const HOUR = 60 * MIN;
const ms = (v, d) => (Number(v) >= 5000 ? Number(v) : d);

/** Registers all jobs. Returns { legacy, switched } for server.js to start. `all: true` registers live-only jobs too (tests). */
function registerAll({ live = process.env.NODE_ENV !== 'test', all = false } = {}) {
  const legacy = []; const switched = [];
  const job = (key, label, panel, intervalMs, fn, { liveOnly = false, sw = null, first = MIN, alertAfter = 3 } = {}) => {
    const on = !live && liveOnly && sw && process.env[sw] === '1';
    if (!live && liveOnly && !on && !all) return;
    monitor.register(key, { label, panel, intervalMs, fn, alertAfter });
    if (on) switched.push({ key, first }); else if (!(!live && liveOnly)) legacy.push(key);
  };
  const req = (m) => require(m);
  const leadsRouter = req('../routes/leads'); const amcRouter = req('../routes/amc'); const notificationsRouter = req('../routes/notifications');
  const tasksRouter = req('../routes/tasks'); const feedbackRouter = req('../routes/feedback'); const quotationsRouter = req('../routes/quotations'); const webhookRouter = req('../routes/webhook');

  // ---- Inside Sales (2.7) ----
  // The first-contact reminders / escalation ladder run as "first_contact_sla" (below). This job never moves an enquiry to
  // another engineer: 23 Dec 2026 (owner, Inside Sales Batch C) the Super Admin switch for automatic moves was removed.
  job('lead_sla', 'First-contact deadline check (alert managers; never moves the enquiry)', 'sales_engineer', 15 * MIN, () => ({ overdue: leadsRouter.runSlaBreachSweep() }));
  // 23 Dec 2026 (Inside Sales Batch C, DEF-IS-19): the 5-minute "missing details" sweep is retired. New enquiries are not
  // held for missing details since 13 Dec 2026; older held records stay on the Enquiry Desk (Older records: missing
  // details) and still follow the exception escalation ladder until someone completes them.
  job('auto_assign', 'Automatic enquiry assignment', 'inside_sales', 5 * MIN, () => { const r = req('./auto-assign').runAutoAssignSweep(); if (r.assigned.length) console.log(`[auto-assign] ${r.assigned.length} enquiries assigned`); return r; }, { liveOnly: true, sw: 'AUTO_ASSIGN_SWEEP', first: MIN });
  job('capture_auto_retry', 'Failed enquiry capture retry', 'inside_sales', 5 * MIN, async () => { const r = await req('./capture-auto-retry').runSweep(); if (r.resolved) console.log(`[capture auto-retry] ${r.resolved} failed capture(s) captured on retry`); return r; }, { liveOnly: true, sw: 'CAPTURE_AUTO_RETRY', first: 90 * 1000 });
  job('inside_sales_automation', 'Location fix by PIN code and ad test-lead clean-up', 'inside_sales', ms(process.env.IS_AUTOMATION_EVERY_MS, 2 * MIN), () => {
    const loc = req('./inside-sales-corrections').runLocationAutoFix();
    const tests = req('./enquiry-capture-failures').dismissTestCaptures();
    if (loc.fixed.length) console.log(`[inside-sales automation] ${loc.fixed.length} location(s) fixed from the PIN code`);
    if (tests.dismissed) console.log(`[inside-sales automation] ${tests.dismissed} ad test lead(s) dismissed`);
    return { locations_fixed: loc.fixed.length, test_leads_dismissed: tests.dismissed };
  }, { liveOnly: true, sw: 'IS_AUTOMATION', first: Number(process.env.IS_AUTOMATION_FIRST_MS || 45 * 1000) });
  job('inside_sales_daily_summary', 'Inside Sales daily summary', 'inside_sales', 5 * MIN, () => req('./inside-sales-daily-summary').run(), { liveOnly: true });
  job('indiamart_poller', 'IndiaMART enquiry pull', 'inside_sales', 15 * MIN, async () => (await webhookRouter.runIndiaMartPollerSweep()) || { configured: false });
  job('bharatmart_poller', 'Bharat Mart enquiry pull', 'inside_sales', 15 * MIN, async () => (await webhookRouter.runBharatMartPollerSweep()) || { configured: false });
  // 23 Dec 2026 (DEF-IS-13): the enquiry mailbox pull, checked every minute against the Super Admin's poll interval; Run Now
  // (IT / Super Admin) polls at once.
  job('email_imap', 'Email enquiries (IMAP mailbox) pull', 'inside_sales', MIN, (ctx) => req('./email-poller').runScheduledEmailPoll({ force: !!(ctx && ctx.trigger === 'manual') }));

  // ---- Sales Engineer (2.6) ----
  job('notifications', 'Follow-up reminders (day offsets)', 'sales_engineer', 5 * MIN, () => { notificationsRouter.runReminderSweep(); return {}; });
  job('followups', 'Overdue follow-up calls', 'sales_engineer', 5 * MIN, () => { tasksRouter.runFollowupSweep(); return {}; });
  job('quotations_expiry', 'Quotation validity expiry', 'sales_engineer', 5 * MIN, () => { quotationsRouter.runQuotationExpirySweep(); return {}; });
  job('payment_calls', 'Payment follow-up calls on due dates', 'sales_engineer', 15 * MIN, () => req('./payment-calls').runPaymentCallSweep());
  job('visit_reminders', 'Customer visit reminders (day before / on the day)', 'sales_engineer', 15 * MIN, () => req('./visit-reminders').runVisitReminderSweep());
  job('se_day_plan', 'Sales Engineer day plans and team summaries', 'sales_engineer', 10 * MIN, () => req('./se-day-plan').run(), { liveOnly: true });

  // ---- State Head / Branch Head (2.3 / 2.4) and Sales Manager (2.5) ----
  job('approval_sla', 'Discount approval reminders and escalation', 'state_head', 15 * MIN, () => req('./approval-sla').runApprovalSlaSweep());
  job('inactivity_alerts', 'Inactive Sales Engineer alerts', 'state_head', 30 * MIN, () => { req('./inactivity-alerts').runInactivitySweep(); return {}; }, { liveOnly: true });
  job('sales_manager', 'Sales Manager alerts', 'sales_manager', HOUR, () => { req('./sales-manager').runSalesManagerSweep(); return {}; });

  // ---- Service Engineer (2.9) and AMC Coordinator (2.11) ----
  // Overdue AMC visits: remind and escalate, each step once per scheduled date. The engineer is never changed automatically
  // (owner decision C, 21 Dec 2026); the Service Manager reassigns by hand with a reason.
  job('visit_overdue', 'Overdue AMC visit reminders and escalation', 'amc_coordinator', 15 * MIN, () => { amcRouter.runVisitOverdueSweep(); return {}; });
  job('engineer_callbacks', 'Service Engineer callbacks due', 'service_engineer', 15 * MIN, () => req('./service-engineer-ext').callbackSweep());
  job('amc_reminders', 'AMC renewal reminders (30 / 7 days / expired)', 'amc_coordinator', 15 * MIN, () => { amcRouter.runRenewalReminderSweep(); return {}; });
  job('amc_expiry', 'AMC expiry', 'amc_coordinator', 15 * MIN, () => { amcRouter.runAmcExpirySweep(); return {}; });
  job('amc_payments', 'AMC instalment reminders and escalation', 'amc_coordinator', 15 * MIN, () => req('./amc-payments').sweep());
  job('amc_coordinator', 'AMC Coordinator alerts', 'amc_coordinator', HOUR, () => { req('./amc-coordinator-panel').runAmcCoordinatorSweep(); return {}; });
  job('amc_feedback', 'Feedback request when an AMC term ends', 'amc_coordinator', 15 * MIN, () => { feedbackRouter.runAmcCompletionSweep(); return {}; });

  // ---- Production (2.12), Purchase / Stores (2.13) ----
  job('production_delays', 'Late production jobs', 'production', HOUR, () => { req('./production-plan').runDelaySweep(); return {}; });
  job('production_panel', 'Production alerts (job cards, approvals, inspections, clearances)', 'production', HOUR, () => { req('./production-v2').runSweep(); return {}; });
  job('stores_overdue', 'Overdue supplier deliveries', 'purchase', HOUR, () => { req('./stores-plan').runStoresSweep(); return {}; });
  job('purchase_panel', 'Purchase / Stores alerts', 'purchase', HOUR, () => { req('./purchase-panel-v2').runSweep(); return {}; });

  // ---- Accounts (2.14) ----
  job('collections', 'Instalment reminders and overdue escalation', 'accounts', HOUR, () => req('./collections').runCollectionsSweep());
  job('finance', 'Accounts alerts (invoices, verifications, supplier payments, bank lines)', 'accounts', HOUR, () => { req('./finance-panel').runFinanceSweep(); return {}; });
  job('client_reminders', 'Customer reminders (quotation, payment, AMC) - master switch in Settings', 'accounts', 15 * MIN, () => req('./client-reminders').runCustomerRemindersSweep());

  // ---- HR (2.15) ----
  job('hr', 'HR alerts (missing punches, lates, leavers)', 'hr', HOUR, () => { req('./hr-panel').runHrSweep(); return {}; });
  job('attendance_missed_checkout', 'Close missed check-outs (flagged for review)', 'hr', 15 * MIN, () => ({ closed: req('./attendance-day').closeMissedCheckouts() }));
  job('incentive_auto_calculate', 'Incentive lines for manager review', 'hr', HOUR, () => req('./incentive-payroll').autoCalculate(), { liveOnly: true });

  // ---- Digital Marketing (2.16 / 2.17) ----
  job('marketing_reports', 'Scheduled marketing reports', 'marketing', 15 * MIN, () => req('./marketing-report-scheduler').runDue());
  job('marketing_task_reminders', 'Marketing task reminders', 'marketing', HOUR, () => req('./marketing-team').runReminderSweep(), { liveOnly: true });
  job('marketing_hub_automation', 'Marketing automation (publishing, approvals, budgets, campaigns)', 'marketing', HOUR, () => req('./marketing-hub').runSweep(), { liveOnly: true });

  // ---- Dealer (2.18) ----
  job('dealer_portal', 'Dealer status notices', 'dealer', 15 * MIN, () => { req('./dealer-portal').runDealerSweep(); return {}; });

  // ---- Super Admin (2.1) and IT (2.2) ----
  job('daily_brief', 'Super Admin daily summary', 'super_admin', 15 * MIN, () => req('./daily-brief').run());
  job('it_health_report', 'Daily IT health report', 'it_admin', 10 * MIN, () => req('./it-health-report').runDue(), { liveOnly: true, sw: 'IT_HEALTH_REPORT', first: 3 * MIN });
  const autoBackup = require('./auto-backup');
  if (autoBackup.enabled()) job('daily_backup', 'Daily database and uploads backup (checked copy)', 'it_admin', HOUR, async () => {
    const r = await autoBackup.runAutoBackup();
    if (r.ran) console.log(`[Auto Backup] ${r.file} (${Math.round(r.bytes / 1024)} KB, ${r.uploaded_files} uploaded file(s)) in ${r.folder}`);
    if (r.ran) { try { req('./backup-status').recordRun(r, 'scheduled', null); } catch (_) { /* the IT screen falls back to "Not checked yet" */ } }
    return { ran: !!r.ran, bytes: r.bytes || 0, uploaded_files: r.uploaded_files || 0, mirrored: !!r.mirrored, offsite: !!r.offsite };
  }, { alertAfter: 1 }); // a failed backup is told to IT at once (owner decision 21 Dec 2026)
  // Weekly isolated restore test of the newest (off-site, else local) copy in a temporary folder; a failure alerts IT at once.
  if (autoBackup.enabled()) job('backup_restore_test', 'Weekly backup restore test (isolated copy)', 'it_admin', 6 * HOUR, () => req('./backup-offsite').runRestoreTestDue(), { alertAfter: 1 });

  // Inside Sales and service jobs registered by their own modules (persistent since 13 / 20 Dec 2026).
  monitor.register('first_contact_sla', { label: 'First-contact reminders and escalations', panel: 'inside_sales', intervalMs: ms(process.env.FIRST_CONTACT_SWEEP_MS, 5 * MIN),
    fn: () => require('./lead-first-contact-sla').runSweep() });
  monitor.register('exception_escalation', { label: 'Exception reminders and escalations', panel: 'inside_sales', intervalMs: ms(process.env.EXCEPTION_ESCALATION_SWEEP_MS, 5 * MIN),
    fn: () => { const r = require('./exception-escalation').runSweep(); if (r.escalated || r.reminders) console.log(`[exception-escalation] ${r.reminders} reminders, ${r.escalated} escalations, ${r.resolved} resolved`); return r; } });
  require('./service-deadlines').registerJobs(); // 20 Dec 2026: Support Coordinator / Service Manager jobs
  // 21 Dec 2026 (owner decision D7): demonstration reminders and the follow-up call after a demonstration.
  job('demo_reminders', 'Demonstration reminders and follow-up calls', 'sales_engineer', 15 * MIN, () => req('./demonstrations').sweep());
  return { legacy, switched };
}

module.exports = { registerAll, MIN, HOUR };
