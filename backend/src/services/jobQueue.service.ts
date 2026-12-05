import os from "os";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { logger, getCorrelationId, runWithCorrelation } from "../lib/logger";
import { raiseOperationalAlert } from "./observability.service";

export type JobHandler = (payload: Record<string, any>, ctx: { jobId: string; attempts: number; correlationId?: string }) => Promise<any>;

const handlers = new Map<string, JobHandler>();
const WORKER_ID = `${os.hostname()}-${process.pid}`;
const STALE_LOCK_MS = 2 * 60 * 1000; // Reclaim RUNNING jobs whose worker hasn't completed/renewed in 2m

let workerTimer: NodeJS.Timeout | null = null;
let heartbeatTimer: NodeJS.Timeout | null = null;
let processedCount = 0;
let failedCount = 0;
let activeJobs = 0;

export function registerJobHandler(jobType: string, handler: JobHandler) {
  handlers.set(jobType, handler);
}

export function getRegisteredJobTypes(): string[] {
  return Array.from(handlers.keys());
}

export async function enqueueDurableJob(input: {
  jobType: string;
  payload: Record<string, any>;
  priority?: number;
  dedupKey?: string;
  maxAttempts?: number;
  timeoutMs?: number;
  runAt?: Date;
  correlationId?: string;
}) {
  const correlationId = input.correlationId || getCorrelationId() || undefined;
  const priority = Math.min(10, Math.max(1, input.priority ?? 5));

  if (input.dedupKey) {
    const existing = await prisma.backgroundJob.findUnique({ where: { dedupKey: input.dedupKey } });
    if (existing) {
      return { job: existing, deduplicated: true };
    }
  }

  try {
    const job = await prisma.backgroundJob.create({
      data: {
        jobType: input.jobType,
        dedupKey: input.dedupKey ?? null,
        priority,
        status: "PENDING",
        payload: input.payload as Prisma.InputJsonValue,
        maxAttempts: input.maxAttempts ?? 4,
        timeoutMs: input.timeoutMs ?? 30_000,
        runAt: input.runAt ?? new Date(),
        correlationId: correlationId ?? null,
      },
    });
    return { job, deduplicated: false };
  } catch (err: any) {
    // Handle concurrent dedupKey race cleanly
    if (err?.code === "P2002" && input.dedupKey) {
      const existing = await prisma.backgroundJob.findUnique({ where: { dedupKey: input.dedupKey } });
      if (existing) return { job: existing, deduplicated: true };
    }
    throw err;
  }
}

export async function recoverStaleLockedJobs(staleBefore = new Date(Date.now() - STALE_LOCK_MS)): Promise<number> {
  const stale = await prisma.backgroundJob.findMany({
    where: {
      status: "RUNNING",
      lockedAt: { lt: staleBefore },
    },
    take: 50,
  });

  let recovered = 0;
  for (const job of stale) {
    const nextAttempts = job.attempts + 1;
    if (nextAttempts >= job.maxAttempts) {
      await moveJobToDeadLetter(job.id, `Worker crash / lease timeout (worker=${job.lockedBy})`, nextAttempts);
    } else {
      await prisma.backgroundJob.updateMany({
        where: { id: job.id, status: "RUNNING" },
        data: {
          status: "PENDING",
          attempts: nextAttempts,
          lockedBy: null,
          lockedAt: null,
          lastError: `Reclaimed after worker lease timeout (${job.lockedBy})`,
          runAt: new Date(Date.now() + Math.pow(2, nextAttempts) * 1000),
        },
      });
    }
    recovered += 1;
  }
  return recovered;
}

