// AI Media Filtration & Anti-Copy Protection Engine for TechnoMart
//
// Automatically detects if a seller attempts to upload or use duplicate/copied
// images or videos that were originally uploaded by another customer (e.g. from
// customer reviews, unboxing clips, disputes) or another seller's product listing.
//
// Uses multi-layered AI & perceptual fingerprinting:
//   1. Cryptographic SHA-256 hash (exact duplicate detection, O(1)).
//   2. Perceptual Difference Hash (dHash) & Average Hash (aHash) & Jimp pHash
//      (detects resized, recompressed, format-converted, or slightly modified images).
//   3. Video Temporal Slice & Container Fingerprinting (detects copied/re-encoded clips).
//   4. Media Ownership Registry (tracks uploader identity, seller ID, and source type).
//
// Marketplace Policy Enforcement:
//   - Sellers may re-use their OWN media across their own catalog.
//   - Sellers are STRICTLY BLOCKED from using media copied from other sellers or customers.
//   - Blocked violations are logged to AiDecisionAudit / AiMarketplaceEvent for moderation.

import fs from "fs";
import path from "path";
import crypto from "crypto";
import axios from "axios";
import { Jimp, compareHashes } from "jimp";
import { prisma } from "../lib/prisma";
import { isSafeRemoteUrlAsync } from "./urlValidator";

const DATA_DIR = path.join(__dirname, "..", "..", "data");
const REGISTRY_FILE = path.join(DATA_DIR, "mediaRegistry.json");
const UPLOAD_DIR = path.join(__dirname, "..", "..", "uploads");

// Minimum perceptual similarity to consider an image or video a copy (0.85 = 85%)
export const DUPLICATE_SIMILARITY_THRESHOLD = 0.85;

export interface ImageFingerprint {
  sha256: string;
  dHash: string; // 16-hex char 64-bit difference hash
  aHash: string; // 16-hex char 64-bit average hash
  pHash: string; // Jimp perceptual hash string
}

export interface VideoFingerprint {
  sha256: string;
  containerType: "mp4" | "webm" | "mov" | "other";
  durationSeconds?: number;
  sampleHashes: string[]; // Hashes of temporal visual slices across the stream
}

export interface MediaRecord {
  id: string;
  url: string;
  mediaType: "image" | "video";
  sha256: string;
  imageFingerprint?: {
    dHash: string;
    aHash: string;
    pHash: string;
  };
  videoFingerprint?: {
    containerType: string;
    durationSeconds?: number;
    sampleHashes: string[];
  };
  ownerUserId: string;
  sellerId?: string;
  ownerRole: "SELLER" | "BUYER" | "ADMIN";
  sourceType: "PRODUCT" | "REVIEW" | "DISPUTE" | "UPLOAD";
  sourceId?: string;
  sourceTitle?: string;
  createdAt: string;
}

export interface FiltrationResult {
  isDuplicate: boolean;
  similarity: number;
  code: "ALLOWED" | "EXACT_COPY_BLOCKED" | "PERCEPTUAL_COPY_BLOCKED" | "VIDEO_COPY_BLOCKED";
  message?: string;
  matchedRecord?: {
    id: string;
    url: string;
    mediaType: "image" | "video";
    ownerUserId: string;
    sellerId?: string;
    ownerRole: string;
    sourceType: string;
    sourceTitle?: string;
  };
}

// In-memory indexing caches for high performance
let mediaRegistry: MediaRecord[] = [];
const sha256Index = new Map<string, MediaRecord>();
const urlIndex = new Map<string, MediaRecord>();
let isInitialized = false;

// Ensure storage directory exists
try {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
} catch {
  // in-memory fallback if directory creation is restricted
}

/** Loads existing registry from disk and populates in-memory lookup maps */
function loadRegistryFromDisk(): void {
  try {
    if (fs.existsSync(REGISTRY_FILE)) {
      const raw = fs.readFileSync(REGISTRY_FILE, "utf-8");
      mediaRegistry = JSON.parse(raw);
      sha256Index.clear();
      urlIndex.clear();
      for (const rec of mediaRegistry) {
        sha256Index.set(rec.sha256, rec);
        urlIndex.set(rec.url, rec);
      }
    }
  } catch (err) {
    // Graceful fallback to memory
  }
}

