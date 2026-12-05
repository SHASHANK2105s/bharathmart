import { useEffect, useState } from "react";
import { RotateCcw } from "lucide-react";
import { api } from "../../api/client";
import { ReturnRequest } from "../../types";

// Admin/Finance-Admin view of the SAME return/refund pipeline sellers work
// through in components/seller/ReturnsTab.tsx — this one is platform-wide
// (every seller's return requests, not just one seller's own) and is what
// makes "embed the finance admin account into return payments" actually
// true: without this tab, FINANCE_ADMIN had backend permission on
// /returns/* (see returns.routes.ts) but nowhere in the UI to use it.
// Same status lifecycle, same actions — just a wider "whose orders" scope
// and a seller name shown per row since that's no longer implicit.
const statusColors: Record<string, string> = {
  REQUESTED: "bg-brand-yellow/25 text-brand-text border-brand-yellow/30",
  APPROVED: "bg-brand-blue/15 text-brand-blue border-brand-blue/25",
  REJECTED: "bg-brand-red/10 text-brand-red border-brand-red/25",
  PICKED_UP: "bg-brand-blue/15 text-brand-blue border-brand-blue/25",
  REFUNDED: "bg-green-100/60 text-green-700 border-green-200/60",
};

const statusFilters = ["ALL", "REQUESTED", "APPROVED", "PICKED_UP", "REFUNDED", "REJECTED"] as const;

export default function ReturnsRefundsTab() {
  const [returns, setReturns] = useState<ReturnRequest[]>([]);
  const [filter, setFilter] = useState<(typeof statusFilters)[number]>("ALL");
  const [rejectDraftId, setRejectDraftId] = useState<string | null>(null);
  const [rejectNote, setRejectNote] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");

  function load() {
    setError("");
    api
      .get("/returns/seller")
      .then((res) => setReturns(res.data))
      .catch((err: any) => setError(err?.response?.data?.error || "Failed to load return requests."));
  }

  useEffect(() => {
    load();
  }, []);

  async function run(id: string, action: () => Promise<unknown>) {
    setError("");
    setBusyId(id);
    try {
      await action();
      load();
    } catch (err: any) {
      setError(err?.response?.data?.error ?? "That action didn't go through — try again.");
    } finally {
      setBusyId(null);
    }
  }

  const approve = (id: string) => run(id, () => api.patch(`/returns/${id}/approve`));
  const reject = (id: string) =>
    run(id, () => api.patch(`/returns/${id}/reject`, { note: rejectNote })).then(() => {
      setRejectDraftId(null);
      setRejectNote("");
    });
  const markPickedUp = (id: string) => run(id, () => api.patch(`/returns/${id}/picked-up`));
  const refund = (id: string) => run(id, () => api.patch(`/returns/${id}/refund`));

  const filtered = filter === "ALL" ? returns : returns.filter((r) => r.status === filter);
  const awaitingRefundCount = returns.filter((r) => r.status === "PICKED_UP").length;

  return (
    <div className="space-y-4">
      <p className="text-xs text-gray-500">
        Every buyer return request across every seller, at whatever stage it's in — approve/reject and pickup are
        normally a seller's own call, but finance can step in on any of them, and the refund step (the actual money
        movement back to the buyer) is squarely finance's job.
      </p>

      {awaitingRefundCount > 0 && (
        <div className="card p-3 border-brand-yellow/40 text-xs">
          <span className="font-semibold">{awaitingRefundCount}</span> return{awaitingRefundCount === 1 ? "" : "s"}{" "}
          picked up and waiting on the refund step.
        </div>
      )}
      {error && <p className="text-brand-red text-xs">{error}</p>}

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

      <div className="space-y-3">
        {filtered.length === 0 && (
          <p className="text-sm text-gray-400">No return requests match this status filter.</p>
        )}
        {filtered.map((r) => (
          <div key={r.id} className="card p-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div>
                <p className="font-semibold text-sm flex items-center gap-2">
                  <RotateCcw size={14} className="text-brand-blue" />
                  {r.orderItem?.product?.name ?? "Item"} x{r.quantity} — Order #{r.orderId.slice(-8)}
                </p>
                <p className="text-xs text-gray-500 mt-0.5">
                  {r.buyer?.name ?? "Buyer"}
                  {(r.order?.seller?.companyName) ? ` · Sold by ${r.order.seller.companyName}` : ""} ·
                  Requested {new Date(r.requestedAt).toLocaleDateString("en-IN")}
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
                <button disabled={busyId === r.id} onClick={() => approve(r.id)} className="btn-blue text-xs py-1.5 px-3 disabled:opacity-60">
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
                    <button
                      disabled={busyId === r.id || !rejectNote.trim()}
                      onClick={() => reject(r.id)}
                      className="text-xs py-1.5 px-3 rounded-xl bg-white/50 border border-brand-red/50 text-brand-red font-semibold hover:bg-brand-red hover:text-white transition-all disabled:opacity-60"
                    >
                      Confirm reject
                    </button>
                    <button onClick={() => setRejectDraftId(null)} className="text-xs text-gray-400">
                      Cancel
                    </button>
                  </>
                ) : (
                  <button
                    onClick={() => setRejectDraftId(r.id)}
                    className="text-xs py-1.5 px-3 rounded-xl bg-white/50 border border-brand-red/50 text-brand-red font-semibold hover:bg-brand-red hover:text-white transition-all"
                  >
                    Reject
                  </button>
                )}
              </div>
            )}
            {r.status === "APPROVED" && (
              <div className="flex gap-2 mt-3">
                <button disabled={busyId === r.id} onClick={() => markPickedUp(r.id)} className="btn-blue text-xs py-1.5 px-3 disabled:opacity-60">
                  Mark picked up by courier
                </button>
              </div>
            )}
            {r.status === "PICKED_UP" && (
              <div className="flex gap-2 mt-3">
                <button disabled={busyId === r.id} onClick={() => refund(r.id)} className="btn-blue text-xs py-1.5 px-3 disabled:opacity-60">
                  {busyId === r.id ? "Processing…" : "Process refund"}
                </button>
              </div>
            )}
          </div>
        ))}
        {returns.length === 0 && <p className="text-sm text-gray-400">No return requests yet.</p>}
        {returns.length > 0 && filtered.length === 0 && <p className="text-sm text-gray-400">No returns with this status.</p>}
      </div>
    </div>
  );
}
