# BharathMart V7 — External Blockers & Production Dependencies Register

All internal codebase, schema, UI, API, test, and local benchmark work for V7 is complete. The following external dependencies remain outside repository control and strictly block commercial launch:

| Category | Dependency | Current Status in Repo | Required Action Before Go-Live |
| :--- | :--- | :--- | :--- |
| **Payments** | Razorpay & Cashfree Live API Keys + Webhook Secrets | Sandbox/unconfigured in local dev; synthetic tests blocked from financial txns | Configure live keys in Railway secrets & verify signed webhooks in UAT |
| **Logistics** | Shiprocket / Courier Live Credentials | Integration service implemented; live creds unprovisioned locally | Provision carrier API tokens & validate live AWB/pickup webhook flow |
| **Messaging** | SMTP / Transactional Email, SMS Gateway & Push | Delivery adapters present; external provider keys unprovisioned | Configure production SPF/DKIM SMTP, DLT-registered Indian SMS templates, & FCM/APNs |
| **Caching & Queues** | Managed Redis (`REDIS_URL`) | Graceful fallback / health probe accurately reports unconfigured | Provision managed Redis instance on Railway for multi-instance rate limits & job queues |
| **Malware / Security** | ClamAV Daemon (`CLAMAV_HOST`/`PORT`) | Upload scan hooks check daemon availability cleanly without fake green status | Attach ClamAV container/sidecar in production environment |
| **Off-site Backups** | Object Storage Bucket (S3 / R2 / GCS) | Local disk + AES-256-GCM encryption + scratch restore implemented | Mount/configure off-site S3-compatible bucket for cross-region backup replication |
| **Mobile Apps** | Expo EAS Build, Android Keystore, Apple Developer Signing | JS/JSX screens updated (`OrderDetailScreen.js`); Windows cannot run iOS native builds | Trigger EAS production builds & submit Play Store / App Store binaries |
| **Indian Legal & Tax** | Chartered Accountant (GST/TCS/TDS) & DPDP Advocate/DPO Sign-off | Technical GST Credit/Debit Notes, Tax Policy, RoPA, DSR, Legal Holds & Breach SLA built | Obtain formal written legal review of Privacy/Terms/DPDP notices & CA tax parity sign-off |
| **Hosting & SSL** | Railway Production Env Vars, Custom Domain & Live Traffic Validation | Deployed commit precedes V7 push (`bharathmart.up.railway.app`); not pushed automatically | Set env vars, deploy V7 commit explicitly when approved, and verify SSL & live health checks |
