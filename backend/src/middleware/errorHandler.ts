import { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { MulterError } from "multer";
import { Prisma } from "@prisma/client";

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(err: unknown, req: Request, res: Response, next: NextFunction) {
  if (err instanceof ZodError) {
    const flattened = err.flatten();
    // Surface the first field-level message as `error` so callers that only
    // read `err.response.data.error` (rather than walking `details`) still
    // get something actionable like "Enter a valid email address" instead
    // of the generic "Validation failed".
    const firstFieldError = Object.values(flattened.fieldErrors).flat()[0];
    return res.status(400).json({
      error: firstFieldError || flattened.formErrors[0] || "Validation failed",
      details: flattened,
    });
  }

  // Multer errors (e.g. "File too large") were previously falling through
  // to the generic 500 path below instead of a proper 4xx (see report
  // section 6.2 — not a vulnerability, but a correctness issue worth fixing
  // alongside it).
  if (err instanceof MulterError) {
    const status = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
    return res.status(status).json({ error: err.message });
  }

  // Known Prisma database errors were previously falling straight through
  // to the generic 500 below too — e.g. deleting a Product that still has
  // orders/wishlist entries/questions against it (all required, Restrict-
  // on-delete relations) throws a raw foreign-key-violation error with no
  // handling anywhere, so a seller trying to remove an old listing got an
  // opaque "Internal server error" instead of a reason. Same for a race on
  // a unique field (e.g. two admins creating the same coupon code at once)
  // or updating/deleting a row that's already gone.
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2003") {
      return res.status(409).json({
        error: "This can't be deleted or changed because other records still reference it.",
      });
    }
    if (err.code === "P2002") {
      const target = err.meta?.target;
      const field = Array.isArray(target) ? target.join(", ") : "value";
      return res.status(409).json({ error: `A record with this ${field} already exists.` });
    }
    if (err.code === "P2025") {
      return res.status(404).json({ error: "Not found." });
    }
  }

  // Gracefully handle database connection/initialization issues
  if (err instanceof Prisma.PrismaClientInitializationError) {
    return res.status(503).json({
      error: "Database service temporarily unavailable. Please retry in a few moments.",
    });
  }

  // Honor explicit 4xx client errors attached to Error instances (e.g. from $transaction guards)
  const explicitStatus =
    typeof (err as { status?: unknown; statusCode?: unknown })?.status === "number"
      ? ((err as { status: number }).status)
      : typeof (err as { statusCode?: unknown })?.statusCode === "number"
      ? ((err as { statusCode: number }).statusCode)
      : null;
  if (explicitStatus && explicitStatus >= 400 && explicitStatus < 500) {
    const msg = err instanceof Error ? err.message : "Request rejected";
    return res.status(explicitStatus).json({ error: msg });
  }

  // eslint-disable-next-line no-console
  console.error(err);

  // Finding 6 (MEDIUM): previously err.message was returned to the client
  // in every environment, including production, which can leak internal
  // detail (Prisma model/method names, constraint descriptions, DB
  // host/port on a connectivity failure, etc). In production, return a
  // generic message and rely on the console.error above (or a
  // log-aggregator/Sentry integration) for the real detail server-side.
  const isProduction = process.env.NODE_ENV === "production";
  const message = !isProduction && err instanceof Error ? err.message : "Internal server error";
  return res.status(500).json({ error: message });
}
