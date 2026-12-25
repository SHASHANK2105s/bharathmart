import { Link, useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import { Package, ShieldCheck, Heart, GitCompare, Star, TrendingUp, Sparkles, ShoppingCart, MessageCircle, MapPin } from "lucide-react";
import { Product } from "../types";
import { useAuthStore } from "../store/authStore";
import { useCompareStore, MAX_COMPARE_ITEMS } from "../store/compareStore";
import { useWishlistStore } from "../store/wishlistStore";
import { useCartStore } from "../store/cartStore";
import { isB2C, priceLabel, inStock, discountPercent, defaultVariant } from "../utils/pricing";
import { isNewProduct } from "../utils/productBadges";
import { useReviewSummary, seedReviewSummary } from "../utils/reviewSummaryBatcher";
import TrustBadges from "./TrustBadges";
import ClippableCouponChip from "./ClippableCouponChip";
import ResponseRateBadge, { seedSellerResponseRate } from "./ResponseRateBadge";
import InquiryModal from "./InquiryModal";
import { useTranslation } from "react-i18next";
import { trackRecommendationEvent } from "../utils/recommendationEvents";
import { trackAiEvent } from "../utils/aiSearch";
import { useGstMode, computeGstBreakdown } from "../context/GstModeContext";

export default function ProductCard({
  product,
  // Views threshold for this product's category, computed once by the
  // parent listing (see utils/productBadges.ts) across the full fetched
  // page of products — a single card can't know its category's top
  // percentile on its own. Badge simply doesn't render when omitted.
  bestsellerViewsThreshold,
}: {
  product: Product;
  bestsellerViewsThreshold?: number;
}) {
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const { businessMode } = useGstMode();
  const { t } = useTranslation();
  const { add: addCompare, remove: removeCompare, has: hasCompare } = useCompareStore();
  const wishlist = useWishlistStore();
  const addToCart = useCartStore((state) => state.add);
  const [savePending, setSavePending] = useState(false);
  const [justAdded, setJustAdded] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const [activeImgIdx, setActiveImgIdx] = useState(0);
  const [showInquiry, setShowInquiry] = useState(false);
  const inCompare = hasCompare(product.id);
  const saved = wishlist.has(product.id);
  const b2c = isB2C(product);
  const outOfStock = b2c && !inStock(product);
  const hasVariants = (product.variants?.length ?? 0) > 0;
  if (product.reviewSummary) seedReviewSummary(product.id, product.reviewSummary);
  if (product.seller?.id && product.sellerResponseRate) {
    seedSellerResponseRate(product.seller.id, product.sellerResponseRate);
  }
  const reviewSummary = useReviewSummary(product.id, product.reviewSummary);
  const discount = discountPercent(product);
  const bestseller =
    bestsellerViewsThreshold != null && product.views != null && product.views >= bestsellerViewsThreshold;
  const isNew = isNewProduct(product);

  useEffect(() => {
    if (user?.role === "BUYER") wishlist.load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.role]);

  function quickAddToCart(e: React.MouseEvent) {
    // Products with variants need a size/color picked first — let the
    // card's own <Link> navigate to the product page instead of adding
    // whichever variant happens to be first.
    if (hasVariants) return;
    e.preventDefault();
    e.stopPropagation();
    if (outOfStock || justAdded) return;
    addToCart(product, 1, defaultVariant(product));
    trackRecommendationEvent(product.id, "CART");
    trackAiEvent({ type: "CART", productId: product.id });
    setJustAdded(true);
    setTimeout(() => setJustAdded(false), 1500);
  }

  async function toggleWishlist(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (!user) {
      navigate(`/login?redirect=${encodeURIComponent(`/products/${product.id}`)}`);
      return;
    }
    if (user.role !== "BUYER" || savePending) return;
    setSavePending(true);
    try {
      if (saved) {
        await wishlist.remove(product.id);
      } else {
        await wishlist.add(product.id);
        // AI upgrade package: wishlist is a strong positive signal for both
        // the recommendation engine and AI search ranking.
        trackRecommendationEvent(product.id, "WISHLIST");
        trackAiEvent({ type: "WISHLIST", productId: product.id });
      }
    } finally {
      setSavePending(false);
    }
  }

  function toggleCompare(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (inCompare) removeCompare(product.id);
    else addCompare(product);
  }

  const images = (Array.isArray(product.images) ? product.images : []).map((u) =>
    typeof u === "string" && u.startsWith("http://api.technopac.net/") ? u.replace("http://", "https://") : u,
  );
  const activeImageSrc = images[activeImgIdx] || images[0];
  const showDualQuote = b2c && (product.priceFixed ?? 0) >= 5000 && Boolean(product.seller?.id);

  return (
    <>
      <div
        onMouseEnter={() => {
          if (images.length > 1) setActiveImgIdx(1);
        }}
        onMouseLeave={() => {
          if (activeImgIdx !== 0) setActiveImgIdx(0);
        }}
        className="group relative bg-white dark:bg-slate-900 border border-slate-200/85 dark:border-slate-800 rounded-2xl p-3 sm:p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:-translate-y-0.5 hover:shadow-[0_12px_28px_rgba(15,23,42,0.09)] hover:border-blue-400/80 dark:hover:border-blue-500 transition-all duration-200 flex flex-col justify-between [content-visibility:auto] [contain-intrinsic-size:1px_360px]"
      >
        {/* Action controls (Wishlist & Compare) */}
        <div className="absolute top-3 right-3 flex flex-col gap-1.5 z-10">
          {(!user || user.role === "BUYER") && (
            <button
              type="button"
              onClick={toggleWishlist}
              title={!user ? "Sign in to save to wishlist" : saved ? "Remove from wishlist" : "Save to wishlist"}
              aria-label={!user ? "Sign in to save to wishlist" : saved ? "Remove from wishlist" : "Save to wishlist"}
              className={`w-8 h-8 rounded-lg bg-white/95 dark:bg-slate-800/95 shadow-xs border border-slate-200 dark:border-slate-700 flex items-center justify-center transition-colors ${
                saved ? "text-red-500" : "text-slate-400 hover:text-red-500"
              }`}
            >
              <Heart size={14} fill={saved ? "currentColor" : "none"} />
            </button>
          )}
        <button
          type="button"
          onClick={toggleCompare}
          disabled={!inCompare && useCompareStore.getState().items.length >= MAX_COMPARE_ITEMS}
          title={inCompare ? "Remove from compare" : "Add to compare"}
          aria-label={inCompare ? "Remove from compare" : "Add to compare"}
          className={`w-8 h-8 rounded-lg shadow-xs border flex items-center justify-center transition-colors ${
            inCompare
              ? "bg-brand-blue text-white border-brand-blue"
              : "bg-white/95 dark:bg-slate-800/95 border-slate-200 dark:border-slate-700 text-slate-400 hover:text-brand-blue"
          }`}
        >
          <GitCompare size={14} />
        </button>
      </div>

      {/* Concise Decision Badges (max 2 primary badges to prevent visual noise) */}
      <div className="absolute top-3 left-3 flex flex-col gap-1 z-10 pointer-events-none">
        {discount != null && discount > 0 ? (
          <span className="inline-flex items-center text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-600 text-white shadow-xs uppercase tracking-wider">
            {discount}% OFF
          </span>
        ) : bestseller ? (
          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-[#F97316] text-white shadow-xs uppercase tracking-wider">
            <TrendingUp size={10} /> {t("product.bestseller")}
          </span>
        ) : isNew ? (
          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-brand-blue text-white shadow-xs uppercase tracking-wider">
            <Sparkles size={10} /> {t("product.new")}
          </span>
        ) : null}
        {product.isSponsored && (
          <span className="inline-flex items-center text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-slate-800/85 text-white shadow-xs">
            Sponsored
          </span>
        )}
      </div>

      <div>
        {/* Uniform Product Image Well */}
        <div className="relative aspect-[4/3] w-full bg-gradient-to-b from-slate-50 to-slate-100/70 dark:from-slate-800/60 dark:to-slate-900 rounded-xl overflow-hidden flex items-center justify-center p-3 mb-3 border border-slate-100 dark:border-slate-800/90">
          <Link to={`/products/${product.id}`} className="w-full h-full flex items-center justify-center">
            {activeImageSrc && !imgFailed ? (
              <img
                src={activeImageSrc}
                alt={product.name}
                onError={() => setImgFailed(true)}
                className="w-full h-full object-contain group-hover:scale-[1.04] transition-transform duration-300 ease-out"
                loading="lazy"
                decoding="async"
              />
            ) : (
              <Package size={40} className="text-slate-300 dark:text-slate-600" />
            )}
          </Link>
          {images.length > 1 && !imgFailed && (
            <div className="absolute bottom-1.5 left-1/2 -translate-x-1/2 flex items-center gap-1 bg-white/90 dark:bg-slate-900/85 backdrop-blur-xs px-1.5 py-0.5 rounded-full border border-slate-200/80 dark:border-slate-700">
              {images.slice(0, 4).map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  aria-label={`View image ${idx + 1}`}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setActiveImgIdx(idx);
                  }}
                  className={`w-2 h-2 rounded-full transition-colors ${
                    activeImgIdx === idx ? "bg-brand-blue" : "bg-slate-300 dark:bg-slate-600"
                  }`}
                />
              ))}
            </div>
          )}
        </div>

        {/* Category / Spec Kicker + Product Title */}
        <Link to={`/products/${product.id}`} className="block">
          {product.category?.name && (
            <p className="text-[10px] font-bold uppercase tracking-[0.06em] text-slate-400 dark:text-slate-500 truncate mb-0.5">
              {product.category.name}
            </p>
          )}
          <h3
            className="font-semibold text-sm text-slate-900 dark:text-slate-100 group-hover:text-brand-blue dark:group-hover:text-blue-400 transition-colors leading-snug line-clamp-2 min-h-[2.5rem] mb-1.5"
            title={product.name}
          >
            {product.name}
          </h3>
        </Link>

        {/* Rating Pill + Verified Assurance Badge */}
        <div className="flex items-center gap-1.5 mb-2 flex-wrap">
          {reviewSummary != null && reviewSummary.count > 0 && reviewSummary.average > 0 ? (
            <>
              <span className="inline-flex items-center gap-0.5 bg-emerald-600 text-white text-[11px] font-bold px-1.5 py-0.5 rounded-md leading-none">
                <span>{reviewSummary.average.toFixed(1)}</span>
                <Star size={9} fill="white" className="text-white shrink-0" />
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                ({reviewSummary.count.toLocaleString("en-IN")})
              </span>
            </>
          ) : (product.seller?.rating ?? 0) > 0 ? (
            <span className="inline-flex items-center gap-1 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-semibold px-1.5 py-0.5 rounded-md leading-none border border-slate-200 dark:border-slate-700">
              <span>Store {product.seller!.rating.toFixed(1)}</span>
              <Star size={9} fill="currentColor" className="text-amber-500 shrink-0" />
            </span>
          ) : (
            <span className="text-[11px] text-slate-400 font-medium">New Listing</span>
          )}
          {product.seller?.verificationStatus === "VERIFIED" && (
            <span className="inline-flex items-center gap-0.5 text-[10px] font-bold bg-blue-50 text-brand-blue dark:bg-blue-950/70 dark:text-blue-300 px-1.5 py-0.5 rounded-md border border-blue-200/80 dark:border-blue-800">
              Verified ✓
            </span>
          )}
        </div>

        {/* Standardized Price Block */}
        <div className="flex items-baseline gap-2 mb-1 flex-wrap">
          <span className="text-base sm:text-lg font-bold text-slate-900 dark:text-white tabular-nums">
            {businessMode && product.priceFixed != null && b2c
              ? `₹${computeGstBreakdown(product.priceFixed, product.gstRatePercent).exclGst.toLocaleString("en-IN")}`
              : priceLabel(product, t)}
          </span>
          {businessMode && product.priceFixed != null && b2c && (
            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800">
              Excl. GST • Save ₹{Math.round(computeGstBreakdown(product.priceFixed, product.gstRatePercent).gstAmount).toLocaleString("en-IN")} ITC
            </span>
          )}
          {!businessMode && discount != null && product.compareAtPrice != null && (
            <>
              <span className="text-xs text-slate-400 line-through tabular-nums">
                ₹{product.compareAtPrice.toLocaleString("en-IN")}
              </span>
              <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">{discount}% off</span>
            </>
          )}
        </div>

        {/* Clippable Amazon-style Coupon Chip */}
        <div className="mb-1.5">
          <ClippableCouponChip
            productId={product.id}
            sellerId={product.sellerId}
            categorySlug={product.category?.slug}
            compact
          />
        </div>

        {/* Availability / MOQ & Delivery Summary */}
        <div className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 mb-3 font-medium">
          <span className={b2c && !outOfStock ? "text-emerald-600 dark:text-emerald-400 font-semibold" : "text-slate-600 dark:text-slate-400 font-semibold"}>
            {b2c
              ? outOfStock
                ? "Temporarily unavailable"
                : product.deliveryEstimateDays
                ? `Est. ${product.deliveryEstimateDays}d delivery`
                : "Standard delivery"
              : "B2B Wholesale"}
          </span>
          <span>•</span>
          <span className="truncate">
            {b2c
              ? outOfStock
                ? "Out of Stock"
                : product.stock != null && product.stock <= 5
                ? `Only ${product.stock} left`
                : "In Stock"
              : `MOQ: ${product.moq || 1} units`}
          </span>
        </div>
      </div>

      {/* Primary Action Footer */}
      <div>
        {b2c ? (
          <div className="flex items-center gap-1.5">
            <button
              onClick={quickAddToCart}
              disabled={!hasVariants && outOfStock}
              title={hasVariants ? t("product.select_options") : t("product.add_to_cart")}
              className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors duration-150 ${
                outOfStock
                  ? "bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-not-allowed"
                  : justAdded
                  ? "bg-emerald-600 text-white"
                  : "bg-[#F97316] hover:bg-[#EA580C] text-white"
              }`}
            >
              <ShoppingCart size={14} />
              <span>
                {hasVariants
                  ? t("product.select_options")
                  : justAdded
                  ? t("product.added_view_cart")
                  : "Add to Cart"}
              </span>
            </button>
            {showDualQuote && (
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setShowInquiry(true);
                  trackRecommendationEvent(product.id, "INQUIRY");
                  trackAiEvent({ type: "INQUIRY", productId: product.id });
                }}
                title="Request bulk / custom quote from seller"
                className="py-2 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-brand-blue text-slate-800 dark:text-slate-100 text-xs font-semibold inline-flex items-center gap-1 shrink-0 transition-colors"
              >
                <MessageCircle size={13} className="text-brand-blue" />
                <span>Quote</span>
              </button>
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (product.seller?.id) {
                setShowInquiry(true);
                trackRecommendationEvent(product.id, "INQUIRY");
                trackAiEvent({ type: "INQUIRY", productId: product.id });
              }
            }}
            title="Get Best Price & Official B2B Quote"
            className="w-full py-2 px-3 rounded-lg bg-[#0F172A] hover:bg-brand-blue dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors duration-150"
          >
            <MessageCircle size={14} />
            <span>Get Best Price / Quote</span>
          </button>
        )}

        {/* Verified Seller Trust Footer */}
        {product.seller && (
          <div className="flex items-center justify-between gap-1.5 mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
            <div className="flex items-center gap-1 truncate min-w-0">
              <ShieldCheck size={13} className="text-brand-blue shrink-0" />
              <span className="truncate font-medium text-slate-600 dark:text-slate-300">{product.seller.companyName}</span>
              {product.seller.city && (
                <span className="hidden sm:inline-flex items-center gap-0.5 text-[10px] text-slate-400 shrink-0">
                  <MapPin size={9} /> {product.seller.city}
                </span>
              )}
              {product.seller.yearsInBusiness != null && product.seller.yearsInBusiness > 0 && (
                <span className="hidden sm:inline text-[10px] text-slate-400 shrink-0">
                  • {product.seller.yearsInBusiness}y
                </span>
              )}
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <TrustBadges seller={product.seller} size="sm" />
              {product.moq && (
                <ResponseRateBadge
                  sellerId={product.seller.id}
                  size="xs"
                  initialData={product.sellerResponseRate}
                />
              )}
            </div>
          </div>
        )}
      </div>
    </div>
    {showInquiry && product.seller?.id && (
      <InquiryModal
        sellerId={product.seller.id}
        productId={product.id}
        productName={product.name}
        onClose={() => setShowInquiry(false)}
      />
    )}
    </>
  );
}
