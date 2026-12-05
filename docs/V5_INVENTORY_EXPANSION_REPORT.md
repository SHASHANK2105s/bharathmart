# BHARATHMART V5 — INVENTORY & WAREHOUSE EXPANSION REPORT (MODULE 4)

**Date:** 2026-12-05  
**Branch:** `v5-commercial-expansion`

## 1. Existing Capabilities Reused

- Preserved existing V3/V4 models (`WarehouseLocation`, `InventoryBalance`, `StockMovement`, `StockReservation`, `InventoryDiscrepancy`) and `stockReservation.service.ts` TTL checkout hold & auto-expiry runtime.

## 2. V5 Additions (`backend/src/routes/warehouseExpansion.routes.ts`)

1. **Inter-Warehouse Stock Transfers (`WarehouseTransfer`)**: Transactional stock deduction from source `WarehouseLocation` and credit to destination warehouse (`POST /api/warehouse/transfers`), recording paired `TRANSFER_OUT` and `TRANSFER_IN` `StockMovement` ledger entries.
2. **Stock Adjustment Approval Workflow (`StockAdjustmentRequest`)**: Seller shrinkage/count adjustments with delta magnitude >= 50 units queue in `PENDING_APPROVAL` for Admin approval (`GET/PATCH /api/warehouse/admin/adjustments/:id/decide`) before touching balances or `Product.stock`.
3. **Batch / Lot / Serial / Expiry Tracking (`InventoryBatch`)**: `POST /api/warehouse/batches` records batch/lot/serial/expiry and unit cost; `GET /api/warehouse/overview` flags batches expiring within 30 days.
4. **Supplier Replenishment POs & Goods Receipt Notes (`WarehouseSupplierPO`, `GoodsReceiptNote`)**: Receiving a GRN (`POST /api/warehouse/supplier-pos/:id/grn`) atomically creates `InventoryBatch` rows, increments `InventoryBalance.availableQty` and `Product.stock`, writes `StockMovement`, and flips PO state (`PARTIALLY_RECEIVED` / `RECEIVED`).
5. **Partial Fulfilment & Split Shipments (`OrderShipment`)**: Sellers can dispatch partial `OrderItem` subsets (`POST /api/warehouse/shipments`) and mark individual shipments delivered (`PATCH /api/warehouse/shipments/:id/deliver`), rolling item statuses up cleanly to `Order.status`.
6. **Inventory Valuation Report**: Returned via `GET /api/warehouse/overview`, computing both catalog-cost fallback valuation and remaining batch-cost valuation per warehouse.
7. **Frontend Panel**: Integrated as **"Warehouse & GRN"** (`WarehouseExpansionTab.tsx`) in `SellerDashboard.tsx`, plus approval queue in `CommercialMarketingV5Tab.tsx`.
