import { Router, Request, Response } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { getPaymentProvider } from "../modules/payments/paymentProviderFactory";
import { CashfreePaymentProvider } from "../modules/payments/providers/CashfreePaymentProvider";
import { paymentService } from "../modules/payments/services/PaymentService";
import { confirmCashfreePaymentForGroup, cancelPendingCashfreeGroup } from "./order.routes";
import { POPULAR_UPI_HANDLES, UPI_APPS, validateUpiVpaSyntax } from "../utils/upi";
import { isRazorpayEnabled, validateRazorpayVpa } from "../utils/paymentAdapter";
import { recordWebhookEventLog } from "../services/ledger.service";

const router = Router();

// Public UPI app catalog & popular VPA handles (used by web + mobile Amazon-style UPI picker)
router.get("/upi/apps", (_req, res) => {
  res.json({
    apps: UPI_APPS,
    popularHandles: POPULAR_UPI_HANDLES,
  });
});

// Verify a customer's UPI ID / VPA (syntax + NPCI PSP handle detection, plus live Razorpay VPA lookup when enabled)
router.post("/upi/verify-vpa", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const schema = z.object({
      vpa: z.string().trim().min(3).max(320),
    });
    const { vpa } = schema.parse(req.body);
    const syntaxResult = validateUpiVpaSyntax(vpa);
    if (!syntaxResult.valid) {
      return res.status(400).json({
        valid: false,
        vpa: syntaxResult.normalizedVpa,
        error: syntaxResult.error,
      });
    }

    if (isRazorpayEnabled()) {
      try {
        const gwResult = await validateRazorpayVpa(syntaxResult.normalizedVpa);
        if (gwResult) {
          if (!gwResult.valid) {
            return res.status(400).json({
              valid: false,
              vpa: syntaxResult.normalizedVpa,
              verifiedByGateway: true,
              error: "This UPI ID could not be verified. Please double-check and try again.",
            });
          }
          return res.json({
            valid: true,
            vpa: gwResult.vpa,
            customerName: gwResult.customerName,
            appId: syntaxResult.appId,
            appName: syntaxResult.appName,
            bankName: syntaxResult.bankName,
            verifiedByGateway: true,
          });
        }
      } catch {
        // Non-fatal: fall back to NPCI format + handle recognition below
      }
    }

    return res.json({
      valid: true,
      vpa: syntaxResult.normalizedVpa,
      appId: syntaxResult.appId,
      appName: syntaxResult.appName,
      bankName: syntaxResult.bankName,
      knownHandle: syntaxResult.knownHandle,
      verifiedByGateway: false,
    });
  } catch (err) {
    next(err);
  }
});

// Cashfree UPI Intent / QR / Collect session starter (when PAYMENT_PROVIDER=cashfree)
router.post("/upi/session", requireAuth, requireRole("BUYER", "SELLER", "AGENT", "ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const schema = z.object({
      paymentSessionId: z.string().min(1),
      channel: z.enum(["link", "collect", "qrcode"]),
      upiId: z.string().trim().optional(),
    });
    const { paymentSessionId, channel, upiId } = schema.parse(req.body);
    if (channel === "collect") {
      const check = validateUpiVpaSyntax(upiId || "");
      if (!check.valid) {
        return res.status(400).json({ error: check.error || "Valid UPI ID required for collect" });
      }
    }
    const isAdmin = ["ADMIN", "SUPER_ADMIN", "FINANCE_ADMIN", "FINANCE_OFFICER"].includes(req.user!.role);
    if (!isAdmin) {
      const ownedPayment = await prisma.payment.findFirst({
        where: {
          userId: req.user!.id,
          rawResponse: { path: ["paymentSessionId"], equals: paymentSessionId },
        },
        select: { id: true },
      });
      if (!ownedPayment) {
        return res.status(403).json({ error: "Payment session does not belong to your account" });
      }
    }
    const provider = getPaymentProvider();
    if (!(provider instanceof CashfreePaymentProvider)) {
      return res.status(400).json({ error: "Cashfree PG is not active (set PAYMENT_PROVIDER=cashfree)" });
    }
    const session = await provider.createUpiSession(paymentSessionId, { channel, upiId });
    res.json(session);
  } catch (err) {
    next(err);
  }
});

function resolveAllowedReturnUrl(requestedUrl?: string): string | undefined {
  if (!requestedUrl) return process.env.CASHFREE_RETURN_URL;
  let parsed: URL;
  try {
    parsed = new URL(requestedUrl);
  } catch {
    throw new Error("Invalid returnUrl");
  }
  const allowedOrigins = new Set<string>();
  const envOrigins = [process.env.FRONTEND_URL, ...(process.env.CORS_ORIGIN || "").split(",")]
    .map((s) => (s || "").trim())
    .filter(Boolean);
  for (const origin of envOrigins) {
    try {
      allowedOrigins.add(new URL(origin).origin);
    } catch {
      // skip malformed env value
    }
  }
  if (process.env.NODE_ENV !== "production") {
    allowedOrigins.add("http://localhost:15173");
    allowedOrigins.add("http://localhost:5173");
    allowedOrigins.add("http://localhost:18080");
  }
  if (allowedOrigins.size > 0 && !allowedOrigins.has(parsed.origin)) {
    throw new Error("returnUrl origin is not in allowlisted frontend origins");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Invalid returnUrl protocol");
  }
  return parsed.toString();
}

