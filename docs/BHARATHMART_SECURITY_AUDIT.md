# BharathMart — Security & Dependency Vulnerability Audit

**Date:** 2026-12-08

## 1. Application Security Posture (OWASP Top 10 & API Top 10)
- **Authentication & Sessions**: `bcryptjs` hashes, HS256-pinned `jwt.ts` refusing weak prod secrets (<32 chars), rotating refresh tokens, 5-attempt OTP lockout (`ALLOW_DEMO_OTP` disabled in prod), MFA enforced across password/OAuth/OTP, `optionalAuth` checks `isBanned`/`deletedAt`, forgot-password parses clean primary `CORS_ORIGIN`.
- **Authorization & Data Isolation**: Strict role guards (`requireRole`, `requirePermission`), self-registration limited to `BUYER | SELLER | AGENT`, checkout address ownership (BOLA), `NegotiatedContractPrice` scoped strictly to authenticated buyer's `BuyerProfile`, `passwordHash` omitted from seller DTOs, mobile `AdminOpsScreen.js` restricted to admin/ops roles.
- **Transport, Uploads & Webhooks**: `emailAdapter.ts` enforces `rejectUnauthorized: true`; Nginx sets HSTS + CSP + `nosniff`; `/uploads` served under `sandbox` CSP; `scanUploads` calls ClamAV when `AV_SCAN_MODE=enforce`.

## 2. Dependency Audit Findings (`npm audit --json`)
- **Backend (`53` total)**: **1 Critical** (`proxy-addr <2.0.8` IPv4-mapped IPv6 spoofing via Express 4), **41 High** (`body-parser`, `multer`, `nodemailer`, `engine.io`, `ws`, `unzipper`, `zod`, `@jimp/*`), **11 Moderate**.
- **Frontend (`19` total)**: **1 Critical** (`cross-spawn <7.1.1`), **6 High** (`react-router <7.18.5`, `vite <=8.2.3`, `undici`, `follow-redirects`, `brace-expansion`, `source-map-js`), **11 Moderate**, **1 Low**.
- **Required Action**: Schedule controlled lockfile bumps/overrides and re-verify test suites before commercial cutover.
