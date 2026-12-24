# BHARATHMART ↔ TECHNOPAC CRM ENQUIRY INTEGRATION SPECIFICATION

**Reference Brief:** Technopac — *Bharat Mart Enquiry Integration (Developer Requirements & CRM Interface Brief)*  
**Target Seller Email Identifier:** `shashankbsshashank@gmail.com`  
**CRM Baseline Integrated:** `rishithamurthy/tp_crm` `work/panels-2026-12` (`684c425`, 24 Dec 2026)  
**Verified Codebase:** `backend/src/utils/crmBridge.ts`, `backend/src/routes/crmBridge.routes.ts`, `backend/src/routes/inquiry.routes.ts`, `crm/routes/webhook.js`, `crm/services/integration-health.js`, `crm/services/automation-jobs.js`, `crm/services/sa-console.js`, `crm/services/system-status.js`, `crm/server.js`

---

## 1. Responses to Section 6 (Requirements 1–8)

1. **Provider Name & Source Label:** Exact source string **`Bharat Mart`** (`source: "Bharat Mart"`). Never routed through or labelled as IndiaMART (`executeIndiaMartPoll` remains isolated for IndiaMART MAPI v2).
2. **Canonical Seller ID Resolution (`shashankbsshashank@gmail.com`):**
   - **Endpoint:** `GET /api/crm-bridge/seller-identity?email=shashankbsshashank@gmail.com` (authenticates via `X-Webhook-Secret` or Admin/Seller JWT).
   - **Response:** Returns `{ provider: "Bharat Mart", email, user_id, seller_id, company_name, verification_status, crm_allowlisted }`.
   - **Canonical Seller ID & Allowlist Check:** Once registered/created in staging/production, `/seller-identity` returns its canonical `SellerProfile.id`. On the CRM (`684c425`), configuring `BHARAT_MART_ALLOWED_SELLER_IDS` / `BHARAT_MART_ALLOWED_SELLER_EMAILS` is **required** (unconfigured servers return `503` and queue the payload in `enquiry_capture_failures`), and every seller field present in the payload must match its allowlist (`403` otherwise).
3. **Webhook Subscription, Event Types, Edits & Cancellations:**
   - **Delivery URL:** `POST https://<CRM_HOST>/api/leads/webhook` (`Content-Type: application/json`).
   - **Events Sent:**
     - Inquiry creation (`POST /api/inquiries`) → `event_type: "NEW"`.
     - Inquiry status update (`PATCH /api/inquiries/:id/status`) → `event_type: "UPDATED"` (`RESPONDED`) or `"CANCELLED"` (`CLOSED`) with `status_update`. On CRM (`684c425`), each distinct `UPDATED` / `CANCELLED` update appends `[Bharat Mart UPDATED|CANCELLED: ...]` with its payload details and `(ref <hash>)` to `leads.notes` without overwriting customer fields; exact duplicate deliveries are ignored.
   - **Receive Time vs Provider Time:** CRM sets `leads.created_at` to CRM receive time (`Date.now()`) so backdated deliveries do not immediately trigger false SLA overdue alerts, while preserving `Enquiry time (Bharat Mart): <enquiry_timestamp>` in notes.
   - **Composite Idempotency Key:** BharathMart sends `enquiry_id` (plus `seller_id` when available and/or `seller_email`) without `external_lead_id`, `lead_id`, or `id`, allowing the CRM to derive `bharatmart:<seller_id>:<enquiry_id>` (or `bharatmart:default:<enquiry_id>` when only `seller_email` is present) unambiguously across webhook, replay, and polling paths.
4. **Authentication, HMAC Signatures & Key Rotation:**
   - **Headers Sent:** `X-Webhook-Secret`, `X-BharatMart-Timestamp` (epoch seconds), `X-BharatMart-Signature` (`sha256=<hex>` HMAC-SHA256 over `${timestamp}.${rawBody}`).
   - **Raw Body & Constant-Time Checks:** CRM mounts `jsonWithRawBody()` (`crm/middleware/raw-body.js`) and verifies signatures with `crypto.timingSafeEqual`.
   - **Zero-Downtime Key Rotation:** Both sides support optional previous secrets (`CRM_WEBHOOK_PREVIOUS_SECRET` on BharathMart and `LEAD_WEBHOOK_PREVIOUS_SECRET` on CRM) alongside the primary secret.
