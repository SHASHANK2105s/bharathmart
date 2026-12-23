import Redis from "ioredis";

// Redis is optional in dev: if REDIS_URL isn't set or Redis is unreachable,
// L1 in-memory TTL cache still accelerates repeated reads in production
// without failing requests. In test mode (NODE_ENV=test), L1 is disabled
// so database fixtures remain isolated per test case.
const REDIS_URL = process.env.REDIS_URL;

export const redis = REDIS_URL
  ? new Redis(REDIS_URL, { maxRetriesPerRequest: 1, lazyConnect: true })
  : null;

if (redis) {
  redis.on("error", () => {
    // Swallow connection errors — caching is best-effort only.
  });
  redis.connect().catch(() => {
    /* handled by the 'error' listener above */
  });
}

const MAX_L1_ENTRIES = 400;
const l1Cache = new Map<string, { value: unknown; expiresAt: number }>();

function useL1(): boolean {
  return process.env.NODE_ENV !== "test";
}

function l1Get<T>(key: string): T | null {
  if (!useL1()) return null;
  const hit = l1Cache.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    l1Cache.delete(key);
    return null;
  }
  // Refresh insertion order for lightweight LRU eviction
  l1Cache.delete(key);
  l1Cache.set(key, hit);
  return hit.value as T;
}

function l1Set(key: string, value: unknown, ttlSeconds: number): void {
  if (!useL1() || ttlSeconds <= 0) return;
  if (l1Cache.has(key)) l1Cache.delete(key);
  while (l1Cache.size >= MAX_L1_ENTRIES) {
    const oldest = l1Cache.keys().next().value;
    if (oldest === undefined) break;
    l1Cache.delete(oldest);
  }
  l1Cache.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
}

export async function cacheGet<T>(key: string): Promise<T | null> {
  const localHit = l1Get<T>(key);
  if (localHit !== null) return localHit;
  if (!redis || redis.status !== "ready") return null;
  try {
    const raw = await redis.get(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as T;
    l1Set(key, parsed, 15);
    return parsed;
  } catch {
    return null;
  }
}

export async function cacheSet(key: string, value: unknown, ttlSeconds: number): Promise<void> {
  l1Set(key, value, ttlSeconds);
  if (!redis || redis.status !== "ready") return;
  try {
    await redis.set(key, JSON.stringify(value), "EX", ttlSeconds);
  } catch {
    // best-effort
  }
}

export async function cacheInvalidate(key: string): Promise<void> {
  l1Cache.delete(key);
  if (!redis || redis.status !== "ready") return;
  try {
    await redis.del(key);
  } catch {
    // best-effort
  }
}

const versionCounters = new Map<string, number>();

export async function getCacheVersion(namespace: string): Promise<number> {
  const localVer = versionCounters.get(namespace);
  if (redis && redis.status === "ready") {
    try {
      const raw = await redis.get(`cache:ver:${namespace}`);
      const parsed = raw ? Number(raw) : 1;
      if (Number.isFinite(parsed) && parsed > 0) {
        versionCounters.set(namespace, parsed);
        return parsed;
      }
    } catch {
      // fall back to local counter
    }
  }
  return localVer ?? 1;
}

export async function bumpCacheVersion(namespace: string): Promise<void> {
  const next = (versionCounters.get(namespace) ?? 1) + 1;
  versionCounters.set(namespace, next);
  if (useL1()) {
    const prefix = `${namespace}:`;
    for (const k of l1Cache.keys()) {
      if (k.startsWith(prefix)) l1Cache.delete(k);
    }
  }
  if (!redis || redis.status !== "ready") return;
  try {
    await redis.incr(`cache:ver:${namespace}`);
  } catch {
    // best-effort
  }
}
