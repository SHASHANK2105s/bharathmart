import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import { api } from "../api/client";
import { Product } from "../types";
import { useAuthStore } from "../store/authStore";
import ProductCard from "./ProductCard";

type Props = {
  mode?: "personalized" | "similar";
  productId?: string;
  title?: string;
};

type RecommendedProduct = Product & {
  recommendationScore?: number;
  recommendationReason?: string;
};

export default function AIRecommendations({ mode = "personalized", productId, title }: Props) {
  const [products, setProducts] = useState<RecommendedProduct[]>([]);
  const { user } = useAuthStore();

  useEffect(() => {
    if (mode === "personalized" && !user) {
      setProducts([]);
      return;
    }
    const url = mode === "similar" && productId
      ? `/recommendations/related/${productId}`
      : "/recommendations/for-me";
    api.get(url).then((res) => setProducts(res.data)).catch(() => setProducts([]));
  }, [mode, productId, user]);

  if (!products.length) return null;

  return (
    <section className="mt-10 rounded-2xl border border-gray-100 bg-white/70 p-5 shadow-sm">
      <div className="mb-4 flex items-center gap-2">
        <Sparkles size={18} className="text-amber-500" />
        <div>
          <h2 className="font-display font-bold text-xl">
            {title || (mode === "similar" ? "AI-powered recommendations" : "Recommended for you")}
          </h2>
          <p className="text-xs text-gray-500 dark:text-dark-textMuted">
            {mode === "similar" ? "Similar products based on product details and buying patterns." : "Personalized from your activity, interests and purchase history."}
          </p>
        </div>
      </div>
      <div className="flex gap-4 overflow-x-auto pb-2">
        {products.map((p) => (
          <div key={p.id} className="w-52 shrink-0">
            <ProductCard product={p} />
            {p.recommendationReason && (
              <p className="mt-1 line-clamp-2 text-[11px] text-gray-500 dark:text-dark-textMuted">{p.recommendationReason}</p>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
