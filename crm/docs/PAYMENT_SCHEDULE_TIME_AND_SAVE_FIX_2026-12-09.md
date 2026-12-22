# Payment schedule time and save fix — 9 Dec 2026

## What was wrong

Payment schedule entries stored a timestamp already, but the screen only collected a date. Also, when an order had verified payments, the server correctly required a reason before changing its schedule. The screen only showed that requirement as placeholder text; clicking **Save plan** without a reason produced a generic error, which made the button appear broken.

## What changed

- Date-based instalments now have a **Due date and time** field. Times are interpreted and stored in India Standard Time, independent of the server’s timezone.
- The schedule table shows a saved time next to the date. Existing date-only entries keep their existing stored value; when opened for editing they show 10:00 am as a suggested time. That suggestion is only saved if the user saves the plan.
- The single-date and repeat-instalment schedule controls available while recording a part payment also collect times, preview them, and save them with the payment.
- If verified money has already been received, saving without a change reason now gives a clear inline message and focuses the required field. Invalid totals and missing due dates also get a clear message.
- The Save button shows a saving state and prevents duplicate clicks while the request is running. The existing server rule and audit entry remain authoritative.
- No database schema change was needed: the existing integer due-date field already stores an exact timestamp.

## Verification

- `test/collections-verification.js`: **30/30 passed**, including a server API check that a 3:30 pm IST schedule is stored as the exact intended timestamp.
- `test/se-quick-quote-browser.test.js`: **56/56 passed**, including the payment modal, date/time entry, explanatory validation when the reason is blank, saving with a reason, reload/display of 3:45 pm, and no browser console errors or refused requests.
- JavaScript syntax checks and `git diff --check` passed. All tests used disposable databases. Changes are local, uncommitted and not deployed.

## Files

- `public/js/app.js`
- `public/css/se-workspace.css`
- `public/index.html`
- `services/collections.js`
- `test/collections-verification.js`
- `test/se-quick-quote-browser.test.js`
- `docs/reports/DAILY_TRACKER.md`
