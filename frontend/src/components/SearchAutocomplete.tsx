import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Package, Search, Tag, LayoutGrid, Wrench, Building2 } from "lucide-react";
import { api } from "../api/client";
import { MACHINERY_CATEGORIES } from "../data/technopacCompany";

interface AutocompleteProduct {
  id: string;
  name: string;
  image: string | null;
}

interface AutocompleteCategory {
  id: string;
  name: string;
  slug: string;
}

interface AutocompleteService {
  id: string;
  title: string;
  pricingModel?: string;
}

interface AutocompleteSupplier {
  id: string;
  companyName: string;
  city?: string | null;
}

interface AutocompleteResult {
  products: AutocompleteProduct[];
  brands: string[];
  categories: AutocompleteCategory[];
  services?: AutocompleteService[];
  suppliers?: AutocompleteSupplier[];
}

const EMPTY_RESULT: AutocompleteResult = { products: [], brands: [], categories: [] };
// Matches the backend's own floor (see search.routes.ts) — no point firing
// a request for a query the API will just short-circuit to empty anyway.
const MIN_QUERY_LENGTH = 2;
const DEBOUNCE_MS = 200;

// Amazon-parity Phase 3: search-as-you-type dropdown, shown under Header's
// search box while the buyer is typing (before they've hit Enter/submit).
// Debounced client-side and backed by the lightweight GET
// /api/search/autocomplete endpoint (separate from the full GET
// /api/products listing, which pulls seller/category/variant relations
// this dropdown doesn't need).
export default function SearchAutocomplete({
  query,
  visible,
  onSelectProduct,
  onSelectBrand,
  onSelectCategory,
}: {
  query: string;
  // Parent controls visibility (e.g. hide on blur/Escape) separately from
  // whether there's anything to show, so this component doesn't have to
  // track focus state itself.
  visible: boolean;
  onSelectProduct: (productId: string) => void;
  onSelectBrand: (brand: string) => void;
  onSelectCategory: (slug: string) => void;
}) {
  const navigate = useNavigate();
  const [result, setResult] = useState<AutocompleteResult>(EMPTY_RESULT);
  const [loading, setLoading] = useState(false);
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestSeq = useRef(0);

  useEffect(() => {
    if (debounceTimer.current) clearTimeout(debounceTimer.current);

    const trimmed = query.trim();
    if (trimmed.length < MIN_QUERY_LENGTH) {
      setResult(EMPTY_RESULT);
      setLoading(false);
      return;
    }

    setLoading(true);
    debounceTimer.current = setTimeout(() => {
      const seq = ++requestSeq.current;
      const lower = trimmed.toLowerCase();

      async function buildOfflineFallback(): Promise<AutocompleteResult> {
        const localCategories = MACHINERY_CATEGORIES.filter(
          (c) => c.name.toLowerCase().includes(lower) || c.slug.toLowerCase().includes(lower)
        ).map((c) => ({ id: c.id, name: c.name, slug: c.slug }));
        const mod = await import("../data/technopacData");
        const localProducts = mod.TECHNOPAC_PRODUCTS.filter(
          (p) => p.name.toLowerCase().includes(lower) || p.description.toLowerCase().includes(lower)
        )
          .slice(0, 5)
          .map((p) => ({ id: p.id, name: p.name, image: p.imageUrl }));
        return {
          products: localProducts,
          brands: "technopac".includes(lower) ? ["Technopac Automation"] : [],
          categories: localCategories,
        };
      }

      api
        .get<AutocompleteResult>("/search/autocomplete", { params: { q: trimmed } })
        .then(async (res) => {
          if (seq !== requestSeq.current) return;
          const hasRemote =
            res.data.products.length > 0 ||
            res.data.brands.length > 0 ||
            res.data.categories.length > 0;
          if (hasRemote) {
            setResult(res.data);
          } else {
            const fallback = await buildOfflineFallback();
            if (seq === requestSeq.current) setResult(fallback);
          }
        })
        .catch(async () => {
          if (seq !== requestSeq.current) return;
          const fallback = await buildOfflineFallback();
          if (seq === requestSeq.current) setResult(fallback);
        })
        .finally(() => {
          if (seq === requestSeq.current) setLoading(false);
        });
    }, DEBOUNCE_MS);

    return () => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
    };
  }, [query]);

  const hasAnyResults =
    result.products.length > 0 ||
    result.brands.length > 0 ||
    result.categories.length > 0 ||
    (result.services?.length || 0) > 0 ||
    (result.suppliers?.length || 0) > 0;

  if (!visible || query.trim().length < MIN_QUERY_LENGTH) return null;
  if (!loading && !hasAnyResults) return null;

  return (
    <div className="absolute z-50 top-full left-0 right-0 mt-2 bg-slate-900/95 backdrop-blur-2xl border border-white/20 rounded-2xl shadow-[0_20px_50px_rgba(0,0,0,0.8)] p-2 max-h-96 overflow-y-auto text-white">
      {loading && !hasAnyResults && (
        <p className="text-xs text-slate-400 px-2 py-3 text-center">Searching packaging equipment…</p>
      )}

      {result.categories.length > 0 && (
        <div className="mb-2">
          <p className="text-[10px] font-bold text-emerald-400 uppercase tracking-wider px-2 py-1">Machinery Categories</p>
          {result.categories.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => onSelectCategory(c.slug)}
              className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs font-semibold text-left text-slate-200 hover:bg-white/10 hover:text-emerald-400 transition"
            >
              <LayoutGrid size={14} className="text-emerald-400 shrink-0" />
              <span className="truncate">{c.name}</span>
            </button>
          ))}
        </div>
      )}

      {result.brands.length > 0 && (
        <div className="mb-2">
          <p className="text-[10px] font-bold text-cyan-400 uppercase tracking-wider px-2 py-1">Verified Brands</p>
          {result.brands.map((brand) => (
            <button
              key={brand}
              type="button"
              onClick={() => onSelectBrand(brand)}
              className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs font-semibold text-left text-slate-200 hover:bg-white/10 hover:text-cyan-400 transition"
            >
              <Tag size={14} className="text-cyan-400 shrink-0" />
              <span className="truncate">{brand}</span>
            </button>
          ))}
        </div>
      )}

      {(result.services?.length || 0) > 0 && (
        <div className="mb-2">
          <p className="text-[10px] font-bold text-orange-400 uppercase tracking-wider px-2 py-1">Commercial Services</p>
          {result.services!.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => navigate(`/services/${s.id}`)}
              className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs font-semibold text-left text-slate-200 hover:bg-white/10 hover:text-orange-300 transition"
            >
              <Wrench size={14} className="text-orange-400 shrink-0" />
              <span className="truncate">{s.title}</span>
            </button>
          ))}
        </div>
      )}

      {(result.suppliers?.length || 0) > 0 && (
        <div className="mb-2">
          <p className="text-[10px] font-bold text-purple-400 uppercase tracking-wider px-2 py-1">Verified Suppliers</p>
          {result.suppliers!.map((sup) => (
            <button
              key={sup.id}
              type="button"
              onClick={() => navigate(`/sellers/${sup.id}`)}
              className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs font-semibold text-left text-slate-200 hover:bg-white/10 hover:text-purple-300 transition"
            >
              <Building2 size={14} className="text-purple-400 shrink-0" />
              <span className="truncate">{sup.companyName} {sup.city ? `· ${sup.city}` : ""}</span>
            </button>
          ))}
        </div>
      )}

      {result.products.length > 0 && (
        <div>
          <p className="text-[10px] font-bold text-amber-400 uppercase tracking-wider px-2 py-1">Machinery Models</p>
          {result.products.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => onSelectProduct(p.id)}
              className="w-full flex items-center gap-3 px-2.5 py-2 rounded-xl text-xs font-semibold text-left text-slate-200 hover:bg-white/10 hover:text-white transition"
            >
              <div className="w-8 h-8 rounded-lg bg-slate-950 border border-white/10 flex items-center justify-center overflow-hidden shrink-0">
                {p.image ? (
                  <img
                    src={p.image}
                    alt=""
                    onError={(e) => {
                      e.currentTarget.style.display = "none";
                    }}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <Package size={13} className="text-slate-400" />
                )}
              </div>
              <span className="truncate">{p.name}</span>
              <Search size={12} className="text-slate-500 ml-auto shrink-0" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
