import { PrismaClient } from "@prisma/client";

// Reuse a single PrismaClient instance across hot-reloads in dev.
declare global {
  // eslint-disable-next-line no-var
  var __prisma: PrismaClient | undefined;
}

// Authoritative permanent PostgreSQL connection target for BharathMart
const CANONICAL_DB_URL = "postgresql://bharathmart:bharathmart@localhost:15432/bharathmart?schema=public";

function resolveAuthoritativeDatabaseUrl(): string {
  let url = process.env.DATABASE_URL?.trim();
  if (!url) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("FATAL SECURITY/CONFIG ERROR: DATABASE_URL must be explicitly set in production.");
    }
    url = CANONICAL_DB_URL;
  }
  // Ensure connection pool limits (connection_limit=20, pool_timeout=30) are applied
  // if not already present, ensuring high concurrency stability without exhaustion
  try {
    if (!url.includes("connection_limit=")) {
      const separator = url.includes("?") ? "&" : "?";
      url = `${url}${separator}connection_limit=20&pool_timeout=30`;
    }
  } catch {
    // fallback to url if parsing fails
  }
  return url;
}

const dbUrl = resolveAuthoritativeDatabaseUrl();

export const prisma =
  global.__prisma ??
  new PrismaClient({
    datasources: {
      db: {
        url: dbUrl,
      },
    },
    log: [
      { emit: "event", level: "query" },
      { emit: "stdout", level: "warn" },
      { emit: "stdout", level: "error" },
    ],
  });

// Slow query observability: flag queries exceeding 200ms in production logs
// @ts-expect-error Prisma event listener typings
prisma.$on("query", (e: any) => {
  if (e.duration >= 200) {
    console.warn(`⚠️ [SLOW QUERY: ${e.duration}ms] Target: ${e.query.slice(0, 160)}...`);
  }
});

if (process.env.NODE_ENV !== "production") {
  global.__prisma = prisma;
}

/**
 * Diagnostic helper to verify authoritative database connection integrity
 */
export async function verifyAuthoritativeDatabaseConnection(): Promise<{
  connected: boolean;
  database: string;
  userCount?: number;
  productCount?: number;
  latencyMs?: number;
  error?: string;
}> {
  try {
    const start = performance.now();
    await prisma.$queryRaw`SELECT 1 as ping`;
    const latencyMs = Number((performance.now() - start).toFixed(2));
    const [userCount, productCount] = await Promise.all([
      prisma.user.count(),
      prisma.product.count(),
    ]);
    return {
      connected: true,
      database: "bharathmart",
      userCount,
      productCount,
      latencyMs,
    };
  } catch (err: any) {
    return {
      connected: false,
      database: "bharathmart",
      error: err?.message || String(err),
    };
  }
}
