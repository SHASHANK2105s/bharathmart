import { FormEvent, useEffect, useState } from "react";
import { ChevronDown, ChevronUp, ShieldCheck, FileText } from "lucide-react";
import { api } from "../api/client";
import { Quotation } from "../types";
import { useAuthStore } from "../store/authStore";
import AIQuoteComparison from "./AIQuoteComparison";

const statusColors: Record<Quotation["status"], string> = {
  PENDING: "bg-brand-yellow/25 text-brand-text dark:text-dark-text border-brand-yellow/30",
  ACCEPTED: "bg-green-100/60 text-green-700 border-green-200/60",
  REJECTED: "bg-brand-red/15 text-brand-red border-brand-red/25",
  EXPIRED: "bg-gray-100/60 text-gray-500 dark:text-dark-textMuted border-gray-200/60",
  COUNTERED: "bg-brand-blue/10 text-brand-blue border-brand-blue/20",
};

type CounterForm = { unitPrice: string; moq: string; deliveryTimeDays: string; validUntil: string; terms: string };
const EMPTY_COUNTER: CounterForm = { unitPrice: "", moq: "", deliveryTimeDays: "", validUntil: "", terms: "" };

function summaryLine(q: Quotation) {
  return `₹${q.unitPrice} / unit · MOQ ${q.moq} · ${q.deliveryTimeDays} day delivery`;
}

