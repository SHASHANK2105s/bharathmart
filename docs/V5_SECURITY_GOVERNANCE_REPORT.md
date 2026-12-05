# BHARATHMART V5 — SECURITY & GOVERNANCE REPORT (MODULE 6)

**Date:** 2026-12-05  
**Branch:** `v5-commercial-expansion`

## 1. Authenticator TOTP MFA (`backend/src/utils/totp.ts` & `routes/securityV5.routes.ts`)

- **Standard RFC 6238 Implementation**: Generates 160-bit Base32 secrets encrypted at rest with AES-256-GCM (`encryptSecret`/`decryptSecret` from `utils/encryption.ts`), builds `otpauth://totp/BharathMart:...` URIs, verifies 6-digit codes with constant-time comparison across `+/- 1` 30-second steps, and issues 8 single-use SHA-256 hashed recovery codes.
- **Login Enforcement (`POST /api/auth/login` & `POST /api/auth/mfa/challenge`)**: Accounts with `UserMfaConfig.isEnabled === true` receive a short-lived (5-min) `mfaRequired: true` challenge token instead of access/refresh tokens until TOTP or recovery code verification succeeds (`Login.tsx` UI included).

## 2. Active Session Management, Login History & Suspicious Login Alerts

- Extended `RefreshToken` with `ipAddress`, `userAgent`, `deviceLabel`, and `lastUsedAt` captured on login, MFA challenge, and token rotation.
- Added user-facing endpoints:
  - `GET /api/security/sessions` (list active unexpired/unrevoked sessions)
  - `DELETE /api/security/sessions/:id` (revoke individual device)
  - `DELETE /api/security/sessions` (sign out all other devices)
  - `GET /api/security/login-history` (chronological login audit across `PASSWORD` / `MFA_TOTP` / failures)
- **Suspicious Login Detection**: New IP logins for previously active accounts write a `SecurityEventLog` (`SUSPICIOUS_LOGIN`), flag `LoginHistory.isSuspicious = true`, and dispatch an in-app/push `OPS_ALERT`.

## 3. Configurable Data Retention Policy Engine

- Added `DataRetentionRule` (`EXPIRED_REFRESH_TOKENS`, `LOGIN_HISTORY`, `SEARCH_HISTORY`, `NOTIFICATION_READ`, `SECURITY_EVENTS`).
- `GET/PUT /api/security/retention-rules` & `POST /api/security/retention-rules/run` support safe **dry-run previews** (`dryRun: true`) and execution with full `AdminAuditLog` records.
- Exposed both Web (`AccountSecurityTab.tsx` in Buyer, Seller, and Admin consoles) and Mobile (`PrivacyScreen.js` MFA status & session revocation).
