# BHARATHMART V6 — LOGISTICS & WAREHOUSE CONTROL PANEL

- **Business Owners:** `LOGISTICS_MANAGER` & `WAREHOUSE_MANAGER`
- **Backend Routes:** `backend/src/routes/logisticsV6.routes.ts` (`/api/v6/logistics/*`) + reused `warehouseExpansion.routes.ts` (`/api/warehouse/*`), `shipping.routes.ts`, `freight.routes.ts`
- **Frontend Components:** `frontend/src/components/admin/v6/LogisticsWarehouseV6Panel.tsx` + seller `WarehouseExpansionTab.tsx`
- **Database Models:** `WarehouseLocation`, `WarehouseStaffAssignment`, `InventoryBalance`, `StockMovement`, `WarehouseTransfer`, `StockAdjustmentRequest`, `InventoryBatch`, `WarehouseSupplierPO`, `GoodsReceiptNote`, `OrderShipment`, `ShipmentExceptionCase`

## Implemented Capabilities
1. **Warehouse Operations**: Multi-warehouse overview, staff shift assignment (`WarehouseStaffAssignment`), goods inward (`GoodsReceiptNote`), stock transfers (`WarehouseTransfer`), adjustment approvals (`PATCH /api/v6/logistics/adjustments/:id/decide`), and inventory discrepancies.
2. **Fulfilment & Courier Operations**: Packing queue, dispatch queue, split/partial shipments (`OrderShipment`), return shipment tracking (`ReturnRequest`), damaged/lost/failed-delivery/RTO cases (`ShipmentExceptionCase`), and courier SLA reporting computed from recorded shipment statuses.

## External Logistics Safety
- **Zero Fake AWBs**: Shiprocket credentials (`SHIPPING_PROVIDER=shiprocket`) are checked dynamically; external AWB creation and pickup confirmations are never fabricated when Shiprocket is unconfigured.