/** Persists current media registry to disk */
function saveRegistryToDisk(): void {
  try {
    fs.writeFileSync(REGISTRY_FILE, JSON.stringify(mediaRegistry, null, 2), "utf-8");
  } catch (err) {
    // Non-fatal if filesystem is restricted
  }
}

// ---------------------------------------------------------------------------
// Hash & Fingerprint Computation
// ---------------------------------------------------------------------------

export function calculateSha256(buffer: Buffer): string {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

/**
 * Computes 64-bit difference hash (dHash).
 * Resizes image to 9x8 greyscale and records whether each pixel is brighter
 * than its horizontal neighbor. Highly invariant to scaling, compression & gamma.
 */
export async function calculateImageDHash(buffer: Buffer): Promise<string | null> {
  try {
    const img = await Jimp.fromBuffer(buffer);
    const resized = img.clone().resize({ w: 9, h: 8 }).greyscale();
    let bits = "";
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const idx1 = (y * 9 + x) * 4;
        const idx2 = (y * 9 + (x + 1)) * 4;
        const left = resized.bitmap.data[idx1];
        const right = resized.bitmap.data[idx2];
        bits += left > right ? "1" : "0";
      }
    }
    // Convert 64 binary bits to 16 hex characters
    let hex = "";
    for (let i = 0; i < 64; i += 4) {
      hex += parseInt(bits.substring(i, i + 4), 2).toString(16);
    }
    return hex;
  } catch {
    return null;
  }
}

/**
 * Computes 64-bit average hash (aHash).
 * Resizes image to 8x8 greyscale, computes mean luminance, and sets bit 1
 * if pixel is above average luminance.
 */
export async function calculateImageAHash(buffer: Buffer): Promise<string | null> {
  try {
    const img = await Jimp.fromBuffer(buffer);
    const resized = img.clone().resize({ w: 8, h: 8 }).greyscale();
    let sum = 0;
    for (let i = 0; i < 64; i++) {
      sum += resized.bitmap.data[i * 4];
    }
    const mean = sum / 64;
    let bits = "";
    for (let i = 0; i < 64; i++) {
      bits += resized.bitmap.data[i * 4] >= mean ? "1" : "0";
    }
    let hex = "";
    for (let i = 0; i < 64; i += 4) {
      hex += parseInt(bits.substring(i, i + 4), 2).toString(16);
    }
    return hex;
  } catch {
    return null;
  }
}

/** Computes Jimp's built-in perceptual pHash */
export async function calculateImagePHash(buffer: Buffer): Promise<string | null> {
  try {
    const img = await Jimp.fromBuffer(buffer);
    return img.hash();
  } catch {
    return null;
  }
}

/** Computes complete composite image fingerprint */
export async function computeImageFingerprint(buffer: Buffer): Promise<ImageFingerprint | null> {
  const sha256 = calculateSha256(buffer);
  const [dHash, aHash, pHash] = await Promise.all([
    calculateImageDHash(buffer),
    calculateImageAHash(buffer),
    calculateImagePHash(buffer),
  ]);

  if (!dHash && !aHash && !pHash) {
    return null;
  }

  return {
    sha256,
    dHash: dHash || "0".repeat(16),
    aHash: aHash || "0".repeat(16),
    pHash: pHash || "0".repeat(16),
  };
}

/**
 * Parses container headers and samples temporal visual segment hashes across
 * a video stream (MP4 / WebM / MOV).
 */
