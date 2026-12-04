import { FormEvent, useEffect, useState } from "react";
import { Boxes, Warehouse, AlertTriangle, Plus, RefreshCw, Upload } from "lucide-react";
import { api } from "../../api/client";

export default function InventoryIntelligenceTab() {
  const [warehouses, setWarehouses] = useState<any[]>([]);
  const [balances, setBalances] = useState<any[]>([]);
  const [lowStockAlerts, setLowStockAlerts] = useState<any[]>([]);
  const [movements, setMovements] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState("");

  // New warehouse form
  const [showWhForm, setShowWhForm] = useState(false);
  const [whName, setWhName] = useState("");
  const [whCode, setWhCode] = useState("");
  const [whCity, setWhCity] = useState("");
  const [whState, setWhState] = useState("");
  const [whPin, setWhPin] = useState("");

  // Quick adjust state
  const [adjustingId, setAdjustingId] = useState<string | null>(null);
  const [adjDelta, setAdjDelta] = useState("10");
  const [adjType, setAdjType] = useState<"RESTOCK" | "DAMAGE" | "RECONCILE">("RESTOCK");
  const [adjNote, setAdjNote] = useState("");
  const [csvText, setCsvText] = useState("");
  const [showBulk, setShowBulk] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const { data } = await api.get("/seller-intelligence/inventory");
      setWarehouses(data.warehouses || []);
      setBalances(data.balances || []);
      setLowStockAlerts(data.lowStockAlerts || []);
      setMovements(data.movements || []);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function createWarehouse(e: FormEvent) {
    e.preventDefault();
    setMsg("");
    try {
      await api.post("/seller-intelligence/inventory/warehouses", {
        name: whName,
        code: whCode,
        city: whCity,
        state: whState,
        pincode: whPin,
      });
      setWhName("");
      setWhCode("");
      setWhCity("");
      setWhState("");
      setWhPin("");
      setShowWhForm(false);
      setMsg("Warehouse added.");
      load();
    } catch (err: any) {
      setMsg(err?.response?.data?.error || "Could not create warehouse.");
    }
  }

  async function submitAdjustment(b: any) {
    setMsg("");
    try {
      await api.post("/seller-intelligence/inventory/adjust", {
        warehouseId: b.warehouseId,
        productId: b.productId,
        deltaQty: Number(adjDelta),
        movementType: adjType,
        note: adjNote.trim() || undefined,
      });
      setAdjustingId(null);
      setAdjNote("");
      setMsg("Inventory adjusted transactionally.");
      load();
    } catch (err: any) {
      setMsg(err?.response?.data?.error || "Stock adjustment failed.");
    }
  }

  async function runBulkCsvReconcile(e: FormEvent) {
    e.preventDefault();
    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const entries = lines
      .map((line) => {
        const [productId, countedStr, note] = line.split(",").map((s) => s.trim());
        const countedAvailableQty = Number(countedStr);
        if (!productId || !Number.isFinite(countedAvailableQty)) return null;
        return { productId, countedAvailableQty, note };
      })
      .filter(Boolean);

    if (entries.length === 0) {
      setMsg("Provide lines formatted as: productId,countedQty,note");
      return;
    }

    try {
      const { data } = await api.post("/seller-intelligence/inventory/reconcile", { entries });
      setMsg(`Reconciled ${data.updatedCount} inventory rows cleanly.`);
      setCsvText("");
      setShowBulk(false);
      load();
    } catch {
      setMsg("Bulk reconciliation failed.");
    }
  }

  if (loading) return <div className="card p-6 text-sm text-gray-500">Loading Multi-Location Inventory…</div>;

  return (
    <div className="space-y-5">
      {/* Header & Warehouses */}
      <div className="card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-bold text-base flex items-center gap-2">
              <Boxes size={18} className="text-brand-blue" /> Multi-Location Inventory Intelligence
            </h2>
            <p className="text-xs text-gray-500 mt-0.5">
              Track available, reserved, and damaged stock across plants/warehouses with transactional stock reconciliation and audit history.
            </p>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => setShowBulk((v) => !v)} className="btn-glass text-xs inline-flex items-center gap-1">
              <Upload size={13} /> Bulk Reconcile CSV
            </button>
            <button type="button" onClick={() => setShowWhForm((v) => !v)} className="btn-primary text-xs inline-flex items-center gap-1">
              <Plus size={13} /> Add Warehouse
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {warehouses.map((w) => (
            <div key={w.id} className="px-3 py-2 rounded-xl bg-black/5 dark:bg-white/5 text-xs flex items-center gap-2">
              <Warehouse size={14} className="text-brand-blue" />
              <div>
                <p className="font-bold">
                  {w.name} ({w.code})
                </p>
                <p className="text-[10px] text-gray-500">
                  {w.city}, {w.state} — {w.pincode}
                </p>
              </div>
            </div>
          ))}
        </div>

        {showWhForm && (
          <form onSubmit={createWarehouse} className="grid sm:grid-cols-6 gap-2 pt-2 border-t border-black/10 dark:border-white/10">
            <input required placeholder="Warehouse Name" value={whName} onChange={(e) => setWhName(e.target.value)} className="input-glass text-xs" />
            <input required placeholder="Code (WH-DEL)" value={whCode} onChange={(e) => setWhCode(e.target.value.toUpperCase())} className="input-glass text-xs" />
            <input required placeholder="City" value={whCity} onChange={(e) => setWhCity(e.target.value)} className="input-glass text-xs" />
            <input required placeholder="State" value={whState} onChange={(e) => setWhState(e.target.value)} className="input-glass text-xs" />
            <input required placeholder="6-digit PIN" value={whPin} onChange={(e) => setWhPin(e.target.value.replace(/\D/g, "").slice(0, 6))} className="input-glass text-xs" />
            <button type="submit" className="btn-primary text-xs">
              Save Hub
            </button>
          </form>
        )}

        {showBulk && (
          <form onSubmit={runBulkCsvReconcile} className="p-3 rounded-xl bg-black/5 dark:bg-white/5 space-y-2 text-xs">
            <p className="font-bold">Bulk Stock Reconciliation (one entry per line: productId,countedAvailableQty,note)</p>
            <textarea
              rows={3}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder={`${balances[0]?.productId || "prod_id"},45,Monthly physical cycle count`}
              className="input-glass w-full font-mono text-xs"
            />
            <button type="submit" className="btn-primary text-xs inline-flex items-center gap-1">
              <RefreshCw size={12} /> Apply Physical Reconciliation
            </button>
          </form>
        )}
      </div>

      {msg && (
        <div className="p-3 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-semibold">
          {msg}
        </div>
      )}

      {lowStockAlerts.length > 0 && (
        <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-1.5 text-xs">
          <p className="font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
            <AlertTriangle size={14} /> Low-Stock Alerts ({lowStockAlerts.length} SKU-Locations below reorder threshold)
          </p>
          <div className="flex flex-wrap gap-2">
            {lowStockAlerts.map((a) => (
              <span key={a.id} className="px-2 py-1 rounded bg-white/80 dark:bg-black/20 font-medium">
                {a.product?.name} @ {a.warehouse?.code}: <strong>{a.availableQty}</strong> left (Threshold {a.reorderThreshold})
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Per-Warehouse Balance Table */}
      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-black/5 dark:bg-white/5 text-gray-500">
              <tr>
                <th className="p-3">Product (ID)</th>
                <th className="p-3">Warehouse</th>
                <th className="p-3">Available</th>
                <th className="p-3">Reserved</th>
                <th className="p-3">Damaged</th>
                <th className="p-3">Reorder At</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {balances.map((b) => (
                <tr key={b.id}>
                  <td className="p-3">
                    <p className="font-semibold">{b.product?.name}</p>
                    <p className="text-[10px] font-mono text-gray-400">{b.productId}</p>
                  </td>
                  <td className="p-3">{b.warehouse?.name}</td>
                  <td className="p-3 font-bold text-emerald-700 dark:text-emerald-400">{b.availableQty}</td>
                  <td className="p-3 font-semibold text-amber-600">{b.reservedQty}</td>
                  <td className="p-3 text-rose-600">{b.damagedQty}</td>
                  <td className="p-3">{b.reorderThreshold}</td>
                  <td className="p-3 text-right">
                    {adjustingId === b.id ? (
                      <div className="inline-flex items-center gap-1 flex-wrap justify-end">
                        <select value={adjType} onChange={(e) => setAdjType(e.target.value as any)} className="input-glass text-[11px] py-1">
                          <option value="RESTOCK">Restock (+)</option>
                          <option value="DAMAGE">Damage (-)</option>
                          <option value="RECONCILE">Reconcile (+/-)</option>
                        </select>
                        <input
                          type="number"
                          value={adjDelta}
                          onChange={(e) => setAdjDelta(e.target.value)}
                          className="input-glass w-16 text-[11px] py-1"
                        />
                        <input
                          placeholder="Reason"
                          value={adjNote}
                          onChange={(e) => setAdjNote(e.target.value)}
                          className="input-glass w-24 text-[11px] py-1"
                        />
                        <button type="button" onClick={() => submitAdjustment(b)} className="btn-primary text-[11px] py-1 px-2">
                          Apply
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setAdjustingId(b.id)}
                        className="btn-glass text-[11px] py-1 px-2.5"
                      >
                        Adjust Stock
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Stock Movement History */}
      <div className="card p-4 space-y-2">
        <h3 className="font-bold text-xs uppercase text-gray-500">Recent Stock Movement Ledger</h3>
        <div className="space-y-1.5 max-h-56 overflow-y-auto text-xs">
          {movements.map((m) => (
            <div key={m.id} className="flex items-center justify-between gap-2 p-2 rounded-lg bg-black/5 dark:bg-white/5">
              <div>
                <span className="font-bold text-brand-blue mr-1.5">[{m.movementType}]</span>
                <span className="font-semibold">{m.product?.name}</span>
                {m.warehouse && <span className="text-gray-500"> @ {m.warehouse.code}</span>}
                {m.note && <span className="text-gray-500"> — {m.note}</span>}
              </div>
              <div className="shrink-0 text-right">
                <span className={`font-black ${m.changeQty >= 0 ? "text-emerald-600" : "text-rose-600"}`}>
                  {m.changeQty >= 0 ? `+${m.changeQty}` : m.changeQty}
                </span>
                <span className="text-[10px] text-gray-400 ml-2">{new Date(m.createdAt).toLocaleDateString()}</span>
              </div>
            </div>
          ))}
          {movements.length === 0 && <p className="text-xs text-gray-400">No stock movements recorded yet.</p>}
        </div>
      </div>
    </div>
  );
}
