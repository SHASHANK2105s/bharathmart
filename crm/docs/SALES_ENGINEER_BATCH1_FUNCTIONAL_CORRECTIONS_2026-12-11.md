# Sales Engineer Batch 1: functional corrections (11 Dec 2026)

This batch builds on the 11 Dec Customer Workspace redesign, which is kept. It changes only `/salesengineer`;
`/salesopportunity` is untouched. Nothing was committed, pushed or deployed. There are no new tables and no schema
changes. Test results are in `SALES_ENGINEER_BATCH1_TEST_EVIDENCE_2026-12-11.md`; administrator items are in
`SALES_ENGINEER_BATCH1_ADMIN_DEPENDENCIES_2026-12-11.md`.

## 1. Summary

| # | Area | Problem found | Root cause | Correction |
|---|---|---|---|---|
| 2 | New Enquiry | The form accepted any typed city, but the server refused self-assignment unless the city was verified. Required fields were not marked. | The form was shared by all roles and had a free-text city. The Sales Engineer coverage rule (10 Dec) was enforced only on Save. | The form now marks required fields, offers the verified city list, and checks state / city / PIN / product while typing. The reason is shown next to the field, and Save is held when the check says the server will refuse. Typed values are kept. |
| 2 | New Enquiry source | A Sales Engineer could label a typed-in enquiry as IndiaMART, JustDial, Website, ads and similar sources. | No rule. | Provider-only sources are switched off in the Sales Engineer form and refused by the server (Sales Engineers only). The platform can still be named in "Source detail". |
| 3 | Outside coverage | A genuine enquiry outside the engineer's territory or products could not be saved by them. | Self-assignment is limited to coverage (approved rule). | The existing central route was found and documented (source "Phone Call" → automatic assignment); the form explains it. An explicit "Send to Enquiry Desk" choice needs approval (§8.2). |
| 4 | Wrong number | The card said "closes the enquiry", and list status showed "Lost / Closed / ARCHIVED". The server actually keeps the enquiry open (`contacted`). | The display rule `getLeadEngagementState` (server and browser copies) grouped `wrong_number` with lost. | Status is now "Number to verify / VERIFY NUMBER". Card and Super Admin text say the enquiry stays open and the number is flagged. An Inside Sales verification queue needs approval (§8.3). |
| 5 | Check-in | The phone was masked when not checked in, but the outcome buttons and fields stayed usable. A direct API call could log a call without check-in. | The check-in lock for self-leads-only employees existed only in the browser (`isAgentBlocked`). | The server refuses Sales Engineer calls (call log, older disposition endpoint, click-to-call) unless checked in and not on a break, with HTTP 423 and a reason. The workspace switches the call controls off, with the reason and **Check in now**. Reading stays open. |
| 6 | Call logging | A failed save or a Save & next could leave the flag set and jump to the next customer later. Requirement answers typed in the Requirements tab could be lost on close without a warning. Failure messages did not say the input was kept. | Flag not reset; warning covered only an unsaved call. | Save & next is reset after any failed or refused save. The close warning also covers unsaved requirement answers. The failure message says the entries are kept and asks the employee to press Save again. A server "not checked in" refusal refreshes the lock in place. |
| 7 | Visit codes | Departure (and arrival) codes were marked used before the visit was saved. A failed save left spent codes, so the engineer had to request new ones and wait 30 seconds. | Code check ran outside the database transaction. | The code check now runs inside the same transaction as the visit start or completion. A failed save rolls the code use back, and the same codes can be retried until they expire. Wrong attempts are still counted, and codes are still single-use after success. |
| 8 | New Enquiry on phones | At 360–390 px the form kept two columns and scrolled sideways. The first column was held at about 290 px by a long "Request type" option, which predates this batch. | Grid columns could not shrink. | Form is one column at 600 px and below. Columns may shrink. Buttons are 44 px tall at 768 px and below. Layout only, all roles. |

## 2. New Enquiry (brief §2)

**Before.**
- City was free text with no indication that it must be a verified city. The State label said "required unless source is Phone Call".
- Phone and e-mail had no guidance.
- Save sent the form, and the real reason (since 11 Dec) came back as a message above the buttons. The fields were kept, and a second click was already blocked while saving.

