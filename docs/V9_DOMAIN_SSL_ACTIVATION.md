# V9 Custom Domain & SSL Activation Report

**Target Primary Domain:** `https://bharathmart.in`  
**Secondary Domain:** `https://www.bharathmart.in`  
**Current Railway Staging Domain:** `https://bharathmart.up.railway.app/`

---

## 1. Code & Proxy Readiness Verified
- `frontend/nginx.conf` preserves `X-Forwarded-Proto $scheme`, `Strict-Transport-Security`, and proxies `/api/` & `/socket.io/` safely to `${BACKEND_ORIGIN}`.
- `backend/src/index.ts` enforces exact `CORS_ORIGIN` allow-listing in production and honors proxy trust (`trust proxy`) + SEO domain environment vars (`PRODUCTION_DOMAIN_URL`, `PRODUCTION_DOMAIN_HOST`).

## 2. External Registrar / DNS Actions Required (Blocked Externally)
DNS records and Let's Encrypt/Railway SSL certificate issuance cannot be executed from this workspace without registrar/Railway account access:
1. In **Railway -> Frontend Service -> Settings -> Networking -> Custom Domains**, add:
   - `bharathmart.in`
   - `www.bharathmart.in`
2. Configure **DNS Records** at the domain registrar (GoDaddy / Cloudflare / Namecheap):
   - `CNAME www -> <railway-provided-cname-target>`
   - `ALIAS / ANAME` (or Cloudflare CNAME flattening) `@ -> <railway-provided-target>`
   - TXT verification record if requested by Railway.
3. Optional dedicated API subdomain: add `api.bharathmart.in` on Railway Backend Service + matching CNAME.
4. Configure canonical redirect `www.bharathmart.in -> bharathmart.in` (or vice versa) and verify SSL certificate auto-issuance before launch.
5. Set `CORS_ORIGIN="https://bharathmart.in,https://www.bharathmart.in"`, `FRONTEND_URL="https://bharathmart.in"`, `PRODUCTION_DOMAIN_URL="https://bharathmart.in"`, and `PRODUCTION_DOMAIN_HOST="bharathmart.in"` in Railway Backend Variables.
