# BharathMart Remaining Blockers & Manual Go-Live Actions

## 1. Infrastructure & Deployment Blockers (Highest Priority)
1. **Railway Services Not Provisioned:** Linked Railway workspace (`pavanjois123's Projects / confident-caring`) has `Service: None`, and `https://bharathmart.up.railway.app/` currently returns `404 Application not found`. Must create/link Backend, Frontend, Managed PostgreSQL (`pgvector` + `pgcrypto`), Redis 7 (`REDIS_URL`), and ClamAV sidecar (`AV_SCAN_MODE=enforce`) services.
2. **Production Object Storage Bucket:** Configure S3 (`ap-south-1`) or Cloudflare R2 (`STORAGE_PROVIDER=s3`, `AWS_S3_BUCKET`, IAM keys, Block Public Access on `private/*`) so uploads survive stateless container deploys.
3. **Custom Domain & SSL (`bharathmart.in` / `www.bharathmart.in`):** Add custom domains in Railway Dashboard, configure registrar DNS (`CNAME`/`ALIAS`/`TXT`), confirm TLS certificates, update `CORS_ORIGIN`, `FRONTEND_URL`, OAuth origins, and Email SPF/DKIM/DMARC records.

## 2. External Provider & Credential Blockers
4. **Payment Gateway Activation:** Provision live KYC-approved Razorpay credentials (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, Route splits enabled) and run 1 controlled ₹1 live verification + refund. *(Keep Razorpay as Day-1 primary PG; do NOT set `PAYMENT_PROVIDER=cashfree` until `paymentAdapter.ts` wires Cashfree into `/orders/checkout`.)*
5. **Shiprocket Logistics Activation:** Add live `SHIPROCKET_EMAIL`, `SHIPROCKET_PASSWORD`, `SHIPROCKET_PICKUP_LOCATION`, `SHIPROCKET_WEBHOOK_SECRET`, recharge wallet, and run 1 pickup/AWB smoke test.
6. **Transactional Email & India TRAI DLT SMS:** Authenticate `bharathmart.in` in SendGrid/Resend, register Entity/Header/Templates on TRAI DLT portal, wire SMS API keys, and **unset `DEMO_OTP`** before public launch.
7. **Web Push & External Monitoring:** Generate production VAPID keys (`PUSH_PROVIDER=real`), configure `ALERT_WEBHOOK_URL` (Slack/PagerDuty), and point UptimeRobot/BetterStack at `https://bharathmart.in/api/health`.

## 3. Mobile App Store Release Blockers
8. **Expo EAS Setup & Store Builds:** Install `eas-cli`, run `eas init` to replace `"REPLACE_WITH_EAS_PROJECT_ID"` in `mobile/app.json`, configure `EXPO_PUBLIC_API_URL=https://bharathmart.in/api`, upload Play Store service account JSON & Apple Distribution/APNs credentials, and execute real `.aab`/`.ipa` builds.

## 4. Remaining Software Hardening & Visual Verification (Post-Chrome/Pre-Scale)
9. **Interactive Chrome DevTools Audit:** Start Chrome with remote debugging enabled (`--remote-debugging-port`) to execute visual responsiveness (`1440px`/`390px`), Lighthouse, and interactive form clicking across all 43 routed web pages.
10. **P0/P1 Backlog Items Not Blocking Controlled Local Tests But Important Before Uncapped Scale:**
    - Wire `Auth` gating + real APIs onto the 5 industrial portals (`ClientPanel`, `ServicePanel`, `SupplierPanel`, `FatPortal`, `DistributorPortal`) and restrict `industrialPortals.routes.ts` agent assignment scope.
    - Wire Cashfree into `paymentAdapter.ts:92` if multi-PG checkout fallback on `/api/orders/checkout` is desired.
    - Unify Section 52 TCS rate (`0.5%` taxable per Notification 15/2024 vs `1%` gross) in `ledger.service.ts` after CA sign-off, wrap partial-refund/dispute credit notes inside shared `$transaction` with clawbacks, and plan non-destructive `Int` paise migration for legacy `Float` monetary columns.
    - Add AppNavigator token gate + `client.js` base URL update (`bharathmart.in`) in mobile before EAS release.

## 5. Legal & Tax Approvals
11. **Indian CA & Advocate Sign-Offs:** Formal approval of Section 52 CGST TCS, Section 194-O TDS, HSN/E-Invoice/E-Way Bill workflows, Consumer Protection (E-Commerce) Rules 2020 disclosures, DPDP Act 2023 consent/breach SOPs, and published Grievance Officer contact.
