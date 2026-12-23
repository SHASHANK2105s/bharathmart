export type Role =
  | "BUYER"
  | "SELLER"
  | "AGENT"
  | "ADMIN"
  | "SUPER_ADMIN"
  | "FINANCE_ADMIN"
  | "FINANCE_OFFICER"
  | "MARKETING_MANAGER"
  | "DEVOPS_ENGINEER"
  | "SECURITY_OFFICER"
  | "COMPLIANCE_OFFICER"
  | "CATALOGUE_MANAGER"
  | "CUSTOMER_SUCCESS_MANAGER"
  | "LOGISTICS_MANAGER"
  | "WAREHOUSE_MANAGER"
  | "PROCUREMENT_MANAGER"
  | "INTEGRATION_MANAGER"
  | "SUPPORT_AGENT"
  | "CLIENT"
  | "ENGINEER"
  | "SUPPLIER"
  | "DISTRIBUTOR"
  | "AFFILIATE"
  | "DELIVERY_PARTNER";

// B2B (business/wholesale) vs B2C (individual/retail) marketplace segment.
// Buyers pick one to personalize their dashboard; sellers pick one
// store-wide at signup and it fixes their listings' pricing shape.
export type AccountType = "B2B" | "B2C";

export interface User {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  role: Role;
  accountType?: AccountType | null;
  isVerified?: boolean;
  isBanned?: boolean;
  // Buyer's selected storefront city (LocationSelector.tsx), persisted to
  // their profile once logged in. Null/undefined = never set — the
  // selector falls back to localStorage (and then "All India") for guests
  // and for logged-in users who haven't picked a city yet.
  preferredCity?: string | null;
  avatarUrl?: string | null;
  companyName?: string | null;
  serviceArea?: string | null;
  sellerTeamAccess?: { sellerId: string; companyName: string; staffRole: string } | null;
  targetDashboard?: string | null;
  createdAt?: string;
}

export interface AgentProfile {
  id: string;
  serviceArea?: string | null;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
  yearsExperience?: number | null;
  bio?: string | null;
  idProofUrl?: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED" | "SUSPENDED";
  createdAt: string;
  user?: { name: string; email?: string; phone?: string; createdAt: string };
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  icon?: string | null;
  imageUrl?: string | null;
  parentId?: string | null;
  children?: Category[];
  // Populated by GET /products/:id (category.include.parent) for the
  // breadcrumb trail on ProductDetail/CategoryListing — undefined/null
  // when this category has no parent (i.e. it's already top-level).
  parent?: Category | null;
}

export interface PromoBanner {
  id: string;
  title: string;
  subtitle?: string | null;
  ctaText?: string | null;
  ctaLink?: string | null;
  imageUrl?: string | null;
  badges: string[];
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
}

export interface SellerProfile {
  id: string;
  userId?: string;
  companyName: string;
  accountType: AccountType;
  gstNo?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  logoUrl?: string | null;
  bannerUrl?: string | null;
  serviceRegions?: string[];
  storefrontStatus?: string;
  aboutUs?: string | null;
  yearsInBusiness?: number | null;
  membershipTier: "FREE" | "SILVER" | "GOLD" | "PLATINUM";
  status: "PENDING" | "APPROVED" | "REJECTED" | "SUSPENDED";
  rating: number;
  isFeatured?: boolean;
  bannerPromoText?: string | null;
  verificationStatus?: "PENDING" | "VERIFIED" | "REJECTED";
  verificationDocUrl?: string | null;
  // Automated GSTIN lookup (see gstinAdapter.ts) — independent of the
  // manual verificationStatus/verificationDocUrl above, though a VERIFIED
  // GSTIN auto-promotes verificationStatus to VERIFIED server-side.
  gstinStatus?: "NOT_SUBMITTED" | "VERIFIED" | "INVALID";
  gstinLegalName?: string | null;
  gstinTradeName?: string | null;
  gstinRegisteredState?: string | null;
  gstinCheckedAt?: string | null;
  trustBadgeTier?: "NONE" | "TRUSTSEAL" | "VERIFIED_EXPORTER";
  iecCode?: string | null;
  // Only present when the API includes it — the backend strips this field
  // entirely for buyer-facing responses unless verificationStatus is
  // VERIFIED, so its absence (rather than null) is what gates the button.
  whatsappNumber?: string | null;
  commissionPercent?: number | null;
  products?: Product[];
  reviews?: Review[];
  user?: { name: string; email?: string; phone?: string | null; createdAt: string };
  facilityPhotos?: string[];
  facilityVideoUrl?: string | null;
  certifications?: { id: string; name: string; issuingBody?: string | null }[];
}

