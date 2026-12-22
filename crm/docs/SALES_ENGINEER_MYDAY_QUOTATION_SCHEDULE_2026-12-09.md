# Sales Engineer My Day: quotation follow-ups scheduled today

## Request

Show only quotation follow-ups scheduled for the current business day in My Day. Keep the queue cards visible when the user opens the quotation queue.

## Decisions

| Question | Decision | Why |
|---|---|---|
| What belongs in My Day quotation follow-ups? | Only sent or viewed quotations with `next_followup_at` on today's Asia/Kolkata calendar date. | My Day is the day's schedule; unsent drafts, unscheduled, past-due, and future quotes do not represent a customer call scheduled today. |
| Should the quotation queue disappear when it has no items? | No. Keep the tab and card visible with a zero count. | Sales Engineers can find the queue every day and understand that no quotation calls are scheduled today. |
| What happens to the five queue cards when a queue is opened? | Keep them visible and highlight the selected queue. | The user can switch queues without losing the work filters. |

## What changed

- `public/js/se-myday-ui.js` converts numeric timestamps safely (seconds or milliseconds), compares the follow-up date in Asia/Kolkata, includes only today's scheduled quotes, and orders them by scheduled time.
- The five queue cards are rendered outside the changing queue body and remain on screen in quotation, today, later, and no-next-step views. Selecting the quotation card continues to open the quotation follow-up queue.
- The quotation tab remains visible at zero and explains that it contains quotes scheduled today. The empty state distinguishes other-day and unscheduled quotes.
- `public/js/se-machine-ui.js` now binds the machine dropdown's `change` event directly in JavaScript. The script cache version was bumped so browsers reload the handler. The same selector filters the quotation list and preserves the selection across My Day redraws.
- `test/my-day-unified-browser.test.js` now checks one quote today, one yesterday, one tomorrow, and one without a schedule. It checks that only today's quote appears and all five cards remain visible after opening the queue.
- The same browser test selects VFFS, confirms the scheduled quotation remains in the filtered queue, then selects All machines and confirms the item returns.
- `test/sales-engineer-crm-workflows-browser.test.js` had an outdated expectation that the Home “Uncontacted enquiries” tile should open Enquiries. Updated it to the current owner-requested behavior: open the matching My Day queue. The Enquiries page's own Uncontacted pipeline card remains tested separately.
- Bumped the My Day script cache version in `public/index.html`.

## Verification

All automated suites ran against disposable test databases. The visual preview used a read-only copy of the development database on port 5055.

| Check | Result |
|---|---:|
| My Day browser regression | **15/15 passed** |
| Machine-type API verification | **13/13 passed** |
| Sales Engineer workflow browser regression | **43/43 passed** |
| Sales Engineer role/API verification | **29/29 passed** |
| Sales Engineer screen crawl | **11 screens, 0 problems** |
| JavaScript syntax checks | Passed for the changed UI and browser test files |
| Preview inspection | Desktop and phone width; quotation card opens the queue, all five cards stay visible |

The browser regression used five quote fixtures and confirmed the exact My Day result: **1 sent quote scheduled today shown; 4 drafts or quotes dated yesterday, tomorrow, or unscheduled excluded**. The included fixture is stored as a Unix-seconds timestamp at 12:15 a.m. India time (the previous UTC date), verifying timestamp conversion and the business-day boundary. It also confirmed **5/5 queue cards** remain visible after selecting quotation follow-ups and confirmed that machine filtering can be applied and cleared.

## Release state

Changes are local and uncommitted. They are not deployed. Reload the Sales Engineer page (a hard refresh if the browser has cached the old script) to receive the updated interface.
