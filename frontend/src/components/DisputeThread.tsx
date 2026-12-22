import { FormEvent, useEffect, useState } from "react";
import { AlertTriangle, ImageIcon, Video, ShieldAlert } from "lucide-react";
import { api } from "../api/client";
import { openProtectedFile, isSafeDocumentUrl } from "../utils/privateFile";
import { DisputeCase } from "../types";

const statusColors: Record<DisputeCase["status"], string> = {
  OPEN: "bg-brand-yellow/25 text-brand-text dark:text-dark-text border-brand-yellow/30",
  EVIDENCE_SUBMITTED: "bg-brand-blue/10 text-brand-blue border-brand-blue/20",
  UNDER_REVIEW: "bg-purple-100/60 text-purple-700 border-purple-200/60",
  RESOLVED: "bg-green-100/60 text-green-700 border-green-200/60",
};

const statusLabels: Record<DisputeCase["status"], string> = {
  OPEN: "Open",
  EVIDENCE_SUBMITTED: "Evidence submitted",
  UNDER_REVIEW: "Under review",
  RESOLVED: "Resolved",
};

const resolutionLabels: Record<NonNullable<DisputeCase["resolution"]>, string> = {
  REFUND_BUYER: "Refund issued",
  REPLACEMENT: "Replacement approved",
  NO_ACTION: "No action taken",
};

// Order-level dispute panel — buyer and seller both render this (same
// component, `viewerRole` just changes copy/who can open one) below
// OrderTracking in BuyerDashboard.tsx / the seller's own order list.
// Unlike QuotationThreadList (Phase 2), a dispute is 1-per-order (not a
// list of threads) so this renders either "no dispute yet" + an open
// button, or the single live/most-recent one.
export default function DisputeThread({ orderId, viewerRole }: { orderId: string; viewerRole: "BUYER" | "SELLER" }) {
  const [open, setOpen] = useState(false);
  const [dispute, setDispute] = useState<DisputeCase | null | undefined>(undefined); // undefined = not loaded yet
  const [reason, setReason] = useState("");
  const [opening, setOpening] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");

  function load() {
    api
      .get<DisputeCase[]>(`/disputes/order/${orderId}`)
      .then((res) => setDispute(res.data[0] ?? null))
      .catch(() => setDispute(null));
  }

  useEffect(() => {
    if (open && dispute === undefined) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function submitOpen(e: FormEvent) {
    e.preventDefault();
    setOpening(true);
    setError("");
    try {
      const res = await api.post<DisputeCase>("/disputes", { orderId, reason });
      setDispute(res.data);
      setReason("");
    } catch (err: any) {
      setError(err?.response?.data?.error ?? "Couldn't open a dispute. Please try again.");
    } finally {
      setOpening(false);
    }
  }

  async function uploadEvidence(file: File) {
    if (!dispute) return;
    setUploading(true);
    setError("");
    try {
      const formData = new FormData();
      formData.append("disputeEvidence", file);
      const uploadRes = await api.post("/uploads/dispute-evidence", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      await api.post(`/disputes/${dispute.id}/evidence`, { url: uploadRes.data.url, kind: uploadRes.data.kind });
      load();
    } catch {
      setError("Couldn't upload that file. Please try again.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="mt-2">
      <button onClick={() => setOpen((v) => !v)} className="text-xs text-gray-400 hover:text-brand-red inline-flex items-center gap-1">
        <ShieldAlert size={12} />
        {open ? "Hide dispute" : "Report a problem with this order"}
      </button>

      {open && (
        <div className="mt-2 bg-white/40 rounded-lg p-3">
          {dispute === undefined && <p className="text-xs text-gray-400">Loading…</p>}

          {dispute === null && (
            <form onSubmit={submitOpen} className="space-y-2">
              <p className="text-xs text-gray-500 dark:text-dark-textMuted">
                If something's wrong with this order that a return doesn't cover — non-delivery, a damaged item, or a
                disagreement with the {viewerRole === "BUYER" ? "seller" : "buyer"} — open a dispute and an admin will step
                in.
              </p>
              <textarea
                required
                minLength={10}
                placeholder="What went wrong?"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="input-glass w-full"
                rows={2}
              />
              <button type="submit" disabled={opening} className="btn-secondary text-xs disabled:opacity-50">
                {opening ? "Opening…" : "Open dispute"}
              </button>
            </form>
          )}

          {dispute && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-xs font-semibold flex items-center gap-1">
                  <AlertTriangle size={12} className="text-brand-red" /> Dispute #{dispute.id.slice(-6)}
                </span>
                <span className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${statusColors[dispute.status]}`}>
                  {statusLabels[dispute.status]}
                </span>
              </div>
              <p className="text-xs text-gray-600 dark:text-dark-textMuted">{dispute.reason}</p>

              {dispute.status === "RESOLVED" && dispute.resolution && (
                <p className="text-xs font-medium text-green-700">
                  {resolutionLabels[dispute.resolution]}
                  {dispute.resolution === "REFUND_BUYER" && dispute.refundAmount
                    ? ` — ₹${dispute.refundAmount.toLocaleString("en-IN")}`
                    : ""}
                  {dispute.resolutionNote ? `: ${dispute.resolutionNote}` : ""}
                </p>
              )}

              {dispute.evidence.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {dispute.evidence.map((e) => (
                    <button
                      key={e.id}
                      type="button"
                      onClick={() => isSafeDocumentUrl(e.url) && openProtectedFile(api, e.url).catch(() => setError("Failed to open evidence file."))}
                      className="text-[11px] text-brand-blue inline-flex items-center gap-1 bg-white/60 rounded-md px-2 py-1"
                    >
                      {e.kind === "video" ? <Video size={11} /> : <ImageIcon size={11} />} Evidence
                    </button>
                  ))}
                </div>
              )}

              {dispute.status !== "RESOLVED" && (
                <div>
                  <label className="text-xs text-brand-blue hover:underline cursor-pointer">
                    {uploading ? "Uploading…" : "+ Attach photo/video evidence"}
                    <input
                      type="file"
                      accept="image/*,video/*"
                      className="hidden"
                      disabled={uploading}
                      onChange={(e) => e.target.files?.[0] && uploadEvidence(e.target.files[0])}
                    />
                  </label>
                </div>
              )}
            </div>
          )}

          {error && <p className="text-xs text-brand-red">{error}</p>}
        </div>
      )}
    </div>
  );
}
