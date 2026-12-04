import { useState } from "react";
import QuotationThreadList from "../QuotationThreadList";

// Inline "Compare Quotes" panel embedded in a buyer's inquiry card
// (BuyerDashboard.tsx). Lazily renders QuotationThreadList (Phase 2:
// negotiation threads, not just flat quotations) so the inquiries tab
// stays fast when nobody has quoted yet.
export default function QuotationsCompare({ inquiryId }: { inquiryId: string }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="mt-3 pt-3 border-t border-white/40">
      <button
        onClick={() => setOpen((v) => !v)}
        className="text-xs py-1 px-2 rounded-lg bg-white/50 border border-brand-blue/40 text-brand-blue font-semibold hover:bg-brand-blue hover:text-white transition-all"
      >
        {open ? "Hide Quotations" : "Compare Quotations"}
      </button>

      {open && (
        <div className="mt-3">
          <QuotationThreadList inquiryId={inquiryId} viewerRole="BUYER" />
        </div>
      )}
    </div>
  );
}
