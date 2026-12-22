// Hourly sweep: pushes a "boost expiring soon" notification to a seller
// once their ACTIVE ProductBoost has <24h left, and flips the boost's own
// status to EXPIRED once its window has actually passed.
//
// This is the first scheduled job in this codebase — nothing else here
// currently runs on a timer, everything else fires off a request. See
// node-cron's README for the five-field cron syntax if you need to change
// the schedule below.

import cron from "node-cron";
import { prisma } from "../lib/prisma";
import { notify } from "../lib/notify";
import { withCronLease } from "../services/cronLock.service";

const EXPIRING_WINDOW_MS = 24 * 60 * 60 * 1000;

export async function runBoostExpirySweep() {
  const now = new Date();
  const soon = new Date(now.getTime() + EXPIRING_WINDOW_MS);

  // 1. Notify sellers whose boost enters its last 24h since the previous run.
  const expiringSoon = await prisma.productBoost.findMany({
    where: { status: "ACTIVE", endAt: { gte: now, lte: soon }, expiryNotifiedAt: null },
    include: { seller: { select: { userId: true } }, product: { select: { name: true } } },
  });

  for (const boost of expiringSoon) {
    const hoursLeft = Math.max(1, Math.round((boost.endAt!.getTime() - now.getTime()) / (60 * 60 * 1000)));
    try {
      await notify({
        userId: boost.seller.userId,
        type: "BOOST_EXPIRING",
        message: `Your boost on "${boost.product.name}" expires in about ${hoursLeft}h.`,
        link: "/dashboard/seller",
      });
      await prisma.productBoost.update({ where: { id: boost.id }, data: { expiryNotifiedAt: now } });
    } catch {
      // best-effort — a failed notify shouldn't stop the rest of the sweep,
      // and leaving expiryNotifiedAt unset just means this boost is
      // retried on the next hourly run.
    }
  }

  // 2. Flip anything whose window has actually closed — boost.routes.ts's
  // read paths already filter live listings by endAt, so this doesn't fix
  // a correctness bug, just keeps `status` truthful for anything that
  // reads it directly (e.g. SellerDashboard's boost list, admin tooling).
  await prisma.productBoost.updateMany({
    where: { status: "ACTIVE", endAt: { lt: now } },
    data: { status: "EXPIRED" },
  });
}

export async function resetDailyAdCampaignBudgets() {
  await prisma.adCampaign.updateMany({
    where: { spentToday: { gt: 0 } },
    data: { spentToday: 0 },
  });
}

export function startBoostExpiryJob() {
  // Every hour, on the hour, protected by a distributed CronLease lock.
  withCronLease("boost_expiry_sweep", 10 * 60 * 1000, runBoostExpirySweep).catch(() => undefined);
  cron.schedule("0 * * * *", () => {
    withCronLease("boost_expiry_sweep", 10 * 60 * 1000, runBoostExpirySweep).catch(() => undefined);
  });
  // Reset daily AdCampaign spend counters each midnight so campaigns aren't permanently capped.
  cron.schedule("0 0 * * *", () => {
    withCronLease("ad_daily_budget_reset", 10 * 60 * 1000, resetDailyAdCampaignBudgets).catch(() => undefined);
  });
}

