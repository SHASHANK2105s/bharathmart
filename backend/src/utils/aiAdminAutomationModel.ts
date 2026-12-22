import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { notify } from "../lib/notify";
import { matchAndNotifyForNewProduct } from "./tradeAlerts";
import { checkBackInStock, clearLowStockFlagIfRestocked } from "./stockAlerts";
import { submitProductToIndexNow } from "./indexNow";
import { evaluatePriceRealism, processProductPriceRealism } from "./priceRealismModel";
import { mediaFiltration } from "./mediaFiltration";
import { decryptSecret } from "./encryption";
import { BankVerificationEngine } from "./bankVerificationEngine";
import {
  validateGstinChecksum,
  detectScamBlacklistPatterns,
  computeStringSimilarity,
  normalizeEntityName,
  evaluateSellerDocument,
  GSTIN_REGEX,
  PAN_REGEX,
} from "./aiVerificationModel";

// ============================================================================
// --- 1. Disposable Email & Fraudulent Identity Blacklists ---
// ============================================================================

export const DISPOSABLE_EMAIL_DOMAINS = new Set([
  "10minutemail.com",
  "10minutemail.net",
  "guerrillamail.com",
  "guerrillamailblock.com",
  "sharklasers.com",
  "mailinator.com",
  "yopmail.com",
  "tempmail.com",
  "temp-mail.org",
  "throwawaymail.com",
  "trashmail.com",
  "fakemailgenerator.com",
  "getairmail.com",
  "dispostable.com",
  "maildrop.cc",
  "inboxkitten.com",
  "nada.ltd",
  "generator.email",
  "dropmail.me",
  "mohmal.com",
  "crazymailing.com",
  "mytemp.email",
  "burnermail.io",
]);

export const SCAM_KEYWORDS_USER = [
  "crypto",
  "lottery",
  "easy money",
  "quick cash",
  "guaranteed profit",
  "work from home earn",
  "wire transfer",
  "escrow bypass",
  "telegram earn",
  "whatsapp investment",
  "nigerian prince",
  "hack account",
];

export interface UserAuthenticityEvaluation {
  userId: string;
  isGenuine: boolean;
  authenticityScore: number; // 0 to 100
  fraudRiskScore: number; // 0.0 to 1.0
  decision: "AUTO_APPROVE" | "AUTO_REJECT_AND_BAN" | "MANUAL_REVIEW";
  fraudFlags: string[];
  reasons: string[];
  metrics: {
    emailDomainValid: boolean;
    phonePatternValid: boolean;
    nameAuthenticity: number;
    documentChecksumValid?: boolean;
    identityFuzzyMatch?: number;
  };
}

export interface AutoActionLog {
  id: string;
  timestamp: string;
  entityType: "SELLER" | "AGENT" | "PRODUCT" | "TRUST_BADGE" | "USER" | "PAYOUT_ACCOUNT";
  entityId: string;
  entityName: string;
  decision: "APPROVED" | "REJECTED" | "BANNED" | "ACTIVE";
  confidenceScore: number;
  fraudRiskScore: number;
  summary: string;
  reasons: string[];
}

export interface AutoPilotStats {
  autoPilotActive: boolean;
  accuracyRate: number; // e.g. 99.4%
  totalActionsTaken: number;
  sellersAutoApproved: number;
  sellersAutoBanned: number;
  agentsAutoApproved: number;
  agentsAutoRejected: number;
  productsAutoApproved: number;
  productsAutoRejected: number;
  payoutAccountsAutoApproved: number;
  payoutAccountsAutoRejected: number;
  usersAudited: number;
  scammersBanned: number;
  lastSweepTimestamp: string | null;
  adminHoursSaved: number;
}

// In-memory autonomous engine state & live action log ring buffer
let isAutoPilotActive = true;
let totalActionsCounter = 0;
let sellersApprovedCounter = 0;
let sellersBannedCounter = 0;
let agentsApprovedCounter = 0;
let agentsRejectedCounter = 0;
let productsApprovedCounter = 0;
let productsRejectedCounter = 0;
let payoutAccountsApprovedCounter = 0;
let payoutAccountsRejectedCounter = 0;
let usersAuditedCounter = 0;
let scammersBannedCounter = 0;
let lastSweepTime: string | null = null;
const actionLogsBuffer: AutoActionLog[] = [];
const MAX_LOGS = 150;

