# V9 Final Commercial Launch Readiness Report

**Project:** BharathMart (Hybrid B2C Amazon + B2B IndiaMART Marketplace)  
**Branch:** `v5-commercial-expansion` (Audited against commit `9d8d41ca174342c0090a51d6f86181f5a9282ca0` + V9 activation hardening changes)  
**Target Domain:** `https://bharathmart.in` & `https://www.bharathmart.in`  
**Final Decision:** **BLOCKED BY EXTERNAL DEPENDENCIES**

---

## 1. Software Verification Scorecard (Post-V9 Changes)
- `prisma validate`: **Passed** (`60` migrations).
- Backend `tsc` build: **Passed** (0 errors).
- Backend Vitest: **19/19 suites, 120/120 tests passed** (includes new `tests/v9_production_activation.test.ts` validating private KYC/dispute isolation, S3 SigV4 presigned URLs, production scanner guard, and alert webhook SSRF check).
- Specialized engines: BuyBox **5/5 passed**, Media Filtration **17/17 passed**.
- Frontend `tsc --noEmit`: **Passed** (0 errors).
- Frontend Vitest: **4/4 suites, 16/16 tests passed**.
- Frontend Vite build: **Passed** (`2,442` modules, PWA `179` entries).
- Mobile JSX/JS AST check: **57/57 files passed**.
- Dependency audit: **0 critical advisories** remaining in both backend (`53 -> 15` total) and frontend (`19 -> 12` total).
- Dev DB synthetic test user cleanup check: **0 test accounts remaining**.

---

## 2. Strictly Categorized Launch Blockers

### A. Code Defects Remaining
- **None critical blocking software operation.** All code-level gaps discovered in V9 (`storageAdapter.ts` S3/Cloudinary stubs, private KYC/dispute document RBAC isolation, `fileValidation.ts` Vitest VM interop, `observability.service.ts` external alert webhook forwarding, `nginx.conf` private path defense, and non-breaking critical npm patches) have been resolved and verified by automated tests.

### B. Infrastructure Requirements (External / Railway)
1. Live Railway CLI session was unavailable (`HTTP 403` token refresh); production service variables, volumes, and `pgvector` DB status must be verified directly in Railway Dashboard.
2. Provision Railway managed **PostgreSQL** (`pgvector` + `pgcrypto` enabled) and **Redis 7** (`REDIS_URL`).
3. Deploy **ClamAV sidecar** (`AV_SCAN_MODE=enforce`) so KYC uploads succeed in `NODE_ENV=production` without bypassing virus scanning.
4. Set `STORAGE_PROVIDER=s3` with private S3/R2 bucket credentials (or mount persistent volume) so container redeploys do not wipe media/KYC documents.
5. Configure DNS records (`bharathmart.in` & `www.bharathmart.in`) and verify Railway HTTPS SSL certificates.

### C. External Provider Requirements
1. **Payments:** Live approved Razorpay (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` + Route enabled) and/or Cashfree Production merchant credentials; controlled ₹1 live order + refund verification.
2. **Logistics:** Live Shiprocket merchant account (`SHIPROCKET_EMAIL`, `SHIPROCKET_PASSWORD`, `SHIPROCKET_PICKUP_LOCATION`, `SHIPROCKET_WEBHOOK_SECRET`) + wallet funding + pickup test.
3. **Email & SMS:** SendGrid/Resend verified `bharathmart.in` domain (`SPF`/`DKIM`/`DMARC`) and Indian TRAI **DLT Entity/Header/Template** approval for cellular OTPs; unset `DEMO_OTP`.
4. **Push & Monitoring:** Production VAPID keypair (`VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`), external uptime check on `/api/health`, and `ALERT_WEBHOOK_URL` webhook destination.

### D. Legal and Tax Approvals
1. Chartered Accountant sign-off on GST HSN mapping, Section 52 CGST TCS, Section 194-O TDS, and T+1/T+2 escrow settlement compliance.
2. Legal/DPDP Act 2023 sign-off on Privacy Policy, Terms of Service, Seller Agreement, and published Grievance Officer contact.

### E. Business Decisions
1. Finalize platform commission rates, shipping fee waiver threshold (`FREE_SHIPPING_THRESHOLD`), COD availability limits, and controlled launch cohort (soft-launch curated sellers/pincodes vs open public launch).

### F. Mobile Publishing Requirements
1. Replace `REPLACE_WITH_EAS_PROJECT_ID` in `mobile/app.json`, install/authenticate Expo EAS CLI, configure `eas.json` with production `https://bharathmart.in/api` URL, upload APNs/FCM credentials, and execute real `.aab`/`.ipa` builds for Google Play Console & Apple App Store review.

---

## 3. Exact Controlled Launch Execution Sequence
1. Provision Railway PostgreSQL (`pgvector`), Redis, S3/R2 bucket, and ClamAV sidecar.
2. Obtain and inject all production secrets from [V9_PRODUCTION_ENVIRONMENT_CHECKLIST.md](file:///C:/samp/docs/V9_PRODUCTION_ENVIRONMENT_CHECKLIST.md).
3. Bind `bharathmart.in` + `www.bharathmart.in` DNS CNAME/ALIAS records and confirm valid TLS + `GET https://bharathmart.in/api/health`.
4. Run controlled smoke verification: 1 test seller onboarding + KYC scan, 1 ₹1 live payment + webhook capture + Shiprocket booking + refund reconciliation.
5. Clear any smoke test data cleanly, obtain CA/Legal sign-off, promote soft launch, and monitor P95 latency/errors + `ALERT_WEBHOOK_URL` continuously for 72 hours.
