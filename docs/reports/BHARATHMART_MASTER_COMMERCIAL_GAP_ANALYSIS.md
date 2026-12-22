# BHARATHMART — MASTER COMMERCIAL GAP ANALYSIS

**Project Directory:** `C:\samp`  
**Git Branch & Commit Inspected:** `v5-commercial-expansion` @ `695c063` (+ recent verified QA hardening edits)  
**Prisma Schema & Migrations Inspected:** `backend/prisma/schema.prisma` (`5,074` lines, `60` applied migrations, PostgreSQL)  
**Backend API Surface:** `91` route files (`673` handlers) in `backend/src/routes/`  
**Frontend & Mobile Surface:** `78` routes across `214` `.tsx` files (`frontend/src/`) + `36` mobile screens (`mobile/src/screens/`)  

---

## 1. Executive Baseline & Inspection Summary

BharathMart already possesses a mature, modular **B2C retail + B2B procurement + Enterprise ERP/Governance (V3–V7)** foundation sharing one database, JWT auth/RBAC system, GST invoicing, Razorpay/Cashfree/UPI verification, Shiprocket adapter, AI/semantic search, and mobile app. However, **Section 6 (Commercial Multi-Provider Service Marketplace)** and **Section 7 (Unified Product + Service Transactions)** do **not** yet exist as a generalized open marketplace — existing service tables (`ServiceTicket`, `PreventiveMaintenanceSchedule`, `CommissionedMachine`) cover only OEM/Technopac internal field tickets gated to `CLIENT`/`ENGINEER`/`AGENT`/`ADMIN`.

---

## 2. Capability Classification Matrix

### Classifications Used (Per Mandate)
`IMPLEMENTED AND VERIFIED` | `IMPLEMENTED BUT NOT VERIFIED` | `PARTIALLY IMPLEMENTED` | `UI ONLY` | `API ONLY` | `MOCKED` | `MISSING` | `BLOCKED BY EXTERNAL DEPENDENCY`

### A. Unified Identity, Core Platform & Security
| Capability | Existing Assets Observed | Classification | Verified Gap / Action Required |
|---|---|---|---|
| Shared User Auth, JWT, Refresh Rotation & Account Banning | `auth.routes.ts`, `RefreshToken`, `PasswordResetToken`, MFA (`UserMfaConfig`), Session Management | `IMPLEMENTED AND VERIFIED` | Preserve cleanly; ensure seller can also publish Services from the same `SellerProfile` |
| Role-Based Access Control (22 Roles + `RoleDefinition`) | `middleware/auth.ts` (`requireRole`, `requireVerifiedSeller`, `requireVerifiedAgent`), `rbac.ts`, `panel_rbac_parity.test.ts` | `IMPLEMENTED AND VERIFIED` | Add Service-Provider & Technician assignment scoping (`isServiceProvider` / technician self-access) |
| Encrypted Payout Bank Storage & Private KYC ACL | `utils/encryption.ts` (AES-256-GCM), `upload.routes.ts`, `privateFile.ts` (`openProtectedFile`) | `IMPLEMENTED AND VERIFIED` | Extend payout & KYC support cleanly for Service Providers |
| Antivirus Upload Scan (`ClamAV`), S3 Storage, Production Redis | `malwareScan.ts` (`AV_SCAN_MODE=disabled`), `storage` (`local`), Redis fallback | `BLOCKED BY EXTERNAL DEPENDENCY` | Live ClamAV sidecar, S3/R2, and managed Redis needed in prod; keep fail-closed guards intact |

### B. Unified Product Catalogue (Section 3)
| Capability | Existing Assets Observed | Classification | Verified Gap / Action Required |
|---|---|---|---|
| Product Core Metadata (`SKU`, `Brand`, `Manufacturer`, `Origin`, `Dimensions`, `Weight`, `HSN`, `GST%`, `WarrantyMonths`, `LeadTime`, `ReturnEligible`, `LocationPrices`, `PriceSlabs`, `MOQ`) | `Product`, `ProductVariant`, `ProductOffer`, `ProductPriceHistory` | `IMPLEMENTED AND VERIFIED` | Missing explicit `productType` classification (`STANDARD`, `INDUSTRIAL`, `MACHINERY`, `SPARE_PART`, `ACCESSORY`, `CONFIGURABLE`, `BUNDLE`, `KIT`, `MADE_TO_ORDER`, `RENTAL_LEASE`), `modelNumber`, `isCustomizable`, and `installationEligible` |
| Category-Specific Dynamic Attributes & Validation | `CategoryAttribute` model (`catalogueV6.routes.ts`) + Admin UI CRUD | `PARTIALLY IMPLEMENTED` | Attributes defined by Admin aren't enforced/rendered as structured validation schemas on Seller Product creation or exposed cleanly as structured technical-spec filters in buyer search |
| Persisted Product Bundles, Kits & Compatible Spare Parts / Accessories | `Product` relations only (`ai/v5/compatibility/check` is heuristic/AI text only) | `MISSING` | Need persistent `ProductRelation` (compatible spares, accessories, replacements, prerequisite parts) & `ProductBundleItem` (kits/bundles) + service add-on linkage (`ProductServiceAddon`) |

