# BHARATHMART — UNIFIED MARKETPLACE ARCHITECTURE

## One Unified Platform, Three Distinct Transaction Lifecycles

BharathMart operates **one unified marketplace** sharing core identity, authentication, KYC verification, GST compliance, payment gateway adapters, notifications, and immutable accounting ledger, while enforcing strict transaction boundaries across its three engines:

```mermaid
flowchart TB
    Auth["Shared Identity, Auth, RBAC (22 Roles), Business Profiles & KYC"]
    UnifiedTx["MarketplaceTransaction (Common Order + Service Group Ref)"]
    Auth --> UnifiedTx
    UnifiedTx --> B2C["B2C Physical Orders (Cart -> Order -> OrderShipment -> RMA)"]
    UnifiedTx --> B2B["B2B Procurement (RFQ -> QuotationRevision -> Requisition -> BuyerPO -> Partial Shipments)"]
    UnifiedTx --> SVC["Commercial Services (ServiceListing -> Booking -> Quote -> 12-State WorkOrder -> SLA -> SETTLED)"]
    B2C --> Ledger["Immutable FinancialLedgerEntry + PaymentAdapter + Notifications"]
    B2B --> Ledger
    SVC --> Ledger
```

### Architectural Invariants Enforced in Code
1. **Shared Merchant Account (`SellerProfile` + `ServiceProviderProfile`):** A seller enabling services (`PUT /api/services/providers/me`) links `ServiceProviderProfile.sellerProfileId` 1:1 to their `SellerProfile` and flips `SellerProfile.isServiceProvider = true`, inheriting verified KYC status cleanly without creating duplicate seller logins.
2. **Shared Buyer Account (`User` + `BuyerProfile` + `CompanyMember`):** Any individual or B2B buyer buys retail products, issues enterprise POs, and books services (`POST /api/services/bookings` or `POST /api/commerce/unified-checkout`) with one account.
3. **Strict Fulfilment Separation:** Physical shipments (`Order` / `OrderShipment`) and field execution (`ServiceBooking` / `ServiceWorkOrder`) are linked solely through `MarketplaceTransaction.id` (`transactionRefId`) and `ServiceBooking.linkedOrderId`, never conflating courier AWB tracking with technician dispatch or completion signoff.
4. **Compliance-Safe Direct Gateway Payments:** Service settlements use configured gateway verification (`createPaymentOrder` / `verifyPaymentSignature`, mock only outside production) + immutable commission ledger entries (`SELLER_PAYABLE` + `COMMISSION`), without unapproved wallet holding or forced escrow.
