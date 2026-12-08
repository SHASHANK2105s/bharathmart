import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import express from "express";
import fs from "fs";
import http from "http";
import path from "path";
import bcrypt from "bcryptjs";
import { prisma } from "../src/lib/prisma";
import { signAccessToken } from "../src/utils/jwt";
import { errorHandler } from "../src/middleware/errorHandler";
import uploadRoutes from "../src/routes/upload.routes";
import { isSafeMediaOrUploadUrl } from "../src/utils/urlValidator";
import {
  createPresignedS3GetUrl,
  createSignedPrivateDownloadToken,
  saveFile,
  verifyPrivateDownloadToken,
} from "../src/utils/storageAdapter";
import { dispatchExternalAlert, getExternalAlertWebhookStatus } from "../src/services/observability.service";

process.env.DATABASE_URL =
  process.env.DATABASE_URL ||
  "postgresql://bharathmart:bharathmart@localhost:5432/bharathmart_v2_dev?schema=public";

// Valid minimal PDF bytes for magic-byte verification
const MINIMAL_PDF_BUFFER = Buffer.from(
  "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 0/Kids[]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF",
  "utf8",
);

async function startUploadTestServer() {
  const app = express();
  app.use(
    "/uploads",
    (req, res, next) => {
      if (req.path === "/private" || req.path.startsWith("/private/")) {
        return res.status(403).json({ error: "Direct access to private uploads is prohibited" });
      }
      next();
    },
    express.static(path.join(__dirname, "..", "uploads")),
  );
  app.use("/api/uploads", uploadRoutes);
  app.use(errorHandler);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

describe("V9 Production Activation — Storage, Private KYC Isolation & Alert Dispatch", () => {
  let server: http.Server;
  let baseUrl = "";
  let sellerToken = "";
  let otherBuyerToken = "";
  let adminToken = "";
  const createdUserIds: string[] = [];
  const createdPrivateFiles: string[] = [];
  const origEnv = { ...process.env };

  beforeAll(async () => {
    process.env.AV_SCAN_MODE = "disabled"; // no local ClamAV daemon in unit test sandbox
    process.env.STORAGE_PROVIDER = "local";

    const passwordHash = await bcrypt.hash("V9TestPass!2026", 4);
    const suffix = Date.now();

    const sellerUser = await prisma.user.create({
      data: {
        email: `v9seller-${suffix}@bharathmart.test`,
        passwordHash,
        role: "SELLER",
        name: "V9 Test Seller",
        sellerProfile: {
          create: {
            companyName: "V9 Test Exports Pvt Ltd",
            storeSlug: `v9-test-seller-${suffix}`,
          },
        },
      },
    });
    createdUserIds.push(sellerUser.id);
    sellerToken = signAccessToken({ sub: sellerUser.id, role: "SELLER" });

    const buyerUser = await prisma.user.create({
      data: {
        email: `v9buyer-${suffix}@bharathmart.test`,
        passwordHash,
        role: "BUYER",
        name: "V9 Test Buyer",
      },
    });
    createdUserIds.push(buyerUser.id);
    otherBuyerToken = signAccessToken({ sub: buyerUser.id, role: "BUYER" });

    const adminUser = await prisma.user.create({
      data: {
        email: `v9admin-${suffix}@bharathmart.test`,
        passwordHash,
        role: "ADMIN",
        name: "V9 Test Admin",
      },
    });
    createdUserIds.push(adminUser.id);
    adminToken = signAccessToken({ sub: adminUser.id, role: "ADMIN" });

    const srv = await startUploadTestServer();
    server = srv.server;
    baseUrl = srv.baseUrl;
  });

  afterAll(async () => {
    process.env = origEnv;
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    for (const file of createdPrivateFiles) {
      const p = path.join(__dirname, "..", "uploads", "private", file);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
    if (createdUserIds.length > 0) {
      await prisma.sellerProfile.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
  });

  it("isolates KYC uploads in /api/uploads/private and enforces strict RBAC + signed download access", async () => {
    const form = new FormData();
    form.append(
      "verificationDoc",
      new Blob([MINIMAL_PDF_BUFFER], { type: "application/pdf" }),
      "gst-certificate.pdf",
    );

    const uploadRes = await fetch(`${baseUrl}/api/uploads/verification-doc`, {
      method: "POST",
      headers: { Authorization: `Bearer ${sellerToken}` },
      body: form,
    });
    expect(uploadRes.status).toBe(201);
    const body = (await uploadRes.json()) as {
      url: string;
      signedUrl: string;
      isPrivate: boolean;
      provider: string;
    };
    expect(body.isPrivate).toBe(true);
    expect(body.provider).toBe("local");
    expect(body.url).toMatch(/^\/api\/uploads\/private\/.+\.pdf$/);
    expect(body.signedUrl).toContain("token=");

    const filename = path.basename(body.url);
    createdPrivateFiles.push(filename);

    // 1. Direct static /uploads/private/* MUST return 403
    const staticAttempt = await fetch(`${baseUrl}/uploads/private/${filename}`);
    expect(staticAttempt.status).toBe(403);

    // 2. Unauthenticated /api/uploads/private/:filename MUST return 401
    const anonAttempt = await fetch(`${baseUrl}${body.url}`);
    expect(anonAttempt.status).toBe(401);

    // 3. Unrelated buyer MUST return 403
    const otherUserAttempt = await fetch(`${baseUrl}${body.url}`, {
      headers: { Authorization: `Bearer ${otherBuyerToken}` },
    });
    expect(otherUserAttempt.status).toBe(403);

    // 4. Signed URL allows scoped retrieval with secure headers
    const signedAttempt = await fetch(`${baseUrl}${body.signedUrl}`);
    expect(signedAttempt.status).toBe(200);
    expect(signedAttempt.headers.get("x-content-type-options")).toBe("nosniff");
    expect(signedAttempt.headers.get("content-security-policy")).toContain("sandbox");

    // 5. Admin staff role is authorized via Bearer JWT
    const adminAttempt = await fetch(`${baseUrl}${body.url}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(adminAttempt.status).toBe(200);
  });

  it("blocks unscanned /verification-doc KYC uploads when NODE_ENV=production and AV_SCAN_MODE=disabled", async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevAv = process.env.AV_SCAN_MODE;
    process.env.NODE_ENV = "production";
    process.env.AV_SCAN_MODE = "disabled";
    delete process.env.ALLOW_UNSCANNED_KYC_IN_PROD;

    try {
      const form = new FormData();
      form.append(
        "verificationDoc",
        new Blob([MINIMAL_PDF_BUFFER], { type: "application/pdf" }),
        "gst.pdf",
      );
      const res = await fetch(`${baseUrl}/api/uploads/verification-doc`, {
        method: "POST",
        headers: { Authorization: `Bearer ${sellerToken}` },
        body: form,
      });
      expect(res.status).toBe(503);
      const errBody = (await res.json()) as { error: string };
      expect(errBody.error).toContain("AV_SCAN_MODE=enforce");
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
      process.env.AV_SCAN_MODE = prevAv;
    }
  });

  it("validates upload URLs safely including private paths and rejects traversal/SSRF", () => {
    expect(isSafeMediaOrUploadUrl("/uploads/product.jpg")).toBe(true);
    expect(isSafeMediaOrUploadUrl("/api/uploads/private/kyc-doc.pdf")).toBe(true);
    expect(isSafeMediaOrUploadUrl("/api/uploads/private/../../etc/passwd")).toBe(false);
    expect(isSafeMediaOrUploadUrl("http://127.0.0.1:4000/secret")).toBe(false);
  });

  it("generates valid AWS SigV4 presigned S3 GET URLs and rejects misconfigured S3 credentials cleanly", async () => {
    process.env.AWS_S3_BUCKET = "bharathmart-prod-assets";
    process.env.AWS_REGION = "ap-south-1";
    process.env.AWS_ACCESS_KEY_ID = "AKIAIOSFODNN7EXAMPLE";
    process.env.AWS_SECRET_ACCESS_KEY = "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY";

    const signedGet = createPresignedS3GetUrl("private/sample-kyc.pdf", 120);
    expect(signedGet).toContain("https://bharathmart-prod-assets.s3.ap-south-1.amazonaws.com/private/sample-kyc.pdf");
    expect(signedGet).toContain("X-Amz-Algorithm=AWS4-HMAC-SHA256");
    expect(signedGet).toContain("X-Amz-Expires=120");
    expect(signedGet).toContain("X-Amz-Signature=");

    const prevProvider = process.env.STORAGE_PROVIDER;
    const prevBucket = process.env.AWS_S3_BUCKET;
    process.env.STORAGE_PROVIDER = "s3";
    delete process.env.AWS_S3_BUCKET;
    await expect(
      saveFile(
        {
          buffer: MINIMAL_PDF_BUFFER,
          mimetype: "application/pdf",
        } as Express.Multer.File,
        "pdf",
      ),
    ).rejects.toThrow("AWS_S3_BUCKET");
    process.env.STORAGE_PROVIDER = prevProvider;
    process.env.AWS_S3_BUCKET = prevBucket;

    const tok = createSignedPrivateDownloadToken("doc.pdf", 60);
    expect(verifyPrivateDownloadToken("doc.pdf", tok.token, String(tok.exp))).toBe(true);
    expect(verifyPrivateDownloadToken("other.pdf", tok.token, String(tok.exp))).toBe(false);
  });

  it("checks external alert webhook SSRF protection and configuration status", async () => {
    delete process.env.ALERT_WEBHOOK_URL;
    expect(getExternalAlertWebhookStatus()).toEqual({ configured: false, provider: "none" });
    expect(
      await dispatchExternalAlert({
        id: "alert-1",
        category: "SYSTEM",
        severity: "CRITICAL",
        title: "Test Alert",
        description: "Test",
      }),
    ).toBe(false);

    process.env.ALERT_WEBHOOK_URL = "http://127.0.0.1:9999/internal-hook";
    expect(getExternalAlertWebhookStatus()).toEqual({ configured: true, provider: "webhook" });
    expect(
      await dispatchExternalAlert({
        id: "alert-2",
        category: "SYSTEM",
        severity: "CRITICAL",
        title: "SSRF Blocked",
        description: "Should not reach loopback",
      }),
    ).toBe(false);

    vi.restoreAllMocks();
    delete process.env.ALERT_WEBHOOK_URL;
  });
});
