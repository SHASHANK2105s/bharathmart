# BharathMart — Final Performance & Capacity Report

**Audit Date:** 2026-12-08  
**Methodology:** Controlled isolated local Express + PostgreSQL 18 benchmark (`backend/scripts/v7_load_benchmark.ts`) + Vite production bundle analysis. *Uncontrolled load tests were NOT run against live Railway production.*

---

## 1. Observed Local Load Benchmark (`2026-12-08T05:52:54.546Z`)

| Scenario | Requests / Concurrency | Throughput (RPS) | P50 Latency | P95 Latency | P99 Latency | Error Rate |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Health Live Endpoint | 200 req / 20 conc | **619.6 RPS** | 21.08 ms | 123.22 ms | 129.33 ms | **0%** |
| Public Status & Synthetic Summary | 100 req / 15 conc | **199.7 RPS** | 28.44 ms | 380.50 ms | 416.25 ms | **0%** |
| Catalog Product Search (PostgreSQL/Cache) | 100 req / 15 conc | **205.8 RPS** | 65.29 ms | 124.34 ms | 135.74 ms | **0%** |
| OpenAPI Partner Contract | 150 req / 20 conc | **994.5 RPS** | 18.68 ms | 26.86 ms | 27.51 ms | **0%** |

- **Observed DB Connection Pool Usage**: `15` active connections (out of `connection_limit=20` configured in `prisma.ts`).
- **Capacity Safeguards Verified**:
  - 9 database indexes added across hot tables in V7 migration.
  - 30s Command Center sync debounce (`commandCenter.service.ts`), 60s uploads directory size TTL cache (`costOps.routes.ts`), HTTP P95/P99 ring buffer & `CapacitySnapshot` telemetry (`observability.service.ts`).
  - Frontend code-splitting (`AdminPanel` `19.28 kB`, `BuyerDashboard` `29.06 kB`, `2,442` modules, gzip `index.js` `253.66 kB`, PWA precache `179` entries).

## 2. Production Scale Limitation
- Single local Node process on Windows without Redis enabled. Before commercial peak traffic, enable managed `REDIS_URL`, run multi-replica Railway staging load tests covering checkout & background queues, and consider CDN caching (`Cloudflare`) for `/uploads/` & static assets.
