import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { Plus, Check, ShoppingCart, Sparkles } from "lucide-react";
import { Product } from "../types";
import { api } from "../api/client";
import { useCartStore } from "../store/cartStore";
import { effectivePrice } from "../utils/pricing";
import { getProductImageUrl, handleProductImageError } from "../utils/productImage";

interface FrequentlyBoughtTogetherProps {
  currentProduct: Product;
}

export default function FrequentlyBoughtTogether({ currentProduct }: FrequentlyBoughtTogetherProps) {
  const [bundleItems, setBundleItems] = useState<Product[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([currentProduct.id]);
  const [addedAll, setAddedAll] = useState(false);
  const addToCart = useCartStore((state) => state.add);

  useEffect(() => {
    // Prefer linked ecosystem bundle components / compatible spares / accessories; fall back to same category
    let active = true;
    async function loadSuggested() {
      try {
        const ecoRes = await api.get<{
          bundleComponents?: Array<{ relatedProduct?: Product }>;
          compatibleSpares?: Array<{ relatedProduct?: Product }>;
          accessories?: Array<{ relatedProduct?: Product }>;
        }>(`/commerce/products/${currentProduct.id}/ecosystem`);
        if (!active) return;
        const ecoItems = [
          ...(ecoRes.data?.bundleComponents || []).map((b) => b.relatedProduct),
          ...(ecoRes.data?.compatibleSpares || []).map((s) => s.relatedProduct),
          ...(ecoRes.data?.accessories || []).map((a) => a.relatedProduct),
        ].filter((p): p is Product => Boolean(p && p.id !== currentProduct.id && effectivePrice(p) > 0));
        if (ecoItems.length > 0) {
          const picked = ecoItems.slice(0, 3);
          setBundleItems(picked);
          setSelectedIds([currentProduct.id, ...picked.map((p) => p.id)]);
          return;
        }
      } catch {
        // Fallback below
      }
      if (!currentProduct.categoryId) return;
      api
        .get<Product[] | { products?: Product[]; items?: Product[] }>(
          `/products?category=${currentProduct.category?.slug || ""}&hasImage=1&limit=8`
        )
        .then((res) => {
          if (!active) return;
          const list = Array.isArray(res.data)
            ? res.data
            : res.data?.items || res.data?.products || [];
          const others = list
            .filter((p) => p.id !== currentProduct.id && effectivePrice(p) > 0)
            .slice(0, 2);
          setBundleItems(others);
          setSelectedIds([currentProduct.id, ...others.map((p) => p.id)]);
        })
        .catch(() => undefined);
    }
    loadSuggested();
    return () => {
      active = false;
    };
  }, [currentProduct.id, currentProduct.categoryId, currentProduct.category?.slug]);

  if (bundleItems.length === 0) return null;

  const allItems = [currentProduct, ...bundleItems];
  const activeItems = allItems.filter((item) => selectedIds.includes(item.id));

  // Accurate itemized total matching checkout
  const finalTotal = activeItems.reduce((acc, item) => acc + effectivePrice(item), 0);

  function toggleItem(id: string) {
    if (id === currentProduct.id) return; // Main product cannot be deselected
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]));
  }

  function handleAddBundle() {
    activeItems.forEach((item) => {
      addToCart(item, 1);
    });
    setAddedAll(true);
    setTimeout(() => setAddedAll(false), 2500);
  }

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm my-8">
      <div className="flex items-center gap-2 mb-4">
        <Sparkles size={18} className="text-amber-500" />
        <h3 className="font-bold text-lg text-slate-900 dark:text-white">Frequently Bought Together</h3>
        <span className="text-xs bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300 font-bold px-2 py-0.5 rounded-full">
          Amazon-Style Bundle
        </span>
      </div>

      {/* Visual Product Thumbnails Joined by Plus Signs */}
      <div className="flex flex-col lg:flex-row lg:items-center gap-6">
        <div className="flex items-center gap-2 overflow-x-auto pb-2">
          {allItems.map((item, idx) => {
            const isSelected = selectedIds.includes(item.id);
            return (
              <div key={item.id} className="flex items-center gap-2 shrink-0">
                <Link
                  to={`/products/${item.id}`}
                  className={`relative w-24 h-24 rounded-xl border-2 p-1 bg-slate-50 dark:bg-slate-800 flex items-center justify-center transition-all ${
                    isSelected ? "border-amber-400 shadow-sm" : "border-slate-200 dark:border-slate-700 opacity-50"
                  }`}
                >
                  <img
                    src={item.images?.[0] || getProductImageUrl(item, 0)}
                    alt={item.name}
                    onError={(e) => handleProductImageError(e, item.category?.name, item.name)}
                    className="w-full h-full object-contain rounded-lg"
                  />
                  {isSelected && (
                    <div className="absolute top-1 right-1 w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center text-[10px]">
                      <Check size={12} strokeWidth={3} />
                    </div>
                  )}
                </Link>

                {idx < allItems.length - 1 && (
                  <div className="w-6 h-6 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center shrink-0">
                    <Plus size={14} />
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Pricing Summary & 1-Click Bundle CTA */}
        <div className="lg:border-l lg:border-slate-200 dark:lg:border-slate-700 lg:pl-6 shrink-0 flex flex-col justify-center">
          <div className="mb-2">
            <span className="text-xs text-slate-500 dark:text-slate-400">Total Price for {activeItems.length} items:</span>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-extrabold text-slate-900 dark:text-white">
                ₹{finalTotal.toLocaleString("en-IN")}
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 font-medium mt-0.5">
              Itemized total for {activeItems.length} item{activeItems.length > 1 ? "s" : ""}
            </p>
          </div>

          <button
            onClick={handleAddBundle}
            disabled={activeItems.length === 0}
            className={`inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl font-bold text-sm shadow-sm transition-all duration-200 ${
              addedAll
                ? "bg-emerald-600 text-white"
                : "bg-[#FFD814] hover:bg-[#F7CA00] text-slate-900 border border-[#FCD200]"
            }`}
          >
            <ShoppingCart size={16} />
            {addedAll ? "Added to Cart!" : `Add all ${activeItems.length} to Cart`}
          </button>
        </div>
      </div>

      {/* Item Checkbox List */}
      <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2">
        {allItems.map((item) => {
          const isSelected = selectedIds.includes(item.id);
          const isMain = item.id === currentProduct.id;
          return (
            <label
              key={item.id}
              className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none hover:text-slate-900 dark:hover:text-white"
            >
              <input
                type="checkbox"
                checked={isSelected}
                disabled={isMain}
                onChange={() => toggleItem(item.id)}
                className="mt-0.5 rounded text-amber-500 focus:ring-amber-400 w-4 h-4 border-slate-300"
              />
              <span className="leading-snug">
                {isMain && <strong className="text-brand-blue dark:text-blue-400">[This item] </strong>}
                {item.name} — <strong className="text-slate-900 dark:text-white">₹{effectivePrice(item).toLocaleString("en-IN")}</strong>
              </span>
            </label>
          );
        })}
      </div>
    </div>
  );
}
