# V9 Dependency Security Audit & Remediation Report

**Audit Tool:** `npm audit` (captured before and after non-breaking remediation; NO `--force` downgrades applied)

---

## 1. Backend (`backend/package.json` & `backend/package-lock.json`)
| Metric | Before V9 | After V9 |
| :--- | :---: | :---: |
| **Critical** | **1** (`proxy-addr <2.0.8`) | **0** |
| **High** | **41** (`@jimp/*`, `body-parser`, `multer`, `engine.io`, `ws`, `socket.io-adapter`, `follow-redirects`, `source-map-js`, `vite`, `exceljs`, `unzipper`, `nodemailer`, `zod`, `brace-expansion`) | **5** |
| **Moderate** | 11 | 10 |
| **Low / Info** | 0 | 0 |
| **Total Advisories** | **53** | **15** |

### Safe Backend Fixes Applied
- Upgraded `multer` to `2.x` latest, `jimp`, `express@^4.21.2`, `socket.io@^4.8.1` within same major bounds.
- Added strictly non-breaking `overrides` in `backend/package.json`: `proxy-addr: ^2.0.8`, `body-parser: ^1.20.9`, `engine.io: ^6.6.13`, `ws: ^8.23.0`, `socket.io-adapter: ^2.5.9`, `follow-redirects: ^1.16.2`, `source-map-js: ^1.2.2`, `vite: ^8.4.2`.
- Rebuilt `tsc` and verified **19/19 Vitest suites (120/120 tests)** + BuyBox (`5/5`) + Media (`17/17`).

### Remaining Backend Advisories Accepted / Tracked (Non-Downgraded)
- `exceljs` / `unzipper` (High): `npm audit fix --force` recommends downgrading `exceljs` to `1.7.0` (breaking change to XLSX catalog import). Kept safe ExcelJS `4.4.0` with strict multer upload caps + magic-byte checks + ClamAV scanning before parsing.
- `zod` (`3.23.8` vs `4.6.7`), `nodemailer` (`9.x` vs `10.x`), `brace-expansion` (transitive): Major version jumps intentionally deferred pending dedicated breaking-API test cycles.

---

## 2. Frontend (`frontend/package.json` & `frontend/package-lock.json`)
| Metric | Before V9 | After V9 |
| :--- | :---: | :---: |
| **Critical** | **1** (`cross-spawn <7.1.1`) | **0** |
| **High** | **6** (`react-router`, `vite`, `undici`, `follow-redirects`, `source-map-js`, `brace-expansion`) | **1** (`brace-expansion`) |
| **Moderate** | 11 | 10 |
| **Low** | 1 | 1 |
| **Total Advisories** | **19** | **12** |

### Safe Frontend Fixes Applied
- Upgraded `react-router-dom@^7.18.7`, `vite@^8.4.2` and added `overrides` (`cross-spawn: ^7.1.2`, `follow-redirects: ^1.16.2`, `undici: ^8.12.2`).
- Verified `tsc --noEmit` (0 errors), `vitest` (`4/4` suites, `16/16` tests), and Vite build (`2,442` modules, PWA `179` entries).
