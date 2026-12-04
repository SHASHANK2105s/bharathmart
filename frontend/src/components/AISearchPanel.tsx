import { useEffect, useRef, useState } from "react";
import { Sparkles, ArrowRight, Package } from "lucide-react";
import { Product } from "../types";
import { aiSearch, trackAiEvent } from "../utils/aiSearch";
import type { SearchIntent } from "../utils/aiSearch";
import { priceLabel, toProductSlug } from "../utils/pricing";
import { useSelectedCity } from "./LocationSelector";

// Semantic search needs a bit more text than the plain keyword autocomplete
// to say anything useful ("a" or "pv" match nothing meaningful once
// embedded) — this stays a beat above SearchAutocomplete's MIN_QUERY_LENGTH
// so we don't fire a model call on every second keystroke.
const MIN_QUERY_LENGTH = 3;
const DEBOUNCE_MS = 300;
const MAX_SUGGESTIONS = 5;

interface AISuggestion extends Product {
  aiMatchScore: number;
}

interface PanelState {
  products: AISuggestion[];
  intent?: SearchIntent;
  explanation?: string[];
}

const EMPTY_STATE: PanelState = { products: [] };

function matchBadgeClasses(score: number) {
  if (score >= 80) return "bg-emerald-100 text-emerald-700";
  if (score >= 60) return "bg-brand-blue/10 text-brand-blue";
  return "bg-gray-100 text-gray-500";
}

// Live "best suitable products" panel shown under the header search box
// while the buyer is still typing. Unlike SearchAutocomplete (plain
// name/brand/category keyword matching against GET /search/autocomplete),
// this calls the semantic AI search endpoint (POST /ai-search/search,
// same one SearchResults.tsx uses) so it can rank by meaning + specs +
// seller quality, not just substring hits, and surface *why* each product
// matched (detected quantity/budget/city, same as AIResultsBanner).
//
// The parent decides which dropdown wins: it renders this panel when
// onResultsChange reports true, and falls back to SearchAutocomplete
// otherwise (e.g. the AI service is unreachable, or genuinely has nothing
// good — a two-word brand fragment the keyword index still handles fine).
export default function AISearchPanel({
  query,
  visible,
  onSelectProduct,
  onViewAll,
  onResultsChange,
}: {
  query: string;
  visible: boolean;
  onSelectProduct: (productSlugOrId: string) => void;
  onViewAll: (query: string) => void;
  onResultsChange: (hasResults: boolean) => void;
}) {
  const [state, setState] = useState<PanelState>(EMPTY_STATE);
  const [loading, setLoading] = useState(false);
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestSeq = useRef(0);
  const selectedCity = useSelectedCity();
  const onResultsChangeRef = useRef(onResultsChange);
  onResultsChangeRef.current = onResultsChange;

  useEffect(() => {
    if (debounceTimer.current) clearTimeout(debounceTimer.current);

    const trimmed = query.trim();
    if (!visible || trimmed.length < MIN_QUERY_LENGTH) {
      setState(EMPTY_STATE);
      setLoading(false);
      onResultsChangeRef.current(false);
      return;
    }

    setLoading(true);
    debounceTimer.current = setTimeout(() => {
      const seq = ++requestSeq.current;
      aiSearch({
        q: trimmed,
        city: selectedCity && selectedCity !== "All India" ? selectedCity : undefined,
        limit: MAX_SUGGESTIONS,
      })
        .then((result) => {
          if (seq !== requestSeq.current) return;
          // A fallback response (ai: false, the semantic service was down
          // or errored) has nothing this panel adds over plain keyword
          // matching — let the caller fall back to SearchAutocomplete
          // instead of showing a second, redundant list.
          const products: AISuggestion[] = result.ai ? (result.products || []).slice(0, MAX_SUGGESTIONS) : [];
          setState({ products, intent: result.intent, explanation: result.explanation });
          onResultsChangeRef.current(products.length > 0);
        })
        .catch(() => {
          if (seq !== requestSeq.current) return;
          setState(EMPTY_STATE);
          onResultsChangeRef.current(false);
        })
        .finally(() => {
          if (seq === requestSeq.current) setLoading(false);
        });
    }, DEBOUNCE_MS);

    return () => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, visible, selectedCity]);

  const trimmed = query.trim();
  if (!visible || trimmed.length < MIN_QUERY_LENGTH) return null;
  if (!loading && state.products.length === 0) return null;

  function pick(product: AISuggestion) {
    trackAiEvent({ type: "SEARCH_CLICK", query: trimmed, productId: product.id });
    onSelectProduct(toProductSlug(product));
  }

  const intent = state.intent;
  const intentChips = [
    intent?.product ? `Product: ${intent.product}` : null,
    intent?.quantity ? `Qty: ${intent.quantity} ${intent.unit || ""}`.trim() : null,
    intent?.budgetMax ? `Budget ≤ ₹${Number(intent.budgetMax).toLocaleString("en-IN")}` : null,
    intent?.city ? `Location: ${intent.city}` : null,
  ].filter(Boolean) as string[];

  return (
    <div className="!absolute z-50 top-full left-0 right-0 mt-2 bg-white/95 backdrop-blur-md rounded-2xl border border-gray-200/80 shadow-[0_12px_40px_rgba(31,36,48,0.18)] p-2 max-h-[28rem] overflow-y-auto">
      <div className="flex items-center gap-2 px-2 py-1.5">
        <span className="p-1 rounded-lg bg-brand-blue/10 text-brand-blue"><Sparkles size={13} /></span>
        <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-wide">
          {loading && state.products.length === 0 ? "Finding best matches…" : "AI suggested products"}
        </p>
      </div>

      {intentChips.length > 0 && (
        <div className="flex flex-wrap gap-1.5 px-2 pb-2">
          {intentChips.map((chip) => (
            <span key={chip} className="text-[10px] rounded-full bg-brand-blue/5 text-brand-blue px-2 py-0.5">
              {chip}
            </span>
          ))}
        </div>
      )}

      {state.products.map((product) => (
        <button
          key={product.id}
          type="button"
          onClick={() => pick(product)}
          className="w-full flex items-center gap-2.5 px-2 py-2 rounded-lg text-left hover:bg-brand-blue/5"
        >
          <div className="w-9 h-9 rounded-md bg-white/60 border border-white/50 flex items-center justify-center overflow-hidden shrink-0">
            {product.images?.[0] ? (
              <img src={product.images[0]} alt="" className="w-full h-full object-cover" />
            ) : (
              <Package size={15} className="text-gray-300" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm truncate">{product.name}</p>
            <p className="text-xs text-gray-500">{priceLabel(product)}</p>
          </div>
          <span className={`text-[10px] font-semibold rounded-full px-2 py-0.5 shrink-0 ${matchBadgeClasses(product.aiMatchScore)}`}>
            {Math.round(product.aiMatchScore)}% match
          </span>
        </button>
      ))}

      {!!state.explanation?.length && (
        <p className="text-[11px] text-gray-400 px-2 pt-1 pb-0.5">{state.explanation[0]}</p>
      )}

      {state.products.length > 0 && (
        <button
          type="button"
          onClick={() => onViewAll(trimmed)}
          className="w-full flex items-center justify-center gap-1 text-xs font-semibold text-brand-blue mt-1 py-2 rounded-lg hover:bg-brand-blue/5"
        >
          View all matches for "{trimmed}"
          <ArrowRight size={13} />
        </button>
      )}
    </div>
  );
}
