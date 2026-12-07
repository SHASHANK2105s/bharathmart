import { Router } from "express";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAuth, AuthedRequest } from "../middleware/auth";
import { seedDefaultDataInventory } from "../services/privacyLifecycle.service";

const router = Router();

// --- DPDP Act 2023 data-principal rights: access + erasure ---
//
// This file implements the two rights that actually need dedicated
// endpoints (the Act calls them "right to access" and "right to
// correction/erasure" — correction is already covered by the existing
// PATCH /users/me-style profile-edit endpoints elsewhere, so it isn't
// duplicated here).

// GET /api/privacy/my-data — a structured export of everything this
// account's data lives in. Deliberately does NOT try to enumerate every
// one of the 56 tables in schema.prisma — join/audit tables like
// ProductAnswerVote or RecommendationEvent are operational telemetry, not
// something a data principal meaningfully needs handed back to them in an
// export. This covers every table that holds content a person actually
// wrote, decisions they made, or a business record they're a party to.
router.get("/my-data", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const userId = req.user!.id;

    const [
      user,
      sellerProfile,
      addresses,
      orders,
      reviews,
      inquiries,
      buyRequirements,
      quotationsAsSellerInquiries,
      chatMessages,
      wishlistItems,
      savedSearches,
      returnRequests,
      disputes,
      questionsAsked,
      answersGiven,
      loyaltyAccount,
      referralsMade,
      referralReceived,
      pushTokens,
      savedPaymentMethods,
      consentRecord,
      consentHistory,
      buyerProfile,
      supportTickets,
      notifications,
      loginHistories,
      stockAlerts,
      sampleRequests,
    ] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true, name: true, email: true, phone: true, role: true, accountType: true,
          isVerified: true, marketingOptIn: true, preferredCity: true, createdAt: true, referralCode: true,
        },
      }),
      prisma.sellerProfile.findUnique({ where: { userId } }),
      prisma.address.findMany({ where: { userId } }),
      prisma.order.findMany({ where: { buyerId: userId }, include: { items: true } }),
      prisma.review.findMany({ where: { buyerId: userId } }),
      prisma.inquiry.findMany({ where: { buyerId: userId } }),
      prisma.buyRequirement.findMany({ where: { buyerId: userId } }),
      // Quotations aren't directly tied to a userId (they hang off Inquiry),
      // so pull them via the buyer's own inquiries above.
      prisma.quotation.findMany({ where: { inquiry: { buyerId: userId } } }),
      prisma.chatMessage.findMany({ where: { senderId: userId } }),
      prisma.wishlistItem.findMany({ where: { buyerId: userId } }),
      prisma.savedSearch.findMany({ where: { buyerId: userId } }),
      prisma.returnRequest.findMany({ where: { buyerId: userId } }),
      prisma.disputeCase.findMany({ where: { buyerId: userId } }),
      prisma.productQuestion.findMany({ where: { askedById: userId } }),
      prisma.productAnswer.findMany({ where: { answeredById: userId } }),
      prisma.loyaltyAccount.findUnique({ where: { userId } }),
      prisma.referral.findMany({ where: { referrerUserId: userId } }),
      prisma.referral.findUnique({ where: { refereeUserId: userId } }),
      prisma.pushToken.findMany({ where: { userId }, select: { platform: true, createdAt: true } }),
      // Card/UPI *tokens* only — never raw card numbers, which this
      // platform never stores server-side in the first place (see
      // paymentMethod.routes.ts / Razorpay tokenization).
      prisma.savedPaymentMethod.findMany({
        where: { userId },
        select: { id: true, methodType: true, cardLast4: true, cardNetwork: true, upiVpa: true, createdAt: true },
      }),
      prisma.consentRecord.findUnique({ where: { userId } }),
      prisma.consentHistoryEntry.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 50 }),
      prisma.buyerProfile.findUnique({ where: { userId } }).catch(() => null),
      prisma.supportTicket.findMany({ where: { userId }, select: { id: true, subject: true, category: true, status: true, createdAt: true } }),
      prisma.notification.findMany({ where: { userId }, select: { id: true, message: true, type: true, createdAt: true }, take: 100 }),
      prisma.loginHistory.findMany({ where: { userId }, select: { ipAddress: true, userAgent: true, success: true, createdAt: true }, take: 50 }),
      prisma.stockAlert.findMany({ where: { userId } }),
      prisma.sampleRequest.findMany({ where: { buyerId: userId } }),
    ]);

    if (!user) return res.status(404).json({ error: "User not found" });

    // Record automated DPDP Right-to-Access fulfilment entry
    await prisma.dataSubjectRequest
      .create({
        data: {
          requestNumber: `DSR-${Date.now().toString(36).toUpperCase()}`,
          userId,
          requestType: "ACCESS",
          status: "COMPLETED",
          slaDueAt: new Date(Date.now() + 7 * 24 * 3600 * 1000),
          completedAt: new Date(),
          notes: "Self-service DPDP personal data export generated.",
        },
      })
      .catch(() => undefined);

    res.setHeader("Content-Disposition", `attachment; filename="bharathmart-data-export-${userId}.json"`);
    res.json({
      exportedAt: new Date().toISOString(),
      account: user,
      buyerProfile,
      sellerProfile,
      addresses,
      orders,
      reviews,
      inquiries,
      buyRequirements,
      quotations: quotationsAsSellerInquiries,
      chatMessages,
      wishlistItems,
      savedSearches,
      returnRequests,
      disputes,
      questionsAsked,
      answersGiven,
      loyaltyAccount,
      referralsMade,
      referralReceived,
      pushTokenDevices: pushTokens,
      savedPaymentMethodTokens: savedPaymentMethods,
      cookieConsent: consentRecord,
      consentHistory,
      supportTickets,
      notifications,
      loginHistories,
      stockAlerts,
      sampleRequests,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/privacy/delete-account — anonymize, not hard-delete.
//
// A real `DELETE FROM "User"` would fail the instant this account has any
// order/review/inquiry/dispute history: those tables reference User with
// Prisma's default (no onDelete specified → Postgres NO ACTION/RESTRICT).
// And even for a brand-new account with zero history, hard-deleting a
// party to a *completed* transaction would destroy the *other* party's
// legitimate order/dispute record too — a seller needs their own order
// history to stay intact regardless of what the buyer on that order later
// does with their own account.
//
// So this scrubs personally-identifying fields in place and marks
// deletedAt, while leaving the row (and every historical relation it's a
// party to) intact. Requires the caller's current password as
// re-confirmation, the same as any other irreversible account action.
const deleteAccountSchema = z.object({ password: z.string().min(1, "Password is required to confirm deletion") });

router.post("/delete-account", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const { password } = deleteAccountSchema.parse(req.body);
    const userId = req.user!.id;

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) return res.status(404).json({ error: "User not found" });
    if (user.deletedAt) return res.status(400).json({ error: "This account has already been deleted." });

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) return res.status(401).json({ error: "Incorrect password." });

    // Unguessable, unusable placeholders — not just nulled, since email
    // and phone both carry unique constraints and a shared "null"/empty
    // string across every deleted account would collide. Random suffix
    // per deletion keeps them unique without leaking anything real.
    const anonymizedSuffix = crypto.randomBytes(8).toString("hex");
    const unusablePasswordHash = await bcrypt.hash(crypto.randomBytes(32).toString("hex"), 10);

    await prisma.$transaction([
      prisma.user.update({
        where: { id: userId },
        data: {
          name: "Deleted User",
          email: `deleted-${anonymizedSuffix}@bharathmart.deleted`,
          phone: null,
          passwordHash: unusablePasswordHash,
          marketingOptIn: false,
          preferredCity: null,
          deletedAt: new Date(),
        },
      }),
      prisma.address.updateMany({
        where: { userId },
        data: { label: null, line1: "[deleted]", line2: null, phone: "0000000000" },
      }),
      prisma.inquiry.updateMany({
        where: { buyerId: userId },
        data: { name: "Deleted User", phone: "0000000000" },
      }),
      prisma.buyerProfile.updateMany({
        where: { userId },
        data: { businessName: "Deleted Account", gstNo: null, registeredAddress: null },
      }),
      prisma.refreshToken.deleteMany({ where: { userId } }),
      prisma.passwordResetToken.deleteMany({ where: { userId } }),
      prisma.pushToken.deleteMany({ where: { userId } }),
      prisma.notificationPreference.deleteMany({ where: { userId } }),
      prisma.loginHistory.deleteMany({ where: { userId } }),
      prisma.searchHistory.deleteMany({ where: { userId } }),
      prisma.dataHoldAndDeletionLog.create({
        data: {
          targetType: "USER_ACCOUNT",
          targetId: userId,
          action: "ANONYMIZE",
          recordsAffected: 1,
          reason: "DPDP Right to Erasure fulfilled; statutory invoices & financial ledger preserved under GST retention policy.",
          legalHoldActive: true,
          executedById: userId,
        },
      }),
      prisma.dataSubjectRequest.create({
        data: {
          requestNumber: `DSR-${Date.now().toString(36).toUpperCase()}`,
          userId,
          requestType: "ERASURE",
          status: "COMPLETED",
          slaDueAt: new Date(Date.now() + 7 * 24 * 3600 * 1000),
          completedAt: new Date(),
          notes: "Self-service account anonymization completed; tax records preserved.",
        },
      }),
    ]);

    res.json({ message: "Your account has been deleted. You can create a new account with the same email at any time." });
  } catch (err) {
    next(err);
  }
});

