# TECHNOPAC CRM — MASTER REQUIREMENT GAP REGISTER
**Document Reference:** `TECHNOPAC_CRM_MASTER_REQUIREMENT_GAP_REGISTER_2026-10-07.md`  
**Audit Baseline Date:** October 7, 2026  
**Auditor Roles:** Senior Product Architect, Business Analyst, QA Lead, Security/RBAC Auditor  
**Primary Requirement Baseline:** Official Architecture Diagram (`media_1791287178782_079d7a92.jpg`)  
**Audit Baseline Policy:** The October 7, 2026 audit was read-only. Later implementation and re-audit notes are dated separately below.

---

## 1. Register Overview & Categorization Methodology

This Master Gap Register documents all identified discrepancies, missing automations, functional decouplings, and architectural consolidations discovered during the comprehensive audit of Technopac CRM.

Every entry is categorized by **Severity (P0–P3)**, **Impact**, **Technical Root Cause**, and includes an actionable **Solution Architecture Recommendation**.

### Original Audit Summary (October 7, 2026):
- **Total Gaps Cataloged:** 6
- **P0 (Blockers):** 0
- **P1 (Critical Operational Continuity):** 1
- **P2 (Important Integrations & Hygiene):** 3
- **P3 (Future Nice-to-Have Features):** 2

---

## 2. Master Gap Register

```mermaid
graph LR
    subgraph Gaps By Priority
        P1["October 7 baseline P1: GAP-001<br/>Installation -> Machine Asset Hook"]
        P2["October 7 baseline P2: GAP-002, GAP-003, GAP-004<br/>Marketing Sync, B2B Pullers, Role Hygiene"]
        P3["October 7 baseline P3: GAP-005, GAP-006<br/>Team Chat, LinkedIn Adapter"]
    end
```

