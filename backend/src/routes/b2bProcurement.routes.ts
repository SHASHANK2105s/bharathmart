import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { notify } from "../lib/notify";
import { auditLogger } from "../services/auditLogger.service";
import { resolveEffectiveUnitPrice, validateMoq } from "../utils/b2bPricing";
import { renderPurchaseOrderPdf } from "../utils/purchaseOrderPdf";

const router = Router();

interface ProcurementContext {
  buyerProfile: {
    id: string;
    userId: string;
    businessName: string;
    gstNo: string | null;
    registeredAddress: string | null;
    city: string | null;
    state: string | null;
  };
  procurementRole: "PROCUREMENT_ADMIN" | "APPROVER" | "REQUESTER" | "VIEWER";
  departmentId: string | null;
  approvalLimitInr: number | null;
  isOwner: boolean;
}

/**
 * Resolves company buyer context either from direct BuyerProfile ownership OR
 * an active CompanyMember row for a company employee. If a standalone BUYER user
 * has not created a BuyerProfile yet, returns null unless autoProvision=true.
 */
async function resolveProcurementContext(
  userId: string,
  autoProvision = false
): Promise<ProcurementContext | null> {
  const ownProfile = await prisma.buyerProfile.findUnique({ where: { userId } });
  if (ownProfile) {
    return {
      buyerProfile: ownProfile,
      procurementRole: "PROCUREMENT_ADMIN",
      departmentId: null,
      approvalLimitInr: null,
      isOwner: true,
    };
  }

  const member = await prisma.companyMember.findFirst({
    where: { userId, isActive: true },
    include: { buyerProfile: true },
  });
  if (member) {
    return {
      buyerProfile: member.buyerProfile,
      procurementRole: member.procurementRole as ProcurementContext["procurementRole"],
      departmentId: member.departmentId,
      approvalLimitInr: member.approvalLimitInr,
      isOwner: false,
    };
  }

  if (!autoProvision) return null;

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true } });
  if (!user) return null;
  const created = await prisma.buyerProfile.create({
    data: {
      userId,
      businessName: `${user.name} Enterprises`,
    },
  });
  return {
    buyerProfile: created,
    procurementRole: "PROCUREMENT_ADMIN",
    departmentId: null,
    approvalLimitInr: null,
    isOwner: true,
  };
}

function canCreateRequests(role: ProcurementContext["procurementRole"]): boolean {
  return role === "PROCUREMENT_ADMIN" || role === "APPROVER" || role === "REQUESTER";
}

function canApprove(role: ProcurementContext["procurementRole"]): boolean {
  return role === "PROCUREMENT_ADMIN" || role === "APPROVER";
}

function nextScheduleRunDate(from: Date, frequency: string): Date {
  const next = new Date(from);
  if (frequency === "WEEKLY") next.setDate(next.getDate() + 7);
  else if (frequency === "BIWEEKLY") next.setDate(next.getDate() + 14);
  else if (frequency === "QUARTERLY") next.setMonth(next.getMonth() + 3);
  else next.setMonth(next.getMonth() + 1);
  return next;
}

// ============================================================================
// COMPANY CONTEXT, DEPARTMENTS & EMPLOYEES (NO LENDING / BNPL)
// ============================================================================