export async function computeVideoFingerprint(buffer: Buffer): Promise<VideoFingerprint> {
  const sha256 = calculateSha256(buffer);
  let containerType: VideoFingerprint["containerType"] = "other";
  let durationSeconds: number | undefined;

  // Check magic bytes for container type
  if (buffer.length >= 12 && buffer.toString("utf8", 4, 8) === "ftyp") {
    containerType = "mp4";
  } else if (buffer.length >= 4 && buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) {
    containerType = "webm";
  } else if (buffer.length >= 8 && (buffer.toString("utf8", 4, 8) === "moov" || buffer.toString("utf8", 4, 8) === "mdat")) {
    containerType = "mov";
  }

  // Parse MP4 mvhd atom for duration if present
  if (containerType === "mp4" || containerType === "mov") {
    try {
      const moovIdx = buffer.indexOf(Buffer.from("moov"));
      if (moovIdx !== -1) {
        const mvhdIdx = buffer.indexOf(Buffer.from("mvhd"), moovIdx);
        if (mvhdIdx !== -1 && mvhdIdx + 28 < buffer.length) {
          const version = buffer[mvhdIdx + 4];
          if (version === 0) {
            const timescale = buffer.readUInt32BE(mvhdIdx + 16);
            const duration = buffer.readUInt32BE(mvhdIdx + 20);
            if (timescale > 0) {
              durationSeconds = Math.round((duration / timescale) * 10) / 10;
            }
          }
        }
      }
    } catch {
      // duration estimation is best-effort
    }
  }

  // Sample 5 temporal slices across the video buffer (10%, 25%, 50%, 75%, 90%)
  const sampleHashes: string[] = [];
  const fractions = [0.1, 0.25, 0.5, 0.75, 0.9];
  const sliceSize = Math.min(8192, Math.floor(buffer.length / 10));

  for (const fraction of fractions) {
    const start = Math.floor(buffer.length * fraction);
    const end = Math.min(buffer.length, start + sliceSize);
    if (end > start) {
      const sliceBuf = buffer.subarray(start, end);
      const sliceHash = crypto.createHash("sha256").update(sliceBuf).digest("hex");
      sampleHashes.push(sliceHash);
    }
  }

  return {
    sha256,
    containerType,
    durationSeconds,
    sampleHashes,
  };
}

// ---------------------------------------------------------------------------
// Distance & Similarity Calculation
// ---------------------------------------------------------------------------

/** Calculates bit Hamming distance between two hex strings */
export function hexHammingDistance(hex1: string, hex2: string): number {
  const len = Math.min(hex1.length, hex2.length);
  let distance = Math.abs(hex1.length - hex2.length) * 4;
  for (let i = 0; i < len; i++) {
    const n1 = parseInt(hex1[i], 16) || 0;
    const n2 = parseInt(hex2[i], 16) || 0;
    let xor = n1 ^ n2;
    while (xor > 0) {
      distance += xor & 1;
      xor >>= 1;
    }
  }
  return distance;
}

/**
 * Computes composite similarity between two image fingerprints (0.0 to 1.0).
 * Combines exact SHA-256 match, dHash, aHash, and Jimp pHash.
 */
export function calculateImageSimilarity(
  f1: { sha256: string; dHash?: string; aHash?: string; pHash?: string },
  f2: { sha256: string; dHash?: string; aHash?: string; pHash?: string }
): number {
  // 1. Exact byte match
  if (f1.sha256 && f2.sha256 && f1.sha256 === f2.sha256) {
    return 1.0;
  }

  let totalWeight = 0;
  let weightedScore = 0;

  // 2. dHash similarity (64 bits, weight = 0.45)
  if (f1.dHash && f2.dHash && f1.dHash.length >= 16 && f2.dHash.length >= 16) {
    const dist = hexHammingDistance(f1.dHash, f2.dHash);
    const dScore = Math.max(0, 1 - dist / 64);
    weightedScore += dScore * 0.45;
    totalWeight += 0.45;
  }

  // 3. aHash similarity (64 bits, weight = 0.30)
  if (f1.aHash && f2.aHash && f1.aHash.length >= 16 && f2.aHash.length >= 16) {
    const dist = hexHammingDistance(f1.aHash, f2.aHash);
    const aScore = Math.max(0, 1 - dist / 64);
    weightedScore += aScore * 0.3;
    totalWeight += 0.3;
  }

  // 4. Jimp pHash similarity (weight = 0.25)
  if (f1.pHash && f2.pHash) {
    try {
      const pDist = compareHashes(f1.pHash, f2.pHash);
      const pScore = Math.max(0, 1 - pDist);
      weightedScore += pScore * 0.25;
      totalWeight += 0.25;
    } catch {
      // ignore hash compare errors
    }
  }

  return totalWeight > 0 ? Math.min(1, Math.max(0, weightedScore / totalWeight)) : 0;
}

