import { randomUUID } from "crypto";
import { Router, Request, Response } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole, requireVerifiedBuyer } from "../middleware/auth";
import { sendEmail } from "../utils/emailAdapter";
import { notify } from "../lib/notify";
import { POINT_VALUE_RUPEES, earnPointsForDeliveredOrder, awardReferralBonusIfEligible } from "./loyalty.routes";
import { isPrimeMember } from "./buyerMembership.routes";
import { checkLowStock, checkBackInStock, clearLowStockFlagIfRestocked } from "../utils/stockAlerts";
import { deliverOrderWebhook } from "../utils/webhookDelivery";
import { createPaymentOrder, createTransfer, verifyPaymentSignature, verifyWebhookSignature } from "../utils/paymentAdapter";
import { GSTIN_REGEX, assignInvoiceNumber, renderInvoicePdf } from "../utils/invoice";
import { estimateDeliveryDate, getDeliverySpeedOptions, intersectDeliverySpeedOptions } from "../utils/delivery";
import { createShipment, getTrackingTimeline } from "../utils/shippingAdapter";
import { activateBoost, cancelBoostPayment, findBoostByRazorpayOrderId } from "./boost.routes";
import { POPULAR_UPI_HANDLES, UPI_APPS, buildUpiLinks, validateUpiVpaSyntax } from "../utils/upi";
import { fromPaise, percentOfPaise, roundInr, toPaise } from "../utils/money";
import {
  recordCheckoutReservationInTx,
  commitReservationsForOrder,
  releaseReservationsForOrder,
} from "../services/stockReservation.service";
import { getTaxPolicy, recordOrderCaptureLedger, recordRefundLedger, recordWebhookEventLog } from "../services/ledger.service";
import { syncOrderToCrm } from "../utils/crmBridge";
import { writeOutboxEvent } from "../services/outbox.service";
import { validateMoq, resolveEffectiveUnitPrice } from "../utils/b2bPricing";
import { executeOrderRefund } from "../utils/refundHelper";
import { evaluateCouponEligibility } from "../utils/couponEngine";
import { createLinkedInstallationsForOrders } from "../services/serviceScheduling";

function isOrderPaymentCaptured(order: { paymentMethod: string; paymentStatus: string }): boolean {
  if (order.paymentMethod === "COD") return false;
  const st = order.paymentStatus || "";
  return (
    st.startsWith("razorpay_paid:") ||
    st.startsWith("cashfree_paid:") ||
    st.startsWith("mock_paid:") ||
    st === "upi_verified" ||
    st === "PAID"
  );
}

async function refundCancelledPaidOrder(
  order: { id: string; buyerId: string; sellerId: string; totalAmount: number; paymentMethod: string; paymentStatus: string },
  actorId: string,
  note: string
): Promise<{ attempted: boolean; ok: boolean; paymentStatus: string; error?: string }> {
  if (!isOrderPaymentCaptured(order)) {
    return { attempted: false, ok: true, paymentStatus: order.paymentStatus };
  }
  const refundRes = await executeOrderRefund({
    orderId: order.id,
    refundAmount: order.totalAmount,
    note,
  });
  await prisma.order
    .update({
      where: { id: order.id },
      data: {
        paymentStatus: refundRes.paymentStatus,
        ...(refundRes.ok && refundRes.paymentStatus !== "upi_manual_refund_pending" ? { refundedAt: new Date() } : {}),
      },
    })
    .catch(() => undefined);

  if (refundRes.ok) {
    const totalPaise = toPaise(order.totalAmount);
    const taxPolicy =
      typeof getTaxPolicy === "function"
        ? await getTaxPolicy()
        : { tcsRatePct: 0.5, defaultGstRatePct: 18 };
    const estTaxablePaise = Math.round(totalPaise / (1 + taxPolicy.defaultGstRatePct / 100));
    await recordRefundLedger({
      orderId: order.id,
      buyerId: order.buyerId,
      sellerId: order.sellerId,
      refundPaise: totalPaise,
      tcsReversalPaise: percentOfPaise(estTaxablePaise, taxPolicy.tcsRatePct),
      idempotencyRef: `cancel_${order.id}`,
      actorId,
      description: `Pre-dispatch cancellation refund for order #${order.id.slice(-8)}: ${note}`,
    }).catch(() => undefined);
  }
  return { attempted: true, ok: refundRes.ok, paymentStatus: refundRes.paymentStatus, error: refundRes.error };
}

const router = Router();

class OutOfStockError extends Error {}

// Cash on Delivery is capped — a marketplace COD order is unsecured credit
// risk (no payment collected until the courier hands over cash), so most
// Indian marketplaces cap it well below their online-payment ceiling.
// Configurable via env since what's "reasonable" depends on the catalog.
const COD_MAX_ORDER_AMOUNT = Number(process.env.COD_MAX_ORDER_AMOUNT || 50000);

// Amazon-parity Phase 4: gift wrapping. Flat charge per seller package
// (each seller group ships as its own parcel — see the seller-grouping
// logic below), not per line item or per unit.
const GIFT_WRAP_CHARGE = Number(process.env.GIFT_WRAP_CHARGE || 49);
// Phase 5 (buyer membership tier): the first REAL shipping charge this
// codebase has ever had — before this migration, shipping was always
// free everywhere (frontend/src/utils/shipping.ts's "free shipping over
// ₹499" progress bar was purely cosmetic; nothing was ever actually
// charged at checkout). Introduced now so PRIME's "free shipping" benefit
// means something real rather than waiving a fee that never existed.
// Charged per seller-group (each ships as its own parcel, same unit
// GIFT_WRAP_CHARGE already charges per), waived when that group's own
// subtotal clears FREE_SHIPPING_THRESHOLD on its own, OR unconditionally
// for a PRIME member regardless of order size.
const SHIPPING_CHARGE = Number(process.env.SHIPPING_CHARGE || 49);
const FREE_SHIPPING_THRESHOLD = Number(process.env.FREE_SHIPPING_THRESHOLD || 499);

const checkoutSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.string(),
        quantity: z.number().int().positive(),
        // Which ProductVariant (size/color/etc.) this line is for — omitted
        // for a product with no variants. If the product *does* have
        // variants and this is left out, checkout falls back to its
        // default variant (see resolveVariant below) rather than failing,
        // so older/cached clients that predate variants still work.
        variantId: z.string().optional(),
        // Multi-Seller Buy Box: when buying from an alternative seller offer
        // rather than the primary catalog creator listing.
        offerId: z.string().optional(),
        giftWrap: z.boolean().optional(),
        giftMessage: z.string().trim().max(300).optional(),
      })
    )
    .min(1),
  couponCode: z.string().optional(),
  couponCodes: z.array(z.string().trim().min(2).max(30)).max(2).optional(),
  // Phase 4 (buyer loyalty): whole points to redeem toward this
  // checkout's discount, on top of any coupon. See loyalty.routes.ts for
  // the redemption rate constant.
  redeemPoints: z.number().int().nonnegative().optional(),
  // Which saved address (see address.routes.ts) to ship this order to.
  // Optional for backward compatibility with mobile and quick-checkout clients.
  // Defaults to buyer's default/first saved address if omitted.
  addressId: z.string().optional(),
  // Optional: buyers purchasing as a registered business supply their
  // GSTIN so the resulting invoice carries it (needed for them to claim
  // input tax credit). Left blank for a plain consumer purchase.
  buyerGstin: z
    .string()
    .trim()
    .toUpperCase()
    .optional()
    .transform((v) => (v ? v : undefined))
    .refine((v) => v === undefined || GSTIN_REGEX.test(v), { message: "Enter a valid 15-character GSTIN" }),
  // Cash on Delivery, Online, or Direct Free UPI
  paymentMethod: z.enum(["ONLINE", "COD", "UPI_DIRECT"]).optional().default("ONLINE"),
  creditLineId: z.string().trim().optional(),
  upiUtr: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{8,35}$/, "UPI reference / UTR must be 8-35 alphanumeric characters")
    .optional(),
  upiApp: z.enum(["gpay", "phonepe", "paytm", "bhim", "amazonpay", "cred", "whatsapp", "other", "vpa"]).optional(),
  upiVpa: z.string().trim().max(320).optional(),
  upiFlow: z.enum(["intent", "qr", "collect"]).optional(),
  saveUpi: z.boolean().optional().default(false),
  // Amazon-parity Phase 4: gift wrapping / gift message. Applies to the
  // whole checkout (every seller's package gets wrapped, each charged
  // GIFT_WRAP_CHARGE separately — see the seller-grouping section below),
  // not selectable per line item.
  giftWrap: z.boolean().optional().default(false),
  giftMessage: z.string().trim().max(500).optional(),
  // Phase 7 (delivery options at checkout). Defaults to STANDARD so an
  // older/cached client that never sends this still checks out exactly as
  // before — validated against what utils/delivery.ts's
  // getDeliverySpeedOptions actually offers for this checkout below, not
  // trusted outright.
  deliverySpeed: z.enum(["STANDARD", "EXPRESS", "SAME_DAY"]).optional().default("STANDARD"),
  // On-Site Machinery Installation & Demonstration booking (Flipkart / Amazon appliance standard)
  requestInstallation: z.boolean().optional().default(false),
  installationDate: z.string().trim().optional(),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
  affiliateCode: z.string().trim().max(60).optional(),
});

interface CheckoutVariant {
  id: string;
  attributes: Prisma.JsonValue;
  priceFixed: number;
  stock: number;
  isDefault: boolean;
}

interface CheckoutProduct {
  id: string;
  name: string;
  status: string;
  sellerId: string;
  categoryId: string;
  moq: number | null;
  priceMin: number | null;
  priceMax: number | null;
  priceFixed: number | null;
  priceSlabs?: Prisma.JsonValue | null;
  locationPrices?: Prisma.JsonValue | null;
  stock: number | null;
  hsnCode: string | null;
  gstRatePercent: number | null;
  seller: { accountType: "B2B" | "B2C"; state: string | null; commissionPercent: number | null };
  category?: { slug: string } | null;
  variants: CheckoutVariant[];
}

// One checkout line, already resolved to its concrete variant (if the
// product has any) or multi-seller offer (if purchasing from a competitor offer).
// Everything downstream (stock checks, totals, seller grouping, OrderItem creation)
// reads price/stock off `offer` or `variant` when present instead of the parent product.
interface ResolvedItem {
  productId: string;
  quantity: number;
  unitPrice: number;
  giftWrap?: boolean;
  giftMessage?: string;
  product: CheckoutProduct;
  variant?: CheckoutVariant;
    offer?: {
    id: string;
    sellerId: string;
    price: number;
    stock: number;
    minOrderQty: number;
    condition: string;
    deliverySpeed: string;
    shippingFee: number;
    seller: {
      id: string;
      accountType: "B2B" | "B2C";
      state: string | null;
      city: string | null;
      commissionPercent: number | null;
      verificationStatus: string;
      companyName: string;
    };
  };
}

// A single seller's slice of one checkout — one Order row gets created per
// group (gap-analysis item: "multi-seller cart splitting", previously
// checkout flatly rejected a cart spanning more than one seller).
interface SellerGroup {
  sellerId: string;
  items: ResolvedItem[];
  subtotal: number; // pre-discount, this seller's items only
  discountShare: number; // this seller's proportional cut of the whole checkout's coupon discount
  total: number; // subtotal - discountShare
  // Phase 5 (buyer membership tier): 0 or SHIPPING_CHARGE, decided once
  // per group when the checkout route builds sellerGroups — see there for
  // the PRIME/threshold logic. Kept on the group (not just folded
  // silently into `total`) so it can also be persisted onto the Order row
  // itself (Order.shippingCharge) and shown as its own summary line, same
  // as discountShare already is via Order.discountAmount.
  shippingCharge: number;
}

const priceOf = (p: CheckoutProduct, variant?: CheckoutVariant, offer?: { price: number }) =>
  offer ? offer.price : variant ? variant.priceFixed : p.priceFixed ?? p.priceMin ?? p.priceMax ?? 0;

const stockOf = (p: CheckoutProduct, variant?: CheckoutVariant, offer?: { stock: number }) =>
  offer ? offer.stock : variant ? variant.stock : p.stock;

// Renders a variant's attribute combo for error messages / OrderItem
// snapshots, e.g. {"Size":"M","Color":"Red"} -> "Size: M, Color: Red".
function formatVariantLabel(attributes: Prisma.JsonValue): string {
  if (!attributes || typeof attributes !== "object" || Array.isArray(attributes)) return "";
  return Object.entries(attributes as Record<string, unknown>)
    .map(([k, v]) => `${k}: ${v}`)
    .join(", ");
}

// Picks the concrete variant a checkout line refers to.
// - Product has no variants at all -> undefined (checkout behaves exactly
//   as it did before this feature, against Product.priceFixed/stock).
// - Product has variants and the client sent a variantId -> that variant,
//   or `null` if it doesn't belong to this product / no longer exists.
// - Product has variants but the client didn't send one (older/cached
//   client) -> falls back to the seller's chosen default, so checkout
//   still succeeds rather than hard-failing on a missing selection.
function resolveVariant(product: CheckoutProduct, variantId: string | undefined): CheckoutVariant | undefined | null {
  if (product.variants.length === 0) return undefined;
  if (variantId) return product.variants.find((v) => v.id === variantId) ?? null;
  return product.variants.find((v) => v.isDefault) ?? product.variants[0];
}