// --- Cookie / analytics consent (separate from the marketingOptIn signup
// checkbox — see the ConsentRecord schema comment for why) ---

router.get("/consent", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const record = await prisma.consentRecord.findUnique({ where: { userId: req.user!.id } });
    res.json(record ?? { analyticsCookies: false, marketingCookies: false, policyVersion: null });
  } catch (err) {
    next(err);
  }
});

const consentSchema = z.object({
  analyticsCookies: z.boolean(),
  marketingCookies: z.boolean(),
});

router.post("/consent", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const data = consentSchema.parse(req.body);
    const activePrivacy = await prisma.legalPolicyVersion.findFirst({
      where: { policyType: "PRIVACY_POLICY", isActive: true },
      orderBy: { effectiveFrom: "desc" },
    });
    const record = await prisma.consentRecord.upsert({
      where: { userId: req.user!.id },
      update: {
        ...data,
        ...(activePrivacy ? { policyVersion: activePrivacy.version, policyVersionId: activePrivacy.id, privacyVersion: activePrivacy.version } : {}),
      },
      create: {
        userId: req.user!.id,
        ...data,
        ...(activePrivacy ? { policyVersion: activePrivacy.version, policyVersionId: activePrivacy.id, privacyVersion: activePrivacy.version } : {}),
      },
    });
    await prisma.consentHistoryEntry
      .createMany({
        data: [
          {
            userId: req.user!.id,
            purpose: "ANALYTICS",
            granted: data.analyticsCookies,
            policyVersionId: activePrivacy?.id ?? null,
            policyVersion: activePrivacy?.version ?? null,
            source: "WEB",
            ipAddress: req.ip || null,
          },
          {
            userId: req.user!.id,
            purpose: "MARKETING",
            granted: data.marketingCookies,
            policyVersionId: activePrivacy?.id ?? null,
            policyVersion: activePrivacy?.version ?? null,
            source: "WEB",
            ipAddress: req.ip || null,
          },
        ],
      })
      .catch(() => undefined);
    res.json(record);
  } catch (err) {
    next(err);
  }
});

