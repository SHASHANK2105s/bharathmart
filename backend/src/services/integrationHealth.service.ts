import fs from "fs/promises";
import net from "net";
import path from "path";
import axios from "axios";
import { prisma } from "../lib/prisma";
import { redis } from "../lib/redis";
import { raiseOperationalAlert } from "./observability.service";

export interface IntegrationProbeResult {
  serviceKey: string;
  serviceName: string;
  category: string;
  status: "HEALTHY" | "DEGRADED" | "DOWN" | "UNCONFIGURED";
  configured: boolean;
  latencyMs: number | null;
  errorRate: number;
  lastError: string | null;
  details: Record<string, unknown>;
}

async function probeHttpHealth(url: string, timeoutMs = 2500): Promise<{ ok: boolean; latencyMs: number; status?: number; error?: string }> {
  const t0 = performance.now();
  try {
    const res = await axios.get(url, { timeout: timeoutMs, validateStatus: () => true });
    const latencyMs = Number((performance.now() - t0).toFixed(2));
    if (res.status >= 200 && res.status < 300) {
      return { ok: true, latencyMs, status: res.status };
    }
    return { ok: false, latencyMs, status: res.status, error: `HTTP ${res.status}` };
  } catch (err: any) {
    return { ok: false, latencyMs: Number((performance.now() - t0).toFixed(2)), error: err?.message || "Unreachable" };
  }
}

async function probeTcp(host: string, port: number, timeoutMs = 2000): Promise<{ ok: boolean; latencyMs: number; error?: string }> {
  const t0 = performance.now();
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    let settled = false;
    const finish = (ok: boolean, error?: string) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({ ok, latencyMs: Number((performance.now() - t0).toFixed(2)), error });
    };
    socket.setTimeout(timeoutMs);
    socket.on("connect", () => finish(true));
    socket.on("timeout", () => finish(false, "TCP timeout"));
    socket.on("error", (e) => finish(false, e.message));
  });
}