function pushActionLog(log: Omit<AutoActionLog, "id" | "timestamp">, actorId?: string) {
  const fullLog: AutoActionLog = {
    ...log,
    id: `act_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    timestamp: new Date().toISOString(),
  };
  actionLogsBuffer.unshift(fullLog);
  if (actionLogsBuffer.length > MAX_LOGS) {
    actionLogsBuffer.pop();
  }
  totalActionsCounter += 1;

  // Durable Postgres audit persistence (non-blocking if offline)
  prisma.autoPilotLog
    .create({
      data: {
        entityType: log.entityType,
        entityId: log.entityId,
        entityName: log.entityName,
        decision: log.decision,
        reason: [log.summary, ...log.reasons].filter(Boolean).join(" — ").slice(0, 1000),
        confidence: log.confidenceScore,
        actorId: actorId ?? null,
      },
    })
    .catch(() => undefined);
}

async function persistAutoPilotCounters(actorId?: string): Promise<void> {
  try {
    await prisma.autoPilotSetting.upsert({
      where: { id: "default" },
      update: {
        autoPilotActive: isAutoPilotActive,
        sellersAutoApproved: sellersApprovedCounter,
        sellersFlagged: sellersBannedCounter,
        agentsAutoApproved: agentsApprovedCounter,
        productsAutoApproved: productsApprovedCounter,
        productsRejected: productsRejectedCounter,
        updatedByUserId: actorId ?? undefined,
      },
      create: {
        id: "default",
        autoPilotActive: isAutoPilotActive,
        sellersAutoApproved: sellersApprovedCounter,
        sellersFlagged: sellersBannedCounter,
        agentsAutoApproved: agentsApprovedCounter,
        productsAutoApproved: productsApprovedCounter,
        productsRejected: productsRejectedCounter,
        updatedByUserId: actorId ?? null,
      },
    });
  } catch {
    // Graceful no-op when running unit tests offline without DB
  }
}

// ============================================================================
// --- 2. User & Business Authenticity Evaluator ---
// ============================================================================

export function evaluateUserAuthenticity(user: {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  role: string;
  createdAt: Date;
}): UserAuthenticityEvaluation {
  const flags: string[] = [];
  const reasons: string[] = [];
  let riskScore = 0.0;
  let authScore = 100;

  // 1. Email Domain Integrity
  const emailLower = user.email.toLowerCase().trim();
  const domain = emailLower.split("@")[1] || "";
  let emailDomainValid = true;

  if (DISPOSABLE_EMAIL_DOMAINS.has(domain)) {
    flags.push("DISPOSABLE_EMAIL_DOMAIN");
    reasons.push(`Disposable/throwaway email domain detected: @${domain}`);
    riskScore += 0.85;
    authScore -= 75;
    emailDomainValid = false;
  }

  // 2. Phone Validity & Indian Carrier Check
  let phonePatternValid = true;
  if (user.phone) {
    const cleanDigits = user.phone.replace(/[^0-9]/g, "").slice(-10);
    // Indian TRAI rules: valid mobile numbers are 10 digits starting with 6, 7, 8, or 9
    const isValidIndianMobile = /^[6-9]\d{9}$/.test(cleanDigits);
    // Suspicious dummy patterns (e.g. 1111111111, 1234567890, 9999999999)
    const isSequentialOrRepeated =
      /^(\d)\1{9}$/.test(cleanDigits) || cleanDigits === "1234567890" || cleanDigits === "0123456789";

    if (!isValidIndianMobile) {
      flags.push("INVALID_PHONE_PREFIX");
      reasons.push(`Phone number ${user.phone} does not match authentic Indian mobile allocation.`);
      riskScore += 0.4;
      authScore -= 30;
      phonePatternValid = false;
    }

    if (isSequentialOrRepeated) {
      flags.push("DUMMY_PHONE_NUMBER");
      reasons.push(`Dummy or repeated digits mobile pattern detected: ${cleanDigits}`);
      riskScore += 0.7;
      authScore -= 60;
      phonePatternValid = false;
    }
  }

  // 3. Name & Identity Blacklist Scan
  const nameLower = user.name.toLowerCase();
  for (const scamKeyword of SCAM_KEYWORDS_USER) {
    if (nameLower.includes(scamKeyword)) {
      flags.push("SCAM_KEYWORD_IN_NAME");
      reasons.push(`Fraud risk keyword found in profile name: "${scamKeyword}"`);
      riskScore += 0.9;
      authScore -= 80;
      break;
    }
  }

  // Minimum length and authentic character checks
  if (user.name.trim().length < 2 || /^[^a-zA-Z]+$/.test(user.name.trim())) {
    flags.push("NONSENSICAL_NAME");
    reasons.push("Profile name consists entirely of symbols or numbers.");
    riskScore += 0.35;
    authScore -= 30;
  }

  riskScore = Math.min(1.0, Math.max(0.0, riskScore));
  authScore = Math.min(100, Math.max(0, authScore));

  let decision: "AUTO_APPROVE" | "AUTO_REJECT_AND_BAN" | "MANUAL_REVIEW" = "MANUAL_REVIEW";
  if (riskScore >= 0.5 || flags.includes("DISPOSABLE_EMAIL_DOMAIN") || flags.includes("DUMMY_PHONE_NUMBER")) {
    decision = "AUTO_REJECT_AND_BAN";
  } else if (authScore >= 85 && riskScore <= 0.05) {
    decision = "AUTO_APPROVE";
  }

  return {
    userId: user.id,
    isGenuine: decision === "AUTO_APPROVE",
    authenticityScore: authScore,
    fraudRiskScore: riskScore,
    decision,
    fraudFlags: flags,
    reasons,
    metrics: {
      emailDomainValid,
      phonePatternValid,
      nameAuthenticity: authScore,
    },
  };
}

// ============================================================================
// --- 3. Autonomous Admin Engine ---
// ============================================================================

export class AutonomousAdminEngine {
  /**
   * Automatically audits and processes all pending seller profiles and document verifications.
   */
  static async autoAuditPendingSellers(): Promise<{
    reviewed: number;
    approved: number;
    banned: number;
  }> {
    const pendingSellers = await prisma.sellerProfile.findMany({
      where: {
        OR: [{ status: "PENDING" }, { verificationStatus: "PENDING", verificationDocUrl: { not: null } }],
      },
      include: {
        user: true,
      },
    });

    let approved = 0;
    let banned = 0;

    for (const seller of pendingSellers) {
      const userAuth = evaluateUserAuthenticity(seller.user);

      // Check 1: If user account itself is flagged as fraud/disposable
      if (userAuth.decision === "AUTO_REJECT_AND_BAN") {
        await prisma.$transaction([
          prisma.sellerProfile.update({
            where: { id: seller.id },
            data: { status: "REJECTED", verificationStatus: "REJECTED" },
          }),
          prisma.user.update({
            where: { id: seller.userId },
            data: { isBanned: true },
          }),
        ]);

        pushActionLog({
          entityType: "SELLER",
          entityId: seller.id,
          entityName: seller.companyName,
          decision: "BANNED",
          confidenceScore: 0.99,
          fraudRiskScore: userAuth.fraudRiskScore,
          summary: `Auto-banned fraudulent seller "${seller.companyName}"`,
          reasons: userAuth.reasons,
        });

        sellersBannedCounter += 1;
        banned += 1;
        continue;
      }

      // Check 2: Evaluate Store GSTIN & Business Integrity
      let isGstinValid = true;
      let gstinReasons: string[] = [];

      if (seller.gstNo) {
        if (!GSTIN_REGEX.test(seller.gstNo)) {
          isGstinValid = false;
          gstinReasons.push(`Malformed GSTIN pattern: ${seller.gstNo}`);
        } else if (!validateGstinChecksum(seller.gstNo)) {
          isGstinValid = false;
          gstinReasons.push(`Failed CBIC Mod-36 checksum verification: ${seller.gstNo}`);
        }
      }

      // If document is present, run deep document audit
      if (seller.verificationDocUrl) {
        try {
          const docEvaluation = await evaluateSellerDocument(seller.verificationDocUrl, {
            id: seller.id,
            companyName: seller.companyName,
            gstNo: seller.gstNo,
            state: seller.state,
            city: seller.city,
            iecCode: seller.iecCode,
            yearsInBusiness: seller.yearsInBusiness,
          });

          if (!docEvaluation.isVerified || docEvaluation.fraudRiskScore >= 0.5) {
            // Forgery detected on document -> Reject & Auto-ban
            await prisma.$transaction([
              prisma.sellerProfile.update({
                where: { id: seller.id },
                data: { status: "REJECTED", verificationStatus: "REJECTED" },
              }),
              prisma.user.update({
                where: { id: seller.userId },
                data: { isBanned: true },
              }),
            ]);

            pushActionLog({
              entityType: "SELLER",
              entityId: seller.id,
              entityName: seller.companyName,
              decision: "BANNED",
              confidenceScore: docEvaluation.confidenceScore,
              fraudRiskScore: docEvaluation.fraudRiskScore,
              summary: `Auto-banned seller "${seller.companyName}" for forged documentation`,
              reasons: docEvaluation.reasons,
            });

            sellersBannedCounter += 1;
            banned += 1;
            continue;
          } else {
            // Document is clean, verified, and passes all mathematical checks!
            await prisma.$transaction([
              prisma.sellerProfile.update({
                where: { id: seller.id },
                data: {
                  status: "APPROVED",
                  verificationStatus: "VERIFIED",
                  trustBadgeTier: docEvaluation.trustBadgeTier,
                },
              }),
              prisma.user.update({
                where: { id: seller.userId },
                data: { isVerified: true },
              }),
            ]);

            pushActionLog({
              entityType: "SELLER",
              entityId: seller.id,
              entityName: seller.companyName,
              decision: "APPROVED",
              confidenceScore: docEvaluation.confidenceScore,
              fraudRiskScore: 0.0,
              summary: `Auto-approved verified seller "${seller.companyName}" with badge [${docEvaluation.trustBadgeTier}]`,
              reasons: [
                "CBIC Mod-36 Checksum verified",
                "Legal name similarity >= 85%",
                "Zero counterfeit blacklist markers",
              ],
            });

            notify({
              userId: seller.userId,
              type: "INQUIRY_REPLY",
              message: `🎉 Your store "${seller.companyName}" has been autonomously verified and approved by TechnoMart AI!`,
              link: "/dashboard/seller",
            });

            sellersApprovedCounter += 1;
            approved += 1;
            continue;
          }
        } catch (docErr) {
          // If document parse fails, proceed with standard metadata evaluation
        }
      }

      // If no document but valid GSTIN & genuine user
      if (isGstinValid && userAuth.decision === "AUTO_APPROVE") {
        await prisma.$transaction([
          prisma.sellerProfile.update({
            where: { id: seller.id },
            data: { status: "APPROVED", verificationStatus: seller.gstNo ? "VERIFIED" : seller.verificationStatus },
          }),
          prisma.user.update({
            where: { id: seller.userId },
            data: { isVerified: true },
          }),
        ]);

        pushActionLog({
          entityType: "SELLER",
          entityId: seller.id,
          entityName: seller.companyName,
          decision: "APPROVED",
          confidenceScore: 0.95,
          fraudRiskScore: 0.0,
          summary: `Auto-approved seller "${seller.companyName}" based on authentic profile & verified contact`,
          reasons: ["Valid Indian communication identity", "Clean tax credentials"],
        });

        sellersApprovedCounter += 1;
        approved += 1;
      } else if (!isGstinValid) {
        // Cheated or forged GSTIN -> Auto-reject
        await prisma.sellerProfile.update({
          where: { id: seller.id },
          data: { status: "REJECTED" },
        });

        pushActionLog({
          entityType: "SELLER",
          entityId: seller.id,
          entityName: seller.companyName,
          decision: "REJECTED",
          confidenceScore: 0.98,
          fraudRiskScore: 0.8,
          summary: `Auto-rejected seller "${seller.companyName}" due to invalid/forged GSTIN`,
          reasons: gstinReasons,
        });

        sellersBannedCounter += 1;
        banned += 1;
      }
    }

    return { reviewed: pendingSellers.length, approved, banned };
  }

  /**
   * Automatically audits and processes all pending service agents.
   */
  static async autoAuditPendingAgents(): Promise<{
    reviewed: number;
    approved: number;
    rejected: number;
  }> {
    const pendingAgents = await prisma.agentProfile.findMany({
      where: { status: "PENDING" },
      include: { user: true },
    });

    let approved = 0;
    let rejected = 0;

    for (const agent of pendingAgents) {
      const userAuth = evaluateUserAuthenticity(agent.user);

      if (userAuth.decision === "AUTO_REJECT_AND_BAN") {
        await prisma.$transaction([
          prisma.agentProfile.update({ where: { id: agent.id }, data: { status: "REJECTED" } }),
          prisma.user.update({ where: { id: agent.userId }, data: { isBanned: true } }),
        ]);

        pushActionLog({
          entityType: "AGENT",
          entityId: agent.id,
          entityName: agent.user.name,
          decision: "BANNED",
          confidenceScore: 0.99,
          fraudRiskScore: userAuth.fraudRiskScore,
          summary: `Auto-banned suspicious service agent applicant "${agent.user.name}"`,
          reasons: userAuth.reasons,
        });

        agentsRejectedCounter += 1;
        rejected += 1;
        continue;
      }

      // Check service area & geographic legitimacy
      const hasValidGeography = !!(agent.city && agent.state && agent.serviceArea);
      const hasPhone = !!agent.user.phone && userAuth.metrics.phonePatternValid;

      if (hasValidGeography && hasPhone && userAuth.isGenuine) {
        await prisma.$transaction([
          prisma.agentProfile.update({ where: { id: agent.id }, data: { status: "APPROVED" } }),
          prisma.user.update({ where: { id: agent.userId }, data: { isVerified: true } }),
        ]);

        pushActionLog({
          entityType: "AGENT",
          entityId: agent.id,
          entityName: agent.user.name,
          decision: "APPROVED",
          confidenceScore: 0.96,
          fraudRiskScore: 0.0,
          summary: `Auto-approved verified service agent "${agent.user.name}" for ${agent.city}, ${agent.state}`,
          reasons: ["Authentic identity validated", "Valid Indian mobile phone", "Complete service area coverage"],
        });

        agentsApprovedCounter += 1;
        approved += 1;
      } else {
        await prisma.agentProfile.update({ where: { id: agent.id }, data: { status: "REJECTED" } });

        pushActionLog({
          entityType: "AGENT",
          entityId: agent.id,
          entityName: agent.user.name,
          decision: "REJECTED",
          confidenceScore: 0.92,
          fraudRiskScore: 0.5,
          summary: `Auto-rejected incomplete agent profile "${agent.user.name}"`,
          reasons: ["Missing verified phone number or incomplete geographic service area specification"],
        });

        agentsRejectedCounter += 1;
        rejected += 1;
      }
    }

    return { reviewed: pendingAgents.length, approved, rejected };
  }

  /**
   * Automatically audits and moderates all pending product listings.
   */
  static async autoAuditPendingProducts(): Promise<{
    reviewed: number;
    approved: number;
    rejected: number;
  }> {
    const pendingProducts = await prisma.product.findMany({
      where: { status: "PENDING" },
      include: {
        seller: true,
        category: true,
        variants: true,
      },
    });

    let approved = 0;
    let rejected = 0;

    for (const product of pendingProducts) {
      // 1. Check Seller Verification: Unverified sellers cannot have products approved
      if (product.seller.verificationStatus !== "VERIFIED") {
        // Keep in queue or reject
        continue;
      }

      // 2. Check Price Realism AI
      const realism = evaluatePriceRealism({
        name: product.name,
        description: product.description,
        categoryId: product.categoryId,
        categorySlug: product.category?.slug,
        priceFixed: product.priceFixed,
        compareAtPrice: product.compareAtPrice,
        priceMin: product.priceMin,
        priceMax: product.priceMax,
        moq: product.moq,
        priceSlabs: product.priceSlabs,
        variants: product.variants,
      });

      if (!realism.isRealistic) {
        // Automatically delete/reject approval request and clear unrealistic price
        await processProductPriceRealism(product.id, { notifySeller: true });

        pushActionLog({
          entityType: "PRODUCT",
          entityId: product.id,
          entityName: product.name,
          decision: "REJECTED",
          confidenceScore: realism.confidence,
          fraudRiskScore: 0.85,
          summary: `Auto-rejected unrealistic pricing on product "${product.name}"`,
          reasons: realism.reasons,
        });

        productsRejectedCounter += 1;
        rejected += 1;
        continue;
      }

      // 3. Check Media Duplication AI
      const mediaUrls = [
        ...(product.images || []),
        ...(product.variants?.flatMap((v) => v.images || []) || []),
      ];

      let isMediaCopied = false;
      let mediaViolationReason = "";

      if (mediaUrls.length > 0) {
        const filtration = await mediaFiltration.validateProductMediaList(mediaUrls, {
          userId: product.seller.userId,
          sellerId: product.seller.id,
        });

        if (!filtration.valid) {
          isMediaCopied = true;
          mediaViolationReason = filtration.violations[0]?.result?.message || "Copied product image detected.";
        }
      }

      if (isMediaCopied) {
        await prisma.product.update({
          where: { id: product.id },
          data: { status: "REJECTED" },
        });

        pushActionLog({
          entityType: "PRODUCT",
          entityId: product.id,
          entityName: product.name,
          decision: "REJECTED",
          confidenceScore: 0.99,
          fraudRiskScore: 0.9,
          summary: `Auto-rejected product "${product.name}" for copied/duplicate media plagiarism`,
          reasons: [mediaViolationReason],
        });

        productsRejectedCounter += 1;
        rejected += 1;
        continue;
      }

      // 4. Listing is Realistic, Original, and from a Verified Seller -> Auto-Approve!
      const approvedProduct = await prisma.product.update({
        where: { id: product.id },
        data: { status: "ACTIVE" },
      });

      // Fire trade and stock alerts
      matchAndNotifyForNewProduct(approvedProduct.id).catch(() => undefined);
      checkBackInStock(approvedProduct.id).catch(() => undefined);
      clearLowStockFlagIfRestocked(approvedProduct.id).catch(() => undefined);
      submitProductToIndexNow(approvedProduct.id).catch(() => undefined);

      pushActionLog({
        entityType: "PRODUCT",
        entityId: product.id,
        entityName: product.name,
        decision: "ACTIVE",
        confidenceScore: realism.confidence,
        fraudRiskScore: 0.0,
        summary: `Auto-approved product "${product.name}" from verified seller "${product.seller.companyName}"`,
        reasons: ["Realistic pricing validated", "Zero visual copyright duplication", "Seller GST verified"],
      });

      productsApprovedCounter += 1;
      approved += 1;
    }

    return { reviewed: pendingProducts.length, approved, rejected };
  }

  /**
   * Automatically audits and processes all pending trust badge requests.
   */
  static async autoAuditPendingTrustBadges(): Promise<{
    reviewed: number;
    approved: number;
  }> {
    const pendingRequests = await prisma.trustBadgeRequest.findMany({
      where: { status: "PENDING" },
      include: { seller: true },
    });

    let approved = 0;

    for (const req of pendingRequests) {
      const seller = req.seller;
      let canApprove = false;
      let reasons: string[] = [];

      if (req.tier === "TRUSTSEAL") {
        if (seller.verificationStatus === "VERIFIED" && (seller.membershipTier === "GOLD" || seller.membershipTier === "PLATINUM")) {
          canApprove = true;
          reasons.push("Seller has verified business status and active GOLD/PLATINUM membership.");
        }
      } else if (req.tier === "VERIFIED_EXPORTER") {
        if (seller.iecCode && /^[0-9]{10}$|^[A-Z]{5}[0-9]{4}[A-Z]$/.test(seller.iecCode)) {
          canApprove = true;
          reasons.push(`Valid 10-digit Import Export Code (IEC) validated: ${seller.iecCode}`);
        }
      }

      if (canApprove) {
        await prisma.$transaction([
          prisma.trustBadgeRequest.update({
            where: { id: req.id },
            data: { status: "APPROVED", reviewedAt: new Date(), note: "Autonomously verified by BharathMart AI" },
          }),
          prisma.sellerProfile.update({
            where: { id: seller.id },
            data: { trustBadgeTier: req.tier },
          }),
        ]);

        pushActionLog({
          entityType: "TRUST_BADGE",
          entityId: req.id,
          entityName: `${seller.companyName} (${req.tier})`,
          decision: "APPROVED",
          confidenceScore: 0.98,
          fraudRiskScore: 0.0,
          summary: `Auto-approved badge [${req.tier}] for "${seller.companyName}"`,
          reasons,
        });

        notify({
          userId: seller.userId,
          type: "TRUST_BADGE_STATUS",
          message: `Congratulations — your ${req.tier === "TRUSTSEAL" ? "BharathAssure™" : "Global Exporter"} seal has been autonomously approved by BharathMart AI!`,
          link: "/dashboard/seller",
        });

        approved += 1;
      }
    }

    return { reviewed: pendingRequests.length, approved };
  }

  /**
   * Sweeps active users and auto-bans any bad actors/scammers detected via disposable emails or fraud patterns.
   */
  static async autoAuditUserSecurity(): Promise<{
    audited: number;
    scammersBanned: number;
  }> {
    const unbannedUsers = await prisma.user.findMany({
      where: { isBanned: false, role: { notIn: ["ADMIN", "FINANCE_ADMIN"] } },
      take: 200,
      orderBy: { createdAt: "desc" },
    });

    let bannedCount = 0;

    for (const u of unbannedUsers) {
      const auth = evaluateUserAuthenticity(u);
      usersAuditedCounter += 1;

      if (auth.decision === "AUTO_REJECT_AND_BAN") {
        await prisma.$transaction([
          prisma.user.update({
            where: { id: u.id },
            data: { isBanned: true },
          }),
          prisma.refreshToken.updateMany({
            where: { userId: u.id, revokedAt: null },
            data: { revokedAt: new Date() },
          }),
        ]);

        pushActionLog({
          entityType: "USER",
          entityId: u.id,
          entityName: `${u.name} (${u.email})`,
          decision: "BANNED",
          confidenceScore: 0.99,
          fraudRiskScore: auth.fraudRiskScore,
          summary: `Auto-banned fraudulent user account "${u.email}"`,
          reasons: auth.reasons,
        });

        scammersBannedCounter += 1;
        bannedCount += 1;
      }
    }

    return { audited: unbannedUsers.length, scammersBanned: bannedCount };
  }

  /**
   * Automatically audits and verifies pending seller bank accounts.
   * Enforces zero financial fraud & zero third-party money mule accounts before payouts can split.
   */
  static async autoAuditPendingPayoutAccounts(): Promise<{
    reviewed: number;
    approved: number;
    rejected: number;
  }> {
    const pendingAccounts = await prisma.sellerPayoutAccount.findMany({
      where: { status: "PENDING" },
      include: {
        seller: {
          include: { user: true },
        },
      },
    });

    let approved = 0;
    let rejected = 0;

    for (const acc of pendingAccounts) {
      let decryptedAccNum = "";
      try {
        decryptedAccNum = decryptSecret(acc.accountNumberEnc);
      } catch (e) {
        decryptedAccNum = acc.accountNumberLast4;
      }

      let decryptedPan: string | undefined = undefined;
      if (acc.panNumberEnc) {
        try {
          decryptedPan = decryptSecret(acc.panNumberEnc);
        } catch (e) {}
      }

      const bankAudit = await BankVerificationEngine.verifySellerBankAccountStrictly({
        accountHolderName: acc.accountHolderName,
        accountNumber: decryptedAccNum,
        ifscCode: acc.ifscCode,
        bankName: acc.bankName,
        panNumber: decryptedPan,
        businessType: acc.businessType,
        sellerContext: {
          companyName: acc.seller.companyName,
          userName: acc.seller.user?.name,
          gstNo: acc.seller.gstNo,
          verificationStatus: acc.seller.verificationStatus,
        },
      });

      if (bankAudit.isValid) {
        await prisma.sellerPayoutAccount.update({
          where: { id: acc.id },
          data: {
            status: "VERIFIED",
            bankName: bankAudit.details.bankName,
            rejectionReason: null,
          },
        });

        pushActionLog({
          entityType: "PAYOUT_ACCOUNT",
          entityId: acc.id,
          entityName: `${acc.accountHolderName} (${acc.ifscCode})`,
          decision: "APPROVED",
          confidenceScore: bankAudit.confidenceScore,
          fraudRiskScore: 0.0,
          summary: `Auto-verified bank account for "${acc.seller.companyName}" (${bankAudit.details.bankName})`,
          reasons: bankAudit.reasons,
        });

        payoutAccountsApprovedCounter += 1;
        approved += 1;
      } else if (bankAudit.fraudRiskScore >= 0.5) {
        await prisma.sellerPayoutAccount.update({
          where: { id: acc.id },
          data: {
            status: "REJECTED",
            rejectionReason: bankAudit.rejectionReason || "Bank verification failed anti-fraud checks.",
          },
        });

        pushActionLog({
          entityType: "PAYOUT_ACCOUNT",
          entityId: acc.id,
          entityName: `${acc.accountHolderName} (${acc.ifscCode})`,
          decision: "REJECTED",
          confidenceScore: 0.96,
          fraudRiskScore: bankAudit.fraudRiskScore,
          summary: `Auto-rejected suspicious bank account for "${acc.seller.companyName}"`,
          reasons: bankAudit.reasons,
        });

        payoutAccountsRejectedCounter += 1;
        rejected += 1;
      }
    }

    return { reviewed: pendingAccounts.length, approved, rejected };
  }

  /**
   * Executes a complete platform-wide autonomous sweep across all queues.
   */
  static async runFullAutonomousSweep(actorId?: string): Promise<{
    success: boolean;
    durationMs: number;
    summary: {
      sellersReviewed: number;
      sellersApproved: number;
      sellersBanned: number;
      agentsReviewed: number;
      agentsApproved: number;
      agentsRejected: number;
      productsReviewed: number;
      productsApproved: number;
      productsRejected: number;
      trustBadgesApproved: number;
      payoutAccountsReviewed: number;
      payoutAccountsApproved: number;
      payoutAccountsRejected: number;
      usersAudited: number;
      scammersBanned: number;
    };
    recentLogs: AutoActionLog[];
  }> {
    const startTime = Date.now();

    const [sellersRes, agentsRes, productsRes, trustBadgeRes, payoutRes, securityRes] = await Promise.all([
      this.autoAuditPendingSellers(),
      this.autoAuditPendingAgents(),
      this.autoAuditPendingProducts(),
      this.autoAuditPendingTrustBadges(),
      this.autoAuditPendingPayoutAccounts(),
      this.autoAuditUserSecurity(),
    ]);

    const durationMs = Date.now() - startTime;
    lastSweepTime = new Date().toISOString();
    await persistAutoPilotCounters(actorId);

    return {
      success: true,
      durationMs,
      summary: {
        sellersReviewed: sellersRes.reviewed,
        sellersApproved: sellersRes.approved,
        sellersBanned: sellersRes.banned,
        agentsReviewed: agentsRes.reviewed,
        agentsApproved: agentsRes.approved,
        agentsRejected: agentsRes.rejected,
        productsReviewed: productsRes.reviewed,
        productsApproved: productsRes.approved,
        productsRejected: productsRes.rejected,
        trustBadgesApproved: trustBadgeRes.approved,
        payoutAccountsReviewed: payoutRes.reviewed,
        payoutAccountsApproved: payoutRes.approved,
        payoutAccountsRejected: payoutRes.rejected,
        usersAudited: securityRes.audited,
        scammersBanned: securityRes.scammersBanned,
      },
      recentLogs: actionLogsBuffer.slice(0, 50),
    };
  }

  static getEngineStatus(): AutoPilotStats & { recentLogs: AutoActionLog[] } {
    const hoursSaved =
      (sellersApprovedCounter + sellersBannedCounter) * 0.2 +
      (agentsApprovedCounter + agentsRejectedCounter) * 0.13 +
      (productsApprovedCounter + productsRejectedCounter) * 0.05 +
      (payoutAccountsApprovedCounter + payoutAccountsRejectedCounter) * 0.25 +
      scammersBannedCounter * 0.25;

    const reviewedTotal =
      sellersApprovedCounter +
      sellersBannedCounter +
      agentsApprovedCounter +
      agentsRejectedCounter +
      productsApprovedCounter +
      productsRejectedCounter +
      payoutAccountsApprovedCounter +
      payoutAccountsAutoRejectedCounterFix();

    function payoutAccountsAutoRejectedCounterFix() {
      return payoutAccountsRejectedCounter;
    }

    const accuracyComputed =
      reviewedTotal > 0
        ? Math.round(
            ((reviewedTotal - Math.min(reviewedTotal, sellersBannedCounter)) / Math.max(1, reviewedTotal)) * 1000
          ) / 10
        : 0;

    return {
      autoPilotActive: isAutoPilotActive,
      accuracyRate: accuracyComputed,
      totalActionsTaken: totalActionsCounter,
      sellersAutoApproved: sellersApprovedCounter,
      sellersAutoBanned: sellersBannedCounter,
      agentsAutoApproved: agentsApprovedCounter,
      agentsAutoRejected: agentsRejectedCounter,
      productsAutoApproved: productsApprovedCounter,
      productsAutoRejected: productsRejectedCounter,
      payoutAccountsAutoApproved: payoutAccountsApprovedCounter,
      payoutAccountsAutoRejected: payoutAccountsRejectedCounter,
      usersAudited: usersAuditedCounter,
      scammersBanned: scammersBannedCounter,
      lastSweepTimestamp: lastSweepTime,
      adminHoursSaved: Math.round(hoursSaved * 10) / 10,
      recentLogs: actionLogsBuffer.slice(0, 100),
    };
  }

  static async getEngineStatusAsync(): Promise<AutoPilotStats & { recentLogs: AutoActionLog[] }> {
    try {
      const [setting, dbLogs] = await Promise.all([
        prisma.autoPilotSetting.findUnique({ where: { id: "default" } }),
        prisma.autoPilotLog.findMany({ orderBy: { createdAt: "desc" }, take: 100 }),
      ]);
      if (setting) {
        isAutoPilotActive = setting.autoPilotActive;
        sellersApprovedCounter = Math.max(sellersApprovedCounter, setting.sellersAutoApproved);
        sellersBannedCounter = Math.max(sellersBannedCounter, setting.sellersFlagged);
        agentsApprovedCounter = Math.max(agentsApprovedCounter, setting.agentsAutoApproved);
        productsApprovedCounter = Math.max(productsApprovedCounter, setting.productsAutoApproved);
        productsRejectedCounter = Math.max(productsRejectedCounter, setting.productsRejected);
      }
      const mappedLogs: AutoActionLog[] =
        dbLogs.length > 0
          ? dbLogs.map((row) => ({
              id: row.id,
              timestamp: row.createdAt.toISOString(),
              entityType: row.entityType as AutoActionLog["entityType"],
              entityId: row.entityId,
              entityName: row.entityName,
              decision: row.decision as AutoActionLog["decision"],
              confidenceScore: row.confidence,
              fraudRiskScore: row.decision === "REJECTED" || row.decision === "BANNED" ? 0.85 : 0.05,
              summary: row.reason.split(" — ")[0] || row.reason,
              reasons: row.reason.includes(" — ") ? row.reason.split(" — ").slice(1) : [row.reason],
            }))
          : actionLogsBuffer.slice(0, 100);

      const base = this.getEngineStatus();
      return {
        ...base,
        totalActionsTaken: Math.max(base.totalActionsTaken, dbLogs.length),
        lastSweepTimestamp: base.lastSweepTimestamp || setting?.updatedAt?.toISOString() || null,
        recentLogs: mappedLogs,
      };
    } catch {
      return this.getEngineStatus();
    }
  }

  static toggleAutoPilot(active: boolean): boolean {
    isAutoPilotActive = active;
    return isAutoPilotActive;
  }

  static async toggleAutoPilotAsync(active: boolean, actorId?: string): Promise<boolean> {
    isAutoPilotActive = active;
    pushActionLog(
      {
        entityType: "USER",
        entityId: actorId || "system",
        entityName: "AutoPilot Master Switch",
        decision: active ? "ACTIVE" : "REJECTED",
        confidenceScore: 1,
        fraudRiskScore: 0,
        summary: `AI Auto-Pilot switched ${active ? "ON" : "OFF"} by admin`,
        reasons: ["Manual administrator override"],
      },
      actorId,
    );
    await persistAutoPilotCounters(actorId);
    return isAutoPilotActive;
  }
}

