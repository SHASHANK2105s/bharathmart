import { Router } from "express";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { auditLogger } from "../services/auditLogger.service";
import {
  ALL_V6_PERMISSIONS,
  DEFAULT_ROLE_DEFINITIONS,
  STAFF_OPERATIONAL_ROLES,
  getStaticPermissionsForRole,
  requirePermission,
} from "../utils/rbac";

const router = Router();
router.use(requireAuth);

async function ensureDefaultRoleDefinitions() {
  for (const def of DEFAULT_ROLE_DEFINITIONS) {
    await prisma.roleDefinition.upsert({
      where: { roleKey: def.roleKey },
      update: {},
      create: {
        roleKey: def.roleKey,
        displayName: def.displayName,
        description: def.description,
        permissions: def.permissions,
        isSystem: true,
      },
    });
  }
}

router.get("/me/permissions", async (req: AuthedRequest, res, next) => {
  try {
    const roleDef = await prisma.roleDefinition.findUnique({ where: { roleKey: req.user!.role } });
    const emp = await prisma.internalEmployee.findUnique({ where: { userId: req.user!.id } });
    const merged = Array.from(
      new Set([
        ...getStaticPermissionsForRole(req.user!.role),
        ...(roleDef?.permissions || []),
        ...(emp?.permissions || []),
      ])
    );
    res.json({
      role: req.user!.role,
      permissions: emp && (!emp.isActive || emp.suspendedAt) ? [] : merged,
      employeeSuspended: Boolean(emp && (!emp.isActive || emp.suspendedAt)),
      department: emp?.department ?? null,
      teamName: emp?.teamName ?? null,
      approvalLimitInr: emp?.approvalLimitInr ?? null,
    });
  } catch (err) {
    next(err);
  }
});

router.get("/roles", requireRole("ADMIN", "SUPER_ADMIN"), requirePermission("workforce.view"), async (_req, res, next) => {
  try {
    await ensureDefaultRoleDefinitions();
    const roles = await prisma.roleDefinition.findMany({ orderBy: [{ isSystem: "desc" }, { roleKey: "asc" }] });
    res.json({ roles, availablePermissions: ALL_V6_PERMISSIONS });
  } catch (err) {
    next(err);
  }
});

router.post("/roles", requireRole("SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        roleKey: z
          .string()
          .trim()
          .min(3)
          .max(40)
          .regex(/^[A-Z0-9_]+$/, "Role key must be UPPER_SNAKE_CASE"),
        displayName: z.string().trim().min(2).max(80),
        description: z.string().trim().max(300).optional(),
        permissions: z.array(z.string()).default([]),
      })
      .parse(req.body);

    const existing = await prisma.roleDefinition.findUnique({ where: { roleKey: body.roleKey } });
    if (existing) return res.status(409).json({ error: `Role definition ${body.roleKey} already exists.` });

    const created = await prisma.roleDefinition.create({
      data: {
        roleKey: body.roleKey,
        displayName: body.displayName,
        description: body.description ?? null,
        permissions: body.permissions,
        isSystem: false,
        createdById: req.user!.id,
      },
    });

    await prisma.permissionChangeLog.create({
      data: {
        targetType: "ROLE",
        targetId: created.id,
        actorId: req.user!.id,
        newValue: { roleKey: created.roleKey, permissions: created.permissions } as Prisma.InputJsonValue,
        reason: "Created role definition",
      },
    });

    await auditLogger.log({
      action: "ROLE_CHANGED",
      severity: "WARNING",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: `RoleDefinition:${created.roleKey}`,
      status: "SUCCESS",
      details: { permissions: created.permissions },
    });

    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

