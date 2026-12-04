import { useState, useEffect } from "react";
import { Plus, Check, ShoppingCart, Sparkles } from "lucide-react";
import { Product } from "../types";
import { api } from "../api/client";
import { useCartStore } from "../store/cartStore";
import { effectivePrice } from "../utils/pricing";

interface FrequentlyBoughtTogetherProps {
  currentProduct: Product;
}

export default function FrequentlyBoughtTogether({ currentProduct }: FrequentlyBoughtTogetherProps) {
  const [bundleItems, setBundleItems] = useState<Product[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([currentProduct.id]);
  const [addedAll, setAddedAll] = useState(false);
  const addToCart = useCartStore((state) => state.add);

  useEffect(() => {
    // Fetch 2 complementary products from the same category or related items
    if (!currentProduct.categoryId) return;
    api
      .get<{ products: Product[] }>(`/products?categoryId=${currentProduct.categoryId}&limit=6`)
      .then((res) => {
        const others = (res.data.products || []).filter((p) => p.id !== currentProduct.id).slice(0, 2);
        setBundleItems(others);
        setSelectedIds([currentProduct.id, ...others.map((p) => p.id)]);
      })
      .catch(() => undefined);
  }, [currentProduct.id, currentProduct.categoryId]);

  if (bundleItems.length === 0) return null;

  const allItems = [currentProduct, ...bundleItems];
  const activeItems = allItems.filter((item) => selectedIds.includes(item.id));

  // Compute total price and combo discount (5% bundle discount)
  const baseTotal = activeItems.reduce((acc, item) => acc + effectivePrice(item), 0);
  const bundleDiscount = activeItems.length > 1 ? Math.round(baseTotal * 0.06) : 0;
  const finalTotal = baseTotal - bundleDiscount;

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
    <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm my-8">
      <div className="flex items-center gap-2 mb-4">
        <Sparkles size={18} className="text-amber-500" />
        <h3 className="font-bold text-lg text-gray-900">Frequently Bought Together</h3>
        <span className="text-xs bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded-full">
          Save 6% Combo
        </span>
      </div>

      {/* Visual Product Thumbnails Joined by Plus Signs */}
      <div className="flex flex-col lg:flex-row lg:items-center gap-6">
        <div className="flex items-center gap-2 overflow-x-auto pb-2">
          {allItems.map((item, idx) => {
            const isSelected = selectedIds.includes(item.id);
            return (
              <div key={item.id} className="flex items-center gap-2 shrink-0">
                <div
                  className={`relative w-24 h-24 rounded-xl border-2 p-1 bg-gray-50 flex items-center justify-center transition-all ${
                    isSelected ? "border-amber-400 shadow-sm" : "border-gray-200 opacity-50"
                  }`}
                >
                  <img
                    src={item.images?.[0] || "/placeholder.png"}
                    alt={item.name}
                    className="w-full h-full object-contain rounded-lg"
                  />
                  {isSelected && (
                    <div className="absolute top-1 right-1 w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center text-[10px]">
                      <Check size={12} strokeWidth={3} />
                    </div>
                  )}
                </div>

                {idx < allItems.length - 1 && (
                  <div className="w-6 h-6 rounded-full bg-gray-100 text-gray-500 flex items-center justify-center shrink-0">
                    <Plus size={14} />
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Pricing Summary & 1-Click Bundle CTA */}
        <div className="lg:border-l lg:border-gray-200 lg:pl-6 shrink-0 flex flex-col justify-center">
          <div className="mb-2">
            <span className="text-xs text-gray-500">Total Price for {activeItems.length} items:</span>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-extrabold text-gray-900">
                ₹{finalTotal.toLocaleString("en-IN")}
              </span>
              {bundleDiscount > 0 && (
                <span className="text-sm text-gray-400 line-through">
                  ₹{baseTotal.toLocaleString("en-IN")}
                </span>
              )}
            </div>
            {bundleDiscount > 0 && (
              <p className="text-xs font-semibold text-emerald-600">
                You save ₹{bundleDiscount.toLocaleString("en-IN")} with this combo
              </p>
            )}
          </div>

          <button
            onClick={handleAddBundle}
            disabled={activeItems.length === 0}
            className={`inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl font-bold text-sm shadow-sm transition-all duration-200 ${
              addedAll
                ? "bg-emerald-600 text-white"
                : "bg-[#FFD814] hover:bg-[#F7CA00] text-gray-900 border border-[#FCD200]"
            }`}
          >
            <ShoppingCart size={16} />
            {addedAll ? "Added to Cart!" : `Add all ${activeItems.length} to Cart`}
          </button>
        </div>
      </div>

      {/* Item Checkbox List */}
      <div className="mt-4 pt-4 border-t border-gray-100 space-y-2">
        {allItems.map((item) => {
          const isSelected = selectedIds.includes(item.id);
          const isMain = item.id === currentProduct.id;
          return (
            <label
              key={item.id}
              className="flex items-start gap-2.5 text-xs text-gray-700 cursor-pointer select-none hover:text-gray-900"
            >
              <input
                type="checkbox"
                checked={isSelected}
                disabled={isMain}
                onChange={() => toggleItem(item.id)}
                className="mt-0.5 rounded text-amber-500 focus:ring-amber-400 w-4 h-4 border-gray-300"
              />
              <span className="leading-snug">
                {isMain && <strong className="text-brand-blue">[This item] </strong>}
                {item.name} — <strong className="text-gray-900">₹{effectivePrice(item).toLocaleString("en-IN")}</strong>
              </span>
            </label>
          );
        })}
      </div>
    </div>
  );
}
