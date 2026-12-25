import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Tag, X, Gift, Smartphone, CreditCard, Banknote, ShieldCheck, CheckCircle2, Wrench } from "lucide-react";
import { api } from "../api/client";
import { useCartStore } from "../store/cartStore";
import { useAuthStore } from "../store/authStore";
import { Address, Coupon, DeliveryOption, LoyaltyAccountSummary, BuyerMembership } from "../types";
import { useTranslation } from "react-i18next";
import AddressBook from "../components/AddressBook";
import DeliveryOptions from "../components/DeliveryOptions";
import SavedPaymentMethods from "../components/SavedPaymentMethods";
import AmazonUpiSelector, { UpiSelectionState } from "../components/AmazonUpiSelector";
import UpiPaymentModal, { UpiPaymentSessionData } from "../components/UpiPaymentModal";
import { CommerceBackground } from "../components/backgrounds/MarketplaceBackgrounds";
import { openInvoicePdf } from "../utils/invoice";
import { effectivePrice, variantLabel } from "../utils/pricing";
import { FREE_SHIPPING_THRESHOLD } from "../utils/shipping";
import { RazorpayHandlerResponse, loadRazorpayScript } from "../utils/razorpay";
import { getUpiAppMeta, isLikelyMobileDevice } from "../utils/upiApps";
import { useSeo } from "../utils/useSeo";

