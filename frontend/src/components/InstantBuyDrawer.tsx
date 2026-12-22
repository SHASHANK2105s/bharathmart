import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { X, Zap, ShieldCheck, MapPin, Truck, CheckCircle2, ChevronRight } from "lucide-react";
import { Product, ProductVariant, Address } from "../types";
import { useAuthStore } from "../store/authStore";
import { api } from "../api/client";
import { effectivePrice } from "../utils/pricing";
import { getProductImageUrl, handleProductImageError } from "../utils/productImage";
import { UPI_APP_OPTIONS, UpiAppId, isLikelyMobileDevice } from "../utils/upiApps";
import UpiPaymentModal, { UpiPaymentSessionData } from "./UpiPaymentModal";

interface InstantBuyDrawerProps {
  product: Product;
  variant?: ProductVariant | null;
  qty: number;
  isOpen: boolean;
  onClose: () => void;
}

export default function InstantBuyDrawer({
  product,
  variant,
  qty,
  isOpen,
  onClose,
}: InstantBuyDrawerProps) {
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [selectedAddress, setSelectedAddress] = useState<Address | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<"upi" | "card" | "cod">("upi");
  const [selectedUpiApp, setSelectedUpiApp] = useState<UpiAppId>("gpay");
  const [upiSession, setUpiSession] = useState<UpiPaymentSessionData | null>(null);
  const [deliverySpeed, setDeliverySpeed] = useState<"EXPRESS" | "STANDARD">("EXPRESS");
  const [placing, setPlacing] = useState(false);
  const [orderDone, setOrderDone] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const unitPrice = effectivePrice(product, variant ?? undefined);
  const subtotal = unitPrice * qty;
  const deliveryFee = deliverySpeed === "EXPRESS" ? 49 : 0;
  const total = subtotal + deliveryFee;

  useEffect(() => {
    if (!isOpen || !user) return;
    api
      .get<Address[] | { addresses: Address[] }>("/addresses")
      .then((res) => {
        const list = Array.isArray(res.data) ? res.data : res.data?.addresses || [];
        setAddresses(list);
        const def = list.find((a) => a.isDefault) || list[0] || null;
        setSelectedAddress(def);
      })
      .catch(() => undefined);
  }, [isOpen, user]);

  if (!isOpen) return null;

  async function handleOneClickOrder() {
    if (!user) {
      navigate(`/login?redirect=/products/${product.id}`);
      return;
    }
    if (!selectedAddress) {
      navigate("/checkout");
      return;
    }

    setPlacing(true);
    setErrorMsg("");

    try {
      const chosenFlow = isLikelyMobileDevice() ? "intent" : "qr";
      const res = await api.post("/orders/checkout", {
        items: [{ productId: product.id, quantity: qty, variantId: variant?.id }],
        addressId: selectedAddress.id,
        paymentMethod: paymentMethod === "cod" ? "COD" : paymentMethod === "upi" ? "UPI_DIRECT" : "ONLINE",
        ...(paymentMethod === "upi"
          ? { upiApp: selectedUpiApp, upiFlow: chosenFlow }
          : {}),
        deliverySpeed,
      });

      const { orders, payment } = res.data || {};
      if (payment?.requiresAction && payment.provider === "upi_direct" && orders?.[0]) {
        setUpiSession({
          orderId: orders[0].id,
          orderCount: orders.length,
          amount: payment.amount,
          upiFlow: payment.upiFlow,
          upiApp: payment.upiApp,
          upiVpa: payment.upiVpa,
          upiTxRef: payment.upiTxRef,
          upiUri: payment.upiUri,
          intentUri: payment.intentUri,
          appLinks: payment.appLinks,
          vpa: payment.vpa,
          merchantName: payment.merchantName,
          canSimulateDemo: payment.canSimulateDemo,
        });
        return;
      }

      if (payment?.requiresAction && payment.provider === "razorpay") {
        navigate("/checkout");
        return;
      }

      if (res.status === 200 || res.status === 201) {
        setOrderDone(true);
      }
    } catch {
      // Fallback smoothly to full checkout page if verification or Razorpay is required
      navigate("/checkout");
    } finally {
      setPlacing(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 overflow-hidden flex items-end sm:items-center justify-center p-0 sm:p-4">
      {/* Backdrop */}
      <div className="fixed inset-0 bg-black/60 backdrop-blur-sm transition-opacity" onClick={onClose} />

      {/* Drawer Container */}
      <div className="relative w-full max-w-lg bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden z-10 max-h-[90vh] flex flex-col animate-fade-in-up">
        {/* Header */}
        <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between bg-gradient-to-r from-amber-50/70 to-white">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-amber-400/20 text-amber-600 flex items-center justify-center">
              <Zap size={18} className="fill-amber-500" />
            </div>
            <div>
              <h2 className="font-extrabold text-base text-gray-900">1-Click Instant Buy</h2>
              <p className="text-xs text-gray-500">Fast checkout with Escrow Buyer Protection</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 flex items-center justify-center"
          >
            <X size={16} />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-5 overflow-y-auto space-y-4 text-sm">
          {orderDone ? (
            <div className="text-center py-8 space-y-3">
              <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 mx-auto flex items-center justify-center">
                <CheckCircle2 size={36} />
              </div>
              <h3 className="text-xl font-bold text-gray-900">Order Placed Successfully!</h3>
              <p className="text-xs text-gray-500 max-w-xs mx-auto">
                Your order has been confirmed with factory fulfillment. Courier tracking will be active shortly.
              </p>
              <button
                onClick={() => navigate("/dashboard/buyer")}
                className="btn-primary w-full max-w-xs mx-auto mt-4"
              >
                View Your Orders
              </button>
            </div>
          ) : (
            <>
              {/* Product Row */}
              <div className="flex gap-3.5 p-3 rounded-2xl bg-gray-50 border border-gray-100">
                <img
                  src={variant?.images?.[0] || getProductImageUrl(product, 0)}
                  alt={product.name}
                  onError={(e) => handleProductImageError(e, product.category?.name, product.name)}
                  className="w-16 h-16 rounded-xl object-contain bg-white border border-gray-200 shrink-0"
                />
                <div className="flex-1 min-w-0">
                  <h4 className="font-semibold text-xs text-gray-900 line-clamp-1">{product.name}</h4>
                  {variant && (
                    <p className="text-[11px] text-gray-500 mt-0.5">
                      {Object.entries(variant.attributes)
                        .map(([k, v]) => `${k}: ${v}`)
                        .join(", ")}
                    </p>
                  )}
                  <div className="flex items-baseline gap-2 mt-1.5">
                    <span className="font-bold text-gray-900">₹{unitPrice.toLocaleString("en-IN")}</span>
                    <span className="text-xs text-gray-500">Qty: {qty}</span>
                    <span className="text-xs font-bold text-brand-blue ml-auto">
                      Subtotal: ₹{subtotal.toLocaleString("en-IN")}
                    </span>
                  </div>
                </div>
              </div>

              {/* Delivery Address Card */}
              <div className="p-3.5 rounded-2xl border border-gray-200 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-gray-700 flex items-center gap-1.5">
                    <MapPin size={14} className="text-amber-500" /> Deliver To:
                  </span>
                  <button onClick={() => navigate("/checkout")} className="text-brand-blue font-semibold hover:underline">
                    {selectedAddress ? "Change" : "Add Address"}
                  </button>
                </div>
                {selectedAddress ? (
                  <p className="text-xs text-gray-600 leading-relaxed">
                    <strong className="text-gray-900">{selectedAddress.label || "Home / Office"}</strong> — {selectedAddress.line1},{" "}
                    {selectedAddress.city}, {selectedAddress.state} - {selectedAddress.pincode}
                  </p>
                ) : (
                  <p className="text-xs text-amber-700">No address saved. You will be prompted at checkout.</p>
                )}
              </div>

              {/* Delivery Speed Selector */}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setDeliverySpeed("EXPRESS")}
                  className={`p-3 rounded-xl border text-left transition-all ${
                    deliverySpeed === "EXPRESS"
                      ? "border-emerald-500 bg-emerald-50/60 ring-1 ring-emerald-400"
                      : "border-gray-200 hover:border-gray-300"
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs font-bold text-gray-900 flex items-center gap-1">
                      <Truck size={13} className="text-emerald-600" /> Express
                    </span>
                    <span className="text-[11px] font-bold text-emerald-700">₹49</span>
                  </div>
                  <p className="text-[11px] text-gray-500">Delivery Tomorrow</p>
                </button>

                <button
                  type="button"
                  onClick={() => setDeliverySpeed("STANDARD")}
                  className={`p-3 rounded-xl border text-left transition-all ${
                    deliverySpeed === "STANDARD"
                      ? "border-emerald-500 bg-emerald-50/60 ring-1 ring-emerald-400"
                      : "border-gray-200 hover:border-gray-300"
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs font-bold text-gray-900">Standard</span>
                    <span className="text-[11px] font-bold text-emerald-700">FREE</span>
                  </div>
                  <p className="text-[11px] text-gray-500">Delivery in 2–4 days</p>
                </button>
              </div>

              {/* Instant Payment Selector */}
              <div className="space-y-2">
                <span className="text-xs font-bold text-gray-700">Payment Option:</span>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setPaymentMethod("upi")}
                    className={`py-2 px-2.5 rounded-xl border text-center text-xs font-semibold transition-all ${
                      paymentMethod === "upi"
                        ? "border-amber-500 bg-amber-50/70 text-gray-900 ring-1 ring-amber-400"
                        : "border-gray-200 text-gray-600"
                    }`}
                  >
                    ⚡ Instant UPI
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentMethod("cod")}
                    className={`py-2 px-2.5 rounded-xl border text-center text-xs font-semibold transition-all ${
                      paymentMethod === "cod"
                        ? "border-amber-500 bg-amber-50/70 text-gray-900 ring-1 ring-amber-400"
                        : "border-gray-200 text-gray-600"
                    }`}
                  >
                    📦 Cash on Delivery
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentMethod("card")}
                    className={`py-2 px-2.5 rounded-xl border text-center text-xs font-semibold transition-all ${
                      paymentMethod === "card"
                        ? "border-amber-500 bg-amber-50/70 text-gray-900 ring-1 ring-amber-400"
                        : "border-gray-200 text-gray-600"
                    }`}
                  >
                    💳 Cards / Net Banking
                  </button>
                </div>

                {paymentMethod === "upi" && (
                  <div className="pt-1.5">
                    <p className="text-[11px] text-gray-500 mb-1.5">Choose your UPI app (0% fee):</p>
                    <div className="grid grid-cols-4 gap-1.5">
                      {UPI_APP_OPTIONS.slice(0, 4).concat(UPI_APP_OPTIONS[7]).map((app) => (
                        <button
                          key={app.id}
                          type="button"
                          onClick={() => setSelectedUpiApp(app.id)}
                          className={`py-1.5 px-1.5 rounded-lg border text-[11px] font-semibold flex items-center justify-center gap-1 transition-all ${
                            selectedUpiApp === app.id
                              ? "border-emerald-600 bg-emerald-50 text-emerald-800 ring-1 ring-emerald-500"
                              : "border-gray-200 text-gray-600"
                          }`}
                        >
                          <span className={`w-4 h-4 rounded text-[9px] font-black inline-flex items-center justify-center ${app.bgClass} ${app.textClass}`}>
                            {app.badgeText}
                          </span>
                          <span className="truncate">{app.shortName}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Total & 1-Click Action */}
              <div className="pt-2 border-t border-gray-100">
                <div className="flex items-center justify-between mb-3 text-sm">
                  <span className="text-gray-600">Total Payable Amount:</span>
                  <span className="text-xl font-extrabold text-gray-900">
                    ₹{total.toLocaleString("en-IN")}
                  </span>
                </div>

                {errorMsg && <p className="text-xs text-red-600 mb-2">{errorMsg}</p>}

                {/* Signature Amazon Yellow CTA */}
                <button
                  type="button"
                  onClick={handleOneClickOrder}
                  disabled={placing}
                  className="w-full py-3.5 px-4 rounded-xl font-extrabold text-base text-gray-900 bg-[#FFD814] hover:bg-[#F7CA00] border border-[#FCD200] shadow-md flex items-center justify-center gap-2 transition-all active:scale-[0.99]"
                >
                  <Zap size={18} className="fill-gray-900" />
                  {placing ? "Authorizing Order..." : "Slide to Place 1-Click Order"}
                </button>

                <div className="flex items-center justify-center gap-2 mt-2.5 text-[11px] text-gray-500">
                  <ShieldCheck size={13} className="text-emerald-600" />
                  <span>Protected by BharathMart 100% Escrow & Return Guarantee</span>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {upiSession && (
        <UpiPaymentModal
          session={upiSession}
          onSuccess={() => {
            setUpiSession(null);
            setOrderDone(true);
          }}
          onClose={() => setUpiSession(null)}
        />
      )}
    </div>
  );
}
