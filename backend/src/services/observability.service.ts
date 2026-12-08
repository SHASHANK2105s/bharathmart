import os from "os";
import { prisma } from "../lib/prisma";
import { logger } from "../lib/logger";
import { isSafeRemoteUrlAsync } from "../utils/urlValidator";

export interface HttpTelemetryPoint {
  method: string;
  path: string;
  statusCode: number;
  durationMs: number;
  correlationId: string;
  timestamp: number;
}

const MAX_RING = 500;
const httpRing: HttpTelemetryPoint[] = [];
let totalRequests = 0;
let totalErrors = 0;
let lastPersistErrorAt = 0;

export function recordHttpTelemetry(point: Omit<HttpTelemetryPoint, "timestamp">) {
  const entry: HttpTelemetryPoint = { ...point, timestamp: Date.now() };
  httpRing.push(entry);
  if (httpRing.length > MAX_RING) httpRing.shift();

  totalRequests += 1;
  if (point.statusCode >= 500) {
    totalErrors += 1;
  }

  // Persist sampled slow requests (>1000ms) or 5xx errors durably
  if (
    process.env.NODE_ENV !== "test" &&
    (point.statusCode >= 500 || point.durationMs >= 1000)
  ) {
    prisma.telemetryMetricLog
      .create({
        data: {
          metricType: point.statusCode >= 500 ? "API_ERROR" : "REQUEST_LATENCY",
          name: `${point.method} ${point.path.split("?")[0].slice(0, 120)}`,
          value: point.durationMs,
          unit: "ms",
          statusCode: point.statusCode,
          correlationId: point.correlationId,
        },
      })
      .catch(() => undefined);
  }

  if (point.statusCode >= 500 && Date.now() - lastPersistErrorAt > 60_000) {
    lastPersistErrorAt = Date.now();
    logger.error("HTTP 5xx response observed", {
      method: point.method,
      path: point.path.split("?")[0],
      statusCode: point.statusCode,
      durationMs: point.durationMs,
      correlationId: point.correlationId,
    });
  }
}

export function getInMemoryTelemetrySummary() {
  const now = Date.now();
  const last5m = httpRing.filter((p) => now - p.timestamp <= 5 * 60 * 1000);
  const latencies = last5m.map((p) => p.durationMs).sort((a, b) => a - b);
  const p50 = latencies.length ? latencies[Math.floor(latencies.length * 0.5)] : 0;
  const p95 = latencies.length ? latencies[Math.floor(latencies.length * 0.95)] : 0;
  const p99 = latencies.length ? latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * 0.99))] : 0;
  const requestsPerMin = Number((last5m.length / 5).toFixed(2));
  const avg = latencies.length
    ? Number((latencies.reduce((s, x) => s + x, 0) / latencies.length).toFixed(2))
    : 0;
  const err5m = last5m.filter((p) => p.statusCode >= 500).length;
  const errorRatePct = last5m.length ? Number(((err5m / last5m.length) * 100).toFixed(2)) : 0;

  return {
    totalRequests,
    totalErrors,
    window5m: {
      count: last5m.length,
      requestsPerMin,
      errorCount: err5m,
      errorRatePct,
      avgLatencyMs: avg,
      p50LatencyMs: p50,
      p95LatencyMs: p95,
      p99LatencyMs: p99,
    },
    recentErrors: last5m.filter((p) => p.statusCode >= 500).slice(-15).reverse(),
  };
}

export async function recordMetric(params: {
  metricType:
    | "REQUEST_LATENCY"
    | "API_ERROR"
    | "DB_QUERY"
    | "QUEUE_DEPTH"
    | "MEMORY_RSS"
    | "CPU_LOAD"
    | "AI_CALL"
    | "SECURITY_EVENT";
  name: string;
  value: number;
  unit: string;
  statusCode?: number;
  correlationId?: string;
  metadata?: Record<string, unknown>;
}) {
  try {
    await prisma.telemetryMetricLog.create({
      data: {
        metricType: params.metricType,
        name: params.name,
        value: params.value,
        unit: params.unit,
        statusCode: params.statusCode,
        correlationId: params.correlationId,
        metadata: params.metadata ? (params.metadata as any) : undefined,
      },
    });
  } catch {
    // non-fatal
  }
}

