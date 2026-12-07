import { Router } from "express";
import crypto from "crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { auditLogger } from "../services/auditLogger.service";
import { requirePermission } from "../utils/rbac";
import { ensureDefaultRetentionRules, runDataRetentionSweep, seedDefaultDataInventory } from "../services/privacyLifecycle.service";

const router = Router();
router.use(requireAuth, requireRole("COMPLIANCE_OFFICER", "SUPPORT_AGENT", "ADMIN", "SUPER_ADMIN"));

function makeCode(prefix: string) {
  return `${prefix}-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
}

const DEFAULT_TAX_CALENDAR = [
  { periodLabel: "2026-12", filingType: "GSTR_1", dueDate: new Date("2027-01-11T18:00:00Z"), notes: "Outward supplies return for marketplace commission invoices." },
  { periodLabel: "2026-12", filingType: "GSTR_8_TCS", dueDate: new Date("2027-01-10T18:00:00Z"), notes: "Section 52 CGST Act 1% TCS monthly statement on net taxable supplies." },
  { periodLabel: "2026-12", filingType: "GSTR_3B", dueDate: new Date("2027-01-20T18:00:00Z"), notes: "Monthly GST summary return & tax remittance." },
  { periodLabel: "FY2026-27 Q3", filingType: "TDS_194O", dueDate: new Date("2027-01-07T18:00:00Z"), notes: "Income Tax Act Section 194-O e-commerce operator TDS review (CA sign-off required)." },
];

async function seedComplianceDefaults() {
  const taxCount = await prisma.taxComplianceTask.count();
  if (taxCount === 0) {
    for (const t of DEFAULT_TAX_CALENDAR) {
      await prisma.taxComplianceTask.create({ data: t });
    }
  }
}

router.get("/overview", requirePermission("compliance.view"), async (_req, res, next) => {
  try {
    await seedComplianceDefaults();
    const in30Days = new Date(Date.now() + 30 * 24 * 3600 * 1000);

    const [
      policies,
      consentCount,
      grievances,
      notices,
      legalDocs,
      taxTasks,
      dsrs,
      retentionRules,
      expiringAuthCerts,
      sellerCertifications,
      unverifiedGstinSellers,
    ] = await Promise.all([
      prisma.legalPolicyVersion.findMany({ orderBy: [{ policyType: "asc" }, { createdAt: "desc" }] }),
      prisma.consentRecord.count(),
      prisma.grievanceRecord.findMany({ orderBy: { createdAt: "desc" }, take: 50 }),
      prisma.regulatoryNotice.findMany({ orderBy: { receivedAt: "desc" }, take: 30 }),
      prisma.legalDocument.findMany({ orderBy: { createdAt: "desc" }, take: 40 }),
      prisma.taxComplianceTask.findMany({ orderBy: { dueDate: "asc" }, take: 30 }),
      prisma.dataSubjectRequest.findMany({ orderBy: { createdAt: "desc" }, take: 50 }),
      prisma.dataRetentionRule.findMany({ orderBy: { entityKey: "asc" } }),
      prisma.productAuthenticityDeclaration.findMany({
        where: { validUntil: { lte: in30Days } },
        include: {
          product: { select: { id: true, name: true } },
          seller: { select: { id: true, companyName: true } },
        },
        take: 30,
      }),
      prisma.sellerCertification.findMany({
        include: { seller: { select: { id: true, companyName: true } } },
        orderBy: { createdAt: "desc" },
        take: 30,
      }),
      prisma.sellerProfile.count({ where: { gstinStatus: { not: "VERIFIED" }, status: "APPROVED" } }),
    ]);

    const activeTerms = policies.find((p) => p.policyType === "TERMS_OF_SERVICE" && p.isActive);
    const activePrivacy = policies.find((p) => p.policyType === "PRIVACY_POLICY" && p.isActive);
    const activeSellerAgreement = policies.find((p) => p.policyType === "SELLER_AGREEMENT" && p.isActive);

    const checklist = [
      {
        framework: "Consumer Protection (E-Commerce) Rules, 2020",
        requirement: "Published Terms & Conditions and Seller Agreement versions",
        evidenceStatus: activeTerms && activeSellerAgreement ? "EVIDENCE_ON_FILE" : "NEEDS_EVIDENCE",
        requiresProfessionalReview: true,
        reviewNote: "Requires qualified Indian legal counsel review of statutory Grievance Officer physical details & marketplace intermediary disclosures.",
      },
      {
        framework: "Digital Personal Data Protection (DPDP) Act, 2023",
        requirement: "Data Principal Access (/api/privacy/my-data), Erasure (/api/privacy/delete-account), Consent Ledger & DSR queue",
        evidenceStatus: activePrivacy && consentCount >= 0 && retentionRules.length > 0 ? "TECHNICAL_CONTROLS_ACTIVE" : "NEEDS_EVIDENCE",
        requiresProfessionalReview: true,
        reviewNote: "Requires Data Protection Officer (DPO) & Indian legal review once DPDP Rules notification timelines take effect.",
      },
      {
        framework: "CGST Act / Section 52 TCS & Income Tax Sec 194-O",
        requirement: "GSTIN format/registry verification, CGST/SGST/IGST invoice engine, and Sec 52 TCS reporting calendar",
        evidenceStatus: unverifiedGstinSellers === 0 ? "TECHNICAL_CONTROLS_ACTIVE" : "ACTION_REQUIRED",
        requiresProfessionalReview: true,
        reviewNote: `Requires qualified Indian Chartered Accountant (CA) sign-off for GSTR-8 TCS, 194-O TDS, E-Way Bill, and IRP e-Invoicing. (${unverifiedGstinSellers} approved seller(s) currently without VERIFIED GSTIN status.)`,
      },
      {
        framework: "IT Rules 2021 / CERT-In Incident & Retention Governance",
        requirement: "Security Incident escalation, audit logging, and grievance SLA tracking",
        evidenceStatus: "TECHNICAL_CONTROLS_ACTIVE",
        requiresProfessionalReview: true,
        reviewNote: "Requires legal/CISO verification of 6-hour CERT-In reporting readiness.",
      },
    ];

    res.json({
      policies,
      consentCount,
      grievances,
      notices,
      legalDocs,
      taxTasks,
      dataSubjectRequests: dsrs,
      retentionRules,
      expiringAuthCerts,
      sellerCertifications,
      unverifiedGstinSellers,
      checklist,
      caAndLegalAdvisory: {
        disclaimer: "Automated platform checks record technical evidence only and do NOT constitute legal certification or statutory compliance.",
        itemsRequiringIndianCaOrLegalReview: checklist.map((c) => ({
          framework: c.framework,
          reviewNote: c.reviewNote,
          evidenceStatus: c.evidenceStatus,
        })),
      },
    });
  } catch (err) {
    next(err);
  }
});

// Policy Versioning
router.post("/policies", requireRole("COMPLIANCE_OFFICER", "SUPER_ADMIN"), requirePermission("compliance.policy.publish"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        policyType: z.enum(["TERMS_OF_SERVICE", "PRIVACY_POLICY", "SELLER_AGREEMENT", "BUYER_POLICY"]),
        version: z.string().trim().min(2).max(40),
        title: z.string().trim().min(3).max(160),
        summary: z.string().trim().min(5).max(500),
        content: z.string().trim().min(20).max(30000),
        effectiveFrom: z.string().datetime().optional(),
        activate: z.boolean().default(true),
      })
      .parse(req.body);

    const created = await prisma.$transaction(async (tx) => {
      if (body.activate) {
        await tx.legalPolicyVersion.updateMany({
          where: { policyType: body.policyType, isActive: true },
          data: { isActive: false },
        });
      }
      return tx.legalPolicyVersion.create({
        data: {
          policyType: body.policyType,
          version: body.version,
          title: body.title,
          summary: body.summary,
          content: body.content,
          effectiveFrom: body.effectiveFrom ? new Date(body.effectiveFrom) : new Date(),
          isActive: body.activate,
          publishedById: req.user!.id,
        },
      });
    });

    await auditLogger.log({
      action: "CONFIG_CHANGED",
      severity: "WARNING",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: `LegalPolicyVersion:${body.policyType}:${body.version}`,
      status: "SUCCESS",
      details: { activate: body.activate },
    });

    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

// V7 Module 2: DPDP Data Inventory (RoPA), Retention Legal Holds & Breach Register
router.get("/data-inventory", requirePermission("compliance.view"), async (_req, res, next) => {
  try {
    await seedDefaultDataInventory();
    const assets = await prisma.dataInventoryAsset.findMany({ orderBy: { assetKey: "asc" } });
    res.json(assets);
  } catch (err) {
    next(err);
  }
});

router.post("/data-inventory", requireRole("COMPLIANCE_OFFICER", "SUPER_ADMIN"), requirePermission("compliance.policy.publish"), async (req, res, next) => {
  try {
    const body = z
      .object({
        assetKey: z.string().trim().min(3).max(80),
        dataCategory: z.string().trim().min(3).max(160),
        personalDataFields: z.array(z.string().trim()).min(1),
        purpose: z.string().trim().min(5).max(500),
        lawfulBasis: z.string().trim().min(3).max(200),
        dataSource: z.string().trim().min(2).max(200),
        storageLocation: z.string().trim().min(2).max(200),
        processingService: z.string().trim().min(2).max(200),
        thirdPartyProcessors: z.array(z.string().trim()).default([]),
        retentionDays: z.number().int().min(1).max(3650),
        taxLegalHoldRequired: z.boolean().default(false),
        accessRoles: z.array(z.string().trim()).default([]),
        deletionProcedure: z.string().trim().min(5).max(500),
      })
      .parse(req.body);

    const created = await prisma.dataInventoryAsset.upsert({
      where: { assetKey: body.assetKey },
      update: { ...body, lastReviewedAt: new Date() },
      create: { ...body, lastReviewedAt: new Date() },
    });
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

router.get("/retention-overview", requirePermission("compliance.view"), async (_req, res, next) => {
  try {
    await ensureDefaultRetentionRules();
    const [rules, logs] = await Promise.all([
      prisma.dataRetentionRule.findMany({ orderBy: { entityKey: "asc" } }),
      prisma.dataHoldAndDeletionLog.findMany({ orderBy: { createdAt: "desc" }, take: 50 }),
    ]);
    res.json({ rules, logs });
  } catch (err) {
    next(err);
  }
});

router.post("/retention/:entityKey/legal-hold", requireRole("COMPLIANCE_OFFICER", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        holdUntil: z.string().datetime().nullable(),
        reason: z.string().trim().min(3).max(500),
      })
      .parse(req.body);

    const updated = await prisma.dataRetentionRule.update({
      where: { entityKey: req.params.entityKey },
      data: { legalHoldUntil: body.holdUntil ? new Date(body.holdUntil) : null, updatedById: req.user!.id },
    });
    await prisma.dataHoldAndDeletionLog.create({
      data: {
        targetType: req.params.entityKey,
        ruleKey: req.params.entityKey,
        action: body.holdUntil ? "LEGAL_HOLD_PLACED" : "LEGAL_HOLD_RELEASED",
        recordsAffected: 0,
        reason: body.reason,
        legalHoldActive: Boolean(body.holdUntil),
        executedById: req.user!.id,
      },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.post("/retention/run", requireRole("COMPLIANCE_OFFICER", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const result = await runDataRetentionSweep({
      dryRun: Boolean(req.body?.dryRun),
      actorId: req.user!.id,
      actorRole: req.user!.role,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.get("/breaches", requirePermission("compliance.view"), async (_req, res, next) => {
  try {
    const breaches = await prisma.dataBreachRecord.findMany({ orderBy: { createdAt: "desc" }, take: 50 });
    res.json(breaches);
  } catch (err) {
    next(err);
  }
});

router.post("/breaches", requireRole("COMPLIANCE_OFFICER", "SECURITY_OFFICER", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        title: z.string().trim().min(3).max(200),
        severity: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).default("HIGH"),
        affectedDataTypes: z.array(z.string().trim()).min(1),
        estimatedAffectedUsers: z.number().int().nonnegative().default(0),
        affectedUserIds: z.array(z.string()).default([]),
        containmentSummary: z.string().trim().max(2000).optional(),
        harmAssessment: z.string().trim().max(2000).optional(),
      })
      .parse(req.body);

    const now = Date.now();
    const breach = await prisma.dataBreachRecord.create({
      data: {
        breachNumber: makeCode("BRCH"),
        title: body.title,
        severity: body.severity,
        affectedDataTypes: body.affectedDataTypes,
        estimatedAffectedUsers: body.estimatedAffectedUsers,
        affectedUserIds: body.affectedUserIds,
        containmentSummary: body.containmentSummary ?? null,
        harmAssessment: body.harmAssessment ?? null,
        // Indian CERT-In 6-hour cyber incident reporting + DPDP 72-hour Data Protection Board notification window
        certInDueAt: new Date(now + 6 * 3600 * 1000),
        dpbDueAt: new Date(now + 72 * 3600 * 1000),
        ownerId: req.user!.id,
      },
    });
    await auditLogger.log({
      action: "SECURITY_ALERT",
      severity: "CRITICAL",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: `DataBreachRecord:${breach.breachNumber}`,
      status: "SUCCESS",
      details: { title: breach.title, estimatedAffectedUsers: breach.estimatedAffectedUsers },
    });
    res.status(201).json(breach);
  } catch (err) {
    next(err);
  }
});

router.patch("/breaches/:id", requireRole("COMPLIANCE_OFFICER", "SECURITY_OFFICER", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        status: z.enum(["DETECTED", "CONTAINED", "ASSESSING", "NOTIFIED_CERT_IN", "NOTIFIED_DPB", "CLOSED"]).optional(),
        containmentSummary: z.string().trim().max(2000).optional(),
        harmAssessment: z.string().trim().max(2000).optional(),
        correctiveActions: z.string().trim().max(2000).optional(),
        markCertInNotified: z.boolean().optional(),
        markDpbNotified: z.boolean().optional(),
        markUsersNotified: z.boolean().optional(),
      })
      .parse(req.body);

    if (body.status === "CLOSED" && req.user!.role !== "SUPER_ADMIN" && req.user!.role !== "COMPLIANCE_OFFICER") {
      return res.status(403).json({ error: "Only Compliance Officer or Super Admin can approve breach closure." });
    }

    const updated = await prisma.dataBreachRecord.update({
      where: { id: req.params.id },
      data: {
        ...(body.status ? { status: body.status } : {}),
        ...(body.containmentSummary !== undefined ? { containmentSummary: body.containmentSummary } : {}),
        ...(body.harmAssessment !== undefined ? { harmAssessment: body.harmAssessment } : {}),
        ...(body.correctiveActions !== undefined ? { correctiveActions: body.correctiveActions } : {}),
        ...(body.markCertInNotified ? { certInNotifiedAt: new Date() } : {}),
        ...(body.markDpbNotified ? { dpbNotifiedAt: new Date() } : {}),
        ...(body.markUsersNotified ? { usersNotifiedAt: new Date() } : {}),
        ...(body.status === "CLOSED" ? { closedById: req.user!.id, closedAt: new Date() } : {}),
      },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.get("/consents", requirePermission("compliance.view"), async (_req, res, next) => {
  try {
    const consents = await prisma.consentRecord.findMany({
      include: { user: { select: { id: true, name: true, email: true, role: true } } },
      orderBy: { updatedAt: "desc" },
      take: 100,
    });
    res.json(consents);
  } catch (err) {
    next(err);
  }
});

// Grievances
router.post("/grievances", requirePermission("compliance.grievance.manage"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        complainantUserId: z.string().optional(),
        complainantEmail: z.string().email(),
        category: z.enum(["CONSUMER_COMPLAINT", "SELLER_DISPUTE", "IP_TAKEDOWN", "DATA_PRIVACY", "BILLING_GST", "OTHER"]),
        subject: z.string().trim().min(3).max(180),
        description: z.string().trim().min(10).max(3000),
        priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).default("MEDIUM"),
        slaHours: z.number().int().min(4).max(720).default(48),
      })
      .parse(req.body);

    const created = await prisma.grievanceRecord.create({
      data: {
        grievanceNumber: makeCode("GRV"),
        complainantUserId: body.complainantUserId ?? null,
        complainantEmail: body.complainantEmail,
        category: body.category,
        subject: body.subject,
        description: body.description,
        priority: body.priority,
        status: "OPEN",
        slaDueAt: new Date(Date.now() + body.slaHours * 3600 * 1000),
      },
    });
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

// V7 Module 2: DPDP Data Inventory (RoPA), Retention Legal Holds & Breach Register
router.get("/data-inventory", requirePermission("compliance.view"), async (_req, res, next) => {
  try {
    await seedDefaultDataInventory();
    const assets = await prisma.dataInventoryAsset.findMany({ orderBy: { assetKey: "asc" } });
    res.json(assets);
  } catch (err) {
    next(err);
  }
});

router.post("/data-inventory", requireRole("COMPLIANCE_OFFICER", "SUPER_ADMIN"), requirePermission("compliance.policy.publish"), async (req, res, next) => {
  try {
    const body = z
      .object({
        assetKey: z.string().trim().min(3).max(80),
        dataCategory: z.string().trim().min(3).max(160),
        personalDataFields: z.array(z.string().trim()).min(1),
        purpose: z.string().trim().min(5).max(500),
        lawfulBasis: z.string().trim().min(3).max(200),
        dataSource: z.string().trim().min(2).max(200),
        storageLocation: z.string().trim().min(2).max(200),
        processingService: z.string().trim().min(2).max(200),
        thirdPartyProcessors: z.array(z.string().trim()).default([]),
        retentionDays: z.number().int().min(1).max(3650),
        taxLegalHoldRequired: z.boolean().default(false),
        accessRoles: z.array(z.string().trim()).default([]),
        deletionProcedure: z.string().trim().min(5).max(500),
      })
      .parse(req.body);

    const created = await prisma.dataInventoryAsset.upsert({
      where: { assetKey: body.assetKey },
      update: { ...body, lastReviewedAt: new Date() },
      create: { ...body, lastReviewedAt: new Date() },
    });
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

router.get("/retention-overview", requirePermission("compliance.view"), async (_req, res, next) => {
  try {
    await ensureDefaultRetentionRules();
    const [rules, logs] = await Promise.all([
      prisma.dataRetentionRule.findMany({ orderBy: { entityKey: "asc" } }),
      prisma.dataHoldAndDeletionLog.findMany({ orderBy: { createdAt: "desc" }, take: 50 }),
    ]);
    res.json({ rules, logs });
  } catch (err) {
    next(err);
  }
});

router.post("/retention/:entityKey/legal-hold", requireRole("COMPLIANCE_OFFICER", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        holdUntil: z.string().datetime().nullable(),
        reason: z.string().trim().min(3).max(500),
      })
      .parse(req.body);

    const updated = await prisma.dataRetentionRule.update({
      where: { entityKey: req.params.entityKey },
      data: { legalHoldUntil: body.holdUntil ? new Date(body.holdUntil) : null, updatedById: req.user!.id },
    });
    await prisma.dataHoldAndDeletionLog.create({
      data: {
        targetType: req.params.entityKey,
        ruleKey: req.params.entityKey,
        action: body.holdUntil ? "LEGAL_HOLD_PLACED" : "LEGAL_HOLD_RELEASED",
        recordsAffected: 0,
        reason: body.reason,
        legalHoldActive: Boolean(body.holdUntil),
        executedById: req.user!.id,
      },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.post("/retention/run", requireRole("COMPLIANCE_OFFICER", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const result = await runDataRetentionSweep({
      dryRun: Boolean(req.body?.dryRun),
      actorId: req.user!.id,
      actorRole: req.user!.role,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.get("/breaches", requirePermission("compliance.view"), async (_req, res, next) => {
  try {
    const breaches = await prisma.dataBreachRecord.findMany({ orderBy: { createdAt: "desc" }, take: 50 });
    res.json(breaches);
  } catch (err) {
    next(err);
  }
});

router.post("/breaches", requireRole("COMPLIANCE_OFFICER", "SECURITY_OFFICER", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        title: z.string().trim().min(3).max(200),
        severity: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).default("HIGH"),
        affectedDataTypes: z.array(z.string().trim()).min(1),
        estimatedAffectedUsers: z.number().int().nonnegative().default(0),
        affectedUserIds: z.array(z.string()).default([]),
        containmentSummary: z.string().trim().max(2000).optional(),
        harmAssessment: z.string().trim().max(2000).optional(),
      })
      .parse(req.body);

    const now = Date.now();
    const breach = await prisma.dataBreachRecord.create({
      data: {
        breachNumber: makeCode("BRCH"),
        title: body.title,
        severity: body.severity,
        affectedDataTypes: body.affectedDataTypes,
        estimatedAffectedUsers: body.estimatedAffectedUsers,
        affectedUserIds: body.affectedUserIds,
        containmentSummary: body.containmentSummary ?? null,
        harmAssessment: body.harmAssessment ?? null,
        // Indian CERT-In 6-hour cyber incident reporting + DPDP 72-hour Data Protection Board notification window
        certInDueAt: new Date(now + 6 * 3600 * 1000),
        dpbDueAt: new Date(now + 72 * 3600 * 1000),
        ownerId: req.user!.id,
      },
    });
    await auditLogger.log({
      action: "SECURITY_ALERT",
      severity: "CRITICAL",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: `DataBreachRecord:${breach.breachNumber}`,
      status: "SUCCESS",
      details: { title: breach.title, estimatedAffectedUsers: breach.estimatedAffectedUsers },
    });
    res.status(201).json(breach);
  } catch (err) {
    next(err);
  }
});

router.patch("/breaches/:id", requireRole("COMPLIANCE_OFFICER", "SECURITY_OFFICER", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        status: z.enum(["DETECTED", "CONTAINED", "ASSESSING", "NOTIFIED_CERT_IN", "NOTIFIED_DPB", "CLOSED"]).optional(),
        containmentSummary: z.string().trim().max(2000).optional(),
        harmAssessment: z.string().trim().max(2000).optional(),
        correctiveActions: z.string().trim().max(2000).optional(),
        markCertInNotified: z.boolean().optional(),
        markDpbNotified: z.boolean().optional(),
        markUsersNotified: z.boolean().optional(),
      })
      .parse(req.body);

    if (body.status === "CLOSED" && req.user!.role !== "SUPER_ADMIN" && req.user!.role !== "COMPLIANCE_OFFICER") {
      return res.status(403).json({ error: "Only Compliance Officer or Super Admin can approve breach closure." });
    }

    const updated = await prisma.dataBreachRecord.update({
      where: { id: req.params.id },
      data: {
        ...(body.status ? { status: body.status } : {}),
        ...(body.containmentSummary !== undefined ? { containmentSummary: body.containmentSummary } : {}),
        ...(body.harmAssessment !== undefined ? { harmAssessment: body.harmAssessment } : {}),
        ...(body.correctiveActions !== undefined ? { correctiveActions: body.correctiveActions } : {}),
        ...(body.markCertInNotified ? { certInNotifiedAt: new Date() } : {}),
        ...(body.markDpbNotified ? { dpbNotifiedAt: new Date() } : {}),
        ...(body.markUsersNotified ? { usersNotifiedAt: new Date() } : {}),
        ...(body.status === "CLOSED" ? { closedById: req.user!.id, closedAt: new Date() } : {}),
      },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.patch("/grievances/:id", requirePermission("compliance.grievance.manage"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        status: z.enum(["OPEN", "ASSIGNED", "INVESTIGATING", "RESOLVED", "ESCALATED"]).optional(),
        assignedOfficerId: z.string().nullable().optional(),
        resolutionNote: z.string().trim().max(2000).optional(),
      })
      .parse(req.body);

    const updated = await prisma.grievanceRecord.update({
      where: { id: req.params.id },
      data: {
        ...(body.status ? { status: body.status } : {}),
        ...(body.assignedOfficerId !== undefined ? { assignedOfficerId: body.assignedOfficerId } : {}),
        ...(body.resolutionNote !== undefined ? { resolutionNote: body.resolutionNote } : {}),
        ...(body.status === "RESOLVED" ? { resolvedAt: new Date() } : {}),
      },
    });
    await auditLogger.log({
      action: "ADMIN_ACTION",
      severity: "INFO",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: `GrievanceRecord:${updated.grievanceNumber}`,
      status: "SUCCESS",
      details: body,
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// Regulatory Notices & Legal Document Repository
router.post("/notices", requireRole("COMPLIANCE_OFFICER", "SUPER_ADMIN"), requirePermission("compliance.view"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        authority: z.enum(["CCPA", "GSTN", "CERT_IN", "MEITY", "RBI", "OTHER"]),
        subject: z.string().trim().min(3).max(200),
        category: z.string().trim().min(2).max(80),
        receivedAt: z.string().datetime().optional(),
        dueDate: z.string().datetime().optional(),
        documentUrl: z.string().trim().optional(),
      })
      .parse(req.body);

    const created = await prisma.regulatoryNotice.create({
      data: {
        noticeNumber: makeCode("REG"),
        authority: body.authority,
        subject: body.subject,
        category: body.category,
        receivedAt: body.receivedAt ? new Date(body.receivedAt) : new Date(),
        dueDate: body.dueDate ? new Date(body.dueDate) : null,
        documentUrl: body.documentUrl ?? null,
        assignedToId: req.user!.id,
      },
    });
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

// V7 Module 2: DPDP Data Inventory (RoPA), Retention Legal Holds & Breach Register
router.get("/data-inventory", requirePermission("compliance.view"), async (_req, res, next) => {
  try {
    await seedDefaultDataInventory();
    const assets = await prisma.dataInventoryAsset.findMany({ orderBy: { assetKey: "asc" } });
    res.json(assets);
  } catch (err) {
    next(err);
  }
});

router.post("/data-inventory", requireRole("COMPLIANCE_OFFICER", "SUPER_ADMIN"), requirePermission("compliance.policy.publish"), async (req, res, next) => {
  try {
    const body = z
      .object({
        assetKey: z.string().trim().min(3).max(80),
        dataCategory: z.string().trim().min(3).max(160),
        personalDataFields: z.array(z.string().trim()).min(1),
        purpose: z.string().trim().min(5).max(500),
        lawfulBasis: z.string().trim().min(3).max(200),
        dataSource: z.string().trim().min(2).max(200),
        storageLocation: z.string().trim().min(2).max(200),
        processingService: z.string().trim().min(2).max(200),
        thirdPartyProcessors: z.array(z.string().trim()).default([]),
        retentionDays: z.number().int().min(1).max(3650),
        taxLegalHoldRequired: z.boolean().default(false),
        accessRoles: z.array(z.string().trim()).default([]),
        deletionProcedure: z.string().trim().min(5).max(500),
      })
      .parse(req.body);

    const created = await prisma.dataInventoryAsset.upsert({
      where: { assetKey: body.assetKey },
      update: { ...body, lastReviewedAt: new Date() },
      create: { ...body, lastReviewedAt: new Date() },
    });
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

router.get("/retention-overview", requirePermission("compliance.view"), async (_req, res, next) => {
  try {
    await ensureDefaultRetentionRules();
    const [rules, logs] = await Promise.all([
      prisma.dataRetentionRule.findMany({ orderBy: { entityKey: "asc" } }),
      prisma.dataHoldAndDeletionLog.findMany({ orderBy: { createdAt: "desc" }, take: 50 }),
    ]);
    res.json({ rules, logs });
  } catch (err) {
    next(err);
  }
});

router.post("/retention/:entityKey/legal-hold", requireRole("COMPLIANCE_OFFICER", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        holdUntil: z.string().datetime().nullable(),
        reason: z.string().trim().min(3).max(500),
      })
      .parse(req.body);

    const updated = await prisma.dataRetentionRule.update({
      where: { entityKey: req.params.entityKey },
      data: { legalHoldUntil: body.holdUntil ? new Date(body.holdUntil) : null, updatedById: req.user!.id },
    });
    await prisma.dataHoldAndDeletionLog.create({
      data: {
        targetType: req.params.entityKey,
        ruleKey: req.params.entityKey,
        action: body.holdUntil ? "LEGAL_HOLD_PLACED" : "LEGAL_HOLD_RELEASED",
        recordsAffected: 0,
        reason: body.reason,
        legalHoldActive: Boolean(body.holdUntil),
        executedById: req.user!.id,
      },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.post("/retention/run", requireRole("COMPLIANCE_OFFICER", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const result = await runDataRetentionSweep({
      dryRun: Boolean(req.body?.dryRun),
      actorId: req.user!.id,
      actorRole: req.user!.role,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.get("/breaches", requirePermission("compliance.view"), async (_req, res, next) => {
  try {
    const breaches = await prisma.dataBreachRecord.findMany({ orderBy: { createdAt: "desc" }, take: 50 });
    res.json(breaches);
  } catch (err) {
    next(err);
  }
});

router.post("/breaches", requireRole("COMPLIANCE_OFFICER", "SECURITY_OFFICER", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        title: z.string().trim().min(3).max(200),
        severity: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).default("HIGH"),
        affectedDataTypes: z.array(z.string().trim()).min(1),
        estimatedAffectedUsers: z.number().int().nonnegative().default(0),
        affectedUserIds: z.array(z.string()).default([]),
        containmentSummary: z.string().trim().max(2000).optional(),
        harmAssessment: z.string().trim().max(2000).optional(),
      })
      .parse(req.body);

    const now = Date.now();
    const breach = await prisma.dataBreachRecord.create({
      data: {
        breachNumber: makeCode("BRCH"),
        title: body.title,
        severity: body.severity,
        affectedDataTypes: body.affectedDataTypes,
        estimatedAffectedUsers: body.estimatedAffectedUsers,
        affectedUserIds: body.affectedUserIds,
        containmentSummary: body.containmentSummary ?? null,
        harmAssessment: body.harmAssessment ?? null,
        // Indian CERT-In 6-hour cyber incident reporting + DPDP 72-hour Data Protection Board notification window
        certInDueAt: new Date(now + 6 * 3600 * 1000),
        dpbDueAt: new Date(now + 72 * 3600 * 1000),
        ownerId: req.user!.id,
      },
    });
    await auditLogger.log({
      action: "SECURITY_ALERT",
      severity: "CRITICAL",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: `DataBreachRecord:${breach.breachNumber}`,
      status: "SUCCESS",
      details: { title: breach.title, estimatedAffectedUsers: breach.estimatedAffectedUsers },
    });
    res.status(201).json(breach);
  } catch (err) {
    next(err);
  }
});

router.patch("/breaches/:id", requireRole("COMPLIANCE_OFFICER", "SECURITY_OFFICER", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        status: z.enum(["DETECTED", "CONTAINED", "ASSESSING", "NOTIFIED_CERT_IN", "NOTIFIED_DPB", "CLOSED"]).optional(),
        containmentSummary: z.string().trim().max(2000).optional(),
        harmAssessment: z.string().trim().max(2000).optional(),
        correctiveActions: z.string().trim().max(2000).optional(),
        markCertInNotified: z.boolean().optional(),
        markDpbNotified: z.boolean().optional(),
        markUsersNotified: z.boolean().optional(),
      })
      .parse(req.body);

    if (body.status === "CLOSED" && req.user!.role !== "SUPER_ADMIN" && req.user!.role !== "COMPLIANCE_OFFICER") {
      return res.status(403).json({ error: "Only Compliance Officer or Super Admin can approve breach closure." });
    }

    const updated = await prisma.dataBreachRecord.update({
      where: { id: req.params.id },
      data: {
        ...(body.status ? { status: body.status } : {}),
        ...(body.containmentSummary !== undefined ? { containmentSummary: body.containmentSummary } : {}),
        ...(body.harmAssessment !== undefined ? { harmAssessment: body.harmAssessment } : {}),
        ...(body.correctiveActions !== undefined ? { correctiveActions: body.correctiveActions } : {}),
        ...(body.markCertInNotified ? { certInNotifiedAt: new Date() } : {}),
        ...(body.markDpbNotified ? { dpbNotifiedAt: new Date() } : {}),
        ...(body.markUsersNotified ? { usersNotifiedAt: new Date() } : {}),
        ...(body.status === "CLOSED" ? { closedById: req.user!.id, closedAt: new Date() } : {}),
      },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.patch("/notices/:id", requireRole("COMPLIANCE_OFFICER", "SUPER_ADMIN"), requirePermission("compliance.view"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        status: z.enum(["OPEN", "IN_REVIEW", "RESPONDED", "CLOSED"]),
        responseSummary: z.string().trim().max(2000).optional(),
      })
      .parse(req.body);
    const updated = await prisma.regulatoryNotice.update({
      where: { id: req.params.id },
      data: {
        status: body.status,
        ...(body.responseSummary !== undefined ? { responseSummary: body.responseSummary } : {}),
      },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.post("/documents", requireRole("COMPLIANCE_OFFICER", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        title: z.string().trim().min(3).max(160),
        docType: z.enum(["AGREEMENT", "POLICY", "STATUTORY_FILING", "DPO_RECORD", "TAX_CERTIFICATE", "SOP"]),
        version: z.string().trim().default("1.0"),
        fileUrl: z.string().trim().optional(),
        validUntil: z.string().datetime().optional(),
        notes: z.string().trim().max(1000).optional(),
      })
      .parse(req.body);

    const doc = await prisma.legalDocument.create({
      data: {
        title: body.title,
        docType: body.docType,
        version: body.version,
        fileUrl: body.fileUrl ?? null,
        validUntil: body.validUntil ? new Date(body.validUntil) : null,
        notes: body.notes ?? null,
        ownerId: req.user!.id,
      },
    });
    res.status(201).json(doc);
  } catch (err) {
    next(err);
  }
});

// Tax Calendar Updates
router.patch("/tax-tasks/:id", requireRole("COMPLIANCE_OFFICER", "FINANCE_ADMIN", "FINANCE_OFFICER", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        status: z.enum(["UPCOMING", "IN_PROGRESS", "FILED", "OVERDUE"]),
        referenceNumber: z.string().trim().max(120).optional(),
        notes: z.string().trim().max(500).optional(),
      })
      .parse(req.body);

    const updated = await prisma.taxComplianceTask.update({
      where: { id: req.params.id },
      data: {
        status: body.status,
        referenceNumber: body.referenceNumber ?? undefined,
        notes: body.notes ?? undefined,
        ...(body.status === "FILED" ? { filedAt: new Date() } : {}),
      },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// DPDP Data Subject Requests (Access / Correction / Erasure)
router.post("/dsr", requirePermission("compliance.dsr.manage"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        userId: z.string().min(1),
        requestType: z.enum(["ACCESS", "CORRECTION", "ERASURE"]),
        notes: z.string().trim().max(1000).optional(),
      })
      .parse(req.body);

    const created = await prisma.dataSubjectRequest.create({
      data: {
        requestNumber: makeCode("DSR"),
        userId: body.userId,
        requestType: body.requestType,
        slaDueAt: new Date(Date.now() + 7 * 24 * 3600 * 1000),
        assignedToId: req.user!.id,
        notes: body.notes ?? null,
      },
    });
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

// V7 Module 2: DPDP Data Inventory (RoPA), Retention Legal Holds & Breach Register
router.get("/data-inventory", requirePermission("compliance.view"), async (_req, res, next) => {
  try {
    await seedDefaultDataInventory();
    const assets = await prisma.dataInventoryAsset.findMany({ orderBy: { assetKey: "asc" } });
    res.json(assets);
  } catch (err) {
    next(err);
  }
});

router.post("/data-inventory", requireRole("COMPLIANCE_OFFICER", "SUPER_ADMIN"), requirePermission("compliance.policy.publish"), async (req, res, next) => {
  try {
    const body = z
      .object({
        assetKey: z.string().trim().min(3).max(80),
        dataCategory: z.string().trim().min(3).max(160),
        personalDataFields: z.array(z.string().trim()).min(1),
        purpose: z.string().trim().min(5).max(500),
        lawfulBasis: z.string().trim().min(3).max(200),
        dataSource: z.string().trim().min(2).max(200),
        storageLocation: z.string().trim().min(2).max(200),
        processingService: z.string().trim().min(2).max(200),
        thirdPartyProcessors: z.array(z.string().trim()).default([]),
        retentionDays: z.number().int().min(1).max(3650),
        taxLegalHoldRequired: z.boolean().default(false),
        accessRoles: z.array(z.string().trim()).default([]),
        deletionProcedure: z.string().trim().min(5).max(500),
      })
      .parse(req.body);

    const created = await prisma.dataInventoryAsset.upsert({
      where: { assetKey: body.assetKey },
      update: { ...body, lastReviewedAt: new Date() },
      create: { ...body, lastReviewedAt: new Date() },
    });
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

router.get("/retention-overview", requirePermission("compliance.view"), async (_req, res, next) => {
  try {
    await ensureDefaultRetentionRules();
    const [rules, logs] = await Promise.all([
      prisma.dataRetentionRule.findMany({ orderBy: { entityKey: "asc" } }),
      prisma.dataHoldAndDeletionLog.findMany({ orderBy: { createdAt: "desc" }, take: 50 }),
    ]);
    res.json({ rules, logs });
  } catch (err) {
    next(err);
  }
});

router.post("/retention/:entityKey/legal-hold", requireRole("COMPLIANCE_OFFICER", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        holdUntil: z.string().datetime().nullable(),
        reason: z.string().trim().min(3).max(500),
      })
      .parse(req.body);

    const updated = await prisma.dataRetentionRule.update({
      where: { entityKey: req.params.entityKey },
      data: { legalHoldUntil: body.holdUntil ? new Date(body.holdUntil) : null, updatedById: req.user!.id },
    });
    await prisma.dataHoldAndDeletionLog.create({
      data: {
        targetType: req.params.entityKey,
        ruleKey: req.params.entityKey,
        action: body.holdUntil ? "LEGAL_HOLD_PLACED" : "LEGAL_HOLD_RELEASED",
        recordsAffected: 0,
        reason: body.reason,
        legalHoldActive: Boolean(body.holdUntil),
        executedById: req.user!.id,
      },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.post("/retention/run", requireRole("COMPLIANCE_OFFICER", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const result = await runDataRetentionSweep({
      dryRun: Boolean(req.body?.dryRun),
      actorId: req.user!.id,
      actorRole: req.user!.role,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.get("/breaches", requirePermission("compliance.view"), async (_req, res, next) => {
  try {
    const breaches = await prisma.dataBreachRecord.findMany({ orderBy: { createdAt: "desc" }, take: 50 });
    res.json(breaches);
  } catch (err) {
    next(err);
  }
});

router.post("/breaches", requireRole("COMPLIANCE_OFFICER", "SECURITY_OFFICER", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        title: z.string().trim().min(3).max(200),
        severity: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).default("HIGH"),
        affectedDataTypes: z.array(z.string().trim()).min(1),
        estimatedAffectedUsers: z.number().int().nonnegative().default(0),
        affectedUserIds: z.array(z.string()).default([]),
        containmentSummary: z.string().trim().max(2000).optional(),
        harmAssessment: z.string().trim().max(2000).optional(),
      })
      .parse(req.body);

    const now = Date.now();
    const breach = await prisma.dataBreachRecord.create({
      data: {
        breachNumber: makeCode("BRCH"),
        title: body.title,
        severity: body.severity,
        affectedDataTypes: body.affectedDataTypes,
        estimatedAffectedUsers: body.estimatedAffectedUsers,
        affectedUserIds: body.affectedUserIds,
        containmentSummary: body.containmentSummary ?? null,
        harmAssessment: body.harmAssessment ?? null,
        // Indian CERT-In 6-hour cyber incident reporting + DPDP 72-hour Data Protection Board notification window
        certInDueAt: new Date(now + 6 * 3600 * 1000),
        dpbDueAt: new Date(now + 72 * 3600 * 1000),
        ownerId: req.user!.id,
      },
    });
    await auditLogger.log({
      action: "SECURITY_ALERT",
      severity: "CRITICAL",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: `DataBreachRecord:${breach.breachNumber}`,
      status: "SUCCESS",
      details: { title: breach.title, estimatedAffectedUsers: breach.estimatedAffectedUsers },
    });
    res.status(201).json(breach);
  } catch (err) {
    next(err);
  }
});

router.patch("/breaches/:id", requireRole("COMPLIANCE_OFFICER", "SECURITY_OFFICER", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        status: z.enum(["DETECTED", "CONTAINED", "ASSESSING", "NOTIFIED_CERT_IN", "NOTIFIED_DPB", "CLOSED"]).optional(),
        containmentSummary: z.string().trim().max(2000).optional(),
        harmAssessment: z.string().trim().max(2000).optional(),
        correctiveActions: z.string().trim().max(2000).optional(),
        markCertInNotified: z.boolean().optional(),
        markDpbNotified: z.boolean().optional(),
        markUsersNotified: z.boolean().optional(),
      })
      .parse(req.body);

    if (body.status === "CLOSED" && req.user!.role !== "SUPER_ADMIN" && req.user!.role !== "COMPLIANCE_OFFICER") {
      return res.status(403).json({ error: "Only Compliance Officer or Super Admin can approve breach closure." });
    }

    const updated = await prisma.dataBreachRecord.update({
      where: { id: req.params.id },
      data: {
        ...(body.status ? { status: body.status } : {}),
        ...(body.containmentSummary !== undefined ? { containmentSummary: body.containmentSummary } : {}),
        ...(body.harmAssessment !== undefined ? { harmAssessment: body.harmAssessment } : {}),
        ...(body.correctiveActions !== undefined ? { correctiveActions: body.correctiveActions } : {}),
        ...(body.markCertInNotified ? { certInNotifiedAt: new Date() } : {}),
        ...(body.markDpbNotified ? { dpbNotifiedAt: new Date() } : {}),
        ...(body.markUsersNotified ? { usersNotifiedAt: new Date() } : {}),
        ...(body.status === "CLOSED" ? { closedById: req.user!.id, closedAt: new Date() } : {}),
      },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.patch("/dsr/:id", requireRole("COMPLIANCE_OFFICER", "SUPER_ADMIN"), requirePermission("compliance.dsr.manage"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        status: z.enum(["PENDING", "IN_PROGRESS", "COMPLETED", "REJECTED"]),
        notes: z.string().trim().max(1000).optional(),
      })
      .parse(req.body);

    const updated = await prisma.dataSubjectRequest.update({
      where: { id: req.params.id },
      data: {
        status: body.status,
        notes: body.notes ?? undefined,
        ...(body.status === "COMPLETED" ? { completedAt: new Date() } : {}),
      },
    });

    await auditLogger.log({
      action: "ADMIN_ACTION",
      severity: "INFO",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: `DataSubjectRequest:${updated.requestNumber}`,
      status: "SUCCESS",
      details: body as Record<string, any>,
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// Compliance Evidence Export
router.get("/evidence-export", requirePermission("compliance.export"), async (_req, res, next) => {
  try {
    const [policies, consentSummary, grievances, notices, taxTasks, dsrs, retentionRules] = await Promise.all([
      prisma.legalPolicyVersion.findMany({ orderBy: { createdAt: "desc" } }),
      prisma.consentRecord.count(),
      prisma.grievanceRecord.findMany({ orderBy: { createdAt: "desc" } }),
      prisma.regulatoryNotice.findMany({ orderBy: { receivedAt: "desc" } }),
      prisma.taxComplianceTask.findMany({ orderBy: { dueDate: "asc" } }),
      prisma.dataSubjectRequest.findMany({ orderBy: { createdAt: "desc" } }),
      prisma.dataRetentionRule.findMany({ orderBy: { entityKey: "asc" } }),
    ]);

    res.setHeader("Content-Disposition", `attachment; filename="bharathmart-compliance-evidence-${new Date().toISOString().slice(0, 10)}.json"`);
    res.json({
      exportedAt: new Date().toISOString(),
      platform: "BharathMart",
      policies,
      consentRecordsCount: consentSummary,
      grievances,
      regulatoryNotices: notices,
      taxComplianceCalendar: taxTasks,
      dataSubjectRequests: dsrs,
      dataRetentionRules: retentionRules,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
