import { prisma } from "../lib/prisma";
import { auditLogger } from "../services/auditLogger.service";

export async function seedDefaultDataInventory() {
  const assets = [
    {
      assetKey: "USER_IDENTITY_AND_AUTH",
      dataCategory: "Account Identity & Authentication",
      personalDataFields: ["name", "email", "phone", "passwordHash", "preferredCity", "totpSecretEnc"],
      purpose: "Account authentication, RBAC access control, OTP login, and fraud prevention",
      lawfulBasis: "Contractual necessity & Legitimate Interest (DPDP Sec 7)",
      dataSource: "User registration & profile forms",
      storageLocation: "PostgreSQL (India / Railway Managed Postgres)",
      processingService: "auth.routes.ts / otp.ts",
      thirdPartyProcessors: ["SMTP/SendGrid", "MSG91/Twilio (when configured)"],
      retentionDays: 1095,
      taxLegalHoldRequired: false,
      accessRoles: ["BUYER", "SELLER", "SUPER_ADMIN", "SECURITY_OFFICER"],
      deletionProcedure: "Anonymize User PII fields via /api/privacy/delete-account and revoke RefreshToken/PushToken.",
    },
    {
      assetKey: "DELIVERY_ADDRESSES",
      dataCategory: "Shipping & Billing Addresses",
      personalDataFields: ["label", "line1", "line2", "city", "state", "pincode", "phone"],
      purpose: "Physical order delivery, courier dispatch, and GST place-of-supply determination",
      lawfulBasis: "Contractual fulfilment & GST invoicing",
      dataSource: "Buyer checkout & address book",
      storageLocation: "PostgreSQL Address table",
      processingService: "address.routes.ts / order.routes.ts",
      thirdPartyProcessors: ["Shiprocket (when live configured)"],
      retentionDays: 2920,
      taxLegalHoldRequired: true,
      accessRoles: ["BUYER", "SELLER", "LOGISTICS_MANAGER", "COMPLIANCE_OFFICER"],
      deletionProcedure: "Scrub personal street/phone fields on account deletion while retaining state/pincode for tax invoice audit.",
    },
    {
      assetKey: "FINANCIAL_AND_TAX_LEDGER",
      dataCategory: "Orders, Invoices, Credit Notes, GST & Escrow Ledger",
      personalDataFields: ["buyerId", "sellerId", "totalAmount", "gstin", "creditNotes", "utrReference"],
      purpose: "Statutory GST invoicing, GSTR-8 TCS (Sec 52), TDS (Sec 194-O), financial audit & dispute resolution",
      lawfulBasis: "Legal Obligation — CGST Act Sec 36 (72-month minimum retention)",
      dataSource: "Checkout, payment webhooks, return refunds",
      storageLocation: "PostgreSQL Order / FinancialLedgerEntry / GstCreditDebitNote",
      processingService: "ledger.service.ts / finance.routes.ts",
      thirdPartyProcessors: ["Razorpay", "Cashfree (tokenized refs only)"],
      retentionDays: 2920,
      taxLegalHoldRequired: true,
      accessRoles: ["FINANCE_ADMIN", "FINANCE_OFFICER", "COMPLIANCE_OFFICER", "SUPER_ADMIN"],
      deletionProcedure: "CANNOT BE HARD-DELETED during statutory tax retention period; personal identifiers anonymized on User table only.",
    },
    {
      assetKey: "SELLER_KYC_AND_PAYOUT",
      dataCategory: "Seller Business KYC, GSTIN, PAN & Bank Accounts",
      personalDataFields: ["gstNumber", "panNumberEnc", "accountNumberEnc", "ifscCode", "companyName"],
      purpose: "Seller KYB onboarding, statutory TDS/TCS compliance, and settlement payouts",
      lawfulBasis: "Legal Obligation & Contractual Fulfilment",
      dataSource: "Seller KYC & Payout onboarding forms",
      storageLocation: "PostgreSQL SellerProfile & SellerPayoutAccount (AES-256-GCM encrypted)",
      processingService: "sellerFinance.routes.ts / encryption.ts",
      thirdPartyProcessors: ["Razorpay Route", "Appyflow GSTIN API (when configured)"],
      retentionDays: 2920,
      taxLegalHoldRequired: true,
      accessRoles: ["FINANCE_ADMIN", "COMPLIANCE_OFFICER", "SUPER_ADMIN"],
      deletionProcedure: "Retain tax records for statutory term; decrypt secrets server-side only for settlement.",
    },
    {
      assetKey: "BEHAVIORAL_ANALYTICS_AND_SEARCH",
      dataCategory: "Search Queries, Product Views & AI Recommendations",
      personalDataFields: ["userId", "query", "ipAddress", "recommendationEvents"],
      purpose: "Optional personalization, marketplace search relevance, and analytics (subject to cookie consent)",
      lawfulBasis: "Explicit Consent (DPDP Sec 6 — CookieConsentBanner)",
      dataSource: "Storefront search & product clickstream",
      storageLocation: "PostgreSQL SearchHistory / RecommendationEvent",
      processingService: "search.routes.ts / recommendation.routes.ts",
      thirdPartyProcessors: ["Optional internal Python AI Sidecars"],
      retentionDays: 180,
      taxLegalHoldRequired: false,
      accessRoles: ["CATALOGUE_MANAGER", "MARKETING_MANAGER", "COMPLIANCE_OFFICER"],
      deletionProcedure: "Automated purge after retentionDays or immediate purge via /api/privacy/delete-account.",
    },
    {
      assetKey: "SUPPORT_AND_GRIEVANCES",
      dataCategory: "Support Tickets, Disputes, Returns & Grievance Records",
      personalDataFields: ["complainantEmail", "subject", "messages", "evidenceUrls"],
      purpose: "Consumer Protection (E-Commerce) Rules grievance redressal & RMA resolution",
      lawfulBasis: "Legal Obligation (Consumer Protection Rules 2020) & Contract",
      dataSource: "Support portal, return forms, grievance submissions",
      storageLocation: "PostgreSQL SupportTicket / DisputeCase / GrievanceRecord",
      processingService: "support.routes.ts / complianceV6.routes.ts",
      thirdPartyProcessors: [],
      retentionDays: 1095,
      taxLegalHoldRequired: false,
      accessRoles: ["SUPPORT_AGENT", "COMPLIANCE_OFFICER", "ADMIN"],
      deletionProcedure: "Retain dispute/grievance resolution summary; scrub non-essential PII after retention expiry.",
    },
  ];

  for (const a of assets) {
    await prisma.dataInventoryAsset
      .upsert({
        where: { assetKey: a.assetKey },
        update: {},
        create: { ...a, lastReviewedAt: new Date() },
      })
      .catch(() => undefined);
  }
}

