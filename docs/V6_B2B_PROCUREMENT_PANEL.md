# BHARATHMART V6 — B2B COMPANY & PROCUREMENT MANAGEMENT PANEL

- **Business Owner:** `PROCUREMENT_MANAGER` (platform oversight) + `BUYER` (`CompanyMember` company-level procurement)
- **Backend Routes:** `backend/src/routes/procurementAdminV6.routes.ts` (`/api/v6/procurement-admin/*`) + `backend/src/routes/b2bProcurement.routes.ts` (`/api/procurement/*`)
- **Frontend Components:** `frontend/src/components/admin/v6/B2BProcurementV6Panel.tsx` + `B2BProcurementTab.tsx`
- **Database Models:** `BuyerProfile`, `CompanyDepartment`, `CompanyMember`, `ProcurementList`, `PurchaseRequisition`, `BuyerPurchaseOrder`, `ProcurementApprovalStep`, `RecurringProcurementSchedule`, `NegotiatedContractPrice`, `Quotation`

## Implemented Capabilities
1. **Company & Workforce Controls**: Business verification (`PATCH /api/v6/procurement-admin/companies/:buyerProfileId/verify`), department per-order/monthly spending limits, and employee procurement roles (`PROCUREMENT_ADMIN`, `APPROVER`, `REQUESTER`, `VIEWER`).
2. **Procurement Lifecycle**: Requisitions, multi-level approvals, Purchase Orders with server-side PDF generation (`purchaseOrderPdf.ts`), quotation comparison, negotiated contract prices, volume slabs, recurring schedules, and expenditure reports.

## V6 Hardening
- **Spending Limit Enforcement**: Employees cannot bypass their `approvalLimitInr` or department `perOrderLimitInr` when creating POs.
- **Duplicate PO Prevention**: `POST /api/procurement/requisitions/:id/convert-to-po` blocks re-conversion (`409 DUPLICATE_PURCHASE_ORDER`), and `POST /api/procurement/purchase-orders` blocks duplicate identical POs submitted within 60 seconds.
