# BHARATHMART V5 — ENTERPRISE B2B PROCUREMENT REPORT (MODULE 2)

**Date:** 2026-12-05  
**Branch:** `v5-commercial-expansion`

## 1. Architecture & Policy Guardrails

- **Preserved Existing Flows**: Direct RFQs (`BuyRequirement`, `Inquiry`), threaded negotiation (`Quotation`, `QuotationItem`), `QuotationsCompare.tsx`, Proforma PDF, GST Tax Invoice PDF, `SampleRequest`, and `EscrowTransaction` remain untouched.
- **Strict Policy Compliance**: **Zero lending, credit extension, or BNPL implemented.** All Purchase Orders settle via prepaid/escrow/gateway terms only.

## 2. Schema & Backend Implementation (`backend/src/routes/b2bProcurement.routes.ts`)

Added and applied tables in migration `20261206120000_bharathmart_v5_commercial_expansion`:
- `CompanyDepartment` (`perOrderLimitInr`, `monthlyBudgetInr`)
- `CompanyMember` (`PROCUREMENT_ADMIN`, `APPROVER`, `REQUESTER`, `VIEWER`, optional `departmentId`, `approvalLimitInr`)
- `ProcurementList` & `ProcurementListItem` (saved BOMs / preferred SKUs)
- `PurchaseRequisition` & `PurchaseRequisitionItem` (`DRAFT`, `PENDING_APPROVAL`, `APPROVED`, `REJECTED`, `CONVERTED_TO_PO`)
- `BuyerPurchaseOrder` & `BuyerPurchaseOrderItem` (`PENDING_APPROVAL`, `APPROVED`, `ISSUED`, linked `orderId`)
- `ProcurementApprovalStep` (multi-level requisition & PO approval chain)
- `RecurringProcurementSchedule` (`WEEKLY`, `BIWEEKLY`, `MONTHLY`, `QUARTERLY` requisition generator)
- `NegotiatedContractPrice` (buyer-specific contract pricing per seller/product/minQty)

## 3. Centralized MOQ & Commercial Pricing (`backend/src/utils/b2bPricing.ts`)

1. **`validateMoq`**: Integrated across `cart.routes.ts` (`POST /items`, `PATCH /items/:productId`), `order.routes.ts` (`POST /checkout`), and `b2bProcurement.routes.ts` (Requisitions & Purchase Orders).
2. **`resolveEffectiveUnitPrice`**: Enforces deterministic precedence: `NegotiatedContractPrice` -> `ProductOffer` -> `ProductVariant` -> `Product.priceSlabs` (highest qualifying quantity tier) -> `Catalog`.
3. **PO PDF Generation (`backend/src/utils/purchaseOrderPdf.ts`)**: `GET /api/procurement/purchase-orders/:id/pdf` generates downloadable PDF documents via `pdfkit` with Buyer/Seller GSTIN, HSN codes, GST breakdown, and payment terms.
4. **Frontend UI (`frontend/src/components/buyer/B2BProcurementTab.tsx`)**: Mounted inside `BuyerDashboard.tsx` ("Procurement Hub") with tabs for Requisitions, Purchase Orders (+ PDF download & issue), BOM Lists (+ bulk reorder), Recurring Schedules, Team & Departments, and Spend & Contract Reports.
