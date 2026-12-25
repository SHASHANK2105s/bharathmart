import { Router, Request, Response, NextFunction } from "express";
import crypto from "crypto";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { optimizedQuery, invalidateCacheKey } from "../lib/dbOptimizer";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { isCrmSyncEnabled, syncServiceTicketToCrm } from "../utils/crmBridge";

const router = Router();

// All industrial portal actions require verified authentication
router.use(requireAuth);

// ============================================================================
// 1. CLIENT & PLANT OPERATIONS PORTAL API
// ============================================================================

const telemetrySchema = z.object({
  oee: z.coerce.number().min(0).max(100).optional(),
  availability: z.coerce.number().min(0).max(100).optional(),
  performance: z.coerce.number().min(0).max(100).optional(),
  quality: z.coerce.number().min(0).max(100).optional(),
  speedBpm: z.coerce.number().min(0).max(10000).optional(),
  motorTempC: z.coerce.number().min(-50).max(300).optional(),
  vibrationRms: z.coerce.number().min(0).max(200).optional(),
  pneumaticPressureBar: z.coerce.number().min(0).max(50).optional(),
  status: z.enum(["RUNNING", "IDLE", "MAINTENANCE", "FAULT", "OFFLINE"]).optional(),
  cyclesDelta: z.coerce.number().int().min(0).max(1000000).optional(),
});

// GET /api/portal/client/overview — Client machines, plant OEE average, active status
router.get(
  "/client/overview",
  requireRole("CLIENT", "ENGINEER", "ADMIN", "SUPER_ADMIN"),
  async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const isPrivileged = (req.user!.role === "ADMIN" || req.user!.role === "SUPER_ADMIN") || req.user!.role === "ENGINEER";
      const cacheKey = isPrivileged ? "portal:client:overview:all" : `portal:client:overview:${req.user!.id}`;

      const data = await optimizedQuery(cacheKey, 15, async () => {
        const machines = await prisma.commissionedMachine.findMany({
          where: isPrivileged ? undefined : { clientId: req.user!.id },
          orderBy: { currentOee: "desc" },
          take: 100,
          include: {
            documents: { take: 5 },
            serviceTickets: { take: 3, orderBy: { loggedAt: "desc" } },
          },
        });

        const totalOee = machines.reduce((acc, m) => acc + m.currentOee, 0);
        const avgOee = machines.length ? Number((totalOee / machines.length).toFixed(1)) : 0;
        const runningCount = machines.filter((m) => m.operatingStatus === "RUNNING").length;

        return {
          aggregateOee: avgOee,
          totalMachines: machines.length,
          runningMachines: runningCount,
          machines: machines.map((m) => ({
            ...m,
            totalCycles: m.totalCycles.toString(),
          })),
        };
      });

      return res.json(data);
    } catch (error) {
      return next(error);
    }
  }
);

// GET /api/portal/client/machine/:id/telemetry — Time-series telemetry points
router.get(
  "/client/machine/:id/telemetry",
  requireRole("CLIENT", "ENGINEER", "ADMIN", "SUPER_ADMIN"),
  async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params;
      const machine = await prisma.commissionedMachine.findUnique({
        where: { id },
        select: { id: true, clientId: true },
      });
      if (!machine) return res.status(404).json({ error: "Machine not found" });

      if (req.user!.role === "CLIENT" && machine.clientId !== req.user!.id) {
        return res.status(403).json({ error: "Forbidden: not your commissioned machine" });
      }

      const logs = await optimizedQuery(`portal:client:telemetry:${id}`, 10, async () => {
        return prisma.machineTelemetryLog.findMany({
          where: { machineId: id },
          orderBy: { timestamp: "asc" },
          take: 48,
        });
      });

      return res.json({ machineId: id, logs });
    } catch (error) {
      return next(error);
    }
  }
);

