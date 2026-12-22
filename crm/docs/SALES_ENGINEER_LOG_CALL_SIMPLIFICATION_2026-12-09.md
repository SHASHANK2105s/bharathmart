# Sales Engineer Log call simplification — 9 Dec 2026

## Request

Make the Sales Engineer call form easier to use. Before a call is logged, show whether the customer's technical requirements are complete and whether the latest quotation was sent.

## Decisions

| Area | Decision |
|---|---|
| Call entry points | Improve the one shared Log call form used from My Day, Home, enquiries, and work lists. |
| Technical requirements | Show **Complete** only when the saved technical sheet has status `completed`. Also distinguish **In progress**, **Not entered**, and **Could not check**. Let the engineer expand saved details. |
| Quotations | Show the latest quotation's actual state, its ID, and the send date when recorded. Distinguish draft, approval pending, approved/ready, sent, accepted, order created, expired, closed, and price not approved. |
| Previous quotation | If a newer quotation is not sent but an older one was sent, show both facts and the older send date. |
| Existing behavior | Keep the call outcomes, save actions, follow-up rules, quotation approval controls, API payloads, and audit history unchanged. |

## What changed

- Added a compact **Before you call** summary to the shared call form.
- Made the saved technical fields available through an expandable detail link.
- Added a quotation history link that opens the existing quotation section.
- Refresh the summary after technical requirements are saved, a quotation is prepared, or a quote is shared.
- A failed technical-data read is shown as **Could not check**; it is never presented as an empty or complete record.
- Corrected state wording so an expired quote is not called currently sent, and an approval-pending quote is clearly unsent even when an older quote was sent.
- Kept the card responsive. Updated the frontend cache versions.

## Verification

All tests ran against isolated disposable test databases. The visual review and screen crawl used the repository preview on port 5055, backed by a read-only copy of the development database. The owner's server and live database were not changed.

| Check | Result |
|---|---|
| Quick Call & Quote browser workflow, including no data, completed/in-progress requirements, draft quote, manual send/date, prior sent + pending quote, approved-but-unsent and expired quotes, and phone layout | 38/38 passed |
| Sales Engineer working-day workflow (calls, quotation, approval, order, payment, permissions, My Day) | 23/23 passed |
| One-tap call and post-call logging | 8/8 passed |
| Configurable call outcomes | 14/14 passed |
| Payment call outcomes | 20/20 passed |
| Technical-data to quotation | 9/9 passed |
| Lead pipeline lifecycle | 39/39 passed |
| My Day browser workflow | 10/10 passed |
| Call disposition and Sales Engineer calling/follow-up verification | Passed |
| Sales Engineer screen crawl | 11 screens, 0 problems |
| Desktop and phone visual review | Summary readable; no clipped controls or sideways overflow |
| JavaScript syntax and `git diff --check` | Passed |

Screenshots:

- Desktop: `agent-shots/se-log-call-review/01-file_tmp_open_log_call_for_shot_js.png`
- Phone: `agent-shots/se-log-call-review-phone/01-file_tmp_open_log_call_for_shot_js.png`

## Scope and deployment

The changes are local and uncommitted. No backend permissions, call-outcome rules, or stored business data were changed. No remaining gaps were found in the tested Log call and quotation status paths.
