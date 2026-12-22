import { prisma } from "../lib/prisma";
import { notify } from "../lib/notify";
import { allocateProRataPaise, fromPaise, percentOfPaise, roundInr, toPaise } from "./money";

export type MilestoneStatus =
  | "PENDING_FUNDING"
  | "HELD_IN_ESCROW"
  | "PROOF_SUBMITTED"
  | "RELEASED_TO_SELLER"
  | "DISPUTED_FROZEN"
  | "REFUNDED_TO_BUYER";

export interface EscrowMilestone {
  id: string;
  orderId: string;
  stepNumber: number;
  title: string;
  percentage: number;
  amount: number;
  status: MilestoneStatus;
  releaseCondition: string;
  proofDocumentUrl?: string;
  proofTrackingNumber?: string;
  proofNotes?: string;
  releasedAt?: string;
  releasedByUserId?: string;
  disputeCaseId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface OrderEscrowRecord {
  orderId: string;
  totalAmount: number;
  escrowVaultBalance: number;
  releasedAmount: number;
  status: "ACTIVE_ESCROW" | "COMPLETED_RELEASED" | "DISPUTED";
  milestones: EscrowMilestone[];
  createdAt: string;
  updatedAt: string;
}

const MILESTONE_META: Record<string, { stepNumber: number; fallbackTitle: string; condition: string }> = {
  M1: {
    stepNumber: 1,
    fallbackTitle: "Phase 1: Advance Production & Raw Material Deposit (30%)",
    condition: "Released upon order confirmation and factory production commencement.",
  },
  M2: {
    stepNumber: 2,
    fallbackTitle: "Phase 2: Freight Dispatch & Transporter Docket/LR (40%)",
    condition: "Released once the supplier uploads the verified Lorry Receipt (LR) or bill of lading.",
  },
  M3: {
    stepNumber: 3,
    fallbackTitle: "Phase 3: Delivery Quality Inspection & Acceptance (30%)",
    condition: "Released after doorstep arrival inspection or 72-hour hassle-free inspection window.",
  },
};

function mapDbEscrowToRecord(row: any): OrderEscrowRecord {
  const milestones: EscrowMilestone[] = (row.milestones || [])
    .slice()
    .sort((a: any, b: any) => {
      const sa = MILESTONE_META[a.milestoneCode]?.stepNumber ?? 99;
      const sb = MILESTONE_META[b.milestoneCode]?.stepNumber ?? 99;
      return sa - sb;
    })
    .map((m: any) => {
      const meta = MILESTONE_META[m.milestoneCode] || {
        stepNumber: 1,
        fallbackTitle: m.label,
        condition: "Milestone release condition",
      };
      const normalizedStatus: MilestoneStatus =
        m.status === "RELEASED" || m.status === "RELEASED_TO_SELLER"
          ? "RELEASED_TO_SELLER"
          : m.status === "CONDITION_MET" || m.status === "PROOF_SUBMITTED"
          ? "PROOF_SUBMITTED"
          : m.status === "DISPUTED" || m.status === "DISPUTED_FROZEN"
          ? "DISPUTED_FROZEN"
          : m.status === "REFUNDED" || m.status === "REFUNDED_TO_BUYER"
          ? "REFUNDED_TO_BUYER"
          : m.status === "PENDING_FUNDING"
          ? "PENDING_FUNDING"
          : "HELD_IN_ESCROW";
      return {
        id: m.id,
        orderId: row.orderId,
        stepNumber: meta.stepNumber,
        title: m.label || meta.fallbackTitle,
        percentage: m.percentage,
        amount: m.amount,
        status: normalizedStatus,
        releaseCondition: meta.condition,
        proofDocumentUrl: m.proofUrl || undefined,
        proofNotes: m.proofNote || undefined,
        releasedAt: m.releasedAt ? new Date(m.releasedAt).toISOString() : undefined,
        createdAt: new Date(row.createdAt).toISOString(),
        updatedAt: new Date(row.updatedAt).toISOString(),
      };
    });

  const releasedPaise = milestones
    .filter((m) => m.status === "RELEASED_TO_SELLER")
    .reduce((acc, m) => acc + toPaise(m.amount), 0);
  const totalPaise = toPaise(row.totalLockedAmount);
  const vaultPaise = Math.max(0, totalPaise - releasedPaise);

  const overallStatus: OrderEscrowRecord["status"] =
    row.escrowStatus === "DISPUTED" || milestones.some((m) => m.status === "DISPUTED_FROZEN")
      ? "DISPUTED"
      : row.escrowStatus === "FULLY_RELEASED" || milestones.every((m) => m.status === "RELEASED_TO_SELLER")
      ? "COMPLETED_RELEASED"
      : "ACTIVE_ESCROW";

  return {
    orderId: row.orderId,
    totalAmount: row.totalLockedAmount,
    escrowVaultBalance: fromPaise(vaultPaise),
    releasedAmount: fromPaise(releasedPaise),
    status: overallStatus,
    milestones,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

class EscrowMilestoneEngine {
  /**
   * Returns all durable escrow records from PostgreSQL for finance reconciliation.
   */
  public async getAllEscrows(): Promise<OrderEscrowRecord[]> {
    const rows = await prisma.escrowTransaction.findMany({
      include: { milestones: true },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    return rows.map(mapDbEscrowToRecord);
  }

  /**
   * Initializes or retrieves the 3-step B2B escrow milestone schedule in PostgreSQL.
   */
  public async getOrCreateOrderEscrow(orderId: string): Promise<OrderEscrowRecord> {
    const existing = await prisma.escrowTransaction.findUnique({
      where: { orderId },
      include: { milestones: true },
    });
    if (existing) {
      return mapDbEscrowToRecord(existing);
    }

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        seller: { select: { id: true, commissionPercent: true } },
      },
    });
    if (!order) {
      throw new Error(`Order #${orderId} not found.`);
    }

    const totalPaise = toPaise(order.totalAmount);
    const defaultCommPct = Number(process.env.PLATFORM_COMMISSION_PERCENT || 5);
    const commPct = order.seller?.commissionPercent ?? defaultCommPct;
    const platformCommPaise =
      order.platformCommission != null ? toPaise(order.platformCommission) : percentOfPaise(totalPaise, commPct);
    const netSellerPaise = Math.max(0, totalPaise - platformCommPaise);

    const [m1Paise, m2Paise, m3Paise] = allocateProRataPaise(totalPaise, [30, 40, 30]);

    const isPaid =
      order.paymentStatus.startsWith("razorpay_paid") ||
      order.paymentStatus.startsWith("cashfree_paid") ||
      order.paymentStatus === "upi_verified" ||
      order.paymentStatus.startsWith("mock_") ||
      order.codCollected;

    const firstStatus = isPaid ? "LOCKED" : "PENDING_FUNDING";

    const created = await prisma.escrowTransaction.upsert({
      where: { orderId },
      update: {},
      create: {
        orderId,
        buyerId: order.buyerId,
        sellerId: order.sellerId,
        totalLockedAmount: fromPaise(totalPaise),
        platformCommission: fromPaise(platformCommPaise),
        netSellerAmount: fromPaise(netSellerPaise),
        escrowStatus: "FUNDS_LOCKED",
        releasedAmount: 0,
        milestones: {
          create: [
            {
              milestoneCode: "M1",
              label: MILESTONE_META.M1.fallbackTitle,
              percentage: 30,
              amount: fromPaise(m1Paise),
              status: firstStatus,
            },
            {
              milestoneCode: "M2",
              label: MILESTONE_META.M2.fallbackTitle,
              percentage: 40,
              amount: fromPaise(m2Paise),
              status: "LOCKED",
            },
            {
              milestoneCode: "M3",
              label: MILESTONE_META.M3.fallbackTitle,
              percentage: 30,
              amount: fromPaise(m3Paise),
              status: "LOCKED",
            },
          ],
        },
      },
      include: { milestones: true },
    });

    return mapDbEscrowToRecord(created);
  }

  /**
   * Supplier uploads dispatch proof (LR number, transporter receipt, notes).
   */
  public async submitMilestoneProof(
    orderId: string,
    milestoneId: string,
    sellerUserId: string,
    proof: { documentUrl?: string; trackingNumber?: string; notes?: string }
  ): Promise<OrderEscrowRecord> {
    await this.getOrCreateOrderEscrow(orderId);
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: { seller: true },
    });

    if (!order || order.seller.userId !== sellerUserId) {
      throw new Error("Only the assigned supplier can submit dispatch proof.");
    }

    const milestone = await prisma.escrowMilestone.findFirst({
      where: { id: milestoneId, escrow: { orderId } },
    });
    if (!milestone) {
      throw new Error("Milestone not found.");
    }

    const combinedNote = [
      proof.notes?.trim(),
      proof.trackingNumber ? `Tracking/LR: ${proof.trackingNumber.trim()}` : undefined,
    ]
      .filter(Boolean)
      .join(" | ");

    await prisma.escrowMilestone.update({
      where: { id: milestone.id },
      data: {
        proofUrl: proof.documentUrl || milestone.proofUrl,
        proofNote: combinedNote || milestone.proofNote,
        status: milestone.status === "RELEASED" ? "RELEASED" : "PROOF_SUBMITTED",
        unlockedAt: milestone.unlockedAt ?? new Date(),
      },
    });

    const stepNum = MILESTONE_META[milestone.milestoneCode]?.stepNumber ?? 1;
    notify({
      userId: order.buyerId,
      type: "ORDER_STATUS",
      message: `Supplier uploaded proof for Order #${orderId.slice(-8)}. Review and release Milestone #${stepNum}.`,
      link: `/dashboard/buyer`,
    }).catch(() => undefined);

    const updated = await prisma.escrowTransaction.findUniqueOrThrow({
      where: { orderId },
      include: { milestones: true },
    });
    return mapDbEscrowToRecord(updated);
  }

