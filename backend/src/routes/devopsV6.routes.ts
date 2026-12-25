import { Router } from "express";
import fs from "fs/promises";
import path from "path";
import tls from "tls";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { redis } from "../lib/redis";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { maintenanceState } from "../middleware/maintenance";
import { auditLogger } from "../services/auditLogger.service";
import { getLatestIntegrationStatus } from "../services/integrationHealth.service";
import { getInMemoryTelemetrySummary } from "../services/observability.service";
import { requirePermission } from "../utils/rbac";

const router = Router();
router.use(requireAuth, requireRole("DEVOPS_ENGINEER", "ADMIN", "SUPER_ADMIN"));

async function probeSslCertificate(hostname: string): Promise<{
  hostname: string;
  valid: boolean;
  validTo: string | null;
  daysRemaining: number | null;
  issuer: string | null;
  error: string | null;
}> {
  return new Promise((resolve) => {
    const socket = tls.connect({ host: hostname, port: 443, servername: hostname, timeout: 2500 }, () => {
      try {
        const cert = socket.getPeerCertificate();
        socket.end();
        if (!cert || !cert.valid_to) {
          return resolve({ hostname, valid: false, validTo: null, daysRemaining: null, issuer: null, error: "No TLS certificate returned" });
        }
        const expiry = new Date(cert.valid_to);
        const daysRemaining = Math.floor((expiry.getTime() - Date.now()) / (24 * 3600 * 1000));
        const rawIssuer = cert.issuer?.O || cert.issuer?.CN || null;
        return resolve({
          hostname,
          valid: socket.authorized || daysRemaining > 0,
          validTo: expiry.toISOString(),
          daysRemaining,
          issuer: Array.isArray(rawIssuer) ? rawIssuer[0] : rawIssuer,
          error: null,
        });
      } catch (err: any) {
        socket.destroy();
        return resolve({ hostname, valid: false, validTo: null, daysRemaining: null, issuer: null, error: err?.message || "Cert inspect failed" });
      }
    });
    socket.on("timeout", () => {
      socket.destroy();
      resolve({ hostname, valid: false, validTo: null, daysRemaining: null, issuer: null, error: "TLS probe timeout" });
    });
    socket.on("error", (err) => {
      socket.destroy();
      resolve({ hostname, valid: false, validTo: null, daysRemaining: null, issuer: null, error: err.message });
    });
  });
}

