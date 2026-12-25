import { Suspense, lazy, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  Check,
  Truck,
  PackageCheck,
  X,
  Clock,
  RotateCcw,
  MapPinned,
  Gift,
  BellRing,
  Trash2,
  Camera,
  Loader2,
  User as UserIcon,
  Ban,
  LayoutDashboard,
  ShoppingBag,
  Wrench,
  FileText,
  MessageSquare,
  Building2,
  Sparkles,
  Bookmark,
  MapPin,
  CreditCard,
  Award,
  Crown,
  Repeat,
  ShieldCheck,
  Lock,
  HelpCircle,
  ClipboardList,
  ArrowRight,
  ChevronRight,
  Gavel,
} from "lucide-react";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";
import { useCartStore } from "../store/cartStore";
import { BuyRequirement, Inquiry, Order, OrderItem, SavedSearch } from "../types";
import { useTranslation } from "react-i18next";
import AddressBook from "../components/AddressBook";
import QuotationsCompare from "../components/buyer/QuotationsCompare";
import NotificationPreferences from "../components/NotificationPreferences";
import DisputeThread from "../components/DisputeThread";
import EscrowMilestoneTracker from "../components/EscrowMilestoneTracker";
import { openInvoicePdf } from "../utils/invoice";
import { EmptyState, KpiCard, SurfaceCard, ActionCardGroup, AlertBanner } from "../components/ui";
import { useSeo } from "../utils/useSeo";
const LoyaltyTab = lazy(() => import("../components/LoyaltyTab"));
const MembershipTab = lazy(() => import("../components/MembershipTab"));
const SubscriptionsTab = lazy(() => import("../components/SubscriptionsTab"));
const SupportTab = lazy(() => import("../components/SupportTab"));
const PrivacyDataTab = lazy(() => import("../components/PrivacyDataTab"));
const SavedPaymentMethods = lazy(() => import("../components/SavedPaymentMethods"));
const BuyerBusinessProfileTab = lazy(() => import("../components/buyer/BuyerBusinessProfileTab"));
const BuyerAssistantTab = lazy(() => import("../components/buyer/BuyerAssistantTab"));
const B2BProcurementTab = lazy(() => import("../components/buyer/B2BProcurementTab"));
const AccountSecurityTab = lazy(() => import("../components/buyer/AccountSecurityTab"));
const BuyerServicesTab = lazy(() => import("../components/buyer/BuyerServicesTab"));
const CompetitiveEdgeWorkspace = lazy(() => import("../components/CompetitiveEdgeWorkspace"));
const FutureCapabilitiesWorkspace = lazy(() => import("../components/FutureCapabilitiesWorkspace"));

const inquiryStatusColors: Record<string, string> = {
  NEW: "bg-brand-yellow/25 text-brand-text border-brand-yellow/30",
  RESPONDED: "bg-brand-blue/15 text-brand-blue border-brand-blue/25",
  CLOSED: "bg-gray-100/60 text-gray-500 border-gray-200/60",
};

// Per-item return-request lifecycle badges (see ReturnRequest in
// schema.prisma). Shown next to whichever line item a return was filed
// against, independent of the order's own coarse status.
const returnStatusColors: Record<string, string> = {
  REQUESTED: "bg-brand-yellow/25 text-brand-text border-brand-yellow/30",
  APPROVED: "bg-brand-blue/15 text-brand-blue border-brand-blue/25",
  REJECTED: "bg-brand-red/10 text-brand-red border-brand-red/25",
  PICKED_UP: "bg-brand-blue/15 text-brand-blue border-brand-blue/25",
  REFUNDED: "bg-green-100/60 text-green-700 border-green-200/60",
};
const returnStatusLabels: Record<string, string> = {
  REQUESTED: "Requested",
  APPROVED: "Approved — awaiting pickup",
  REJECTED: "Rejected",
  PICKED_UP: "Picked up",
  REFUNDED: "Refunded",
};

// Fixed left-to-right order of the (non-cancelled, non-returned) fulfillment
// lifecycle — mirrors the OrderStatus enum in schema.prisma. Returns/refunds
// and cancellation are rendered as their own terminal states below the line
// rather than as steps on it.
const TRACKING_STEPS: { key: Order["status"]; label: string; icon: typeof Clock }[] = [
  { key: "PLACED", label: "Placed", icon: Clock },
  { key: "CONFIRMED", label: "Confirmed", icon: Check },
  { key: "SHIPPED", label: "Shipped", icon: Truck },
  { key: "OUT_FOR_DELIVERY", label: "Out for delivery", icon: MapPinned },
  { key: "DELIVERED", label: "Delivered", icon: PackageCheck },
];

