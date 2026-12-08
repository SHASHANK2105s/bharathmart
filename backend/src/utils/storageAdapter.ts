// Production-ready storage adapter for media and private KYC/dispute documents,
// selected by STORAGE_PROVIDER ("local" | "s3" | "cloudinary").
//
// - "local" (default in dev): public assets stored in backend/uploads/ (/uploads/<file>),
//   private KYC/dispute/RFQ files isolated in backend/uploads/private/ (/api/uploads/private/<file>).
// - "s3": zero-dependency AWS Signature V4 client compatible with AWS S3, Cloudflare R2, and MinIO.
// - "cloudinary": signed HTTPS upload API supporting public or authenticated private assets.

import crypto from "crypto";
import fs from "fs";
import path from "path";

const UPLOAD_DIR = path.join(__dirname, "..", "..", "uploads");
const PRIVATE_UPLOAD_DIR = path.join(UPLOAD_DIR, "private");

function ensureLocalDirs() {
  if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  if (!fs.existsSync(PRIVATE_UPLOAD_DIR)) fs.mkdirSync(PRIVATE_UPLOAD_DIR, { recursive: true });
}

if (getStorageProvider() === "local") {
  ensureLocalDirs();
}

export function getStorageProvider(): "local" | "s3" | "cloudinary" {
  const raw = (process.env.STORAGE_PROVIDER || "local").trim().toLowerCase();
  if (raw === "s3" || raw === "r2") return "s3";
  if (raw === "cloudinary") return "cloudinary";
  return "local";
}

export interface SaveFileOptions {
  isPrivate?: boolean;
}

export interface StoredFile {
  url: string;
  key?: string;
  provider?: "local" | "s3" | "cloudinary";
  isPrivate?: boolean;
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac("sha256", key).update(data).digest();
}

function getS3Config() {
  const bucket = process.env.AWS_S3_BUCKET?.trim();
  const region = (process.env.AWS_REGION || "ap-south-1").trim();
  const accessKeyId = process.env.AWS_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY?.trim();
  const endpoint = process.env.AWS_S3_ENDPOINT?.trim().replace(/\/$/, "");
  const publicBaseUrl = process.env.AWS_S3_PUBLIC_BASE_URL?.trim().replace(/\/$/, "");

  if (!bucket || !accessKeyId || !secretAccessKey) {
    throw new Error(
      "STORAGE_PROVIDER=s3 requires AWS_S3_BUCKET, AWS_ACCESS_KEY_ID, and AWS_SECRET_ACCESS_KEY",
    );
  }
  return { bucket, region, accessKeyId, secretAccessKey, endpoint, publicBaseUrl };
}

function buildS3Target(bucket: string, region: string, key: string, endpoint?: string) {
  const encodedKey = key
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");

  if (endpoint) {
    const parsed = new URL(endpoint);
    return {
      host: parsed.host,
      canonicalUri: `${parsed.pathname.replace(/\/$/, "")}/${bucket}/${encodedKey}`,
      baseOrigin: `${parsed.protocol}//${parsed.host}`,
    };
  }
  const host = `${bucket}.s3.${region}.amazonaws.com`;
  return {
    host,
    canonicalUri: `/${encodedKey}`,
    baseOrigin: `https://${host}`,
  };
}

