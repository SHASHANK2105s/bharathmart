import crypto from "crypto";
import { execFile } from "child_process";
import fs from "fs/promises";
import path from "path";
import { promisify } from "util";
import { prisma } from "../lib/prisma";
import { raiseOperationalAlert } from "./observability.service";

const execFileAsync = promisify(execFile);

const BACKUP_DIR = path.join(__dirname, "../../backups");

async function findPgBinary(binName: "pg_dump" | "psql"): Promise<string | null> {
  const ext = process.platform === "win32" ? ".exe" : "";
  const candidates = [
    binName,
    ...(process.platform === "win32"
      ? [
          `C:\\Program Files\\PostgreSQL\\18\\bin\\${binName}${ext}`,
          `C:\\Program Files\\PostgreSQL\\17\\bin\\${binName}${ext}`,
          `C:\\Program Files\\PostgreSQL\\16\\bin\\${binName}${ext}`,
          `C:\\Program Files\\PostgreSQL\\15\\bin\\${binName}${ext}`,
        ]
      : [`/usr/bin/${binName}`, `/usr/local/bin/${binName}`]),
  ];

  for (const c of candidates) {
    if (c === binName) {
      try {
        await execFileAsync(c, ["--version"]);
        return c;
      } catch {
        continue;
      }
    }
    try {
      await fs.access(c);
      return c;
    } catch {
      continue;
    }
  }
  return null;
}

function parsePgUrl(dbUrl: string) {
  const u = new URL(dbUrl);
  return {
    host: u.hostname,
    port: u.port || "5432",
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: u.pathname.replace(/^\//, ""),
  };
}

export async function createDatabaseBackup(params: {
  backupType?: "FULL_DB" | "CONFIG_SNAPSHOT" | "SCHEMA_ONLY";
  retentionDays?: number;
  triggeredById?: string;
}) {
  const backupType = params.backupType || "FULL_DB";
  const retentionDays = Math.max(1, Math.min(90, params.retentionDays || 14));
  const retentionUntil = new Date(Date.now() + retentionDays * 24 * 60 * 60 * 1000);
  await fs.mkdir(BACKUP_DIR, { recursive: true });

  const ts = new Date().toISOString().replace(/[:.]/g, "-");

  if (backupType === "CONFIG_SNAPSHOT") {
    const filePath = path.join(BACKUP_DIR, `bharathmart_config_${ts}.json`);
    const [platformConfig, workflows, alertRules, quotas] = await Promise.all([
      prisma.platformConfig.findMany(),
      prisma.workflowDefinition.findMany(),
      prisma.alertRule.findMany(),
      prisma.usageQuotaConfig.findMany(),
    ]);
    const payload = JSON.stringify(
      {
        capturedAt: new Date().toISOString(),
        platformConfig,
        workflows,
        alertRules,
        quotas,
      },
      null,
      2,
    );
    await fs.writeFile(filePath, payload, "utf8");
    const sha256 = crypto.createHash("sha256").update(payload).digest("hex");
    const sizeBytes = Buffer.byteLength(payload, "utf8");

    return prisma.backupSnapshot.create({
      data: {
        backupType,
        filePath,
        sizeBytes,
        sha256,
        status: "COMPLETED",
        retentionUntil,
        triggeredById: params.triggeredById ?? null,
      },
    });
  }

  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) {
    throw new Error("DATABASE_URL is not configured");
  }

  const pgDump = await findPgBinary("pg_dump");
  if (!pgDump) {
    const errMsg = "pg_dump binary not found on host; cannot produce real database dump";
    const failed = await prisma.backupSnapshot.create({
      data: {
        backupType,
        filePath: "",
        sizeBytes: 0,
        sha256: "",
        status: "FAILED",
        retentionUntil,
        triggeredById: params.triggeredById ?? null,
        errorMessage: errMsg,
      },
    });
    await raiseOperationalAlert({
      alertKey: "DR_BACKUP_FAILED",
      category: "DATABASE",
      severity: "CRITICAL",
      title: "Database Backup Failed",
      description: errMsg,
      entityType: "BackupSnapshot",
      entityId: failed.id,
      drillDownPath: "/admin?tab=backups",
    });
    throw new Error(errMsg);
  }

  const pg = parsePgUrl(dbUrl);
  const filePath = path.join(BACKUP_DIR, `bharathmart_${backupType.toLowerCase()}_${ts}.sql`);
  const args = [
    "-h",
    pg.host,
    "-p",
    pg.port,
    "-U",
    pg.user,
    "-F",
    "p",
    ...(backupType === "SCHEMA_ONLY" ? ["--schema-only"] : []),
    "-f",
    filePath,
    pg.database,
  ];

  try {
    await execFileAsync(pgDump, args, {
      env: { ...process.env, PGPASSWORD: pg.password },
      timeout: 120_000,
    });

    const buf = await fs.readFile(filePath);
    const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
    await fs.writeFile(`${filePath}.sha256`, sha256, "utf8");

    return await prisma.backupSnapshot.create({
      data: {
        backupType,
        filePath,
        sizeBytes: buf.length,
        sha256,
        status: "COMPLETED",
        retentionUntil,
        triggeredById: params.triggeredById ?? null,
      },
    });
  } catch (err: any) {
    const msg = err?.message || String(err);
    const failed = await prisma.backupSnapshot.create({
      data: {
        backupType,
        filePath,
        sizeBytes: 0,
        sha256: "",
        status: "FAILED",
        retentionUntil,
        triggeredById: params.triggeredById ?? null,
        errorMessage: msg.slice(0, 1000),
      },
    });
    await raiseOperationalAlert({
      alertKey: "DR_BACKUP_FAILED",
      category: "DATABASE",
      severity: "CRITICAL",
      title: "Database Backup Failed",
      description: msg.slice(0, 300),
      entityType: "BackupSnapshot",
      entityId: failed.id,
      drillDownPath: "/admin?tab=backups",
    });
    throw err;
  }
}