function OrderTracking({ order }: { order: Order }) {
  const [trackingDetail, setTrackingDetail] = useState<{ trackingNumber?: string | null; carrier?: string | null; trackingTimeline: { timestamp?: string; status?: string; location?: string; note?: string }[] } | null>(null);
  const [loadingTrack, setLoadingTrack] = useState(false);

  async function loadLiveTracking() {
    setLoadingTrack(true);
    try {
      const res = await api.get(`/orders/${order.id}/tracking`);
      setTrackingDetail(res.data);
    } catch {
      setTrackingDetail({ trackingNumber: order.trackingNumber, carrier: order.carrier, trackingTimeline: [] });
    } finally {
      setLoadingTrack(false);
    }
  }

  if (order.status === "CANCELLED") {
    return (
      <div className="flex items-center gap-2 text-brand-red text-sm mt-3">
        <X size={16} /> Order cancelled
        {order.cancelledAt && ` on ${new Date(order.cancelledAt).toLocaleDateString("en-IN")}`}
      </div>
    );
  }

  if (order.status === "RETURN_REQUESTED" || order.status === "RETURNED" || order.status === "REFUNDED") {
    const labels: Record<string, string> = {
      RETURN_REQUESTED: "Return requested — awaiting seller approval",
      RETURNED: "Return approved — refund in progress",
      REFUNDED: "Refunded",
    };
    return (
      <div className="flex items-center gap-2 text-brand-blue text-sm mt-3">
        <RotateCcw size={16} /> {labels[order.status]}
        {order.returnReason && <span className="text-gray-400">· "{order.returnReason}"</span>}
      </div>
    );
  }

  const currentIndex = TRACKING_STEPS.findIndex((s) => s.key === order.status);
  const timestamps: Record<string, string | null | undefined> = {
    PLACED: order.createdAt,
    CONFIRMED: order.confirmedAt,
    SHIPPED: order.shippedAt,
    OUT_FOR_DELIVERY: order.outForDeliveryAt,
    DELIVERED: order.deliveredAt,
  };

  return (
    <>
      <div className="flex items-center mt-4">
        {TRACKING_STEPS.map((step, i) => {
          const Icon = step.icon;
          const done = i <= currentIndex;
          const ts = timestamps[step.key];
          return (
            <div key={step.key} className="flex items-center flex-1 last:flex-none">
              <div className="flex flex-col items-center gap-1">
                <div
                  className={`w-7 h-7 rounded-full flex items-center justify-center border ${
                    done ? "bg-brand-blue border-brand-blue text-white" : "bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-400"
                  }`}
                >
                  <Icon size={13} />
                </div>
                <span className={`text-[11px] font-medium ${done ? "text-brand-blue dark:text-blue-400" : "text-slate-400"}`}>
                  {step.label}
                </span>
                {ts && <span className="text-[10px] text-slate-400">{new Date(ts).toLocaleDateString("en-IN")}</span>}
              </div>
              {i < TRACKING_STEPS.length - 1 && (
                <div className={`h-0.5 flex-1 mx-1 -mt-5 ${i < currentIndex ? "bg-brand-blue" : "bg-slate-200 dark:bg-slate-700"}`} />
              )}
            </div>
          );
        })}
      </div>
      {order.trackingNumber && (
        <div className="mt-2">
          <div className="flex items-center gap-3 flex-wrap text-xs text-gray-500">
            <span>
              Tracking: <span className="font-mono">{order.trackingNumber}</span>
              {order.carrier && ` via ${order.carrier}`}
            </span>
            <button
              type="button"
              onClick={loadLiveTracking}
              disabled={loadingTrack}
              className="text-brand-blue hover:underline font-medium"
            >
              {loadingTrack ? "Loading scans…" : trackingDetail ? "Refresh scans" : "View live timeline"}
            </button>
          </div>
          {trackingDetail && trackingDetail.trackingTimeline.length > 0 && (
            <div className="mt-2 pl-3 border-l-2 border-brand-blue/30 space-y-1 text-[11px] text-gray-500">
              {trackingDetail.trackingTimeline.map((ev, idx) => (
                <div key={idx}>
                  <span className="font-semibold text-gray-700 dark:text-slate-200">{ev.status || ev.note}</span>
                  {ev.location ? ` · ${ev.location}` : ""}
                  {ev.timestamp ? ` (${new Date(ev.timestamp).toLocaleString("en-IN")})` : ""}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {order.status !== "DELIVERED" && order.estimatedDeliveryAt && (
        <p className="text-xs text-gray-400 mt-1">
          Estimated delivery: {new Date(order.estimatedDeliveryAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
          {order.deliverySpeed && order.deliverySpeed !== "STANDARD" && (
            <span className="ml-1 text-brand-blue font-medium">
              ({order.deliverySpeed === "SAME_DAY" ? "Same-day" : "Express"})
            </span>
          )}
        </p>
      )}
      {order.paymentMethod === "COD" && (
        <p className="text-xs text-brand-yellow font-semibold mt-1">
          Cash on Delivery {order.codCollected ? "— collected" : "— pay on delivery"}
        </p>
      )}
      {order.paymentStatus?.startsWith("upi_") && (
        <p className="text-xs text-emerald-700 dark:text-emerald-400 font-semibold mt-1">
          UPI Payment:{" "}
          {order.paymentStatus.startsWith("upi_verified")
            ? "Verified & Paid"
            : order.paymentStatus === "upi_awaiting_payment"
            ? "Awaiting UPI completion"
            : "Pending seller verification"}
        </p>
      )}
    </>
  );
}

type BuyerTab =
  | "overview"
  | "orders"
  | "services"
  | "assistant"
  | "inquiries"
  | "requirements"
  | "procurement"
  | "edgeHub"
  | "futureLab"
  | "businessProfile"
  | "savedSearches"
  | "addresses"
  | "notifications"
  | "loyalty"
  | "membership"
  | "subscriptions"
  | "payments"
  | "support"
  | "security"
  | "privacy";

const VALID_BUYER_TABS: BuyerTab[] = [
  "overview",
  "orders",
  "services",
  "assistant",
  "inquiries",
  "requirements",
  "procurement",
  "edgeHub",
  "futureLab",
  "businessProfile",
  "savedSearches",
  "addresses",
  "notifications",
  "loyalty",
  "membership",
  "subscriptions",
  "payments",
  "support",
  "security",
  "privacy",
];

export default function BuyerDashboard() {
  useSeo({
    title: "Buyer Dashboard",
    robots: "noindex,nofollow",
  });
  const { user } = useAuthStore();
  const addToCart = useCartStore((s) => s.add);
  const loadCart = useCartStore((s) => s.load);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const urlTab = searchParams.get("tab");
  const resolveTab = (raw: string | null): BuyerTab => {
    if (raw === "business" || raw === "requirements") return "requirements";
    if (raw === "products") return "orders";
    if (raw && VALID_BUYER_TABS.includes(raw as BuyerTab)) return raw as BuyerTab;
    return "overview";
  };
  const [tab, setTab] = useState<BuyerTab>(() => resolveTab(urlTab));
  function selectTab(next: BuyerTab) {
    setTab(next);
    setSearchParams({ tab: next }, { replace: true });
  }
  const [rfqFilter, setRfqFilter] = useState<"ALL" | "DRAFT" | "OPEN" | "QUOTED" | "NEGOTIATION" | "ACCEPTED" | "REJECTED" | "EXPIRED">("ALL");
  const [orders, setOrders] = useState<Order[]>([]);
  const [inquiries, setInquiries] = useState<Inquiry[]>([]);
  const [requirements, setRequirements] = useState<BuyRequirement[]>([]);
  const [savedSearches, setSavedSearches] = useState<SavedSearch[]>([]);
  const [savedCarts, setSavedCarts] = useState<any[]>([]);
  const [cartRestoreNotice, setCartRestoreNotice] = useState("");
  const [returnFormItemId, setReturnFormItemId] = useState<string | null>(null);
  const [returnReasonCategory, setReturnReasonCategory] = useState("Defective or damaged item");
  const [returnClaimType, setReturnClaimType] = useState<"RETURN" | "PARTIAL_RETURN" | "DAMAGED_ITEM" | "MISSING_ITEM" | "WRONG_ITEM" | "EXCHANGE" | "REPLACEMENT">("RETURN");
  const [returnReason, setReturnReason] = useState("");
  const [returnQty, setReturnQty] = useState(1);
  const [returnError, setReturnError] = useState("");
  const [cancellingOrderId, setCancellingOrderId] = useState<string | null>(null);
  const [utrOrderId, setUtrOrderId] = useState<string | null>(null);
  const [utrInput, setUtrInput] = useState("");
  const [utrSubmitting, setUtrSubmitting] = useState(false);
  const isBusiness = user?.accountType === "B2B";
  const { t } = useTranslation();

  useEffect(() => {
    if (urlTab) setTab(resolveTab(urlTab));
  }, [urlTab]);

  function loadOrders() {
    api.get("/orders/me").then((res) => setOrders(res.data)).catch(() => {});
  }

  async function deleteSavedSearch(id: string) {
    try {
      await api.delete(`/saved-searches/${id}`);
      setSavedSearches((prev) => prev.filter((s) => s.id !== id));
    } catch (err: any) {
      setCartRestoreNotice(err?.response?.data?.error || "Could not delete saved search.");
    }
  }

  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [avatarMsg, setAvatarMsg] = useState<{ text: string; isError?: boolean } | null>(null);

  async function handleAvatarUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      setAvatarMsg({ text: "Please select an image file (JPG, PNG, WebP).", isError: true });
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      setAvatarMsg({ text: "Image size must be less than 10MB.", isError: true });
      return;
    }

    setUploadingAvatar(true);
    setAvatarMsg(null);

    try {
      const formData = new FormData();
      formData.append("avatar", file);

      const res = await api.post("/uploads/avatar", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });

      if (res.data?.user) {
        useAuthStore.getState().updateUser(res.data.user);
      } else if (res.data?.url) {
        useAuthStore.getState().updateUser({ avatarUrl: res.data.url });
      }
      setAvatarMsg({ text: "Profile photo updated successfully!" });
      setTimeout(() => setAvatarMsg(null), 3500);
    } catch (err: any) {
      setAvatarMsg({
        text: err?.response?.data?.error || "Failed to upload photo. Please try again.",
        isError: true,
      });
    } finally {
      setUploadingAvatar(false);
      e.target.value = "";
    }
  }

  async function handleRemoveAvatar() {
    if (!confirm("Are you sure you want to remove your profile photo?")) return;
    setUploadingAvatar(true);
    setAvatarMsg(null);
    try {
      await api.patch("/auth/me", { avatarUrl: null });
      useAuthStore.getState().updateUser({ avatarUrl: null });
      setAvatarMsg({ text: "Profile photo removed." });
      setTimeout(() => setAvatarMsg(null), 3000);
    } catch (err: any) {
      setAvatarMsg({
        text: err?.response?.data?.error || "Failed to remove photo.",
        isError: true,
      });
    } finally {
      setUploadingAvatar(false);
    }
  }

  useEffect(() => {
    if (!user) return;
    loadOrders();
    api.get("/inquiries/sent").then((res) => setInquiries(res.data || [])).catch(() => {});
    api.get("/inquiries/buy-requirements/mine").then((res) => setRequirements(res.data || [])).catch(() => {});
    api.get("/saved-searches/mine").then((res) => setSavedSearches(res.data || [])).catch(() => {});
    api.get("/commerce/saved-carts").then((res) => setSavedCarts(Array.isArray(res.data) ? res.data : [])).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  if (!user) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16">
        <EmptyState
          icon={<UserIcon size={24} />}
          title="Sign in to view your Buyer Account"
          description="Track product orders, compare supplier quotes, and manage service bookings from one workspace."
          action={
            <Link to="/login" className="px-4 py-2 rounded-lg bg-[#F97316] text-white text-xs font-semibold">
              Log In to Account
            </Link>
          }
        />
      </div>
    );
  }

  async function requestReturn(item: OrderItem) {
    setReturnError("");
    const fullReason = returnReason.trim() ? `${returnReasonCategory}: ${returnReason.trim()}` : returnReasonCategory;
    try {
      await api.post(`/returns`, { orderItemId: item.id, quantity: returnQty, reason: fullReason, claimType: returnClaimType });
      setReturnFormItemId(null);
      setReturnReason("");
      setReturnQty(1);
      loadOrders();
    } catch (err: any) {
      setReturnError(err?.response?.data?.error || "Could not submit return/RMA request.");
    }
  }

  async function cancelOrder(orderId: string) {
    if (!confirm("Cancel this order? Stock and any eligible payment refund will be processed.")) return;
    setCancellingOrderId(orderId);
    try {
      await api.post(`/orders/${orderId}/cancel`, { reason: "Cancelled by buyer from dashboard" });
      loadOrders();
    } catch (err: any) {
      setReturnError(err?.response?.data?.error || "Could not cancel order.");
    } finally {
      setCancellingOrderId(null);
    }
  }

  // How many units of this line item are still eligible for a fresh return
  // request — total quantity minus whatever's already tied up in a
  // non-rejected ReturnRequest against it.
  function returnableQty(item: OrderItem) {
    const claimed = (item.returnRequests ?? [])
      .filter((r) => r.status !== "REJECTED")
      .reduce((sum, r) => sum + r.quantity, 0);
    return item.quantity - claimed;
  }

  const [buyAgainNotice, setBuyAgainNotice] = useState("");
  const [orderSearch, setOrderSearch] = useState("");
  const [orderStatusFilter, setOrderStatusFilter] = useState("");

  function buyAgain(order: Order) {
    let addedCount = 0;
    let skippedCount = 0;
    for (const item of order.items) {
      if (item.product && item.product.status === "ACTIVE") {
        addToCart(item.product, item.quantity, (item as any).variant, (item as any).offer);
        addedCount++;
      } else {
        skippedCount++;
      }
    }
    if (addedCount === 0) {
      setBuyAgainNotice("None of the items from that order are currently available.");
      return;
    }
    if (skippedCount > 0) {
      setBuyAgainNotice(`Added ${addedCount} available item(s) to cart (${skippedCount} discontinued/unavailable).`);
    }
    navigate("/cart");
  }

  const totalSpend = orders
    .filter((o) => o.status !== "CANCELLED")
    .reduce((sum, o) => sum + (o.totalAmount || 0), 0);
  const openRfqCount = requirements.filter((r) => r.status === "OPEN" || r.status === "DRAFT").length;

  const navGroups: {
    group: string;
    items: { key: BuyerTab; label: string; icon: typeof ShoppingBag; count?: number }[];
  }[] = [
    {
      group: "Orders & Sourcing",
      items: [
        { key: "overview", label: "Overview", icon: LayoutDashboard },
        { key: "orders", label: t("dashboard.buyer.orders", "My Orders"), icon: ShoppingBag, count: orders.length },
        { key: "services", label: "Services & Bookings", icon: Wrench },
        { key: "requirements", label: t("dashboard.buyer.requirements", "RFQs & Quotes"), icon: ClipboardList, count: requirements.length },
        { key: "inquiries", label: t("dashboard.buyer.inquiries", "Direct Inquiries"), icon: MessageSquare, count: inquiries.length },
      ],
    },
    {
      group: "B2B Procurement",
      items: [
        { key: "procurement", label: "Procurement Hub", icon: FileText },
        { key: "edgeHub", label: "Auctions, BOM & Credit", icon: Gavel },
        { key: "futureLab", label: "ONDC, Group-Buy & ESG", icon: Sparkles },
        { key: "businessProfile", label: "Business Profile", icon: Building2 },
        { key: "assistant", label: "Smart Assistant", icon: Sparkles },
      ],
    },
    {
      group: "Saved & Perks",
      items: [
        { key: "savedSearches", label: "Saved Carts & Searches", icon: Bookmark, count: savedSearches.length + savedCarts.length },
        { key: "addresses", label: t("dashboard.buyer.addresses", "Addresses"), icon: MapPin },
        { key: "payments", label: "Saved Payments", icon: CreditCard },
        { key: "subscriptions", label: t("dashboard.buyer.subscriptions", "Subscribe & Save"), icon: Repeat },
        { key: "membership", label: t("dashboard.buyer.prime", "Prime"), icon: Crown },
        { key: "loyalty", label: t("dashboard.buyer.points_referrals", "Points & Referrals"), icon: Award },
      ],
    },
    {
      group: "Account & Safety",
      items: [
        { key: "notifications", label: t("dashboard.buyer.notifications", "Notifications"), icon: BellRing },
        { key: "security", label: "Security & MFA", icon: ShieldCheck },
        { key: "privacy", label: "Privacy & Data", icon: Lock },
        { key: "support", label: "Support & Help", icon: HelpCircle },
      ],
    },
  ];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
      {/* Profile & Account Header Banner */}
      <SurfaceCard className="p-4 sm:p-5 mb-6 flex flex-col sm:flex-row items-center sm:items-center justify-between gap-4">
        <div className="flex flex-col sm:flex-row items-center gap-4 min-w-0">
          <div className="relative group shrink-0">
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full overflow-hidden border-2 border-brand-blue/80 shadow-sm bg-white flex items-center justify-center">
              {user?.avatarUrl ? (
                <img src={user.avatarUrl} alt={user.name} className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full bg-blue-50 text-brand-blue flex items-center justify-center text-2xl font-bold">
                  {user?.name ? user.name.charAt(0).toUpperCase() : <UserIcon size={28} />}
                </div>
              )}
            </div>
            <label
              htmlFor="buyer-avatar-input"
              className="absolute bottom-0 right-0 w-7 h-7 rounded-full bg-brand-blue text-white shadow flex items-center justify-center cursor-pointer hover:bg-blue-700 transition"
              title="Upload photo"
            >
              {uploadingAvatar ? <Loader2 size={13} className="animate-spin" /> : <Camera size={13} />}
              <input
                id="buyer-avatar-input"
                type="file"
                accept="image/*"
                className="hidden"
                disabled={uploadingAvatar}
                onChange={handleAvatarUpload}
              />
            </label>
          </div>

          <div className="text-center sm:text-left min-w-0">
            <div className="flex items-center justify-center sm:justify-start gap-2 flex-wrap">
              <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">{user?.name}</h1>
              <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-blue-50 text-brand-blue border border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800">
                {isBusiness ? "B2B Business Buyer" : "Personal & Business Account"}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {user?.email} {user?.phone && `· ${user.phone}`}
            </p>
            {avatarMsg && (
              <p className={`text-xs mt-1.5 ${avatarMsg.isError ? "text-red-600" : "text-emerald-600 font-semibold"}`}>
                {avatarMsg.text}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap justify-center">
          <label
            htmlFor="buyer-avatar-input"
            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer flex items-center gap-1.5 transition"
          >
            <Camera size={13} />
            {user?.avatarUrl ? "Change Photo" : "Upload Photo"}
          </label>
          {user?.avatarUrl && (
            <button
              onClick={handleRemoveAvatar}
              disabled={uploadingAvatar}
              className="text-xs text-red-600 hover:underline py-1.5 px-2 font-medium"
            >
              Remove
            </button>
          )}
          <Link
            to="/post-requirement"
            className="px-3.5 py-1.5 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-semibold transition"
          >
            + Post RFQ
          </Link>
        </div>
      </SurfaceCard>

      {user.role === "SELLER" && (
        <AlertBanner
          tone="info"
          title="Seller Account Active"
          message="You are signed in as a Seller. Switch to your dedicated Seller Hub to manage listings, leads, and settlements."
          className="mb-6"
          action={
            <Link to="/dashboard/seller" className="px-3 py-1.5 rounded-lg bg-[#0F172A] text-white text-xs font-semibold">
              Open Seller Hub
            </Link>
          }
        />
      )}

      {/* 2-Column Responsive Buyer Account Shell */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Grouped Sidebar (Desktop) & Categorized Switcher (Mobile/Tablet) */}
        <aside className="lg:col-span-3 space-y-4 lg:sticky lg:top-20">
          {/* Mobile Compact Dropdown / Pills */}
          <div className="lg:hidden">
            <label htmlFor="buyer-section-select" className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
              Account Section
            </label>
            <select
              id="buyer-section-select"
              value={tab}
              onChange={(e) => selectTab(e.target.value as BuyerTab)}
              className="input-glass w-full text-sm font-semibold"
            >
              {navGroups.map((g) => (
                <optgroup key={g.group} label={g.group}>
                  {g.items.map((item) => (
                    <option key={item.key} value={item.key}>
                      {item.label}
                      {item.count != null ? ` (${item.count})` : ""}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>

          {/* Desktop Grouped Sidebar */}
          <SurfaceCard className="hidden lg:block p-3 space-y-4">
            {navGroups.map((g) => (
              <div key={g.group}>
                <p className="px-2.5 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  {g.group}
                </p>
                <div className="space-y-0.5">
                  {g.items.map((item) => {
                    const Icon = item.icon;
                    const active = tab === item.key;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => selectTab(item.key)}
                        className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs font-medium transition-all ${
                          active
                            ? "bg-[#0F172A] text-white font-semibold shadow-sm border-l-2 border-l-[#F97316] dark:bg-brand-blue"
                            : "text-slate-700 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-slate-800/80 hover:text-slate-900 dark:hover:text-white"
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <Icon size={15} className="shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {item.count != null && item.count > 0 && (
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                              active ? "bg-white/20 text-white" : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                            }`}
                          >
                            {item.count}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </SurfaceCard>
        </aside>

        {/* Right Main Content Workspace */}
        <div className="lg:col-span-9 min-w-0 space-y-6">
          {tab === "overview" && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                <KpiCard
                  title="Total Orders"
                  value={orders.length}
                  subtitle={`₹${totalSpend.toLocaleString("en-IN")} spend`}
                  icon={<ShoppingBag size={16} />}
                  tone="blue"
                  onClick={() => selectTab("orders")}
                />
                <KpiCard
                  title="Open RFQs"
                  value={openRfqCount}
                  subtitle={`${requirements.length} total RFQs`}
                  icon={<ClipboardList size={16} />}
                  tone="orange"
                  onClick={() => selectTab("requirements")}
                />
                <KpiCard
                  title="Inquiries"
                  value={inquiries.length}
                  subtitle="Supplier messages"
                  icon={<MessageSquare size={16} />}
                  tone="emerald"
                  onClick={() => selectTab("inquiries")}
                />
                <KpiCard
                  title="Saved Items"
                  value={savedCarts.length + savedSearches.length}
                  subtitle="Carts & alerts"
                  icon={<Bookmark size={16} />}
                  onClick={() => selectTab("savedSearches")}
                />
              </div>

              <ActionCardGroup
                title="Quick Actions"
                items={[
                  {
                    label: "Track Recent Orders",
                    description: "Invoices, live tracking & returns",
                    icon: <Truck size={16} />,
                    onClick: () => selectTab("orders"),
                  },
                  {
                    label: "Compare B2B Quotes",
                    description: "Review supplier bids on active RFQs",
                    icon: <ClipboardList size={16} />,
                    onClick: () => selectTab("requirements"),
                  },
                  {
                    label: "Service Bookings & AMC",
                    description: "Inspect work orders & completion signoff",
                    icon: <Wrench size={16} />,
                    onClick: () => selectTab("services"),
                  },
                  {
                    label: "Enterprise Procurement",
                    description: "Purchase requests & department approvers",
                    icon: <Building2 size={16} />,
                    onClick: () => selectTab("procurement"),
                  },
                  {
                    label: "Post New B2B RFQ",
                    description: "Invite quotes from verified OEMs",
                    icon: <FileText size={16} />,
                    to: "/post-requirement",
                  },
                  {
                    label: "Explore Marketplace",
                    description: "Browse products, suppliers & services",
                    icon: <ArrowRight size={16} />,
                    to: "/products",
                  },
                ]}
              />

              <SurfaceCard className="p-5">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">Recent Orders</h2>
                  <button
                    type="button"
                    onClick={() => selectTab("orders")}
                    className="text-xs font-semibold text-brand-blue hover:underline inline-flex items-center gap-0.5"
                  >
                    View all <ChevronRight size={13} />
                  </button>
                </div>
                {orders.length > 0 ? (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {orders.slice(0, 3).map((order) => (
                      <div key={order.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 dark:text-white">Order #{order.id.slice(-8)}</p>
                          <p className="text-slate-500 dark:text-slate-400 truncate">
                            {order.seller?.companyName ?? "Verified Seller"} · {new Date(order.createdAt).toLocaleDateString("en-IN")}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-bold text-slate-900 dark:text-white tabular-nums">
                            ₹{order.totalAmount.toLocaleString("en-IN")}
                          </p>
                          <p className="text-[11px] font-medium text-brand-blue">{order.status}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <EmptyState
                    icon={<ShoppingBag size={20} />}
                    title="No recent orders yet"
                    description="Start shopping verified B2C & B2B products or submit a bulk RFQ."
                    action={
                      <Link to="/products" className="px-4 py-2 rounded-lg bg-[#F97316] text-white text-xs font-semibold">
                        Browse Catalog
                      </Link>
                    }
                  />
                )}
              </SurfaceCard>
            </div>
          )}

          <Suspense fallback={<div className="p-6 text-xs text-slate-400">Loading section…</div>}>
            {tab === "procurement" && <B2BProcurementTab />}
            {tab === "edgeHub" && <CompetitiveEdgeWorkspace defaultTab="auctions" />}
            {tab === "futureLab" && <FutureCapabilitiesWorkspace defaultTab="groupBuy" />}
            {tab === "services" && <BuyerServicesTab />}
            {tab === "security" && <AccountSecurityTab />}
            {tab === "assistant" && <BuyerAssistantTab />}
            {tab === "payments" && <SavedPaymentMethods allowAddUpi />}
            {tab === "support" && <SupportTab />}
            {tab === "privacy" && <PrivacyDataTab />}
            {tab === "notifications" && <NotificationPreferences />}
            {tab === "loyalty" && <LoyaltyTab />}
            {tab === "membership" && <MembershipTab />}
            {tab === "subscriptions" && <SubscriptionsTab />}
            {tab === "businessProfile" && <BuyerBusinessProfileTab />}
          </Suspense>

          {tab === "orders" && (
            <div className="space-y-4">
              {buyAgainNotice && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-700 px-3 py-2 text-xs text-amber-800 dark:text-amber-300 flex items-center justify-between gap-2">
                  <span>{buyAgainNotice}</span>
                  <button type="button" onClick={() => setBuyAgainNotice("")} className="font-bold">×</button>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="search"
                  value={orderSearch}
                  onChange={(e) => setOrderSearch(e.target.value)}
                  placeholder="Search orders by ID, seller, or product..."
                  className="input-glass text-xs py-1.5 px-3 flex-1 min-w-[12rem]"
                />
                <select
                  aria-label="Filter buyer orders by status"
                  value={orderStatusFilter}
                  onChange={(e) => setOrderStatusFilter(e.target.value)}
                  className="input-glass text-xs py-1.5 px-2.5"
                >
                  <option value="">All Statuses</option>
                  <option value="PLACED">Placed</option>
                  <option value="CONFIRMED">Confirmed</option>
                  <option value="SHIPPED">Shipped</option>
                  <option value="DELIVERED">Delivered</option>
                  <option value="CANCELLED">Cancelled</option>
                </select>
              </div>
              {orders
                .filter((order) => {
                  if (orderStatusFilter && order.status !== orderStatusFilter) return false;
                  if (orderSearch.trim()) {
                    const q = orderSearch.trim().toLowerCase();
                    const hay = `${order.id} ${order.seller?.companyName || ""} ${order.items.map((i) => i.product?.name || "").join(" ")}`.toLowerCase();
                    if (!hay.includes(q)) return false;
                  }
                  return true;
                })
                .map((order) => (
                <div key={order.id} className="card p-5">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div>
                      <p className="font-semibold text-sm text-slate-900 dark:text-white">Order #{order.id.slice(-8)}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {order.seller?.companyName ?? "Seller"} · {new Date(order.createdAt).toLocaleDateString("en-IN")}
                      </p>
                    </div>
                    <div className="text-right">
                      {order.discountAmount ? (
                        <p className="text-[11px] text-slate-400 line-through">
                          ₹{(order.totalAmount + order.discountAmount).toLocaleString("en-IN")}
                        </p>
                      ) : null}
                      <p className="font-bold text-brand-blue text-sm tabular-nums">₹{order.totalAmount.toLocaleString("en-IN")}</p>
                      {order.couponCode && (
                        <p className="text-[11px] text-emerald-600 font-medium">
                          {order.couponCode === "INSTANT10" ? "10% Instant Store Discount" : `Discount: ${order.couponCode}`}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-300 mt-2 space-y-1.5">
                    {order.items.map((item) => (
                      <div key={item.id} className="flex items-center justify-between gap-2 flex-wrap">
                        <span>
                          {item.product?.name ?? "Item"} x{item.quantity}
                          {item.variantLabel && ` (${item.variantLabel})`}
                        </span>
                        <div className="flex items-center gap-2">
                          {(item.returnRequests ?? []).map((r) => (
                            <span
                              key={r.id}
                              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${returnStatusColors[r.status]}`}
                              title={r.sellerNote ?? undefined}
                            >
                              Return: {returnStatusLabels[r.status]}
                              {r.refundAmount != null ? ` (₹${r.refundAmount.toLocaleString("en-IN")})` : ""}
                              {r.refundedAt ? ` · ${new Date(r.refundedAt).toLocaleDateString("en-IN")}` : ""}
                            </span>
                          ))}
                          {order.status === "DELIVERED" && returnableQty(item) > 0 && (
                            <button
                              onClick={() => {
                                setReturnFormItemId(item.id);
                                setReturnQty(1);
                              }}
                              className="text-[11px] text-brand-blue hover:underline font-medium"
                            >
                              Request return
                            </button>
                          )}
                        </div>
                        {returnFormItemId === item.id && (
                          <div className="w-full flex flex-wrap gap-2 items-center mt-1 p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                            {returnError && <p className="w-full text-xs text-red-600 font-medium">{returnError}</p>}
                            <input
                              type="number"
                              min={1}
                              max={returnableQty(item)}
                              value={returnQty}
                              onChange={(e) => setReturnQty(Math.max(1, Math.min(returnableQty(item), Number(e.target.value) || 1)))}
                              className="input-glass w-16 text-sm"
                            />
                            <select
                              value={returnClaimType}
                              onChange={(e) => setReturnClaimType(e.target.value as any)}
                              className="input-glass text-xs"
                            >
                              <option value="RETURN">Full Return (Refund)</option>
                              <option value="PARTIAL_RETURN">Partial Return</option>
                              <option value="DAMAGED_ITEM">Damaged Item Claim</option>
                              <option value="MISSING_ITEM">Missing Item Claim</option>
                              <option value="WRONG_ITEM">Wrong Item Claim</option>
                              <option value="REPLACEMENT">Replacement Order</option>
                              <option value="EXCHANGE">Exchange Variant</option>
                            </select>
                            <select
                              value={returnReasonCategory}
                              onChange={(e) => setReturnReasonCategory(e.target.value)}
                              className="input-glass text-xs"
                            >
                              <option value="Defective or damaged item">Defective or damaged item</option>
                              <option value="Wrong item delivered">Wrong item delivered</option>
                              <option value="Missing parts or accessories">Missing parts or accessories</option>
                              <option value="Quality not as expected">Quality not as expected</option>
                              <option value="Other">Other</option>
                            </select>
                            <input
                              value={returnReason}
                              onChange={(e) => setReturnReason(e.target.value)}
                              placeholder="Additional details (optional)"
                              className="input-glass flex-1 text-sm min-w-[160px]"
                            />
                            <button onClick={() => requestReturn(item)} className="px-3 py-1.5 rounded-lg bg-brand-blue text-white text-xs font-semibold shrink-0">
                              Submit
                            </button>
                            <button onClick={() => setReturnFormItemId(null)} className="text-xs text-slate-500 shrink-0">
                              Cancel
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                  {order.giftWrap && (
                    <p className="text-[11px] text-brand-blue mt-1 flex items-center gap-1">
                      <Gift size={11} /> Gift wrapped{order.giftMessage ? `: "${order.giftMessage}"` : ""}
                    </p>
                  )}
                  <OrderTracking order={order} />
                  {(order.paymentStatus === "upi_awaiting_payment" || order.paymentStatus === "upi_pending") && (
                    <div className="mt-3 p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="font-semibold text-emerald-800 dark:text-emerald-300">
                          UPI payment awaiting UTR confirmation
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setUtrOrderId(utrOrderId === order.id ? null : order.id);
                            setUtrInput("");
                          }}
                          className="text-brand-blue font-bold hover:underline"
                        >
                          {utrOrderId === order.id ? "Close" : "Enter 12-digit UPI UTR"}
                        </button>
                      </div>
                      {utrOrderId === order.id && (
                        <div className="flex gap-2 mt-2">
                          <input
                            value={utrInput}
                            onChange={(e) => setUtrInput(e.target.value)}
                            placeholder="Enter 12-digit UPI Ref / UTR"
                            maxLength={35}
                            className="input-glass flex-1 text-xs font-mono py-1.5"
                          />
                          <button
                            type="button"
                            disabled={utrSubmitting || utrInput.trim().length < 6}
                            onClick={async () => {
                              setUtrSubmitting(true);
                              setReturnError("");
                              try {
                                await api.post(`/orders/${order.id}/submit-upi-utr`, { upiUtr: utrInput.trim() });
                                setUtrOrderId(null);
                                setUtrInput("");
                                loadOrders();
                              } catch (err: any) {
                                setReturnError(err?.response?.data?.error || "Could not save UPI UTR. Please verify the reference number.");
                              } finally {
                                setUtrSubmitting(false);
                              }
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[#F97316] text-white text-xs font-semibold shrink-0"
                          >
                            {utrSubmitting ? "Saving…" : "Submit UTR"}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                  <DisputeThread orderId={order.id} viewerRole="BUYER" />

                  {order.totalAmount >= 25000 && order.status !== "CANCELLED" && (
                    <div className="mt-3">
                      <EscrowMilestoneTracker orderId={order.id} />
                    </div>
                  )}

                  <div className="flex items-center gap-4 mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex-wrap">
                    <button onClick={() => buyAgain(order)} className="text-xs font-semibold text-brand-blue hover:underline">
                      {t("dashboard.buyer.buy_again", "Buy again")}
                    </button>
                    <button onClick={() => openInvoicePdf(api, order.id)} className="text-xs font-semibold text-brand-blue hover:underline">
                      {t("dashboard.buyer.download_invoice", "Download GST invoice")}
                    </button>
                    {(order.status === "PLACED" || order.status === "CONFIRMED") && (
                      <button
                        type="button"
                        disabled={cancellingOrderId === order.id}
                        onClick={() => cancelOrder(order.id)}
                        className="text-xs font-semibold text-red-600 hover:underline inline-flex items-center gap-1 disabled:opacity-50"
                      >
                        <Ban size={12} />
                        {cancellingOrderId === order.id ? "Cancelling…" : "Cancel order"}
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {orders.length === 0 && (
                <EmptyState
                  icon={<ShoppingBag size={22} />}
                  title={t("dashboard.buyer.no_orders", "You haven't placed any orders yet.")}
                  description="Explore verified products and industrial equipment across BharathMart."
                  action={
                    <Link to="/products" className="px-4 py-2 rounded-lg bg-[#F97316] text-white text-xs font-semibold">
                      Shop Products
                    </Link>
                  }
                />
              )}
            </div>
          )}

          {tab === "inquiries" && (
            <div className="space-y-3">
              {inquiries.map((inq) => (
                <div key={inq.id} className="card p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="font-semibold text-sm text-slate-900 dark:text-white">{inq.seller?.companyName}</p>
                      {inq.product && <p className="text-xs text-slate-500 dark:text-slate-400">Re: {inq.product.name}</p>}
                      <p className="text-sm text-slate-700 dark:text-slate-300 mt-1">{inq.message}</p>
                    </div>
                    <span className={`text-xs font-semibold px-2.5 py-1 rounded-full shrink-0 border ${inquiryStatusColors[inq.status]}`}>
                      {inq.status}
                    </span>
                  </div>
                  <QuotationsCompare inquiryId={inq.id} />
                </div>
              ))}
              {inquiries.length === 0 && (
                <EmptyState
                  icon={<MessageSquare size={22} />}
                  title={t("dashboard.buyer.no_inquiries", "You haven't sent any inquiries yet.")}
                  description="Contact verified manufacturers directly from any B2B product or supplier storefront."
                  action={
                    <Link to="/suppliers" className="px-4 py-2 rounded-lg bg-brand-blue text-white text-xs font-semibold">
                      Find Suppliers
                    </Link>
                  }
                />
              )}
            </div>
          )}

          {tab === "requirements" && (() => {
            const filteredRfqs = requirements.filter((r) => {
              const qs = r.quotations || [];
              if (rfqFilter === "ALL") return true;
              if (rfqFilter === "DRAFT") return r.status === "DRAFT";
              if (rfqFilter === "OPEN") return r.status === "OPEN";
              if (rfqFilter === "EXPIRED") return r.status === "EXPIRED";
              if (rfqFilter === "QUOTED") return qs.length > 0;
              if (rfqFilter === "NEGOTIATION") return qs.some((q) => q.status === "COUNTERED" || (q.revisionNumber ?? 1) > 1);
              if (rfqFilter === "ACCEPTED") return qs.some((q) => q.status === "ACCEPTED") || r.status === "CONVERTED";
              if (rfqFilter === "REJECTED") return qs.length > 0 && qs.every((q) => q.status === "REJECTED");
              return true;
            });

            async function updateRfqStatus(id: string, nextStatus: "OPEN" | "CLOSED") {
              try {
                const res = await api.put(`/inquiries/buy-requirements/${id}`, { status: nextStatus });
                setRequirements((prev) => prev.map((item) => (item.id === id ? { ...item, status: res.data.status } : item)));
              } catch (err: any) {
                setCartRestoreNotice(err?.response?.data?.error || "Could not update RFQ status.");
              }
            }

            return (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { key: "ALL", label: "All" },
                      { key: "DRAFT", label: "Drafts" },
                      { key: "OPEN", label: "Published" },
                      { key: "QUOTED", label: "Received Quotes" },
                      { key: "NEGOTIATION", label: "Negotiations" },
                      { key: "ACCEPTED", label: "Accepted" },
                      { key: "REJECTED", label: "Rejected" },
                      { key: "EXPIRED", label: "Expired" },
                    ].map((f) => (
                      <button
                        key={f.key}
                        type="button"
                        onClick={() => setRfqFilter(f.key as any)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
                          rfqFilter === f.key
                            ? "bg-brand-blue text-white border-brand-blue"
                            : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50"
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                  <Link to="/post-requirement" className="px-3.5 py-2 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-semibold">
                    {t("dashboard.buyer.post_requirement", "Post RFQ")}
                  </Link>
                </div>

                {filteredRfqs.map((r) => (
                  <div key={r.id} className="card p-4">
                    <div className="flex items-start justify-between flex-wrap gap-2">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="font-semibold text-sm text-slate-900 dark:text-white">{r.category?.name ?? "Requirement"}</p>
                          {r.isRecurring && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                              Recurring
                            </span>
                          )}
                        </div>
                        <p className="text-sm text-slate-700 dark:text-slate-300 mt-1">{r.description}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                          {r.quantity ? `Qty: ${r.quantity} ${r.unitOfMeasurement || ""}` : ""}
                          {r.budget ? ` · Budget: ${r.budget}` : ""}
                          {r.targetPrice ? ` · Target ₹${r.targetPrice}/unit` : ""}
                          {r.deliveryCity ? ` · Deliver to ${r.deliveryCity}` : ""}
                          {r.deliveryTimeline ? ` · ${r.deliveryTimeline}` : ""}
                          {r.expiresAt ? ` · Expires ${new Date(r.expiresAt).toLocaleDateString()}` : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {r.status === "DRAFT" && (
                          <button
                            type="button"
                            onClick={() => updateRfqStatus(r.id, "OPEN")}
                            className="text-xs px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-500"
                          >
                            Publish Draft
                          </button>
                        )}
                        {r.status === "OPEN" && (
                          <button
                            type="button"
                            onClick={() => updateRfqStatus(r.id, "CLOSED")}
                            className="text-xs px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 font-medium"
                          >
                            Close RFQ
                          </button>
                        )}
                        <span className="text-xs font-semibold px-2.5 py-1 rounded-full border bg-blue-50 text-brand-blue border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800">
                          {r.status} ({r.quotations?.length || 0} quotes)
                        </span>
                      </div>
                    </div>
                    {r.status !== "DRAFT" && <QuotationsCompare buyRequirementId={r.id} />}
                  </div>
                ))}

                {filteredRfqs.length === 0 && (
                  <EmptyState
                    icon={<ClipboardList size={22} />}
                    title={`No RFQs match "${rfqFilter}"`}
                    description="Post a structured sourcing requirement to receive competitive quotes from verified suppliers."
                    action={
                      <Link to="/post-requirement" className="px-4 py-2 rounded-lg bg-[#F97316] text-white text-xs font-semibold">
                        Post B2B RFQ
                      </Link>
                    }
                  />
                )}
              </div>
            );
          })()}

          {tab === "addresses" && <AddressBook />}

          {tab === "savedSearches" && (
            <div className="space-y-6">
              {cartRestoreNotice && (
                <AlertBanner tone="success" message={cartRestoreNotice} onDismiss={() => setCartRestoreNotice("")} />
              )}

              {/* Relocated Saved Cart Templates where Buyers Expect Them */}
              <SurfaceCard className="p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Bookmark size={16} className="text-[#F97316]" /> Saved Cart Templates ({savedCarts.length})
                  </h2>
                  <button
                    type="button"
                    onClick={() => selectTab("services")}
                    className="text-xs text-brand-blue hover:underline"
                  >
                    Create from cart in Services &amp; Templates
                  </button>
                </div>
                {savedCarts.length > 0 ? (
                  <div className="space-y-2 text-xs">
                    {savedCarts.map((sc) => (
                      <div
                        key={sc.id}
                        className="p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 flex items-center justify-between gap-2"
                      >
                        <span className="font-medium text-slate-800 dark:text-slate-100">
                          <strong>{sc.name}</strong> ({Array.isArray(sc.itemsJson) ? sc.itemsJson.length : 0} items)
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await api.post(`/commerce/saved-carts/${sc.id}/restore`);
                              loadCart();
                              setCartRestoreNotice(`Restored "${sc.name}" into your active cart.`);
                            } catch (err: any) {
                              setCartRestoreNotice(err?.response?.data?.error || `Could not restore "${sc.name}".`);
                            }
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#0F172A] text-white text-xs font-semibold hover:bg-brand-blue transition"
                        >
                          Load into Cart
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    No saved cart templates yet — save recurring spares or order templates for 1-click reorder.
                  </p>
                )}
              </SurfaceCard>

              {/* Saved Search Watchlists */}
              <SurfaceCard className="p-5 space-y-3">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <BellRing size={16} className="text-brand-blue" /> Saved Search Alerts ({savedSearches.length})
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Receive alerts when matching listings go live.
                  </p>
                </div>
                {savedSearches.map((s) => (
                  <div key={s.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-slate-900 dark:text-white truncate">{s.label}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                        {[
                          s.category ? `Category: ${s.category}` : null,
                          s.brand ? `Brand: ${s.brand}` : null,
                          s.mode ? s.mode : null,
                          s.city ? s.city : null,
                          s.minPrice != null || s.maxPrice != null ? `₹${s.minPrice ?? 0}–${s.maxPrice ?? "∞"}` : null,
                        ]
                          .filter(Boolean)
                          .join(" · ") || "All filters"}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => deleteSavedSearch(s.id)}
                      className="text-red-500 hover:text-red-700 shrink-0 p-1"
                      aria-label="Delete saved search"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                ))}
                {savedSearches.length === 0 && (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    No saved searches yet — click &ldquo;Save this search&rdquo; on any search results page.
                  </p>
                )}
              </SurfaceCard>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
