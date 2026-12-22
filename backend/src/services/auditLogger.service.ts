import crypto from "crypto";
import { prisma } from "../lib/prisma";
import { redis } from "../lib/redis";

export type AuditAction =
  | "AUTH_LOGIN"
  | "AUTH_LOGOUT"
  | "AUTH_FAILED"
  | "ROLE_CHANGED"
  | "USER_SUSPENDED"
  | "PASSWORD_RESET"
  | "ADMIN_ACTION"
  | "PAYMENT_PROCESSED"
  | "SELLER_PAYOUT_PROCESSED"
  | "REFUND_ISSUED"
  | "TENDER_PUBLISHED"
  | "EXPORT_REGISTERED"
  | "PROPOSAL_GENERATED"
  | "PUBLIC_CONTACT_SUBMITTED"
  | "CAREER_APPLICATION_SUBMITTED"
  | "SECURITY_ALERT"
  | "MAINTENANCE_TOGGLED"
  | "CONFIG_CHANGED";

export type AuditSeverity = "INFO" | "WARNING" | "CRITICAL";

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  action: AuditAction;
  severity: AuditSeverity;
  actorId?: string;
  actorEmail?: string;
  actorRole?: string;
  resource?: string;
  resourceId?: string;
  ipAddress?: string;
  userAgent?: string;
  details?: Record<string, any>;
  status: "SUCCESS" | "FAILURE";
}

class AuditLoggerService {
  private inMemoryLogs: AuditLogEntry[] = [];
  private readonly maxInMemory = 1000;
  private readonly redisKey = "technomart:audit:logs";

  /**
   * Log an enterprise security or operational event to memory, Redis, and PostgreSQL AdminAuditLog
   */
  public async log(entry: Omit<AuditLogEntry, "id" | "timestamp">): Promise<AuditLogEntry> {
    const fullEntry: AuditLogEntry = {
      id: `AUD-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
      timestamp: new Date().toISOString(),
      ...entry,
    };

    this.inMemoryLogs.unshift(fullEntry);
    if (this.inMemoryLogs.length > this.maxInMemory) {
      this.inMemoryLogs.pop();
    }

    // Durable PostgreSQL persistence
    try {
      await prisma.adminAuditLog.create({
        data: {
          action: entry.action,
          severity: entry.severity,
          actorId: entry.actorId ?? null,
          actorEmail: entry.actorEmail ?? null,
          actorRole: entry.actorRole ?? null,
          resource: entry.resource || entry.resourceId || "Platform",
          status: entry.status,
          ipAddress: entry.ipAddress ?? null,
          userAgent: entry.userAgent ?? null,
          details: entry.details ? (entry.details as any) : undefined,
        },
      });
    } catch {
      // Non-fatal in unit tests where DB isn't mounted
    }

    try {
      if (redis && redis.status === "ready") {
        await redis.lpush(this.redisKey, JSON.stringify(fullEntry));
        await redis.ltrim(this.redisKey, 0, this.maxInMemory - 1);
      }
    } catch {
      // Non-fatal
    }

    if (fullEntry.severity === "CRITICAL" || fullEntry.severity === "WARNING") {
      // eslint-disable-next-line no-console
      console.warn(
        `[AUDIT:${fullEntry.severity}] ${fullEntry.action} by ${fullEntry.actorEmail || fullEntry.ipAddress || "anonymous"}: ${JSON.stringify(
          fullEntry.details || {}
        )}`
      );
    }

    return fullEntry;
  }

  /**
   * Query audit logs from durable Postgres (falling back to in-memory/Redis)
   */
  public async query(filters?: {
    action?: string;
    severity?: string;
    actorEmail?: string;
    status?: string;
    limit?: number;
    offset?: number;
  }): Promise<{ total: number; logs: AuditLogEntry[] }> {
    const take = Math.min(filters?.limit || 50, 200);
    const skip = filters?.offset || 0;

    try {
      const where: any = {};
      if (filters?.action) where.action = filters.action;
      if (filters?.severity) where.severity = filters.severity;
      if (filters?.actorEmail) where.actorEmail = { contains: filters.actorEmail, mode: "insensitive" };
      if (filters?.status) where.status = filters.status;

      const [total, dbRows] = await Promise.all([
        prisma.adminAuditLog.count({ where }),
        prisma.adminAuditLog.findMany({
          where,
          orderBy: { createdAt: "desc" },
          take,
          skip,
        }),
      ]);

      if (dbRows.length > 0 || total > 0) {
        return {
          total,
          logs: dbRows.map((r) => ({
            id: r.id,
            timestamp: r.createdAt.toISOString(),
            action: r.action as AuditAction,
            severity: r.severity as AuditSeverity,
            actorId: r.actorId ?? undefined,
            actorEmail: r.actorEmail ?? undefined,
            actorRole: r.actorRole ?? undefined,
            resource: r.resource,
            status: r.status as "SUCCESS" | "FAILURE",
            ipAddress: r.ipAddress ?? undefined,
            userAgent: r.userAgent ?? undefined,
            details: (r.details as Record<string, any>) ?? undefined,
          })),
        };
      }
    } catch {
      // Fallback to in-memory / Redis when DB isn't reachable
    }

    let list = this.inMemoryLogs;
    if (list.length === 0 && redis && redis.status === "ready") {
      try {
        const raw = await redis.lrange(this.redisKey, 0, 999);
        list = raw.map((item) => JSON.parse(item));
        this.inMemoryLogs = list;
      } catch {
        // empty
      }
    }

    if (filters?.action) list = list.filter((l) => l.action === filters.action);
    if (filters?.severity) list = list.filter((l) => l.severity === filters.severity);
    if (filters?.actorEmail) {
      const q = filters.actorEmail.toLowerCase();
      list = list.filter((l) => (l.actorEmail || "").toLowerCase().includes(q));
    }
    if (filters?.status) list = list.filter((l) => l.status === filters.status);

    return {
      total: list.length,
      logs: list.slice(skip, skip + take),
    };
  }
}

export const auditLogger = new AuditLoggerService();
