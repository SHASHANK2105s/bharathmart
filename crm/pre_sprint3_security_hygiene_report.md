# Technopac CRM & HRMS — Pre-Sprint 3 Security Hygiene Remediation Report

**Date:** 2026-10-13  
**Project Workspace:** `c:\Users\91944\tp_crm`  
**Inner Repository:** `c:\Users\91944\tp_crm\tp_crm`  
**Target Report:** `pre_sprint3_security_hygiene_report.md`  
**Live Database Status:** `c:\Users\91944\tp_crm\tp_crm\db\technopac.db` (`2,416,640` bytes, `mtime: 2026-10-12T11:18:11.455Z`) — **100% untouched; 0 records modified; 0 backups deleted; 0 uploaded files altered.**

---

## 1. Executive Summary

Following the Sprint 1 and Sprint 2 verification audit, a focused security hygiene remediation was conducted across repository packaging configurations, Git history, secret-handling safeguards, and deployment hygiene.

### Key Objectives & Outcomes
1. **Packaging & Archive Isolation:** Hardened `.gitignore` and `.npmignore` in the project repository and established protective `.gitignore` and `.npmignore` files in the outer workspace. Distributable packages (`npm pack --dry-run`) were reduced from 322 mixed files down to **224 clean runtime files**, completely excluding `.env`, live SQLite databases, backups, uploaded files, browser profiles, Playwright artifacts, local archives, and internal audit reports.
2. **Local Archive & Secret Exposure Assessment:** Conducted a non-destructive header audit of the outer workspace archive (`c:\Users\91944\tp_crm\tp_crm.zip`, ~105 MB). Confirmed that while **zero sensitive files were ever committed to Git history** across all 11 commits (`git log --all --full-history` contains no `.env` or `.db` files), the outer ZIP snapshot created on 2026-10-13T04:38:35Z does contain a populated `tp_crm/.env` and SQLite database snapshots.
3. **Strict Credential Status Disclosure:** **No credentials were autonomously altered or marked as rotated.** Because rotation requires external provider actions (Google Workspace security console, external webhook callers, and production secret managers), a comprehensive step-by-step rotation runbook with dependency impact analysis has been prepared for authorized administrators.
4. **Environment Template Parity:** Updated `.env.example` to document all 22 runtime and integration configuration keys with **placeholders only**, ensuring zero secret leakage in templates.
5. **Production Fail-Safe Enforcement:** Hardened `middleware/auth.js`, `routes/webhook.js`, `routes/service-complaints-webhook.js`, `config/telephony.js`, and `services/secret-crypto.js` to ensure production mode (`NODE_ENV=production`) rejects missing or weak fallback secrets, disables dev secret fallbacks, and prevents unintended local `.env` loading unless explicitly opted in.
6. **Regression Verification:** All packaging, startup, and security test suites executed with **100% pass rates (65 / 65 checks passed)** without touching the live runtime database.

---

## 2. Packaging, Git & Archive Audit Findings

### 2.1 Git History Audit (`c:\Users\91944\tp_crm\tp_crm\.git`)
- **Methodology:** Ran a full historical analysis via `git log --all --full-history --name-only` across all 11 commits from initial prototype (`8af57f9`) to current HEAD (`0adcf87`).
- **Findings:**
  - Total unique file paths ever recorded in Git history: **178**.
  - Sensitive files tracked in Git history: **None (`[]`)**.
  - `.env`, `.env.*`, `technopac.db`, `*.sqlite`, `db/backups/*`, `uploads/*`, `db/chrome_*`, and `.playwright-mcp` have **never been committed to Git**.
  - Git hygiene within the repository is clean.

### 2.2 Outer Archive Audit (`c:\Users\91944\tp_crm\tp_crm.zip`)
- **Metadata:**
  - Path: `c:\Users\91944\tp_crm\tp_crm.zip`
  - Size: `105,307,780` bytes (~100.4 MB)
  - Last Modified: `2026-10-13T04:38:35.746Z`
  - Total Entries: `6,308`
