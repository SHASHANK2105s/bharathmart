// Webhook delivery on order events, to a seller's own configured URL
// (Phase 8, optional half of the seller API). Fire-and-forget, best-effort
// — no retry queue/backoff (see this phase's "deliberately out of scope"
// note in RELEASE-PREP-NOTES.md); a delivery failure is logged, not
// retried, same honesty as this codebase's other "not production-grade
// yet" integrations (paymentAdapter.ts's recurring-charge disclaimer,
// etc.).
import crypto from "crypto";
import { prisma } from "../lib/prisma";
import { isSafeRemoteUrlAsync } from "./urlValidator";

export type WebhookEvent = "order.placed" | "order.status_changed";

interface WebhookPayload {
  event: WebhookEvent;
  orderId: string;
  status: string;
  totalAmount: number;
  createdAt: string;
}

export async function deliverOrderWebhook(sellerId: string, event: WebhookEvent, payload: WebhookPayload) {
  try {
    const keysWithWebhook = await prisma.sellerApiKey.findMany({
      where: { sellerId, revokedAt: null, webhookUrl: { not: null } },
    });
    if (keysWithWebhook.length === 0) return;

    const body = JSON.stringify(payload);
    await Promise.all(
      keysWithWebhook.map(async (key) => {
        try {
          if (!key.webhookSecret) {
            console.warn(`[Security:Webhook] Skipped webhook delivery for seller ${sellerId}, key ${key.id}: missing signing secret`);
            return;
          }

          const validation = await isSafeRemoteUrlAsync(key.webhookUrl as string, {
            allowHttp: process.env.NODE_ENV !== "production",
          });
          if (!validation.safe) {
            console.warn(`[Security:SSRF] Blocked unsafe webhook URL for seller ${sellerId}, key ${key.id}: ${validation.reason}`);
            return;
          }

          const timestamp = Math.floor(Date.now() / 1000).toString();
          const signature = crypto.createHmac("sha256", key.webhookSecret).update(`${timestamp}.${body}`).digest("hex");
          const legacySignature = crypto.createHmac("sha256", key.webhookSecret).update(body).digest("hex");
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 5000);
          try {
            await fetch(key.webhookUrl as string, {
              method: "POST",
              redirect: "error",
              headers: {
                "Content-Type": "application/json",
                "X-BharathMart-Timestamp": timestamp,
                "X-BharathMart-Signature": signature,
                "X-BharathMart-Event": event,
                "X-TechnoMart-Signature": legacySignature,
                "X-TechnoMart-Event": event,
              },
              body,
              signal: controller.signal,
            });
          } finally {
            clearTimeout(timeout);
          }
        } catch (err) {
          console.error(`Webhook delivery failed for seller ${sellerId}, key ${key.id}, url ${key.webhookUrl}:`, err);
        }
      })
    );
  } catch (err) {
    console.error(`Failed to look up webhook config for seller ${sellerId}:`, err);
  }
}