router.put("/roles/:roleKey/permissions", requireRole("SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        permissions: z.array(z.string()),
        reason: z.string().trim().min(3).max(300),
      })
      .parse(req.body);

    const roleKey = req.params.roleKey.toUpperCase();
    const existing = await prisma.roleDefinition.findUnique({ where: { roleKey } });
    if (!existing) return res.status(404).json({ error: "Role definition not found" });

    // Separation of duties guard: never strip SUPER_ADMIN of workforce.roles.manage
    if (roleKey === "SUPER_ADMIN" && !body.permissions.includes("workforce.roles.manage")) {
      return res.status(400).json({ error: "Cannot remove workforce.roles.manage from SUPER_ADMIN." });
    }

    const updated = await prisma.roleDefinition.update({
      where: { roleKey },
      data: { permissions: body.permissions },
    });

    await prisma.permissionChangeLog.create({
      data: {
        targetType: "ROLE",
        targetId: updated.id,
        actorId: req.user!.id,
        previousValue: { permissions: existing.permissions } as Prisma.InputJsonValue,
        newValue: { permissions: updated.permissions } as Prisma.InputJsonValue,
        reason: body.reason,
      },
    });

    await auditLogger.log({
      action: "ROLE_CHANGED",
      severity: "WARNING",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: `RoleDefinition:${roleKey}`,
      status: "SUCCESS",
      details: { reason: body.reason, permissionsCount: body.permissions.length },
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.get("/employees", requireRole("ADMIN", "SUPER_ADMIN"), requirePermission("workforce.view"), async (req, res, next) => {
  try {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const department = typeof req.query.department === "string" && req.query.department !== "ALL" ? req.query.department : undefined;
    const role = typeof req.query.role === "string" && req.query.role !== "ALL" ? req.query.role : undefined;

    const [staffUsers, profiles, sessions] = await Promise.all([
      prisma.user.findMany({
        where: {
          role: { in: STAFF_OPERATIONAL_ROLES as any },
          deletedAt: null,
          ...(role ? { role: role as any } : {}),
          ...(q
            ? {
                OR: [
                  { name: { contains: q, mode: "insensitive" } },
                  { email: { contains: q, mode: "insensitive" } },
                ],
              }
            : {}),
        },
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          role: true,
          isBanned: true,
          isVerified: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.internalEmployee.findMany({
        where: department ? { department } : undefined,
      }),
      prisma.refreshToken.groupBy({
        by: ["userId"],
        where: { revokedAt: null, expiresAt: { gt: new Date() } },
        _count: { _all: true },
      }),
    ]);

    const empMap = new Map(profiles.map((p) => [p.userId, p]));
    const sessionMap = new Map(sessions.map((s) => [s.userId, s._count._all]));

    const items = staffUsers
      .map((u) => {
        const profile = empMap.get(u.id) || null;
        if (department && profile?.department !== department) return null;
        return {
          user: u,
          employeeProfile: profile,
          activeSessionsCount: sessionMap.get(u.id) || 0,
        };
      })
      .filter(Boolean);

    res.json({ employees: items, roles: STAFF_OPERATIONAL_ROLES });
  } catch (err) {
    next(err);
  }
});

router.post("/employees/onboard", requireRole("SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        name: z.string().trim().min(2).max(100),
        email: z.string().trim().email().toLowerCase(),
        password: z.string().min(8),
        role: z.enum(STAFF_OPERATIONAL_ROLES as [string, ...string[]]),
        department: z.string().trim().min(2).max(60),
        teamName: z.string().trim().max(80).optional(),
        title: z.string().trim().min(2).max(100),
        approvalLimitInr: z.number().min(0).default(50000),
        permissions: z.array(z.string()).default([]),
      })
      .parse(req.body);

    const existing = await prisma.user.findUnique({ where: { email: body.email } });
    if (existing) {
      return res.status(409).json({ error: "A user with this email already exists." });
    }

    const passwordHash = await bcrypt.hash(body.password, 10);
    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name: body.name,
          email: body.email,
          passwordHash,
          role: body.role as any,
          isVerified: true,
        },
        select: { id: true, name: true, email: true, role: true },
      });
      const employee = await tx.internalEmployee.create({
        data: {
          userId: user.id,
          department: body.department,
          teamName: body.teamName ?? null,
          title: body.title,
          approvalLimitInr: body.approvalLimitInr,
          permissions: body.permissions,
          workQueues: [body.department],
          isActive: true,
        },
      });
      return { user, employee };
    });

    await prisma.permissionChangeLog.create({
      data: {
        targetType: "EMPLOYEE",
        targetId: created.user.id,
        actorId: req.user!.id,
        newValue: { role: body.role, department: body.department, permissions: body.permissions } as Prisma.InputJsonValue,
        reason: "Employee onboarded",
      },
    });

    await auditLogger.log({
      action: "ROLE_CHANGED",
      severity: "WARNING",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: `User:${created.user.id}`,
      status: "SUCCESS",
      details: { event: "EMPLOYEE_ONBOARDED", email: body.email, role: body.role, department: body.department },
    });

    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