// One negotiation thread (an original quotation plus however many
// counter-offers it's grown) — renders older offers collapsed under a
// "History" toggle and the current tip prominently, with Accept/Reject/
// Counter actions only when it's the viewer's move.
function ThreadCard({
  thread,
  viewerRole,
  viewerUserId,
  onChanged,
}: {
  thread: Quotation[];
  viewerRole: "BUYER" | "SELLER";
  viewerUserId: string;
  onChanged: () => void;
}) {
  const tip = thread[thread.length - 1];
  const history = thread.slice(0, -1);
  const [showHistory, setShowHistory] = useState(false);
  const [busy, setBusy] = useState(false);
  const [countering, setCountering] = useState(false);
  const [form, setForm] = useState<CounterForm>(EMPTY_COUNTER);
  const [error, setError] = useState("");

  const isMyTurn = tip.status === "PENDING" && tip.proposedByUserId !== viewerUserId;
  const isMyOffer = tip.proposedByUserId === viewerUserId;

  async function act(action: "accept" | "reject") {
    setBusy(true);
    setError("");
    try {
      await api.patch(`/quotations/${tip.id}/${action}`);
      onChanged();
    } catch {
      setError("Couldn't update that offer. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function downloadProforma() {
    setBusy(true);
    setError("");
    try {
      const res = await api.get(`/quotations/${tip.id}/proforma`, { responseType: "blob" });
      const blob = new Blob([res.data], { type: "application/pdf" });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `Proforma_Quotation_${tip.id.slice(-6).toUpperCase()}.pdf`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);
    } catch {
      setError("Could not download Proforma Invoice. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function submitCounter(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.post(`/quotations/${tip.id}/counter`, {
        unitPrice: Number(form.unitPrice),
        moq: Number(form.moq),
        deliveryTimeDays: Number(form.deliveryTimeDays),
        validUntil: form.validUntil,
        terms: form.terms || undefined,
      });
      setForm(EMPTY_COUNTER);
      setCountering(false);
      onChanged();
    } catch (err: any) {
      setError(err?.response?.data?.error ?? "Couldn't send that counter-offer. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="bg-white/40 rounded-lg p-3 space-y-2">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <p className="font-semibold text-sm">{tip.seller?.companyName}</p>
            {tip.seller?.verificationStatus === "VERIFIED" && <ShieldCheck size={13} className="text-brand-blue" />}
          </div>
          <p className="text-sm text-brand-text/80 mt-0.5">{summaryLine(tip)}</p>
          <p className="text-xs text-gray-500 dark:text-dark-textMuted mt-0.5">
            Valid till {new Date(tip.validUntil).toLocaleDateString()}
            {tip.seller?.rating ? ` · ${tip.seller.rating.toFixed(1)}★` : ""}
          </p>
          {tip.terms && <p className="text-xs text-gray-500 dark:text-dark-textMuted mt-0.5">{tip.terms}</p>}
          {isMyOffer && tip.status === "PENDING" && (
            <p className="text-xs text-brand-blue mt-1 font-medium">Waiting for a response…</p>
          )}
        </div>
        <div className="flex flex-col items-end gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={downloadProforma}
              title="Download Official B2B Commercial Proforma Invoice PDF"
              className="text-[11px] py-1 px-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 font-semibold hover:bg-emerald-600 hover:text-white transition-all flex items-center gap-1 shadow-sm"
            >
              <FileText size={12} />
              <span>Proforma PDF</span>
            </button>
            <span className={`text-xs font-semibold px-2 py-1 rounded-full backdrop-blur-sm border ${statusColors[tip.status]}`}>
              {thread.length > 1 && tip.status === "PENDING" ? "COUNTER OFFER" : tip.status}
            </span>
          </div>
          {isMyTurn && (
            <div className="flex gap-1">
              <button
                disabled={busy}
                onClick={() => act("accept")}
                className="text-xs py-1 px-2 rounded-lg bg-brand-blue text-white font-semibold hover:opacity-90 transition-all disabled:opacity-50"
              >
                Accept
              </button>
              <button
                disabled={busy}
                onClick={() => setCountering((v) => !v)}
                className="text-xs py-1 px-2 rounded-lg bg-white/70 border border-brand-blue/40 text-brand-blue font-semibold hover:bg-brand-blue hover:text-white transition-all disabled:opacity-50"
              >
                Counter
              </button>
              <button
                disabled={busy}
                onClick={() => act("reject")}
                className="text-xs py-1 px-2 rounded-lg bg-white/50 border border-gray-300/60 text-gray-500 dark:text-dark-textMuted font-semibold hover:bg-white/80 transition-all disabled:opacity-50"
              >
                Reject
              </button>
            </div>
          )}
        </div>
      </div>

      {history.length > 0 && (
        <div>
          <button
            onClick={() => setShowHistory((v) => !v)}
            className="text-xs text-gray-400 font-medium inline-flex items-center gap-1 hover:text-gray-600"
          >
            {showHistory ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
            {showHistory ? "Hide" : "Show"} negotiation history ({history.length})
          </button>
          {showHistory && (
            <div className="mt-2 space-y-1.5 border-l-2 border-gray-200/70 pl-3">
              {history.map((h) => (
                <div key={h.id} className="text-xs text-gray-500 dark:text-dark-textMuted">
                  <span className="font-semibold">{h.proposedBy === "BUYER" ? "Buyer" : h.seller?.companyName ?? "Seller"}:</span>{" "}
                  {summaryLine(h)}
                  <span className={`ml-1.5 px-1.5 py-0.5 rounded-full border text-[10px] ${statusColors[h.status]}`}>{h.status}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {countering && (
        <form onSubmit={submitCounter} className="grid grid-cols-2 gap-2 pt-2 border-t border-white/40">
          <input
            required
            type="number"
            min="0"
            step="0.01"
            placeholder="Your price (₹)"
            value={form.unitPrice}
            onChange={(e) => setForm((f) => ({ ...f, unitPrice: e.target.value }))}
            className="input-glass"
          />
          <input
            required
            type="number"
            min="1"
            placeholder="Quantity / MOQ"
            value={form.moq}
            onChange={(e) => setForm((f) => ({ ...f, moq: e.target.value }))}
            className="input-glass"
          />
          <input
            required
            type="number"
            min="1"
            placeholder="Delivery time (days)"
            value={form.deliveryTimeDays}
            onChange={(e) => setForm((f) => ({ ...f, deliveryTimeDays: e.target.value }))}
            className="input-glass"
          />
          <input
            required
            type="date"
            value={form.validUntil}
            onChange={(e) => setForm((f) => ({ ...f, validUntil: e.target.value }))}
            className="input-glass"
          />
          <textarea
            placeholder="Terms — optional"
            value={form.terms}
            onChange={(e) => setForm((f) => ({ ...f, terms: e.target.value }))}
            className="input-glass col-span-2"
            rows={2}
          />
          <button
            type="submit"
            disabled={busy}
            className="col-span-2 text-xs py-2 px-3 rounded-lg bg-brand-blue text-white font-semibold hover:opacity-90 transition-all disabled:opacity-50"
          >
            {busy ? "Sending…" : "Send counter-offer"}
          </button>
        </form>
      )}

      {error && <p className="text-xs text-brand-red">{error}</p>}
    </div>
  );
}

// Fetches every Quotation on an inquiry and groups them into negotiation
// threads (by threadRootId ?? id), rendering one ThreadCard per thread —
// each thread is an independent seller's original offer plus however many
// counters it's grown. Used by both QuotationsCompare.tsx (buyer) and
// SendQuotationForm.tsx (seller) so accept/reject/counter behave
// identically on both sides of the negotiation.
export default function QuotationThreadList({ inquiryId, viewerRole }: { inquiryId: string; viewerRole: "BUYER" | "SELLER" }) {
  const { user } = useAuthStore();
  const [quotations, setQuotations] = useState<Quotation[]>([]);
  const [loading, setLoading] = useState(true);

  function load() {
    setLoading(true);
    api
      .get<Quotation[]>(`/inquiries/${inquiryId}/quotations`)
      .then((res) => setQuotations(res.data))
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inquiryId]);

  if (loading) return <p className="text-xs text-gray-400">Loading…</p>;
  if (quotations.length === 0) {
    return (
      <p className="text-xs text-gray-400">
        {viewerRole === "BUYER" ? "No quotation yet — the seller hasn't sent one for this inquiry." : "No quotation sent on this inquiry yet."}
      </p>
    );
  }

  const threads = new Map<string, Quotation[]>();
  for (const q of quotations) {
    const rootId = q.threadRootId ?? q.id;
    if (!threads.has(rootId)) threads.set(rootId, []);
    threads.get(rootId)!.push(q);
  }
  const threadList = Array.from(threads.values()).map((t) => [...t].sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
  // Most recently active thread first.
  threadList.sort((a, b) => b[b.length - 1].createdAt.localeCompare(a[a.length - 1].createdAt));

  return (
    <div className="space-y-2">
      {threadList.map((thread) => (
        <ThreadCard key={thread[0].id} thread={thread} viewerRole={viewerRole} viewerUserId={user?.id ?? ""} onChanged={load} />
      ))}

      {/* AI upgrade package (v4): once there's more than one seller's
          thread to weigh, offer an AI-scored comparison across each
          thread's current tip. Buyer-only — a seller only ever sees their
          own single thread on an inquiry. */}
      {viewerRole === "BUYER" && threadList.length >= 2 && (
        <div className="pt-2">
          <AIQuoteComparison
            quotes={threadList.map((t) => {
              const tip = t[t.length - 1];
              return {
                id: tip.id,
                sellerName: tip.seller?.companyName || "Seller",
                unitPrice: tip.unitPrice,
                moq: tip.moq,
                deliveryTimeDays: tip.deliveryTimeDays,
                validUntil: tip.validUntil,
                terms: tip.terms ?? undefined,
              };
            })}
          />
        </div>
      )}
    </div>
  );
}