// POST /api/portal/client/machine/:id/telemetry — Ingest IoT sensor telemetry
router.post(
  "/client/machine/:id/telemetry",
  requireRole("ENGINEER", "ADMIN", "SUPER_ADMIN"),
  async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params;
      const machine = await prisma.commissionedMachine.findUnique({
        where: { id },
        select: { id: true, clientId: true },
      });
      if (!machine) return res.status(404).json({ error: "Machine not found" });

      const data = telemetrySchema.parse(req.body);
      const log = await prisma.machineTelemetryLog.create({
        data: {
          machineId: id,
          oee: data.oee ?? 90.0,
          availability: data.availability ?? 95.0,
          performance: data.performance ?? 95.0,
          quality: data.quality ?? 98.0,
          speedBpm: data.speedBpm ?? 100.0,
          motorTempC: data.motorTempC ?? 50.0,
          vibrationRms: data.vibrationRms ?? 1.5,
          pneumaticPressureBar: data.pneumaticPressureBar ?? 6.0,
          status: data.status ?? "RUNNING",
          cyclesDelta: data.cyclesDelta ?? 0,
        },
      });

      await prisma.commissionedMachine.update({
        where: { id },
        data: {
          currentOee: data.oee,
          currentAvailability: data.availability,
          currentPerformance: data.performance,
          currentQuality: data.quality,
          lineSpeed: data.speedBpm,
          motorTempC: data.motorTempC,
          vibrationRms: data.vibrationRms,
          pneumaticPressureBar: data.pneumaticPressureBar,
          operatingStatus: data.status,
          totalCycles: data.cyclesDelta ? { increment: BigInt(data.cyclesDelta) } : undefined,
        },
      });

      await Promise.all([
        invalidateCacheKey(`portal:client:telemetry:${id}`),
        invalidateCacheKey("portal:client:overview:all"),
        invalidateCacheKey(`portal:client:overview:${machine.clientId}`),
      ]);

      return res.status(201).json({ success: true, log });
    } catch (error) {
      return next(error);
    }
  }
);

// GET /api/portal/client/documents — Engineering vault documents scoped to client ownership
router.get(
  "/client/documents",
  requireRole("CLIENT", "ENGINEER", "ADMIN", "SUPER_ADMIN"),
  async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const isPrivileged = (req.user!.role === "ADMIN" || req.user!.role === "SUPER_ADMIN") || req.user!.role === "ENGINEER";
      const documents = await prisma.engineeringDocument.findMany({
        where: isPrivileged
          ? undefined
          : {
              machine: { clientId: req.user!.id },
            },
        orderBy: { uploadedAt: "desc" },
        take: 100,
      });

      return res.json({ documents });
    } catch (error) {
      return next(error);
    }
  }
);

// ============================================================================
// 2. FIELD ENGINEERING & AMC DESK API
// ============================================================================

const createTicketSchema = z.object({
  title: z.string().trim().min(3).max(200),
  issueDescription: z.string().trim().min(5).max(2000),
  plantLocation: z.string().trim().min(2).max(200),
  contactPerson: z.string().trim().min(2).max(120),
  contactPhone: z.string().trim().min(6).max(25),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).default("MEDIUM"),
  ticketType: z.enum(["BREAKDOWN", "PREVENTIVE", "INSTALLATION", "CALIBRATION", "AMC", "SPARES_INSTALL"]).default("BREAKDOWN"),
  machineId: z.string().trim().optional().nullable(),
  clientId: z.string().trim().optional(),
});

const updateTicketSchema = z.object({
  status: z.enum(["LOGGED", "OPEN", "DISPATCHED", "IN_PROGRESS", "RESOLVED", "CLOSED"]),
  assignedEngineer: z.string().trim().max(120).optional(),
  assignedEngineerPhone: z.string().trim().max(25).optional(),
  actionTaken: z.string().trim().max(2000).optional(),
  rootCause: z.string().trim().max(1000).optional(),
  downtimeMinutes: z.coerce.number().int().min(0).max(500000).optional(),
});

