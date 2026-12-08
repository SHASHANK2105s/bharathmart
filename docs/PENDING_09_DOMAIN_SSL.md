# PENDING 09 — BharathMart Domain & SSL Activation

**Target Domains:** `bharathmart.in`, `www.bharathmart.in`  
**Observed DNS Probe (`Resolve-DnsName bharathmart.in` on `2026-12-08`):** **No active DNS records returned (unconfigured/unresolvable to Railway)**  
**Observed Legacy URL (`https://bharathmart.up.railway.app/`):** **HTTP 404 Application not found**

## 1. Software Readiness
- `frontend/nginx.conf` sets `Strict-Transport-Security`, CSP, `X-Forwarded-Proto $scheme`, and `/api/` proxy routing.
- `backend/src/index.ts` enforces strict `CORS_ORIGIN` list validation in production (`refuses "*"`), proxy headers (`trust proxy`), and uses `PRODUCTION_DOMAIN_URL` / `PRODUCTION_DOMAIN_HOST` for `sitemap.xml` & SEO metadata.

## 2. Registrar & Railway Activation Requirements (External Access Needed)
DNS records CANNOT be invented without Railway Custom Domain target values and domain registrar access:
1. Deploy Frontend & Backend services on Railway and verify staging URL `https://<service>.up.railway.app/api/health` returns `200` BEFORE DNS cutover.
2. In **Railway -> Frontend Service -> Settings -> Networking -> Custom Domains**, add `bharathmart.in` and `www.bharathmart.in` to obtain exact Railway **CNAME / A / TXT verification** targets.
3. Add those exact DNS records at the domain registrar (`bharathmart.in` registrar/Cloudflare), wait for propagation, and confirm Railway auto-provisions **Let's Encrypt TLS certificates**.
4. Configure canonical redirect (`www.bharathmart.in` -> `bharathmart.in` at Cloudflare/Nginx edge) and verify:
   - `CORS_ORIGIN="https://bharathmart.in,https://www.bharathmart.in"`
   - `FRONTEND_URL="https://bharathmart.in"`
   - Google/Facebook OAuth Authorized JavaScript Origins & Redirect URIs updated to `https://bharathmart.in`.
   - Email SPF/DKIM/DMARC records published on the same DNS zone before activating transactional email.
