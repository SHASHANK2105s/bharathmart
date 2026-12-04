// Perceptual-hash ("pHash") based image similarity for visual search
// (search.routes.ts POST /visual). This replaces the old filename/keyword
// stub with an actual look at pixel content: we decode the uploaded image
// and every candidate product image, reduce each to a small perceptual
// hash, and rank products by Hamming distance between hashes (closer
// distance = visually more similar). Two images that are resized,
// re-compressed, or slightly cropped versions of each other still land
// close together in hash-space, which plain filename/keyword matching
// could never do.
//
// We use Jimp (pure JS, no native build step — important since this app
// may run in constrained/serverless-ish containers where compiling
// something like sharp isn't guaranteed) purely for its built-in
// perceptual-hash plugin. That keeps this "real" (actual image content is
// inspected, not metadata) while staying dependency-light.
//
// Every call site here is designed to degrade gracefully: if Jimp can't
// decode a given image (corrupt file, unsupported sub-format, remote host
// unreachable, request takes too long, ...) we return null/undefined
// instead of throwing, so the route can fall back to the keyword stub for
// that one image (or the whole request) rather than 500ing.

import fs from "fs";
import path from "path";
import axios from "axios";
import { isSafeRemoteUrl } from "./urlValidator";
import { Jimp, compareHashes } from "jimp";

const UPLOAD_DIR = path.join(__dirname, "..", "..", "uploads");

// How long we're willing to wait on a single product image (local disk
// reads are effectively instant; this mostly bounds remote/CDN fetches).
const FETCH_TIMEOUT_MS = 4000;
const MAX_REMOTE_IMAGE_BYTES = 15 * 1024 * 1024; // 15MB guard against huge/hostile responses

/**
 * Perceptual hashes are cheap to compute but product catalogs can be large
 * and the same product image gets compared against on every visual-search
 * request, so we cache hash results in memory keyed by image URL. This is
 * intentionally simple (process-local Map, not Redis) — good enough for a
 * single-instance deploy; see the note in search.routes.ts about
 * persisting this to the DB for multi-instance/horizontal scaling.
 */
const HASH_CACHE_MAX_ENTRIES = 5000;
const HASH_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6h — long enough to matter, short enough that edited/replaced product images don't stay stale forever

interface CacheEntry {
  hash: string | null; // null = "we tried and couldn't hash this image", cached too so we don't retry every request
  cachedAt: number;
}

const hashCache = new Map<string, CacheEntry>();

function getCached(url: string): string | null | undefined {
  const entry = hashCache.get(url);
  if (!entry) return undefined;
  if (Date.now() - entry.cachedAt > HASH_CACHE_TTL_MS) {
    hashCache.delete(url);
    return undefined;
  }
  // Re-insert to mark as recently used (Map preserves insertion order, so
  // this gives us cheap LRU-ish eviction below without extra bookkeeping).
  hashCache.delete(url);
  hashCache.set(url, entry);
  return entry.hash;
}

function setCached(url: string, hash: string | null) {
  if (hashCache.size >= HASH_CACHE_MAX_ENTRIES) {
    const oldestKey = hashCache.keys().next().value;
    if (oldestKey !== undefined) hashCache.delete(oldestKey);
  }
  hashCache.set(url, { hash, cachedAt: Date.now() });
}

/** Resolves an image URL/path stored on a Product to raw bytes. Local
 * uploads (the default STORAGE_PROVIDER) are read straight off disk;
 * anything else (S3/Cloudinary URLs, or the seed data's placeholder URLs)
 * is fetched over HTTP with a timeout + size cap. */
async function loadImageBuffer(imageRef: string): Promise<Buffer | null> {
  try {
    const uploadsMarker = "/uploads/";
    const markerIndex = imageRef.indexOf(uploadsMarker);
    if (markerIndex !== -1 && !imageRef.startsWith("http://") && !imageRef.startsWith("https://")) {
      // Bare local path like "/uploads/xyz.jpg"
      const filename = imageRef.slice(markerIndex + uploadsMarker.length);
      const filePath = path.join(UPLOAD_DIR, filename);
      if (!filePath.startsWith(UPLOAD_DIR)) return null; // guard against path traversal
      return fs.existsSync(filePath) ? fs.readFileSync(filePath) : null;
    }
    if (imageRef.startsWith("http://") || imageRef.startsWith("https://")) {
      const url = new URL(imageRef);
      // If it points at our own /uploads/ path (e.g. http://localhost:4000/uploads/xyz.jpg),
      // read the file directly instead of round-tripping through HTTP.
      if (url.pathname.startsWith(uploadsMarker)) {
        const filename = url.pathname.slice(uploadsMarker.length);
        const filePath = path.resolve(UPLOAD_DIR, path.basename(filename));
        if (!filePath.startsWith(UPLOAD_DIR)) return null;
        return fs.existsSync(filePath) ? fs.readFileSync(filePath) : null;
      }
      if (!isSafeRemoteUrl(imageRef, { allowHttp: process.env.NODE_ENV !== "production" }).safe) {
        return null;
      }
      const response = await axios.get<ArrayBuffer>(imageRef, {
        responseType: "arraybuffer",
        timeout: FETCH_TIMEOUT_MS,
        maxContentLength: MAX_REMOTE_IMAGE_BYTES,
        maxBodyLength: MAX_REMOTE_IMAGE_BYTES,
        validateStatus: (status) => status === 200,
      });
      return Buffer.from(response.data);
    }
    return null;
  } catch {
    return null;
  }
}

/** Computes a perceptual hash directly from already-in-memory bytes
 * (used for the buyer's uploaded query image, which multer already holds
 * in a buffer — no need to round-trip it through disk/HTTP). */
export async function hashImageBuffer(buffer: Buffer): Promise<string | null> {
  try {
    const image = await Jimp.fromBuffer(buffer);
    return image.hash();
  } catch {
    return null;
  }
}

/** Computes (and caches) the perceptual hash for a product image
 * reference, resolving local vs. remote storage as needed. */
export async function hashImageUrl(imageRef: string): Promise<string | null> {
  const cached = getCached(imageRef);
  if (cached !== undefined) return cached;

  const buffer = await loadImageBuffer(imageRef);
  const hash = buffer ? await hashImageBuffer(buffer) : null;
  setCached(imageRef, hash);
  return hash;
}

/** Normalized similarity distance between two pHashes: 0 = identical
 * image content, 1 = maximally different. Mirrors Jimp's own
 * `compareHashes`, wrapped so a malformed hash never throws mid-request. */
export function hashDistance(a: string, b: string): number {
  try {
    return compareHashes(a, b);
  } catch {
    return 1;
  }
}

/** Small concurrency-limited map so hashing a page of candidate products
 * doesn't fire off unbounded parallel disk/network reads. */
export async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let nextIndex = 0;
  async function worker() {
    while (nextIndex < items.length) {
      const current = nextIndex++;
      results[current] = await fn(items[current]);
    }
  }
  const workers = Array.from({ length: Math.min(limit, items.length) }, worker);
  await Promise.all(workers);
  return results;
}
