# BharathMart V7 — Performance, Bundle Optimization & Load Test Report

## 1. Database & Backend Optimizations
- **9 New Performance Indexes (`backend/prisma/schema.prisma`)**: Added targeted indexes across `RefreshToken`, `SellerPayoutAccount`, `Product`, `CartItem`, `Order`, and `BackgroundJob` to eliminate hot-path sequential scans.
- **Command Center Sync Debounce (`backend/src/services/commandCenter.service.ts`)**: Added a 30-second synchronization cooldown preventing redundant full-table re-aggregations under burst admin polling.
- **Uploads Directory Size Cache (`backend/src/routes/costOps.routes.ts`)**: Added a 60-second in-memory TTL cache for recursive directory size calculation so `/cost-ops` polls do not hammer disk I/O.

## 2. Frontend Code-Splitting & Bundle Telemetry
Updated `frontend/src/pages/AdminPanel.tsx`, `frontend/src/pages/BuyerDashboard.tsx`, and `frontend/vite.config.ts` (`chunkSizeWarningLimit: 500`) to lazy-load heavy panel tabs with `React.lazy` + `<Suspense>`:
- Verified `npm run build` (`vite build`, `2442` modules transformed, exit `0`):
  - `AdminPanel` entry chunk reduced from **351.82 kB** to **19.28 kB**.
  - `BuyerDashboard` entry chunk reduced from **82.04 kB** to **29.06 kB**.
  - PWA precache generated: `dist/sw.js` (`179` precache entries).

## 3. Observed Local Controlled Load Benchmark (`backend/scripts/v7_load_benchmark.ts`)
Executed locally against the PostgreSQL-backed Express server (`2026-12-07T10:51:18.143Z`, isolated local benchmark — not production multi-node traffic):

| Scenario | Requests / Concurrency | Throughput (RPS) | P50 Latency | P95 Latency | P99 Latency | Error Rate |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Health Live Endpoint | 200 req / 20 conc | **367.7 RPS** | 42.53 ms | 103.68 ms | 124.22 ms | **0%** |
| Public Status & Synthetic Summary | 100 req / 15 conc | **161.7 RPS** | 52.99 ms | 316.83 ms | 333.89 ms | **0%** |
| Catalog Product Search (PostgreSQL/Cache) | 100 req / 15 conc | **103.7 RPS** | 106.31 ms | 312.29 ms | 315.84 ms | **0%** |
| OpenAPI Partner Contract | 150 req / 20 conc | **694.4 RPS** | 26.41 ms | 33.92 ms | 36.38 ms | **0%** |

- Peak observed active DB connections during test: **15** (of 20 pool max).
- **Scale Limitation**: Results measure a single local Node.js process on Windows against local PostgreSQL 18 without Redis caching enabled. Horizontal scaling and Railway production peak capacity testing remain pending external Redis & staging load environment provisioning.
