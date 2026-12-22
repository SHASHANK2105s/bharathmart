# Purchase / Stores / Spare Parts — employee guide (Panel 2.13)

For new Purchase & Stores staff of the TECHNOPAC CRM. Pictures and recordings use fictional demo data only.

## What this panel is for

Goal: the right material is in the right store when Production, Service or a Dealer needs it.

- **Purchase requests:** Buy only the shortage, with a reason and an approver.
- **Purchase orders:** Supplier, terms, GST and PDF from the server.
- **Receive goods (GRN):** Accepted goods enter stock; damage stays due.
- **Keep stock right:** Movements, transfers, adjustments, returns.
- **Issue & dispatch:** To Production, Service, AMC and Dealers.

**Purchase & Stores never…** approve their own request or adjustment, see sales prices or customer payments, or change stock without a record. Every stock change leaves a movement with who, when and why.

## Your day

1. **Punch in** — Attendance
2. **Check the Dashboard** — Actions needed
3. **Receive deliveries** — GRN
4. **Issue materials** — Issue / Dispatch
5. **Raise / approve requests** — Purchase Requests
6. **Check low stock** — Inventory
7. **Punch out** — Attendance

Meanwhile the CRM recalculates stock after every receipt and issue, flags low stock and overdue deliveries, and tells approvers what is waiting.

## What you do by hand

1. **Raise purchase requests.** Choose item and quantity; the shortage is shown.
2. **Approve (second person).** Requests, POs and stock adjustments.
3. **Create and send POs.** Supplier, terms; PDF once approved.
4. **Receive goods.** Received, accepted, damaged, batch, store.
5. **Issue and dispatch.** Part issue to Production; courier and tracking for Service and Dealers.
6. **Keep stock right.** Transfers, adjustments with reasons, returns.

## What the CRM does for you

- Calculates stock, reserved and available
- Flags low and out-of-stock items
- Warns about duplicate requests
- Calculates PO totals and GST
- Adds accepted goods to stock on receipt
- Reduces stock on every issue
- Bell notices: approvals, receipts, requests
- Reminders for overdue deliveries
- Stock history for every movement
- 22 reports from the same records

## Screens

### Screen 1 — Dashboard

Picture: `screenshots/01-dashboard.png`
1. Shortcuts: new request, receive goods, issue material, transfer
2. 9 live count cards: click one to open that list
3. Low stock: at or below the reorder level
4. Spare requests from Service, AMC and Dealers
5. Actions needed from you
6. Critical stock list

### Screen 2 — Purchase Requests and the new-request form

Picture: `screenshots/02-purchase-requests.png`
1. Tabs: draft, pending approval, approved, converted to PO
2. New purchase request
3. Open a request: items, stock, history, documents

Picture: `screenshots/03-new-purchase-request.png`
1. Who needs it: Production, Service, Stores or reorder
2. Choose the item: the CRM shows stock, reserved and available
3. Quantity (duplicates are warned)
4. Tick to send for approval now

### Screens 3 & 4 — Purchase Orders and Goods Receipt (GRN)

Picture: `screenshots/04-purchase-orders.png`
1. Suppliers tab: add and edit suppliers
2. PO counts: approved, part received, overdue
3. Receive goods against the PO
4. PO PDF (approved POs only)

Picture: `screenshots/05-grn.png`
1. Deliveries still awaited
2. Short, damaged or excess: return, replace or credit note
3. Open a goods receipt

### Screen 5 — Inventory / Stock

Picture: `screenshots/06-inventory.png`
1. Stock history, adjustments, transfers, returns
2. Low stock filter
3. Transfer between stores
4. Adjust stock (needs a second person to approve)
5. Raise a purchase request for a low item

Tip: Stock columns: opening, received, issued, reserved, available, store.

### Screens 6 & 7 — Spare Parts and Issue / Dispatch

Picture: `screenshots/07-spare-parts.png`
1. Spare requests from Service, AMC and Dealers
2. Low stock spare parts
3. What to reorder

Picture: `screenshots/08-issue-dispatch.png`
1. Waiting to issue (part issue allowed for Production)
2. Filter: Production, Service, AMC, Dealer, transfers
3. Add courier and tracking
4. Issue slip PDF

### Screens 8–10 — Reports, Notifications, Attendance

Picture: `screenshots/09-reports.png`

Picture: `screenshots/10-notifications.png`

Picture: `screenshots/11-attendance.png`

## Recordings (captioned, no sound)

- **New purchase request with stock check** — `recordings/PUR-REC-01_New_purchase_request_with_stock_check.mp4` (39 s)
- **Receive goods against a PO (GRN)** — `recordings/PUR-REC-02_Receive_goods_GRN.mp4` (40 s)
- **Issue material to Production (part issue)** — `recordings/PUR-REC-03_Issue_material_to_Production.mp4` (31 s)

## Who to ask

- Business rules (limits, approvals, timings): **Super Admin**.
- Login, access or system problems: **IT Administrator** (the ? button in the header).
