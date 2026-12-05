import os from "os";
import { prisma } from "../lib/prisma";
import { logger } from "../lib/logger";

const INSTANCE_ID = `${os.hostname()}-${process.pid}`;

/**
 * Distributed PostgreSQL lease for scheduled cron jobs so multi-replica
 * deployments never execute duplicate sweeps or double-charge subscriptions.
 */
export async function withCronLease<T>(
  jobName: string,
  leaseTtlMs: number,
  fn: () => Promise<T>,
): Promise<{ acquired: boolean; result?: T; error?: string }> {
  const now = new Date();
  const leaseUntil = new Date(now.getTime() + leaseTtlMs);

  let acquired = false;
  try {
    // Atomic upsert / lease claim inside a serializable-safe check
    await prisma.$transaction(async (tx) => {
      const existing = await tx.cronLease.findUnique({ where: { jobName } });
      if (!existing) {
        await tx.cronLease.create({
          data: { jobName, lockedBy: INSTANCE_ID, leaseUntil, lastRunAt: now, lastStatus: "RUNNING" },
        });
        acquired = true;
        return;
      }

      if (existing.leaseUntil <= now || existing.lockedBy === INSTANCE_ID) {
        const updated = await tx.cronLease.updateMany({
          where: {
            jobName,
            OR: [{ leaseUntil: { lte: now } }, { lockedBy: INSTANCE_ID }],
          },
          data: { lockedBy: INSTANCE_ID, leaseUntil, lastRunAt: now, lastStatus: "RUNNING", lastError: null },
        });
        acquired = updated.count > 0;
      }
    });
  } catch (err: any) {
    logger.warn("CronLease acquisition failed", { jobName, error: err?.message });
    return { acquired: false, error: err?.message };
  }

  if (!acquired) {
    return { acquired: false };
  }

  try {
    const result = await fn();
    await prisma.cronLease
      .update({
        where: { jobName },
        data: { leaseUntil: new Date(), lastStatus: "SUCCESS", lastError: null },
      })
      .catch(() => undefined);
    return { acquired: true, result };
  } catch (err: any) {
    const msg = err?.message || String(err);
    await prisma.cronLease
      .update({
        where: { jobName },
        data: { leaseUntil: new Date(), lastStatus: "FAILED", lastError: msg.slice(0, 500) },
      })
      .catch(() => undefined);
    logger.error("Cron job execution failed", { jobName, error: msg });
    return { acquired: true, error: msg };
  }
}