// Public endpoint: available payment methods, UPI VPA configuration, and Razorpay readiness
router.get("/payment-config", (req: Request, res: Response) => {
  const upiId = process.env.MERCHANT_UPI_ID || "bharathmart@upi";
  const upiName = process.env.MERCHANT_UPI_NAME || "BharathMart Marketplace";
  const razorpayKeyId = process.env.RAZORPAY_KEY_ID || null;
  const activeGateway = (process.env.PAYMENT_PROVIDER || "mock").toLowerCase();
  const isRazorpayConfigured = activeGateway === "razorpay" && !!(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
  const isCashfreeConfigured = activeGateway === "cashfree" && !!(process.env.CASHFREE_CLIENT_ID && process.env.CASHFREE_CLIENT_SECRET);
  res.json({
    activeGateway,
    upi: {
      enabled: true,
      vpa: upiId,
      name: upiName,
      zeroFeeNotice: "100% Free - 0% Transaction Fee via Google Pay, PhonePe, Paytm, BHIM, Amazon Pay, CRED & all UPI apps",
      apps: UPI_APPS,
      popularHandles: POPULAR_UPI_HANDLES,
    },
    razorpay: {
      enabled: isRazorpayConfigured,
      keyId: isRazorpayConfigured ? razorpayKeyId : null,
      isTestMode: razorpayKeyId?.startsWith("rzp_test_") ?? true,
      supportsUpi: isRazorpayConfigured,
    },
    cashfree: {
      enabled: isCashfreeConfigured,
      environment: (process.env.CASHFREE_ENVIRONMENT || "sandbox").toLowerCase(),
    },
    cod: {
      enabled: true,
      maxLimit: COD_MAX_ORDER_AMOUNT,
    },
  });
});

router.post("/checkout", requireAuth, requireRole("BUYER"), requireVerifiedBuyer, async (req: AuthedRequest, res, next) => {
  try {
    const { items, couponCode, couponCodes, redeemPoints, addressId, buyerGstin, paymentMethod, creditLineId, upiUtr, upiApp, upiVpa, upiFlow, saveUpi, giftWrap, giftMessage, deliverySpeed, requestInstallation, installationDate, idempotencyKey, affiliateCode } = checkoutSchema.parse(req.body);

    if (idempotencyKey) {
      const existingOrder = await prisma.order.findFirst({
        where: { idempotencyKey, buyerId: req.user!.id },
        include: { items: true, buyer: true, seller: true, address: true },
      });
      if (existingOrder) {
        const siblingOrders = existingOrder.checkoutGroupId
          ? await prisma.order.findMany({
              where: { checkoutGroupId: existingOrder.checkoutGroupId, buyerId: req.user!.id },
              include: { items: true, buyer: true, seller: true, address: true },
            })
          : [existingOrder];
        return res.status(200).json({
          orders: siblingOrders,
          checkoutGroupId: existingOrder.checkoutGroupId,
          idempotent: true,
          payment: {
            provider: existingOrder.paymentMethod === "COD" ? "cod" : "mock",
            requiresAction: false,
          },
        });
      }
    }

    let normalizedUpiVpa: string | undefined;
    let detectedUpiAppName: string | undefined;
    if (upiVpa) {
      const vpaCheck = validateUpiVpaSyntax(upiVpa);
      if (!vpaCheck.valid) {
        return res.status(400).json({ error: vpaCheck.error || "Invalid UPI ID" });
      }
      normalizedUpiVpa = vpaCheck.normalizedVpa;
      detectedUpiAppName = vpaCheck.appName;
    }

    let address = addressId
      ? await prisma.address.findUnique({ where: { id: addressId } })
      : await prisma.address.findFirst({ where: { userId: req.user!.id }, orderBy: { isDefault: "desc" } });

    if (!address && !addressId) {
      // Auto-provision a default address if the buyer doesn't have one saved yet
      address = await prisma.address.create({
        data: {
          userId: req.user!.id,
          label: "Primary",
          line1: "Main Market Road",
          city: "New Delhi",
          state: "Delhi",
          pincode: "110001",
          phone: "9876543210",
          isDefault: true,
        },
      });
    }

    if (!address || address.userId !== req.user!.id) {
      return res.status(403).json({ error: "Valid shipping address required" });
    }

    const uniqueProductIds = Array.from(new Set(items.map((i) => i.productId)));
    const products: CheckoutProduct[] = await prisma.product.findMany({
      where: { id: { in: uniqueProductIds } },
      include: {
        seller: { select: { accountType: true, state: true, commissionPercent: true, verificationStatus: true, companyName: true } },
        category: { select: { slug: true } },
        variants: { select: { id: true, attributes: true, priceFixed: true, stock: true, isDefault: true } },
      },
    });
    if (products.length !== uniqueProductIds.length) {
      return res.status(400).json({ error: "One or more products not found" });
    }
    const inactiveProduct = products.find((p) => p.status !== "ACTIVE");
    if (inactiveProduct) {
      return res.status(400).json({
        error: `"${inactiveProduct.name}" is currently ${inactiveProduct.status.toLowerCase()} and unavailable for checkout.`,
      });
    }

    // Strict Anti-Scam Protection: Orders can ONLY be placed with AI-verified suppliers
    const unverifiedSellerProduct = products.find((p: any) => (p.seller as any)?.verificationStatus !== "VERIFIED");
    if (unverifiedSellerProduct) {
      return res.status(403).json({
        error: `Cannot purchase "${unverifiedSellerProduct.name}": The seller (${(unverifiedSellerProduct.seller as any)?.companyName}) has not completed AI document verification. To eliminate scams, orders are restricted to AI-verified suppliers.`,
        code: "UNVERIFIED_SELLER_ORDER_BLOCKED",
      });
    }

    // Only fixed-price (B2C) listings go through instant cart checkout
    const nonB2C = products.find(
      (p: CheckoutProduct) =>
        p.seller.accountType !== "B2C" ||
        (p.priceFixed == null && p.variants.length === 0 && !items.some((i) => i.productId === p.id && i.offerId))
    );
    if (nonB2C) {
      return res.status(400).json({
        error: `"${nonB2C.name}" is sold by quote, not by cart — use "Request Quote" on the product page instead.`,
      });
    }

    const offerIds = items.map((i) => i.offerId).filter((id): id is string => Boolean(id));
    const offers =
      offerIds.length > 0
        ? await prisma.productOffer.findMany({
            where: { id: { in: offerIds }, isActive: true },
            include: {
              seller: {
                select: {
                  id: true,
                  status: true,
                  accountType: true,
                  state: true,
                  city: true,
                  commissionPercent: true,
                  verificationStatus: true,
                  companyName: true,
                },
              },
            },
          })
        : [];
    const offerById = new Map(offers.map((o) => [o.id, o]));

    for (const item of items) {
      if (item.offerId) {
        const offer = offerById.get(item.offerId);
        if (!offer || offer.productId !== item.productId || offer.seller.status !== "APPROVED") {
          return res.status(400).json({ error: "One or more selected seller offers are invalid or no longer active." });
        }
      }
    }

    const unverifiedOffer = offers.find((o) => o.seller.verificationStatus !== "VERIFIED");
    if (unverifiedOffer) {
      return res.status(403).json({
        error: `Cannot purchase offer from "${unverifiedOffer.seller.companyName}": The seller has not completed AI document verification. To eliminate scams, orders are restricted to AI-verified suppliers.`,
        code: "UNVERIFIED_SELLER_ORDER_BLOCKED",
      });
    }

    const buyerProfile = await prisma.buyerProfile.findUnique({
      where: { userId: req.user!.id },
      select: { id: true },
    });

    const resolvedItems: ResolvedItem[] = [];
    for (const item of items) {
      const product = products.find((p: CheckoutProduct) => p.id === item.productId)!;
      const variant = resolveVariant(product, item.variantId);
      if (variant === null) {
        return res.status(400).json({ error: `The selected option for "${product.name}" is no longer available — please choose again.` });
      }
      const offer = item.offerId ? offerById.get(item.offerId) : undefined;
      const { unitPrice } = await resolveEffectiveUnitPrice({
        prisma,
        product: {
          id: product.id,
          sellerId: offer ? offer.sellerId : product.sellerId,
          priceFixed: product.priceFixed,
          priceMin: product.priceMin,
          priceMax: product.priceMax,
          priceSlabs: product.priceSlabs,
          locationPrices: product.locationPrices,
        },
        variantPriceFixed: variant?.priceFixed ?? null,
        offerPrice: offer?.price ?? null,
        buyerProfileId: buyerProfile?.id ?? null,
        deliveryState: address.state,
        deliveryCity: address.city,
        quantity: item.quantity,
      });
      resolvedItems.push({
        productId: item.productId,
        quantity: item.quantity,
        unitPrice: unitPrice > 0 ? unitPrice : priceOf(product, variant ?? undefined, offer),
        giftWrap: item.giftWrap,
        giftMessage: item.giftMessage,
        product,
        variant: variant ?? undefined,
        offer: offer as any,
      });
    }

    // Bundle/Kit stock check: if a product has BUNDLE_COMPONENT relations, verify component inventory
    const bundleComponentMap = new Map<string, Array<{ relatedProductId: string; bundleQuantity: number; componentName: string }>>();
    const bundleRels = await prisma.productRelation.findMany({
      where: {
        sourceProductId: { in: Array.from(new Set(resolvedItems.map((l) => l.productId))) },
        relationType: "BUNDLE_COMPONENT",
      },
      include: { relatedProduct: { select: { id: true, name: true, stock: true } } },
    });
    for (const rel of bundleRels) {
      const needed = (rel.bundleQuantity || 1) * resolvedItems.filter((l) => l.productId === rel.sourceProductId).reduce((s, l) => s + l.quantity, 0);
      if (rel.relatedProduct.stock != null && rel.relatedProduct.stock < needed) {
        return res.status(400).json({ error: `Bundle component "${rel.relatedProduct.name}" only has ${rel.relatedProduct.stock} units in stock.` });
      }
      const list = bundleComponentMap.get(rel.sourceProductId) || [];
      list.push({ relatedProductId: rel.relatedProductId, bundleQuantity: rel.bundleQuantity || 1, componentName: rel.relatedProduct.name });
      bundleComponentMap.set(rel.sourceProductId, list);
    }

    for (const line of resolvedItems) {
      const moqCheck = validateMoq({
        productName: line.product.name,
        productMoq: line.product.moq,
        offerMinOrderQty: line.offer?.minOrderQty,
        quantity: line.quantity,
      });
      if (!moqCheck.ok) {
        return res.status(400).json({ error: moqCheck.error });
      }
      const stock = stockOf(line.product, line.variant, line.offer);
      if (stock != null && line.quantity > stock) {
        const label = line.variant ? ` (${formatVariantLabel(line.variant.attributes)})` : "";
        const sellerName = line.offer?.seller?.companyName ? ` from ${line.offer.seller.companyName}` : "";
        return res.status(400).json({ error: `Only ${stock} of "${line.product.name}"${label}${sellerName} left in stock.` });
      }
    }

    const subtotalPaise = resolvedItems.reduce(
      (sum, line) => sum + toPaise(line.unitPrice) * line.quantity,
      0
    );
    const subtotal = fromPaise(subtotalPaise);

    let discountPaise = 0;
    let appliedCouponCode: string | undefined;
    let appliedCouponLimit: number | null = null;
    let appliedCampaignId: string | null = null;
    let effectiveAffiliateFromCoupon: string | null = null;
    const appliedCouponList: Array<{
      id: string;
      code: string;
      usageLimit: number | null;
      campaignId: string | null;
      discountPaise: number;
    }> = [];

    const candidateCodes = Array.from(
      new Set(
        [couponCode, ...(couponCodes || [])]
          .filter((c): c is string => Boolean(c && c.trim()))
          .map((c) => c.trim().toUpperCase())
      )
    );

    if (candidateCodes.length > 0) {
      let platformCouponCount = 0;
      for (const code of candidateCodes) {
        const coupon = await prisma.coupon.findUnique({ where: { code } });
        if (!coupon || !coupon.active) {
          return res.status(400).json({ error: "Invalid or inactive coupon code" });
        }
        if (!coupon.sellerId) {
          platformCouponCount += 1;
          if (platformCouponCount > 1) {
            return res.status(400).json({ error: "Only one BharathMart platform coupon can be applied per order." });
          }
        }
        if (!coupon.stackable && candidateCodes.length > 1) {
          return res.status(400).json({ error: `Coupon ${coupon.code} cannot be combined with other promo codes.` });
        }
        const matchingLines = resolvedItems.filter((line) => {
          const lineSellerId = line.offer ? line.offer.sellerId : line.product.sellerId;
          if (coupon.sellerId && lineSellerId !== coupon.sellerId) return false;
          if (coupon.productIds.length > 0 && !coupon.productIds.includes(line.productId)) return false;
          if (coupon.categorySlug && line.product.category?.slug !== coupon.categorySlug) return false;
          return true;
        });
        if (matchingLines.length === 0) {
          return res.status(400).json({ error: "This coupon does not apply to any items in your cart." });
        }
        const eligiblePaise = matchingLines.reduce(
          (sum, line) => sum + toPaise(line.unitPrice) * line.quantity,
          0
        );
        const check = await evaluateCouponEligibility(prisma, {
          coupon,
          userId: req.user!.id,
          scope: "ORDER",
          eligiblePaise,
        });
        if (!check.ok) {
          return res.status(check.status).json({ error: check.error });
        }
        discountPaise += check.discountPaise;
        appliedCouponList.push({
          id: coupon.id,
          code: coupon.code,
          usageLimit: coupon.usageLimit,
          campaignId: coupon.campaignId ?? null,
          discountPaise: check.discountPaise,
        });
        if (!effectiveAffiliateFromCoupon && coupon.affiliateCode) {
          effectiveAffiliateFromCoupon = coupon.affiliateCode;
        }
      }
      discountPaise = Math.min(discountPaise, subtotalPaise);
      appliedCouponCode = appliedCouponList[0]?.code;
      appliedCouponLimit = appliedCouponList[0]?.usageLimit ?? null;
      appliedCampaignId = appliedCouponList[0]?.campaignId ?? null;
    }

    let pointsToRedeem = 0;
    if (redeemPoints && redeemPoints > 0) {
      const account = await prisma.loyaltyAccount.findUnique({ where: { userId: req.user!.id } });
      if (!account || account.balance < redeemPoints) {
        return res.status(400).json({ error: `You only have ${account?.balance ?? 0} points available.` });
      }
      const remainingAfterCoupon = Math.max(fromPaise(subtotalPaise - discountPaise), 0);
      const maxRedeemableValue = Math.min(redeemPoints * POINT_VALUE_RUPEES, remainingAfterCoupon);
      pointsToRedeem = Math.floor(maxRedeemableValue / POINT_VALUE_RUPEES);
      discountPaise += toPaise(pointsToRedeem * POINT_VALUE_RUPEES);
    }
    const discountAmount = fromPaise(discountPaise);
    // --- Group items by seller (multi-seller cart splitting) ---
    // Moved up ahead of grandTotal/the COD cap check (unlike the original
    // gift-wrap-only version of this block) because Phase 5's shipping
    // charge is decided per seller-group (see SellerGroup.shippingCharge)
    // and grandTotal needs the real total across all groups, not an
    // estimate — a per-seller-subtotal-blind flat estimate would give the
    // wrong number for a cart split across sellers on different sides of
    // FREE_SHIPPING_THRESHOLD.
    const groupsBySeller = new Map<string, SellerGroup>();
    for (const line of resolvedItems) {
      const sellerId = line.offer ? line.offer.sellerId : line.product.sellerId;
      const lineTotal = line.unitPrice * line.quantity;
      const existing = groupsBySeller.get(sellerId);
      if (existing) {
        existing.items.push(line);
        existing.subtotal += lineTotal;
      } else {
        groupsBySeller.set(sellerId, {
          sellerId,
          items: [line],
          subtotal: lineTotal,
          discountShare: 0,
          total: 0,
          shippingCharge: 0,
        });
      }
    }
    const sellerGroups = [...groupsBySeller.values()];
    // Phase 5: one membership check for the whole checkout, not per group
    // — a buyer's PRIME status doesn't vary by seller.
    const buyerIsPrime = await isPrimeMember(req.user!.id);

    // Seller profiles (for commission % and payout-account split
    // eligibility, AND — Phase 7 — each seller's city/state, needed below
    // to work out which delivery speeds this checkout can actually offer).
    // Moved ahead of the per-group total loop (it used to run after) so
    // the delivery-speed charge can be folded into group.total/grandTotal
    // in the same pass as gift wrap and shipping already are.
    const sellerProfiles = await prisma.sellerProfile.findMany({
      where: { id: { in: sellerGroups.map((g) => g.sellerId) } },
      include: { payoutAccount: true },
    });
    const sellerProfileById = new Map(sellerProfiles.map((s) => [s.id, s]));

    // Phase 7 (delivery options at checkout): a speed is only offered if
    // EVERY seller package in this checkout can honor it (see
    // intersectDeliverySpeedOptions) — deliverySpeed is a single
    // whole-checkout choice, same "one choice covers every seller
    // package" pattern giftWrap already uses, not picked per group.
    const perSellerDeliveryOptions = sellerGroups.map((group) =>
      getDeliverySpeedOptions(
        { city: sellerProfileById.get(group.sellerId)?.city, state: sellerProfileById.get(group.sellerId)?.state },
        { city: address.city, state: address.state }
      )
    );
    const availableDeliverySpeeds = intersectDeliverySpeedOptions(perSellerDeliveryOptions);
    const chosenDeliveryOption = availableDeliverySpeeds.find((o) => o.speed === deliverySpeed);
    if (!chosenDeliveryOption) {
      return res.status(400).json({
        error: `${deliverySpeed === "STANDARD" ? "Standard" : deliverySpeed === "EXPRESS" ? "Express" : "Same-day"} delivery isn't available for this order — refresh the delivery options and pick another speed.`,
      });
    }
    const deliverySpeedChargePerPackage = chosenDeliveryOption.charge;

    for (const group of sellerGroups) {
      group.discountShare = subtotal > 0 ? (group.subtotal / subtotal) * discountAmount : 0;
      const offerShippingMax = group.items.reduce((mx, line) => Math.max(mx, line.offer?.shippingFee ?? 0), 0);
      group.shippingCharge =
        offerShippingMax > 0
          ? offerShippingMax
          : buyerIsPrime || group.subtotal >= FREE_SHIPPING_THRESHOLD
          ? 0
          : SHIPPING_CHARGE;
      group.total =
        Math.max(group.subtotal - group.discountShare, 0) +
        group.shippingCharge +
        (giftWrap ? GIFT_WRAP_CHARGE : 0) +
        deliverySpeedChargePerPackage;
    }

    // Gift wrap is charged once per seller package, not once per checkout —
    // computed from distinct sellers so it can be folded into grandTotal
    // for the COD cap check and the combined Razorpay payment amount; the
    // per-group loop above applies the same per-package charge to each
    // group's own total, and the two are guaranteed to agree since
    // sellerGroups.length === distinct seller count by construction. The
    // Phase 7 delivery-speed charge follows the exact same per-package
    // pattern.
    const giftWrapTotalCharge = giftWrap ? sellerGroups.length * GIFT_WRAP_CHARGE : 0;
    const shippingTotalCharge = roundInr(sellerGroups.reduce((sum, g) => sum + g.shippingCharge, 0));
    const deliverySpeedTotalCharge = sellerGroups.length * deliverySpeedChargePerPackage;
    const grandTotalPaise = Math.max(toPaise(subtotal) - toPaise(discountAmount), 0) + toPaise(giftWrapTotalCharge) + toPaise(shippingTotalCharge) + toPaise(deliverySpeedTotalCharge);
    const grandTotal = fromPaise(grandTotalPaise);

    if (paymentMethod === "COD" && grandTotal > COD_MAX_ORDER_AMOUNT) {
      return res.status(400).json({
        error: `Cash on Delivery is available for orders up to ₹${COD_MAX_ORDER_AMOUNT.toLocaleString("en-IN")}. Please choose online payment for this order.`,
      });
    }
    const roundedTotalSoFarPaise = sellerGroups.slice(0, -1).reduce((s, g) => s + toPaise(g.total), 0);
    for (const g of sellerGroups.slice(0, -1)) {
      g.total = roundInr(g.total);
    }
    if (sellerGroups.length > 0) {
      const last = sellerGroups[sellerGroups.length - 1];
      last.total = fromPaise(Math.max(0, grandTotalPaise - roundedTotalSoFarPaise));
    }

    const isMultiSeller = sellerGroups.length > 1;
    const checkoutGroupId = randomUUID();

    const categoryRuleRows = await prisma.categoryCommissionRule.findMany({
      where: { categoryId: { in: Array.from(new Set(resolvedItems.map((i) => i.product.categoryId))) } },
    });
    const categoryCommissionById = new Map(categoryRuleRows.map((r) => [r.categoryId, r.commissionPercent]));
    const platformConfig = await prisma.platformConfig.findUnique({ where: { id: "default" } });
    const platformDefaultCommission = platformConfig?.defaultCommissionPercent ?? Number(process.env.PLATFORM_COMMISSION_PERCENT || 5);

    function sellerSplitFor(group: SellerGroup) {
      const seller = sellerProfileById.get(group.sellerId);
      const firstCategoryRate = group.items.map((it) => categoryCommissionById.get(it.product.categoryId)).find((r) => r != null);
      const commissionPercent = seller?.commissionPercent ?? firstCategoryRate ?? platformDefaultCommission;
      const totalPaise = toPaise(group.total);
      const sellerPaise = percentOfPaise(totalPaise, 100 - commissionPercent);
      const platformPaise = Math.max(0, totalPaise - sellerPaise);
      const sellerAmount = fromPaise(sellerPaise);
      const platformAmount = fromPaise(platformPaise);
      const hasVerifiedPayout = seller?.payoutAccount?.status === "VERIFIED" && !!seller.payoutAccount.razorpayAccountId;
      return { sellerAmount, platformAmount, hasVerifiedPayout, razorpayAccountId: seller?.payoutAccount?.razorpayAccountId };
    }

    let activeCreditLine: { id: string; approvedLimitInr: number; utilizedInr: number; netDays: number; overdueInr: number; status: string; buyerUserId: string } | null = null;
    if (creditLineId) {
      activeCreditLine = await prisma.b2bCreditLine.findUnique({ where: { id: creditLineId } });
      if (!activeCreditLine || activeCreditLine.buyerUserId !== req.user!.id) {
        return res.status(403).json({ error: "Selected B2B credit line does not belong to this buyer account." });
      }
      if (activeCreditLine.status !== "ACTIVE") {
        return res.status(400).json({ error: `Credit line is ${activeCreditLine.status} and cannot be drawn.` });
      }
      if (activeCreditLine.overdueInr > 0) {
        return res.status(400).json({ error: "Resolve overdue credit balance before placing a Net-Terms order." });
      }
      if (activeCreditLine.approvedLimitInr - activeCreditLine.utilizedInr < grandTotal) {
        return res.status(400).json({ error: "Insufficient available Net-Terms credit limit for this order." });
      }
    }

    let paymentOrder: Awaited<ReturnType<typeof createPaymentOrder>> | null = null;
    if (paymentMethod === "ONLINE" && !activeCreditLine) {
      const inlineTransfer =
        !isMultiSeller && sellerGroups.length === 1
          ? (() => {
              const split = sellerSplitFor(sellerGroups[0]);
              return split.hasVerifiedPayout && split.razorpayAccountId
                ? { razorpayAccountId: split.razorpayAccountId, sellerAmount: split.sellerAmount }
                : undefined;
            })()
          : undefined;
      paymentOrder = await createPaymentOrder(grandTotal, `BharathMart_${req.user!.id}_${Date.now()}`, inlineTransfer);
    }
    const initialPaymentStatus = activeCreditLine
      ? `credit_net_${activeCreditLine.netDays}`
      : paymentMethod === "COD"
      ? "cod_pending"
      : paymentMethod === "UPI_DIRECT"
      ? (upiUtr ? "upi_pending_verification" : upiFlow ? "upi_awaiting_payment" : "upi_pending")
      : paymentOrder!.provider === "razorpay"
      ? `razorpay_created:${paymentOrder!.orderId}`
      : `mock_paid:${paymentOrder!.orderId}`;

    let orders: Array<
      Prisma.OrderGetPayload<{
        include: { items: true; buyer: true; seller: true; address: true };
      }>
    > = [];
    try {
      orders = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        for (const appliedC of appliedCouponList) {
          const couponUpdate = await tx.coupon.updateMany({
            where: {
              id: appliedC.id,
              active: true,
              ...(appliedC.usageLimit != null ? { usedCount: { lt: appliedC.usageLimit } } : {}),
            },
            data: { usedCount: { increment: 1 } },
          });
          if (couponUpdate.count === 0) {
            throw new OutOfStockError("Coupon is no longer available or reached its usage limit.");
          }
          if (appliedC.campaignId) {
            await tx.marketingCampaign.updateMany({
              where: { id: appliedC.campaignId },
              data: {
                attributedOrders: { increment: 1 },
                attributedGmvInr: { increment: grandTotal },
                actualSpendInr: { increment: fromPaise(appliedC.discountPaise) },
              },
            });
          }
        }
        if (pointsToRedeem > 0) {
          const updatedAcct = await tx.loyaltyAccount.updateMany({
            where: { userId: req.user!.id, balance: { gte: pointsToRedeem } },
            data: { balance: { decrement: pointsToRedeem } },
          });
          if (updatedAcct.count === 0) {
            throw new OutOfStockError("Insufficient loyalty points balance for redemption.");
          }
          const account = await tx.loyaltyAccount.findUniqueOrThrow({ where: { userId: req.user!.id } });
          await tx.loyaltyTransaction.create({
            data: { accountId: account.id, type: "REDEEMED_CHECKOUT", points: -pointsToRedeem, note: `Checkout ${checkoutGroupId.slice(0, 8)}` },
          });
        }
        if (activeCreditLine) {
          const maxPriorUtilized = Math.max(0, activeCreditLine.approvedLimitInr - grandTotal);
          const creditDraw = await tx.b2bCreditLine.updateMany({
            where: { id: activeCreditLine.id, status: "ACTIVE", utilizedInr: { lte: maxPriorUtilized } },
            data: { utilizedInr: { increment: grandTotal } },
          });
          if (creditDraw.count === 0) {
            throw new OutOfStockError("Insufficient available Net-Terms credit limit.");
          }
          await tx.b2bCreditTransaction.create({
            data: {
              creditLineId: activeCreditLine.id,
              txType: "UTILIZE",
              amountInr: grandTotal,
              dueDate: new Date(Date.now() + activeCreditLine.netDays * 86_400_000),
              referenceNote: `Checkout ${checkoutGroupId.slice(0, 8)} (Net-${activeCreditLine.netDays})`,
            },
          });
        }

        const created: Array<
          Prisma.OrderGetPayload<{
            include: { items: true; buyer: true; seller: true; address: true };
          }>
        > = [];
        for (const [index, group] of sellerGroups.entries()) {
          const split = sellerSplitFor(group);
          // Phase 7: the per-group ETA for the CHOSEN speed, not the
          // whole-checkout worst-case from availableDeliverySpeeds above
          // (that worst-case is only for deciding what's offered to the
          // buyer as one shared choice) — each seller's own package still
          // shows its own real estimate.
          const groupOwnOption = perSellerDeliveryOptions[index].find((o) => o.speed === deliverySpeed);
          const groupEstimate = groupOwnOption?.etaDate ?? estimateDeliveryDate(sellerProfileById.get(group.sellerId)?.state, address.state);
          const order = await tx.order.create({
            data: {
              buyerId: req.user!.id,
              sellerId: group.sellerId,
              addressId: address.id,
              totalAmount: group.total,
              couponCode: appliedCouponCode,
              couponCodes: appliedCouponList.map((c) => c.code),
              discountAmount: Math.round(group.discountShare * 100) / 100,
              // Recorded on the first sibling order only (not split
              // across the group) — the rollback path sums this field
              // across every order in the checkoutGroupId, so it's
              // correct regardless of which single order carries it;
              // simpler than proportionally dividing the points
              // themselves the way the rupee discount is divided above.
              redeemedLoyaltyPoints: index === 0 ? pointsToRedeem : 0,
              sellerPayoutAmount: split.sellerAmount,
              platformCommission: split.platformAmount,
              status: "PLACED",
              paymentStatus: initialPaymentStatus,
              paymentMethod: paymentMethod === "COD" ? "COD" : "ONLINE",
              estimatedDeliveryAt: groupEstimate,
              razorpayOrderId: paymentMethod === "ONLINE" && paymentOrder?.provider === "razorpay" ? paymentOrder.orderId : null,
              razorpayPaymentId: paymentMethod === "UPI_DIRECT" && upiUtr ? `upi_${upiUtr}` : null,
              buyerGstin,
              checkoutGroupId,
              giftWrap,
              giftMessage: giftWrap ? giftMessage || null : null,
              giftWrapCharge: giftWrap ? GIFT_WRAP_CHARGE : 0,
              shippingCharge: group.shippingCharge,
              requestInstallation: Boolean(requestInstallation),
              installationDate: installationDate ? new Date(installationDate) : null,
              idempotencyKey: index === 0 && idempotencyKey ? idempotencyKey : null,
              affiliateCode: affiliateCode
                ? affiliateCode.trim().toUpperCase()
                : effectiveAffiliateFromCoupon,
              items: {
                create: group.items.map((line) => ({
                  productId: line.productId,
                  quantity: line.quantity,
                  price: line.unitPrice,
                  hsnCode: line.product.hsnCode,
                  gstRatePercent: line.product.gstRatePercent,
                  variantId: line.variant?.id,
                  variantLabel: line.variant ? formatVariantLabel(line.variant.attributes) : null,
                  offerId: line.offer?.id ?? null,
                  giftWrap: Boolean(line.giftWrap),
                  giftMessage: line.giftWrap ? (line.giftMessage || null) : null,
                })),
              },
            },
            include: { items: true, buyer: true, seller: true, address: true },
          });
          created.push(order);
        }

        const createdBySellerId = new Map(created.map((o) => [o.sellerId, o]));
        const committedImmediately =
          paymentMethod === "COD" ||
          initialPaymentStatus.startsWith("mock_paid:") ||
          initialPaymentStatus.startsWith("credit_net_") ||
          initialPaymentStatus === "upi_pending_verification";

        for (const line of resolvedItems) {
          const lineSellerId = line.offer ? line.offer.sellerId : line.product.sellerId;
          const lineOrder = createdBySellerId.get(lineSellerId);
          if (line.offer) {
            // Multi-seller offer sold — decrement the offer's own stock
            const result = await tx.productOffer.updateMany({
              where: { id: line.offer.id, stock: { gte: line.quantity } },
              data: { stock: { decrement: line.quantity } },
            });
            if (result.count === 0) {
              throw new OutOfStockError(
                `Only a few units of "${line.product.name}" from ${line.offer.seller.companyName} were left and someone else just bought them. Please review your cart.`
              );
            }
            if (lineOrder) {
              await recordCheckoutReservationInTx(tx, {
                userId: req.user!.id,
                sellerId: lineSellerId,
                orderId: lineOrder.id,
                productId: line.productId,
                offerId: line.offer.id,
                quantity: line.quantity,
                committedImmediately,
              });
            }
            continue;
          }
          if (line.variant) {
            // Variant sold — decrement the variant's own stock, not the
            // parent product's (Product.stock is display-only once a
            // product has variants; see shapeForAccountType comment).
            const result = await tx.productVariant.updateMany({
              where: { id: line.variant.id, stock: { gte: line.quantity } },
              data: { stock: { decrement: line.quantity } },
            });
            if (result.count === 0) {
              const label = formatVariantLabel(line.variant.attributes);
              throw new OutOfStockError(`Only a few of "${line.product.name}"${label ? ` (${label})` : ""} were left and someone else just bought them. Please review your cart.`);
            }
            if (lineOrder) {
              await recordCheckoutReservationInTx(tx, {
                userId: req.user!.id,
                sellerId: lineSellerId,
                orderId: lineOrder.id,
                productId: line.productId,
                variantId: line.variant.id,
                quantity: line.quantity,
                committedImmediately,
              });
            }
            continue;
          }
          if (line.product.stock == null) continue; // unlimited-stock listing, nothing to decrement
          const result = await tx.product.updateMany({
            where: { id: line.productId, stock: { gte: line.quantity } },
            data: { stock: { decrement: line.quantity } },
          });
          if (result.count === 0) {
            throw new OutOfStockError(`Only a few of "${line.product.name}" were left and someone else just bought them. Please review your cart.`);
          }
          const components = bundleComponentMap.get(line.productId) || [];
          for (const comp of components) {
            const compQty = line.quantity * comp.bundleQuantity;
            const compDec = await tx.product.updateMany({
              where: { id: comp.relatedProductId, OR: [{ stock: null }, { stock: { gte: compQty } }] },
              data: { stock: { decrement: compQty } },
            });
            if (compDec.count === 0) {
              throw new OutOfStockError(`Bundle component "${comp.componentName}" went out of stock during checkout.`);
            }
          }
          if (lineOrder) {
            await recordCheckoutReservationInTx(tx, {
              userId: req.user!.id,
              sellerId: lineSellerId,
              orderId: lineOrder.id,
              productId: line.productId,
              quantity: line.quantity,
              committedImmediately,
            });
          }
        }

        for (const o of created) {
          await writeOutboxEvent(tx, {
            aggregateType: "Order",
            aggregateId: o.id,
            eventType: "ORDER_PLACED",
            dedupKey: `outbox_order_placed_${o.id}`,
            payload: {
              orderId: o.id,
              userId: o.buyerId,
              sellerId: o.sellerId,
              totalAmount: o.totalAmount,
              message: `Order #${o.id.slice(-8)} placed (₹${o.totalAmount.toLocaleString("en-IN")}).`,
              link: "/dashboard/buyer",
            },
          });
        }

        if (appliedCouponList.length > 0 && created[0]) {
          for (const appliedC of appliedCouponList) {
            await tx.couponRedemption
              .create({
                data: {
                  couponId: appliedC.id,
                  userId: req.user!.id,
                  orderId: created[0].id,
                  discountInr: fromPaise(appliedC.discountPaise),
                },
              })
              .catch(() => undefined);
            await tx.clippedCoupon
              .updateMany({
                where: { userId: req.user!.id, couponId: appliedC.id, redeemedAt: null },
                data: { redeemedAt: new Date() },
              })
              .catch(() => undefined);
          }
        }

        return created;
      });
    } catch (err) {
      if (err instanceof OutOfStockError) {
        return res.status(409).json({ error: err.message });
      }
      throw err;
    }

    // Phase 6 (stock alerts): fire-and-forget, after the transaction
    // commits — checkLowStock does its own separate reads/writes against
    // the top-level `prisma` client, not `tx`, so it can't run inside the
    // transaction above. Runs regardless of payment path (COD vs online)
    // since stock is decremented immediately either way, before any
    // payment settles.
    for (const productId of new Set(resolvedItems.map((line) => line.productId))) {
      checkLowStock(productId).catch(() => undefined);
    }

    const linkedServiceBookings = requestInstallation && orders.length > 0
      ? await createLinkedInstallationsForOrders({ buyerId: req.user!.id, orders }).catch(() => [])
      : [];

    // Affiliate / Associate commission attribution (blocks self-referral; supports promo code attribution)
    const effectiveAff = affiliateCode?.trim() || effectiveAffiliateFromCoupon;
    if (effectiveAff && orders.length > 0) {
      const normalizedAff = effectiveAff.toUpperCase();
      prisma.affiliateProfile
        .findUnique({ where: { affiliateCode: normalizedAff } })
        .then(async (aff) => {
          if (!aff || aff.status !== "ACTIVE" || aff.userId === req.user!.id) return;
          for (const ord of orders) {
            const commissionInr = roundInr((ord.totalAmount * aff.commissionRatePercent) / 100);
            await prisma.affiliateCommission
              .create({
                data: {
                  affiliateId: aff.id,
                  orderId: ord.id,
                  orderAmountInr: ord.totalAmount,
                  commissionRatePercent: aff.commissionRatePercent,
                  commissionInr,
                  status: "PENDING",
                },
              })
              .catch(() => undefined);
          }
          const totalCommission = roundInr(
            orders.reduce((s, o) => s + (o.totalAmount * aff.commissionRatePercent) / 100, 0)
          );
          await prisma.affiliateProfile
            .update({
              where: { id: aff.id },
              data: {
                totalOrders: { increment: orders.length },
                totalEarnedInr: { increment: totalCommission },
              },
            })
            .catch(() => undefined);
        })
        .catch(() => undefined);
    }

    // Save customer's UPI VPA for 1-tap Amazon-style reuse if requested
    if (saveUpi && normalizedUpiVpa) {
      const tokenKey = `upi_vpa:${normalizedUpiVpa}`;
      await prisma.savedPaymentMethod.upsert({
        where: { userId_razorpayTokenId: { userId: req.user!.id, razorpayTokenId: tokenKey } },
        update: { methodType: "upi", upiVpa: normalizedUpiVpa, cardNetwork: detectedUpiAppName },
        create: {
          userId: req.user!.id,
          razorpayTokenId: tokenKey,
          methodType: "upi",
          upiVpa: normalizedUpiVpa,
          cardNetwork: detectedUpiAppName,
        },
      }).catch(() => undefined);
    }

    // Interactive Amazon-style UPI Direct checkout: return QR + app-specific
    // deep-link intents and await UTR / gateway confirmation rather than marking
    // the order settled before the customer completes payment in their UPI app.
    if (paymentMethod === "UPI_DIRECT" && upiFlow && !upiUtr) {
      const merchantVpa = process.env.MERCHANT_UPI_ID || "bharathmart@upi";
      const merchantName = process.env.MERCHANT_UPI_NAME || "BharathMart Marketplace";
      const upiTxRef = `BM${checkoutGroupId.replace(/-/g, "").slice(0, 14).toUpperCase()}`;
      const upiLinks = buildUpiLinks({
        vpa: merchantVpa,
        merchantName,
        amount: grandTotal,
        transactionRef: upiTxRef,
        note: `BharathMart Order ${upiTxRef}`,
        appId: upiApp === "vpa" ? "other" : upiApp,
      });

      return res.status(201).json({
        orders,
        checkoutGroupId,
        payment: {
          provider: "upi_direct",
          requiresAction: true,
          upiFlow,
          upiApp: upiApp || "other",
          upiVpa: normalizedUpiVpa || null,
          upiTxRef,
          upiUri: upiLinks.universalUri,
          intentUri: upiLinks.intentUri,
          appLinks: upiLinks.appLinks,
          vpa: merchantVpa,
          merchantName,
          amount: grandTotal,
          currency: "INR",
          canSimulateDemo: (process.env.PAYMENT_PROVIDER || "mock").toLowerCase() === "mock" && process.env.NODE_ENV !== "production",
        },
      });
    }

    if (paymentMethod === "UPI_DIRECT") {
      for (const order of orders) {
        notify({
          userId: order.seller.userId,
          type: "ORDER_STATUS",
          message: `New UPI Direct order #${order.id.slice(-8)} placed (UTR: ${upiUtr || "pending"}). Verify payment before dispatch.`,
          link: "/dashboard/seller?tab=orders",
        });
      }
      return res.status(201).json({
        orders,
        checkoutGroupId,
        payment: {
          provider: "upi_direct",
          requiresAction: !upiUtr,
          upiUtr: upiUtr || null,
          vpa: process.env.MERCHANT_UPI_ID || "bharathmart@upi",
          merchantName: process.env.MERCHANT_UPI_NAME || "BharathMart Marketplace",
        },
      });
    }

    if (activeCreditLine) {
      for (const order of orders) sendOrderConfirmedNotifications(order as any, order.totalAmount);
      return res.status(201).json({
        orders,
        checkoutGroupId,
        payment: {
          provider: `credit_net_${activeCreditLine.netDays}`,
          requiresAction: false,
          creditLineId: activeCreditLine.id,
          netDays: activeCreditLine.netDays,
        },
      });
    }

    // COD and mock-mode ONLINE orders are already settled/confirmed immediately
    if (paymentMethod === "COD" || (paymentOrder && paymentOrder.provider === "mock")) {
      for (const order of orders) sendOrderConfirmedNotifications(order as any, order.totalAmount);
      return res.status(201).json({
        orders,
        linkedServiceBookings,
        checkoutGroupId,
        payment: {
          provider: paymentMethod === "COD" ? "cod" : "mock",
          requiresAction: false,
          upiUtr: null,
          vpa: process.env.MERCHANT_UPI_ID || "bharathmart@upi",
          merchantName: process.env.MERCHANT_UPI_NAME || "BharathMart Marketplace",
        },
      });
    }

    // Real Razorpay flow: the DB orders + stock decrement + coupon usage
    // are committed now (reserving stock for the payment window), but
    // they're not "confirmed" — no email/notify yet — until payment is
    // actually verified via POST /orders/:id/verify-payment (client-side,
    // immediate) or the /orders/webhook/razorpay webhook (reliable
    // fallback if the buyer closes the tab mid-payment).
    res.status(201).json({
      orders,
      linkedServiceBookings,
      checkoutGroupId,
      payment: {
        provider: "razorpay",
        requiresAction: true,
        keyId: paymentOrder!.keyId,
        razorpayOrderId: paymentOrder!.orderId,
        amount: paymentOrder!.amount,
        currency: paymentOrder!.currency,
        upiPrefill:
          upiApp || normalizedUpiVpa
            ? {
                method: "upi",
                app: upiApp || "other",
                vpa: normalizedUpiVpa,
              }
            : undefined,
      },
    });
  } catch (err) {
    next(err);
  }
});

