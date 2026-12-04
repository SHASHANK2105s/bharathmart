import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { BellPlus, Check } from "lucide-react";
import { api } from "../api/client";
import { Product } from "../types";
import ProductCard from "../components/ProductCard";
import AIResultsBanner from "../components/AIResultsBanner";
import { useSelectedCity } from "../components/LocationSelector";
import { useAuthStore } from "../store/authStore";
import { aiSearch, trackAiEvent } from "../utils/aiSearch";
import type { SearchIntent } from "../utils/aiSearch";
import { computeBestsellerThresholds } from "../utils/productBadges";
import { TECHNOPAC_PRODUCTS } from "../data/technopacData";

interface Facets {
  brands: { brand: string; count: number }[];
  categories: { id: string; name: string; slug: string; count: number }[];
}

const EMPTY_FACETS: Facets = { brands: [], categories: [] };

export default function SearchResults() {
  const [searchParams] = useSearchParams();
  const q = searchParams.get("q") || "";
  const [products, setProducts] = useState<Product[]>([]);
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [minRating, setMinRating] = useState("");
  const [sort, setSort] = useState("");
  const [mode, setMode] = useState<"" | "B2B" | "B2C">("");
  // Amazon-parity Phase 3: brand (multi-select) + category (single-select,
  // toggle-off-to-clear) facets. Seeded from the URL so a link like
  // /search?q=shoes&brand=Nike (e.g. from SearchAutocomplete) lands with
  // that facet already applied.
  const [selectedBrands, setSelectedBrands] = useState<string[]>(() => {
    const b = searchParams.get("brand");
    return b ? [b] : [];
  });
  const [selectedCategory, setSelectedCategory] = useState(searchParams.get("category") || "");
  const [facets, setFacets] = useState<Facets>(EMPTY_FACETS);
  const [aiIntent, setAiIntent] = useState<SearchIntent | undefined>(undefined);
  const [aiExplanation, setAiExplanation] = useState<string[] | undefined>(undefined);
  const selectedCity = useSelectedCity();
  const bestsellerThresholds = useMemo(() => computeBestsellerThresholds(products), [products]);
  const hasFacetFilter = selectedBrands.length > 0 || !!selectedCategory;
  const { user } = useAuthStore();
  // Trade Alerts (gap-analysis item) — "Save this search" so the buyer
  // gets a notification later when a newly-approved product matches these
  // same filters. Buyer-only; briefly flips to a checkmark on success.
  const [savingSearch, setSavingSearch] = useState(false);
  const [searchSaved, setSearchSaved] = useState(false);

  async function saveThisSearch() {
    setSavingSearch(true);
    setSearchSaved(false);
    try {
      await api.post("/saved-searches", {
        label: q,
        q,
        category: selectedCategory || undefined,
        brand: selectedBrands[0] || undefined,
        minPrice: minPrice ? Number(minPrice) : undefined,
        maxPrice: maxPrice ? Number(maxPrice) : undefined,
        mode: mode || undefined,
        city: selectedCity && selectedCity !== "All India" ? selectedCity : undefined,
      });
      setSearchSaved(true);
      setTimeout(() => setSearchSaved(false), 3000);
    } finally {
      setSavingSearch(false);
    }
  }

  function toggleBrand(brand: string) {
    setSelectedBrands((prev) => (prev.includes(brand) ? prev.filter((b) => b !== brand) : [...prev, brand]));
  }

  function toggleCategory(slug: string) {
    setSelectedCategory((prev) => (prev === slug ? "" : slug));
  }

  useEffect(() => {
    if (!q) {
      setProducts([]);
      setAiIntent(undefined);
      setAiExplanation(undefined);
      return;
    }

    let cancelled = false;

    // Brand/category facets aren't understood by the AI/semantic search
    // service (ai-search microservice) — once either is active, go
    // straight to the plain keyword endpoint below, which does support
    // them, rather than filtering AI results client-side (which would
    // make the on-screen "N products found" count and facet counts
    // disagree with what's actually showing).
    async function plainKeywordSearch() {
      const params: Record<string, string> = { q };
      if (minPrice) params.minPrice = minPrice;
      if (maxPrice) params.maxPrice = maxPrice;
      if (minRating) params.minRating = minRating;
      if (sort) params.sort = sort;
      if (mode) params.mode = mode;
      if (selectedCity && selectedCity !== "All India") params.city = selectedCity;
      if (selectedBrands.length > 0) params.brand = selectedBrands.join(",");
      if (selectedCategory) params.category = selectedCategory;
      try {
        const res = await api.get("/products", { params });
        if (!cancelled) {
          if (res.data && res.data.length > 0) {
            setProducts(res.data);
          } else {
            const kw = q.toLowerCase();
            const localMatches = TECHNOPAC_PRODUCTS.filter(
              (m) =>
                m.name.toLowerCase().includes(kw) ||
                m.tagline.toLowerCase().includes(kw) ||
                m.description.toLowerCase().includes(kw) ||
                m.categoryName.toLowerCase().includes(kw) ||
                m.categorySlug.toLowerCase().includes(kw) ||
                m.applications.some((a) => a.toLowerCase().includes(kw))
            ).map((m) => ({
              id: m.id,
              name: m.name,
              slug: m.id,
              description: m.description,
              price: 500000,
              currency: "INR",
              images: [m.imageUrl],
              stock: 5,
              unit: "Set",
              moq: 1,
              seller: {
                id: "technopac-seller",
                companyName: "Technopac Automation Coimbatore",
                rating: 4.9,
                city: "Coimbatore",
                membershipTier: "PLATINUM" as const,
                trustBadgeTier: "TRUSTSEAL" as const,
              },
              category: {
                id: m.categorySlug,
                name: m.categoryName,
                slug: m.categorySlug,
              },
            } as unknown as Product));
            setProducts(localMatches);
          }
          setAiIntent(undefined);
          setAiExplanation(undefined);
        }
      } catch {
        if (!cancelled) {
          const kw = q.toLowerCase();
          const localMatches = TECHNOPAC_PRODUCTS.filter(
            (m) =>
              m.name.toLowerCase().includes(kw) ||
              m.tagline.toLowerCase().includes(kw) ||
              m.description.toLowerCase().includes(kw) ||
              m.categoryName.toLowerCase().includes(kw) ||
              m.categorySlug.toLowerCase().includes(kw) ||
              m.applications.some((a) => a.toLowerCase().includes(kw))
          ).map((m) => ({
            id: m.id,
            name: m.name,
            slug: m.id,
            description: m.description,
            price: 500000,
            currency: "INR",
            images: [m.imageUrl],
            stock: 5,
            unit: "Set",
            moq: 1,
            seller: {
              id: "technopac-seller",
              companyName: "Technopac Automation Coimbatore",
              rating: 4.9,
              city: "Coimbatore",
              membershipTier: "PLATINUM" as const,
              trustBadgeTier: "TRUSTSEAL" as const,
            },
            category: {
              id: m.categorySlug,
              name: m.categoryName,
              slug: m.categorySlug,
            },
          } as unknown as Product));
          setProducts(localMatches);
          setAiIntent(undefined);
          setAiExplanation(undefined);
        }
      }
    }

    if (hasFacetFilter) {
      plainKeywordSearch();
    } else {
      // AI upgrade package (v3): try natural-language/semantic search first —
      // it understands quantity/budget/location phrased in plain language and
      // still respects the same filters. Falls back to the original keyword
      // search below if the AI search service is unreachable or errors.
      aiSearch({
        q,
        city: selectedCity && selectedCity !== "All India" ? selectedCity : undefined,
        mode: mode || undefined,
        minPrice: minPrice ? Number(minPrice) : undefined,
        maxPrice: maxPrice ? Number(maxPrice) : undefined,
        minRating: minRating ? Number(minRating) : undefined,
      })
        .then((result) => {
          if (cancelled) return;
          setProducts(result.products || []);
          setAiIntent(result.intent);
          setAiExplanation(result.explanation);
          trackAiEvent({ type: "SEARCH", query: q });
        })
        .catch(() => {
          if (!cancelled) plainKeywordSearch();
        });
    }

    return () => {
      cancelled = true;
    };
  }, [q, minPrice, maxPrice, minRating, sort, mode, selectedCity, selectedBrands, selectedCategory, hasFacetFilter]);

  // Facet counts refresh alongside every other filter — each panel shows
  // what's available *given the other active filters*, same as the
  // product fetch above but hitting GET /products/facets instead.
  useEffect(() => {
    if (!q) {
      setFacets(EMPTY_FACETS);
      return;
    }
    let cancelled = false;
    const params: Record<string, string> = { q };
    if (minPrice) params.minPrice = minPrice;
    if (maxPrice) params.maxPrice = maxPrice;
    if (minRating) params.minRating = minRating;
    if (mode) params.mode = mode;
    if (selectedCity && selectedCity !== "All India") params.city = selectedCity;
    if (selectedBrands.length > 0) params.brand = selectedBrands.join(",");
    if (selectedCategory) params.category = selectedCategory;
    api
      .get<Facets>("/products/facets", { params })
      .then((res) => {
        if (!cancelled) setFacets(res.data);
      })
      .catch(() => {
        if (!cancelled) setFacets(EMPTY_FACETS);
      });
    return () => {
      cancelled = true;
    };
  }, [q, minPrice, maxPrice, minRating, mode, selectedCity, selectedBrands, selectedCategory]);

  return (
    <div className="max-w-7xl mx-auto px-4 py-8">
      <div className="flex items-center justify-between flex-wrap gap-2 mb-1">
        <h1 className="font-bold text-xl">
          Search results for <span className="text-brand-blue">"{q}"</span>
        </h1>
        <div className="flex items-center gap-2">
          {user?.role === "BUYER" && (
            <button
              type="button"
              onClick={saveThisSearch}
              disabled={savingSearch || searchSaved}
              className="text-xs font-semibold py-2 px-3 rounded-xl border border-brand-blue/30 bg-white/50 text-brand-blue hover:bg-brand-blue/10 transition-all disabled:opacity-70 flex items-center gap-1.5"
            >
              {searchSaved ? <Check size={14} /> : <BellPlus size={14} />}
              {searchSaved ? "Saved" : savingSearch ? "Saving…" : "Save this search"}
            </button>
          )}
          <select value={sort} onChange={(e) => setSort(e.target.value)} className="input-glass rounded-lg text-sm w-auto">
            <option value="">Sort: Relevance</option>
            <option value="newest">Newest first</option>
            <option value="price_asc">Price: Low to High</option>
            <option value="price_desc">Price: High to Low</option>
          </select>
        </div>
      </div>
      <p className="text-sm text-gray-500 dark:text-dark-textMuted mb-1">{products.length} products found</p>
      {user?.role === "BUYER" && (
        <p className="text-xs text-gray-400 mb-5">
          We'll notify you when a new listing matches this search.
        </p>
      )}

      <AIResultsBanner intent={aiIntent} explanation={aiExplanation} />

      <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
        <aside className="card p-4 h-fit">
          <h3 className="font-semibold text-sm mb-3">Filters</h3>
          <div className="mb-4">
            <p className="text-xs font-semibold text-gray-500 dark:text-dark-textMuted mb-2">Shopping for</p>
            <div className="flex gap-2">
              {[
                { value: "", label: "Everyone" },
                { value: "B2B", label: "My business" },
                { value: "B2C", label: "Personal" },
              ].map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setMode(opt.value as "" | "B2B" | "B2C")}
                  className={`px-2.5 py-1 rounded-full text-xs border transition-colors ${
                    mode === opt.value
                      ? "bg-brand-blue text-white border-brand-blue"
                      : "border-gray-300 dark:border-dark-border text-gray-600 dark:text-dark-textMuted hover:border-brand-blue"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
          <div className="mb-4">
            <p className="text-xs font-semibold text-gray-500 dark:text-dark-textMuted mb-2">Price Range (₹)</p>
            <div className="flex gap-2">
              <input
                value={minPrice}
                onChange={(e) => setMinPrice(e.target.value)}
                placeholder="Min"
                className="input-glass w-1/2 rounded-lg"
              />
              <input
                value={maxPrice}
                onChange={(e) => setMaxPrice(e.target.value)}
                placeholder="Max"
                className="input-glass w-1/2 rounded-lg"
              />
            </div>
          </div>
          <div>
            <p className="text-xs font-semibold text-gray-500 dark:text-dark-textMuted mb-2">Seller Rating</p>
            <div className="space-y-1">
              {[4, 3, 2, 1].map((r) => (
                <label key={r} className="flex items-center gap-2 text-sm cursor-pointer">
                  <input
                    type="radio"
                    name="minRating"
                    checked={minRating === String(r)}
                    onChange={() => setMinRating(String(r))}
                  />
                  {r}★ & up
                </label>
              ))}
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input type="radio" name="minRating" checked={minRating === ""} onChange={() => setMinRating("")} />
                Any rating
              </label>
            </div>
          </div>

          {facets.categories.length > 0 && (
            <div className="mb-4 pt-4 border-t border-white/50">
              <p className="text-xs font-semibold text-gray-500 dark:text-dark-textMuted mb-2">Category</p>
              <div className="space-y-1">
                {facets.categories.map((c) => (
                  <label key={c.id} className="flex items-center gap-2 text-sm cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedCategory === c.slug}
                      onChange={() => toggleCategory(c.slug)}
                    />
                    <span className="flex-1 truncate">{c.name}</span>
                    <span className="text-xs text-gray-400">({c.count})</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {facets.brands.length > 0 && (
            <div className="pt-4 border-t border-white/50">
              <p className="text-xs font-semibold text-gray-500 dark:text-dark-textMuted mb-2">Brand</p>
              <div className="space-y-1">
                {facets.brands.map((b) => (
                  <label key={b.brand} className="flex items-center gap-2 text-sm cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedBrands.includes(b.brand)}
                      onChange={() => toggleBrand(b.brand)}
                    />
                    <span className="flex-1 truncate">{b.brand}</span>
                    <span className="text-xs text-gray-400">({b.count})</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {hasFacetFilter && (
            <button
              type="button"
              onClick={() => {
                setSelectedBrands([]);
                setSelectedCategory("");
              }}
              className="text-xs text-brand-blue font-semibold mt-4"
            >
              Clear brand/category filters
            </button>
          )}
        </aside>

        <div className="md:col-span-3 grid grid-cols-2 sm:grid-cols-3 gap-4">
          {products.map((p) => (
            <ProductCard
              key={p.id}
              product={p}
              bestsellerViewsThreshold={bestsellerThresholds[p.categoryId ?? p.category?.id ?? ""]}
            />
          ))}
          {products.length === 0 && <p className="text-sm text-gray-400 col-span-full">No matching products found.</p>}
        </div>
      </div>
    </div>
  );
}