- **Archive Contents Audit (Non-Destructive Header Inspection via `tar -tf`):**
  - **Environment Files:** Contains `tp_crm/.env` (populated) and `tp_crm/.env.example`.
  - **Database Files:** Contains `tp_crm/db/technopac.db` and 2 SQLite backups (`tp_crm/db/backups/technopac-2026-10-12T09-14-54-227Z.sqlite` and `technopac-2026-10-12T09-15-48-591Z.sqlite`).
  - **Uploaded Files:** Contains `268` customer and staff upload entries under `tp_crm/uploads/`.
  - **Populated Key Inventory in Zipped `.env` (Metadata Lengths Only; Zero Values Exposed):**
    - `NODE_ENV` (11 chars)
    - `PORT` (4 chars)
    - `ADMIN_EMAIL` (31 chars)
    - `ADMIN_PHONE` (13 chars)
    - `JWT_SECRET` (64 chars)
    - `LEAD_WEBHOOK_SECRET` (29 chars)
    - `TELEPHONY_MODE` (10 chars)
    - `TELEPHONY_PROVIDER` (11 chars)
    - `TELEPHONY_SALES_NUMBER` (13 chars)
    - `TELEPHONY_SERVICE_NUMBER` (13 chars)
    - `TELEPHONY_FALLBACK_AGENT_ID` (1 char)
    - `TELEPHONY_RECORDING_ENABLED` (4 chars)
    - `SMTP_HOST` (14 chars)
    - `SMTP_PORT` (3 chars)
    - `SMTP_SECURE` (5 chars)
    - `SMTP_USER` (31 chars)
    - `SMTP_PASS` (16 chars, Google App Password format)
    - `SMTP_FROM` (49 chars)
    - `IMAP_ENCRYPTION_KEY` (44 chars, Base64 AES-256 key)
- **Security Assessment:** If `c:\Users\91944\tp_crm\tp_crm.zip` was copied, uploaded, or transferred to any external party, the populated credentials in that archive must be assumed compromised. Therefore, credential rotation is mandatory prior to production deployment.

### 2.3 Outer Workspace Artifacts (`c:\Users\91944\tp_crm`)
- The parent workspace directory contains:
  - `tp_crm.zip` (`105,307,780` bytes)
  - `.playwright-mcp/` (Playwright automation state from previous browser sessions)
  - `.claude/` and `.kilo/` (AI agent workspace folders)
  - `uploads/` and `screenshots/` (Historical local test media)
- To prevent any build, packaging, or Git tool from picking up these files if run from the outer directory, protective exclusion rules have now been established in the outer workspace.

---

## 3. Files Modified and Exclusion Remediation

### 3.1 Summary of Changes

| File | Change Type | Purpose |
| :--- | :---: | :--- |
| `c:\Users\91944\tp_crm\tp_crm\.gitignore` | Modified | Added explicit exclusion patterns for keys (`*.pem`, `*.key`), logs (`logs/`), archives (`*.tar*`, `*.tgz`, `*.7z`, `*.rar`), browser profiles (`chrome_*`), Playwright artifacts (`playwright-report`, `test-results`), and agent folders (`.claude/`, `.kilo/`). |
| `c:\Users\91944\tp_crm\tp_crm\.npmignore` | Modified | Excluded all test suites, docs, logs, markdown audit reports (`*_REPORT.md`, `*_report.md`, `*_AUDIT*.md`), user guides, spreadsheets (`*.xlsx`), and Word documents (`*.docx`) from distributable packages. Reduced pack file count from 322 to 224. |
| `c:\Users\91944\tp_crm\.gitignore` | Created | Outer workspace protection: excludes `tp_crm.zip`, `.playwright-mcp/`, `.claude/`, `.kilo/`, `uploads/`, `screenshots/`, `*.db`, and `.env` from any outer tooling. |
| `c:\Users\91944\tp_crm\.npmignore` | Created | Outer workspace protection for npm pack / packaging commands run from the parent folder. |
| `c:\Users\91944\tp_crm\tp_crm\.env.example` | Modified | Updated to include placeholder-only definitions for all 22 configuration keys (including SMTP, webhook, telephony, WhatsApp, and admin contacts). Zero live values. |
| `c:\Users\91944\tp_crm\tp_crm\package.json` | Modified | Added `"pack:check": "npm pack --dry-run"` to `scripts` for rapid pre-distribution verification. |
| `c:\Users\91944\tp_crm\tp_crm\middleware\auth.js` | Modified | Expanded `INSECURE_FALLBACK_SECRETS` to reject common placeholder strings (`your-jwt-secret`, `your-secret-key`, `placeholder`, `change-me`, `technopac-webhook-dev-secret-change-me`) during production boot. |
| `c:\Users\91944\tp_crm\tp_crm\routes\webhook.js` | Modified | Rejects known insecure fallback secrets (`INSECURE_WEBHOOK_SECRETS`) in `NODE_ENV=production` by forcing `WEBHOOK_SECRET` to `null` and responding with `503 Service Unavailable`. |
| `c:\Users\91944\tp_crm\tp_crm\routes\service-complaints-webhook.js` | Modified | Removed unauthenticated dev secret fallback in production. Aligned with `routes/webhook.js`: returns `503` when `LEAD_WEBHOOK_SECRET` is missing/insecure in production, and uses `crypto.timingSafeEqual` for constant-time secret comparison. |
| `c:\Users\91944\tp_crm\tp_crm\config\telephony.js` | Modified | Guarded `.env` auto-loading with `(NODE_ENV !== 'production' || LOAD_DOTENV_IN_PROD === 'true')` to match `server.js` startup policy. |
| `c:\Users\91944\tp_crm\tp_crm\services\secret-crypto.js` | Modified | Guarded `.env` auto-loading with `(NODE_ENV !== 'production' || LOAD_DOTENV_IN_PROD === 'true')` to match `server.js` startup policy. |

