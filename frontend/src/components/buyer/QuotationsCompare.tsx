import { useState } from "react";
import QuotationThreadList from "../QuotationThreadList";

export default function QuotationsCompare({
  inquiryId,
  buyRequirementId,
  defaultOpen = false,
}: {
  inquiryId?: string;
  buyRequirementId?: string;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div className="mt-3 pt-3 border-t border-black/10 dark:border-white/10">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="text-xs py-1 px-2.5 rounded-lg bg-white/60 dark:bg-white/10 border border-brand-blue/40 text-brand-blue font-semibold hover:bg-brand-blue hover:text-white transition-all"
      >
        {open ? "Hide Quotations & Compare" : "Compare Quotations & Negotiate"}
      </button>

      {open && (
        <div className="mt-3">
          <QuotationThreadList
            inquiryId={inquiryId}
            buyRequirementId={buyRequirementId}
            viewerRole="BUYER"
          />
        </div>
      )}
    </div>
  );
}