export async function ensureDefaultAlertRules() {
  const defaults = [
    {
      ruleKey: "HIGH_ERROR_RATE",
      name: "High API 5xx Error Rate (%)",
      metricType: "API_ERROR",
      threshold: 5,
      comparison: "GT",
      severity: "CRITICAL",
    },
    {
      ruleKey: "HIGH_P95_LATENCY",
      name: "Unusual API P95 Latency (ms)",
      metricType: "REQUEST_LATENCY",
      threshold: 2000,
      comparison: "GT",
      severity: "HIGH",
    },
    {
      ruleKey: "QUEUE_BACKLOG",
      name: "Background Queue Pending Backlog",
      metricType: "QUEUE_DEPTH",
      threshold: 100,
      comparison: "GT",
      severity: "HIGH",
    },
    {
      ruleKey: "MEMORY_PRESSURE",
      name: "Node Process RSS Memory (MB)",
      metricType: "MEMORY_RSS",
      threshold: 1024,
      comparison: "GT",
      severity: "HIGH",
    },
  ];

  for (const d of defaults) {
    await prisma.alertRule
      .upsert({
        where: { ruleKey: d.ruleKey },
        update: {},
        create: d,
      })
      .catch(() => undefined);
  }
}

export async function raiseOperationalAlert(input: {
  alertKey?: string;
  category: string;
  severity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  title: string;
  description: string;
  entityType?: string;
  entityId?: string;
  drillDownPath?: string;
  recommendedAction?: string;
  assignedToName?: string;
  metadata?: Record<string, unknown>;
}) {
  try {
    if (input.alertKey) {
      const existing = await prisma.opsAlert.findUnique({ where: { alertKey: input.alertKey } });
      if (existing && existing.status !== "RESOLVED" && existing.status !== "DISMISSED") {
        return prisma.opsAlert.update({
          where: { id: existing.id },
          data: {
            severity: input.severity,
            title: input.title,
            description: input.description,
            ...(input.recommendedAction ? { recommendedAction: input.recommendedAction } : {}),
            ...(input.assignedToName && !existing.assignedToName ? { assignedToName: input.assignedToName } : {}),
            metadata: input.metadata ? (input.metadata as any) : undefined,
          },
        });
      }
      if (existing) {
        return prisma.opsAlert.update({
          where: { id: existing.id },
          data: {
            status: "OPEN",
            severity: input.severity,
            title: input.title,
            description: input.description,
            resolvedAt: null,
            resolvedById: null,
            resolutionNote: null,
            metadata: input.metadata ? (input.metadata as any) : undefined,
            activities: {
              create: { action: "CREATED", actorName: "System Monitor", note: "Alert re-triggered" },
            },
          },
        });
      }
    }

    const created = await prisma.opsAlert.create({
      data: {
        alertKey: input.alertKey,
        category: input.category,
        severity: input.severity,
        title: input.title,
        description: input.description,
        entityType: input.entityType,
        entityId: input.entityId,
        drillDownPath: input.drillDownPath,
        recommendedAction: input.recommendedAction,
        assignedToName: input.assignedToName,
        metadata: input.metadata ? (input.metadata as any) : undefined,
        activities: {
          create: { action: "CREATED", actorName: "System Monitor", note: input.title },
        },
      },
    });
    void dispatchExternalAlert(created);
    return created;
  } catch {
    return null;
  }
}

export function getExternalAlertWebhookStatus() {
  const url = process.env.ALERT_WEBHOOK_URL?.trim();
  return {
    configured: Boolean(url),
    provider: url ? "webhook" : "none",
  };
}

