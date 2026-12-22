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
  const [warrantyClaims, setWarrantyClaims] = useState<any[]>([]);
  const [filter, setFilter] = useState<(typeof statusFilters)[number]>("ALL");
  const [rejectDraftId, setRejectDraftId] = useState<string | null>(null);
  const [rejectNote, setRejectNote] = useState("");
  const [inspectDraftId, setInspectDraftId] = useState<string | null>(null);
  const [inspectOutcome, setInspectOutcome] = useState<"PASSED" | "FAILED" | "PARTIAL_PASS">("PASSED");
  const [inspectNote, setInspectNote] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState("");

  function load() {
    setActionErr("");
    api.get("/returns/seller").then((res) => setReturns(res.data)).catch(() => {});
    api.get("/returns/warranty/mine").then((res) => setWarrantyClaims(res.data?.claims || [])).catch(() => {});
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
    if (!confirm("Confirm processing this refund? This immediately initiates gateway/ledger refund execution.")) return;
    setBusyId(id);
    setActionErr("");
    try {
      await api.patch(`/returns/${id}/refund`);
      load();
    } catch (err: any) {
      setActionErr(err?.response?.data?.error || "Failed to process refund.");
    } finally {
      setBusyId(null);
    }
  }

  async function inspectReturn(id: string) {
    setInspectDraftId(inspectDraftId === id ? null : id);
  }

  async function submitInspection(id: string) {
    setActionErr("");
    try {
      await api.patch(`/returns/${id}/inspect`, { inspectionStatus: inspectOutcome, inspectionNote: inspectNote.trim() || undefined });
      setInspectDraftId(null);
      setInspectNote("");
      load();
    } catch (err: any) {
      setActionErr(err?.response?.data?.error || "Failed to record QC inspection.");
    }
  }

  async function replaceReturn(id: string) {
    if (!confirm("Issue a 0-INR replacement/exchange order for this RMA?")) return;
    setActionErr("");
    try {
      await api.post(`/returns/${id}/replace`);
      load();
    } catch (err: any) {
      setActionErr(err?.response?.data?.error || "Failed to issue replacement order.");
    }
  }

  async function updateWarrantyClaim(id: string, status: string) {
    setActionErr("");
    try {
      await api.patch(`/returns/warranty/claims/${id}`, { status });
      load();
    } catch (err: any) {
      setActionErr(err?.response?.data?.error || "Failed to update warranty claim.");
    }
  }

  const filtered = filter === "ALL" ? returns : returns.filter((r) => r.status === filter);

  return (
    <div className="space-y-3">
      {actionErr && <div className="card p-3 bg-red-50 border-red-200 text-red-700 text-xs">{actionErr}</div>}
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
              <p className="text-xs text-slate-700 dark:text-slate-300 mt-1">Reason: {r.reason}</p>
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
                  <button onClick={() => reject(r.id)} className="text-xs py-1.5 px-3 rounded-xl bg-white dark:bg-slate-800 border border-brand-red/50 text-brand-red font-semibold hover:bg-brand-red hover:text-white transition-all">
                    Confirm reject
                  </button>
                  <button onClick={() => setRejectDraftId(null)} className="text-xs text-gray-400">
                    Cancel
                  </button>
                </>
              ) : (
                <button onClick={() => setRejectDraftId(r.id)} className="text-xs py-1.5 px-3 rounded-xl bg-white dark:bg-slate-800 border border-brand-red/50 text-brand-red font-semibold hover:bg-brand-red hover:text-white transition-all">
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
            <div className="mt-3 space-y-2">
              <div className="flex gap-2 flex-wrap">
                <button onClick={() => inspectReturn(r.id)} className="tab-glass text-xs py-1.5 px-3">
                  Record QC Inspection
                </button>
                <button onClick={() => replaceReturn(r.id)} className="tab-glass text-xs py-1.5 px-3">
                  Issue Replacement Order
                </button>
                <button disabled={busyId === r.id} onClick={() => refund(r.id)} className="btn-blue text-xs py-1.5 px-3 disabled:opacity-50">
                  {busyId === r.id ? "Refunding…" : "Process refund"}
                </button>
              </div>
              {inspectDraftId === r.id && (
                <div className="flex flex-wrap gap-2 items-center p-2.5 rounded-xl bg-black/5 dark:bg-white/5 text-xs">
                  <select value={inspectOutcome} onChange={(e) => setInspectOutcome(e.target.value as any)} className="input-glass text-xs">
                    <option value="PASSED">PASSED</option>
                    <option value="FAILED">FAILED</option>
                    <option value="PARTIAL_PASS">PARTIAL_PASS</option>
                  </select>
                  <input
                    value={inspectNote}
                    onChange={(e) => setInspectNote(e.target.value)}
                    placeholder="Inspection notes (optional)"
                    className="input-glass text-xs flex-1 min-w-[160px]"
                  />
                  <button type="button" onClick={() => submitInspection(r.id)} className="btn-blue text-xs py-1.5 px-3">
                    Save QC
                  </button>
                  <button type="button" onClick={() => setInspectDraftId(null)} className="text-xs text-gray-400">
                    Cancel
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      ))}
      {returns.length === 0 && <p className="text-sm text-gray-400">No return requests yet.</p>}
      {returns.length > 0 && filtered.length === 0 && <p className="text-sm text-gray-400">No returns with this status.</p>}

      {warrantyClaims.length > 0 && (
        <div className="card p-4 space-y-2 text-xs">
          <h4 className="font-bold">Warranty &amp; Transit Damage Claims ({warrantyClaims.length})</h4>
          {warrantyClaims.map((w: any) => (
            <div key={w.id} className="flex flex-wrap justify-between items-center border-b pb-1.5 gap-2">
              <span><strong className="font-mono">{w.claimNumber}</strong> ({w.claimType}) — {w.issueDescription} [{w.status}]</span>
              {w.status === "SUBMITTED" && (
                <div className="flex gap-1.5">
                  <button onClick={() => updateWarrantyClaim(w.id, "APPROVED")} className="btn-blue text-[11px] px-2 py-0.5">Approve</button>
                  <button onClick={() => updateWarrantyClaim(w.id, "REJECTED")} className="tab-glass text-[11px] px-2 py-0.5 text-red-600">Reject</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
