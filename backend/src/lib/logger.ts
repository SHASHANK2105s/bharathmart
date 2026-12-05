import { AsyncLocalStorage } from "async_hooks";

export interface CorrelationContext {
  correlationId: string;
  userId?: string;
  userRole?: string;
  path?: string;
}

const correlationStorage = new AsyncLocalStorage<CorrelationContext>();

export function runWithCorrelation<T>(ctx: CorrelationContext, fn: () => T): T {
  return correlationStorage.run(ctx, fn);
}

export function getCorrelationId(): string | undefined {
  return correlationStorage.getStore()?.correlationId;
}

export function getCorrelationContext(): CorrelationContext | undefined {
  return correlationStorage.getStore();
}

export type LogLevel = "debug" | "info" | "warn" | "error";

const REDACTED_KEYS = /password|secret|token|authorization|apikey|api_key|panNumberEnc|accountNumberEnc|privateKey/i;

function sanitizeMeta(obj: unknown, depth = 0): unknown {
  if (obj === null || obj === undefined) return obj;
  if (depth > 4) return "[Truncated]";
  if (typeof obj === "string") return obj.length > 1000 ? `${obj.slice(0, 1000)}...` : obj;
  if (typeof obj !== "object") return obj;
  if (Array.isArray(obj)) return obj.slice(0, 50).map((item) => sanitizeMeta(item, depth + 1));

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (REDACTED_KEYS.test(k)) {
      out[k] = "[REDACTED]";
    } else {
      out[k] = sanitizeMeta(v, depth + 1);
    }
  }
  return out;
}

function emit(level: LogLevel, message: string, meta?: Record<string, unknown>) {
  const ctx = getCorrelationContext();
  const payload = {
    timestamp: new Date().toISOString(),
    level,
    service: "bharathmart-api",
    correlationId: (meta?.correlationId as string) || ctx?.correlationId || undefined,
    userId: ctx?.userId || undefined,
    message,
    ...(meta ? (sanitizeMeta(meta) as Record<string, unknown>) : {}),
  };

  if (process.env.NODE_ENV === "test" && level === "debug") return;

  const line = JSON.stringify(payload);
  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export const logger = {
  debug: (message: string, meta?: Record<string, unknown>) => emit("debug", message, meta),
  info: (message: string, meta?: Record<string, unknown>) => emit("info", message, meta),
  warn: (message: string, meta?: Record<string, unknown>) => emit("warn", message, meta),
  error: (message: string, meta?: Record<string, unknown>) => emit("error", message, meta),
};
