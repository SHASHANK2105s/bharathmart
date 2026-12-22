# HR Panel — Performance Review (12 Dec 2026)

Test: `test/hr-performance-check.js`, isolated database, fictional data — 400 employees, 31 days of attendance (9,819 rows), 67 leave requests. Each screen was timed 5 times (median and worst shown), then 20 dashboards were loaded at the same time. Node v24, a single local process (the same set-up as the preview).

## Before and after

| Screen | Before (median / worst) | After (median / worst) | Size after |
|---|---|---|---|
| Dashboard (today) | 3,272 / 5,978 ms | 179 / 196 ms | 10 KB |
| Dashboard (this month) | — | 603 / 790 ms | 10 KB |
| Empty lists (onboarding, exit desk) | about 1,000 ms | 18–23 ms | <1 KB |
| Attendance, 7 days, on screen (page of 100) | 1.8 MB in one response | 616 / 874 ms | 47 KB |
| Attendance, 7 days, full (export path) | — | 855 / 1,530 ms | 1.8 MB |
| Exceptions, 7 days | — | 375 / 668 ms | 678 KB |
| Monthly report | — | 642 / 715 ms | 33 KB |
| 20 dashboards at once | 80 s | 3.4 s in total | — |

All 17 checks passed. The slowest single request is now 1.5 s. It is the full 7-day attendance list used for export; the screen uses the paged list.

## What was slow and what was changed

1. **Rights, scope and settings were read again for every employee row.** A per-request memory (`memoGet` in `services/hr-panel.js`) now keeps the HR settings, each user's rights, scope and reporting line for one request. It is cleared straight after the request, and also whenever settings or shifts are saved, so a change is never served stale.
2. **Shift lookup ran one query per employee per day.** Shift assignments and shifts are now loaded once per request.
3. **The attendance screen downloaded every row.** The server now pages it: 100 rows a page, at most 500. Without page parameters the old behaviour stays for exports and older callers.

## Indexes in place

The test confirmed these exist: attendance by user + work date and by date + status; attendance corrections by user; leave by user, status and dates; account requests, documents and shift assignments by user. No new index was needed.

## Remaining concerns

- Exceptions for 7 days returns 678 KB. It is fine at 400 employees; page it if the company grows well past that.
- Reports are computed while you wait (at most about 1.5 s at this size). Background report generation was not needed.
- The test ran on one fast PC. A small cloud server (such as the free demo host) will be slower. Measure again there before a large roll-out.
