# PENDING 05 — Shiprocket & Logistics Activation

**Inspected Modules:** `backend/src/utils/shippingAdapter.ts`, `backend/src/routes/logistics.routes.ts`, `backend/src/utils/delivery.ts`

## 1. Verified Code Implementation
- `shippingAdapter.ts` supports dynamic switching via `SHIPPING_PROVIDER="shiprocket"` and explicitly throws in `NODE_ENV=production` if mock courier is active (`createShipment` line 198).
- Supports bearer token caching (9-day TTL against Shiprocket 10-day tokens), `/orders/create/adhoc` booking, COD vs Prepaid methods, item weight/dimensions derivation, and `/courier/track/shipment/:id` timeline retrieval.
- `logistics.routes.ts` exposes tracking webhooks (`SHIPROCKET_WEBHOOK_SECRET`), multi-warehouse location CRUD, and RTO/returns workflows (`returns.routes.ts`).

## 2. Sandbox & Production Blockers (External Credentials Required)
1. **No Live/Sandbox Shiprocket Credentials Present:** `SHIPROCKET_EMAIL`, `SHIPROCKET_PASSWORD`, `SHIPROCKET_PICKUP_LOCATION`, and `SHIPROCKET_WEBHOOK_SECRET` are unset/unprovisioned.
2. **Setup Steps:**
   - Enable API access user under Shiprocket -> **Settings -> API -> Add API User**.
   - Register exact warehouse nickname(s) under **Settings -> Pickup Addresses** and mirror into `SHIPROCKET_PICKUP_LOCATION`.
   - Set Webhook endpoint `https://bharathmart.in/api/logistics/webhook/shiprocket` with `SHIPROCKET_WEBHOOK_SECRET` header token.
   - Recharge Shiprocket wallet and test 1 sandbox/pickup shipment + AWB label + tracking webhook transition before public orders.
