import rateLimit, { type Store, type IncrementResponse } from "express-rate-limit";
import { redis } from "../lib/redis";

/**
 * Distributed Redis rate-limit store (with automatic process-local Map fallback
 * when REDIS_URL is unconfigured or Redis is temporarily offline).
 */
function createRedisBackedStore(prefix: string, windowMs: number): Store {
  const memoryHits = new Map<string, { totalHits: number; resetTime: number }>();
  const testIsolator = process.env.NODE_ENV === "test" ? `:${process.pid}` : "";

  return {
    async increment(key: string): Promise<IncrementResponse> {
      const now = Date.now();
      if (redis && redis.status === "ready") {
        try {
          const redisKey = `rl:${prefix}${testIsolator}:${key}`;
          const count = await redis.incr(redisKey);
          if (count === 1) {
            await redis.pexpire(redisKey, windowMs);
          }
          const ttlMs = await redis.pttl(redisKey);
          return {
            totalHits: count,
            resetTime: new Date(now + (ttlMs > 0 ? ttlMs : windowMs)),
          };
        } catch {
          // Fall through to in-memory counter if Redis errors
        }
      }
      const existing = memoryHits.get(key);
      if (!existing || now >= existing.resetTime) {
        const entry = { totalHits: 1, resetTime: now + windowMs };
        memoryHits.set(key, entry);
        return { totalHits: 1, resetTime: new Date(entry.resetTime) };
      }
      existing.totalHits += 1;
      return { totalHits: existing.totalHits, resetTime: new Date(existing.resetTime) };
    },
    async decrement(key: string): Promise<void> {
      if (redis && redis.status === "ready") {
        await redis.decr(`rl:${prefix}${testIsolator}:${key}`).catch(() => {});
        return;
      }
      const existing = memoryHits.get(key);
      if (existing && existing.totalHits > 0) existing.totalHits -= 1;
    },
    async resetKey(key: string): Promise<void> {
      if (redis && redis.status === "ready") {
        await redis.del(`rl:${prefix}${testIsolator}:${key}`).catch(() => {});
      }
      memoryHits.delete(key);
    },
  };
}

// Tightened anti-enumeration limit for account identification
export const identifyLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  store: createRedisBackedStore("identify", 60 * 1000),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many identification requests, please slow down." },
});

const configuredAuthLimit = Number(process.env.AUTH_RATE_LIMIT_MAX);
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number.isFinite(configuredAuthLimit) && configuredAuthLimit > 0 ? configuredAuthLimit : 15,
  store: createRedisBackedStore("auth", 15 * 60 * 1000),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests, please try again later." },
});

const configuredOtpVerifyLimit = Number(process.env.OTP_VERIFY_RATE_LIMIT_MAX);
export const otpVerifyLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  limit: Number.isFinite(configuredOtpVerifyLimit) && configuredOtpVerifyLimit > 0 ? configuredOtpVerifyLimit : 8,
  store: createRedisBackedStore("otpVerify", 5 * 60 * 1000),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many attempts, please try again later." },
});

const configuredGlobalLimit = Number(process.env.GLOBAL_RATE_LIMIT_MAX);
export const globalLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: Number.isFinite(configuredGlobalLimit) && configuredGlobalLimit > 0 ? configuredGlobalLimit : 120,
  store: createRedisBackedStore("global", 60 * 1000),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests, please slow down." },
});

// Dedicated, tighter limiter for the AI/document-processing endpoints
// (aiAutoFill, aiSearch, aiProduction, aiMajor). Those routes accept up to
// AI_MAX_FILE_MB (100MB by default — see aiAutoFill.routes.ts) per file and
// then run OCR/parsing/embedding work that's an order of magnitude more
// CPU- and memory-heavy than a normal CRUD request, so the generous
// 120-req/min globalLimiter alone isn't enough protection here: a handful
// of large concurrent uploads could pin the CPU or exhaust memory well
// before that ceiling is hit. This is mounted in index.ts IN ADDITION TO
// globalLimiter (both run — see the app.use ordering there), not instead
// of it, since a request could still pointlessly flood other endpoints
// even while under the AI-specific cap.
//
// 20 requests / 15 minutes per IP is intentionally tight: a legitimate
// seller doing bulk catalog work will make a handful of these calls, not
// dozens per quarter-hour. Tune via AI_RATE_LIMIT_MAX / AI_RATE_LIMIT_WINDOW_MS
// if that turns out to be too aggressive for real usage patterns.
const configuredAiLimit = Number(process.env.AI_RATE_LIMIT_MAX);
const configuredAiWindowMs = Number(process.env.AI_RATE_LIMIT_WINDOW_MS);

const aiWindowMs = Number.isFinite(configuredAiWindowMs) && configuredAiWindowMs > 0 ? configuredAiWindowMs : 15 * 60 * 1000;
export const aiLimiter = rateLimit({
  windowMs: aiWindowMs,
  limit: Number.isFinite(configuredAiLimit) && configuredAiLimit > 0 ? configuredAiLimit : 20, // 20 requests per IP per window
  store: createRedisBackedStore("ai", aiWindowMs),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many AI/document requests from this IP, please try again later." },
});

// Dedicated rate limiter for PDF & Engineering Proposal Generation to prevent compute/memory exhaustion
export const proposalLimiter = rateLimit({
  windowMs: 10 * 60 * 1000, // 10 minutes
  limit: 20, // 20 proposals per IP per 10 minutes
  store: createRedisBackedStore("proposal", 10 * 60 * 1000),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many proposal generation requests from this IP, please try again later." },
});

// Dedicated rate limiter for public Customer Support Chatbot queries
export const chatbotLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  limit: 40, // 40 chatbot interactions per minute
  store: createRedisBackedStore("chatbot", 60 * 1000),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many assistant queries, please slow down." },
});
