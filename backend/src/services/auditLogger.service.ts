import crypto from "crypto";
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
   * Log an enterprise security or operational event
   */
  public async log(entry: Omit<AuditLogEntry, "id" | "timestamp">): Promise<AuditLogEntry> {
    const fullEntry: AuditLogEntry = {
      id: `AUD-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
      timestamp: new Date().toISOString(),
      ...entry,
    };

    // Keep circular in-memory buffer
    this.inMemoryLogs.unshift(fullEntry);
    if (this.inMemoryLogs.length > this.maxInMemory) {
      this.inMemoryLogs.pop();
    }

    // Persist to Redis list if available
    try {
      if (redis && redis.status === "ready") {
        await redis.lpush(this.redisKey, JSON.stringify(fullEntry));
        await redis.ltrim(this.redisKey, 0, this.maxInMemory - 1);
      }
    } catch (err) {
      // Non-fatal, audit log in memory remains valid
    }

    // Standardized console reporting for critical/warning events
    if (fullEntry.severity === "CRITICAL" || fullEntry.severity === "WARNING") {
      // eslint-disable-next-line no-console
      console.warn(`[AUDIT:${fullEntry.severity}] ${fullEntry.action} by ${fullEntry.actorEmail || fullEntry.ipAddress || "anonymous"}: ${JSON.stringify(fullEntry.details || {})}`);
    }

    return fullEntry;
  }

  /**
   * Query audit logs with pagination and filters
   */
  public async query(filters?: {
    action?: string;
    severity?: string;
    actorEmail?: string;
    status?: string;
    limit?: number;
    offset?: number;
  }): Promise<{ total: number; logs: AuditLogEntry[] }> {
    let list = this.inMemoryLogs;

    // If memory is empty and Redis exists, hydrate from Redis
    if (list.length === 0 && redis && redis.status === "ready") {
      try {
        const raw = await redis.lrange(this.redisKey, 0, 999);
        list = raw.map((item) => JSON.parse(item));
        this.inMemoryLogs = list;
      } catch {
        // Fall back to empty
      }
    }

    let filtered = list;

    if (filters?.action) {
      filtered = filtered.filter((l) => l.action.toLowerCase() === filters.action?.toLowerCase());
    }
    if (filters?.severity) {
      filtered = filtered.filter((l) => l.severity === filters.severity);
    }
    if (filters?.actorEmail) {
      filtered = filtered.filter((l) => l.actorEmail?.toLowerCase().includes(filters.actorEmail!.toLowerCase()));
    }
    if (filters?.status) {
      filtered = filtered.filter((l) => l.status === filters.status);
    }

    const total = filtered.length;
    const offset = filters?.offset || 0;
    const limit = filters?.limit || 50;
    const paginated = filtered.slice(offset, offset + limit);

    return { total, logs: paginated };
  }
}

export const auditLogger = new AuditLoggerService();
