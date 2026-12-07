import { FormEvent, useEffect, useState } from "react";
import { AlertTriangle, Boxes, PackageCheck, Truck, Warehouse } from "lucide-react";
import { api } from "../../../api/client";
import { V6EmptyState, V6PanelShell, V6StatusChip, toneForStatus } from "./V6Shared";

export default function LogisticsWarehouseV6Panel() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [subTab, setSubTab] = useState<"fulfilment" | "warehouses" | "adjustments" | "exceptions" | "sla">("fulfilment");

  const [excForm, setExcForm] = useState({ orderId: "", exceptionType: "FAILED_DELIVERY", courierName: "", awbNumber: "", claimAmountInr: "" });

  async function loadAll() {
    setLoading(true);
    setError("");
    try {
      const res = await api.get("/v6/logistics/overview");
      setData(res.data);
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to load Logistics & Warehouse workspace.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function decideAdjustment(id: string, decision: "APPROVED" | "REJECTED") {
    const note = prompt(`Adjustment ${decision} rationale:`);
    if (!note || note.trim().length < 3) return;
    try {
      await api.patch(`/v6/logistics/adjustments/${id}/decide`, { decision, note: note.trim() });
      setMsg(`Stock adjustment ${decision.toLowerCase()}.`);
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Adjustment decision failed.");
    }
  }

  async function createException(e: FormEvent) {
    e.preventDefault();
    try {
      await api.post("/v6/logistics/exceptions", {
        ...excForm,
        claimAmountInr: excForm.claimAmountInr ? Number(excForm.claimAmountInr) : undefined,
      });
      setExcForm({ orderId: "", exceptionType: "FAILED_DELIVERY", courierName: "", awbNumber: "", claimAmountInr: "" });
      setMsg("Shipment exception case logged.");
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to create exception case.");
    }
  }

  async function resolveException(id: string) {
    const resolutionNote = prompt("Enter resolution details:");
    if (!resolutionNote) return;
    await api.patch(`/v6/logistics/exceptions/${id}`, { status: "RESOLVED", resolutionNote });
    setMsg("Shipment exception resolved.");
    await loadAll();
  }

  return (
    <V6PanelShell
      title="Logistics & Warehouse Control"
      subtitle="Multi-warehouse hubs, packing & dispatch queues, partial shipments, stock adjustments, and Shiprocket-verified courier exception tracking (never fabricates AWBs)."
      ownerRole="LOGISTICS_MANAGER / WAREHOUSE_MANAGER"
      loading={loading}
      error={error}
      onRefresh={loadAll}
    >
      {msg && <div className="card p-3 bg-emerald-50 border-emerald-200 text-emerald-700 text-xs font-semibold">{msg}</div>}

      {data && !data.shiprocketConfigured && (
        <div className="card p-3 bg-amber-50 border-amber-200 text-amber-900 text-xs">
          Shiprocket live credentials are not configured in this environment. External AWB generation and pickup confirmations remain gated until Shiprocket confirms.
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {[
          { k: "fulfilment", label: `Packing & Dispatch (${(data?.fulfilment?.packingQueue?.length || 0) + (data?.fulfilment?.dispatchQueue?.length || 0)})` },
          { k: "warehouses", label: `Warehouses & GRN (${data?.warehouses?.length || 0})` },
          { k: "adjustments", label: `Adjustments & Transfers (${data?.adjustments?.length || 0})` },
          { k: "exceptions", label: `Exceptions & Returns (${data?.fulfilment?.exceptionCases?.length || 0})` },
          { k: "sla", label: "Courier SLA Report" },
        ].map((t) => (
          <button key={t.k} type="button" onClick={() => setSubTab(t.k as any)} className={subTab === t.k ? "tab-glass-active text-xs" : "tab-glass text-xs"}>
            {t.label}
          </button>
        ))}
      </div>

      {data && subTab === "fulfilment" && (
        <div className="grid md:grid-cols-2 gap-4">
          <div className="card p-4 space-y-2 text-xs">
            <h3 className="font-bold flex items-center gap-2"><Boxes size={14} /> Packing Queue ({data.fulfilment.packingQueue.length})</h3>
            {data.fulfilment.packingQueue.length === 0 ? <p className="text-gray-400">Packing queue clear.</p> : data.fulfilment.packingQueue.map((o: any) => (
              <div key={o.id} className="flex justify-between border-b pb-1.5">
                <span>Order #{o.id.slice(-8)} · {o.seller?.companyName} → {o.buyer?.name} ({o.items?.length} items)</span>
                <V6StatusChip label={o.status} tone="warn" />
              </div>
            ))}
          </div>
          <div className="card p-4 space-y-2 text-xs">
            <h3 className="font-bold flex items-center gap-2"><Truck size={14} /> Active Shipments &amp; Split Batches ({data.fulfilment.shipments.length})</h3>
            {data.fulfilment.shipments.length === 0 ? <p className="text-gray-400">No split shipments recorded.</p> : data.fulfilment.shipments.map((s: any) => (
              <div key={s.id} className="flex justify-between border-b pb-1.5">
                <span>{s.shipmentNumber} · {s.courierName || "Self-Ship"} {s.trackingNumber ? `(${s.trackingNumber})` : ""}</span>
                <V6StatusChip label={s.status} tone={toneForStatus(s.status)} />
              </div>
            ))}
          </div>
        </div>
      )}

      {data && subTab === "warehouses" && (
        <div className="space-y-3">
          {(data.warehouses || []).length === 0 ? <V6EmptyState message="No warehouses registered yet." /> : data.warehouses.map((w: any) => (
            <div key={w.id} className="card p-4 flex flex-wrap justify-between gap-2 text-xs">
              <div>
                <p className="font-bold flex items-center gap-2"><Warehouse size={13} /> {w.name} ({w.code})</p>
                <p className="text-gray-500">Seller: {w.seller?.companyName} · {w.city}, {w.state} - {w.pincode} · Active SKUs: {w._count?.balances || 0}</p>
              </div>
              {w.isDefault && <V6StatusChip label="DEFAULT_HUB" tone="info" />}
            </div>
          ))}
        </div>
      )}

      {data && subTab === "adjustments" && (
        <div className="space-y-3">
          {(data.adjustments || []).length === 0 ? <V6EmptyState message="No stock adjustment requests." /> : data.adjustments.map((a: any) => (
            <div key={a.id} className="card p-4 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <p className="font-bold flex items-center gap-2">
                  <PackageCheck size={13} /> {a.product?.name} @ {a.warehouse?.code} (Delta: {a.deltaQty > 0 ? `+${a.deltaQty}` : a.deltaQty})
                  <V6StatusChip label={a.status} tone={toneForStatus(a.status)} />
                </p>
                <p className="text-gray-500">Reason: {a.reason}</p>
              </div>
              {(a.status === "PENDING_APPROVAL" || a.status === "PENDING") && (
                <div className="flex gap-2">
                  <button type="button" onClick={() => decideAdjustment(a.id, "APPROVED")} className="btn-blue text-xs py-1 px-2.5">Approve</button>
                  <button type="button" onClick={() => decideAdjustment(a.id, "REJECTED")} className="tab-glass text-xs py-1 px-2.5 text-red-600">Reject</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {data && subTab === "exceptions" && (
        <div className="space-y-4">
          <form onSubmit={createException} className="card p-4 grid md:grid-cols-5 gap-2 text-xs">
            <input required value={excForm.orderId} onChange={(e) => setExcForm({ ...excForm, orderId: e.target.value })} placeholder="Order ID" className="input-glass" />
            <select value={excForm.exceptionType} onChange={(e) => setExcForm({ ...excForm, exceptionType: e.target.value })} className="input-glass">
              {["FAILED_DELIVERY", "DAMAGED", "LOST", "RTO_PENDING", "SLA_BREACH"].map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
            <input value={excForm.courierName} onChange={(e) => setExcForm({ ...excForm, courierName: e.target.value })} placeholder="Courier name" className="input-glass" />
            <input value={excForm.awbNumber} onChange={(e) => setExcForm({ ...excForm, awbNumber: e.target.value })} placeholder="AWB (if issued)" className="input-glass" />
            <button type="submit" className="btn-blue text-xs px-3"><AlertTriangle size={12} className="inline mr-1" /> Log Case</button>
          </form>
          {(data.fulfilment?.exceptionCases || []).map((ex: any) => (
            <div key={ex.id} className="card p-3 flex flex-wrap justify-between gap-2 text-xs">
              <span><strong>{ex.caseNumber}</strong> · {ex.exceptionType} · Order #{ex.orderId.slice(-8)} · {ex.courierName || "-"} <V6StatusChip label={ex.status} tone={toneForStatus(ex.status)} /></span>
              {ex.status !== "RESOLVED" && <button type="button" onClick={() => resolveException(ex.id)} className="tab-glass text-xs">Resolve</button>}
            </div>
          ))}
        </div>
      )}

      {data && subTab === "sla" && (
        <div className="space-y-2">
          {(data.courierSlaReport || []).length === 0 ? <V6EmptyState message="No shipment records for SLA report yet." /> : data.courierSlaReport.map((c: any) => (
            <div key={c.courierName} className="card p-4 flex justify-between text-xs">
              <span><strong>{c.courierName}</strong> · Total: {c.totalShipments} · Delivered: {c.deliveredCount} · RTO: {c.rtoCount}</span>
              <span className="font-bold">{c.deliverySuccessPct != null ? `${c.deliverySuccessPct}% success` : "N/A"}</span>
            </div>
          ))}
        </div>
      )}
    </V6PanelShell>
  );
}
