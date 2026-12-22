import { Coupon, PrismaClient } from "@prisma/client";
import { percentOfPaise, toPaise } from "./money";

export type CouponScope = "ORDER" | "SUBSCRIPTION" | "BUYER_PRIME" | "SERVICE";

export function computeCouponDiscountPaise(coupon: Pick<Coupon, "discountType" | "discountValue" | "maxDiscountAmount">, eligiblePaise: number): number {
  if (eligiblePaise <= 0) return 0;
  let discountPaise =
    coupon.discountType === "PERCENT"
      ? percentOfPaise(eligiblePaise, coupon.discountValue)
      : toPaise(coupon.discountValue);

  if (coupon.maxDiscountAmount != null && coupon.maxDiscountAmount > 0) {
    discountPaise = Math.min(discountPaise, toPaise(coupon.maxDiscountAmount));
  }
  return Math.min(discountPaise, eligiblePaise);
}

export async function evaluateCouponEligibility(
  prisma: PrismaClient,
  params: {
    coupon: Coupon | null;
    userId: string;
    scope: CouponScope;
    eligiblePaise: number;
  }
): Promise<{ ok: true; discountPaise: number } | { ok: false; status: number; error: string }> {
  const { coupon, userId, scope, eligiblePaise } = params;
  if (!coupon || !coupon.active) {
    return { ok: false, status: 400, error: "Invalid or inactive coupon code" };
  }

  const now = new Date();
  if (coupon.startsAt && coupon.startsAt > now) {
    return { ok: false, status: 400, error: "This coupon promotion has not started yet" };
  }
  if (coupon.expiresAt && coupon.expiresAt < now) {
    return { ok: false, status: 400, error: "This coupon has expired" };
  }
  if (coupon.usageLimit != null && coupon.usedCount >= coupon.usageLimit) {
    return { ok: false, status: 400, error: "This coupon has reached its usage limit" };
  }
  if (coupon.applicableTo !== "ALL" && coupon.applicableTo !== scope) {
    return {
      ok: false,
      status: 400,
      error: `This coupon is valid only for ${coupon.applicableTo.toLowerCase().replace("_", " ")} checkouts`,
    };
  }
  if (coupon.targetUserIds.length > 0 && !coupon.targetUserIds.includes(userId)) {
    return { ok: false, status: 403, error: "This coupon is restricted to eligible customer accounts" };
  }

  if (coupon.perUserLimit != null && coupon.perUserLimit > 0) {
    const userUses = await prisma.couponRedemption
      .count({ where: { couponId: coupon.id, userId } })
      .catch(() => 0);
    if (userUses >= coupon.perUserLimit) {
      return {
        ok: false,
        status: 400,
        error: `You have already used this coupon (${userUses}/${coupon.perUserLimit} allowed per account)`,
      };
    }
  }

  if (coupon.firstOrderOnly || coupon.targetSegment === "NEW_BUYERS") {
    const priorOrders = await prisma.order.count({
      where: { buyerId: userId, status: { not: "CANCELLED" } },
    });
    if (priorOrders > 0) {
      return { ok: false, status: 400, error: "This promotional voucher is valid only for first-time buyers" };
    }
  }

  if (coupon.primeOnly || coupon.targetSegment === "PRIME_ONLY") {
    const mem = await prisma.buyerMembership.findUnique({ where: { buyerId: userId } });
    const isPrime = Boolean(mem && mem.tier === "PRIME" && mem.paymentStatus === "ACTIVE" && (!mem.endDate || mem.endDate > now));
    if (!isPrime) {
      return { ok: false, status: 403, error: "This exclusive coupon is unlocked for BharathMart Prime members only" };
    }
  }

  if (coupon.targetSegment === "REPEAT_BUYERS") {
    const deliveredOrders = await prisma.order.count({
      where: { buyerId: userId, status: "DELIVERED" },
    });
    if (deliveredOrders < 1) {
      return { ok: false, status: 403, error: "This Brand Tailored Loyalty coupon requires at least 1 completed order" };
    }
  }

  if (coupon.targetSegment === "B2B_VERIFIED") {
    const userRow = await prisma.user.findUnique({
      where: { id: userId },
      select: { accountType: true, buyerProfile: { select: { verificationStatus: true, gstNo: true } } },
    });
    const isB2b =
      userRow?.accountType === "B2B" ||
      userRow?.buyerProfile?.verificationStatus === "VERIFIED" ||
      Boolean(userRow?.buyerProfile?.gstNo);
    if (!isB2b) {
      return { ok: false, status: 403, error: "This wholesale voucher requires a B2B or GST-verified business account" };
    }
  }

  if (coupon.minOrderAmount != null && eligiblePaise < toPaise(coupon.minOrderAmount)) {
    return { ok: false, status: 400, error: `This coupon requires at least ₹${coupon.minOrderAmount} of eligible items` };
  }

  const discountPaise = computeCouponDiscountPaise(coupon, eligiblePaise);
  return { ok: true, discountPaise };
}
