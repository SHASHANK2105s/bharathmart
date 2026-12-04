import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { canUnlockLead, consumeLeadCredit, getLeadUsageSummary, isLeadUnlocked } from "../utils/leadCredits";

const router = Router();
router.use(requireAuth, requireRole("SELLER"));

export const LEAD_STAGES = [
  "NEW",
  "HIGH_PRIORITY",
  "FOLLOW_UP_REQUIRED",
  "CONTACTED",
  "QUOTATION_SENT",
  "NEGOTIATION",
  "WON",
  "LOST",
  "ARCHIVED",
] as const;

export type CrmStage = (typeof LEAD_STAGES)[number];

function mapCrmStageToLegacyInquiryStatus(stage: CrmStage): "NEW" | "RESPONDED" | "CLOSED" {
  if (stage === "WON" || stage === "LOST" || stage === "ARCHIVED") return "CLOSED";
  if (stage === "NEW" || stage === "HIGH_PRIORITY" || stage === "FOLLOW_UP_REQUIRED") return "NEW";
  return "RESPONDED";
}

function mapCrmStageToLegacyBuyReqStatus(stage: CrmStage): "NEW" | "CONTACTED" | "CONVERTED" {
  if (stage === "WON") return "CONVERTED";
  if (stage === "NEW" || stage === "HIGH_PRIORITY" || stage === "FOLLOW_UP_REQUIRED") return "NEW";
  return "CONTACTED";
}

function scoreLeadWithReasons(params: {
  text: string;
  quantity?: string | null;
  budget?: string | null;
  hasProduct?: boolean;
  deliveryCity?: string | null;
  sellerCity?: string | null;
  hasTargetPrice?: number | null;
}) {
  let score = 42;
  const reasons: string[] = [];
  const lower = params.text.toLowerCase();

  if (params.hasProduct) {
    score += 15;
    reasons.push("Product-specific inquiry (+15)");
  }
  if (params.quantity) {
    score += 12;
    reasons.push(`Quantified order requirement: ${params.quantity} (+12)`);
  }
  if (params.budget || params.hasTargetPrice) {
    score += 12;
    reasons.push("Explicit budget/target price supplied (+12)");
  }
  if (/\b(urgent|immediate|gst|bulk|factory|plant|tender|export|contract)\b/i.test(lower)) {
    score += 11;
    reasons.push("High-intent commercial / urgent keywords (+11)");
  }
  if (params.deliveryCity && params.sellerCity && params.deliveryCity.toLowerCase() === params.sellerCity.toLowerCase()) {
    score += 8;
    reasons.push(`Same-city logistics match (${params.sellerCity}) (+8)`);
  }
  if (params.text.trim().length > 80) {
    score += 5;
    reasons.push("Detailed technical specification (+5)");
  }

  const bounded = Math.min(99, Math.max(15, score));
  const tier = bounded >= 75 ? "HOT" : bounded >= 55 ? "WARM" : "STANDARD";
  return { score: bounded, tier, reasons };
}

