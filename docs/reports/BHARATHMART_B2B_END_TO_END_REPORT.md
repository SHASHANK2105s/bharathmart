# BHARATHMART — B2B PROCUREMENT END-TO-END TEST REPORT

**Scope:** Business Registration & GSTIN Validation, Wholesale Listing Controls (`MOQ`, `priceSlabs`, `locationPrices`), Pricing Precedence Engine, Buyer Contract Isolation, RFQ -> Quotation -> Negotiation -> Conversion to Order -> Proforma Invoice, B2B Cart Rejection, and B2B Cost Centers.

---

## 1. Pricing Precedence Bug Found & Repaired (`b2bPricing.ts`)
- **Defect Discovered Live in `B2B-03`:** `backend/src/utils/b2bPricing.ts` previously evaluated `VOLUME_SLAB` (lines 110–121) BEFORE `LOCATION` (lines 123–131) when `quantity > 1`, causing `?state=Maharashtra` (`₹19,000`) to be overridden by slab (`₹22,000`).
- **Fix Applied:** Reordered `resolveEffectiveUnitPrice` to strictly enforce:
  `Negotiated Contract Price (CONTRACT) > Offer (OFFER) > Variant (VARIANT) > Location Price (LOCATION) > Volume Price Slab (VOLUME_SLAB) > Base Catalogue Price (CATALOG)`.
- **Live Verification After Fix (`B2B-03` & `panel_rbac_parity.test.ts`):**
  - `qty=15`, no state -> **`22000` (`VOLUME_SLAB`)**
  - `qty=55`, no state -> **`20000` (`VOLUME_SLAB`)**
  - `qty=15`, `state=Maharashtra` -> **`19000` (`LOCATION`)**
  - `qty=15`, `state=Maharashtra` + `NegotiatedContractPrice(17500)` for Buyer 1 -> **`17500` (`CONTRACT`)**
  - Same product queried by Buyer 2 -> **`22000` (`VOLUME_SLAB`)** (**Zero cross-buyer contract price leak!**)

## 2. Verified End-to-End Procurement Flows
1. **Business Profile & GST Validation (`B2B-01`):** Valid 15-char GSTIN `29ABCDE1234F1Z5` & PIN `400001` accepted (`200`); invalid GSTIN `INVALIDGST` rejected (`400`).
2. **Wholesale Cart Exclusion (`B2B-02`):** Attempting to add a `B2B` product to `/api/cart/items` strictly rejected with HTTP `400` (`wholesale-only`).
3. **RFQ -> Seller Quote -> Accept -> Order -> Proforma PDF (`B2B-04`):**
   - Buyer posted inquiry (`201`) -> Seller quoted (`201`, MOQ=10, tax=18%, shipping=500, paymentTerms) -> Buyer accepted (`200`) -> Converted to Order (`POST /quotations/:id/convert-to-order` -> `201`) -> Proforma PDF streamed (`%PDF`, `200`) -> Buyer 2 thread access blocked (`403`).
4. **Seller UI Location Pricing & B2B Approvals (`Chrome CDP` + `v6_workflows_e2e.test.ts`):** Confirmed Seller Dashboard UI adds `locationPrices` entries and V6 Procurement cost center/requisition workflows pass against live PostgreSQL.