// Masked view of a seller's bank/payout account (see seller.routes.ts —
// the encrypted account number and PAN are never sent to any client).
export interface SellerPayoutAccount {
  id: string;
  sellerId: string;
  accountHolderName: string;
  accountNumberLast4: string;
  ifscCode: string;
  bankName?: string | null;
  panOnFile: boolean;
  businessType: string;
  razorpayAccountId?: string | null;
  status: "PENDING" | "VERIFIED" | "REJECTED";
  rejectionReason?: string | null;
  createdAt: string;
  updatedAt: string;
  routeWarning?: string;
}

export interface Report {
  id: string;
  targetType: "PRODUCT" | "SELLER";
  reason: string;
  status: "OPEN" | "RESOLVED" | "DISMISSED";
  createdAt: string;
  reporter?: { name: string; email?: string };
  product?: { name: string } | null;
  seller?: { companyName: string } | null;
}

export interface PriceSlab {
  minQty: number;
  price: number;
}

// A purchasable size/color/attribute combination of a B2C product — each
// with its own price/stock/images. See backend prisma schema's
// ProductVariant model comment for why `attributes` is freeform JSON
// rather than fixed Size/Color columns.
export interface ProductVariant {
  id: string;
  productId?: string;
  attributes: Record<string, string>;
  sku?: string | null;
  priceFixed: number;
  compareAtPrice?: number | null;
  stock: number;
  images: string[];
  isDefault: boolean;
}

export interface Product {
  id: string;
  name: string;
  description: string;
  // B2B (wholesale) pricing — set when the seller's store is B2B.
  priceMin?: number | null;
  priceMax?: number | null;
  moq?: number | null;
  priceSlabs?: PriceSlab[] | null;
  // B2C (retail) pricing — set when the seller's store is B2C. Once a
  // product has variants, these become the display-only "starting from"
  // values — the actual selling price/stock come from whichever variant
  // the buyer picks (see utils/pricing.ts's variant-aware helpers).
  priceFixed?: number | null;
  // Optional strikethrough "MRP" — when set and higher than priceFixed,
  // ProductCard/ProductDetail show a discount badge.
  compareAtPrice?: number | null;
  stock?: number | null;
  images: string[];
  specs?: Record<string, string> | null;
  catalogPdfUrl?: string | null;
  videoUrl?: string | null;
  weightKg?: number | null;
  lengthCm?: number | null;
  widthCm?: number | null;
  heightCm?: number | null;
  hsnCode?: string | null;
  gstRatePercent?: number | null;
  sku?: string | null;
  manufacturer?: string | null;
  countryOfOrigin?: string | null;
  unitOfMeasurement?: string | null;
  packagingDetails?: string | null;
  warrantyMonths?: number | null;
  leadTimeDays?: number | null;
  deliveryEstimateDays?: number | null;
  isReturnEligible?: boolean;
  locationPrices?: Record<string, number> | null;
  // Amazon-parity Phase 3: search & discovery.
  brand?: string | null;
  isDeal?: boolean;
  dealExpiresAt?: string | null;
  // Phase 5 (buyer membership tier): only present on /products/deals
  // responses — true when this deal is visible to the caller specifically
  // because they're a PRIME member ahead of its public release.
  earlyAccess?: boolean;
  // Sponsored/promoted listings — true when this product currently has an
  // ACTIVE, unexpired ProductBoost (see boostPricing on the backend).
  // Purely a read-side flag computed by GET /products; never set directly.
  isSponsored?: boolean;
  status: "DRAFT" | "PENDING" | "ACTIVE" | "REJECTED";
  views?: number;
  createdAt?: string;
  category?: Category;
  categoryId?: string;
  seller?: SellerProfile;
  sellerId?: string;
  // Size/color/attribute variants (B2C only) — empty/undefined for a
  // product sold as a single SKU, same as before this feature existed.
  variants?: ProductVariant[];
  reviewSummary?: { average: number; count: number };
  sellerResponseRate?: { available: boolean; responseRate?: number; sampleSize?: number };
}

