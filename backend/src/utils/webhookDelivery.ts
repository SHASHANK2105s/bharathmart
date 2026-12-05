import crypto from "crypto";
import { prisma } from "../lib/prisma";
import { enqueueDurableJob } from "../services/jobQueue.service";
import { isSafeRemoteUrlAsync } from "./urlValidator";
import { logger } from "../lib/logger";

export type WebhookEvent = "order.placed" | "order.status_changed";

interface WebhookPayload {
  event: WebhookEvent;
  orderId: string;
  status: string;
  totalAmount: number;
  createdAt: string;
}

/**
 * Enqueue durable, retry-with-backoff webhook deliveries for every active SellerApiKey
 * webhook endpoint (with SSRF guard). Never silently discards failures.
 */
export async function deliverOrderWebhook(sellerId: string, event: WebhookEvent, payload: WebhookPayload) {
  try {
    const keysWithWebhook = await prisma.sellerApiKey.findMany({
      where: { sellerId, revokedAt: null, webhookUrl: { not: null } },
    });
    if (keysWithWebhook.length === 0) return;

    await Promise.all(
      keysWithWebhook.map(async (key) => {
        if (!key.webhookSecret) {
          logger.warn("Skipped webhook delivery: missing signing secret", { sellerId, keyId: key.id });
          return;
        }

        const validation = await isSafeRemoteUrlAsync(key.webhookUrl as string, {
          allowHttp: process.env.NODE_ENV !== "production",
        });
        if (!validation.safe) {
          logger.warn("Blocked unsafe webhook URL (SSRF)", { sellerId, keyId: key.id, reason: validation.reason });
          return;
        }

        const dedupKey = `wh_${key.id}_${event}_${payload.orderId}_${payload.status}`;
        await enqueueDurableJob({
          jobType: "WEBHOOK_DELIVERY",
          dedupKey,
          priority: 3,
          maxAttempts: 5,
          timeoutMs: 8000,
          payload: {
            sellerId,
            keyId: key.id,
            webhookUrl: key.webhookUrl,
            webhookSecret: key.webhookSecret,
            event,
            data: payload,
          },
        });
      }),
    );
  } catch (err: any) {
    logger.error("Failed to enqueue seller order webhook", { sellerId, event, error: err?.message });
  }
}