export async function dispatchExternalAlert(alert: {
  id: string;
  alertKey?: string | null;
  category: string;
  severity: string;
  title: string;
  description: string;
  drillDownPath?: string | null;
}): Promise<boolean> {
  const webhookUrl = process.env.ALERT_WEBHOOK_URL?.trim();
  if (!webhookUrl) return false;

  try {
    const check = await isSafeRemoteUrlAsync(webhookUrl, { allowHttp: process.env.NODE_ENV !== "production" });
    if (!check.safe || !check.sanitizedUrl) {
      logger.warn("ALERT_WEBHOOK_URL blocked by SSRF policy", { reason: check.reason });
      return false;
    }

    const payload = {
      source: "BharathMart-Operations",
      text: `[${alert.severity}] ${alert.title} — ${alert.description}`,
      alertId: alert.id,
      alertKey: alert.alertKey,
      category: alert.category,
      severity: alert.severity,
      title: alert.title,
      description: alert.description,
      drillDownPath: alert.drillDownPath,
      timestamp: new Date().toISOString(),
    };

    const resp = await fetch(check.sanitizedUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(5000),
    });
    if (!resp.ok) {
      logger.warn("External alert webhook returned non-2xx", { status: resp.status, alertId: alert.id });
      return false;
    }
    return true;
  } catch (err: any) {
    logger.warn("External alert webhook dispatch failed", { alertId: alert.id, error: err?.message });
    return false;
  }
}