async function seedDefaultRunbooksIfEmpty() {
  const defaults = [
    {
      slug: "production-rollback-procedure",
      title: "Production Application Rollback Procedure",
      category: "DEPLOYMENT",
      severity: "CRITICAL",
      ownerRole: "DEVOPS_ENGINEER",
      rtoMinutes: 30,
      rpoMinutes: 5,
      stepsJson: [
        "1. Enable Maintenance Mode if active checkout corruption is observed.",
        "2. Verify previousVersionTag is marked rollbackReady=true and schema has no destructive drops.",
        "3. Request SUPER_ADMIN deployment approval for ROLLBACK event.",
        "4. Trigger Railway deployment re-pin to previousVersionTag from Railway dashboard.",
        "5. Verify /api/health/live and /api/health/ready return HTTP 200 before disabling Maintenance Mode.",
      ],
    },
    {
      slug: "database-failover-and-restore",
      title: "PostgreSQL Backup Verification & Point-in-Time Recovery",
      category: "DATABASE",
      severity: "CRITICAL",
      ownerRole: "DEVOPS_ENGINEER",
      rtoMinutes: 60,
      rpoMinutes: 15,
      stepsJson: [
        "1. Verify latest BackupSnapshot checksum and restoreTestStatus=PASSED.",
        "2. Never execute DROP TABLE or destructive Prisma reset on production.",
        "3. Restore snapshot into staging verification database first and validate row counts.",
        "4. Confirm Prisma _prisma_migrations table parity before resuming writes.",
      ],
    },
    {
      slug: "redis-and-ai-degradation",
      title: "Redis Cache & Python AI Sidecar Degradation Recovery",
      category: "INTEGRATIONS",
      severity: "HIGH",
      ownerRole: "DEVOPS_ENGINEER",
      rtoMinutes: 20,
      rpoMinutes: 0,
      stepsJson: [
        "1. Confirm Node API remains operational (rate-limiter and search fall back to PostgreSQL/in-memory).",
        "2. Inspect /api/v6/devops/overview for ai-core, ai-search, ai-production, ai-recommendation latency.",
        "3. Restart degraded sidecar container on Railway and run integration health probe.",
      ],
    },
    {
      slug: "payment-provider-outage",
      title: "Payment Gateway Outage Failover (Razorpay / Cashfree / UPI)",
      category: "PAYMENTS",
      severity: "CRITICAL",
      ownerRole: "INTEGRATION_MANAGER",
      rtoMinutes: 15,
      rpoMinutes: 0,
      stepsJson: [
        "1. Confirm error spike in /api/v6/integrations/overview and pause degraded gateway checkout feature flag.",
        "2. Enable fallback provider / Direct UPI / COD for eligible orders via approved config toggle.",
        "3. Queue webhook reconciliation backfill once primary gateway recovers.",
      ],
    },
    {
      slug: "courier-and-comms-outage",
      title: "Shiprocket Courier & Email/SMS Outage Playbook",
      category: "INTEGRATIONS",
      severity: "HIGH",
      ownerRole: "LOGISTICS_MANAGER",
      rtoMinutes: 45,
      rpoMinutes: 5,
      stepsJson: [
        "1. Never issue synthetic AWB numbers; switch pending orders to manual courier dispatch queue.",
        "2. Pause bulk promotional campaigns to preserve Outbox capacity for transactional alerts.",
        "3. Replay DeadLetterJob notification deliveries once SMTP/SMS provider recovers.",
      ],
    },
    {
      slug: "data-breach-and-security-containment",
      title: "DPDP Personal Data Breach & CERT-In 6-Hour Containment Runbook",
      category: "SECURITY",
      severity: "CRITICAL",
      ownerRole: "SECURITY_OFFICER",
      rtoMinutes: 15,
      rpoMinutes: 0,
      stepsJson: [
        "1. Revoke compromised RefreshTokens and SellerApiKeys immediately.",
        "2. Preserve immutable AuditLogs & SecurityIncident evidence hashes.",
        "3. Open DataBreachRecord to track 6h CERT-In and 72h DPB statutory deadlines.",
      ],
    },
  ];
  for (const r of defaults) {
    await prisma.recoveryRunbook.upsert({
      where: { slug: r.slug },
      update: {},
      create: r as any,
    });
  }
}