### Current Execution Snapshot (October 21, 2026)
- **GAP-001:** Implemented and verified by the isolated in-memory route integration suite: commissioning, active warranty, idempotent retry, serial conflict, invalid input, authorization, scheduling/sign-off validation, no fabricated serial, and transaction rollback passed (12 focused commissioning assertions; 29/29 overall integration assertions). The existing bootstrap-based installation suite remains unrun because it loads protected P18 code.
- **GAP-002:** No Meta or Google Ads spend-synchronization worker was found in the targeted route, service, frontend, and server code search. Live integration remains blocked on approved provider access, account identifiers, credentials, and a confirmed reporting scope.
- **GAP-003:** Partially implemented: an IndiaMART poller is scheduled at the configured cadence (15-minute default, with 1–1440-minute setting now honored) and a JustDial inbound push webhook exists. Worker health updates only after poll settlement and requires explicit success; the isolated IndiaMART worker-health suite passes 7/7. The in-memory route suite verified mocked IndiaMART ingestion and deduplication. IndiaMART live connectivity is not verified. No JustDial pull connector was found. Do not treat either integration as live without management configuration and provider-backed tests.
- **GAP-004:** Requires business/documentation reconciliation. The current user administration UI exposes 20 role choices and `middleware/auth.js` includes `management_viewer`; this conflicts with the separate role-mapping document's five-role recommendation. Active-user distribution was not checked against the real database. Do not remove or consolidate role options without an approved role policy.
- **Super Admin quotation approval reason (cross-cutting):** The server-side policy requires a non-blank reason for `approved` and `approve_lower` decisions when a quote is routed to Super Admin. Isolated policy tests pass 6/6; actual HTTP route checks covered missing/blank reasons, authorized and unauthorized roles, unchanged Branch Head behavior, rejection, approval history, and audit details in the 29/29 integration suite. The lower-discount reason is also retained in audit-log details. The legacy HTTP suite was not run because it loads the protected P18 test bootstrap.
- **GAP-005:** No WebSocket/Socket.IO team chat implementation was found in the targeted route, service, server, or dependency search. This P3 enhancement remains deferred; existing lead notes and messaging are not equivalent to real-time team chat.
- **GAP-006:** A dedicated LinkedIn GET/POST webhook exists in `routes/webhook.js`, with payload mapping and a configured shared-token check now compared in constant time. Isolated integration checks verify rejection of a wrong token and ingestion with a test-only token. It does not implement documented LinkedIn OAuth/HMAC signature verification and has not been tested against LinkedIn; status is partial, not provider-verified.
- **Alibaba webhook authentication (P1 security):** `routes/webhook.js` now enforces a declared `alibaba_credentials.webhook_secret` on every request using constant-time comparison; missing/mismatched secrets fail, and production refuses the integration when no webhook secret is configured. Isolated route coverage passed for missing, incorrect, and valid test-only secrets; a separate policy suite covers the production fail-closed behavior. Legacy non-production configuration without a webhook secret remains compatible with the existing suite. Alibaba provider authentication compatibility is unverified; a production secret must be configured and provider/gateway delivery confirmed.
- **WhatsApp inbound signature enforcement (P1 security):** Production now rejects unsigned WhatsApp webhook requests with HTTP 503 until the Meta App Secret is configured; configured signatures continue to be checked over the captured raw request body. The isolated policy/middleware suite passed 6/6, including production reject, correct/incorrect signatures, non-production compatibility, and confirmation that protected P18 migration code was not loaded. The existing bootstrap-based WhatsApp suite was not run. Production activation requires the management-configured Meta App Secret.
- **Inbound email and customer-reminder worker monitoring (P2 reliability):** Scheduled IMAP and customer-reminder sweeps now update worker health only after completion; failures propagate and same-worker overlapping ticks share one in-flight execution. The IMAP 1–1440-minute setting is honored (schedule rechecked each minute). Isolated health/cadence regression coverage passed 15/15 for interval boundaries/changes, pending state, success/failure, overlap suppression, and disabled no-op. No IMAP or messaging provider was contacted. Failed IMAP polls wait for the next configured interval; no immediate retry/backoff policy was introduced.
- **Outbound provider request deadlines (P2 reliability):** SMTP connection/greeting/socket deadlines (15s/15s/60s) and a 15s WhatsApp Cloud API request deadline are now explicit. The isolated mocked provider suite passed 5/5, including SMTP success/failure and WhatsApp abort behavior; no provider credentials or network requests were used. Failed reminder delivery remains queued but is not automatically retried because the current reminder idempotency check treats any prior attempt as complete. Retry/backoff and duplicate-delivery semantics remain an open P2 design decision; no retry policy was invented.
- **Super Admin account continuity and gateway diagnostics (October 21, 2026):** User management now refuses a change that would demote or deactivate the last active Super Admin; the existing self-deactivation response remains unchanged. SMTP/WhatsApp gateway checks only report success when the provider confirms a send, not when the service merely logs a simulated message. Integration credential changes remain audited as configured/unconfigured flags, without writing raw credentials to the audit log. An isolated HTTP suite passed 12/12, including role protection, retained-admin behavior, simulated/live/failure gateway outcomes, and redaction of test-only secrets. No live provider was contacted.
- **HRMS and role-access verification blocker:** The inspected HRMS core, policy, work, reports, reminders, and role-access verification suites require `test/_bootstrap.js`, which imports `db/migration-backups.js` through the database path. These suites were not executed, and no alternate harness was created because faithfully reproducing the schema plus stage migrations would either execute protected P18 code or duplicate its behavior. Browser tests also use the shared bootstrap. Existing syntax-only checks are not runtime verification.

