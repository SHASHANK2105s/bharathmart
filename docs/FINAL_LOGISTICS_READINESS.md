# BharathMart — Final Logistics & Fulfilment Readiness Report

**Audit Date:** 2026-12-08  
**Primary Courier Integration:** Shiprocket (`backend/src/services/shiprocket.service.ts`, `backend/src/utils/shippingAdapter.ts`, `backend/src/routes/shipping.routes.ts`)

---

## 1. Capability Assessment
- **Implemented Workflows**:
  - Pincode serviceability & courier rate comparison (`GET /api/shipping/serviceability`)
  - Shipment creation (`POST /api/shipping/orders/:id/book`, `createShipment`) + AWB assignment (`assignAWB`)
  - 4×6" Thermal PDF shipping label streaming + Shiprocket label URL (`GET /api/shipping/orders/:id/label`)
  - Pickup scheduling (`POST /api/shipping/orders/:id/schedule-pickup`) and pickup location sync (`GET /api/shipping/pickup-locations`)
  - Live tracking lookup (`GET /api/shipping/track/:identifier`)
  - RTO initiation & RTO delivered atomic inventory restocking (`POST /api/shipping/orders/:id/mark-rto`)
- **Webhook Security & Integrity**:
  - `POST /api/shipping/webhook/shiprocket` validates shared secret via `crypto.timingSafeEqual` (`SHIPROCKET_WEBHOOK_SECRET` required; fails closed `401` if unset).
  - Enforces strict transition state machine (`PLACED -> CONFIRMED -> SHIPPED -> OUT_FOR_DELIVERY -> DELIVERED / CANCELLED`) with atomic `updateMany` claim and cancellation restock + reservation release.
- **Production Protections Verified**:
  - `shippingAdapter.ts` fails closed in `NODE_ENV=production` unless `SHIPPING_PROVIDER=shiprocket`.
  - Fixed `shipping.routes.ts` during this audit so internal `err.message` details are redacted in production `500` responses.

## 2. External Blockers Remaining
- `SHIPROCKET_EMAIL`, `SHIPROCKET_PASSWORD`, `SHIPROCKET_PICKUP_LOCATION` (registered warehouse nickname), and `SHIPROCKET_WEBHOOK_SECRET` are not configured in this local environment.
- Live Shiprocket sandbox/production end-to-end AWB booking and webhook callbacks could not be exercised without valid courier credentials.
