# CRM gap analysis and fixes (17 Nov 2026)

**Scope.**
- **In scope:** the whole CRM.
- **Excluded by the owner:**
  - telephony (Exotel / live calls);
  - anything that needs outside credentials (SMTP / WhatsApp keys, WhatsApp templates, payment gateway).
- **Not touched:** HRMS (separate application since 29 Oct).

## 1. Method

Four independent sources, not guesswork:

| # | Source | What it covers |
|---|---|---|
| 1 | **Every automated suite that runs on an isolated database** (211 suites) | Server rules, workflows, screens (headless Chrome) |
| 2 | **Browser crawl of every menu item of every panel** (16 panels, 108 screens), on a copy of the dev data | Uncaught errors, console errors, failed API calls, error text on screen |
| 3 | **Server error log** (`logs/server-errors.log`) | Unexpected server errors |
| 4 | **Open items in the project's own audit documents** (UAT report 2 Nov, Super Admin inventory, SE pending work) plus code review of the sales flow | Known and logical gaps |

**Dev data:** the dev database was only copied (read-only); it was never written.

**Suites not run:** the live-data suites (phase 1/3 service engineer and others that do not isolate the database) were left out, as agreed.

## 2. Findings

### Source 1: test suites

| Item | Result |
|---|---|
| First full run | 190 of 210 passed |
| 17 re-run one at a time | 15 passed. They had failed only because of machine load (server start-up timeouts, a locked database, Chrome timeouts). |
| 3 chained suites | `followup`, `lead-response`, `service-complaint-sla` pass in their npm chain (exit 0, 73 checks). This is known item G8. |
| 2 browser suites | Expected the old Sales Engineer menu (AMC, Dealers, Rewards visible). These were removed on the owner's instruction on 16 Nov, so the tests were updated. They now check that the items are **not** in the menu and that the screens still work read-only. |

**No business-rule failure was found by the suites.**

### Source 2: browser crawl

All 108 screens opened without uncaught errors or error text. Two faults were found:

| # | Fault | Fix |
|---|---|---|
| C1 | **Dealer → Alerts** called `/api/attendance/location/status` and was refused (403). Dealers have no attendance. | Dealer logins are not asked (`live-location-ui.js`) |
| C2 | Saved views were requested on the sign-in page (401) | Waits for the sign-in (`saved-views-ui.js`) |

`/api/auth/me` returning 401 on the sign-in page is the "am I signed in?" check, which is by design.

### Source 3: server error log

Empty.

### Source 4: logical gaps in the sales flow (code review)

| # | Gap | Severity | Status |
|---|---|---|---|
| G-A | **The no-answer rule did not run from the Log call card**, the screen salesmen use. An enquiry could ring out for ever with the same salesman, and nobody was told. | High | **Fixed** (§3.1) |
| G-B | **"Not interested" behaved differently by screen.** The Log call card closed it as lost with a reason. The dialer wrap-up and the lead-action form handed it to *another salesman*, because it was wrongly listed as "not connected". | High | **Fixed** (§3.2) |
| G-C | **A salesman deactivated from the State team screen kept his open enquiries.** Only the main Users screen handed them over, so the customers were never called. | High | **Fixed** (§3.3) |
| G-D | **The Super Admin's Reports screen showed conversion as a %** (won ÷ closed by state; won ÷ enquiries by branch), against the owner's decision of 17 Nov | Medium | **Fixed** (§3.4) |
| G-E | Data check: 22 confirmed orders against 6 "won" enquiries | — | **Not a fault.** All 22 orders belong to won enquiries; 5 test customers have several orders. |

## 3. Fixes

### 3.1 No-answer rule on the Log call card (G-A)

- **Counting:**
  - unanswered calls in a row (No answer, Busy / call cut, Switched off, Not reachable) are counted on the enquiry;
  - the count starts again as soon as a call connects.
- **Every 3rd unanswered call in a row:**
  - the enquiry goes to another salesman of the same state who has not tried it in this run (a fresh voice), with the call-back on his My Day;
  - he is notified;
  - the hand-over is recorded in the assignment history.
  - If nobody else sells in the state, it stays.