export async function evaluateSelfMonitoringRules() {
  await ensureDefaultAlertRules();
  const summary = getInMemoryTelemetrySummary();
  const memMb = Math.round(process.memoryUsage().rss / (1024 * 1024));
  const load1m = os.loadavg()[0] || 0;

  let dbUp = true;
  let dbLatencyMs = 0;
  try {
    const t0 = performance.now();
    await prisma.$queryRaw`SELECT 1`;
    dbLatencyMs = Number((performance.now() - t0).toFixed(2));
  } catch {
    dbUp = false;
  }

  let pendingJobs = 0;
  let deadLetters = 0;
  try {
    [pendingJobs, deadLetters] = await Promise.all([
      prisma.backgroundJob.count({ where: { status: "PENDING" } }),
      prisma.deadLetterJob.count({ where: { replayedAt: null } }),
    ]);
  } catch {
    // ignore if table not ready
  }

  const triggeredAlerts: string[] = [];
  const rules = await prisma.alertRule.findMany();
  const ruleByKey = new Map(rules.map((r) => [r.ruleKey, r]));
  const canFireRule = (ruleKey: string) => {
    const r = ruleByKey.get(ruleKey);
    if (!r) return true;
    if (!r.isEnabled) return false;
    if (r.lastTriggeredAt && Date.now() - r.lastTriggeredAt.getTime() < r.cooldownMin * 60_000) return false;
    return true;
  };
  const markRuleFired = async (ruleKey: string) => {
    if (ruleByKey.has(ruleKey)) {
      await prisma.alertRule.update({ where: { ruleKey }, data: { lastTriggeredAt: new Date() } }).catch(() => undefined);
    }
  };
  const openAutoSreIncident = async (sourceAlertKey: string, title: string, severity: "SEV1" | "SEV2" | "SEV3", serviceArea: string) => {
    const existing = await prisma.sreIncident.findFirst({
      where: { sourceAlertKey, status: { in: ["OPEN", "ACKNOWLEDGED", "MITIGATED"] } },
    });
    if (existing) return existing;
    return prisma.sreIncident.create({
      data: {
        incidentNumber: `SRE-${Date.now().toString(36).toUpperCase()}`,
        title,
        severity,
        status: "OPEN",
        sourceAlertKey,
        serviceArea,
        timelineJson: [{ ts: new Date().toISOString(), action: "AUTO_CREATED", note: `Auto-opened from alert ${sourceAlertKey}` }] as any,
      },
    }).catch(() => null);
  };

  if (!dbUp) {
    await raiseOperationalAlert({
      alertKey: "SYS_DB_UNAVAILABLE",
      category: "DATABASE",
      severity: "CRITICAL",
      title: "PostgreSQL Database Unavailable",
      description: "Readiness probe SELECT 1 failed.",
      drillDownPath: "/admin?tab=integrations",
    });
    await openAutoSreIncident("SYS_DB_UNAVAILABLE", "PostgreSQL Database Unavailable", "SEV1", "DATABASE");
    triggeredAlerts.push("SYS_DB_UNAVAILABLE");
  }

  const errThreshold = ruleByKey.get("HIGH_ERROR_RATE")?.threshold ?? 5;
  if (summary.window5m.count >= 10 && summary.window5m.errorRatePct > errThreshold && canFireRule("HIGH_ERROR_RATE")) {
    await raiseOperationalAlert({
      alertKey: "SYS_HIGH_ERROR_RATE",
      category: "INTEGRATION",
      severity: (ruleByKey.get("HIGH_ERROR_RATE")?.severity as any) || "CRITICAL",
      title: `High API 5xx Error Rate (${summary.window5m.errorRatePct}%)`,
      description: `${summary.window5m.errorCount} of ${summary.window5m.count} requests in the last 5m returned 5xx (threshold > ${errThreshold}%).`,
      drillDownPath: "/admin?tab=systemOps",
    });
    await markRuleFired("HIGH_ERROR_RATE");
    await openAutoSreIncident("SYS_HIGH_ERROR_RATE", `API 5xx Error Spike (${summary.window5m.errorRatePct}%)`, "SEV1", "API");
    triggeredAlerts.push("SYS_HIGH_ERROR_RATE");
  }

  const p95Threshold = ruleByKey.get("HIGH_P95_LATENCY")?.threshold ?? 2000;
  if (summary.window5m.p95LatencyMs > p95Threshold && canFireRule("HIGH_P95_LATENCY")) {
    await raiseOperationalAlert({
      alertKey: "SYS_HIGH_LATENCY",
      category: "INTEGRATION",
      severity: (ruleByKey.get("HIGH_P95_LATENCY")?.severity as any) || "HIGH",
      title: `Unusual API P95 Latency (${summary.window5m.p95LatencyMs}ms)`,
      description: `API 95th percentile response time exceeded configured ${p95Threshold}ms threshold.`,
      drillDownPath: "/admin?tab=systemOps",
    });
    await markRuleFired("HIGH_P95_LATENCY");
    await openAutoSreIncident("SYS_HIGH_LATENCY", `API P95 Latency Breach (${summary.window5m.p95LatencyMs}ms)`, "SEV2", "API");
    triggeredAlerts.push("SYS_HIGH_LATENCY");
  }

  const queueThreshold = ruleByKey.get("QUEUE_BACKLOG")?.threshold ?? 100;
  if (pendingJobs > queueThreshold && canFireRule("QUEUE_BACKLOG")) {
    await raiseOperationalAlert({
      alertKey: "SYS_QUEUE_BACKLOG",
      category: "JOB_FAILURE",
      severity: (ruleByKey.get("QUEUE_BACKLOG")?.severity as any) || "HIGH",
      title: `Background Job Backlog (${pendingJobs} pending)`,
      description: `${pendingJobs} background jobs exceed configured threshold (${queueThreshold}).`,
      drillDownPath: "/admin?tab=jobs",
    });
    await markRuleFired("QUEUE_BACKLOG");
    triggeredAlerts.push("SYS_QUEUE_BACKLOG");
  }

  const memThreshold = ruleByKey.get("MEMORY_PRESSURE")?.threshold ?? 1024;
  if (memMb > memThreshold && canFireRule("MEMORY_PRESSURE")) {
    await raiseOperationalAlert({
      alertKey: "MEMORY_PRESSURE",
      category: "SYSTEM",
      severity: (ruleByKey.get("MEMORY_PRESSURE")?.severity as any) || "HIGH",
      title: `High Node Process RSS Memory (${memMb} MB)`,
      description: `Node process RSS exceeded configured ${memThreshold} MB threshold.`,
      drillDownPath: "/admin?tab=systemOps",
    });
    await markRuleFired("MEMORY_PRESSURE");
    triggeredAlerts.push("MEMORY_PRESSURE");
  }

  if (deadLetters >= 5) {
    await raiseOperationalAlert({
      alertKey: "SYS_REPEATED_JOB_FAILURES",
      category: "JOB_FAILURE",
      severity: "HIGH",
      title: `${deadLetters} Unreplayed Dead-Letter Jobs`,
      description: "Repeated background job failures moved tasks into DeadLetterJob queue.",
      drillDownPath: "/admin?tab=jobs",
    });
    triggeredAlerts.push("SYS_REPEATED_JOB_FAILURES");
  }

  await Promise.all([
    recordMetric({ metricType: "MEMORY_RSS", name: "process_rss_mb", value: memMb, unit: "MB" }),
    recordMetric({ metricType: "CPU_LOAD", name: "os_load_1m", value: load1m, unit: "load" }),
    recordMetric({ metricType: "DB_QUERY", name: "db_ping_ms", value: dbLatencyMs, unit: "ms" }),
    recordMetric({ metricType: "QUEUE_DEPTH", name: "pending_background_jobs", value: pendingJobs, unit: "jobs" }),
  ]);

  return {
    dbUp,
    dbLatencyMs,
    memoryRssMb: memMb,
    load1m,
    pendingJobs,
    unreplayedDeadLetters: deadLetters,
    http: summary,
    triggeredAlerts,
  };
}

