# BHARATHMART — COMPLETE TEST INVENTORY (PHASE 2)

Generated directly from source inspection of `C:\samp`: `frontend/src/App.tsx`, `frontend/src/pages/*.tsx`, `frontend/src/components/**/*.tsx`, `backend/src/index.ts`, `backend/src/routes/*.ts`, and `mobile/src/screens/*.js`.

## Global Totals Discovered in Source
- **Frontend Routed Paths (`App.tsx`):** 78
- **Frontend Page & Component Modules Scanned:** 214
- **Interactive Controls Discovered Across UI TSX:** 809 buttons, 267 links, 508 inputs, 118 dropdowns/selects, 35 textareas, 109 forms, 19 file uploads, 25 modals/dialogs (**Total: 1890** control instances)
- **Backend Route Files:** 91
- **Backend HTTP Route Handlers Discovered:** 673
- **Mobile Screens Discovered:** 36 (307 interactive touchables/inputs)

## 1. Frontend Routes by Domain (A–M)
| Test ID | Domain | Route | Component / Redirect | Status |
|---|---|---|---|---|
| `TEST-G-001` | Admin, Finance, Logistics, Security, Support & DevOps Panels | `/admin` | `<AdminPanel />` | Pending / Under Execution |
| `TEST-G-002` | Admin, Finance, Logistics, Security, Support & DevOps Panels | `/admin/*` | `<AdminPanel />` | Pending / Under Execution |
| `TEST-A-003` | Public Website & Marketing | `/` | `<Home />` | Pending / Under Execution |
| `TEST-D-004` | B2C Shopping & Discovery | `/products` | `<CategoryListing />` | Pending / Under Execution |
| `TEST-D-005` | B2C Shopping & Discovery | `/category/:slug` | `<CategoryListing />` | Pending / Under Execution |
| `TEST-D-006` | B2C Shopping & Discovery | `/search` | `<SearchResults />` | Pending / Under Execution |
| `TEST-D-007` | B2C Shopping & Discovery | `/products/:id` | `<ProductDetail />` | Pending / Under Execution |
| `TEST-D-008` | B2C Shopping & Discovery | `/product/:id` | `<ProductDetail />` | Pending / Under Execution |
| `TEST-F-009` | Seller Dashboard | `/sellers/:id` | `<SellerStorefront />` | Pending / Under Execution |
| `TEST-E-010` | B2B Procurement & Industrial Portals | `/post-requirement` | `<PostBuyRequirement />` | Pending / Under Execution |
| `TEST-A-011` | Public Website & Marketing | `/post-buy-requirement` | `<PostBuyRequirement />` | Pending / Under Execution |
| `TEST-A-012` | Public Website & Marketing | `/get-quote` | `<Navigate to="/post-requirement" replace />` | Pending / Under Execution |
| `TEST-A-013` | Public Website & Marketing | `/industry-we-serve` | `<Industries />` | Pending / Under Execution |
| `TEST-A-014` | Public Website & Marketing | `/industries` | `<Industries />` | Pending / Under Execution |
| `TEST-A-015` | Public Website & Marketing | `/turnkey-solutions` | `<TurnkeySolutions />` | Pending / Under Execution |
| `TEST-A-016` | Public Website & Marketing | `/turnkey` | `<Navigate to="/turnkey-solutions" replace />` | Pending / Under Execution |
| `TEST-A-017` | Public Website & Marketing | `/roi-calculator` | `<RoiCalculator />` | Pending / Under Execution |
| `TEST-A-018` | Public Website & Marketing | `/roi` | `<Navigate to="/roi-calculator" replace />` | Pending / Under Execution |
| `TEST-A-019` | Public Website & Marketing | `/payback-calculator` | `<Navigate to="/roi-calculator" replace />` | Pending / Under Execution |
| `TEST-A-020` | Public Website & Marketing | `/quality-infrastructure` | `<QualityInfrastructure />` | Pending / Under Execution |
| `TEST-A-021` | Public Website & Marketing | `/infrastructure` | `<Navigate to="/quality-infrastructure" replace />` | Pending / Under Execution |
| `TEST-A-022` | Public Website & Marketing | `/quality` | `<Navigate to="/quality-infrastructure" replace />` | Pending / Under Execution |
| `TEST-A-023` | Public Website & Marketing | `/about` | `<About />` | Pending / Under Execution |
| `TEST-A-024` | Public Website & Marketing | `/contact` | `<Contact />` | Pending / Under Execution |
| `TEST-A-025` | Public Website & Marketing | `/book-service` | `<BookService />` | Pending / Under Execution |
| `TEST-A-026` | Public Website & Marketing | `/service` | `<Navigate to="/book-service" replace />` | Pending / Under Execution |
| `TEST-A-027` | Public Website & Marketing | `/careers` | `<Careers />` | Pending / Under Execution |
| `TEST-A-028` | Public Website & Marketing | `/jobs` | `<Navigate to="/careers" replace />` | Pending / Under Execution |
| `TEST-A-029` | Public Website & Marketing | `/testimonials` | `<Testimonials />` | Pending / Under Execution |
| `TEST-A-030` | Public Website & Marketing | `/dashboard` | `<BuyerDashboard />` | Pending / Under Execution |
| `TEST-C-031` | Buyer Dashboard | `/dashboard/buyer` | `<BuyerDashboard />` | Pending / Under Execution |
| `TEST-E-032` | B2B Procurement & Industrial Portals | `/dashboard/client` | `<ClientPanel />` | Pending / Under Execution |
| `TEST-A-033` | Public Website & Marketing | `/portal/client` | `<Navigate to="/dashboard/client" replace />` | Pending / Under Execution |
| `TEST-A-034` | Public Website & Marketing | `/client` | `<Navigate to="/dashboard/client" replace />` | Pending / Under Execution |
| `TEST-H-035` | Agent & Field Service Dashboards | `/dashboard/service` | `<ServicePanel />` | Pending / Under Execution |
| `TEST-A-036` | Public Website & Marketing | `/portal/service` | `<Navigate to="/dashboard/service" replace />` | Pending / Under Execution |
| `TEST-A-037` | Public Website & Marketing | `/service-portal` | `<Navigate to="/dashboard/service" replace />` | Pending / Under Execution |
| `TEST-E-038` | B2B Procurement & Industrial Portals | `/dashboard/supplier` | `<SupplierPanel />` | Pending / Under Execution |
| `TEST-A-039` | Public Website & Marketing | `/portal/supplier` | `<Navigate to="/dashboard/supplier" replace />` | Pending / Under Execution |
| `TEST-A-040` | Public Website & Marketing | `/vendor-portal` | `<Navigate to="/dashboard/supplier" replace />` | Pending / Under Execution |
| `TEST-A-041` | Public Website & Marketing | `/dashboard/fat` | `<FatPortal />` | Pending / Under Execution |
| `TEST-H-042` | Agent & Field Service Dashboards | `/fat-portal` | `<FatPortal />` | Pending / Under Execution |
| `TEST-H-043` | Agent & Field Service Dashboards | `/portal/fat` | `<Navigate to="/fat-portal" replace />` | Pending / Under Execution |
| `TEST-E-044` | B2B Procurement & Industrial Portals | `/dashboard/distributor` | `<DistributorPortal />` | Pending / Under Execution |
| `TEST-E-045` | B2B Procurement & Industrial Portals | `/distributor-portal` | `<DistributorPortal />` | Pending / Under Execution |
| `TEST-E-046` | B2B Procurement & Industrial Portals | `/portal/distributor` | `<Navigate to="/distributor-portal" replace />` | Pending / Under Execution |
| `TEST-F-047` | Seller Dashboard | `/dashboard/seller` | `<SellerDashboard />` | Pending / Under Execution |
| `TEST-F-048` | Seller Dashboard | `/dashboard/products` | `<Navigate to="/dashboard/seller?tab=products" replace />` | Pending / Under Execution |
| `TEST-F-049` | Seller Dashboard | `/products/manage` | `<Navigate to="/dashboard/seller?tab=products" replace />` | Pending / Under Execution |
| `TEST-H-050` | Agent & Field Service Dashboards | `/dashboard/agent` | `<AgentDashboard />` | Pending / Under Execution |
| `TEST-B-051` | Authentication | `/login` | `<Login />` | Pending / Under Execution |
| `TEST-B-052` | Authentication | `/signup` | `<Signup />` | Pending / Under Execution |
| `TEST-B-053` | Authentication | `/forgot-password` | `<ForgotPassword />` | Pending / Under Execution |
| `TEST-B-054` | Authentication | `/reset-password` | `<ResetPassword />` | Pending / Under Execution |
| `TEST-B-055` | Authentication | `/account-help` | `<AccountHelp />` | Pending / Under Execution |
| `TEST-B-056` | Authentication | `/agent/login` | `<Navigate to="/login" replace />` | Pending / Under Execution |
| `TEST-B-057` | Authentication | `/agent/signup` | `<Navigate to="/signup" replace />` | Pending / Under Execution |
| `TEST-D-058` | B2C Shopping & Discovery | `/wishlist` | `<Wishlist />` | Pending / Under Execution |
| `TEST-D-059` | B2C Shopping & Discovery | `/cart` | `<Cart />` | Pending / Under Execution |
| `TEST-D-060` | B2C Shopping & Discovery | `/checkout` | `<Checkout />` | Pending / Under Execution |
| `TEST-D-061` | B2C Shopping & Discovery | `/compare` | `<Compare />` | Pending / Under Execution |
| `TEST-D-062` | B2C Shopping & Discovery | `/deals` | `<Deals />` | Pending / Under Execution |
| `TEST-A-063` | Public Website & Marketing | `/support` | `<SupportPage />` | Pending / Under Execution |
| `TEST-D-064` | B2C Shopping & Discovery | `/chat` | `<ChatPage />` | Pending / Under Execution |
| `TEST-A-065` | Public Website & Marketing | `/quotations/shared/:token` | `<SharedQuotationPage />` | Pending / Under Execution |
| `TEST-A-066` | Public Website & Marketing | `/faq` | `<Faq />` | Pending / Under Execution |
| `TEST-C-067` | Buyer Dashboard | `/track-order` | `<TrackOrder />` | Pending / Under Execution |
| `TEST-A-068` | Public Website & Marketing | `/terms` | `<Terms />` | Pending / Under Execution |
| `TEST-A-069` | Public Website & Marketing | `/privacy` | `<Privacy />` | Pending / Under Execution |
| `TEST-A-070` | Public Website & Marketing | `/suppliers` | `<Suppliers />` | Pending / Under Execution |
| `TEST-A-071` | Public Website & Marketing | `/sell` | `<Sell />` | Pending / Under Execution |
| `TEST-A-072` | Public Website & Marketing | `/app` | `<AppDownload />` | Pending / Under Execution |
| `TEST-A-073` | Public Website & Marketing | `/download` | `<AppDownload />` | Pending / Under Execution |
| `TEST-A-074` | Public Website & Marketing | `/hi` | `<Navigate to="/" replace />` | Pending / Under Execution |
| `TEST-A-075` | Public Website & Marketing | `/machine` | `<Navigate to="/products" replace />` | Pending / Under Execution |
| `TEST-A-076` | Public Website & Marketing | `/machines` | `<Navigate to="/products" replace />` | Pending / Under Execution |
| `TEST-A-077` | Public Website & Marketing | `/machinery` | `<Navigate to="/products" replace />` | Pending / Under Execution |
| `TEST-A-078` | Public Website & Marketing | `*` | `<Navigate to="/" replace />` | Pending / Under Execution |

## 2. Admin Panel Tabs & Specialized Sub-Panels (Sections G, I, J, K, L, M)
| Test ID | Query Tab | Panel Group | Component |
|---|---|---|---|
| `TEST-G-001` | `/admin?tab=overview` | Admin | `frontend/src/components/admin/OverviewTab.tsx` |
| `TEST-G-002` | `/admin?tab=commandCenter` | Admin/DevOps | `frontend/src/components/admin/CommandCenterTab.tsx` |
| `TEST-G-003` | `/admin?tab=autoPilot` | Admin/AI | `frontend/src/components/admin/AIAutoPilotTab.tsx` |
| `TEST-G-004` | `/admin?tab=users` | Admin | `frontend/src/components/admin/UsersTab.tsx` |
| `TEST-G-005` | `/admin?tab=sellers` | Admin/CS | `frontend/src/components/admin/SellersTab.tsx` |
| `TEST-G-006` | `/admin?tab=sellerCertifications` | Admin | `frontend/src/components/admin/SellerCertificationsTab.tsx` |
| `TEST-G-007` | `/admin?tab=trustBadges` | Admin | `frontend/src/components/admin/TrustBadgeRequestsTab.tsx` |
| `TEST-G-008` | `/admin?tab=agents` | Admin/Agent | `frontend/src/components/admin/AgentsTab.tsx` |
| `TEST-G-009` | `/admin?tab=products` | Admin/Catalogue | `frontend/src/components/admin/ProductsTab.tsx` |
| `TEST-G-010` | `/admin?tab=categories` | Admin/Catalogue | `frontend/src/components/admin/CategoriesTab.tsx` |
| `TEST-G-011` | `/admin?tab=catalogueV6` | Admin/Catalogue V6 | `frontend/src/components/admin/v6/CatalogueV6Panel.tsx` |
| `TEST-J-001` | `/admin?tab=orders` | Admin/Logistics | `frontend/src/components/admin/OrdersTab.tsx` |
| `TEST-I-001` | `/admin?tab=returns` | Finance/Logistics | `frontend/src/components/admin/ReturnsRefundsTab.tsx` |
| `TEST-L-001` | `/admin?tab=disputes` | Support/Finance | `frontend/src/components/admin/DisputesTab.tsx` |
| `TEST-L-002` | `/admin?tab=reports` | Support/Moderation | `frontend/src/components/admin/ReportsTab.tsx` |
| `TEST-L-003` | `/admin?tab=reviews` | Moderation | `frontend/src/components/admin/ReviewsTab.tsx` |
| `TEST-L-004` | `/admin?tab=supportTickets` | Support | `frontend/src/components/admin/SupportTicketsTab.tsx` |
| `TEST-I-002` | `/admin?tab=finance` | Finance | `frontend/src/components/admin/FinanceSummaryTab.tsx` |
| `TEST-I-003` | `/admin?tab=reconciliation` | Finance | `frontend/src/components/admin/ReconciliationTab.tsx` |
| `TEST-I-004` | `/admin?tab=payouts` | Finance | `frontend/src/components/admin/PayoutAccountsTab.tsx` |
| `TEST-I-005` | `/admin?tab=teamApprovals` | Finance/Workforce | `frontend/src/components/admin/TeamAndApprovalsTab.tsx` |
| `TEST-G-012` | `/admin?tab=coupons` | Marketing/Admin | `frontend/src/components/admin/CouponsTab.tsx` |
| `TEST-G-013` | `/admin?tab=banners` | Marketing | `frontend/src/components/admin/PromoBannersTab.tsx` |
| `TEST-G-014` | `/admin?tab=bi` | Marketing/BI | `frontend/src/components/admin/BusinessIntelligenceTab.tsx` |
| `TEST-G-015` | `/admin?tab=analytics` | Admin | `frontend/src/components/admin/AnalyticsTab.tsx` |
| `TEST-K-001` | `/admin?tab=securityRisk` | Security | `frontend/src/components/admin/v6/SecurityRiskV6Panel.tsx` |
| `TEST-K-002` | `/admin?tab=compliance` | Compliance | `frontend/src/components/admin/v6/ComplianceV6Panel.tsx` |
| `TEST-K-003` | `/admin?tab=governance` | Security/Governance | `frontend/src/components/admin/GovernanceAndModerationTab.tsx` |
| `TEST-M-001` | `/admin?tab=devops` | DevOps | `frontend/src/components/admin/v6/DevOpsV6Panel.tsx` |
| `TEST-M-002` | `/admin?tab=integrations` | Integrations | `frontend/src/components/admin/v6/IntegrationsV6Panel.tsx` |
| `TEST-M-003` | `/admin?tab=jobsIntegrations` | DevOps/Integrations | `frontend/src/components/admin/JobsAndIntegrationsTab.tsx` |
| `TEST-M-004` | `/admin?tab=systemOps` | DevOps/System | `frontend/src/components/admin/SystemOpsTab.tsx` |
| `TEST-M-005` | `/admin?tab=backupsCost` | DevOps/Finance | `frontend/src/components/admin/BackupsExportsCostTab.tsx` |
| `TEST-J-002` | `/admin?tab=logisticsWarehouse` | Logistics/Warehouse | `frontend/src/components/admin/v6/LogisticsWarehouseV6Panel.tsx` |
| `TEST-E-V6` | `/admin?tab=procurementV6` | B2B Procurement V6 | `frontend/src/components/admin/v6/B2BProcurementV6Panel.tsx` |
| `TEST-G-016` | `/admin?tab=crmGrowth` | CRM/Growth V6 | `frontend/src/components/admin/v6/CrmGrowthV6Panel.tsx` |
| `TEST-G-017` | `/admin?tab=workforceRoles` | Workforce V6 | `frontend/src/components/admin/v6/WorkforceRolesV6Panel.tsx` |