- **6th unanswered call in a row:**
  - the enquiry closes as **Lost – not reachable**;
  - its open call-backs are cancelled;
  - the closure is noted in history and the audit log.
- **The Log call card tells the salesman:** "Unanswered 2 of 3 in a row", "handed to … for a fresh try", or "closed as not reachable".
- **Super Admin controls both numbers** (Settings → Lead assignment), validated: "close after" must be larger than "hand over after".
  - The old "Not interested retry spacing" field is hidden, because Not interested now closes the enquiry.
- **Reporting:** the Sales report already lists these enquiries ("No answer 3+") and the closed ones ("Not reachable").

### 3.2 "Not interested" is the same everywhere (G-B)

- It closes the enquiry as lost and keeps it with the salesman on every screen.
- The reason is stored the same way on every path, so the Sales report shows it.

### 3.3 Leaver hand-over from the State team screen (G-C)

- The same hand-over as the Users screen now runs: open enquiries and their call-backs go to the reporting manager, otherwise to the unassigned queue.
- Every move is in the audit log.

### 3.4 Conversion as a count on the Super Admin's Reports screen (G-D)

- The top tile reads **Total conversions**: the number of orders confirmed till now.
- The state and branch tables show **Conversions** as a count.
- Other roles' screens are unchanged.
- The report APIs gained `orders_confirmed` / `conversions`. Existing fields are kept, so nothing else changes.

## 4. Tests added or updated

| Suite | Checks | What it proves |
|---|---|---|
| `no-answer-rule-verification.js` (**new**, `npm run test:no-answer-rule`) | 14 | <ul><li>Counting and the reset after a connected call</li><li>Hand-over at 3, with the call-back and a notification</li><li>Hand-back to the earlier salesman after a reset</li><li>Closing at 6, with call-backs cancelled and the audit entry</li><li>No other salesman in the state</li><li>Settings validation and access</li><li>"Not interested" on the old path, with the reason, as shown in the Sales report</li><li>Leaver hand-over from the State team screen</li></ul> |
| `sales-engineer-assigned-amc-dealer-browser.test.js` (updated) | 8 | AMC and Dealers are not in the salesman menu; the screens are still scoped and read-only |
| `sales-engineer-viewport-sweep-browser.test.js` (updated) | 11 | Rewards is not in the salesman menu; every screen fits from phone to desktop |

The final full run on the finished code is in §6.

## 5. Not done (and why)

| Item | Why |
|---|---|
| Live calls (Exotel), WhatsApp templates, sending e-mail, payment gateway | Excluded: telephony and credentials |
| GPS live tracking policy, budget vs actual expenses (R25, R26) | Waiting for business approval (UAT report 2 Nov) |
| G15, G16: two wording differences ("approvals" pill vs queue; "active AMC" with or without contracts ending in 30 days) | Low; wording only, no wrong figure |
| Super-Admin-editable outcome list and lost-reason list | A new feature, not a fault; the lists are fixed and work |

## 6. Final verification

**Result: all 211 isolated suites pass on the final code, and the chained suites pass in their npm chain.**

| Step | Result |
|---|---|
| Complete run of all 211 isolated suites on the final code, 3 at a time | 197 passed |
| The 14 others | <ul><li>3 are the chained suites, which pass in their npm chain (exit 0).</li><li>11 had overlapped with Chrome crawls on the same machine (start-up timeouts, a locked database, Chrome timeouts).</li></ul> |
| Re-run of those 11, one at a time on a quiet machine | 9 passed |
| The last 2 (`quotation-list-layout` 12/12, `standard-deal` 9/9), alone | Passed |
| Browser crawl after the fixes, on a copy of the dev data | <ul><li>Super Admin: 25 screens, salesman: 9, State Head: 10, Dealer: 2, all clean.</li><li>The dealer 403 and the saved-views 401 are gone.</li></ul> |

### Figures on the Super Admin's screens now agree

| Screen | Conversions |
|---|---|
| Reports → Executive overview | 22 conversions (orders confirmed); no % |
| Reports → Sales & Pipeline | Total conversions 22; Karnataka 22 |
| Sales report | 22 |
| Dashboard | 22 orders confirmed |

Settings → Lead assignment shows "Hand over after 3" and "Close after 6".
