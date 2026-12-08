# BharathMart — Final Deployment Gap Analysis

**Date:** 2026-12-08  
**Branch:** `v5-commercial-expansion`

| Gap ID | Category | Gap Description | Severity | Resolution Status | Owner |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **GAP-01** | Payments | Live Razorpay / Cashfree merchant keys, Route split activation, and signed webhook endpoints unprovisioned locally | **CRITICAL (External)** | Code hardened fail-closed in `paymentAdapter.ts` & `paymentProviderFactory.ts`; awaiting live secrets | Project Owner / Ops |
| **GAP-02** | Logistics | Live Shiprocket credentials & pickup warehouse nicknames unprovisioned locally | **HIGH (External)** | Code fail-closed in prod for booking & webhook secret verified; awaiting courier tokens | Logistics Ops |
| **GAP-03** | Messaging | Production SMTP/Resend/SendGrid domain-verified credentials, DLT-registered Indian SMS gateway, and FCM/VAPID keys unprovisioned | **HIGH (External)** | Verified sender adapter + fail-closed `console` warning in prod; awaiting provider keys | DevOps / Ops |
| **GAP-04** | Infrastructure | Managed Redis (`REDIS_URL`), ClamAV sidecar (`AV_SCAN_MODE=enforce`), and off-site S3/R2 object storage unprovisioned on target prod | **HIGH (External)** | Code supports graceful fallback for Redis + fail-closed `enforce` for ClamAV; attach managed services | DevOps |
| **GAP-05** | Dependencies | `npm audit` flagged `proxy-addr < 2.0.8` (Critical) in backend Express transitive tree and `cross-spawn` / `react-router` / `vite` advisories | **HIGH (Code/Pkg)** | Documented exact package advisories; upgrade via lockfile & `overrides` with full regression pass before cutover | Engineering |
| **GAP-06** | Domain & SSL | `bharathmart.in` and `www.bharathmart.in` DNS records, Railway custom domain binding, SSL certs, and SPF/DKIM/DMARC not yet verified | **HIGH (External)** | Checklist created in `FINAL_DOMAIN_AND_SSL_CHECKLIST.md`; retain `bharathmart.up.railway.app` until DNS verified | Domain Admin / DevOps |
| **GAP-07** | Mobile Builds | `mobile/app.json` has placeholder `REPLACE_WITH_EAS_PROJECT_ID`; Android AAB/APK & iOS IPA builds not executed on Windows | **HIGH (External)** | All 57 mobile JSX/JS files syntax-verified; run `eas build` once Expo & store accounts are linked | Mobile Release |
| **GAP-08** | Legal & Tax | Written Indian Chartered Accountant (GST/TCS Sec 52/TDS Sec 194-O) and Legal/DPO (DPDP Act 2023) sign-offs pending | **CRITICAL (External)** | Statutory technical controls implemented; legal & CA sign-off required before commercial launch | Legal / CA |
| **GAP-09** | Payment/AI Code Bugs | Production mock payment bypass, `verify-upi` missing ledger/state guard, Gmail TLS `rejectUnauthorized: !isGmail`, AI Production HTTP 500 offline crash, missing CI workflow | **RESOLVED IN CODE** | All fixed cleanly and verified via `final_production_audit.test.ts` (5/5) & CI workflow `.github/workflows/ci.yml` | Engineering |