export async function ensureDefaultRetentionRules() {
  const existing = await prisma.dataRetentionRule.count();
  if (existing > 0) return;
  const defaults = [
    { entityKey: "EXPIRED_REFRESH_TOKENS", retentionDays: 30, action: "PURGE", isEnabled: true },
    { entityKey: "LOGIN_HISTORY", retentionDays: 180, action: "PURGE", isEnabled: true },
    { entityKey: "SEARCH_HISTORY", retentionDays: 365, action: "PURGE", isEnabled: true },
    { entityKey: "NOTIFICATION_READ", retentionDays: 90, action: "PURGE", isEnabled: true },
    { entityKey: "SECURITY_EVENTS", retentionDays: 365, action: "ARCHIVE", isEnabled: true },
    { entityKey: "ANONYMIZED_USERS", retentionDays: 2920, action: "ANONYMIZE", isEnabled: true },
  ];
  for (const d of defaults) {
    await prisma.dataRetentionRule
      .upsert({ where: { entityKey: d.entityKey }, update: {}, create: d })
      .catch(() => undefined);
  }
}

export async function runDataRetentionSweep(params: { dryRun?: boolean; actorId?: string; actorRole?: string }) {
  await ensureDefaultRetentionRules();
  const dryRun = Boolean(params.dryRun);
  const now = new Date();
  const rules = await prisma.dataRetentionRule.findMany({ where: { isEnabled: true } });

  const summary: Array<{
    entityKey: string;
    action: string;
    cutoffDate: string;
    count: number;
    executed: boolean;
    skippedLegalHold?: boolean;
  }> = [];

  for (const rule of rules) {
    const cutoff = new Date(Date.now() - rule.retentionDays * 24 * 3600 * 1000);
    if (rule.legalHoldUntil && rule.legalHoldUntil > now) {
      if (!dryRun) {
        await prisma.dataHoldAndDeletionLog.create({
          data: {
            targetType: rule.entityKey,
            ruleKey: rule.entityKey,
            action: "SKIPPED_TAX_HOLD",
            recordsAffected: 0,
            reason: `Legal/tax hold active until ${rule.legalHoldUntil.toISOString()}`,
            legalHoldActive: true,
            executedById: params.actorId ?? null,
          },
        });
      }
      summary.push({
        entityKey: rule.entityKey,
        action: rule.action,
        cutoffDate: cutoff.toISOString(),
        count: 0,
        executed: false,
        skippedLegalHold: true,
      });
      continue;
    }

    let count = 0;

    if (rule.entityKey === "EXPIRED_REFRESH_TOKENS") {
      const where = { OR: [{ expiresAt: { lt: cutoff } }, { revokedAt: { lt: cutoff } }] };
      count = dryRun ? await prisma.refreshToken.count({ where }) : (await prisma.refreshToken.deleteMany({ where })).count;
    } else if (rule.entityKey === "LOGIN_HISTORY") {
      const where = { createdAt: { lt: cutoff } };
      count = dryRun ? await prisma.loginHistory.count({ where }) : (await prisma.loginHistory.deleteMany({ where })).count;
    } else if (rule.entityKey === "SEARCH_HISTORY") {
      const where = { createdAt: { lt: cutoff } };
      count = dryRun ? await prisma.searchHistory.count({ where }) : (await prisma.searchHistory.deleteMany({ where })).count;
    } else if (rule.entityKey === "NOTIFICATION_READ") {
      // Fixed: Notification uses `read: boolean` (there is no `readAt` column)
      const where = { read: true, createdAt: { lt: cutoff } };
      count = dryRun ? await prisma.notification.count({ where }) : (await prisma.notification.deleteMany({ where })).count;
    } else if (rule.entityKey === "SECURITY_EVENTS") {
      const where = { status: { in: ["DISMISSED", "ACTIONED"] }, createdAt: { lt: cutoff } };
      count = dryRun
        ? await prisma.securityEventLog.count({ where })
        : rule.action === "ARCHIVE"
          ? await prisma.securityEventLog.count({ where })
          : (await prisma.securityEventLog.deleteMany({ where })).count;
    } else if (rule.entityKey === "ANONYMIZED_USERS") {
      // Legal preservation: verify anonymized accounts older than retentionDays (never hard-delete if linked orders/invoices exist)
      const where = { deletedAt: { not: null, lt: cutoff } };
      count = await prisma.user.count({ where });
    }

    if (!dryRun) {
      await prisma.dataRetentionRule.update({
        where: { id: rule.id },
        data: { lastRunAt: now, lastAffectedCount: count },
      });
      await prisma.dataHoldAndDeletionLog.create({
        data: {
          targetType: rule.entityKey,
          ruleKey: rule.entityKey,
          action: rule.action,
          recordsAffected: count,
          reason: `Scheduled/manual retention execution (cutoff ${cutoff.toISOString()})`,
          legalHoldActive: false,
          executedById: params.actorId ?? null,
        },
      });
    }

    summary.push({
      entityKey: rule.entityKey,
      action: rule.action,
      cutoffDate: cutoff.toISOString(),
      count,
      executed: !dryRun,
    });
  }

  await auditLogger.log({
    action: "CONFIG_CHANGED",
    severity: "INFO",
    actorId: params.actorId,
    actorRole: params.actorRole || "SYSTEM",
    resource: "DataRetentionRule",
    status: "SUCCESS",
    details: { dryRun, summary },
  });

  return { dryRun, summary };
}
