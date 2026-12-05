import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { encryptSecret, decryptSecret } from "../utils/encryption";
import {
  buildOtpAuthUri,
  generateRecoveryCodes,
  generateTotpCode,
  generateTotpSecret,
  hashRecoveryCode,
  verifyTotpCode,
} from "../utils/totp";
import { hashRefreshToken } from "../utils/jwt";
import { auditLogger } from "../services/auditLogger.service";

const router = Router();

// ============================================================================
// USER ACTIVE SESSIONS & LOGIN HISTORY
// ============================================================================

router.get("/sessions", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const currentHash = req.headers["x-refresh-token"]
      ? hashRefreshToken(String(req.headers["x-refresh-token"]))
      : null;

    const sessions = await prisma.refreshToken.findMany({
      where: {
        userId: req.user!.id,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: {
        id: true,
        ipAddress: true,
        deviceLabel: true,
        userAgent: true,
        lastUsedAt: true,
        createdAt: true,
        expiresAt: true,
        tokenHash: true,
      },
      orderBy: { lastUsedAt: "desc" },
    });

    res.json(
      sessions.map(({ tokenHash, ...rest }) => ({
        ...rest,
        isCurrent: Boolean(currentHash && currentHash === tokenHash),
      }))
    );
  } catch (err) {
    next(err);
  }
});

router.delete("/sessions/:id", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const result = await prisma.refreshToken.updateMany({
      where: { id: req.params.id, userId: req.user!.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (result.count === 0) return res.status(404).json({ error: "Active session not found" });
    res.json({ revoked: true, sessionId: req.params.id });
  } catch (err) {
    next(err);
  }
});

router.delete("/sessions", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const keepRefreshToken = typeof req.body?.keepRefreshToken === "string" ? req.body.keepRefreshToken : null;
    const keepHash = keepRefreshToken ? hashRefreshToken(keepRefreshToken) : null;
    const result = await prisma.refreshToken.updateMany({
      where: {
        userId: req.user!.id,
        revokedAt: null,
        ...(keepHash ? { tokenHash: { not: keepHash } } : {}),
      },
      data: { revokedAt: new Date() },
    });
    res.json({ revokedCount: result.count });
  } catch (err) {
    next(err);
  }
});

router.get("/login-history", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const history = await prisma.loginHistory.findMany({
      where: { userId: req.user!.id },
      select: {
        id: true,
        ipAddress: true,
        deviceLabel: true,
        authMethod: true,
        success: true,
        isSuspicious: true,
        failureReason: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
      take: 40,
    });
    res.json(history);
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// MFA / TOTP SETUP, VERIFY & DISABLE
// ============================================================================

router.get("/mfa/status", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const cfg = await prisma.userMfaConfig.findUnique({ where: { userId: req.user!.id } });
    res.json({
      isEnabled: Boolean(cfg?.isEnabled),
      verifiedAt: cfg?.verifiedAt ?? null,
      remainingRecoveryCodes: cfg?.recoveryCodeHashes?.length ?? 0,
      enforcedReason: cfg?.enforcedReason ?? null,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/mfa/setup", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: { id: true, email: true, role: true },
    });
    if (!user) return res.status(404).json({ error: "User not found" });

    const secretBase32 = generateTotpSecret();
    const encrypted = encryptSecret(secretBase32);
    const { plain: recoveryCodes, hashes } = generateRecoveryCodes(8);

    await prisma.userMfaConfig.upsert({
      where: { userId: user.id },
      update: {
        totpSecretEnc: encrypted,
        recoveryCodeHashes: hashes,
        isEnabled: false,
      },
      create: {
        userId: user.id,
        totpSecretEnc: encrypted,
        recoveryCodeHashes: hashes,
        isEnabled: false,
      },
    });

    res.json({
      manualSecret: secretBase32,
      otpauthUri: buildOtpAuthUri(user.email, secretBase32, "BharathMart"),
      recoveryCodes,
      // For local dev verification only (never expose current code in production)
      ...(process.env.NODE_ENV !== "production" ? { devPreviewCode: generateTotpCode(secretBase32) } : {}),
    });
  } catch (err) {
    next(err);
  }
});

router.post("/mfa/enable", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const schema = z.object({ code: z.string().trim().min(6).max(12) });
    const { code } = schema.parse(req.body);
    const cfg = await prisma.userMfaConfig.findUnique({ where: { userId: req.user!.id } });
    if (!cfg) return res.status(400).json({ error: "Run MFA setup first." });

    const secret = decryptSecret(cfg.totpSecretEnc);
    if (!verifyTotpCode(secret, code)) {
      return res.status(400).json({ error: "Invalid 6-digit authenticator code." });
    }

    const updated = await prisma.userMfaConfig.update({
      where: { userId: req.user!.id },
      data: { isEnabled: true, verifiedAt: new Date() },
    });

    await auditLogger.log({
      action: "SECURITY_ALERT",
      severity: "INFO",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: "UserMfaConfig",
      resourceId: updated.id,
      status: "SUCCESS",
      details: { event: "USER_MFA_ENABLED" },
    });

    res.json({ isEnabled: true, verifiedAt: updated.verifiedAt });
  } catch (err) {
    next(err);
  }
});