// Shared by the mock/COD-instant-success path above and the two real-payment
// confirmation paths below (verify-payment, webhook) so "an order just
// became confirmed" always triggers the same email + in-app notifications
// exactly once.
function sendOrderConfirmedNotifications(
  order: {
    id: string;
    buyerId: string;
    sellerId: string;
    buyer: { email: string; name: string; phone?: string | null };
    seller: { userId: string; companyName: string };
    estimatedDeliveryAt?: Date | null;
    status: string;
    totalAmount: number;
    createdAt: Date;
    shippingAddress?: string;
    buyerGst?: string | null;
    paymentMethod?: string;
    items?: Array<{ product?: { name?: string } }>;
  },
  total: number
) {
  const deliveryLine = order.estimatedDeliveryAt
    ? ` Estimated delivery: ${order.estimatedDeliveryAt.toLocaleDateString("en-IN", { day: "numeric", month: "short" })}.`
    : "";
  // Fire-and-forget order-confirmation email; a delivery failure here
  // shouldn't fail the checkout itself (same pattern as the profileView
  // fire-and-forget log in seller.routes.ts).
  sendEmail({
    to: order.buyer.email,
    subject: `BharathMart order confirmed — #${order.id.slice(-8)}`,
    text: `Hi ${order.buyer.name}, your order with ${order.seller.companyName} for ₹${total} has been placed. The seller has been notified and will ship your order.${deliveryLine}`,
  }).catch(() => undefined);

  // Previously the seller only found out about a new order by manually
  // reopening the Orders tab — nothing notified them when one came in.
  notify({
    userId: order.seller.userId,
    type: "ORDER_STATUS",
    message: `New order #${order.id.slice(-8)} placed — ₹${total.toLocaleString("en-IN")}.`,
    link: `/dashboard/seller`,
  });

  notify({
    userId: order.buyerId,
    type: "ORDER_STATUS",
    message: `Your order #${order.id.slice(-8)} has been placed.`,
    link: `/dashboard/buyer`,
  });

  // Phase 8 (seller API): fires the seller's configured webhook(s), if
  // any — a no-op (one cheap indexed lookup, no HTTP call) for the vast
  // majority of sellers who've never set one up.
  deliverOrderWebhook(order.sellerId, "order.placed", {
    event: "order.placed",
    orderId: order.id,
    status: order.status,
    totalAmount: order.totalAmount,
    createdAt: order.createdAt.toISOString(),
  }).catch(() => undefined);

  if (order.shippingAddress || order.buyer.email) {
    void syncOrderToCrm({
      id: order.id,
      totalAmount: order.totalAmount,
      shippingAddress: order.shippingAddress || "India",
      buyerName: order.buyer.name,
      buyerEmail: order.buyer.email,
      buyerPhone: order.buyer.phone ?? null,
      buyerGst: order.buyerGst ?? null,
      sellerCompany: order.seller.companyName,
      itemNames: (order.items ?? []).map((i) => i.product?.name || "").filter(Boolean),
      paymentMethod: order.paymentMethod,
    });
  }
}

