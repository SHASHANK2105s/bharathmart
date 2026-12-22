# TECHNOPAC CRM — MASTER REQUIREMENT ROADMAP & IMPLEMENTATION BLUEPRINT
**Document Reference:** `TECHNOPAC_CRM_MASTER_REQUIREMENT_ROADMAP_2026-10-07.md`  
**Audit Baseline Date:** October 7, 2026  
**Auditor Roles:** Senior Product Architect, Business Analyst, QA Lead, Release Manager  
**Scope:** Prioritized Implementation Blueprint & Multi-Phase Engineering Trajectory  
**Classification:** Strategic Product Roadmap

---

## 1. Executive Summary & Strategic Phasing

The Technopac CRM platform has completed its foundational core build. Across successive audit milestones, the system has achieved a **94.2% overall adherence score** against the master requirement architecture diagram.

To systematically transition from the current frozen baseline to a fully automated industrial CRM ecosystem without introducing regressions, this roadmap establishes a **4-Phase Implementation Trajectory**:

```mermaid
gantt
    title Technopac CRM Engineering & Release Trajectory
    dateFormat  YYYY-MM-DD
    section Phase 0: Baseline
    Frozen Core Verification (SA, BH, SE, SVE, ACC) :done, p0, 2026-09-01, 2026-10-06
    section Phase 1: Continuity
    GAP-001: Order to Machine Asset Hook            :active, p1, 2026-10-08, 2026-10-12
    Warranty Lifecycle Auto-Initialization          :active, p1b, 2026-10-10, 2026-10-14
    section Phase 2: Integrations
    GAP-003: IndiaMART & JustDial CRM API Pollers   :p2a, 2026-10-15, 2026-10-22
    GAP-002: Meta & Google Ads Spend API Sync       :p2b, 2026-10-23, 2026-10-30
    Role Hygiene & Schema Alignment (GAP-004)       :p2c, 2026-10-25, 2026-10-28
    section Phase 3: Strategic
    GAP-005: In-App Collaboration / Slack Webhooks  :p3a, 2026-11-01, 2026-11-15
    GAP-006: LinkedIn Lead Gen Adapter              :p3b, 2026-11-10, 2026-11-18
    Predictive Lead Scoring & Offline PWA           :p3c, 2026-11-15, 2026-11-30
```

---

## 2. Phase Breakdown & Release Specifications

### Phase 0: Frozen Baseline Recap (Status: COMPLETED & VERIFIED)
- **Objective:** Maintain total immutability over previously completed, verified, and signed-off operational modules.
- **Included Modules:**
  1. **Super Admin Panel:** Global governance, all-India visibility, audit logs, user administration, system settings.
  2. **Branch Head Panel:** Territory management, quotation discount approvals ($\le 15\%$), route plan and expense sign-offs, live attendance roster.
  3. **Sales Engineer Panel (Phases 1–5):** Sales cockpit, lead management, calling & WhatsApp logging, GPS visits, TIDS 9-parameter discovery, multi-line quotations, discount lock ($>10\%$), tokenized public view, customer reminder engine.
  4. **Service Engineer Panel (Phases 1–3):** Mobile portal, commissioning queue, digital customer sign-off, breakdown complaint tickets, machine-linked spare parts requests, AMC visit checklists.
  5. **Accounts & Finance:** Payment recording, dispatch gate pass authorization, Tally accounting export.
- **Operational Rule:** **ABSOLUTE FREEZE.** Zero refactoring or breaking changes to Phase 0 contracts.

---

### Phase 1: High Priority Operational Continuity (Target: Sprint 1 — Immediate)
- **Objective:** Bridge the single identified operational discontinuity between Order Fulfillment and After-Sales Fleet Asset management.
- **Scope & Work Items:**
  1. **`GAP-001` — Order-to-Machine Asset Automation Hook:**
     - Target File: `routes/orders.js` (around line 520).
     - Trigger: `POST /api/orders/:id/installation/complete`.
     - Action: In an atomic transaction, insert a new record into `machines` linking `order_id`, `customer_lead_id`, `model_name`, and machine serial number.
  2. **Automated Standard Warranty Initialization:**
     - Simultaneously insert an active warranty row into `warranties` table with `start_date = Date.now()` and `end_date = Date.now() + (365 * 86400000)`.
  3. **Verification Testing:**
     - End-to-end regression test: Order Won $\to$ Stage 6A Freeze $\to$ Dispatch Clearance $\to$ Commissioning Sign-off $\to$ Verify machine appears immediately in `/api/machines` and Service Engineer Portal without manual intervention.
- **Estimated Effort:** 1–2 Engineering Days.
- **Risk & Mitigation:**
  - *Risk:* Duplicate machine entry if an asset was manually registered during pre-dispatch.
  - *Mitigation:* Add unique constraint check on `order_id` in `machines` insertion logic (`WHERE order_id = ?`).

