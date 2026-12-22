# Deploying BharathMart on Render

BharathMart ships with a root Render Blueprint at [`render.yaml`](../render.yaml) that provisions:

1. **Managed PostgreSQL 16** (`bharathmart-db`)
2. **Managed Redis / Key Value** (`bharathmart-redis`)
3. **Operations CRM** (`bharathmart-crm`, Docker)
4. **Marketplace API & WebSockets** (`bharathmart-backend`, Docker — runs `npx prisma migrate deploy` on boot)
5. **Frontend PWA + Nginx Gateway** (`bharathmart-frontend`, Docker — serves static React/Vite bundle and proxies `/api/`, `/crm-api/`, `/socket.io/`, `/uploads/`, `/sitemap.xml`, and crawler SSR cleanly)

---

## Step 1 — Push Your Repository to GitHub

Render Blueprints sync from a GitHub repository. From `C:\samp`:

```powershell
# Confirm your GitHub remote points to your BharathMart repository
git remote add origin https://github.com/SHASHANK2105s/bharathmart.git
git status

# Stage and commit all changes (secrets in .env are excluded via .gitignore)
git add -A
git commit -m "chore(deploy): prepare Render Blueprint and production hardening"
git push -u origin v5-commercial-expansion
```

> If you want Render to track `main` instead of `v5-commercial-expansion`, merge or push to `main` (`git push origin HEAD:main`).

---

## Step 2 — Deploy via Render Blueprint

1. Open [https://dashboard.render.com](https://dashboard.render.com) and sign in.
2. Click **New +** -> **Blueprint**.
3. Connect GitHub and select `SHASHANK2105s/bharathmart` (choose the branch you pushed above).
4. Render reads [`render.yaml`](../render.yaml) and prompts you for the shared secret marked `sync: false`:
   - `CRM_WEBHOOK_SECRET` (on `bharathmart-backend`)
   - `LEAD_WEBHOOK_SECRET` (on `bharathmart-crm`)
   Enter the **same** 32+ character secret string for both fields (never reuse `bharathmart-crm-sync-secret` in production).
5. Click **Apply**. Render creates and links the database, Redis, CRM, Backend, and Frontend services automatically.

---

## Step 3 — Post-Boot Host Alignment (Important First Check)

If Render appends a random suffix to your generated web service URL (for example `https://bharathmart-frontend-a1b2.onrender.com`), update these environment variables in Render Dashboard and trigger a quick manual deploy:

- On **`bharathmart-backend`**:
  - `CORS_ORIGIN` = `https://<your-actual-frontend-host>.onrender.com`
  - `PUBLIC_APP_URL` = `https://<your-actual-frontend-host>.onrender.com`
- On **`bharathmart-crm`**:
  - `ALLOWED_ORIGINS` = `https://<your-actual-frontend-host>.onrender.com`

---

## Step 4 — Switching From Starter/Demo Mode to Full Production

In [`render.yaml`](../render.yaml), initial services default to `plan: free` so Blueprint Apply succeeds without requiring paid disks up front. Before serving live customer traffic:

1. **Upgrade Database & Web Plans**: Change `plan: free` -> `plan: starter` (or `standard`) on `bharathmart-db`, `bharathmart-backend`, `bharathmart-frontend`, and `bharathmart-crm` to eliminate cold-start spin-downs and free-DB 30-day expiry.
2. **Persistent Storage / Object Storage**:
   - Configure S3 or Cloudflare R2 on `bharathmart-backend`: `STORAGE_PROVIDER=s3`, `AWS_S3_BUCKET`, `AWS_S3_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`.
   - Export CRM SQLite data to Managed Postgres using `npm run db:export-postgres` inside `crm/` or attach a Render Persistent Disk at `/data`.
3. **Live Gateways & Security**:
   - Set Razorpay (`PAYMENT_PROVIDER=razorpay`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`).
   - Set Shiprocket (`LOGISTICS_PROVIDER=shiprocket`, `SHIPROCKET_EMAIL`, `SHIPROCKET_PASSWORD`).
   - Set SMTP & Fast2SMS (`EMAIL_PROVIDER=smtp`, `FAST2SMS_API_KEY`) and malware scan (`AV_SCAN_MODE=virustotal` with `VIRUSTOTAL_API_KEY`, or external ClamAV sidecar).
4. **Verify Health Probes After Deploy**:
   - `https://<your-frontend-host>/` -> HTTP `200` (BharathMart UI)
   - `https://<your-frontend-host>/api/health/ready` -> HTTP `200` (`database: ok`, `redis: ok`)
   - `https://<your-frontend-host>/crm-api/api/health` -> HTTP `200` (`ok: true`)
   - `https://<your-frontend-host>/sitemap.xml` -> HTTP `200` (dynamic XML sitemap)