// GET /api/portal/service/tickets — Service breakdown tickets & PM schedules
router.get(
  "/service/tickets",
  requireRole("CLIENT", "ENGINEER", "AGENT", "ADMIN", "SUPER_ADMIN"),
  async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const isStaff = (req.user!.role === "ADMIN" || req.user!.role === "SUPER_ADMIN") || req.user!.role === "ENGINEER" || req.user!.role === "AGENT";
      const status = typeof req.query.status === "string" ? req.query.status : undefined;
      const priority = typeof req.query.priority === "string" ? req.query.priority : undefined;

      const where: any = {};
      if (status) where.status = status;
      if (priority) where.priority = priority;
      if (!isStaff) where.clientId = req.user!.id;

      const [tickets, pmSchedules] = await Promise.all([
        prisma.serviceTicket.findMany({
          where,
          orderBy: { loggedAt: "desc" },
          take: 100,
          include: {
            client: { select: { name: true, email: true, phone: true } },
            machine: { select: { serialNumber: true, modelNumber: true, machineName: true } },
          },
        }),
        prisma.preventiveMaintenanceSchedule.findMany({
          where: isStaff ? undefined : { machine: { clientId: req.user!.id } },
          orderBy: { nextDueDate: "asc" },
          take: 100,
          include: {
            machine: { select: { serialNumber: true, machineName: true } },
          },
        }),
      ]);

      return res.json({ tickets, pmSchedules });
    } catch (error) {
      return next(error);
    }
  }
);

// POST /api/portal/service/ticket/create — Log new breakdown ticket
router.post(
  "/service/ticket/create",
  requireRole("BUYER", "SELLER", "CLIENT", "ENGINEER", "AGENT", "ADMIN", "SUPER_ADMIN"),
  async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const data = createTicketSchema.parse(req.body);
      const isPrivileged = (req.user!.role === "ADMIN" || req.user!.role === "SUPER_ADMIN") || req.user!.role === "ENGINEER";
      const finalClientId = isPrivileged && data.clientId ? data.clientId : req.user!.id;

      if (data.machineId) {
        const machine = await prisma.commissionedMachine.findUnique({
          where: { id: data.machineId },
          select: { id: true, clientId: true },
        });
        if (!machine) return res.status(404).json({ error: "Referenced machine not found" });
        if (!isPrivileged && machine.clientId !== req.user!.id) {
          return res.status(403).json({ error: "Cannot create service ticket for another client's machine" });
        }
      }

      const uniqueSuffix = crypto.randomBytes(3).toString("hex").toUpperCase();
      const ticketNumber = `SRV-${new Date().getFullYear()}-${uniqueSuffix}`;

      const ticket = await prisma.serviceTicket.create({
        data: {
          ticketNumber,
          clientId: finalClientId,
          machineId: data.machineId || null,
          title: data.title,
          issueDescription: data.issueDescription,
          plantLocation: data.plantLocation,
          contactPerson: data.contactPerson,
          contactPhone: data.contactPhone,
          priority: data.priority,
          ticketType: data.ticketType,
          status: "LOGGED",
        },
      });

      await invalidateCacheKey("portal:client:overview:all");
      await invalidateCacheKey(`portal:client:overview:${finalClientId}`);

      if (isCrmSyncEnabled()) {
        void (async () => {
          const clientUser = await prisma.user
            .findUnique({ where: { id: finalClientId }, select: { email: true } })
            .catch(() => null);
          await syncServiceTicketToCrm({
            id: ticket.id,
            ticketNumber: ticket.ticketNumber,
            title: ticket.title,
            issueDescription: ticket.issueDescription,
            plantLocation: ticket.plantLocation,
            contactPerson: ticket.contactPerson,
            contactPhone: ticket.contactPhone,
            priority: ticket.priority,
            ticketType: ticket.ticketType,
            clientEmail: clientUser?.email ?? null,
          });
        })();
      }

      return res.status(201).json({ success: true, ticket });
    } catch (error) {
      return next(error);
    }
  }
);

