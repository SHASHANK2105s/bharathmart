# Production panel: manual testing guide

For whoever tests the Production / Project Team panel by hand. Every step uses made-up data on a throw-away preview database. Nothing reaches a real customer, supplier or the live CRM.

## 1. Start the preview

```
node scripts/production-preview.js
```

- Wait for `PREVIEW READY http://localhost:5072/production`.
- Open that address in a browser.
- Press Ctrl+C to stop the preview. Its temporary database is deleted when it stops.

The preview runs on its own port (5072). It does not touch the CRM on ports 4000 or 5000, and it does not use the live database.

**Sign-in accounts** (preview only). The password is the `PASS` value in `scripts/production-preview.js` and works only in the preview database.

| Account | Role in the test |
|---|---|
| production.preview@technopac.test | Production manager: sees everything, approves, exports |
| quality.preview@technopac.test | Quality lead: inspections, tests, approvals |
| fitter.preview@technopac.test | Fitter: has job cards assigned |
| electrician.preview@technopac.test | Electrician: approved leave in 4–6 days |
| stores.preview@technopac.test | Stores: the other side of Material Requests (Purchase panel) |
| accounts.preview@technopac.test | Accounts: dispatch clearance |
| sa.preview@technopac.test | Super Admin: Control Centre → Panels → 2.12 Production |

**Made-up orders in the preview**

| Order | State |
|---|---|
| ORD-P101 | Completed, packed, waiting for Accounts clearance |
| ORD-P102 | 2 machines, in production, job cards running |
| ORD-P103 | BOM approved, material request: 12 issued from stock, 8 sent to Purchase; one card waiting for materials |
| ORD-P104 | Late; final inspection failed; rework card open |
| ORD-P105 | Waiting for release (only one approval done) |
| ORD-P106 | Blocking issue on electrical work |
| ORD-P107 | Dispatched and handed over to Service |

## 2. Checks

Each check gives what to do, then what you should see.

### Dashboard (as production.preview)

1. **Do:** Sign in.
   **Expect:** 10 cards and the 11-item sidebar. Figures: 7 total, 1 waiting for release, 4 in production, 2 completed.
2. **Do:** Click **Waiting for release**.
   **Expect:** Production Orders opens with only ORD-P105.
3. **Do:** Read the line under the cards.
   **Expect:** It says the four indicator cards can overlap. The status summary counts each order once.
4. **Do:** Look anywhere on the panel.
   **Expect:** No price, order value or payment term.

### Production order (ORD-P102)

1. **Do:** Open ORD-P102 and go through all 9 tabs.
   **Expect:** Each tab shows its own records.
2. **Do:** On Overview, try **Submit for completion**.
   **Expect:** Refused, with the list of what is missing: stages, inspection, test, and "2 of 2 machines not completed".
3. **Do:** Enter a serial for machine 2. Then change the serial of machine 1 (TPX-2026-0102A).
   **Expect:** A new serial saves at once; changing an existing one needs a reason.

### Job cards (as fitter.preview)

1. **Do:** Open Job Cards, then **Frame - machine 2**.
   **Expect:** **Start work** is offered.
2. **Do:** Click Start.
   **Expect:** Status In progress. Pause, Report shortage, Report blocking problem and Submit are now offered.
3. **Do:** Click Pause without a reason.
   **Expect:** Refused. With a reason: Paused.
4. **Do:** Click Submit.
   **Expect:** The card waits for verification. It never completes on its own by date.

### Verification (as production.preview)

1. **Do:** Job Cards → **To verify** → open the card.
   **Expect:** **Verify** or **Send back** (send back needs a reason).

### Material Requests (ORD-P103)

1. **Do:** Open the request.
   **Expect:** 12 issued from stock and 8 waiting for Purchase. There is no stock edit button anywhere in the Production panel.
2. **Do:** Change a quantity.
   **Expect:** The change goes to Stores for approval.

### Quality (ORD-P104, as quality.preview)

1. **Do:** Open Quality & testing.
   **Expect:** The failed inspection with its corrective action.
2. **Do:** Record a reinspection.
   **Expect:** The new inspection replaces the failed one.
3. **Do:** Sign in as fitter.preview and try to record an inspection on ORD-P104 (the fitter built its auger assembly).
   **Expect:** Refused: the person who built the machine cannot inspect it.

### Blocking issue (ORD-P106)

1. **Do:** Try to start electrical work on ORD-P106.
   **Expect:** Refused while the blocking issue is open.
2. **Do:** Resolve the issue, then try again.
   **Expect:** Work can start.

### Dispatch (ORD-P101)

1. **Do:** Open Dispatch & handover as production.preview.
   **Expect:** "Awaiting commercial clearance". Production has no button to clear payment.
2. **Do:** Sign in as accounts.preview and clear the order via the API: `POST /api/orders/ORD-P101/dispatch-clearance` with `{"decision":"clear","note":"..."}`.
   **Expect:** The state moves to Ready for dispatch. The Accounts screen button is still to be added (completion report §7).

### Handover (ORD-P107)

1. **Do:** Open Dispatch & handover.
   **Expect:** Dispatched and handed over. A second handover is refused. The handover pack lists the machine and its serial.

### Reports

1. **Do:** Open Reports.
   **Expect:** 16 reports. Each shows a table. **Download Excel (CSV)** works for accounts with the Export right.

### Other screens

1. **Do:** Open Notifications.
   **Expect:** Tabs for all, unread, action required, approvals, reminders and updates. A notice opens its record.
2. **Do:** Open Attendance.
   **Expect:** The central attendance screen.

### `/production` address

1. **Do:** Sign in at `/production` as a non-Production account. The preview has none; use the browser test, or the live CRM after release.
   **Expect:** Signed out, with a message showing that account's own address.

### Super Admin (sa.preview)

1. **Do:** Control Centre → Panels → **2.12 Production**.
   **Expect:** 7 pages.
2. **Do:** Change a rule without a reason.
   **Expect:** Refused. With a reason, it is saved and shown under Activity.
3. **Do:** Click **Open panel**.
   **Expect:** The panel opens with a section strip.

## 3. Widths

At 1280, 1366, 1440, 1600 and 1920 wide:

- No page should scroll sideways.
- Wide tables scroll inside their own box.
