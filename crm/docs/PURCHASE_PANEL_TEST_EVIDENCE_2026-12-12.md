# Purchase / Stores / Spare Parts (panel 2.13): automated test evidence

Date: 12 Dec 2026.

All runs used an isolated copy of the database, an isolated test server on a free port, and made-up data:

- The live database `db/technopac.db` was not written to.
- The servers on ports 4000 and 5000 were not touched.
- No e-mail, WhatsApp or supplier PO was sent.

Logs are in `docs/evidence/purchase-panel-2026-12-12/logs/`. Screenshots are in the same folder.

## 1. New suites

### Server checks: `test/purchase-panel-v2-verification.js` (55/55 PASS)

The check labels carry the brief's §25 item number when a check maps to one item. Unnumbered checks cover extra points the brief asks for elsewhere, such as GRN and slip PDFs, the stock ledger chain and supplier price visibility.

| Area | Checks (label numbers) | Result |
|---|---|---|
| Access | 01 dashboard 9 cards; 02 Inside Sales / Sales Engineer / Accounts / Service Engineer refused (403); 49 direct API refused | Pass |
| Production requests | 04 material request approved from stock; 26 reservation 100/20/80; 27 partial issue 5 (15 pending); 28 complete issue | Pass |
| Purchase requests | 08 fulfilled from stock, no PR; 09 shortage only (20 needed, 12 available, buy 8); 10 duplicate refused unless confirmed with reason; 11 approved by another person; 12 self-approval / no right / Sales Engineer refused | Pass |
| Purchase orders | 13 PO from PR; 14 server totals 800 + 144 = 944; 15 PDF only after approval; 16 amendment needs a reason, goes back for approval, keeps both versions; approval alone cannot receive goods | Pass |
| Goods receipt | 18 partial 4 of 8; 22 same receipt twice recorded once; 19 damaged goods never enter stock; 34 supplier return; 20 inspection hold; 21 release after inspection; 17 full receipt; GRN PDF; 23 excess refused / within tolerance waits for approver | Pass |
| Finance | 38 Accounts told and records the supplier invoice against PO and GRN; 39 Purchase refused invoices and payments | Pass |
| Service / AMC spares | 05 request with ticket and machine; 06 active AMC shown; 26b reservation; 31 issue, dispatch, receipt confirmed once; ticket not closed by the issue; slip PDF | Pass |
| Stock safety | 24 low-stock notice; 25 out-of-stock notice; 29 no negative stock; 30 two people issuing the last units at once, one refused; ledger chain matches every balance | Pass |
| Dealer | 07 dealer request matched by part number, no prices; 32 dispatch only after approval with courier | Pass |
| Returns / adjustments / transfers | 33 unused material returned; 35 adjustment needs a second approver; 36 transfer sent and received (second receive refused); 37 in-transit counted once | Pass |
| Dashboard = records | 03 cards equal lists; overdue delivery card | Pass |
| Reports / export | 40 reports equal the records; 41 export needs the Export right and is audited | Pass |
| Notifications | 42 grouped, linked to the record; 43 the hourly sweep sends each notice once | Pass |
| Super Admin | 47 only the Super Admin changes rules, out-of-range refused; 48 reason required, old and new values audited | Pass |
| Privacy | supplier prices visible to Purchase and the Super Admin only | Pass |
| Persistence | 50 requests, orders, stock and reservations survive a server restart | Pass |

### Browser checks: `test/purchase-panel-v2-browser.test.js` (42/42 PASS)

This suite drives real Chrome against the isolated server. It checks:

