# Sales Engineer Call Flow — Part 1

**Date:** 9 December 2026  
**Status:** Implemented locally; tested; not committed or deployed.

## Inspection summary

The CRM already had assigned-enquiry visibility and RBAC, enquiry lifecycle and call outcomes, `lead_actions` history, follow-up tasks and reminders, technical requirement/TIDS capture, quotation and discount approval workflows, visits, and audit logging. The gaps were inconsistent communication details/history, missing structured price objections, insufficient server-side validation and follow-up requirements in a few paths, and field visits being possible before technical requirements were saved. The implementation extends these existing systems; it does not replace the enquiry lifecycle, task/reminder service, quotation approval hierarchy, or RBAC.

## Decisions

| Area | Decision |
|---|---|
| Communication history | Extend existing `lead_actions` records and timeline rather than add a parallel communications table. Preserve the record creation timestamp as the audit/save time and store the interaction time separately. |
| Enquiry status | Keep call outcome separate from lead status. A price objection does not change the price or close the lead. A Lost outcome requires a reason. Won still follows the existing order/quotation path. |
| Price objection | Attach structured objection data and optional evidence to the existing call action. Derive quote amounts from the linked existing quotation when available. Keep missing commercial values blank; do not bypass discount approval. |
| Field visit | Require a meaningful saved technical requirement for Sales Engineer field-visit scheduling and direct visit creation. Budget or electrical power alone does not satisfy this gate. |
| Requirement capture | Add requested machine configuration (automatic, semi-automatic, fully automatic), power phase, budget, and custom pack sizes such as 50 g to the existing requirement form. |

## What changed

- Communication logging now supports incoming/outgoing calls, WhatsApp, email, meetings, online meetings, visits, other discussions, and notes. It records who/when/contact, required summary, optional requirements/questions/objections/next steps, optional follow-up, and an optional attachment.
- Server validation rejects unsupported direction/type, empty successful-discussion summaries, invalid or past follow-up dates where disallowed, out-of-scope lead access, and lost outcomes without a reason. Existing task synchronization, reminders, scope checks, and audit paths remain in use.
- Communication history shows the interaction timestamp separately from the saved-record timestamp and safely displays communication details and attachments.
- “Price Too High” now captures the reason, budget, requested discount, competitor information, observations, optional attachment, and next follow-up. It can reference an existing quote; base and quoted amounts are derived server-side from that quote where those values exist. It records both the call and a price-objection audit event. It does not alter quote prices or issue a discount.
- Technical requirements include custom pack sizes, machine operating configuration, power phase, and budget. The Sales Engineer cannot schedule/start a field visit through the covered paths until meaningful technical requirements are saved. The server enforces the gate in addition to the UI.
- The My Day machine selector uses normalized machine codes and delegated change handling. Quotation follow-ups are limited to quotations scheduled for the current India calendar day; the quotation queue remains visible at zero.

## Data, APIs, access and audit

- **Database:** additive nullable columns on `lead_actions`: direction, contact name, interaction time, purpose, requirements, questions, objections, next steps, attachment name, and structured interaction data. Startup migration checks `PRAGMA table_info` and adds only missing columns; existing rows/tables are retained. No live data migration was run.
- **Existing API extended:** `POST /api/leads/:id/call-log` saves outcomes, callback data, and structured price objections. Existing `POST /api/actions` and action-history APIs save and return communication records, linked visits and follow-ups. Existing visit-request/visit APIs now enforce the technical-requirement gate for Sales Engineers.
- **Authorization:** existing authentication, lead visibility/data-scope checks and role permissions remain authoritative. The server checks access on direct API calls; frontend visibility is not the security boundary.
- **Audit:** communication and call actions continue through the existing audit integration; price objections add `price_objection_submitted`. Historical actions are appended, not replaced. Follow-ups use the existing task/reminder path.

## Verification

Latest targeted isolated regression run: **6/6 suites passed**. The run used disposable test databases and did not use the owner's live database or server.

| Suite | Result |
|---|---:|
| Call outcomes, lost reasons, price objections, attachment and validation API | 22/22 |
| Existing Sales Engineer call/follow-up regression | Passed; suite reported all Phase 3 checks successful |
| Communication API, permissions, validation, follow-up and audit | 12/12 |
| Sales Engineer data isolation | 7/7 |
| Communication browser workflow | 12/12 |
| Quick call, requirement, field-visit gate, objection and quote continuation browser workflow | 46/46 |

The quick-call browser suite covers desktop and 390 px mobile widths. The related Sales Engineer crawl previously completed **11 screens / 0 problems**. Syntax checks for changed route/UI/test files and `git diff --check` passed. A direct run of the test runner was initially blocked by Windows sandbox `spawn EPERM`; rerunning the same isolated suites with the required process permission completed successfully.

## Remaining limits

- A price objection with no linked quotation has no known base or quote amount; these remain blank by design.
- The Sales Engineer records the objection and continues through the existing quotation workflow. Discount/price approvals remain governed by existing permissions and approval rules; this change does not create another approval system.
- This verifies the listed Sales Engineer workflow scope, not every CRM panel or external email/WhatsApp delivery configuration.

## Release state

Changes are in the local working tree and **uncommitted, not deployed**. The application owner should restart their own dev server on port 5000 to load backend changes; this work did not stop or restart it.
