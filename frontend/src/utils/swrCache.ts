import { api } from "../api/client";

const DEFAULT_TTL_MS = 5 * 60 * 1000;
const STORAGE_PREFIX = "bm_swr:";

const memoryCache = new Map<string, { data: unknown; ts: number }>();
const inFlightGets = new Map<string, Promise<unknown>>();

export function buildSwrKey(url: string, params?: Record<string, unknown>): string {
  if (!params || Object.keys(params).length === 0) return url;
  const sorted = Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== null && params[k] !== "")
    .sort()
    .map((k) => `${k}=${String(params[k])}`)
    .join("&");
  return sorted ? `${url}?${sorted}` : url;
}

export function readSwr<T>(key: string, maxAgeMs = DEFAULT_TTL_MS): T | undefined {
  if (import.meta.env.MODE === "test") return undefined;
  const mem = memoryCache.get(key);
  if (mem && Date.now() - mem.ts < maxAgeMs) {
    return mem.data as T;
  }
  if (typeof window !== "undefined") {
    try {
      const raw = window.sessionStorage.getItem(`${STORAGE_PREFIX}${key}`);
      if (raw) {
        const parsed = JSON.parse(raw) as { data: T; ts: number };
        if (parsed && typeof parsed.ts === "number" && Date.now() - parsed.ts < maxAgeMs) {
          memoryCache.set(key, { data: parsed.data, ts: parsed.ts });
          return parsed.data;
        }
      }
    } catch {
      // Ignore storage access/quota errors cleanly
    }
  }
  return undefined;
}

export function writeSwr<T>(key: string, data: T): void {
  if (import.meta.env.MODE === "test") return;
  const entry = { data, ts: Date.now() };
  memoryCache.set(key, entry);
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify(entry));
    } catch {
      // Storage full or disabled — RAM cache remains warm
    }
  }
}

export async function coalescedGet<T>(
  url: string,
  params?: Record<string, unknown>,
  options?: { timeoutMs?: number; ttlMs?: number; skipSwrWrite?: boolean },
): Promise<T> {
  const key = buildSwrKey(url, params);
  if (import.meta.env.MODE !== "test") {
    const existing = inFlightGets.get(key);
    if (existing) return existing as Promise<T>;
  }

  const reqPromise = api
    .get<T>(url, {
      ...(params ? { params } : {}),
      ...(options?.timeoutMs ? { timeout: options.timeoutMs } : {}),
    })
    .then((res) => {
      if (!options?.skipSwrWrite) {
        writeSwr(key, res.data);
      }
      return res.data;
    })
    .finally(() => {
      inFlightGets.delete(key);
    });

  if (import.meta.env.MODE !== "test") {
    inFlightGets.set(key, reqPromise);
  }
  return reqPromise;
}