export default function Checkout() {
  useSeo({
    title: "Checkout",
    robots: "noindex,nofollow",
  });
  const { items, totalAmount, sellerIds, clear } = useCartStore();
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const [status, setStatus] = useState<"idle" | "placing" | "done" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [placedOrders, setPlacedOrders] = useState<{ id: string; estimatedDeliveryAt?: string | null }[]>([]);
  const multiSeller = sellerIds().size > 1;
  const { t } = useTranslation();

  const [couponInput, setCouponInput] = useState("");
  const [appliedCoupons, setAppliedCoupons] = useState<Coupon[]>(() => {
    try {
      const saved = sessionStorage.getItem("bharathmart_cart_coupon");
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      return Array.isArray(parsed) ? parsed : parsed?.code ? [parsed] : [];
    } catch {
      return [];
    }
  });
  const [stackDiscountInr, setStackDiscountInr] = useState<number | null>(null);
  const [walletCoupons, setWalletCoupons] = useState<{ coupon: Coupon; isClipped: boolean }[]>([]);
  const [idempotencyKey, setIdempotencyKey] = useState(() =>
    typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `chk_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
  );
  const [couponError, setCouponError] = useState<string | null>(null);
  const [requestInstallation, setRequestInstallation] = useState(false);
  const [installationDate, setInstallationDate] = useState("");
  const [availableAddons, setAvailableAddons] = useState<{ id: string; serviceListingId: string; addonType: string; bundlePriceInr?: number | null; serviceListing?: { title: string; basePrice: number } }[]>([]);
  const [selectedAddonIds, setSelectedAddonIds] = useState<string[]>([]);
  const [checkingCoupon, setCheckingCoupon] = useState(false);

  useEffect(() => {
    const productIds = Array.from(new Set(items.map((i) => i.productId).filter(Boolean)));
    if (productIds.length === 0) {
      setAvailableAddons([]);
      return;
    }
    let cancelled = false;
    Promise.all(
      productIds.map((pid) =>
        api
          .get<{ serviceAddons?: any[] }>(`/commerce/products/${pid}/ecosystem`)
          .then((res) => (Array.isArray(res.data?.serviceAddons) ? res.data.serviceAddons : []))
          .catch(() => [])
      )
    ).then((batches) => {
      if (cancelled) return;
      const byListing = new Map<string, any>();
      for (const batch of batches) {
        for (const addon of batch) {
          if (addon?.serviceListingId && !byListing.has(addon.serviceListingId)) {
            byListing.set(addon.serviceListingId, addon);
          }
        }
      }
      setAvailableAddons(Array.from(byListing.values()));
    });
    return () => {
      cancelled = true;
    };
  }, [items]);

  async function bookLinkedServiceAddons(anchorOrderId?: string) {
    if (!anchorOrderId || !selectedAddress || selectedAddonIds.length === 0) return;
    const chosen = availableAddons.filter((a) => selectedAddonIds.includes(a.serviceListingId));
    const prefDate = installationDate ? new Date(installationDate).toISOString() : new Date(Date.now() + 3 * 86400000).toISOString();
    for (const addon of chosen) {
      await api.post("/services/bookings", {
        serviceListingId: addon.serviceListingId,
        bookingType: addon.addonType === "AMC" ? "AMC" : "INSTALLATION",
        preferredDate: prefDate,
        linkedOrderId: anchorOrderId,
        serviceAddress: {
          street: selectedAddress.line1,
          city: selectedAddress.city,
          state: selectedAddress.state,
          pincode: selectedAddress.pincode,
        },
        siteDetails: `Linked installation/commissioning for Order #${anchorOrderId.slice(-8)}`,
      }).catch(() => undefined);
    }
  }

  // Phase 4 (buyer loyalty): fetched once so the redeem control knows the
  // buyer's current balance and the redemption rate — never hardcoded
  // client-side, since the backend is the one source of truth and could
  // change POINT_VALUE_RUPEES without a frontend deploy.
  const [loyalty, setLoyalty] = useState<LoyaltyAccountSummary | null>(null);
  const [redeemPoints, setRedeemPoints] = useState(0);
  useEffect(() => {
    if (!user || user.role !== "BUYER") return;
    api.get<LoyaltyAccountSummary>("/loyalty/me").then((res) => setLoyalty(res.data)).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  // Phase 5 (buyer membership tier): fetched purely to decide whether the
  // shipping-estimate lines below show ₹0 or a real amount — the server
  // is still the one that actually enforces/charges this at checkout.
  const [isPrime, setIsPrime] = useState(false);
  const [creditLines, setCreditLines] = useState<Array<{ id: string; buyerCompany: string; netDays: number; availableLimitInr: number; status: string }>>([]);
  const [selectedCreditLineId, setSelectedCreditLineId] = useState<string>("");
  useEffect(() => {
    if (!user || user.role !== "BUYER") return;
    api.get<BuyerMembership>("/buyer-membership/me").then((res) => setIsPrime(res.data.tier === "PRIME")).catch(() => undefined);
    api.get("/edge/credit-lines/mine").then((res) => setCreditLines((res.data?.creditLines || []).filter((c: any) => c.status === "ACTIVE"))).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);
  const [selectedAddress, setSelectedAddress] = useState<Address | null>(null);
  const [buyerGstin, setBuyerGstin] = useState("");
  const [gstinError, setGstinError] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"UPI_DIRECT" | "ONLINE" | "COD" | "CREDIT_LINE">("UPI_DIRECT");
  const [upiSelection, setUpiSelection] = useState<UpiSelectionState>({
    mode: "app",
    appId: "gpay",
    vpa: "",
    vpaVerified: false,
    saveUpi: false,
  });
  const [upiSession, setUpiSession] = useState<UpiPaymentSessionData | null>(null);
  const [pendingUpiSession, setPendingUpiSession] = useState<UpiPaymentSessionData | null>(null);
  const [usedDirectUpi, setUsedDirectUpi] = useState(false);
  const [upiUtr, setUpiUtr] = useState("");
  const [postUtr, setPostUtr] = useState("");
  const [submittingPostUtr, setSubmittingPostUtr] = useState(false);
  const [postUtrSuccess, setPostUtrSuccess] = useState(false);
  const [postUtrError, setPostUtrError] = useState("");
  const [paymentConfig, setPaymentConfig] = useState<{
    activeGateway?: string;
    upi?: { enabled: boolean; vpa: string; name: string; zeroFeeNotice: string };
    razorpay?: { enabled: boolean; keyId: string | null; isTestMode: boolean; supportsUpi?: boolean };
    cashfree?: { enabled: boolean; environment?: string };
    cod?: { enabled: boolean; maxLimit: number };
  } | null>(null);

  useEffect(() => {
    api
      .get<{
        upi?: { enabled: boolean; vpa: string; name: string; zeroFeeNotice: string };
        razorpay?: { enabled: boolean; keyId: string | null; isTestMode: boolean };
        cod?: { enabled: boolean; maxLimit: number };
      }>("/orders/payment-config")
      .then((res) => {
        setPaymentConfig(res.data);
        if (res.data?.razorpay?.enabled) {
          loadRazorpayScript().catch(() => undefined);
        }
      })
      .catch(() => {
        setPaymentConfig({
          upi: { enabled: true, vpa: "bharathmart@upi", name: "BharathMart Marketplace", zeroFeeNotice: "100% Free - 0% Transaction Fee via Google Pay, PhonePe, Paytm, BHIM" },
          razorpay: { enabled: false, keyId: null, isTestMode: true },
          cod: { enabled: true, maxLimit: 50000 },
        });
      });
  }, []);

  const COD_MAX = paymentConfig?.cod?.maxLimit ?? 50000;

  // Phase 7 (delivery options at checkout): re-fetched every time the
  // selected address changes, since Standard/Express/Same-day eligibility
  // and ETA both depend on the buyer's chosen destination — see
  // GET /orders/delivery-options, which computes this from the same
  // persistent cart + seller cities/states the backend checkout route
  // itself validates against.
  const [deliveryOptions, setDeliveryOptions] = useState<DeliveryOption[]>([]);
  const [deliveryOptionsLoading, setDeliveryOptionsLoading] = useState(false);
  const [deliverySpeed, setDeliverySpeed] = useState<DeliveryOption["speed"]>("STANDARD");
  useEffect(() => {
    if (!selectedAddress) {
      setDeliveryOptions([]);
      return;
    }
    setDeliveryOptionsLoading(true);
    api
      .get<{ options: DeliveryOption[] }>(`/orders/delivery-options?addressId=${selectedAddress.id}`)
      .then((res) => {
        setDeliveryOptions(res.data.options);
        // If the speed the buyer had picked isn't available for the new
        // address (e.g. they switched away from a same-city address,
        // dropping Same-day), fall back to Standard rather than silently
        // keeping an invalid selection the server would reject.
        if (!res.data.options.some((o) => o.speed === deliverySpeed)) setDeliverySpeed("STANDARD");
      })
      .catch(() => setDeliveryOptions([]))
      .finally(() => setDeliveryOptionsLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedAddress?.id]);
  const deliverySpeedOption = deliveryOptions.find((o) => o.speed === deliverySpeed);
  // Client-side estimate only, same "mirrors the backend's per-seller-
  // package charge" pattern giftWrapEstimate/shippingEstimate already
  // follow — the server recomputes and is authoritative for the actual
  // amount charged (see order.routes.ts).
  const deliverySpeedEstimate = deliverySpeedOption ? sellerIds().size * deliverySpeedOption.charge : 0;

  // Amazon-parity Phase 4: gift wrapping.
  const [giftWrap, setGiftWrap] = useState(false);
  const [giftMessage, setGiftMessage] = useState("");
  const GIFT_WRAP_CHARGE = 49; // must match backend's GIFT_WRAP_CHARGE default — see order.routes.ts
  const SHIPPING_CHARGE_ESTIMATE = 49; // must match backend's SHIPPING_CHARGE default — see order.routes.ts

  // Amazon-parity Phase 4: saved payment methods. Fetched once so the
  // Razorpay widget can be opened with this buyer's customer id (to show/
  // offer saved cards) — undefined under the mock provider, in which case
  // the widget is never opened at all.
  const [razorpayCustomerId, setRazorpayCustomerId] = useState<string | null>(null);
  const [paymentMethodsRefreshKey, setPaymentMethodsRefreshKey] = useState(0);

  useEffect(() => {
    if (!user || user.role !== "BUYER") return;
    api
      .get<{ provider: "mock" | "razorpay"; razorpayCustomerId: string | null }>("/payment-methods/customer")
      .then((res) => setRazorpayCustomerId(res.data.razorpayCustomerId))
      .catch(() => setRazorpayCustomerId(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  useEffect(() => {
    if (!user || user.role !== "BUYER") return;
    Promise.all([
      api.get<Array<Coupon & { clipped?: boolean; coupon?: Coupon }>>("/coupons/clipped/mine").catch(() => ({ data: [] })),
      api.get<Coupon[]>("/coupons/discover").catch(() => ({ data: [] })),
    ]).then(([clippedRes, discoverRes]) => {
      const seen = new Set<string>();
      const combined: { coupon: Coupon; isClipped: boolean }[] = [];
      for (const item of clippedRes.data || []) {
        const c = item?.coupon || item;
        if (c?.code && !seen.has(c.code)) {
          seen.add(c.code);
          combined.push({ coupon: c, isClipped: Boolean(item.clipped ?? item.coupon) });
        }
      }
      for (const c of discoverRes.data || []) {
        if (c && (!c.applicableTo || c.applicableTo === "ORDER" || c.applicableTo === "ALL") && !seen.has(c.code)) {
          seen.add(c.code);
          combined.push({ coupon: c, isClipped: false });
        }
      }
      setWalletCoupons(combined.slice(0, 6));
    });
  }, [user?.id]);

  const subtotal = totalAmount();
  const computeCouponSlice = (c: Coupon, currentSubtotal: number) => {
    const raw = c.discountType === "PERCENT" ? (currentSubtotal * c.discountValue) / 100 : c.discountValue;
    const capped = c.maxDiscountAmount && c.maxDiscountAmount > 0 ? Math.min(raw, c.maxDiscountAmount) : raw;
    return Math.min(capped, currentSubtotal);
  };
  const discount =
    stackDiscountInr !== null
      ? Math.min(stackDiscountInr, subtotal)
      : Math.min(
          appliedCoupons.reduce((acc, c) => acc + computeCouponSlice(c, subtotal), 0),
          subtotal
        );
  // Client-side estimate only, mirroring the backend's per-seller-package
  // charge (see order.routes.ts) — the server recomputes and is
  // authoritative for the actual amount charged.
  const giftWrapEstimate = giftWrap ? sellerIds().size * GIFT_WRAP_CHARGE : 0;
  // Phase 5: mirrors order.routes.ts's real per-seller-group shipping
  // logic closely enough to be a trustworthy estimate — grouped by seller
  // here the same way sellerIds()/giftWrapEstimate already are, since a
  // cart split across sellers can have one group clear
  // FREE_SHIPPING_THRESHOLD while another doesn't. Still just a display
  // estimate; the server recomputes and is authoritative for the actual
  // charge.
  const shippingEstimate = (() => {
    const subtotalBySeller = new Map<string, number>();
    const offerFeeBySeller = new Map<string, number>();
    for (const item of items) {
      const sellerId = item.offer?.sellerId ?? item.product.sellerId ?? item.product.seller?.id ?? "";
      const unitPrice = item.offer?.price != null ? item.offer.price : effectivePrice(item.product, item.variant);
      const lineTotal = item.quantity * unitPrice;
      subtotalBySeller.set(sellerId, (subtotalBySeller.get(sellerId) ?? 0) + lineTotal);
      if (item.offer?.shippingFee != null) {
        offerFeeBySeller.set(sellerId, Math.max(offerFeeBySeller.get(sellerId) ?? 0, Number(item.offer.shippingFee) || 0));
      }
    }
    let total = 0;
    for (const [sellerId, sellerSubtotal] of subtotalBySeller.entries()) {
      const offerFee = offerFeeBySeller.get(sellerId) ?? 0;
      if (offerFee > 0) {
        total += offerFee;
      } else if (!isPrime && sellerSubtotal < FREE_SHIPPING_THRESHOLD) {
        total += SHIPPING_CHARGE_ESTIMATE;
      }
    }
    return total;
  })();
  // Phase 4: points can't redeem past what's left after the coupon —
  // same cap the backend enforces server-side (see order.routes.ts's
  // checkout route), computed here too just so the input's max/slider
  // never lets the buyer pick an amount the server would clamp anyway.
  const pointValueRupees = loyalty?.pointValueRupees ?? 1;
  const maxRedeemablePoints = loyalty ? Math.min(loyalty.balance, Math.floor(Math.max(subtotal - discount, 0) / pointValueRupees)) : 0;
  const pointsDiscount = Math.min(redeemPoints, maxRedeemablePoints) * pointValueRupees;
  const total = subtotal - discount - pointsDiscount + giftWrapEstimate + shippingEstimate + deliverySpeedEstimate;

  const addonTotal = availableAddons
    .filter((a) => selectedAddonIds.includes(a.serviceListingId))
    .reduce((sum, a) => sum + (a.bundlePriceInr ?? a.serviceListing?.basePrice ?? 0), 0);

  if (!user || user.role !== "BUYER") {
    return (
      <CommerceBackground className="py-12">
        <div className="max-w-xl mx-auto px-4">
          <div className="card p-8 text-center space-y-3">
            <h1 className="font-bold text-lg text-slate-900 dark:text-white">Buyer Login Required</h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Please sign in with a Buyer account to complete checkout.
            </p>
            <div className="pt-2">
              <Link to="/login" className="inline-block px-5 py-2.5 rounded-lg bg-[#F97316] text-white text-xs font-semibold">
                Log In to Checkout
              </Link>
            </div>
          </div>
        </div>
      </CommerceBackground>
    );
  }

  if (items.length === 0 && status !== "done") {
    return (
      <CommerceBackground className="py-12">
        <div className="max-w-xl mx-auto px-4">
          <div className="card p-8 text-center space-y-3">
            <h1 className="font-bold text-lg text-slate-900 dark:text-white">Your Cart is Empty</h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Add products or equipment from the catalog before proceeding to checkout.
            </p>
            <div className="pt-2">
              <Link to="/products" className="inline-block px-5 py-2.5 rounded-lg bg-[#F97316] text-white text-xs font-semibold">
                Browse Catalog
              </Link>
            </div>
          </div>
        </div>
      </CommerceBackground>
    );
  }

  async function applyCoupon(overrideCode?: string) {
    const code = (overrideCode ?? couponInput).trim().toUpperCase();
    if (!code) return;
    if (appliedCoupons.some((c) => c.code === code)) {
      setCouponError(`${code} is already applied.`);
      return;
    }
    setCheckingCoupon(true);
    setCouponError(null);
    try {
      if (appliedCoupons.length >= 1) {
        const nextCodes = [...appliedCoupons.map((c) => c.code), code];
        const stackRes = await api.post<{
          totalDiscountInr: number;
          appliedCoupons: { code: string }[];
        }>("/marketing/coupons/validate-stack", {
          codes: nextCodes,
          items: items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
        });

        const matchedCodes = new Set((stackRes.data.appliedCoupons || []).map((a) => a.code));
        if (!matchedCodes.has(code)) {
          setCouponError(`${code} cannot be stacked with ${appliedCoupons[0].code}.`);
          return;
        }
        const singleRes = await api.get<Coupon>(`/coupons/validate/${code}`);
        const nextList = [...appliedCoupons, singleRes.data];
        setAppliedCoupons(nextList);
        setStackDiscountInr(stackRes.data.totalDiscountInr);
        setCouponInput("");
        sessionStorage.setItem("bharathmart_cart_coupon", JSON.stringify(nextList));
        return;
      }

      const res = await api.get<Coupon>(`/coupons/validate/${code}`, {
        params: { scope: "ORDER", subtotal },
      });
      if (res.data.minOrderAmount && subtotal < res.data.minOrderAmount) {
        setCouponError(`This coupon needs a minimum order of ₹${res.data.minOrderAmount}`);
        return;
      }
      const nextList = [res.data];
      setAppliedCoupons(nextList);
      setStackDiscountInr(null);
      setCouponInput("");
      sessionStorage.setItem("bharathmart_cart_coupon", JSON.stringify(nextList));
    } catch (err) {
      const message =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? "Invalid coupon code.";
      setCouponError(message);
    } finally {
      setCheckingCoupon(false);
    }
  }

  function removeCoupon(codeToRemove: string) {
    const remaining = appliedCoupons.filter((c) => c.code !== codeToRemove);
    setAppliedCoupons(remaining);
    setStackDiscountInr(null);
    setCouponError(null);
    if (remaining.length === 0) {
      sessionStorage.removeItem("bharathmart_cart_coupon");
    } else {
      sessionStorage.setItem("bharathmart_cart_coupon", JSON.stringify(remaining));
    }
  }

  async function handlePlaceOrder() {
    if (pendingUpiSession && paymentMethod === "UPI_DIRECT") {
      setErrorMsg(null);
      setStatus("idle");
      setUpiSession(pendingUpiSession);
      return;
    }
    if (!selectedAddress) {
      setErrorMsg("Please select a shipping address before placing your order.");
      setStatus("error");
      return;
    }
    const gstin = buyerGstin.trim().toUpperCase();
    if (gstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(gstin)) {
      setGstinError("Enter a valid 15-character GSTIN, or leave it blank.");
      return;
    }
    let resolvedUpiSelection = upiSelection;
    if (paymentMethod === "UPI_DIRECT" && (upiSelection.mode === "vpa" || upiSelection.mode === "saved") && !upiSelection.vpaVerified) {
      const candidateVpa = upiSelection.vpa.trim().toLowerCase();
      if (!candidateVpa) {
        setErrorMsg("Please enter your UPI ID (e.g. name@okicici) before continuing.");
        setStatus("error");
        return;
      }
      try {
        const verifyRes = await api.post<{
          valid: boolean;
          vpa: string;
          appName?: string;
          bankName?: string;
          customerName?: string;
          verifiedByGateway?: boolean;
        }>("/payments/upi/verify-vpa", { vpa: candidateVpa });
        resolvedUpiSelection = {
          ...upiSelection,
          vpa: verifyRes.data.vpa,
          vpaVerified: true,
          vpaMeta: {
            appName: verifyRes.data.appName,
            bankName: verifyRes.data.bankName,
            customerName: verifyRes.data.customerName,
            verifiedByGateway: verifyRes.data.verifiedByGateway,
          },
        };
        setUpiSelection(resolvedUpiSelection);
      } catch (verifyErr: unknown) {
        const verifyMsg =
          (verifyErr as { response?: { data?: { error?: string } } })?.response?.data?.error ||
          "Please enter a valid UPI ID (e.g. name@okicici) before continuing.";
        setErrorMsg(verifyMsg);
        setStatus("error");
        return;
      }
    }
    setGstinError("");
    setStatus("placing");
    setErrorMsg(null);
    const useGatewayUpi = paymentMethod === "UPI_DIRECT" && Boolean(paymentConfig?.razorpay?.enabled);
    setUsedDirectUpi(paymentMethod === "UPI_DIRECT" && !useGatewayUpi);
    const effectivePaymentMethod = paymentMethod === "CREDIT_LINE" ? "ONLINE" : useGatewayUpi ? "ONLINE" : paymentMethod;
    const chosenUpiFlow: "intent" | "qr" | "collect" =
      resolvedUpiSelection.mode === "vpa" || resolvedUpiSelection.mode === "saved"
        ? "collect"
        : isLikelyMobileDevice()
        ? "intent"
        : "qr";

    try {
      const res = await api.post("/orders/checkout", {
        items: items.map((i) => ({
          productId: i.productId,
          quantity: i.quantity,
          variantId: i.variantId,
          offerId: i.offerId,
        })),
        couponCode: appliedCoupons[0]?.code,
        couponCodes: appliedCoupons.length > 0 ? appliedCoupons.map((c) => c.code) : undefined,
        redeemPoints: Math.min(redeemPoints, maxRedeemablePoints) || undefined,
        addressId: selectedAddress.id,
        buyerGstin: gstin || undefined,
        paymentMethod: effectivePaymentMethod,
        ...(paymentMethod === "CREDIT_LINE" && selectedCreditLineId ? { creditLineId: selectedCreditLineId } : {}),
        ...(paymentMethod === "UPI_DIRECT"
          ? {
              upiApp: resolvedUpiSelection.mode === "vpa" ? "vpa" : resolvedUpiSelection.appId,
              upiVpa:
                resolvedUpiSelection.mode === "vpa" || resolvedUpiSelection.mode === "saved"
                  ? resolvedUpiSelection.vpa.trim().toLowerCase()
                  : undefined,
              upiFlow: chosenUpiFlow,
              saveUpi: resolvedUpiSelection.mode === "vpa" ? resolvedUpiSelection.saveUpi : false,
              upiUtr: upiUtr.trim() || undefined,
            }
          : {}),
        giftWrap,
        giftMessage: giftWrap ? giftMessage.trim() || undefined : undefined,
        deliverySpeed,
        affiliateCode: localStorage.getItem("bharathmart_aff_code") || undefined,
        requestInstallation: requestInstallation || undefined,
        installationDate: requestInstallation && installationDate ? installationDate : undefined,
        idempotencyKey,
      });
      const { orders, payment } = res.data as {
        orders: { id: string; estimatedDeliveryAt?: string | null }[];
        payment:
          | { provider: "cod" | "mock" | "upi_direct"; requiresAction: false; upiUtr?: string | null; vpa?: string; merchantName?: string }
          | {
              provider: "upi_direct";
              requiresAction: true;
              upiFlow: "intent" | "qr" | "collect";
              upiApp: string;
              upiVpa?: string | null;
              upiTxRef: string;
              upiUri: string;
              intentUri: string;
              appLinks: Record<string, string>;
              vpa: string;
              merchantName: string;
              amount: number;
              canSimulateDemo?: boolean;
            }
          | {
              provider: "razorpay";
              requiresAction: true;
              keyId: string;
              razorpayOrderId: string;
              amount: number;
              currency: string;
              upiPrefill?: { method: "upi"; app: string; vpa?: string };
            };
      };

      // Interactive Direct UPI (All UPI Apps QR / Intent / Collect modal)
      if (payment.requiresAction && payment.provider === "upi_direct") {
        setPlacedOrders(orders);
        const sessionPayload: UpiPaymentSessionData = {
          orderId: orders[0].id,
          orderCount: orders.length,
          amount: payment.amount,
          upiFlow: payment.upiFlow,
          upiApp: payment.upiApp,
          upiVpa: payment.upiVpa,
          upiTxRef: payment.upiTxRef,
          upiUri: payment.upiUri,
          intentUri: payment.intentUri,
          appLinks: payment.appLinks as UpiPaymentSessionData["appLinks"],
          vpa: payment.vpa,
          merchantName: payment.merchantName,
          canSimulateDemo: payment.canSimulateDemo,
        };
        setPendingUpiSession(sessionPayload);
        setUpiSession(sessionPayload);
        setStatus("idle");
        return;
      }

      // COD, or mock provider (or any future provider that settles
      // instantly) confirms right away — nothing further to do. One
      // combined Razorpay payment covers every order in the group, so the
      // widget only needs to open once even for a multi-seller checkout.
      if (!payment.requiresAction) {
        await bookLinkedServiceAddons(orders[0]?.id);
        setPlacedOrders(orders);
        clear();
        setStatus("done");
        return;
      }

      // Real Razorpay flow: the orders + stock reservation already exist
      // server-side (see POST /orders/checkout) but payment hasn't
      // happened yet — open the Checkout widget and only mark the cart
      // cleared / order done once payment is verified. Verification is
      // anchored on orders[0].id — the backend looks up every sibling
      // order sharing that same razorpayOrderId from there.
      const anchorOrderId = orders[0].id;
      await loadRazorpayScript();
      await new Promise<void>((resolve, reject) => {
        const upiOnlyConfig = payment.upiPrefill
          ? {
              display: {
                blocks: {
                  upi: {
                    name: "Pay via UPI",
                    instruments: [{ method: "upi" }],
                  },
                },
                sequence: ["block.upi"],
                preferences: { show_default_blocks: true },
              },
            }
          : undefined;
        const rzp = new window.Razorpay({
          key: payment.keyId,
          amount: Math.round((payment.amount ?? 0) * 100),
          currency: payment.currency,
          order_id: payment.razorpayOrderId,
          name: "BharathMart",
          description: orders.length > 1 ? `${orders.length} orders` : `Order #${anchorOrderId.slice(-8)}`,
          prefill: {
            name: user!.name,
            email: user!.email,
            contact: user!.phone || selectedAddress.phone,
            ...(payment.upiPrefill
              ? {
                  method: "upi" as const,
                  ...(payment.upiPrefill.vpa ? { vpa: payment.upiPrefill.vpa } : {}),
                }
              : {}),
          },
          config: upiOnlyConfig,
          theme: { color: "#1A3FA0" },
          customer_id: razorpayCustomerId ?? undefined,
          handler: async (response: RazorpayHandlerResponse) => {
            try {
              const verifyRes = await api.post(`/orders/${anchorOrderId}/verify-payment`, {
                razorpayPaymentId: response.razorpay_payment_id,
                razorpaySignature: response.razorpay_signature,
              });
              await bookLinkedServiceAddons(anchorOrderId);
              setPlacedOrders(verifyRes.data.orders ?? orders);
              clear();
              setStatus("done");
              // Best-effort: if the buyer saved a new card in the widget
              // just now, pull it into our local list. Not awaited/blocking
              // — a failure here shouldn't affect an already-successful
              // order, it just means the saved-card list is stale until the
              // next visit to checkout.
              api.post("/payment-methods/sync").then(() => setPaymentMethodsRefreshKey((k) => k + 1)).catch(() => {});
              resolve();
            } catch {
              // Payment itself succeeded (Razorpay called this handler),
              // but our signature check rejected it — don't silently show
              // "Order Placed"; a mismatch here needs a human to look at
              // it, and the payment id is worth keeping for that.
              setErrorMsg(
                `Payment was received but couldn't be verified. Please contact support with payment ID ${response.razorpay_payment_id} — your order is on hold, not lost.`
              );
              setStatus("error");
              reject(new Error("verification_failed"));
            }
          },
          modal: {
            ondismiss: () => {
              setErrorMsg("Payment window closed before completing. Your order is on hold — you can retry checkout.");
              setStatus("error");
              reject(new Error("dismissed"));
            },
          },
        });
        rzp.on("payment.failed", () => {
          setErrorMsg("Payment failed. Your order will be cancelled and stock released automatically — please try again.");
          setStatus("error");
          reject(new Error("payment_failed"));
        });
        rzp.open();
      });
    } catch (err) {
      const message =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? "Checkout failed. Try again.";
      setErrorMsg(message);
      setStatus("error");
    }
  }

  if (status === "done") {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16 text-center">
        <h1 className="font-display font-bold text-2xl text-brand-blue mb-2">
          {placedOrders.length > 1 ? `${placedOrders.length} Orders Placed!` : "Order Placed!"}
        </h1>
        <p className="text-gray-500 mb-1">
          {placedOrders.length > 1
            ? "Your cart spanned multiple sellers, so it's been split into separate orders — each seller has been notified."
            : "The seller has been notified and will ship your order."}
        </p>

        {usedDirectUpi && (
          <div className="card p-5 my-6 text-left max-w-lg mx-auto bg-emerald-50/60 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800">
            <div className="flex items-center gap-2 mb-2 text-emerald-700 dark:text-emerald-400 font-semibold">
              <CheckCircle2 size={18} />
              <span>Direct UPI Payment Order</span>
            </div>
            {upiUtr ? (
              <p className="text-xs text-gray-600 dark:text-gray-300">
                Submitted UPI Reference / UTR: <strong className="text-brand-blue font-mono">{upiUtr}</strong>. The seller will verify your payment and dispatch the parcel.
              </p>
            ) : postUtrSuccess ? (
              <p className="text-xs text-emerald-700 dark:text-emerald-300 font-medium">
                ✓ UPI Reference (UTR) <strong className="font-mono">{postUtr}</strong> submitted successfully!
              </p>
            ) : (
              <div className="space-y-2 mt-2">
                <p className="text-xs text-gray-600 dark:text-gray-300">
                  Completed your payment on Google Pay / PhonePe / Paytm? Enter the 12-digit UPI Reference (UTR) from your payment receipt to link it immediately:
                </p>
                <div className="flex gap-2">
                  <input
                    value={postUtr}
                    onChange={(e) => setPostUtr(e.target.value)}
                    placeholder="Enter 12-digit UPI UTR"
                    className="input-glass flex-1 text-xs py-1.5 font-mono"
                    maxLength={30}
                  />
                  <button
                    type="button"
                    disabled={submittingPostUtr || !postUtr.trim()}
                    onClick={async () => {
                      if (!postUtr.trim() || placedOrders.length === 0) return;
                      setSubmittingPostUtr(true);
                      setPostUtrError("");
                      try {
                        await api.post(`/orders/${placedOrders[0].id}/submit-upi-utr`, { upiUtr: postUtr.trim() });
                        setPostUtrSuccess(true);
                      } catch (err: any) {
                        setPostUtrError(err?.response?.data?.error || "Could not save UTR");
                      } finally {
                        setSubmittingPostUtr(false);
                      }
                    }}
                    className="btn-primary text-xs py-1.5 px-3 shrink-0"
                  >
                    {submittingPostUtr ? "Submitting..." : "Submit UTR"}
                  </button>
                </div>
                {postUtrError && <p className="text-xs text-red-600 font-medium">{postUtrError}</p>}
              </div>
            )}
          </div>
        )}

        <button onClick={() => navigate("/dashboard/buyer")} className="btn-primary mt-4">
          View My Orders
        </button>
        <div className="mt-4 space-y-2">
          {placedOrders.map((order) => (
            <div key={order.id} className="text-sm">
              <span className="text-gray-400">Order #{order.id.slice(-8)}</span>
              {order.estimatedDeliveryAt && (
                <span className="text-gray-400">
                  {" "}
                  · Est. delivery{" "}
                  {new Date(order.estimatedDeliveryAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
                </span>
              )}{" "}
              <button onClick={() => openInvoicePdf(api, order.id)} className="text-brand-blue underline">
                Download GST Invoice
              </button>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <CommerceBackground className="py-8">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h1 className="font-display font-bold text-2xl text-slate-900 dark:text-white">{t("checkout.title")}</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Complete shipping details, optional tax GSTIN, and payment securely
            </p>
          </div>
          <ol className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300 flex-wrap">
            <li className={`px-2.5 py-1 rounded-full ${selectedAddress ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-[#0F172A] text-white"}`}>
              1. Address
            </li>
            <li className="text-slate-300">→</li>
            <li className="px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800">2. Tax &amp; Options</li>
            <li className="text-slate-300">→</li>
            <li className="px-2.5 py-1 rounded-full bg-[#F97316]/15 text-[#F97316] border border-[#F97316]/30">3. Payment</li>
          </ol>
        </div>

        {multiSeller && (
          <div className="card p-4 text-sm text-brand-blue bg-blue-50/60 dark:bg-brand-blue/10 mb-5">
            Your cart has items from more than one seller — checkout will create separate shipments per seller under one payment.
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Checkout Form Workflow */}
          <div className="lg:col-span-7 space-y-4">
            <div className="card p-5">
              <h3 className="font-semibold text-sm mb-3 text-slate-900 dark:text-white">1. Shipping Address</h3>
              <AddressBook selectable selectedId={selectedAddress?.id ?? null} onSelect={setSelectedAddress} />
            </div>

            {selectedAddress && (
              <div className="card p-5">
                <h3 className="font-semibold text-sm mb-3 text-slate-900 dark:text-white">2. Delivery Speed</h3>
                <DeliveryOptions
                  options={deliveryOptions}
                  selected={deliverySpeed}
                  onSelect={setDeliverySpeed}
                  loading={deliveryOptionsLoading}
                />
              </div>
            )}

            <div className="card p-5">
              <h3 className="font-semibold text-sm mb-1 text-slate-900 dark:text-white">3. Business GSTIN (Optional Tax Credit)</h3>
              <p className="text-xs text-slate-500 dark:text-gray-400 mb-3">
                Add your company GSTIN to receive an official tax invoice and claim 18% Input Tax Credit.
              </p>
              <input
                value={buyerGstin}
                onChange={(e) => setBuyerGstin(e.target.value.toUpperCase())}
                placeholder="e.g. 29ABCDE1234F1Z5"
                maxLength={15}
                className="input-glass w-full font-mono tracking-wide"
              />
              {gstinError && <p className="text-xs text-red-600 mt-1">{gstinError}</p>}
              {buyerGstin.trim().length === 15 && !gstinError && (
                <div className="mt-3 p-3 bg-emerald-50 border border-emerald-200 dark:bg-emerald-950/40 dark:border-emerald-500/30 rounded-xl text-xs text-emerald-800 dark:text-emerald-300 flex flex-col gap-1">
                  <div className="flex items-center gap-1.5 font-bold">
                    <CheckCircle2 size={14} className="text-emerald-600 dark:text-emerald-400" />
                    <span>Verified GSTIN Format • Business Tax Invoice &amp; ITC Eligible</span>
                  </div>
                  <p className="text-slate-700 dark:text-slate-300 text-[11px]">
                    Estimated Input Tax Credit: <strong>₹{Math.round(total * 0.18 / 1.18).toLocaleString("en-IN")}</strong> · Net cost:{" "}
                    <strong>₹{Math.round(total - (total * 0.18 / 1.18)).toLocaleString("en-IN")}</strong>
                  </p>
                </div>
              )}
            </div>

            <div className="card p-5 space-y-4">
              <label className="flex items-center gap-2 text-sm font-semibold cursor-pointer text-slate-900 dark:text-white">
                <input type="checkbox" checked={giftWrap} onChange={(e) => setGiftWrap(e.target.checked)} />
                <Gift size={16} className="text-brand-blue" />
                Add gift wrap
                {multiSeller && <span className="font-normal text-slate-500">(₹{GIFT_WRAP_CHARGE} per seller package)</span>}
                {!multiSeller && <span className="font-normal text-slate-500">(+₹{GIFT_WRAP_CHARGE})</span>}
              </label>
              {giftWrap && (
                <textarea
                  value={giftMessage}
                  onChange={(e) => setGiftMessage(e.target.value.slice(0, 500))}
                  placeholder="Add a gift message (optional)"
                  rows={2}
                  maxLength={500}
                  className="input-glass w-full text-sm resize-none"
                />
              )}

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                <label className="flex items-start gap-2.5 text-sm font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={requestInstallation}
                    onChange={(e) => setRequestInstallation(e.target.checked)}
                    className="mt-1 rounded text-brand-blue focus:ring-brand-blue"
                  />
                  <div>
                    <span className="text-slate-900 dark:text-white flex items-center gap-1.5 font-semibold">
                      <Wrench size={15} className="text-brand-blue dark:text-blue-400" />
                      Request On-Site Machinery Commissioning &amp; Installation (Complimentary)
                    </span>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-normal mt-0.5">
                      Schedule an engineer for line setup and operator training after equipment delivery.
                    </p>
                  </div>
                </label>
                {requestInstallation && (
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <label className="text-xs text-slate-700 dark:text-slate-300 font-medium">Preferred Installation Date:</label>
                    <input
                      type="date"
                      min={new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString().split("T")[0]}
                      value={installationDate}
                      onChange={(e) => setInstallationDate(e.target.value)}
                      className="input-glass text-xs py-1.5 px-3 rounded-lg"
                    />
                  </div>
                )}
                {availableAddons.length > 0 && (
                  <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-700 space-y-2">
                    <p className="text-xs font-bold text-brand-blue dark:text-blue-400">
                      Optional Service Add-On Packages (Booked as separate Work Order)
                    </p>
                    {availableAddons.map((addon) => {
                      const checked = selectedAddonIds.includes(addon.serviceListingId);
                      const price = addon.bundlePriceInr ?? addon.serviceListing?.basePrice ?? 0;
                      return (
                        <label key={addon.id} className="flex items-center justify-between gap-2 text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
                          <span className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setSelectedAddonIds((prev) =>
                                  e.target.checked ? [...prev, addon.serviceListingId] : prev.filter((x) => x !== addon.serviceListingId)
                                )
                              }
                            />
                            <span>{addon.serviceListing?.title} ({addon.addonType})</span>
                          </span>
                          <span className="font-bold text-emerald-700 dark:text-emerald-300">+₹{price.toLocaleString("en-IN")}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className="card p-5">
              <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
                <h3 className="font-semibold text-sm text-slate-900 dark:text-white">4. Payment Method</h3>
                <span className="text-xs text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1">
                  <ShieldCheck size={14} /> 100% Secure Checkout
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 mb-4">
                <button
                  type="button"
                  onClick={() => setPaymentMethod("UPI_DIRECT")}
                  className={`text-xs sm:text-sm py-2.5 px-3 rounded-xl border font-semibold flex flex-col items-center justify-center gap-1 transition-all ${
                    paymentMethod === "UPI_DIRECT"
                      ? "bg-emerald-600 text-white border-emerald-600 shadow-sm"
                      : "border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-300"
                  }`}
                >
                  <Smartphone size={18} />
                  <span>UPI (All Apps)</span>
                  <span className={`text-[10px] font-normal px-1.5 py-0.2 rounded-full ${paymentMethod === "UPI_DIRECT" ? "bg-white/20 text-white" : "bg-emerald-50 text-emerald-700"}`}>
                    0% Fee · Instant
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setPaymentMethod("ONLINE")}
                  className={`text-xs sm:text-sm py-2.5 px-3 rounded-xl border font-semibold flex flex-col items-center justify-center gap-1 transition-all ${
                    paymentMethod === "ONLINE"
                      ? "bg-brand-blue text-white border-brand-blue shadow-sm"
                      : "border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-300"
                  }`}
                >
                  <CreditCard size={18} />
                  <span>Cards &amp; NetBanking</span>
                  <span className={`text-[10px] font-normal px-1.5 py-0.2 rounded-full ${paymentMethod === "ONLINE" ? "bg-white/20 text-white" : "bg-blue-50 text-blue-700"}`}>
                    {paymentConfig?.razorpay?.enabled ? "Razorpay" : "Gateway"}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setPaymentMethod("COD")}
                  disabled={total > COD_MAX}
                  className={`text-xs sm:text-sm py-2.5 px-3 rounded-xl border font-semibold flex flex-col items-center justify-center gap-1 transition-all disabled:opacity-40 disabled:cursor-not-allowed ${
                    paymentMethod === "COD"
                      ? "bg-brand-blue text-white border-brand-blue shadow-sm"
                      : "border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-300"
                  }`}
                >
                  <Banknote size={18} />
                  <span>Cash on Delivery</span>
                  <span className="text-[10px] font-normal opacity-75">Pay at Door</span>
                </button>

                {creditLines.length > 0 && (
                  <div className="sm:col-span-3 space-y-2">
                    <button
                      type="button"
                      onClick={() => {
                        setPaymentMethod("CREDIT_LINE");
                        if (!selectedCreditLineId) setSelectedCreditLineId(creditLines[0].id);
                      }}
                      className={`w-full text-xs sm:text-sm py-2.5 px-3 rounded-xl border font-semibold flex items-center justify-between gap-2 transition-all ${
                        paymentMethod === "CREDIT_LINE"
                          ? "bg-slate-900 text-white border-slate-900 shadow-sm"
                          : "border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-300"
                      }`}
                    >
                      {(() => {
                        const activeLine = creditLines.find((cl) => cl.id === selectedCreditLineId) || creditLines[0];
                        return (
                          <>
                            <span>Pay via B2B Net-{activeLine.netDays} Trade Credit Line ({activeLine.buyerCompany})</span>
                            <span className="text-[11px] font-bold text-emerald-500">
                              Avail ₹{Math.round(activeLine.availableLimitInr || 0).toLocaleString("en-IN")}
                            </span>
                          </>
                        );
                      })()}
                    </button>
                    {creditLines.length > 1 && paymentMethod === "CREDIT_LINE" && (
                      <select
                        aria-label="Select approved trade credit line"
                        value={selectedCreditLineId || creditLines[0].id}
                        onChange={(e) => setSelectedCreditLineId(e.target.value)}
                        className="input-glass w-full text-xs py-1.5 px-2.5"
                      >
                        {creditLines.map((cl) => (
                          <option key={cl.id} value={cl.id}>
                            {cl.buyerCompany} — Net-{cl.netDays} (Avail ₹{Math.round(cl.availableLimitInr || 0).toLocaleString("en-IN")})
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}
              </div>

              {paymentMethod === "UPI_DIRECT" && (
                <AmazonUpiSelector
                  value={upiSelection}
                  onChange={setUpiSelection}
                  amount={total}
                  refreshKey={paymentMethodsRefreshKey}
                />
              )}

              {paymentMethod === "ONLINE" && (
                <div className="space-y-3">
                  <SavedPaymentMethods refreshKey={paymentMethodsRefreshKey} />
                  <div className="p-3 bg-blue-50/50 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-800 rounded-xl text-xs text-slate-600 dark:text-slate-300">
                    <p className="font-semibold text-brand-blue mb-1">All-in-One Payment Gateway</p>
                    <p>Supports Credit &amp; Debit Cards (Visa, Mastercard, RuPay), NetBanking (50+ banks), Wallets &amp; EMI.</p>
                  </div>
                </div>
              )}

              {paymentMethod === "COD" && (
                <div className="p-3 bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800 rounded-xl text-xs text-slate-600 dark:text-slate-300">
                  <p className="font-semibold text-amber-800 dark:text-amber-300 mb-1">Cash on Delivery</p>
                  <p>Pay cash directly to the delivery courier when your package arrives at your address.</p>
                  {total > COD_MAX && (
                    <p className="text-xs text-red-600 font-semibold mt-2">
                      COD is only available for orders up to ₹{COD_MAX.toLocaleString("en-IN")}.
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Right Sticky Order Summary & Pay Action */}
          <div className="lg:col-span-5 lg:sticky lg:top-24 space-y-4">
            <div className="card p-5 space-y-4">
              <h3 className="font-semibold text-base text-slate-900 dark:text-white">{t("checkout.order_summary")}</h3>
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {items.map((item) => {
                  const price = item.offer?.price != null ? item.offer.price : effectivePrice(item.product, item.variant);
                  const label = variantLabel(item.variant);
                  return (
                    <div key={`${item.productId}:${item.variantId ?? ""}:${item.offerId ?? ""}`} className="flex justify-between gap-2 text-xs sm:text-sm">
                      <span className="text-slate-700 dark:text-slate-300">
                        {item.product.name}
                        {label ? ` (${label})` : ""} × {item.quantity}
                      </span>
                      <span className="font-semibold tabular-nums shrink-0 text-slate-900 dark:text-white">
                        ₹{(item.quantity * price).toLocaleString("en-IN")}
                      </span>
                    </div>
                  );
                })}
              </div>

              <div className="border-t border-slate-200 dark:border-slate-800 pt-3">
                {appliedCoupons.length > 0 && (
                  <div className="space-y-1.5 mb-2.5">
                    {appliedCoupons.map((c) => (
                      <div key={c.id || c.code} className="flex items-center justify-between text-xs sm:text-sm bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 rounded-lg px-2.5 py-1.5">
                        <span className="flex items-center gap-1.5 text-brand-blue font-semibold">
                          <Tag size={13} /> {c.code} {c.sellerId ? "(Seller)" : "(Platform)"} applied
                        </span>
                        <button
                          type="button"
                          onClick={() => removeCoupon(c.code)}
                          className="text-slate-400 hover:text-red-600"
                          title="Remove coupon"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                {appliedCoupons.length < 2 && (
                  <div className="flex gap-2 mb-2.5">
                    <input
                      value={couponInput}
                      onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                      placeholder={appliedCoupons.length === 1 ? "Stack another promo code" : "Coupon code"}
                      className="input-glass flex-1 text-sm font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => applyCoupon()}
                      disabled={checkingCoupon}
                      className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold shrink-0 hover:bg-slate-50"
                    >
                      {checkingCoupon ? "Checking..." : "Apply"}
                    </button>
                  </div>
                )}
                {walletCoupons.length > 0 && appliedCoupons.length < 2 && (
                  <div className="mb-3">
                    <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-1.5">
                      Available &amp; Clipped Vouchers
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {walletCoupons
                        .filter((w) => !appliedCoupons.some((a) => a.code === w.coupon.code))
                        .map(({ coupon, isClipped }) => (
                          <button
                            key={coupon.id}
                            type="button"
                            onClick={() => applyCoupon(coupon.code)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-dashed border-emerald-400 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-100 text-[11px] font-semibold transition-colors"
                          >
                            <Tag size={10} />
                            <span>{coupon.code}</span>
                            <span className="text-emerald-700 font-normal">
                              ({coupon.discountType === "PERCENT" ? `${coupon.discountValue}%` : `₹${coupon.discountValue}`}
                              {isClipped ? " · Clipped" : ""})
                            </span>
                          </button>
                        ))}
                    </div>
                  </div>
                )}
                {couponError && <p className="text-red-600 text-xs mb-2">{couponError}</p>}

                {loyalty && loyalty.balance > 0 && (
                  <div className="mb-3">
                    <label className="text-xs text-slate-500 flex items-center justify-between mb-1">
                      <span>Redeem points ({loyalty.balance} available, ₹{pointValueRupees}/pt)</span>
                      {redeemPoints > 0 && <span className="text-brand-blue font-medium">−₹{pointsDiscount}</span>}
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={maxRedeemablePoints}
                      value={Math.min(redeemPoints, maxRedeemablePoints)}
                      onChange={(e) => setRedeemPoints(Number(e.target.value))}
                      className="w-full"
                      disabled={maxRedeemablePoints === 0}
                    />
                  </div>
                )}

                <div className="space-y-1.5 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                  <div className="flex justify-between">
                    <span>Subtotal</span>
                    <span className="tabular-nums">₹{subtotal.toLocaleString("en-IN")}</span>
                  </div>
                  {discount > 0 && (
                    <div className="flex justify-between text-emerald-600">
                      <span>Discount</span>
                      <span className="tabular-nums">-₹{discount.toLocaleString("en-IN")}</span>
                    </div>
                  )}
                  {pointsDiscount > 0 && (
                    <div className="flex justify-between text-emerald-600">
                      <span>Points redeemed ({Math.min(redeemPoints, maxRedeemablePoints)})</span>
                      <span className="tabular-nums">-₹{pointsDiscount.toLocaleString("en-IN")}</span>
                    </div>
                  )}
                  {giftWrap && giftWrapEstimate > 0 && (
                    <div className="flex justify-between">
                      <span>Gift wrap</span>
                      <span className="tabular-nums">₹{giftWrapEstimate.toLocaleString("en-IN")}</span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span>Shipping{isPrime ? " (Prime — free)" : ""}</span>
                    <span className="tabular-nums">{shippingEstimate > 0 ? `₹${shippingEstimate.toLocaleString("en-IN")}` : "Free"}</span>
                  </div>
                  {deliverySpeed !== "STANDARD" && deliverySpeedEstimate > 0 && (
                    <div className="flex justify-between">
                      <span>{deliverySpeedOption?.label ?? "Faster delivery"}</span>
                      <span className="tabular-nums">₹{deliverySpeedEstimate.toLocaleString("en-IN")}</span>
                    </div>
                  )}
                  {addonTotal > 0 && (
                    <div className="flex justify-between text-brand-blue dark:text-blue-400">
                      <span>Service Add-ons (billed separately)</span>
                      <span className="tabular-nums">₹{addonTotal.toLocaleString("en-IN")}</span>
                    </div>
                  )}
                </div>

                <div className="flex justify-between items-baseline pt-3 mt-3 border-t border-slate-200 dark:border-slate-800">
                  <span className="font-bold text-slate-900 dark:text-white">{t("checkout.total")}</span>
                  <span className="font-bold text-xl text-brand-blue dark:text-blue-400 tabular-nums">
                    ₹{total.toLocaleString("en-IN")}
                  </span>
                </div>
              </div>

              {status === "error" && errorMsg && (
                <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-2 flex-wrap">
                  <span>{errorMsg}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setIdempotencyKey(
                        typeof crypto !== "undefined" && crypto.randomUUID
                          ? crypto.randomUUID()
                          : `chk_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
                      );
                      setStatus("idle");
                      setErrorMsg(null);
                    }}
                    className="font-semibold underline shrink-0"
                  >
                    Reset &amp; Retry
                  </button>
                </div>
              )}

              <button
                onClick={handlePlaceOrder}
                disabled={status === "placing" || !selectedAddress || (paymentMethod === "COD" && total > COD_MAX)}
                className="w-full py-3 px-4 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white font-bold text-sm shadow-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {status === "placing"
                  ? "Preparing payment…"
                  : pendingUpiSession && paymentMethod === "UPI_DIRECT"
                  ? `Resume UPI Payment (₹${pendingUpiSession.amount.toLocaleString("en-IN")})`
                  : paymentMethod === "COD"
                  ? "Place Order (Cash on Delivery)"
                  : paymentMethod === "UPI_DIRECT"
                  ? upiSelection.mode === "vpa" || upiSelection.mode === "saved"
                    ? `Pay ₹${total.toLocaleString("en-IN")} via ${upiSelection.vpa || "UPI ID"}`
                    : `Pay ₹${total.toLocaleString("en-IN")} with ${getUpiAppMeta(upiSelection.appId).name}`
                  : `Pay ₹${total.toLocaleString("en-IN")} Online`}
              </button>

              <p className="text-center text-slate-400 text-[11px]">
                {paymentMethod === "COD"
                  ? "Pay in cash when your order arrives at your address."
                  : paymentMethod === "UPI_DIRECT"
                  ? "0% processing fee. Supports Google Pay, PhonePe, Paytm, BHIM & all UPI apps."
                  : "Complete payment via Razorpay to confirm your order."}
              </p>
            </div>
          </div>
        </div>

        {upiSession && (
          <UpiPaymentModal
            session={upiSession}
            onSuccess={async (confirmedUtr) => {
              if (confirmedUtr) setUpiUtr(confirmedUtr);
              await bookLinkedServiceAddons(placedOrders[0]?.id);
              setUpiSession(null);
              setPendingUpiSession(null);
              clear();
              setStatus("done");
            }}
            onClose={() => {
              setUpiSession(null);
              setErrorMsg("Your order was created and is awaiting UPI payment — click 'Resume UPI Payment' or complete it from My Orders.");
              setStatus("error");
            }}
          />
        )}
      </div>
    </CommerceBackground>
  );
}

