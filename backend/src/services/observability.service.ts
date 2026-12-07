import os from "os";
import { prisma } from "../lib/prisma";
import { logger } from "../lib/logger";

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
      errorCount: err5m,
      errorRatePct,
      avgLatencyMs: avg,
      p50LatencyMs: p50,
      p95LatencyMs: p95,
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

    return await prisma.opsAlert.create({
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
  } catch {
    return null;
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

  if (!dbUp) {
    await raiseOperationalAlert({
      alertKey: "SYS_DB_UNAVAILABLE",
      category: "DATABASE",
      severity: "CRITICAL",
      title: "PostgreSQL Database Unavailable",
      description: "Readiness probe SELECT 1 failed.",
      drillDownPath: "/admin?tab=integrations",
    });
    triggeredAlerts.push("SYS_DB_UNAVAILABLE");
  }

  if (summary.window5m.count >= 10 && summary.window5m.errorRatePct > 5) {
    await raiseOperationalAlert({
      alertKey: "SYS_HIGH_ERROR_RATE",
      category: "INTEGRATION",
      severity: "CRITICAL",
      title: `High API 5xx Error Rate (${summary.window5m.errorRatePct}%)`,
      description: `${summary.window5m.errorCount} of ${summary.window5m.count} requests in the last 5m returned 5xx.`,
      drillDownPath: "/admin?tab=systemOps",
    });
    triggeredAlerts.push("SYS_HIGH_ERROR_RATE");
  }

  if (summary.window5m.p95LatencyMs > 2000) {
    await raiseOperationalAlert({
      alertKey: "SYS_HIGH_LATENCY",
      category: "INTEGRATION",
      severity: "HIGH",
      title: `Unusual API P95 Latency (${summary.window5m.p95LatencyMs}ms)`,
      description: "API 95th percentile response time exceeded 2000ms threshold.",
      drillDownPath: "/admin?tab=systemOps",
    });
    triggeredAlerts.push("SYS_HIGH_LATENCY");
  }

  if (pendingJobs > 100) {
    await raiseOperationalAlert({
      alertKey: "SYS_QUEUE_BACKLOG",
      category: "JOB_FAILURE",
      severity: "HIGH",
      title: `Background Job Backlog (${pendingJobs} pending)`,
      description: `${pendingJobs} background jobs are queued and awaiting worker capacity.`,
      drillDownPath: "/admin?tab=jobs",
    });
    triggeredAlerts.push("SYS_QUEUE_BACKLOG");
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