router.patch("/employees/:userId", requireRole("SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        role: z.enum(STAFF_OPERATIONAL_ROLES as [string, ...string[]]).optional(),
        department: z.string().trim().min(2).max(60).optional(),
        teamName: z.string().trim().max(80).nullable().optional(),
        title: z.string().trim().min(2).max(100).optional(),
        approvalLimitInr: z.number().min(0).optional(),
        permissions: z.array(z.string()).optional(),
        reason: z.string().trim().min(3).max(300),
      })
      .parse(req.body);

    if (req.params.userId === req.user!.id && body.role && body.role !== req.user!.role) {
      return res.status(400).json({ error: "Cannot mutate your own role." });
    }

    const target = await prisma.user.findUnique({ where: { id: req.params.userId } });
    if (!target) return res.status(404).json({ error: "Employee user not found" });

    const prevEmp = await prisma.internalEmployee.findUnique({ where: { userId: target.id } });

    const result = await prisma.$transaction(async (tx) => {
      const updatedUser = body.role
        ? await tx.user.update({
            where: { id: target.id },
            data: { role: body.role as any },
            select: { id: true, name: true, email: true, role: true },
          })
        : { id: target.id, name: target.name, email: target.email, role: target.role };

      const updatedEmp = await tx.internalEmployee.upsert({
        where: { userId: target.id },
        update: {
          ...(body.department ? { department: body.department } : {}),
          ...(body.teamName !== undefined ? { teamName: body.teamName } : {}),
          ...(body.title ? { title: body.title } : {}),
          ...(body.approvalLimitInr !== undefined ? { approvalLimitInr: body.approvalLimitInr } : {}),
          ...(body.permissions !== undefined ? { permissions: body.permissions } : {}),
        },
        create: {
          userId: target.id,
          department: body.department || "OPERATIONS",
          teamName: body.teamName ?? null,
          title: body.title || "Operations Specialist",
          approvalLimitInr: body.approvalLimitInr ?? 50000,
          permissions: body.permissions ?? [],
          workQueues: [body.department || "OPERATIONS"],
          isActive: true,
        },
      });
      return { user: updatedUser, employee: updatedEmp };
    });

    await prisma.permissionChangeLog.create({
      data: {
        targetType: "EMPLOYEE",
        targetId: target.id,
        actorId: req.user!.id,
        previousValue: { role: target.role, department: prevEmp?.department, permissions: prevEmp?.permissions || [] } as Prisma.InputJsonValue,
        newValue: { role: result.user.role, department: result.employee.department, permissions: result.employee.permissions } as Prisma.InputJsonValue,
        reason: body.reason,
      },
    });

    await auditLogger.log({
      action: "ROLE_CHANGED",
      severity: "WARNING",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: `User:${target.id}`,
      status: "SUCCESS",
      details: { reason: body.reason, role: result.user.role, department: result.employee.department },
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post("/employees/:userId/suspend", requireRole("SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    if (req.params.userId === req.user!.id) {
      return res.status(400).json({ error: "Cannot suspend your own account." });
    }
    const { suspend, reason } = z
      .object({
        suspend: z.boolean(),
        reason: z.string().trim().min(3).max(300),
      })
      .parse(req.body);

    const target = await prisma.user.findUnique({ where: { id: req.params.userId } });
    if (!target) return res.status(404).json({ error: "User not found" });

    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: target.id }, data: { isBanned: suspend } });
      await tx.internalEmployee.upsert({
        where: { userId: target.id },
        update: {
          isActive: !suspend,
          suspendedAt: suspend ? new Date() : null,
          suspensionReason: suspend ? reason : null,
        },
        create: {
          userId: target.id,
          department: "OPERATIONS",
          title: "Staff Member",
          isActive: !suspend,
          suspendedAt: suspend ? new Date() : null,
          suspensionReason: suspend ? reason : null,
        },
      });
      if (suspend) {
        await tx.refreshToken.updateMany({
          where: { userId: target.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
    });

    await auditLogger.log({
      action: "USER_SUSPENDED",
      severity: suspend ? "CRITICAL" : "INFO",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: `User:${target.id}`,
      status: "SUCCESS",
      details: { suspend, reason, email: target.email },
    });

    res.json({ userId: target.id, suspended: suspend, reason });
  } catch (err) {
    next(err);
  }
});

router.post("/employees/:userId/revoke-sessions", requireRole("SUPER_ADMIN", "SECURITY_OFFICER"), async (req: AuthedRequest, res, next) => {
  try {
    const result = await prisma.refreshToken.updateMany({
      where: { userId: req.params.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    await auditLogger.log({
      action: "SECURITY_ALERT",
      severity: "WARNING",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: `UserSessions:${req.params.userId}`,
      status: "SUCCESS",
      details: { revokedCount: result.count },
    });

    res.json({ userId: req.params.userId, revokedCount: result.count });
  } catch (err) {
    next(err);
  }
});

router.get("/employees/:userId/activity", requireRole("ADMIN", "SUPER_ADMIN"), requirePermission("workforce.view"), async (req, res, next) => {
  try {
    const [audits, logins, permLogs] = await Promise.all([
      prisma.adminAuditLog.findMany({
        where: { actorId: req.params.userId },
        orderBy: { createdAt: "desc" },
        take: 40,
      }),
      prisma.loginHistory.findMany({
        where: { userId: req.params.userId },
        orderBy: { createdAt: "desc" },
        take: 25,
      }),
      prisma.permissionChangeLog.findMany({
        where: { targetId: req.params.userId },
        orderBy: { createdAt: "desc" },
        take: 25,
      }),
    ]);
    res.json({ audits, logins, permissionChanges: permLogs });
  } catch (err) {
    next(err);
  }
});

router.get("/audit-history", requireRole("ADMIN", "SUPER_ADMIN"), requirePermission("workforce.view"), async (_req, res, next) => {
  try {
    const logs = await prisma.permissionChangeLog.findMany({
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    res.json(logs);
  } catch (err) {
    next(err);
  }
});

export default router;
