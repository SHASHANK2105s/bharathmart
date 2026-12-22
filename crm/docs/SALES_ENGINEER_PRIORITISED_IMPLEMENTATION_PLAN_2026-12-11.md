# Sales Engineer panel — prioritised implementation plan

**Date:** 11 December 2026  
**Status:** Plan only. This audit did not implement any application changes.

## Scope and estimate

The estimate assumes the existing CRM services and tables remain the source of truth. It excludes provider fees, provider onboarding delays, production deployment and new company policy decisions. Ranges are working hours after decisions and access are available.

**Estimated engineering and QA work to reach controlled acceptance: 45–85 hours**, excluding outside-provider setup and management/technical data review. Production acceptance can require an additional **20–40 hours** for provider sandboxes, company data checks, and cross-role UAT.

## Batch 0 — Decisions and baseline (2–4 hours)

- Confirm the current discount authority: earlier expectation says up to 3%, while current tests describe a 0% default and a personal override.
- Decide whether `/salesopportunity` should accept Super Admin sessions; the existing demo role and code remain preserved until approval.
- Confirm the current Sales Engineer menu list, since Customer POs and AMC/spares are visible in captured screens while earlier project notes specify nine primary items.
- Define HOT handover triggers and who owns the next customer action before and after State Head acceptance.
- Confirm technical fields and visit prerequisites with Technical/Design. Confirm order-release/payment gate with Accounts and Production.

**Exit check:** written decisions; no development begins on unresolved money/approval policy.

## Batch 1 — Critical new-enquiry defect (4–8 hours)

- Reproduce `POST /api/leads` from the actual employee browser after choosing a valid state.
- Capture request payload, status, response body and UI error without using real data.
- Fix the specific validation, assignment or UI error while preserving duplicate checks, structured coverage and own-lead policy.
- Confirm the saved record, owner, assignment history, My Day uncontacted count and Enquiries count match.
- Add/adjust no test expectations unless requirements changed; keep the state-required test and add positive/negative backend checks.

**Acceptance:** new fake enquiry saves once, appears under correct owner and work queues, duplicate retry does not create an extra record, direct API restrictions hold.

## Batch 2 — Visit test alignment and valid end-to-end visit (3–6 hours)

- Update the isolated visit integration fixture to save meaningful technical data first; do not remove the server-side gate.
- Test rejection with missing requirements and success with complete requirements.
- Exercise schedule, edit, check-in OTP, completion OTP, verified duration, follow-up task, audit history and ownership.
- Ensure a failed follow-up transaction does not partially complete the visit.

**Acceptance:** valid fixture completes; invalid fixture remains blocked; OTP remains required for Sales Engineer sales-field visits.

## Batch 3 — Commercial and order handoff acceptance (8–14 hours)

- Confirm price-list completeness with Technical and Accounts.
- Test multi-machine quote calculation, approval at/above employee authority, revision reapproval, customer response, acceptance, PO, order creation and idempotency.
- Test Sales Engineer can report payment but cannot verify it; Accounts verifies/rejects with history.
- Test financial hold and release gates, technical handoff, Production and Dispatch stage transition, installation and service/AMC transfer.
- Review direct API calls and cross-state/other-owner access at every lead/order endpoint.

**Acceptance:** one disposable customer journey works across all intended roles; no unauthorized approval or finance action is accepted.

## Batch 4 — Permissions, reports and policy consistency (5–9 hours)

- Run current direct API role access, discount engine/matrix, quote approval, order release, payment and export suites.
- Confirm Super Admin/State Head/Branch Head/Sales Manager/Accounts/Inside Sales/Technical/Production/IT boundaries.
- Verify employee-target values against their source records and ensure exports contain only authorized data.
- Confirm any role menu changes against the owner's written decision.

**Acceptance:** API and UI permissions agree; unauthorized direct requests return a refusal and create no records.

## Batch 5 — Provider integration and operations (8–16 engineering hours, plus external setup)

- Select telephony provider and configure signed callbacks; verify call status/duration/idempotency in a sandbox.
- Configure SMTP and WhatsApp credentials/templates for quote/PI delivery and visit OTP.
- Verify provider webhook signatures, retry/idempotency, failure queue, notification and customer delivery status.
- Validate inbound provider source names/UTM campaign mapping with website, Meta/Google provider bridges and configured marketplace/email sources.
- Keep all integrations labelled “Not connected” until a controlled provider callback is confirmed.

**External dependency:** credentials, approved templates, provider callback allowlisting and sandbox/production access. These are not included in hours above.

## Batch 6 — Usability and controlled acceptance (6–12 hours)

- Have a non-technical Sales Engineer complete one synthetic day: review My Day, call, save requirements, choose next action, request quote/visit, follow up and record customer response.
- Check that every empty state and failure says what the employee should do next.
- Confirm dashboard totals align with each filtered queue.
- Crawl desktop and phone widths and capture screenshots after approved fixes.
- Train Accounts/State Head/Production on their exact handoff and return action.

**Acceptance:** role-based user completes the approved journey without help; every blocker has an actionable message; no horizontal overflow or console/network error in tested screens.

## Priority summary

| Priority | Work | Effort | Why first |
|---|---|---:|---|
| Critical | Preserve assigned-lead scope, price authority, payment verification and release gates | 5–9 h verification | Prevents unauthorized customer, pricing or money actions. |
| High | Diagnose and fix New Enquiry persistence | 4–8 h | A core employee intake action reproducibly failed. |
| High | Complete role-specific quote → PO → payment verify → production handoff | 8–14 h | The sale is not proven end to end across departments. |
| High | Configure and sandbox-check telephony, email, WhatsApp and OTP | 8–16 h plus external setup | Code paths alone do not prove customer contact or delivery. |
| High | Confirm discount and HOT handover policy | 2–4 h management + 2–6 h implementation | Avoid contradictory authority and unowned deals. |
| Medium | Bring visit integration fixture into line with required technical notes | 3–6 h | Current test fails against the current approved gate. |
| Medium | Confirm Sales Engineer navigation list and reporting needs | 1–2 h | Captured visible menu differs from prior simplified-menu note. |
| Medium | Non-technical usability and operator training | 6–12 h | Many features exist; task sequence should be proven with an employee. |

## Dependencies and risks

- Product specs, list prices, tax/charges and discount limits need management/Accounts/Technical sign-off.
- WhatsApp, SMTP and telephony require real provider credentials and sandbox callback setup; test doubles are not live-delivery evidence.
- Cross-panel acceptance requires synthetic accounts for State Head, Accounts, Production and Service in addition to Sales Engineer.
- Existing workspace has extensive unrelated edits. Any future implementation must preserve them and remain isolated to the approved panel/workflow.
- No production database, ports 4000/5000, deployment, commit or push is needed for these local acceptance tasks.

## Definition of completion

Do not call the original Sales Engineer panel complete until:

1. New enquiry saves once and appears in the right employee queue.
2. Calls, follow-ups, requirements, quote approvals, visit restrictions and OTP are proven by passing isolated tests.
3. The discount policy is documented and matches backend authorization.
4. A role-by-role quotation-to-installation journey passes without an approval or Finance bypass.
5. External integrations are either sandbox-verified or clearly shown as not connected.
6. Direct API access, desktop/mobile screens, and exports respect the role scope.
7. The outdated visit fixture is aligned without weakening its intended rules.

**Current estimate to controlled acceptance:** 45–85 engineering/QA hours plus outside-provider and management/technical validation time. This estimate is based on the gaps found in this audit, not on a claim that all existing code must be rebuilt.
