import { Prisma, PrismaClient } from "@prisma/client";
import { randomUUID } from "crypto";
import { prisma } from "../lib/prisma";
import { notify } from "../lib/notify";

export interface AvailabilitySchedule {
  closedDays?: number[]; // 0 (Sun) - 6 (Sat)
  blockedDates?: string[]; // YYYY-MM-DD
  slots?: string[];
}

export function validateListingAvailability(
  availabilityJson: Prisma.JsonValue | null | undefined,
  preferredDate: Date,
  timeSlot?: string | null,
): { ok: true } | { ok: false; error: string } {
  if (!availabilityJson || typeof availabilityJson !== "object" || Array.isArray(availabilityJson)) {
    return { ok: true };
  }
  const sched = availabilityJson as AvailabilitySchedule;
  const isoDay = preferredDate.toISOString().slice(0, 10);
  if (Array.isArray(sched.blockedDates) && sched.blockedDates.includes(isoDay)) {
    return { ok: false, error: `Provider is unavailable on ${isoDay}. Please choose another date.` };
  }
  if (Array.isArray(sched.closedDays) && sched.closedDays.includes(preferredDate.getDay())) {
    return { ok: false, error: "Provider does not operate on the selected day of week." };
  }
  if (timeSlot && Array.isArray(sched.slots) && sched.slots.length > 0 && !sched.slots.includes(timeSlot)) {
    return {
      ok: false,
      error: `Time slot "${timeSlot}" is not offered by this provider. Available: ${sched.slots.join(", ")}`,
    };
  }
  return { ok: true };
}