router.post("/create-order", requireAuth, requireRole("BUYER", "SELLER", "AGENT", "ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const schema = z.object({
      orderId: z.string().min(1),
      amount: z.number().positive(),
      returnUrl: z.string().url().optional(),
    });

    const { orderId, amount, returnUrl } = schema.parse(req.body);
    let safeReturnUrl: string | undefined;
    try {
      safeReturnUrl = resolveAllowedReturnUrl(returnUrl);
    } catch (err: any) {
      return res.status(400).json({ error: err.message });
    }
    const order = await prisma.order.findFirst({ where: { id: orderId, buyerId: req.user!.id } });

    if (!order) {
      return res.status(404).json({ error: "Order not found" });
    }
    if (order.status === "CANCELLED" || order.paymentStatus.includes("paid")) {
      return res.status(400).json({ error: "Order is already paid or cancelled" });
    }
    const canonicalAmount = Number(order.totalAmount ?? 0);
    if (canonicalAmount <= 0) {
      return res.status(400).json({ error: "Order does not require online gateway payment" });
    }

    const buyer = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: { name: true, email: true, phone: true },
    });

    const provider = getPaymentProvider();
    const result = await provider.createPayment({
      orderId: order.id,
      amount: canonicalAmount,
      currency: "INR",
      customer: {
        id: req.user!.id,
        name: buyer?.name ?? undefined,
        email: buyer?.email ?? undefined,
        phone: buyer?.phone ?? undefined,
      },
      returnUrl: safeReturnUrl,
      notifyUrl: process.env.CASHFREE_NOTIFY_URL,
    });

    await paymentService.createOrUpdate({
      orderId: order.id,
      userId: req.user!.id,
      provider: result.provider === "cashfree" ? "CASHFREE" : "MOCK",
      providerOrderId: result.providerOrderId ?? result.orderId,
      providerPaymentId: result.providerPaymentId ?? null,
      amount: result.amount,
      currency: result.currency,
      status: result.status,
      paymentMethod: "ONLINE",
      rawResponse: result,
    });

    res.json({
      orderId: order.id,
      payment: result,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/create-session", requireAuth, requireRole("BUYER", "SELLER", "AGENT", "ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const schema = z.object({
      orderId: z.string().min(1),
      returnUrl: z.string().url().optional(),
    });

    const { orderId, returnUrl } = schema.parse(req.body);
    let safeReturnUrl: string | undefined;
    try {
      safeReturnUrl = resolveAllowedReturnUrl(returnUrl);
    } catch (err: any) {
      return res.status(400).json({ error: err.message });
    }
    const order = await prisma.order.findFirst({ where: { id: orderId, buyerId: req.user!.id } });

    if (!order) {
      return res.status(404).json({ error: "Order not found" });
    }

    const buyer = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: { name: true, email: true, phone: true },
    });

    const provider = getPaymentProvider();
    const result = await provider.createPayment({
      orderId: order.id,
      amount: order.totalAmount,
      currency: "INR",
      customer: {
        id: req.user!.id,
        name: buyer?.name ?? undefined,
        email: buyer?.email ?? undefined,
        phone: buyer?.phone ?? undefined,
      },
      returnUrl: safeReturnUrl,
      notifyUrl: process.env.CASHFREE_NOTIFY_URL,
    });

    res.json({
      paymentSessionId: result.paymentSessionId,
      paymentUrl: result.paymentUrl,
      provider: result.provider,
      amount: result.amount,
      currency: result.currency,
    });
  } catch (err) {
    next(err);
  }
});

router.get("/:orderId/status", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const order = await prisma.order.findFirst({ where: { id: req.params.orderId, buyerId: req.user!.id } });
    if (!order) return res.status(404).json({ error: "Order not found" });

    const provider = getPaymentProvider();
    const paymentRecord = await prisma.payment.findUnique({ where: { orderId: order.id } });
    const providerOrderId = paymentRecord?.providerOrderId || order.razorpayOrderId || order.id;
    const status = await provider.getPaymentStatus(providerOrderId);

    res.json({
      orderId: order.id,
      paymentStatus: status.status,
      provider: status.provider,
      providerOrderId: status.providerOrderId,
      amount: status.amount ?? order.totalAmount,
      currency: status.currency || "INR",
    });
  } catch (err) {
    next(err);
  }
});