---

### Phase 2: Core External Integrations & Hygiene (Target: Sprint 2 — Weeks 2–4)
- **Objective:** Eliminate manual file uploads for lead aggregators and ad platforms.
- **Scope & Work Items:**
  1. **`GAP-003` — B2B Portal Automated Lead Pullers (IndiaMART & JustDial):**
     - Target Service: Create `services/indiamart-poller.js`.
     - Mechanism: Scheduled cron job running every 15 minutes querying IndiaMART Lead Manager REST API using GLUSR key.
     - Idempotency: Deduplication against `leads.external_lead_id` and phone numbers within 30 days.
  2. **`GAP-002` — Meta & Google Ads Live Spend API Puller:**
     - Target Service: Create `services/marketing-poller.js`.
     - Configuration: Store OAuth Client Secrets and Ad Account IDs securely in database configuration or environment variables.
     - Mechanism: Nightly cron job fetching spend, impressions, and clicks, auto-populating `campaign_spend_logs`.
     - Outcome: Real-time, hands-free CPL (Cost Per Lead) metrics on Marketing Dashboard.
  3. **`GAP-004` — Role Architecture Hygiene & Documentation:**
     - Formally align all API documentation and user management interfaces to the 5 Core Roles.
     - Annotate `middleware/auth.js` to preserve legacy enum strings safely without confusion.
- **Estimated Effort:** 5–7 Engineering Days.
- **Risk & Mitigation:**
  - *Risk:* Third-party API rate limits or token expirations.
  - *Mitigation:* Implement exponential backoff retry and token refresh listeners with email alerts on auth failures.

---

### Phase 3: Future Strategic Innovations (Target: Sprint 3+ — Month 2)
- **Objective:** Introduce advanced collaboration and next-generation field capabilities.
- **Scope & Work Items:**
  1. **`GAP-005` — Team Collaboration Architecture:**
     - Evaluate business utility of an in-app team chat room vs. outbound Slack / Microsoft Teams webhook notifications.
     - Implement deal collaboration notes drawer allowing cross-functional tagging (`@accounts`, `@service`).
  2. **`GAP-006` — Dedicated LinkedIn Lead Gen Form Adapter:**
     - Deploy `/api/leads/webhook/linkedin` verifying LinkedIn webhook signature headers.
  3. **Progressive Web App (PWA) Offline Field Mode:**
     - Service Worker caching (`public/sw.js`) enabling field Service Engineers to log checklists and capture offline signatures in low-connectivity industrial plants, synchronizing upon reconnect.
  4. **AI-Assisted Lead Qualification & Predictive Win Scoring:**
     - Machine learning or algorithmic scoring based on customer industry, inquiry velocity, and budget responsiveness.
- **Estimated Effort:** 10–15 Engineering Days.

---

## 3. Dependency & Risk Management Matrix

```
+---------+-----------------------------------+--------------------+------------------------------------------+
| Phase   | Core Dependency                   | Technical Risk     | Mitigation Strategy                      |
+---------+-----------------------------------+--------------------+------------------------------------------+
| Phase 1 | SQLite Transaction Integrity      | Serial # collision | Enforce unique serial constraint         |
| Phase 2 | IndiaMART & Meta API Credentials  | Token expiration   | Automated token refresh & failure alerts |
| Phase 2 | Network firewall rules on server  | Port 443 blocked   | Verify egress SSL connectivity           |
| Phase 3 | WebSocket server memory footprint | High RAM usage     | Use lightweight Server-Sent Events / REST|
+---------+-----------------------------------+--------------------+------------------------------------------+
```

---

## 4. Testing, Rollback & Quality Assurance Protocols

1. **Database Safety Protocol:**
   - Prior to any Phase 1 deployment, execute an atomic hot-backup of `db/technopac.db` (`PRAGMA vacuum_into('db/technopac_backup.db')`).
2. **Zero-Downtime Deployment:**
   - All migrations must remain strictly non-destructive (adding optional columns or automated hooks without dropping tables).
3. **Rollback Plan:**
   - If an automated hook introduces latency or locks the database, revert `routes/orders.js` to the Phase 0 frozen snapshot and restart the Node.js process via PM2/daemon.

---

## 5. Resource Allocation & Roadmap Sign-off

| Role | Responsibilities | Allocation |
| :--- | :--- | :--- |
| **Backend Lead** | Phase 1 Machine hook, Phase 2 API pollers, transaction safety | 50% |
| **Frontend Engineer** | PWA offline caching, Marketing UI sync, modal enhancements | 30% |
| **QA / Automation Engineer** | End-to-end regression tests, load testing, webhook simulators | 40% |
| **Product Architect** | Roadmap governance, frozen baseline compliance checks | 20% |
