# BharathMart — Logistics & Delivery Readiness Report

**Date:** 2026-12-08

- **Adapter & Routes**: `shiprocket.service.ts`, `shippingAdapter.ts`, `shipping.routes.ts` supporting serviceability checks, courier rate comparison, Shiprocket order booking, AWB assignment, 4x6" thermal PDF labels, pickup scheduling, live tracking, and RTO initiated/delivered inventory restoration.
- **Safety & Hardening**: `shippingAdapter.ts` refuses mock shipment creation in `NODE_ENV=production`; `POST /api/shipping/webhook/shiprocket` validates shared secret via `crypto.timingSafeEqual`; `shipping.routes.ts` redacts raw `err.message` details in `production`.
- **External Blockers**: Live `SHIPROCKET_EMAIL`, `SHIPROCKET_PASSWORD`, `SHIPROCKET_PICKUP_LOCATION`, and `SHIPROCKET_WEBHOOK_SECRET` must be provisioned and exercised in Shiprocket Test/Live mode.
