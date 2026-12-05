# BharathMart V4 — Security & Access Control Audit Report

**Audit Date:** 2026-12-05  
**Scope:** Backend Express routes/middleware, authentication & OTP flows, financial & RBAC controls, file uploads, error handling, and frontend/mobile session handling.

---

## 1. Critical Vulnerabilities Found & Fixed in V4

| ID | Finding | Severity | Root Cause (Before V4) | Remediation Applied & Verified |
|---|---|---|---|---|
| **SEC-V4-01** | **Admin -> Admin/Finance Role Escalation** | **CRITICAL** | `PATCH /api/admin/users/:id/role` (`admin.routes.ts:670`) only sat behind router-level `requireRole("ADMIN")`, letting any regular `ADMIN` promote accounts to `ADMIN` or `FINANCE_ADMIN`. | Enforced `requireRole("SUPER_ADMIN")` on `PATCH /api/admin/users/:id/role` and `PATCH /api/admin/v2/users/:id/role`; gated `"Edit role"` UI in `UsersTab.tsx` behind `me?.role === "SUPER_ADMIN"`. Live E2E Journey I confirmed `ADMIN` receives `403`. |
| **SEC-V4-02** | **Blanket `adminRoutes` Mount Blocked `FINANCE_ADMIN` on V3 Reconciliation** | **HIGH** | `index.ts:201` mounted `app.use("/api/admin", adminRoutes)` (which applies blanket `requireRole("ADMIN")`) **before** `/api/admin/v3/reconciliation` and `/api/admin/v3/team`, causing `FINANCE_ADMIN` requests to fail with `403`. | Reordered mounts in `backend/src/index.ts` so `/api/admin/v2` and all `/api/admin/v3/*` routers precede `systemAdminRoutes` and `adminRoutes`. Live verification confirmed `FINANCE_ADMIN` now receives `200` on `/reconciliation/summary` while remaining blocked (`403`) on `POST /v3/team/employees`. |
| **SEC-V4-03** | **Sensitive Operations Lacked `SUPER_ADMIN`-Only Gates** | **HIGH** | Regular `ADMIN` could enable sitewide 503 Maintenance Mode (`systemAdmin.routes.ts`), trigger full DB backups/restore tests (`v3Ops.routes.ts`), toggle AI Auto-Pilot (`admin.routes.ts`), and override seller commissions (`adminV2.routes.ts`). | Enforced `requireRole("SUPER_ADMIN")` on all 4 endpoint groups on the backend and mirrored tab visibility / disabled states in `AdminPanel.tsx` and `GovernanceAndModerationTab.tsx`. Live E2E Journey I verified `ADMIN` gets `403` on all four. |
| **SEC-V4-04** | **`SUPER_ADMIN` Blocked (`403`) on Returns, Single Disputes & Invoices** | **HIGH** | Manual inline role checks in `returns.routes.ts:140`, `dispute.routes.ts:175`, and `order.routes.ts:1803` checked `"ADMIN" || "FINANCE_ADMIN"` without `"SUPER_ADMIN"`. | Added `"SUPER_ADMIN"` to all inline role checks (`returns.routes.ts`, `dispute.routes.ts`, `order.routes.ts`, `shipping.routes.ts`). Verified in E2E Journeys A & E (`200 OK`). |
| **SEC-V4-05** | **OTP Codes / Demo Hints Logged or Shown in Production/Mobile** | **MEDIUM** | `otp.ts:273` and `emailAdapter.ts:187,221` logged raw OTPs/email bodies to stdout; `mobile/LoginScreen.js` fell back to `'123456'`; `PostBuyRequirement.tsx` displayed hardcoded `"123456"`. | Suppressed all OTP code & body stdout logging when `NODE_ENV=production`; removed client hardcoded `'123456'` / `'1234'` fallbacks across web and mobile. |
| **SEC-V4-06** | **Hardcoded Localhost `DATABASE_URL` Fallback** | **MEDIUM** | `prisma.ts` fell back to `localhost:15432` even if `NODE_ENV=production` started without `DATABASE_URL`. | `resolveAuthoritativeDatabaseUrl()` throws fatally in `NODE_ENV=production` if `DATABASE_URL` is unset. |

---

## 2. Preserved Security Controls Re-Verified
- **JWT & Session Rotation**: HS256 algorithm pinning, mandatory >=32-char `JWT_ACCESS_SECRET` in production (`utils/jwt.ts`), 15-minute access TTL + single-use SHA-256 hashed refresh tokens revoked on ban/logout, `BroadcastChannel` cross-tab refresh synchronization.
- **Role Self-Switch Guard**: `POST /api/auth/switch-role` allows `BUYER`/`SELLER` toggle only and logs `PERMISSION_ESCALATION` to `SecurityEventLog` on blocked roles (`ADMIN`, `ENGINEER`, `SUPER_ADMIN`, returning `403`).
- **Financial & Encryption Controls**: AES-256-GCM encryption on bank/PAN details (`utils/encryption.ts`), `ApprovalRequest` separation of duties (`initiatorId !== approverId`, returning `403`), HMAC-SHA256 webhook verification with timing-safe comparison and `WebhookEventLog` deduplication.
- **Upload & HTTP Hardening**: `helmet` security headers, strict `CORS_ORIGIN` boot enforcement in production, magic-byte file verification + ClamAV `scanUploads` middleware + `Content-Security-Policy: default-src 'none'; sandbox` & `nosniff` on `/uploads`, stack trace hiding in `errorHandler.ts`, Prisma parameterized queries (no SQL injection), and Zod validation across API inputs.