router.get("/overview", requirePermission("devops.view"), async (req, res, next) => {
  try {
    await seedDefaultRunbooksIfEmpty();
    const pkgRaw = await fs.readFile(path.join(__dirname, "..", "..", "package.json"), "utf8").catch(() => "{}");
    const pkg = JSON.parse(pkgRaw || "{}");

    const dbStart = performance.now();
    let dbHealthy = true;
    let dbLatencyMs = 0;
    let migrations: Array<{ migration_name: string; finished_at: Date | null; rolled_back_at: Date | null }> = [];
    try {
      await prisma.$queryRaw`SELECT 1`;
      dbLatencyMs = Number((performance.now() - dbStart).toFixed(2));
      migrations = await prisma.$queryRawUnsafe<Array<{ migration_name: string; finished_at: Date | null; rolled_back_at: Date | null }>>(
        `SELECT migration_name, finished_at, rolled_back_at FROM "_prisma_migrations" ORDER BY started_at DESC LIMIT 12`
      );
    } catch {
      dbHealthy = false;
    }

    const [integrations, releases, events, runbooks, platformConfig, failedDeployEvents] = await Promise.all([
      getLatestIntegrationStatus().catch(() => []),
      prisma.releaseRecord.findMany({ orderBy: { createdAt: "desc" }, take: 20 }),
      prisma.deploymentEvent.findMany({ orderBy: { createdAt: "desc" }, take: 30 }),
      prisma.recoveryRunbook.findMany({ orderBy: { updatedAt: "desc" } }),
      prisma.platformConfig.findUnique({ where: { id: "default" } }),
      prisma.deploymentEvent.count({ where: { status: "FAILED" } }),
    ]);

    const aiServices = integrations.filter((i) => i.category === "AI" || i.category === "SEARCH");
    const telemetry = getInMemoryTelemetrySummary();
    const domainHost = (() => {
      try {
        const raw = process.env.PRODUCTION_DOMAIN_URL || process.env.FRONTEND_URL || "https://bharathmart-frontend.onrender.com";
        return new URL(raw).hostname;
      } catch {
        return "bharathmart-frontend.onrender.com";
      }
    })();

    const skipSsl = req.query.probeSsl === "1" ? await probeSslCertificate(domainHost) : null;
    const latestProd = releases.find((r) => r.environment === "PRODUCTION" && r.status === "DEPLOYED") || null;
    const latestStaging = releases.find((r) => r.environment === "STAGING") || null;

    res.json({
      applicationVersion: latestProd?.versionTag || pkg.version || "6.0.0",
      nodeEnv: process.env.NODE_ENV || "development",
      environments: {
        production: {
          status: process.env.NODE_ENV === "production" && !maintenanceState.getStatus().maintenanceActive ? "ONLINE" : maintenanceState.getStatus().maintenanceActive ? "MAINTENANCE" : "STANDBY_LOCAL",
          versionTag: latestProd?.versionTag || pkg.version || "6.0.0",
          lastDeployedAt: latestProd?.deployedAt || null,
          domain: domainHost,
        },
        staging: {
          status: latestStaging ? latestStaging.status : "READY",
          versionTag: latestStaging?.versionTag || pkg.version || "6.0.0-rc",
          lastUpdatedAt: latestStaging?.updatedAt || null,
        },
      },
      health: {
        frontend: { status: process.env.FRONTEND_URL ? "CONFIGURED" : "LOCAL_DEV", urlConfigured: Boolean(process.env.FRONTEND_URL) },
        backend: { status: "HEALTHY", uptimeSeconds: Math.floor(process.uptime()), apiP95LatencyMs: telemetry.window5m.p95LatencyMs, apiErrorRatePct: telemetry.window5m.errorRatePct },
        database: { status: dbHealthy ? "HEALTHY" : "DOWN", latencyMs: dbLatencyMs, appliedMigrationsCount: migrations.filter((m) => m.finished_at && !m.rolled_back_at).length },
        redis: {
          configured: Boolean(process.env.REDIS_URL),
          status: redis ? (redis.status === "ready" ? "HEALTHY" : "DEGRADED") : "UNCONFIGURED",
        },
        aiServices: aiServices.map((a) => ({ key: a.serviceKey, name: a.serviceName, status: a.status, latencyMs: a.latencyMs })),
      },
      sslAndDomain: skipSsl || {
        hostname: domainHost,
        valid: null,
        validTo: null,
        daysRemaining: null,
        issuer: null,
        error: "Click 'Check Live TLS/SSL' to run active certificate probe.",
      },
      migrations: migrations.map((m) => ({
        name: m.migration_name,
        finishedAt: m.finished_at,
        status: m.rolled_back_at ? "ROLLED_BACK" : m.finished_at ? "APPLIED" : "FAILED_OR_IN_PROGRESS",
      })),
      maintenance: maintenanceState.getStatus(),
      featureFlags: (platformConfig?.featureFlags as Record<string, boolean>) || {},
      failedDeploymentEventsCount: failedDeployEvents,
      releases,
      recentEvents: events,
      runbooks,
    });
  } catch (err) {
    next(err);
  }
});

