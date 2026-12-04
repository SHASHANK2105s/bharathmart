import { randomUUID } from "crypto";
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { notify } from "../lib/notify";
import { canUnlockLead, consumeLeadCredit, isLeadUnlocked } from "../utils/leadCredits";
import { generateProformaInvoicePdf } from "../utils/proformaInvoice";
import { escrowMilestoneEngine } from "../utils/escrowMilestoneEngine";
import { fromPaise, multiplyPaise, percentOfPaise } from "../utils/money";
import { createPaymentOrder } from "../utils/paymentAdapter";
import { assignInvoiceNumber } from "../utils/invoice";

const router = Router();

router.use(requireAuth);

async function loadQuotation(id: string) {
  return prisma.quotation.findUnique({
    where: { id },
    include: {
      inquiry: {
        include: {
          buyer: { select: { id: true, name: true, email: true, phone: true } },
          product: { select: { id: true, name: true, hsnCode: true, gstRatePercent: true } },
        },
      },
      buyRequirement: {
        include: {
          buyer: { select: { id: true, name: true, email: true, phone: true } },
          category: { select: { id: true, name: true } },
        },
      },
      seller: {
        select: {
          id: true,
          userId: true,
          companyName: true,
          membershipTier: true,
          commissionPercent: true,
          gstNo: true,
          city: true,
          state: true,
          user: { select: { id: true, name: true, email: true, phone: true } },
          payoutAccount: { select: { status: true, razorpayAccountId: true } },
        },
      },
    },
  });
}

function resolveBuyerId(quotation: NonNullable<Awaited<ReturnType<typeof loadQuotation>>>): string | null {
  return quotation.inquiry?.buyerId ?? quotation.buyRequirement?.buyerId ?? null;
}

function partyOf(quotation: NonNullable<Awaited<ReturnType<typeof loadQuotation>>>, userId: string) {
  const buyerId = resolveBuyerId(quotation);
  return {
    isBuyer: buyerId === userId,
    isSeller: quotation.seller.userId === userId,
    buyerId,
  };
}

function quotationContextLabel(quotation: NonNullable<Awaited<ReturnType<typeof loadQuotation>>>): string {
  if (quotation.inquiryId) return `inquiry #${quotation.inquiryId.slice(-8)}`;
  if (quotation.buyRequirementId) return `RFQ #${quotation.buyRequirementId.slice(-8)}`;
  return `quotation #${quotation.id.slice(-8)}`;
}

// --- Accept / Reject ---

