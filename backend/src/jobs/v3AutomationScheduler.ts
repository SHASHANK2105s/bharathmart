import cron, { ScheduledTask } from "node-cron";
import { withCronLease } from "../services/cronLock.service";
import { dispatchPendingOutboxEvents } from "../services/outbox.service";
import { expireStaleStockReservations } from "../services/stockReservation.service";
import { checkOverdueSupportTickets } from "../services/supportAi.service";
import { collectCapacitySnapshot, evaluateAndSnapshotSlos, evaluateSelfMonitoringRules, runSyntheticJourneys } from "../services/observability.service";
import { runAllIntegrationProbes } from "../services/integrationHealth.service";
import { createDatabaseBackup, enforceBackupRetention } from "../services/backup.service";
import { runDataRetentionSweep } from "../services/privacyLifecycle.service";
import { registerAllV3JobHandlers } from "../services/jobHandlers";
import { startDurableJobWorker, stopDurableJobWorker } from "../services/jobQueue.service";
import { scanAndNotifyAbandonedCarts } from "../utils/growthAlerts";
import { runDueRecurringProcurementSchedules } from "../services/serviceScheduling";
import { replayFailedCrmDeliveries } from "../utils/crmBridge";

const tasks: ScheduledTask[] = [];

export function startV3OperationsRuntime() {
  registerAllV3JobHandlers();
  startDurableJobWorker();

  // Every 1 minute: dispatch OutboxEvents + expire TTL stock reservations
  tasks.push(
    cron.schedule("* * * * *", () => {
      withCronLease("v3_outbox_dispatch", 50_000, () => dispatchPendingOutboxEvents(30)).catch(() => undefined);
      withCronLease("v3_stock_reservation_expiry", 50_000, () => expireStaleStockReservations()).catch(() => undefined);
    }),
  );

  // Every 5 minutes: check Support SLA deadlines, evaluate Alert Rules & replay failed CRM webhook deliveries (bounded)
  tasks.push(
    cron.schedule("*/5 * * * *", () => {
      withCronLease("v3_support_sla_check", 4 * 60_000, () => checkOverdueSupportTickets()).catch(() => undefined);
      withCronLease("v3_observability_eval", 4 * 60_000, () => evaluateSelfMonitoringRules()).catch(() => undefined);
      withCronLease("v3_crm_dead_letter_replay", 4 * 60_000, () => replayFailedCrmDeliveries({ limit: 15 })).catch(() => undefined);
    }),
  );

  // Every 15 minutes: scheduled integration probes, SLO snapshots, non-financial synthetics & capacity tracking
  tasks.push(
    cron.schedule("*/15 * * * *", () => {
      withCronLease("v7_integration_probes", 10 * 60_000, () => runAllIntegrationProbes()).catch(() => undefined);
      withCronLease("v7_slo_snapshot", 10 * 60_000, () => evaluateAndSnapshotSlos()).catch(() => undefined);
      withCronLease("v7_synthetic_journeys", 10 * 60_000, () => runSyntheticJourneys()).catch(() => undefined);
      withCronLease("v7_capacity_capture", 10 * 60_000, () => collectCapacitySnapshot()).catch(() => undefined);
    }),
  );

  // Every hour: abandoned cart recovery reminder scan + recurring B2B procurement schedules
  tasks.push(
    cron.schedule("0 * * * *", () => {
      withCronLease("v5_abandoned_cart_scan", 50_000, () => scanAndNotifyAbandonedCarts(24)).catch(() => undefined);
      withCronLease("v5_recurring_procurement_run", 50_000, () => runDueRecurringProcurementSchedules()).catch(() => undefined);
    }),
  );

  // Daily at 02:00 UTC: scheduled config snapshot, backup retention enforcement & DPDP data retention sweep
  tasks.push(
    cron.schedule("0 2 * * *", () => {
      withCronLease("v7_daily_config_backup", 50_000, () => createDatabaseBackup({ backupType: "CONFIG_SNAPSHOT", retentionDays: 30 })).catch(() => undefined);
      withCronLease("v7_daily_backup_prune", 50_000, () => enforceBackupRetention()).catch(() => undefined);
      withCronLease("v7_daily_retention_sweep", 50_000, () => runDataRetentionSweep({ dryRun: false })).catch(() => undefined);
    }),
  );
}

export async function stopV3OperationsRuntime() {
  for (const t of tasks) {
    t.stop();
  }
  tasks.length = 0;
  await stopDurableJobWorker();
}
