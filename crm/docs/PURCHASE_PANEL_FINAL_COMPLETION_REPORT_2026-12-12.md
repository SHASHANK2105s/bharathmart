# Purchase / Stores / Spare Parts (panel 2.13): final completion report

- **Date:** 12 Dec 2026
- **Brief:** "Complete Purchase / Stores / Spare Parts Panel Implementation"
- **Status:** built and tested locally on an isolated test server with made-up data. **Not committed, pushed or deployed.** Not declared production-ready (see section 7).

Related documents:

- Manual testing guide: `docs/PURCHASE_PANEL_MANUAL_TEST_GUIDE_2026-12-12.md`
- Automated test evidence: `docs/PURCHASE_PANEL_TEST_EVIDENCE_2026-12-12.md`
- Super Admin configuration: `docs/PURCHASE_PANEL_SUPER_ADMIN_CONFIGURATION_2026-12-12.md`
- IT monitoring: `docs/it-admin/PURCHASE_STORES_MONITORING_REQUIREMENTS_2026-12-12.md`
- Screenshots and logs: `docs/evidence/purchase-panel-2026-12-12/`

## 1. What Purchase and Stores staff see now

After sign-in, a Purchase / Stores user lands on the **Purchase & Stores dashboard**. The navy sidebar has the brief's 10 items, in this order:

Dashboard · Purchase Requests · Purchase Orders · GRN / Goods Receipt · Inventory / Stock · Spare Parts · Issue / Dispatch · Reports & Analytics · Notifications · Attendance

Some sections have tabs:

- **Purchase Orders:** Suppliers.
- **Inventory / Stock:** stock, movements, adjustments, transfers and returns.
- **GRN:** receipts, awaiting receipt and discrepancies.
- **Spare Parts:** parts and requests.
- **Issue / Dispatch:** issued items and items waiting to be issued.

The dashboard has 9 cards. Each card is a count of real records, and clicking it opens the matching list:

1. Pending PRs
2. Awaiting approval
3. Open POs
4. Pending GRN
5. Low stock
6. Out of stock
7. Pending issues
8. Pending spare requests
9. Overdue supplier deliveries

Below the cards are:

- PR and PO status charts
- inventory by category
- deliveries due
- recent receipts and issues

The look is the shared navy panel style. There are no emojis and no sample or made-up figures. Every button calls a real server action.

**The `/purchasing` address (brief §3).**

- Purchase / Stores users open the panel.
- Any other user stays in their own panel and sees a short message explaining why.
- The server also refuses the Purchase API with 403 for other roles.
- Sign-in rules are unchanged.

## 2. Existing functionality reused (no duplicates)

The panel adds screens and a thin `/v2` service layer on top of what was already built. No second stock ledger, purchase-order table or approval engine was added.

| Existing piece | Reused for |
|---|---|
| `services/purchase-panel.js` + `routes/purchase-panel.js` | Purchase requests, purchase orders, vendors, receipts, inspection, issue to job, spare dispatch, documents |
| `services/stores-plan.js` | Store locations, stock adjustments (approval by a second person), transfers, discrepancies, supplier returns, vendor bills |
| `services/inventory.js` | Stock ledger, reserved quantities, low-stock and out-of-stock levels |
| `services/approval-policy.js` + ops-rules `purchase_po_limit` | Who approves PRs and POs (central mode or approver rights, plus the PO limit) |
| Material requests (`/material-requests`) | Production material requests, issued from the Waiting tab |
| Spare part requests (`routes/spares.js`), dealer requests | Service, AMC and dealer spare requests |
| Attendance screen | The Attendance sidebar item |
| Super Admin Control Centre (`sa-console`) | The panel 2.13 administration pages |
| Shared panel kit (`three-panel-ui.js`) | Sidebar, tabs, tables, filters and pager, now shared through `window.tpKit` |

## 3. Changes made

### New files

- `services/purchase-panel-v2.js`: dashboard, lists with filters, details, receipts with duplicate protection, excess handling, transfers in transit, spare and dealer dispatch, dispatch confirmation, 22 reports, notifications, PDFs, hourly sweep and Super Admin rules.
- `public/js/pur-panel-ui.js`: the 9 panel sections plus Attendance, forms, detail screens and the `/purchasing` landing.
- `public/css/pur-panel.css`: scoped to the panel.
- `test/purchase-panel-v2-verification.js`: 55 server checks.
- `test/purchase-panel-v2-browser.test.js`: 42 browser checks.

### Edited files

- `routes/purchase-panel.js`: `/v2/*` routes. Exports need the Export right.
- `server.js`: the hourly sweep `purchase_panel`.
- `services/inventory.js`: approved spare requests now count as reserved stock.
- `services/stores-plan.js`: a guard so excess goods cannot be accepted twice.
- `services/sa-console.js` and `public/js/sa-console-ui.js`: Control Centre pages for 2.13.
- `public/js/sh-nav-ui.js`: the Purchase sidebar.
- `public/js/three-panel-ui.js`: exposes `window.tpKit`.
- `public/index.html`: the view, the stylesheet and script, and version bumps.