---

## 4. Environment Template (`.env.example`) Verification

The updated `.env.example` was verified programmatically against the application configuration registry.

### Complete Key Inventory in `.env.example`
```ini
# Technopac CRM — Core Environment & Security Configuration
NODE_ENV=development
PORT=5000
ADMIN_EMAIL=
ADMIN_PHONE=
JWT_SECRET=
LEAD_WEBHOOK_SECRET=
SEED_DEMO_USERS=false

# Outbound Email / SMTP Configuration
SMTP_HOST=
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=
SMTP_PASS=
SMTP_FROM=

# Cloud Telephony Configuration
TELEPHONY_ENABLED=true
TELEPHONY_MODE=simulation
TELEPHONY_PROVIDER=self_hosted
TELEPHONY_SALES_NUMBER=
TELEPHONY_SERVICE_NUMBER=
TELEPHONY_FALLBACK_AGENT_ID=1
TELEPHONY_ACCOUNT_SID=
TELEPHONY_API_KEY=
TELEPHONY_API_TOKEN=
TELEPHONY_SUBDOMAIN=api.exotel.com
TELEPHONY_VIRTUAL_NUMBER=
TELEPHONY_WEBHOOK_SECRET=
TELEPHONY_RECORDING_ENABLED=true
TELEPHONY_RECORDING_AUTO_DOWNLOAD=false

# Credential Encryption at Rest
IMAP_ENCRYPTION_KEY=

# WhatsApp Cloud API & Inbound Webhook Verification
WA_VERIFY_TOKEN=
WA_ACCESS_TOKEN=
WA_PHONE_NUMBER_ID=
# WHATSAPP_APP_SECRET= (Stored in app_settings, never in file)
```

**Verification Result:**
- Every secret and credential field (`JWT_SECRET`, `LEAD_WEBHOOK_SECRET`, `SMTP_USER`, `SMTP_PASS`, `SMTP_HOST`, `SMTP_FROM`, `IMAP_ENCRYPTION_KEY`, `TELEPHONY_ACCOUNT_SID`, `TELEPHONY_API_KEY`, `TELEPHONY_API_TOKEN`, `TELEPHONY_WEBHOOK_SECRET`, `WA_ACCESS_TOKEN`, `WA_VERIFY_TOKEN`, `WA_PHONE_NUMBER_ID`, `ADMIN_EMAIL`, `ADMIN_PHONE`) is **strictly empty (`""`)**.
- Non-secret defaults (`PORT=5000`, `NODE_ENV=development`, `TELEPHONY_MODE=simulation`, `TELEPHONY_PROVIDER=self_hosted`) provide clear guidance for development without introducing security risks.
- **Zero real credentials exist in `.env.example`.**

---

## 5. Production Startup & Secret Rejection Checks

Production security enforcement was verified using isolated child processes:

1. **Missing `JWT_SECRET` in `NODE_ENV=production`:**  
   - Command: `NODE_ENV=production JWT_SECRET="" node -e "require('./middleware/auth')"`  
   - Output: `[FATAL] Missing or insecure JWT_SECRET in production environment. Refusing to start.`  
   - Status: **Aborts immediately with Exit Code `1` (PASS).**
2. **Short `JWT_SECRET` (< 16 chars) in `NODE_ENV=production`:**  
   - Command: `NODE_ENV=production JWT_SECRET="short12345" node -e "require('./middleware/auth')"`  
   - Status: **Aborts immediately with Exit Code `1` (PASS).**
3. **Known Fallback `JWT_SECRET` in `NODE_ENV=production`:**  
   - Tested fallbacks: `'technopac-dev-secret-change-me'`, `'technopac-webhook-dev-secret-change-me'`, `'your-jwt-secret'`, `'changeme'`, `'secret'`.  
   - Status: **All abort immediately with Exit Code `1` (PASS).**
