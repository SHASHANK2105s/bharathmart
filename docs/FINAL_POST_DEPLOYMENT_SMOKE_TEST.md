# BharathMart — Post-Deployment Smoke Test Checklist

**Status:** **NOT YET EXECUTED (Pending Explicit Production Deployment Authorization & External Credentials)**  
*(Per Phase 18–19 rules, live Railway production deployment has NOT been performed without authorization.)*

Execute every check below immediately after an authorized deployment to `https://bharathmart.up.railway.app/` or `https://bharathmart.in`:

- [ ] **Homepage & SSL**: `GET https://bharathmart.in/` returns HTTP `200`, valid TLS certificate, HSTS/CSP headers, zero browser console errors.
- [ ] **Backend Live & Ready Probes**: `GET /api/health/ready` reports `database: HEALTHY`, `redis` healthy, active migrations `>= 59`.
- [ ] **Login & Registration / OTP**: Test registration OTP email/SMS delivery via real provider and verify session token + refresh rotation.
- [ ] **Product Search, Details & Images**: Verify `/api/products`, semantic search, `/products/:id`, and `/uploads/*` image delivery load cleanly.
- [ ] **Cart & Checkout (Approved Sandbox/Small Test Order Only)**: Add to cart -> Checkout -> Payment signature verification & webhook log (`WebhookEventLog`).
- [ ] **Seller Dashboard & Admin Operations**: Verify `/dashboard/seller` order access, `/admin` launch assurance (`GET /api/admin/v3/launch-assurance`), background jobs, and alert rules.
- [ ] **Database Writes & Backups**: Confirm new orders write cleanly and scheduled `createDatabaseBackup()` completes without errors.
