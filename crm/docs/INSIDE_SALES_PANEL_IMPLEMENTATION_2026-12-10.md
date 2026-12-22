# Inside Sales Panel Implementation — 10 Dec 2026

## Scope and disposition

Extended the existing Enquiry Desk and lead-capture/assignment paths. No production records were changed, no real customers were contacted, and no provider credentials were used. This is local code only; it has not been committed, deployed, or tested against live providers.

## Existing functionality reused

- The Enquiry Desk continues to use the existing lead visibility filter, duplicate review, missing-details intake, click-to-dial/call logging, assignment dialog, and Service handoff.
- Website, JustDial, LinkedIn, Alibaba, IndiaMART, Meta/Zapier-style webhook ingestion, and WhatsApp continue to use the existing ingestion and duplicate-check paths.
- The IMAP poller already existed at `services/email-poller.js`; it supports encrypted mailbox settings, mock messages, sender/intent classification, duplicate detection, attachment security, and a real IMAP branch. The live IMAP branch is explicitly unverified against a real mail server.
- Automatic assignment continues to use the existing territory, product coverage, attendance/availability, workload, and nearest/least-busy rules.
- Language skills continue to use the administrator-maintained `users.languages` roster; the Team & Users label now explains that those values must be confirmed before selection.

## Newly implemented

- Authenticated capture failures are stored once per source/external identifier (or stable payload fingerprint), with a redacted payload, source, reason, attempts, retry/resolution status, timestamps, and audit resolution fields. Repeated failures update the same open record. Concurrency conflicts are handled without creating a duplicate record.
- The Enquiry Desk now has eight queues, including Failed Captures and Language Reassignment. The header includes total/new/assigned counts; reports include source, state, Sales Engineer, and recent assignment history. Custom date ranges are available. Existing search, source, and machine filters remain.
- Inside Sales can retry a captured payload or dismiss it with a written reason. Retry claims are atomic and a stale `retrying` item becomes retryable after ten minutes. A retry that matches an existing external lead resolves the capture without creating another lead.
- Website/social/portal webhook failures, failed IndiaMART records, WhatsApp new-lead failures, and IMAP parse/ingestion failures are persisted. Email capture failures can be retried from their parsed content; malformed MIME records remain unread for the poller to retry and are explicitly marked as automatic-mailbox-retry items. Messages with an unparseable sender are retained for manual sender review because they cannot safely become a lead without a reachable contact.
- Meta `field_data`/`fields` payloads are flattened into the existing lead-ingestion shape. This improves compatibility with a provider lookup result or Make/Zapier mapping. A raw Meta Graph `leadgen` notification containing only an ID cannot supply customer data without Graph API access credentials.
- Language Barrier now requires a supported preferred language and matches an active Sales Engineer by confirmed language, product eligibility, availability, and workload. It searches the same branch first, then the same state. A successful handoff transfers open tasks, adds one immediate follow-up, records assignment history/audit, and preserves existing calls, notes, requirements, attachments, qualification, and sales stage. No candidate creates one pending record and notifies scoped State Head/Inside Sales users; the lead remains with its current owner and stage. The periodic assignment sweep retries pending handoffs.
- Automatic lead assignment no longer assigns to an offline employee when nobody is eligible. The enquiry remains in Unassigned for the existing desk workflow.

## Files changed for this work