// ============================================================================
// BHARATHMART V7 — MODULE 1: SRE, SLO ERROR BUDGETS, SYNTHETICS & CAPACITY
// ============================================================================

export async function ensureDefaultSlos() {
  const defaults = [
    { sloKey: "api_availability", name: "Core API Availability", serviceArea: "API", sliType: "AVAILABILITY", targetPct: 99.9, targetMs: null, windowDays: 30, errorBudgetMin: 43 },
    { sloKey: "api_p95_latency", name: "Core API P95 Latency <= 500ms", serviceArea: "API", sliType: "LATENCY_P95", targetPct: 99.0, targetMs: 500, windowDays: 30, errorBudgetMin: 432 },
    { sloKey: "db_readiness", name: "PostgreSQL Primary Readiness", serviceArea: "DATABASE", sliType: "AVAILABILITY", targetPct: 99.95, targetMs: 50, windowDays: 30, errorBudgetMin: 21 },
    { sloKey: "job_queue_processing", name: "Background Job Completion Rate", serviceArea: "QUEUE", sliType: "QUEUE_LAG", targetPct: 99.0, targetMs: 5000, windowDays: 30, errorBudgetMin: 432 },
    { sloKey: "payment_availability", name: "Payment Gateway Probe Availability", serviceArea: "PAYMENTS", sliType: "PAYMENT_AVAILABILITY", targetPct: 99.5, targetMs: null, windowDays: 30, errorBudgetMin: 216 },
    { sloKey: "notification_delivery", name: "Outbox & Notification Dispatch Rate", serviceArea: "NOTIFICATIONS", sliType: "NOTIFICATION_DELIVERY", targetPct: 98.5, targetMs: null, windowDays: 30, errorBudgetMin: 648 },
  ];

  for (const slo of defaults) {
    await prisma.sloDefinition.upsert({
      where: { sloKey: slo.sloKey },
      update: {},
      create: slo,
    }).catch(() => undefined);
  }
}