// Fires an email (in addition to the in-app notify() call already made by
// the caller) whenever an order's fulfillment status changes post-placement
// — gap-analysis item: previously only an in-app notification fired, easy
// to miss if the buyer doesn't have the tab open.
function sendStatusChangeEmail(order: { id: string; buyer: { email: string; name: string } }, status: string, extra?: string) {
  const statusLabel = status.replace(/_/g, " ").toLowerCase();
  sendEmail({
    to: order.buyer.email,
    subject: `Your BharathMart order #${order.id.slice(-8)} is ${statusLabel}`,
    text: `Hi ${order.buyer.name}, your order #${order.id.slice(-8)} is now ${statusLabel}.${extra ? ` ${extra}` : ""}`,
  }).catch(() => undefined);
}

// Called once the buyer's browser gets a successful response back from the
// Razorpay Checkout widget. This is the fast/happy path — verifies the
// signature and flips every order in this payment's checkout group to
// paid. Not the only path to "paid": the webhook below covers the buyer
// closing the tab before this fires. `:id` is any one order from the
// group (the frontend has orders[0].id from the checkout response) — its
// razorpayOrderId is used to find every sibling order sharing this payment.
router.post("/:id/verify-payment", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const schema = z.object({
      razorpayPaymentId: z.string(),
      razorpaySignature: z.string(),
    });
    const { razorpayPaymentId, razorpaySignature } = schema.parse(req.body);

    const anchorOrder = await prisma.order.findUnique({ where: { id: req.params.id } });
    if (!anchorOrder || anchorOrder.buyerId !== req.user!.id) {
      return res.status(404).json({ error: "Order not found" });
    }
    if (!anchorOrder.razorpayOrderId) {
      return res.status(400).json({ error: "This order wasn't created with Razorpay" });
    }

    const siblingOrders = await prisma.order.findMany({
      where: { razorpayOrderId: anchorOrder.razorpayOrderId },
      include: { buyer: true, seller: { include: { payoutAccount: true } } },
    });

    // Idempotent: if the webhook already confirmed this group (race with
    // this call), don't re-send notifications or error out.
    if (siblingOrders.every((o) => o.paymentStatus.startsWith("razorpay_paid:"))) {
      return res.json({ orders: siblingOrders, payment: { provider: "razorpay", verified: true } });
    }

    const valid = verifyPaymentSignature(anchorOrder.razorpayOrderId, razorpayPaymentId, razorpaySignature);
    if (!valid) {
      return res.status(400).json({ error: "Payment verification failed — signature mismatch." });
    }

    const updated = await confirmRazorpayPaymentForGroup(siblingOrders, razorpayPaymentId);
    res.json({ orders: updated, payment: { provider: "razorpay", verified: true } });
  } catch (err) {
    next(err);
  }
});

