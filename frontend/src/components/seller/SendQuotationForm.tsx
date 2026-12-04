import { FormEvent, useState } from "react";
import { api } from "../../api/client";
import QuotationThreadList from "../QuotationThreadList";

// Inline "Send Quotation" panel embedded in a seller's lead-inbox card
// (SellerDashboard.tsx). The negotiation thread itself (Phase 2 — history,
// accept/reject/counter) is rendered by the shared QuotationThreadList;
// this component only owns the "send a brand-new quotation" form below it
// — that's always the ROOT of a fresh thread, never a counter-offer (a
// counter goes through QuotationThreadList's own Counter button on an
// existing thread's tip instead).
export default function SendQuotationForm({ inquiryId }: { inquiryId: string }) {
  const [open, setOpen] = useState(false);
  const [unitPrice, setUnitPrice] = useState("");
  const [moq, setMoq] = useState("");
  const [deliveryTimeDays, setDeliveryTimeDays] = useState("");
  const [validUntil, setValidUntil] = useState("");
  const [terms, setTerms] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState("");
  // Bumped after a successful send so QuotationThreadList (which owns its
  // own fetch, keyed by inquiryId) remounts and picks up the new thread —
  // simpler than threading a refresh callback through a component that's
  // also reused, unchanged, by the buyer side.
  const [refreshKey, setRefreshKey] = useState(0);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setStatus("sending");
    setErrorMessage("");
    try {
      await api.post(`/inquiries/${inquiryId}/quotations`, {
        unitPrice: Number(unitPrice),
        moq: Number(moq),
        deliveryTimeDays: Number(deliveryTimeDays),
        validUntil,
        terms: terms || undefined,
      });
      setUnitPrice("");
      setMoq("");
      setDeliveryTimeDays("");
      setValidUntil("");
      setTerms("");
      setStatus("idle");
      setRefreshKey((k) => k + 1);
    } catch (err: any) {
      setErrorMessage(
        err?.response?.status === 402
          ? err.response.data?.error ?? "You've used all the leads included in your plan this month."
          : "Couldn't send that quotation. Please try again."
      );
      setStatus("error");
    }
  }

  return (
    <div className="mt-3 pt-3 border-t border-white/40">
      <button
        onClick={() => setOpen((v) => !v)}
        className="text-xs py-1 px-2 rounded-lg bg-white/50 border border-brand-blue/40 text-brand-blue font-semibold hover:bg-brand-blue hover:text-white transition-all"
      >
        {open ? "Hide Quotations" : "Send / View Quotation"}
      </button>

      {open && (
        <div className="mt-3 space-y-3">
          <QuotationThreadList key={refreshKey} inquiryId={inquiryId} viewerRole="SELLER" />

          <form onSubmit={submit} className="grid grid-cols-2 gap-2">
            <input
              required
              type="number"
              min="0"
              step="0.01"
              placeholder="Unit price (₹)"
              value={unitPrice}
              onChange={(e) => setUnitPrice(e.target.value)}
              className="input-glass"
            />
            <input
              required
              type="number"
              min="1"
              placeholder="MOQ"
              value={moq}
              onChange={(e) => setMoq(e.target.value)}
              className="input-glass"
            />
            <input
              required
              type="number"
              min="1"
              placeholder="Delivery time (days)"
              value={deliveryTimeDays}
              onChange={(e) => setDeliveryTimeDays(e.target.value)}
              className="input-glass"
            />
            <input
              required
              type="date"
              value={validUntil}
              onChange={(e) => setValidUntil(e.target.value)}
              className="input-glass"
            />
            <textarea
              placeholder="Terms (payment, warranty, etc.) — optional"
              value={terms}
              onChange={(e) => setTerms(e.target.value)}
              className="input-glass col-span-2"
              rows={2}
            />
            <button
              type="submit"
              disabled={status === "sending"}
              className="col-span-2 text-xs py-2 px-3 rounded-lg bg-brand-blue text-white font-semibold hover:opacity-90 transition-all disabled:opacity-50"
            >
              {status === "sending" ? "Sending…" : "Send Quotation"}
            </button>
            {status === "error" && <p className="col-span-2 text-xs text-brand-red">{errorMessage}</p>}
          </form>
        </div>
      )}
    </div>
  );
}
