# V9 Logistics & Shipping Activation Report

**Code Modules Audited:** `backend/src/utils/shippingAdapter.ts`, `backend/src/routes/logistics.routes.ts`, `backend/src/utils/delivery.ts`

---

## 1. Verified Implementation State
- **Courier Adapter:** `shippingAdapter.ts` switches dynamically via `SHIPPING_PROVIDER` (`mock` for local simulation vs `shiprocket` for real AWB creation, courier assignment, manifest/label hooks, and tracking polling).
- **Warehouse & Pickup Structure:** Supports multi-warehouse management (`WarehouseLocation`), pickup address validation, COD vs Prepaid serviceability checks, and signed Shiprocket tracking webhook verification (`SHIPROCKET_WEBHOOK_SECRET`).

## 2. External Blockers & Required Actions
1. **Shiprocket Live Account Credentials Missing:** `SHIPROCKET_EMAIL`, `SHIPROCKET_PASSWORD`, and verified warehouse `SHIPROCKET_PICKUP_LOCATION` nickname(s) must be generated under Shiprocket Settings -> API and stored in Railway Variables.
2. **Courier Webhook Registration:** Register `https://bharathmart.in/api/logistics/webhook/shiprocket` (with matching `SHIPROCKET_WEBHOOK_SECRET`) in Shiprocket Webhooks dashboard so delivery transitions (`PICKED_UP`, `IN_TRANSIT`, `DELIVERED`, `RTO`) update automatically without polling delays.
3. **Wallet Balance & Pickup Test:** Shiprocket merchant wallet recharge and a single sandbox/real pickup test booking are required post-credential wiring before full launch.