5. **Retries, Bounded Window, Dead-Letter & Replay:**
   - BharathMart retries transient `408`, `429`, `5xx`, and network timeouts with exponential backoff + jitter (`CRM_SYNC_MAX_ATTEMPTS`, default `3`; `CRM_SYNC_TIMEOUT_MS`, default `5000ms`), stopping immediately on permanent `4xx` (except `408`/`429`).
   - Failed attempts are persisted to `WebhookEventLog` (`provider: "TECHNOPAC_CRM"`).
   - Scheduled sweeper (`v3_crm_dead_letter_replay` every 5 min in `v3AutomationScheduler.ts`) + manual `POST /api/crm-bridge/replay-failed` retry bounded up to `5` attempts before promoting persistent failures to `DEAD_LETTER`.
6. **Polling Alternative (Fallback Pull API + CRM Poller):**
   - **BharathMart Endpoint:** `GET /api/crm-bridge/enquiries/poll?seller_id=...&since=<ISO>&limit=<1..100>` (`include_tests=1` optional; test enquiries excluded by default). Returns `{ provider: "Bharat Mart", seller_id, count, nextCursor, enquiries }`.
   - **CRM Scheduled & Manual Poller:** `GET|POST /api/leads/webhook/bharatmart/poll` and `runBharatMartPollerSweep()` (15-min interval in `crm/server.js`, registered in `workerRegistry` as `bharatmart_poller`), persisting durable cursor `bharatmart_last_cursor` in `app_settings`, enforcing seller allowlist, and recording failures in `enquiry-capture-failures`.
7. **Test Enquiries & Cleanup:**
   - **Create & Push:** `POST /api/crm-bridge/test-enquiry` creates a synthetic `[TEST_ENQUIRY]` record and pushes with `is_test: true` (CRM records `TEST_ENQUIRY: true` inside `[Bharat Mart Reference]` notes).
   - **Remove After Acceptance:** `DELETE /api/crm-bridge/test-enquiry/:id` deletes `[TEST_ENQUIRY]` records and `WebhookEventLog` entries cleanly; `/enquiries/poll` excludes `[TEST_ENQUIRY]` rows by default.
8. **Joint Acceptance & Operations Readiness:**
   - Admin sync telemetry (`PROCESSED`, `FAILED`, `DEAD_LETTER`) is live at `GET /api/crm-bridge/status`; CRM worker state is tracked via `bharatmart_poller` in `crm/services/automation-jobs.js` and `crm/services/system-status.js`.
   - CRM `crm/services/integration-health.js` registers `bharat_mart` with `implemented: true`, `SWITCHABLE` kill-switch support (`sourceSwitchedOff('bharat_mart', res)`), live delivery verification (`integrationHealth.record('bharat_mart', ...)`), and field-mapping metadata across Super Admin Integrations, Inside Sales Sources, IT Admin Integrations, and IT Health Report.

---

## 2. Section 7 & 8 Acceptance Matrix

| Checklist Item | Implementation Status | Verified By |
|---|---|---|
| Provider name & exact `"Bharat Mart"` source | Implemented & Verified | `crm_bridge.test.ts`, `bharatmart-webhook-verification.js` |
| Canonical Seller ID resolver (`seller_id` + allowlist) | Implemented & Verified | `GET /api/crm-bridge/seller-identity`, `checkSecret` + `ingestLeadRecord` |
| All contract fields + receive time (`created_at`) & provider time note | Implemented & Verified | `syncInquiryToCrm`, `bharatmart-merge-review-verification.js` |
| Composite idempotency (`bharatmart:<seller_id>:<enquiry_id>`) + updates | Implemented & Verified | `crm_bridge.test.ts`, `bharatmart-webhook-verification.js` |
| HMAC-SHA256 signature + zero-downtime key rotation | Implemented & Verified | `LEAD_WEBHOOK_PREVIOUS_SECRET`, `CRM_WEBHOOK_PREVIOUS_SECRET` |
| Bounded retry + dead-letter replay + polling cursor fallback | Implemented & Verified | `replayFailedCrmDeliveries`, `POST /bharatmart/poll` |
| Synthetic `[TEST_ENQUIRY]` generation & clean removal | Implemented & Verified | `POST/DELETE /api/crm-bridge/test-enquiry` |
| Live production cloud cutover & out-of-band secret exchange | Pending Manual Cutover | Configure env secrets & seller allowlist for live host |
