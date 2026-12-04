import { useEffect, useState } from "react";
import { Calculator, Save } from "lucide-react";
import { api } from "../../api/client";

interface PricingItem {
  productId: string;
  name: string;
  categoryName: string;
  sellingPrice: number;
  purchaseCost: number | null;
  platformCommissionPercent: number;
  platformCommissionAmount: number;
  paymentFeePercent: number;
  paymentFeeAmount: number;
  estimatedShippingCost: number;
  gstRatePercent: number;
  gstComponentAmount: number;
  profitPerUnit: number | null;
  netMarginPercent: number | null;
  peerBenchmark: { peerCount: number; peerMin: number; peerMedian: number; peerMax: number } | null;
  recommendedRange: { min: number; max: number; basis: string } | null;
  qtyMargins: Array<{ qty: number; unitPrice: number; profitPerUnit: number | null; totalProfit: number | null }>;
}

export default function PricingIntelligenceTab() {
  const [items, setItems] = useState<PricingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [edits, setEdits] = useState<Record<string, { cogs: string; price: string }>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    try {
      const { data } = await api.get("/seller-intelligence/pricing");
      const list: PricingItem[] = data.items || [];
      setItems(list);
      const nextEdits: Record<string, { cogs: string; price: string }> = {};
      for (const it of list) {
        nextEdits[it.productId] = {
          cogs: it.purchaseCost != null ? String(it.purchaseCost) : "",
          price: it.sellingPrice ? String(it.sellingPrice) : "",
        };
      }
      setEdits(nextEdits);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function savePricing(productId: string) {
    const e = edits[productId];
    if (!e) return;
    setSavingId(productId);
    try {
      await api.patch(`/seller-intelligence/pricing/${productId}`, {
        purchaseCost: e.cogs.trim() ? Number(e.cogs) : null,
        priceFixed: e.price.trim() ? Number(e.price) : undefined,
      });
      await load();
    } finally {
      setSavingId(null);
    }
  }

  if (loading) return <div className="card p-6 text-sm text-gray-500">Loading Pricing Intelligence…</div>;

  return (
    <div className="space-y-5">
      <div className="card p-5">
        <h2 className="font-bold text-base flex items-center gap-2">
          <Calculator size={18} className="text-brand-blue" /> Seller Pricing & Margin Intelligence
        </h2>
        <p className="text-xs text-gray-500 mt-1">
          Exact net margin breakdown factoring purchase cost (COGS), marketplace commission, gateway fees, shipping baseline, GST tax treatment, and verifiable peer catalog medians from active platform listings.
        </p>
      </div>

      <div className="space-y-3">
        {items.map((item) => {
          const edit = edits[item.productId] || { cogs: "", price: "" };
          const isExpanded = expandedId === item.productId;
          return (
            <div key={item.productId} className="card p-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="font-bold text-sm">{item.name}</h3>
                  <p className="text-[11px] text-gray-500">{item.categoryName} · GST {item.gstRatePercent}%</p>
                </div>
                <div className="flex items-center gap-2 flex-wrap text-xs">
                  <div>
                    <label className="text-[10px] text-gray-500 block">COGS (₹)</label>
                    <input
                      type="number"
                      min="0"
                      placeholder="Cost/unit"
                      value={edit.cogs}
                      onChange={(e) =>
                        setEdits((prev) => ({ ...prev, [item.productId]: { ...edit, cogs: e.target.value } }))
                      }
                      className="input-glass w-28 text-xs py-1"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-gray-500 block">Selling Price (₹)</label>
                    <input
                      type="number"
                      min="1"
                      value={edit.price}
                      onChange={(e) =>
                        setEdits((prev) => ({ ...prev, [item.productId]: { ...edit, price: e.target.value } }))
                      }
                      className="input-glass w-28 text-xs py-1"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={savingId === item.productId}
                    onClick={() => savePricing(item.productId)}
                    className="btn-primary text-xs py-1.5 px-3 mt-3.5 inline-flex items-center gap-1"
                  >
                    <Save size={12} /> {savingId === item.productId ? "Saving…" : "Update"}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs">
                <div className="p-2.5 rounded-xl bg-black/5 dark:bg-white/5">
                  <p className="text-[10px] text-gray-500">Commission ({item.platformCommissionPercent}%)</p>
                  <p className="font-bold">₹{item.platformCommissionAmount.toLocaleString("en-IN")}</p>
                </div>
                <div className="p-2.5 rounded-xl bg-black/5 dark:bg-white/5">
                  <p className="text-[10px] text-gray-500">Payment Fee ({item.paymentFeePercent}%)</p>
                  <p className="font-bold">₹{item.paymentFeeAmount.toLocaleString("en-IN")}</p>
                </div>
                <div className="p-2.5 rounded-xl bg-black/5 dark:bg-white/5">
                  <p className="text-[10px] text-gray-500">Est. Shipping</p>
                  <p className="font-bold">₹{item.estimatedShippingCost.toLocaleString("en-IN")}</p>
                </div>
                <div className="p-2.5 rounded-xl bg-black/5 dark:bg-white/5">
                  <p className="text-[10px] text-gray-500">GST Tax Share ({item.gstRatePercent}%)</p>
                  <p className="font-bold">₹{item.gstComponentAmount.toLocaleString("en-IN")}</p>
                </div>
                <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30">
                  <p className="text-[10px] text-emerald-700 dark:text-emerald-300">Profit / Unit</p>
                  <p className="font-black text-emerald-700 dark:text-emerald-300">
                    {item.profitPerUnit != null ? `₹${item.profitPerUnit.toLocaleString("en-IN")}` : "Enter COGS"}
                  </p>
                </div>
                <div className="p-2.5 rounded-xl bg-brand-blue/10">
                  <p className="text-[10px] text-brand-blue">Net Margin %</p>
                  <p className="font-black text-brand-blue">
                    {item.netMarginPercent != null ? `${item.netMarginPercent}%` : "—"}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1">
                <div className="text-gray-600 dark:text-gray-300">
                  {item.peerBenchmark ? (
                    <span>
                      Verified Category Peers ({item.peerBenchmark.peerCount} listings): ₹
                      {item.peerBenchmark.peerMin.toLocaleString("en-IN")} – ₹
                      {item.peerBenchmark.peerMax.toLocaleString("en-IN")} (Median ₹
                      {item.peerBenchmark.peerMedian.toLocaleString("en-IN")})
                    </span>
                  ) : (
                    <span>No peer listings in this category yet.</span>
                  )}
                  {item.recommendedRange && (
                    <span className="ml-2 font-semibold text-brand-blue">
                      Recommended: ₹{item.recommendedRange.min.toLocaleString("en-IN")} – ₹
                      {item.recommendedRange.max.toLocaleString("en-IN")} ({item.recommendedRange.basis})
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setExpandedId(isExpanded ? null : item.productId)}
                  className="text-brand-blue font-semibold hover:underline"
                >
                  {isExpanded ? "Hide Qty Margin Simulation" : "Quantity-Based Margin"}
                </button>
              </div>

              {isExpanded && (
                <div className="overflow-x-auto border rounded-xl">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-black/5 dark:bg-white/5">
                      <tr>
                        <th className="p-2">Order Qty</th>
                        <th className="p-2">Effective Unit Price</th>
                        <th className="p-2">Profit / Unit</th>
                        <th className="p-2">Total Net Profit</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {item.qtyMargins.map((q) => (
                        <tr key={q.qty}>
                          <td className="p-2 font-semibold">{q.qty} units</td>
                          <td className="p-2">₹{q.unitPrice.toLocaleString("en-IN")}</td>
                          <td className="p-2">{q.profitPerUnit != null ? `₹${q.profitPerUnit.toLocaleString("en-IN")}` : "Enter COGS"}</td>
                          <td className="p-2 font-bold text-emerald-600">
                            {q.totalProfit != null ? `₹${q.totalProfit.toLocaleString("en-IN")}` : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