  /**
   * Buyer or Admin/Finance releases a milestone from escrow.
   */
  public async releaseMilestone(
    orderId: string,
    milestoneId: string,
    releasingUserId: string,
    isAdmin = false
  ): Promise<OrderEscrowRecord> {
    await this.getOrCreateOrderEscrow(orderId);
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: { seller: true },
    });
    if (!order) throw new Error("Order not found.");

    if (!isAdmin && order.buyerId !== releasingUserId) {
      throw new Error("Only the purchasing buyer or platform admin can authorize milestone releases.");
    }

    const updatedEscrow = await prisma.$transaction(async (tx) => {
      const escrow = await tx.escrowTransaction.findUniqueOrThrow({
        where: { orderId },
        include: { milestones: true },
      });
      const milestone = escrow.milestones.find((m) => m.id === milestoneId);
      if (!milestone) throw new Error("Milestone not found.");

      if (milestone.status === "DISPUTED_FROZEN" || milestone.status === "DISPUTED") {
        throw new Error("Cannot release milestone: It is currently frozen under an active dispute case.");
      }

      if (milestone.status === "RELEASED" || milestone.status === "RELEASED_TO_SELLER") {
        return escrow;
      }

      // Atomic status guard prevents double-release race
      const res = await tx.escrowMilestone.updateMany({
        where: { id: milestone.id, status: { notIn: ["RELEASED", "RELEASED_TO_SELLER", "DISPUTED_FROZEN", "DISPUTED"] } },
        data: { status: "RELEASED", releasedAt: new Date() },
      });
      if (res.count === 0) {
        return tx.escrowTransaction.findUniqueOrThrow({ where: { orderId }, include: { milestones: true } });
      }

      const refreshed = await tx.escrowTransaction.findUniqueOrThrow({
        where: { orderId },
        include: { milestones: true },
      });
      const releasedSum = roundInr(
        refreshed.milestones
          .filter((m) => m.status === "RELEASED" || m.status === "RELEASED_TO_SELLER")
          .reduce((acc, m) => acc + m.amount, 0)
      );
      const allReleased = refreshed.milestones.every(
        (m) => m.status === "RELEASED" || m.status === "RELEASED_TO_SELLER"
      );

      return tx.escrowTransaction.update({
        where: { id: escrow.id },
        data: {
          releasedAmount: releasedSum,
          escrowStatus: allReleased ? "FULLY_RELEASED" : "PARTIAL_RELEASE",
        },
        include: { milestones: true },
      });
    });

    const releasedMs = updatedEscrow.milestones.find((m) => m.id === milestoneId);
    if (releasedMs) {
      notify({
        userId: order.seller.userId,
        type: "ORDER_STATUS",
        message: `Milestone payment ₹${releasedMs.amount.toLocaleString("en-IN")} approved for release on Order #${orderId.slice(-8)}.`,
        link: `/dashboard/seller`,
      }).catch(() => undefined);
    }

    return mapDbEscrowToRecord(updatedEscrow);
  }

  /**
   * Freezes unreleased milestones if a dispute is filed.
   */
  public async freezeForDispute(orderId: string, milestoneId: string | undefined, disputeCaseId: string): Promise<void> {
    const escrow = await prisma.escrowTransaction.findUnique({ where: { orderId } });
    if (!escrow) return;

    await prisma.$transaction([
      prisma.escrowMilestone.updateMany({
        where: {
          escrowId: escrow.id,
          ...(milestoneId ? { id: milestoneId } : {}),
          status: { notIn: ["RELEASED", "RELEASED_TO_SELLER"] },
        },
        data: {
          status: "DISPUTED_FROZEN",
          proofNote: `Frozen by dispute case ${disputeCaseId}`,
        },
      }),
      prisma.escrowTransaction.update({
        where: { id: escrow.id },
        data: { escrowStatus: "DISPUTED" },
      }),
    ]);
  }
}

export const escrowMilestoneEngine = new EscrowMilestoneEngine();
