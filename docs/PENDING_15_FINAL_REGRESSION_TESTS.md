# PENDING 15 — Final Regression Testing Results (Observed Post-All V9/V9.1 Changes)

All commands below were executed sequentially **after** all V9 and V9.1 code, lockfile, and `overrides` modifications completed (`2026-12-08`):

## 1. Database & Prisma Validation
- `npx prisma validate`: **Passed** (`schema.prisma is valid`)
- `npx prisma migrate status`: **Passed** (`60 migrations found in prisma/migrations`, `Database schema is up to date`)
- `npx prisma generate`: **Passed** (`Generated Prisma Client v5.22.0`)
- Synthetic test user cleanup check (`check_db_clean.js`): **Passed** (`0` synthetic test users remaining)

## 2. Backend Build & Regression Suites
| Check | Scope | Observed Result |
| :--- | :--- | :--- |
| `npm run build` (`tsc`) | Full TypeScript compilation (`backend/src`) | **Passed** (0 errors) |
| `npx vitest run` | All unit & integration suites (incl. new `v9_production_activation.test.ts`) | **Passed — 19/19 suites, 120/120 tests passed** |
| `npm run test:buybox` | `src/tests/buyBox.test.ts` | **Passed — 5/5 passed, 0 failed** |
| `npm run test:media` | `src/tests/mediaFiltration.test.ts` | **Passed — 17/17 passed, 0 failed** |

## 3. Frontend Build & Regression Suites
| Check | Scope | Observed Result |
| :--- | :--- | :--- |
| `npx tsc --noEmit` | Full frontend TypeScript check | **Passed** (0 errors) |
| `npm test` (`vitest run`) | All frontend suites (`ResponseRateBadge`, `v3_ops_ui`, `v2_ui`, `v6_panels_ui`) | **Passed — 4/4 suites, 16/16 tests passed** |
| `npm run build` | `vite build --configLoader runner` + PWA injectManifest | **Passed — 2,442 modules transformed, 179 precache entries** |

## 4. Mobile Validation
- **JS/JSX Syntax Validation (`check_mobile.js` via `@babel/parser`):** **Passed — 57/57 files parsed**
- **Native EAS Builds (`eas build`):** **NOT EXECUTED** (`eas` CLI not installed; `mobile/app.json` still holds `REPLACE_WITH_EAS_PROJECT_ID`).

## 5. Infrastructure & Live Service Probes
- `railway status` / `railway list`: Logged in (`pavanajois123's Projects`), current linked project `confident-caring` has **`Service: None`** / **`All resources` empty**.
- `curl https://bharathmart.up.railway.app/api/health`: Returned **`HTTP 404` (`Application not found`)**.
- `Resolve-DnsName bharathmart.in`: Returned **empty (no live DNS records configured)**.
- Local Docker build/daemon tests blocked on Windows file permission (`open C:\Users\shash\.docker\config.json: Access is denied`, Docker daemon not invoked for full image builds).
