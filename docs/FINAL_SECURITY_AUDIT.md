# BharathMart — Final Security & Vulnerability Audit

**Audit Date:** 2026-12-08  
**Standard Alignment:** OWASP Top 10 & OWASP API Security Top 10 (2023)

---

## 1. Authentication, Authorization & Code Security Findings Verified
- **Password Hashing & Token Security (`auth.routes.ts`, `utils/jwt.ts`)**:
  - `bcryptjs` password hashing (`cost=10`), strict password policy (`zNewPassword`), reset token hashed via SHA-256 + 1-hour expiry + revokes active `RefreshToken` sessions upon reset.
  - `jwt.ts` pins `HS256` algorithm and fails startup if `NODE_ENV=production` lacks a >=32-character non-default `JWT_ACCESS_SECRET`.
  - Short-lived access tokens (`15m`) + rotating 30-day refresh tokens (`generateRefreshToken` stored hashed).
  - OTP anti-brute-force (`otp.ts`): 5-attempt limit, 5-min lockout, Redis-mirrored state, and `ALLOW_DEMO_OTP` strictly disabled when `NODE_ENV === "production"`.
  - MFA (`TOTP` RFC 6238) enforced on password, Google OAuth, Facebook OAuth, and OTP login paths when enrolled.
- **Authorization & BOLA/BFLA/BOPLA Fixes**:
  - Public self-registration restricted strictly to `BUYER | SELLER | AGENT` (prevents `ENGINEER`/`SUPPLIER`/`DISTRIBUTOR`/`ADMIN` self-elevation).
  - `optionalAuth` rejects banned/soft-deleted users.
  - Shipping/billing `addressId` ownership verified (`order.routes.ts`, BOLA protection).
  - `passwordHash` stripped from seller order & inquiry payloads (BOPLA protection).
  - Partner API keys require KYC-verified sellers, granular scopes (`requireApiScope`), sliding-window rate limits, expiry, and IP allowlisting.
- **Fixes Applied During This Audit**:
  - **Mock Payment Production Fail-Closed**: Updated `paymentAdapter.ts` and `paymentProviderFactory.ts` so `mock` payments and unsigned signature bypasses (`verifyPaymentSignature()`) fail closed in `NODE_ENV=production`.
  - **SMTP TLS Validation**: Removed `rejectUnauthorized: !isGmail` exception in `emailAdapter.ts`; `rejectUnauthorized: true` enforced globally.
  - **Shiprocket Error Redaction**: Omitted internal `details: err.message` in `shipping.routes.ts` when `NODE_ENV=production`.
  - **Forgot Password Origin Safety**: Parsed primary origin cleanly in `auth.routes.ts` even when `CORS_ORIGIN` contains comma-separated domains.
  - **Infrastructure Headers**: Added HSTS + Cashfree CSP entries to `frontend/nginx.conf`; backend retains `helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } })`, strict production `CORS_ORIGIN`, `trust proxy`, `express.raw` webhook verification, and `/uploads` `sandbox` CSP + `nosniff`.

---

## 2. Dependency Vulnerability Scan (`npm audit --json`)

### Backend (`C:\samp\backend`)
Observed totals: **53 vulnerabilities** (`1` **Critical**, `41` **High**, `11` **Moderate**, `0` **Low**)
- **Critical**:
  - `proxy-addr` (`>=1.1.0 <2.0.8`): IP spoofing via IPv4-mapped IPv6 trust subnet (Express 4 dependency).
- **Direct High Advisories Observed**:
  - `body-parser <1.20.9`, `multer >=2.0.0 <2.5.0` (DoS via aborted uploads/async fileFilter), `nodemailer <10.1.4`, `engine.io <6.6.13`, `ws >=8.0.0 <8.23.0`, `unzipper <=0.12.3` (Zip Slip), `zod <4.6.6`, `follow-redirects`, `brace-expansion`, and `@jimp/*` subpackages via `jimp ^1.6.1`.

### Frontend (`C:\samp\frontend`)
Observed totals: **19 vulnerabilities** (`1` **Critical**, `6` **High**, `11` **Moderate**, `1` **Low**)
- **Critical**:
  - `cross-spawn` (`>=7.0.0 <7.1.1`): Build/dev tooling command injection on Windows.
- **Direct High Advisories Observed**:
  - `react-router <7.18.5` (installed `react-router-dom ^7.18.2`: SSR route-manifest DoS / turbo-stream / meta refresh XSS), `vite <=8.2.3` (dev server advisories), `undici <8.12.2`, `follow-redirects`, `brace-expansion`, `source-map-js <1.2.2`.

> [!WARNING]
> **Action Required Prior to Commercial Launch**: Bump `react-router-dom` to `>=7.18.5`, apply npm `overrides` / `npm audit fix` for `proxy-addr >=2.0.8`, `multer >=2.5.0`, `nodemailer >=10.1.4`, `engine.io >=6.6.13`, and re-run full Vitest + Vite build regression suites before live traffic cutover. Also ensure `AV_SCAN_MODE="enforce"` with live ClamAV container and `REDIS_URL` in production.
