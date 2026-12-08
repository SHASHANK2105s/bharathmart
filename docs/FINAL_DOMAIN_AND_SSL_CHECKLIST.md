# BharathMart — Final Domain, DNS & SSL Checklist

**Target Domains:** `bharathmart.in` & `www.bharathmart.in`  
**Temporary Staging URL:** `https://bharathmart.up.railway.app/`  
**Current Classification:** **EXTERNAL BLOCKER** (DNS registrar changes & Railway custom domain binding must be completed by domain owner)

---

## 1. Domain Registrar & Railway Configuration Steps (Manual Actions)
1. **Railway Custom Domains (Frontend Service)**:
   - Open Railway Dashboard -> Frontend Service -> Settings -> Networking -> Custom Domains.
   - Add `bharathmart.in` (apex) and `www.bharathmart.in`.
   - Copy the exact CNAME / ALIAS target provided by Railway.
2. **DNS Records at Registrar**:
   - `ALIAS` / `ANAME` / Cloudflare flattened `CNAME` for `@` (`bharathmart.in`) -> `<railway-target>`.
   - `CNAME` for `www` -> `<railway-target>` (or redirect `www` <-> apex cleanly on Edge/Nginx once active).
3. **SSL Certificate & HTTPS Enforcement**:
   - Wait for Railway Let's Encrypt certificate issuance after DNS propagation (`TLS 1.2+` verified via `devopsV6` SSL probe).
   - Enable Cloudflare/Railway Always Use HTTPS + HSTS (`Strict-Transport-Security` header now present in `frontend/nginx.conf`).
4. **Canonical, CORS, OAuth & SEO Parity**:
   - Set backend `CORS_ORIGIN="https://bharathmart.in,https://www.bharathmart.in"`.
   - Set backend `FRONTEND_URL="https://bharathmart.in"` and `PRODUCTION_DOMAIN_HOST="bharathmart.in"` and `INDEXNOW_HOST="bharathmart.in"`.
   - Set frontend build env `VITE_SITE_URL="https://bharathmart.in"`.
   - Add `https://bharathmart.in` and `https://www.bharathmart.in` to Google OAuth Authorized JavaScript Origins and Facebook Login App Domains.
5. **Email Authentication DNS Records (SPF / DKIM / DMARC)**:
   - Publish `TXT` SPF record (`v=spf1 include:sendgrid.net ~all` or chosen ESP).
   - Add ESP DKIM `CNAME`/`TXT` keys from SendGrid/Resend verified domain setup.
   - Publish `_dmarc.bharathmart.in` `TXT` (`v=DMARC1; p=quarantine; rua=mailto:dmarc@bharathmart.in`).
6. **Until DNS & SSL Cutover Complete**:
   - Retain `https://bharathmart.up.railway.app/` as the temporary staging/deployment address.