## 3. UI Module Interactive Controls Breakdown (`214` Modules)
| Control Test Group | Source File | Buttons | Links | Inputs | Selects | Textareas | Forms | Uploads | Modals |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `TEST-UI-001` | `frontend/src/components/AICatalogQuality.tsx` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-002` | `frontend/src/components/AICompatibility.tsx` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-003` | `frontend/src/components/AICompatibilityAuto.tsx` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-004` | `frontend/src/components/AILeadScoreBadge.tsx` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-005` | `frontend/src/components/AIPurchasingCopilot.tsx` | 4 | 1 | 4 | 1 | 2 | 0 | 0 | 0 |
| `TEST-UI-006` | `frontend/src/components/AIQuoteComparison.tsx` | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-007` | `frontend/src/components/AIRecommendations.tsx` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-008` | `frontend/src/components/AIRequirementBuilder.tsx` | 1 | 0 | 0 | 0 | 1 | 0 | 0 | 0 |
| `TEST-UI-009` | `frontend/src/components/AIRequirementRFQ.tsx` | 1 | 0 | 0 | 0 | 1 | 0 | 0 | 0 |
| `TEST-UI-010` | `frontend/src/components/AIResultsBanner.tsx` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-011` | `frontend/src/components/AISearchPanel.tsx` | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-012` | `frontend/src/components/AITrustBadge.tsx` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-013` | `frontend/src/components/AccountRulesGuide.tsx` | 7 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-014` | `frontend/src/components/AddressBook.tsx` | 6 | 0 | 8 | 0 | 0 | 1 | 0 | 0 |
| `TEST-UI-015` | `frontend/src/components/AmazonUpiSelector.tsx` | 5 | 0 | 2 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-016` | `frontend/src/components/BharathBot.tsx` | 8 | 0 | 1 | 0 | 0 | 1 | 0 | 0 |
| `TEST-UI-017` | `frontend/src/components/BharathMartLogo.tsx` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-018` | `frontend/src/components/BrandShowcase.tsx` | 0 | 2 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-019` | `frontend/src/components/Breadcrumb.tsx` | 0 | 2 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-020` | `frontend/src/components/BuyBoxMultiSeller.tsx` | 7 | 0 | 5 | 2 | 0 | 1 | 0 | 0 |
| `TEST-UI-021` | `frontend/src/components/CallSellerModal.tsx` | 3 | 2 | 0 | 0 | 0 | 0 | 0 | 1 |
| `TEST-UI-022` | `frontend/src/components/CategoryCard.tsx` | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-023` | `frontend/src/components/CategoryCarousel.tsx` | 4 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-024` | `frontend/src/components/CompareBar.tsx` | 1 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-025` | `frontend/src/components/ConsentBanner.tsx` | 1 | 2 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-026` | `frontend/src/components/CookieConsentBanner.tsx` | 3 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-027` | `frontend/src/components/DealCard.tsx` | 1 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-028` | `frontend/src/components/DeferredVideo.tsx` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-029` | `frontend/src/components/DeliveryCountdown.tsx` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-030` | `frontend/src/components/DeliveryOptions.tsx` | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-031` | `frontend/src/components/DisputeThread.tsx` | 3 | 0 | 1 | 0 | 1 | 1 | 1 | 0 |
| `TEST-UI-032` | `frontend/src/components/EnterpriseVideoBackground.tsx` | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-033` | `frontend/src/components/ErrorBoundary.tsx` | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-034` | `frontend/src/components/EscrowMilestoneTracker.tsx` | 4 | 1 | 3 | 0 | 0 | 1 | 0 | 0 |
| `TEST-UI-035` | `frontend/src/components/FacebookSignInButton.tsx` | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-036` | `frontend/src/components/FloatingWhatsappButton.tsx` | 2 | 3 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-037` | `frontend/src/components/Footer.tsx` | 0 | 25 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-038` | `frontend/src/components/FreightEstimatorWidget.tsx` | 2 | 0 | 4 | 0 | 0 | 1 | 0 | 0 |
| `TEST-UI-039` | `frontend/src/components/FrequentlyBoughtTogether.tsx` | 1 | 0 | 1 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-040` | `frontend/src/components/GoogleSignInButton.tsx` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-041` | `frontend/src/components/Header.tsx` | 14 | 61 | 2 | 0 | 0 | 2 | 0 | 0 |
| `TEST-UI-042` | `frontend/src/components/IndustryCategoryRow.tsx` | 0 | 2 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-043` | `frontend/src/components/InquiryModal.tsx` | 2 | 0 | 2 | 0 | 1 | 1 | 0 | 0 |
| `TEST-UI-044` | `frontend/src/components/InstantBuyDrawer.tsx` | 10 | 0 | 0 | 0 | 0 | 0 | 0 | 2 |
| `TEST-UI-045` | `frontend/src/components/LanguageToggle.tsx` | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-046` | `frontend/src/components/LocationSelector.tsx` | 3 | 0 | 1 | 0 | 0 | 0 | 0 | 1 |
| `TEST-UI-047` | `frontend/src/components/LoginPromptModal.tsx` | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-048` | `frontend/src/components/LoyaltyTab.tsx` | 1 | 0 | 1 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-049` | `frontend/src/components/MachineWizard.tsx` | 5 | 3 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-050` | `frontend/src/components/MembershipTab.tsx` | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-051` | `frontend/src/components/MobileBottomNav.tsx` | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-052` | `frontend/src/components/NotificationBell.tsx` | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-053` | `frontend/src/components/NotificationPreferences.tsx` | 1 | 0 | 1 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-054` | `frontend/src/components/PasswordInput.tsx` | 1 | 0 | 1 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-055` | `frontend/src/components/PincodeEstimator.tsx` | 2 | 0 | 1 | 0 | 0 | 1 | 0 | 0 |
| `TEST-UI-056` | `frontend/src/components/PrimeBadge.tsx` | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-057` | `frontend/src/components/PrivacyDataTab.tsx` | 5 | 1 | 4 | 1 | 0 | 1 | 0 | 0 |
| `TEST-UI-058` | `frontend/src/components/ProductCard.tsx` | 4 | 2 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-059` | `frontend/src/components/ProductQnA.tsx` | 4 | 0 | 3 | 0 | 0 | 1 | 0 | 0 |
| `TEST-UI-060` | `frontend/src/components/ProductReviews.tsx` | 10 | 0 | 1 | 0 | 1 | 1 | 1 | 1 |
| `TEST-UI-061` | `frontend/src/components/ProductStructuredData.tsx` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-062` | `frontend/src/components/PromoBanner.tsx` | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-063` | `frontend/src/components/PromoBannerCarousel.tsx` | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-064` | `frontend/src/components/QuotationThreadList.tsx` | 10 | 0 | 8 | 1 | 1 | 2 | 0 | 0 |
| `TEST-UI-065` | `frontend/src/components/RecentlyViewed.tsx` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-066` | `frontend/src/components/RelatedProducts.tsx` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-067` | `frontend/src/components/ReportButton.tsx` | 3 | 0 | 0 | 0 | 1 | 0 | 0 | 0 |
| `TEST-UI-068` | `frontend/src/components/RequestSampleButton.tsx` | 4 | 0 | 1 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-069` | `frontend/src/components/ResponseRateBadge.tsx` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-070` | `frontend/src/components/RouteErrorBoundary.tsx` | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-071` | `frontend/src/components/SavedPaymentMethods.tsx` | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-072` | `frontend/src/components/SearchAutocomplete.tsx` | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-073` | `frontend/src/components/SocialProofBadge.tsx` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-074` | `frontend/src/components/StartSellingBanner.tsx` | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-075` | `frontend/src/components/StockNotifyButton.tsx` | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-076` | `frontend/src/components/SubscribeAndSaveOption.tsx` | 4 | 0 | 1 | 2 | 0 | 1 | 0 | 0 |
| `TEST-UI-077` | `frontend/src/components/SubscriptionsTab.tsx` | 4 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-078` | `frontend/src/components/SupportTab.tsx` | 9 | 0 | 3 | 2 | 1 | 0 | 0 | 0 |
| `TEST-UI-079` | `frontend/src/components/ThemeToggle.tsx` | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-080` | `frontend/src/components/TopCitiesGrid.tsx` | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-081` | `frontend/src/components/TrendingCategoriesMirrorCarousel.tsx` | 6 | 4 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-082` | `frontend/src/components/TrustBadges.tsx` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-083` | `frontend/src/components/TrustedBrandsStrip.tsx` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-084` | `frontend/src/components/TurnkeyLineEstimator.tsx` | 5 | 0 | 4 | 0 | 0 | 1 | 0 | 0 |
| `TEST-UI-085` | `frontend/src/components/UpiPaymentModal.tsx` | 5 | 3 | 1 | 0 | 0 | 0 | 0 | 2 |
| `TEST-UI-086` | `frontend/src/components/UpiQrCode.tsx` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-087` | `frontend/src/components/VisualSearchModal.tsx` | 5 | 0 | 1 | 0 | 0 | 0 | 1 | 1 |
| `TEST-UI-088` | `frontend/src/components/admin/AIAutoPilotTab.tsx` | 9 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-089` | `frontend/src/components/admin/AdminLayout.tsx` | 6 | 1 | 0 | 0 | 0 | 0 | 0 | 1 |
| `TEST-UI-090` | `frontend/src/components/admin/AgentsTab.tsx` | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-091` | `frontend/src/components/admin/AnalyticsTab.tsx` | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-092` | `frontend/src/components/admin/BackupsExportsCostTab.tsx` | 4 | 0 | 0 | 2 | 0 | 0 | 0 | 0 |
| `TEST-UI-093` | `frontend/src/components/admin/BusinessIntelligenceTab.tsx` | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 0 |
| `TEST-UI-094` | `frontend/src/components/admin/CategoriesTab.tsx` | 1 | 0 | 2 | 1 | 0 | 1 | 0 | 0 |
| `TEST-UI-095` | `frontend/src/components/admin/CommandCenterTab.tsx` | 1 | 0 | 4 | 4 | 0 | 0 | 0 | 0 |
| `TEST-UI-096` | `frontend/src/components/admin/CommercialMarketingV5Tab.tsx` | 15 | 0 | 4 | 1 | 0 | 2 | 0 | 0 |
| `TEST-UI-097` | `frontend/src/components/admin/CouponsTab.tsx` | 1 | 0 | 6 | 1 | 0 | 1 | 0 | 0 |
| `TEST-UI-098` | `frontend/src/components/admin/DisputesTab.tsx` | 3 | 0 | 1 | 0 | 1 | 0 | 0 | 0 |
| `TEST-UI-099` | `frontend/src/components/admin/FinanceSummaryTab.tsx` | 12 | 0 | 2 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-100` | `frontend/src/components/admin/GovernanceAndModerationTab.tsx` | 13 | 0 | 5 | 1 | 0 | 3 | 0 | 0 |
| `TEST-UI-101` | `frontend/src/components/admin/JobsAndIntegrationsTab.tsx` | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-102` | `frontend/src/components/admin/OrdersTab.tsx` | 3 | 0 | 1 | 1 | 0 | 1 | 0 | 0 |
| `TEST-UI-103` | `frontend/src/components/admin/OverviewTab.tsx` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-104` | `frontend/src/components/admin/PayoutAccountsTab.tsx` | 0 | 0 | 1 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-105` | `frontend/src/components/admin/ProductsTab.tsx` | 2 | 0 | 1 | 0 | 0 | 1 | 0 | 0 |
| `TEST-UI-106` | `frontend/src/components/admin/PromoBannersTab.tsx` | 1 | 0 | 12 | 0 | 0 | 1 | 0 | 0 |
| `TEST-UI-107` | `frontend/src/components/admin/ReconciliationTab.tsx` | 7 | 0 | 5 | 3 | 0 | 2 | 0 | 0 |
| `TEST-UI-108` | `frontend/src/components/admin/ReportsTab.tsx` | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-109` | `frontend/src/components/admin/ReturnsRefundsTab.tsx` | 7 | 0 | 1 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-110` | `frontend/src/components/admin/ReviewsTab.tsx` | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-111` | `frontend/src/components/admin/SellerCertificationsTab.tsx` | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-112` | `frontend/src/components/admin/SellersTab.tsx` | 3 | 0 | 2 | 0 | 0 | 1 | 0 | 0 |
| `TEST-UI-113` | `frontend/src/components/admin/SupportTicketsTab.tsx` | 1 | 0 | 3 | 2 | 0 | 0 | 0 | 0 |
| `TEST-UI-114` | `frontend/src/components/admin/SystemOpsTab.tsx` | 7 | 0 | 2 | 2 | 0 | 0 | 0 | 0 |
| `TEST-UI-115` | `frontend/src/components/admin/TeamAndApprovalsTab.tsx` | 0 | 0 | 3 | 3 | 0 | 1 | 0 | 0 |
| `TEST-UI-116` | `frontend/src/components/admin/TrustBadgeRequestsTab.tsx` | 0 | 1 | 1 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-117` | `frontend/src/components/admin/UsersTab.tsx` | 4 | 0 | 1 | 1 | 0 | 1 | 0 | 0 |
| `TEST-UI-118` | `frontend/src/components/admin/WorkflowAutomationTab.tsx` | 0 | 0 | 6 | 3 | 0 | 1 | 0 | 0 |
| `TEST-UI-119` | `frontend/src/components/admin/shared.tsx` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-120` | `frontend/src/components/admin/v6/B2BProcurementV6Panel.tsx` | 5 | 0 | 1 | 0 | 0 | 1 | 0 | 0 |
| `TEST-UI-121` | `frontend/src/components/admin/v6/CatalogueV6Panel.tsx` | 16 | 0 | 10 | 3 | 0 | 4 | 0 | 0 |
| `TEST-UI-122` | `frontend/src/components/admin/v6/ComplianceV6Panel.tsx` | 18 | 0 | 15 | 6 | 1 | 5 | 0 | 0 |
| `TEST-UI-123` | `frontend/src/components/admin/v6/CrmGrowthV6Panel.tsx` | 9 | 0 | 5 | 4 | 0 | 3 | 0 | 0 |
| `TEST-UI-124` | `frontend/src/components/admin/v6/DevOpsV6Panel.tsx` | 12 | 0 | 10 | 3 | 0 | 2 | 0 | 0 |
| `TEST-UI-125` | `frontend/src/components/admin/v6/IntegrationsV6Panel.tsx` | 7 | 0 | 6 | 3 | 0 | 2 | 0 | 0 |
| `TEST-UI-126` | `frontend/src/components/admin/v6/LogisticsWarehouseV6Panel.tsx` | 8 | 0 | 4 | 3 | 0 | 2 | 0 | 0 |
| `TEST-UI-127` | `frontend/src/components/admin/v6/SecurityRiskV6Panel.tsx` | 15 | 0 | 9 | 5 | 1 | 3 | 0 | 0 |
| `TEST-UI-128` | `frontend/src/components/admin/v6/V6Shared.tsx` | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-129` | `frontend/src/components/admin/v6/WorkforceRolesV6Panel.tsx` | 11 | 0 | 14 | 2 | 0 | 4 | 0 | 0 |
| `TEST-UI-130` | `frontend/src/components/buyer/AccountSecurityTab.tsx` | 5 | 0 | 2 | 0 | 0 | 2 | 0 | 0 |
| `TEST-UI-131` | `frontend/src/components/buyer/B2BProcurementTab.tsx` | 15 | 0 | 15 | 7 | 0 | 5 | 0 | 0 |
| `TEST-UI-132` | `frontend/src/components/buyer/BuyerAssistantTab.tsx` | 1 | 0 | 1 | 0 | 0 | 1 | 0 | 0 |
| `TEST-UI-133` | `frontend/src/components/buyer/BuyerBusinessProfileTab.tsx` | 4 | 0 | 11 | 2 | 0 | 1 | 0 | 0 |
| `TEST-UI-134` | `frontend/src/components/buyer/QuotationsCompare.tsx` | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-135` | `frontend/src/components/motion/CenterstageSpotlightZoom.tsx` | 7 | 2 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-136` | `frontend/src/components/motion/MotionCursorAura.tsx` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-137` | `frontend/src/components/motion/MotionHero.tsx` | 1 | 3 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-138` | `frontend/src/components/motion/PerspectiveCardsMotion.tsx` | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-139` | `frontend/src/components/motion/ScrollytellingMotion.tsx` | 1 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-140` | `frontend/src/components/motion/VirtualStudioShowroom.tsx` | 6 | 2 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-141` | `frontend/src/components/seller/AIAutoFillProduct.tsx` | 2 | 0 | 1 | 0 | 0 | 0 | 1 | 0 |
| `TEST-UI-142` | `frontend/src/components/seller/AICatalogQualityAuto.tsx` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-143` | `frontend/src/components/seller/AILeadScoreAuto.tsx` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-144` | `frontend/src/components/seller/AITrustBadgeAuto.tsx` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-145` | `frontend/src/components/seller/AdsManagerTab.tsx` | 6 | 0 | 8 | 2 | 0 | 1 | 0 | 0 |
| `TEST-UI-146` | `frontend/src/components/seller/AnalyticsTab.tsx` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-147` | `frontend/src/components/seller/ApiKeysTab.tsx` | 8 | 0 | 4 | 1 | 0 | 1 | 0 | 0 |
| `TEST-UI-148` | `frontend/src/components/seller/BoostTab.tsx` | 2 | 0 | 1 | 1 | 0 | 0 | 0 | 0 |
| `TEST-UI-149` | `frontend/src/components/seller/BrandStoreTab.tsx` | 5 | 1 | 6 | 0 | 4 | 1 | 0 | 0 |
| `TEST-UI-150` | `frontend/src/components/seller/BulkUploadPanel.tsx` | 1 | 0 | 1 | 0 | 0 | 0 | 1 | 0 |
| `TEST-UI-151` | `frontend/src/components/seller/CompanyProfileTab.tsx` | 5 | 0 | 10 | 0 | 1 | 0 | 3 | 0 |
| `TEST-UI-152` | `frontend/src/components/seller/FacilityAndCertifications.tsx` | 4 | 0 | 5 | 0 | 0 | 0 | 2 | 0 |
| `TEST-UI-153` | `frontend/src/components/seller/FinancialStatementsTab.tsx` | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-154` | `frontend/src/components/seller/InventoryExceptionsPanel.tsx` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-155` | `frontend/src/components/seller/InventoryIntelligenceTab.tsx` | 6 | 0 | 7 | 1 | 1 | 2 | 0 | 0 |
| `TEST-UI-156` | `frontend/src/components/seller/LeadManagerCrmTab.tsx` | 11 | 1 | 5 | 2 | 0 | 1 | 0 | 0 |
| `TEST-UI-157` | `frontend/src/components/seller/ListingIqTab.tsx` | 3 | 0 | 3 | 0 | 1 | 0 | 0 | 0 |
| `TEST-UI-158` | `frontend/src/components/seller/PayoutAccountTab.tsx` | 1 | 0 | 5 | 1 | 0 | 0 | 0 | 0 |
| `TEST-UI-159` | `frontend/src/components/seller/PricingIntelligenceTab.tsx` | 2 | 0 | 2 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-160` | `frontend/src/components/seller/ProductManager.tsx` | 8 | 1 | 21 | 3 | 1 | 1 | 2 | 0 |
| `TEST-UI-161` | `frontend/src/components/seller/QuotationBuilderModal.tsx` | 5 | 0 | 12 | 1 | 1 | 1 | 0 | 1 |
| `TEST-UI-162` | `frontend/src/components/seller/ReturnsTab.tsx` | 11 | 0 | 1 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-163` | `frontend/src/components/seller/ReviewsTab.tsx` | 1 | 0 | 1 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-164` | `frontend/src/components/seller/SellerLayout.tsx` | 7 | 1 | 0 | 0 | 0 | 0 | 0 | 1 |
| `TEST-UI-165` | `frontend/src/components/seller/SellerSamplesTab.tsx` | 0 | 0 | 2 | 0 | 1 | 0 | 0 | 0 |
| `TEST-UI-166` | `frontend/src/components/seller/SellerTasksTab.tsx` | 1 | 0 | 1 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-167` | `frontend/src/components/seller/SendQuotationForm.tsx` | 2 | 0 | 4 | 0 | 1 | 1 | 0 | 0 |
| `TEST-UI-168` | `frontend/src/components/seller/SubscriptionTab.tsx` | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-169` | `frontend/src/components/seller/WarehouseExpansionTab.tsx` | 8 | 0 | 12 | 11 | 0 | 6 | 0 | 0 |
| `TEST-UI-170` | `frontend/src/components/shared/ListRow.tsx` | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-171` | `frontend/src/pages/About.tsx` | 0 | 4 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-172` | `frontend/src/pages/AccountHelp.tsx` | 0 | 2 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-173` | `frontend/src/pages/AdminPanel.tsx` | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-174` | `frontend/src/pages/AgentDashboard.tsx` | 3 | 2 | 5 | 0 | 1 | 1 | 0 | 0 |
| `TEST-UI-175` | `frontend/src/pages/AppDownload.tsx` | 1 | 4 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-176` | `frontend/src/pages/BookService.tsx` | 4 | 3 | 6 | 1 | 1 | 1 | 0 | 0 |
| `TEST-UI-177` | `frontend/src/pages/BuyerDashboard.tsx` | 30 | 2 | 4 | 2 | 0 | 0 | 1 | 0 |
| `TEST-UI-178` | `frontend/src/pages/Careers.tsx` | 2 | 2 | 4 | 0 | 0 | 1 | 0 | 0 |
| `TEST-UI-179` | `frontend/src/pages/Cart.tsx` | 9 | 2 | 1 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-180` | `frontend/src/pages/CategoryListing.tsx` | 7 | 1 | 10 | 2 | 0 | 0 | 0 | 0 |
| `TEST-UI-181` | `frontend/src/pages/ChatPage.tsx` | 6 | 4 | 3 | 0 | 0 | 1 | 1 | 0 |
| `TEST-UI-182` | `frontend/src/pages/Checkout.tsx` | 10 | 0 | 7 | 0 | 1 | 0 | 0 | 1 |
| `TEST-UI-183` | `frontend/src/pages/ClientPanel.tsx` | 7 | 5 | 0 | 0 | 0 | 0 | 0 | 1 |
| `TEST-UI-184` | `frontend/src/pages/Compare.tsx` | 12 | 4 | 5 | 0 | 1 | 1 | 0 | 1 |
| `TEST-UI-185` | `frontend/src/pages/Contact.tsx` | 2 | 12 | 5 | 1 | 1 | 1 | 0 | 0 |
| `TEST-UI-186` | `frontend/src/pages/Deals.tsx` | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 0 |
| `TEST-UI-187` | `frontend/src/pages/DistributorPortal.tsx` | 4 | 0 | 5 | 1 | 0 | 0 | 0 | 1 |
| `TEST-UI-188` | `frontend/src/pages/Faq.tsx` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-189` | `frontend/src/pages/FatPortal.tsx` | 2 | 1 | 1 | 0 | 0 | 0 | 0 | 1 |
| `TEST-UI-190` | `frontend/src/pages/ForgotPassword.tsx` | 1 | 2 | 1 | 0 | 0 | 1 | 0 | 0 |
| `TEST-UI-191` | `frontend/src/pages/Home.tsx` | 18 | 25 | 3 | 1 | 1 | 1 | 0 | 2 |
| `TEST-UI-192` | `frontend/src/pages/Industries.tsx` | 3 | 6 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-193` | `frontend/src/pages/Login.tsx` | 11 | 5 | 4 | 0 | 0 | 4 | 0 | 0 |
| `TEST-UI-194` | `frontend/src/pages/PostBuyRequirement.tsx` | 12 | 2 | 15 | 3 | 1 | 3 | 1 | 2 |
| `TEST-UI-195` | `frontend/src/pages/Privacy.tsx` | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-196` | `frontend/src/pages/ProductDetail.tsx` | 23 | 7 | 7 | 1 | 1 | 2 | 0 | 2 |
| `TEST-UI-197` | `frontend/src/pages/QualityInfrastructure.tsx` | 0 | 4 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-198` | `frontend/src/pages/ResetPassword.tsx` | 1 | 1 | 0 | 0 | 0 | 1 | 0 | 0 |
| `TEST-UI-199` | `frontend/src/pages/RoiCalculator.tsx` | 5 | 2 | 10 | 0 | 0 | 1 | 0 | 1 |
| `TEST-UI-200` | `frontend/src/pages/SearchResults.tsx` | 5 | 1 | 11 | 1 | 0 | 0 | 0 | 0 |
| `TEST-UI-201` | `frontend/src/pages/Sell.tsx` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-202` | `frontend/src/pages/SellerDashboard.tsx` | 29 | 1 | 34 | 3 | 1 | 2 | 3 | 0 |
| `TEST-UI-203` | `frontend/src/pages/SellerStorefront.tsx` | 9 | 3 | 4 | 1 | 1 | 1 | 0 | 0 |
| `TEST-UI-204` | `frontend/src/pages/ServicePanel.tsx` | 5 | 2 | 1 | 0 | 0 | 0 | 0 | 1 |
| `TEST-UI-205` | `frontend/src/pages/SharedQuotationPage.tsx` | 0 | 2 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-206` | `frontend/src/pages/Signup.tsx` | 2 | 4 | 10 | 2 | 0 | 1 | 0 | 0 |
| `TEST-UI-207` | `frontend/src/pages/SupplierPanel.tsx` | 6 | 1 | 5 | 0 | 0 | 0 | 1 | 1 |
| `TEST-UI-208` | `frontend/src/pages/Suppliers.tsx` | 2 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-209` | `frontend/src/pages/SupportPage.tsx` | 9 | 1 | 2 | 2 | 1 | 2 | 0 | 0 |
| `TEST-UI-210` | `frontend/src/pages/Terms.tsx` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-211` | `frontend/src/pages/Testimonials.tsx` | 1 | 4 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-212` | `frontend/src/pages/TrackOrder.tsx` | 1 | 0 | 2 | 0 | 0 | 1 | 0 | 0 |
| `TEST-UI-213` | `frontend/src/pages/TurnkeySolutions.tsx` | 1 | 5 | 0 | 0 | 0 | 0 | 0 | 0 |
| `TEST-UI-214` | `frontend/src/pages/Wishlist.tsx` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |

## 4. Mobile Application Screens (`Section N` — `36` Screens)
| Test ID | Screen File | Touchables / Inputs |
|---|---|---:|
| `TEST-N-001` | `mobile/src/screens/AccountScreen.js` | 29 |
| `TEST-N-002` | `mobile/src/screens/AdminOpsScreen.js` | 3 |
| `TEST-N-003` | `mobile/src/screens/BookServiceScreen.js` | 11 |
| `TEST-N-004` | `mobile/src/screens/BuyerAssistantScreen.js` | 2 |
| `TEST-N-005` | `mobile/src/screens/BuyerBusinessProfileScreen.js` | 10 |
| `TEST-N-006` | `mobile/src/screens/CareersScreen.js` | 11 |
| `TEST-N-007` | `mobile/src/screens/CartScreen.js` | 8 |
| `TEST-N-008` | `mobile/src/screens/ChatListScreen.js` | 1 |
| `TEST-N-009` | `mobile/src/screens/ChatScreen.js` | 6 |
| `TEST-N-010` | `mobile/src/screens/CheckoutScreen.js` | 30 |
| `TEST-N-011` | `mobile/src/screens/DealsScreen.js` | 2 |
| `TEST-N-012` | `mobile/src/screens/DisputeDetailScreen.js` | 4 |
| `TEST-N-013` | `mobile/src/screens/DisputesScreen.js` | 1 |
| `TEST-N-014` | `mobile/src/screens/HomeScreen.js` | 29 |
| `TEST-N-015` | `mobile/src/screens/InquiriesScreen.js` | 1 |
| `TEST-N-016` | `mobile/src/screens/InquiryThreadScreen.js` | 12 |
| `TEST-N-017` | `mobile/src/screens/LegalSafetyScreen.js` | 9 |
| `TEST-N-018` | `mobile/src/screens/LoginScreen.js` | 4 |
| `TEST-N-019` | `mobile/src/screens/LoyaltyRewardsScreen.js` | 1 |
| `TEST-N-020` | `mobile/src/screens/MenuScreen.js` | 7 |
| `TEST-N-021` | `mobile/src/screens/MyRfqsScreen.js` | 8 |
| `TEST-N-022` | `mobile/src/screens/OrderDetailScreen.js` | 5 |
| `TEST-N-023` | `mobile/src/screens/OrdersScreen.js` | 10 |
| `TEST-N-024` | `mobile/src/screens/PostRfqScreen.js` | 12 |
| `TEST-N-025` | `mobile/src/screens/PrimeMembershipScreen.js` | 2 |
| `TEST-N-026` | `mobile/src/screens/PrivacyScreen.js` | 6 |
| `TEST-N-027` | `mobile/src/screens/ProductDetailScreen.js` | 11 |
| `TEST-N-028` | `mobile/src/screens/ProfileScreen.js` | 17 |
| `TEST-N-029` | `mobile/src/screens/RoiCalculatorScreen.js` | 7 |
| `TEST-N-030` | `mobile/src/screens/SellerBulkUploadScreen.js` | 2 |
| `TEST-N-031` | `mobile/src/screens/SellerHubScreen.js` | 22 |
| `TEST-N-032` | `mobile/src/screens/SellerOperationsScreen.js` | 2 |
| `TEST-N-033` | `mobile/src/screens/SellerTasksScreen.js` | 2 |
| `TEST-N-034` | `mobile/src/screens/SubscriptionsScreen.js` | 3 |
| `TEST-N-035` | `mobile/src/screens/SupportScreen.js` | 10 |
| `TEST-N-036` | `mobile/src/screens/TurnkeyLineScreen.js` | 7 |

## 5. Backend API Endpoints (`Section O` — `673` Endpoints across `91` Route Files)
| Test ID | Route File | Mount Prefix(es) | Method | Sub-Path |
|---|---|---|---|---|
| `TEST-O-001` | `address.routes.ts` | `/api/addresses` | `GET` | `/` |
| `TEST-O-002` | `address.routes.ts` | `/api/addresses` | `POST` | `/` |
| `TEST-O-003` | `address.routes.ts` | `/api/addresses` | `PATCH` | `/:id` |
| `TEST-O-004` | `address.routes.ts` | `/api/addresses` | `DELETE` | `/:id` |
| `TEST-O-005` | `admin.routes.ts` | `/api/admin` | `GET` | `/sellers/pending` |
| `TEST-O-006` | `admin.routes.ts` | `/api/admin` | `PATCH` | `/sellers/:id/status` |
| `TEST-O-007` | `admin.routes.ts` | `/api/admin` | `GET` | `/sellers/verification/pending` |
| `TEST-O-008` | `admin.routes.ts` | `/api/admin` | `PATCH` | `/sellers/:id/verification` |
| `TEST-O-009` | `admin.routes.ts` | `/api/admin` | `GET` | `/seller-certifications` |
| `TEST-O-010` | `admin.routes.ts` | `/api/admin` | `PATCH` | `/seller-certifications/:id/decision` |
| `TEST-O-011` | `admin.routes.ts` | `/api/admin` | `GET` | `/media-violations` |
| `TEST-O-012` | `admin.routes.ts` | `/api/admin` | `GET` | `/trust-badge-requests` |
| `TEST-O-013` | `admin.routes.ts` | `/api/admin` | `PATCH` | `/trust-badge-requests/:id/decision` |
| `TEST-O-014` | `admin.routes.ts` | `/api/admin` | `GET` | `/products/pending` |
| `TEST-O-015` | `admin.routes.ts` | `/api/admin` | `PATCH` | `/products/:id/status` |
| `TEST-O-016` | `admin.routes.ts` | `/api/admin` | `GET` | `/stats` |
| `TEST-O-017` | `admin.routes.ts` | `/api/admin` | `PATCH` | `/sellers/:id/feature` |
| `TEST-O-018` | `admin.routes.ts` | `/api/admin` | `GET` | `/sellers/featured` |
| `TEST-O-019` | `admin.routes.ts` | `/api/admin` | `GET` | `/reports` |
| `TEST-O-020` | `admin.routes.ts` | `/api/admin` | `PATCH` | `/reports/:id/status` |
| `TEST-O-021` | `admin.routes.ts` | `/api/admin` | `GET` | `/users` |
| `TEST-O-022` | `admin.routes.ts` | `/api/admin` | `PATCH` | `/users/:id/ban` |
| `TEST-O-023` | `admin.routes.ts` | `/api/admin` | `PATCH` | `/users/:id/role` |
| `TEST-O-024` | `admin.routes.ts` | `/api/admin` | `GET` | `/sellers` |
| `TEST-O-025` | `admin.routes.ts` | `/api/admin` | `GET` | `/agents` |
| `TEST-O-026` | `admin.routes.ts` | `/api/admin` | `PATCH` | `/agents/:id/status` |
| `TEST-O-027` | `admin.routes.ts` | `/api/admin` | `GET` | `/products` |
| `TEST-O-028` | `admin.routes.ts` | `/api/admin` | `DELETE` | `/products/:id` |
| `TEST-O-029` | `admin.routes.ts` | `/api/admin` | `GET` | `/orders` |
| `TEST-O-030` | `admin.routes.ts` | `/api/admin` | `GET` | `/reviews` |
| `TEST-O-031` | `admin.routes.ts` | `/api/admin` | `DELETE` | `/reviews/:id` |
| `TEST-O-032` | `admin.routes.ts` | `/api/admin` | `POST` | `/orders/:id/reconcile-cod` |
| `TEST-O-033` | `admin.routes.ts` | `/api/admin` | `GET` | `/queue-metrics` |
| `TEST-O-034` | `admin.routes.ts` | `/api/admin` | `GET` | `/auto-pilot/status` |
| `TEST-O-035` | `admin.routes.ts` | `/api/admin` | `POST` | `/auto-pilot/toggle` |
| `TEST-O-036` | `admin.routes.ts` | `/api/admin` | `POST` | `/auto-pilot/sweep` |
| `TEST-O-037` | `admin.routes.ts` | `/api/admin` | `POST` | `/sellers/auto-audit` |
| `TEST-O-038` | `admin.routes.ts` | `/api/admin` | `POST` | `/agents/auto-audit` |
| `TEST-O-039` | `admin.routes.ts` | `/api/admin` | `POST` | `/products/auto-audit` |
| `TEST-O-040` | `adminV2.routes.ts` | `/api/admin/v2` | `GET` | `/platform-config` |
| `TEST-O-041` | `adminV2.routes.ts` | `/api/admin/v2` | `PUT` | `/platform-config` |
| `TEST-O-042` | `adminV2.routes.ts` | `/api/admin/v2` | `PATCH` | `/sellers/:id/commission` |
| `TEST-O-043` | `adminV2.routes.ts` | `/api/admin/v2` | `GET` | `/ad-campaigns` |
| `TEST-O-044` | `adminV2.routes.ts` | `/api/admin/v2` | `PATCH` | `/ad-campaigns/:id/review` |
| `TEST-O-045` | `adminV2.routes.ts` | `/api/admin/v2` | `GET` | `/moderation/overview` |
| `TEST-O-046` | `adminV2.routes.ts` | `/api/admin/v2` | `PATCH` | `/buyer-profiles/:id/verify` |
| `TEST-O-047` | `adminV2.routes.ts` | `/api/admin/v2` | `PATCH` | `/rfqs/:id/moderate` |
| `TEST-O-048` | `adminV2.routes.ts` | `/api/admin/v2` | `PATCH` | `/users/:id/role` |
| `TEST-O-049` | `ads.routes.ts` | `/api/ads` | `GET` | `/sponsored` |
| `TEST-O-050` | `ads.routes.ts` | `/api/ads` | `POST` | `/events` |
| `TEST-O-051` | `ads.routes.ts` | `/api/ads` | `GET` | `/campaigns/mine` |
| `TEST-O-052` | `ads.routes.ts` | `/api/ads` | `POST` | `/campaigns` |
| `TEST-O-053` | `ads.routes.ts` | `/api/ads` | `PATCH` | `/campaigns/:id/status` |
| `TEST-O-054` | `agent.routes.ts` | `/api/agents` | `GET` | `/me/profile` |
| `TEST-O-055` | `agent.routes.ts` | `/api/agents` | `PUT` | `/me/profile` |
| `TEST-O-056` | `aiAutoFill.routes.ts` | `/api/ai-autofill` | `POST` | `/extract` |
| `TEST-O-057` | `aiMajor.routes.ts` | `/api/ai/v5` | `POST` | `/core/understand` |
| `TEST-O-058` | `aiMajor.routes.ts` | `/api/ai/v5` | `POST` | `/core/decide` |
| `TEST-O-059` | `aiMajor.routes.ts` | `/api/ai/v5` | `POST` | `/procurement/create` |
| `TEST-O-060` | `aiMajor.routes.ts` | `/api/ai/v5` | `POST` | `/procurement/shortlist` |
| `TEST-O-061` | `aiMajor.routes.ts` | `/api/ai/v5` | `POST` | `/procurement/rfq-draft` |
| `TEST-O-062` | `aiMajor.routes.ts` | `/api/ai/v5` | `POST` | `/procurement/compare-quotes` |
| `TEST-O-063` | `aiMajor.routes.ts` | `/api/ai/v5` | `POST` | `/trust/seller` |
| `TEST-O-064` | `aiMajor.routes.ts` | `/api/ai/v5` | `POST` | `/trust/buyer` |
| `TEST-O-065` | `aiMajor.routes.ts` | `/api/ai/v5` | `POST` | `/catalog/analyze` |
| `TEST-O-066` | `aiMajor.routes.ts` | `/api/ai/v5` | `POST` | `/price/analyze` |
| `TEST-O-067` | `aiMajor.routes.ts` | `/api/ai/v5` | `POST` | `/compatibility/check` |
| `TEST-O-068` | `aiMajor.routes.ts` | `/api/ai/v5` | `POST` | `/events` |
| `TEST-O-069` | `aiProduction.routes.ts` | `/api/ai` | `POST` | `/catalog/normalize` |
| `TEST-O-070` | `aiProduction.routes.ts` | `/api/ai` | `POST` | `/catalog/quality-score` |
| `TEST-O-071` | `aiProduction.routes.ts` | `/api/ai` | `POST` | `/catalog/duplicate-check` |
| `TEST-O-072` | `aiProduction.routes.ts` | `/api/ai` | `POST` | `/quotes/compare` |
| `TEST-O-073` | `aiProduction.routes.ts` | `/api/ai` | `POST` | `/leads/score` |
| `TEST-O-074` | `aiProduction.routes.ts` | `/api/ai` | `POST` | `/rfq/match-suppliers` |
| `TEST-O-075` | `aiProduction.routes.ts` | `/api/ai` | `POST` | `/rfq/rank-suppliers` |
| `TEST-O-076` | `aiProduction.routes.ts` | `/api/ai` | `POST` | `/image/search` |
| `TEST-O-077` | `aiProduction.routes.ts` | `/api/ai` | `POST` | `/voice/transcribe` |
| `TEST-O-078` | `aiProduction.routes.ts` | `/api/ai` | `POST` | `/translate` |
| `TEST-O-079` | `aiSearch.routes.ts` | `/api/ai-search` | `POST` | `/search` |
| `TEST-O-080` | `aiSearch.routes.ts` | `/api/ai-search` | `POST` | `/parse-requirement` |
| `TEST-O-081` | `aiSearch.routes.ts` | `/api/ai-search` | `POST` | `/match-suppliers` |
| `TEST-O-082` | `aiSearch.routes.ts` | `/api/ai-search` | `POST` | `/events` |
| `TEST-O-083` | `aiSearch.routes.ts` | `/api/ai-search` | `POST` | `/reindex` |
| `TEST-O-084` | `analytics.routes.ts` | `/api/analytics` | `POST` | `/whatsapp-click` |
| `TEST-O-085` | `analytics.routes.ts` | `/api/analytics` | `POST` | `/call-click` |
| `TEST-O-086` | `analytics.routes.ts` | `/api/analytics` | `GET` | `/seller/:sellerId/response-rate` |
| `TEST-O-087` | `analytics.routes.ts` | `/api/analytics` | `GET` | `/seller/me` |
| `TEST-O-088` | `auth.routes.ts` | `/api/auth` | `POST` | `/register` |
| `TEST-O-089` | `auth.routes.ts` | `/api/auth` | `POST` | `/login` |
| `TEST-O-090` | `auth.routes.ts` | `/api/auth` | `POST` | `/google` |
| `TEST-O-091` | `auth.routes.ts` | `/api/auth` | `POST` | `/facebook` |
| `TEST-O-092` | `auth.routes.ts` | `/api/auth` | `POST` | `/forgot-password` |
| `TEST-O-093` | `auth.routes.ts` | `/api/auth` | `POST` | `/reset-password` |
| `TEST-O-094` | `auth.routes.ts` | `/api/auth` | `GET` | `/otp/latest` |
| `TEST-O-095` | `auth.routes.ts` | `/api/auth` | `POST` | `/otp/request` |
| `TEST-O-096` | `auth.routes.ts` | `/api/auth` | `POST` | `/otp/verify` |
| `TEST-O-097` | `auth.routes.ts` | `/api/auth` | `POST` | `/refresh` |
| `TEST-O-098` | `auth.routes.ts` | `/api/auth` | `POST` | `/mfa/challenge` |
| `TEST-O-099` | `auth.routes.ts` | `/api/auth` | `POST` | `/logout` |
| `TEST-O-100` | `auth.routes.ts` | `/api/auth` | `GET` | `/me` |
| `TEST-O-101` | `auth.routes.ts` | `/api/auth` | `PATCH` | `/me` |
| `TEST-O-102` | `auth.routes.ts` | `/api/auth` | `POST` | `/switch-role` |
| `TEST-O-103` | `b2bProcurement.routes.ts` | `/api/procurement` | `GET` | `/context` |
| `TEST-O-104` | `b2bProcurement.routes.ts` | `/api/procurement` | `POST` | `/departments` |
| `TEST-O-105` | `b2bProcurement.routes.ts` | `/api/procurement` | `POST` | `/members` |
| `TEST-O-106` | `b2bProcurement.routes.ts` | `/api/procurement` | `PATCH` | `/members/:id` |
| `TEST-O-107` | `b2bProcurement.routes.ts` | `/api/procurement` | `GET` | `/lists` |
| `TEST-O-108` | `b2bProcurement.routes.ts` | `/api/procurement` | `POST` | `/lists` |
| `TEST-O-109` | `b2bProcurement.routes.ts` | `/api/procurement` | `POST` | `/bulk-reorder` |
| `TEST-O-110` | `b2bProcurement.routes.ts` | `/api/procurement` | `GET` | `/requisitions` |
| `TEST-O-111` | `b2bProcurement.routes.ts` | `/api/procurement` | `POST` | `/requisitions` |
| `TEST-O-112` | `b2bProcurement.routes.ts` | `/api/procurement` | `POST` | `/requisitions/:id/submit` |
| `TEST-O-113` | `b2bProcurement.routes.ts` | `/api/procurement` | `POST` | `/requisitions/:id/decide` |
| `TEST-O-114` | `b2bProcurement.routes.ts` | `/api/procurement` | `POST` | `/requisitions/:id/convert-to-po` |
| `TEST-O-115` | `b2bProcurement.routes.ts` | `/api/procurement` | `GET` | `/purchase-orders` |
| `TEST-O-116` | `b2bProcurement.routes.ts` | `/api/procurement` | `POST` | `/purchase-orders` |
| `TEST-O-117` | `b2bProcurement.routes.ts` | `/api/procurement` | `POST` | `/purchase-orders/:id/decide` |
| `TEST-O-118` | `b2bProcurement.routes.ts` | `/api/procurement` | `POST` | `/purchase-orders/:id/issue` |
| `TEST-O-119` | `b2bProcurement.routes.ts` | `/api/procurement` | `GET` | `/purchase-orders/:id/pdf` |
| `TEST-O-120` | `b2bProcurement.routes.ts` | `/api/procurement` | `GET` | `/schedules` |
| `TEST-O-121` | `b2bProcurement.routes.ts` | `/api/procurement` | `POST` | `/schedules` |
| `TEST-O-122` | `b2bProcurement.routes.ts` | `/api/procurement` | `POST` | `/schedules/:id/trigger` |
| `TEST-O-123` | `b2bProcurement.routes.ts` | `/api/procurement` | `GET` | `/contract-prices` |
| `TEST-O-124` | `b2bProcurement.routes.ts` | `/api/procurement` | `POST` | `/contract-prices` |
| `TEST-O-125` | `b2bProcurement.routes.ts` | `/api/procurement` | `GET` | `/expenditure-report` |
| `TEST-O-126` | `bi.routes.ts` | `/api/admin/v3/bi` | `GET` | `/` |
| `TEST-O-127` | `boost.routes.ts` | `/api/boosts` | `GET` | `/pricing` |
| `TEST-O-128` | `boost.routes.ts` | `/api/boosts` | `GET` | `/mine` |
| `TEST-O-129` | `boost.routes.ts` | `/api/boosts` | `POST` | `/checkout` |
| `TEST-O-130` | `boost.routes.ts` | `/api/boosts` | `POST` | `/:id/verify-payment` |
| `TEST-O-131` | `bulkUpload.routes.ts` | `/api/bulk-upload` | `POST` | `/products` |
| `TEST-O-132` | `bulkUpload.routes.ts` | `/api/bulk-upload` | `GET` | `/template` |
| `TEST-O-133` | `buyerAssistant.routes.ts` | `/api/buyer-assistant` | `GET` | `/hub` |
| `TEST-O-134` | `buyerAssistant.routes.ts` | `/api/buyer-assistant` | `POST` | `/recommend` |
| `TEST-O-135` | `buyerMembership.routes.ts` | `/api/buyer-membership` | `GET` | `/me` |
| `TEST-O-136` | `buyerMembership.routes.ts` | `/api/buyer-membership` | `POST` | `/checkout` |
| `TEST-O-137` | `buyerMembership.routes.ts` | `/api/buyer-membership` | `POST` | `/verify-payment` |
| `TEST-O-138` | `buyerMembership.routes.ts` | `/api/buyer-membership` | `POST` | `/upgrade` |
| `TEST-O-139` | `buyerProfile.routes.ts` | `/api/buyer-profile` | `GET` | `/me` |
| `TEST-O-140` | `buyerProfile.routes.ts` | `/api/buyer-profile` | `PUT` | `/me` |
| `TEST-O-141` | `buyerProfile.routes.ts` | `/api/buyer-profile` | `POST` | `/me/verify-gst` |
| `TEST-O-142` | `cart.routes.ts` | `/api/cart` | `GET` | `/` |
| `TEST-O-143` | `cart.routes.ts` | `/api/cart` | `POST` | `/items` |
| `TEST-O-144` | `cart.routes.ts` | `/api/cart` | `PATCH` | `/items/:productId` |
| `TEST-O-145` | `cart.routes.ts` | `/api/cart` | `POST` | `/reserve` |
| `TEST-O-146` | `cart.routes.ts` | `/api/cart` | `DELETE` | `/items/:productId` |
| `TEST-O-147` | `cart.routes.ts` | `/api/cart` | `DELETE` | `/` |
| `TEST-O-148` | `cart.routes.ts` | `/api/cart` | `POST` | `/merge` |
| `TEST-O-149` | `catalogueV6.routes.ts` | `/api/v6/catalogue` | `GET` | `/overview` |
| `TEST-O-150` | `catalogueV6.routes.ts` | `/api/v6/catalogue` | `PATCH` | `/products/:id/moderate` |
| `TEST-O-151` | `catalogueV6.routes.ts` | `/api/v6/catalogue` | `POST` | `/products/bulk-correct` |
| `TEST-O-152` | `catalogueV6.routes.ts` | `/api/v6/catalogue` | `POST` | `/categories/:categoryId/attributes` |
| `TEST-O-153` | `catalogueV6.routes.ts` | `/api/v6/catalogue` | `PATCH` | `/categories/:categoryId/restriction` |
| `TEST-O-154` | `catalogueV6.routes.ts` | `/api/v6/catalogue` | `POST` | `/media-moderation` |
| `TEST-O-155` | `catalogueV6.routes.ts` | `/api/v6/catalogue` | `PATCH` | `/media-moderation/:id` |
| `TEST-O-156` | `catalogueV6.routes.ts` | `/api/v6/catalogue` | `POST` | `/merchandising` |
| `TEST-O-157` | `category.routes.ts` | `/api/categories` | `GET` | `/` |
| `TEST-O-158` | `category.routes.ts` | `/api/categories` | `GET` | `/:slug` |
| `TEST-O-159` | `category.routes.ts` | `/api/categories` | `POST` | `/` |
| `TEST-O-160` | `category.routes.ts` | `/api/categories` | `DELETE` | `/:id` |
| `TEST-O-161` | `category.routes.ts` | `/api/categories` | `GET` | `/industries/all` |
| `TEST-O-162` | `category.routes.ts` | `/api/categories` | `PATCH` | `/:id` |
| `TEST-O-163` | `chat.routes.ts` | `/api/chat` | `POST` | `/attachments` |
| `TEST-O-164` | `chat.routes.ts` | `/api/chat` | `POST` | `/conversations` |
| `TEST-O-165` | `chat.routes.ts` | `/api/chat` | `GET` | `/unread-count` |
| `TEST-O-166` | `chat.routes.ts` | `/api/chat` | `GET` | `/search` |
| `TEST-O-167` | `chat.routes.ts` | `/api/chat` | `GET` | `/conversations` |
| `TEST-O-168` | `chat.routes.ts` | `/api/chat` | `GET` | `/conversations/:id/messages` |
| `TEST-O-169` | `chat.routes.ts` | `/api/chat` | `POST` | `/conversations/:id/read` |
| `TEST-O-170` | `chat.routes.ts` | `/api/chat` | `POST` | `/conversations/:id/messages` |
| `TEST-O-171` | `chat.routes.ts` | `/api/chat` | `GET` | `/response-analytics` |
| `TEST-O-172` | `chat.routes.ts` | `/api/chat` | `POST` | `/callback-requests` |
| `TEST-O-173` | `chat.routes.ts` | `/api/chat` | `GET` | `/callback-requests` |
| `TEST-O-174` | `chatbot.routes.ts` | `/api/chatbot` | `POST` | `/ask` |
| `TEST-O-175` | `chatbot.routes.ts` | `/api/chatbot` | `GET` | `/product-faqs/:productId` |
| `TEST-O-176` | `commandCenter.routes.ts` | `/api/admin/v3/command-center` | `GET` | `/` |
| `TEST-O-177` | `commandCenter.routes.ts` | `/api/admin/v3/command-center` | `POST` | `/sync` |
| `TEST-O-178` | `commandCenter.routes.ts` | `/api/admin/v3/command-center` | `GET` | `/export` |
| `TEST-O-179` | `commandCenter.routes.ts` | `/api/admin/v3/command-center` | `PATCH` | `/alerts/:id/acknowledge` |
| `TEST-O-180` | `commandCenter.routes.ts` | `/api/admin/v3/command-center` | `PATCH` | `/alerts/:id/assign` |
| `TEST-O-181` | `commandCenter.routes.ts` | `/api/admin/v3/command-center` | `PATCH` | `/alerts/:id/resolve` |
| `TEST-O-182` | `commercialV5.routes.ts` | `/api/commercial` | `GET` | `/admin/storefronts` |
| `TEST-O-183` | `commercialV5.routes.ts` | `/api/commercial` | `PATCH` | `/admin/storefronts/:sellerId/moderate` |
| `TEST-O-184` | `commercialV5.routes.ts` | `/api/commercial` | `GET` | `/search/synonyms` |
| `TEST-O-185` | `commercialV5.routes.ts` | `/api/commercial` | `POST` | `/search/synonyms` |
| `TEST-O-186` | `commercialV5.routes.ts` | `/api/commercial` | `DELETE` | `/search/synonyms/:id` |
| `TEST-O-187` | `commercialV5.routes.ts` | `/api/commercial` | `GET` | `/search/analytics` |
| `TEST-O-188` | `commercialV5.routes.ts` | `/api/commercial` | `GET` | `/commissions/categories` |
| `TEST-O-189` | `commercialV5.routes.ts` | `/api/commercial` | `PUT` | `/commissions/categories/:categoryId` |
| `TEST-O-190` | `commercialV5.routes.ts` | `/api/commercial` | `GET` | `/plans` |
| `TEST-O-191` | `commercialV5.routes.ts` | `/api/commercial` | `PUT` | `/plans/:planCode` |
| `TEST-O-192` | `commercialV5.routes.ts` | `/api/commercial` | `GET` | `/onboarding-funnel` |
| `TEST-O-193` | `commercialV5.routes.ts` | `/api/commercial` | `GET` | `/bi-v5` |
| `TEST-O-194` | `commercialV5.routes.ts` | `/api/commercial` | `GET` | `/currencies` |
| `TEST-O-195` | `commercialV5.routes.ts` | `/api/commercial` | `PUT` | `/currencies/:code` |
| `TEST-O-196` | `complianceV6.routes.ts` | `/api/v6/compliance` | `GET` | `/overview` |
| `TEST-O-197` | `complianceV6.routes.ts` | `/api/v6/compliance` | `POST` | `/policies` |
| `TEST-O-198` | `complianceV6.routes.ts` | `/api/v6/compliance` | `GET` | `/data-inventory` |
| `TEST-O-199` | `complianceV6.routes.ts` | `/api/v6/compliance` | `POST` | `/data-inventory` |
| `TEST-O-200` | `complianceV6.routes.ts` | `/api/v6/compliance` | `GET` | `/retention-overview` |
| `TEST-O-201` | `complianceV6.routes.ts` | `/api/v6/compliance` | `POST` | `/retention/:entityKey/legal-hold` |
| `TEST-O-202` | `complianceV6.routes.ts` | `/api/v6/compliance` | `POST` | `/retention/run` |
| `TEST-O-203` | `complianceV6.routes.ts` | `/api/v6/compliance` | `GET` | `/breaches` |
| `TEST-O-204` | `complianceV6.routes.ts` | `/api/v6/compliance` | `POST` | `/breaches` |
| `TEST-O-205` | `complianceV6.routes.ts` | `/api/v6/compliance` | `PATCH` | `/breaches/:id` |
| `TEST-O-206` | `complianceV6.routes.ts` | `/api/v6/compliance` | `GET` | `/consents` |
| `TEST-O-207` | `complianceV6.routes.ts` | `/api/v6/compliance` | `POST` | `/grievances` |
| `TEST-O-208` | `complianceV6.routes.ts` | `/api/v6/compliance` | `PATCH` | `/grievances/:id` |
| `TEST-O-209` | `complianceV6.routes.ts` | `/api/v6/compliance` | `POST` | `/notices` |
| `TEST-O-210` | `complianceV6.routes.ts` | `/api/v6/compliance` | `PATCH` | `/notices/:id` |
| `TEST-O-211` | `complianceV6.routes.ts` | `/api/v6/compliance` | `POST` | `/documents` |
| `TEST-O-212` | `complianceV6.routes.ts` | `/api/v6/compliance` | `PATCH` | `/tax-tasks/:id` |
| `TEST-O-213` | `complianceV6.routes.ts` | `/api/v6/compliance` | `POST` | `/dsr` |
| `TEST-O-214` | `complianceV6.routes.ts` | `/api/v6/compliance` | `PATCH` | `/dsr/:id` |
| `TEST-O-215` | `complianceV6.routes.ts` | `/api/v6/compliance` | `GET` | `/evidence-export` |
| `TEST-O-216` | `costOps.routes.ts` | `/api/admin/v3/cost-ops` | `GET` | `/` |
| `TEST-O-217` | `costOps.routes.ts` | `/api/admin/v3/cost-ops` | `PUT` | `/quotas/:resourceType` |
| `TEST-O-218` | `coupon.routes.ts` | `/api/coupons` | `POST` | `/` |
| `TEST-O-219` | `coupon.routes.ts` | `/api/coupons` | `GET` | `/` |
| `TEST-O-220` | `coupon.routes.ts` | `/api/coupons` | `PATCH` | `/:id/deactivate` |
| `TEST-O-221` | `coupon.routes.ts` | `/api/coupons` | `GET` | `/validate/:code` |
| `TEST-O-222` | `crmGrowthV6.routes.ts` | `/api/v6/crm-growth` | `GET` | `/overview` |
| `TEST-O-223` | `crmGrowthV6.routes.ts` | `/api/v6/crm-growth` | `POST` | `/interactions` |
| `TEST-O-224` | `crmGrowthV6.routes.ts` | `/api/v6/crm-growth` | `POST` | `/campaigns/safe-create` |
| `TEST-O-225` | `crmGrowthV6.routes.ts` | `/api/v6/crm-growth` | `PATCH` | `/preferences/:userId` |
| `TEST-O-226` | `crmGrowthV6.routes.ts` | `/api/v6/crm-growth` | `GET` | `/buyers/:userId` |
| `TEST-O-227` | `crmGrowthV6.routes.ts` | `/api/v6/crm-growth` | `GET` | `/sellers/:sellerId` |
| `TEST-O-228` | `database.routes.ts` | `/api/database` | `GET` | `/health` |
| `TEST-O-229` | `database.routes.ts` | `/api/database` | `GET` | `/stats` |
| `TEST-O-230` | `database.routes.ts` | `/api/database` | `POST` | `/seed-industrial` |
| `TEST-O-231` | `devopsV6.routes.ts` | `/api/v6/devops` | `GET` | `/overview` |
| `TEST-O-232` | `devopsV6.routes.ts` | `/api/v6/devops` | `GET` | `/releases` |
| `TEST-O-233` | `devopsV6.routes.ts` | `/api/v6/devops` | `GET` | `/releases/compare` |
| `TEST-O-234` | `devopsV6.routes.ts` | `/api/v6/devops` | `POST` | `/releases` |
| `TEST-O-235` | `devopsV6.routes.ts` | `/api/v6/devops` | `POST` | `/releases/:id/approve` |
| `TEST-O-236` | `devopsV6.routes.ts` | `/api/v6/devops` | `POST` | `/releases/:id/record-deploy` |
| `TEST-O-237` | `devopsV6.routes.ts` | `/api/v6/devops` | `PUT` | `/feature-flags` |
| `TEST-O-238` | `devopsV6.routes.ts` | `/api/v6/devops` | `POST` | `/maintenance` |
| `TEST-O-239` | `devopsV6.routes.ts` | `/api/v6/devops` | `GET` | `/runbooks` |
| `TEST-O-240` | `devopsV6.routes.ts` | `/api/v6/devops` | `POST` | `/runbooks/:id/drill` |
| `TEST-O-241` | `dispute.routes.ts` | `/api/disputes` | `POST` | `/` |
| `TEST-O-242` | `dispute.routes.ts` | `/api/disputes` | `POST` | `/:id/evidence` |
| `TEST-O-243` | `dispute.routes.ts` | `/api/disputes` | `GET` | `/mine` |
| `TEST-O-244` | `dispute.routes.ts` | `/api/disputes` | `GET` | `/order/:orderId` |
| `TEST-O-245` | `dispute.routes.ts` | `/api/disputes` | `GET` | `/:id` |
| `TEST-O-246` | `dispute.routes.ts` | `/api/disputes` | `GET` | `/` |
| `TEST-O-247` | `dispute.routes.ts` | `/api/disputes` | `PATCH` | `/:id/review` |
| `TEST-O-248` | `dispute.routes.ts` | `/api/disputes` | `PATCH` | `/:id/resolve` |
| `TEST-O-249` | `escrow.routes.ts` | `/api/escrow` | `GET` | `/order/:orderId` |
| `TEST-O-250` | `escrow.routes.ts` | `/api/escrow` | `POST` | `/order/:orderId/proof` |
| `TEST-O-251` | `escrow.routes.ts` | `/api/escrow` | `POST` | `/order/:orderId/release` |
| `TEST-O-252` | `exports.routes.ts` | `/api/exports` | `GET` | `/` |
| `TEST-O-253` | `exports.routes.ts` | `/api/exports` | `POST` | `/` |
| `TEST-O-254` | `exports.routes.ts` | `/api/exports` | `GET` | `/:id/download` |
| `TEST-O-255` | `finance.routes.ts` | `/api/admin` | `GET` | `/payout-accounts/pending` |
| `TEST-O-256` | `finance.routes.ts` | `/api/admin` | `GET` | `/payout-accounts` |
| `TEST-O-257` | `finance.routes.ts` | `/api/admin` | `PATCH` | `/payout-accounts/:id/verify` |
| `TEST-O-258` | `finance.routes.ts` | `/api/admin` | `GET` | `/finance-summary` |
| `TEST-O-259` | `finance.routes.ts` | `/api/admin` | `GET` | `/escrow-transactions` |
| `TEST-O-260` | `finance.routes.ts` | `/api/admin` | `POST` | `/escrow/:orderId/milestone/:milestoneId/release` |
| `TEST-O-261` | `finance.routes.ts` | `/api/admin` | `GET` | `/gst-report` |
| `TEST-O-262` | `finance.routes.ts` | `/api/admin` | `GET` | `/payouts` |
| `TEST-O-263` | `finance.routes.ts` | `/api/admin` | `POST` | `/payouts/:orderId/process` |
| `TEST-O-264` | `finance.routes.ts` | `/api/admin` | `GET` | `/subscription-ledger` |
| `TEST-O-265` | `freight.routes.ts` | `/api/freight` | `POST` | `/estimate` |
| `TEST-O-266` | `freight.routes.ts` | `/api/freight` | `GET` | `/quotes/mine` |
| `TEST-O-267` | `health.routes.ts` | `/api/health` | `GET` | `/live` |
| `TEST-O-268` | `health.routes.ts` | `/api/health` | `GET` | `/ready` |
| `TEST-O-269` | `health.routes.ts` | `/api/health` | `GET` | `/metrics` |
| `TEST-O-270` | `health.routes.ts` | `/api/health` | `GET` | `/status` |
| `TEST-O-271` | `health.routes.ts` | `/api/health` | `GET` | `/` |
| `TEST-O-272` | `industrialPortals.routes.ts` | `/api/portal` | `GET` | `/client/overview` |
| `TEST-O-273` | `industrialPortals.routes.ts` | `/api/portal` | `GET` | `/client/machine/:id/telemetry` |
| `TEST-O-274` | `industrialPortals.routes.ts` | `/api/portal` | `POST` | `/client/machine/:id/telemetry` |
| `TEST-O-275` | `industrialPortals.routes.ts` | `/api/portal` | `GET` | `/client/documents` |
| `TEST-O-276` | `industrialPortals.routes.ts` | `/api/portal` | `GET` | `/service/tickets` |
| `TEST-O-277` | `industrialPortals.routes.ts` | `/api/portal` | `POST` | `/service/ticket/create` |
| `TEST-O-278` | `industrialPortals.routes.ts` | `/api/portal` | `PATCH` | `/service/ticket/:id/status` |
| `TEST-O-279` | `industrialPortals.routes.ts` | `/api/portal` | `GET` | `/supplier/tenders` |
| `TEST-O-280` | `industrialPortals.routes.ts` | `/api/portal` | `POST` | `/supplier/bid` |
| `TEST-O-281` | `industrialPortals.routes.ts` | `/api/portal` | `POST` | `/supplier/tender/create` |
| `TEST-O-282` | `industrialPortals.routes.ts` | `/api/portal` | `GET` | `/fat/sessions` |
| `TEST-O-283` | `industrialPortals.routes.ts` | `/api/portal` | `PATCH` | `/fat/checklist/:id` |
| `TEST-O-284` | `industrialPortals.routes.ts` | `/api/portal` | `GET` | `/distributor/consignments` |
| `TEST-O-285` | `industrialPortals.routes.ts` | `/api/portal` | `POST` | `/distributor/consignment/create` |
| `TEST-O-286` | `inquiry.routes.ts` | `/api/inquiries` | `POST` | `/` |
| `TEST-O-287` | `inquiry.routes.ts` | `/api/inquiries` | `GET` | `/sent` |
| `TEST-O-288` | `inquiry.routes.ts` | `/api/inquiries` | `GET` | `/received` |
| `TEST-O-289` | `inquiry.routes.ts` | `/api/inquiries` | `PATCH` | `/:id/status` |
| `TEST-O-290` | `inquiry.routes.ts` | `/api/inquiries` | `POST` | `/:id/quotations` |
| `TEST-O-291` | `inquiry.routes.ts` | `/api/inquiries` | `GET` | `/:id/quotations` |
| `TEST-O-292` | `inquiry.routes.ts` | `/api/inquiries` | `GET` | `/leads` |
| `TEST-O-293` | `inquiry.routes.ts` | `/api/inquiries` | `PATCH` | `/buy-requirements/:id/lead-status` |
| `TEST-O-294` | `inquiry.routes.ts` | `/api/inquiries` | `POST` | `/buy-requirements` |
| `TEST-O-295` | `inquiry.routes.ts` | `/api/inquiries` | `PUT` | `/buy-requirements/:id` |
| `TEST-O-296` | `inquiry.routes.ts` | `/api/inquiries` | `POST` | `/buy-requirements/:id/dispatch` |
| `TEST-O-297` | `inquiry.routes.ts` | `/api/inquiries` | `GET` | `/buy-requirements` |
| `TEST-O-298` | `inquiry.routes.ts` | `/api/inquiries` | `GET` | `/buy-requirements/mine` |
| `TEST-O-299` | `inquiry.routes.ts` | `/api/inquiries` | `POST` | `/buy-requirements/:id/quotations` |
| `TEST-O-300` | `inquiry.routes.ts` | `/api/inquiries` | `GET` | `/buy-requirements/:id/quotations` |
| `TEST-O-301` | `integrationsV6.routes.ts` | `/api/v6/integrations` | `GET` | `/overview` |
| `TEST-O-302` | `integrationsV6.routes.ts` | `/api/v6/integrations` | `POST` | `/providers/:serviceKey/probe` |
| `TEST-O-303` | `integrationsV6.routes.ts` | `/api/v6/integrations` | `POST` | `/webhooks/:id/retry` |
| `TEST-O-304` | `integrationsV6.routes.ts` | `/api/v6/integrations` | `POST` | `/incidents` |
| `TEST-O-305` | `integrationsV6.routes.ts` | `/api/v6/integrations` | `PATCH` | `/incidents/:id` |
| `TEST-O-306` | `integrationsV6.routes.ts` | `/api/v6/integrations` | `POST` | `/config-change-requests` |
| `TEST-O-307` | `inventoryOps.routes.ts` | `/api/inventory-ops` | `GET` | `/overview` |
| `TEST-O-308` | `inventoryOps.routes.ts` | `/api/inventory-ops` | `POST` | `/expire-reservations` |
| `TEST-O-309` | `inventoryOps.routes.ts` | `/api/inventory-ops` | `POST` | `/scan-discrepancies` |
| `TEST-O-310` | `inventoryOps.routes.ts` | `/api/inventory-ops` | `PATCH` | `/discrepancies/:id/resolve` |
| `TEST-O-311` | `inventoryOps.routes.ts` | `/api/inventory-ops` | `POST` | `/bulk-update` |
| `TEST-O-312` | `kb.routes.ts` | `/api/kb` | `GET` | `/` |
| `TEST-O-313` | `kb.routes.ts` | `/api/kb` | `GET` | `/:slug` |
| `TEST-O-314` | `kb.routes.ts` | `/api/kb` | `POST` | `/:id/helpful` |
| `TEST-O-315` | `kb.routes.ts` | `/api/kb` | `POST` | `/` |
| `TEST-O-316` | `kb.routes.ts` | `/api/kb` | `PUT` | `/:id` |
| `TEST-O-317` | `logisticsV6.routes.ts` | `/api/v6/logistics` | `GET` | `/overview` |
| `TEST-O-318` | `logisticsV6.routes.ts` | `/api/v6/logistics` | `POST` | `/staff` |
| `TEST-O-319` | `logisticsV6.routes.ts` | `/api/v6/logistics` | `PATCH` | `/adjustments/:id/decide` |
| `TEST-O-320` | `logisticsV6.routes.ts` | `/api/v6/logistics` | `POST` | `/exceptions` |
| `TEST-O-321` | `logisticsV6.routes.ts` | `/api/v6/logistics` | `PATCH` | `/exceptions/:id` |
| `TEST-O-322` | `logisticsV6.routes.ts` | `/api/v6/logistics` | `PATCH` | `/discrepancies/:id/resolve` |
| `TEST-O-323` | `loyalty.routes.ts` | `/api/loyalty` | `GET` | `/me` |
| `TEST-O-324` | `loyalty.routes.ts` | `/api/loyalty` | `GET` | `/referral` |
| `TEST-O-325` | `marketing.routes.ts` | `/api/marketing` | `GET` | `/campaigns` |
| `TEST-O-326` | `marketing.routes.ts` | `/api/marketing` | `POST` | `/campaigns` |
| `TEST-O-327` | `marketing.routes.ts` | `/api/marketing` | `PATCH` | `/campaigns/:id` |
| `TEST-O-328` | `marketing.routes.ts` | `/api/marketing` | `GET` | `/seller/coupons` |
| `TEST-O-329` | `marketing.routes.ts` | `/api/marketing` | `POST` | `/seller/coupons` |
| `TEST-O-330` | `marketing.routes.ts` | `/api/marketing` | `POST` | `/coupons/validate-stack` |
| `TEST-O-331` | `marketing.routes.ts` | `/api/marketing` | `POST` | `/abandoned-carts/scan` |
| `TEST-O-332` | `marketing.routes.ts` | `/api/marketing` | `GET` | `/analytics` |
| `TEST-O-333` | `marketing.routes.ts` | `/api/marketing` | `POST` | `/reorder-nudges/send` |
| `TEST-O-334` | `notification.routes.ts` | `/api/notifications` | `GET` | `/` |
| `TEST-O-335` | `notification.routes.ts` | `/api/notifications` | `PATCH` | `/:id/read` |
| `TEST-O-336` | `notification.routes.ts` | `/api/notifications` | `PATCH` | `/read-all` |
| `TEST-O-337` | `offer.routes.ts` | `/api` | `GET` | `/products/:id/buy-box` |
| `TEST-O-338` | `offer.routes.ts` | `/api` | `GET` | `/products/:id/offers` |
| `TEST-O-339` | `offer.routes.ts` | `/api` | `POST` | `/products/:id/offers` |
| `TEST-O-340` | `offer.routes.ts` | `/api` | `GET` | `/seller/offers/mine` |
| `TEST-O-341` | `offer.routes.ts` | `/api` | `PATCH` | `/offers/:id` |
| `TEST-O-342` | `offer.routes.ts` | `/api` | `DELETE` | `/offers/:id` |
| `TEST-O-343` | `order.routes.ts` | `/api/orders` | `GET` | `/payment-config` |
| `TEST-O-344` | `order.routes.ts` | `/api/orders` | `POST` | `/checkout` |
| `TEST-O-345` | `order.routes.ts` | `/api/orders` | `POST` | `/:id/verify-payment` |
| `TEST-O-346` | `order.routes.ts` | `/api/orders` | `POST` | `/:id/submit-upi-utr` |
| `TEST-O-347` | `order.routes.ts` | `/api/orders` | `GET` | `/:id/upi-status` |
| `TEST-O-348` | `order.routes.ts` | `/api/orders` | `POST` | `/:id/confirm-upi-demo` |
| `TEST-O-349` | `order.routes.ts` | `/api/orders` | `POST` | `/:id/verify-upi` |
| `TEST-O-350` | `order.routes.ts` | `/api/orders` | `GET` | `/delivery-options` |
| `TEST-O-351` | `order.routes.ts` | `/api/orders` | `GET` | `/me` |
| `TEST-O-352` | `order.routes.ts` | `/api/orders` | `PATCH` | `/:id/items/:itemId/fulfillment` |
| `TEST-O-353` | `order.routes.ts` | `/api/orders` | `GET` | `/track` |
| `TEST-O-354` | `order.routes.ts` | `/api/orders` | `GET` | `/:id/tracking` |
| `TEST-O-355` | `order.routes.ts` | `/api/orders` | `GET` | `/:id/invoice` |
| `TEST-O-356` | `order.routes.ts` | `/api/orders` | `POST` | `/:id/cancel` |
| `TEST-O-357` | `order.routes.ts` | `/api/orders` | `GET` | `/seller/me` |
| `TEST-O-358` | `order.routes.ts` | `/api/orders` | `PATCH` | `/:id/status` |
| `TEST-O-359` | `payment.routes.ts` | `/api/...` | `GET` | `/upi/apps` |
| `TEST-O-360` | `payment.routes.ts` | `/api/...` | `POST` | `/upi/verify-vpa` |
| `TEST-O-361` | `payment.routes.ts` | `/api/...` | `POST` | `/upi/session` |
| `TEST-O-362` | `payment.routes.ts` | `/api/...` | `POST` | `/create-order` |
| `TEST-O-363` | `payment.routes.ts` | `/api/...` | `POST` | `/create-session` |
| `TEST-O-364` | `payment.routes.ts` | `/api/...` | `GET` | `/:orderId/status` |
| `TEST-O-365` | `paymentMethod.routes.ts` | `/api/payment-methods` | `GET` | `/` |
| `TEST-O-366` | `paymentMethod.routes.ts` | `/api/payment-methods` | `GET` | `/customer` |
| `TEST-O-367` | `paymentMethod.routes.ts` | `/api/payment-methods` | `POST` | `/sync` |
| `TEST-O-368` | `paymentMethod.routes.ts` | `/api/payment-methods` | `POST` | `/upi` |
| `TEST-O-369` | `paymentMethod.routes.ts` | `/api/payment-methods` | `PATCH` | `/:id` |
| `TEST-O-370` | `paymentMethod.routes.ts` | `/api/payment-methods` | `DELETE` | `/:id` |
| `TEST-O-371` | `privacy.routes.ts` | `/api/privacy` | `GET` | `/my-data` |
| `TEST-O-372` | `privacy.routes.ts` | `/api/privacy` | `POST` | `/delete-account` |
| `TEST-O-373` | `privacy.routes.ts` | `/api/privacy` | `GET` | `/consent` |
| `TEST-O-374` | `privacy.routes.ts` | `/api/privacy` | `POST` | `/consent` |
| `TEST-O-375` | `privacy.routes.ts` | `/api/privacy` | `GET` | `/consent/history` |
| `TEST-O-376` | `privacy.routes.ts` | `/api/privacy` | `GET` | `/dsr/mine` |
| `TEST-O-377` | `privacy.routes.ts` | `/api/privacy` | `POST` | `/dsr` |
| `TEST-O-378` | `privacy.routes.ts` | `/api/privacy` | `GET` | `/data-inventory` |
| `TEST-O-379` | `privacy.routes.ts` | `/api/privacy` | `GET` | `/policies/active` |
| `TEST-O-380` | `procurementAdminV6.routes.ts` | `/api/v6/procurement-admin` | `GET` | `/overview` |
| `TEST-O-381` | `procurementAdminV6.routes.ts` | `/api/v6/procurement-admin` | `PATCH` | `/companies/:buyerProfileId/verify` |
| `TEST-O-382` | `product.routes.ts` | `/api/products` | `GET` | `/` |
| `TEST-O-383` | `product.routes.ts` | `/api/products` | `GET` | `/facets` |
| `TEST-O-384` | `product.routes.ts` | `/api/products` | `GET` | `/deals` |
| `TEST-O-385` | `product.routes.ts` | `/api/products` | `GET` | `/mine` |
| `TEST-O-386` | `product.routes.ts` | `/api/products` | `GET` | `/:id` |
| `TEST-O-387` | `product.routes.ts` | `/api/products` | `GET` | `/:id/delivery-options` |
| `TEST-O-388` | `product.routes.ts` | `/api/products` | `GET` | `/:id/pricing-preview` |
| `TEST-O-389` | `product.routes.ts` | `/api/products` | `GET` | `/:id/price-history` |
| `TEST-O-390` | `product.routes.ts` | `/api/products` | `POST` | `/` |
| `TEST-O-391` | `product.routes.ts` | `/api/products` | `PUT` | `/:id` |
| `TEST-O-392` | `product.routes.ts` | `/api/products` | `DELETE` | `/:id` |
| `TEST-O-393` | `promoBanner.routes.ts` | `/api/promo-banners` | `GET` | `/` |
| `TEST-O-394` | `promoBanner.routes.ts` | `/api/promo-banners` | `GET` | `/all` |
| `TEST-O-395` | `promoBanner.routes.ts` | `/api/promo-banners` | `POST` | `/` |
| `TEST-O-396` | `promoBanner.routes.ts` | `/api/promo-banners` | `PATCH` | `/:id` |
| `TEST-O-397` | `promoBanner.routes.ts` | `/api/promo-banners` | `DELETE` | `/:id` |
| `TEST-O-398` | `proposal.routes.ts` | `/api/proposals` | `GET` | `/presets` |
| `TEST-O-399` | `proposal.routes.ts` | `/api/proposals` | `POST` | `/generate` |
| `TEST-O-400` | `proposal.routes.ts` | `/api/proposals` | `POST` | `/download-pdf` |
| `TEST-O-401` | `push.routes.ts` | `/api/push` | `POST` | `/register` |
| `TEST-O-402` | `push.routes.ts` | `/api/push` | `POST` | `/unregister` |
| `TEST-O-403` | `push.routes.ts` | `/api/push` | `GET` | `/preferences` |
| `TEST-O-404` | `push.routes.ts` | `/api/push` | `PATCH` | `/preferences` |
| `TEST-O-405` | `question.routes.ts` | `/api/questions` | `GET` | `/product/:productId` |
| `TEST-O-406` | `question.routes.ts` | `/api/questions` | `POST` | `/product/:productId` |
| `TEST-O-407` | `question.routes.ts` | `/api/questions` | `PATCH` | `/:id/answer` |
| `TEST-O-408` | `question.routes.ts` | `/api/questions` | `POST` | `/:id/answers` |
| `TEST-O-409` | `question.routes.ts` | `/api/questions` | `POST` | `/answers/:answerId/helpful` |
| `TEST-O-410` | `quotation.routes.ts` | `/api/quotations` | `GET` | `/shared/:token` |
| `TEST-O-411` | `quotation.routes.ts` | `/api/quotations` | `PATCH` | `/:id/accept` |
| `TEST-O-412` | `quotation.routes.ts` | `/api/quotations` | `PATCH` | `/:id/reject` |
| `TEST-O-413` | `quotation.routes.ts` | `/api/quotations` | `POST` | `/:id/counter` |
| `TEST-O-414` | `quotation.routes.ts` | `/api/quotations` | `GET` | `/:id/thread` |
| `TEST-O-415` | `quotation.routes.ts` | `/api/quotations` | `POST` | `/:id/share` |
| `TEST-O-416` | `quotation.routes.ts` | `/api/quotations` | `GET` | `/:id/proforma` |
| `TEST-O-417` | `quotation.routes.ts` | `/api/quotations` | `POST` | `/:id/convert-to-order` |
| `TEST-O-418` | `recommendation.routes.ts` | `/api/recommendations` | `GET` | `/related/:productId` |
| `TEST-O-419` | `recommendation.routes.ts` | `/api/recommendations` | `GET` | `/for-me` |
| `TEST-O-420` | `recommendation.routes.ts` | `/api/recommendations` | `POST` | `/events` |
| `TEST-O-421` | `reconciliation.routes.ts` | `/api/admin/v3/reconciliation` | `GET` | `/summary` |
| `TEST-O-422` | `reconciliation.routes.ts` | `/api/admin/v3/reconciliation` | `POST` | `/run` |
| `TEST-O-423` | `reconciliation.routes.ts` | `/api/admin/v3/reconciliation` | `GET` | `/records` |
| `TEST-O-424` | `reconciliation.routes.ts` | `/api/admin/v3/reconciliation` | `PATCH` | `/records/:id/investigate` |
| `TEST-O-425` | `reconciliation.routes.ts` | `/api/admin/v3/reconciliation` | `POST` | `/records/:id/resolve` |
| `TEST-O-426` | `reconciliation.routes.ts` | `/api/admin/v3/reconciliation` | `GET` | `/ledger` |
| `TEST-O-427` | `reconciliation.routes.ts` | `/api/admin/v3/reconciliation` | `POST` | `/ledger/adjustment` |
| `TEST-O-428` | `reconciliation.routes.ts` | `/api/admin/v3/reconciliation` | `GET` | `/webhooks` |
| `TEST-O-429` | `reconciliation.routes.ts` | `/api/admin/v3/reconciliation` | `POST` | `/payouts/:orderId/request-approval` |
| `TEST-O-430` | `reconciliation.routes.ts` | `/api/admin/v3/reconciliation` | `GET` | `/export` |
| `TEST-O-431` | `reconciliation.routes.ts` | `/api/admin/v3/reconciliation` | `GET` | `/periods` |
| `TEST-O-432` | `reconciliation.routes.ts` | `/api/admin/v3/reconciliation` | `POST` | `/periods` |
| `TEST-O-433` | `reconciliation.routes.ts` | `/api/admin/v3/reconciliation` | `POST` | `/periods/:id/close` |
| `TEST-O-434` | `reconciliation.routes.ts` | `/api/admin/v3/reconciliation` | `GET` | `/notes` |
| `TEST-O-435` | `reconciliation.routes.ts` | `/api/admin/v3/reconciliation` | `POST` | `/notes` |
| `TEST-O-436` | `reconciliation.routes.ts` | `/api/admin/v3/reconciliation` | `GET` | `/notes/:id/pdf` |
| `TEST-O-437` | `report.routes.ts` | `/api/reports` | `POST` | `/` |
| `TEST-O-438` | `returns.routes.ts` | `/api/returns` | `POST` | `/` |
| `TEST-O-439` | `returns.routes.ts` | `/api/returns` | `GET` | `/mine` |
| `TEST-O-440` | `returns.routes.ts` | `/api/returns` | `GET` | `/seller` |
| `TEST-O-441` | `returns.routes.ts` | `/api/returns` | `PATCH` | `/:id/approve` |
| `TEST-O-442` | `returns.routes.ts` | `/api/returns` | `PATCH` | `/:id/reject` |
| `TEST-O-443` | `returns.routes.ts` | `/api/returns` | `PATCH` | `/:id/picked-up` |
| `TEST-O-444` | `returns.routes.ts` | `/api/returns` | `PATCH` | `/:id/inspect` |
| `TEST-O-445` | `returns.routes.ts` | `/api/returns` | `PATCH` | `/:id/refund` |
| `TEST-O-446` | `returns.routes.ts` | `/api/returns` | `POST` | `/:id/replace` |
| `TEST-O-447` | `returns.routes.ts` | `/api/returns` | `GET` | `/warranty/mine` |
| `TEST-O-448` | `returns.routes.ts` | `/api/returns` | `POST` | `/warranty/register` |
| `TEST-O-449` | `returns.routes.ts` | `/api/returns` | `POST` | `/warranty/claims` |
| `TEST-O-450` | `returns.routes.ts` | `/api/returns` | `PATCH` | `/warranty/claims/:id` |
| `TEST-O-451` | `review.routes.ts` | `/api/reviews` | `POST` | `/` |
| `TEST-O-452` | `review.routes.ts` | `/api/reviews` | `GET` | `/seller/:sellerId` |
| `TEST-O-453` | `review.routes.ts` | `/api/reviews` | `GET` | `/summary` |
| `TEST-O-454` | `review.routes.ts` | `/api/reviews` | `GET` | `/product/:productId` |
| `TEST-O-455` | `review.routes.ts` | `/api/reviews` | `PATCH` | `/:id/reply` |
| `TEST-O-456` | `sample.routes.ts` | `/api/samples` | `POST` | `/` |
| `TEST-O-457` | `sample.routes.ts` | `/api/samples` | `GET` | `/mine` |
| `TEST-O-458` | `sample.routes.ts` | `/api/samples` | `GET` | `/seller` |
| `TEST-O-459` | `sample.routes.ts` | `/api/samples` | `GET` | `/:id` |
| `TEST-O-460` | `sample.routes.ts` | `/api/samples` | `PATCH` | `/:id/respond` |
| `TEST-O-461` | `sample.routes.ts` | `/api/samples` | `PATCH` | `/:id/ship` |
| `TEST-O-462` | `sample.routes.ts` | `/api/samples` | `PATCH` | `/:id/deliver` |
| `TEST-O-463` | `savedSearch.routes.ts` | `/api/saved-searches` | `GET` | `/mine` |
| `TEST-O-464` | `savedSearch.routes.ts` | `/api/saved-searches` | `POST` | `/` |
| `TEST-O-465` | `savedSearch.routes.ts` | `/api/saved-searches` | `DELETE` | `/:id` |
| `TEST-O-466` | `search.routes.ts` | `/api/search` | `POST` | `/visual` |
| `TEST-O-467` | `search.routes.ts` | `/api/search` | `GET` | `/autocomplete` |
| `TEST-O-468` | `search.routes.ts` | `/api/search` | `GET` | `/trending` |
| `TEST-O-469` | `search.routes.ts` | `/api/search` | `GET` | `/history` |
| `TEST-O-470` | `search.routes.ts` | `/api/search` | `DELETE` | `/history/:id` |
| `TEST-O-471` | `search.routes.ts` | `/api/search` | `DELETE` | `/history` |
| `TEST-O-472` | `securityRiskV6.routes.ts` | `/api/v6/security-risk` | `GET` | `/overview` |
| `TEST-O-473` | `securityRiskV6.routes.ts` | `/api/v6/security-risk` | `GET` | `/sessions` |
| `TEST-O-474` | `securityRiskV6.routes.ts` | `/api/v6/security-risk` | `POST` | `/sessions/:id/revoke` |
| `TEST-O-475` | `securityRiskV6.routes.ts` | `/api/v6/security-risk` | `GET` | `/incidents` |
| `TEST-O-476` | `securityRiskV6.routes.ts` | `/api/v6/security-risk` | `POST` | `/incidents` |
| `TEST-O-477` | `securityRiskV6.routes.ts` | `/api/v6/security-risk` | `PATCH` | `/incidents/:id` |
| `TEST-O-478` | `securityRiskV6.routes.ts` | `/api/v6/security-risk` | `GET` | `/fraud-cases` |
| `TEST-O-479` | `securityRiskV6.routes.ts` | `/api/v6/security-risk` | `POST` | `/fraud-cases` |
| `TEST-O-480` | `securityRiskV6.routes.ts` | `/api/v6/security-risk` | `PATCH` | `/fraud-cases/:id/decide` |
| `TEST-O-481` | `securityRiskV6.routes.ts` | `/api/v6/security-risk` | `POST` | `/scans/run` |
| `TEST-O-482` | `securityV5.routes.ts` | `/api/security` | `GET` | `/sessions` |
| `TEST-O-483` | `securityV5.routes.ts` | `/api/security` | `DELETE` | `/sessions/:id` |
| `TEST-O-484` | `securityV5.routes.ts` | `/api/security` | `DELETE` | `/sessions` |
| `TEST-O-485` | `securityV5.routes.ts` | `/api/security` | `GET` | `/login-history` |
| `TEST-O-486` | `securityV5.routes.ts` | `/api/security` | `GET` | `/mfa/status` |
| `TEST-O-487` | `securityV5.routes.ts` | `/api/security` | `POST` | `/mfa/setup` |
| `TEST-O-488` | `securityV5.routes.ts` | `/api/security` | `POST` | `/mfa/enable` |
| `TEST-O-489` | `securityV5.routes.ts` | `/api/security` | `POST` | `/mfa/disable` |
| `TEST-O-490` | `securityV5.routes.ts` | `/api/security` | `GET` | `/retention-rules` |
| `TEST-O-491` | `securityV5.routes.ts` | `/api/security` | `PUT` | `/retention-rules/:entityKey` |
| `TEST-O-492` | `securityV5.routes.ts` | `/api/security` | `POST` | `/retention-rules/run` |
| `TEST-O-493` | `seller.routes.ts` | `/api/sellers` | `GET` | `/` |
| `TEST-O-494` | `seller.routes.ts` | `/api/sellers` | `GET` | `/:id` |
| `TEST-O-495` | `seller.routes.ts` | `/api/sellers` | `GET` | `/me/profile` |
| `TEST-O-496` | `seller.routes.ts` | `/api/sellers` | `PUT` | `/me/profile` |
| `TEST-O-497` | `seller.routes.ts` | `/api/sellers` | `POST` | `/me/verify-gstin` |
| `TEST-O-498` | `seller.routes.ts` | `/api/sellers` | `PUT` | `/me/verification-doc` |
| `TEST-O-499` | `seller.routes.ts` | `/api/sellers` | `POST` | `/me/certifications` |
| `TEST-O-500` | `seller.routes.ts` | `/api/sellers` | `GET` | `/me/certifications` |
| `TEST-O-501` | `seller.routes.ts` | `/api/sellers` | `POST` | `/me/trust-badge-requests` |
| `TEST-O-502` | `seller.routes.ts` | `/api/sellers` | `GET` | `/me/trust-badge-requests` |
| `TEST-O-503` | `seller.routes.ts` | `/api/sellers` | `GET` | `/me/payout-account` |
| `TEST-O-504` | `seller.routes.ts` | `/api/sellers` | `PUT` | `/me/payout-account` |
| `TEST-O-505` | `seller.routes.ts` | `/api/sellers` | `GET` | `/me/store-analytics` |
| `TEST-O-506` | `sellerApi.routes.ts` | `/api/v1/seller` | `GET` | `/openapi.json` |
| `TEST-O-507` | `sellerApi.routes.ts` | `/api/v1/seller` | `GET` | `/products` |
| `TEST-O-508` | `sellerApi.routes.ts` | `/api/v1/seller` | `GET` | `/products/:id` |
| `TEST-O-509` | `sellerApi.routes.ts` | `/api/v1/seller` | `POST` | `/products` |
| `TEST-O-510` | `sellerApi.routes.ts` | `/api/v1/seller` | `PUT` | `/products/:id` |
| `TEST-O-511` | `sellerApi.routes.ts` | `/api/v1/seller` | `DELETE` | `/products/:id` |
| `TEST-O-512` | `sellerApi.routes.ts` | `/api/v1/seller` | `PATCH` | `/products/:id/stock` |
| `TEST-O-513` | `sellerApi.routes.ts` | `/api/v1/seller` | `GET` | `/orders` |
| `TEST-O-514` | `sellerApi.routes.ts` | `/api/v1/seller` | `PATCH` | `/orders/:id/ship` |
| `TEST-O-515` | `sellerApi.routes.ts` | `/api/v1/seller` | `GET` | `/returns` |
| `TEST-O-516` | `sellerApiKeyManagement.routes.ts` | `/api/seller/api-keys` | `GET` | `/` |
| `TEST-O-517` | `sellerApiKeyManagement.routes.ts` | `/api/seller/api-keys` | `POST` | `/` |
| `TEST-O-518` | `sellerApiKeyManagement.routes.ts` | `/api/seller/api-keys` | `POST` | `/:id/rotate` |
| `TEST-O-519` | `sellerApiKeyManagement.routes.ts` | `/api/seller/api-keys` | `DELETE` | `/:id` |
| `TEST-O-520` | `sellerApiKeyManagement.routes.ts` | `/api/seller/api-keys` | `PATCH` | `/:id/webhook` |
| `TEST-O-521` | `sellerApiKeyManagement.routes.ts` | `/api/seller/api-keys` | `POST` | `/:id/rotate-webhook-secret` |
| `TEST-O-522` | `sellerApiKeyManagement.routes.ts` | `/api/seller/api-keys` | `GET` | `/usage` |
| `TEST-O-523` | `sellerCrm.routes.ts` | `/api/seller-crm` | `GET` | `/leads` |
| `TEST-O-524` | `sellerCrm.routes.ts` | `/api/seller-crm` | `PATCH` | `/leads/:leadType/:leadId` |
| `TEST-O-525` | `sellerCrm.routes.ts` | `/api/seller-crm` | `GET` | `/leads/:leadType/:leadId/activities` |
| `TEST-O-526` | `sellerCrm.routes.ts` | `/api/seller-crm` | `POST` | `/leads/:leadType/:leadId/activities` |
| `TEST-O-527` | `sellerCrm.routes.ts` | `/api/seller-crm` | `GET` | `/templates` |
| `TEST-O-528` | `sellerCrm.routes.ts` | `/api/seller-crm` | `POST` | `/templates` |
| `TEST-O-529` | `sellerCrm.routes.ts` | `/api/seller-crm` | `DELETE` | `/templates/:id` |
| `TEST-O-530` | `sellerFinance.routes.ts` | `/api/seller-finance` | `GET` | `/summary` |
| `TEST-O-531` | `sellerFinance.routes.ts` | `/api/seller-finance` | `GET` | `/settlements` |
| `TEST-O-532` | `sellerIntelligence.routes.ts` | `/api/seller-intelligence` | `GET` | `/listing-iq` |
| `TEST-O-533` | `sellerIntelligence.routes.ts` | `/api/seller-intelligence` | `POST` | `/listing-iq/:productId/apply` |
| `TEST-O-534` | `sellerIntelligence.routes.ts` | `/api/seller-intelligence` | `GET` | `/pricing` |
| `TEST-O-535` | `sellerIntelligence.routes.ts` | `/api/seller-intelligence` | `PATCH` | `/pricing/:productId` |
| `TEST-O-536` | `sellerIntelligence.routes.ts` | `/api/seller-intelligence` | `GET` | `/inventory` |
| `TEST-O-537` | `sellerIntelligence.routes.ts` | `/api/seller-intelligence` | `POST` | `/inventory/warehouses` |
| `TEST-O-538` | `sellerIntelligence.routes.ts` | `/api/seller-intelligence` | `POST` | `/inventory/adjust` |
| `TEST-O-539` | `sellerIntelligence.routes.ts` | `/api/seller-intelligence` | `POST` | `/inventory/reconcile` |
| `TEST-O-540` | `sellerTasks.routes.ts` | `/api/seller-tasks` | `GET` | `/today` |
| `TEST-O-541` | `sellerTasks.routes.ts` | `/api/seller-tasks` | `PATCH` | `/:id` |
| `TEST-O-542` | `sellerTasks.routes.ts` | `/api/seller-tasks` | `POST` | `/bulk` |
| `TEST-O-543` | `seo.routes.ts` | `` | `GET` | `/sitemap.xml` |
| `TEST-O-544` | `seo.routes.ts` | `` | `GET` | `/sitemap-products.xml` |
| `TEST-O-545` | `seo.routes.ts` | `` | `POST` | `/api/seo/indexnow/submit-catalog` |
| `TEST-O-546` | `seo.routes.ts` | `` | `GET` | `/category/:slug` |
| `TEST-O-547` | `seo.routes.ts` | `` | `GET` | `/sellers/:id` |
| `TEST-O-548` | `shipping.routes.ts` | `/api/shipping` | `GET` | `/serviceability` |
| `TEST-O-549` | `shipping.routes.ts` | `/api/shipping` | `POST` | `/orders/:id/book` |
| `TEST-O-550` | `shipping.routes.ts` | `/api/shipping` | `GET` | `/orders/:id/label` |
| `TEST-O-551` | `shipping.routes.ts` | `/api/shipping` | `POST` | `/orders/:id/schedule-pickup` |
| `TEST-O-552` | `shipping.routes.ts` | `/api/shipping` | `GET` | `/track/:identifier` |
| `TEST-O-553` | `shipping.routes.ts` | `/api/shipping` | `POST` | `/webhook/shiprocket` |
| `TEST-O-554` | `shipping.routes.ts` | `/api/shipping` | `GET` | `/pickup-locations` |
| `TEST-O-555` | `shipping.routes.ts` | `/api/shipping` | `POST` | `/orders/:id/mark-rto` |
| `TEST-O-556` | `stockAlert.routes.ts` | `/api/stock-alerts` | `GET` | `/mine` |
| `TEST-O-557` | `stockAlert.routes.ts` | `/api/stock-alerts` | `POST` | `/:productId` |
| `TEST-O-558` | `stockAlert.routes.ts` | `/api/stock-alerts` | `DELETE` | `/:productId` |
| `TEST-O-559` | `subscribeAndSave.routes.ts` | `/api/subscribe-and-save` | `GET` | `/mine` |
| `TEST-O-560` | `subscribeAndSave.routes.ts` | `/api/subscribe-and-save` | `POST` | `/` |
| `TEST-O-561` | `subscribeAndSave.routes.ts` | `/api/subscribe-and-save` | `PATCH` | `/:id/pause` |
| `TEST-O-562` | `subscribeAndSave.routes.ts` | `/api/subscribe-and-save` | `PATCH` | `/:id/resume` |
| `TEST-O-563` | `subscribeAndSave.routes.ts` | `/api/subscribe-and-save` | `DELETE` | `/:id` |
| `TEST-O-564` | `subscription.routes.ts` | `/api/subscriptions` | `GET` | `/plans` |
| `TEST-O-565` | `subscription.routes.ts` | `/api/subscriptions` | `GET` | `/me` |
| `TEST-O-566` | `subscription.routes.ts` | `/api/subscriptions` | `GET` | `/lead-usage` |
| `TEST-O-567` | `subscription.routes.ts` | `/api/subscriptions` | `POST` | `/checkout` |
| `TEST-O-568` | `subscription.routes.ts` | `/api/subscriptions` | `POST` | `/verify-payment` |
| `TEST-O-569` | `subscription.routes.ts` | `/api/subscriptions` | `POST` | `/upgrade` |
| `TEST-O-570` | `support.routes.ts` | `/api/support` | `POST` | `/` |
| `TEST-O-571` | `support.routes.ts` | `/api/support` | `GET` | `/mine` |
| `TEST-O-572` | `support.routes.ts` | `/api/support` | `GET` | `/:id` |
| `TEST-O-573` | `support.routes.ts` | `/api/support` | `POST` | `/:id/reply` |
| `TEST-O-574` | `support.routes.ts` | `/api/support` | `POST` | `/:id/reopen` |
| `TEST-O-575` | `support.routes.ts` | `/api/support` | `POST` | `/:id/csat` |
| `TEST-O-576` | `support.routes.ts` | `/api/support` | `GET` | `/` |
| `TEST-O-577` | `support.routes.ts` | `/api/support` | `POST` | `/check-sla` |
| `TEST-O-578` | `support.routes.ts` | `/api/support` | `POST` | `/:id/ai-assist` |
| `TEST-O-579` | `support.routes.ts` | `/api/support` | `PATCH` | `/:id/assign` |
| `TEST-O-580` | `support.routes.ts` | `/api/support` | `POST` | `/:id/escalate` |
| `TEST-O-581` | `support.routes.ts` | `/api/support` | `PATCH` | `/:id/status` |
| `TEST-O-582` | `support.routes.ts` | `/api/support` | `PATCH` | `/:id/close` |
| `TEST-O-583` | `systemAdmin.routes.ts` | `/api/admin` | `GET` | `/audit-logs` |
| `TEST-O-584` | `systemAdmin.routes.ts` | `/api/admin` | `GET` | `/system/maintenance` |
| `TEST-O-585` | `systemAdmin.routes.ts` | `/api/admin` | `POST` | `/system/maintenance` |
| `TEST-O-586` | `teamApproval.routes.ts` | `/api/admin/v3/team` | `GET` | `/employees` |
| `TEST-O-587` | `teamApproval.routes.ts` | `/api/admin/v3/team` | `POST` | `/employees` |
| `TEST-O-588` | `teamApproval.routes.ts` | `/api/admin/v3/team` | `GET` | `/approvals` |
| `TEST-O-589` | `teamApproval.routes.ts` | `/api/admin/v3/team` | `POST` | `/approvals` |
| `TEST-O-590` | `teamApproval.routes.ts` | `/api/admin/v3/team` | `PATCH` | `/approvals/:id/decide` |
| `TEST-O-591` | `trustV5.routes.ts` | `/api/trust` | `GET` | `/seller/:sellerId/scorecard` |
| `TEST-O-592` | `trustV5.routes.ts` | `/api/trust` | `POST` | `/reviews/:id/report` |
| `TEST-O-593` | `trustV5.routes.ts` | `/api/trust` | `GET` | `/admin/reviews/moderation` |
| `TEST-O-594` | `trustV5.routes.ts` | `/api/trust` | `PATCH` | `/admin/reviews/:id/moderate` |
| `TEST-O-595` | `trustV5.routes.ts` | `/api/trust` | `GET` | `/product/:productId/authenticity` |
| `TEST-O-596` | `trustV5.routes.ts` | `/api/trust` | `GET` | `/seller/authenticity-declarations` |
| `TEST-O-597` | `trustV5.routes.ts` | `/api/trust` | `POST` | `/seller/authenticity-declarations` |
| `TEST-O-598` | `trustV5.routes.ts` | `/api/trust` | `GET` | `/admin/authenticity-declarations` |
| `TEST-O-599` | `trustV5.routes.ts` | `/api/trust` | `PATCH` | `/admin/authenticity-declarations/:id/decide` |
| `TEST-O-600` | `upload.routes.ts` | `/api/uploads` | `POST` | `/image` |
| `TEST-O-601` | `upload.routes.ts` | `/api/uploads` | `POST` | `/catalog` |
| `TEST-O-602` | `upload.routes.ts` | `/api/uploads` | `POST` | `/review-media` |
| `TEST-O-603` | `upload.routes.ts` | `/api/uploads` | `POST` | `/verification-doc` |
| `TEST-O-604` | `upload.routes.ts` | `/api/uploads` | `POST` | `/dispute-evidence` |
| `TEST-O-605` | `upload.routes.ts` | `/api/uploads` | `POST` | `/requirement-doc` |
| `TEST-O-606` | `upload.routes.ts` | `/api/uploads` | `GET` | `/private/:filename` |
| `TEST-O-607` | `v3Ops.routes.ts` | `/api/admin/v3` | `GET` | `/jobs` |
| `TEST-O-608` | `v3Ops.routes.ts` | `/api/admin/v3` | `POST` | `/jobs/drain` |
| `TEST-O-609` | `v3Ops.routes.ts` | `/api/admin/v3` | `POST` | `/jobs/:dlqId/replay` |
| `TEST-O-610` | `v3Ops.routes.ts` | `/api/admin/v3` | `GET` | `/outbox` |
| `TEST-O-611` | `v3Ops.routes.ts` | `/api/admin/v3` | `POST` | `/outbox/dispatch` |
| `TEST-O-612` | `v3Ops.routes.ts` | `/api/admin/v3` | `GET` | `/integrations` |
| `TEST-O-613` | `v3Ops.routes.ts` | `/api/admin/v3` | `POST` | `/integrations/probe-all` |
| `TEST-O-614` | `v3Ops.routes.ts` | `/api/admin/v3` | `POST` | `/integrations/:key/probe` |
| `TEST-O-615` | `v3Ops.routes.ts` | `/api/admin/v3` | `GET` | `/observability` |
| `TEST-O-616` | `v3Ops.routes.ts` | `/api/admin/v3` | `POST` | `/observability/evaluate` |
| `TEST-O-617` | `v3Ops.routes.ts` | `/api/admin/v3` | `PUT` | `/alert-rules/:ruleKey` |
| `TEST-O-618` | `v3Ops.routes.ts` | `/api/admin/v3` | `GET` | `/backups` |
| `TEST-O-619` | `v3Ops.routes.ts` | `/api/admin/v3` | `POST` | `/backups` |
| `TEST-O-620` | `v3Ops.routes.ts` | `/api/admin/v3` | `POST` | `/backups/:id/test-restore` |
| `TEST-O-621` | `v3Ops.routes.ts` | `/api/admin/v3` | `POST` | `/backups/prune` |
| `TEST-O-622` | `v3Ops.routes.ts` | `/api/admin/v3` | `GET` | `/security-events` |
| `TEST-O-623` | `v3Ops.routes.ts` | `/api/admin/v3` | `PATCH` | `/security-events/:id` |
| `TEST-O-624` | `v3Ops.routes.ts` | `/api/admin/v3` | `GET` | `/data-quality` |
| `TEST-O-625` | `v3Ops.routes.ts` | `/api/admin/v3` | `POST` | `/data-quality/scan` |
| `TEST-O-626` | `v3Ops.routes.ts` | `/api/admin/v3` | `PATCH` | `/data-quality/:id` |
| `TEST-O-627` | `v3Ops.routes.ts` | `/api/admin/v3` | `GET` | `/sre/overview` |
| `TEST-O-628` | `v3Ops.routes.ts` | `/api/admin/v3` | `PUT` | `/sre/slos/:sloKey` |
| `TEST-O-629` | `v3Ops.routes.ts` | `/api/admin/v3` | `POST` | `/sre/slos/evaluate` |
| `TEST-O-630` | `v3Ops.routes.ts` | `/api/admin/v3` | `POST` | `/sre/synthetics/run` |
| `TEST-O-631` | `v3Ops.routes.ts` | `/api/admin/v3` | `POST` | `/sre/capacity/capture` |
| `TEST-O-632` | `v3Ops.routes.ts` | `/api/admin/v3` | `POST` | `/sre/incidents` |
| `TEST-O-633` | `v3Ops.routes.ts` | `/api/admin/v3` | `PATCH` | `/sre/incidents/:id` |
| `TEST-O-634` | `v3Ops.routes.ts` | `/api/admin/v3` | `GET` | `/launch-assurance` |
| `TEST-O-635` | `visualSearch.routes.ts` | `/api/visual-search` | `GET` | `/history` |
| `TEST-O-636` | `visualSearch.routes.ts` | `/api/visual-search` | `POST` | `/history` |
| `TEST-O-637` | `visualSearch.routes.ts` | `/api/visual-search` | `DELETE` | `/history` |
| `TEST-O-638` | `visualSearch.routes.ts` | `/api/visual-search` | `GET` | `/saved` |
| `TEST-O-639` | `visualSearch.routes.ts` | `/api/visual-search` | `POST` | `/saved/:productId` |
| `TEST-O-640` | `visualSearch.routes.ts` | `/api/visual-search` | `DELETE` | `/saved/:productId` |
| `TEST-O-641` | `warehouseExpansion.routes.ts` | `/api/warehouse` | `GET` | `/overview` |
| `TEST-O-642` | `warehouseExpansion.routes.ts` | `/api/warehouse` | `POST` | `/transfers` |
| `TEST-O-643` | `warehouseExpansion.routes.ts` | `/api/warehouse` | `POST` | `/adjustments` |
| `TEST-O-644` | `warehouseExpansion.routes.ts` | `/api/warehouse` | `GET` | `/admin/adjustments` |
| `TEST-O-645` | `warehouseExpansion.routes.ts` | `/api/warehouse` | `PATCH` | `/admin/adjustments/:id/decide` |
| `TEST-O-646` | `warehouseExpansion.routes.ts` | `/api/warehouse` | `POST` | `/batches` |
| `TEST-O-647` | `warehouseExpansion.routes.ts` | `/api/warehouse` | `POST` | `/supplier-pos` |
| `TEST-O-648` | `warehouseExpansion.routes.ts` | `/api/warehouse` | `POST` | `/supplier-pos/:id/grn` |
| `TEST-O-649` | `warehouseExpansion.routes.ts` | `/api/warehouse` | `GET` | `/shipments/:orderId` |
| `TEST-O-650` | `warehouseExpansion.routes.ts` | `/api/warehouse` | `POST` | `/shipments` |
| `TEST-O-651` | `warehouseExpansion.routes.ts` | `/api/warehouse` | `PATCH` | `/shipments/:id/deliver` |
| `TEST-O-652` | `wishlist.routes.ts` | `/api/wishlist` | `GET` | `/` |
| `TEST-O-653` | `wishlist.routes.ts` | `/api/wishlist` | `POST` | `/:productId` |
| `TEST-O-654` | `wishlist.routes.ts` | `/api/wishlist` | `DELETE` | `/:productId` |
| `TEST-O-655` | `workflow.routes.ts` | `/api/admin/v3/workflows` | `GET` | `/meta` |
| `TEST-O-656` | `workflow.routes.ts` | `/api/admin/v3/workflows` | `GET` | `/` |
| `TEST-O-657` | `workflow.routes.ts` | `/api/admin/v3/workflows` | `POST` | `/` |
| `TEST-O-658` | `workflow.routes.ts` | `/api/admin/v3/workflows` | `PUT` | `/:id` |
| `TEST-O-659` | `workflow.routes.ts` | `/api/admin/v3/workflows` | `PATCH` | `/:id/toggle` |
| `TEST-O-660` | `workflow.routes.ts` | `/api/admin/v3/workflows` | `GET` | `/executions` |
| `TEST-O-661` | `workflow.routes.ts` | `/api/admin/v3/workflows` | `POST` | `/executions/:id/replay` |
| `TEST-O-662` | `workflow.routes.ts` | `/api/admin/v3/workflows` | `POST` | `/test-trigger` |
| `TEST-O-663` | `workforceV6.routes.ts` | `/api/v6/workforce` | `GET` | `/me/permissions` |
| `TEST-O-664` | `workforceV6.routes.ts` | `/api/v6/workforce` | `GET` | `/roles` |
| `TEST-O-665` | `workforceV6.routes.ts` | `/api/v6/workforce` | `POST` | `/roles` |
| `TEST-O-666` | `workforceV6.routes.ts` | `/api/v6/workforce` | `PUT` | `/roles/:roleKey/permissions` |
| `TEST-O-667` | `workforceV6.routes.ts` | `/api/v6/workforce` | `GET` | `/employees` |
| `TEST-O-668` | `workforceV6.routes.ts` | `/api/v6/workforce` | `POST` | `/employees/onboard` |
| `TEST-O-669` | `workforceV6.routes.ts` | `/api/v6/workforce` | `PATCH` | `/employees/:userId` |
| `TEST-O-670` | `workforceV6.routes.ts` | `/api/v6/workforce` | `POST` | `/employees/:userId/suspend` |
| `TEST-O-671` | `workforceV6.routes.ts` | `/api/v6/workforce` | `POST` | `/employees/:userId/revoke-sessions` |
| `TEST-O-672` | `workforceV6.routes.ts` | `/api/v6/workforce` | `GET` | `/employees/:userId/activity` |
| `TEST-O-673` | `workforceV6.routes.ts` | `/api/v6/workforce` | `GET` | `/audit-history` |