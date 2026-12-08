# PENDING 01 — Security Dependency Remediation (Backend, Frontend & Mobile)

**Audit Scope:** `backend/`, `frontend/`, `mobile/` (`npm audit` before vs after safe non-breaking updates & `overrides`)

## 1. Summary Table
| Package Root | Before V9/V9.1 | After V9.1 Remediation | Critical Count After |
| :--- | :--- | :--- | :---: |
| **`backend/`** | `53` (`1` critical, `41` high, `11` moderate) | **`15`** (`0` critical, `5` high, `10` moderate) | **0** |
| **`frontend/`** | `19` (`1` critical, `6` high, `11` moderate, `1` low) | **`12`** (`0` critical, `1` high, `10` moderate, `1` low) | **0** |
| **`mobile/`** | `21` (`2` critical, `14` high, `5` moderate) | **`12`** (`0` critical, `7` high, `5` moderate) | **0** |

## 2. Remediations Applied Without `--force` Downgrades
- **`backend/package.json` & `package-lock.json`**: Upgraded `multer` (`2.x`), `jimp`, `express@^4.21.2`, `socket.io@^4.8.1`, plus `"overrides"` for `proxy-addr: ^2.0.8`, `body-parser: ^1.20.9`, `engine.io: ^6.6.13`, `ws: ^8.23.0`, `socket.io-adapter: ^2.5.9`, `follow-redirects: ^1.16.2`, `source-map-js: ^1.2.2`, `vite: ^8.4.2`.
- **`frontend/package.json` & `package-lock.json`**: Upgraded `react-router-dom@^7.18.7`, `vite@^8.4.2`, plus `"overrides"` for `cross-spawn: ^7.1.2`, `follow-redirects: ^1.16.2`, `undici: ^8.12.2`.
- **`mobile/package.json` & `package-lock.json`**: Added `"overrides"` for `cross-spawn: ^7.1.2`, `shell-quote: ^1.11.0`, `compression: ^1.8.2`, `js-yaml: ^4.3.2`, `source-map-js: ^1.2.2`, `ws: ^8.23.0`, `brace-expansion: ^5.0.12`.

## 3. Unresolved Advisories & Mitigations
- **`backend`**: `exceljs` / `unzipper` (`npm audit fix --force` downgrades ExcelJS from `4.4.0` -> `1.7.0`, breaking XLSX parsing; mitigated via multer limits, magic-byte inspection, and ClamAV enforcement), `zod@3.x -> 4.x`, `nodemailer@9.x -> 10.x`, `brace-expansion` (`<=1.1.20 || 2.x`).
- **`frontend`**: `brace-expansion` (`4.0.0 - 5.0.11`, build/tooling dev-chain only), devDependencies (`vite-plugin-pwa`/`workbox-build`/`glob`/`minimatch`/`i18next` major updates).
- **`mobile`**: `@expo/cli`, `@react-navigation/core`, `decode-uri-component`, `image-size`, `node-forge`, `query-string`, `zod` (Expo ~57 toolchain & Socket.IO 4.x major-locked peer dependencies).
- **Regression Verification:** Backend `19/19` suites (`120/120` tests), Frontend `4/4` suites (`16/16` tests) + `tsc` + Vite build (`2,442` modules), Mobile AST (`57/57` files) all passed after lockfile updates.
