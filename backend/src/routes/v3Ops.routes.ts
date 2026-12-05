import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import {
  drainPendingJobs,
  getDurableQueueMetrics,
  replayDeadLetterJob,
} from "../services/jobQueue.service";
import { dispatchPendingOutboxEvents } from "../services/outbox.service";
import {
  getLatestIntegrationStatus,
  probeIntegration,
  runAllIntegrationProbes,
} from "../services/integrationHealth.service";
import {
  evaluateSelfMonitoringRules,
  getInMemoryTelemetrySummary,
} from "../services/observability.service";
import {
  createDatabaseBackup,
  enforceBackupRetention,
  testBackupRestoration,
} from "../services/backup.service";
import { runDataQualityScan } from "../services/securityQuality.service";
import { auditLogger } from "../services/auditLogger.service";

const router = Router();
router.use(requireAuth, requireRole("ADMIN", "FINANCE_ADMIN", "SUPER_ADMIN"));

// --- Phase 4: Background Jobs, Outbox & Dead-Letter Replay ---

router.get("/jobs", async (_req, res, next) => {
  try {
    const metrics = await getDurableQueueMetrics();
    res.json(metrics);
  } catch (err) {
    next(err);
  }
});

router.post("/jobs/drain", requireRole("ADMIN", "SUPER_ADMIN"), async (_req, res, next) => {
  try {
    const processed = await drainPendingJobs(30);
    res.json({ ok: true, processed });
  } catch (err) {
    next(err);
  }
});

