import Redis from "ioredis";

// Redis is optional in dev: if REDIS_URL isn't set or Redis is unreachable,
// every helper below no-ops instead of throwing, so the app still runs
// against Postgres alone. Set REDIS_URL to enable caching for real.
const REDIS_URL = process.env.REDIS_URL;

export const redis = REDIS_URL
  ? new Redis(REDIS_URL, { maxRetriesPerRequest: 1, lazyConnect: true })
  : null;

if (redis) {
  redis.on("error", () => {
    // Swallow connection errors — caching is a best-effort optimization,
    // never a hard dependency for request handling.
  });
  redis.connect().catch(() => {
    /* handled by the 'error' listener above */
  });
}

export async function cacheGet<T>(key: string): Promise<T | null> {
  if (!redis || redis.status !== "ready") return null;
  try {
    const raw = await redis.get(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function cacheSet(key: string, value: unknown, ttlSeconds: number): Promise<void> {
  if (!redis || redis.status !== "ready") return;
  try {
    await redis.set(key, JSON.stringify(value), "EX", ttlSeconds);
  } catch {
    // best-effort
  }
}

export async function cacheInvalidate(key: string): Promise<void> {
  if (!redis || redis.status !== "ready") return;
  try {
    await redis.del(key);
  } catch {
    // best-effort
  }
}
