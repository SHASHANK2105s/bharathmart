import { useEffect, useState } from "react";
import { AlertTriangle, Clock } from "lucide-react";
import { api } from "../../api/client";
import { openProtectedFile, isSafeDocumentUrl } from "../../utils/privateFile";
import { DisputeCase } from "../../types";
import { Pill, TextAction, RowIcon, StatusBadge } from "./shared";

const statusFilters = ["OPEN", "EVIDENCE_SUBMITTED", "UNDER_REVIEW", "RESOLVED"] as const;

const statusColors: Record<DisputeCase["status"], string> = {
  OPEN: "bg-brand-yellow/25 text-brand-text dark:text-dark-text border-brand-yellow/30",
  EVIDENCE_SUBMITTED: "bg-brand-blue/10 text-brand-blue border-brand-blue/20",
  UNDER_REVIEW: "bg-purple-100/60 text-purple-700 border-purple-200/60",
  RESOLVED: "bg-green-100/60 text-green-700 border-green-200/60",
};

// SLA countdown label — red once overdue, matching the spec's ask for
// "SLA timers" on the triage queue. Purely a display computed from
// slaDueAt; there's no separate reminder job behind this (see the Phase 3
// writeup's "deliberately out of scope").
function slaLabel(slaDueAt: string): { text: string; overdue: boolean } {
  const diffMs = new Date(slaDueAt).getTime() - Date.now();
  const overdue = diffMs < 0;
  const hours = Math.abs(Math.round(diffMs / (60 * 60 * 1000)));
  return { text: overdue ? `${hours}h overdue` : `${hours}h left`, overdue };
}

