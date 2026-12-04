import { prisma } from "./prisma";
import { redis, cacheGet, cacheSet, cacheInvalidate } from "./redis";

// In-memory micro-cache fallback for when Redis is unavailable
const memoryCache = new Map<string, { data: unknown; expiresAt: number }>();

export async function optimizedQuery<T>(
  key: string,
  ttlSeconds: number,
  fetcher: () => Promise<T>
): Promise<T> {
  // 1. Try Redis cache first
  const cached = await cacheGet<T>(key);
  if (cached !== null && cached !== undefined) {
    return cached;
  }

  // 2. Try in-memory micro-cache
  const mem = memoryCache.get(key);
  if (mem && mem.expiresAt > Date.now()) {
    return mem.data as T;
  }

  // 3. Execute database query
  const data = await fetcher();

  // 4. Populate Redis cache & in-memory cache
  if (data !== null && data !== undefined) {
    await cacheSet(key, data, ttlSeconds);
    memoryCache.set(key, { data, expiresAt: Date.now() + ttlSeconds * 1000 });
  }

  return data;
}

export async function invalidateCacheKey(key: string): Promise<void> {
  memoryCache.delete(key);
  await cacheInvalidate(key);
}

export async function getDatabaseMetrics() {
  const start = performance.now();
  await prisma.$queryRaw`SELECT 1`;
  const pingLatencyMs = Number((performance.now() - start).toFixed(2));

  // Count core tables in parallel
  const [
    usersCount,
    productsCount,
    categoriesCount,
    ordersCount,
    machinesCount,
    ticketsCount,
    tendersCount,
    fatCount,
    exportsCount,
    telemetryCount,
  ] = await Promise.all([
    prisma.user.count(),
    prisma.product.count(),
    prisma.category.count(),
    prisma.order.count(),
    prisma.commissionedMachine.count(),
    prisma.serviceTicket.count(),
    prisma.supplierTender.count(),
    prisma.fatSession.count(),
    prisma.exportConsignment.count(),
    prisma.machineTelemetryLog.count(),
  ]);

  const redisReady = redis ? redis.status === "ready" : false;

  return {
    status: "HEALTHY",
    databaseEngine: "PostgreSQL 16 Enterprise",
    connectionPool: "Prisma Client (connection-limit=20)",
    pingLatencyMs,
    cachingLayer: {
      redisAvailable: redisReady,
      inMemoryActiveKeys: memoryCache.size,
    },
    tables: {
      users: usersCount,
      machineryCatalog: productsCount,
      categories: categoriesCount,
      orders: ordersCount,
      commissionedMachines: machinesCount,
      serviceTickets: ticketsCount,
      supplierTenders: tendersCount,
      fatInspectionSessions: fatCount,
      exportConsignments: exportsCount,
      machineTelemetryPoints: telemetryCount,
    },
    timestamp: new Date().toISOString(),
  };
}