function signS3Headers(params: {
  method: "PUT" | "GET";
  host: string;
  canonicalUri: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  payloadHash: string;
  contentType?: string;
}) {
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const credentialScope = `${dateStamp}/${params.region}/s3/aws4_request`;

  const headerPairs: Array<[string, string]> = [
    ["host", params.host],
    ["x-amz-content-sha256", params.payloadHash],
    ["x-amz-date", amzDate],
  ];
  if (params.contentType) {
    headerPairs.push(["content-type", params.contentType]);
  }
  headerPairs.sort((a, b) => a[0].localeCompare(b[0]));

  const canonicalHeaders = headerPairs.map(([k, v]) => `${k}:${v}\n`).join("");
  const signedHeaders = headerPairs.map(([k]) => k).join(";");

  const canonicalRequest = [
    params.method,
    params.canonicalUri,
    "",
    canonicalHeaders,
    signedHeaders,
    params.payloadHash,
  ].join("\n");

  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = hmacSha256(`AWS4${params.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, params.region);
  const kService = hmacSha256(kRegion, "s3");
  const kSigning = hmacSha256(kService, "aws4_request");
  const signature = crypto.createHmac("sha256", kSigning).update(stringToSign).digest("hex");

  const headers: Record<string, string> = {
    "x-amz-date": amzDate,
    "x-amz-content-sha256": params.payloadHash,
    Authorization: `AWS4-HMAC-SHA256 Credential=${params.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
  if (params.contentType) {
    headers["Content-Type"] = params.contentType;
  }
  return headers;
}

export function createPresignedS3GetUrl(key: string, expiresSeconds = 120): string {
  const { bucket, region, accessKeyId, secretAccessKey, endpoint } = getS3Config();
  const target = buildS3Target(bucket, region, key, endpoint);
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;

  const queryParams = new URLSearchParams({
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${accessKeyId}/${credentialScope}`,
    "X-Amz-Date": amzDate,
    "X-Amz-Expires": String(Math.max(10, Math.min(3600, expiresSeconds))),
    "X-Amz-SignedHeaders": "host",
  });
  const sortedQuery = Array.from(queryParams.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&");

  const canonicalRequest = [
    "GET",
    target.canonicalUri,
    sortedQuery,
    `host:${target.host}\n`,
    "host",
    "UNSIGNED-PAYLOAD",
  ].join("\n");

  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, "s3");
  const kSigning = hmacSha256(kService, "aws4_request");
  const signature = crypto.createHmac("sha256", kSigning).update(stringToSign).digest("hex");

  return `${target.baseOrigin}${target.canonicalUri}?${sortedQuery}&X-Amz-Signature=${signature}`;
}

function getCloudinaryConfig() {
  if (process.env.CLOUDINARY_URL) {
    const parsed = new URL(process.env.CLOUDINARY_URL);
    return {
      cloudName: parsed.hostname,
      apiKey: decodeURIComponent(parsed.username),
      apiSecret: decodeURIComponent(parsed.password),
    };
  }
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim();
  if (!cloudName || !apiKey || !apiSecret) {
    throw new Error(
      "STORAGE_PROVIDER=cloudinary requires CLOUDINARY_URL or CLOUDINARY_CLOUD_NAME/API_KEY/API_SECRET",
    );
  }
  return { cloudName, apiKey, apiSecret };
}

function getSigningSecret(): string {
  return (
    process.env.JWT_ACCESS_SECRET ||
    process.env.JWT_SECRET ||
    process.env.ENCRYPTION_KEY ||
    "bharathmart-dev-private-upload-key"
  );
}

export function createSignedPrivateDownloadToken(filename: string, expiresInSec = 300): {
  token: string;
  exp: number;
} {
  const cleanName = path.basename(filename);
  const exp = Math.floor(Date.now() / 1000) + expiresInSec;
  const sig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(`${cleanName}:${exp}`)
    .digest("hex");
  return { token: sig, exp };
}

export function verifyPrivateDownloadToken(filename: string, token?: string, exp?: string): boolean {
  if (!token || !exp) return false;
  const expNum = Number(exp);
  if (!Number.isFinite(expNum) || expNum < Math.floor(Date.now() / 1000)) return false;

  const cleanName = path.basename(filename);
  const expected = crypto
    .createHmac("sha256", getSigningSecret())
    .update(`${cleanName}:${expNum}`)
    .digest("hex");

  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function buildAssetUrl(relativePath: string): string {
  const baseUrl = (process.env.PUBLIC_ASSET_BASE_URL || process.env.APP_URL || "").replace(/\/$/, "");
  return baseUrl ? `${baseUrl}${relativePath}` : relativePath;
}

/**
 * Persists a verified upload to the configured storage provider.
 * `verifiedExt` must come from fileValidation.ts magic-byte inspection.
 */
export async function saveFile(
  file: Express.Multer.File,
  verifiedExt: string,
  options: SaveFileOptions = {},
): Promise<StoredFile> {
  const safeExt = verifiedExt.replace(/[^a-z0-9]/gi, "") || "bin";
  const isPrivate = Boolean(options.isPrivate);
  const filename = `${Date.now()}-${crypto.randomUUID().slice(0, 12)}.${safeExt}`;
  const provider = getStorageProvider();

  switch (provider) {
    case "s3": {
      const cfg = getS3Config();
      const key = isPrivate ? `private/${filename}` : `public/${filename}`;
      const target = buildS3Target(cfg.bucket, cfg.region, key, cfg.endpoint);
      const payloadHash = sha256Hex(file.buffer);
      const contentType = file.mimetype || "application/octet-stream";
      const headers = signS3Headers({
        method: "PUT",
        host: target.host,
        canonicalUri: target.canonicalUri,
        region: cfg.region,
        accessKeyId: cfg.accessKeyId,
        secretAccessKey: cfg.secretAccessKey,
        payloadHash,
        contentType,
      });

      const resp = await fetch(`${target.baseOrigin}${target.canonicalUri}`, {
        method: "PUT",
        headers,
        body: new Uint8Array(file.buffer),
      });
      if (!resp.ok) {
        const text = await resp.text().catch(() => "");
        throw new Error(`S3 upload failed (${resp.status}): ${text.slice(0, 200)}`);
      }

      if (isPrivate) {
        return {
          url: buildAssetUrl(`/api/uploads/private/${filename}`),
          key,
          provider: "s3",
          isPrivate: true,
        };
      }
      const publicUrl = cfg.publicBaseUrl
        ? `${cfg.publicBaseUrl}/${key}`
        : `${target.baseOrigin}${target.canonicalUri}`;
      return { url: publicUrl, key, provider: "s3", isPrivate: false };
    }

    case "cloudinary": {
      const cfg = getCloudinaryConfig();
      const timestamp = Math.floor(Date.now() / 1000);
      const folder = isPrivate ? "bharathmart/private" : "bharathmart/public";
      const type = isPrivate ? "authenticated" : "upload";
      const paramsToSign = `folder=${folder}&timestamp=${timestamp}&type=${type}${cfg.apiSecret}`;
      const signature = crypto.createHash("sha1").update(paramsToSign).digest("hex");

      const form = new FormData();
      const blob = new Blob([new Uint8Array(file.buffer)], {
        type: file.mimetype || "application/octet-stream",
      });
      form.append("file", blob, filename);
      form.append("api_key", cfg.apiKey);
      form.append("timestamp", String(timestamp));
      form.append("folder", folder);
      form.append("type", type);
      form.append("signature", signature);

      const resp = await fetch(`https://api.cloudinary.com/v1_1/${cfg.cloudName}/auto/upload`, {
        method: "POST",
        body: form,
      });
      if (!resp.ok) {
        const errBody = await resp.text().catch(() => "");
        throw new Error(`Cloudinary upload failed (${resp.status}): ${errBody.slice(0, 200)}`);
      }
      const result = (await resp.json()) as { secure_url?: string; public_id?: string };
      if (!result.secure_url) {
        throw new Error("Cloudinary response missing secure_url");
      }
      return {
        url: result.secure_url,
        key: result.public_id,
        provider: "cloudinary",
        isPrivate,
      };
    }

    case "local":
    default: {
      ensureLocalDirs();
      const targetDir = isPrivate ? PRIVATE_UPLOAD_DIR : UPLOAD_DIR;
      const filePath = path.join(targetDir, filename);
      fs.writeFileSync(filePath, file.buffer);
      const relativeUrl = isPrivate ? `/api/uploads/private/${filename}` : `/uploads/${filename}`;
      return {
        url: buildAssetUrl(relativeUrl),
        key: isPrivate ? `private/${filename}` : filename,
        provider: "local",
        isPrivate,
      };
    }
  }
}

export function resolveLocalPrivateUploadPath(filename: string): string | null {
  const cleanName = path.basename(filename);
  if (!cleanName || cleanName !== filename || /[\r\n\0\/\\]/.test(cleanName)) {
    return null;
  }
  const fullPath = path.join(PRIVATE_UPLOAD_DIR, cleanName);
  const resolved = path.resolve(fullPath);
  if (!resolved.startsWith(path.resolve(PRIVATE_UPLOAD_DIR))) {
    return null;
  }
  return fs.existsSync(resolved) ? resolved : null;
}

export function getPrivateStorageDownloadTarget(filename: string):
  | { mode: "local"; filePath: string }
  | { mode: "s3_redirect"; signedUrl: string }
  | null {
  const cleanName = path.basename(filename);
  if (!cleanName || cleanName !== filename || /[\r\n\0\/\\]/.test(cleanName)) {
    return null;
  }
  const provider = getStorageProvider();
  if (provider === "s3") {
    return {
      mode: "s3_redirect",
      signedUrl: createPresignedS3GetUrl(`private/${cleanName}`, 120),
    };
  }
  const localPath = resolveLocalPrivateUploadPath(cleanName);
  if (!localPath) return null;
  return { mode: "local", filePath: localPath };
}
