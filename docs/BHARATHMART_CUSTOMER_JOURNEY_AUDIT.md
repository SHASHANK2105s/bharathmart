# BharathMart Customer Journey Audit (End-to-End Business Workflows)

Automated end-to-end backend tests (`tests/final_production_audit.test.ts`, `tests/v7_launch_assurance.test.ts`, `tests/v6_workflows_e2e.test.ts`, `tests/v3_reliability_and_ops.test.ts`, `tests/v9_audit_hardening.test.ts`, `tests/v9_production_activation.test.ts`) verified **all 6 core marketplace journeys**:

## Journey Verification Matrix
| Journey | Covered Workflow Steps | Observed Evidence | Status |
| :--- | :--- | :--- | :--- |
| **A — B2C Retail Customer** | Register/Verify -> Browse -> Search -> Add to cart -> Coupon -> Address -> Checkout (`UPI_DIRECT`) -> UTR submit -> Verify -> Fulfill (`CONFIRMED` -> `DELIVERED`) -> GST Invoice PDF -> Return/RMA refund | `final_production_audit.test.ts` + `v9_audit_hardening.test.ts` (`409` UTR anti-replay, GST breakup `1000+90+90=1180`) | **Passed (Local Mock/UPI)** |
| **B — B2B Wholesale Buyer** | Business profile -> Wholesale product -> Price slabs/MOQ -> Inquiry/RFQ -> Quotation -> Buyer Accept -> B2B Order (`₹3,186` incl. 18% GST after single-item fix) -> Invoice/Escrow | `final_production_audit.test.ts` (`B2B Order created (₹3,186)`) + `v6_workflows_e2e.test.ts` (Company employee PO limits & duplicate PO prevention) | **Passed (Local)** |
| **C — Multi-Seller Operations** | Seller application -> Admin approve -> Storefront -> Add product -> Variants/MOQ/Wholesale/Wholesale slabs -> Orders -> Delivery -> Escrow/Settlement | Verified across `final_production_audit.test.ts` + `product.routes.ts` cross-product variant IDOR fix (`403`) | **Passed** |
| **D — Admin Operations** | Admin login -> Seller/Product moderation -> Orders/Transactions -> Disputes -> Eligible RMA Refund + Credit Note -> Reconciliation -> Audit logs | Verified across `v6_enterprise_panels.test.ts` + `v7_launch_assurance.test.ts` + `final_production_audit.test.ts` | **Passed** |
| **E — Multi-Seller Buy Box** | Multiple seller offers -> Price + Delivery speed + Stock + Reliability + TrustSEAL scoring -> OOS disqualification -> Fallback winner | `test:buybox` (`5/5 passed`) + `final_production_audit.test.ts` | **Passed** |
| **F — Failure Recovery** | Duplicate webhook protection, expired session, insufficient stock reservation expiry, refund double-lock, Redis offline Postgres fallback, AI microservices offline fallback (`503`/deterministic), unscanned prod KYC guard (`503`) | `v3_reliability_and_ops.test.ts` (`10/10`), `v7_launch_assurance.test.ts` (`5/5`), `v9_production_activation.test.ts` (`5/5`), `aiMajor`/`aiSearch` offline guards | **Passed** |

*(External gateway & courier sandboxes—live Razorpay charge, Cashfree checkout wire-up, and live Shiprocket AWB webhook callbacks—remain blocked on merchant credentials.)*