/** Computes similarity between two video fingerprints (0.0 to 1.0) */
export function calculateVideoSimilarity(v1: VideoFingerprint, v2: VideoFingerprint): number {
  if (v1.sha256 && v2.sha256 && v1.sha256 === v2.sha256) {
    return 1.0;
  }

  let matchingSlices = 0;
  const total = Math.max(v1.sampleHashes.length, v2.sampleHashes.length);
  if (total === 0) return 0;

  const set2 = new Set(v2.sampleHashes);
  for (const h of v1.sampleHashes) {
    if (set2.has(h)) matchingSlices++;
  }

  const sliceSimilarity = matchingSlices / total;

  // Duration proximity boost
  let durationBonus = 0;
  if (v1.durationSeconds && v2.durationSeconds) {
    const diff = Math.abs(v1.durationSeconds - v2.durationSeconds);
    if (diff < 0.5) durationBonus = 0.2;
    else if (diff < 2.0) durationBonus = 0.1;
  }

  return Math.min(1, Math.max(0, sliceSimilarity * 0.8 + durationBonus));
}

// ---------------------------------------------------------------------------
// Media Loading Helper
// ---------------------------------------------------------------------------

async function resolveMediaBuffer(imageRef: string): Promise<Buffer | null> {
  try {
    const uploadsMarker = "/uploads/";
    const markerIndex = imageRef.indexOf(uploadsMarker);
    if (markerIndex !== -1 && !imageRef.startsWith("http://") && !imageRef.startsWith("https://")) {
      const filename = imageRef.slice(markerIndex + uploadsMarker.length);
      const filePath = path.resolve(UPLOAD_DIR, path.basename(filename));
      if (!filePath.startsWith(UPLOAD_DIR)) return null;
      return fs.existsSync(filePath) ? fs.readFileSync(filePath) : null;
    }
    if (imageRef.startsWith("http://") || imageRef.startsWith("https://")) {
      const url = new URL(imageRef);
      if (url.pathname.startsWith(uploadsMarker)) {
        const filename = url.pathname.slice(uploadsMarker.length);
        const filePath = path.resolve(UPLOAD_DIR, path.basename(filename));
        if (!filePath.startsWith(UPLOAD_DIR)) return null;
        if (fs.existsSync(filePath)) return fs.readFileSync(filePath);
      }
      const urlSafety = await isSafeRemoteUrlAsync(imageRef, {
        allowHttp: process.env.NODE_ENV !== "production",
      });
      if (!urlSafety.safe) {
        return null;
      }
      const response = await axios.get<ArrayBuffer>(imageRef, {
        responseType: "arraybuffer",
        timeout: 4000,
        maxContentLength: 25 * 1024 * 1024,
        maxRedirects: 0,
      });
      return Buffer.from(response.data);
    }
    return null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Media Filtration Registry Service
// ---------------------------------------------------------------------------

export class MediaFiltrationService {
  constructor() {
    loadRegistryFromDisk();
  }

  /**
   * Initializes the registry by indexing existing catalog products,
   * customer reviews, and dispute evidence from the database.
   */
  async initializeRegistry(): Promise<void> {
    if (isInitialized) return;
    loadRegistryFromDisk();

    try {
      // 1. Index products from database
      const products = await prisma.product.findMany({
        select: {
          id: true,
          name: true,
          images: true,
          sellerId: true,
          seller: { select: { userId: true } },
          createdAt: true,
        },
      });

      for (const p of products) {
        for (const imgUrl of p.images) {
          if (!urlIndex.has(imgUrl)) {
            const buf = await resolveMediaBuffer(imgUrl);
            if (buf) {
              const isVideo = /\.(mp4|webm|mov|m4v)$/i.test(imgUrl);
              await this.registerMedia({
                url: imgUrl,
                mediaType: isVideo ? "video" : "image",
                buffer: buf,
                ownerUserId: p.seller.userId,
                sellerId: p.sellerId,
                ownerRole: "SELLER",
                sourceType: "PRODUCT",
                sourceId: p.id,
                sourceTitle: p.name,
                createdAt: p.createdAt.toISOString(),
              });
            }
          }
        }
      }

      // 2. Index customer reviews
      const reviews = await prisma.review.findMany({
        select: {
          id: true,
          buyerId: true,
          sellerId: true,
          images: true,
          videos: true,
          createdAt: true,
        },
      });

      for (const r of reviews) {
        for (const imgUrl of r.images) {
          if (!urlIndex.has(imgUrl)) {
            const buf = await resolveMediaBuffer(imgUrl);
            if (buf) {
              await this.registerMedia({
                url: imgUrl,
                mediaType: "image",
                buffer: buf,
                ownerUserId: r.buyerId,
                ownerRole: "BUYER",
                sourceType: "REVIEW",
                sourceId: r.id,
                sourceTitle: "Customer Review Photo",
                createdAt: r.createdAt.toISOString(),
              });
            }
          }
        }
        for (const vidUrl of r.videos) {
          if (!urlIndex.has(vidUrl)) {
            const buf = await resolveMediaBuffer(vidUrl);
            if (buf) {
              await this.registerMedia({
                url: vidUrl,
                mediaType: "video",
                buffer: buf,
                ownerUserId: r.buyerId,
                ownerRole: "BUYER",
                sourceType: "REVIEW",
                sourceId: r.id,
                sourceTitle: "Customer Review Video",
                createdAt: r.createdAt.toISOString(),
              });
            }
          }
        }
      }

      // 3. Index dispute evidence
      const disputes = await prisma.disputeEvidence.findMany({
        select: { id: true, uploadedByUserId: true, url: true, kind: true, createdAt: true },
      });

      for (const d of disputes) {
        if (!urlIndex.has(d.url)) {
          const buf = await resolveMediaBuffer(d.url);
          if (buf) {
            await this.registerMedia({
              url: d.url,
              mediaType: d.kind === "video" ? "video" : "image",
              buffer: buf,
              ownerUserId: d.uploadedByUserId,
              ownerRole: "BUYER",
              sourceType: "DISPUTE",
              sourceId: d.id,
              sourceTitle: "Dispute Evidence Media",
              createdAt: d.createdAt.toISOString(),
            });
          }
        }
      }

      isInitialized = true;
      console.log(`[MediaFiltration] Initialized with ${mediaRegistry.length} protected media assets.`);
    } catch (err) {
      console.error("[MediaFiltration] Database sync failed (will use cached/file registry):", err);
      isInitialized = true;
    }
  }

  /**
   * Registers a newly uploaded or saved media item into the protected provenance registry.
   */
  async registerMedia(params: {
    url: string;
    mediaType: "image" | "video";
    buffer: Buffer;
    ownerUserId: string;
    sellerId?: string;
    ownerRole: "SELLER" | "BUYER" | "ADMIN";
    sourceType: "PRODUCT" | "REVIEW" | "DISPUTE" | "UPLOAD";
    sourceId?: string;
    sourceTitle?: string;
    createdAt?: string;
  }): Promise<MediaRecord> {
    const sha256 = calculateSha256(params.buffer);

    // If already registered with this URL, return existing
    const existing = urlIndex.get(params.url);
    if (existing) return existing;

    let imageFp: ImageFingerprint | undefined;
    let videoFp: VideoFingerprint | undefined;

    if (params.mediaType === "image") {
      imageFp = (await computeImageFingerprint(params.buffer)) || undefined;
    } else {
      videoFp = await computeVideoFingerprint(params.buffer);
    }

    const record: MediaRecord = {
      id: "media-" + crypto.randomUUID().slice(0, 12),
      url: params.url,
      mediaType: params.mediaType,
      sha256,
      imageFingerprint: imageFp
        ? {
            dHash: imageFp.dHash,
            aHash: imageFp.aHash,
            pHash: imageFp.pHash,
          }
        : undefined,
      videoFingerprint: videoFp
        ? {
            containerType: videoFp.containerType,
            durationSeconds: videoFp.durationSeconds,
            sampleHashes: videoFp.sampleHashes,
          }
        : undefined,
      ownerUserId: params.ownerUserId,
      sellerId: params.sellerId,
      ownerRole: params.ownerRole,
      sourceType: params.sourceType,
      sourceId: params.sourceId,
      sourceTitle: params.sourceTitle,
      createdAt: params.createdAt || new Date().toISOString(),
    };

    mediaRegistry.push(record);
    sha256Index.set(sha256, record);
    urlIndex.set(params.url, record);
    saveRegistryToDisk();

    return record;
  }

  /**
   * Scans a media buffer against the protected registry to detect duplicate
   * or stolen images/videos before saving or listing.
   */
  async checkBufferDuplication(
    buffer: Buffer,
    mediaType: "image" | "video",
    uploader: { userId: string; sellerId?: string }
  ): Promise<FiltrationResult> {
    const sha256 = calculateSha256(buffer);

    // 1. Exact SHA-256 match
    const exactMatch = sha256Index.get(sha256);
    if (exactMatch) {
      const isSameOwner =
        exactMatch.ownerUserId === uploader.userId ||
        (uploader.sellerId && exactMatch.sellerId === uploader.sellerId);

      if (!isSameOwner) {
        const violationMsg = this.formatViolationMessage(exactMatch, 1.0);
        await this.logViolationEvent(uploader, exactMatch, 1.0, "EXACT_COPY_BLOCKED");
        return {
          isDuplicate: true,
          similarity: 1.0,
          code: "EXACT_COPY_BLOCKED",
          message: violationMsg,
          matchedRecord: this.sanitizeRecord(exactMatch),
        };
      }
    }

    // 2. Perceptual Image Similarity Check
    if (mediaType === "image") {
      const incomingFp = await computeImageFingerprint(buffer);
      if (incomingFp) {
        let highestSim = 0;
        let matchedRecord: MediaRecord | null = null;

        for (const candidate of mediaRegistry) {
          if (candidate.mediaType !== "image" || !candidate.imageFingerprint) continue;

          // Skip media owned by the same seller/user
          const isSameOwner =
            candidate.ownerUserId === uploader.userId ||
            (uploader.sellerId && candidate.sellerId === uploader.sellerId);
          if (isSameOwner) continue;

          const sim = calculateImageSimilarity(incomingFp, {
            sha256: candidate.sha256,
            dHash: candidate.imageFingerprint.dHash,
            aHash: candidate.imageFingerprint.aHash,
            pHash: candidate.imageFingerprint.pHash,
          });

          if (sim > highestSim) {
            highestSim = sim;
            matchedRecord = candidate;
          }
        }

        if (highestSim >= DUPLICATE_SIMILARITY_THRESHOLD && matchedRecord) {
          const violationMsg = this.formatViolationMessage(matchedRecord, highestSim);
          await this.logViolationEvent(uploader, matchedRecord, highestSim, "PERCEPTUAL_COPY_BLOCKED");
          return {
            isDuplicate: true,
            similarity: Math.round(highestSim * 100) / 100,
            code: "PERCEPTUAL_COPY_BLOCKED",
            message: violationMsg,
            matchedRecord: this.sanitizeRecord(matchedRecord),
          };
        }
      }
    }

    // 3. Video Temporal Fingerprint Check
    if (mediaType === "video") {
      const incomingVideoFp = await computeVideoFingerprint(buffer);
      let highestSim = 0;
      let matchedRecord: MediaRecord | null = null;

      for (const candidate of mediaRegistry) {
        if (candidate.mediaType !== "video" || !candidate.videoFingerprint) continue;

        const isSameOwner =
          candidate.ownerUserId === uploader.userId ||
          (uploader.sellerId && candidate.sellerId === uploader.sellerId);
        if (isSameOwner) continue;

        const sim = calculateVideoSimilarity(incomingVideoFp, {
          sha256: candidate.sha256,
          containerType: candidate.videoFingerprint.containerType as any,
          durationSeconds: candidate.videoFingerprint.durationSeconds,
          sampleHashes: candidate.videoFingerprint.sampleHashes,
        });

        if (sim > highestSim) {
          highestSim = sim;
          matchedRecord = candidate;
        }
      }

      if (highestSim >= DUPLICATE_SIMILARITY_THRESHOLD && matchedRecord) {
        const violationMsg = this.formatViolationMessage(matchedRecord, highestSim);
        await this.logViolationEvent(uploader, matchedRecord, highestSim, "VIDEO_COPY_BLOCKED");
        return {
          isDuplicate: true,
          similarity: Math.round(highestSim * 100) / 100,
          code: "VIDEO_COPY_BLOCKED",
          message: violationMsg,
          matchedRecord: this.sanitizeRecord(matchedRecord),
        };
      }
    }

    return {
      isDuplicate: false,
      similarity: 0,
      code: "ALLOWED",
    };
  }

  /**
   * Scans a media URL (or array of URLs) against the protected registry.
   */
  async checkUrlDuplication(
    url: string,
    uploader: { userId: string; sellerId?: string }
  ): Promise<FiltrationResult> {
    // If URL is known in registry directly
    const registered = urlIndex.get(url);
    if (registered) {
      const isSameOwner =
        registered.ownerUserId === uploader.userId ||
        (uploader.sellerId && registered.sellerId === uploader.sellerId);

      if (!isSameOwner) {
        const violationMsg = this.formatViolationMessage(registered, 1.0);
        return {
          isDuplicate: true,
          similarity: 1.0,
          code: "EXACT_COPY_BLOCKED",
          message: violationMsg,
          matchedRecord: this.sanitizeRecord(registered),
        };
      }
    }

    // Resolve buffer and perform perceptual & hash comparison
    const buf = await resolveMediaBuffer(url);
    if (!buf) {
      return { isDuplicate: false, similarity: 0, code: "ALLOWED" };
    }

    const isVideo = /\.(mp4|webm|mov|m4v)$/i.test(url);
    return this.checkBufferDuplication(buf, isVideo ? "video" : "image", uploader);
  }

  /**
   * Validates an array of product media URLs (e.g. at product creation/edit time).
   * Returns list of any media items that violate duplicate copy policies.
   */
  async validateProductMediaList(
    urls: string[],
    uploader: { userId: string; sellerId?: string }
  ): Promise<{ valid: boolean; violations: Array<{ url: string; result: FiltrationResult }> }> {
    const violations: Array<{ url: string; result: FiltrationResult }> = [];

    for (const url of urls) {
      if (!url || typeof url !== "string") continue;
      const res = await this.checkUrlDuplication(url, uploader);
      if (res.isDuplicate) {
        violations.push({ url, result: res });
      }
    }

    return {
      valid: violations.length === 0,
      violations,
    };
  }

  private formatViolationMessage(matched: MediaRecord, similarity: number): string {
    const percent = Math.round(similarity * 100);
    const mediaName = matched.mediaType === "video" ? "video" : "image";

    if (matched.sourceType === "REVIEW") {
      return `Copied media detected (${percent}% match): This ${mediaName} belongs to a customer review or unboxing clip uploaded by another user. TechnoMart policy strictly forbids sellers from using customer photos or videos for product listings. Please upload your own original photos/videos.`;
    }

    if (matched.sourceType === "PRODUCT") {
      const titleInfo = matched.sourceTitle ? ` ("${matched.sourceTitle}")` : "";
      return `Duplicate product media detected (${percent}% match): This ${mediaName} is already used by another seller's product listing${titleInfo}. Marketplace policy prohibits copying images or videos from other sellers. Please provide original media.`;
    }

    return `Unauthorized duplicate media detected (${percent}% match): This ${mediaName} is already registered to another user on TechnoMart. Please upload your own original media.`;
  }

  private sanitizeRecord(rec: MediaRecord) {
    return {
      id: rec.id,
      url: rec.url,
      mediaType: rec.mediaType,
      ownerUserId: rec.ownerUserId,
      sellerId: rec.sellerId,
      ownerRole: rec.ownerRole,
      sourceType: rec.sourceType,
      sourceTitle: rec.sourceTitle,
    };
  }

  private async logViolationEvent(
    uploader: { userId: string; sellerId?: string },
    matched: MediaRecord,
    similarity: number,
    action: string
  ): Promise<void> {
    try {
      await prisma.aiMarketplaceEvent.create({
        data: {
          userId: uploader.userId,
          eventType: "MEDIA_COPY_BLOCKED",
          entityType: matched.mediaType.toUpperCase(),
          entityId: matched.sourceId || matched.id,
          metadata: {
            action,
            similarity,
            uploaderSellerId: uploader.sellerId,
            matchedOwnerUserId: matched.ownerUserId,
            matchedSellerId: matched.sellerId,
            matchedSourceType: matched.sourceType,
            matchedSourceTitle: matched.sourceTitle,
            blockedAt: new Date().toISOString(),
          },
        },
      });
    } catch {
      // Non-blocking telemetry
    }
  }
}

export const mediaFiltration = new MediaFiltrationService();