router.get("/consent/history", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const history = await prisma.consentHistoryEntry.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    res.json(history);
  } catch (err) {
    next(err);
  }
});

// Self-service DPDP Data Principal Requests (Access, Correction, Erasure, Withdrawal, Grievance, Nominee)
router.get("/dsr/mine", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const list = await prisma.dataSubjectRequest.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    res.json(list);
  } catch (err) {
    next(err);
  }
});

router.post("/dsr", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        requestType: z.enum(["ACCESS", "CORRECTION", "ERASURE", "WITHDRAWAL", "GRIEVANCE", "NOMINEE"]),
        notes: z.string().trim().min(3).max(1000),
      })
      .parse(req.body);

    const created = await prisma.dataSubjectRequest.create({
      data: {
        requestNumber: `DSR-${Date.now().toString(36).toUpperCase()}`,
        userId: req.user!.id,
        requestType: body.requestType,
        status: "PENDING",
        slaDueAt: new Date(Date.now() + 7 * 24 * 3600 * 1000),
        notes: body.notes,
      },
    });
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

router.get("/data-inventory", async (_req, res, next) => {
  try {
    await seedDefaultDataInventory();
    const assets = await prisma.dataInventoryAsset.findMany({ orderBy: { assetKey: "asc" } });
    res.json(assets);
  } catch (err) {
    next(err);
  }
});

// Public active published legal policy versions for Terms.tsx / Privacy.tsx
router.get("/policies/active", async (_req, res, next) => {
  try {
    const policies = await prisma.legalPolicyVersion.findMany({
      where: { isActive: true },
      orderBy: { effectiveFrom: "desc" },
    });
    res.json(policies);
  } catch (err) {
    next(err);
  }
});

export default router;