### C. B2C Marketplace Upgrades (Section 4)
| Capability | Existing Assets Observed | Classification | Verified Gap / Action Required |
|---|---|---|---|
| Discovery, Search, Synonyms, Spelling Suggestions, Recommendations, History, Recently Viewed | `search.routes.ts`, `aiSearch.routes.ts`, `visualSearch.routes.ts`, `recommendation.routes.ts`, `SearchSynonym` | `IMPLEMENTED AND VERIFIED` | Upgrade `/search` facets cleanly for warranty, installation-available, technical spec keys, and unified Service intent routing |
| Compare, Q&A, Verified Reviews, Manuals/Catalog PDF, Frequently Bought Together | `Compare.tsx`, `question.routes.ts`, `review.routes.ts`, `catalogPdfUrl`, `recommendations/related` | `IMPLEMENTED AND VERIFIED` | Surface compatible spares, bundles, and linked installation services on `ProductDetail.tsx` |
| Wishlist, Subscribe & Save, Coupons, Quantity Slabs | `WishlistItem`, `SubscribeAndSave`, `Coupon`, `Cart` (`B2C-02`..`B2C-05`) | `IMPLEMENTED AND VERIFIED` | Add **Saved Carts** (`SavedCart` model/endpoints so buyers can save named cart templates/snapshots separately from one active cart) |
| Multi-Seller Cart, Split Shipments, Tracking, Cancel Refund, RMA Returns/Exchanges/Replacements, Invoices | `order.routes.ts`, `OrderShipment`, `returns.routes.ts`, `WarrantyClaim`, GST PDF & Credit Notes | `IMPLEMENTED AND VERIFIED` | Extend checkout to carry optional linked Service Add-On bookings (`TransactionGroup`) while preserving 100% of existing product checkout invariants |
| Live Payments (`Razorpay` / `Cashfree`) & Live Courier (`Shiprocket`) | `paymentAdapter.ts`, `shiprocketAdapter.ts`, webhook handlers | `MOCKED` / `BLOCKED BY EXTERNAL DEPENDENCY` | Working under `mock` adapter; live merchant/courier API verification blocked on external keys |

### D. B2B Procurement Engine (Section 5)
| Capability | Existing Assets Observed | Classification | Verified Gap / Action Required |
|---|---|---|---|
| Business Profiles, GSTIN Check (`gstinAdapter` dev fallback), Departments, Members, Approval Limits, Requisitions, Contract Pricing, Procurement Lists & Recurring Schedules | `b2bProcurement.routes.ts`, `BuyerProfile`, `CompanyDepartment`, `CompanyMember`, `PurchaseRequisition`, `ProcurementApprovalStep`, `NegotiatedContractPrice` | `IMPLEMENTED AND VERIFIED` (`gstinAdapter` `MOCKED` offline) | Fully functional in DB & API; preserve existing workflows |
| Structured RFQ, Multi-Item Seller Quotations, Shared Quote Links, RFQ -> Quote -> Order | `Inquiry`, `BuyRequirement`, `Quotation`, `QuotationItem`, `inquiry.routes.ts`, `quotation.routes.ts` | `IMPLEMENTED AND VERIFIED` | Missing explicit **`QuotationRevision` multi-version counter-offer audit trail**, **formal Quotation Comparison Matrix endpoint/UI enhancements**, and **configurable Business Payment Terms** (`ADVANCE`, `FULL`, `MILESTONE`, `APPROVED_CREDIT`, `PARTIAL` gated on approved seller-buyer pairs) |
| Purchase Orders (PO Create, Issue, Approve, PDF) | `BuyerPurchaseOrder`, `b2bProcurement.routes.ts` | `PARTIALLY IMPLEMENTED` | Missing **Supplier PO Acceptance / Rejection**, **PO Revision**, **Partial Fulfilment / Multiple Shipments**, and **PO Invoice Reconciliation** endpoints |
| Seller Lead Management, CRM & Follow-up Reminders | `SellerLeadStatus`, `SellerLeadActivity`, `sellerCrm.routes.ts`, `sellerTasks.routes.ts` | `IMPLEMENTED AND VERIFIED` | Surface unified Lead Quality + Quote Conversion analytics into Seller Growth metrics |

