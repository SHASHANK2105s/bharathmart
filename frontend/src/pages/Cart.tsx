import { Link, useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import { ShoppingCart, Minus, Plus, Trash2, Heart, Tag, Undo2, Truck, Clock, CheckCircle2, X } from "lucide-react";
import { useCartStore } from "../store/cartStore";
import { useTranslation } from "react-i18next";
import { FREE_SHIPPING_THRESHOLD } from "../utils/shipping";
import { effectivePrice, effectiveImages, effectiveStock, variantLabel } from "../utils/pricing";
import { getProductImageUrl, handleProductImageError } from "../utils/productImage";
import { EmptyState } from "../components/ui";
import { api } from "../api/client";
import { Coupon } from "../types";
import { useGstMode, computeGstBreakdown } from "../context/GstModeContext";
import { useSeo } from "../utils/useSeo";

export default function Cart() {
  useSeo({
    title: "Shopping Cart",
    robots: "noindex,nofollow",
  });
  const { items, savedItems, updateQuantity, remove, totalAmount, sellerIds, saveForLater, moveToCart, removeSaved, lastError, clearError } =
    useCartStore();
  const navigate = useNavigate();
  const multiSeller = sellerIds().size > 1;
  const { businessMode, toggleBusinessMode } = useGstMode();
  const { t } = useTranslation();
  const [couponCode, setCouponCode] = useState(() => {
    try {
      const saved = sessionStorage.getItem("bharathmart_cart_coupon");
      return saved ? JSON.parse(saved).code || "" : "";
    } catch {
      return "";
    }
  });
  const [appliedCoupon, setAppliedCoupon] = useState<Coupon | null>(() => {
    try {
      const saved = sessionStorage.getItem("bharathmart_cart_coupon");
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [couponError, setCouponError] = useState<string | null>(null);
  const [checkingCoupon, setCheckingCoupon] = useState(false);
  const [availableCoupons, setAvailableCoupons] = useState<Coupon[]>([]);

  useEffect(() => {
    api
      .get<Coupon[]>("/coupons/discover")
      .then((res) => setAvailableCoupons(Array.isArray(res.data) ? res.data.slice(0, 4) : []))
      .catch(() => setAvailableCoupons([]));
  }, []);

  const subtotal = totalAmount();
  const totalItcSavings = items.reduce((sum, item) => {
    const unit = item.offer?.price != null ? item.offer.price : effectivePrice(item.product, item.variant);
    const { gstAmount } = computeGstBreakdown(unit, item.product.gstRatePercent);
    return sum + gstAmount * item.quantity;
  }, 0);
  const couponDiscount = appliedCoupon
    ? appliedCoupon.discountType === "PERCENT"
      ? Math.min((subtotal * appliedCoupon.discountValue) / 100, subtotal)
      : Math.min(appliedCoupon.discountValue, subtotal)
    : 0;

  async function applyCode(rawCode: string) {
    const trimmed = rawCode.trim();
    if (!trimmed) return;
    setCouponCode(trimmed.toUpperCase());
    setCheckingCoupon(true);
    setCouponError(null);
    try {
      const res = await api.get<Coupon>(`/coupons/validate/${encodeURIComponent(trimmed)}`);
      if (res.data.minOrderAmount && subtotal < res.data.minOrderAmount) {
        setCouponError(`Minimum order of ₹${res.data.minOrderAmount.toLocaleString("en-IN")} required for this coupon.`);
        return;
      }
      setAppliedCoupon(res.data);
      sessionStorage.setItem("bharathmart_cart_coupon", JSON.stringify(res.data));
    } catch (err: any) {
      setCouponError(err?.response?.data?.error || "Invalid or expired coupon code.");
      setAppliedCoupon(null);
      sessionStorage.removeItem("bharathmart_cart_coupon");
    } finally {
      setCheckingCoupon(false);
    }
  }

  async function handleApplyCoupon() {
    await applyCode(couponCode);
  }

  function clearCoupon() {
    setAppliedCoupon(null);
    setCouponCode("");
    setCouponError(null);
    sessionStorage.removeItem("bharathmart_cart_coupon");
  }

  async function handleProceedCheckout() {
    try {
      await api.post("/cart/reserve");
    } catch {
      // Non-blocking if guest or offline
    }
    navigate("/checkout");
  }

  return (
    <div className="max-w-5xl mx-auto px-4 py-8">
      <h1 className="font-display font-bold text-2xl mb-1 flex items-center gap-2">
        <ShoppingCart className="text-brand-blue" size={22} /> {t("cart.title")}
      </h1>
      <p className="text-sm text-gray-500 mb-6">{t("cart.subtitle")}</p>

      {items.length === 0 && savedItems.length === 0 ? (
        <EmptyState
          icon={<ShoppingCart size={24} />}
          title={t("cart.empty", "Your cart is empty")}
          description="Explore verified B2C retail products and industrial spares across BharathMart."
          action={
            <Link to="/products" className="px-4 py-2 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-semibold">
              Browse Products
            </Link>
          }
        />
      ) : (
        <div className="grid md:grid-cols-3 gap-6 items-start">
          <div className="md:col-span-2 space-y-3">
            {lastError && (
              <div className="card p-3 text-xs text-red-700 bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800 flex items-center justify-between gap-2">
                <span>{lastError}</span>
                <button type="button" onClick={clearError} aria-label="Dismiss error" className="text-red-500 hover:text-red-700">
                  <X size={14} />
                </button>
              </div>
            )}
            {multiSeller && (
              <div className="card p-4 text-sm text-brand-blue bg-blue-50/70 dark:bg-blue-950/30 border-blue-200 dark:border-blue-800 flex items-center gap-2">
                <Truck size={16} className="shrink-0" />
                <span>
                  Your cart has items from <strong>{sellerIds().size} sellers</strong> — Checkout will split them into separate shipments under one unified payment.
                </span>
              </div>
            )}

            {items.length === 0 && (
              <div className="text-sm text-slate-500 py-4">{t("cart.empty")}</div>
            )}

            {items.map((item) => {
              const images = effectiveImages(item.product, item.variant);
              const price = item.offer?.price != null ? item.offer.price : effectivePrice(item.product, item.variant);
              const stock = item.offer?.stock != null ? item.offer.stock : effectiveStock(item.product, item.variant);
              const label = variantLabel(item.variant);
              const sellerName = item.offer?.seller?.companyName || item.product.seller?.companyName || "Seller";
              return (
                <div
                  key={`${item.productId}:${item.variantId ?? ""}:${item.offerId ?? ""}`}
                  className="card p-4 flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4"
                >
                  <div className="flex items-start gap-3 sm:gap-4 flex-1 min-w-0">
                    <div className="w-16 h-16 shrink-0 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center overflow-hidden p-1">
                      <img
                        src={images[0] || getProductImageUrl(item.product, 0)}
                        alt={item.product.name}
                        onError={(e) => handleProductImageError(e, item.product.category?.name, item.product.name)}
                        className="w-full h-full object-contain"
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <Link to={`/products/${item.productId}`} className="font-semibold text-sm text-slate-900 dark:text-white hover:text-brand-blue line-clamp-2">
                        {item.product.name}
                      </Link>
                      {label && <p className="text-xs text-slate-400 mt-0.5">{label}</p>}
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {sellerName} · ₹{price.toLocaleString("en-IN")} {t("cart.per_unit")}
                        {item.offer && (
                          <span className="ml-1.5 inline-block text-[10px] font-semibold text-emerald-700 bg-emerald-100 px-1.5 py-0.2 rounded">
                            Buy Box Offer
                          </span>
                        )}
                      </p>
                      {stock != null && stock < item.quantity && (
                        <p className="text-xs text-red-600 mt-0.5">Only {stock} left — reduce quantity to check out.</p>
                      )}
                      <div className="flex items-center gap-2 mt-2">
                        {(() => {
                          const minQty = Math.max(1, Number(item.offer?.minOrderQty ?? item.product?.moq ?? 1) || 1);
                          return (
                            <>
                              <button
                                onClick={() => updateQuantity(item.productId, item.quantity - 1, item.variantId, item.offerId)}
                                disabled={item.quantity <= minQty}
                                className="w-7 h-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-200 flex items-center justify-center hover:border-brand-blue disabled:opacity-40 disabled:cursor-not-allowed"
                                aria-label="Decrease quantity"
                              >
                                <Minus size={13} />
                              </button>
                              <span className="text-sm font-semibold w-8 text-center tabular-nums">{item.quantity}</span>
                              <button
                                onClick={() => updateQuantity(item.productId, item.quantity + 1, item.variantId, item.offerId)}
                                disabled={stock != null && item.quantity >= stock}
                                className="w-7 h-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-200 flex items-center justify-center hover:border-brand-blue disabled:opacity-40 disabled:cursor-not-allowed"
                                aria-label="Increase quantity"
                              >
                                <Plus size={13} />
                              </button>
                              {minQty > 1 && (
                                <span className="text-[11px] text-slate-400">Min {minQty}</span>
                              )}
                            </>
                          );
                        })()}
                      </div>
                    </div>
                  </div>
                  <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100 dark:border-slate-800 shrink-0">
                    <p className="font-bold text-base text-slate-900 dark:text-white tabular-nums">
                      ₹{(item.quantity * price).toLocaleString("en-IN")}
                    </p>
                    <div className="flex items-center gap-3">
                      <button
                        onClick={() => saveForLater(item.productId, item.variantId, item.offerId)}
                        className="text-xs text-slate-500 hover:text-brand-blue inline-flex items-center gap-1"
                      >
                        <Heart size={13} /> {t("cart.save_for_later")}
                      </button>
                      <button
                        onClick={() => remove(item.productId, item.variantId, item.offerId)}
                        className="text-slate-400 hover:text-red-600 p-1"
                        aria-label="Remove item"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}

            {savedItems.length > 0 && (
              <div className="pt-4">
                <h2 className="font-semibold text-sm text-gray-500 mb-3">
                  {t("cart.saved_for_later", { count: savedItems.length })}
                </h2>
                <div className="space-y-3">
                  {savedItems.map((item) => {
                    const images = effectiveImages(item.product, item.variant);
                    const price = item.offer?.price != null ? item.offer.price : effectivePrice(item.product, item.variant);
                    const label = variantLabel(item.variant);
                    return (
                      <div key={`${item.productId}:${item.variantId ?? ""}:${item.offerId ?? ""}`} className="card p-4 flex items-center gap-4 opacity-90">
                        <div className="w-16 h-16 shrink-0 rounded-xl bg-white/50 backdrop-blur-sm border border-white/40 flex items-center justify-center text-gray-300 overflow-hidden">
                          <img
                            src={images[0] || getProductImageUrl(item.product, 0)}
                            alt={item.product.name}
                            onError={(e) => handleProductImageError(e, item.product.category?.name, item.product.name)}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="flex-1 min-w-0">
                          <Link
                            to={`/products/${item.productId}`}
                            className="font-semibold text-sm hover:text-brand-blue line-clamp-1"
                          >
                            {item.product.name}
                          </Link>
                          {label && <p className="text-xs text-gray-400 mt-0.5">{label}</p>}
                          <p className="text-xs text-gray-500">
                            ₹{price} {t("cart.per_unit")}
                          </p>
                        </div>
                        <div className="flex flex-col items-end gap-2">
                          <button
                            onClick={() => moveToCart(item.productId, item.variantId, item.offerId)}
                            className="btn-secondary text-xs inline-flex items-center gap-1.5 !py-1.5 !px-3"
                          >
                            <Undo2 size={13} /> {t("cart.move_to_cart")}
                          </button>
                          <button
                            onClick={() => removeSaved(item.productId, item.variantId, item.offerId)}
                            className="text-gray-400 hover:text-brand-red"
                            aria-label="Remove saved item"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div className="card p-5 h-fit md:sticky md:top-24">
            <h3 className="font-semibold text-sm mb-3">{t("checkout.order_summary")}</h3>

            {items.length > 0 && (
              <div className="mb-4">
                {totalAmount() >= FREE_SHIPPING_THRESHOLD ? (
                  <p className="text-xs text-brand-blue font-medium flex items-center gap-1.5 mb-1.5">
                    <Truck size={13} /> {t("cart.free_shipping_unlocked")}
                  </p>
                ) : (
                  <p className="text-xs text-gray-500 mb-1.5 flex items-center gap-1.5">
                    <Truck size={13} className="text-brand-blue shrink-0" />
                    {t("cart.free_shipping_progress", {
                      amount: (FREE_SHIPPING_THRESHOLD - totalAmount()).toLocaleString("en-IN"),
                    })}
                  </p>
                )}
                <div className="h-1.5 w-full rounded-full bg-white/50 border border-white/40 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-brand-blue transition-all"
                    style={{
                      width: `${Math.min(100, (totalAmount() / FREE_SHIPPING_THRESHOLD) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            )}

            <div className="mb-4">
              <label className="text-xs text-gray-500 mb-1.5 flex items-center gap-1">
                <Tag size={12} /> {t("cart.coupon_label")}
              </label>
              {appliedCoupon ? (
                <div className="flex items-center justify-between p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs">
                  <span className="text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1.5">
                    <CheckCircle2 size={13} /> {appliedCoupon.code} applied (−₹{Math.round(couponDiscount).toLocaleString("en-IN")})
                  </span>
                  <button type="button" onClick={clearCoupon} className="text-gray-400 hover:text-brand-red" aria-label="Remove coupon">
                    <X size={13} />
                  </button>
                </div>
              ) : (
                <div className="flex gap-2">
                  <input
                    value={couponCode}
                    onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                    placeholder={t("cart.coupon_placeholder", "Enter promo code")}
                    className="input-glass flex-1 rounded-lg text-sm"
                  />
                  <button
                    type="button"
                    onClick={handleApplyCoupon}
                    disabled={checkingCoupon || !couponCode.trim()}
                    className="btn-secondary text-sm disabled:opacity-50"
                  >
                    {checkingCoupon ? "…" : t("cart.coupon_apply", "Apply")}
                  </button>
                </div>
              )}
              {couponError && <p className="text-[11px] text-brand-red mt-1">{couponError}</p>}
              {!appliedCoupon && availableCoupons.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {availableCoupons.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => applyCode(c.code)}
                      className="text-[11px] font-semibold px-2 py-1 rounded-md border border-dashed border-orange-300 bg-orange-50 hover:bg-orange-100 text-orange-800 dark:bg-orange-950/40 dark:text-orange-300 dark:border-orange-700 transition"
                    >
                      Apply {c.code} ({c.discountType === "PERCENT" ? `${c.discountValue}% off` : `₹${c.discountValue} off`})
                    </button>
                  ))}
                </div>
              )}
            </div>

            {items.length > 0 && (
              <p className="text-[11px] text-emerald-600 dark:text-emerald-400 flex items-center gap-1 mb-3">
                <Clock size={12} /> Stock reserved for 15 minutes upon checkout
              </p>
            )}

            {couponDiscount > 0 && (
              <div className="flex justify-between text-xs text-emerald-600 dark:text-emerald-400 mb-1">
                <span>Coupon discount</span>
                <span>−₹{Math.round(couponDiscount).toLocaleString("en-IN")}</span>
              </div>
            )}
            <div className="flex justify-between text-sm mb-2">
              <span className="text-gray-500">{t("checkout.total")}</span>
              <span className="font-bold text-brand-blue">₹{Math.max(0, subtotal - couponDiscount).toLocaleString("en-IN")}</span>
            </div>
            {totalItcSavings > 0 && (
              <div className="flex items-center justify-between text-xs rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-2.5 py-2 mb-4">
                <button type="button" onClick={toggleBusinessMode} className="text-left text-emerald-800 dark:text-emerald-300 font-semibold">
                  GST ITC Credit ({businessMode ? "ON" : "Preview"})
                  <span className="block text-[10px] font-normal text-emerald-600 dark:text-emerald-400">
                    Effective net: ₹{Math.max(0, Math.round(subtotal - couponDiscount - totalItcSavings)).toLocaleString("en-IN")}
                  </span>
                </button>
                <span className="font-bold text-emerald-700 dark:text-emerald-300">−₹{Math.round(totalItcSavings).toLocaleString("en-IN")}</span>
              </div>
            )}
            <button
              onClick={handleProceedCheckout}
              disabled={items.length === 0}
              className="btn-primary w-full disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {t("cart.proceed_to_checkout")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

