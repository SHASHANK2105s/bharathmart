import fs from "fs/promises";
import path from "path";
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { redis } from "../lib/redis";
import { requireAuth, requireRole } from "../middleware/auth";
import { raiseOperationalAlert } from "../services/observability.service";

const router = Router();
router.use(requireAuth, requireRole("ADMIN", "FINANCE_ADMIN", "SUPER_ADMIN"));

let dirSizeCache: { value: number; expiresAt: number } | null = null;

async function getDirSizeMb(dirPath: string): Promise<number> {
  if (dirSizeCache && dirSizeCache.expiresAt > Date.now()) {
    return dirSizeCache.value;
  }
  async function walk(p: string): Promise<number> {
    try {
      const entries = await fs.readdir(p, { withFileTypes: true });
      let bytes = 0;
      for (const e of entries) {
        const full = path.join(p, e.name);
        if (e.isDirectory()) {
          bytes += await walk(full);
        } else {
          const st = await fs.stat(full).catch(() => null);
          if (st) bytes += st.size;
        }
      }
      return bytes;
    } catch {
      return 0;
    }
  }
  const mb = Number(((await walk(dirPath)) / (1024 * 1024)).toFixed(2));
  dirSizeCache = { value: mb, expiresAt: Date.now() + 60_000 };
  return mb;
}

async function ensureDefaultQuotas() {
  const defaults = [
    { resourceType: "AI_TOKENS", dailyLimit: 500000, monthlyLimit: 10000000, unitCostInr: 0.0002 },
    { resourceType: "EMAIL", dailyLimit: 5000, monthlyLimit: 100000, unitCostInr: 0.05 },
    { resourceType: "SMS", dailyLimit: 2000, monthlyLimit: 40000, unitCostInr: 0.18 },
    { resourceType: "PUSH", dailyLimit: 20000, monthlyLimit: 500000, unitCostInr: 0.0 },
    { resourceType: "BACKGROUND_JOB", dailyLimit: 25000, monthlyLimit: 500000, unitCostInr: 0.001 },
    { resourceType: "STORAGE_MB", dailyLimit: 5120, monthlyLimit: 51200, unitCostInr: 0.02 },
  ];
  for (const d of defaults) {
    await prisma.usageQuotaConfig
      .upsert({
        where: { resourceType: d.resourceType },
        update: {},
        create: d,
      })
      .catch(() => undefined);
  }
}