router.post("/jobs/:dlqId/replay", requireRole("ADMIN", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const result = await replayDeadLetterJob(req.params.dlqId, req.user?.id);
    await auditLogger.log({
      action: "ADMIN_ACTION",
      severity: "INFO",
      actorId: req.user?.id,
      actorRole: req.user?.role,
      resource: `DeadLetterJob:${req.params.dlqId}`,
      status: "SUCCESS",
      details: { alreadyReplayed: result.alreadyReplayed },
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.get("/outbox", async (_req, res, next) => {
  try {
    const [pending, failed, dispatched, events] = await Promise.all([
      prisma.outboxEvent.count({ where: { status: "PENDING" } }),
      prisma.outboxEvent.count({ where: { status: "FAILED" } }),
      prisma.outboxEvent.count({ where: { status: "DISPATCHED" } }),
      prisma.outboxEvent.findMany({ orderBy: { createdAt: "desc" }, take: 60 }),
    ]);
    res.json({ counts: { pending, failed, dispatched }, events });
  } catch (err) {
    next(err);
  }
});

router.post("/outbox/dispatch", requireRole("ADMIN", "SUPER_ADMIN"), async (_req, res, next) => {
  try {
    const result = await dispatchPendingOutboxEvents(50);
    res.json({ ok: true, ...result });
  } catch (err) {
    next(err);
  }
});

// --- Phase 10: Integration Health Center ---

router.get("/integrations", async (_req, res, next) => {
  try {
    const integrations = await getLatestIntegrationStatus();
    res.json({ checkedAt: new Date().toISOString(), integrations });
  } catch (err) {
    next(err);
  }
});

router.post("/integrations/probe-all", async (_req, res, next) => {
  try {
    const integrations = await runAllIntegrationProbes();
    res.json({ checkedAt: new Date().toISOString(), integrations });
  } catch (err) {
    next(err);
  }
});

router.post("/integrations/:key/probe", async (req, res, next) => {
  try {
    const result = await probeIntegration(req.params.key);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// --- Phase 11: Observability & Alert Rules ---

router.get("/observability", async (_req, res, next) => {
  try {
    const [recentMetrics, rules, cronLeases] = await Promise.all([
      prisma.telemetryMetricLog.findMany({ orderBy: { createdAt: "desc" }, take: 80 }),
      prisma.alertRule.findMany({ orderBy: { ruleKey: "asc" } }),
      prisma.cronLease.findMany({ orderBy: { jobName: "asc" } }),
    ]);
    res.json({
      http: getInMemoryTelemetrySummary(),
      recentMetrics,
      rules,
      cronLeases,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/observability/evaluate", async (_req, res, next) => {
  try {
    const result = await evaluateSelfMonitoringRules();
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.put("/alert-rules/:ruleKey", requireRole("ADMIN", "SUPER_ADMIN"), async (req, res, next) => {
  try {
    const body = z
      .object({
        threshold: z.number().optional(),
        isEnabled: z.boolean().optional(),
        severity: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).optional(),
      })
      .parse(req.body);
    const updated = await prisma.alertRule.update({
      where: { ruleKey: req.params.ruleKey },
      data: body,
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// --- Phase 14: Backup & Disaster Recovery ---

router.get("/backups", requireRole("ADMIN", "SUPER_ADMIN"), async (_req, res, next) => {
  try {
    const snapshots = await prisma.backupSnapshot.findMany({
      orderBy: { createdAt: "desc" },
      take: 40,
    });
    res.json(snapshots);
  } catch (err) {
    next(err);
  }
});

router.post("/backups", requireRole("ADMIN", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        backupType: z.enum(["FULL_DB", "CONFIG_SNAPSHOT", "SCHEMA_ONLY"]).default("FULL_DB"),
        retentionDays: z.number().int().min(1).max(90).default(14),
      })
      .parse(req.body || {});
    const snapshot = await createDatabaseBackup({
      backupType: body.backupType,
      retentionDays: body.retentionDays,
      triggeredById: req.user?.id,
    });
    await auditLogger.log({
      action: "ADMIN_ACTION",
      severity: "INFO",
      actorId: req.user?.id,
      actorRole: req.user?.role,
      resource: `BackupSnapshot:${snapshot.id}`,
      status: "SUCCESS",
      details: { backupType: body.backupType, sizeBytes: snapshot.sizeBytes },
    });
    res.status(201).json(snapshot);
  } catch (err) {
    next(err);
  }
});

router.post("/backups/:id/test-restore", requireRole("ADMIN", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const result = await testBackupRestoration(req.params.id);
    await auditLogger.log({
      action: "ADMIN_ACTION",
      severity: result.restoreTestStatus === "PASSED" ? "INFO" : "CRITICAL",
      actorId: req.user?.id,
      actorRole: req.user?.role,
      resource: `BackupRestoreTest:${result.id}`,
      status: result.restoreTestStatus === "PASSED" ? "SUCCESS" : "FAILURE",
      details: { restoreTestStatus: result.restoreTestStatus },
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post("/backups/prune", requireRole("ADMIN", "SUPER_ADMIN"), async (_req, res, next) => {
  try {
    const pruned = await enforceBackupRetention();
    res.json({ ok: true, pruned });
  } catch (err) {
    next(err);
  }
});

// --- Phase 17: Security Events & Automated Data Quality ---

router.get("/security-events", requireRole("ADMIN", "SUPER_ADMIN"), async (req, res, next) => {
  try {
    const status = typeof req.query.status === "string" ? req.query.status : undefined;
    const events = await prisma.securityEventLog.findMany({
      where: status ? { status } : undefined,
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    res.json(events);
  } catch (err) {
    next(err);
  }
});

router.patch("/security-events/:id", requireRole("ADMIN", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        status: z.enum(["OPEN", "INVESTIGATING", "DISMISSED", "ACTIONED"]),
        reviewNote: z.string().max(500).optional(),
      })
      .parse(req.body);
    const updated = await prisma.securityEventLog.update({
      where: { id: req.params.id },
      data: {
        status: body.status,
        reviewNote: body.reviewNote,
        reviewedById: req.user?.id,
      },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.get("/data-quality", requireRole("ADMIN", "SUPER_ADMIN"), async (req, res, next) => {
  try {
    const status = typeof req.query.status === "string" ? req.query.status : undefined;
    const issues = await prisma.dataQualityIssue.findMany({
      where: status ? { status } : undefined,
      orderBy: [{ severity: "asc" }, { createdAt: "desc" }],
      take: 150,
    });
    res.json(issues);
  } catch (err) {
    next(err);
  }
});

router.post("/data-quality/scan", requireRole("ADMIN", "SUPER_ADMIN"), async (_req, res, next) => {
  try {
    const result = await runDataQualityScan();
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.patch("/data-quality/:id", requireRole("ADMIN", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        status: z.enum(["OPEN", "REVIEWED", "FIXED", "IGNORED"]),
        resolvedNote: z.string().max(500).optional(),
      })
      .parse(req.body);
    const updated = await prisma.dataQualityIssue.update({
      where: { id: req.params.id },
      data: {
        status: body.status,
        resolvedNote: body.resolvedNote,
        resolvedById: req.user?.id,
      },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

export default router;
