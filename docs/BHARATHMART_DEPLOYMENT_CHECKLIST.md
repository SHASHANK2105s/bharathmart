# BharathMart — Production Deployment Checklist

1. **Resolve Open Dependency CVEs**: Patch `proxy-addr >=2.0.8`, `react-router-dom >=7.18.5`, `multer >=2.5.0`, `nodemailer >=10.1.4`, `engine.io >=6.6.13` and re-run Vitest + Vite builds.
2. **Provision Railway Environment Variables**:
   - Core: `NODE_ENV=production`, `DATABASE_URL`, `JWT_ACCESS_SECRET` (>=32 chars), `PAYOUT_ENCRYPTION_KEY` (64-hex), `CORS_ORIGIN`, `FRONTEND_URL`, `PRODUCTION_DOMAIN_URL`, `PRODUCTION_DOMAIN_HOST`, `INDEXNOW_HOST`.
   - Gateways & Couriers: `PAYMENT_PROVIDER` (`razorpay`|`cashfree`) + live keys & webhook secrets; `SHIPPING_PROVIDER=shiprocket` + live creds + `SHIPROCKET_WEBHOOK_SECRET`.
   - Comms & Infra: `EMAIL_PROVIDER` (`sendgrid`|`resend`|`smtp`) + verified sender domain; Indian DLT SMS keys; `PUSH_PROVIDER=real` + `VAPID_*`; `REDIS_URL`; `AV_SCAN_MODE=enforce` + `CLAMAV_HOST/PORT`; persistent `/app/uploads` volume or `STORAGE_PROVIDER=s3/cloudinary`.
   - Frontend Nginx: `BACKEND_ORIGIN`, `PORT=80`, plus build-time `VITE_SITE_URL`, `VITE_GOOGLE_CLIENT_ID`, `VITE_FACEBOOK_APP_ID`, `VITE_VAPID_PUBLIC_KEY`.
3. **DNS & SSL (`bharathmart.in` / `www.bharathmart.in`)**: Configure registrar DNS CNAME/ALIAS -> Railway custom domains, verify TLS cert, SPF/DKIM/DMARC, and OAuth origins.
4. **Native Mobile & Statutory Approvals**: Configure EAS `projectId`, sign/build Android AAB & iOS IPA, obtain written Indian CA (GST/TCS/TDS) & DPDP Legal Counsel sign-offs.
5. **Cutover & Smoke Verification**: Push branch, run `npx prisma migrate deploy`, execute [FINAL_POST_DEPLOYMENT_SMOKE_TEST.md](file:///C:/samp/docs/FINAL_POST_DEPLOYMENT_SMOKE_TEST.md).
