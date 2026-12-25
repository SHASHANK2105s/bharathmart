import { Link } from "react-router-dom";
import { useEffect, useState } from "react";
import { Package, Clock, ShoppingCart, Crown } from "lucide-react";
import { Product } from "../types";
import { useCartStore } from "../store/cartStore";
import { priceLabel, discountPercent, inStock, defaultVariant } from "../utils/pricing";
import { trackRecommendationEvent } from "../utils/recommendationEvents";
import { trackAiEvent } from "../utils/aiSearch";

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

export default function DealCard({ product }: { product: Product }) {
  const addToCart = useCartStore((state) => state.add);
  const [justAdded, setJustAdded] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const [, forceTick] = useState(0);
  const discount = discountPercent(product);
  const outOfStock = !inStock(product);
  const hasVariants = (product.variants?.length ?? 0) > 0;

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
    <div
      className="group relative bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl p-3.5 hover:shadow-md hover:border-brand-blue/50 transition-all duration-200 flex flex-col justify-between"
    >
      <div className="absolute top-3 left-3 flex flex-col gap-1 z-10 pointer-events-none">
        {product.earlyAccess && (
          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-brand-blue text-white shadow-xs">
            <Crown size={10} /> Prime early access
          </span>
        )}
        {discount != null && (
          <span className="inline-flex items-center text-[10px] font-bold px-2 py-0.5 rounded-md bg-red-600 text-white shadow-xs">
            {discount}% OFF
          </span>
        )}
        {product.dealExpiresAt && (
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-md bg-slate-900/85 text-white shadow-xs">
            <Clock size={10} /> {timeLeftLabel(product.dealExpiresAt)}
          </span>
        )}
      </div>

      <div>
        <Link to={`/products/${product.id}`} className="block">
          <div className="relative aspect-[4/3] w-full bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 rounded-lg mb-3 flex items-center justify-center p-3 overflow-hidden">
            {product.images && product.images.length > 0 && !imgFailed ? (
              <img
                src={product.images[0]}
                alt={product.name}
                onError={() => setImgFailed(true)}
                loading="lazy"
                className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300"
              />
            ) : (
              <Package size={40} className="text-slate-300 dark:text-slate-600" />
            )}
          </div>

          <h3 className="font-semibold text-sm text-slate-900 dark:text-white leading-snug line-clamp-2 min-h-[2.5rem] group-hover:text-brand-blue transition-colors">
            {product.name}
          </h3>
        </Link>

        <div className="flex items-baseline gap-2 mt-1.5 flex-wrap">
          <p className="text-base sm:text-lg text-slate-900 dark:text-white font-bold tabular-nums">
            {priceLabel(product)}
          </p>
          {discount != null && product.compareAtPrice != null && (
            <p className="text-xs text-slate-400 line-through tabular-nums">
              ₹{product.compareAtPrice.toLocaleString("en-IN")}
            </p>
          )}
        </div>

        {outOfStock && <p className="text-xs text-red-600 dark:text-red-400 font-semibold mt-1">Out of stock</p>}
        {!outOfStock && product.stock != null && product.stock <= 10 && (
          <p className="text-xs text-amber-700 dark:text-amber-400 font-semibold mt-1">Only {product.stock} left</p>
        )}
      </div>

      <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
        <button
          type="button"
          onClick={quickAddToCart}
          disabled={!hasVariants && outOfStock}
          className={`w-full py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
            outOfStock
              ? "bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-not-allowed"
              : justAdded
              ? "bg-emerald-600 text-white"
              : "bg-[#F97316] hover:bg-[#EA580C] text-white"
          }`}
        >
          <ShoppingCart size={14} />
          {hasVariants ? "Select options" : justAdded ? "Added ✓" : "Add to Cart"}
        </button>
        {product.seller && (
          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            {product.seller.companyName}
          </p>
        )}
      </div>
    </div>
  );
}
