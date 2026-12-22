#!/usr/bin/env node
/**
 * Full-stack built smoke test across:
 * 1. Frontend production bundle (frontend/dist served over HTTP)
 * 2. Backend production bundle (backend/dist/index.js against PostgreSQL)
 * 3. CRM server (crm/server.js against an isolated temp SQLite DB)
 *
 * Uses ephemeral ports and temp directories so it never collides with running dev instances.
 */
const assert = require("assert");
const { spawn } = require("child_process");
const fs = require("fs");
const http = require("http");
const net = require("net");
const os = require("os");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");

function parseEnvFile(filePath) {
  const out = {};
  if (!fs.existsSync(filePath)) return out;
  for (const rawLine of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function startStaticServer(distDir, port) {
  const MIME = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".webmanifest": "application/manifest+json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".ico": "image/x-icon",
  };
  const server = http.createServer((req, res) => {
    const reqPath = decodeURIComponent((req.url || "/").split("?")[0]);
    const safeRel = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, "").replace(/^[/\\]+/, "");
    let filePath = path.join(distDir, safeRel || "index.html");
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(distDir, "index.html");
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
    fs.createReadStream(filePath).pipe(res);
  });
  return new Promise((resolve, reject) => {
    server.on("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

async function waitForHttp(url, timeoutMs = 45000) {
  const start = Date.now();
  let lastErr = null;
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return res;
      lastErr = new Error(`HTTP ${res.status}`);
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for ${url}: ${lastErr ? lastErr.message : "no response"}`);
}

async function checkJson(name, url, expectedStatuses = [200]) {
  const res = await fetch(url);
  assert(
    expectedStatuses.includes(res.status),
    `${name}: expected status [${expectedStatuses.join(",")}], got ${res.status} from ${url}`
  );
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  console.log(`PASS [${res.status}] ${name}`);
  return { status: res.status, json, text };
}

async function main() {
  const frontendDist = path.join(ROOT, "frontend", "dist");
  const backendEntry = path.join(ROOT, "backend", "dist", "index.js");
  const crmEntry = path.join(ROOT, "crm", "server.js");

  assert(fs.existsSync(path.join(frontendDist, "index.html")), "Missing frontend/dist/index.html — run frontend build first.");
  assert(fs.existsSync(backendEntry), "Missing backend/dist/index.js — run backend build first.");
  assert(fs.existsSync(crmEntry), "Missing crm/server.js.");

  const [fePort, bePort, crmPort] = await Promise.all([getFreePort(), getFreePort(), getFreePort()]);
  const tempCrmDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "bm-crm-smoke-")));
  const testSessionId = `e2e-smoke-${process.pid}-${Date.now()}`;
  fs.mkdirSync(path.join(tempCrmDir, "db"), { recursive: true });
  fs.mkdirSync(path.join(tempCrmDir, "backups"), { recursive: true });
  fs.writeFileSync(path.join(tempCrmDir, ".technopac-test-root"), testSessionId, "utf8");
  const tempCrmDb = path.join(tempCrmDir, "db", "crm-smoke.db");

  const backendEnvFile = parseEnvFile(path.join(ROOT, "backend", ".env"));
  const crmEnvFile = parseEnvFile(path.join(ROOT, "crm", ".env"));

  const children = [];
  let feServer = null;
  let passed = 0;

  const terminateChild = async (proc) => {
    if (!proc || proc.killed || proc.exitCode !== null) return;
    proc.kill("SIGTERM");
    await Promise.race([
      new Promise((resolve) => proc.once("exit", resolve)),
      new Promise((resolve) => setTimeout(() => {
        try { proc.kill("SIGKILL"); } catch {}
        resolve();
      }, 3000)),
    ]);
  };

  try {
    feServer = await startStaticServer(frontendDist, fePort);

    const crmLogs = [];
    const crmProc = spawn(process.execPath, [crmEntry], {
      cwd: path.join(ROOT, "crm"),
      env: {
        ...crmEnvFile,
        ...process.env,
        NODE_ENV: "test",
        PORT: String(crmPort),
        HOST: "127.0.0.1",
        TEST_TEMP_ROOT: tempCrmDir,
        TEST_DB_PATH: tempCrmDb,
        TEST_BACKUP_DIR: path.join(tempCrmDir, "backups"),
        TEST_SESSION_ID: testSessionId,
        AUTO_BACKUP: "off",
        JWT_SECRET: process.env.CRM_JWT_SECRET || crmEnvFile.JWT_SECRET || "e2e-smoke-crm-jwt-secret-key-min-32-chars",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    crmProc.stdout.on("data", (d) => crmLogs.push(d.toString()));
    crmProc.stderr.on("data", (d) => crmLogs.push(d.toString()));
    children.push(crmProc);

    const beLogs = [];
    const dbUrl = process.env.DATABASE_URL || backendEnvFile.DATABASE_URL;
    assert(dbUrl, "DATABASE_URL is required (pass via env or backend/.env)");

    const beProc = spawn(process.execPath, [backendEntry], {
      cwd: path.join(ROOT, "backend"),
      env: {
        ...backendEnvFile,
        ...process.env,
        NODE_ENV: "test",
        PORT: String(bePort),
        DATABASE_URL: dbUrl,
        JWT_ACCESS_SECRET:
          process.env.JWT_ACCESS_SECRET ||
          backendEnvFile.JWT_ACCESS_SECRET ||
          "e2e-smoke-backend-jwt-secret-min-32-chars",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    beProc.stdout.on("data", (d) => beLogs.push(d.toString()));
    beProc.stderr.on("data", (d) => beLogs.push(d.toString()));
    children.push(beProc);

    try {
      await Promise.all([
        waitForHttp(`http://127.0.0.1:${fePort}/`, 10000),
        waitForHttp(`http://127.0.0.1:${crmPort}/api/health`, 30000),
        waitForHttp(`http://127.0.0.1:${bePort}/api/health/live`, 45000),
      ]);
    } catch (bootErr) {
      console.error("--- CRM Logs ---\n" + crmLogs.slice(-15).join(""));
      console.error("--- Backend Logs ---\n" + beLogs.slice(-15).join(""));
      throw bootErr;
    }

    // 1. Frontend production bundle checks
    const feRes = await fetch(`http://127.0.0.1:${fePort}/`);
    assert.strictEqual(feRes.status, 200, "Frontend / did not return 200");
    const html = await feRes.text();
    assert(html.includes('id="root"'), "Frontend index.html missing #root mount");
    assert(html.includes("BharathMart"), "Frontend index.html missing BharathMart title/branding");
    console.log("PASS [200] Frontend SPA HTML shell");
    passed++;

    const assetMatch = html.match(/src="(\/assets\/[^"]+\.js)"/);
    assert(assetMatch, "Frontend index.html missing built module script in /assets/");
    const jsRes = await fetch(`http://127.0.0.1:${fePort}${assetMatch[1]}`);
    assert.strictEqual(jsRes.status, 200, `Frontend JS asset ${assetMatch[1]} failed`);
    console.log(`PASS [200] Frontend primary JS chunk (${assetMatch[1]})`);
    passed++;

    const manifest = await checkJson("Frontend PWA manifest", `http://127.0.0.1:${fePort}/manifest.webmanifest`, [200]);
    assert(manifest.json && String(manifest.json.name || "").includes("BharathMart"), "PWA manifest invalid name");
    passed++;

    const swRes = await fetch(`http://127.0.0.1:${fePort}/sw.js`);
    assert.strictEqual(swRes.status, 200, "Frontend sw.js failed");
    const swText = await swRes.text();
    assert(swText.length > 100, "Frontend sw.js unexpectedly tiny");
    console.log("PASS [200] Frontend Workbox Service Worker");
    passed++;

    const robotsRes = await fetch(`http://127.0.0.1:${fePort}/robots.txt`);
    assert.strictEqual(robotsRes.status, 200, "Frontend robots.txt failed");
    const robotsText = await robotsRes.text();
    assert(robotsText.includes("Sitemap:"), "robots.txt missing Sitemap directive");
    console.log("PASS [200] Frontend robots.txt Sitemap directive");
    passed++;

    // 2. CRM health & auth isolation checks
    const crmHealth = await checkJson("CRM health probe", `http://127.0.0.1:${crmPort}/api/health`, [200]);
    assert(crmHealth.json && crmHealth.json.ok === true, "CRM health payload ok !== true");
    passed++;

    await checkJson("CRM RBAC unauthenticated /api/leads block", `http://127.0.0.1:${crmPort}/api/leads`, [401]);
    passed++;

    // 3. Backend health, public catalogue, services & RBAC checks
    await checkJson("Backend liveness probe", `http://127.0.0.1:${bePort}/api/health/live`, [200]);
    passed++;

    const sitemapRes = await fetch(`http://127.0.0.1:${bePort}/sitemap.xml`);
    assert.strictEqual(sitemapRes.status, 200, "Backend /sitemap.xml failed");
    const sitemapXml = await sitemapRes.text();
    assert(sitemapXml.includes("<urlset"), "Backend /sitemap.xml invalid XML");
    console.log("PASS [200] Backend dynamic SEO XML sitemap");
    passed++;

    await checkJson("Backend readiness probe (DB connected)", `http://127.0.0.1:${bePort}/api/health/ready`, [200]);
    passed++;

    await checkJson("Backend categories API", `http://127.0.0.1:${bePort}/api/categories`, [200]);
    passed++;

    await checkJson("Backend products API", `http://127.0.0.1:${bePort}/api/products`, [200]);
    passed++;

    await checkJson("Backend services listings API", `http://127.0.0.1:${bePort}/api/services/listings`, [200]);
    passed++;

    await checkJson("Backend UPI apps discovery API", `http://127.0.0.1:${bePort}/api/payments/upi/apps`, [200]);
    passed++;

    await checkJson("Backend RBAC unauthenticated /api/orders/me block", `http://127.0.0.1:${bePort}/api/orders/me`, [401]);
    passed++;

    await checkJson("Backend RBAC unauthenticated /api/panels/account-health/me block", `http://127.0.0.1:${bePort}/api/panels/account-health/me`, [401]);
    passed++;

    const badVerify = await fetch(`http://127.0.0.1:${bePort}/api/payments/hosted-verify/smoke-order`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        exp: String(Date.now() + 60000),
        sig: "0".repeat(64),
        razorpayPaymentId: "pay_x",
        razorpaySignature: "sig_x",
      }),
    });
    assert.strictEqual(badVerify.status, 403, `Expected 403 for forged mobile checkout verify, got ${badVerify.status}`);
    console.log(`PASS [${badVerify.status}] Backend hosted Razorpay verification rejects forged HMAC token`);
    passed++;

    console.log(`\nFULL-STACK LIVE SMOKE SUMMARY: ${passed}/17 checks passed cleanly.`);
  } finally {
    await Promise.all(children.map(terminateChild));
    if (feServer) {
      await new Promise((resolve) => feServer.close(resolve));
    }
    try {
      fs.rmSync(tempCrmDir, { recursive: true, force: true });
    } catch {}
  }
}

main().catch((err) => {
  console.error("\nFULL-STACK SMOKE FAILED:", err && err.stack ? err.stack : err);
  process.exit(1);
});
