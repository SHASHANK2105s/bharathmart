# BHARATHMART — RBAC & SECURITY TEST REPORT

**Scope:** Authentication hardening, Role-Based Access Control across all 22 Prisma roles, OWASP API Top 10 protections, Private KYC isolation, Encryption at Rest, Rate Limiting & SSRF/XSS/SQLi defenses.

---

## 1. Security & Negative RBAC Verification Matrix

| Security Control / Boundary | Test Suite / Case | Outcome |
|---|---|---|
| **Unauthenticated Request Rejection** | `AUTH-11` (`GET /auth/me`), `SEC-01` (`GET /uploads/private/:f`), `panel_rbac_parity.test.ts` (`requireVerifiedAgent`) | **PASS** — HTTP `401` |
| **Privilege Escalation Block (`/auth/switch-role`)** | `AUTH-12` (Buyer -> `ADMIN`), `final_production_audit.test.ts` | **PASS** — Blocked (`403`) + logged to `SecurityEvent` & `AuditLog` |
| **JWT HS256 Pinning & Secret Strength Guard** | `backend/tests/securityAndMoney.test.ts`, `utils/jwt.ts` | **PASS** |
| **Refresh Token Rotation & Replay Detection** | `AUTH-09`, `AUTH-10` | **PASS** — Old token immediately invalidated (`401` on replay) |
| **Suspended / Banned User Lockout** | `AUTH-13` (`PATCH /admin/users/:id/ban`) | **PASS** — HTTP `403 USER_BANNED` on login |
| **Cross-Tenant IDOR Defenses** | `SEC-02` (Rival Seller edit product `403`), `B2C-07` (Seller B update status `403` / Buyer2 view invoice `403`), `B2B-04` (Buyer2 view quote thread `403`/`404`), `v9_audit_hardening.test.ts` (Cross-product variant IDOR) | **PASS** |
| **Private Upload Isolation & Ownership Check** | `SEC-01` (`/api/uploads/private/:file`): Guest `401`, Buyer2 `403`, Seller Owner `200`, Admin `200`; `index.ts` static `/uploads/private` `403`; `v9_production_activation.test.ts` (`AV_SCAN_MODE=disabled` blocked in `NODE_ENV=production`) | **PASS** |
| **Payout Account AES-256-GCM Encryption** | `encryption.test.ts` (6/6), `SEL-03` | **PASS** — Ciphertext stored; tamper throws error |
| **Alert Webhook & URL SSRF Protection** | `v9_production_activation.test.ts` | **PASS** — Internal host `127.0.0.1` rejected cleanly |
| **SQLi & Malformed Input Resiliency** | `SEC-03` (`q=' OR 1=1; --`), invalid IDs, Zod schema validation | **PASS** — Zero DB exceptions or 500s |
| **Specialized Operational Staff Parity (Fixed)** | `panel_rbac_parity.test.ts` (4/4): Verified `CATALOGUE_MANAGER`, `CUSTOMER_SUCCESS_MANAGER`, `LOGISTICS_MANAGER`, `MARKETING_MANAGER`, `DEVOPS_ENGINEER`, `SUPPORT_AGENT`, `FINANCE_OFFICER`, `SUPER_ADMIN` allowed on own domain and blocked (`403`) on out-of-scope routes (`users`, `backups`, `security-events`, `approvals`) | **PASS** |
| **Brute-Force Rate Limiters** | `rateLimit.ts` (15/15m `authLimiter`, 8/5m `otpVerifyLimiter`, 120/m `globalLimiter`; observed HTTP `429` tripping in live run when threshold exceeded before adding env configurability for QA) | **PASS** |