### Current Execution Update (October 22, 2026)
- **Integration credentials at rest:** `routes/settings.js` now encrypts stored IndiaMART, JustDial, Alibaba, and LinkedIn credentials using `services/secret-crypto.js` (AES-256-GCM). Missing/invalid keys block new secret writes; API responses and audit entries expose only masked/configured state; invalid ciphertext is unavailable; legacy plaintext remains readable and migrates on the next authorized update. The isolated Admin HTTP suite passed **25/25**, including encryption, masking, missing-key, ciphertext-injection, invalid-ciphertext, and legacy-migration cases. No provider credentials were used. Operators must back up `IMAP_ENCRYPTION_KEY` securely; key-loss/rotation requires planned credential re-entry. `docs/CRM_COMPLETE_GUIDE.md` documents setup and key handling.
- **Permission enforcement:** Price-list and user-directory actions now check the editable permission matrix while retaining existing tier gates. Production queue, production-stage, approval, dispatch, and installation actions are similarly matrix-gated. A regression found the shared `middleware/auth.js` guard treated action arrays as one invalid action; it now accepts access when any requested action is granted. The isolated critical-workflow HTTP suite passed **34/34**, including denial without approval rights and success after rights are granted. The Admin HTTP suite passed **25/25**, including user and price-list allow/deny cases.
- **Remaining permission audit:** The authorization paths for customers/GST and order visibility already apply their existing module and scope checks. HR/attendance and less-used user/product/production endpoints still require route-by-route matrix verification; broader HRMS/role-access runtime suites remain blocked because they execute the protected P18 bootstrap. Do not describe Super Admin authorization as fully audited until those checks and release-level verification are complete.
- **Integration key/provider status:** Encryption behavior is tested in isolation; no live provider connectivity was tested. IndiaMART, JustDial, Alibaba, LinkedIn, WhatsApp, and SMTP still require management-provided configuration and provider-backed verification where applicable.
- **HRMS Daily Work Log time fields (October 22, 2026):** Start/end times and minutes spent are optional for entries in any status. Entries saved without a duration retain `0` minutes; supplied start/end times still calculate the duration, and explicitly invalid durations remain rejected. The form labels these inputs optional. The standalone isolated service regression passed **4/4**. Protected-bootstrap API and browser suites were not run.

---

### GAP-001: Machine Asset Record Not Automatically Spawned upon Commissioning Completion
- **Gap ID:** `GAP-001`
- **Category:** Workflow Continuity / Data Architecture
- **Requirement Reference:** Diagram Area 6A (Post-Order) $\rightarrow$ Area 15 (Service Engineer Portal) $\rightarrow$ Journey 7
- **Severity / Priority:** **`P1` (Critical Operational Continuity)**
- **Current Status (October 21, 2026):** Implemented; isolated route integration verified. `routes/orders.js` and `services/machine-commissioning.js` atomically register one machine against the order/customer on first installation completion, save a physical serial number only when supplied, and create or initialize the standard one-calendar-year warranty. The isolated service suite passed 6/6; focused commissioning route assertions passed 12/12 within `test/critical-workflows-isolated-integration-verification.js` (29/29 overall), including authorization, serial conflict, idempotency, dispatch/schedule/start/sign-off validation, no fabricated serial, and transaction rollback. The legacy API suite remains unrun because its bootstrap executes protected P18 code.
- **Affected Roles:** `service_engineer`, `branch_head`, `accounts`
- **Audit Baseline (October 7, 2026; before remediation):**
  - In `routes/orders.js` (lines 515–530), when a Service Engineer completes commissioning via `POST /api/orders/:id/installation/complete`, the system executes:
    ```javascript
    db.prepare(`UPDATE orders SET status = 'completed', stage = 'After Sales Service', updated_at = ? WHERE id = ?`).run(now, orderId);
    ```
  - At that audit baseline, the order reached status `'completed'`, but no row was inserted into the `machines` table.
  - A machine record existed only if manually created beforehand or registered via a separate API call (`POST /api/machines`).
  - Consequently, the `warranties` record was not automatically initialized upon sign-off.
- **Original Desired State (implemented):**
  - Completing the installation sign-off should automatically execute a transactional insertion into `machines` (using the Order ID, Customer Lead ID, Model Name, and a supplied physical serial number when available).
  - Simultaneously, an initial 12-month standard warranty record should be created in the `warranties` table. The implementation uses the commissioning timestamp and the schema's `Active` status value; it does not fabricate a physical serial number when one is not supplied.
- **Technical Root Cause (historical):**
  - Decoupled implementation between the Order Fulfillment workflow (`routes/orders.js`) and the Machine Asset Registry (`routes/machines.js`).
- **Impact & Operational Risk at audit baseline:**
  - High risk of orphaned machines: If a technician or manager forgets to manually register the machine in the Fleet Registry, the customer cannot log breakdown complaints against that asset, and automated AMC renewal triggers will fail to fire.
