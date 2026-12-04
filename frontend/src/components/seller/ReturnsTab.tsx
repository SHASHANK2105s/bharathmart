import { useEffect, useState } from "react";
import { RotateCcw } from "lucide-react";
import { api } from "../../api/client";
import { ReturnRequest } from "../../types";

// Seller/admin return-request approval screen (Order returns & refunds,
// B2C) — one row per ReturnRequest (per OrderItem, not per Order), each
// with the action button matching whatever's next in its lifecycle:
// REQUESTED -> APPROVED -> PICKED_UP -> REFUNDED, or REQUESTED -> REJECTED.
const statusColors: Record<string, string> = {
  REQUESTED: "bg-brand-yellow/25 text-brand-text dark:text-dark-text border-brand-yellow/30",
  APPROVED: "bg-brand-blue/15 text-brand-blue border-brand-blue/25",
  REJECTED: "bg-brand-red/10 text-brand-red border-brand-red/25",
  PICKED_UP: "bg-brand-blue/15 text-brand-blue border-brand-blue/25",
  REFUNDED: "bg-green-100/60 text-green-700 border-green-200/60",
};

const statusFilters = ["ALL", "REQUESTED", "APPROVED", "PICKED_UP", "REFUNDED", "REJECTED"] as const;

export default function ReturnsTab() {
  const [returns, setReturns] = useState<ReturnRequest[]>([]);
  const [filter, setFilter] = useState<(typeof statusFilters)[number]>("ALL");
  const [rejectDraftId, setRejectDraftId] = useState<string | null>(null);
  const [rejectNote, setRejectNote] = useState("");

  function load() {
    api.get("/returns/seller").then((res) => setReturns(res.data));
  }

  useEffect(() => {
    load();
  }, []);

  async function approve(id: string) {
    await api.patch(`/returns/${id}/approve`);
    load();
  }

  async function reject(id: string) {
    if (!rejectNote.trim()) return;
    await api.patch(`/returns/${id}/reject`, { note: rejectNote });
    setRejectDraftId(null);
    setRejectNote("");
    load();
  }

  async function markPickedUp(id: string) {
    await api.patch(`/returns/${id}/picked-up`);
    load();
  }

  async function refund(id: string) {
    await api.patch(`/returns/${id}/refund`);
    load();
  }

  const filtered = filter === "ALL" ? returns : returns.filter((r) => r.status === filter);

  return (
    <div className="space-y-3">
      <div className="flex gap-2 flex-wrap">
        {statusFilters.map((s) => (
          <button
            key={s}
            onClick={() => setFilter(s)}
            className={filter === s ? "tab-glass-active text-xs py-1.5 px-3" : "tab-glass text-xs py-1.5 px-3"}
          >
            {s}
          </button>
        ))}
      </div>

      {filtered.map((r) => (
        <div key={r.id} className="card p-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <p className="font-semibold text-sm flex items-center gap-2">
                <RotateCcw size={14} className="text-brand-blue" />
                {r.orderItem?.product?.name ?? "Item"} x{r.quantity} — Order #{r.orderId.slice(-8)}
              </p>
              <p className="text-xs text-gray-500 dark:text-dark-textMuted mt-0.5">
                {r.buyer?.name ?? "Buyer"} · Requested {new Date(r.requestedAt).toLocaleDateString("en-IN")}
              </p>
              <p className="text-xs text-brand-text/80 mt-1">Reason: {r.reason}</p>
              {r.sellerNote && <p className="text-xs text-gray-400 mt-0.5">Note: {r.sellerNote}</p>}
              {r.refundAmount != null && (
                <p className="text-xs text-brand-blue font-semibold mt-0.5">
                  Refund amount: ₹{r.refundAmount.toLocaleString("en-IN")}
                </p>
              )}
            </div>
            <span className={`text-xs font-semibold px-2 py-1 rounded-full backdrop-blur-sm border ${statusColors[r.status]}`}>
              {r.status.replace(/_/g, " ")}
            </span>
          </div>

          {r.status === "REQUESTED" && (
            <div className="flex gap-2 mt-3 flex-wrap items-center">
              <button onClick={() => approve(r.id)} className="btn-blue text-xs py-1.5 px-3">
                Approve
              </button>
              {rejectDraftId === r.id ? (
                <>
                  <input
                    value={rejectNote}
                    onChange={(e) => setRejectNote(e.target.value)}
                    placeholder="Reason for rejecting"
                    className="input-glass text-xs flex-1 min-w-[160px]"
                  />
                  <button onClick={() => reject(r.id)} className="text-xs py-1.5 px-3 rounded-xl bg-white/50 border border-brand-red/50 text-brand-red font-semibold hover:bg-brand-red hover:text-white transition-all">
                    Confirm reject
                  </button>
                  <button onClick={() => setRejectDraftId(null)} className="text-xs text-gray-400">
                    Cancel
                  </button>
                </>
              ) : (
                <button onClick={() => setRejectDraftId(r.id)} className="text-xs py-1.5 px-3 rounded-xl bg-white/50 border border-brand-red/50 text-brand-red font-semibold hover:bg-brand-red hover:text-white transition-all">
                  Reject
                </button>
              )}
            </div>
          )}
          {r.status === "APPROVED" && (
            <div className="flex gap-2 mt-3">
              <button onClick={() => markPickedUp(r.id)} className="btn-blue text-xs py-1.5 px-3">
                Mark picked up by courier
              </button>
            </div>
          )}
          {r.status === "PICKED_UP" && (
            <div className="flex gap-2 mt-3">
              <button onClick={() => refund(r.id)} className="btn-blue text-xs py-1.5 px-3">
                Process refund
              </button>
            </div>
          )}
        </div>
      ))}
      {returns.length === 0 && <p className="text-sm text-gray-400">No return requests yet.</p>}
      {returns.length > 0 && filtered.length === 0 && <p className="text-sm text-gray-400">No returns with this status.</p>}
    </div>
  );
}