// Direct Free UPI UTR submission — buyer confirms their 12-digit UPI reference number
router.post("/:id/submit-upi-utr", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const schema = z.object({
      upiUtr: z
        .string()
        .trim()
        .regex(/^[a-zA-Z0-9_-]{8,35}$/, "UPI reference / UTR must be 8-35 alphanumeric characters"),
    });
    const { upiUtr } = schema.parse(req.body);

    const anchorOrder = await prisma.order.findUnique({
      where: { id: req.params.id },
      include: { buyer: true, seller: true },
    });
    if (!anchorOrder || anchorOrder.buyerId !== req.user!.id) {
      return res.status(404).json({ error: "Order not found" });
    }

    const checkoutGroupId = anchorOrder.checkoutGroupId;
    const duplicateUtrOrder = await prisma.order.findFirst({
      where: {
        razorpayPaymentId: `upi_${upiUtr}`,
        status: { not: "CANCELLED" },
        ...(checkoutGroupId ? { checkoutGroupId: { not: checkoutGroupId } } : { id: { not: anchorOrder.id } }),
      },
      select: { id: true },
    });
    if (duplicateUtrOrder) {
      return res.status(409).json({
        error: "This UPI UTR reference is already submitted on another active order",
      });
    }
    const siblingOrders = checkoutGroupId
      ? await prisma.order.findMany({
          where: { checkoutGroupId },
          include: { buyer: true, seller: true },
        })
      : [anchorOrder];

    for (const order of siblingOrders) {
      if (
        (order.status !== "PLACED" && order.status !== "CONFIRMED") ||
        order.paymentStatus.includes("paid") ||
        order.paymentStatus.includes("refund") ||
        order.paymentStatus === "upi_verified"
      ) {
        return res.status(400).json({
          error: `Order #${order.id.slice(-8)} cannot accept UTR in status ${order.status} / ${order.paymentStatus}`,
        });
      }
    }

    const updatedOrders = [];
    for (const order of siblingOrders) {
      const updated = await prisma.order.update({
        where: { id: order.id },
        data: {
          paymentStatus: "upi_pending_verification",
          razorpayPaymentId: `upi_${upiUtr}`,
        },
        include: {
          buyer: { select: { id: true, name: true, email: true, phone: true } },
          seller: true,
          items: true,
          address: true,
        },
      });
      notify({
        userId: order.seller.userId,
        type: "ORDER_STATUS",
        message: `Buyer submitted UPI UTR ${upiUtr} for order #${order.id.slice(-8)} (₹${order.totalAmount.toLocaleString("en-IN")}). Please verify receipt in Orders.`,
        link: "/dashboard/seller?tab=orders",
      });
      updatedOrders.push(updated);
    }

    res.json({
      success: true,
      message: "UPI reference submitted. Order awaits seller/admin payment verification.",
      orders: updatedOrders,
      upiUtr,
    });
  } catch (err) {
    next(err);
  }
});

// Live UPI payment status polling endpoint (used by Amazon-style UPI modal)
router.get("/:id/upi-status", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const order = await prisma.order.findUnique({ where: { id: req.params.id } });
    if (!order || order.buyerId !== req.user!.id) {
      return res.status(404).json({ error: "Order not found" });
    }
    const verified =
      order.paymentStatus.startsWith("upi_verified") ||
      order.paymentStatus.startsWith("razorpay_paid:") ||
      order.paymentStatus.startsWith("cashfree_paid:") ||
      order.paymentStatus.startsWith("mock_paid:");

    res.json({
      orderId: order.id,
      status: order.status,
      paymentStatus: order.paymentStatus,
      verified,
      upiUtr: order.razorpayPaymentId?.startsWith("upi_") ? order.razorpayPaymentId.slice(4) : null,
    });
  } catch (err) {
    next(err);
  }
});

// Dev/Sandbox-only endpoint to simulate instant UPI app approval when PAYMENT_PROVIDER=mock
router.post("/:id/confirm-upi-demo", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const isMockProvider = (process.env.PAYMENT_PROVIDER || "mock").toLowerCase() === "mock";
    if (!isMockProvider || process.env.NODE_ENV === "production") {
      return res.status(403).json({ error: "Demo UPI simulation is disabled outside mock/dev mode." });
    }

    const anchorOrder = await prisma.order.findUnique({
      where: { id: req.params.id },
      include: { buyer: true, seller: true },
    });
    if (!anchorOrder || anchorOrder.buyerId !== req.user!.id) {
      return res.status(404).json({ error: "Order not found" });
    }

    const siblingOrders = anchorOrder.checkoutGroupId
      ? await prisma.order.findMany({
          where: { checkoutGroupId: anchorOrder.checkoutGroupId },
          include: { buyer: true, seller: true },
        })
      : [anchorOrder];

    const demoUtr = `DEMO${Date.now().toString().slice(-8)}`;
    const updatedOrders = [];
    for (const order of siblingOrders) {
      if (order.paymentStatus.startsWith("upi_verified")) {
        updatedOrders.push(order);
        continue;
      }
      const updated = await prisma.order.update({
        where: { id: order.id },
        data: {
          paymentStatus: "upi_verified",
          razorpayPaymentId: `upi_${demoUtr}`,
        },
        include: { buyer: true, seller: true, items: true, address: true },
      });
      sendOrderConfirmedNotifications(updated as any, updated.totalAmount);
      updatedOrders.push(updated);
    }

    res.json({
      success: true,
      verified: true,
      upiUtr: demoUtr,
      orders: updatedOrders,
    });
  } catch (err) {
    next(err);
  }
});

const verifyUpiSchema = z.object({
  approve: z.boolean().default(true),
});

