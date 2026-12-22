# BHARATHMART — DATABASE EXTENSION REPORT

- **Migration Applied:** `20261210120000_master_commercial_service_expansion` (`61` total migrations cleanly applied via `npx prisma migrate deploy` on PostgreSQL 18.4, zero drift, `@prisma/client v5.22.0` regenerated).
- **Additive Non-Destructive Guarantees:** Preserved every existing table and legacy column (including retaining `Order.deliverySpeedCharge` in `schema.prisma` to eliminate any accidental `DROP COLUMN`).
- **Schema Extensions Added (`schema.prisma`):**
  - **Enums:** `ProductType`, `ProductRelationType`, `ServicePricingModel`, `ServiceWorkOrderStatus`.
  - **Extended Existing Models:** `Product` (`productType`, `modelNumber`, `isCustomizable`, `installationAvailable`, `deliveryEstimateDays`), `SellerProfile` (`isServiceProvider`), `Order` (`transactionRefId`), `Quotation` (`versionNumber`), `BuyerPurchaseOrder` (`supplierStatus`, `supplierAcceptedAt`, `supplierRejectionNote`, `revisionNumber`, `invoiceReconciled`, `reconciledInvoiceNo`).
  - **Catalogue & Cart Models:** `ProductRelation`, `SavedCart`, `ProductServiceAddon`.
  - **B2B Models:** `QuotationRevision`, `PurchaseOrderShipment`, `BusinessPaymentTermApproval`.
  - **Unified Transaction Group:** `MarketplaceTransaction` (`PRODUCT_ONLY`, `SERVICE_ONLY`, `HYBRID_PRODUCT_SERVICE`).
  - **Service Marketplace Models:** `ServiceCategory`, `ServiceProviderProfile`, `ServiceListing`, `TechnicianProfile`, `ServiceBooking`, `ServiceQuotation`, `ServiceQuotationRevision`, `ServiceWorkOrder`, `ServiceAmcContract`, `ServiceReview`, `ServiceSlaPolicy`, `SponsoredServiceBoost`.
  - **Monetisation & Legal Compliance:** `CommercialEntitlementSubscription`, `ComplianceChecklistItem`.