- `db/schema.sql` — `enquiry_capture_failures`, `lead_language_handoffs`, and their queue/deduplication indexes.
- `services/enquiry-capture-failures.js` — redaction, deduplication, notifications, queue, retry, dismissal, stale retry recovery, and email resolution.
- `services/language-reassignment.js` — candidate selection, handoff, task transfer, pending queue, notifications, and retry sweep.
- `services/enquiry-desk.js`, `routes/enquiry-desk.js` — metrics, reports, queues, state-scope checks, and protected capture actions.
- `services/auto-assign.js`, `routes/leads.js` — preserve unassigned work when no eligible staff exists and route language requests through the new handoff service.
- `services/email-poller.js`, `routes/webhook.js`, `routes/whatsapp-webhook.js` — capture failure persistence, later email resolution, and Meta field normalization.
- `routes/notifications.js`, `public/js/app.js`, `public/js/se-quick-ui.js` — notification labels and plain-language handoff outcomes.
- `public/js/desk-ui.js`, `public/css/desk.css`, `public/index.html` — new queues, reports, custom range controls, and cache versions.
- `test/inside-sales-exception-workflow-verification.js` — new isolated service/API regression.
- `test/language-handover-verification.js`, `test/enquiry-desk-browser.test.js` — updated assertions for the new handoff semantics and expanded queues.
- `package.json` — `test:inside-sales-exceptions` script.

The database layer uses the repository's additive schema/migration runner; the new tables are created with `CREATE TABLE IF NOT EXISTS` and do not rewrite existing leads or financial records. Tests below use isolated temporary databases.

## Integration configuration and limits

- **Email:** `services/email-poller.js` provides the integration. To run live, an administrator must configure mailbox host, port, TLS, username, password, mailbox, enablement, and `IMAP_ENCRYPTION_KEY` through Communication Gateways. The real IMAP transport has not been verified against the organisation’s mail server. Parse failures are retried by leaving the message unread; the queue does not provide raw-MIME manual replay.
- **Meta/Facebook/Instagram:** a shared-secret webhook or a Make/Zapier bridge can deliver mapped fields or `field_data`. A direct Meta leadgen notification only carries the lead identifier, so direct lookup requires Meta App credentials, page/form access, Graph API permissions, and callback verification. Those credentials and production callback configuration are not present/verified here.
- **Google Ads:** use the existing shared-secret `/api/leads/webhook` with a mapped Lead Form webhook/automation bridge. Direct Google Ads OAuth/API ingestion is not implemented or verified. Provider identifiers, payload mapping, endpoint URL, and a strong `LEAD_WEBHOOK_SECRET` still need administrator/provider setup.
- External provider retries can only be recorded once a valid authenticated request or mailbox message reaches this application. Invalid webhook signatures are intentionally rejected without storing attacker-supplied payloads.
- Language proficiency is represented by the administrator-maintained language roster. The CRM does not store a separate certificate or verification timestamp; an administrator must confirm the skill before selecting it.
- No separately configurable backup-employee roster was added. The existing eligible employee pool is used; when it is empty, the lead stays unassigned or the language handoff stays pending.

## Verification performed

Isolated test suites ran against disposable databases; no test wrote to the live database. Results:

- `inside-sales-exception-workflow-verification.js`: 18/18 passed.
- `inside-sales-desk-verification.js`: 11/11 passed.
- `language-handover-verification.js`: 11/11 passed.
- `inbound-ingestion-verification.js`: 75/75 passed.
- `social-media-lead-webhook-verification.js`: 12/12 passed.
- `whatsapp-webhook-verification.js`: 38/38 passed.
- `enquiry-desk-browser.test.js`: 22/22 passed, including eight queue tiles, failed-capture actions, pending language queue, custom date controls, existing dialogs, no browser errors, and 390 px layout.
- `employee-break-routing-verification.js`: 24/24 passed.
- `routing-verification.js` and `website-webhook-verification.js`: passed.

JavaScript syntax checks passed for the changed service, route, UI, and test files. The first browser runs exposed stale test expectations/selectors (six queues and report rows mixed into queue-row counts); the browser assertions were corrected, and the final run passed. All 10 affected isolated suites passed in the final run.

## Readiness

The local manual-capture and Enquiry Desk flows are ready for **controlled manual testing**. API and service tests and the headless browser suite pass, including API authorization, state scope, retry deduplication, branch-first language routing, no-speaker pending/retry, task ownership transfer, stage preservation, and the no-eligible-assignee rule. Email, Meta, and Google Ads production connections remain unverified and should not be treated as live; they require the configuration listed above.
