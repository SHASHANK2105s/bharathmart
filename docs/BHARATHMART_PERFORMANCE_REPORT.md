# BharathMart — Performance & Load Capacity Report

**Date:** 2026-12-08

- **Frontend Bundle Splitting (`vite build`, `2,442` modules)**:
  - `AdminPanel`: **19.28 kB** (`5.62 kB` gzip)
  - `BuyerDashboard`: **29.06 kB** (`8.37 kB` gzip)
  - `ProductDetail`: **75.15 kB** (`17.73 kB` gzip)
  - PWA precache (`dist/sw.js`): **179 entries** (`19157.17 KiB`)
- **Controlled Local Concurrency Benchmark (`v7_load_benchmark.ts`, `2026-12-08T05:52:54.546Z`)**:
  - `Health Live Endpoint` (`200` req / `20` conc): **619.6 RPS**, P50 `21.08ms`, P95 `123.22ms`, P99 `129.33ms`, `0%` errors.
  - `Public Status & Synthetic Summary` (`100` req / `15` conc): **199.7 RPS**, P50 `28.44ms`, P95 `380.50ms`, P99 `416.25ms`, `0%` errors.
  - `Catalog Product Search` (`100` req / `15` conc): **205.8 RPS**, P50 `65.29ms`, P95 `124.34ms`, P99 `135.74ms`, `0%` errors.
  - `OpenAPI Partner Contract` (`150` req / `20` conc): **994.5 RPS**, P50 `18.68ms`, P95 `26.86ms`, P99 `27.51ms`, `0%` errors.
  - Peak DB active connections: **15/20**.
- **Limitation**: Single local process on Windows without Redis; staging load test with managed Redis recommended prior to peak traffic.