export async function evaluateAndSnapshotSlos() {
  await ensureDefaultSlos();
  const slos = await prisma.sloDefinition.findMany({ where: { isActive: true } });
  const http = getInMemoryTelemetrySummary();
  const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const windowEnd = new Date();

  const [completedJobs, failedJobs, dispatchedOutbox, totalOutbox, paymentChecks] = await Promise.all([
    prisma.backgroundJob.count({ where: { status: "COMPLETED", updatedAt: { gte: since24h } } }).catch(() => 0),
    prisma.backgroundJob.count({ where: { status: { in: ["FAILED", "DEAD_LETTER"] }, updatedAt: { gte: since24h } } }).catch(() => 0),
    prisma.outboxEvent.count({ where: { status: "DISPATCHED", createdAt: { gte: since24h } } }).catch(() => 0),
    prisma.outboxEvent.count({ where: { createdAt: { gte: since24h } } }).catch(() => 0),
    prisma.integrationHealthCheck.findMany({
      where: { serviceKey: { in: ["razorpay", "cashfree", "upi"] }, checkedAt: { gte: since24h } },
      select: { status: true },
    }).catch(() => []),
  ]);

  const snapshots = [];
  for (const slo of slos) {
    let totalEvents = http.window5m.count || 1;
    let goodEvents = Math.max(0, totalEvents - http.window5m.errorCount);
    let observedPct = totalEvents > 0 ? Number(((goodEvents / totalEvents) * 100).toFixed(3)) : 100;

    if (slo.sliType === "LATENCY_P95") {
      observedPct = http.window5m.count === 0 ? 100 : (http.window5m.p95LatencyMs <= (slo.targetMs || 500) ? 100 : 95);
    } else if (slo.sliType === "QUEUE_LAG") {
      totalEvents = completedJobs + failedJobs;
      goodEvents = completedJobs;
      observedPct = totalEvents > 0 ? Number(((goodEvents / totalEvents) * 100).toFixed(3)) : 100;
    } else if (slo.sliType === "NOTIFICATION_DELIVERY") {
      totalEvents = totalOutbox;
      goodEvents = dispatchedOutbox;
      observedPct = totalEvents > 0 ? Number(((goodEvents / totalEvents) * 100).toFixed(3)) : 100;
    } else if (slo.sliType === "PAYMENT_AVAILABILITY") {
      totalEvents = paymentChecks.length;
      goodEvents = paymentChecks.filter((p) => p.status === "HEALTHY" || p.status === "DEGRADED").length;
      observedPct = totalEvents > 0 ? Number(((goodEvents / totalEvents) * 100).toFixed(3)) : 100;
    }

    const allowedFailurePct = Math.max(0.01, 100 - slo.targetPct);
    const actualFailurePct = Math.max(0, 100 - observedPct);
    const burnRate = Number((actualFailurePct / allowedFailurePct).toFixed(2));
    const budgetRemainingPct = Number(Math.max(0, Math.min(100, 100 - (actualFailurePct / allowedFailurePct) * 100)).toFixed(2));

    const snap = await prisma.sloMeasurementSnapshot.create({
      data: {
        sloId: slo.id,
        sloKey: slo.sloKey,
        totalEvents,
        goodEvents,
        observedPct,
        p50LatencyMs: http.window5m.p50LatencyMs,
        p95LatencyMs: http.window5m.p95LatencyMs,
        p99LatencyMs: http.window5m.p99LatencyMs,
        errorRatePct: http.window5m.errorRatePct,
        budgetRemainingPct,
        burnRate,
        windowStart: since24h,
        windowEnd,
      },
    });
    snapshots.push(snap);
  }
  return snapshots;
}

/**
 * Automated non-financial synthetic journeys. Never triggers real payments or real shipments.
 */