### Database

Mostly new columns, plus two small tables that had no existing home.

New columns:

- `goods_receipts.client_key`: stops the same receipt being recorded twice.
- `purchase_requests.priority`
- `purchase_orders.revision`
- `stock_transfers.status`, `received_by`, `received_at`

New tables:

- `stores_dispatches`: dispatch details and the receipt confirmation for each issue.
- `purchase_order_amendments`: the old and new terms of each PO amendment, with the reason.

All of these are created on start-up with "add if missing". The live database file `db/technopac.db` was not written to.

### Existing bugs fixed

- **Repeated goods receipt.** A receipt that was sent twice and had a reference number was recorded twice, and the stock went up twice. It is now recorded once (test 22).
- **Spare dispatch after issue.** This returned "not found" because of a reference-type name mismatch (`spare_request` vs `spare_part_request`). Both names are now accepted.
- **Reserved stock.** Approved spare requests now reserve stock, so "available" is correct (test 26b).

## 4. Compliance matrix

Classes follow brief §30:

- **IT** = Implemented and tested
- **INT** = Implemented but not tested
- **P** = Partially implemented
- **BP** = Blocked by another panel
- **BD** = Blocked by real business data or external configuration

| Original requirement | Existing functionality | Changes implemented | Class | Test result | Evidence | Remaining dependency |
|---|---|---|---|---|---|---|
| §3 `/purchasing` routing, others denied, auth not weakened | `/purchasing` showed the generic app | Purchase staff land on the panel; others stay in their own panel with a message; API 403 | IT | Pass | browser "/purchasing" ×2; server test 02, 49 | — |
| §4 10-item sidebar, Suppliers and stock tabs inside sections | Old Purchase menu | `PUR_MENU`, tabs per section | IT | Pass | browser sidebar order + labels | — |
| §5 navy look, no emojis, no fake data, no dead buttons | Mixed legacy screens | Shared navy kit; all figures from records; every button wired | IT | Pass | 16 screens × 5 widths; no console or API errors | — |
| §6 Dashboard: 9 cards = records, charts, drill-down | Legacy tiles | New dashboard; cards open filtered lists | IT | Pass | server test 01, 03; browser figures + Low stock drill-down | — |
| §7 Purchase requests: stock check, shortage only, duplicates, approval, no self-approval | PR create/approve existed | Live stock check, "Use shortage", duplicate refused unless confirmed with a reason, detail with history and documents | IT | Pass | server test 08–12; browser PR form | — |
| §8 Purchase orders: from PR, server totals with GST, PDF after approval, amendment with reason and re-approval | PO flow existed | Detail, amendment with revision, PDF gated on approval | IT | Pass | server test 13–16; browser GST 6,372 | Real supplier sending: BD (no real e-mail in testing) |
| §8 Suppliers as a tab (list, add, edit, performance) | Vendors API | Suppliers tab; performance report | IT | Pass | browser Suppliers tab; server test 40 | — |
| §9 GRN: full, partial, damaged, inspection, duplicate, excess | Receive/inspect existed (duplicate bug) | Receive form, duplicate protection, excess within tolerance waits for an approver, discrepancies tab, GRN PDF | IT | Pass | server test 17–23; browser receive 2→6 | — |
| §10 Inventory: opening/received/issued/reserved/available, movements, adjustments, transfers, returns | Ledger + stores-plan | Stock table, tabs, item detail with store balances | IT | Pass | server test 24–26, 33, 35–37; browser tabs | — |
| §10 Adjustment needs a second approver | stores-plan | Reused | IT | Pass | server test 35 | — |
| §10 Transfers in transit counted once | Instant transfer only | In-transit send then receive (rule can be switched off) | IT | Pass | server test 36–37; browser receive transfer | — |
| §11 Spare parts: list, fast / slow moving | Spares list | Spare Parts section with tabs | IT | Pass | browser spares | — |
| §12 Service spare requests with ticket, machine and AMC | Spare requests existed | Requests tab shows ticket, machine, order and active AMC; reservation | IT | Pass | server test 05, 06, 26b | — |
| §13 Production material requests | Material requests | Waiting tab; partial and full issue | IT | Pass | server test 04, 27, 28; browser 15 pending | — |
| §13 Production material returns | MR return in MR screen | Shown in the Inventory returns tab; inspection stays in the MR screen | P | Pass (return accepted, test 33) | — | Return inspection is not repeated inside this panel |
| §14 Issue / Dispatch: dispatch details, confirmation of receipt, slip PDF | Issue existed; no dispatch details | Dispatch details, receipt confirmed once, slip PDF | IT | Pass | server test 31; browser issues | — |
| §14 Partial dispatch of spare requests | — | Spare requests dispatch the full approved quantity only | P | — | — | Partial dispatch exists for material-request lines only |
| §15 Dealer spare requests, no prices, dispatch after approval | Dealer requests | Matched by part number, dispatch with courier, no prices shown | IT | Pass | server test 07, 32; browser dispatch button | — |
| §16 No negative stock; concurrent issue safe | Ledger checks | Kept and tested | IT | Pass | server test 29, 30; ledger chain check | — |
| §17 Reports & Analytics from the records, export right, audited | Stores reports | 22 report kinds; CSV export needs the Export right and is audited | IT | Pass | server test 40, 41; browser 22 kinds | — |
| §18 Notifications grouped, linked to record, no duplicates | Bell notices | Grouped tabs, Open link, mark read; hourly sweep sends each notice once | IT | Pass | server test 42, 43; browser opens record | — |
| §19 Finance integration: GRN ready → Accounts; Purchase cannot pay | Vendor bills (stores-plan) | Reused; Accounts told; Purchase refused | IT | Pass | server test 38, 39 | Real Tally / bank link: BD |
| §19 Production, Service, AMC and Dealer integration | Existing panels | Requests arrive in Stores with their links | IT | Pass | server test 04–07 | — |
| §19 AMC coverage check | AMC table | Active contract shown on the request | IT | Pass | server test 06 | — |
| Attendance item | Central attendance | Linked | IT | Pass | browser Attendance | — |
| §20 Super Admin pages: overview, approval rules, inventory rules, stores, reminders, access, audit | Control Centre (other panels) | 2.13 pages; reason required; old and new values audited | IT | Pass | server test 47, 48; browser SA pages | — |
| §20 Removing a store location | Locations list | Saved with a reason | P | Pass (save) | — | Removing a store does not check or move its stock; move the stock first (shown on the page) |
| §21 IT monitoring requirements | — | Document written | IT | — | `docs/it-admin/PURCHASE_STORES_MONITORING_REQUIREMENTS_2026-12-12.md` | IT Admin panel must build the views |
| §22–23 Security and backend enforcement | Role guards | Every v2 route checks panel access and edit right on the server; supplier prices limited to Purchase and Super Admin | IT | Pass | server test 02, 12, 39, 49; prices check | — |
| §24 Performance | — | Lists are paged (15 per page by default, at most 100) and filtered on the server | INT | Not load-tested | — | Load test with real volumes |
| §25 test list | — | 55 server + 42 browser checks + regression | IT | Pass | Test evidence document | — |
| §26 Screenshots of 16 screens at 1280, 1366, 1440, 1600, 1920 | — | 80 width screenshots + 21 detail screens + 3 Super Admin | IT | Pass | `docs/evidence/purchase-panel-2026-12-12/` | — |
| §27 documents | — | All written | IT | — | This folder | — |
| Real supplier e-mails / WhatsApp of POs | notify.js console fallback | Not sent during testing (brief §28) | BD | — | — | Real SMTP / WhatsApp credentials and owner approval |
| Real supplier and stock master data | Interim dev price list | Panel works on whatever is loaded | BD | — | — | Owner's real item master, opening stock and supplier list |