router.get("/leads", async (req: AuthedRequest, res, next) => {
  try {
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });

    const [inquiries, sellerCategories, unlockedUsages, leadUsage, templates, crmMeta, activities] = await Promise.all([
      prisma.inquiry.findMany({
        where: { sellerId: sellerProfile.id },
        include: {
          buyer: { select: { id: true, name: true, email: true, buyerProfile: { select: { businessName: true, verificationStatus: true, gstNo: true } } } },
          product: { select: { id: true, name: true, priceFixed: true } },
          quotations: { orderBy: { createdAt: "desc" }, take: 3 },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.product.findMany({
        where: { sellerId: sellerProfile.id },
        select: { categoryId: true },
        distinct: ["categoryId"],
      }),
      prisma.leadCreditUsage.findMany({
        where: { sellerId: sellerProfile.id },
        select: { leadType: true, leadId: true },
      }),
      getLeadUsageSummary(sellerProfile.id, sellerProfile.membershipTier),
      prisma.sellerQuickReplyTemplate.findMany({
        where: { sellerId: sellerProfile.id },
        orderBy: { createdAt: "desc" },
      }),
      prisma.sellerLeadStatus.findMany({
        where: { sellerId: sellerProfile.id },
      }),
      prisma.sellerLeadActivity.findMany({
        where: { sellerId: sellerProfile.id },
        orderBy: { createdAt: "desc" },
        take: 150,
      }),
    ]);

    const unlockedSet = new Set(unlockedUsages.map((u) => `${u.leadType}:${u.leadId}`));
    const metaByBuyReqId = new Map(crmMeta.map((m) => [m.buyRequirementId, m]));
    const activitiesByKey = new Map<string, typeof activities>();
    for (const act of activities) {
      const k = `${act.leadType}:${act.leadId}`;
      if (!activitiesByKey.has(k)) activitiesByKey.set(k, []);
      activitiesByKey.get(k)!.push(act);
    }

    const categoryIds = sellerCategories.map((c) => c.categoryId);
    const buyRequirements = categoryIds.length
      ? await prisma.buyRequirement.findMany({
          where: { categoryId: { in: categoryIds }, status: { not: "DRAFT" } },
          include: {
            category: true,
            buyer: { select: { id: true, name: true, buyerProfile: { select: { businessName: true, verificationStatus: true } } } },
            quotations: { where: { sellerId: sellerProfile.id }, orderBy: { createdAt: "desc" }, take: 3 },
          },
          orderBy: { createdAt: "desc" },
          take: 60,
        })
      : [];

    const now = new Date();
    const inquiryLeadItems = inquiries.map((inq) => {
      const key = `INQUIRY:${inq.id}`;
      const latestActivity = (activitiesByKey.get(key) || [])[0];
      const ai = scoreLeadWithReasons({
        text: inq.message,
        hasProduct: Boolean(inq.productId),
        sellerCity: sellerProfile.city,
      });
      const hasQuoted = inq.quotations.length > 0;
      const hasAcceptedQuote = inq.quotations.some((q) => q.status === "ACCEPTED");
      const hasCounter = inq.quotations.some((q) => q.status === "COUNTERED" || (q.revisionNumber ?? 1) > 1);
      const stage: CrmStage = hasAcceptedQuote
        ? "WON"
        : inq.status === "CLOSED"
        ? "WON"
        : hasCounter
        ? "NEGOTIATION"
        : hasQuoted
        ? "QUOTATION_SENT"
        : inq.status === "RESPONDED"
        ? "CONTACTED"
        : ai.score >= 75
        ? "HIGH_PRIORITY"
        : "NEW";

      return {
        id: inq.id,
        leadType: "INQUIRY" as const,
        buyerUserId: inq.buyerId,
        buyerName: inq.buyer?.buyerProfile?.businessName || inq.name,
        buyerPhone: inq.phone,
        buyerVerified: inq.buyer?.buyerProfile?.verificationStatus === "VERIFIED",
        title: inq.product?.name || "Direct Seller Inquiry",
        description: inq.message,
        productId: inq.product?.id ?? null,
        stage,
        priority: ai.score >= 75 ? "HIGH" : "NORMAL",
        creditConsumed: unlockedSet.has(key),
        leadSource: "DIRECT_INQUIRY",
        aiScore: ai.score,
        aiTier: ai.tier,
        aiReasons: ai.reasons,
        quotationsCount: inq.quotations.length,
        latestQuotationStatus: inq.quotations[0]?.status ?? null,
        activitiesCount: (activitiesByKey.get(key) || []).length,
        lastActivityNote: latestActivity?.note ?? null,
        reminderAt: null as string | null,
        nextActionDate: null as string | null,
        isOverdueReminder: false,
        assignedToName: null as string | null,
        assignedToEmail: null as string | null,
        notes: null as string | null,
        createdAt: inq.createdAt,
      };
    });

    const buyReqLeadItems = buyRequirements.map((br) => {
      const key = `BUY_REQUIREMENT:${br.id}`;
      const meta = metaByBuyReqId.get(br.id);
      const ai = scoreLeadWithReasons({
        text: br.description,
        quantity: br.quantity,
        budget: br.budget,
        hasTargetPrice: br.targetPrice,
        deliveryCity: br.deliveryCity,
        sellerCity: sellerProfile.city,
      });
      const hasQuoted = br.quotations.length > 0;
      const hasAcceptedQuote = br.quotations.some((q) => q.status === "ACCEPTED");
      const defaultStage: CrmStage = hasAcceptedQuote
        ? "WON"
        : hasQuoted
        ? "QUOTATION_SENT"
        : ai.score >= 75
        ? "HIGH_PRIORITY"
        : "NEW";
      const stage = (meta?.stage as CrmStage) || defaultStage;
      const reminderAt = meta?.reminderAt ? meta.reminderAt.toISOString() : null;
      const isOverdue = Boolean(meta?.reminderAt && meta.reminderAt < now && !["WON", "LOST", "ARCHIVED"].includes(stage));

      return {
        id: br.id,
        leadType: "BUY_REQUIREMENT" as const,
        buyerUserId: br.buyerId,
        buyerName: br.buyer?.buyerProfile?.businessName || br.buyer?.name || "B2B Buyer",
        buyerPhone: null as string | null,
        buyerVerified: br.buyer?.buyerProfile?.verificationStatus === "VERIFIED",
        title: `${br.category?.name || "RFQ"} Requirement`,
        description: br.description,
        quantity: br.quantity,
        unitOfMeasurement: br.unitOfMeasurement,
        budget: br.budget,
        targetPrice: br.targetPrice,
        deliveryCity: br.deliveryCity,
        deliveryTimeline: br.deliveryTimeline,
        stage,
        priority: meta?.priority || (ai.score >= 75 ? "HIGH" : "NORMAL"),
        creditConsumed: unlockedSet.has(key),
        leadSource: meta?.leadSource || "RFQ_BROADCAST",
        aiScore: ai.score,
        aiTier: ai.tier,
        aiReasons: ai.reasons,
        quotationsCount: br.quotations.length,
        latestQuotationStatus: br.quotations[0]?.status ?? null,
        activitiesCount: (activitiesByKey.get(key) || []).length,
        lastActivityNote: (activitiesByKey.get(key) || [])[0]?.note ?? meta?.notes ?? null,
        reminderAt,
        nextActionDate: meta?.nextActionDate ? meta.nextActionDate.toISOString() : null,
        isOverdueReminder: isOverdue,
        assignedToName: meta?.assignedToName ?? null,
        assignedToEmail: meta?.assignedToEmail ?? null,
        notes: meta?.notes ?? null,
        createdAt: br.createdAt,
      };
    });

    const allLeads = [...inquiryLeadItems, ...buyReqLeadItems].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );

    const byStage: Record<string, number> = {};
    for (const s of LEAD_STAGES) byStage[s] = 0;
    for (const l of allLeads) byStage[l.stage] = (byStage[l.stage] || 0) + 1;

    const wonCount = byStage.WON || 0;
    const lostCount = byStage.LOST || 0;
    const closedTotal = wonCount + lostCount;
    const conversionRatePercent =
      allLeads.length > 0
        ? Math.round((wonCount / Math.max(1, closedTotal || allLeads.length)) * 100)
        : 0;

    res.json({
      leadUsage,
      leads: allLeads,
      templates,
      analytics: {
        totalLeads: allLeads.length,
        wonCount,
        lostCount,
        overdueReminders: allLeads.filter((l) => l.isOverdueReminder).length,
        activePipelineCount: allLeads.filter((l) => !["WON", "LOST", "ARCHIVED"].includes(l.stage)).length,
        conversionRatePercent,
        byStage,
      },
    });
  } catch (err) {
    next(err);
  }
});