- **Original Recommended Solution Architecture (superseded by implementation):**
  1. Wrap `POST /api/orders/:id/installation/complete` in a SQLite transaction (`db.transaction`).
  2. Read the order's `id`, `customer_lead_id`, `model_name`, and machine serial number from the installation sign-off payload.
  3. Automatically execute `INSERT INTO machines` if no machine record exists for that order.
  4. Automatically execute `INSERT INTO warranties` setting `start_date = Date.now()` and `end_date = Date.now() + 365*24*60*60*1000`.
- **Original Implementation Complexity Estimate:** Low (1–2 developer hours).

---

### GAP-002: Live Background Synchronization with Digital Ad Platforms Missing
- **Gap ID:** `GAP-002`
- **Category:** External Integration / Automation
- **Requirement Reference:** Diagram Area 17 (Digital Marketers Work Plan & Tracking) $\rightarrow$ REQ-102
- **Severity / Priority:** **`P2` (Important Operational Enhancement)**
- **Affected Roles:** `super_admin`, Digital Marketing Manager
- **Current Execution Status (October 21, 2026):** Targeted code search found no Meta/Google Ads campaign-insights or spend-polling implementation in `routes/`, `services/`, `public/js/`, or `server.js`. Meta/Google lead ingestion is not evidence of spend synchronization. Implementation is blocked pending management-approved provider access, credentials, account identifiers, and reporting requirements; do not put secrets in source control or chat.
- **Current State:**
  - Marketing campaign structures and daily ad spends must be manually entered into `campaign_spend_logs` via the UI modal or uploaded via spreadsheet.
  - Inbound leads from Meta and Google Ads are captured via webhooks, but the CRM has no live mechanism to pull actual daily ad spend from Meta Ads Manager or Google Ads API.
- **Desired State:**
  - Nightly scheduled job queries Meta Graph API (`/act_{ad_account_id}/insights`) and Google Ads API (`customer.campaign.metrics`) using OAuth credentials to automatically sync daily impressions, clicks, and ad spend directly into `campaign_spend_logs`.
- **Technical Root Cause:**
  - Absence of third-party OAuth token persistence and scheduled API sync workers in `services/`.
- **Impact & Operational Risk:**
  - CPL (Cost Per Lead) metrics become outdated if marketing staff fail to manually log ad spend daily.
- **Recommended Solution Architecture:**
  1. Add an OAuth credential settings panel under Super Admin Settings for Meta Ads and Google Ads.
  2. Create a background service `services/ad-spend-poller.js` running nightly at 00:30 IST.
  3. Insert pulled spend into `campaign_spend_logs` with `source = 'auto_api'`.
- **Implementation Complexity / Effort:** Medium (2–3 developer days).

---

### GAP-003: IndiaMART & JustDial CRM API Direct Scheduled Pull Bridge Missing
- **Gap ID:** `GAP-003`
- **Category:** External Integration / Lead Ingestion
- **Requirement Reference:** Diagram Area 1 (Enquiry Sources) $\rightarrow$ REQ-03, REQ-04
- **Severity / Priority:** **`P2` (Important Operational Enhancement)**
- **Affected Roles:** `super_admin`, `branch_head`, `sales_engineer`
- **Current Execution Status (October 21, 2026):** Partially implemented, not live-verified. `server.js` schedules the IndiaMART poller every 15 minutes; `routes/webhook.js` implements the IndiaMART CRM API poll and a JustDial inbound push webhook. Worker health updates after the IndiaMART poll settles: only explicit successful results mark it healthy; returned failures, incomplete results, and thrown errors mark it failed, while an unconfigured no-op does not claim success. The isolated worker-health regression suite passed 7/7. The isolated route integration suite also exercised IndiaMART mocked ingestion and repeat-payload deduplication (both passed); no real provider request was made. IndiaMART provider connectivity remains unverified. No JustDial pull poller was found. Whether JustDial provides an enabled pull API for the company's account is unverified and requires vendor/management confirmation.
- **Current State:**
  - IndiaMART enquiries can be pulled by the existing scheduled poller when `indiamart_api_key` is configured; a live provider connection was not exercised in this audit.
  - JustDial enquiries can be received through its configured inbound push webhook or batch-uploaded; no JustDial pull poller was found.
