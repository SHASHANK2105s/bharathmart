import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { auditLogger } from "../services/auditLogger.service";
import { getLatestIntegrationStatus, probeIntegration } from "../services/integrationHealth.service";
import { requirePermission } from "../utils/rbac";

const router = Router();
router.use(requireAuth, requireRole("INTEGRATION_MANAGER", "DEVOPS_ENGINEER", "ADMIN", "SUPER_ADMIN"));

const PROVIDER_METADATA_DEFAULTS: Record<string, {
  providerName: string;
  category: string;
  slaTargetPct: number;
  operationalOwner: string;
  recoveryInstructions: string;
}> = {
  razorpay: {
    providerName: "Razorpay Payment Gateway",
    category: "PAYMENT",
    slaTargetPct: 99.95,
    operationalOwner: "Finance & Payments Team",
    recoveryInstructions: "Verify RAZORPAY_KEY_ID/SECRET/WEBHOOK_SECRET in Railway env; verify Route Linked Accounts if split transfers fail.",
  },
  cashfree: {
    providerName: "Cashfree Payment Gateway",
    category: "PAYMENT",
    slaTargetPct: 99.9,
    operationalOwner: "Finance & Payments Team",
    recoveryInstructions: "Confirm CASHFREE_APP_ID/SECRET_KEY and CASHFREE_ENV (TEST vs PRODUCTION) match dashboard webhook signature.",
  },
  upi: {
    providerName: "UPI Direct Collection",
    category: "UPI",
    slaTargetPct: 99.9,
    operationalOwner: "Finance Operations",
    recoveryInstructions: "Verify MERCHANT_UPI_ID is set to an active verified corporate VPA (not placeholder).",
  },
  logistics: {
    providerName: "Shiprocket Logistics Adapter",
    category: "LOGISTICS",
    slaTargetPct: 99.5,
    operationalOwner: "Logistics Operations",
    recoveryInstructions: "Verify SHIPPING_PROVIDER=shiprocket, SHIPROCKET_EMAIL/PASSWORD, pickup location nickname, and webhook secret.",
  },
  email: {
    providerName: "Transactional Email Provider",
    category: "EMAIL",
    slaTargetPct: 99.9,
    operationalOwner: "Platform Engineering",
    recoveryInstructions: "Check EMAIL_PROVIDER (smtp/sendgrid/resend) credentials and SPF/DKIM domain authentication.",
  },
  sms: {
    providerName: "SMS Provider",
    category: "SMS",
    slaTargetPct: 99.5,
    operationalOwner: "Platform Engineering",
    recoveryInstructions: "Check SMS_PROVIDER, DLT template IDs, and API token balance.",
  },
  push: {
    providerName: "Push Notification Service (Expo & Web Push)",
    category: "PUSH",
    slaTargetPct: 99.5,
    operationalOwner: "Mobile & Frontend Team",
    recoveryInstructions: "Ensure PUSH_PROVIDER=real and valid VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY pair is configured.",
  },
  storage: {
    providerName: "Cloud / Media Storage",
    category: "STORAGE",
    slaTargetPct: 99.95,
    operationalOwner: "DevOps Team",
    recoveryInstructions: "Verify STORAGE_PROVIDER (s3/cloudinary/local) bucket credentials and write permissions.",
  },
  redis: {
    providerName: "Redis Cache & Rate Limit Store",
    category: "CACHE",
    slaTargetPct: 99.95,
    operationalOwner: "DevOps Team",
    recoveryInstructions: "Check REDIS_URL connectivity. Rate limiter & session cache fall back gracefully to in-memory/Postgres.",
  },
  database: {
    providerName: "PostgreSQL Database",
    category: "DATABASE",
    slaTargetPct: 99.99,
    operationalOwner: "DevOps Team",
    recoveryInstructions: "Check DATABASE_URL pool connections and pgvector extension availability.",
  },
  "ai-recommendation": {
    providerName: "AI Recommendation Service",
    category: "AI",
    slaTargetPct: 99.0,
    operationalOwner: "AI Platform Team",
    recoveryInstructions: "Check RECOMMENDATION_AI_URL /health endpoint; deterministic Prisma fallback keeps storefront operational.",
  },
  "ai-search": {
    providerName: "AI Semantic Search Service",
    category: "SEARCH",
    slaTargetPct: 99.0,
    operationalOwner: "AI Platform Team",
    recoveryInstructions: "Check AI_SEARCH_URL /health and PostgreSQL pgvector ProductEmbedding index.",
  },
  "ai-production": {
    providerName: "AI Catalog & Production Service",
    category: "AI",
    slaTargetPct: 99.0,
    operationalOwner: "AI Platform Team",
    recoveryInstructions: "Check AI_SERVICE_URL /health endpoint.",
  },
  "ai-core": {
    providerName: "AI Core v5 Orchestrator",
    category: "AI",
    slaTargetPct: 99.0,
    operationalOwner: "AI Platform Team",
    recoveryInstructions: "Check AI_CORE_URL /health endpoint.",
  },
  clamav: {
    providerName: "ClamAV Malware Scanner",
    category: "SECURITY",
    slaTargetPct: 99.5,
    operationalOwner: "Security & DevOps",
    recoveryInstructions: "Verify AV_SCAN_MODE=enforce and CLAMAV_HOST:CLAMAV_PORT daemon health.",
  },
};

