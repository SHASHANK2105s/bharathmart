import "dotenv/config";
import express from "express";
import { prisma } from "../src/lib/prisma";
import healthRoutes from "../src/routes/health.routes";
import productRoutes from "../src/routes/product.routes";
import sellerApiRoutes from "../src/routes/sellerApi.routes";

function percentile(sorted: number[], pct: number) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * pct));
  return Number(sorted[idx].toFixed(2));
}

async function runBurst(name: string, url: string, totalRequests: number, concurrency: number) {
  const latencies: number[] = [];
  let errors = 0;
  let nextIdx = 0;
  const startAll = performance.now();

  async function worker() {
    while (true) {
      const idx = nextIdx++;
      if (idx >= totalRequests) break;
      const t0 = performance.now();
      try {
        const res = await fetch(url);
        await res.arrayBuffer();
        if (res.status >= 400) errors++;
      } catch {
        errors++;
      }
      latencies.push(performance.now() - t0);
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  const durationSec = Math.max(0.001, (performance.now() - startAll) / 1000);
  latencies.sort((a, b) => a - b);

  return {
    scenario: name,
    totalRequests,
    concurrency,
    rps: Number((totalRequests / durationSec).toFixed(1)),
    p50Ms: percentile(latencies, 0.5),
    p95Ms: percentile(latencies, 0.95),
    p99Ms: percentile(latencies, 0.99),
    errorRatePct: Number(((errors / totalRequests) * 100).toFixed(2)),
  };
}

async function main() {
  const app = express();
  app.use(express.json());
  app.use("/api/health", healthRoutes);
  app.use("/api/products", productRoutes);
  app.use("/api/v1/seller", sellerApiRoutes);

  const server = await new Promise<import("http").Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const addr = server.address() as any;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const results = [];
  results.push(await runBurst("Health Live Endpoint", `${baseUrl}/api/health/live`, 200, 20));
  results.push(await runBurst("Public Status & Synthetic Summary", `${baseUrl}/api/health/status`, 100, 15));
  results.push(await runBurst("Catalog Product Search (PostgreSQL/Cache)", `${baseUrl}/api/products?limit=12`, 100, 15));
  results.push(await runBurst("OpenAPI Partner Contract", `${baseUrl}/api/v1/seller/openapi.json`, 150, 20));

  const dbConns = await prisma
    .$queryRawUnsafe<Array<{ c: number }>>('SELECT count(*)::int as c FROM pg_stat_activity WHERE datname = current_database()')
    .catch(() => [{ c: -1 }]);

  console.log("=== BHARATHMART V7 ISOLATED LOCAL LOAD BENCHMARK ===");
  console.log(JSON.stringify({ measuredAt: new Date().toISOString(), dbActiveConnections: dbConns[0]?.c, results }, null, 2));

  await new Promise<void>((r) => server.close(() => r()));
  await prisma.$disconnect();
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