## 5. Screen checklist (brief §26)

The 16 screens checked at all 5 widths:

1. Dashboard
2. Purchase requests
3. Purchase orders
4. Suppliers
5. GRN
6. GRN awaiting
7. Inventory
8. Movements
9. Adjustments
10. Transfers
11. Spares
12. Spare requests
13. Issues
14. Issues waiting
15. Reports
16. Notifications

Every one fits without sideways page scrolling. Wide tables scroll inside their own box. The files are in `docs/evidence/purchase-panel-2026-12-12/widths/` (`w<width>-<screen>.png`).

The detail screens (PR detail, new PR form, PO detail, receive form, GRN detail, inventory tabs, attendance) are in `screens/`. The Super Admin pages are in `super-admin/`.

## 6. Defects found during testing and fixed

| Defect | Fix |
|---|---|
| A repeated goods receipt with a reference increased stock twice | `client_key` duplicate check |
| AMC contract not found on spare requests (number vs date-text comparison) | Compares times as numbers |
| Spare dispatch after issue returned "not found" | Accepts both reference-type names |
| Inventory kept the filter from a dashboard card when opened from the sidebar | The sidebar opens the section with its filters reset |
| Dashboard tables cramped at 1366; receive form misaligned; 16-column stock table too wide at 1280 | Layout rows fixed; code and unit moved under the item name |
| Super Admin overview said "only the Super Admin approves" when the setting was otherwise | Shows the real approval mode |
| On a slow start the app's own landing could replace the Purchase dashboard | The panel re-opens the dashboard until the user first clicks or types |

## 7. Not production-ready yet: remaining dependencies

1. The owner's review of the screens and rules.
2. Real item master, opening stock and supplier list. The dev data is interim.
3. SMTP / WhatsApp credentials. Until then, supplier messages are only logged, not sent.
4. A load test with real volumes.
5. **Known partial behaviour:**
   - Spare requests dispatch the full quantity only.
   - Production return inspection stays in the material-request screen.
   - Removing a store location does not check its stock.
6. The IT Admin panel views described in the monitoring document.
7. The owner's approval to commit. Nothing is committed, pushed or deployed.

As the brief says, work stops here. No other panel was started and no training PPT was prepared.
