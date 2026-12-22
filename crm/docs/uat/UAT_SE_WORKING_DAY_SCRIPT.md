# UAT: Sales Engineer working-day test script (2 Nov 2026)

**Who:** each Sales Engineer taking part in UAT, plus the Super Admin for the decision steps.
**Where:** the UAT copy, http://localhost:5100, on a phone and on a laptop. Use DEMO customers only.
**How to record:** for each step, write Pass / Fail / Blocked and a note. Any Fail goes into `UAT_FEEDBACK_AND_DEFECTS.csv` with the step ID.

The automated dry run (`node scripts/uat-dry-run.js`) runs the same steps (D1–D12). Its last results are in `UAT_DRY_RUN_RESULTS.json`, with screenshots in `dry-run-screens/`.

| ID | Step | Expected result | Automated check | Pass / Fail / Blocked | Notes |
|---|---|---|---|---|---|
| D1 | Sign in as a Sales Engineer | Home opens with the greeting, today's numbers and the pipeline strip | dry run D1; `se-working-day` | | |
| D2 | Check in (header status) | Status shows "Checked in"; phone numbers on My Day become full numbers you can tap | dry run D2; `calling-roles-browser` | | |
| D3 | Open **My Day** | Calls due now are on top, then overdue, then new enquiries; each row has **Log call** | dry run D3; `my-day-unified-browser` | | |
| D4 | Tap a number, call, then Log call → **Not connected → Ringing, no answer** → "Tomorrow 10 am" → Save call | Card closes; the customer moves to tomorrow; only one call-back for the customer | dry run D4; `se-followup-payments` F1–F3 | | |
| D5 | Log call → **Connected → Wants a quotation** → write the need → add the machine from the price list → Generate | A quotation number and value appear on the card; no cost or margin is shown | dry run D5; `se-quick-quote-browser` | | |
| D6 | Share the quotation by WhatsApp or e-mail | Recorded as sent; a call-back after the quotation is put on My Day. **Blocked** until the Super Admin completes the letterhead (checklist 1) | dry run D6 | | |
| D7 | Customer asks a lower price: enter the asked price and send it for approval | The card says it is waiting for the **Super Admin**; the Control Tower lists it | `se-working-day` call 1 | | |
| D8 | (Super Admin) Approve or reject the price from the Control Tower list | The engineer is notified; the card says "New price approved, resend" | dry run D9; `super-admin-decide-inline-browser` | | |
| D9 | Log call → **Connected → Wants a visit** → date → Save | A visit is booked with the call | dry run D7 | | |
| D10 | File an expense for the visit (2 items); try to approve it yourself | Self-approval is refused; the Super Admin approves | `se-working-day` expense | | |
| D11 | Order won: the Super Admin confirms; create the proforma invoice | PI number from the PI settings; PDF opens | `se-working-day` order; `se-pending-work` B | | |
| D12 | Report the advance (amount, UTR, proof) | Shows as "to verify"; you cannot verify your own; the Super Admin verifies; the outstanding amount drops | `collections`; `se-working-day` | | |
| D13 | Customer promises the balance in two parts: reschedule the instalment | The instalment is split; the payment call moves to the promised date | `se-followup-payments` C | | |
| D14 | (Super Admin) Control Tower at the end of the day | Your calls, quotations sent, orders and money collected are in the team row; overdue call-backs match your My Day | dry run D8, D10; `super-admin-command-centre` E1 | | |
| D15 | Phone layout: repeat D3–D5 on a phone | No sideways scrolling; buttons can be tapped | dry run D11; `sales-engineer-viewport-sweep` | | |
| D16 | Try to open another engineer's enquiry (link from the Super Admin) | Refused; nothing of theirs is visible | `se-data-isolation` | | |

## Feedback questions (end of the day)

1. Which step took the longest, and why?
2. Was anything on My Day missing, or there when it should not be?
3. Did any wording confuse you?
4. What would you need before using this with real customers?