export interface Inquiry {
  id: string;
  name: string;
  phone: string;
  message: string;
  status: "NEW" | "RESPONDED" | "CLOSED";
  createdAt: string;
  seller?: SellerProfile;
  product?: Product | null;
  buyer?: User;
}

export interface BuyRequirement {
  id: string;
  description: string;
  quantity?: string | null;
  budget?: string | null;
  status: string;
  unitOfMeasurement?: string | null;
  technicalSpecs?: Record<string, string> | null;
  qualityRequirements?: string | null;
  targetPrice?: number | null;
  deliveryCity?: string | null;
  deliveryState?: string | null;
  deliveryTimeline?: string | null;
  isRecurring?: boolean;
  endUseApplication?: string | null;
  attachments?: string[];
  preferredSupplierLocation?: string | null;
  expiresAt?: string | null;
  createdAt: string;
  category?: Category;
  buyer?: { name: string };
  quotations?: Quotation[];
  leadType?: "BUY_REQUIREMENT";
  leadStatus?: "NEW" | "CONTACTED" | "CONVERTED";
}

export interface QuotationLineItem {
  id?: string;
  productId?: string | null;
  itemName: string;
  sku?: string | null;
  quantity: number;
  unitPrice: number;
  taxRatePercent?: number;
  discountAmount?: number;
  lineTotal?: number;
}

export interface Quotation {
  id: string;
  inquiryId?: string | null;
  buyRequirementId?: string | null;
  sellerId: string;
  unitPrice: number;
  currency: string;
  moq: number;
  deliveryTimeDays: number;
  validUntil: string;
  terms?: string | null;
  taxRatePercent?: number | null;
  shippingCost?: number | null;
  discountAmount?: number | null;
  warrantyMonths?: number | null;
  paymentTerms?: string | null;
  deliveryTerms?: string | null;
  technicalSpecs?: Record<string, string> | null;
  revisionNumber?: number;
  shareToken?: string | null;
  items?: QuotationLineItem[];
  status: "PENDING" | "ACCEPTED" | "REJECTED" | "EXPIRED" | "COUNTERED";
  createdAt: string;
  seller?: Pick<SellerProfile, "companyName" | "rating" | "verificationStatus"> & {
    id?: string;
    city?: string | null;
    gstNo?: string | null;
  };
  parentId?: string | null;
  threadRootId?: string | null;
  proposedBy: "BUYER" | "SELLER";
  proposedByUserId: string;
}

export interface InquiryLead extends Inquiry {
  leadType: "INQUIRY";
  // Whether this seller has already spent a lead credit engaging with this
  // lead (see LeadCreditUsage on the backend) — already-unlocked leads
  // don't get charged or blocked again.
  creditConsumed: boolean;
}

export interface BuyRequirementLead extends BuyRequirement {
  leadType: "BUY_REQUIREMENT";
  leadStatus: "NEW" | "CONTACTED" | "CONVERTED";
  creditConsumed: boolean;
}

export type Lead = InquiryLead | BuyRequirementLead;

export interface LeadUsageSummary {
  plan: MembershipTier;
  used: number;
  limit: number | null;
  remaining: number | null;
  resetsAt: string | null;
}

export interface ReturnRequest {
  id: string;
  orderId: string;
  orderItemId: string;
  buyerId: string;
  quantity: number;
  reason: string;
  status: "REQUESTED" | "APPROVED" | "REJECTED" | "PICKED_UP" | "REFUNDED";
  sellerNote?: string | null;
  refundAmount?: number | null;
  requestedAt: string;
  decidedAt?: string | null;
  pickedUpAt?: string | null;
  refundedAt?: string | null;
  orderItem?: OrderItem;
  order?: { id: string; sellerId: string; status: string; seller?: { companyName: string } };
  buyer?: { name: string; email: string };
}

// Formal dispute resolution / buyer protection (Phase 3) — see
// DisputeCase in schema.prisma for how this differs from ReturnRequest
// (self-serve, no adjudication) above.
export interface DisputeEvidence {
  id: string;
  disputeId: string;
  uploadedByUserId: string;
  url: string;
  kind: "image" | "video";
  note?: string | null;
  createdAt: string;
}

