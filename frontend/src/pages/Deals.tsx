import { useEffect, useState } from "react";
import { Flame } from "lucide-react";
import { api } from "../api/client";
import { Product } from "../types";
import DealCard from "../components/DealCard";
import { useSelectedCity } from "../components/LocationSelector";
import { useSeo } from "../utils/useSeo";

// Amazon-parity Phase 3: Deals page. Own route (/deals — see App.tsx),
// backed by GET /api/products/deals (products flagged isDeal, not yet
// expired). Reuses the same city-scoping the rest of the catalog uses so
// a buyer browsing a specific city still only sees relevant sellers' deals.
export default function Deals() {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [sort, setSort] = useState("");
  const selectedCity = useSelectedCity();
  useSeo({
    title: "Today's Industrial & B2C Deals — BharathMart",
    description: "Limited-time verified supplier deals, machinery discounts, and factory-direct pricing across India on BharathMart.",
  });

  useEffect(() => {
    setLoading(true);
    const params: Record<string, string> = {};
    if (sort) params.sort = sort;
    if (selectedCity && selectedCity !== "All India") params.city = selectedCity;
    api
      .get("/products/deals", { params })
      .then((res) => setProducts(res.data))
      .catch(() => setProducts([]))
      .finally(() => setLoading(false));
  }, [sort, selectedCity]);

  return (
    <div className="max-w-7xl mx-auto px-4 py-8">
      <div className="flex items-center justify-between flex-wrap gap-2 mb-1">
        <h1 className="font-bold text-xl flex items-center gap-2">
          <Flame size={22} className="text-brand-red" />
          Today's Deals
        </h1>
        <select value={sort} onChange={(e) => setSort(e.target.value)} className="input-glass rounded-lg text-sm w-auto">
          <option value="">Ending soonest</option>
          <option value="price_asc">Price: Low to High</option>
          <option value="price_desc">Price: High to Low</option>
        </select>
      </div>
      <p className="text-sm text-gray-500 dark:text-dark-textMuted mb-6">
        {loading ? "Loading deals…" : `${products.length} active deals`}
      </p>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
        {products.map((p) => (
          <DealCard key={p.id} product={p} />
        ))}
        {!loading && products.length === 0 && (
          <p className="text-sm text-gray-400 col-span-full">No active deals right now — check back soon.</p>
        )}
      </div>
    </div>
  );
}
