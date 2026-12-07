# BharathMart V7 — OWASP API Security Top 10 & Assurance Report

## 1. Security Audit & Hardening Completed
Audited core authentication, authorization, payment/order state machines, media/webhook URLs, and B2B/industrial portals across `backend/src/`:

1. **API1:2023 Broken Object Level Authorization (BOLA)**:
   - `order.routes.ts` & related flows: Enforced strict buyer ownership verification on shipping/billing address IDs during checkout and order updates so attackers cannot bind another user's address ID.
2. **API2:2023 Broken Authentication**:
   - `auth.routes.ts`: Enforced active MFA verification during OAuth (Google/Facebook) and OTP login paths when MFA is enrolled on the account (closing an MFA bypass vector).
   - `middleware/auth.ts`: Added banned/deleted user checks inside `optionalAuth` so suspended sessions cannot retain elevated or personalized behavior.
3. **API3:2023 Broken Object Property Level Authorization (BOPLA) / Data Exposure**:
   - `order.routes.ts` & `inquiry.routes.ts`: Stripped `passwordHash` from seller-facing customer/buyer projection objects.
   - `product.routes.ts`: Fixed `productUpdateSchema` so partial edits do not silently wipe existing `images` arrays.
   - Fixed B2B/registration role privilege escalation: Restricted public self-registration strictly to `BUYER | SELLER | AGENT`, blocking unprivileged self-assignment of `ENGINEER`, `SUPPLIER`, `DISTRIBUTOR`, `CLIENT`, or Admin roles.
4. **API5/6:2023 Broken Function Level & Sensitive Business Flow Authorization**:
   - Verified agent checks enforced on agent-scoped procurement/order routes (`b2bProcurement.routes.ts`, `sample.routes.ts`, `industrialPortals.routes.ts`).
   - Enforced strict transactional state guards on manual UTR payment confirmation updates and atomic `FOR UPDATE` / conditional locks on returns (`returns.routes.ts`) and disputes (`dispute.routes.ts`).
5. **API7:2023 Server-Side Request Forgery (SSRF)**:
   - Applied URL validation (`isSafeMediaOrUploadUrl` / safe external URL guards) on webhook targets and uploaded dispute evidence URLs.
6. **API8/4:2023 Partner API Security Misconfiguration & Unrestricted Resource Consumption**:
   - Added per-key sliding-window rate limits, daily call quotas, `expiresAt`, optional `ipAllowlist`, and scoped `requireApiScope` checks on `/api/v1/seller/*`.

## 2. Automated Verification
- Tested via `backend/tests/v7_launch_assurance.test.ts` (including banned/deleted `optionalAuth` rejection, role escalation denial `400/403`, partner API scope denial `403`, `passwordHash` absence checks, and concurrent return/refund lock tests) — all **17 Vitest suites (109 tests)** passing.
- Remaining external security checks: Managed Redis rate-limit store for multi-instance deployment and external penetration test + ClamAV daemon provisioning (`securityV5.routes.ts` reports accurate unconfigured status when ClamAV is absent).
