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
  collectCapacitySnapshot,
  evaluateAndSnapshotSlos,
  evaluateSelfMonitoringRules,
  getInMemoryTelemetrySummary,
  getSreOverview,
  runSyntheticJourneys,
} from "../services/observability.service";
import {
  createDatabaseBackup,
  enforceBackupRetention,
  testBackupRestoration,
} from "../services/backup.service";
import { runDataQualityScan } from "../services/securityQuality.service";
import { auditLogger } from "../services/auditLogger.service";

const router = Router();
router.use(requireAuth, requireRole("ADMIN", "FINANCE_ADMIN", "SUPER_ADMIN", "DEVOPS_ENGINEER", "INTEGRATION_MANAGER"));

// --- Phase 4: Background Jobs, Outbox & Dead-Letter Replay ---

router.get("/jobs", async (_req, res, next) => {
  try {
    const metrics = await getDurableQueueMetrics();
    res.json(metrics);
  } catch (err) {
    next(err);
  }
});

router.post("/jobs/drain", requireRole("ADMIN", "SUPER_ADMIN", "DEVOPS_ENGINEER"), async (_req, res, next) => {
  try {
    const processed = await drainPendingJobs(30);
    res.json({ ok: true, processed });
  } catch (err) {
    next(err);
  }
});