router.get("/releases", requirePermission("devops.view"), async (req, res, next) => {
  try {
    const environment = typeof req.query.environment === "string" && req.query.environment !== "ALL" ? req.query.environment : undefined;
    const status = typeof req.query.status === "string" && req.query.status !== "ALL" ? req.query.status : undefined;
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";

    const releases = await prisma.releaseRecord.findMany({
      where: {
        ...(environment ? { environment } : {}),
        ...(status ? { status } : {}),
        ...(q
          ? {
              OR: [
                { versionTag: { contains: q, mode: "insensitive" } },
                { releaseNotes: { contains: q, mode: "insensitive" } },
                { gitCommitSha: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      include: { events: { orderBy: { createdAt: "desc" }, take: 5 } },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    res.json(releases);
  } catch (err) {
    next(err);
  }
});

router.get("/releases/compare", requirePermission("devops.view"), async (req, res, next) => {
  try {
    const fromId = typeof req.query.fromId === "string" ? req.query.fromId : "";
    const toId = typeof req.query.toId === "string" ? req.query.toId : "";
    if (!fromId || !toId) {
      return res.status(400).json({ error: "Both fromId and toId release IDs are required." });
    }
    const [fromRel, toRel] = await Promise.all([
      prisma.releaseRecord.findUnique({ where: { id: fromId }, include: { _count: { select: { events: true } } } }),
      prisma.releaseRecord.findUnique({ where: { id: toId }, include: { _count: { select: { events: true } } } }),
    ]);
    if (!fromRel || !toRel) return res.status(404).json({ error: "One or both release records not found." });

    res.json({
      from: fromRel,
      to: toRel,
      diff: {
        environmentChanged: fromRel.environment !== toRel.environment,
        commitChanged: fromRel.gitCommitSha !== toRel.gitCommitSha,
        migrationStatusChanged: fromRel.migrationStatus !== toRel.migrationStatus,
        verificationDelta: {
          fromVerified: fromRel.buildVerified && fromRel.testVerified,
          toVerified: toRel.buildVerified && toRel.testVerified,
        },
        rollbackReady: toRel.rollbackReady,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post("/releases", requireRole("DEVOPS_ENGINEER", "SUPER_ADMIN"), requirePermission("devops.release.create"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        versionTag: z.string().trim().min(2).max(40),
        environment: z.enum(["STAGING", "PRODUCTION"]),
        gitCommitSha: z.string().trim().max(64).optional(),
        releaseNotes: z.string().trim().min(5).max(3000),
        buildVerified: z.boolean().default(false),
        testVerified: z.boolean().default(false),
        testSummary: z.string().trim().max(500).optional(),
        rollbackReady: z.boolean().default(true),
        previousVersionTag: z.string().trim().max(40).optional(),
      })
      .parse(req.body);

    const existing = await prisma.releaseRecord.findUnique({ where: { versionTag: body.versionTag } });
    if (existing) return res.status(409).json({ error: `Release ${body.versionTag} already exists.` });

    const initialStatus = body.environment === "PRODUCTION" ? "PENDING_APPROVAL" : body.buildVerified && body.testVerified ? "APPROVED" : "DRAFT";

    const release = await prisma.$transaction(async (tx) => {
      const created = await tx.releaseRecord.create({
        data: {
          versionTag: body.versionTag,
          environment: body.environment,
          gitCommitSha: body.gitCommitSha ?? null,
          releaseNotes: body.releaseNotes,
          buildVerified: body.buildVerified,
          testVerified: body.testVerified,
          testSummary: body.testSummary ?? null,
          rollbackReady: body.rollbackReady,
          previousVersionTag: body.previousVersionTag ?? null,
          status: initialStatus,
          createdById: req.user!.id,
        },
      });
      await tx.deploymentEvent.create({
        data: {
          releaseId: created.id,
          environment: body.environment,
          versionTag: body.versionTag,
          eventType: "BUILD_CHECK",
          status: body.buildVerified && body.testVerified ? "SUCCESS" : "PENDING",
          actorId: req.user!.id,
          summary: `Release ${body.versionTag} registered for ${body.environment} (${initialStatus}).`,
          details: { buildVerified: body.buildVerified, testVerified: body.testVerified } as Prisma.InputJsonValue,
        },
      });
      return created;
    });

    await auditLogger.log({
      action: "ADMIN_ACTION",
      severity: body.environment === "PRODUCTION" ? "WARNING" : "INFO",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: `ReleaseRecord:${release.versionTag}`,
      status: "SUCCESS",
      details: { environment: body.environment, status: initialStatus },
    });

    res.status(201).json(release);
  } catch (err) {
    next(err);
  }
});

// Safety: Only SUPER_ADMIN (never self-approval by creator if PRODUCTION) can approve production deployment!
router.post("/releases/:id/approve", requireRole("SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const { decision, note } = z
      .object({
        decision: z.enum(["APPROVED", "REJECTED"]),
        note: z.string().trim().min(3).max(500),
      })
      .parse(req.body);

    const release = await prisma.releaseRecord.findUnique({ where: { id: req.params.id } });
    if (!release) return res.status(404).json({ error: "Release not found" });
    if (release.environment === "PRODUCTION" && release.createdById === req.user!.id) {
      return res.status(403).json({
        error: "Separation of duties: release creator cannot self-approve a production release.",
        code: "SEPARATION_OF_DUTIES",
      });
    }
    if (decision === "APPROVED" && (!release.buildVerified || !release.testVerified)) {
      return res.status(400).json({
        error: "Cannot approve release before both buildVerified and testVerified checks pass.",
        code: "VERIFICATION_REQUIRED",
      });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const rel = await tx.releaseRecord.update({
        where: { id: release.id },
        data: {
          status: decision === "APPROVED" ? "APPROVED" : "FAILED",
          approvedById: req.user!.id,
          approvedAt: new Date(),
        },
      });
      await tx.deploymentEvent.create({
        data: {
          releaseId: rel.id,
          environment: rel.environment,
          versionTag: rel.versionTag,
          eventType: "APPROVAL",
          status: decision === "APPROVED" ? "SUCCESS" : "BLOCKED",
          actorId: req.user!.id,
          summary: `Release ${rel.versionTag} ${decision} by Super Admin: ${note}`,
        },
      });
      return rel;
    });

    await auditLogger.log({
      action: "ADMIN_ACTION",
      severity: "WARNING",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: `ReleaseRecord:${updated.versionTag}`,
      status: "SUCCESS",
      details: { event: "RELEASE_APPROVAL", decision, note },
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// Records an authorized deployment / rollback transition (never executes arbitrary shell commands!)
router.post("/releases/:id/record-deploy", requireRole("DEVOPS_ENGINEER", "SUPER_ADMIN"), requirePermission("devops.release.create"), async (req: AuthedRequest, res, next) => {
  try {
    const { action, note } = z
      .object({
        action: z.enum(["DEPLOY", "ROLLBACK", "FAIL"]),
        note: z.string().trim().min(3).max(500),
      })
      .parse(req.body);

    const release = await prisma.releaseRecord.findUnique({ where: { id: req.params.id } });
    if (!release) return res.status(404).json({ error: "Release not found" });

    if (action === "DEPLOY") {
      if (release.environment === "PRODUCTION" && release.status !== "APPROVED") {
        return res.status(403).json({
          error: "Unrestricted production deployment blocked: release must be APPROVED by Super Admin first.",
          code: "PRODUCTION_APPROVAL_REQUIRED",
        });
      }
      if (!release.buildVerified || !release.testVerified) {
        return res.status(400).json({ error: "Build and test verification required before deployment." });
      }
    }

    if (action === "ROLLBACK" && (!release.rollbackReady || !release.previousVersionTag)) {
      return res.status(400).json({ error: "Release is not marked rollbackReady with a previousVersionTag." });
    }

    const nextStatus = action === "DEPLOY" ? "DEPLOYED" : action === "ROLLBACK" ? "ROLLED_BACK" : "FAILED";
    const updated = await prisma.$transaction(async (tx) => {
      const rel = await tx.releaseRecord.update({
        where: { id: release.id },
        data: {
          status: nextStatus,
          ...(action === "DEPLOY" ? { deployedAt: new Date() } : {}),
        },
      });
      await tx.deploymentEvent.create({
        data: {
          releaseId: rel.id,
          environment: rel.environment,
          versionTag: rel.versionTag,
          eventType: action === "FAIL" ? "FAILURE" : action,
          status: action === "FAIL" ? "FAILED" : "SUCCESS",
          actorId: req.user!.id,
          summary: `${action} recorded for ${rel.versionTag} (${rel.environment}): ${note}`,
        },
      });
      return rel;
    });

    await auditLogger.log({
      action: "ADMIN_ACTION",
      severity: action === "DEPLOY" || action === "ROLLBACK" ? "WARNING" : "CRITICAL",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: `ReleaseRecord:${updated.versionTag}`,
      status: action === "FAIL" ? "FAILURE" : "SUCCESS",
      details: { action, environment: updated.environment, note },
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.put("/feature-flags", requireRole("DEVOPS_ENGINEER", "SUPER_ADMIN"), requirePermission("devops.flags.manage"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        featureFlags: z.record(z.boolean()),
        reason: z.string().trim().min(3).max(300),
      })
      .parse(req.body);

    const updated = await prisma.platformConfig.upsert({
      where: { id: "default" },
      update: { featureFlags: body.featureFlags, updatedByUserId: req.user!.id },
      create: { id: "default", defaultCommissionPercent: 5, adClickMinCooldownSec: 30, featureFlags: body.featureFlags, updatedByUserId: req.user!.id },
    });

    await prisma.deploymentEvent.create({
      data: {
        environment: process.env.NODE_ENV === "production" ? "PRODUCTION" : "STAGING",
        eventType: "FEATURE_FLAG",
        status: "SUCCESS",
        actorId: req.user!.id,
        summary: `Feature flags updated: ${body.reason}`,
        details: body.featureFlags as Prisma.InputJsonValue,
      },
    });

    await auditLogger.log({
      action: "CONFIG_CHANGED",
      severity: "WARNING",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: "PlatformConfig:featureFlags",
      status: "SUCCESS",
      details: { reason: body.reason, featureFlags: body.featureFlags },
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.post("/maintenance", requireRole("DEVOPS_ENGINEER", "SUPER_ADMIN"), requirePermission("devops.maintenance.manage"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        active: z.boolean(),
        message: z.string().trim().max(300).optional(),
        estimatedEnd: z.string().trim().max(100).optional(),
      })
      .parse(req.body);

    maintenanceState.setMaintenanceMode(body.active, body.message, body.estimatedEnd);

    await prisma.deploymentEvent.create({
      data: {
        environment: process.env.NODE_ENV === "production" ? "PRODUCTION" : "STAGING",
        eventType: "MAINTENANCE",
        status: "SUCCESS",
        actorId: req.user!.id,
        summary: `Maintenance mode ${body.active ? "ENABLED" : "DISABLED"}`,
        details: body as Prisma.InputJsonValue,
      },
    });

    await auditLogger.log({
      action: "MAINTENANCE_TOGGLED",
      severity: body.active ? "WARNING" : "INFO",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: "Platform Maintenance Gate",
      status: "SUCCESS",
      details: body,
    });

    res.json({ maintenance: maintenanceState.getStatus() });
  } catch (err) {
    next(err);
  }
});

router.get("/runbooks", requirePermission("devops.view"), async (_req, res, next) => {
  try {
    await seedDefaultRunbooksIfEmpty();
    const [runbooks, drills] = await Promise.all([
      prisma.recoveryRunbook.findMany({ orderBy: { updatedAt: "desc" } }),
      prisma.recoveryDrillLog.findMany({ orderBy: { executedAt: "desc" }, take: 30 }),
    ]);
    res.json(runbooks.map((r) => ({ ...r, drills: drills.filter((d) => d.runbookId === r.id) })));
  } catch (err) {
    next(err);
  }
});

router.post("/runbooks/:id/drill", requireRole("DEVOPS_ENGINEER", "SUPER_ADMIN"), requirePermission("devops.view"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        drillType: z.enum(["DB_RESTORE", "PAYMENT_FAILOVER", "COURIER_FAILOVER", "REDIS_DEGRADATION", "SECURITY_BREACH"]).default("DB_RESTORE"),
        environment: z.enum(["ISOLATED_LOCAL", "STAGING"]).default("ISOLATED_LOCAL"),
        status: z.enum(["PASSED", "FAILED", "PARTIAL"]),
        achievedRtoMin: z.number().int().nonnegative().optional(),
        achievedRpoMin: z.number().int().nonnegative().optional(),
        notes: z.string().trim().min(5).max(1500),
      })
      .parse(req.body);

    const runbook = await prisma.recoveryRunbook.findUnique({ where: { id: req.params.id } });
    if (!runbook) return res.status(404).json({ error: "Recovery runbook not found" });

    const [drill] = await prisma.$transaction([
      prisma.recoveryDrillLog.create({
        data: {
          runbookId: runbook.id,
          drillType: body.drillType,
          environment: body.environment,
          status: body.status,
          achievedRtoMin: body.achievedRtoMin ?? null,
          achievedRpoMin: body.achievedRpoMin ?? null,
          notes: body.notes,
          executedById: req.user!.id,
        },
      }),
      prisma.recoveryRunbook.update({
        where: { id: runbook.id },
        data: { lastTestedAt: new Date(), updatedById: req.user!.id },
      }),
    ]);

    await auditLogger.log({
      action: "ADMIN_ACTION",
      severity: body.status === "PASSED" ? "INFO" : "WARNING",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: `RecoveryDrill:${runbook.slug}`,
      status: body.status === "PASSED" ? "SUCCESS" : "FAILURE",
      details: body,
    });

    res.status(201).json(drill);
  } catch (err) {
    next(err);
  }
});

export default router;
