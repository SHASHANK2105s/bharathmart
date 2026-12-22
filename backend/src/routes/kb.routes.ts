import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAuth, requireRole } from "../middleware/auth";

const router = Router();

const DEFAULT_KB_ARTICLES = [
  {
    slug: "upi-direct-payment-and-utr-verification",
    title: "UPI Direct Payments & UTR Verification Guide",
    category: "PAYMENT",
    audience: "BUYER",
    summary: "How to pay via UPI apps (GPay/PhonePe/Paytm) and submit your 12-digit UTR for verification.",
    tags: ["upi", "utr", "payment", "verification"],
    content:
      "1. Select UPI Direct at checkout and scan the QR code or tap your UPI app intent.\n2. After completing payment, copy the 12-digit UTR / Reference number from your bank/UPI receipt.\n3. Submit the UTR in Order Details. Orders are verified automatically via gateway webhook or by our Finance desk within 15 minutes.",
  },
  {
    slug: "b2c-return-pickup-and-refund-timelines",
    title: "Return Pickup & Refund Processing Timelines",
    category: "REFUND",
    audience: "BUYER",
    summary: "Understand item-level return eligibility, courier pickup, and Razorpay/Cashfree/UPI refund SLAs.",
    tags: ["return", "refund", "pickup", "sla"],
    content:
      "Delivered B2C items can be returned per line item from Buyer Dashboard > Orders.\nOnce approved by the seller and picked up by the courier, refunds are dispatched back to the original payment method (Razorpay/Cashfree: 3-5 business days; UPI/COD manual settlements: verified via Finance desk).",
  },
  {
    slug: "b2b-rfq-and-quotation-comparison",
    title: "Posting Structured B2B RFQs & Comparing Quotations",
    category: "RFQ_COMPLAINT",
    audience: "BUYER",
    summary: "How to create 13-field Buy Requirements, compare seller quotations side-by-side, and convert to an order.",
    tags: ["rfq", "b2b", "quotation", "procurement"],
    content:
      "Use Post Buy Requirement to specify quantity, UOM, technical specs, target price, and delivery city.\nSuppliers submit itemized quotations with GST, freight, and payment terms. You can compare quotes side-by-side, counter-offer, or convert an accepted quotation directly into an order.",
  },
  {
    slug: "seller-gst-kyc-and-payout-bank-verification",
    title: "Seller GSTIN KYC & Payout Bank Verification",
    category: "ACCOUNT",
    audience: "SELLER",
    summary: "Requirements for seller KYC verification, BharathAssure™ seals, and bank payout activation.",
    tags: ["gstin", "kyc", "payout", "bank", "seller"],
    content:
      "Upload your GST certificate under Seller Dashboard > Verification and add your bank account under Payout Account.\nVerified sellers qualify for automated split settlements and GST/TCS statements under Seller Financials.",
  },
  {
    slug: "inventory-reservations-and-warehouse-reconciliation",
    title: "Multi-Location Inventory & Stock Reservations",
    category: "ORDER",
    audience: "SELLER",
    summary: "How checkout reservations prevent overselling and how to reconcile warehouse balances.",
    tags: ["inventory", "warehouse", "reservation", "stock"],
    content:
      "Active checkouts place a 15-minute transactional stock reservation. Unpaid reservations automatically expire and release stock back to Available Qty.\nUse Seller Dashboard > Inventory Intelligence to manage warehouses, log damaged stock, set reorder alerts, and upload physical stock counts.",
  },
];

export async function ensureDefaultKbArticles() {
  for (const a of DEFAULT_KB_ARTICLES) {
    await prisma.knowledgeBaseArticle
      .upsert({
        where: { slug: a.slug },
        update: {},
        create: a,
      })
      .catch(() => undefined);
  }
}

router.get("/", async (req, res, next) => {
  try {
    await ensureDefaultKbArticles();
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const category = typeof req.query.category === "string" && req.query.category !== "ALL" ? req.query.category : undefined;
    const audience = typeof req.query.audience === "string" && req.query.audience !== "ALL" ? req.query.audience : undefined;

    const articles = await prisma.knowledgeBaseArticle.findMany({
      where: {
        isPublished: true,
        ...(category ? { category } : {}),
        ...(audience ? { audience: { in: [audience, "ALL"] } } : {}),
        ...(q
          ? {
              OR: [
                { title: { contains: q, mode: "insensitive" } },
                { summary: { contains: q, mode: "insensitive" } },
                { content: { contains: q, mode: "insensitive" } },
                { tags: { has: q.toLowerCase() } },
              ],
            }
          : {}),
      },
      orderBy: [{ helpfulCount: "desc" }, { updatedAt: "desc" }],
      take: 50,
    });
    res.json(articles);
  } catch (err) {
    next(err);
  }
});

router.get("/:slug", async (req, res, next) => {
  try {
    const article = await prisma.knowledgeBaseArticle.findUnique({ where: { slug: req.params.slug } });
    if (!article || !article.isPublished) return res.status(404).json({ error: "Article not found" });
    await prisma.knowledgeBaseArticle
      .update({ where: { id: article.id }, data: { viewCount: { increment: 1 } } })
      .catch(() => undefined);
    res.json(article);
  } catch (err) {
    next(err);
  }
});

router.post("/:id/helpful", async (req, res, next) => {
  try {
    const updated = await prisma.knowledgeBaseArticle.update({
      where: { id: req.params.id },
      data: { helpfulCount: { increment: 1 } },
    });
    res.json({ ok: true, helpfulCount: updated.helpfulCount });
  } catch (err) {
    next(err);
  }
});

const kbSchema = z.object({
  slug: z.string().trim().min(3).max(120).regex(/^[a-z0-9-]+$/),
  title: z.string().trim().min(3).max(200),
  category: z.string().trim().min(2).max(50),
  summary: z.string().trim().min(5).max(400),
  content: z.string().trim().min(10).max(20000),
  tags: z.array(z.string()).default([]),
  audience: z.enum(["ALL", "BUYER", "SELLER"]).default("ALL"),
  isPublished: z.boolean().default(true),
});

router.post("/", requireAuth, requireRole("ADMIN", "SUPER_ADMIN"), async (req, res, next) => {
  try {
    const body = kbSchema.parse(req.body);
    const created = await prisma.knowledgeBaseArticle.create({ data: body });
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

router.put("/:id", requireAuth, requireRole("ADMIN", "SUPER_ADMIN"), async (req, res, next) => {
  try {
    const body = kbSchema.partial().parse(req.body);
    const updated = await prisma.knowledgeBaseArticle.update({
      where: { id: req.params.id },
      data: body,
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

export default router;