router.post("/mfa/disable", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const schema = z.object({ code: z.string().trim().min(6).max(20) });
    const { code } = schema.parse(req.body);
    const cfg = await prisma.userMfaConfig.findUnique({ where: { userId: req.user!.id } });
    if (!cfg || !cfg.isEnabled) return res.status(400).json({ error: "MFA is not currently enabled." });

    const secret = decryptSecret(cfg.totpSecretEnc);
    const validTotp = verifyTotpCode(secret, code);
    const validRecovery = cfg.recoveryCodeHashes.includes(hashRecoveryCode(code));
    if (!validTotp && !validRecovery) {
      return res.status(401).json({ error: "Invalid authenticator or recovery code." });
    }

    await prisma.userMfaConfig.update({
      where: { userId: req.user!.id },
      data: { isEnabled: false },
    });
    res.json({ isEnabled: false });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// ADMIN DATA RETENTION POLICY ENGINE
// ============================================================================

const DEFAULT_RETENTION_RULES = [
  { entityKey: "EXPIRED_REFRESH_TOKENS", retentionDays: 30, action: "PURGE" },
  { entityKey: "LOGIN_HISTORY", retentionDays: 180, action: "PURGE" },
  { entityKey: "SEARCH_HISTORY", retentionDays: 365, action: "PURGE" },
  { entityKey: "NOTIFICATION_READ", retentionDays: 90, action: "PURGE" },
  { entityKey: "SECURITY_EVENTS", retentionDays: 365, action: "ARCHIVE" },
];

router.get("/retention-rules", requireAuth, requireRole("ADMIN"), async (_req, res, next) => {
  try {
    let rules = await prisma.dataRetentionRule.findMany({ orderBy: { entityKey: "asc" } });
    if (rules.length === 0) {
      for (const r of DEFAULT_RETENTION_RULES) {
        await prisma.dataRetentionRule.upsert({
          where: { entityKey: r.entityKey },
          update: {},
          create: r,
        });
      }
      rules = await prisma.dataRetentionRule.findMany({ orderBy: { entityKey: "asc" } });
    }
    res.json(rules);
  } catch (err) {
    next(err);
  }
});

router.put("/retention-rules/:entityKey", requireAuth, requireRole("ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const schema = z.object({
      retentionDays: z.number().int().min(7).max(3650),
      action: z.enum(["PURGE", "ANONYMIZE", "ARCHIVE"]),
      isEnabled: z.boolean(),
    });
    const data = schema.parse(req.body);
    const updated = await prisma.dataRetentionRule.upsert({
      where: { entityKey: req.params.entityKey },
      update: { ...data, updatedById: req.user!.id },
      create: { entityKey: req.params.entityKey, ...data, updatedById: req.user!.id },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.post("/retention-rules/run", requireAuth, requireRole("SUPER_ADMIN", "ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const dryRun = Boolean(req.body?.dryRun);
    const rules = await prisma.dataRetentionRule.findMany({ where: { isEnabled: true } });
    const summary: Array<{ entityKey: string; cutoffDate: string; count: number; executed: boolean }> = [];

    for (const rule of rules) {
      const cutoff = new Date(Date.now() - rule.retentionDays * 24 * 3600 * 1000);
      let count = 0;

      if (rule.entityKey === "EXPIRED_REFRESH_TOKENS") {
        const where = { OR: [{ expiresAt: { lt: cutoff } }, { revokedAt: { lt: cutoff } }] };
        if (dryRun) count = await prisma.refreshToken.count({ where });
        else count = (await prisma.refreshToken.deleteMany({ where })).count;
      } else if (rule.entityKey === "LOGIN_HISTORY") {
        const where = { createdAt: { lt: cutoff } };
        if (dryRun) count = await prisma.loginHistory.count({ where });
        else count = (await prisma.loginHistory.deleteMany({ where })).count;
      } else if (rule.entityKey === "SEARCH_HISTORY") {
        const where = { createdAt: { lt: cutoff } };
        if (dryRun) count = await prisma.searchHistory.count({ where });
        else count = (await prisma.searchHistory.deleteMany({ where })).count;
      } else if (rule.entityKey === "NOTIFICATION_READ") {
        const where = { readAt: { not: null }, createdAt: { lt: cutoff } };
        if (dryRun) count = await prisma.notification.count({ where });
        else count = (await prisma.notification.deleteMany({ where })).count;
      } else if (rule.entityKey === "SECURITY_EVENTS") {
        const where = { status: { in: ["DISMISSED", "ACTIONED"] }, createdAt: { lt: cutoff } };
        if (dryRun) count = await prisma.securityEventLog.count({ where });
        else count = (await prisma.securityEventLog.deleteMany({ where })).count;
      }

      if (!dryRun) {
        await prisma.dataRetentionRule.update({
          where: { id: rule.id },
          data: { lastRunAt: new Date(), lastAffectedCount: count },
        });
      }

      summary.push({
        entityKey: rule.entityKey,
        cutoffDate: cutoff.toISOString(),
        count,
        executed: !dryRun,
      });
    }

    await auditLogger.log({
      action: "CONFIG_CHANGED",
      severity: "INFO",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: "DataRetentionRule",
      status: "SUCCESS",
      details: { dryRun, summary },
    });

    res.json({ dryRun, summary });
  } catch (err) {
    next(err);
  }
});

export default router;