// PATCH /api/portal/service/ticket/:id/status — Update ticket status & engineer dispatch
router.patch(
  "/service/ticket/:id/status",
  requireRole("ENGINEER", "AGENT", "ADMIN", "SUPER_ADMIN"),
  async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params;
      if (req.user!.role === "AGENT") {
        const ap = await prisma.agentProfile.findUnique({ where: { userId: req.user!.id }, select: { status: true } });
        if (!ap || ap.status !== "APPROVED") {
          return res.status(403).json({ error: "Agent approval required before modifying service tickets" });
        }
      }
      const data = updateTicketSchema.parse(req.body);
      const existingTicket = await prisma.serviceTicket.findUnique({
        where: { id },
        select: { id: true, assignedEngineer: true },
      });
      if (!existingTicket) return res.status(404).json({ error: "Service ticket not found" });
      if (req.user!.role === "AGENT" && existingTicket.assignedEngineer) {
        const agentUser = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { name: true } });
        if (agentUser && existingTicket.assignedEngineer !== agentUser.name) {
          return res.status(403).json({ error: "Service ticket is assigned to another engineer" });
        }
      }

      const updateData: any = { status: data.status };
      if (data.assignedEngineer !== undefined) updateData.assignedEngineer = data.assignedEngineer;
      if (data.assignedEngineerPhone !== undefined) updateData.assignedEngineerPhone = data.assignedEngineerPhone;
      if (data.actionTaken !== undefined) updateData.actionTaken = data.actionTaken;
      if (data.rootCause !== undefined) updateData.rootCause = data.rootCause;
      if (data.downtimeMinutes !== undefined) updateData.downtimeMinutes = data.downtimeMinutes;
      if (data.status === "DISPATCHED") updateData.dispatchedAt = new Date();
      if (data.status === "RESOLVED") updateData.resolvedAt = new Date();
      if (data.status === "CLOSED") updateData.closedAt = new Date();

      const ticket = await prisma.serviceTicket.update({
        where: { id },
        data: updateData,
      });

      return res.json({ success: true, ticket });
    } catch (error) {
      return next(error);
    }
  }
);

// ============================================================================
// 3. OEM COMPONENT SUPPLIER HUB API
// ============================================================================

const bidSchema = z.object({
  tenderId: z.string().min(1),
  bidPricePerUnit: z.coerce.number().positive(),
  totalBidAmount: z.coerce.number().positive(),
  leadTimeDays: z.coerce.number().int().min(1).max(365),
  notes: z.string().trim().max(1000).optional(),
  mtcSampleUrl: z.string().trim().max(1000).optional(),
});

const createTenderSchema = z.object({
  title: z.string().trim().min(3).max(200),
  category: z.string().trim().min(2).max(100).default("STAINLESS_STEEL"),
  specifications: z.string().trim().min(5).max(3000),
  quantityRequired: z.coerce.number().int().positive(),
  unit: z.string().trim().min(1).max(30).default("SETS"),
  targetPrice: z.coerce.number().positive().optional().nullable(),
  currency: z.string().trim().min(3).max(10).default("INR"),
  deliveryLocation: z.string().trim().min(2).max(200).default("BharathMart Industrial Hub"),
  deadline: z.string().datetime().optional(),
  mtcRequired: z.boolean().default(true),
});

// GET /api/portal/supplier/tenders — Active procurement tenders & scoped supplier purchase orders
router.get(
  "/supplier/tenders",
  requireRole("SUPPLIER", "ADMIN", "SUPER_ADMIN"),
  async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const isAdmin = (req.user!.role === "ADMIN" || req.user!.role === "SUPER_ADMIN");
      const [tenders, purchaseOrders] = await Promise.all([
        prisma.supplierTender.findMany({
          orderBy: { deadline: "asc" },
          take: 100,
          include: {
            bids: {
              where: isAdmin ? undefined : { supplierId: req.user!.id },
              take: 10,
            },
            purchaseOrders: {
              where: isAdmin ? undefined : { supplierId: req.user!.id },
              take: 10,
            },
          },
        }),
        prisma.supplierPurchaseOrder.findMany({
          where: isAdmin ? undefined : { supplierId: req.user!.id },
          orderBy: { createdAt: "desc" },
          take: 100,
          include: {
            supplier: { select: { name: true, email: true } },
          },
        }),
      ]);

      return res.json({ tenders, purchaseOrders });
    } catch (error) {
      return next(error);
    }
  }
);

