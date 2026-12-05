import fs from "fs/promises";
import path from "path";
import { prisma } from "../lib/prisma";
import { raiseOperationalAlert } from "./observability.service";

export async function recordSecurityEvent(input: {
  eventType:
    | "SUSPICIOUS_LOGIN"
    | "BRUTE_FORCE"
    | "PERMISSION_ESCALATION"
    | "SENSITIVE_CHANGE"
    | "ABUSE_SIGNAL"
    | "INVALID_WEBHOOK"
    | "RATE_LIMIT_HIT";
  severity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  userId?: string;
  email?: string;
  ipAddress?: string;
  userAgent?: string;
  description: string;
  metadata?: Record<string, unknown>;
}) {
  try {
    const ev = await prisma.securityEventLog.create({
      data: {
        eventType: input.eventType,
        severity: input.severity,
        userId: input.userId ?? null,
        email: input.email ?? null,
        ipAddress: input.ipAddress ?? null,
        userAgent: input.userAgent ?? null,
        description: input.description,
        metadata: input.metadata ? (input.metadata as any) : undefined,
      },
    });

    if (input.severity === "HIGH" || input.severity === "CRITICAL") {
      await raiseOperationalAlert({
        category: "SECURITY",
        severity: input.severity,
        title: `Security Alert: ${input.eventType}`,
        description: input.description,
        entityType: "SecurityEventLog",
        entityId: ev.id,
        drillDownPath: "/admin?tab=securityQuality",
      });
    }
    return ev;
  } catch {
    return null;
  }
}

async function upsertQualityIssue(input: {
  dedupKey: string;
  issueType: string;
  severity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  entityType: string;
  entityId: string;
  title: string;
  details?: Record<string, unknown>;
}) {
  return prisma.dataQualityIssue.upsert({
    where: { dedupKey: input.dedupKey },
    update: {
      severity: input.severity,
      title: input.title,
      details: input.details ? (input.details as any) : undefined,
    },
    create: {
      dedupKey: input.dedupKey,
      issueType: input.issueType,
      severity: input.severity,
      entityType: input.entityType,
      entityId: input.entityId,
      title: input.title,
      details: input.details ? (input.details as any) : undefined,
      status: "OPEN",
    },
  });
}

/**
 * Automated Data Quality Scanner — flags anomalies for human review without
 * ever auto-punishing sellers/buyers or mutating catalog/financial records.
 */
