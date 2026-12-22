/**
 * TechnoMart IT Environment Doctor & System Readiness Checker
 * Run via: npx ts-node src/scripts/doctor.ts (or npm run doctor)
 */

import "dotenv/config";
import fs from "fs";
import path from "path";
import os from "os";
import { prisma } from "../lib/prisma";
import { redis } from "../lib/redis";

interface CheckResult {
  category: string;
  name: string;
  status: "PASS" | "WARN" | "FAIL";
  message: string;
  remediation?: string;
}

const results: CheckResult[] = [];

function record(res: CheckResult) {
  results.push(res);
  const icon = res.status === "PASS" ? "✔" : res.status === "WARN" ? "⚠" : "✖";
  const color = res.status === "PASS" ? "\x1b[32m" : res.status === "WARN" ? "\x1b[33m" : "\x1b[31m";
  // eslint-disable-next-line no-console
  console.log(`  ${color}${icon}\x1b[0m [${res.category}] ${res.name}: ${res.message}`);
  if (res.remediation && res.status !== "PASS") {
    // eslint-disable-next-line no-console
    console.log(`    \x1b[90m↳ Action: ${res.remediation}\x1b[0m`);
  }
}

async function runDoctor() {
  // eslint-disable-next-line no-console
  console.log("\n==================================================================");
  // eslint-disable-next-line no-console
  console.log("       BharathMart Enterprise IT Operations Doctor & Diagnostic");
  // eslint-disable-next-line no-console
  console.log("==================================================================\n");

  // 1. Runtime Environment
  const nodeMajor = parseInt(process.versions.node.split(".")[0], 10);
  if (nodeMajor >= 18) {
    record({
      category: "Runtime",
      name: "Node.js Engine",
      status: "PASS",
      message: `Running v${process.versions.node} on ${process.platform} (${process.arch})`,
    });
  } else {
    record({
      category: "Runtime",
      name: "Node.js Engine",
      status: "FAIL",
      message: `Node.js v${process.versions.node} is below recommended v18+`,
      remediation: "Upgrade Node.js to LTS (v20 or v22)",
    });
  }

  const freeMemMb = Math.round(os.freemem() / 1024 / 1024);
  record({
    category: "Hardware",
    name: "System Memory",
    status: freeMemMb > 512 ? "PASS" : "WARN",
    message: `${freeMemMb} MB free of ${Math.round(os.totalmem() / 1024 / 1024)} MB total`,
    remediation: freeMemMb <= 512 ? "Ensure container memory limit is at least 1GB" : undefined,
  });

  // 2. Database Connectivity
  try {
    const start = performance.now();
    await prisma.$queryRaw`SELECT 1`;
    const latency = (performance.now() - start).toFixed(2);
    const userCount = await prisma.user.count();
    const productCount = await prisma.product.count();
    record({
      category: "Database",
      name: "PostgreSQL Connection & Schema",
      status: "PASS",
      message: `Connected successfully (${latency}ms). Catalog: ${userCount} users, ${productCount} products`,
    });
  } catch (err: any) {
    record({
      category: "Database",
      name: "PostgreSQL Connection",
      status: "FAIL",
      message: `Connection failed: ${err?.message || err}`,
      remediation: "Verify DATABASE_URL in .env and confirm Postgres server is listening",
    });
  }

  // 3. Redis Cache
  if (redis) {
    try {
      const start = performance.now();
      const pong = await redis.ping();
      const latency = (performance.now() - start).toFixed(2);
      record({
        category: "Cache",
        name: "Redis Availability",
        status: pong === "PONG" ? "PASS" : "WARN",
        message: `Responsive (${latency}ms, status: ${redis.status})`,
      });
    } catch (err: any) {
      record({
        category: "Cache",
        name: "Redis Availability",
        status: "WARN",
        message: `Redis connection unreachable (${err?.message || err}). In-memory fallback active.`,
        remediation: "Check REDIS_URL or start Redis service if distributed caching is required",
      });
    }
  } else {
    record({
      category: "Cache",
      name: "Redis Configuration",
      status: "WARN",
      message: "REDIS_URL not configured. Running in memory-only mode.",
      remediation: "Set REDIS_URL in .env if running multi-instance production clusters",
    });
  }

  // 4. Security & Cryptography
  const isProd = process.env.NODE_ENV === "production";
  const jwtSecret = process.env.JWT_ACCESS_SECRET || "";
  if (jwtSecret.length >= 32 && !/change-me|dev-only|replace-with/i.test(jwtSecret)) {
    record({
      category: "Security",
      name: "JWT Secret Entropy",
      status: "PASS",
      message: `Strong secret configured (${jwtSecret.length} chars)`,
    });
  } else {
    record({
      category: "Security",
      name: "JWT Secret Entropy",
      status: isProd ? "FAIL" : "WARN",
      message: `JWT_ACCESS_SECRET is weak or default (${jwtSecret.length} chars)`,
      remediation: "Generate a 64-char crypto random secret: node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\"",
    });
  }

  const avScanMode = (process.env.AV_SCAN_MODE || "disabled").toLowerCase();
  record({
    category: "Security",
    name: "Malware Scan (ClamAV)",
    status: avScanMode === "enforce" ? "PASS" : isProd ? "FAIL" : "WARN",
    message: `AV_SCAN_MODE=${avScanMode}`,
    remediation: avScanMode === "enforce" ? undefined : "Set AV_SCAN_MODE=enforce with reachable ClamAV daemon in production",
  });

  const corsOrigin = process.env.CORS_ORIGIN || "";
  record({
    category: "Security",
    name: "CORS Whitelist",
    status: corsOrigin ? "PASS" : "WARN",
    message: corsOrigin ? `Configured for: ${corsOrigin}` : "CORS_ORIGIN unset (defaults to * in dev)",
    remediation: corsOrigin ? undefined : "Set explicit CORS_ORIGIN for production deployments",
  });

  // 5. File System & Uploads Storage
  const uploadsDir = path.join(__dirname, "..", "..", "uploads");
  try {
    if (!fs.existsSync(uploadsDir)) {
      fs.mkdirSync(uploadsDir, { recursive: true });
    }
    const testFile = path.join(uploadsDir, `.doctor-write-test-${Date.now()}`);
    fs.writeFileSync(testFile, "ok");
    fs.unlinkSync(testFile);
    record({
      category: "Storage",
      name: "Uploads Directory Permissions",
      status: "PASS",
      message: `Writable at ${uploadsDir}`,
    });
  } catch (err: any) {
    record({
      category: "Storage",
      name: "Uploads Directory Permissions",
      status: "FAIL",
      message: `Write test failed: ${err?.message || err}`,
      remediation: `Ensure process has read/write permissions to ${uploadsDir}`,
    });
  }

  const storageProvider = (process.env.STORAGE_PROVIDER || "local").toLowerCase();
  record({
    category: "Storage",
    name: "Asset Storage Adapter",
    status: storageProvider !== "local" ? "PASS" : isProd ? "WARN" : "PASS",
    message: `STORAGE_PROVIDER=${storageProvider}${storageProvider === "local" ? " (ensure persistent volume /uploads or use s3/cloudinary in cloud deployments)" : ""}`,
  });

  // 6. External Payment & Transport Integrations
  const paymentProvider = process.env.PAYMENT_PROVIDER || "mock";
  const razorpayConfigured = !!(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
  const cashfreeConfigured = !!(process.env.CASHFREE_APP_ID && process.env.CASHFREE_SECRET_KEY);
  record({
    category: "Integrations",
    name: "Payment Gateways",
    status: (razorpayConfigured || cashfreeConfigured) ? "PASS" : isProd ? "FAIL" : "WARN",
    message: `Default provider: ${paymentProvider.toUpperCase()} (Razorpay: ${razorpayConfigured ? "configured" : "test/unconfigured"}, Cashfree: ${cashfreeConfigured ? "configured" : "test/unconfigured"})`,
    remediation: "Supply real gateway credentials when promoting to live payments",
  });

  const emailProvider = process.env.EMAIL_PROVIDER || "console";
  record({
    category: "Integrations",
    name: "Email & OTP Transport",
    status: "PASS",
    message: `Provider: ${emailProvider.toUpperCase()} (OTP fallback to resilient device card active)`,
  });

  // Summary
  const passCount = results.filter((r) => r.status === "PASS").length;
  const warnCount = results.filter((r) => r.status === "WARN").length;
  const failCount = results.filter((r) => r.status === "FAIL").length;

  // eslint-disable-next-line no-console
  console.log("\n==================================================================");
  // eslint-disable-next-line no-console
  console.log(` Diagnostic Summary: ${passCount} Passed, ${warnCount} Warnings, ${failCount} Failures`);
  // eslint-disable-next-line no-console
  console.log("==================================================================\n");

  await prisma.$disconnect();
  if (redis) await redis.quit();

  if (failCount > 0) {
    process.exit(1);
  }
}

runDoctor().catch((err) => {
  console.error("Doctor execution crashed:", err);
  process.exit(1);
});
