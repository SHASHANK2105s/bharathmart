import { Link } from "react-router-dom";
import { useEffect, useState } from "react";
import { Package, ShieldCheck, Heart, GitCompare, Star, TrendingUp, Sparkles, ShoppingCart, MessageCircle } from "lucide-react";
import { Product } from "../types";
import { useAuthStore } from "../store/authStore";
import { useCompareStore, MAX_COMPARE_ITEMS } from "../store/compareStore";
import { useWishlistStore } from "../store/wishlistStore";
import { useCartStore } from "../store/cartStore";
import { isB2C, priceLabel, inStock, discountPercent, defaultVariant } from "../utils/pricing";
import { isNewProduct } from "../utils/productBadges";
import { useReviewSummary } from "../utils/reviewSummaryBatcher";
import TrustBadges from "./TrustBadges";
import ResponseRateBadge from "./ResponseRateBadge";
import { useTranslation } from "react-i18next";
import { trackRecommendationEvent } from "../utils/recommendationEvents";
import { trackAiEvent } from "../utils/aiSearch";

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
  const { t } = useTranslation();
  const { add: addCompare, remove: removeCompare, has: hasCompare } = useCompareStore();
  const wishlist = useWishlistStore();
  const addToCart = useCartStore((state) => state.add);
  const [savePending, setSavePending] = useState(false);
  const [justAdded, setJustAdded] = useState(false);
  const inCompare = hasCompare(product.id);
  const saved = wishlist.has(product.id);
  const b2c = isB2C(product);
  const outOfStock = b2c && !inStock(product);
  const hasVariants = (product.variants?.length ?? 0) > 0;
  const reviewSummary = useReviewSummary(product.id);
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
    if (!user || user.role !== "BUYER" || savePending) return;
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

  return (
    <Link
      to={`/products/${product.id}`}
      className="group relative bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl p-3 sm:p-3.5 hover:shadow-xl hover:border-blue-400 dark:hover:border-blue-600 transition-all duration-300 flex flex-col justify-between block"
    >
      {/* Action controls (Wishlist & Compare) */}
      <div className="absolute top-2.5 right-2.5 flex flex-col gap-1.5 z-10">
        {user?.role === "BUYER" && (
          <button
            onClick={toggleWishlist}
            title={saved ? "Remove from wishlist" : "Save to wishlist"}
            className={`w-7 h-7 rounded-full bg-white/90 dark:bg-slate-800/90 backdrop-blur-sm shadow-sm border border-slate-200 dark:border-slate-700 flex items-center justify-center transition-transform hover:scale-110 ${
              saved ? "text-[#ff4343]" : "text-slate-400 hover:text-[#ff4343]"
            }`}
          >
            <Heart size={14} fill={saved ? "currentColor" : "none"} />
          </button>
        )}
        <button
          onClick={toggleCompare}
          disabled={!inCompare && useCompareStore.getState().items.length >= MAX_COMPARE_ITEMS}
          title={inCompare ? "Remove from compare" : "Add to compare"}
          className={`w-7 h-7 rounded-full bg-white/90 dark:bg-slate-800/90 backdrop-blur-sm shadow-sm border border-slate-200 dark:border-slate-700 flex items-center justify-center transition-transform hover:scale-110 ${
            inCompare ? "bg-[#2874f0] text-white border-[#2874f0]" : "text-slate-400 hover:text-[#2874f0]"
          }`}
        >
          <GitCompare size={14} />
        </button>
      </div>

      {/* Flipkart-Style Promotional Tags */}
      <div className="absolute top-2.5 left-2.5 flex flex-col gap-1 z-10 pointer-events-none">
        {discount != null && discount > 0 && (
          <span className="inline-flex items-center text-[10px] font-bold px-1.5 py-0.5 rounded-sm bg-[#388e3c] text-white shadow-xs uppercase tracking-wider">
            {discount}% OFF
          </span>
        )}
        {bestseller && (
          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-sm bg-[#ff9f00] text-white shadow-xs uppercase tracking-wider">
            <TrendingUp size={10} /> {t("product.bestseller")}
          </span>
        )}
        {!bestseller && isNew && (
          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-sm bg-[#2874f0] text-white shadow-xs uppercase tracking-wider">
            <Sparkles size={10} /> {t("product.new")}
          </span>
        )}
        {product.isSponsored && (
          <span className="inline-flex items-center text-[9px] font-semibold px-1.5 py-0.5 rounded-sm bg-slate-700/80 text-white shadow-xs">
            Ad
          </span>
        )}
      </div>

      <div>
        {/* Product Image Frame */}
        <div className="relative aspect-square w-full bg-slate-50/70 dark:bg-slate-800/40 rounded-lg overflow-hidden flex items-center justify-center p-3 mb-2.5 border border-slate-100 dark:border-slate-800/80">
          {product.images && product.images.length > 0 ? (
            <img
              src={product.images[0]}
              alt={product.name}
              className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300 ease-out"
              loading="lazy"
            />
          ) : (
            <Package size={44} className="text-slate-300 dark:text-slate-600" />
          )}
        </div>

        {/* Product Title */}
        <h3
          className="font-medium text-xs sm:text-sm text-slate-800 dark:text-slate-100 group-hover:text-[#2874f0] transition-colors leading-snug line-clamp-2 h-9 mb-1"
          title={product.name}
        >
          {product.name}
        </h3>

        {/* Rating Pill + Verified Assurance Badge */}
        <div className="flex items-center gap-1.5 mb-1.5 flex-wrap">
          {(reviewSummary?.average != null || (product.seller?.rating ?? 0) > 0) ? (
            <>
              <span className="inline-flex items-center gap-0.5 bg-[#388e3c] text-white text-[11px] font-bold px-1.5 py-0.5 rounded-sm shadow-xs leading-none">
                <span>
                  {reviewSummary?.average != null
                    ? reviewSummary.average.toFixed(1)
                    : product.seller!.rating.toFixed(1)}
                </span>
                <Star size={9} fill="white" className="text-white shrink-0" />
              </span>
              {reviewSummary?.count != null && reviewSummary.count > 0 && (
                <span className="text-xs text-slate-400 font-medium">
                  ({reviewSummary.count.toLocaleString("en-IN")})
                </span>
              )}
            </>
          ) : (
            <span className="text-[11px] text-slate-400 font-medium">New Listing</span>
          )}
          {product.seller?.verificationStatus === "VERIFIED" && (
            <span className="inline-flex items-center gap-0.5 text-[10px] font-black italic bg-[#eef4ff] text-[#2874f0] dark:bg-blue-950/70 dark:text-blue-300 px-1.5 py-0.5 rounded border border-blue-200/70 dark:border-blue-800 shadow-xs">
              B-Assured<span className="text-amber-500 font-bold not-italic ml-0.5">✓</span>
            </span>
          )}
        </div>

        {/* Flipkart Price Block (Bold Price, Strikethrough MRP, Bold Green % Off) */}
        <div className="flex items-baseline gap-2 mb-1 flex-wrap">
          <span className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
            {priceLabel(product, t)}
          </span>
          {discount != null && product.compareAtPrice != null && (
            <>
              <span className="text-xs text-slate-400 line-through">
                ₹{product.compareAtPrice.toLocaleString("en-IN")}
              </span>
              <span className="text-xs font-bold text-[#388e3c]">{discount}% off</span>
            </>
          )}
        </div>

        {/* Flipkart Free Delivery & Stock Tag */}
        <div className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400 mb-2 font-medium">
          <span className="text-[#388e3c] font-bold">Free delivery</span>
          <span>•</span>
          <span className="truncate">
            {b2c
              ? outOfStock
                ? "Out of Stock"
                : product.stock != null && product.stock <= 5
                ? `Only ${product.stock} left!`
                : "Ready to Dispatch"
              : `MOQ: ${product.moq || 1} units`}
          </span>
        </div>

        {/* Key Engineering / Technical Spec Tags */}
        {product.specs &&
          (product.specs["Operating Speed"] || product.specs["Capacity Range"] || product.specs["Material Grade"]) && (
            <div className="flex flex-wrap gap-1 mb-2">
              {product.specs["Operating Speed"] && (
                <span className="text-[10px] font-mono font-medium bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300 px-1.5 py-0.5 rounded border border-blue-200 dark:border-blue-800">
                  ⚡ {product.specs["Operating Speed"]}
                </span>
              )}
              {product.specs["Material Grade"] && (
                <span className="text-[10px] font-mono bg-slate-50 text-slate-700 dark:bg-slate-800 dark:text-slate-300 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700">
                  🛡️ {product.specs["Material Grade"].includes("316") ? "SS316" : "SS304"}
                </span>
              )}
            </div>
          )}
      </div>

      {/* Flipkart CTA Actions Footer */}
      <div>
        {b2c ? (
          <button
            onClick={quickAddToCart}
            disabled={!hasVariants && outOfStock}
            title={hasVariants ? t("product.select_options") : t("product.add_to_cart")}
            className={`w-full py-2 px-3 rounded-md text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-sm transition-all duration-200 ${
              outOfStock
                ? "bg-slate-200 dark:bg-slate-800 text-slate-400 cursor-not-allowed"
                : justAdded
                ? "bg-[#388e3c] text-white"
                : "bg-[#ff9f00] hover:bg-[#f39700] text-white active:scale-[0.98]"
            }`}
          >
            <ShoppingCart size={13} fill="currentColor" />
            <span>
              {hasVariants
                ? t("product.select_options")
                : justAdded
                ? t("product.added_view_cart")
                : "Add to Cart"}
            </span>
          </button>
        ) : (
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              const phone = "919843236055";
              const text = encodeURIComponent(
                `Hello Technopac/BharathMart, I am interested in ${product.name} (ID: #${product.id.slice(-6)}). Please send official quotation & technical specifications.`
              );
              window.open(`https://wa.me/${phone}?text=${text}`, "_blank");
            }}
            title="Instant WhatsApp Sourcing Quotation"
            className="w-full py-2 px-3 rounded-md bg-[#25D366] hover:bg-[#20ba59] text-white text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-sm transition-all duration-200 active:scale-[0.98]"
          >
            <MessageCircle size={13} fill="currentColor" />
            <span>WhatsApp Quote</span>
          </button>
        )}

        {/* Verified Seller Trust Footer */}
        {product.seller && (
          <div className="flex items-center justify-between gap-1 mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
            <div className="flex items-center gap-1 truncate">
              <ShieldCheck size={13} className="text-[#2874f0] shrink-0" />
              <span className="truncate">{product.seller.companyName}</span>
            </div>
            {product.moq && <ResponseRateBadge sellerId={product.seller.id} size="xs" />}
          </div>
        )}
      </div>
    </Link>
  );
}