async function moveJobToDeadLetter(jobId: string, errorMessage: string, attempts: number) {
  const job = await prisma.backgroundJob.findUnique({ where: { id: jobId } });
  if (!job) return null;

  const dlq = await prisma.$transaction(async (tx) => {
    await tx.backgroundJob.update({
      where: { id: job.id },
      data: {
        status: "DEAD_LETTER",
        attempts,
        lastError: errorMessage.slice(0, 1000),
        lockedBy: null,
        lockedAt: null,
        completedAt: new Date(),
      },
    });
    return tx.deadLetterJob.create({
      data: {
        originalJobId: job.id,
        jobType: job.jobType,
        payload: job.payload as Prisma.InputJsonValue,
        errorMessage: errorMessage.slice(0, 1000),
        attempts,
      },
    });
  });

  await raiseOperationalAlert({
    alertKey: `DLQ_${job.jobType}_${job.id}`,
    category: "JOB_FAILURE",
    severity: "HIGH",
    title: `Background job ${job.jobType} moved to Dead Letter Queue`,
    description: `Job ${job.id} failed after ${attempts} attempts: ${errorMessage.slice(0, 300)}`,
    entityType: "DeadLetterJob",
    entityId: dlq.id,
    drillDownPath: "/admin?tab=jobs",
  });

  return dlq;
}

export async function processNextDurableJob(): Promise<{ processed: boolean; jobId?: string; status?: string }> {
  const now = new Date();
  const candidate = await prisma.backgroundJob.findFirst({
    where: {
      status: "PENDING",
      runAt: { lte: now },
    },
    orderBy: [{ priority: "asc" }, { runAt: "asc" }, { createdAt: "asc" }],
  });

  if (!candidate) return { processed: false };

  // Optimistic atomic claim
  const claimed = await prisma.backgroundJob.updateMany({
    where: { id: candidate.id, status: "PENDING" },
    data: {
      status: "RUNNING",
      lockedBy: WORKER_ID,
      lockedAt: now,
      startedAt: now,
    },
  });

  if (claimed.count === 0) return { processed: false };

  const handler = handlers.get(candidate.jobType);
  if (!handler) {
    const errMsg = `No registered handler for jobType "${candidate.jobType}"`;
    await moveJobToDeadLetter(candidate.id, errMsg, candidate.attempts + 1);
    failedCount += 1;
    return { processed: true, jobId: candidate.id, status: "DEAD_LETTER" };
  }

  activeJobs += 1;
  const runJob = async () => {
    const timeoutMs = Math.max(1000, candidate.timeoutMs || 30_000);
    let timer: NodeJS.Timeout | undefined;
    try {
      const result = await Promise.race([
        handler((candidate.payload as Record<string, any>) || {}, {
          jobId: candidate.id,
          attempts: candidate.attempts + 1,
          correlationId: candidate.correlationId || undefined,
        }),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error(`Job timed out after ${timeoutMs}ms`)), timeoutMs);
        }),
      ]);
      if (timer) clearTimeout(timer);

      await prisma.backgroundJob.update({
        where: { id: candidate.id },
        data: {
          status: "COMPLETED",
          attempts: candidate.attempts + 1,
          result: result !== undefined ? (result as Prisma.InputJsonValue) : undefined,
          completedAt: new Date(),
          lockedBy: null,
          lockedAt: null,
          lastError: null,
        },
      });
      processedCount += 1;
      return { processed: true, jobId: candidate.id, status: "COMPLETED" };
    } catch (err: any) {
      if (timer) clearTimeout(timer);
      const errMsg = err?.message || String(err);
      const nextAttempts = candidate.attempts + 1;
      failedCount += 1;

      if (nextAttempts < candidate.maxAttempts) {
        const backoffMs = Math.min(300_000, Math.pow(2, nextAttempts) * 1000);
        await prisma.backgroundJob.update({
          where: { id: candidate.id },
          data: {
            status: "PENDING",
            attempts: nextAttempts,
            lastError: errMsg.slice(0, 1000),
            runAt: new Date(Date.now() + backoffMs),
            lockedBy: null,
            lockedAt: null,
          },
        });
        logger.warn("Background job scheduled for retry", {
          jobId: candidate.id,
          jobType: candidate.jobType,
          attempt: nextAttempts,
          backoffMs,
          error: errMsg,
        });
        return { processed: true, jobId: candidate.id, status: "RETRY_SCHEDULED" };
      } else {
        await moveJobToDeadLetter(candidate.id, errMsg, nextAttempts);
        logger.error("Background job moved to dead-letter queue", {
          jobId: candidate.id,
          jobType: candidate.jobType,
          attempts: nextAttempts,
          error: errMsg,
        });
        return { processed: true, jobId: candidate.id, status: "DEAD_LETTER" };
      }
    } finally {
      activeJobs = Math.max(0, activeJobs - 1);
    }
  };

  if (candidate.correlationId) {
    return runWithCorrelation({ correlationId: candidate.correlationId }, runJob);
  }
  return runJob();
}