function resolveProviderEnvironment(serviceKey: string, configured: boolean): string {
  if (!configured) return "UNCONFIGURED";
  if (serviceKey === "cashfree") {
    return (process.env.CASHFREE_ENV || "TEST").toUpperCase() === "PRODUCTION" ? "PRODUCTION" : "SANDBOX";
  }
  if (serviceKey === "razorpay") {
    return (process.env.RAZORPAY_KEY_ID || "").startsWith("rzp_live_") ? "PRODUCTION" : "SANDBOX";
  }
  if (serviceKey === "database" || serviceKey === "redis" || serviceKey === "storage") {
    return process.env.NODE_ENV === "production" ? "PRODUCTION" : "LOCAL";
  }
  return process.env.NODE_ENV === "production" ? "PRODUCTION" : "SANDBOX";
}

router.get("/overview", requirePermission("integrations.view"), async (_req, res, next) => {
  try {
    const [liveProbes, configs, checksHistory, webhooks, incidents, configApprovals] = await Promise.all([
      getLatestIntegrationStatus(),
      prisma.integrationProviderConfig.findMany(),
      prisma.integrationHealthCheck.findMany({ orderBy: { checkedAt: "desc" }, take: 120 }),
      prisma.webhookEventLog.findMany({ orderBy: { createdAt: "desc" }, take: 80 }),
      prisma.integrationIncident.findMany({ orderBy: { createdAt: "desc" }, take: 40 }),
      prisma.approvalRequest.findMany({
        where: { actionType: "SENSITIVE_CONFIG" },
        orderBy: { createdAt: "desc" },
        take: 25,
      }),
    ]);

    const configByKey = new Map(configs.map((c) => [c.serviceKey, c]));
    const historyByKey = new Map<string, typeof checksHistory>();
    for (const h of checksHistory) {
      const arr = historyByKey.get(h.serviceKey) || [];
      arr.push(h);
      historyByKey.set(h.serviceKey, arr);
    }

    const providers = liveProbes.map((probe) => {
      const defaults = PROVIDER_METADATA_DEFAULTS[probe.serviceKey];
      const cfg = configByKey.get(probe.serviceKey);
      const rows = historyByKey.get(probe.serviceKey) || [];
      const failures = rows.filter((r) => r.status === "DOWN" || r.status === "DEGRADED").length;
      const lastFail = rows.find((r) => r.lastFailureAt)?.lastFailureAt || cfg?.lastFailureAt || null;
      const envMode = resolveProviderEnvironment(probe.serviceKey, probe.configured);

      const relatedWebhooks = webhooks.filter((w) =>
        probe.serviceKey === "razorpay"
          ? w.provider === "RAZORPAY"
          : probe.serviceKey === "cashfree"
          ? w.provider === "CASHFREE"
          : probe.serviceKey === "logistics"
          ? w.provider === "SHIPROCKET"
          : false
      );
      const invalidWebhooks = relatedWebhooks.filter((w) => !w.signatureValid || w.status === "FAILED").length;

      return {
        serviceKey: probe.serviceKey,
        providerName: cfg?.providerName || defaults?.providerName || probe.serviceName,
        category: probe.category,
        environment: envMode,
        liveVerified: probe.configured && probe.status === "HEALTHY",
        status: probe.status,
        configured: probe.configured,
        latencyMs: probe.latencyMs,
        lastSuccessfulVerification: probe.lastSuccessAt || cfg?.lastSuccessAt || null,
        lastFailure: lastFail,
        failureCount: failures,
        webhookStatus:
          relatedWebhooks.length === 0
            ? "NO_TRAFFIC"
            : invalidWebhooks > 0
            ? `${invalidWebhooks} FAILED / ${relatedWebhooks.length} TOTAL`
            : `HEALTHY (${relatedWebhooks.length})`,
        errorHistory: rows.filter((r) => r.lastError).slice(0, 5).map((r) => ({ at: r.checkedAt, error: r.lastError })),
        slaTargetPct: cfg?.slaTargetPct ?? defaults?.slaTargetPct ?? 99.5,
        operationalOwner: cfg?.operationalOwner || defaults?.operationalOwner || "Platform Operations",
        recoveryInstructions: cfg?.recoveryInstructions || defaults?.recoveryInstructions || "Check provider credentials and run active probe.",
        recentChecks: rows.slice(0, 8),
      };
    });

    res.json({
      providers,
      webhooks,
      incidents,
      configApprovals,
      summary: {
        totalProviders: providers.length,
        liveHealthy: providers.filter((p) => p.liveVerified).length,
        degradedOrDown: providers.filter((p) => p.status === "DOWN" || p.status === "DEGRADED").length,
        unconfigured: providers.filter((p) => p.status === "UNCONFIGURED").length,
        openIncidents: incidents.filter((i) => i.status !== "RESOLVED").length,
        failedWebhooks: webhooks.filter((w) => !w.signatureValid || w.status === "FAILED").length,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post("/providers/:serviceKey/probe", requirePermission("integrations.probe"), async (req: AuthedRequest, res, next) => {
  try {
    const result = await probeIntegration(req.params.serviceKey);
    const defaults = PROVIDER_METADATA_DEFAULTS[req.params.serviceKey];

    await prisma.integrationHealthCheck.create({
      data: {
        serviceKey: result.serviceKey,
        serviceName: result.serviceName,
        category: result.category,
        status: result.status,
        configured: result.configured,
        latencyMs: result.latencyMs,
        errorRate: result.errorRate,
        lastSuccessAt: result.status === "HEALTHY" ? new Date() : undefined,
        lastFailureAt: result.status === "DOWN" ? new Date() : undefined,
        lastError: result.lastError,
        details: result.details as Prisma.InputJsonValue,
      },
    });

    await prisma.integrationProviderConfig.upsert({
      where: { serviceKey: result.serviceKey },
      update: {
        environment: resolveProviderEnvironment(result.serviceKey, result.configured),
        lastErrorSummary: result.lastError,
        ...(result.status === "HEALTHY" ? { lastSuccessAt: new Date() } : {}),
        ...(result.status === "DOWN" ? { lastFailureAt: new Date(), failureCount: { increment: 1 } } : {}),
        updatedById: req.user!.id,
      },
      create: {
        serviceKey: result.serviceKey,
        providerName: defaults?.providerName || result.serviceName,
        category: result.category,
        environment: resolveProviderEnvironment(result.serviceKey, result.configured),
        slaTargetPct: defaults?.slaTargetPct ?? 99.5,
        operationalOwner: defaults?.operationalOwner || "Platform Operations",
        recoveryInstructions: defaults?.recoveryInstructions || "Verify provider configuration.",
        lastErrorSummary: result.lastError,
        ...(result.status === "HEALTHY" ? { lastSuccessAt: new Date() } : { lastFailureAt: new Date() }),
        updatedById: req.user!.id,
      },
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post("/webhooks/:id/retry", requirePermission("integrations.webhooks.retry"), async (req: AuthedRequest, res, next) => {
  try {
    const hook = await prisma.webhookEventLog.findUnique({ where: { id: req.params.id } });
    if (!hook) return res.status(404).json({ error: "Webhook event not found" });

    // Idempotent retry marker — preserves original signatureValid check (never fakes signature validity!)
    const updated = await prisma.webhookEventLog.update({
      where: { id: hook.id },
      data: {
        status: hook.signatureValid ? "PROCESSED" : "FAILED",
        errorMessage: hook.signatureValid ? null : "Cannot process webhook with invalid signature",
      },
    });

    await auditLogger.log({
      action: "ADMIN_ACTION",
      severity: hook.signatureValid ? "INFO" : "WARNING",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: `WebhookEventLog:${hook.id}`,
      status: hook.signatureValid ? "SUCCESS" : "FAILURE",
      details: { provider: hook.provider, eventType: hook.eventType, signatureValid: hook.signatureValid },
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.post("/incidents", requirePermission("integrations.incidents.manage"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        serviceKey: z.string().min(1),
        title: z.string().trim().min(3).max(160),
        severity: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).default("HIGH"),
        impactSummary: z.string().trim().min(5).max(1500),
      })
      .parse(req.body);

    const created = await prisma.integrationIncident.create({
      data: {
        serviceKey: body.serviceKey,
        title: body.title,
        severity: body.severity,
        impactSummary: body.impactSummary,
        ownerId: req.user!.id,
      },
    });
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

router.patch("/incidents/:id", requirePermission("integrations.incidents.manage"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        status: z.enum(["OPEN", "INVESTIGATING", "MITIGATED", "RESOLVED"]),
        resolutionNote: z.string().trim().max(1500).optional(),
      })
      .parse(req.body);

    const updated = await prisma.integrationIncident.update({
      where: { id: req.params.id },
      data: {
        status: body.status,
        resolutionNote: body.resolutionNote ?? undefined,
        ...(body.status === "RESOLVED" ? { resolvedAt: new Date() } : {}),
      },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// Configuration Change Approval Request (never mutates raw secrets)
router.post("/config-change-requests", requirePermission("integrations.config.approve"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        serviceKey: z.string().min(1),
        title: z.string().trim().min(3).max(160),
        description: z.string().trim().min(5).max(1000),
        slaTargetPct: z.number().min(90).max(100).optional(),
        operationalOwner: z.string().trim().max(120).optional(),
        recoveryInstructions: z.string().trim().max(1000).optional(),
      })
      .parse(req.body);

    const initiator = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { email: true } });
    const reqRow = await prisma.approvalRequest.create({
      data: {
        actionType: "SENSITIVE_CONFIG",
        entityType: "IntegrationProviderConfig",
        entityId: body.serviceKey,
        title: body.title,
        description: body.description,
        initiatorId: req.user!.id,
        initiatorEmail: initiator?.email || null,
        payload: {
          serviceKey: body.serviceKey,
          slaTargetPct: body.slaTargetPct,
          operationalOwner: body.operationalOwner,
          recoveryInstructions: body.recoveryInstructions,
        } as Prisma.InputJsonValue,
      },
    });

    res.status(201).json(reqRow);
  } catch (err) {
    next(err);
  }
});

export default router;