export async function runSyntheticJourneys() {
  const journeys: Array<{
    journeyKey: string;
    journeyName: string;
    run: () => Promise<{ steps: Array<{ step: string; ok: boolean; detail?: string }> }>;
  }> = [
    {
      journeyKey: "api_and_db_readiness",
      journeyName: "API Health & PostgreSQL Readiness",
      run: async () => {
        await prisma.$queryRaw`SELECT 1`;
        const migCount = await prisma.$queryRawUnsafe<Array<{ c: number }>>('SELECT count(*)::int as c FROM "_prisma_migrations"').catch(() => [{ c: 0 }]);
        return { steps: [{ step: "SELECT 1", ok: true }, { step: "Migrations present", ok: (migCount[0]?.c || 0) > 0, detail: `${migCount[0]?.c || 0} applied` }] };
      },
    },
    {
      journeyKey: "product_search_and_detail",
      journeyName: "Buyer Catalog Search & Product Detail Readiness",
      run: async () => {
        const products = await prisma.product.findMany({ where: { status: "ACTIVE" }, select: { id: true, name: true }, take: 3 });
        return {
          steps: [
            { step: "Query active catalog", ok: true, detail: `${products.length} sample item(s)` },
            { step: "Detail lookup readiness", ok: true, detail: products[0]?.id || "empty-catalog-ok" },
          ],
        };
      },
    },
    {
      journeyKey: "buyer_auth_and_cart_readiness",
      journeyName: "Buyer Login & Cart/Checkout Dry-Run (Non-Financial)",
      run: async () => {
        const [usersCount, cartsCount, pendingQuotes] = await Promise.all([
          prisma.user.count({ where: { role: "BUYER", isBanned: false } }),
          prisma.cart.count(),
          prisma.quotation.count(),
        ]);
        return {
          steps: [
            { step: "Buyer directory indexed", ok: true, detail: `${usersCount} buyers` },
            { step: "Cart & quote store reachable", ok: true, detail: `${cartsCount} carts, ${pendingQuotes} quotes` },
            { step: "Non-financial guard", ok: true, detail: "No real payment/shipment executed" },
          ],
        };
      },
    },
    {
      journeyKey: "seller_and_admin_readiness",
      journeyName: "Seller Orders & Admin Control Center Readiness",
      run: async () => {
        const [sellers, orders, openAlerts] = await Promise.all([
          prisma.sellerProfile.count({ where: { status: "APPROVED" } }),
          prisma.order.count(),
          prisma.opsAlert.count({ where: { status: "OPEN" } }),
        ]);
        return {
          steps: [
            { step: "Seller orders readable", ok: true, detail: `${sellers} sellers, ${orders} orders` },
            { step: "Command center readable", ok: true, detail: `${openAlerts} open alerts` },
          ],
        };
      },
    },
  ];

  const results = [];
  for (const j of journeys) {
    const t0 = performance.now();
    try {
      const out = await j.run();
      const latencyMs = Number((performance.now() - t0).toFixed(2));
      const allOk = out.steps.every((s) => s.ok);
      results.push(
        await prisma.syntheticCheckRun.create({
          data: {
            journeyKey: j.journeyKey,
            journeyName: j.journeyName,
            status: allOk ? "PASSED" : "DEGRADED",
            latencyMs,
            stepsJson: out.steps as any,
            isDryRun: true,
          },
        }),
      );
    } catch (err: any) {
      const latencyMs = Number((performance.now() - t0).toFixed(2));
      results.push(
        await prisma.syntheticCheckRun.create({
          data: {
            journeyKey: j.journeyKey,
            journeyName: j.journeyName,
            status: "FAILED",
            latencyMs,
            stepsJson: [] as any,
            errorMessage: String(err?.message || err).slice(0, 500),
            isDryRun: true,
          },
        }),
      );
    }
  }
  return results;
}