// POST /api/portal/supplier/bid — Submit vendor bid authenticated as caller
router.post(
  "/supplier/bid",
  requireRole("SUPPLIER", "ADMIN", "SUPER_ADMIN"),
  async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const data = bidSchema.parse(req.body);
      const tender = await prisma.supplierTender.findUnique({ where: { id: data.tenderId } });
      if (!tender) return res.status(404).json({ error: "Tender not found" });

      const bid = await prisma.supplierBid.create({
        data: {
          tenderId: data.tenderId,
          supplierId: req.user!.id,
          bidPricePerUnit: data.bidPricePerUnit,
          totalBidAmount: data.totalBidAmount,
          leadTimeDays: data.leadTimeDays,
          notes: data.notes || "ISO compliant batch. MTC available upon delivery.",
          mtcSampleUrl: data.mtcSampleUrl || null,
        },
      });

      await invalidateCacheKey("portal:supplier:tenders");

      return res.status(201).json({ success: true, bid });
    } catch (error) {
      return next(error);
    }
  }
);

// POST /api/portal/supplier/tender/create — Publish procurement tender (ADMIN only)
router.post(
  "/supplier/tender/create",
  requireRole("ADMIN", "SUPER_ADMIN"),
  async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const data = createTenderSchema.parse(req.body);
      const uniqueSuffix = crypto.randomBytes(3).toString("hex").toUpperCase();
      const tenderNumber = `TND-${new Date().getFullYear()}-${uniqueSuffix}`;

      const tender = await prisma.supplierTender.create({
        data: {
          tenderNumber,
          title: data.title,
          category: data.category,
          specifications: data.specifications,
          quantityRequired: data.quantityRequired,
          unit: data.unit,
          targetPrice: data.targetPrice ?? null,
          currency: data.currency,
          deliveryLocation: data.deliveryLocation,
          deadline: data.deadline ? new Date(data.deadline) : new Date(Date.now() + 14 * 24 * 3600 * 1000),
          mtcRequired: data.mtcRequired,
        },
      });

      await invalidateCacheKey("portal:supplier:tenders");
      return res.status(201).json({ success: true, tender });
    } catch (error) {
      return next(error);
    }
  }
);

// ============================================================================
// 4. FACTORY ACCEPTANCE TESTING (FAT) HUB API
// ============================================================================

const fatChecklistUpdateSchema = z.object({
  status: z.enum(["PENDING", "PASSED", "FAILED", "NA"]),
  actualValue: z.string().trim().max(200).optional().nullable(),
  comments: z.string().trim().max(1000).optional().nullable(),
});

// GET /api/portal/fat/sessions — Pre-dispatch testing sessions & checklist
router.get(
  "/fat/sessions",
  requireRole("ENGINEER", "CLIENT", "AGENT", "ADMIN"),
  async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const isStaff = (req.user!.role === "ADMIN" || req.user!.role === "SUPER_ADMIN") || req.user!.role === "ENGINEER" || req.user!.role === "AGENT";
      const sessions = await prisma.fatSession.findMany({
        where: isStaff
          ? undefined
          : {
              machine: { clientId: req.user!.id },
            },
        orderBy: { scheduledDate: "asc" },
        take: 100,
        include: {
          checklist: true,
          machine: { select: { serialNumber: true, machineName: true } },
        },
      });

      return res.json({ sessions });
    } catch (error) {
      return next(error);
    }
  }
);

