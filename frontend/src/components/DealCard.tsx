import { Link } from "react-router-dom";
import { useEffect, useState } from "react";
import { Package, Clock, ShoppingCart, Crown } from "lucide-react";
import { Product } from "../types";
import { useCartStore } from "../store/cartStore";
import { priceLabel, discountPercent, inStock, defaultVariant } from "../utils/pricing";
import { trackRecommendationEvent } from "../utils/recommendationEvents";
import { trackAiEvent } from "../utils/aiSearch";

// Formats the time remaining until a deal's expiry as a short countdown
// string ("2d 4h left", "45m left") — coarse on purpose (day/hour or
// hour/minute, never seconds) since this re-renders on a slow interval,
// not every tick.
function timeLeftLabel(expiresAt: string): string {
  const diffMs = new Date(expiresAt).getTime() - Date.now();
  if (diffMs <= 0) return "Deal ended";
  const totalMinutes = Math.floor(diffMs / 60000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days}d ${hours}h left`;
  if (hours > 0) return `${hours}h ${minutes}m left`;
  return `${minutes}m left`;
}

// Amazon-parity Phase 3: card for the /deals page and the homepage "Deals"
// section. Deliberately its own component rather than reusing
// ProductCard — the layout is built around the discount + countdown
// rather than wishlist/compare, which don't apply to a deal rail.
export default function DealCard({ product }: { product: Product }) {
  const addToCart = useCartStore((state) => state.add);
  const [justAdded, setJustAdded] = useState(false);
  const [, forceTick] = useState(0);
  const discount = discountPercent(product);
  const outOfStock = !inStock(product);
  const hasVariants = (product.variants?.length ?? 0) > 0;

  // Re-render once a minute so the countdown label doesn't go stale on a
  // deal card left open in a background tab.
  useEffect(() => {
    if (!product.dealExpiresAt) return;
    const interval = setInterval(() => forceTick((n) => n + 1), 60_000);
    return () => clearInterval(interval);
  }, [product.dealExpiresAt]);

  function quickAddToCart(e: React.MouseEvent) {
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

  return (
    <Link to={`/products/${product.id}`} className="card block p-4 group relative">
      <div className="absolute top-3 left-3 flex flex-col gap-1 z-10">
        {product.earlyAccess && (
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-brand-blue text-white shadow-glass-sm">
            <Crown size={10} /> Prime early access
          </span>
        )}
        {discount != null && (
          <span className="inline-flex items-center text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-hot-gradient text-white shadow-glass-sm">
            {discount}% off
          </span>
        )}
        {product.dealExpiresAt && (
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-black/70 text-white shadow-glass-sm">
            <Clock size={10} /> {timeLeftLabel(product.dealExpiresAt)}
          </span>
        )}
      </div>

      <div className="aspect-square bg-white/50 backdrop-blur-sm border border-white/40 rounded-xl mb-3 flex items-center justify-center text-gray-300 overflow-hidden relative">
        {product.images && product.images.length > 0 ? (
          <img src={product.images[0]} alt={product.name} className="w-full h-full object-cover" />
        ) : (
          <Package size={40} />
        )}
        <button
          onClick={quickAddToCart}
          disabled={!hasVariants && outOfStock}
          title={hasVariants ? "Select options" : "Add to cart"}
          className={`absolute bottom-2 right-2 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full
            bg-white/80 backdrop-blur-md border border-white/60 ring-1 ring-white/40
            shadow-[0_4px_14px_rgba(31,36,48,0.14)] text-xs font-semibold
            transition-all duration-200 hover:-translate-y-0.5
            opacity-100 sm:opacity-0 sm:group-hover:opacity-100 disabled:opacity-40 disabled:cursor-not-allowed
            ${justAdded ? "bg-brand-blue/90 text-white border-brand-blue/40" : "text-brand-blue"}`}
        >
          <ShoppingCart size={13} />
          {hasVariants ? "Select options" : justAdded ? "Added ✓" : "Add"}
        </button>
      </div>

      <h3 className="font-semibold text-sm leading-snug line-clamp-2 group-hover:text-brand-blue">
        {product.name}
      </h3>
      <div className="flex items-baseline gap-1.5 mt-1 flex-wrap">
        <p className="text-brand-blue font-bold">{priceLabel(product)}</p>
        {discount != null && product.compareAtPrice != null && (
          <p className="text-xs text-gray-400 line-through">₹{product.compareAtPrice.toLocaleString("en-IN")}</p>
        )}
      </div>
      {outOfStock && <p className="text-xs text-brand-red font-medium">Out of stock</p>}
      {/* Deployment-readiness gap-analysis item: deal-card urgency UI.
          Deliberately just "Only X left" from real current stock — NOT a
          fabricated "80% claimed" bar, since Product has no
          dealInitialStock/baseline field to compute a genuine claimed
          percentage from. Inventing one from nothing would be exactly the
          kind of manufactured urgency that erodes trust once a buyer
          notices the number never changes. */}
      {!outOfStock && product.stock != null && product.stock <= 10 && (
        <p className="text-xs text-brand-yellow font-semibold mt-0.5">Only {product.stock} left</p>
      )}
      {product.seller && <p className="text-xs text-gray-500 dark:text-dark-textMuted mt-2 truncate">{product.seller.companyName}</p>}
    </Link>
  );
}
