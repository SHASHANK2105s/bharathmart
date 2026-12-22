import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Flame } from "lucide-react";
import { api } from "../api/client";
import { Product } from "../types";
import DealCard from "../components/DealCard";
import { useSelectedCity } from "../components/LocationSelector";
import { useSeo } from "../utils/useSeo";
import { CommerceBackground } from "../components/backgrounds/MarketplaceBackgrounds";
import { CardGridSkeleton, EmptyState, PageHeader } from "../components/ui";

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
      .then((res) => setProducts(res.data || []))
      .catch(() => setProducts([]))
      .finally(() => setLoading(false));
  }, [sort, selectedCity]);

  return (
    <CommerceBackground>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <PageHeader
          eyebrow="Verified Time-Limited Pricing"
          title="Today's Marketplace Deals"
          subtitle={loading ? "Loading active deals…" : `${products.length} verified deal${products.length === 1 ? "" : "s"} active now`}
          breadcrumbs={[{ label: "Home", to: "/" }, { label: "Deals" }]}
          actions={
            <select
              aria-label="Sort deals"
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              className="input-glass rounded-lg text-xs sm:text-sm w-auto"
            >
              <option value="">Ending soonest</option>
              <option value="price_asc">Price: Low to High</option>
              <option value="price_desc">Price: High to Low</option>
            </select>
          }
        />

        {loading ? (
          <CardGridSkeleton count={5} colsClass="grid-cols-2 sm:grid-cols-3 lg:grid-cols-5" />
        ) : products.length > 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            {products.map((p) => (
              <DealCard key={p.id} product={p} />
            ))}
          </div>
        ) : (
          <EmptyState
            icon={<Flame size={22} />}
            title="No active flash deals right now"
            description="Check the full verified catalog or request custom bulk B2B quotes from manufacturers."
            action={
              <>
                <Link to="/products" className="px-4 py-2 rounded-lg bg-[#F97316] text-white text-xs font-semibold">
                  Browse All Products
                </Link>
                <Link to="/post-requirement" className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold">
                  Post B2B RFQ
                </Link>
              </>
            }
          />
        )}
      </div>
    </CommerceBackground>
  );
}