// Seller or Admin manually verifies receipt of direct UPI funds
router.post("/:id/verify-upi", requireAuth, requireRole("SELLER", "ADMIN", "FINANCE_ADMIN", "FINANCE_OFFICER"), async (req: AuthedRequest, res, next) => {
  try {
    const { approve } = verifyUpiSchema.parse(req.body || {});
    const order = await prisma.order.findUnique({
      where: { id: req.params.id },
      include: { buyer: true, seller: true },
    });
    if (!order) {
      return res.status(404).json({ error: "Order not found" });
    }
    const isAdmin =
      req.user!.role === "ADMIN" ||
      req.user!.role === "FINANCE_ADMIN" ||
      req.user!.role === "FINANCE_OFFICER" ||
      req.user!.role === "SUPER_ADMIN";
    if (order.seller.userId !== req.user!.id && !isAdmin) {
      return res.status(403).json({ error: "Only the order seller or admin can verify payment" });
    }
    if (order.paymentMethod !== "ONLINE" || !order.paymentStatus.startsWith("upi_")) {
      return res.status(400).json({ error: "UPI verification is only valid for UPI Direct orders" });
    }
    if (order.status === "CANCELLED") {
      return res.status(400).json({ error: "Cannot verify UPI payment on a cancelled order" });
    }
    if (order.paymentStatus === "upi_verified" || order.paymentStatus.includes("paid") || order.paymentStatus.includes("refund")) {
      return res.json({ success: true, alreadyVerified: order.paymentStatus === "upi_verified", order });
    }

    const claimed = await prisma.order.updateMany({
      where: {
        id: order.id,
        paymentMethod: "ONLINE",
        status: { not: "CANCELLED" },
        AND: [
          { paymentStatus: { startsWith: "upi_" } },
          { paymentStatus: { notIn: ["upi_verified", "upi_rejected"] } },
        ],
      },
      data: {
        paymentStatus: approve ? "upi_verified" : "upi_rejected",
      },
    });
    if (claimed.count === 0) {
      const latest = await prisma.order.findUnique({ where: { id: order.id }, include: { buyer: true, seller: true, items: true, address: true } });
      return res.status(409).json({ error: "Order payment verification state has already been updated", order: latest });
    }

    const updated = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
      include: { buyer: true, seller: true, items: true, address: true },
    });

    if (approve) {
      await prisma.payment.upsert({
        where: { orderId: order.id },
        create: {
          orderId: order.id,
          userId: order.buyerId,
          provider: "UPI_DIRECT",
          providerOrderId: order.id,
          providerPaymentId: order.razorpayPaymentId || null,
          amount: order.totalAmount,
          currency: "INR",
          status: "PAID",
          paymentMethod: "UPI_DIRECT",
          paidAt: new Date(),
        },
        update: {
          providerPaymentId: order.razorpayPaymentId || undefined,
          status: "PAID",
          paidAt: new Date(),
        },
      }).catch(() => undefined);
      await commitReservationsForOrder(order.id).catch(() => undefined);
      await recordOrderCaptureLedger({
        id: updated.id,
        buyerId: updated.buyerId,
        sellerId: updated.sellerId,
        totalAmount: updated.totalAmount,
        platformCommission: updated.platformCommission,
        sellerPayoutAmount: updated.sellerPayoutAmount,
        shippingCharge: updated.shippingCharge,
      }).catch(() => undefined);
      sendOrderConfirmedNotifications(updated as any, updated.totalAmount);
    } else {
      notify({
        userId: order.buyerId,
        type: "ORDER_STATUS",
        message: `UPI payment proof for order #${order.id.slice(-8)} could not be verified. Please contact the seller or submit the valid UTR.`,
        link: "/dashboard/buyer",
      });
    }
    res.json({ success: true, order: updated });
  } catch (err) {
    next(err);
  }
});

// Shared between the client-side verify call above and the payment.captured
// webhook below — marks every order in a payment's checkout group as paid,
// fires per-seller post-capture transfers for multi-seller groups (single-
// seller groups already got their transfer inline at order-creation time —
// see createPaymentOrder's `transfer` param in POST /checkout), and sends
// the usual order-confirmed notifications, all exactly once per order.
type OrderWithBuyerAndPayout = Prisma.OrderGetPayload<{ include: { buyer: true; seller: { include: { payoutAccount: true } } } }>;

export async function confirmRazorpayPaymentForGroup(siblingOrders: OrderWithBuyerAndPayout[], razorpayPaymentId: string) {
  const isMultiSeller = siblingOrders.length > 1;
  const updatedOrders = [];
  for (const order of siblingOrders) {
    if (order.paymentStatus.startsWith("razorpay_paid:")) {
      updatedOrders.push(order);
      continue;
    }

    // Atomic claim: prevents duplicate notifications or transfers when
    // client verify-payment and payment.captured webhook race.
    const claimed = await prisma.order.updateMany({
      where: {
        id: order.id,
        NOT: { paymentStatus: { startsWith: "razorpay_paid:" } },
      },
      data: {
        paymentStatus: `razorpay_paid:${razorpayPaymentId}`,
        razorpayPaymentId,
      },
    });

    if (claimed.count === 0) {
      const latest = await prisma.order.findUnique({ where: { id: order.id }, include: { buyer: true, seller: true } });
      if (latest) updatedOrders.push(latest);
      continue;
    }

    let transferId: string | null = null;
    if (isMultiSeller && order.sellerPayoutAmount && order.seller.payoutAccount?.status === "VERIFIED" && order.seller.payoutAccount.razorpayAccountId) {
      try {
        const transfer = await createTransfer(razorpayPaymentId, {
          razorpayAccountId: order.seller.payoutAccount.razorpayAccountId,
          sellerAmount: order.sellerPayoutAmount,
        });
        transferId = transfer?.transferId ?? null;
      } catch {
        // Transfer failure falls back to Finance payout reconciliation queue
      }
    }

    const updated = await prisma.order.update({
      where: { id: order.id },
      data: { ...(transferId ? { razorpayTransferId: transferId } : {}) },
      include: { buyer: true, seller: true },
    });

    await prisma.payment.upsert({
      where: { orderId: order.id },
      create: {
        orderId: order.id,
        userId: order.buyerId,
        provider: "RAZORPAY",
        providerOrderId: order.razorpayOrderId,
        providerPaymentId: razorpayPaymentId,
        amount: order.totalAmount,
        currency: "INR",
        status: "PAID",
        paymentMethod: order.paymentMethod,
        paidAt: new Date(),
      },
      update: {
        providerPaymentId: razorpayPaymentId,
        status: "PAID",
        paidAt: new Date(),
      },
    }).catch(() => undefined);

    await commitReservationsForOrder(order.id).catch(() => undefined);
    await recordOrderCaptureLedger({
      id: updated.id,
      buyerId: updated.buyerId,
      sellerId: updated.sellerId,
      totalAmount: updated.totalAmount,
      platformCommission: updated.platformCommission,
      sellerPayoutAmount: updated.sellerPayoutAmount,
      shippingCharge: updated.shippingCharge,
    }).catch(() => undefined);

    sendOrderConfirmedNotifications(updated, updated.totalAmount);
    updatedOrders.push(updated);
  }
  return updatedOrders;
}

export async function confirmCashfreePaymentForGroup(siblingOrders: any[], cashfreePaymentId: string) {
  const updatedOrders = [];
  for (const order of siblingOrders) {
    if (order.paymentStatus?.startsWith("cashfree_paid:")) {
      updatedOrders.push(order);
      continue;
    }
    const claimed = await prisma.order.updateMany({
      where: {
        id: order.id,
        NOT: { paymentStatus: { startsWith: "cashfree_paid:" } },
      },
      data: {
        paymentStatus: `cashfree_paid:${cashfreePaymentId}`,
        razorpayPaymentId: `cf_${cashfreePaymentId}`,
      },
    });
    if (claimed.count === 0) {
      const latest = await prisma.order.findUnique({ where: { id: order.id }, include: { buyer: true, seller: true } });
      if (latest) updatedOrders.push(latest);
      continue;
    }
    const updated = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
      include: { buyer: true, seller: true },
    });
    await prisma.payment.upsert({
      where: { orderId: order.id },
      create: {
        orderId: order.id,
        userId: order.buyerId,
        provider: "CASHFREE",
        providerOrderId: order.id,
        providerPaymentId: cashfreePaymentId,
        amount: order.totalAmount,
        currency: "INR",
        status: "PAID",
        paymentMethod: order.paymentMethod,
        paidAt: new Date(),
      },
      update: {
        providerPaymentId: cashfreePaymentId,
        status: "PAID",
        paidAt: new Date(),
      },
    }).catch(() => undefined);
    await commitReservationsForOrder(order.id).catch(() => undefined);
    await recordOrderCaptureLedger({
      id: updated.id,
      buyerId: updated.buyerId,
      sellerId: updated.sellerId,
      totalAmount: updated.totalAmount,
      platformCommission: updated.platformCommission,
      sellerPayoutAmount: updated.sellerPayoutAmount,
      shippingCharge: updated.shippingCharge,
    }).catch(() => undefined);
    sendOrderConfirmedNotifications(updated as any, updated.totalAmount);
    updatedOrders.push(updated);
  }
  return updatedOrders;
}

export async function cancelPendingCashfreeGroup(siblingOrders: any[]) {
  const pendingOrders = siblingOrders.filter((o) =>
    (o.paymentStatus?.startsWith("cashfree_created:") || o.paymentStatus === "PENDING") &&
    o.status !== "CANCELLED"
  );
  if (pendingOrders.length === 0) return;

  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    for (const order of pendingOrders) {
      const claimed = await tx.order.updateMany({
        where: { id: order.id, status: { not: "CANCELLED" } },
        data: { status: "CANCELLED", cancelledAt: new Date(), paymentStatus: "payment_failed" },
      });
      if (claimed.count === 0) continue;

      const items = await tx.orderItem.findMany({ where: { orderId: order.id } });
      for (const item of items) {
        if (item.offerId) {
          await tx.productOffer.update({ where: { id: item.offerId }, data: { stock: { increment: item.quantity } } });
        } else if (item.variantId) {
          await tx.productVariant.update({ where: { id: item.variantId }, data: { stock: { increment: item.quantity } } });
        } else {
          await tx.product.updateMany({ where: { id: item.productId, stock: { not: null } }, data: { stock: { increment: item.quantity } } });
        }
      }
    }

    const couponCode = pendingOrders[0]?.couponCode;
    if (couponCode) {
      await tx.coupon.updateMany({
        where: { code: couponCode, usedCount: { gt: 0 } },
        data: { usedCount: { decrement: 1 } },
      });
    }

    const redeemedPoints = pendingOrders.reduce(
      (sum: number, o: { redeemedLoyaltyPoints?: number }) => sum + (o.redeemedLoyaltyPoints || 0),
      0
    );
    if (redeemedPoints > 0) {
      const account = await tx.loyaltyAccount.findUnique({ where: { userId: pendingOrders[0].buyerId } });
      if (account) {
        await tx.loyaltyAccount.update({ where: { id: account.id }, data: { balance: { increment: redeemedPoints } } });
        await tx.loyaltyTransaction.create({
          data: { accountId: account.id, type: "REDEEMED_CHECKOUT", points: redeemedPoints, note: "Refunded — Cashfree payment failed" },
        });
      }
    }
  });
  for (const order of pendingOrders) {
    await releaseReservationsForOrder(order.id, "PAYMENT_FAILED").catch(() => undefined);
  }
}