**After (Sales Engineer only; other roles see the form as before)** — `public/js/se-enquiry-form.js`, `routes/leads.js`:
- **Requirement marks:**
  - legend "* required. The enquiry is given to you when its state, city and product are in your coverage and you are checked in";
  - State *, City * ("pick from the verified list"), Source * ("how the customer reached you");
  - Phone "(optional, but you need a phone or e-mail to reach the customer)", E-mail "(optional)";
  - Product "(must be in your product coverage)".
  - These follow the server: name, state and source are required, and city must be verified for self-assignment. Phone and e-mail are not required by the server (§8.4).
- **Verified city:** the city field offers the verified cities of the chosen state (`GET /api/leads/location-options`, from the existing verified location master).
- **PIN code:** the existing PIN lookup still fills state / city / area. A PIN in a different state is shown under the PIN field.
- **Inline check:** `POST /api/leads/self-assign-check` (read-only) runs the same rules as Save: coverage, verified city, product, active, checked in. The result appears under the field it concerns, for example:
  - "✓ Bengaluru, Karnataka: this enquiry will be yours";
  - "'Atlantis Nagar' is not a verified city in Karnataka. Pick the city from the list…";
  - "Your verified coverage does not include Tamil Nadu…".
- **Save held:** when the latest check says the server will refuse, Save shows the reason and focuses the field instead of sending. If a check is still running or has failed, Save goes through and the server decides.
- **Server refusals** are also mapped to the field (source, PIN, product, city or state).
- **Kept on error:** the form is cleared only after a successful save (unchanged).
- **Duplicate submission:** the existing one-save-at-a-time guard is unchanged. Two identical requests create one enquiry; the second is refused as a duplicate (tested).
- **Sources:** IndiaMART, JustDial, Alibaba, Website / Forms, Website Chatbot, Meta Ads, Google Ads and LinkedIn appear as "(arrives automatically)" and cannot be chosen. The server refuses them for Sales Engineers with `PROVIDER_SOURCE_MANUAL`. WhatsApp, Email, Phone Call, Walk-in, Referrals, Trade shows, Existing customer and Dealer remain available. Other roles are unchanged.

**Verified (API):**
- a valid enquiry is created, saved, assigned to the engineer and shown in their list;
- missing city, unverified city, PIN/state mismatch, out-of-state and out-of-product cases are each refused with their own reason, and nothing is saved;
- assigning to someone else is refused (403).

## 3. Enquiries outside coverage (brief §3)

**Inspection result: the capability partly exists.**
- When a Sales Engineer saves an enquiry with source **Phone Call**, the server does not self-assign it. It runs the normal automatic assignment: verified coverage, check-in and workload, or the details-missing hold, or the no-eligible-engineer exception.
- Tested: a Chennai enquiry entered by a Karnataka engineer was assigned to the Tamil Nadu engineer. The submitting engineer then got 403 on that enquiry, so there was no access leak.
- The form now tells the engineer: "Phone Call enquiries are assigned by the system to the engineer who covers the customer's city. It may not be you."
- Refusal messages for other sources already say "ask Inside Sales to enter this enquiry", which is the existing intake route.

**Not built (approval needed):** an explicit option independent of the source. See §8.2.

## 4. Wrong number (brief §4)

Lifecycle inspected across panels:

| Place | Before | After |
|---|---|---|
| Server record (`routes/leads.js` DISPOSITIONS) | status `contacted` (open), owner unchanged, note "[Invalid Phone Number]", activity `phone_invalid: true` | unchanged |
| Status badge / next action (`getLeadEngagementState`, server + `app.js`: enquiry lists, alerts, manager views that use it) | "Lost / Closed", "ARCHIVED" | "Number to verify", "VERIFY NUMBER" (open) |
| Sales Engineer call card | group "Close", hint "closes the enquiry" | group "Number problem", hint "enquiry stays open; number flagged to check" |
| Super Admin call-outcome list | "Closes the enquiry" | "Keeps the enquiry open; the number is flagged to check" |
| Stage bar (`services/lead-pipeline.js`) | "Find the right number (e-mail or WhatsApp the customer)" | unchanged (already correct) |
| Pipeline control / team status | counted as "not connected / not reached" | unchanged (consistent with open) |
| Sales report (`services/sales-sheet.js`) | counted as lost only when the enquiry status is `lost` | unchanged (a wrong number alone is not lost) |
| Inside Sales | no queue shows wrong-number enquiries; the existing **Correct customer details** (phone, with reason, source and history) and **Mark invalid / restore** tools work on any visible enquiry | unchanged. A queue needs approval (§8.3). |
| Older call screen for other roles (`app.js` lead-actions modal) | groups Wrong number under "Disqualified" | not changed (not the Sales Engineer screen). Reported for review. |

