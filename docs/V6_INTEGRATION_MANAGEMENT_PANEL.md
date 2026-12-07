# BHARATHMART V6 — PARTNER & INTEGRATION MANAGEMENT PANEL

- **Business Owner:** `INTEGRATION_MANAGER`
- **Backend Routes:** `backend/src/routes/integrationsV6.routes.ts` (`/api/v6/integrations/*`) + reused `integrationHealth.service.ts` & `v3Ops.routes.ts`
- **Frontend Component:** `frontend/src/components/admin/v6/IntegrationsV6Panel.tsx`
- **Database Models:** `IntegrationProviderConfig`, `IntegrationHealthCheck`, `IntegrationIncident`, `WebhookEventLog`, `ApprovalRequest`

## Providers Tracked
Razorpay, Cashfree, UPI, Shiprocket Logistics, Transactional Email (SMTP/SendGrid/Resend), SMS, Push (Expo/Web Push), Storage (S3/Cloudinary/Local), Redis, PostgreSQL, AI Recommendation, AI Semantic Search, AI Production, AI Core, and ClamAV.

## Implemented Capabilities
- Live connectivity health probes (`POST /api/v6/integrations/providers/:serviceKey/probe`) with environment classification (`SANDBOX`, `PRODUCTION`, `LOCAL`, `UNCONFIGURED`).
- Last successful verification, last failure, failure count, latency, webhook delivery status, SLA target, operational owner, and recovery instructions.
- Webhook retry (`POST /api/v6/integrations/webhooks/:id/retry`) preserving strict `signatureValid` enforcement.
- Integration incident logging/resolution and `SENSITIVE_CONFIG` change approval requests.
- **Credential & Status Honesty**: Raw secrets are never returned; providers are marked `liveVerified=true` only when configured AND passing an active probe.
