import { Link } from "react-router-dom";
import { useEffect, useState } from "react";
import { Package, ShieldCheck, Heart, GitCompare } from "lucide-react";
import { Product } from "../types";
import { useAuthStore } from "../store/authStore";
import { useCompareStore, MAX_COMPARE_ITEMS } from "../store/compareStore";
import { useWishlistStore } from "../store/wishlistStore";

export default function ProductCard({ product }: { product: Product }) {
  const { user } = useAuthStore();
  const { add: addCompare, remove: removeCompare, has: hasCompare } = useCompareStore();
  const wishlist = useWishlistStore();
  const [savePending, setSavePending] = useState(false);
  const inCompare = hasCompare(product.id);
  const saved = wishlist.has(product.id);

  useEffect(() => {
    if (user?.role === "BUYER") wishlist.load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.role]);

  const priceLabel =
    product.priceMin && product.priceMax
      ? `₹${product.priceMin} – ₹${product.priceMax}`
      : product.priceMin
      ? `From ₹${product.priceMin}`
      : "Price on request";

  async function toggleWishlist(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (!user || user.role !== "BUYER" || savePending) return;
    setSavePending(true);
    try {
      if (saved) await wishlist.remove(product.id);
      else await wishlist.add(product.id);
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
    <Link to={`/products/${product.id}`} className="card block p-4 group relative">
      <div className="absolute top-3 right-3 flex flex-col gap-1.5 z-10">
        {user?.role === "BUYER" && (
          <button
            onClick={toggleWishlist}
            title={saved ? "Remove from wishlist" : "Save to wishlist"}
            className={`icon-btn-glass ${saved ? "bg-brand-red/90 text-white border-brand-red/40" : "text-gray-400 hover:text-brand-red"}`}
          >
            <Heart size={15} fill={saved ? "currentColor" : "none"} />
          </button>
        )}
        <button
          onClick={toggleCompare}
          disabled={!inCompare && useCompareStore.getState().items.length >= MAX_COMPARE_ITEMS}
          title={inCompare ? "Remove from compare" : "Add to compare"}
          className={`icon-btn-glass ${inCompare ? "bg-brand-blue/90 text-white border-brand-blue/40" : "text-gray-400 hover:text-brand-blue"}`}
        >
          <GitCompare size={15} />
        </button>
      </div>

      <div className="aspect-square bg-white/50 backdrop-blur-sm border border-white/40 rounded-xl mb-3 flex items-center justify-center text-gray-300 overflow-hidden">
        {product.images && product.images.length > 0 ? (
          <img src={product.images[0]} alt={product.name} className="w-full h-full object-cover" />
        ) : (
          <Package size={40} />
        )}
      </div>
      <h3 className="font-semibold text-sm leading-snug line-clamp-2 group-hover:text-brand-blue">
        {product.name}
      </h3>
      <p className="text-brand-blue font-bold mt-1">{priceLabel}</p>
      {product.moq && <p className="text-xs text-gray-500">MOQ: {product.moq} units</p>}
      {product.seller && (
        <div className="flex items-center gap-1 mt-2 text-xs text-gray-500">
          <ShieldCheck size={14} className="text-brand-blue" />
          {product.seller.companyName}
          {product.seller.verificationStatus === "VERIFIED" && (
            <span
              title="Verified Supplier"
              className="ml-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-brand-blue/10 text-brand-blue"
            >
              Verified
            </span>
          )}
        </div>
      )}
    </Link>
  );
}