export async function paymentWebhookHandler(req: Request, res: Response) {
  try {
    const rawBody = Buffer.isBuffer(req.body)
      ? req.body.toString("utf8")
      : typeof req.body === "string"
      ? req.body
      : JSON.stringify(req.body ?? {});

    const configuredProvider = (process.env.PAYMENT_PROVIDER || "mock").toLowerCase();
    if (configuredProvider !== "cashfree" && process.env.NODE_ENV === "production") {
      return res.status(403).json({ error: "Cashfree webhook is disabled for active payment provider" });
    }

    const signature = req.header("x-webhook-signature") || req.header("x-cashfree-signature") || "";
    const timestamp = req.header("x-webhook-timestamp") || "";
    const provider = getPaymentProvider();

    if (!provider.verifyWebhookSignature(rawBody, signature, timestamp)) {
      await recordWebhookEventLog({
        provider: "CASHFREE",
        eventId: req.header("x-webhook-id") || "",
        eventType: "signature_rejected",
        signatureValid: false,
        rawBody,
      }).catch(() => undefined);
      return res.status(400).json({ error: "Invalid webhook signature" });
    }

    let payload: Record<string, any>;
    try {
      payload = JSON.parse(rawBody || "{}");
    } catch {
      return res.status(400).json({ error: "Invalid JSON payload" });
    }

    const whEventId =
      req.header("x-webhook-id") ||
      payload?.data?.payment?.cf_payment_id?.toString() ||
      payload?.data?.order?.order_id ||
      "";
    const whLog = await recordWebhookEventLog({
      provider: "CASHFREE",
      eventId: `${payload?.type || payload?.event || "evt"}:${whEventId}`,
      eventType: payload?.type || payload?.event || "unknown",
      signatureValid: true,
      rawBody,
      payload,
    }).catch(() => ({ duplicate: false, logId: "" }));

    if (whLog.duplicate) {
      return res.json({ received: true, duplicate: true });
    }

    const orderId =
      payload?.data?.order?.order_id ||
      payload?.order_id ||
      payload?.data?.order_id ||
      payload?.orderId;

    const cfPaymentId =
      payload?.data?.payment?.cf_payment_id ||
      payload?.data?.payment?.payment_id ||
      payload?.cf_payment_id ||
      payload?.data?.payment_id;

    const eventType = (payload?.type || payload?.event || "").toUpperCase();
    const paymentStatus = (
      payload?.data?.payment?.payment_status ||
      payload?.data?.order?.order_status ||
      ""
    ).toUpperCase();

    if (!orderId) {
      return res.json({ received: true });
    }

    // Find all sibling orders matching this Cashfree order ID
    let siblingOrders = await prisma.order.findMany({
      where: {
        OR: [
          { paymentStatus: { startsWith: `cashfree_created:${orderId}` } },
          { paymentStatus: { startsWith: `cashfree_paid:${orderId}` } },
          { id: orderId },
        ],
      },
      include: { buyer: true, seller: { include: { payoutAccount: true } } },
    });

    if (siblingOrders.length === 0) {
      const paymentRecord = await prisma.payment.findFirst({
        where: {
          OR: [{ providerOrderId: orderId }, { orderId }],
        },
      });
      if (paymentRecord) {
        const anchor = await prisma.order.findUnique({
          where: { id: paymentRecord.orderId },
          include: { buyer: true, seller: { include: { payoutAccount: true } } },
        });
        if (anchor && anchor.checkoutGroupId) {
          siblingOrders = await prisma.order.findMany({
            where: { checkoutGroupId: anchor.checkoutGroupId },
            include: { buyer: true, seller: { include: { payoutAccount: true } } },
          });
        } else if (anchor) {
          siblingOrders = [anchor];
        }
      }
    }

    if (siblingOrders.length === 0) {
      return res.json({ received: true });
    }

    const isSuccess =
      eventType === "PAYMENT_SUCCESS_WEBHOOK" ||
      eventType === "ORDER_PAID" ||
      paymentStatus === "SUCCESS" ||
      paymentStatus === "PAID";

    const isFailure =
      eventType === "PAYMENT_FAILED_WEBHOOK" ||
      eventType === "PAYMENT_USER_DROPPED_WEBHOOK" ||
      paymentStatus === "FAILED" ||
      paymentStatus === "USER_DROPPED" ||
      paymentStatus === "CANCELLED";

    if (isSuccess) {
      const resolvedPaymentId = cfPaymentId ? String(cfPaymentId) : orderId;
      await confirmCashfreePaymentForGroup(siblingOrders, resolvedPaymentId);
    } else if (isFailure) {
      await cancelPendingCashfreeGroup(siblingOrders);
    }

    return res.json({ received: true });
  } catch (err) {
    console.error("Cashfree webhook processing error", err);
    return res.status(400).json({ error: "Webhook processing failed" });
  }
}

export default router;