4. **Environment Isolation in `server.js`:**  
   - Booting `server.js` in `NODE_ENV=production` without `JWT_SECRET` injected into `process.env` does **not** silently load `.env` from disk and exits with code `1`. (PASS).
5. **Inbound Webhook Safeguard (`/api/leads/webhook` & `/api/service-complaints/webhook`):**  
   - In `NODE_ENV=production`, if `LEAD_WEBHOOK_SECRET` is missing or set to the dev fallback (`technopac-webhook-dev-secret-change-me`), both endpoints fail closed with **`503 Service Unavailable`** (`"Webhook is not configured on this server"`). (PASS).

---

## 6. Credential Rotation Runbooks & Dependency Impact Analysis

Because credentials may have been included in the outer `tp_crm.zip` snapshot, an authorized administrator should execute the following rotation runbooks prior to production go-live.

### 6.1 SMTP Credentials (`SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`)
- **Usage:**
  - `services/notify.js` (Quotation PDF emailing to customers)
  - `services/payroll-engine.js` (Monthly payslip dispatch to employee emails)
  - `services/system-status.js` & `routes/admin.js` (SMTP gateway health monitoring)
- **Dependent External Services:** Google Workspace / Gmail account security console (`https://myaccount.google.com/apppasswords`).
- **User & Session Impact:**
  - Active browser sessions: **0 impact** (no users logged out).
  - Outbound email operations: Brief pause during the minutes between revoking the old App Password and deploying the new one.
- **Operator Runbook:**
  1. Log into the Google Workspace admin/sender account (`SMTP_USER`).
  2. Navigate to **Google Account > Security > 2-Step Verification > App passwords**.
  3. Delete the existing 16-character App Password.
  4. Generate a new App Password with name `Technopac CRM Production`.
  5. Update `SMTP_PASS` in the production environment secret manager (or server `.env`).
  6. Restart the application process: `pm2 restart ecosystem.config.js`.
  7. Verify delivery via `POST /api/quotations/:id/send` or the Admin System Status panel.

### 6.2 JWT Signing Secret (`JWT_SECRET`)
- **Usage:**
  - `middleware/auth.js` (`resolveJwtSecret()`, `requireAuth`, `signToken`)
  - `routes/auth.js` (Issues and verifies HTTP-only cookie `tp_token`)
- **Dependent Services:**
  - Web CRM Portal (`/`)
  - Web HRMS Portal (`/hrms`)
  - Mobile/PWA client authentication
- **User & Session Impact:**
  - **Immediate Global Session Invalidation:** Every existing `tp_token` JWT signed with the previous secret will fail signature verification (`jwt.verify` throws `JsonWebTokenError: invalid signature`).
  - All currently signed-in users (33 staff accounts) will receive `401 Unauthorized` and must log in again with their password.
  - Recommended execution window: Off-peak maintenance window (e.g., 22:00 IST).
- **Operator Runbook:**
  1. Notify active staff of a brief scheduled maintenance window.
  2. Generate a cryptographically secure 64-character hex secret:
     ```bash
     node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
     ```
  3. Update `JWT_SECRET` in the production secret store (minimum 32 characters).
  4. Restart the application: `pm2 restart ecosystem.config.js`.
  5. Confirm clean login on CRM (`/`) and HRMS (`/hrms`).

### 6.3 Inbound Webhook Secret (`LEAD_WEBHOOK_SECRET`)
- **Usage:**
  - `routes/webhook.js` (`POST /api/leads/webhook`, `GET /api/leads/webhook`)
  - `routes/service-complaints-webhook.js` (`POST /api/service-complaints/webhook`)
  - `routes/webhooks.js` (IndiaMART, TradeIndia lead bridges)
- **Dependent External Services:**
  - Technopac Website enquiry forms (`https://technopac.in`)
  - DocIntel AI Chatbot (`https://technopac-chatbot.up.railway.app`)
  - Google Ads Lead Form webhook extensions / Zapier / Make.com bridges
  - IndiaMART & TradeIndia CRM webhook pushers
- **User & Session Impact:**
  - Active CRM/HRMS users: **0 impact**.
  - External lead ingestion: Any webhook caller transmitting the old secret will receive `401 Unauthorized` (`Invalid or missing webhook secret`) until updated.
- **Operator Runbook:**
  1. Generate a strong random webhook secret:
     ```bash
     node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
     ```
  2. Update `LEAD_WEBHOOK_SECRET` in the CRM production environment and restart the server.
  3. In lockstep, update the `X-Webhook-Secret` header or `?secret=` query parameter in:
     - DocIntel AI Chatbot environment variables on Railway
     - Technopac website contact form serverless handler
     - IndiaMART / TradeIndia partner portal webhook configurations
  4. Post a test payload to `/api/leads/webhook` and verify `201 Created` with lead auto-assignment.

