// Pay-per-lead quota enforcement (gap-analysis item: "Lead-credit / pay-per-lead
// quotas" — previously PLANS[tier].leadLimit was display-only metadata shown
// on the pricing table, never actually checked anywhere).
//
// Model: a lead (Inquiry or BuyRequirement) is "unlocked" the first time a
// seller engages with it — see inquiry.routes.ts, where marking a lead
// Contacted/Responded/Converted or sending a Quotation calls
// consumeLeadCredit(). Unlocking is a one-time event per (seller, lead)
// pair, enforced by a unique constraint on LeadCreditUsage, so re-touching
// an already-unlocked lead never charges twice or gets blocked. The quota
// itself resets naturally every calendar month because usage is counted
// from LeadCreditUsage rows created since the start of the current month,
// rather than a decrementing counter — no cron/reset job required.

import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { MembershipTier, PLANS } from "./plans";

export type LeadCreditType = "INQUIRY" | "BUY_REQUIREMENT";

function startOfCurrentMonth(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), 1);
}

export function startOfNextMonth(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth() + 1, 1);
}

export function getLeadLimit(plan: MembershipTier): number | null {
  return PLANS[plan].leadLimit;
}

export async function getMonthlyLeadUsage(sellerId: string): Promise<number> {
  return prisma.leadCreditUsage.count({
    where: { sellerId, createdAt: { gte: startOfCurrentMonth() } },
  });
}

export async function isLeadUnlocked(
  sellerId: string,
  leadType: LeadCreditType,
  leadId: string
): Promise<boolean> {
  const existing = await prisma.leadCreditUsage.findUnique({
    where: { sellerId_leadType_leadId: { sellerId, leadType, leadId } },
  });
  return !!existing;
}

export interface LeadUsageSummary {
  plan: MembershipTier;
  used: number;
  limit: number | null;
  remaining: number | null;
  resetsAt: Date | null;
}

export async function getMonthlyBonusLeadCredits(sellerId: string): Promise<number> {
  const seller = await prisma.sellerProfile
    .findUnique({ where: { id: sellerId }, select: { userId: true } })
    .catch(() => null);
  if (!seller?.userId) return 0;
  const rows = await prisma.couponRedemption
    .findMany({
      where: {
        userId: seller.userId,
        subscriptionId: { not: null },
        createdAt: { gte: startOfCurrentMonth() },
      },
      include: { coupon: { select: { bonusLeadCredits: true } } },
    })
    .catch(() => []);
  return rows.reduce((s, r) => s + (r.coupon?.bonusLeadCredits || 0), 0);
}

export async function getLeadUsageSummary(sellerId: string, plan: MembershipTier): Promise<LeadUsageSummary> {
  const baseLimit = getLeadLimit(plan);
  const bonus = baseLimit === null ? 0 : await getMonthlyBonusLeadCredits(sellerId);
  const limit = baseLimit === null ? null : baseLimit + bonus;
  const used = await getMonthlyLeadUsage(sellerId);
  return {
    plan,
    used,
    limit,
    remaining: limit === null ? null : Math.max(0, limit - used),
    resetsAt: limit === null ? null : startOfNextMonth(),
  };
}

// Checks whether the seller can unlock a *new* lead right now. Already-
// unlocked leads always pass (never re-blocked or re-charged), which is
// why callers should check isLeadUnlocked first for a friendlier flow, but
// this is also safe to call directly since it re-checks internally.
export async function canUnlockLead(
  sellerId: string,
  plan: MembershipTier,
  leadType: LeadCreditType,
  leadId: string
): Promise<boolean> {
  const baseLimit = getLeadLimit(plan);
  if (baseLimit === null) return true; // unlimited plan
  if (await isLeadUnlocked(sellerId, leadType, leadId)) return true;
  const bonus = await getMonthlyBonusLeadCredits(sellerId);
  const used = await getMonthlyLeadUsage(sellerId);
  return used < baseLimit + bonus;
}

// Idempotent: calling this more than once for the same (seller, lead) is a
// no-op after the first call, thanks to the unique constraint. Callers
// should still gate on canUnlockLead() beforehand so a seller who's out of
// credits gets a clear error instead of a silent no-op.
export async function consumeLeadCredit(
  sellerId: string,
  leadType: LeadCreditType,
  leadId: string
): Promise<void> {
  try {
    await prisma.leadCreditUsage.create({ data: { sellerId, leadType, leadId } });
  } catch (err) {
    // P2002 = unique constraint violation — lead was already unlocked
    // (e.g. a double-click, or unlocked via a different action first).
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return;
    throw err;
  }
}