### E. Commercial Service Marketplace — The Third Engine (Section 6)
| Capability | Existing Assets Observed | Classification | Verified Gap / Action Required |
|---|---|---|---|
| Industrial Breakdown / Technopac PM Portals | `ServiceTicket`, `PreventiveMaintenanceSchedule`, `CommissionedMachine`, `industrialPortals.routes.ts` | `PARTIALLY IMPLEMENTED` (Technopac internal domain only) | Restricted to `CLIENT`/`ENGINEER`/`AGENT`/`ADMIN`; cannot be used by public/commercial Sellers as Service Providers or retail/business Buyers booking general commercial services |
| Configurable Service Categories (`ServiceCategory`) | Only hardcoded `ticketType` string on `ServiceTicket` | `MISSING` | Build dynamic Admin-managed `ServiceCategory` model & CRUD APIs |
| Multi-Provider Service Profiles & Public Service Listings (`ServiceProviderProfile`, `ServiceListing`, Fixed/Hourly/Per-Visit/Inspection/Travel/Material/Milestone/Recurring Pricing) | None | `MISSING` | Build full provider profiles (linked 1:1 or N:1 to `SellerProfile` / `User`), service listings, pricing models, areas, availability, qualifications, exclusions, cancellation terms |
| Commercial Service Discovery, Compare Providers, Service Booking Request & Rescheduling | `/book-service` submits only `ServiceTicket` to Technopac desk | `MISSING` | Build `/services` discovery catalog, `/services/:id` detail + provider comparison, booking flow (`/services/:id` / checkout), rescheduling & cancellation |
| Service Quotations & Revisions (`ServiceQuotation`, `ServiceQuotationRevision`: labour, materials, travel, inspection, taxes, milestones, expiry) | None | `MISSING` | Build full service quotation + revision + buyer acceptance/rejection flow |
| Full Work Order Lifecycle (`REQUESTED -> QUOTED -> ACCEPTED -> SCHEDULED -> ASSIGNED -> IN_PROGRESS -> ON_HOLD -> COMPLETED -> CUSTOMER_APPROVED -> SETTLED` + `CANCELLED` / `DISPUTED`) | Only basic `ServiceTicket` (`LOGGED -> ASSIGNED -> DISPATCHED -> ON_SITE -> RESOLVED -> CLOSED`) | `MISSING` | Build dedicated `ServiceWorkOrder`, checklists, materials/labour logs, before/after photo evidence, customer signoff, SLA deadlines/breach alerts, and work-order disputes |
| Technician Management (`TechnicianProfile` with skills, availability, assignment, service area, performance) | String fields `assignedEngineer` on `ServiceTicket` | `MISSING` | Build structured `TechnicianProfile`, availability/skills matching, assignment & job check-in/completion endpoints (RBAC scoped so technician only sees/acts on assigned work orders!) |
| Commercial Service AMC Contracts & Recurring Visits | `PreventiveMaintenanceSchedule` (only machine-bound) | `MISSING` / `PARTIALLY IMPLEMENTED` | Build `ServiceAmcContract` linking customer, provider, optional machine/product, schedule, renewal reminders |
| Service Payments, Commissions & Separate `ServiceReview` | `EscrowTransaction` exists separately (legal warning: **no unapproved escrow/wallet routing**) | `MISSING` | Implement direct payment-gateway booking/milestone/final settlement calculation (`CommissionRule` service rates, cancellation fees, GST SAC invoice, refund reversal) using existing `paymentAdapter` + separate multi-dimensional `ServiceReview` (work quality, punctuality, professionalism, communication, value, overall) |

### F. Unified Product + Service Transactions (Section 7)
| Capability | Existing Assets Observed | Classification | Verified Gap / Action Required |
|---|---|---|---|
| Buying Product + Compatible Spares + Linked Installation / Commissioning / AMC in One Flow | `Checkout.tsx` only creates `Order` rows | `MISSING` | Build `MarketplaceTransactionRef` (common reference ID linking physical `Order` and `ServiceBooking`/`ServiceWorkOrder`), Product-to-Service add-on selection on `ProductDetail` & `Checkout`, keeping shipment logistics cleanly separated from service work orders |

