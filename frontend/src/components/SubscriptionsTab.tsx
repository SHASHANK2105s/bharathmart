import { useEffect, useState } from "react";
import { RefreshCw, Bell, Pause, Play, X } from "lucide-react";
import { api } from "../api/client";
import { StockAlert, SubscribeAndSave } from "../types";

const frequencyLabel: Record<string, string> = { WEEKLY: "Every week", MONTHLY: "Every month" };

export default function SubscriptionsTab() {
  const [subscriptions, setSubscriptions] = useState<SubscribeAndSave[]>([]);
  const [stockAlerts, setStockAlerts] = useState<StockAlert[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);

  function load() {
    api.get<SubscribeAndSave[]>("/subscribe-and-save/mine").then((res) => setSubscriptions(res.data));
    api.get<StockAlert[]>("/stock-alerts/mine").then((res) => setStockAlerts(res.data));
  }

  useEffect(load, []);

  async function pause(id: string) {
    setBusyId(id);
    try {
      await api.patch(`/subscribe-and-save/${id}/pause`);
      load();
    } finally {
      setBusyId(null);
    }
  }

  async function resume(id: string) {
    setBusyId(id);
    try {
      await api.patch(`/subscribe-and-save/${id}/resume`);
      load();
    } finally {
      setBusyId(null);
    }
  }

  async function cancel(id: string) {
    setBusyId(id);
    try {
      await api.delete(`/subscribe-and-save/${id}`);
      load();
    } finally {
      setBusyId(null);
    }
  }

  async function removeStockAlert(productId: string) {
    await api.delete(`/stock-alerts/${productId}`);
    load();
  }

  const activeSubs = subscriptions.filter((s) => s.status !== "CANCELLED");
  const watchingAlerts = stockAlerts.filter((a) => !a.notifiedAt);

  return (
    <div className="space-y-4">
      <div>
        <p className="text-sm font-semibold mb-2 flex items-center gap-1.5">
          <RefreshCw size={14} className="text-brand-blue" /> Subscribe & Save
        </p>
        {activeSubs.length === 0 && <p className="text-xs text-gray-400">No active subscriptions yet — start one from any product page.</p>}
        <div className="space-y-2">
          {activeSubs.map((s) => (
            <div key={s.id} className="card p-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-medium truncate">{s.product.name}</p>
                <p className="text-xs text-gray-400">
                  Qty {s.quantity} · {frequencyLabel[s.frequency]} · Next: {new Date(s.nextOrderAt).toLocaleDateString()}
                  {s.status === "PAUSED" && " · Paused"}
                </p>
                {s.lastAttemptError && (
                  <p className="text-xs text-brand-red mt-0.5">Last attempt failed: {s.lastAttemptError}</p>
                )}
              </div>
              <div className="flex gap-1.5 shrink-0">
                {s.status === "ACTIVE" ? (
                  <button
                    disabled={busyId === s.id}
                    onClick={() => pause(s.id)}
                    className="icon-btn-glass text-gray-400 hover:text-brand-blue"
                    title="Pause"
                  >
                    <Pause size={14} />
                  </button>
                ) : (
                  <button
                    disabled={busyId === s.id}
                    onClick={() => resume(s.id)}
                    className="icon-btn-glass text-gray-400 hover:text-green-600"
                    title="Resume"
                  >
                    <Play size={14} />
                  </button>
                )}
                <button
                  disabled={busyId === s.id}
                  onClick={() => cancel(s.id)}
                  className="icon-btn-glass text-gray-400 hover:text-brand-red"
                  title="Cancel"
                >
                  <X size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div>
        <p className="text-sm font-semibold mb-2 flex items-center gap-1.5">
          <Bell size={14} className="text-brand-blue" /> Watching for restock
        </p>
        {watchingAlerts.length === 0 && <p className="text-xs text-gray-400">Nothing right now — opt in from an out-of-stock product page.</p>}
        <div className="space-y-2">
          {watchingAlerts.map((a) => (
            <div key={a.id} className="card p-3 flex items-center justify-between gap-3">
              <p className="text-sm truncate">{a.product.name}</p>
              <button onClick={() => removeStockAlert(a.productId)} className="icon-btn-glass text-gray-400 hover:text-brand-red" title="Remove">
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

