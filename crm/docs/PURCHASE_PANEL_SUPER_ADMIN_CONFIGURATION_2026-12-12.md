# Purchase / Stores / Spare Parts (2.13): Super Admin configuration guide

Date: 12 Dec 2026.

To open the settings: **Control Centre → panel picker → Purchase / Stores (2.13)**.

Every save:

- asks for a reason
- is refused if the reason is empty
- is written to the audit log with the old value, the new value and the reason

Only the Super Admin can change these rules. The server refuses everyone else with a 403.

| Page | Setting | Default | Allowed | Where it is stored |
|---|---|---|---|---|
| Overview | Read-only summary of all rules, including the real approval mode (central: Super Admin only; or approver rights) | — | — | — |
| Approval rules | PO approval limit for Purchase approvers (0 = no limit right) | existing value | number ≥ 0 | ops-rules `purchase_po_limit` (same as SA Setup) |
| Approval rules | Self-approval exception (an approver may approve their own request) | Off | on/off | stores rules `self_approval_exception` |
| Inventory rules | Inspection required before stock entry | Off | on/off | `purchase_panel_rules.inspection_required` |
| Inventory rules | Excess receipt tolerance % (above PO quantity; the excess waits for an approver) | 0 (refused) | 0–50 | `excess_receipt_pct` |
| Inventory rules | Transfers go in transit (received at destination) | On | on/off | `transfer_in_transit` |
| Stores | Store locations (one per line, up to 30) | Main store | text | stores rules `locations` |
| Reminders | Days before expected delivery to remind | 2 | 0–30 | `delivery_reminder_days` |
| Reminders | Approved material / spare not issued after | 2 days | 1–60 | `issue_overdue_days` |
| Reminders | Spare request waiting after | 3 days | 1–60 | `spare_delay_days` |
| Reminders | Approval waiting after | 2 days | 1–30 | `approval_reminder_days` |
| Reminders | Extra escalation people (active users only, up to 10) | none | users | `escalation_user_ids` |
| Access | Who has the panel and its rights. This uses the shared permission matrix; no separate list | — | — | permission matrix |
| Activity | Audit of rule changes, PO amendments, excess kept, duplicate PRs confirmed, exports, stock adjustments | — | — | audit log |

## Notes

- **The PO approval limit is shared** with the SA Setup page. Changing it in either place changes the same value.
- **Removing a store location** does not move its stock. Transfer the stock out first; the page says so.
- **Approval mode.** The central approval mode (`discount_approval_route = super_admin`) is set elsewhere and applies to the whole CRM. The Overview page only reports it.
- **Reminders** are sent by the hourly `purchase_panel` sweep. Each one is sent once per record and day.

## Business data still needed from the owner

- The real item master, opening stock and supplier list.
- The PO approval limit and the inspection policy.