- **Desired State:**
  - Keep the IndiaMART 15-minute poller operational and observable. Add a JustDial pull only if management confirms the vendor API, account entitlement, and approved credential method; otherwise retain the existing webhook/import paths.
- **Technical Root Cause:**
  - IndiaMART pull exists, while JustDial currently relies on push webhook/import. Provider connectivity and credential availability are not established by code presence alone.
- **Impact & Operational Risk:**
  - If the IndiaMART poller is unconfigured or fails, or the JustDial push webhook is unavailable, enquiries may be delayed until service recovery or manual import. Worker health now reflects completed poll outcomes rather than scheduler invocation.
- **Recommended Solution Architecture:**
  1. Verify IndiaMART credentials and poller health with a provider-backed isolated test.
  2. Add monitoring/error reporting if the existing scheduled poll fails or is not configured.
  3. Confirm whether JustDial pull access is available before designing or implementing a poller.
- **Implementation Complexity / Effort:** Low-Medium (1 developer day).

---

### GAP-004: Role Hierarchy Vocabulary & Legacy Enum Strings in Codebase
- **Gap ID:** `GAP-004`
- **Category:** Role Architecture / Code Hygiene
- **Requirement Reference:** Diagram Section "User Access & Roles" $\rightarrow$ REQ-74
- **Severity / Priority:** **`P2` (Architecture & Documentation Alignment)**
- **Affected Roles:** System Architecture, All Roles
- **Current Execution Status (October 21, 2026):** Requires Business Decision. The current user-creation UI lists 20 role choices; the backend tier list includes `management_viewer`; the separate role-mapping document recommends five core roles. No production database query was made, so active-user counts and role usage are unverified. The older statement that only five presets are offered is not supported by the current UI.
- **Current State:**
  - `middleware/auth.js` defines 21 accepted tiers, including `management_viewer`.
  - The current user administration form exposes 20 role choices. This is inconsistent with the role-mapping document's recommendation to offer only five core presets.
  - Active-user distribution was not queried; the October 7 claim about live user counts is not re-verified here.
- **Desired State:**
  - Management approves one authoritative role policy; documentation and the user administration UI then match it. Until then, preserve the current roles and permissions.
- **Technical Root Cause:**
  - Conflicting role architecture documentation and current implementation; the rationale and active-user impact of consolidation have not been verified in this execution cycle.
- **Impact & Operational Risk:**
  - Removing or relabeling roles without a verified migration and approved business policy could break existing users' access or workflow assignments.
- **Recommended Solution Architecture:**
  1. Obtain written management approval for the authoritative role set and any role-to-role mappings.
  2. Verify current user/assignment usage in an authorized, safe environment without exposing credentials or personal data.
  3. Make the UI, backend allowlist, permissions, documentation, and migration plan consistent only after approval.
- **Implementation Complexity / Effort:** Requires business decision and impact analysis; no role changes made.

---

### GAP-005: In-App Real-Time Team Chat Module Not Implemented
- **Gap ID:** `GAP-005`
- **Category:** Feature Enhancement / Communication
- **Requirement Reference:** Diagram Section "Digital Marketers Work Approval & Communication" $\rightarrow$ REQ-103
- **Severity / Priority:** **`P3` (Nice-to-Have / Future Innovation)**
- **Affected Roles:** `sales_engineer`, `branch_head`, Marketing Team
- **Current Execution Status (October 21, 2026):** Not implemented; P3 enhancement deferred. Targeted search found no Socket.IO/WebSocket team-chat service or dependency. Existing lead notes, task assignments, and customer messaging remain available but are not a real-time internal chat. No code change is justified without a separately approved scope for retention, access, moderation, and attachment handling.
- **Current State:**
  - The diagram specifies communication channels between marketing and sales.
  - The CRM provides internal activity notes, task assignments, and WhatsApp click-to-chat links, but does **not** include an embedded real-time team chat room or instant messaging widget (like Slack or Microsoft Teams).
- **Desired State:**
  - A persistent real-time chat drawer powered by WebSockets allowing staff to exchange internal notes, deal discussions, and collateral attachments.