router.get("/", async (_req, res, next) => {
  try {
    await ensureDefaultQuotas();
    const since24h = new Date(Date.now() - 24 * 3600_000);
    const since30d = new Date(Date.now() - 30 * 24 * 3600_000);

    let dbSizeMb = 0;
    try {
      const rows = await prisma.$queryRawUnsafe<Array<{ size_bytes: bigint }>>(
        "SELECT pg_database_size(current_database()) AS size_bytes",
      );
      if (rows[0]?.size_bytes != null) {
        dbSizeMb = Number((Number(rows[0].size_bytes) / (1024 * 1024)).toFixed(2));
      }
    } catch {
      dbSizeMb = 0;
    }

    const storageMb = await getDirSizeMb(path.join(__dirname, "../../uploads"));

    let redisMemoryMb: number | null = null;
    if (redis && redis.status === "ready") {
      try {
        const info = await redis.info("memory");
        const m = info.match(/used_memory:(\d+)/);
        if (m) redisMemoryMb = Number((Number(m[1]) / (1024 * 1024)).toFixed(2));
      } catch {
        redisMemoryMb = null;
      }
    }

    const [
      aiEvents30d,
      aiAudits30d,
      jobs24h,
      jobs30d,
      orders30d,
      rfqs30d,
      emailJobs30d,
      smsJobs30d,
      pushJobs30d,
      imageJobs30d,
      quotas,
      usageLogs30d,
    ] = await Promise.all([
      prisma.aiInteractionEvent.count({ where: { createdAt: { gte: since30d } } }),
      prisma.aiDecisionAudit.count({ where: { createdAt: { gte: since30d } } }),
      prisma.backgroundJob.count({ where: { createdAt: { gte: since24h } } }),
      prisma.backgroundJob.count({ where: { createdAt: { gte: since30d } } }),
      prisma.order.count({ where: { createdAt: { gte: since30d } } }),
      prisma.buyRequirement.count({ where: { createdAt: { gte: since30d } } }),
      prisma.backgroundJob.count({ where: { jobType: "EMAIL_DELIVERY", createdAt: { gte: since30d } } }),
      prisma.backgroundJob.count({ where: { jobType: "SMS_DELIVERY", createdAt: { gte: since30d } } }),
      prisma.backgroundJob.count({ where: { jobType: "PUSH_NOTIFICATION", createdAt: { gte: since30d } } }),
      prisma.backgroundJob.count({ where: { jobType: "IMAGE_PROCESSING", createdAt: { gte: since30d } } }),
      prisma.usageQuotaConfig.findMany({ orderBy: { resourceType: "asc" } }),
      prisma.platformUsageLog.groupBy({
        by: ["resourceType"],
        where: { createdAt: { gte: since30d } },
        _sum: { units: true, estimatedCostInr: true },
      }),
    ]);

    const quotaMap = new Map(quotas.map((q) => [q.resourceType, q]));
    const estimatedAiUnits30d = (aiEvents30d + aiAudits30d) * 450;
    const totalEstimatedInfraCostInr = Number(
      (
        estimatedAiUnits30d * (quotaMap.get("AI_TOKENS")?.unitCostInr ?? 0.0002) +
        emailJobs30d * (quotaMap.get("EMAIL")?.unitCostInr ?? 0.05) +
        smsJobs30d * (quotaMap.get("SMS")?.unitCostInr ?? 0.18) +
        jobs30d * (quotaMap.get("BACKGROUND_JOB")?.unitCostInr ?? 0.001) +
        storageMb * (quotaMap.get("STORAGE_MB")?.unitCostInr ?? 0.02)
      ).toFixed(2),
    );

    const totalBusinessOps = Math.max(1, orders30d + rfqs30d);
    const costPerOperationInr = Number((totalEstimatedInfraCostInr / totalBusinessOps).toFixed(2));

    // Evaluate quota threshold alerts
    const storageQuota = quotaMap.get("STORAGE_MB");
    if (storageQuota?.isEnabled && storageMb >= (storageQuota.monthlyLimit * storageQuota.alertThresholdPct) / 100) {
      await raiseOperationalAlert({
        alertKey: "COST_STORAGE_THRESHOLD",
        category: "INTEGRATION",
        severity: "HIGH",
        title: `Storage usage (${storageMb} MB) nearing quota (${storageQuota.monthlyLimit} MB)`,
        description: "Uploads storage exceeded alertThresholdPct.",
        drillDownPath: "/admin?tab=backupsExportsCost",
      });
    }

    res.json({
      infrastructure: {
        railwayProviderConfigured: Boolean(process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_PROJECT_ID),
        railwayServiceName: process.env.RAILWAY_SERVICE_NAME || "local-or-custom",
        databaseSizeMb: dbSizeMb,
        storageUploadsMb: storageMb,
        redisMemoryMb,
      },
      volumes30d: {
        aiInteractions: aiEvents30d + aiAudits30d,
        estimatedAiTokens: estimatedAiUnits30d,
        backgroundJobs24h: jobs24h,
        backgroundJobs30d: jobs30d,
        emailDeliveries: emailJobs30d,
        smsDeliveries: smsJobs30d,
        pushDeliveries: pushJobs30d,
        imageProcessingJobs: imageJobs30d,
        ordersCount: orders30d,
        rfqsCount: rfqs30d,
      },
      costEconomics: {
        estimatedMonthlyVariableCostInr: totalEstimatedInfraCostInr,
        costPerBusinessOperationInr: costPerOperationInr,
        trackedLogsByResource: usageLogs30d,
        note: "Variable cost estimates reflect configured unit rates against observed DB/storage/job volumes; Railway fixed plan billing is visible when Railway billing API tokens are provisioned.",
      },
      quotas,
    });
  } catch (err) {
    next(err);
  }
});

router.put("/quotas/:resourceType", requireRole("ADMIN", "SUPER_ADMIN"), async (req, res, next) => {
  try {
    const body = z
      .object({
        dailyLimit: z.number().positive(),
        monthlyLimit: z.number().positive(),
        alertThresholdPct: z.number().min(10).max(100),
        unitCostInr: z.number().min(0),
        isEnabled: z.boolean(),
      })
      .parse(req.body);

    const updated = await prisma.usageQuotaConfig.upsert({
      where: { resourceType: req.params.resourceType },
      update: body,
      create: { resourceType: req.params.resourceType, ...body },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

export default router;
