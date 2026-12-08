# BharathMart Final Verification & Test Report

**Execution Timestamp:** `2026-12-08` (executed strictly **after** all final V9, V9.1, and Application-Wide Audit edits)

---

## 1. Automated Test Execution Matrix (Observed Outputs)
| Suite / Check | Command Executed | Result Observed |
| :--- | :--- | :--- |
| **Prisma Schema** | `npx prisma validate` & `npx prisma migrate status` | **PASSED** (`60` migrations up to date in `bharathmart_v2_dev`) |
| **Prisma Client** | `npx prisma generate` | **PASSED** (`v5.22.0`) |
| **Backend Build** | `npm run build` (`tsc`) | **PASSED** (`0` TypeScript errors) |
| **Backend Vitest** | `npx vitest run` | **PASSED — `20/20` suites passed, `125/125` tests passed, `0` failed, `0` skipped** |
| **Buy Box Engine** | `npm run test:buybox` | **PASSED — `5/5` passed, `0` failed** |
| **Media Filtration** | `npm run test:media` | **PASSED — `17/17` passed, `0` failed** |
| **Frontend TypeCheck** | `npx tsc --noEmit` | **PASSED** (`0` errors) |
| **Frontend Vitest** | `npm test` (`vitest run`) | **PASSED — `5/5` suites passed, `19/19` tests passed, `0` failed** (includes new `routes_smoke.test.tsx`) |
| **Frontend Production Build** | `npm run build` (`vite build`) | **PASSED — `2,441` modules transformed, PWA `178` precache entries (`dist/sw.js`)** |
| **Mobile JS/JSX AST** | `check_mobile.js` (`@babel/parser`) | **PASSED — `57/57` files parsed with `0` errors** |
| **DB Synthetic Cleanliness** | `check_db_clean.js` | **PASSED — `0` synthetic `@bharathmart.test` / test accounts remaining** |
| **Dependency Security** | `npm audit` (all 3 workspaces) | **PASSED Critical Target — `0` critical across Backend (`15`), Frontend (`12`), Mobile (`12`)** |

## 2. Live Local Daemon HTTP Smoke Checks (Observed)
Started local Backend (`http://127.0.0.1:4000`) & Vite Frontend (`http://127.0.0.1:5173`) and verified directly:
- `GET http://127.0.0.1:4000/api/health` -> **`200 OK`** (`{"status":"ok","service":"BharathMart API"}`)
- `GET http://127.0.0.1:4000/api/products` -> **`200 OK`**
- `GET http://127.0.0.1:4000/api/categories` -> **`200 OK`**
- `GET http://127.0.0.1:4000/api/sellers` -> **`200 OK`**
- `GET http://127.0.0.1:4000/uploads/private/test.pdf` -> **`403 Forbidden`**
- `GET http://127.0.0.1:4000/api/uploads/private/test.pdf` -> **`401 Unauthorized`**
- `GET http://127.0.0.1:5173/` -> **`200 OK`**
*(Daemons cleanly terminated after smoke checks.)*

## 3. Checks Blocked by External / Environment Factors
- **Interactive Chromium Browser Inspection (`chrome_devtools` MCP):** **BLOCKED** (`DevToolsActivePort` missing in local Chrome profile — live DOM clicking, pixel overflow screenshots, and Chrome Lighthouse scores could not run).
- **Live Railway Deployment URL (`https://bharathmart.up.railway.app/api/health`):** Returned **`404 Application not found`**; linked Railway workspace `confident-caring` has **`Service: None`**.
- **Custom Domain (`bharathmart.in`):** `Resolve-DnsName bharathmart.in` returned **empty**.
- **Native Mobile Binary (`eas build`):** **Not executed** (`eas` CLI not installed; `REPLACE_WITH_EAS_PROJECT_ID` placeholder remains).
