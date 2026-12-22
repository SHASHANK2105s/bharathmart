# Production panel: test evidence

Test date: 12 Dec 2026.

All tests ran against isolated, throw-away databases and servers on free ports. Every record was made up. No test touched `db/technopac.db` or ports 4000 / 5000, and nothing was e-mailed or sent.

Logs and screenshots: `docs/evidence/production-panel-2026-12-12/`

| Folder | Contents |
|---|---|
| `logs/server-verification.log` | 86 server checks |
| `logs/browser-test.log` | 44 browser checks |
| `logs/regression-run1-backend.txt` | Backend regression |
| `logs/regression-run2-browser.txt` | Browser regression |
| `screens/` | 25 screens at 1366 wide |
| `widths/` | 16 screens × 5 widths = 80 files |
| `super-admin/` | 8 Control Centre pages |

## 1. Server verification: 86/86 pass

`node test/production-panel-v2-verification.js`

The brief asked for 72 tests. This suite has 86. Checks tagged [A]–[F] carry the brief's scenarios through the real API, never by editing statuses.

| Scenario | Checks | What is proved |
|---|---|---|
| A: single machine, release to completion | 09, 12–14, 18–32, 64–65 | Real release with approvals; job card lifecycle with reasons; completion approved by someone else |
| B: two-machine order | 15, 66 | Machine-level jobs; order cannot complete until every machine is complete |
| C: BOM shortage | 37–46 | Required 20 / available 12 / shortage 8; one MR shared with Stores; Stores issues 12 and sends 8 to Purchase; Production cannot issue stock |
| D: failed inspection | 57–60 | Defects and corrective action required; stage held; reinspection passes; the failed record is kept |
| E: blocking issue | 50–53 | Stage and job cards stopped; clearing without resolving needs approval and a reason |
| F: dispatch | 67–75 | Not ready → awaiting Accounts → hold (reason) → cleared → dispatch approval → ready → dispatched; Production cannot clear payment |

**Other checks:**

| Area | Checks | What is proved |
|---|---|---|
| Access | 01–04 | Five other roles refused (403); no price or payment data in any answer |
| Leave | 19, 36 | Central HR leave is used |
| Planning | 33–35 | Work orders; rescheduling needs a reason; conflicts shown |
| Stages | 47–49 | Sequence, weights and parallel stages |
| Quality | 54–56, 61–63 | Named inspectors; separation of duties; templates without invented values; tests with approval |
| Handover | 76–78 | No duplicate machine; installation and warranty not started; Service Manager told |
| Reports | 79–80 | 16 reports; export needs the right and is logged |
| Notifications | 81–82 | Listed and can be marked read |
| Super Admin | 83–85 | Rules with reason and audit; named designers; serial-required rule |
| Restart | 86 | State survives a server restart |

## 2. Browser test: 44/44 pass

`QA_SHOT_DIR=docs/evidence/production-panel-2026-12-12 node test/production-panel-v2-browser.test.js`

This runs headless Chrome with the shared made-up data from `test/_production-seed.js`.

- **Sidebar.** Exactly 11 items, with the brief's labels in order.
- **Dashboard.** All 10 card figures equal the server's record counts (7, 1, 0, 4, 1, 1, 1, 0, 2, 1). The overlap note shows. No emojis or prices.
- **Cards.** Each card opens its filtered list. Example: "Waiting for release" shows only ORD-P105.
- **Order tabs.** All 9 tabs open with their records. The serial number shows on the completed order.
- **Job Cards.** The list and detail open. The fitter starts a job card from the screen (In progress, Pause now offered).
- **Material Requests.** The detail shows 12 issued and 8 to Purchase. There is no stock edit button.
- **Other screens.** Work orders (with leave), stages (with the blocking issue), quality inspections and machine tests, dispatch readiness, reports (16, with download), notifications and attendance all open.
- **`/production`.** Production staff land on the panel and the address stays `/production`. A Sales Engineer is signed out with the "this sign-in page is for Production" message, and the API refuses them (403).
- **Super Admin.** All 7 Control Centre pages open. **Open panel** shows the panel with a 10-section strip.
- **Widths.** 16 screens at 1280, 1366, 1440, 1600 and 1920 wide, with no sideways page scrolling.
- **Errors.** No console errors, uncaught exceptions or failed API calls in any section.

## 3. Regression

| Suite | Result |
|---|---|
| dealer-panel-completion-verification | 26/26 |
| finance-panel-verification | 62/62 (failed once under parallel load; passes alone) |
| hr-panel-verification | 61/61 |
| installation-workflow-verification | pass |
| material-requests-verification | 41/41 |
| order-release-separation-verification | 28/28 |
| production-advance-gate-verification | **13/16**, see below |
| production-dispatch-verification | pass |
| production-phase1-verification | 42/42 (2 checks failed once under load; pass alone) |
| purchase-panel-v2-verification | 55/55 |
| sa-console-verification | 48/48 (built-panel count updated 7 → 8) |
| sales-engineer-design-requests | 37/37 |
| sprint1-security-rbac-verification | 40/40 |
| stores-phase2-verification | 27/27 |
| three-panel-backend-verification | 62/62 |
| production-panel-browser (old Production screens) | 35/35 (menu check updated for the 11-item menu) |
| panel-addresses-browser | 13/13 |
| calling-roles-browser | 16/16 |
| hr-browser | 12/12 |
| purchase-panel-v2-browser | 42/42 |
| three-panel-browser | 72/72 |

**`production-advance-gate-verification`: 3 checks fail, not caused by this work.**

- The test reports a payment as a Sales Engineer.
- Since an earlier Finance change, that is refused until a company bank account is set up (`BANK_ACCOUNT_NOT_CONFIGURED`), and the test creates none.
- The suite was left unchanged, because it belongs to the Finance / advance-gate work.
- The fix is one line of test data: add an active bank account in the test set-up.

## 4. Defects found and fixed during testing

1. The Design tab read drawing versions with wrong column names and showed nothing.
2. Changing a serial number did not need a reason.
3. A machine completed before its serial was entered could never be handed over.
4. The job card list hid the work title.
5. The panel rewrote the `/production` sign-in address to `/`.

Each fix is covered by a check above.