router.patch("/:id/accept", async (req: AuthedRequest, res, next) => {
  try {
    const quotation = await loadQuotation(req.params.id);
    if (!quotation) return res.status(404).json({ error: "Quotation not found" });

    const { isBuyer, isSeller } = partyOf(quotation, req.user!.id);
    if (!isBuyer && !isSeller) return res.status(403).json({ error: "Not part of this negotiation" });
    if (quotation.proposedByUserId === req.user!.id) {
      return res.status(400).json({ error: "You can't accept your own offer" });
    }
    if (quotation.status !== "PENDING") {
      return res.status(400).json({ error: `Cannot accept a quotation that is already ${quotation.status}` });
    }

    const rootId = quotation.threadRootId ?? quotation.id;
    const siblingFilter = quotation.inquiryId
      ? { inquiryId: quotation.inquiryId }
      : quotation.buyRequirementId
      ? { buyRequirementId: quotation.buyRequirementId }
      : { id: "__none__" };

    const [updated] = await prisma.$transaction([
      prisma.quotation.update({ where: { id: quotation.id }, data: { status: "ACCEPTED" } }),
      prisma.quotation.updateMany({
        where: {
          ...siblingFilter,
          id: { not: quotation.id },
          status: "PENDING",
          NOT: { id: rootId },
          OR: [{ threadRootId: null }, { threadRootId: { not: rootId } }],
        },
        data: { status: "REJECTED" },
      }),
    ]);

    notify({
      userId: quotation.proposedByUserId,
      type: "QUOTATION_ACCEPTED",
      message: `Your ${quotation.parentId ? "counter-offer" : "quotation"} on ${quotationContextLabel(quotation)} was accepted.`,
      link: isBuyer ? "/dashboard/seller" : "/dashboard/buyer?tab=business",
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.patch("/:id/reject", async (req: AuthedRequest, res, next) => {
  try {
    const quotation = await loadQuotation(req.params.id);
    if (!quotation) return res.status(404).json({ error: "Quotation not found" });

    const { isBuyer, isSeller } = partyOf(quotation, req.user!.id);
    if (!isBuyer && !isSeller) return res.status(403).json({ error: "Not part of this negotiation" });
    if (quotation.proposedByUserId === req.user!.id) {
      return res.status(400).json({ error: "You can't reject your own offer" });
    }
    if (quotation.status !== "PENDING") {
      return res.status(400).json({ error: `Cannot reject a quotation that is already ${quotation.status}` });
    }

    const updated = await prisma.quotation.update({ where: { id: quotation.id }, data: { status: "REJECTED" } });

    notify({
      userId: quotation.proposedByUserId,
      type: "QUOTATION_REJECTED",
      message: `Your ${quotation.parentId ? "counter-offer" : "quotation"} on ${quotationContextLabel(quotation)} was rejected.`,
      link: isBuyer ? "/dashboard/seller" : "/dashboard/buyer?tab=business",
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// --- Counter-offer (Phase 2) ---

const counterSchema = z.object({
  unitPrice: z.number().positive(),
  currency: z.string().min(1).max(8).optional(),
  moq: z.number().int().positive(),
  deliveryTimeDays: z.number().int().positive(),
  validUntil: z.coerce.date(),
  terms: z.string().max(1000).optional(),
});

router.post("/:id/counter", async (req: AuthedRequest, res, next) => {
  try {
    const data = counterSchema.parse(req.body);
    const tip = await loadQuotation(req.params.id);
    if (!tip) return res.status(404).json({ error: "Quotation not found" });

    const { isBuyer, isSeller } = partyOf(tip, req.user!.id);
    if (!isBuyer && !isSeller) return res.status(403).json({ error: "Not part of this negotiation" });
    if (tip.proposedByUserId === req.user!.id) {
      return res.status(400).json({ error: "Waiting on the other side to respond before you can counter again" });
    }
    if (tip.status !== "PENDING") {
      return res.status(400).json({ error: `Cannot counter a quotation that is already ${tip.status}` });
    }

    const rootId = tip.threadRootId ?? tip.id;
    const proposedBy = isBuyer ? "BUYER" : "SELLER";

    if (isSeller) {
      const leadType = tip.inquiryId ? "INQUIRY" : "BUY_REQUIREMENT";
      const leadId = tip.inquiryId ?? tip.buyRequirementId ?? tip.id;
      if (!(await isLeadUnlocked(tip.sellerId, leadType, leadId))) {
        const allowed = await canUnlockLead(tip.sellerId, tip.seller.membershipTier, leadType, leadId);
        if (!allowed) {
          return res.status(402).json({ error: "You've used all the leads included in your plan this month." });
        }
        await consumeLeadCredit(tip.sellerId, leadType, leadId);
      }
    }

    const [counter] = await prisma.$transaction([
      prisma.quotation.create({
        data: {
          ...data,
          inquiryId: tip.inquiryId,
          buyRequirementId: tip.buyRequirementId,
          sellerId: tip.sellerId,
          parentId: tip.id,
          threadRootId: rootId,
          proposedBy,
          proposedByUserId: req.user!.id,
        },
      }),
      prisma.quotation.update({ where: { id: tip.id }, data: { status: "COUNTERED" } }),
    ]);

    notify({
      userId: tip.proposedByUserId,
      type: "QUOTATION_RECEIVED",
      message: isBuyer
        ? `The buyer countered your quotation on ${quotationContextLabel(tip)}.`
        : `${tip.seller.companyName} sent a counter-offer on ${quotationContextLabel(tip)}.`,
      link: isBuyer ? "/dashboard/seller" : "/dashboard/buyer?tab=business",
    });

    res.status(201).json(counter);
  } catch (err) {
    next(err);
  }
});

// --- Full thread ---

router.get("/:id/thread", async (req: AuthedRequest, res, next) => {
  try {
    const quotation = await loadQuotation(req.params.id);
    if (!quotation) return res.status(404).json({ error: "Quotation not found" });

    const { isBuyer, isSeller } = partyOf(quotation, req.user!.id);
    if (!isBuyer && !isSeller && req.user!.role !== "ADMIN") {
      return res.status(403).json({ error: "Not part of this negotiation" });
    }

    const rootId = quotation.threadRootId ?? quotation.id;
    const thread = await prisma.quotation.findMany({
      where: { OR: [{ id: rootId }, { threadRootId: rootId }] },
      include: { seller: { select: { companyName: true, rating: true, verificationStatus: true } } },
      orderBy: { createdAt: "asc" },
    });

    res.json(thread);
  } catch (err) {
    next(err);
  }
});

// --- Download Official B2B Commercial Proforma Invoice (PDF) ---
router.get("/:id/proforma", async (req: AuthedRequest, res, next) => {
  try {
    const quotation = await loadQuotation(req.params.id);
    if (!quotation) return res.status(404).json({ error: "Quotation not found" });

    const { isBuyer, isSeller } = partyOf(quotation, req.user!.id);
    const isAdmin = req.user!.role === "ADMIN" || req.user!.role === "FINANCE_ADMIN";
    if (!isBuyer && !isSeller && !isAdmin) {
      return res.status(403).json({ error: "Unauthorized access to proforma invoice" });
    }

    const qty = quotation.moq || 1;
    const unitPrice = quotation.unitPrice || 0;
    const totalAmount = fromPaise(multiplyPaise(unitPrice, qty));

    const buyerInfo = quotation.inquiry?.buyer ?? quotation.buyRequirement?.buyer;
    const itemName =
      quotation.inquiry?.product?.name ||
      quotation.inquiry?.message?.slice(0, 60) ||
      quotation.buyRequirement?.description?.slice(0, 60) ||
      "Industrial Procurement Order";

    const pdfBuffer = await generateProformaInvoicePdf({
      id: quotation.id,
      quotationNumber: `PI-${quotation.id.slice(-6).toUpperCase()}`,
      date: quotation.createdAt,
      validUntil: quotation.validUntil || new Date(quotation.createdAt.getTime() + 30 * 24 * 60 * 60 * 1000),
      seller: {
        companyName: quotation.seller.companyName,
        contactName: quotation.seller.user?.name,
        email: quotation.seller.user?.email,
        phone: quotation.seller.user?.phone || "N/A",
        gstNo: quotation.seller.gstNo || "Unregistered",
        city: quotation.seller.city || "India",
        state: quotation.seller.state || "",
      },
      buyer: {
        name: buyerInfo?.name || quotation.inquiry?.name || "Buyer",
        email: buyerInfo?.email || quotation.inquiry?.buyer?.email || "",
        phone: buyerInfo?.phone || quotation.inquiry?.phone || undefined,
      },
      item: {
        name: itemName,
        quantity: qty,
        unitPrice: Math.round(unitPrice),
        totalAmount,
        gstRatePercent: quotation.inquiry?.product?.gstRatePercent ?? 18,
      },
      notes: quotation.terms || undefined,
    });

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="Proforma_Quotation_${quotation.id.slice(-6).toUpperCase()}.pdf"`);
    res.send(pdfBuffer);
  } catch (err) {
    next(err);
  }
});

// --- End-to-End B2B Quote-to-Order + Escrow Conversion ---
const convertOrderSchema = z.object({
  quantity: z.number().int().positive().optional(),
  addressId: z.string().min(1).optional(),
  paymentMethod: z.enum(["ONLINE", "UPI_DIRECT", "COD"]).default("ONLINE"),
  buyerGstin: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/, "Enter a valid 15-character GSTIN")
    .optional(),
  requestInstallation: z.boolean().default(false),
  installationDate: z.coerce.date().optional(),
});

router.post("/:id/convert-to-order", requireRole("BUYER", "CLIENT", "ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const body = convertOrderSchema.parse(req.body || {});
    const quotation = await loadQuotation(req.params.id);
    if (!quotation) return res.status(404).json({ error: "Quotation not found" });

    const { isBuyer, buyerId } = partyOf(quotation, req.user!.id);
    if (!isBuyer && req.user!.role !== "ADMIN") {
      return res.status(403).json({ error: "Only the purchasing buyer can convert an accepted quotation to an order" });
    }
    if (!buyerId) {
      return res.status(400).json({ error: "Quotation is missing buyer reference" });
    }
    if (quotation.status !== "ACCEPTED") {
      return res.status(400).json({ error: "Accept the quotation before converting it to an order" });
    }

    const existingOrder = await prisma.order.findFirst({
      where: { quotationId: quotation.id },
      include: { items: true, seller: true, address: true },
    });
    if (existingOrder) {
      const escrow = await escrowMilestoneEngine.getOrCreateOrderEscrow(existingOrder.id);
      return res.json({ order: existingOrder, escrow, idempotent: true });
    }

    const qty = Math.max(quotation.moq, body.quantity ?? quotation.moq);
    if (body.quantity !== undefined && body.quantity < quotation.moq) {
      return res.status(400).json({ error: `Minimum order quantity is ${quotation.moq}` });
    }

    let addressId: string | null = null;
    if (body.addressId) {
      const addr = await prisma.address.findUnique({ where: { id: body.addressId } });
      if (!addr || addr.userId !== buyerId) {
        return res.status(400).json({ error: "Invalid shipping address" });
      }
      addressId = addr.id;
    } else {
      const defaultAddr = await prisma.address.findFirst({
        where: { userId: buyerId },
        orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
      });
      addressId = defaultAddr?.id ?? null;
    }

    // Resolve productId — use inquiry product or fallback to seller's first active product
    let productId = quotation.inquiry?.productId ?? null;
    let hsnCode = quotation.inquiry?.product?.hsnCode ?? "8422";
    let gstRatePercent = quotation.inquiry?.product?.gstRatePercent ?? 18;
    if (!productId) {
      const fallbackProd = await prisma.product.findFirst({
        where: { sellerId: quotation.sellerId, status: "ACTIVE" },
        select: { id: true, hsnCode: true, gstRatePercent: true },
      });
      if (!fallbackProd) {
        return res.status(400).json({
          error: "Seller must have at least one active listing to attach this B2B quotation order.",
        });
      }
      productId = fallbackProd.id;
      hsnCode = fallbackProd.hsnCode || "8422";
      gstRatePercent = fallbackProd.gstRatePercent ?? 18;
    }

    const totalPaise = multiplyPaise(quotation.unitPrice, qty);
    const totalAmount = fromPaise(totalPaise);
    const defaultCommPct = Number(process.env.PLATFORM_COMMISSION_PERCENT || 5);
    const commPct = quotation.seller.commissionPercent ?? defaultCommPct;
    const platformCommPaise = percentOfPaise(totalPaise, commPct);
    const sellerPayoutPaise = Math.max(0, totalPaise - platformCommPaise);

    const checkoutGroupId = randomUUID();
    const isMockMode =
      process.env.NODE_ENV !== "production" &&
      (process.env.PAYMENT_PROVIDER || "mock").toLowerCase() === "mock";

    const paymentOrder =
      body.paymentMethod === "ONLINE"
        ? await createPaymentOrder(totalAmount, `b2b_${quotation.id.slice(-8)}_${Date.now()}`)
        : null;

    const initialPaymentStatus =
      body.paymentMethod === "COD"
        ? "cod_pending"
        : body.paymentMethod === "UPI_DIRECT"
        ? "upi_pending_verification"
        : paymentOrder?.provider === "razorpay"
        ? "razorpay_created"
        : isMockMode
        ? "mock_paid"
        : "pending";

    const order = await prisma.$transaction(async (tx) => {
      const created = await tx.order.create({
        data: {
          buyerId,
          sellerId: quotation.sellerId,
          addressId,
          quotationId: quotation.id,
          checkoutGroupId,
          status: "PLACED",
          totalAmount,
          sellerPayoutAmount: fromPaise(sellerPayoutPaise),
          platformCommission: fromPaise(platformCommPaise),
          paymentMethod: body.paymentMethod === "COD" ? "COD" : "ONLINE",
          paymentStatus: initialPaymentStatus,
          razorpayOrderId: paymentOrder?.provider === "razorpay" ? paymentOrder.orderId : null,
          buyerGstin: body.buyerGstin ?? null,
          requestInstallation: body.requestInstallation,
          installationDate: body.installationDate ?? null,
          estimatedDeliveryAt: new Date(Date.now() + quotation.deliveryTimeDays * 24 * 60 * 60 * 1000),
          items: {
            create: [
              {
                productId,
                quantity: qty,
                price: quotation.unitPrice,
                hsnCode,
                gstRatePercent,
              },
            ],
          },
        },
        include: { items: { include: { product: true } }, seller: true, address: true },
      });

      if (quotation.inquiryId) {
        await tx.inquiry.update({ where: { id: quotation.inquiryId }, data: { status: "CLOSED" } });
      }
      if (quotation.buyRequirementId) {
        await tx.buyRequirement.update({ where: { id: quotation.buyRequirementId }, data: { status: "CONVERTED" } });
      }
      return created;
    });

    await assignInvoiceNumber(order.id).catch(() => undefined);
    const escrow = await escrowMilestoneEngine.getOrCreateOrderEscrow(order.id);

    notify({
      userId: quotation.seller.userId,
      type: "ORDER_STATUS",
      message: `B2B Order #${order.id.slice(-8)} created from accepted quotation (₹${totalAmount.toLocaleString("en-IN")}).`,
      link: "/dashboard/seller?tab=orders",
    });

    res.status(201).json({
      order,
      escrow,
      payment: paymentOrder
        ? {
            provider: paymentOrder.provider,
            requiresAction: paymentOrder.provider === "razorpay",
            keyId: paymentOrder.keyId,
            razorpayOrderId: paymentOrder.orderId,
            amount: paymentOrder.amount,
            currency: paymentOrder.currency,
          }
        : {
            provider: body.paymentMethod.toLowerCase(),
            requiresAction: false,
          },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