- **Sign-in and dashboard:** sign-in lands on the dashboard with 9 cards.
- **Sidebar:** exactly the 10 items, in order, with the brief's labels.
- **Dashboard figures:** they come from the records (1 open PO, 2 low stock, 2 awaiting approval, 2 pending spares, 2 pending issues), and the Low stock card opens exactly those 2 items.
- **Purchase Requests:** the list, the detail screen, Back, and the new-request form, which raises only the shortage.
- **Purchase Orders:** the list and the detail with GST totals (5,400 + 972 = 6,372), plus the Suppliers tab.
- **GRN:** goods received through the form go into stock (2 → 6), and the damaged part is listed for return.
- **Inventory:** all 5 tabs, an in-transit transfer received, and the item detail screen.
- **Spare Parts:** spare parts and spare requests (Service and Dealer), including "Raise PR for shortage" and the dealer Dispatch button.
- **Issue / Dispatch:** issues, and the Waiting tab showing 15 pending.
- **Reports:** 22 report kinds with a download link.
- **Notifications:** grouped, and a notice opens its record.
- **Attendance:** opens.
- **Page widths:** 16 screens at 1280, 1366, 1440, 1600 and 1920 px fit without sideways page scrolling.
- **`/purchasing`:** a Purchase user lands on the panel. An Inside Sales user stays in their own panel, is told why, and the API refuses them.
- **Super Admin:** the Control Centre has the Purchase pages, and the panel opens with its 9-section strip.
- **Errors:** no console errors, uncaught exceptions or failed API calls in any group.

## 2. Regression runs

| Run | Suite | Result |
|---|---|---|
| pur-reg1 | stores-phase2-verification | 27/27 |
| pur-reg1 | material-requests-verification | 41/41 |
| pur-reg1 | spares-pricing-safety-verification | 25/25 |
| pur-reg1 | amc-spares-requests-verification | 12/12 |
| pur-reg1 | amc-spares-verification | 11/11 |
| pur-reg1 | finance-panel-verification | 62/62 |
| pur-reg1 | production-phase1-verification | 42/42 |
| pur-reg1 | production-dispatch-verification | OK |
| pur-reg1 | spare-discounts-verification | 14/14 |
| pur-reg1 | purchase-panel-v2-verification | 55/55 |
| pur-reg2 | admin-control-centre-verification | 27/27 |
| pur-reg2 | dealer-admin-browser | 14/14 |
| pur-reg2 | sprint1-security-rbac-verification | 40/40 |
| pur-reg2 | super-admin-2-1-browser | 20/20 |
| pur-reg2 | three-panel-backend-verification | 62/62 |
| pur-reg2 | three-panel-browser | 72/72 |
| pur-reg2 | finance, material requests, stores, amc-spares-requests, purchase v2 server (repeat) | all pass |
| pur-reg3 | production-panel-browser | 35/35 |
| pur-reg3 | purchase-panel-browser (old suite) | 34/34 |
| pur-reg3 | sa-console-verification | 48/48 |
| pur-reg4 | purchase-panel-v2-browser | **42/42** |
| pur-reg4 | three-panel-browser | 72/72 |
| pur-reg5 | purchase-panel-browser (old suite, run alone) | 34/34 |
| pur-reg5 | enquiry-desk-browser | 27/27 |

### Failures seen along the way, and what was done

| Run | Failure | Cause | Action |
|---|---|---|---|
| pur-reg2 | production-panel-browser 34/35 | Page load timed out with several browsers running at once | Re-run in pur-reg3: 35/35 |
| pur-reg2 | purchase-panel-browser 33/34 | The old suite expected the old Purchase menu | Test updated to the new 10-item menu (dated comment); 34/34 |
| pur-reg2 | sa-console-verification 47/48 | It counted 6 built panels; 2.13 is now the 7th | Test count updated (dated comment); 48/48 |
| pur-reg2 / pur-reg3 | purchase-panel-v2-browser 41/42 | On a slow start the app's own landing replaced the Purchase dashboard | Panel fix (re-opens the dashboard until the user first acts); 42/42 in pur-reg4 |
| pur-reg4 | purchase-panel-browser 20/21 (stopped early) | "Timed out waiting for CRM loaded" with 3 browsers at once; no Purchase check failed | Re-run alone in pur-reg5: 34/34 |

### Suites not run

These were not run, by standing rule, because they write to the dev database:

- phase1
- phase3
- phase2-service-lifecycle

## 3. How to re-run

From the repo folder:

```
node test/purchase-panel-v2-verification.js
node test/purchase-panel-v2-browser.test.js
```

Set `QA_SHOT_DIR` to a folder to save the screenshots. The browser suite needs Chrome installed. Both suites start their own isolated server and database.