Original contact details and call history are preserved (tested). Inside Sales correcting the number keeps the previous
number in `lead_customer_corrections` and the audit log (tested).

## 5. Check-in and calling (brief §5)

The policy is unchanged: calling needs today's attendance to be "checked in". This was already the screen rule for
self-leads-only employees.

| Employee state | Screen | Server (call log, disposition, click-to-call) |
|---|---|---|
| Not checked in | Phone masked. Notice "Calling is locked. You are not checked in today…" with **Check in now**. Outcome buttons, response fields and Save switched off. | 423 `SE_NOT_CHECKED_IN`, `work_state: not_started` |
| Checked out | Same notice, no check-in button | 423, `checked_out` |
| On break | Same notice ("End the break…") | 423, `on_break` |
| Inactive account | Cannot sign in (existing) | 403 (existing) |
| Unavailable (In meeting / other availability while checked in) | Not locked (existing screen rule) | Not blocked (not part of the existing rule; see §8.5) |
| Checked in, Active | Normal | Call saved once |

The notice holds the only **Check in now** button; the header keeps just the masked number. After **Check in now** the workspace redraws, unlocked, with anything already entered still there. Reading the customer,
history, quotations and payments stays available while locked.

## 6. Call logging reliability (brief §6)

| Requirement | Result |
|---|---|
| Save a call without the technical questionnaire | Yes. Connected and not-connected outcomes save without it (tested). "Shared requirement" can be saved first (redesign). |
| Requirement still enforced for quotation and visit | Yes. Unchanged (quotation: browser check; visit: server 409, tested in the field-visit suite). |
| Disposition keys | Unchanged (`DISPOSITION_FOR`) |
| Follow-up date validation | Past call-back refused, no call written. Future call-back creates the follow-up task at the chosen time (tested). The 11 Dec `cbVal()` fix is covered by these tests. |
| Remarks preserved | Saved in the call note (tested) and kept on screen after any failed save |
| Tab switching | Tabs only show or hide panels, so nothing is discarded |
| Close with unsaved work | Inline warning for an unsaved call **and** for unsaved requirement answers. A second close, or "Close without saving", leaves. |
| Double-click Save | One save at a time (button disabled and guarded). Exactly one call row is written per accepted save (tested). |
| API failure | Entries kept. Message: "…What you entered is still here." Offline: "Could not reach the server, so the call was not saved. Everything you entered is still here…" |
| After success | My Day / lists reload (existing `refresh()`); history reloads when opened |
| Save & next | Fixed list of distinct customers. A failed or refused save no longer leaves the "next" flag set. |

## 7. Field visit codes (brief §7)

`routes/field-visits.js`:
- `/visits/:id/start` and `/visits/:id/end` now check the codes inside the same database transaction (`.immediate()`) as the visit update, activity, follow-up task and audit.

Effects:
- **Failed completion:** for example, the follow-up task cannot be written. Everything rolls back, including the code use. The challenge stays `pending`, and the engineer can press Complete again with the same codes until they expire (5 minutes; at most 5 wrong attempts).
- **Wrong code:** returned as a result, not an exception, so the attempt counter is still saved. Locking after the maximum attempts is unchanged.
- **Successful completion:** the challenge becomes `verified` and cannot be used again.
- **Unchanged:** expiry, the 30-second resend gap, customer + engineer codes, visit permissions and audit.

## 8. Management decisions required

1. **Discount authority 3 % vs 0 %:** still open from 11 Dec. Not changed.
2. **Explicit "Send to Enquiry Desk" for out-of-coverage enquiries.** Proposal:
   - when the eligibility check says "not your coverage", show a button **Send to Enquiry Desk**;
   - the server saves the enquiry with no owner and runs the existing automatic assignment (as "Phone Call" does today), or leaves it in the existing unassigned / exception queue;
   - the submitter gets only the enquiry id back, with no later access;
   - the audit records "submitted by Sales Engineer for central assignment".
   - Cost: one request flag on `POST /api/leads` plus a button. No new permission, table or queue.