export async function checkTechnicianAvailability(params: {
  technicianId: string;
  scheduledAt: Date;
  excludeWorkOrderId?: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const tech = await prisma.technicianProfile.findUnique({ where: { id: params.technicianId } });
  if (!tech) return { ok: false, error: "Technician profile not found" };
  if (!tech.isAvailable) {
    return { ok: false, error: `Technician ${tech.name} is currently marked unavailable.` };
  }

  const dayStart = new Date(params.scheduledAt);
  dayStart.setHours(0, 0, 0, 0);
  const dayEnd = new Date(params.scheduledAt);
  dayEnd.setHours(23, 59, 59, 999);

  if (tech.shiftScheduleJson && typeof tech.shiftScheduleJson === "object" && !Array.isArray(tech.shiftScheduleJson)) {
    const sched = tech.shiftScheduleJson as AvailabilitySchedule;
    const isoDay = params.scheduledAt.toISOString().slice(0, 10);
    if (Array.isArray(sched.blockedDates) && sched.blockedDates.includes(isoDay)) {
      return { ok: false, error: `Technician ${tech.name} is off duty on ${isoDay}.` };
    }
    if (Array.isArray(sched.closedDays) && sched.closedDays.includes(params.scheduledAt.getDay())) {
      return { ok: false, error: `Technician ${tech.name} is not scheduled for shifts on this weekday.` };
    }
  }

  const dayCount = await prisma.serviceWorkOrder.count({
    where: {
      technicianId: tech.id,
      ...(params.excludeWorkOrderId ? { id: { not: params.excludeWorkOrderId } } : {}),
      scheduledAt: { gte: dayStart, lte: dayEnd },
      status: { notIn: ["COMPLETED", "CUSTOMER_APPROVED", "SETTLED", "CANCELLED"] },
    },
  });

  const cap = tech.maxDailyJobs > 0 ? tech.maxDailyJobs : 4;
  if (dayCount >= cap) {
    return {
      ok: false,
      error: `Technician ${tech.name} already has ${dayCount}/${cap} active jobs scheduled on that date.`,
    };
  }
  return { ok: true };
}

/**
 * Creates linked ServiceBooking + ServiceWorkOrder + MarketplaceTransaction when
 * an Order opts into `requestInstallation: true`.
 */
export async function createLinkedInstallationsForOrders(params: {
  buyerId: string;
  orders: Array<{
    id: string;
    sellerId: string;
    totalAmount: number;
    paymentMethod: string;
    paymentStatus: string;
    installationDate: Date | null;
    address: { line1: string; line2?: string | null; city: string; state: string; pincode: string } | null;
    items: Array<{ productId: string }>;
  }>;
}): Promise<Array<{ orderId: string; bookingId: string; bookingNumber: string; workOrderId: string; workOrderNumber: string }>> {
  const created: Array<{ orderId: string; bookingId: string; bookingNumber: string; workOrderId: string; workOrderNumber: string }> = [];

  for (const ord of params.orders) {
    const productIds = ord.items.map((i) => i.productId);
    const addon = await prisma.productServiceAddon.findFirst({
      where: {
        productId: { in: productIds },
        addonType: { in: ["INSTALLATION", "COMMISSIONING"] },
      },
      include: { serviceListing: { include: { provider: true, category: true } } },
    });

    let listing = addon?.serviceListing ?? null;
    if (!listing) {
      listing = await prisma.serviceListing.findFirst({
        where: {
          status: "ACTIVE",
          OR: [
            { provider: { sellerProfileId: ord.sellerId } },
            { category: { slug: "machinery-installation" } },
          ],
        },
        include: { provider: true, category: true },
        orderBy: [{ isSponsored: "desc" }, { views: "desc" }],
      });
    }
    if (!listing) continue;

    const existingForOrder = await prisma.serviceBooking.findFirst({
      where: { linkedOrderId: ord.id },
      include: { workOrder: true },
    });
    if (existingForOrder) {
      created.push({
        orderId: ord.id,
        bookingId: existingForOrder.id,
        bookingNumber: existingForOrder.bookingNumber,
        workOrderId: existingForOrder.workOrder?.id || "",
        workOrderNumber: existingForOrder.workOrder?.workOrderNumber || "",
      });
      continue;
    }

    const svcPrice = addon?.bundlePriceInr ?? (listing.basePrice + (listing.travelCharge || 0));
    const preferredDate = ord.installationDate || new Date(Date.now() + 3 * 86_400_000);
    const suffix = `${Date.now().toString(36).toUpperCase().slice(-5)}${randomUUID().slice(0, 3).toUpperCase()}`;
    const bookingNumber = `SBK-${suffix}`;
    const workOrderNumber = `WO-${suffix}`;
    const refCode = `TXN-INST-${suffix}`;

    const out = await prisma.$transaction(async (tx) => {
      const dbPayMethod = ord.paymentMethod === "COD" ? ("COD" as const) : ("ONLINE" as const);
      const txn = await tx.marketplaceTransaction.create({
        data: {
          referenceCode: refCode,
          buyerId: params.buyerId,
          transactionKind: "HYBRID_PRODUCT_SERVICE",
          productTotal: ord.totalAmount,
          serviceTotal: svcPrice,
          grandTotal: Math.round((ord.totalAmount + svcPrice) * 100) / 100,
          paymentMethod: dbPayMethod,
          paymentStatus: ord.paymentStatus,
        },
      });
      await tx.order.update({ where: { id: ord.id }, data: { transactionRefId: txn.id } });
      const booking = await tx.serviceBooking.create({
        data: {
          bookingNumber,
          transactionRefId: txn.id,
          linkedOrderId: ord.id,
          buyerId: params.buyerId,
          providerId: listing!.providerId,
          serviceListingId: listing!.id,
          bookingType: addon?.addonType || "INSTALLATION",
          preferredDate,
          timeSlot: "10:00 AM - 01:00 PM",
          serviceAddressJson: ord.address
            ? {
                street: ord.address.line1 + (ord.address.line2 ? `, ${ord.address.line2}` : ""),
                city: ord.address.city,
                state: ord.address.state,
                pincode: ord.address.pincode,
              }
            : {},
          siteDetails: `Auto-scheduled installation linked to Order #${ord.id.slice(-8)}`,
          pricingModel: listing!.pricingModel,
          quotedTotal: svcPrice,
          paymentMethod: dbPayMethod,
          paymentStatus: "unpaid",
          status: "REQUESTED",
        },
      });
      const workOrder = await tx.serviceWorkOrder.create({
        data: {
          workOrderNumber,
          bookingId: booking.id,
          providerId: listing!.providerId,
          buyerId: params.buyerId,
          status: "REQUESTED",
          scheduledAt: preferredDate,
          scopeOfWork: listing!.scopeOfWork,
          finalAmount: svcPrice,
          paymentStatus: "unpaid",
        },
      });
      return { booking, workOrder };
    });

    notify({
      userId: listing.provider.userId,
      type: "ORDER_STATUS",
      message: `Linked installation booking ${out.booking.bookingNumber} created from Order #${ord.id.slice(-8)}.`,
      link: "/dashboard/seller?tab=services",
    }).catch(() => undefined);

    created.push({
      orderId: ord.id,
      bookingId: out.booking.id,
      bookingNumber: out.booking.bookingNumber,
      workOrderId: out.workOrder.id,
      workOrderNumber: out.workOrder.workOrderNumber,
    });
  }

  return created;
}

/**
 * Executes due recurring procurement schedules (runs hourly via scheduler and manually if needed).
 */
export async function runDueRecurringProcurementSchedules(
  db: PrismaClient = prisma,
): Promise<{ processed: number; createdRequisitionIds: string[] }> {
  const now = new Date();
  const due = await db.recurringProcurementSchedule.findMany({
    where: { status: "ACTIVE", nextRunAt: { lte: now } },
    take: 25,
  });
  const createdRequisitionIds: string[] = [];

  for (const sched of due) {
    try {
      const rawItems = Array.isArray(sched.itemsJson) ? (sched.itemsJson as Array<{ productId: string; quantity: number }>) : [];
      if (rawItems.length === 0) continue;
      const products = await db.product.findMany({ where: { id: { in: rawItems.map((i) => i.productId) }, status: "ACTIVE" } });
      if (products.length === 0) continue;
      const prodMap = new Map(products.map((p) => [p.id, p]));
      const profile = await db.buyerProfile.findUnique({ where: { id: sched.buyerProfileId }, select: { userId: true } });
      if (!profile) continue;

      const items: Array<{ productId: string; quantity: number; estimatedUnitPrice: number; lineTotal: number }> = [];
      for (const r of rawItems) {
        const p = prodMap.get(r.productId);
        if (!p) continue;
        const qty = Math.max(Number(r.quantity) || 1, p.moq ?? 1);
        const unitPrice = p.priceMin ?? p.priceFixed ?? p.priceMax ?? 0;
        items.push({
          productId: p.id,
          quantity: qty,
          estimatedUnitPrice: unitPrice,
          lineTotal: Math.round(unitPrice * qty * 100) / 100,
        });
      }
      if (items.length === 0) continue;
      const estTotal = Math.round(items.reduce((s, i) => s + i.lineTotal, 0) * 100) / 100;
      const nextDate = new Date(now);
      if (sched.frequency === "WEEKLY") nextDate.setDate(nextDate.getDate() + 7);
      else if (sched.frequency === "BIWEEKLY") nextDate.setDate(nextDate.getDate() + 14);
      else if (sched.frequency === "QUARTERLY") nextDate.setMonth(nextDate.getMonth() + 3);
      else nextDate.setMonth(nextDate.getMonth() + 1);

      const reqNumber = `REQ-REC-${Date.now().toString(36).toUpperCase()}-${randomUUID().slice(0, 3).toUpperCase()}`;
      const createdReq = await db.$transaction(async (tx) => {
        await tx.recurringProcurementSchedule.update({
          where: { id: sched.id },
          data: { lastRunAt: now, nextRunAt: nextDate },
        });
        return tx.purchaseRequisition.create({
          data: {
            requisitionNumber: reqNumber,
            buyerProfileId: sched.buyerProfileId,
            departmentId: sched.departmentId,
            requesterUserId: profile.userId,
            title: `[Auto-Scheduled] ${sched.title}`,
            deliveryAddressSnapshot: sched.shippingAddress,
            status: "PENDING_APPROVAL",
            estimatedTotalInr: estTotal,
            approvalStage: 1,
            items: { create: items },
            approvalSteps: {
              create: [{ entityType: "REQUISITION", level: 1, requiredRole: "APPROVER", status: "PENDING" }],
            },
          },
        });
      });
      createdRequisitionIds.push(createdReq.id);
    } catch {
      // Skip malformed row without halting batch
    }
  }

  return { processed: due.length, createdRequisitionIds };
}