// PATCH /api/portal/fat/checklist/:id — Update checklist point (Engineer / Agent / Admin only)
router.patch(
  "/fat/checklist/:id",
  requireRole("ENGINEER", "AGENT", "ADMIN", "SUPER_ADMIN"),
  async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params;
      if (req.user!.role === "AGENT") {
        const ap = await prisma.agentProfile.findUnique({ where: { userId: req.user!.id }, select: { status: true } });
        if (!ap || ap.status !== "APPROVED") {
          return res.status(403).json({ error: "Agent approval required before modifying FAT checklists" });
        }
      }
      const existingItem = await prisma.fatChecklistItem.findUnique({
        where: { id },
        include: { session: { select: { leadInspector: true } } },
      });
      if (!existingItem) return res.status(404).json({ error: "FAT checklist item not found" });
      if (req.user!.role === "AGENT" && existingItem.session?.leadInspector) {
        const agentUser = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { name: true } });
        if (agentUser && existingItem.session.leadInspector !== agentUser.name) {
          return res.status(403).json({ error: "FAT checklist belongs to another assigned lead inspector" });
        }
      }
      const data = fatChecklistUpdateSchema.parse(req.body);

      const item = await prisma.fatChecklistItem.update({
        where: { id },
        data: {
          status: data.status,
          actualValue: data.actualValue ?? undefined,
          comments: data.comments ?? undefined,
          verifiedAt: new Date(),
        },
      });

      await invalidateCacheKey("portal:fat:sessions");

      return res.json({ success: true, item });
    } catch (error) {
      return next(error);
    }
  }
);

// ============================================================================
// 5. GLOBAL DISTRIBUTOR & EXPORT PARTNER GATEWAY API
// ============================================================================

const consignmentCreateSchema = z.object({
  distributorId: z.string().trim().optional(),
  destinationCountry: z.string().trim().min(2).max(100),
  destinationPort: z.string().trim().min(2).max(100),
  machinesSummary: z.string().trim().min(3).max(1000),
  totalValueUsd: z.coerce.number().positive(),
  containerType: z.enum(["20FT_STD", "40FT_STD", "40FT_HC", "LCL", "AIR"]).default("40FT_HC"),
  lcNumber: z.string().trim().max(80).optional().nullable(),
});

// GET /api/portal/distributor/consignments — International shipments & LC pipeline
router.get(
  "/distributor/consignments",
  requireRole("DISTRIBUTOR", "ADMIN", "SUPER_ADMIN"),
  async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const isAdmin = (req.user!.role === "ADMIN" || req.user!.role === "SUPER_ADMIN");
      const consignments = await prisma.exportConsignment.findMany({
        where: isAdmin ? undefined : { distributorId: req.user!.id },
        orderBy: { createdAt: "desc" },
        take: 100,
        include: {
          distributor: { select: { name: true, email: true } },
        },
      });

      const pipelineUsd = consignments.reduce((acc, c) => acc + c.totalValueUsd, 0);

      return res.json({
        pipelineUsd: Number(pipelineUsd.toFixed(2)),
        totalShipments: consignments.length,
        consignments,
      });
    } catch (error) {
      return next(error);
    }
  }
);

// POST /api/portal/distributor/consignment/create — Register international export project
router.post(
  "/distributor/consignment/create",
  requireRole("DISTRIBUTOR", "ADMIN", "SUPER_ADMIN"),
  async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const data = consignmentCreateSchema.parse(req.body);
      const isAdmin = (req.user!.role === "ADMIN" || req.user!.role === "SUPER_ADMIN");
      const finalDistributorId = isAdmin && data.distributorId ? data.distributorId : req.user!.id;

      const uniqueSuffix = crypto.randomBytes(3).toString("hex").toUpperCase();
      const consignmentNumber = `EXP-${new Date().getFullYear()}-${uniqueSuffix}`;

      const consignment = await prisma.exportConsignment.create({
        data: {
          consignmentNumber,
          distributorId: finalDistributorId,
          destinationCountry: data.destinationCountry,
          destinationPort: data.destinationPort,
          machinesSummary: data.machinesSummary,
          totalValueUsd: data.totalValueUsd,
          containerType: data.containerType,
          lcNumber: data.lcNumber || null,
          status: "MANUFACTURING",
        },
      });

      await invalidateCacheKey("portal:distributor:consignments");
      return res.status(201).json({ success: true, consignment });
    } catch (error) {
      return next(error);
    }
  }
);

export default router;