const crmUpdateSchema = z.object({
  stage: z.enum(LEAD_STAGES).optional(),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).optional(),
  nextActionDate: z.coerce.date().nullable().optional(),
  reminderAt: z.coerce.date().nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
  leadSource: z.string().max(80).nullable().optional(),
  assignedToName: z.string().max(120).nullable().optional(),
  assignedToEmail: z.string().email().or(z.literal("")).nullable().optional(),
});

router.patch("/leads/:leadType/:leadId", async (req: AuthedRequest, res, next) => {
  try {
    const leadType = req.params.leadType === "INQUIRY" ? "INQUIRY" : req.params.leadType === "BUY_REQUIREMENT" ? "BUY_REQUIREMENT" : null;
    if (!leadType) return res.status(400).json({ error: "Invalid leadType" });

    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });

    const data = crmUpdateSchema.parse(req.body || {});
    const isEngaging = Boolean(data.stage && !["NEW", "ARCHIVED"].includes(data.stage));
    if (isEngaging && !(await isLeadUnlocked(sellerProfile.id, leadType, req.params.leadId))) {
      const allowed = await canUnlockLead(sellerProfile.id, sellerProfile.membershipTier, leadType, req.params.leadId);
      if (!allowed) {
        return res.status(402).json({
          error: "You've used all the leads included in your plan this month. Upgrade to engage more leads.",
        });
      }
      await consumeLeadCredit(sellerProfile.id, leadType, req.params.leadId);
    }

    if (leadType === "INQUIRY") {
      const inq = await prisma.inquiry.findUnique({ where: { id: req.params.leadId } });
      if (!inq || inq.sellerId !== sellerProfile.id) {
        return res.status(403).json({ error: "Not your inquiry" });
      }
      if (data.stage) {
        await prisma.inquiry.update({
          where: { id: inq.id },
          data: { status: mapCrmStageToLegacyInquiryStatus(data.stage) },
        });
      }
    } else {
      const br = await prisma.buyRequirement.findUnique({ where: { id: req.params.leadId } });
      if (!br) return res.status(404).json({ error: "Buy requirement not found" });

      await prisma.sellerLeadStatus.upsert({
        where: { sellerId_buyRequirementId: { sellerId: sellerProfile.id, buyRequirementId: br.id } },
        update: {
          ...(data.stage ? { stage: data.stage, status: mapCrmStageToLegacyBuyReqStatus(data.stage) } : {}),
          ...(data.priority ? { priority: data.priority } : {}),
          ...(data.nextActionDate !== undefined ? { nextActionDate: data.nextActionDate } : {}),
          ...(data.reminderAt !== undefined ? { reminderAt: data.reminderAt } : {}),
          ...(data.notes !== undefined ? { notes: data.notes } : {}),
          ...(data.leadSource !== undefined ? { leadSource: data.leadSource } : {}),
          ...(data.assignedToName !== undefined ? { assignedToName: data.assignedToName } : {}),
          ...(data.assignedToEmail !== undefined ? { assignedToEmail: data.assignedToEmail || null } : {}),
        },
        create: {
          sellerId: sellerProfile.id,
          buyRequirementId: br.id,
          stage: data.stage || "NEW",
          status: data.stage ? mapCrmStageToLegacyBuyReqStatus(data.stage) : "NEW",
          priority: data.priority || "NORMAL",
          nextActionDate: data.nextActionDate ?? null,
          reminderAt: data.reminderAt ?? null,
          notes: data.notes ?? null,
          leadSource: data.leadSource ?? "RFQ_BROADCAST",
          assignedToName: data.assignedToName ?? null,
          assignedToEmail: data.assignedToEmail || null,
        },
      });
    }

    if (data.stage || data.notes || data.reminderAt) {
      const summaryParts = [
        data.stage ? `Stage moved to ${data.stage}` : null,
        data.reminderAt ? `Reminder set for ${new Date(data.reminderAt).toLocaleString()}` : null,
        data.notes ? `Note: ${data.notes}` : null,
      ].filter(Boolean);
      await prisma.sellerLeadActivity.create({
        data: {
          sellerId: sellerProfile.id,
          leadType,
          leadId: req.params.leadId,
          activityType: data.stage ? "STAGE_CHANGE" : data.reminderAt ? "REMINDER" : "NOTE",
          note: summaryParts.join(" · "),
          actorName: data.assignedToName || sellerProfile.companyName,
        },
      });
    }

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.get("/leads/:leadType/:leadId/activities", async (req: AuthedRequest, res, next) => {
  try {
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });

    const rows = await prisma.sellerLeadActivity.findMany({
      where: {
        sellerId: sellerProfile.id,
        leadType: req.params.leadType === "INQUIRY" ? "INQUIRY" : "BUY_REQUIREMENT",
        leadId: req.params.leadId,
      },
      orderBy: { createdAt: "desc" },
    });
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

const activitySchema = z.object({
  activityType: z.enum(["NOTE", "CALL", "QUOTE", "STAGE_CHANGE", "REMINDER"]).default("NOTE"),
  note: z.string().trim().min(1).max(2000),
  actorName: z.string().max(120).optional(),
});

router.post("/leads/:leadType/:leadId/activities", async (req: AuthedRequest, res, next) => {
  try {
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });
    const data = activitySchema.parse(req.body);

    const created = await prisma.sellerLeadActivity.create({
      data: {
        sellerId: sellerProfile.id,
        leadType: req.params.leadType === "INQUIRY" ? "INQUIRY" : "BUY_REQUIREMENT",
        leadId: req.params.leadId,
        activityType: data.activityType,
        note: data.note,
        actorName: data.actorName || sellerProfile.companyName,
      },
    });
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

router.get("/templates", async (req: AuthedRequest, res, next) => {
  try {
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });
    const list = await prisma.sellerQuickReplyTemplate.findMany({
      where: { sellerId: sellerProfile.id },
      orderBy: { createdAt: "desc" },
    });
    res.json(list);
  } catch (err) {
    next(err);
  }
});

const templateSchema = z.object({
  title: z.string().trim().min(2).max(120),
  body: z.string().trim().min(5).max(3000),
  category: z.string().trim().max(60).optional(),
});

router.post("/templates", async (req: AuthedRequest, res, next) => {
  try {
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });
    const data = templateSchema.parse(req.body);
    const created = await prisma.sellerQuickReplyTemplate.create({
      data: {
        sellerId: sellerProfile.id,
        title: data.title,
        body: data.body,
        category: data.category ?? null,
      },
    });
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

router.delete("/templates/:id", async (req: AuthedRequest, res, next) => {
  try {
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });
    const existing = await prisma.sellerQuickReplyTemplate.findUnique({ where: { id: req.params.id } });
    if (!existing || existing.sellerId !== sellerProfile.id) {
      return res.status(404).json({ error: "Template not found" });
    }
    await prisma.sellerQuickReplyTemplate.delete({ where: { id: existing.id } });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