### G. Monetisation, Subscriptions, Sponsorship Disclosure & Analytics (Sections 8–10, 17)
| Capability | Existing Assets Observed | Classification | Verified Gap / Action Required |
|---|---|---|---|
| Configurable Plans (`BUYER`, `SELLER`, `SERVICE_PROVIDER`), Usage Tracking, Upgrade/Downgrade/Cancel/Grace & Billing Invoices | `CommercialPlanConfig` (only `SELLER`/`BUYER`), `Subscription` (seller only), `BuyerMembership` | `PARTIALLY IMPLEMENTED` | Extend to `SERVICE_PROVIDER` tiers, usage metering/entitlement enforcement (`CommercialSubscription`), downgrade/cancel/grace state, and subscription invoices |
| Sponsored Products & **Sponsored Services** With Mandatory Ad Disclosure | `AdCampaign`, `ProductBoost`, `ads.routes.ts` (product-only) | `PARTIALLY IMPLEMENTED` | Extend sponsored placement support to `ServiceListing` with explicit `"Sponsored"` label & transparent separation from organic ranking |
| Marketplace + B2C + B2B + **Services BI Analytics** | `bi.routes.ts`, `commercialV5.routes.ts` (`GMV`, Orders, RFQs, Quotes) | `PARTIALLY IMPLEMENTED` | Add live PostgreSQL-backed **Service Analytics** (bookings, quote acceptance rate, completed jobs, SLA compliance %, cancellation rate, provider rankings, service revenue/commissions) + B2C cart abandonment & repeat purchase metrics |

### H. Legal Compliance (Section 13), Search AI (Section 11) & Mobile (Section 16)
| Capability | Existing Assets Observed | Classification | Verified Gap / Action Required |
|---|---|---|---|
| Unified AI Intent Search (Product vs Bulk Supplier vs Service vs Technician vs Spare Part) | `aiMajor.routes.ts`, `aiSearch.routes.ts` (product-focused) | `PARTIALLY IMPLEMENTED` | Extend unified search & intent classification to match `ServiceListing` + `ServiceCategory` + `ServiceProviderProfile` + `Product` with zero fabricated specs and safe fallback |
| Consumer Protection (E-Commerce) Rules & **2026 Amendment (Effective 1 Jan 2027)** Readiness & Legal-Review Checklist | `PrivacyDataTab`, `ComplianceV6Panel`, `LegalDocument`, `GrievanceRecord` | `PARTIALLY IMPLEMENTED` | Create explicit Compliance Assessment & Admin Legal-Review Checklist covering dark-pattern prevention, sponsored disclosure, seller/provider mandatory disclosure, cancellation/refund parity, and grievance SLAs (**marked pending qualified legal counsel signoff**) |
| Mobile App Unified Service + Procurement + Tech Flows | `mobile/src/screens/` (`36` screens; `BookServiceScreen.js` is static/Technopac form) | `PARTIALLY IMPLEMENTED` | Add mobile screens for Service Discovery, Service Detail & Booking, My Service Bookings / Work Order Tracker, and Service Provider / Technician Job Console under existing unified role navigation (`AppNavigator.js`) |

---

## 3. Anti-Duplication & Safety Guardrails

1. **Preserve all 60 existing migrations and existing tables**: Zero destructive alterations (`DROP`, column removals). Extend via additive Prisma models and nullable foreign keys.
2. **One Seller Account -> Products + Services**: Attach `ServiceProviderProfile` optionally to `SellerProfile` (and allow service-only verified sellers via `SellerProfile.isServiceProvider` / `ServiceProviderProfile`), reusing KYC verification, GSTIN, bank payouts, and notifications.
3. **One Buyer Account -> Products + Services**: Buyers use one identity to buy B2C products, submit B2B RFQs/POs, and book commercial services.
4. **Strict Separation of Fulfilment & Payments Compliance**: Product orders move via `Order`/`OrderShipment`; Services move via `ServiceBooking`/`ServiceWorkOrder` linked only by common `transactionRef` (`MarketplaceOrderGroup`). Never hold funds in an unapproved wallet or force escrow without explicit approval.
5. **External Providers Stay Safely Isolated**: Keep `mock` / `console` / `disabled` adapters active in local test runs while preserving fail-closed production guards (`NODE_ENV === "production"`).