/**
 * Verifies backup integrity (SHA-256) AND performs a real non-destructive
 * restoration test into an isolated temporary PostgreSQL database (never touching production).
 */
export async function testBackupRestoration(snapshotId: string) {
  const snap = await prisma.backupSnapshot.findUnique({ where: { id: snapshotId } });
  if (!snap) throw new Error("Backup snapshot not found");
  if (!snap.filePath) throw new Error("Snapshot has no artifact file");

  const buf = await fs.readFile(snap.filePath);
  const actualHash = crypto.createHash("sha256").update(buf).digest("hex");
  if (actualHash !== snap.sha256) {
    const updated = await prisma.backupSnapshot.update({
      where: { id: snap.id },
      data: {
        status: "FAILED",
        restoreTestedAt: new Date(),
        restoreTestStatus: "CHECKSUM_MISMATCH",
        restoreTestDetails: `Expected ${snap.sha256}, got ${actualHash}`,
      },
    });
    await raiseOperationalAlert({
      alertKey: `DR_RESTORE_FAIL_${snap.id}`,
      category: "DATABASE",
      severity: "CRITICAL",
      title: "Backup Checksum Integrity Failure",
      description: `Backup ${snap.id} failed SHA-256 verification.`,
      drillDownPath: "/admin?tab=backups",
    });
    return updated;
  }

  if (snap.backupType === "CONFIG_SNAPSHOT") {
    const parsed = JSON.parse(buf.toString("utf8"));
    const ok = Boolean(parsed && parsed.capturedAt);
    return prisma.backupSnapshot.update({
      where: { id: snap.id },
      data: {
        status: ok ? "VERIFIED" : "FAILED",
        restoreTestedAt: new Date(),
        restoreTestStatus: ok ? "PASSED" : "INVALID_JSON",
        restoreTestDetails: ok ? `Config JSON parsed (${Object.keys(parsed).length} sections)` : "Invalid config payload",
      },
    });
  }

  const psql = await findPgBinary("psql");
  const dbUrl = process.env.DATABASE_URL;
  if (!psql || !dbUrl) {
    return prisma.backupSnapshot.update({
      where: { id: snap.id },
      data: {
        restoreTestedAt: new Date(),
        restoreTestStatus: "CHECKSUM_ONLY",
        restoreTestDetails: "SHA-256 verified; psql binary unavailable for live restore test.",
      },
    });
  }

  const pg = parsePgUrl(dbUrl);
  const scratchDb = `bharathmart_restore_test_${Date.now()}`;
  const env = { ...process.env, PGPASSWORD: pg.password };

  try {
    await execFileAsync(psql, ["-h", pg.host, "-p", pg.port, "-U", pg.user, "-d", "postgres", "-c", `CREATE DATABASE "${scratchDb}";`], { env });
    // Note: pgvector/pgcrypto extensions if referenced in dump
    await execFileAsync(psql, ["-h", pg.host, "-p", pg.port, "-U", pg.user, "-d", scratchDb, "-v", "ON_ERROR_STOP=1", "-f", snap.filePath], {
      env,
      timeout: 120_000,
    });
    const { stdout } = await execFileAsync(
      psql,
      ["-h", pg.host, "-p", pg.port, "-U", pg.user, "-d", scratchDb, "-t", "-c", 'SELECT count(*) FROM information_schema.tables WHERE table_schema = \'public\';'],
      { env },
    );
    const tableCount = Number(stdout.trim()) || 0;

    return await prisma.backupSnapshot.update({
      where: { id: snap.id },
      data: {
        status: "VERIFIED",
        restoreTestedAt: new Date(),
        restoreTestStatus: "PASSED",
        restoreTestDetails: `SHA-256 verified and restored cleanly into temporary DB (${tableCount} tables verified).`,
      },
    });
  } catch (err: any) {
    const details = err?.message || String(err);
    await raiseOperationalAlert({
      alertKey: `DR_RESTORE_FAIL_${snap.id}`,
      category: "DATABASE",
      severity: "CRITICAL",
      title: "Backup Restoration Test Failed",
      description: details.slice(0, 300),
      drillDownPath: "/admin?tab=backups",
    });
    return await prisma.backupSnapshot.update({
      where: { id: snap.id },
      data: {
        restoreTestedAt: new Date(),
        restoreTestStatus: "FAILED",
        restoreTestDetails: details.slice(0, 1000),
      },
    });
  } finally {
    await execFileAsync(
      psql,
      ["-h", pg.host, "-p", pg.port, "-U", pg.user, "-d", "postgres", "-c", `DROP DATABASE IF EXISTS "${scratchDb}" WITH (FORCE);`],
      { env },
    ).catch(() => undefined);
  }
}

export async function enforceBackupRetention(): Promise<number> {
  const expired = await prisma.backupSnapshot.findMany({
    where: { retentionUntil: { lt: new Date() } },
  });
  let deleted = 0;
  for (const snap of expired) {
    if (snap.filePath) {
      await fs.unlink(snap.filePath).catch(() => undefined);
      await fs.unlink(`${snap.filePath}.sha256`).catch(() => undefined);
    }
    await prisma.backupSnapshot.delete({ where: { id: snap.id } }).catch(() => undefined);
    deleted += 1;
  }
  return deleted;
}