export async function drainPendingJobs(limit = 20): Promise<number> {
  await recoverStaleLockedJobs();
  let count = 0;
  for (let i = 0; i < limit; i++) {
    const res = await processNextDurableJob();
    if (!res.processed) break;
    count += 1;
  }
  return count;
}

export async function replayDeadLetterJob(dlqId: string, actorId?: string) {
  const dlq = await prisma.deadLetterJob.findUnique({ where: { id: dlqId } });
  if (!dlq) throw new Error("Dead-letter job not found");
  if (dlq.replayedAt) return { alreadyReplayed: true, dlq };

  const { job } = await enqueueDurableJob({
    jobType: dlq.jobType,
    payload: (dlq.payload as Record<string, any>) || {},
    priority: 2,
    maxAttempts: 3,
  });

  const updated = await prisma.deadLetterJob.update({
    where: { id: dlq.id },
    data: {
      replayedAt: new Date(),
      replayedById: actorId ?? null,
      replayedJobId: job.id,
    },
  });

  return { alreadyReplayed: false, dlq: updated, newJob: job };
}

export async function updateWorkerHeartbeat(status = "ACTIVE") {
  try {
    await prisma.workerHeartbeat.upsert({
      where: { workerId: WORKER_ID },
      update: {
        hostname: os.hostname(),
        pid: process.pid,
        status,
        activeJobs,
        processedCount,
        failedCount,
        lastSeenAt: new Date(),
      },
      create: {
        workerId: WORKER_ID,
        hostname: os.hostname(),
        pid: process.pid,
        status,
        activeJobs,
        processedCount,
        failedCount,
      },
    });
  } catch {
    // non-fatal
  }
}

export async function getDurableQueueMetrics() {
  try {
    const [pending, running, completed, deadLetterCount, deadLetters, workers, recentJobs] = await Promise.all([
      prisma.backgroundJob.count({ where: { status: "PENDING" } }),
      prisma.backgroundJob.count({ where: { status: "RUNNING" } }),
      prisma.backgroundJob.count({ where: { status: "COMPLETED" } }),
      prisma.deadLetterJob.count({ where: { replayedAt: null } }),
      prisma.deadLetterJob.findMany({ orderBy: { createdAt: "desc" }, take: 30 }),
      prisma.workerHeartbeat.findMany({ orderBy: { lastSeenAt: "desc" }, take: 10 }),
      prisma.backgroundJob.findMany({ orderBy: { createdAt: "desc" }, take: 40 }),
    ]);

    return {
      queued: pending,
      active: running,
      completed,
      failed: deadLetterCount,
      deadLetterCount,
      deadLetters,
      workers,
      recentJobs,
      registeredTypes: getRegisteredJobTypes(),
    };
  } catch {
    return {
      queued: 0,
      active: activeJobs,
      completed: processedCount,
      failed: failedCount,
      deadLetterCount: 0,
      deadLetters: [],
      workers: [],
      recentJobs: [],
      registeredTypes: getRegisteredJobTypes(),
    };
  }
}

export function startDurableJobWorker() {
  if (workerTimer) return;
  updateWorkerHeartbeat("ACTIVE").catch(() => undefined);

  workerTimer = setInterval(() => {
    drainPendingJobs(10).catch((err) => {
      logger.error("Worker tick failed", { error: err?.message });
    });
  }, 5000);

  heartbeatTimer = setInterval(() => {
    updateWorkerHeartbeat("ACTIVE").catch(() => undefined);
  }, 30_000);
}

export async function stopDurableJobWorker() {
  if (workerTimer) {
    clearInterval(workerTimer);
    workerTimer = null;
  }
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  await updateWorkerHeartbeat("STOPPED");
}
