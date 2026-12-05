import { useEffect, useState } from "react";
import { BarChart3, Sparkles } from "lucide-react";
import { api } from "../../api/client";
import { StatusBadge } from "./shared";

export default function BusinessIntelligenceTab() {
  const [days, setDays] = useState(90);
  const [bi, setBi] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
    api
      .get("/admin/v3/bi", { params: { days } })
      .then((res) => setBi(res.data))
      .catch((err: any) => setError(err?.response?.data?.error || "Failed to load Business Intelligence metrics."));
  }, [days]);

  if (error) {
    return <div className="card p-6 border-red-300 bg-red-50 text-red-700 text-xs">{error}</div>;
  }
  if (!bi) {
    return <div className="card p-8 text-center text-sm text-gray-500">Loading Business Intelligence &amp; Forecasting...</div>;
  }

  const h = bi.historicalFacts;
  const f = bi.forecasts;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold flex items-center gap-2">
            <BarChart3 size={20} className="text-brand-blue" />
            Executive Business Intelligence &amp; Forecasting
          </h2>
          <p className="text-xs text-gray-500">
            Observed historical metrics strictly separated from statistical 30-day projections.
          </p>
        </div>
        <select value={days} onChange={(e) => setDays(Number(e.target.value))} className="input-glass text-xs">
          <option value={7}>Last 7 Days</option>
          <option value={30}>Last 30 Days</option>
          <option value={90}>Last 90 Days</option>
          <option value={365}>Last 365 Days</option>
        </select>
      </div>

      {/* Historical Facts */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <StatusBadge label="HISTORICAL FACTS" className="bg-emerald-100 text-emerald-800" />
          <span className="text-xs text-gray-500">
            Period: {new Date(bi.period.from).toLocaleDateString()} – {new Date(bi.period.to).toLocaleDateString()}
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
          <div className="card p-3"><p className="text-[11px] text-gray-500">GMV</p><p className="text-lg font-bold">₹{h.gmvInr.toLocaleString("en-IN")}</p></div>
          <div className="card p-3"><p className="text-[11px] text-gray-500">Net Revenue</p><p className="text-lg font-bold text-emerald-600">₹{h.netRevenueInr.toLocaleString("en-IN")}</p></div>
          <div className="card p-3"><p className="text-[11px] text-gray-500">Contribution Margin</p><p className="text-lg font-bold">{h.contributionMarginPct}%</p></div>
          <div className="card p-3"><p className="text-[11px] text-gray-500">Buyer Retention</p><p className="text-lg font-bold">{h.buyerRetentionPct}%</p></div>
          <div className="card p-3"><p className="text-[11px] text-gray-500">RFQ Conversion</p><p className="text-lg font-bold">{h.rfqConversionPct}%</p></div>
          <div className="card p-3"><p className="text-[11px] text-gray-500">Quote Acceptance</p><p className="text-lg font-bold">{h.quotationAcceptancePct}%</p></div>
          <div className="card p-3"><p className="text-[11px] text-gray-500">Return Rate</p><p className="text-lg font-bold">{h.returnRatePct}%</p></div>
          <div className="card p-3"><p className="text-[11px] text-gray-500">Refund Rate</p><p className="text-lg font-bold">{h.refundRatePct}%</p></div>
          <div className="card p-3"><p className="text-[11px] text-gray-500">New Buyers Acquired</p><p className="text-lg font-bold">{h.customerAcquisitionCount}</p></div>
          <div className="card p-3"><p className="text-[11px] text-gray-500">Order Conversion Proxy</p><p className="text-lg font-bold">{h.orderConversionProxyPct}%</p></div>
          <div className="card p-3"><p className="text-[11px] text-gray-500">Stock Movements</p><p className="text-lg font-bold">{h.inventoryMovementsCount}</p></div>
          <div className="card p-3"><p className="text-[11px] text-gray-500">Avg Support SLA (hrs)</p><p className="text-lg font-bold">{h.avgSupportResolutionHours}h</p></div>
        </div>
      </div>

      {/* Forecasts (Clearly Distinguished) */}
      <div className="card p-4 border-brand-blue/30 bg-brand-blue/5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles size={16} className="text-brand-blue" />
            <h3 className="font-bold text-sm">30-Day Statistical Forecasts (Non-Factual Projections)</h3>
          </div>
          <StatusBadge label={`CONFIDENCE: ${f.confidenceLevel} (${f.sampleSizeOrders} orders)`} className="bg-blue-100 text-blue-800" />
        </div>
        <p className="text-xs text-gray-600 dark:text-dark-textMuted">{f.methodology}</p>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="card p-3"><p className="text-[11px] text-gray-500">Projected Demand (Units)</p><p className="text-base font-bold">{f.projectedDemandUnits30d}</p></div>
          <div className="card p-3"><p className="text-[11px] text-gray-500">Projected Sales (Orders)</p><p className="text-base font-bold">{f.projectedSalesOrders30d}</p></div>
          <div className="card p-3"><p className="text-[11px] text-gray-500">Projected 30d GMV</p><p className="text-base font-bold">₹{f.projectedGmv30dInr.toLocaleString("en-IN")}</p></div>
          <div className="card p-3"><p className="text-[11px] text-gray-500">Projected Net Revenue</p><p className="text-base font-bold">₹{f.projectedNetRevenue30dInr.toLocaleString("en-IN")}</p></div>
          <div className="card p-3"><p className="text-[11px] text-gray-500">Projected Stock Turns</p><p className="text-base font-bold">{f.projectedInventoryTurnoverEvents30d}</p></div>
          <div className="card p-3"><p className="text-[11px] text-gray-500">Cash Req (Pending Payouts)</p><p className="text-base font-bold text-amber-700">₹{f.cashRequirementsForPendingPayoutsInr.toLocaleString("en-IN")}</p></div>
        </div>
      </div>

      {/* Leaderboards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="card p-4 space-y-2">
          <h4 className="font-semibold text-sm">Top Sellers</h4>
          {h.sellerPerformance.map((s: any) => (
            <div key={s.sellerId} className="flex justify-between text-xs border-b border-gray-100 pb-1">
              <span>{s.companyName} ({s.orders})</span>
              <span className="font-semibold">₹{s.gmvInr.toLocaleString("en-IN")}</span>
            </div>
          ))}
        </div>
        <div className="card p-4 space-y-2">
          <h4 className="font-semibold text-sm">Top Categories</h4>
          {h.categoryPerformance.map((c: any) => (
            <div key={c.category} className="flex justify-between text-xs border-b border-gray-100 pb-1">
              <span>{c.category} ({c.units}u)</span>
              <span className="font-semibold">₹{c.gmvInr.toLocaleString("en-IN")}</span>
            </div>
          ))}
        </div>
        <div className="card p-4 space-y-2">
          <h4 className="font-semibold text-sm">Top Products</h4>
          {h.productPerformance.map((p: any) => (
            <div key={p.productId} className="flex justify-between text-xs border-b border-gray-100 pb-1">
              <span className="truncate max-w-[160px]">{p.name}</span>
              <span className="font-semibold">₹{p.gmvInr.toLocaleString("en-IN")}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
