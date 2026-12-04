import { Router } from "express";
import crypto from "crypto";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth } from "../middleware/auth";
import { notify } from "../lib/notify";

// Buyer loyalty points + referral program (gap-analysis item #2). See the
// schema comments on LoyaltyAccount/LoyaltyTransaction/Referral for the
// data model — this file is the earn/redeem/referral-reward logic plus
// the buyer-facing read routes. Points are earned on DELIVERED (see the
// hook this file exports, called from order.routes.ts's status-transition
// handler) and redeemed at checkout (see order.routes.ts's checkout
// route, which imports POINT_VALUE_RUPEES from here).
const router = Router();

// Single-tier rates — see the schema comment on this same choice
// elsewhere (DisputeCase.slaDueAt) for why these are constants here
// rather than a policy table: there's only ever been the one tier so far.
export const EARN_PER_RUPEES_SPENT = 100; // 1 point per ₹100 of an order's totalAmount, floored
export const POINT_VALUE_RUPEES = 1; // 1 point = ₹1 off at checkout
export const REFERRAL_BONUS_POINTS = 100; // paid to BOTH referrer and referee

const referralCodeAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I — easy to read/type/share
function generateReferralCode(length = 8): string {
  // Same plain crypto.randomBytes approach this codebase already uses for
  // every other random token (see jwt.ts, otp.ts) rather than pulling in
  // a dependency (e.g. nanoid) for an 8-character code.
  const bytes = crypto.randomBytes(length);
  let code = "";
  for (let i = 0; i < length; i++) code += referralCodeAlphabet[bytes[i] % referralCodeAlphabet.length];
  return code;
}

async function getOrCreateAccount(userId: string) {
  const existing = await prisma.loyaltyAccount.findUnique({ where: { userId } });
  if (existing) return existing;
  return prisma.loyaltyAccount.create({ data: { userId } });
}

// Called from order.routes.ts once an order reaches DELIVERED. Awards
// floor(totalAmount / EARN_PER_RUPEES_SPENT) points — best-effort, same
// as this codebase's other post-status-change side effects (shipment
// creation, emails): never throws into the caller, a points-earning bug
// shouldn't block a delivery status update from saving.
export async function earnPointsForDeliveredOrder(order: { id: string; buyerId: string; totalAmount: number }) {
  const points = Math.floor(order.totalAmount / EARN_PER_RUPEES_SPENT);
  if (points <= 0) return;
  try {
    const account = await getOrCreateAccount(order.buyerId);
    const awarded = await prisma.$transaction(async (tx) => {
      const existing = await tx.loyaltyTransaction.findFirst({
        where: { accountId: account.id, orderId: order.id, type: "EARNED_ORDER" },
      });
      if (existing) return false;
      await tx.loyaltyTransaction.create({
        data: { accountId: account.id, type: "EARNED_ORDER", points, orderId: order.id, note: `Order #${order.id.slice(-8)}` },
      });
      await tx.loyaltyAccount.update({ where: { id: account.id }, data: { balance: { increment: points } } });
      return true;
    });
    if (awarded) {
      notify({
        userId: order.buyerId,
        type: "ORDER_STATUS",
        message: `You earned ${points} loyalty points on order #${order.id.slice(-8)}.`,
        link: "/dashboard/buyer",
      });
    }
  } catch (err) {
    console.error(`Failed to award loyalty points for order ${order.id}:`, err);
  }
}