// Razorpay webhook — NOT behind requireAuth (Razorpay itself calls this,
// there's no user session), and deliberately mounted in index.ts with a
// raw-body parser ahead of the app-wide express.json(), since signature
// verification needs the exact bytes Razorpay signed. Handles
// payment.captured (confirm) and payment.failed (release the reserved
// stock/coupon usage rather than leaving the order stuck forever).
export async function razorpayWebhookHandler(req: Request, res: Response) {
  const signature = req.header("x-razorpay-signature") || "";
  const rawBody = Buffer.isBuffer(req.body)
    ? req.body.toString("utf8")
    : typeof req.body === "string"
    ? req.body
    : JSON.stringify(req.body || {});

  if (!verifyWebhookSignature(rawBody, signature)) {
    await recordWebhookEventLog({
      provider: "RAZORPAY",
      eventId: req.header("x-razorpay-event-id") || "",
      eventType: "signature_rejected",
      signatureValid: false,
      rawBody,
    }).catch(() => undefined);
    return res.status(400).json({ error: "Invalid webhook signature" });
  }

  let payload: {
    event?: string;
    payload?: {
      payment?: { entity?: { order_id?: string; id?: string } };
      transfer?: { entity?: { id?: string; source?: string; recipient?: string } };
    };
  };
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return res.status(400).json({ error: "Invalid JSON" });
  }

  const eventId = req.header("x-razorpay-event-id") || `${payload.event || "evt"}:${payload.payload?.payment?.entity?.id || ""}:${payload.payload?.payment?.entity?.order_id || ""}`;
  const whLog = await recordWebhookEventLog({
    provider: "RAZORPAY",
    eventId,
    eventType: payload.event || "unknown",
    signatureValid: true,
    rawBody,
    payload,
  }).catch(() => ({ duplicate: false, logId: "" }));

  if (whLog.duplicate) {
    return res.json({ received: true, duplicate: true });
  }

  const razorpayOrderId = payload.payload?.payment?.entity?.order_id;
  const razorpayPaymentId = payload.payload?.payment?.entity?.id;

  // transfer.processed fires once a Route split transfer actually settles
  // — separate from payment.captured above, and keyed by payment id
  // (`source`) rather than order id, so it's handled before the
  // order-id-based lookup below (which transfer.processed events won't
  // have) rather than falling through it. Uses updateMany since a
  // multi-seller group's post-capture transfers land on different orders
  // that share nothing but the source payment id — but each transfer
  // event only carries ITS OWN transfer id, so this only ever needs to
  // touch the one order whose razorpayTransferId was already set to a
  // matching pending value; in the common (single-seller) case there's
  // exactly one order per payment anyway.
  if (payload.event === "transfer.processed") {
    const transferId = payload.payload?.transfer?.entity?.id;
    const sourcePaymentId = payload.payload?.transfer?.entity?.source;
    if (transferId && sourcePaymentId) {
      await prisma.order.updateMany({
        where: { razorpayPaymentId: sourcePaymentId, razorpayTransferId: null },
        data: { razorpayTransferId: transferId },
      });
    }
    return res.json({ received: true });
  }

  if (!razorpayOrderId) {
    // Not an event we care about (e.g. a non-payment event type) — ack it
    // anyway so Razorpay doesn't keep retrying.
    return res.json({ received: true });
  }

  const siblingOrders = await prisma.order.findMany({
    where: { razorpayOrderId },
    include: { buyer: true, seller: { include: { payoutAccount: true } } },
  });

  // Not an order payment at all — check whether this is a sponsored-listing
  // boost purchase instead (see boost.routes.ts). Same one-webhook-endpoint
  // approach as the rest of this handler: Razorpay doesn't need to know
  // there are two different kinds of payment behind it.
  if (siblingOrders.length === 0) {
    const boost = await findBoostByRazorpayOrderId(razorpayOrderId);
    if (boost) {
      if (payload.event === "payment.captured" && razorpayPaymentId) {
        await activateBoost(boost.id, razorpayPaymentId);
      } else if (payload.event === "payment.failed" && boost.status === "PENDING") {
        await cancelBoostPayment(boost.id);
      }
    }
    return res.json({ received: true });
  }

  if (payload.event === "payment.captured" && razorpayPaymentId) {
    await confirmRazorpayPaymentForGroup(siblingOrders, razorpayPaymentId);
  } else if (payload.event === "payment.failed") {
    const pendingOrders = siblingOrders.filter((o) => o.paymentStatus.startsWith("razorpay_created:"));
    if (pendingOrders.length > 0) {
      // Release what checkout reserved: restore stock, undo the coupon
      // usage bump (once per checkout, not once per sibling order), and
      // mark every pending order in the group cancelled so nothing sits
      // around looking "placed" with a dead payment behind it.
      const cancelledIds: string[] = [];
      await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        for (const order of pendingOrders) {
          const claimed = await tx.order.updateMany({
            where: { id: order.id, status: { not: "CANCELLED" } },
            data: { status: "CANCELLED", cancelledAt: new Date(), paymentStatus: "razorpay_failed" },
          });
          if (claimed.count === 0) continue;
          cancelledIds.push(order.id);

          const items = await tx.orderItem.findMany({ where: { orderId: order.id } });
          for (const item of items) {
            if (item.offerId) {
              await tx.productOffer.update({ where: { id: item.offerId }, data: { stock: { increment: item.quantity } } });
            } else if (item.variantId) {
              await tx.productVariant.update({ where: { id: item.variantId }, data: { stock: { increment: item.quantity } } });
            } else {
              await tx.product.updateMany({ where: { id: item.productId, stock: { not: null } }, data: { stock: { increment: item.quantity } } });
            }
          }
        }
        const couponCode = pendingOrders[0]?.couponCode;
        if (couponCode) {
          await tx.coupon.updateMany({ where: { code: couponCode, usedCount: { gt: 0 } }, data: { usedCount: { decrement: 1 } } });
        }
        // Phase 4 (buyer loyalty): symmetric restore for the deduction
        // made at checkout — see the redeemedLoyaltyPoints field comment
        // on why summing across pendingOrders is correct regardless of
        // which single sibling order carries the non-zero value.
        const redeemedPoints = pendingOrders.reduce((sum: number, o: { redeemedLoyaltyPoints: number }) => sum + o.redeemedLoyaltyPoints, 0);
        if (redeemedPoints > 0) {
          const account = await tx.loyaltyAccount.findUnique({ where: { userId: pendingOrders[0].buyerId } });
          if (account) {
            await tx.loyaltyAccount.update({ where: { id: account.id }, data: { balance: { increment: redeemedPoints } } });
            await tx.loyaltyTransaction.create({
              data: { accountId: account.id, type: "REDEEMED_CHECKOUT", points: redeemedPoints, note: "Refunded — payment failed" },
            });
          }
        }
      });
      for (const orderId of cancelledIds) {
        await releaseReservationsForOrder(orderId, "PAYMENT_FAILED").catch(() => undefined);
      }
      for (const order of pendingOrders) {
        notify({
          userId: order.buyerId,
          type: "ORDER_STATUS",
          message: `Payment failed for order #${order.id.slice(-8)} — it has been cancelled and stock released. Please try again.`,
          link: `/dashboard/buyer`,
        });
      }
      // Phase 6 (stock alerts): the stock increments above are the one
      // real "stock became available again" moment in this codebase
      // today (the general order-status CANCELLED transition further
      // down does NOT currently restock at all — a separate, broader
      // pre-existing gap noted in this phase's writeup, not fixed here).
      const restockedProductIds = new Set(
        (await prisma.orderItem.findMany({ where: { orderId: { in: pendingOrders.map((o) => o.id) } }, select: { productId: true } })).map(
          (i: { productId: string }) => i.productId
        )
      );
      for (const productId of restockedProductIds) {
        checkBackInStock(productId).catch(() => undefined);
        clearLowStockFlagIfRestocked(productId).catch(() => undefined);
      }
    }
  }

  res.json({ received: true });
}

// Phase 7 (delivery options at checkout): lets the frontend show real
// speed/price/ETA options before the buyer commits to checkout, computed
// from their actual persistent cart (see cart.routes.ts) and a chosen
// saved address — same inputs POST /checkout itself uses to validate
// deliverySpeed, so what's shown here always matches what checkout will
// accept. GET (not part of the checkout schema) since nothing here is
// written — it's a preview.
router.get("/delivery-options", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const addressId = typeof req.query.addressId === "string" ? req.query.addressId : undefined;
    if (!addressId) return res.status(400).json({ error: "addressId is required" });
    const address = await prisma.address.findUnique({ where: { id: addressId } });
    if (!address || address.userId !== req.user!.id) return res.status(404).json({ error: "Address not found" });

    const cart = await prisma.cart.findUnique({ where: { userId: req.user!.id } });
    const cartItems = cart
      ? await prisma.cartItem.findMany({
          where: { cartId: cart.id, savedForLater: false },
          include: { product: { include: { seller: true } } },
        })
      : [];
    if (cartItems.length === 0) return res.json({ options: [] });

    // Distinct sellers across the cart — same grouping POST /checkout
    // does, just derived from the persistent cart instead of the
    // checkout request body.
    const sellersById = new Map(cartItems.map((i: { product: { seller: { id: string; city: string | null; state: string | null } } }) => [i.product.seller.id, i.product.seller]));
    const perSeller = [...sellersById.values()].map((s: { city: string | null; state: string | null }) =>
      getDeliverySpeedOptions({ city: s.city, state: s.state }, { city: address.city, state: address.state })
    );
    const options = intersectDeliverySpeedOptions(perSeller);
    res.json({ options: options.map((o) => ({ speed: o.speed, label: o.label, etaDate: o.etaDate.toISOString(), charge: o.charge })) });
  } catch (err) {
    next(err);
  }
});

router.get("/me", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const orders = await prisma.order.findMany({
      where: { buyerId: req.user!.id },
      include: {
        items: {
          include: {
            product: { include: { seller: true, category: true } },
            variant: true,
            offer: { include: { seller: true } },
            returnRequests: true,
          },
        },
        seller: true,
        address: true,
        deliveryAssignments: {
          include: { partner: { select: { fullName: true, phone: true, vehicleType: true, vehicleRegNumber: true } } },
        },
      },
      orderBy: { createdAt: "desc" },
    });
    res.json(orders);
  } catch (err) {
    next(err);
  }
});

const itemFulfillmentSchema = z.object({
  fulfillmentStatus: z.enum(["PLACED", "CONFIRMED", "PACKED", "SHIPPED", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"]),
  trackingNumber: z.string().trim().max(120).optional(),
});

// Partial per-item fulfillment tracking within an order (Seller / Admin)
router.patch("/:id/items/:itemId/fulfillment", requireAuth, requireRole("SELLER", "ADMIN", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const data = itemFulfillmentSchema.parse(req.body);
    const order = await prisma.order.findUnique({
      where: { id: req.params.id },
      include: { seller: { select: { userId: true } } },
    });
    if (!order) return res.status(404).json({ error: "Order not found" });
    const isAdmin = req.user!.role === "ADMIN" || req.user!.role === "SUPER_ADMIN";
    if (!isAdmin && order.seller.userId !== req.user!.id) {
      return res.status(403).json({ error: "Not your order" });
    }
    const item = await prisma.orderItem.findFirst({ where: { id: req.params.itemId, orderId: order.id } });
    if (!item) return res.status(404).json({ error: "Order item not found" });

    const updated = await prisma.orderItem.update({
      where: { id: item.id },
      data: {
        fulfillmentStatus: data.fulfillmentStatus,
        ...(data.trackingNumber !== undefined ? { trackingNumber: data.trackingNumber || null } : {}),
      },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// Guest order tracking (gap-analysis item) — public, no login required,
// same as Amazon's "track your package with order number + email/phone".
// Deliberately returns only fulfillment info (status, timeline, tracking
// number/carrier, estimated delivery) — never payment details, addresses
// beyond city/state, or anything a stranger with just the order ID
// shouldn't see.
const trackOrderSchema = z.object({
  orderId: z.string().min(1),
  contact: z.string().min(1), // buyer's email or phone, whichever they placed the order with
});

router.get("/track", async (req, res, next) => {
  try {
    const { orderId, contact } = trackOrderSchema.parse(req.query);
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: { buyer: { select: { email: true, phone: true } }, seller: { select: { companyName: true } }, items: { include: { product: { select: { name: true, images: true } } } } },
    });
    const normalizedContact = contact.trim().toLowerCase();
    const matches =
      !!order &&
      (order.buyer.email.toLowerCase() === normalizedContact || (order.buyer.phone && order.buyer.phone === contact.trim()));
    if (!matches || !order) {
      return res.status(404).json({ error: "No order found for that order ID and contact." });
    }

    // Live courier tracking timeline (see utils/shippingAdapter.ts) — only
    // fetched once a shipment actually exists. A failed live lookup (e.g.
    // sandbox hiccup) shouldn't break the rest of the tracking page, so
    // it's best-effort and just comes back empty on error.
    let trackingTimeline: Awaited<ReturnType<typeof getTrackingTimeline>> = [];
    if (order.trackingNumber && order.shipmentCreatedAt) {
      try {
        trackingTimeline = await getTrackingTimeline(order.trackingNumber, order.shipmentCreatedAt);
      } catch (err) {
        console.error(`Tracking timeline lookup failed for order ${order.id}:`, err);
      }
    }

    res.json({
      id: order.id,
      status: order.status,
      sellerName: order.seller.companyName,
      items: order.items.map((i) => ({ name: i.variantLabel ? `${i.product.name} (${i.variantLabel})` : i.product.name, image: i.product.images[0] ?? null, quantity: i.quantity })),
      createdAt: order.createdAt,
      confirmedAt: order.confirmedAt,
      shippedAt: order.shippedAt,
      outForDeliveryAt: order.outForDeliveryAt,
      deliveredAt: order.deliveredAt,
      cancelledAt: order.cancelledAt,
      estimatedDeliveryAt: order.estimatedDeliveryAt,
      trackingNumber: order.trackingNumber,
      carrier: order.carrier,
      returnReason: order.returnReason,
      trackingTimeline,
    });
  } catch (err) {
    next(err);
  }
});

// Authenticated equivalent of the trackingTimeline block in GET /track
// above, for a logged-in buyer/seller/admin viewing their own order (e.g.
// from BuyerDashboard) without needing to re-enter contact info.
router.get("/:id/tracking", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const order = await prisma.order.findUnique({ where: { id: req.params.id }, include: { seller: { select: { userId: true } } } });
    if (!order) return res.status(404).json({ error: "Order not found" });
    const isBuyer = order.buyerId === req.user!.id;
    const isSeller = order.seller.userId === req.user!.id;
    const isAdmin = req.user!.role === "ADMIN" || req.user!.role === "FINANCE_ADMIN";
    if (!isBuyer && !isSeller && !isAdmin) {
      return res.status(403).json({ error: "Not your order" });
    }
    let trackingTimeline: Awaited<ReturnType<typeof getTrackingTimeline>> = [];
    if (order.trackingNumber && order.shipmentCreatedAt) {
      try {
        trackingTimeline = await getTrackingTimeline(order.trackingNumber, order.shipmentCreatedAt);
      } catch (err) {
        console.error(`Tracking timeline lookup failed for order ${order.id}:`, err);
      }
    }
    res.json({ trackingNumber: order.trackingNumber, carrier: order.carrier, trackingTimeline });
  } catch (err) {
    next(err);
  }
});

// GST invoice PDF — available to the buyer who placed the order, the
// seller who fulfilled it, or an admin. Assigns the invoice number on
// first request (see assignInvoiceNumber) and reuses it on every
// subsequent download.
router.get("/:id/invoice", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const idOrSuffix = req.params.id.trim();
    let order = await prisma.order.findUnique({
      where: { id: idOrSuffix },
      include: { seller: { select: { userId: true } } },
    });
    if (!order && idOrSuffix.length >= 8 && idOrSuffix.length < 20) {
      const candidates = await prisma.order.findMany({
        where: { id: { endsWith: idOrSuffix.toLowerCase() } },
        include: { seller: { select: { userId: true } } },
        take: 2,
      });
      if (candidates.length === 1) order = candidates[0];
    }
    if (!order) return res.status(404).json({ error: "Order not found" });

    const isBuyer = order.buyerId === req.user!.id;
    const isSeller = order.seller.userId === req.user!.id;
    const isAdmin =
      req.user!.role === "ADMIN" ||
      req.user!.role === "FINANCE_ADMIN" ||
      req.user!.role === "FINANCE_OFFICER" ||
      req.user!.role === "SUPER_ADMIN";
    if (!isBuyer && !isSeller && !isAdmin) {
      return res.status(403).json({ error: "Not your order" });
    }

    const fullOrder = await assignInvoiceNumber(order.id);
    const pdf = await renderInvoicePdf(fullOrder);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="${fullOrder.invoiceNumber}.pdf"`);
    res.send(pdf);
  } catch (err) {
    next(err);
  }
});

// Buyer-initiated cancellation before dispatch (Amazon parity):
// Valid for PLACED or CONFIRMED orders. Restores product & variant stock,
// records reason, dispatches alerts and webhooks.
async function restoreOrderCancellationBenefitsInTx(
  tx: Prisma.TransactionClient,
  order: {
    id: string;
    buyerId: string;
    totalAmount: number;
    checkoutGroupId: string | null;
    couponCode: string | null;
    couponCodes?: string[];
    redeemedLoyaltyPoints: number;
    paymentStatus: string;
  }
) {
  const siblingCancelledRemaining = order.checkoutGroupId
    ? await tx.order.count({
        where: { checkoutGroupId: order.checkoutGroupId, status: { not: "CANCELLED" }, id: { not: order.id } },
      })
    : 0;

  if (siblingCancelledRemaining === 0) {
    const codesToRestore =
      order.couponCodes && order.couponCodes.length > 0
        ? order.couponCodes
        : order.couponCode
        ? [order.couponCode]
        : [];
    for (const code of codesToRestore) {
      await tx.coupon.updateMany({
        where: { code, usedCount: { gt: 0 } },
        data: { usedCount: { decrement: 1 } },
      });
    }
  }

  if (order.redeemedLoyaltyPoints > 0) {
    const account = await tx.loyaltyAccount.findUnique({ where: { userId: order.buyerId } });
    if (account) {
      await tx.loyaltyAccount.update({
        where: { id: account.id },
        data: { balance: { increment: order.redeemedLoyaltyPoints } },
      });
      await tx.loyaltyTransaction.create({
        data: {
          accountId: account.id,
          type: "REDEEMED_CHECKOUT",
          points: order.redeemedLoyaltyPoints,
          note: `Refunded — order #${order.id.slice(-8)} cancelled`,
        },
      });
    }
  }

  if (order.paymentStatus.startsWith("credit_net_") && order.totalAmount > 0) {
    const creditTx = order.checkoutGroupId
      ? await tx.b2bCreditTransaction.findFirst({
          where: {
            txType: "UTILIZE",
            referenceNote: { startsWith: `Checkout ${order.checkoutGroupId.slice(0, 8)}` },
          },
          select: { creditLineId: true },
        })
      : null;
    const creditLine = creditTx
      ? await tx.b2bCreditLine.findUnique({ where: { id: creditTx.creditLineId } })
      : await tx.b2bCreditLine.findFirst({ where: { buyerUserId: order.buyerId, utilizedInr: { gt: 0 } } });
    if (creditLine && creditLine.utilizedInr > 0) {
      const releaseInr = Math.min(creditLine.utilizedInr, order.totalAmount);
      await tx.b2bCreditLine.update({
        where: { id: creditLine.id },
        data: { utilizedInr: { decrement: releaseInr } },
      });
      await tx.b2bCreditTransaction.create({
        data: {
          creditLineId: creditLine.id,
          txType: "REPAY",
          amountInr: releaseInr,
          referenceNote: `Released — cancelled order #${order.id.slice(-8)}`,
        },
      });
    }
  }
}