router.get("/context", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const ctx = await resolveProcurementContext(req.user!.id, true);
    if (!ctx) return res.status(404).json({ error: "Company buyer profile unavailable" });

    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);

    const [departments, members, monthlyPos] = await Promise.all([
      prisma.companyDepartment.findMany({
        where: { buyerProfileId: ctx.buyerProfile.id },
        orderBy: { name: "asc" },
      }),
      prisma.companyMember.findMany({
        where: { buyerProfileId: ctx.buyerProfile.id },
        include: {
          user: { select: { id: true, name: true, email: true } },
          department: { select: { id: true, name: true, code: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.buyerPurchaseOrder.findMany({
        where: {
          buyerProfileId: ctx.buyerProfile.id,
          createdAt: { gte: monthStart },
          status: { notIn: ["CANCELLED"] },
        },
        select: { departmentId: true, totalAmountInr: true },
      }),
    ]);

    const spendByDept = new Map<string, number>();
    for (const po of monthlyPos) {
      if (po.departmentId) {
        spendByDept.set(po.departmentId, (spendByDept.get(po.departmentId) || 0) + po.totalAmountInr);
      }
    }

    res.json({
      company: ctx.buyerProfile,
      currentUserRole: ctx.procurementRole,
      currentDepartmentId: ctx.departmentId,
      isOwner: ctx.isOwner,
      departments: departments.map((d) => {
        const spent = spendByDept.get(d.id) || 0;
        return {
          ...d,
          monthlySpendInr: Math.round(spent * 100) / 100,
          remainingBudgetInr: Math.max(0, Math.round((d.monthlyBudgetInr - spent) * 100) / 100),
        };
      }),
      members,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/departments", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const ctx = await resolveProcurementContext(req.user!.id, true);
    if (!ctx || ctx.procurementRole !== "PROCUREMENT_ADMIN") {
      return res.status(403).json({ error: "Only Company Procurement Admins can manage departments." });
    }
    const schema = z.object({
      name: z.string().trim().min(2).max(80),
      code: z.string().trim().min(2).max(20).toUpperCase(),
      perOrderLimitInr: z.number().positive(),
      monthlyBudgetInr: z.number().positive(),
    });
    const data = schema.parse(req.body);
    const dept = await prisma.companyDepartment.create({
      data: {
        buyerProfileId: ctx.buyerProfile.id,
        name: data.name,
        code: data.code,
        perOrderLimitInr: data.perOrderLimitInr,
        monthlyBudgetInr: data.monthlyBudgetInr,
      },
    });
    res.status(201).json(dept);
  } catch (err) {
    next(err);
  }
});

router.post("/members", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const ctx = await resolveProcurementContext(req.user!.id, true);
    if (!ctx || ctx.procurementRole !== "PROCUREMENT_ADMIN") {
      return res.status(403).json({ error: "Only Company Procurement Admins can manage employees." });
    }
    const schema = z.object({
      email: z.string().email(),
      departmentId: z.string().optional(),
      procurementRole: z.enum(["PROCUREMENT_ADMIN", "APPROVER", "REQUESTER", "VIEWER"]),
      approvalLimitInr: z.number().positive().nullable().optional(),
    });
    const data = schema.parse(req.body);
    const targetUser = await prisma.user.findUnique({ where: { email: data.email.trim().toLowerCase() } });
    if (!targetUser) {
      return res.status(404).json({ error: "No user account found with this email. Ask the employee to sign up as a Buyer first." });
    }
    if (targetUser.id === ctx.buyerProfile.userId) {
      return res.status(400).json({ error: "Company owner is already Procurement Admin." });
    }
    if (targetUser.role !== "BUYER") {
      return res.status(400).json({ error: "Only BUYER accounts can be added as company procurement employees." });
    }
    const existingMember = await prisma.companyMember.findUnique({ where: { userId: targetUser.id } });
    if (existingMember && existingMember.buyerProfileId !== ctx.buyerProfile.id) {
      return res.status(409).json({ error: "User already belongs to another company procurement account." });
    }

    const member = existingMember
      ? await prisma.companyMember.update({
          where: { id: existingMember.id },
          data: {
            departmentId: data.departmentId ?? null,
            procurementRole: data.procurementRole,
            approvalLimitInr: data.approvalLimitInr ?? null,
            isActive: true,
          },
          include: { user: { select: { id: true, name: true, email: true } }, department: true },
        })
      : await prisma.companyMember.create({
          data: {
            buyerProfileId: ctx.buyerProfile.id,
            userId: targetUser.id,
            departmentId: data.departmentId ?? null,
            procurementRole: data.procurementRole,
            approvalLimitInr: data.approvalLimitInr ?? null,
            invitedById: req.user!.id,
          },
          include: { user: { select: { id: true, name: true, email: true } }, department: true },
        });

    res.status(201).json(member);
  } catch (err) {
    next(err);
  }
});

router.patch("/members/:id", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const ctx = await resolveProcurementContext(req.user!.id);
    if (!ctx || ctx.procurementRole !== "PROCUREMENT_ADMIN") {
      return res.status(403).json({ error: "Only Company Procurement Admins can update employee permissions." });
    }
    const schema = z.object({
      procurementRole: z.enum(["PROCUREMENT_ADMIN", "APPROVER", "REQUESTER", "VIEWER"]).optional(),
      departmentId: z.string().nullable().optional(),
      approvalLimitInr: z.number().positive().nullable().optional(),
      isActive: z.boolean().optional(),
    });
    const data = schema.parse(req.body);
    const updated = await prisma.companyMember.updateMany({
      where: { id: req.params.id, buyerProfileId: ctx.buyerProfile.id },
      data,
    });
    if (updated.count === 0) return res.status(404).json({ error: "Company member not found" });
    res.json({ updated: true });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// SAVED PROCUREMENT LISTS / BOMs & BULK REORDER
// ============================================================================

router.get("/lists", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const ctx = await resolveProcurementContext(req.user!.id, true);
    if (!ctx) return res.status(404).json({ error: "Company profile unavailable" });
    const lists = await prisma.procurementList.findMany({
      where: { buyerProfileId: ctx.buyerProfile.id },
      include: {
        items: {
          include: {
            product: {
              select: { id: true, name: true, moq: true, priceFixed: true, priceMin: true, priceSlabs: true, images: true, seller: { select: { id: true, companyName: true } } },
            },
          },
        },
      },
      orderBy: { updatedAt: "desc" },
    });
    res.json(lists);
  } catch (err) {
    next(err);
  }
});

router.post("/lists", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const ctx = await resolveProcurementContext(req.user!.id, true);
    if (!ctx || !canCreateRequests(ctx.procurementRole)) {
      return res.status(403).json({ error: "Read-only viewers cannot create procurement lists." });
    }
    const schema = z.object({
      name: z.string().trim().min(2).max(100),
      description: z.string().max(300).optional(),
      listType: z.enum(["BOM", "PREFERRED_SKUS", "RECURRING_KIT"]).optional(),
      items: z
        .array(
          z.object({
            productId: z.string().min(1),
            defaultQty: z.number().int().positive(),
            targetPrice: z.number().positive().optional(),
            notes: z.string().max(200).optional(),
          })
        )
        .default([]),
    });
    const data = schema.parse(req.body);
    const created = await prisma.procurementList.create({
      data: {
        buyerProfileId: ctx.buyerProfile.id,
        createdById: req.user!.id,
        name: data.name,
        description: data.description ?? null,
        listType: data.listType ?? "BOM",
        items: {
          create: data.items.map((it) => ({
            productId: it.productId,
            defaultQty: it.defaultQty,
            targetPrice: it.targetPrice ?? null,
            notes: it.notes ?? null,
          })),
        },
      },
      include: { items: { include: { product: { select: { id: true, name: true } } } } },
    });
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

router.post("/bulk-reorder", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const ctx = await resolveProcurementContext(req.user!.id, true);
    if (!ctx || !canCreateRequests(ctx.procurementRole)) {
      return res.status(403).json({ error: "Insufficient procurement permissions for bulk reorder." });
    }
    const schema = z.object({
      sourceType: z.enum(["ORDER", "PURCHASE_ORDER", "LIST"]),
      sourceId: z.string().min(1),
      departmentId: z.string().optional(),
      title: z.string().trim().min(2).max(120).optional(),
    });
    const { sourceType, sourceId, departmentId, title } = schema.parse(req.body);

    let rawItems: Array<{ productId: string; quantity: number }> = [];
    let resolvedShipping = "Registered Plant Delivery Address";
    if (sourceType === "ORDER") {
      const ord = await prisma.order.findFirst({
        where: { id: sourceId, buyerId: req.user!.id },
        include: { items: true, address: true },
      });
      if (!ord) return res.status(404).json({ error: "Source order not found" });
      rawItems = ord.items.map((i) => ({ productId: i.productId, quantity: i.quantity }));
      if (ord.address) resolvedShipping = `${ord.address.line1}, ${ord.address.city}, ${ord.address.state} ${ord.address.pincode}`;
    } else if (sourceType === "PURCHASE_ORDER") {
      const po = await prisma.buyerPurchaseOrder.findFirst({
        where: { id: sourceId, buyerProfileId: ctx.buyerProfile.id },
        include: { items: true },
      });
      if (!po) return res.status(404).json({ error: "Source purchase order not found" });
      rawItems = po.items.map((i) => ({ productId: i.productId, quantity: i.quantity }));
      resolvedShipping = po.shippingAddress;
    } else {
      const list = await prisma.procurementList.findFirst({
        where: { id: sourceId, buyerProfileId: ctx.buyerProfile.id },
        include: { items: true },
      });
      if (!list) return res.status(404).json({ error: "Procurement list not found" });
      rawItems = list.items.map((i) => ({ productId: i.productId, quantity: i.defaultQty }));
    }

    if (rawItems.length === 0) return res.status(400).json({ error: "No items available to reorder." });

    const products = await prisma.product.findMany({
      where: { id: { in: rawItems.map((r) => r.productId) } },
    });
    const prodById = new Map(products.map((p) => [p.id, p]));

    const reqItems: Array<{ productId: string; quantity: number; estimatedUnitPrice: number; lineTotal: number }> = [];
    for (const r of rawItems) {
      const prod = prodById.get(r.productId);
      if (!prod) continue;
      const effQty = Math.max(r.quantity, prod.moq ?? 1);
      const { unitPrice } = await resolveEffectiveUnitPrice({
        prisma,
        product: prod,
        buyerProfileId: ctx.buyerProfile.id,
        quantity: effQty,
      });
      reqItems.push({
        productId: prod.id,
        quantity: effQty,
        estimatedUnitPrice: unitPrice,
        lineTotal: Math.round(unitPrice * effQty * 100) / 100,
      });
    }

    const estimatedTotalInr = Math.round(reqItems.reduce((s, x) => s + x.lineTotal, 0) * 100) / 100;
    const requisitionNumber = `REQ-${Date.now().toString(36).toUpperCase()}`;

    const reqCreated = await prisma.purchaseRequisition.create({
      data: {
        requisitionNumber,
        buyerProfileId: ctx.buyerProfile.id,
        departmentId: departmentId ?? ctx.departmentId ?? null,
        requesterUserId: req.user!.id,
        title: title || `Bulk Reorder (${sourceType})`,
        deliveryAddressSnapshot: resolvedShipping,
        status: "DRAFT",
        estimatedTotalInr,
        items: { create: reqItems },
      },
      include: { items: { include: { product: { select: { id: true, name: true } } } } },
    });

    res.status(201).json(reqCreated);
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// PURCHASE REQUISITIONS & MULTI-LEVEL APPROVAL WORKFLOWS
// ============================================================================

router.get("/requisitions", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const ctx = await resolveProcurementContext(req.user!.id, true);
    if (!ctx) return res.status(404).json({ error: "Company profile unavailable" });

    const requisitions = await prisma.purchaseRequisition.findMany({
      where: { buyerProfileId: ctx.buyerProfile.id },
      include: {
        department: { select: { id: true, name: true, code: true, perOrderLimitInr: true } },
        items: { include: { product: { select: { id: true, name: true, sellerId: true, moq: true } } } },
        approvalSteps: { orderBy: { level: "asc" } },
        purchaseOrders: { select: { id: true, poNumber: true, status: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    res.json(requisitions);
  } catch (err) {
    next(err);
  }
});

router.post("/requisitions", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const ctx = await resolveProcurementContext(req.user!.id, true);
    if (!ctx || !canCreateRequests(ctx.procurementRole)) {
      return res.status(403).json({ error: "Read-only viewers cannot create requisitions." });
    }
    const schema = z.object({
      title: z.string().trim().min(3).max(150),
      departmentId: z.string().optional(),
      shippingAddressId: z.string().optional(),
      deliveryAddressSnapshot: z.string().max(400).optional(),
      notes: z.string().max(600).optional(),
      submitImmediately: z.boolean().default(false),
      items: z
        .array(
          z.object({
            productId: z.string().min(1),
            quantity: z.number().int().positive(),
            notes: z.string().max(200).optional(),
          })
        )
        .min(1),
    });
    const data = schema.parse(req.body);
    const departmentId = data.departmentId ?? ctx.departmentId ?? null;

    let addressText = data.deliveryAddressSnapshot || ctx.buyerProfile.registeredAddress || "Company Registered Address";
    if (data.shippingAddressId) {
      const addr = await prisma.address.findUnique({ where: { id: data.shippingAddressId } });
      if (!addr || addr.userId !== req.user!.id) {
        return res.status(403).json({ error: "Shipping address does not belong to your account" });
      }
      addressText = `${addr.line1}, ${addr.city}, ${addr.state} - ${addr.pincode}`;
    }

    const products = await prisma.product.findMany({
      where: { id: { in: data.items.map((i) => i.productId) } },
    });
    const prodById = new Map(products.map((p) => [p.id, p]));
    const builtItems: Array<{ productId: string; quantity: number; estimatedUnitPrice: number; lineTotal: number; notes?: string }> = [];

    for (const item of data.items) {
      const product = prodById.get(item.productId);
      if (!product) return res.status(404).json({ error: `Product ${item.productId} not found` });
      const moqCheck = validateMoq({ productName: product.name, productMoq: product.moq, quantity: item.quantity });
      if (!moqCheck.ok) return res.status(400).json({ error: moqCheck.error });

      const { unitPrice } = await resolveEffectiveUnitPrice({
        prisma,
        product,
        buyerProfileId: ctx.buyerProfile.id,
        quantity: item.quantity,
      });
      builtItems.push({
        productId: product.id,
        quantity: item.quantity,
        estimatedUnitPrice: unitPrice,
        lineTotal: Math.round(unitPrice * item.quantity * 100) / 100,
        notes: item.notes,
      });
    }

    const estimatedTotalInr = Math.round(builtItems.reduce((s, i) => s + i.lineTotal, 0) * 100) / 100;

    if (departmentId) {
      const dept = await prisma.companyDepartment.findFirst({
        where: { id: departmentId, buyerProfileId: ctx.buyerProfile.id },
      });
      if (!dept) return res.status(404).json({ error: "Department not found" });
      if (estimatedTotalInr > dept.perOrderLimitInr && !data.submitImmediately) {
        // Allowed in draft/submission; enforced or escalated cleanly upon approval
      }
    }

    const requisitionNumber = `REQ-${Date.now().toString(36).toUpperCase()}-${Math.floor(10 + Math.random() * 89)}`;
    const needsTwoLevels = estimatedTotalInr >= 100000;
    const status = data.submitImmediately ? "PENDING_APPROVAL" : "DRAFT";

    const created = await prisma.purchaseRequisition.create({
      data: {
        requisitionNumber,
        buyerProfileId: ctx.buyerProfile.id,
        departmentId,
        requesterUserId: req.user!.id,
        title: data.title,
        notes: data.notes ?? null,
        shippingAddressId: data.shippingAddressId ?? null,
        deliveryAddressSnapshot: addressText,
        status,
        estimatedTotalInr,
        approvalStage: data.submitImmediately ? 1 : 0,
        items: { create: builtItems },
        ...(data.submitImmediately
          ? {
              approvalSteps: {
                create: needsTwoLevels
                  ? [
                      { entityType: "REQUISITION", level: 1, requiredRole: "APPROVER", status: "PENDING" },
                      { entityType: "REQUISITION", level: 2, requiredRole: "PROCUREMENT_ADMIN", status: "PENDING" },
                    ]
                  : [{ entityType: "REQUISITION", level: 1, requiredRole: "APPROVER", status: "PENDING" }],
              },
            }
          : {}),
      },
      include: {
        items: { include: { product: { select: { id: true, name: true } } } },
        approvalSteps: { orderBy: { level: "asc" } },
      },
    });

    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

router.post("/requisitions/:id/submit", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const ctx = await resolveProcurementContext(req.user!.id);
    if (!ctx || !canCreateRequests(ctx.procurementRole)) return res.status(403).json({ error: "Forbidden" });

    const reqRow = await prisma.purchaseRequisition.findFirst({
      where: { id: req.params.id, buyerProfileId: ctx.buyerProfile.id },
      include: { approvalSteps: true },
    });
    if (!reqRow) return res.status(404).json({ error: "Requisition not found" });
    if (reqRow.status !== "DRAFT") return res.status(400).json({ error: "Only DRAFT requisitions can be submitted." });

    const needsTwoLevels = reqRow.estimatedTotalInr >= 100000;
    const updated = await prisma.purchaseRequisition.update({
      where: { id: reqRow.id },
      data: {
        status: "PENDING_APPROVAL",
        approvalStage: 1,
        ...(reqRow.approvalSteps.length === 0
          ? {
              approvalSteps: {
                create: needsTwoLevels
                  ? [
                      { entityType: "REQUISITION", level: 1, requiredRole: "APPROVER", status: "PENDING" },
                      { entityType: "REQUISITION", level: 2, requiredRole: "PROCUREMENT_ADMIN", status: "PENDING" },
                    ]
                  : [{ entityType: "REQUISITION", level: 1, requiredRole: "APPROVER", status: "PENDING" }],
              },
            }
          : {}),
      },
      include: { approvalSteps: { orderBy: { level: "asc" } } },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.post("/requisitions/:id/decide", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const ctx = await resolveProcurementContext(req.user!.id);
    if (!ctx || !canApprove(ctx.procurementRole)) {
      return res.status(403).json({ error: "Only Company Approvers or Procurement Admins can approve requisitions." });
    }
    const schema = z.object({
      decision: z.enum(["APPROVED", "REJECTED"]),
      note: z.string().max(300).optional(),
    });
    const { decision, note } = schema.parse(req.body);

    const reqRow = await prisma.purchaseRequisition.findFirst({
      where: { id: req.params.id, buyerProfileId: ctx.buyerProfile.id },
      include: { approvalSteps: { orderBy: { level: "asc" } }, department: true },
    });
    if (!reqRow) return res.status(404).json({ error: "Requisition not found" });
    if (reqRow.status !== "PENDING_APPROVAL") {
      return res.status(400).json({ error: `Requisition is in ${reqRow.status} state, not PENDING_APPROVAL` });
    }
    // Requester cannot self-approve unless they are the solo company owner with no other approvers
    if (reqRow.requesterUserId === req.user!.id && !ctx.isOwner) {
      return res.status(403).json({ error: "Requesters cannot approve their own requisitions." });
    }
    if (decision === "APPROVED" && ctx.approvalLimitInr != null && reqRow.estimatedTotalInr > ctx.approvalLimitInr) {
      return res.status(403).json({
        error: `Requisition total (₹${reqRow.estimatedTotalInr}) exceeds your approval authority limit (₹${ctx.approvalLimitInr}).`,
      });
    }

    const currentStep = reqRow.approvalSteps.find((s) => s.status === "PENDING");
    if (!currentStep) return res.status(400).json({ error: "No pending approval steps remain." });
    if (currentStep.requiredRole === "PROCUREMENT_ADMIN" && ctx.procurementRole !== "PROCUREMENT_ADMIN") {
      return res.status(403).json({ error: "Final level approval requires a PROCUREMENT_ADMIN." });
    }

    if (decision === "REJECTED") {
      const rejected = await prisma.$transaction(async (tx) => {
        await tx.procurementApprovalStep.update({
          where: { id: currentStep.id },
          data: { status: "REJECTED", approverUserId: req.user!.id, note: note ?? null, decidedAt: new Date() },
        });
        return tx.purchaseRequisition.update({
          where: { id: reqRow.id },
          data: { status: "REJECTED", rejectedReason: note || "Rejected during approval review" },
          include: { approvalSteps: { orderBy: { level: "asc" } } },
        });
      });
      return res.json(rejected);
    }

    const nextPending = reqRow.approvalSteps.find((s) => s.level > currentStep.level && s.status === "PENDING");
    const updated = await prisma.$transaction(async (tx) => {
      await tx.procurementApprovalStep.update({
        where: { id: currentStep.id },
        data: { status: "APPROVED", approverUserId: req.user!.id, note: note ?? null, decidedAt: new Date() },
      });
      return tx.purchaseRequisition.update({
        where: { id: reqRow.id },
        data: {
          status: nextPending ? "PENDING_APPROVAL" : "APPROVED",
          approvalStage: nextPending ? nextPending.level : currentStep.level,
          approvedById: nextPending ? null : req.user!.id,
          approvedAt: nextPending ? null : new Date(),
        },
        include: { approvalSteps: { orderBy: { level: "asc" } } },
      });
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// Convert an APPROVED requisition into formal BuyerPurchaseOrder(s) grouped by seller
router.post("/requisitions/:id/convert-to-po", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const ctx = await resolveProcurementContext(req.user!.id);
    if (!ctx || !canCreateRequests(ctx.procurementRole)) return res.status(403).json({ error: "Forbidden" });

    const reqRow = await prisma.purchaseRequisition.findFirst({
      where: { id: req.params.id, buyerProfileId: ctx.buyerProfile.id },
      include: {
        department: true,
        items: { include: { product: true } },
      },
    });
    if (!reqRow) return res.status(404).json({ error: "Requisition not found" });
    if (reqRow.status !== "APPROVED") {
      return res.status(400).json({ error: "Only APPROVED requisitions can be converted to Purchase Orders." });
    }
    const existingPo = await prisma.buyerPurchaseOrder.findFirst({ where: { requisitionId: reqRow.id } });
    if (existingPo) {
      return res.status(409).json({
        error: `Duplicate PO blocked: Requisition ${reqRow.requisitionNumber} was already converted to PO ${existingPo.poNumber}.`,
        code: "DUPLICATE_PURCHASE_ORDER",
        existingPoNumber: existingPo.poNumber,
      });
    }

    // Group items by seller
    const bySeller = new Map<string, typeof reqRow.items>();
    for (const item of reqRow.items) {
      const list = bySeller.get(item.product.sellerId) || [];
      list.push(item);
      bySeller.set(item.product.sellerId, list);
    }

    const createdPos = await prisma.$transaction(async (tx) => {
      const pos = [];
      let seq = 1;
      for (const [sellerId, sellerItems] of bySeller.entries()) {
        const subtotal = sellerItems.reduce((s, it) => s + it.lineTotal, 0);
        const gstAmount = sellerItems.reduce((s, it) => {
          const rate = it.product.gstRatePercent ?? 18;
          return s + (it.lineTotal * rate) / 100;
        }, 0);
        const total = Math.round((subtotal + gstAmount) * 100) / 100;
        const poNumber = `PO-${Date.now().toString(36).toUpperCase()}-${seq++}`;
        const overDeptLimit = reqRow.department && total > reqRow.department.perOrderLimitInr;

        const po = await tx.buyerPurchaseOrder.create({
          data: {
            poNumber,
            buyerProfileId: ctx.buyerProfile.id,
            departmentId: reqRow.departmentId,
            requisitionId: reqRow.id,
            sellerId,
            createdByUserId: req.user!.id,
            shippingAddress: reqRow.deliveryAddressSnapshot || "Company Delivery Address",
            subtotalInr: Math.round(subtotal * 100) / 100,
            gstAmountInr: Math.round(gstAmount * 100) / 100,
            totalAmountInr: total,
            status: overDeptLimit ? "PENDING_APPROVAL" : "APPROVED",
            approvedAt: overDeptLimit ? null : new Date(),
            ...(overDeptLimit
              ? {
                  approvalSteps: {
                    create: [
                      {
                        entityType: "PURCHASE_ORDER",
                        level: 1,
                        requiredRole: "PROCUREMENT_ADMIN",
                        status: "PENDING",
                        note: `Exceeded department limit ₹${reqRow.department!.perOrderLimitInr}`,
                      },
                    ],
                  },
                }
              : {}),
            items: {
              create: sellerItems.map((it) => ({
                productId: it.productId,
                itemName: it.product.name,
                hsnCode: it.product.hsnCode,
                quantity: it.quantity,
                unitPriceInr: it.estimatedUnitPrice,
                gstRatePercent: it.product.gstRatePercent ?? 18,
                lineTotalInr: Math.round(it.lineTotal * (1 + (it.product.gstRatePercent ?? 18) / 100) * 100) / 100,
              })),
            },
          },
          include: { items: true, seller: { select: { id: true, companyName: true } } },
        });
        pos.push(po);
      }

      await tx.purchaseRequisition.update({
        where: { id: reqRow.id },
        data: { status: "CONVERTED_TO_PO" },
      });

      return pos;
    });

    res.status(201).json(createdPos);
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// PURCHASE ORDERS, APPROVALS, ISSUANCE & PDF GENERATION
// ============================================================================

router.get("/purchase-orders", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const ctx = await resolveProcurementContext(req.user!.id, true);
    if (!ctx) return res.status(404).json({ error: "Company profile unavailable" });
    const pos = await prisma.buyerPurchaseOrder.findMany({
      where: { buyerProfileId: ctx.buyerProfile.id },
      include: {
        seller: { select: { id: true, companyName: true, gstNo: true } },
        department: { select: { id: true, name: true, code: true } },
        items: true,
        approvalSteps: { orderBy: { level: "asc" } },
      },
      orderBy: { createdAt: "desc" },
    });
    res.json(pos);
  } catch (err) {
    next(err);
  }
});

router.post("/purchase-orders", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const ctx = await resolveProcurementContext(req.user!.id, true);
    if (!ctx || !canCreateRequests(ctx.procurementRole)) {
      return res.status(403).json({ error: "Insufficient procurement permissions to create Purchase Orders." });
    }
    const schema = z.object({
      sellerId: z.string().min(1),
      departmentId: z.string().optional(),
      shippingAddress: z.string().trim().min(5).max(400),
      paymentTerms: z.string().max(120).optional(),
      notes: z.string().max(500).optional(),
      items: z
        .array(
          z.object({
            productId: z.string().min(1),
            quantity: z.number().int().positive(),
          })
        )
        .min(1),
    });
    const data = schema.parse(req.body);
    const departmentId = data.departmentId ?? ctx.departmentId ?? null;

    const seller = await prisma.sellerProfile.findFirst({ where: { id: data.sellerId, status: "APPROVED" } });
    if (!seller) return res.status(404).json({ error: "Approved seller not found" });

    const products = await prisma.product.findMany({
      where: { id: { in: data.items.map((i) => i.productId) }, sellerId: seller.id },
    });
    const prodById = new Map(products.map((p) => [p.id, p]));

    const lineItems: Array<{
      productId: string;
      itemName: string;
      hsnCode: string | null;
      quantity: number;
      unitPriceInr: number;
      gstRatePercent: number;
      lineTotalInr: number;
      subtotalOnly: number;
      gstOnly: number;
    }> = [];

    for (const row of data.items) {
      const p = prodById.get(row.productId);
      if (!p) return res.status(400).json({ error: `Product ${row.productId} does not belong to seller` });
      const moqCheck = validateMoq({ productName: p.name, productMoq: p.moq, quantity: row.quantity });
      if (!moqCheck.ok) return res.status(400).json({ error: moqCheck.error });
      const { unitPrice } = await resolveEffectiveUnitPrice({
        prisma,
        product: p,
        buyerProfileId: ctx.buyerProfile.id,
        quantity: row.quantity,
      });
      const gstPct = p.gstRatePercent ?? 18;
      const sub = unitPrice * row.quantity;
      const gst = (sub * gstPct) / 100;
      lineItems.push({
        productId: p.id,
        itemName: p.name,
        hsnCode: p.hsnCode,
        quantity: row.quantity,
        unitPriceInr: unitPrice,
        gstRatePercent: gstPct,
        lineTotalInr: Math.round((sub + gst) * 100) / 100,
        subtotalOnly: sub,
        gstOnly: gst,
      });
    }

    const subtotalInr = Math.round(lineItems.reduce((s, l) => s + l.subtotalOnly, 0) * 100) / 100;
    const gstAmountInr = Math.round(lineItems.reduce((s, l) => s + l.gstOnly, 0) * 100) / 100;
    const totalAmountInr = Math.round((subtotalInr + gstAmountInr) * 100) / 100;

    // Prevent duplicate PO creation within 60 seconds for identical company/seller/amount
    const oneMinuteAgo = new Date(Date.now() - 60 * 1000);
    const recentDup = await prisma.buyerPurchaseOrder.findFirst({
      where: {
        buyerProfileId: ctx.buyerProfile.id,
        sellerId: seller.id,
        totalAmountInr,
        createdByUserId: req.user!.id,
        createdAt: { gte: oneMinuteAgo },
      },
    });
    if (recentDup) {
      return res.status(409).json({
        error: `Duplicate Purchase Order blocked: PO ${recentDup.poNumber} for ₹${totalAmountInr} was already created within the last minute.`,
        code: "DUPLICATE_PURCHASE_ORDER",
        existingPoId: recentDup.id,
      });
    }

    let needsApproval = totalAmountInr >= 50000 || !canApprove(ctx.procurementRole);
    if (!ctx.isOwner && ctx.approvalLimitInr != null && totalAmountInr > ctx.approvalLimitInr) {
      needsApproval = true;
    }
    if (departmentId) {
      const dept = await prisma.companyDepartment.findFirst({
        where: { id: departmentId, buyerProfileId: ctx.buyerProfile.id },
      });
      if (dept && totalAmountInr > dept.perOrderLimitInr) needsApproval = true;
    }

    const poNumber = `PO-${Date.now().toString(36).toUpperCase()}-${Math.floor(10 + Math.random() * 89)}`;
    const po = await prisma.buyerPurchaseOrder.create({
      data: {
        poNumber,
        buyerProfileId: ctx.buyerProfile.id,
        departmentId,
        sellerId: seller.id,
        createdByUserId: req.user!.id,
        shippingAddress: data.shippingAddress,
        paymentTerms: data.paymentTerms || "30 DAYS NET / ESCROW MILESTONES",
        notes: data.notes ?? null,
        subtotalInr,
        gstAmountInr,
        totalAmountInr,
        status: needsApproval ? "PENDING_APPROVAL" : "APPROVED",
        approvedAt: needsApproval ? null : new Date(),
        ...(needsApproval
          ? {
              approvalSteps: {
                create: [{ entityType: "PURCHASE_ORDER", level: 1, requiredRole: "APPROVER", status: "PENDING" }],
              },
            }
          : {}),
        items: {
          create: lineItems.map(({ subtotalOnly: _s, gstOnly: _g, ...rest }) => rest),
        },
      },
      include: { items: true, seller: { select: { id: true, companyName: true } }, approvalSteps: true },
    });

    res.status(201).json(po);
  } catch (err) {
    next(err);
  }
});

router.post("/purchase-orders/:id/decide", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const ctx = await resolveProcurementContext(req.user!.id);
    if (!ctx || !canApprove(ctx.procurementRole)) {
      return res.status(403).json({ error: "Only Approvers or Procurement Admins can approve Purchase Orders." });
    }
    const schema = z.object({
      decision: z.enum(["APPROVED", "REJECTED"]),
      note: z.string().max(300).optional(),
    });
    const { decision, note } = schema.parse(req.body);
    const po = await prisma.buyerPurchaseOrder.findFirst({
      where: { id: req.params.id, buyerProfileId: ctx.buyerProfile.id },
      include: { approvalSteps: { orderBy: { level: "asc" } } },
    });
    if (!po) return res.status(404).json({ error: "Purchase order not found" });
    if (po.status !== "PENDING_APPROVAL") return res.status(400).json({ error: "Purchase order is not awaiting approval" });
    if (decision === "APPROVED" && ctx.approvalLimitInr != null && po.totalAmountInr > ctx.approvalLimitInr) {
      return res.status(403).json({
        error: `PO amount ₹${po.totalAmountInr} exceeds your approval authority limit ₹${ctx.approvalLimitInr}.`,
      });
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.procurementApprovalStep.updateMany({
        where: { purchaseOrderId: po.id, status: "PENDING" },
        data: { status: decision, approverUserId: req.user!.id, note: note ?? null, decidedAt: new Date() },
      });
      return tx.buyerPurchaseOrder.update({
        where: { id: po.id },
        data: {
          status: decision,
          approvedAt: decision === "APPROVED" ? new Date() : null,
          rejectedReason: decision === "REJECTED" ? note || "Rejected" : null,
        },
      });
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.post("/purchase-orders/:id/issue", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const ctx = await resolveProcurementContext(req.user!.id);
    if (!ctx || !canApprove(ctx.procurementRole)) {
      return res.status(403).json({ error: "Only Approvers or Procurement Admins can issue Purchase Orders to suppliers." });
    }

    const po = await prisma.buyerPurchaseOrder.findFirst({
      where: { id: req.params.id, buyerProfileId: ctx.buyerProfile.id },
      include: { items: true, seller: true },
    });
    if (!po) return res.status(404).json({ error: "Purchase Order not found" });
    if (po.status !== "APPROVED") {
      return res.status(400).json({ error: "Purchase Order must be APPROVED before issuing to supplier." });
    }

    const issued = await prisma.$transaction(async (tx) => {
      const order = await tx.order.create({
        data: {
          buyerId: ctx.buyerProfile.userId,
          sellerId: po.sellerId,
          totalAmount: po.totalAmountInr,
          buyerGstin: ctx.buyerProfile.gstNo,
          status: "PLACED",
          paymentMethod: "ONLINE",
          paymentStatus: "po_issued_pending_payment",
          items: {
            create: po.items.map((it) => ({
              productId: it.productId,
              quantity: it.quantity,
              price: it.unitPriceInr,
              hsnCode: it.hsnCode,
              gstRatePercent: it.gstRatePercent,
            })),
          },
        },
      });
      return tx.buyerPurchaseOrder.update({
        where: { id: po.id },
        data: { status: "ISSUED", issuedAt: new Date(), orderId: order.id },
        include: { items: true, seller: { select: { id: true, companyName: true, userId: true } } },
      });
    });

    notify({
      userId: issued.seller.userId,
      type: "ORDER_STATUS",
      message: `Enterprise Purchase Order ${issued.poNumber} issued by ${ctx.buyerProfile.businessName} (₹${issued.totalAmountInr.toLocaleString("en-IN")}).`,
      link: "/dashboard/seller",
    }).catch(() => undefined);

    await auditLogger.log({
      action: "ADMIN_ACTION",
      severity: "INFO",
      actorId: req.user!.id,
      resource: "BuyerPurchaseOrder",
      resourceId: issued.id,
      status: "SUCCESS",
      details: { event: "B2B_PO_ISSUED", poNumber: issued.poNumber, totalAmountInr: issued.totalAmountInr },
    });

    res.json(issued);
  } catch (err) {
    next(err);
  }
});

router.get("/purchase-orders/:id/pdf", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const po = await prisma.buyerPurchaseOrder.findUnique({
      where: { id: req.params.id },
      include: {
        buyerProfile: true,
        department: true,
        seller: true,
        items: true,
      },
    });
    if (!po) return res.status(404).json({ error: "Purchase Order not found" });

    const ctx = await resolveProcurementContext(req.user!.id);
    const isAdmin = req.user!.role === "ADMIN" || req.user!.role === "SUPER_ADMIN" || req.user!.role === "PROCUREMENT_MANAGER";
    const isBuyerOrg = ctx && ctx.buyerProfile.id === po.buyerProfileId;
    const isSeller = po.seller.userId === req.user!.id;
    if (!isAdmin && !isBuyerOrg && !isSeller) {
      return res.status(403).json({ error: "Forbidden" });
    }

    const pdf = await renderPurchaseOrderPdf({
      poNumber: po.poNumber,
      status: po.status,
      issuedAt: po.issuedAt,
      createdAt: po.createdAt,
      paymentTerms: po.paymentTerms,
      shippingAddress: po.shippingAddress,
      notes: po.notes,
      buyerCompanyName: po.buyerProfile.businessName,
      buyerGstin: po.buyerProfile.gstNo,
      buyerAddress: po.buyerProfile.registeredAddress,
      departmentName: po.department?.name ?? null,
      sellerCompanyName: po.seller.companyName,
      sellerGstin: po.seller.gstNo,
      sellerAddress: po.seller.address,
      subtotalInr: po.subtotalInr,
      gstAmountInr: po.gstAmountInr,
      totalAmountInr: po.totalAmountInr,
      items: po.items,
    });

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${po.poNumber}.pdf"`);
    res.send(pdf);
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// RECURRING PROCUREMENT SCHEDULES (B2B)
// ============================================================================

router.get("/schedules", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const ctx = await resolveProcurementContext(req.user!.id, true);
    if (!ctx) return res.status(404).json({ error: "Company profile unavailable" });
    const schedules = await prisma.recurringProcurementSchedule.findMany({
      where: { buyerProfileId: ctx.buyerProfile.id },
      orderBy: { nextRunAt: "asc" },
    });
    res.json(schedules);
  } catch (err) {
    next(err);
  }
});

router.post("/schedules", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const ctx = await resolveProcurementContext(req.user!.id, true);
    if (!ctx || !canCreateRequests(ctx.procurementRole)) return res.status(403).json({ error: "Forbidden" });
    const schema = z.object({
      title: z.string().trim().min(2).max(120),
      departmentId: z.string().optional(),
      frequency: z.enum(["WEEKLY", "BIWEEKLY", "MONTHLY", "QUARTERLY"]).default("MONTHLY"),
      shippingAddress: z.string().trim().min(5).max(400),
      items: z
        .array(z.object({ productId: z.string().min(1), quantity: z.number().int().positive() }))
        .min(1),
    });
    const data = schema.parse(req.body);
    const created = await prisma.recurringProcurementSchedule.create({
      data: {
        buyerProfileId: ctx.buyerProfile.id,
        departmentId: data.departmentId ?? ctx.departmentId ?? null,
        title: data.title,
        frequency: data.frequency,
        nextRunAt: nextScheduleRunDate(new Date(), data.frequency),
        itemsJson: data.items as unknown as Prisma.InputJsonValue,
        shippingAddress: data.shippingAddress,
        createdByUserId: req.user!.id,
      },
    });
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

router.post("/schedules/:id/trigger", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const ctx = await resolveProcurementContext(req.user!.id);
    if (!ctx || !canCreateRequests(ctx.procurementRole)) return res.status(403).json({ error: "Forbidden" });
    const sched = await prisma.recurringProcurementSchedule.findFirst({
      where: { id: req.params.id, buyerProfileId: ctx.buyerProfile.id },
    });
    if (!sched) return res.status(404).json({ error: "Schedule not found" });

    const rawItems = Array.isArray(sched.itemsJson) ? (sched.itemsJson as Array<{ productId: string; quantity: number }>) : [];
    const products = await prisma.product.findMany({ where: { id: { in: rawItems.map((i) => i.productId) } } });
    const prodMap = new Map(products.map((p) => [p.id, p]));
    const items: Array<{ productId: string; quantity: number; estimatedUnitPrice: number; lineTotal: number }> = [];
    for (const r of rawItems) {
      const p = prodMap.get(r.productId);
      if (!p) continue;
      const qty = Math.max(r.quantity, p.moq ?? 1);
      const { unitPrice } = await resolveEffectiveUnitPrice({
        prisma,
        product: p,
        buyerProfileId: ctx.buyerProfile.id,
        quantity: qty,
      });
      items.push({
        productId: p.id,
        quantity: qty,
        estimatedUnitPrice: unitPrice,
        lineTotal: Math.round(unitPrice * qty * 100) / 100,
      });
    }
    const estTotal = Math.round(items.reduce((s, i) => s + i.lineTotal, 0) * 100) / 100;
    const requisitionNumber = `REQ-REC-${Date.now().toString(36).toUpperCase()}`;

    const createdReq = await prisma.$transaction(async (tx) => {
      await tx.recurringProcurementSchedule.update({
        where: { id: sched.id },
        data: { lastRunAt: new Date(), nextRunAt: nextScheduleRunDate(new Date(), sched.frequency) },
      });
      return tx.purchaseRequisition.create({
        data: {
          requisitionNumber,
          buyerProfileId: ctx.buyerProfile.id,
          departmentId: sched.departmentId,
          requesterUserId: req.user!.id,
          title: `[Scheduled] ${sched.title}`,
          deliveryAddressSnapshot: sched.shippingAddress,
          status: "PENDING_APPROVAL",
          estimatedTotalInr: estTotal,
          approvalStage: 1,
          items: { create: items },
          approvalSteps: {
            create: [{ entityType: "REQUISITION", level: 1, requiredRole: "APPROVER", status: "PENDING" }],
          },
        },
        include: { items: true, approvalSteps: true },
      });
    });

    res.status(201).json(createdReq);
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// NEGOTIATED ACCOUNT-SPECIFIC CONTRACT PRICING & EXPENDITURE REPORTS
// ============================================================================

router.get("/contract-prices", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    if (req.user!.role === "SELLER") {
      const seller = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
      if (!seller) return res.status(404).json({ error: "Seller profile not found" });
      const rows = await prisma.negotiatedContractPrice.findMany({
        where: { sellerId: seller.id },
        include: {
          buyerProfile: { select: { id: true, businessName: true, gstNo: true } },
          product: { select: { id: true, name: true, moq: true } },
        },
        orderBy: { createdAt: "desc" },
      });
      return res.json(rows);
    }

    const ctx = await resolveProcurementContext(req.user!.id, false);
    if (!ctx) return res.json([]);
    const rows = await prisma.negotiatedContractPrice.findMany({
      where: { buyerProfileId: ctx.buyerProfile.id, isActive: true },
      include: {
        seller: { select: { id: true, companyName: true } },
        product: { select: { id: true, name: true, moq: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.post("/contract-prices", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const seller = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!seller) return res.status(404).json({ error: "Seller profile not found" });
    const schema = z.object({
      buyerProfileId: z.string().min(1),
      productId: z.string().min(1),
      unitPriceInr: z.number().positive(),
      minQty: z.number().int().positive().default(1),
      validUntil: z.string().datetime().optional(),
    });
    const data = schema.parse(req.body);
    const product = await prisma.product.findFirst({ where: { id: data.productId, sellerId: seller.id } });
    if (!product) return res.status(403).json({ error: "Product does not belong to your store." });

    const created = await prisma.negotiatedContractPrice.upsert({
      where: {
        sellerId_buyerProfileId_productId_minQty: {
          sellerId: seller.id,
          buyerProfileId: data.buyerProfileId,
          productId: data.productId,
          minQty: data.minQty,
        },
      },
      update: {
        unitPriceInr: data.unitPriceInr,
        validUntil: data.validUntil ? new Date(data.validUntil) : null,
        isActive: true,
      },
      create: {
        sellerId: seller.id,
        buyerProfileId: data.buyerProfileId,
        productId: data.productId,
        unitPriceInr: data.unitPriceInr,
        minQty: data.minQty,
        validUntil: data.validUntil ? new Date(data.validUntil) : null,
      },
    });
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

router.get("/expenditure-report", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const ctx = await resolveProcurementContext(req.user!.id, true);
    if (!ctx) return res.status(404).json({ error: "Company profile unavailable" });

    const [orders, purchaseOrders] = await Promise.all([
      prisma.order.findMany({
        where: { buyerId: ctx.buyerProfile.userId, status: { not: "CANCELLED" } },
        include: {
          seller: { select: { id: true, companyName: true } },
          items: { include: { product: { include: { category: { select: { name: true } } } } } },
        },
      }),
      prisma.buyerPurchaseOrder.findMany({
        where: { buyerProfileId: ctx.buyerProfile.id, status: { not: "CANCELLED" } },
        include: {
          department: { select: { id: true, name: true, code: true, monthlyBudgetInr: true } },
          seller: { select: { id: true, companyName: true } },
        },
      }),
    ]);

    const monthlyMap = new Map<string, { orderSpendInr: number; poCommitInr: number }>();
    const categorySpend = new Map<string, number>();
    const sellerSpend = new Map<string, { sellerName: string; spendInr: number }>();

    for (const o of orders) {
      const m = o.createdAt.toISOString().slice(0, 7);
      const curr = monthlyMap.get(m) || { orderSpendInr: 0, poCommitInr: 0 };
      curr.orderSpendInr += o.totalAmount;
      monthlyMap.set(m, curr);
      const s = sellerSpend.get(o.sellerId) || { sellerName: o.seller.companyName, spendInr: 0 };
      s.spendInr += o.totalAmount;
      sellerSpend.set(o.sellerId, s);
      for (const it of o.items) {
        const catName = it.product.category?.name || "Uncategorized";
        categorySpend.set(catName, (categorySpend.get(catName) || 0) + it.price * it.quantity);
      }
    }

    const deptSpend = new Map<string, { departmentName: string; totalInr: number; count: number }>();
    for (const po of purchaseOrders) {
      const m = po.createdAt.toISOString().slice(0, 7);
      const curr = monthlyMap.get(m) || { orderSpendInr: 0, poCommitInr: 0 };
      curr.poCommitInr += po.totalAmountInr;
      monthlyMap.set(m, curr);
      const dKey = po.departmentId || "UNASSIGNED";
      const dEntry = deptSpend.get(dKey) || {
        departmentName: po.department?.name || "Unassigned",
        totalInr: 0,
        count: 0,
      };
      dEntry.totalInr += po.totalAmountInr;
      dEntry.count += 1;
      deptSpend.set(dKey, dEntry);
    }

    res.json({
      companyName: ctx.buyerProfile.businessName,
      totalHistoricalOrderSpendInr: Math.round(orders.reduce((s, o) => s + o.totalAmount, 0) * 100) / 100,
      totalPoCommittedInr: Math.round(purchaseOrders.reduce((s, p) => s + p.totalAmountInr, 0) * 100) / 100,
      poCount: purchaseOrders.length,
      orderCount: orders.length,
      monthlyBreakdown: Array.from(monthlyMap.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([month, v]) => ({
          month,
          orderSpendInr: Math.round(v.orderSpendInr * 100) / 100,
          poCommitInr: Math.round(v.poCommitInr * 100) / 100,
        })),
      byDepartment: Array.from(deptSpend.values()),
      byCategory: Array.from(categorySpend.entries()).map(([categoryName, spendInr]) => ({
        categoryName,
        spendInr: Math.round(spendInr * 100) / 100,
      })),
      bySupplier: Array.from(sellerSpend.values()).sort((a, b) => b.spendInr - a.spendInr),
    });
  } catch (err) {
    next(err);
  }
});

export default router;
