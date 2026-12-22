# Purchase / Stores / Spare Parts panel: manual test guide

- **Date:** 12 Dec 2026
- **For:** the owner, or whoever checks the Purchase panel by hand before approving it

## Before you start

### Preview

The preview is at http://localhost:5071. It is a separate copy of the CRM with its own throw-away database and **fictional data only**.

- It does not touch the CRM on ports 4000 or 5000.
- E-mail and WhatsApp are switched off.

To start it again, run this from the repo folder:

```
node scripts/purchase-preview.js
```

It is the same setup as the browser test. Press Ctrl+C to stop it; its temporary database is then removed.

### Logins (fictional, preview only)

All logins use the password `PurPreview@2026`.

| Role | Login |
|---|---|
| Stores Officer | `stores.preview@technopac.test` |
| Purchase Head (second approver) | `purchasehead.preview@technopac.test` |
| Super Admin | `sa.preview@technopac.test` |
| Inside Sales (for the access test) | `insidesales.preview@technopac.test` |
| Production | `production.preview@technopac.test` |
| Service | `service.preview@technopac.test` |

### What the preview contains

- 4 items: bearing, sensor, steel sheet and heater.
  - The bearing and heater are low on stock.
- 2 suppliers.
- 1 purchase order (PO), issued and partly received, with one damaged part.
- 1 purchase request (PR) waiting for approval.
- 1 Production material request: 20 sheets, 5 issued, 15 waiting.
- 2 Service spare requests: one issued, one waiting.
- 1 Dealer spare request.
- 1 transfer to Rack B, in transit.
- 1 stock adjustment waiting for approval.

### Screen size

Use a desktop browser at least 1280 px wide.

## 1. Sign-in, sidebar and dashboard (Stores Officer)

1. **Sign in.** You land on **Purchase & Stores**. The left menu shows, in this order:
   - Dashboard
   - Purchase Requests
   - Purchase Orders
   - GRN / Goods Receipt
   - Inventory / Stock
   - Spare Parts
   - Issue / Dispatch
   - Reports & Analytics
   - Notifications
   - Attendance
2. **The 9 dashboard cards.** Each one shows a real count. Expected:
   - Open POs 1
   - Low stock 2
   - Out of stock 0
   - Awaiting approval 2
   - Pending spare requests 2
   - Pending issues 2
3. **Card drill-down.** Click **Low stock**. Inventory opens with just the 2 low items. Click **Inventory / Stock** in the menu and the full list returns.
4. **No sales information.** There is no sales price or customer payment anywhere.

## 2. Purchase requests

1. **Open a request.** Open **Purchase Requests** and click a request. You see the items, stock figures, history and documents. **Back** returns to the list.
2. **New request: stock check.** Click **New purchase request**. Choose *SS304 sheet 2 mm* and enter 200. The form shows stock, reserved, available and the shortage. Click **Use shortage**: only the shortage is requested.
3. **Duplicate warning.** Raise the same request again. You are warned that it is a duplicate. You can go ahead only by confirming with a reason.
4. **No self-approval.** You cannot approve your own request. Sign in as **Purchase Head** to approve it.

## 3. Purchase orders and suppliers

1. **Open the PO.** The totals are calculated by the server: 5,400 + 18% GST 972 = **6,372**.
2. **PDF.** The PO PDF opens only for an approved PO.
3. **Amendment.** **Amend** asks for a reason. The PO then goes back for approval, and the old and new terms are both kept.
4. **Suppliers tab.** The **Suppliers** tab lists suppliers, with add and edit.

## 4. Goods receipt (GRN)

1. **Receive goods.** On the PO, click **Receive**. Enter the quantity received, damaged and accepted. Only the accepted quantity enters stock.
2. **Double click.** Click Save twice quickly. The receipt is recorded once.
3. **Discrepancies.** The **Discrepancies** tab lists the damaged part, with options to return, replace or record a credit note.
4. **Inspection rule.** Sign in as the Super Admin and switch **Inspection required** on. Received goods then wait in **Awaiting**, outside stock, until inspected.

## 5. Inventory, transfers and adjustments

1. **Stock columns.** **Inventory / Stock** shows these columns:
   - opening
   - received
   - issued
   - reserved
   - available
   - store
2. **Tabs.** The other tabs are Movements, Adjustments, Transfers and Returns.
3. **Receive the transfer.** In **Transfers**, the move to Rack B is *In transit*. Click **Receive**. The stock is counted once throughout.
4. **Approve the adjustment.** The waiting adjustment cannot be approved by the person who raised it. Sign in as Purchase Head to approve it.
5. **Item detail.** Open an item to see its store balances, requests and movements.

## 6. Spare parts and issue / dispatch

1. **Spare requests.** **Spare Parts → Requests** lists:
   - the Service requests, with ticket and machine
   - the Dealer request, without prices
2. **Short request.** A request without enough stock offers **Raise PR for shortage**.
3. **Waiting tab.** **Issue / Dispatch → Waiting** shows the Production request with **15 still pending**. Issue 5: the pending figure becomes 10.
4. **Dispatch.** In **Issued**, add the dispatch details (courier and tracking), then **Confirm receipt**. Confirming a second time is refused. The issue slip opens as a PDF.
5. **Dealer request.** Dispatch the Dealer request with a courier. The dealer sees it as *Dispatched*.

## 7. Reports and notifications

1. **Reports.** **Reports & Analytics** offers 22 report kinds, all from the records. **Download CSV** works for Purchase; a user without the Export right is refused.
2. **Notifications.** Notifications are grouped by category. **Open** takes you to the record, and **Mark read** works.

## 8. Access

1. **Inside Sales.** Sign in as Inside Sales and go to `/purchasing`. You stay in your own panel and see a short message saying why.
2. **Purchase.** Sign in as Stores Officer and go to `/purchasing`. The Purchase panel opens.

## 9. Super Admin (Control Centre → Purchase / Stores 2.13)

1. **Pages.** The pages are:
   - Overview, which shows the rules in force, including the real approval mode
   - Approval rules
   - Inventory rules
   - Stores
   - Reminders
   - Access
   - Activity
2. **Reason required.** Each save asks for a reason. Leaving the reason empty is refused.
3. **Activity page.** It shows who changed what, with the old and new values and the reason.
4. **Open the panel.** **Open panel** shows the Purchase panel with its section strip.

## Known limits (do not report as defects)

- Spare requests are dispatched for the full quantity. Partial issue is only for Production material requests.
- Production returns are inspected in the material-request screen.
- Removing a store location does not move its stock. Move the stock first.
