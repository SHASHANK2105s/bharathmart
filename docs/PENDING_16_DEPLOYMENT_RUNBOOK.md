# PENDING 16 — Production Deployment & Rollback Runbook

**IMPORTANT:** Do NOT execute automated production deploys without explicit authorization, provisioned Railway services, and complete environment variables.

## 1. Pre-Deploy Verification Gate
1. Confirm dedicated Railway Project exists with: Managed **PostgreSQL (`pgvector` + `pgcrypto`)**, **Redis 7**, **S3/R2 private bucket**, **ClamAV sidecar**, **Backend**, and **Frontend**.
2. Inject all **Staging** variables first into a staging environment (`NODE_ENV=production`, test payment/shipping/email/storage/ClamAV keys — NO `DEMO_OTP`).
3. Confirm `npx prisma migrate deploy` safety (zero destructive table drops without backup snapshot).
4. Take an explicit Railway PostgreSQL backup snapshot before applying any production migration.

## 2. Exact Manual Deployment Commands (After Authorization)
```powershell
# 1. Authenticate & link the production Railway project/service (replace <project-id> / service names)
railway login
railway link --project <BHARATHMART_PROD_PROJECT_ID>

# 2. Deploy Backend service first (runs: npx prisma migrate deploy && node dist/index.js)
Set-Location C:\samp\backend
railway up --service backend

# 3. Verify Backend health cleanly before Frontend traffic switch
curl.exe -fsS https://<backend-service>.up.railway.app/api/health

# 4. Deploy Frontend Nginx service with build args (VITE_RAZORPAY_KEY_ID, VITE_SITE_URL=https://bharathmart.in, etc.)
Set-Location C:\samp\frontend
railway up --service frontend

# 5. Bind Custom Domains (bharathmart.in + www.bharathmart.in) in Railway Dashboard -> Frontend Networking
# 6. Verify DNS propagation, TLS cert, private upload 403 check, and 1 controlled Rs 1 test checkout + refund
curl.exe -fsS https://bharathmart.in/api/health
curl.exe -I https://bharathmart.in/uploads/private/nonexistent.pdf   # Must return 403 Forbidden
```

## 3. Exact Rollback Procedure
If post-deployment smoke tests fail, error rate exceeds 2%, or webhooks/payments fail:
```powershell
# 1. Immediately enable maintenance mode or roll back Frontend & Backend services in Railway Dashboard:
#    Railway Project -> Service -> Deployments -> Select previous known-good deployment -> "Redeploy"
#    Or via CLI:
railway rollback --service backend
railway rollback --service frontend

# 2. If a schema migration caused failure (forward-fix preferred; only restore DB snapshot on fatal corruption):
#    Railway PostgreSQL -> Backups -> Restore snapshot taken immediately prior to deploy.

# 3. Verify health recovery:
curl.exe -fsS https://bharathmart.in/api/health
```