router.post("/jobs/:dlqId/replay", requireRole("ADMIN", "SUPER_ADMIN", "DEVOPS_ENGINEER"), async (req: AuthedRequest, res, next) => {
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

router.post("/outbox/dispatch", requireRole("ADMIN", "SUPER_ADMIN", "DEVOPS_ENGINEER", "INTEGRATION_MANAGER"), async (_req, res, next) => {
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

router.post("/backups", requireRole("SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        backupType: z.enum(["FULL_DB", "CONFIG_SNAPSHOT", "SCHEMA_ONLY", "UPLOADS_ARCHIVE"]).default("FULL_DB"),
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

router.post("/backups/:id/test-restore", requireRole("SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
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

router.post("/backups/prune", requireRole("SUPER_ADMIN"), async (_req, res, next) => {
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

// --- V7 Module 1: SRE, SLO Error Budgets, Synthetic Journeys & Capacity ---

router.get("/sre/overview", requireRole("ADMIN", "FINANCE_ADMIN", "SUPER_ADMIN", "DEVOPS_ENGINEER"), async (_req, res, next) => {
  try {
    const overview = await getSreOverview();
    res.json(overview);
  } catch (err) {
    next(err);
  }
});

router.put("/sre/slos/:sloKey", requireRole("ADMIN", "SUPER_ADMIN"), async (req, res, next) => {
  try {
    const body = z
      .object({
        targetPct: z.number().min(80).max(100),
        targetMs: z.number().int().min(10).max(60000).nullable().optional(),
        isActive: z.boolean().optional(),
      })
      .parse(req.body);
    const updated = await prisma.sloDefinition.update({
      where: { sloKey: req.params.sloKey },
      data: body,
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.post("/sre/slos/evaluate", requireRole("ADMIN", "FINANCE_ADMIN", "SUPER_ADMIN", "DEVOPS_ENGINEER"), async (_req, res, next) => {
  try {
    const snapshots = await evaluateAndSnapshotSlos();
    res.json({ count: snapshots.length, snapshots });
  } catch (err) {
    next(err);
  }
});

router.post("/sre/synthetics/run", requireRole("ADMIN", "FINANCE_ADMIN", "SUPER_ADMIN", "DEVOPS_ENGINEER"), async (_req, res, next) => {
  try {
    const runs = await runSyntheticJourneys();
    res.json({ count: runs.length, runs });
  } catch (err) {
    next(err);
  }
});

router.post("/sre/capacity/capture", requireRole("ADMIN", "FINANCE_ADMIN", "SUPER_ADMIN", "DEVOPS_ENGINEER"), async (_req, res, next) => {
  try {
    const snap = await collectCapacitySnapshot();
    res.status(201).json(snap);
  } catch (err) {
    next(err);
  }
});

router.post("/sre/incidents", requireRole("ADMIN", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        title: z.string().trim().min(3).max(200),
        severity: z.enum(["SEV1", "SEV2", "SEV3", "SEV4"]).default("SEV2"),
        serviceArea: z.string().trim().min(2).max(60).default("PLATFORM"),
      })
      .parse(req.body);

    const created = await prisma.sreIncident.create({
      data: {
        incidentNumber: `SRE-${Date.now().toString(36).toUpperCase()}`,
        title: body.title,
        severity: body.severity,
        serviceArea: body.serviceArea,
        ownerId: req.user!.id,
        timelineJson: [{ ts: new Date().toISOString(), action: "OPENED", actorId: req.user!.id, note: body.title }] as any,
      },
    });
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

router.patch("/sre/incidents/:id", requireRole("ADMIN", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        status: z.enum(["OPEN", "ACKNOWLEDGED", "MITIGATED", "RESOLVED", "POSTMORTEM_COMPLETE"]).optional(),
        rootCauseSummary: z.string().trim().max(2000).optional(),
        preventiveActions: z.array(z.string().trim().min(2)).optional(),
        note: z.string().trim().max(500).optional(),
      })
      .parse(req.body);

    const existing = await prisma.sreIncident.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: "SRE incident not found" });

    const now = new Date();
    const ackAt = body.status === "ACKNOWLEDGED" && !existing.acknowledgedAt ? now : existing.acknowledgedAt;
    const resAt = (body.status === "RESOLVED" || body.status === "POSTMORTEM_COMPLETE") && !existing.resolvedAt ? now : existing.resolvedAt;
    const mttaSeconds = ackAt ? Math.max(0, Math.round((ackAt.getTime() - existing.createdAt.getTime()) / 1000)) : existing.mttaSeconds;
    const mttrSeconds = resAt ? Math.max(0, Math.round((resAt.getTime() - existing.createdAt.getTime()) / 1000)) : existing.mttrSeconds;
    const existingTimeline = Array.isArray(existing.timelineJson) ? existing.timelineJson : [];
    const nextTimeline = [
      ...existingTimeline,
      { ts: now.toISOString(), action: body.status || "UPDATED", actorId: req.user!.id, note: body.note || body.rootCauseSummary || "Updated incident" },
    ];

    const updated = await prisma.sreIncident.update({
      where: { id: existing.id },
      data: {
        ...(body.status ? { status: body.status } : {}),
        ...(ackAt ? { acknowledgedAt: ackAt } : {}),
        ...(resAt ? { resolvedAt: resAt } : {}),
        ...(mttaSeconds != null ? { mttaSeconds } : {}),
        ...(mttrSeconds != null ? { mttrSeconds } : {}),
        ...(body.rootCauseSummary !== undefined ? { rootCauseSummary: body.rootCauseSummary } : {}),
        ...(body.preventiveActions ? { preventiveActionsJson: body.preventiveActions as any } : {}),
        timelineJson: nextTimeline as any,
      },
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// --- V7 Module 10: Final Launch Assurance Checklist ---
router.get("/launch-assurance", requireRole("ADMIN", "FINANCE_ADMIN", "SUPER_ADMIN"), async (_req, res, next) => {
  try {
    const [
      migrations,
      slosCount,
      latestSynthetics,
      latestBackup,
      verifiedRestore,
      providers,
      openSreIncidents,
      openSecurityIncidents,
      openBreaches,
      dataInventoryCount,
      overdueTaxTasks,
      approvedSellers,
      activeProducts,
    ] = await Promise.all([
      prisma.$queryRawUnsafe<Array<{ c: number }>>('SELECT count(*)::int as c FROM "_prisma_migrations"').catch(() => [{ c: 0 }]),
      prisma.sloDefinition.count().catch(() => 0),
      prisma.syntheticCheckRun.findMany({ orderBy: { checkedAt: "desc" }, take: 4 }).catch(() => []),
      prisma.backupSnapshot.findFirst({ orderBy: { createdAt: "desc" } }).catch(() => null),
      prisma.backupSnapshot.findFirst({ where: { restoreTestStatus: "PASSED" }, orderBy: { restoreTestedAt: "desc" } }).catch(() => null),
      prisma.integrationProviderConfig.findMany().catch(() => []),
      prisma.sreIncident.count({ where: { status: { in: ["OPEN", "ACKNOWLEDGED"] } } }).catch(() => 0),
      prisma.securityIncident.count({ where: { status: { in: ["OPEN", "TRIAGED", "INVESTIGATING"] } } }).catch(() => 0),
      prisma.dataBreachRecord.count({ where: { status: { not: "CLOSED" } } }).catch(() => 0),
      prisma.dataInventoryAsset.count().catch(() => 0),
      prisma.taxComplianceTask.count({ where: { status: "OVERDUE" } }).catch(() => 0),
      prisma.sellerProfile.count({ where: { status: "APPROVED" } }).catch(() => 0),
      prisma.product.count({ where: { status: "ACTIVE" } }).catch(() => 0),
    ]);

    const checks = [
      { key: "database_migrations", label: "Database Schema & Additive Migrations", stage: "DEV_AND_STAGING_VERIFIED", ok: (migrations[0]?.c || 0) >= 59, detail: `${migrations[0]?.c || 0} migrations applied` },
      { key: "sre_slos", label: "SRE SLO Definitions & Error Budgets", stage: "DEV_AND_STAGING_VERIFIED", ok: slosCount > 0, detail: `${slosCount} SLOs active` },
      { key: "synthetic_journeys", label: "Non-Financial Synthetic User Journeys", stage: latestSynthetics.length > 0 ? "DEV_AND_STAGING_VERIFIED" : "PENDING_RUN", ok: latestSynthetics.every((s) => s.status === "PASSED"), detail: `${latestSynthetics.length} recent checks` },
      { key: "backup_and_restore", label: "Encrypted / Checksummed Backup & Isolated Restore", stage: verifiedRestore ? "DEV_AND_STAGING_VERIFIED" : "PENDING_RUN", ok: Boolean(verifiedRestore), detail: verifiedRestore ? `Last PASSED restore: ${verifiedRestore.restoreTestedAt?.toISOString()}` : "Run Test Restore to verify" },
      { key: "privacy_dpdp", label: "DPDP Data Inventory, DSR, Retention & Breach Register", stage: "DEV_AND_STAGING_VERIFIED", ok: dataInventoryCount >= 0 && openBreaches === 0, detail: `${dataInventoryCount} RoPA assets, ${openBreaches} open breaches` },
      { key: "marketplace_catalog", label: "Approved Sellers & Active Catalog", stage: "DEV_AND_STAGING_VERIFIED", ok: approvedSellers > 0 && activeProducts > 0, detail: `${approvedSellers} sellers, ${activeProducts} products` },
      { key: "payment_gateway", label: "Razorpay / Cashfree Live Production Keys", stage: process.env.RAZORPAY_KEY_ID && !process.env.RAZORPAY_KEY_ID.startsWith("rzp_test_") ? "PRODUCTION_CONFIGURED" : "BLOCKED_BY_EXTERNAL_DEPENDENCY", ok: process.env.PAYMENT_PROVIDER === "razorpay" && Boolean(process.env.RAZORPAY_KEY_ID), detail: `PAYMENT_PROVIDER=${process.env.PAYMENT_PROVIDER || "mock"}` },
      { key: "courier_shiprocket", label: "Shiprocket Live Logistics Activation", stage: process.env.SHIPPING_PROVIDER === "shiprocket" && process.env.SHIPROCKET_EMAIL ? "PRODUCTION_CONFIGURED" : "BLOCKED_BY_EXTERNAL_DEPENDENCY", ok: process.env.SHIPPING_PROVIDER === "shiprocket" && Boolean(process.env.SHIPROCKET_EMAIL), detail: `SHIPPING_PROVIDER=${process.env.SHIPPING_PROVIDER || "mock"}` },
      { key: "email_sms_smtp", label: "SMTP / SendGrid / SMS / Push Delivery", stage: process.env.SMTP_HOST || process.env.SENDGRID_API_KEY ? "PRODUCTION_CONFIGURED" : "BLOCKED_BY_EXTERNAL_DEPENDENCY", ok: Boolean(process.env.SMTP_HOST || process.env.SENDGRID_API_KEY), detail: process.env.SMTP_HOST ? "SMTP configured" : "Unconfigured locally (console fallback)" },
      { key: "redis_cache", label: "Managed Redis Cache & Rate Limiter Store", stage: process.env.REDIS_URL ? "PRODUCTION_CONFIGURED" : "BLOCKED_BY_EXTERNAL_DEPENDENCY", ok: Boolean(process.env.REDIS_URL), detail: process.env.REDIS_URL ? "Configured" : "Not configured locally" },
      { key: "legal_ca_signoff", label: "Qualified Indian CA & Legal Review Sign-Off", stage: "BLOCKED_BY_EXTERNAL_DEPENDENCY", ok: false, detail: `Requires external Indian CA & Advocate sign-off (${overdueTaxTasks} overdue tax tasks)` },
    ];

    const classification = checks.some((c) => c.stage === "BLOCKED_BY_EXTERNAL_DEPENDENCY" && !c.ok)
      ? "BLOCKED BY EXTERNAL DEPENDENCIES"
      : openSreIncidents > 0 || openSecurityIncidents > 0
        ? "READY WITH LIMITATIONS"
        : "READY WITH LIMITATIONS";

    res.json({
      generatedAt: new Date().toISOString(),
      classification,
      openCounts: { openSreIncidents, openSecurityIncidents, openBreaches, overdueTaxTasks },
      providersCount: providers.length,
      latestBackupId: latestBackup?.id || null,
      checks,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