// Called from the same DELIVERED hook, right after earnPointsForDeliveredOrder
// — separate function because "did they earn points" and "is this their
// referral-qualifying first order" are independent questions, even though
// both fire off the same event. No-ops instantly (one indexed lookup) for
// the overwhelming majority of orders that aren't a referred buyer's
// first one.
export async function awardReferralBonusIfEligible(order: { id: string; buyerId: string }) {
  try {
    const referral = await prisma.referral.findUnique({ where: { refereeUserId: order.buyerId } });
    if (!referral || referral.rewarded) return;

    // "First completed order" — the spec's exact phrase. Guards against
    // farming the bonus with an account that already has an earlier
    // delivered order before this dispute... no wait, before this
    // referral even existed, or against re-triggering on a SECOND
    // delivered order after the first already paid out (the `rewarded`
    // check above already covers that second case; this covers a referee
    // who signed up with a code after already having older deliveries,
    // which shouldn't happen in practice since the code is only usable at
    // signup, but costs nothing to check explicitly rather than assume).
    const priorDeliveredCount = await prisma.order.count({
      where: { buyerId: order.buyerId, status: "DELIVERED", id: { not: order.id } },
    });
    if (priorDeliveredCount > 0) return;

    const [referrerAccount, refereeAccount] = await Promise.all([
      getOrCreateAccount(referral.referrerUserId),
      getOrCreateAccount(referral.refereeUserId),
    ]);

    await prisma.$transaction([
      prisma.loyaltyTransaction.create({
        data: {
          accountId: referrerAccount.id,
          type: "REFERRAL_BONUS_REFERRER",
          points: REFERRAL_BONUS_POINTS,
          note: "Referral bonus — your invite made their first purchase",
        },
      }),
      prisma.loyaltyAccount.update({ where: { id: referrerAccount.id }, data: { balance: { increment: REFERRAL_BONUS_POINTS } } }),
      prisma.loyaltyTransaction.create({
        data: {
          accountId: refereeAccount.id,
          type: "REFERRAL_BONUS_REFEREE",
          points: REFERRAL_BONUS_POINTS,
          note: "Referral bonus — thanks for joining via a friend's link",
        },
      }),
      prisma.loyaltyAccount.update({ where: { id: refereeAccount.id }, data: { balance: { increment: REFERRAL_BONUS_POINTS } } }),
      prisma.referral.update({ where: { id: referral.id }, data: { rewarded: true, rewardedAt: new Date() } }),
    ]);

    for (const userId of [referral.referrerUserId, referral.refereeUserId]) {
      notify({
        userId,
        type: "ORDER_STATUS",
        message: `You earned ${REFERRAL_BONUS_POINTS} referral bonus points!`,
        link: "/dashboard/buyer",
      });
    }
  } catch (err) {
    console.error(`Failed to award referral bonus for order ${order.id}:`, err);
  }
}

router.use(requireAuth);

router.get("/me", async (req: AuthedRequest, res, next) => {
  try {
    const account = await prisma.loyaltyAccount.findUnique({
      where: { userId: req.user!.id },
      include: { transactions: { orderBy: { createdAt: "desc" }, take: 50 } },
    });
    res.json({
      balance: account?.balance ?? 0,
      transactions: account?.transactions ?? [],
      pointValueRupees: POINT_VALUE_RUPEES,
      earnPerRupeesSpent: EARN_PER_RUPEES_SPENT,
    });
  } catch (err) {
    next(err);
  }
});

// Get-or-create the caller's referral code, plus their referral history.
// Generation is lazy (see the schema comment on User.referralCode) — most
// visits to this route ARE the first touch, so this doubles as the
// "create" endpoint; there's no separate POST.
router.get("/referral", async (req: AuthedRequest, res, next) => {
  try {
    let user = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!user) return res.status(404).json({ error: "User not found" });

    if (!user.referralCode) {
      // Collision odds on an 8-char, 32-symbol alphabet are astronomically
      // low, but the unique constraint is the real guarantee — retry a
      // couple of times on the off chance, rather than trusting odds alone.
      for (let attempt = 0; attempt < 5 && !user.referralCode; attempt++) {
        try {
          user = await prisma.user.update({ where: { id: user.id }, data: { referralCode: generateReferralCode() } });
        } catch {
          // unique constraint hit — loop and try a fresh code
        }
      }
      if (!user.referralCode) return res.status(500).json({ error: "Couldn't generate a referral code — please try again." });
    }

    const referrals = await prisma.referral.findMany({
      where: { referrerUserId: user.id },
      include: { referee: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
    });

    res.json({
      referralCode: user.referralCode,
      bonusPoints: REFERRAL_BONUS_POINTS,
      referrals: referrals.map((r) => ({
        refereeName: r.referee.name,
        rewarded: r.rewarded,
        createdAt: r.createdAt,
        rewardedAt: r.rewardedAt,
      })),
    });
  } catch (err) {
    next(err);
  }
});

export default router;