export interface DisputeCase {
  id: string;
  orderId: string;
  buyerId: string;
  sellerId: string;
  openedBy: "BUYER" | "SELLER";
  openedByUserId: string;
  reason: string;
  status: "OPEN" | "EVIDENCE_SUBMITTED" | "UNDER_REVIEW" | "RESOLVED";
  resolution?: "REFUND_BUYER" | "REPLACEMENT" | "NO_ACTION" | null;
  resolutionNote?: string | null;
  refundAmount?: number | null;
  createdAt: string;
  resolvedAt?: string | null;
  slaDueAt: string;
  evidence: DisputeEvidence[];
  order?: { id: string; totalAmount: number; razorpayPaymentId?: string | null; createdAt: string };
  seller?: { companyName: string; userId: string };
  buyer?: { name: string; email: string };
}

// Buyer loyalty & referral program (Phase 4).
export interface LoyaltyTransaction {
  id: string;
  type: "EARNED_ORDER" | "REDEEMED_CHECKOUT" | "REFERRAL_BONUS_REFERRER" | "REFERRAL_BONUS_REFEREE";
  points: number;
  orderId?: string | null;
  note?: string | null;
  createdAt: string;
}

export interface LoyaltyAccountSummary {
  balance: number;
  transactions: LoyaltyTransaction[];
  pointValueRupees: number;
  earnPerRupeesSpent: number;
}

export interface ReferralSummary {
  referralCode: string;
  bonusPoints: number;
  referrals: { refereeName: string; rewarded: boolean; createdAt: string; rewardedAt?: string | null }[];
}

// Buyer membership tier (Phase 5).
export interface BuyerMembership {
  id: string;
  buyerId: string;
  tier: "FREE" | "PRIME";
  startDate: string;
  endDate?: string | null;
  paymentStatus: string;
  priceRupees: number;
  benefits: string[];
}

export interface StockAlert {
  id: string;
  productId: string;
  createdAt: string;
  notifiedAt?: string | null;
  product: { id: string; name: string; images: string[]; stock: number | null };
}

export interface SubscribeAndSave {
  id: string;
  productId: string;
  variantId?: string | null;
  quantity: number;
  frequency: "WEEKLY" | "MONTHLY";
  addressId: string;
  status: "ACTIVE" | "PAUSED" | "CANCELLED";
  nextOrderAt: string;
  createdAt: string;
  lastOrderId?: string | null;
  lastAttemptFailedAt?: string | null;
  lastAttemptError?: string | null;
  product: { id: string; name: string; images: string[]; priceFixed: number | null; stock: number | null };
  address: Address;
  savedPaymentMethod: { methodType: string; cardLast4?: string | null; cardNetwork?: string | null; upiVpa?: string | null };
}

export interface OrderItem {
  id: string;
  productId: string;
  quantity: number;
  price: number;
  product?: Product;
  // Which variant (if any) this line was for, snapshotted at checkout time
  // so it survives the variant itself being edited/removed later.
  variantId?: string | null;
  variantLabel?: string | null;
  // Any return requests filed against this specific line item — see
  // ReturnRequest above. Included on GET /orders/me and /orders/seller/me.
  returnRequests?: ReturnRequest[];
}

export interface Order {
  id: string;
  status: "PLACED" | "CONFIRMED" | "SHIPPED" | "OUT_FOR_DELIVERY" | "DELIVERED" | "CANCELLED" | "RETURN_REQUESTED" | "RETURNED" | "REFUNDED";
  confirmedAt?: string | null;
  shippedAt?: string | null;
  outForDeliveryAt?: string | null;
  deliveredAt?: string | null;
  cancelledAt?: string | null;
  estimatedDeliveryAt?: string | null;
  trackingNumber?: string | null;
  carrier?: string | null;
  returnReason?: string | null;
  returnRequestedAt?: string | null;
  returnedAt?: string | null;
  refundedAt?: string | null;
  couponCode?: string | null;
  discountAmount?: number | null;
  totalAmount: number;
  paymentStatus: string;
  deliverySpeed?: "STANDARD" | "EXPRESS" | "SAME_DAY" | string | null;
  paymentMethod?: "ONLINE" | "COD" | "UPI_DIRECT";
  upiUtr?: string | null;
  codCollected?: boolean;
  codCollectedAt?: string | null;
  checkoutGroupId?: string | null;
  quotationId?: string | null;
  buyerGstin?: string | null;
  invoiceNumber?: string | null;
  invoiceGeneratedAt?: string | null;
  // Amazon-parity Phase 4: gift wrapping.
  giftWrap?: boolean;
  giftMessage?: string | null;
  giftWrapCharge?: number | null;
  createdAt: string;
  items: OrderItem[];
  seller?: SellerProfile;
  buyer?: User;
  addressId?: string | null;
  address?: Address | null;
}