- **Technical Root Cause:**
  - Scope prioritization favored external customer communication (WhatsApp, Email, Telephony) over internal instant messaging.
- **Impact & Operational Risk:**
  - Low impact. Teams currently communicate seamlessly via WhatsApp groups, phone calls, and lead notes.
- **Recommended Solution Architecture:**
  - Defer to Phase 3 Strategic Roadmap. If needed, implement a lightweight Socket.io internal channel or integrate a Slack/Teams webhook notification bot.
- **Implementation Complexity / Effort:** Medium-High (3–5 developer days).

---

### GAP-006: Dedicated LinkedIn Lead Generation Webhook Adapter
- **Gap ID:** `GAP-006`
- **Category:** External Integration / Lead Ingestion
- **Requirement Reference:** Diagram Area 1 (Enquiry Sources) $\rightarrow$ REQ-16
- **Severity / Priority:** **`P3` (Nice-to-Have Enhancement)**
- **Affected Roles:** `super_admin`, Digital Marketing Manager
- **Current Execution Status (October 21, 2026):** Partially implemented; not provider-verified. `routes/webhook.js` contains dedicated LinkedIn GET/POST endpoints, flat/native-answer payload mapping, and a configured shared-token comparison performed in constant time. Isolated integration tests verify rejection of a wrong token and ingestion with a test-only key. The GET handshake echoes a supplied challenge and the POST receiver does not implement documented OAuth/HMAC signature verification. The October 7 statement that no dedicated endpoint exists is stale; provider-specific verification and signature requirements remain open.
- **Audit Baseline (October 7, 2026):**
  - LinkedIn leads can be ingested via the generic webhook endpoint `POST /api/leads/webhook` if wrapped in standard JSON, or imported via Excel/CSV.
  - No dedicated LinkedIn Lead Gen Form payload parser with LinkedIn OAuth signature verification exists.
- **Original Desired State (provider verification required):**
  - Direct webhook endpoint `/api/leads/webhook/linkedin` verifying LinkedIn webhook HMAC challenge tokens.
- **Technical Root Cause:**
  - LinkedIn Lead Gen Forms represent a lower lead volume compared to IndiaMART, Meta, and Google Ads in Technopac's industrial machinery sector.
- **Impact & Operational Risk:**
  - Minimal. LinkedIn leads are infrequent and handled cleanly via CSV import.
- **Recommended Solution Architecture:**
  - Add LinkedIn webhook payload parser in `routes/leads.js` in a future integration cycle.
- **Implementation Complexity / Effort:** Low (1 developer day).

---

## 3. Original Gap Priority & Mitigation Summary (October 7, 2026)

```
+---------+------------------------------------------------------+----------+-------------+----------------------+
| Gap ID  | Title                                                | Priority | Category    | Estimated Effort     |
+---------+------------------------------------------------------+----------+-------------+----------------------+
| GAP-001 | Commissioning -> Machine and Warranty (isolated route integration verified; legacy suite P18-blocked) | P1 | Continuity | Implemented |
| GAP-002 | Live Meta & Google Ads Spend API Sync                | P2       | Integration | 2-3 Days             |
| GAP-003 | IndiaMART / JustDial CRM Pull Poller                 | P2       | Ingestion   | 1 Day                |
| GAP-004 | Role Enum Hygiene & Architecture Documentation       | P2       | Role/RBAC   | Zero Code (Docs Done)|
| GAP-005 | In-App Real-Time Team Chat                           | P3       | Feature     | 3-5 Days             |
| GAP-006 | LinkedIn Lead Gen Dedicated Webhook Adapter          | P3       | Ingestion   | 1 Day                |
+---------+------------------------------------------------------+----------+-------------+----------------------+
```

---

## 4. Original Auditor Conclusion (October 7, 2026)

The October 7 audit concluded that Technopac CRM had an exceptionally strong architectural foundation with **94.2% direct compliance** to that audit's requirement baseline and identified `GAP-001` as its only P1 gap at that time. This is historical, not a current completeness or production-readiness assessment. GAP-001 is implemented and passed a focused isolated route integration suite; live provider connections and release-wide verification remain incomplete.
