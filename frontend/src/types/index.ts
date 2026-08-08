export type Role = "BUYER" | "SELLER" | "AGENT" | "ADMIN";

export interface User {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  role: Role;
  isVerified?: boolean;
  isBanned?: boolean;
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
  parentId?: string | null;
  children?: Category[];
}

export interface SellerProfile {
  id: string;
  companyName: string;
  gstNo?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  logoUrl?: string | null;
  bannerUrl?: string | null;
  aboutUs?: string | null;
  yearsInBusiness?: number | null;
  membershipTier: "FREE" | "SILVER" | "GOLD" | "PLATINUM";
  status: "PENDING" | "APPROVED" | "REJECTED" | "SUSPENDED";
  rating: number;
  isFeatured?: boolean;
  bannerPromoText?: string | null;
  verificationStatus?: "PENDING" | "VERIFIED" | "REJECTED";
  verificationDocUrl?: string | null;
  products?: Product[];
  reviews?: Review[];
  user?: { name: string; email?: string; createdAt: string };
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

export interface Product {
  id: string;
  name: string;
  description: string;
  priceMin?: number | null;
  priceMax?: number | null;
  moq?: number | null;
  images: string[];
  specs?: Record<string, string> | null;
  catalogPdfUrl?: string | null;
  status: "DRAFT" | "PENDING" | "ACTIVE" | "REJECTED";
  category?: Category;
  categoryId?: string;
  seller?: SellerProfile;
  sellerId?: string;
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
  createdAt: string;
  category?: Category;
  buyer?: { name: string };
  leadType?: "BUY_REQUIREMENT";
  leadStatus?: "NEW" | "CONTACTED" | "CONVERTED";
}

export interface InquiryLead extends Inquiry {
  leadType: "INQUIRY";
}

export interface BuyRequirementLead extends BuyRequirement {
  leadType: "BUY_REQUIREMENT";
  leadStatus: "NEW" | "CONTACTED" | "CONVERTED";
}

export type Lead = InquiryLead | BuyRequirementLead;

export interface OrderItem {
  id: string;
  productId: string;
  quantity: number;
  price: number;
  product?: Product;
}

export interface Order {
  id: string;
  status: "PLACED" | "CONFIRMED" | "SHIPPED" | "DELIVERED" | "CANCELLED";
  confirmedAt?: string | null;
  shippedAt?: string | null;
  deliveredAt?: string | null;
  cancelledAt?: string | null;
  totalAmount: number;
  paymentStatus: string;
  createdAt: string;
  items: OrderItem[];
  seller?: SellerProfile;
  buyer?: User;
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
  rating: number;
  comment?: string | null;
  sellerReply?: string | null;
  repliedAt?: string | null;
  createdAt: string;
  buyer?: { name: string };
  seller?: { companyName: string };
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

export interface SellerAnalytics {
  kpis: {
    profileViews: { value: number; changePct: number };
    inquiries: { value: number; changePct: number };
    responseRate: { value: number };
    productViews: { value: number };
  };
  trend: { date: string; views: number; inquiries: number }[];
  categoryLeads: { category: string; leads: number }[];
  funnel: { name: string; value: number }[];
}