// Amazon-parity Phase 4: saved payment methods. Display-only mirror of a
// Razorpay-saved card/UPI token — see SavedPaymentMethod in schema.prisma.
export interface SavedPaymentMethod {
  id: string;
  methodType: string; // "card" | "upi" | ...
  cardLast4?: string | null;
  cardNetwork?: string | null;
  cardType?: string | null;
  cardIssuer?: string | null;
  upiVpa?: string | null;
  isDefault: boolean;
  createdAt: string;
}

export interface Address {
  id: string;
  label?: string | null;
  line1: string;
  line2?: string | null;
  city: string;
  state: string;
  pincode: string;
  phone: string;
  isDefault: boolean;
  createdAt: string;
}

export interface Review {
  id: string;
  sellerId: string;
  productId?: string | null;
  rating: number;
  criteriaRatings?: Record<string, number> | null;
  comment?: string | null;
  images?: string[];
  videos?: string[];
  // Computed server-side from the buyer's order history — see
  // review.routes.ts's verifiedPurchaseSet(). Not stored, always current.
  verifiedPurchase?: boolean;
  sellerReply?: string | null;
  repliedAt?: string | null;
  createdAt: string;
  buyer?: { name: string };
  seller?: { companyName: string };
}

export interface ProductAnswer {
  id: string;
  questionId: string;
  body: string;
  isSellerAnswer: boolean;
  helpfulCount: number;
  createdAt: string;
  answeredBy?: { name: string };
}

export interface ProductQuestion {
  id: string;
  productId: string;
  question: string;
  answer?: string | null;
  answeredAt?: string | null;
  createdAt: string;
  askedBy?: { name: string };
  answeredBy?: { name: string } | null;
  // Amazon-style multi-answer, helpful-vote-sorted list (Phase 5). Falls
  // back to the legacy `answer` field above when empty (a question
  // answered before this feature shipped).
  answers?: ProductAnswer[];
}

export interface Notification {
  id: string;
  type: "ORDER_STATUS" | "INQUIRY_REPLY" | "PRICE_DROP" | "REVIEW_REPLY" | "QUESTION_ANSWERED";
  message: string;
  link?: string | null;
  read: boolean;
  createdAt: string;
}

export type CouponScope = "ORDER" | "SUBSCRIPTION" | "BUYER_PRIME" | "SERVICE" | "ALL";

export interface Coupon {
  id: string;
  code: string;
  discountType: "PERCENT" | "FLAT";
  discountValue: number;
  maxDiscountAmount?: number | null;
  minOrderAmount?: number | null;
  usageLimit?: number | null;
  usedCount: number;
  expiresAt?: string | null;
  active: boolean;
  sellerId?: string | null;
  stackable?: boolean;
  applicableTo?: CouponScope;
  perUserLimit?: number | null;
  firstOrderOnly?: boolean;
  primeOnly?: boolean;
  isClippable?: boolean;
  badgeText?: string | null;
  targetSegment?: string | null;
  bonusLeadCredits?: number;
  affiliateCode?: string | null;
  _count?: {
    redemptions?: number;
    clippedBy?: number;
  };
}

export type MembershipTier = "FREE" | "SILVER" | "GOLD" | "PLATINUM";

export interface Plan {
  tier: MembershipTier;
  name: string;
  priceInr: number;
  leadLimit: number | null;
  listingLimit: number | null;
}

export interface Subscription {
  id: string;
  sellerId: string;
  plan: MembershipTier;
  startDate: string;
  endDate?: string | null;
  paymentStatus: string;
}

// Sponsored/promoted listings — a seller's paid boost purchase for one
// product's search ranking. Mirrors backend ProductBoost.
export interface BoostPricing {
  pricePerDayInr: number;
  presets: number[];
  minDays: number;
  maxDays: number;
}

