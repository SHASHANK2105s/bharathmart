import cron, { ScheduledTask } from "node-cron";
import { withCronLease } from "../services/cronLock.service";
import { dispatchPendingOutboxEvents } from "../services/outbox.service";
import { expireStaleStockReservations } from "../services/stockReservation.service";
import { checkOverdueSupportTickets } from "../services/supportAi.service";
import { evaluateSelfMonitoringRules } from "../services/observability.service";
import { registerAllV3JobHandlers } from "../services/jobHandlers";
import { startDurableJobWorker, stopDurableJobWorker } from "../services/jobQueue.service";
import { scanAndNotifyAbandonedCarts } from "../utils/growthAlerts";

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

  // Every 5 minutes: check Support SLA deadlines + evaluate Self-Monitoring Alert Rules
  tasks.push(
    cron.schedule("*/5 * * * *", () => {
      withCronLease("v3_support_sla_check", 4 * 60_000, () => checkOverdueSupportTickets()).catch(() => undefined);
      withCronLease("v3_observability_eval", 4 * 60_000, () => evaluateSelfMonitoringRules()).catch(() => undefined);
    }),
  );

  // Every hour: abandoned cart recovery reminder scan (respects opt-outs & 72h cooldown)
  tasks.push(
    cron.schedule("0 * * * *", () => {
      withCronLease("v5_abandoned_cart_scan", 50 * 60_000, () => scanAndNotifyAbandonedCarts(24)).catch(() => undefined);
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
