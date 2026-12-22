# Sales Engineer Call Flow — Part 2

**Date:** 9 December 2026  
**Status:** Implemented in the local working tree; focused tests pass; not committed or deployed.

## Scope

Part 2 adds a structured record of what the customer said after a call or other interaction, makes unresolved customer replies actionable, and connects the replies to the existing quotation, task, visit, and price-review workflows. It reuses `lead_actions`, the existing tasks/reminder service, quotation workflow, role scopes, and audit trail. It does not create a second CRM pipeline.

## Customer responses and next steps

The interaction form and quick-call flow accept these controlled responses: Interested, Wants a quotation, Price is too high, Needs technical clarification, Wants a demonstration, Wants a site visit, Needs time, Discussing with management, Not interested, Unable to contact, Call back requested, and Other.

- Responses, remarks, selected objection category, response state, response owner, update actor/time, and any resolution are stored with the interaction.
- “Other” and “Not interested” require a reason. Technical clarification requires the question. Categorized objections require a description. Responses that need a scheduled follow-up require a future date/time.
- “Wants a quotation” points the user to the existing approved-price-list quotation path. The CRM does not issue, approve, or send a quote by recording the response. Existing technical requirement checks remain in place.
- Demonstration/site-visit responses point to the existing visit scheduler, which continues to require the saved technical requirements where applicable.
- Price objections continue through the current price/discount approval workflow. The response cannot change quotation prices or bypass approval.
- Recording a “Not interested” reaction does not itself change enquiry status. The existing call-disposition endpoint remains responsible for loss/retry/rotation behavior.

## My Day and task management

My Day now has a **Customer responses** queue for unresolved responses and sent/viewed quotations that await a customer reply. Each record links back to its lead response or quotation. The existing **Quotation follow-ups** tab remains a daily schedule: it only includes quotes whose follow-up is scheduled for today's date in India time. A sent quotation waiting for a reply is shown in Customer responses, not incorrectly treated as a call scheduled for today.

Response-generated follow-up tasks carry a link to the source response. Completing the linked task resolves that response (and its objection, if present), with an audit entry. Existing task reassignments continue to enforce role and state scope; managers can see eligible same-state Sales Engineers, and cross-state assignment is rejected.

## API, permissions, audit, and storage

- `POST /api/leads/:leadId/actions` accepts and validates the structured customer response and optional next action.
- `GET /api/leads/:leadId/actions` returns response history and the assigned responder.
- `PATCH /api/leads/:leadId/actions/:actionId/response-status` changes response/objection status for the assigned employee or an authorized manager.
- `GET /api/leads/my-work` returns pending responses, technical clarifications, quotation preparation requests, and sent quotations awaiting a customer response, subject to existing lead visibility and module permissions.
- `GET /api/tasks/:id/assignees` and `PATCH /api/tasks/:id/assign` support scoped task ownership by authorized managers.
- The existing `calls_whatsapp_followups` permission remains the gate for interaction, response, and task endpoints. Lead visibility and branch/state access are enforced server-side; navigation visibility does not grant access.
- Response capture, response/objection status changes, task assignment/completion, reminders, and resulting activities are audited through the existing audit/notification integrations.
- The migration is additive: nullable response/objection fields are added to `lead_actions`, and `response_action_id` is added to `tasks` only when missing. Existing interaction, financial, and task rows are not rewritten. The live database was not opened or migrated during this task.
- The requirement lookup was made compatible with older databases by checking available `technical_data` fields before selecting them. My Work now joins the lead's existing `product` field instead of a nonexistent `leads.item` column.

## Verification

All automated suites below use disposable databases. Browser suites run in headless Chrome against an isolated test server.

| Suite | Result |
|---|---:|
| Customer-response/action API: all 12 response types, validation, task creation/linking, assignment scope, response status, resolution/audit, cross-scope API access | 34/34 |
| Sales Engineer interaction browser: form submission, response in timeline, quotation next-step affordance, response status update, console/network checks | 15/15 |
| My Day browser/API: customer-response and quote-reply tabs, My Work API payload, scheduled-today quote behavior, machine selector, call queues and access | 18/18 |
| Existing Sales Engineer follow-up regression | Passed |
| Existing call-disposition regression | Passed |
| Sales Engineer data-isolation regression | 7/7 |

The repository runner first hit Windows `spawn EPERM` in the default sandbox. The same isolated suites were then run with the required process permission. An initial browser run caught the invalid `leads.item` join, and an initial API run caught the older-schema requirement lookup. Both issues were fixed and the affected suites rerun successfully. JavaScript syntax checks and `git diff --check` pass.

## Limits and release state

These tests verify CRM persistence, authorization, audit, UI transitions, and internal task/quotation handoffs. They do not prove delivery through a live phone carrier, WhatsApp, or email provider, and they do not exercise production customer data. Changes are local and uncommitted; no deployment was performed. The owner must restart their local dev process to load backend changes. No server on port 5000 was stopped or restarted by this work.