export async function runDataQualityScan() {
  let detected = 0;

  // 1. Duplicate customers by phone or GSTIN
  const usersWithPhone = await prisma.user.findMany({
    where: { deletedAt: null, phone: { not: null } },
    select: { id: true, email: true, phone: true, name: true },
    take: 500,
  });
  const phoneMap = new Map<string, typeof usersWithPhone>();
  for (const u of usersWithPhone) {
    const clean = (u.phone || "").replace(/\D/g, "").slice(-10);
    if (clean.length < 10) continue;
    if (!phoneMap.has(clean)) phoneMap.set(clean, []);
    phoneMap.get(clean)!.push(u);
  }
  for (const [phone, group] of phoneMap.entries()) {
    if (group.length > 1) {
      await upsertQualityIssue({
        dedupKey: `DUP_CUST_PHONE_${phone}`,
        issueType: "DUPLICATE_CUSTOMER",
        severity: "MEDIUM",
        entityType: "User",
        entityId: group[0].id,
        title: `Duplicate customer phone ${phone} across ${group.length} accounts`,
        details: { userIds: group.map((g) => g.id), emails: group.map((g) => g.email) },
      });
      detected += 1;
    }
  }

  // 2. Products: duplicate names, invalid pricing, invalid inventory, broken local images
  const products = await prisma.product.findMany({
    where: { status: { in: ["ACTIVE", "PENDING"] } },
    select: {
      id: true,
      name: true,
      sellerId: true,
      priceFixed: true,
      compareAtPrice: true,
      priceMin: true,
      priceMax: true,
      stock: true,
      images: true,
      categoryId: true,
      seller: { select: { accountType: true, companyName: true } },
    },
    take: 500,
  });

  const prodNameMap = new Map<string, typeof products>();
  const uploadRoot = path.join(__dirname, "../..");

  for (const p of products) {
    const norm = `${p.sellerId}:${p.name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()}`;
    if (!prodNameMap.has(norm)) prodNameMap.set(norm, []);
    prodNameMap.get(norm)!.push(p);

    if (p.seller.accountType === "B2C" && (p.priceFixed == null || p.priceFixed <= 0)) {
      await upsertQualityIssue({
        dedupKey: `INV_PROD_PRICE_${p.id}`,
        issueType: "INVALID_PRODUCT",
        severity: "HIGH",
        entityType: "Product",
        entityId: p.id,
        title: `Active/Pending B2C product "${p.name}" missing valid fixed price`,
        details: { priceFixed: p.priceFixed, seller: p.seller.companyName },
      });
      detected += 1;
    }

    if (p.compareAtPrice != null && p.priceFixed != null && p.compareAtPrice < p.priceFixed) {
      await upsertQualityIssue({
        dedupKey: `INCONSISTENT_PRICE_${p.id}`,
        issueType: "INCONSISTENT_PRICE",
        severity: "MEDIUM",
        entityType: "Product",
        entityId: p.id,
        title: `Compare-at MRP (₹${p.compareAtPrice}) is lower than selling price (₹${p.priceFixed}) on "${p.name}"`,
        details: { compareAtPrice: p.compareAtPrice, priceFixed: p.priceFixed },
      });
      detected += 1;
    }

    if (p.priceMin != null && p.priceMax != null && p.priceMin > p.priceMax) {
      await upsertQualityIssue({
        dedupKey: `INCONSISTENT_RANGE_${p.id}`,
        issueType: "INCONSISTENT_PRICE",
        severity: "MEDIUM",
        entityType: "Product",
        entityId: p.id,
        title: `B2B priceMin (₹${p.priceMin}) exceeds priceMax (₹${p.priceMax}) on "${p.name}"`,
        details: { priceMin: p.priceMin, priceMax: p.priceMax },
      });
      detected += 1;
    }

    if (p.stock != null && p.stock < 0) {
      await upsertQualityIssue({
        dedupKey: `INV_STOCK_NEG_${p.id}`,
        issueType: "INVALID_INVENTORY",
        severity: "CRITICAL",
        entityType: "Product",
        entityId: p.id,
        title: `Negative inventory (${p.stock}) on "${p.name}"`,
        details: { stock: p.stock },
      });
      detected += 1;
    }

    for (const img of p.images || []) {
      if (img.startsWith("/uploads/")) {
        const fileOnDisk = path.join(uploadRoot, img.replace(/^\//, ""));
        const exists = await fs.access(fileOnDisk).then(() => true).catch(() => false);
        if (!exists) {
          await upsertQualityIssue({
            dedupKey: `BROKEN_IMG_${p.id}_${path.basename(img)}`,
            issueType: "BROKEN_IMAGE",
            severity: "LOW",
            entityType: "Product",
            entityId: p.id,
            title: `Missing local image file for "${p.name}": ${img}`,
            details: { imagePath: img },
          });
          detected += 1;
          break;
        }
      }
    }
  }

  for (const [normKey, group] of prodNameMap.entries()) {
    if (group.length > 1) {
      await upsertQualityIssue({
        dedupKey: `DUP_PROD_${normKey.slice(0, 64)}`,
        issueType: "DUPLICATE_PRODUCT",
        severity: "MEDIUM",
        entityType: "Product",
        entityId: group[0].id,
        title: `Duplicate product listing "${group[0].name}" (${group.length} copies) by ${group[0].seller.companyName}`,
        details: { productIds: group.map((g) => g.id) },
      });
      detected += 1;
    }
  }

  // 3. Duplicate payment IDs & orphaned paid orders without Payment records
  const payments = await prisma.payment.findMany({
    where: { providerPaymentId: { not: null } },
    select: { id: true, orderId: true, providerPaymentId: true, provider: true, amount: true },
    take: 500,
  });
  const payRefMap = new Map<string, typeof payments>();
  for (const pay of payments) {
    const key = `${pay.provider}:${pay.providerPaymentId}`;
    if (!payRefMap.has(key)) payRefMap.set(key, []);
    payRefMap.get(key)!.push(pay);
  }
  for (const [key, group] of payRefMap.entries()) {
    if (group.length > 1) {
      await upsertQualityIssue({
        dedupKey: `DUP_PAY_${key}`,
        issueType: "DUPLICATE_PAYMENT",
        severity: "CRITICAL",
        entityType: "Payment",
        entityId: group[0].id,
        title: `Duplicate gateway payment reference ${key} across ${group.length} records`,
        details: { paymentIds: group.map((g) => g.id), orderIds: group.map((g) => g.orderId) },
      });
      detected += 1;
    }
  }

  const paidOrdersWithoutPayment = await prisma.order.findMany({
    where: {
      paymentMethod: "ONLINE",
      paymentStatus: { contains: "paid" },
      payment: null,
    },
    select: { id: true, totalAmount: true, paymentStatus: true },
    take: 50,
  });
  for (const o of paidOrdersWithoutPayment) {
    await upsertQualityIssue({
      dedupKey: `ORPHAN_ORDER_PAY_${o.id}`,
      issueType: "ORPHANED_TRANSACTION",
      severity: "HIGH",
      entityType: "Order",
      entityId: o.id,
      title: `Paid online order #${o.id.slice(-8)} has no linked Payment record`,
      details: { orderId: o.id, totalAmount: o.totalAmount, paymentStatus: o.paymentStatus },
    });
    detected += 1;
  }

  return { scannedAt: new Date().toISOString(), detectedCount: detected };
}