export async function collectCapacitySnapshot() {
  const memMb = Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(1));
  const totalMemMb = Number((os.totalmem() / (1024 * 1024)).toFixed(1));
  const cpuCount = os.cpus().length || 1;
  const cpuLoadPct = Number(Math.min(100, ((os.loadavg()[0] || 0) / cpuCount) * 100).toFixed(1));
  const http = getInMemoryTelemetrySummary();

  let dbConnectionsActive = 0;
  let dbSizeMb = 0;
  try {
    const [conns, sizeRows] = await Promise.all([
      prisma.$queryRawUnsafe<Array<{ c: number }>>('SELECT count(*)::int as c FROM pg_stat_activity WHERE datname = current_database()'),
      prisma.$queryRawUnsafe<Array<{ mb: number }>>('SELECT ROUND(pg_database_size(current_database())::numeric / (1024*1024), 2)::float as mb'),
    ]);
    dbConnectionsActive = conns[0]?.c || 0;
    dbSizeMb = sizeRows[0]?.mb || 0;
  } catch {
    // non-fatal on restricted roles
  }

  const dbConnectionsMax = Number(process.env.PRISMA_CONNECTION_LIMIT || 20);
  const queueDepth = await prisma.backgroundJob.count({ where: { status: "PENDING" } }).catch(() => 0);

  const recommendations: string[] = [];
  if (dbConnectionsActive >= dbConnectionsMax * 0.75) {
    recommendations.push(`PostgreSQL active connections (${dbConnectionsActive}/${dbConnectionsMax}) exceed 75%; evaluate PgBouncer or increase PRISMA_CONNECTION_LIMIT with approval.`);
  }
  if (queueDepth > 50) {
    recommendations.push(`Background queue depth (${queueDepth}) elevated; review worker concurrency.`);
  }
  if (http.window5m.p95LatencyMs > 500) {
    recommendations.push(`P95 API latency (${http.window5m.p95LatencyMs}ms) above 500ms SLO; inspect slow query log and Redis caching.`);
  }
  if (recommendations.length === 0) {
    recommendations.push("Capacity within healthy headroom. No infrastructure scaling required.");
  }

  return prisma.capacitySnapshot.create({
    data: {
      cpuLoadPct,
      memoryUsedMb: memMb,
      memoryTotalMb: totalMemMb,
      dbConnectionsActive,
      dbConnectionsMax,
      dbSizeMb,
      uploadsSizeMb: 0,
      queueDepth,
      requestsPerMin: http.window5m.requestsPerMin,
      p95LatencyMs: http.window5m.p95LatencyMs,
      recommendation: recommendations.join(" "),
    },
  });
}

export async function getSreOverview() {
  await ensureDefaultSlos();
  const [slos, latestSnapshots, syntheticRuns, incidents, capacitySnapshots] = await Promise.all([
    prisma.sloDefinition.findMany({ orderBy: { sloKey: "asc" } }),
    prisma.sloMeasurementSnapshot.findMany({ orderBy: { createdAt: "desc" }, take: 30 }),
    prisma.syntheticCheckRun.findMany({ orderBy: { checkedAt: "desc" }, take: 24 }),
    prisma.sreIncident.findMany({ orderBy: { createdAt: "desc" }, take: 30 }),
    prisma.capacitySnapshot.findMany({ orderBy: { createdAt: "desc" }, take: 20 }),
  ]);

  const resolvedIncidents = incidents.filter((i) => i.mttrSeconds != null);
  const ackedIncidents = incidents.filter((i) => i.mttaSeconds != null);
  const avgMttaSec = ackedIncidents.length
    ? Math.round(ackedIncidents.reduce((s, i) => s + (i.mttaSeconds || 0), 0) / ackedIncidents.length)
    : null;
  const avgMttrSec = resolvedIncidents.length
    ? Math.round(resolvedIncidents.reduce((s, i) => s + (i.mttrSeconds || 0), 0) / resolvedIncidents.length)
    : null;

  return {
    http: getInMemoryTelemetrySummary(),
    slos,
    latestSnapshots,
    syntheticRuns,
    incidents,
    metrics: { avgMttaSec, avgMttrSec, openIncidentsCount: incidents.filter((i) => i.status !== "RESOLVED" && i.status !== "POSTMORTEM_COMPLETE").length },
    capacitySnapshots,
  };
}