// Admin (and FINANCE_ADMIN, since resolving can trigger a real refund —
// see dispute.routes.ts's requireRole("ADMIN", "FINANCE_ADMIN")) triage
// queue for DisputeCase (Phase 3 — dispute resolution / buyer
// protection). Modeled directly on ReportsTab.tsx's row pattern.
export default function DisputesTab() {
  const [disputes, setDisputes] = useState<DisputeCase[]>([]);
  const [status, setStatus] = useState<(typeof statusFilters)[number]>("OPEN");
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [resolution, setResolution] = useState<"REFUND_BUYER" | "REPLACEMENT" | "NO_ACTION">("REFUND_BUYER");
  const [resolutionNote, setResolutionNote] = useState("");
  const [refundAmount, setRefundAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [fileError, setFileError] = useState("");
  const [actionError, setActionError] = useState("");

  function load() {
    setActionError("");
    api
      .get<DisputeCase[]>("/disputes", { params: { status } })
      .then((res) => setDisputes(res.data))
      .catch((err: any) => setActionError(err?.response?.data?.error || "Could not load disputes."));
  }

  useEffect(load, [status]);

  async function startReview(id: string) {
    await api.patch(`/disputes/${id}/review`);
    load();
  }

  async function submitResolve(id: string) {
    setBusy(true);
    setActionError("");
    try {
      await api.patch(`/disputes/${id}/resolve`, {
        resolution,
        resolutionNote: resolutionNote || undefined,
        refundAmount: refundAmount ? Number(refundAmount) : undefined,
      });
      setResolvingId(null);
      setResolutionNote("");
      setRefundAmount("");
      load();
    } catch (err: any) {
      setActionError(err?.response?.data?.error || "Could not resolve dispute.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      {actionError && (
        <div className="mb-3 rounded-lg border border-red-200 bg-red-50 dark:bg-red-950/40 dark:border-red-800 px-3 py-2 text-xs text-red-700 dark:text-red-300">
          {actionError}
        </div>
      )}
      <div className="flex gap-1.5 mb-4 flex-wrap">
        {statusFilters.map((s) => (
          <button key={s} onClick={() => setStatus(s)} className={status === s ? "tab-glass-active" : "tab-glass"}>
            {s.replace("_", " ").toLowerCase().replace(/^./, (c) => c.toUpperCase())}
          </button>
        ))}
      </div>

      <div className="space-y-3">
        {fileError && <div className="card p-3 border-red-300 bg-red-50 text-red-700 text-xs">{fileError}</div>}
        {disputes.map((d) => {
          const sla = slaLabel(d.slaDueAt);
          return (
            <div key={d.id} className="card p-4">
              <div className="flex items-center justify-between flex-wrap gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <RowIcon className="bg-brand-red/10 text-brand-red">
                    <AlertTriangle size={16} />
                  </RowIcon>
                  <div className="min-w-0">
                    <p className="font-semibold text-sm">
                      Order #{d.orderId.slice(-8)} · {d.seller?.companyName ?? "Seller"}
                    </p>
                    <p className="text-xs text-gray-500 dark:text-dark-textMuted truncate">{d.reason}</p>
                    <p className="text-xs text-gray-400 mt-1">
                      Opened by {d.openedBy === "BUYER" ? d.buyer?.name ?? "buyer" : d.seller?.companyName ?? "seller"} ·{" "}
                      {d.evidence.length} evidence item{d.evidence.length === 1 ? "" : "s"}
                    </p>
                    {d.evidence.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {d.evidence.map((ev) => {
                          const canOpen = isSafeDocumentUrl(ev.url);
                          return (
                            <button
                              key={ev.id}
                              type="button"
                              disabled={!canOpen}
                              onClick={() => canOpen && openProtectedFile(api, ev.url).catch(() => setFileError("Failed to open evidence file."))}
                              className="inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-lg bg-brand-blue/10 text-brand-blue border border-brand-blue/20 hover:underline disabled:opacity-50"
                            >
                              <span className="uppercase font-bold text-[10px]">{ev.kind}</span>
                              {ev.note ? <span className="truncate max-w-[180px]">{ev.note}</span> : <span>View attachment</span>}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <StatusBadge label={d.status.replace("_", " ")} className={statusColors[d.status]} />
                  {d.status !== "RESOLVED" && (
                    <span className={`text-xs font-semibold flex items-center gap-1 ${sla.overdue ? "text-brand-red" : "text-gray-400"}`}>
                      <Clock size={12} /> {sla.text}
                    </span>
                  )}
                </div>
              </div>

              {d.status === "RESOLVED" && d.resolution && (
                <p className="text-xs font-medium text-green-700 mt-2">
                  {d.resolution === "REFUND_BUYER" && `Refunded ₹${(d.refundAmount ?? 0).toLocaleString("en-IN")}`}
                  {d.resolution === "REPLACEMENT" && "Replacement approved"}
                  {d.resolution === "NO_ACTION" && "No action taken"}
                  {d.resolutionNote ? ` — ${d.resolutionNote}` : ""}
                </p>
              )}

              {d.status !== "RESOLVED" && (
                <div className="flex items-center gap-3 mt-3 flex-wrap">
                  {d.status !== "UNDER_REVIEW" && (
                    <TextAction variant="outline" onClick={() => startReview(d.id)}>
                      Start review
                    </TextAction>
                  )}
                  <Pill variant="primary" onClick={() => setResolvingId(resolvingId === d.id ? null : d.id)}>
                    Resolve
                  </Pill>
                </div>
              )}

              {resolvingId === d.id && (
                <div className="mt-3 pt-3 border-t border-white/40 space-y-2">
                  <div className="flex gap-2 flex-wrap">
                    {(["REFUND_BUYER", "REPLACEMENT", "NO_ACTION"] as const).map((r) => (
                      <button
                        key={r}
                        onClick={() => setResolution(r)}
                        className={resolution === r ? "tab-glass-active text-xs" : "tab-glass text-xs"}
                      >
                        {r === "REFUND_BUYER" ? "Refund buyer" : r === "REPLACEMENT" ? "Replacement" : "No action"}
                      </button>
                    ))}
                  </div>
                  {resolution === "REFUND_BUYER" && (
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder={`Amount — defaults to full order total (₹${d.order?.totalAmount ?? 0})`}
                      value={refundAmount}
                      onChange={(e) => setRefundAmount(e.target.value)}
                      className="input-glass text-sm w-full"
                    />
                  )}
                  <textarea
                    placeholder="Note to both parties (optional)"
                    value={resolutionNote}
                    onChange={(e) => setResolutionNote(e.target.value)}
                    className="input-glass text-sm w-full"
                    rows={2}
                  />
                  <div className="flex gap-2">
                    <Pill variant="primary" disabled={busy} onClick={() => submitResolve(d.id)}>
                      {busy ? "Submitting…" : "Confirm resolution"}
                    </Pill>
                    <TextAction variant="outline" onClick={() => setResolvingId(null)}>
                      Cancel
                    </TextAction>
                  </div>
                </div>
              )}
            </div>
          );
        })}
        {disputes.length === 0 && <p className="text-sm text-gray-400">No disputes in this status.</p>}
      </div>
    </div>
  );
}