export interface ProductBoost {
  id: string;
  productId: string;
  sellerId: string;
  days: number;
  amountInr: number;
  status: "PENDING" | "ACTIVE" | "EXPIRED" | "CANCELLED";
  startAt?: string | null;
  endAt?: string | null;
  paymentStatus: string;
  razorpayOrderId?: string | null;
  createdAt: string;
  product?: { id: string; name: string; images: string[]; status: string };
}

export interface SavedSearch {
  id: string;
  buyerId: string;
  label: string;
  q?: string | null;
  category?: string | null;
  brand?: string | null;
  minPrice?: number | null;
  maxPrice?: number | null;
  mode?: "B2B" | "B2C" | null;
  city?: string | null;
  createdAt: string;
}

export interface SellerAnalytics {
  kpis: {
    profileViews: { value: number; changePct: number };
    inquiries: { value: number; changePct: number };
    responseRate: { value: number };
    productViews: { value: number };
    whatsappClicks: { value: number; changePct: number };
    callClicks: { value: number; changePct: number };
    cartAdds?: { value: number };
    ordersPlaced?: { value: number };
  };
  trend: { date: string; views: number; inquiries: number }[];
  categoryLeads: { category: string; leads: number }[];
  funnel: { name: string; value: number; conversionRate?: number }[];
}

export interface DeliveryOption {
  speed: "STANDARD" | "EXPRESS" | "SAME_DAY";
  label: string;
  etaDate: string;
  charge: number;
}

export interface SellerApiKey {
  id: string;
  name: string;
  keyPrefix: string;
  lastUsedAt?: string | null;
  revokedAt?: string | null;
  createdAt: string;
  webhookUrl?: string | null;
}

export interface SupportTicketMessage {
  id: string;
  ticketId: string;
  authorId: string;
  isAdmin?: boolean;
  isInternal?: boolean;
  message: string;
  attachments?: string[];
  createdAt: string;
  // Legacy optional aliases
  authorUserId?: string;
  body?: string;
}

export interface SupportTicket {
  id: string;
  userId: string;
  category:
    | "ACCOUNT"
    | "PAYMENT"
    | "TECHNICAL"
    | "ORDER"
    | "SHIPPING"
    | "REFUND"
    | "RETURN"
    | "SELLER_COMPLAINT"
    | "PRODUCT_COMPLAINT"
    | "RFQ_COMPLAINT"
    | "OTHER";
  subject: string;
  status: "OPEN" | "IN_PROGRESS" | "RESOLVED" | "CLOSED";
  priority?: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
  assignedToId?: string | null;
  assignedToName?: string | null;
  slaDueAt?: string | null;
  escalatedAt?: string | null;
  csatRating?: number | null;
  reopenCount?: number;
  createdAt: string;
  updatedAt: string;
  resolvedAt?: string | null;
  messages: SupportTicketMessage[];
  user?: { id?: string; name: string; email?: string; role?: string } | null;
  // Legacy optional aliases
  openedByUserId?: string;
  closedAt?: string | null;
}

export interface AdminAnalytics {
  gmvTrend: { date: string; gmv: number; orders?: number }[];
  categoryPerformance: { category: string; gmv: number; orders: number }[];
  cohortRetention: { cohort: string; size: number; retentionByMonth: number[] }[];
  totalGMV?: number;
}

export interface AdminStats {
  days?: number;
  totalBuyers: number;
  totalSellers: number;
  totalAgents: number;
  activeSellers: number;
  activeProducts: number;
  totalInquiries: number;
  totalOrders: number;
  cancelledOrders?: number;
  pendingSellers: number;
  pendingProducts: number;
  pendingAgents: number;
  openReports: number;
  openDisputes?: number;
  pendingReturns?: number;
  pendingPayoutAccounts: number;
  pendingTrustBadgeRequests: number;
  ordersLast14Days: { date: string; count: number }[];
  newUsersLast14Days: { date: string; count: number }[];
  totalGMV?: number;
  platformCommission?: number;
  refundedAmount?: number;
  gmvLast30Days?: { date: string; gmv: number; orders: number }[];
  categoryPerformance?: { category: string; gmv: number; orders: number }[];
  cohortRetention?: { cohort: string; size: number; retentionByMonth: number[] }[];
}
