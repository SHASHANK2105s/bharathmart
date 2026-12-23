import { NextFunction, Request, Response } from "express";
import { gzip } from "zlib";

const MIN_COMPRESS_BYTES = 1024;

/**
 * Lightweight zero-dependency gzip middleware for JSON API responses.
 * Shrinks catalog/search/dashboard payloads over WAN links (e.g. Render <-> Nginx / Mobile)
 * by ~75-85% without altering streaming or binary endpoints.
 */
export function gzipJsonMiddleware(req: Request, res: Response, next: NextFunction): void {
  const acceptEncoding = String(req.headers["accept-encoding"] || "");
  if (!/\bgzip\b/i.test(acceptEncoding) || req.method === "HEAD") {
    next();
    return;
  }

  const origJson = res.json.bind(res);
  res.json = ((body?: unknown) => {
    if (res.headersSent || res.getHeader("Content-Encoding")) {
      return origJson(body);
    }

    let serialized: string;
    try {
      serialized = JSON.stringify(body);
    } catch {
      return origJson(body);
    }

    if (!serialized || Buffer.byteLength(serialized, "utf8") < MIN_COMPRESS_BYTES) {
      return origJson(body);
    }

    const buf = Buffer.from(serialized, "utf8");
    gzip(buf, { level: 6 }, (err, compressed) => {
      if (err || res.headersSent) {
        if (!res.headersSent) origJson(body);
        return;
      }
      res.removeHeader("Content-Length");
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Content-Encoding", "gzip");
      res.vary("Accept-Encoding");
      res.send(compressed);
    });
    return res;
  }) as Response["json"];

  next();
}
