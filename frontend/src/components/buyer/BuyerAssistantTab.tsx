import { useEffect, useState } from "react";
import { FileText, RotateCcw, Search, ShoppingCart, Sparkles } from "lucide-react";
import { api } from "../../api/client";
import { useCartStore } from "../../store/cartStore";
import { openInvoicePdf } from "../../utils/invoice";
import { Pill, StatusBadge } from "../shared/ListRow";

export default function BuyerAssistantTab() {
  const [hub, setHub] = useState<any>(null);
  const [query, setQuery] = useState("");
  const [recs, setRecs] = useState<any[]>([]);
  const [searching, setSearching] = useState(false);
  const [cartNotice, setCartNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const addToCart = useCartStore((s) => s.add);

  async function handleQuickAdd(productId: string, qty: number, name: string) {
    setCartNotice(null);
    try {
      const res = await api.get(`/products/${productId}`);
      addToCart(res.data, qty);
      setCartNotice(`Added ${qty} x ${name} to cart.`);
    } catch {
      setCartNotice(`Unable to load verified product details for ${name}.`);
    }
  }

  useEffect(() => {
    api
      .get("/buyer-assistant/hub")
      .then((res) => setHub(res.data))
      .catch((err: any) => setErrorMsg(err?.response?.data?.error || "Failed to load Buyer Smart Assistant."));
  }, []);

  async function runSearch(e: React.FormEvent) {
    e.preventDefault();
    if (query.trim().length < 2) return;
    setSearching(true);
    setErrorMsg(null);
    try {
      const res = await api.post("/buyer-assistant/recommend", { query: query.trim() });
      setRecs(res.data?.recommendations || []);
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || "Failed to fetch recommendations.");
    } finally {
      setSearching(false);
    }
  }

  if (errorMsg && !hub) {
    return <div className="card p-6 text-sm text-red-600">{errorMsg}</div>;
  }
  if (!hub) {
    return <div className="card p-8 text-center text-sm text-gray-500">Loading Smart Buyer Assistant...</div>;
  }

  return (
    <div className="space-y-6">
      <div className="card p-4 space-y-3">
        <h2 className="text-base font-bold flex items-center gap-2">
          <Sparkles size={18} className="text-brand-blue" />
          Buyer Smart Procurement &amp; Reorder Assistant
        </h2>
        <p className="text-xs text-gray-500">
          Verified catalog procurement search, repeat purchase assistant, refund/delivery tracking, and instant GST invoice retrieval.
        </p>
        {cartNotice && (
          <div className="p-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs">{cartNotice}</div>
        )}
        <form onSubmit={runSearch} className="flex gap-2">
          <div className="relative flex-1">
            <Search size={14} className="absolute left-3 top-2.5 text-gray-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Find verified industrial machines, packaging materials, spare parts..."
              className="input-glass pl-8 text-sm w-full"
            />
          </div>
          <Pill variant="primary" disabled={searching} type="submit">
            {searching ? "Searching..." : "Recommend"}
          </Pill>
        </form>
        {recs.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
            {recs.map((r) => (
              <div key={r.productId} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 p-3 flex justify-between items-center gap-2 text-xs">
                <div>
                  <p className="font-semibold text-sm">{r.name}</p>
                  <p className="text-gray-500">
                    {r.seller?.companyName} ({r.accountType}) ·{" "}
                    {r.verifiedPriceFixed != null
                      ? `₹${r.verifiedPriceFixed.toLocaleString("en-IN")}`
                      : `₹${r.verifiedPriceMin ?? "Quote"}`}
                    {r.verifiedStock != null ? ` · Stock: ${r.verifiedStock}` : ""}
                  </p>
                </div>
                {r.accountType === "B2C" && r.inStock && (
                  <Pill variant="primary" onClick={() => handleQuickAdd(r.productId, 1, r.name)}>
                    <ShoppingCart size={12} className="inline mr-1" /> Add
                  </Pill>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Reorder Assistant */}
      <div className="card p-4 space-y-3">
        <h3 className="font-semibold text-sm flex items-center gap-2"><RotateCcw size={15} /> Reorder from Verified Purchase History</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {(hub.reorderAssistant || []).map((item: any) => (
            <div key={item.productId} className="border border-gray-200/70 dark:border-dark-border rounded-xl p-3 flex justify-between items-center gap-2 text-xs">
              <div>
                <p className="font-semibold text-sm">{item.name}</p>
                <p className="text-gray-500">
                  {item.sellerName} · Ordered {item.timesOrdered}x ·{" "}
                  {item.livePrice != null ? `₹${item.livePrice.toLocaleString("en-IN")}` : "RFQ"}
                </p>
              </div>
              {item.purchasableNow ? (
                <Pill variant="primary" onClick={() => handleQuickAdd(item.productId, item.lastQuantity || 1, item.name)}>
                  Reorder ({item.lastQuantity})
                </Pill>
              ) : (
                <StatusBadge label="Check Availability" className="bg-gray-100 text-gray-600" />
              )}
            </div>
          ))}
          {(hub.reorderAssistant || []).length === 0 && (
            <p className="text-xs text-gray-400">Your repeat purchases will appear here automatically.</p>
          )}
        </div>
      </div>

      {/* Refund Tracking & Quick Invoices */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="card p-4 space-y-2">
          <h3 className="font-semibold text-sm">Refund &amp; Return Tracker</h3>
          {(hub.refundTracking || []).map((rf: any) => (
            <div key={rf.id} className="flex justify-between text-xs border-b border-gray-100 pb-1.5">
              <span>{rf.itemName} (Order #{rf.orderId.slice(-8)})</span>
              <StatusBadge label={rf.status} className="bg-blue-100 text-blue-800" />
            </div>
          ))}
          {(hub.refundTracking || []).length === 0 && <p className="text-xs text-gray-400">No active return or refund requests.</p>}
        </div>

        <div className="card p-4 space-y-2">
          <h3 className="font-semibold text-sm flex items-center gap-1.5"><FileText size={15} /> Recent GST Invoices</h3>
          {(hub.invoices || []).slice(0, 6).map((inv: any) => (
            <div key={inv.orderId} className="flex justify-between items-center text-xs border-b border-gray-100 pb-1.5">
              <span>#{inv.orderId.slice(-8)} · {inv.sellerName} · ₹{inv.totalAmount.toLocaleString("en-IN")}</span>
              <button type="button" onClick={() => openInvoicePdf(api, inv.orderId)} className="text-brand-blue hover:underline font-medium">
                Download PDF
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