3. **Wrong-number verification queue for Inside Sales.** Proposal:
   - add a "Wrong number to verify" type to the existing **Needs attention** queue on the Enquiry Desk, listing open enquiries whose last outcome is `wrong_number`;
   - Inside Sales uses the existing **Correct customer details** (phone + reason + source) or **Mark invalid** tools, with no calling;
   - after a correction, the owner gets a "Call the corrected number" follow-up task;
   - if not resolved in N working hours, escalate to the State Head (as details-missing does).
   - Needs: queue time limit, escalation target, and whether the owner or Inside Sales is responsible until then.
4. **Phone or e-mail mandatory for a Sales Engineer's own enquiry?** The server requires neither today. The form only advises.
5. **"Unavailable" states while checked in** (In meeting, etc.). The current rule blocks only not-checked-in, checked-out and on-break. Should "In meeting" also block calling?
6. **Provider-only source list** should become a Super Admin switch (admin dependencies §1).

## 9. Files changed

| File | Change |
|---|---|
| `routes/leads.js` | `PROVIDER_ONLY_SOURCES` + Sales Engineer refusal; `GET /location-options`; `POST /self-assign-check` (read-only); wrong-number status in `getLeadEngagementState`; check-in middleware on `/:id/call-log` and `/:id/disposition` |
| `routes/telephony.js` | check-in middleware on `/click-to-call` |
| `middleware/sales-engineer-presence.js` | new: `requireSalesEngineerCheckedIn` (Sales Engineers only) |
| `routes/field-visits.js` | code check inside the start / completion transactions |
| `public/js/se-enquiry-form.js` | new: Sales Engineer New Enquiry layer |
| `public/js/se-quick-ui.js` | locked call controls, unsaved-requirement warning, Save & next reset, failure messages, wrong-number wording |
| `public/js/app.js` | wrong-number status (browser copy), Super Admin outcome description |
| `public/css/se-customer-workspace.css` | locked notice, New Enquiry hints, New Enquiry one-column layout on phones, 44 px touch targets at 768 px and below |
| `public/index.html` | new script; versions: `app.js 2.11.46`, `se-quick-ui.js ws6`, `se-enquiry-form.js 1.0.1`, CSS `1.1.2` |
| `test/sales-engineer-batch1-corrections.test.js` | new API suite |
| `test/sales-engineer-field-visit-integration.test.js` | +4 code-recovery checks |
| 12 existing suites | fixture alignment only (check-in, requirement on file, selectable source, message text); see test evidence §3 |

**Database changes:** none. No tables, no columns, no data migration.

## 10. Test results (summary)

Full detail is in the test evidence document.
- **New Batch 1 API suite:** 39/39.
- **Field-visit integration:** 35 checks, including 4 new code-recovery checks.
- **Regression:** 54 suites, run on isolated databases (including the new suite).
  - 12 suites needed fixture alignment only: check in the test engineer, requirement on file, a source the engineer can choose, and the updated message text. No rule was weakened. All 12 now pass.
  - **Still failing, not caused by Batch 1:**
    - `se-working-day` 20/23: Accounts/order-release fixtures, same as the baseline;
    - `lead-scoring` S6: Super Admin Control Centre save;
    - `lead-response`: needs its orchestration flag.
  - **Intermittent:** `inside-sales-workflow-corrections-browser`.
- **Browser checks:**
  - 5 widths (360 / 390 / 768 / 1024 / 1440): no sideways scroll, footer never covers fields, no page errors;
  - 15 screenshots.

## 11. Readiness recommendation

**Ready for your review, and for internal user testing on a test copy.** I don't recommend deployment yet.

**Before release**
1. **Tell the field team that calls now need check-in.** The server now refuses Sales Engineer calls unless the engineer is checked in. This was already the screen rule, so normal use is unchanged. A phone whose check-in failed (for example, GPS refused) will now see the refusal on Save as well.
2. **Decide items §8.2–§8.6.** Until then:
   - wrong-number enquiries stay with their owner, flagged and open, with no Inside Sales queue;
   - out-of-coverage enquiries go through "Phone Call" or Inside Sales.
3. **Fix the three existing failures, or accept them.** The se-working-day and lead-scoring failures belong to Accounts and the Super Admin Control Centre.
4. **Commit after your review.** Nothing has been committed or pushed.