export async function probeIntegration(serviceKey: string): Promise<IntegrationProbeResult> {
  switch (serviceKey) {
    case "database": {
      const t0 = performance.now();
      try {
        await prisma.$queryRaw`SELECT 1`;
        return {
          serviceKey: "database",
          serviceName: "PostgreSQL Database",
          category: "DATABASE",
          status: "HEALTHY",
          configured: Boolean(process.env.DATABASE_URL),
          latencyMs: Number((performance.now() - t0).toFixed(2)),
          errorRate: 0,
          lastError: null,
          details: { engine: "PostgreSQL" },
        };
      } catch (err: any) {
        return {
          serviceKey: "database",
          serviceName: "PostgreSQL Database",
          category: "DATABASE",
          status: "DOWN",
          configured: Boolean(process.env.DATABASE_URL),
          latencyMs: Number((performance.now() - t0).toFixed(2)),
          errorRate: 100,
          lastError: err?.message || "DB ping failed",
          details: {},
        };
      }
    }

    case "redis": {
      const configured = Boolean(process.env.REDIS_URL);
      if (!configured || !redis) {
        return {
          serviceKey: "redis",
          serviceName: "Redis Cache & Rate Limit Store",
          category: "CACHE",
          status: "UNCONFIGURED",
          configured: false,
          latencyMs: null,
          errorRate: 0,
          lastError: "REDIS_URL not configured",
          details: { fallbackMode: "PostgreSQL + process-local fallback" },
        };
      }
      const t0 = performance.now();
      try {
        if (redis.status !== "ready") {
          return {
            serviceKey: "redis",
            serviceName: "Redis Cache & Rate Limit Store",
            category: "CACHE",
            status: "DEGRADED",
            configured: true,
            latencyMs: Number((performance.now() - t0).toFixed(2)),
            errorRate: 100,
            lastError: `Redis status: ${redis.status}`,
            details: { state: redis.status },
          };
        }
        await redis.ping();
        return {
          serviceKey: "redis",
          serviceName: "Redis Cache & Rate Limit Store",
          category: "CACHE",
          status: "HEALTHY",
          configured: true,
          latencyMs: Number((performance.now() - t0).toFixed(2)),
          errorRate: 0,
          lastError: null,
          details: { state: "ready" },
        };
      } catch (err: any) {
        return {
          serviceKey: "redis",
          serviceName: "Redis Cache & Rate Limit Store",
          category: "CACHE",
          status: "DOWN",
          configured: true,
          latencyMs: Number((performance.now() - t0).toFixed(2)),
          errorRate: 100,
          lastError: err?.message || "Redis ping failed",
          details: {},
        };
      }
    }

    case "razorpay": {
      const active = (process.env.PAYMENT_PROVIDER || "mock").toLowerCase();
      const configured = Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
      if (!configured) {
        return {
          serviceKey: "razorpay",
          serviceName: "Razorpay Payment Gateway",
          category: "PAYMENT",
          status: "UNCONFIGURED",
          configured: false,
          latencyMs: null,
          errorRate: 0,
          lastError: `Active provider=${active}; Razorpay keys not set`,
          details: { activeProvider: active, webhookSecretConfigured: Boolean(process.env.RAZORPAY_WEBHOOK_SECRET) },
        };
      }
      const probe = await probeHttpHealth("https://api.razorpay.com/v1/", 2500);
      return {
        serviceKey: "razorpay",
        serviceName: "Razorpay Payment Gateway",
        category: "PAYMENT",
        status: probe.ok || (probe.status && probe.status < 500) ? "HEALTHY" : "DEGRADED",
        configured: true,
        latencyMs: probe.latencyMs,
        errorRate: probe.ok || (probe.status && probe.status < 500) ? 0 : 100,
        lastError: probe.ok || (probe.status && probe.status < 500) ? null : probe.error || null,
        details: { activeProvider: active, webhookSecretConfigured: Boolean(process.env.RAZORPAY_WEBHOOK_SECRET) },
      };
    }

    case "cashfree": {
      const configured = Boolean(
        (process.env.CASHFREE_APP_ID || process.env.CASHFREE_CLIENT_ID) &&
          (process.env.CASHFREE_SECRET_KEY || process.env.CASHFREE_CLIENT_SECRET),
      );
      if (!configured) {
        return {
          serviceKey: "cashfree",
          serviceName: "Cashfree Payment Gateway",
          category: "PAYMENT",
          status: "UNCONFIGURED",
          configured: false,
          latencyMs: null,
          errorRate: 0,
          lastError: "Cashfree credentials not configured",
          details: { env: process.env.CASHFREE_ENV || "TEST" },
        };
      }
      const url =
        (process.env.CASHFREE_ENV || "TEST").toUpperCase() === "PRODUCTION"
          ? "https://api.cashfree.com/pg"
          : "https://sandbox.cashfree.com/pg";
      const probe = await probeHttpHealth(url, 2500);
      const reachable = probe.ok || (probe.status != null && probe.status < 500);
      return {
        serviceKey: "cashfree",
        serviceName: "Cashfree Payment Gateway",
        category: "PAYMENT",
        status: reachable ? "HEALTHY" : "DOWN",
        configured: true,
        latencyMs: probe.latencyMs,
        errorRate: reachable ? 0 : 100,
        lastError: reachable ? null : probe.error || null,
        details: { env: process.env.CASHFREE_ENV || "TEST" },
      };
    }

    case "upi": {
      const vpa = process.env.MERCHANT_UPI_ID || "";
      const configured = vpa.includes("@") && !vpa.startsWith("technomart@");
      return {
        serviceKey: "upi",
        serviceName: "UPI Direct Collection",
        category: "UPI",
        status: configured ? "HEALTHY" : vpa.includes("@") ? "DEGRADED" : "UNCONFIGURED",
        configured: Boolean(vpa),
        latencyMs: 0.1,
        errorRate: 0,
        lastError: configured ? null : "Using default placeholder MERCHANT_UPI_ID",
        details: { vpaConfigured: Boolean(vpa), merchantName: process.env.MERCHANT_UPI_NAME || "BharathMart" },
      };
    }

    case "logistics": {
      const mode = (process.env.SHIPPING_PROVIDER || "mock").toLowerCase();
      const configured = mode === "shiprocket" && Boolean(process.env.SHIPROCKET_EMAIL && process.env.SHIPROCKET_PASSWORD);
      if (!configured) {
        return {
          serviceKey: "logistics",
          serviceName: "Shiprocket Logistics Adapter",
          category: "LOGISTICS",
          status: "UNCONFIGURED",
          configured: false,
          latencyMs: null,
          errorRate: 0,
          lastError: `Mode=${mode}; live Shiprocket credentials not configured`,
          details: { mode, webhookSecretConfigured: Boolean(process.env.SHIPROCKET_WEBHOOK_SECRET) },
        };
      }
      const probe = await probeHttpHealth("https://apiv2.shiprocket.in/v1/external/settings/company/pickup", 2500);
      const reachable = probe.ok || (probe.status != null && probe.status < 500);
      return {
        serviceKey: "logistics",
        serviceName: "Shiprocket Logistics Adapter",
        category: "LOGISTICS",
        status: reachable ? "HEALTHY" : "DOWN",
        configured: true,
        latencyMs: probe.latencyMs,
        errorRate: reachable ? 0 : 100,
        lastError: reachable ? null : probe.error || null,
        details: { mode, webhookSecretConfigured: Boolean(process.env.SHIPROCKET_WEBHOOK_SECRET) },
      };
    }

    case "email": {
      const provider = (process.env.EMAIL_PROVIDER || "console").toLowerCase();
      const configured =
        (provider === "smtp" && Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS)) ||
        (provider === "sendgrid" && Boolean(process.env.SENDGRID_API_KEY)) ||
        (provider === "resend" && Boolean(process.env.RESEND_API_KEY));
      if (!configured) {
        return {
          serviceKey: "email",
          serviceName: "Transactional Email Delivery",
          category: "EMAIL",
          status: "UNCONFIGURED",
          configured: false,
          latencyMs: null,
          errorRate: 0,
          lastError: `EMAIL_PROVIDER=${provider} without active transport credentials`,
          details: { provider },
        };
      }
      if (provider === "smtp" && process.env.SMTP_HOST) {
        const probe = await probeTcp(process.env.SMTP_HOST, Number(process.env.SMTP_PORT || 587), 2500);
        return {
          serviceKey: "email",
          serviceName: "Transactional Email Delivery",
          category: "EMAIL",
          status: probe.ok ? "HEALTHY" : "DOWN",
          configured: true,
          latencyMs: probe.latencyMs,
          errorRate: probe.ok ? 0 : 100,
          lastError: probe.ok ? null : probe.error || null,
          details: { provider, host: process.env.SMTP_HOST },
        };
      }
      return {
        serviceKey: "email",
        serviceName: "Transactional Email Delivery",
        category: "EMAIL",
        status: "HEALTHY",
        configured: true,
        latencyMs: null,
        errorRate: 0,
        lastError: null,
        details: { provider },
      };
    }

    case "sms": {
      const provider = process.env.FAST2SMS_API_KEY
        ? "fast2sms"
        : process.env.TWOFACTOR_API_KEY
        ? "2factor"
        : process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN
        ? "twilio"
        : process.env.MSG91_AUTH_KEY
        ? "msg91"
        : (process.env.SMS_PROVIDER || "console").toLowerCase();
      const configured =
        provider !== "console" &&
        Boolean(
          process.env.FAST2SMS_API_KEY ||
            process.env.TWOFACTOR_API_KEY ||
            (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN) ||
            process.env.MSG91_AUTH_KEY ||
            process.env.SMS_API_KEY,
        );
      return {
        serviceKey: "sms",
        serviceName: "SMS OTP & Alerts",
        category: "SMS",
        status: configured ? "HEALTHY" : "UNCONFIGURED",
        configured,
        latencyMs: null,
        errorRate: 0,
        lastError: configured ? null : `SMS provider unconfigured (${provider} fallback)`,
        details: { provider },
      };
    }

    case "push": {
      const provider = (process.env.PUSH_PROVIDER || "console").toLowerCase();
      const vapidReady = Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
      const configured = provider === "real";
      return {
        serviceKey: "push",
        serviceName: "Push Notifications (Expo & Web Push)",
        category: "PUSH",
        status: configured ? (vapidReady ? "HEALTHY" : "DEGRADED") : "UNCONFIGURED",
        configured,
        latencyMs: null,
        errorRate: 0,
        lastError: configured ? (vapidReady ? null : "PUSH_PROVIDER=real but VAPID keys missing") : "PUSH_PROVIDER=console",
        details: { provider, vapidReady },
      };
    }

    case "ai-core":
    case "ai-production":
    case "ai-recommendation":
    case "ai-search": {
      const map: Record<string, { name: string; env: string; fallback: string }> = {
        "ai-core": { name: "AI Core v5 Service", env: "AI_CORE_URL", fallback: "http://127.0.0.1:8300" },
        "ai-production": { name: "AI Production v4 Service", env: "AI_SERVICE_URL", fallback: "http://127.0.0.1:8200" },
        "ai-recommendation": { name: "AI Recommendation Engine", env: "RECOMMENDATION_AI_URL", fallback: "http://127.0.0.1:8001" },
        "ai-search": { name: "AI Semantic Search Service", env: "AI_SEARCH_URL", fallback: "http://127.0.0.1:8100" },
      };
      const cfg = map[serviceKey];
      const baseUrl = process.env[cfg.env] || cfg.fallback;
      const probe = await probeHttpHealth(`${baseUrl.replace(/\/$/, "")}/health`, 2000);
      return {
        serviceKey,
        serviceName: cfg.name,
        category: serviceKey === "ai-search" ? "SEARCH" : "AI",
        status: probe.ok ? "HEALTHY" : "DEGRADED",
        configured: Boolean(process.env[cfg.env]),
        latencyMs: probe.latencyMs,
        errorRate: probe.ok ? 0 : 100,
        lastError: probe.ok ? null : `${probe.error} (Node Prisma deterministic fallback active)`,
        details: { endpointConfigured: Boolean(process.env[cfg.env]) },
      };
    }

    case "storage": {
      const provider = (process.env.STORAGE_PROVIDER || "local").toLowerCase();
      const uploadDir = path.join(__dirname, "../..", "uploads");
      const t0 = performance.now();
      try {
        await fs.mkdir(uploadDir, { recursive: true });
        const testFile = path.join(uploadDir, ".healthcheck");
        await fs.writeFile(testFile, "ok", "utf8");
        await fs.unlink(testFile);
        return {
          serviceKey: "storage",
          serviceName: "Media & Document Storage",
          category: "STORAGE",
          status: provider === "local" ? "HEALTHY" : "DEGRADED",
          configured: true,
          latencyMs: Number((performance.now() - t0).toFixed(2)),
          errorRate: 0,
          lastError: provider === "local" ? null : `STORAGE_PROVIDER=${provider} falls back to local disk`,
          details: { provider, writable: true },
        };
      } catch (err: any) {
        return {
          serviceKey: "storage",
          serviceName: "Media & Document Storage",
          category: "STORAGE",
          status: "DOWN",
          configured: true,
          latencyMs: Number((performance.now() - t0).toFixed(2)),
          errorRate: 100,
          lastError: err?.message || "Storage write test failed",
          details: { provider, writable: false },
        };
      }
    }

    case "clamav": {
      const mode = (process.env.AV_SCAN_MODE || "disabled").toLowerCase();
      if (mode === "disabled") {
        return {
          serviceKey: "clamav",
          serviceName: "ClamAV Malware Scanner",
          category: "SECURITY",
          status: "UNCONFIGURED",
          configured: false,
          latencyMs: null,
          errorRate: 0,
          lastError: "AV_SCAN_MODE=disabled",
          details: { mode },
        };
      }
      const host = process.env.CLAMAV_HOST || "127.0.0.1";
      const port = Number(process.env.CLAMAV_PORT || 3310);
      const probe = await probeTcp(host, port, 1500);
      return {
        serviceKey: "clamav",
        serviceName: "ClamAV Malware Scanner",
        category: "SECURITY",
        status: probe.ok ? "HEALTHY" : "DOWN",
        configured: true,
        latencyMs: probe.latencyMs,
        errorRate: probe.ok ? 0 : 100,
        lastError: probe.ok ? null : probe.error || null,
        details: { mode, host, port },
      };
    }

    default:
      throw new Error(`Unknown integration serviceKey: ${serviceKey}`);
  }
}

