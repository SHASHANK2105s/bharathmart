import { useEffect, useState } from "react";
import { AlertCircle, PackageCheck, RefreshCw, TrendingUp } from "lucide-react";
import { api } from "../../api/client";
import { Pill, StatusBadge, TextAction } from "../admin/shared";

export default function InventoryExceptionsPanel() {
  const [data, setData] = useState<any>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    const res = await api.get("/inventory-ops/overview");
    setData(res.data);
  }

  useEffect(() => {
    load().catch(() => undefined);
  }, []);

  async function scanDiscrepancies() {
    setBusy(true);
    try {
      await api.post("/inventory-ops/scan-discrepancies");
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function expireReservations() {
    setBusy(true);
    try {
      await api.post("/inventory-ops/expire-reservations");
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function resolveDiscrepancy(id: string) {
    await api.patch(`/inventory-ops/discrepancies/${id}/resolve`, {
      resolvedNote: "Verified and reconciled by seller",
    });
    await load();
  }

  if (!data) return null;

  return (
    <div className="space-y-4 mt-6">
      <div className="card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-sm flex items-center gap-2">
            <AlertCircle size={16} className="text-brand-blue" />
            Inventory Exception Center &amp; Stock Reservations
          </h3>
          <div className="flex gap-2">
            <Pill variant="outline" disabled={busy} onClick={expireReservations}>
              <RefreshCw size={12} className="inline mr-1" /> Sweep Expired Holds
            </Pill>
            <Pill variant="primary" disabled={busy} onClick={scanDiscrepancies}>
              Scan Discrepancies
            </Pill>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <p className="text-xs font-semibold mb-2">Discrepancy Exceptions ({data.discrepancies?.length || 0})</p>
            {(data.discrepancies || []).slice(0, 6).map((d: any) => (
              <div key={d.id} className="text-xs border-b border-gray-100 py-1.5 flex justify-between items-center gap-2">
                <span>{d.reason}</span>
                {d.status === "OPEN" ? (
                  <TextAction variant="outline" onClick={() => resolveDiscrepancy(d.id)}>Resolve</TextAction>
                ) : (
                  <StatusBadge label={d.status} className="bg-green-100 text-green-700" />
                )}
              </div>
            ))}
            {(data.discrepancies || []).length === 0 && <p className="text-xs text-gray-400">No inventory discrepancies.</p>}
          </div>

          <div>
            <p className="text-xs font-semibold mb-2 flex items-center gap-1">
              <PackageCheck size={13} /> Recent Stock Reservations ({data.reservations?.length || 0})
            </p>
            {(data.reservations || []).slice(0, 6).map((r: any) => (
              <div key={r.id} className="text-xs border-b border-gray-100 py-1.5 flex justify-between items-center">
                <span>Qty {r.quantity} · Order #{r.orderId?.slice(-8) || "cart"}</span>
                <StatusBadge label={r.status} className={r.status === "ACTIVE" ? "bg-amber-100 text-amber-800" : r.status === "COMMITTED" ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-600"} />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Demand Forecast Advisory */}
      <div className="card p-4 space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-sm flex items-center gap-2">
            <TrendingUp size={16} className="text-brand-blue" />
            AI Demand &amp; Reorder Advisory (Seller Authorization Required)
          </h3>
          <StatusBadge label="ADVISORY ONLY" className="bg-blue-100 text-blue-800" />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-gray-500 border-b">
                <th className="pb-1.5">Product</th>
                <th className="pb-1.5">Stock</th>
                <th className="pb-1.5">30d Sold</th>
                <th className="pb-1.5">Forecast 30d</th>
                <th className="pb-1.5">Days of Cover</th>
                <th className="pb-1.5">Suggested Reorder</th>
                <th className="pb-1.5">Confidence</th>
              </tr>
            </thead>
            <tbody>
              {(data.forecast || []).slice(0, 10).map((f: any) => (
                <tr key={f.productId} className="border-b border-gray-100 dark:border-dark-border">
                  <td className="py-1.5 font-medium">{f.name}</td>
                  <td className="py-1.5">{f.currentStock}</td>
                  <td className="py-1.5">{f.unitsSold30d}</td>
                  <td className="py-1.5">{f.forecastNext30d}</td>
                  <td className="py-1.5">{f.daysOfCover >= 999 ? "∞" : `${f.daysOfCover}d`}</td>
                  <td className="py-1.5 font-semibold text-brand-blue">{f.recommendedReorderQty}</td>
                  <td className="py-1.5">{f.confidence}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