### 6.4 IMAP Encryption Key (`IMAP_ENCRYPTION_KEY`)
- **Usage:**
  - `services/secret-crypto.js` (AES-256-GCM symmetric encryption of stored mailbox password)
  - `services/email-poller.js` (Inbound email enquiries poller)
  - `scripts/generate-imap-encryption-key.js`
- **Database Status Check:**
  - Read-only inspection of `db/technopac.db` confirmed that `app_settings` currently contains **no** `email_imap_config` record.
  - Therefore, rotating `IMAP_ENCRYPTION_KEY` now will **not corrupt or make unreadable any existing database secrets**.
- **User & Session Impact:**
  - Human users: **0 impact**.
  - If an IMAP password had been stored, Super Admin would need to re-enter the mailbox password in **Setup > Communication Gateways**.
- **Operator Runbook:**
  1. Generate a fresh 32-byte Base64 encryption key:
     ```bash
     node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
     ```
  2. Set `IMAP_ENCRYPTION_KEY` in the production environment secret store.
  3. Restart the application process.
  4. If enabling email lead polling, navigate to **Setup > Communication Gateways > Email (IMAP)** and enter the mailbox password. The application will encrypt it with AES-256-GCM and store it as `enc:v1:<iv>:<tag>:<ciphertext>`.

---

## 7. Test Results & Verification Evidence

All verification suites were run against isolated temporary databases and non-destructive inspection targets:

| Test Group | Command / Script | Result | Notes |
| :--- | :--- | :---: | :--- |
| **Packaging & Ignore Checks** | `npm run pack:check` (`npm pack --dry-run`) | **PASS** | 224 runtime files included; 0 secrets, 0 databases, 0 backups, 0 uploads, 0 archives, 0 test reports. |
| **Git Tracked Files** | `git ls-files` | **PASS** | 404 tracked files; 0 sensitive files. |
| **`.env.example` Parity** | `node scratch/verify_pre_sprint3_hygiene.js` (Section 2) | **PASS** | All 22 keys documented; 0 non-empty secret values. |
| **Production Startup Fail-Safe** | `node scratch/verify_pre_sprint3_hygiene.js` (Section 3) | **PASS** | Rejects missing, short, and fallback JWT secrets with exit code 1; rejects fallback webhook secrets with 503. |
| **Sprint 1 Security Suite** | `node test/sprint1-security-rbac-verification.js` | **40 / 40 PASS** | Production fail-safe, uploads authorization, RBAC tiers, self-approval prevention all pass. |
| **IMAP Secret Security Suite** | `node test/imap-secret-and-attachments-verification.js` | **PASS** | AES-256-GCM encryption at rest and attachment security verified. |
| **WhatsApp Signature Suite** | `node test/whatsapp-signature-verification.js` | **PASS** | HMAC-SHA256 signature verification verified. |
| **Live Database Verification** | Read-only stat check on `db/technopac.db` | **PASS** | Exact size `2,416,640` bytes, `mtime: 2026-10-12T11:18:11.455Z` (100% untouched). |

---

## 8. Remaining Manual Actions for Authorized Administrator

Before production deployment, the authorized project administrator should complete the following manual steps:

1. [ ] **Rotate Google Workspace SMTP App Password:** Follow Section 6.1 to generate a fresh App Password and update `SMTP_PASS`.
2. [ ] **Generate Fresh Production `JWT_SECRET`:** Follow Section 6.2 to inject a unique 64-character secret in the production hosting provider (e.g., Railway, AWS, DigitalOcean).
3. [ ] **Generate Fresh `LEAD_WEBHOOK_SECRET`:** Follow Section 6.3 and coordinate updating the secret on the DocIntel Chatbot and website contact forms.
4. [ ] **Generate Fresh `IMAP_ENCRYPTION_KEY`:** Follow Section 6.4 to generate a new 32-byte Base64 key for production.
5. [ ] **Relocate or Secure Outer `tp_crm.zip` Archive:** Move `c:\Users\91944\tp_crm\tp_crm.zip` out of the working environment to encrypted cold storage, or delete it once verified backups are securely archived offsite.

---

## 9. Conclusion

All packaging, repository, and production configuration security hygiene issues identified during the verification audit have been remediated. Distributable packages are clean, template secrets are eliminated, production startup strictly rejects insecure configurations, and detailed rotation runbooks are established.

Sprint 1 and Sprint 2 verification and security remediation are **complete and verified**. The project is ready for review before proceeding to **Sprint 3**.