export const ALL_INTEGRATION_KEYS = [
  "database",
  "redis",
  "razorpay",
  "cashfree",
  "upi",
  "logistics",
  "email",
  "sms",
  "push",
  "ai-core",
  "ai-production",
  "ai-recommendation",
  "ai-search",
  "storage",
  "clamav",
];

export async function runAllIntegrationProbes(): Promise<IntegrationProbeResult[]> {
  const results = await Promise.all(ALL_INTEGRATION_KEYS.map((k) => probeIntegration(k)));
  const now = new Date();

  for (const r of results) {
    await prisma.integrationHealthCheck
      .create({
        data: {
          serviceKey: r.serviceKey,
          serviceName: r.serviceName,
          category: r.category,
          status: r.status,
          configured: r.configured,
          latencyMs: r.latencyMs,
          errorRate: r.errorRate,
          lastSuccessAt: r.status === "HEALTHY" ? now : undefined,
          lastFailureAt: r.status === "DOWN" ? now : undefined,
          lastError: r.lastError,
          details: r.details as any,
          checkedAt: now,
        },
      })
      .catch(() => undefined);

    if (r.status === "DOWN") {
      await raiseOperationalAlert({
        alertKey: `INT_DOWN_${r.serviceKey}`,
        category: "INTEGRATION",
        severity: r.serviceKey === "database" || r.serviceKey === "storage" ? "CRITICAL" : "HIGH",
        title: `Integration Outage: ${r.serviceName}`,
        description: r.lastError || `${r.serviceName} failed active health probe.`,
        entityType: "Integration",
        entityId: r.serviceKey,
        drillDownPath: "/admin?tab=integrations",
      });
    }
  }

  return results;
}

export async function getLatestIntegrationStatus() {
  const fresh = await runAllIntegrationProbes();
  const history = await prisma.integrationHealthCheck
    .findMany({
      orderBy: { checkedAt: "desc" },
      take: 100,
    })
    .catch(() => []);

  const byKey = new Map<string, typeof history>();
  for (const h of history) {
    const arr = byKey.get(h.serviceKey) ?? [];
    arr.push(h);
    byKey.set(h.serviceKey, arr);
  }

  return fresh.map((item) => {
    const rows = byKey.get(item.serviceKey) || [];
    const failed = rows.filter((x) => x.status === "DOWN").length;
    const errorRate = rows.length ? Number(((failed / rows.length) * 100).toFixed(1)) : item.errorRate;
    const lastOk = rows.find((x) => x.lastSuccessAt)?.lastSuccessAt || (item.status === "HEALTHY" ? new Date() : null);
    return {
      ...item,
      errorRate,
      lastSuccessAt: lastOk,
      recentChecks: rows.slice(0, 5),
    };
  });
}
