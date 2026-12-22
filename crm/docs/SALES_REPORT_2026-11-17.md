# Sales report: one sheet for the owner (17 Nov 2026)

## 1. What the owner asked for

1. **Conversion:** no percentage ("no need to do that division"). Show the **total conversions done till now** as a number.
2. **Not interested:** one report listing every "not interested" enquiry **with the reason the salesman gave** (for example "already took a machine from another company").
3. **Excel-like:** everything in one place, **clickable**, the way an Excel workbook works.
4. **Also wanted, from the 16 Nov discussion:**
   - state-wise figures;
   - total payment received;
   - pending follow-ups;
   - enquiries where the customer did not answer 3 times in a row.

## 2. Product decisions (and why)

| Decision | Why |
|---|---|
| **Conversion = number of orders confirmed** (no % anywhere in this report). The same definition of a sale is used across the CRM. | Owner's instruction. A count cannot be misread, and the old state-wise % (won ÷ closed) gave 100% to a state with 2 wins and nothing closed. |
| **Payment received = payments recorded in Accounts** (the same source as the dashboard and the Accounts screen) | Every screen shows the same rupee figure |
| **Follow-up pending = the enquiry's next call is due today or is already late.** Shows days late. | Matches the dashboard's call-backs. A call-back booked for later is not "pending". |
| **No answer 3+ = the last 3 or more calls in a row were not answered** (RNR, busy / call cut, switched off, not reachable), counted from the call history | The count resets as soon as the customer picks up, so one bad day does not flag a live customer. Only open enquiries are listed. |
| **Not interested & lost** lists every lost enquiry with: outcome, reason given, the salesman's remarks, state and salesman | **Reason** is the one the salesman chose on the Log call card (e.g. "Bought from another supplier"). **Remarks** are what he typed. If he gave no reason, the outcome itself is used ("Wrong number", "Could not reach the customer"). The "Not interested" figure counts *Not interested* and *Already bought elsewhere*. |
| **Period: Till now (default), This month, Today** | "Till now" is the owner's view. Follow-ups and no-answer are right-now lists, so they ignore the period. |
| **Who sees it** | <ul><li>Super Admin and management: each sees their own scope, so a State Head sees only their state.</li><li>Sales Engineer, Accounts and the IT Administrator: refused.</li></ul> |

## 3. What was built

### Screen: Super Admin → Overview → Sales report

The screen works like a workbook:

- **Six clickable totals on top:**
  - Total conversions (with order value);
  - Payment received;
  - Follow-ups pending (with how many are late);
  - No answer 3+ times;
  - Not interested;
  - New enquiries.
- **The sheet:**
  - a grid with row numbers and sortable column headers;
  - search;
  - State and Salesman filters, with the active filters shown as chips you can remove.
- **Sheet tabs at the bottom, as in Excel:** By state, By salesman, Conversions, Payments received, Pending follow-ups, No answer 3+, Not interested & lost.
- **Click-through:**
  - every number in *By state* or *By salesman* opens that list, filtered to that state or salesman;
  - every row opens the enquiry.
- **On the Not interested sheet:** a "Reasons given" bar counts each reason, and clicking a reason filters the list.
- **Download Excel** gives one workbook with the same 8 sheets:
  - the Summary links to each sheet;
  - every number on *By state* and *By salesman* links to its list;
  - every list has a "← Summary" link back, plus Excel filter buttons on the header row;
  - rupee amounts use Indian grouping (3,46,37,000).

### API

- `GET /api/reports/sales-sheet?period=all|today|month`
- `GET /api/reports/sales-sheet.xlsx?period=…`

Both are built by one service (`services/sales-sheet.js`), so the screen and the Excel file always agree. The summaries are built from the lists, so every total equals its list.

## 4. Task breakdown (as assigned and done)

| # | Task | Done | Check |
|---|---|---|---|
| T1 | Data service: conversions, payments, follow-ups, no-answer runs, lost with reasons; by state and salesman | ✅ | Test 1–10 |
| T2 | API for the screen and the Excel workbook; scope and access rules | ✅ | Test 13–15, 19 |
| T3 | Workbook-style screen: totals, grid, filters, sheet tabs, click-through, Excel download | ✅ | Screenshots; click-through checked |
| T4 | Menu: Super Admin → Overview → Sales report | ✅ | Screenshot |
| T5 | Automated test with exact expected numbers on a known dataset (`npm run test:sales-sheet`) | ✅ | **19/19** |
| T6 | Check on a copy of the real data, plus the regression suites | ✅ | See §5 |

## 5. Verification

### Known dataset (automated, `test/sales-sheet-verification.js`, 19 checks)

| Check | Expected and confirmed |
|---|---|
| Conversions | 1 confirmed order counted; an unconfirmed order is not; no percentage anywhere |
| Payment received | 70,000 till now; 50,000 this month and today |
| Follow-ups | Only the follow-up due 2 days ago is pending; a call-back in 2 days is not |
| No answer | RNR → busy → switched off is listed. RNR, RNR, *connected*, RNR (reset) is not. A closed enquiry is not. |
| Not interested | Shows "Bought from another supplier" and the remarks "Took a machine from XYZ last week". A wrong-number loss shows "Wrong number". |
| Totals | State totals and salesman totals both equal the overall totals |
| Scope | A Karnataka State Head sees only Karnataka; Sales Engineer, Accounts and IT Admin get 403 |
| Excel | 8 sheets; the Summary values are correct; the links open the right sheets; the Not interested sheet has reason and remarks |

### On a copy of the dev data (dev data not touched)

| Figure | Screen and Excel agree | Matches |
|---|---|---|
| Total conversions | 22 | The dashboard's "orders confirmed" (22) |
| Payment received | ₹19,37,000 | — |
| Follow-ups pending | 28 (28 late) | — |
| No answer 3+ | 0 | — |
| Not interested | 3 | — |
| All lost | 6 | — |
| New enquiries | 189 | The dashboard (189) |

The Excel file has 245 working internal links. Clicking Karnataka's "22" opened Conversions filtered to Karnataka, with 22 rows.

## 6. Still open (not in this change)

- **The automatic no-answer ladder.** After 3 tries the CRM should WhatsApp the customer and hand the enquiry to another salesman. Today the report **shows** these enquiries, but nothing happens automatically from the Log call card. The owner should decide the rule first: what happens after 3 tries, and when to close.
- **Lost reasons editable by the Super Admin in Settings.** The list is fixed today: Price too high / Bought from another supplier / No requirement now / Budget not approved / Other.
- **Adding this report to the 9 am daily summary.**