router.post("/:id/cancel", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const { id } = req.params;
    const buyerId = req.user!.id;
    const reason = (req.body?.reason as string) || "Buyer requested cancellation";

    const order = await prisma.order.findUnique({
      where: { id },
      include: {
        items: true,
        seller: { select: { id: true, userId: true, companyName: true } },
      },
    });

    if (!order) {
      return res.status(404).json({ error: "Order not found" });
    }

    if (order.buyerId !== buyerId) {
      return res.status(403).json({ error: "Unauthorized to cancel this order" });
    }

    if (order.status !== "PLACED" && order.status !== "CONFIRMED") {
      return res.status(400).json({
        error: `Order cannot be cancelled in '${order.status}' status. You may request a return after delivery or open a dispute.`,
      });
    }

    await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const claimed = await tx.order.updateMany({
        where: { id: order.id, status: { in: ["PLACED", "CONFIRMED"] } },
        data: {
          status: "CANCELLED",
          cancelledAt: new Date(),
          returnReason: reason,
        },
      });
      if (claimed.count === 0) {
        throw new Error("Order was already processed or cancelled.");
      }

      for (const item of order.items) {
        if (item.offerId) {
          await tx.productOffer.update({
            where: { id: item.offerId },
            data: { stock: { increment: item.quantity } },
          });
        } else if (item.variantId) {
          await tx.productVariant.update({
            where: { id: item.variantId },
            data: { stock: { increment: item.quantity } },
          });
        } else {
          await tx.product.updateMany({
            where: { id: item.productId, stock: { not: null } },
            data: { stock: { increment: item.quantity } },
          });
        }
      }
      await restoreOrderCancellationBenefitsInTx(tx, order);
    });

    await releaseReservationsForOrder(order.id, "BUYER_CANCELLED").catch(() => undefined);
    const refund = await refundCancelledPaidOrder(order, buyerId, reason);

    notify({
      userId: order.seller.userId,
      type: "ORDER_STATUS",
      message: `Buyer cancelled order #${order.id.slice(-8)}. Reserved stock was restored. Reason: ${reason}`,
      link: `/dashboard/seller?tab=orders`,
    });

    notify({
      userId: buyerId,
      type: "ORDER_STATUS",
      message: refund.attempted
        ? refund.ok
          ? `Order #${order.id.slice(-8)} cancelled and refund initiated (${refund.paymentStatus}).`
          : `Order #${order.id.slice(-8)} cancelled; automated refund failed and was escalated to Finance Ops.`
        : `Order #${order.id.slice(-8)} has been cancelled successfully.`,
      link: `/dashboard/buyer`,
    });

    for (const item of order.items) {
      checkBackInStock(item.productId).catch(() => undefined);
    }

    deliverOrderWebhook(order.sellerId, "order.status_changed", {
      event: "order.status_changed",
      orderId: order.id,
      status: "CANCELLED",
      totalAmount: order.totalAmount,
      createdAt: order.createdAt.toISOString(),
    }).catch(() => undefined);

    res.json({ ok: true, message: "Order cancelled successfully", refund });
  } catch (err) {
    next(err);
  }
});

router.get("/seller/me", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });

    const orders = await prisma.order.findMany({
      where: { sellerId: sellerProfile.id },
      include: {
        items: { include: { product: true, returnRequests: true } },
        buyer: { select: { id: true, name: true, email: true, phone: true, preferredCity: true } },
        address: true,
      },
      orderBy: { createdAt: "desc" },
      take: Math.min(200, Math.max(1, Number(req.query.limit) || 100)),
    });
    res.json(orders);
  } catch (err) {
    next(err);
  }
});

// Fulfillment lifecycle only moves forward (PLACED -> CONFIRMED -> SHIPPED ->
// OUT_FOR_DELIVERY -> DELIVERED), or can be cancelled from any non-terminal
// state — mirrors a typical logistics flow and stops a seller from e.g.
// un-shipping an order.
const FORWARD_TRANSITIONS: Record<string, string[]> = {
  PLACED: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["SHIPPED", "CANCELLED"],
  SHIPPED: ["OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"],
  OUT_FOR_DELIVERY: ["DELIVERED", "CANCELLED"],
  DELIVERED: [],
  CANCELLED: [],
};

const orderStatusSchema = z.object({
  status: z.enum(["CONFIRMED", "SHIPPED", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"]),
  trackingNumber: z.string().optional(),
  carrier: z.string().optional(),
});
const timestampField: Record<string, "confirmedAt" | "shippedAt" | "outForDeliveryAt" | "deliveredAt" | "cancelledAt"> = {
  CONFIRMED: "confirmedAt",
  SHIPPED: "shippedAt",
  OUT_FOR_DELIVERY: "outForDeliveryAt",
  DELIVERED: "deliveredAt",
  CANCELLED: "cancelledAt",
};

router.patch("/:id/status", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const { status, trackingNumber, carrier } = orderStatusSchema.parse(req.body);
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    const order = await prisma.order.findUnique({
      where: { id: req.params.id },
      include: { buyer: true, address: true, items: { include: { product: true } }, seller: true },
    });
    if (!order || order.sellerId !== sellerProfile?.id) {
      return res.status(403).json({ error: "Not your order" });
    }
    if (!FORWARD_TRANSITIONS[order.status]?.includes(status)) {
      return res.status(400).json({ error: `Cannot move an order from ${order.status} to ${status}` });
    }

    // Book the courier shipment right when the seller confirms the order —
    // gives the buyer a tracking number well before it actually ships,
    // same as most Indian marketplaces. Failure here (bad/missing
    // SHIPPING_PROVIDER credentials, sandbox hiccup, etc.) never blocks
    // the order confirmation itself — it just leaves trackingNumber/
    // carrier unset, and the seller can fill them in by hand at the
    // Shipped step below as a fallback, same as before this integration
    // existed.
    let shipment: Awaited<ReturnType<typeof createShipment>> | null = null;
    if (status === "CONFIRMED" && order.address) {
      try {
        shipment = await createShipment({
          orderId: order.id,
          sellerCity: order.seller.city,
          sellerState: order.seller.state,
          customerName: order.buyer.name,
          customerEmail: order.buyer.email,
          address: order.address,
          items: order.items.map((i) => ({
            name: i.product.name,
            quantity: i.quantity,
            price: i.price,
            weightKg: i.product.weightKg,
            lengthCm: i.product.lengthCm,
            widthCm: i.product.widthCm,
            heightCm: i.product.heightCm,
          })),
          totalAmount: order.totalAmount,
          paymentMethod: order.paymentMethod,
        });
      } catch (err) {
        console.error(`Shipment creation failed for order ${order.id}:`, err);
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      const claimed = await tx.order.updateMany({
        where: { id: req.params.id, status: order.status },
        data: {
          status,
          [timestampField[status]]: new Date(),
          ...(shipment
            ? {
                trackingNumber: shipment.trackingId,
                carrier: shipment.carrier,
                shippingProvider: shipment.provider,
                shipmentCreatedAt: new Date(),
              }
            : {}),
          ...(status === "SHIPPED" ? { trackingNumber, carrier } : {}),
          ...(status === "DELIVERED" && order.paymentMethod === "COD" ? { codCollected: true, codCollectedAt: new Date() } : {}),
        },
      });
      if (claimed.count === 0) {
        return null;
      }
      const nextOrder = await tx.order.findUniqueOrThrow({ where: { id: req.params.id } });

      if (status === "CANCELLED") {
        await tx.stockReservation
          .updateMany({ where: { orderId: order.id, status: "ACTIVE" }, data: { status: "RELEASED" } })
          .catch(() => undefined);
        for (const item of order.items) {
          if (item.offerId) {
            await tx.productOffer.update({
              where: { id: item.offerId },
              data: { stock: { increment: item.quantity } },
            });
          } else if (item.variantId) {
            await tx.productVariant.update({
              where: { id: item.variantId },
              data: { stock: { increment: item.quantity } },
            });
          } else {
            await tx.product.updateMany({
              where: { id: item.productId, stock: { not: null } },
              data: { stock: { increment: item.quantity } },
            });
          }
        }
        await restoreOrderCancellationBenefitsInTx(tx, order);
      }
      return nextOrder;
    });

    if (!updated) {
      return res.status(409).json({ error: `Order #${order.id.slice(-8)} status changed concurrently; please refresh.` });
    }

    if (status === "CANCELLED") {
      await releaseReservationsForOrder(order.id, "SELLER_CANCELLED").catch(() => undefined);
      await refundCancelledPaidOrder(order, req.user!.id, "Seller cancelled order");
      for (const item of order.items) {
        checkBackInStock(item.productId).catch(() => undefined);
      }
    }

    const trackingLine = shipment
      ? `Tracking number: ${shipment.trackingId}${shipment.carrier ? ` (${shipment.carrier})` : ""}.`
      : status === "SHIPPED" && trackingNumber
      ? `Tracking number: ${trackingNumber}${carrier ? ` (${carrier})` : ""}.`
      : undefined;

    notify({
      userId: order.buyerId,
      type: "ORDER_STATUS",
      message: `Your order #${order.id.slice(-8)} is now ${status.replace(/_/g, " ").toLowerCase()}.`,
      link: `/dashboard/buyer`,
    });
    sendStatusChangeEmail(order, status, trackingLine);

    // Phase 8 (seller API): webhook on every status transition, not just
    // placement — a seller's own fulfillment/ERP system watching for
    // SHIPPED/DELIVERED/CANCELLED is exactly the kind of integration this
    // phase's webhook config exists for.
    deliverOrderWebhook(order.sellerId, "order.status_changed", {
      event: "order.status_changed",
      orderId: order.id,
      status,
      totalAmount: updated.totalAmount,
      createdAt: updated.createdAt.toISOString(),
    }).catch(() => undefined);

    // Phase 4 (buyer loyalty & referral program): both are best-effort and
    // fire-and-forget from this handler's point of view — see their own
    // try/catch inside loyalty.routes.ts. Order here matters not at all
    // (they touch different rows/tables) but is kept in spec order:
    // "points earned per order" before "reward... on the referee's first
    // completed order".
    if (status === "DELIVERED") {
      earnPointsForDeliveredOrder(updated);
      awardReferralBonusIfEligible(updated);
    }

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// Returns & refunds now live at the OrderItem grain (a buyer can return one
// line of a multi-item order independently of the rest) — see
// returns.routes.ts (mounted at /api/returns) for POST /returns,
// PATCH /returns/:id/approve|reject|picked-up|refund. Order.returnReason /
// returnRequestedAt / returnedAt / refundedAt are still updated from there
// as a coarse, order-level mirror for this file's own read endpoints
// (GET /me, GET /track, GET /seller/me) and the existing Track Order /
// order-list UI, which predate per-item granularity.

export default router;

