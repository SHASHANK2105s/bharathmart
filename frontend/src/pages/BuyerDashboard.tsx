import { Suspense, lazy, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Check, Truck, PackageCheck, X, Clock, RotateCcw, MapPinned, Gift, BellRing, Trash2, Camera, Loader2, User as UserIcon, ShieldCheck, Ban } from "lucide-react";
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
                    done ? "bg-brand-blue border-brand-blue text-white" : "bg-white/50 border-gray-300 text-gray-300"
                  }`}
                >
                  <Icon size={13} />
                </div>
                <span className={`text-[11px] font-medium ${done ? "text-brand-blue" : "text-gray-400"}`}>
                  {step.label}
                </span>
                {ts && <span className="text-[10px] text-gray-400">{new Date(ts).toLocaleDateString("en-IN")}</span>}
              </div>
              {i < TRACKING_STEPS.length - 1 && (
                <div className={`h-0.5 flex-1 mx-1 -mt-5 ${i < currentIndex ? "bg-brand-blue" : "bg-gray-200"}`} />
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

export default function BuyerDashboard() {
  const { user } = useAuthStore();
  const addToCart = useCartStore((s) => s.add);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const urlTab = searchParams.get("tab");
  type BuyerTab = "orders" | "assistant" | "inquiries" | "requirements" | "procurement" | "businessProfile" | "savedSearches" | "addresses" | "notifications" | "loyalty" | "membership" | "subscriptions" | "payments" | "support" | "security" | "privacy";
  const initialTab: BuyerTab =
    urlTab === "business" || urlTab === "requirements"
      ? "requirements"
      : urlTab === "assistant" || urlTab === "procurement" || urlTab === "businessProfile" || urlTab === "inquiries" || urlTab === "addresses" || urlTab === "savedSearches" || urlTab === "notifications" || urlTab === "loyalty" || urlTab === "membership" || urlTab === "subscriptions" || urlTab === "payments" || urlTab === "support" || urlTab === "security" || urlTab === "privacy"
      ? (urlTab as BuyerTab)
      : "orders";
  const [tab, setTab] = useState<BuyerTab>(initialTab);
  const [rfqFilter, setRfqFilter] = useState<"ALL" | "DRAFT" | "OPEN" | "QUOTED" | "NEGOTIATION" | "ACCEPTED" | "REJECTED" | "EXPIRED">("ALL");
  const [orders, setOrders] = useState<Order[]>([]);
  const [inquiries, setInquiries] = useState<Inquiry[]>([]);
  const [requirements, setRequirements] = useState<BuyRequirement[]>([]);
  const [savedSearches, setSavedSearches] = useState<SavedSearch[]>([]);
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
    if (urlTab === "business" || urlTab === "requirements") setTab("requirements");
    else if (urlTab && ["orders", "assistant", "procurement", "businessProfile", "inquiries", "addresses", "savedSearches", "notifications", "loyalty", "membership", "subscriptions", "payments", "support", "security", "privacy"].includes(urlTab)) {
      setTab(urlTab as BuyerTab);
    }
  }, [urlTab]);

  function loadOrders() {
    api.get("/orders/me").then((res) => setOrders(res.data));
  }

  async function deleteSavedSearch(id: string) {
    await api.delete(`/saved-searches/${id}`);
    setSavedSearches((prev) => prev.filter((s) => s.id !== id));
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
    api.get("/inquiries/sent").then((res) => setInquiries(res.data)).catch(() => {});
    api.get("/inquiries/buy-requirements/mine").then((res) => setRequirements(res.data)).catch(() => {});
    api.get("/saved-searches/mine").then((res) => setSavedSearches(res.data)).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  if (!user) {
    return <div className="max-w-3xl mx-auto px-4 py-16 text-center text-gray-400">Please log in to view your account.</div>;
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
      alert(err?.response?.data?.error || "Could not cancel order.");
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

  function buyAgain(order: Order) {
    for (const item of order.items) {
      if (item.product) {
        addToCart(item.product, item.quantity, (item as any).variant, (item as any).offer);
      }
    }
    navigate("/cart");
  }

  return (
    <div className="max-w-4xl mx-auto px-4 py-8">
      {/* Profile & Photo Banner */}
      <div className="card p-5 sm:p-6 mb-6 flex flex-col sm:flex-row items-center sm:items-start gap-5 border border-brand-blue/20 bg-gradient-to-r from-blue-50/60 via-white to-amber-50/40 shadow-sm">
        <div className="relative group shrink-0">
          <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-full overflow-hidden border-2 border-brand-blue/80 shadow-md bg-white flex items-center justify-center">
            {user?.avatarUrl ? (
              <img
                src={user.avatarUrl}
                alt={user.name}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full bg-brand-blue/10 text-brand-blue flex items-center justify-center text-3xl font-bold">
                {user?.name ? user.name.charAt(0).toUpperCase() : <UserIcon size={36} />}
              </div>
            )}
          </div>
          <label
            htmlFor="buyer-avatar-input"
            className="absolute bottom-0 right-0 w-8 h-8 rounded-full bg-brand-blue text-white shadow-md flex items-center justify-center cursor-pointer hover:bg-brand-blue/90 hover:scale-105 transition-all"
            title="Upload photo"
          >
            {uploadingAvatar ? <Loader2 size={15} className="animate-spin" /> : <Camera size={15} />}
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

        <div className="flex-1 text-center sm:text-left min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center justify-center sm:justify-start gap-2 flex-wrap">
                <h2 className="text-xl font-bold text-gray-900">{user?.name}</h2>
                <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-blue-100 text-brand-blue border border-blue-200">
                  {isBusiness ? "B2B Wholesale Buyer" : "Customer / Retail Buyer"}
                </span>
              </div>
              <p className="text-xs text-gray-500 mt-1">
                {user?.email} {user?.phone && `· ${user.phone}`}
              </p>
            </div>
            <div className="flex items-center justify-center sm:justify-end gap-2 shrink-0">
              <label
                htmlFor="buyer-avatar-input"
                className="btn-secondary text-xs py-1.5 px-3 cursor-pointer flex items-center gap-1.5 font-medium"
              >
                <Camera size={14} />
                {user?.avatarUrl ? "Change Photo" : "Upload Photo"}
              </label>
              {user?.avatarUrl && (
                <button
                  onClick={handleRemoveAvatar}
                  disabled={uploadingAvatar}
                  className="text-xs text-red-600 hover:text-red-700 hover:underline py-1.5 px-2 font-medium"
                >
                  Remove Photo
                </button>
              )}
            </div>
          </div>
          {avatarMsg && (
            <p className={`text-xs mt-2.5 ${avatarMsg.isError ? "text-red-600" : "text-emerald-600 font-semibold"}`}>
              {avatarMsg.text}
            </p>
          )}
        </div>
      </div>

      {user.role === "SELLER" && (
        <div className="mb-6 p-4 rounded-2xl bg-emerald-600/15 border border-emerald-500/30 flex items-center justify-between gap-4 flex-wrap">
          <div className="text-xs sm:text-sm">
            <p className="font-bold">Signed in as a Seller account</p>
            <p className="text-gray-500 dark:text-slate-300">Manage products, leads, quotations, and orders in your dedicated Seller Dashboard.</p>
          </div>
          <Link to="/dashboard/seller" className="btn-primary text-xs shrink-0">
            Open Seller Hub
          </Link>
        </div>
      )}

      <div className="flex gap-2 mb-6 overflow-x-auto pb-1">
        <button onClick={() => setTab("orders")} className={tab === "orders" ? "tab-glass-active" : "tab-glass"}>
          {t("dashboard.buyer.orders")} ({orders.length})
        </button>
        <button onClick={() => setTab("inquiries")} className={tab === "inquiries" ? "tab-glass-active" : "tab-glass"}>
          {t("dashboard.buyer.inquiries")} ({inquiries.length})
        </button>
        <button onClick={() => setTab("requirements")} className={tab === "requirements" ? "tab-glass-active" : "tab-glass"}>
          {t("dashboard.buyer.requirements", "RFQ Dashboard")} ({requirements.length})
        </button>
        <button onClick={() => setTab("businessProfile")} className={tab === "businessProfile" ? "tab-glass-active" : "tab-glass"}>
          Business Profile
        </button>
        <button onClick={() => setTab("addresses")} className={tab === "addresses" ? "tab-glass-active" : "tab-glass"}>
          {t("dashboard.buyer.addresses")}
        </button>
        <button onClick={() => setTab("savedSearches")} className={tab === "savedSearches" ? "tab-glass-active" : "tab-glass"}>
          {t("dashboard.buyer.saved_searches", "Saved Searches")} ({savedSearches.length})
        </button>
        <button onClick={() => setTab("payments")} className={tab === "payments" ? "tab-glass-active" : "tab-glass"}>
          Saved Payments
        </button>
        <button onClick={() => setTab("notifications")} className={tab === "notifications" ? "tab-glass-active" : "tab-glass"}>
          {t("dashboard.buyer.notifications", "Notifications")}
        </button>
        <button onClick={() => setTab("loyalty")} className={tab === "loyalty" ? "tab-glass-active" : "tab-glass"}>
          {t("dashboard.buyer.points_referrals", "Points & Referrals")}
        </button>
        <button onClick={() => setTab("membership")} className={tab === "membership" ? "tab-glass-active" : "tab-glass"}>
          {t("dashboard.buyer.prime", "Prime")}
        </button>
        <button onClick={() => setTab("subscriptions")} className={tab === "subscriptions" ? "tab-glass-active" : "tab-glass"}>
          {t("dashboard.buyer.subscriptions", "Subscribe & Save")}
        </button>
        <button onClick={() => setTab("assistant")} className={tab === "assistant" ? "tab-glass-active" : "tab-glass"}>
          Smart Assistant
        </button>
        <button onClick={() => setTab("support")} className={tab === "support" ? "tab-glass-active" : "tab-glass"}>
          Support
        </button>
        <button onClick={() => setTab("procurement")} className={tab === "procurement" ? "tab-glass-active" : "tab-glass"}>
          Procurement Hub
        </button>
        <button onClick={() => setTab("security")} className={tab === "security" ? "tab-glass-active" : "tab-glass"}>
          Security &amp; MFA
        </button>
        <button onClick={() => setTab("privacy")} className={tab === "privacy" ? "tab-glass-active" : "tab-glass"}>
          Privacy &amp; Data
        </button>
      </div>

      <Suspense fallback={<div className="p-6 text-xs text-gray-400">Loading section…</div>}>
        {tab === "procurement" && <B2BProcurementTab />}
        {tab === "security" && <AccountSecurityTab />}
        {tab === "assistant" && <BuyerAssistantTab />}
        {tab === "payments" && <SavedPaymentMethods />}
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
          {orders.map((order) => (
            <div key={order.id} className="card p-5">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <p className="font-semibold text-sm">Order #{order.id.slice(-8)}</p>
                  <p className="text-xs text-gray-500">
                    {order.seller?.companyName ?? "Seller"} · {new Date(order.createdAt).toLocaleDateString("en-IN")}
                  </p>
                </div>
                <div className="text-right">
                  {order.discountAmount ? (
                    <p className="text-[11px] text-gray-400 line-through">
                      ₹{(order.totalAmount + order.discountAmount).toLocaleString("en-IN")}
                    </p>
                  ) : null}
                  <p className="font-bold text-brand-blue text-sm">₹{order.totalAmount.toLocaleString("en-IN")}</p>
                  {order.couponCode && (
                    <p className="text-[11px] text-emerald-600 font-medium">
                      {order.couponCode === "INSTANT10" ? "10% Instant Store Discount" : `Discount: ${order.couponCode}`}
                    </p>
                  )}
                </div>
              </div>
              <div className="text-xs text-gray-500 mt-2 space-y-1.5">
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
                          className="text-[11px] text-brand-blue hover:underline"
                        >
                          Request return
                        </button>
                      )}
                    </div>
                    {returnFormItemId === item.id && (
                      <div className="w-full flex flex-wrap gap-2 items-center mt-1">
                        {returnError && <p className="w-full text-xs text-brand-red font-medium">{returnError}</p>}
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
                        <button onClick={() => requestReturn(item)} className="btn-secondary text-sm shrink-0">
                          Submit
                        </button>
                        <button onClick={() => setReturnFormItemId(null)} className="text-xs text-gray-400 shrink-0">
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
                          try {
                            await api.post(`/orders/${order.id}/submit-upi-utr`, { upiUtr: utrInput.trim() });
                            setUtrOrderId(null);
                            setUtrInput("");
                            loadOrders();
                          } catch {
                            // keep open on error
                          } finally {
                            setUtrSubmitting(false);
                          }
                        }}
                        className="btn-primary text-xs py-1.5 px-3 shrink-0"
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

              <div className="flex items-center gap-4 mt-4 flex-wrap">
                <button onClick={() => buyAgain(order)} className="text-xs text-brand-blue hover:underline">
                  {t("dashboard.buyer.buy_again", "Buy again")}
                </button>
                <button onClick={() => openInvoicePdf(api, order.id)} className="text-xs text-brand-blue hover:underline">
                  {t("dashboard.buyer.download_invoice", "Download GST invoice")}
                </button>
                {(order.status === "PLACED" || order.status === "CONFIRMED") && (
                  <button
                    type="button"
                    disabled={cancellingOrderId === order.id}
                    onClick={() => cancelOrder(order.id)}
                    className="text-xs text-brand-red hover:underline inline-flex items-center gap-1 disabled:opacity-50"
                  >
                    <Ban size={12} />
                    {cancellingOrderId === order.id ? "Cancelling…" : "Cancel order"}
                  </button>
                )}
              </div>

            </div>
          ))}
          {orders.length === 0 && <p className="text-sm text-gray-400">{t("dashboard.buyer.no_orders", "You haven't placed any orders yet.")}</p>}
        </div>
      )}

      {tab === "inquiries" && (
        <div className="space-y-3">
          {inquiries.map((inq) => (
            <div key={inq.id} className="card p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-semibold text-sm">{inq.seller?.companyName}</p>
                  {inq.product && <p className="text-xs text-gray-500">Re: {inq.product.name}</p>}
                  <p className="text-sm text-brand-text/80 mt-1">{inq.message}</p>
                </div>
                <span
                  className={`text-xs font-semibold px-2 py-1 rounded-full shrink-0 backdrop-blur-sm border ${inquiryStatusColors[inq.status]}`}
                >
                  {inq.status}
                </span>
              </div>
              <QuotationsCompare inquiryId={inq.id} />
            </div>
          ))}
          {inquiries.length === 0 && <p className="text-sm text-gray-400">{t("dashboard.buyer.no_inquiries", "You haven't sent any inquiries yet.")}</p>}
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
          } catch {
            // Ignore transient error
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
                        : "bg-black/5 dark:bg-white/5 border-transparent hover:border-black/15"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <Link to="/post-requirement" className="btn-primary text-sm">
                {t("dashboard.buyer.post_requirement")}
              </Link>
            </div>

            {filteredRfqs.map((r) => (
              <div key={r.id} className="card p-4">
                <div className="flex items-start justify-between flex-wrap gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-semibold text-sm">{r.category?.name ?? "Requirement"}</p>
                      {r.isRecurring && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-500/10 text-indigo-600">
                          Recurring
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-brand-text/80 mt-1">{r.description}</p>
                    <p className="text-xs text-gray-500 mt-1">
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
                        className="text-xs px-2.5 py-1 rounded-lg bg-black/5 hover:bg-black/10 font-medium"
                      >
                        Close RFQ
                      </button>
                    )}
                    <span className="text-xs font-semibold px-2.5 py-1 rounded-full backdrop-blur-sm border bg-brand-blue/15 text-brand-blue border-brand-blue/25">
                      {r.status} ({r.quotations?.length || 0} quotes)
                    </span>
                  </div>
                </div>
                {r.status !== "DRAFT" && <QuotationsCompare buyRequirementId={r.id} />}
              </div>
            ))}

            {filteredRfqs.length === 0 && (
              <p className="text-sm text-gray-400">
                No RFQs match the "{rfqFilter}" filter yet.
              </p>
            )}
          </div>
        );
      })()}

      {tab === "addresses" && <AddressBook />}

      {tab === "savedSearches" && (
        <div className="space-y-3">
          <p className="text-xs text-gray-400 mb-1">
            You'll get a notification when a newly-listed product matches one of these.
          </p>
          {savedSearches.map((s) => (
            <div key={s.id} className="card p-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold text-sm flex items-center gap-1.5 truncate">
                  <BellRing size={13} className="text-brand-blue shrink-0" /> {s.label}
                </p>
                <p className="text-xs text-gray-500 mt-1 truncate">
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
                className="text-brand-red/70 hover:text-brand-red shrink-0"
                aria-label="Delete saved search"
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}
          {savedSearches.length === 0 && (
            <p className="text-sm text-gray-400">
              No saved searches yet — use "Save this search" on any search results page.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
