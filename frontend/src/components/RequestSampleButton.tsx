import { useEffect, useState } from "react";
import { FlaskConical } from "lucide-react";
import { api } from "../api/client";

// Deployment-readiness gap-analysis item (IndiaMART-parity): request a
// sample against an existing inquiry, before committing to a full bulk
// RFQ. Deliberately scoped to one inquiry at a time (one button per
// inquiry row in BuyerDashboard's Inquiries tab) rather than a separate
// top-level "Samples" tab for creation — a sample request only makes
// sense in the context of a specific buyer/seller conversation that's
// already happened.

type SampleStatus = "REQUESTED" | "APPROVED" | "REJECTED" | "SHIPPED" | "DELIVERED";

interface SampleRequest {
  id: string;
  status: SampleStatus;
  sampleType: "FREE" | "PAID";
  price: number | null;
  trackingNumber: string | null;
}

const STATUS_LABELS: Record<SampleStatus, string> = {
  REQUESTED: "Sample requested — awaiting seller response",
  APPROVED: "Sample approved — waiting to ship",
  REJECTED: "Sample request declined",
  SHIPPED: "Sample shipped",
  DELIVERED: "Sample delivered",
};

export default function RequestSampleButton({ inquiryId, productId }: { inquiryId: string; productId?: string }) {
  const [existing, setExisting] = useState<SampleRequest | "loading" | "none">("loading");
  const [showForm, setShowForm] = useState(false);
  const [sampleType, setSampleType] = useState<"FREE" | "PAID">("FREE");
  const [quantity, setQuantity] = useState(1);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    // There's no "get sample requests for this inquiry" endpoint — /mine
    // returns everything for the buyer, filtered client-side here since
    // one inquiry realistically has at most one active sample request at
    // a time and this list is never large enough to matter.
    api
      .get("/samples/mine")
      .then((res) => {
        const match = (res.data as (SampleRequest & { inquiryId: string })[]).find((s) => s.inquiryId === inquiryId);
        setExisting(match ?? "none");
      })
      .catch(() => setExisting("none"));
  }, [inquiryId]);

  async function submit() {
    setSubmitting(true);
    try {
      const res = await api.post("/samples", { inquiryId, productId, sampleType, quantity });
      setExisting(res.data);
      setShowForm(false);
    } finally {
      setSubmitting(false);
    }
  }

  if (existing === "loading") return null;

  if (existing !== "none") {
    return (
      <p className="text-xs text-brand-blue mt-2 flex items-center gap-1">
        <FlaskConical size={12} /> {STATUS_LABELS[existing.status]}
        {existing.trackingNumber ? ` · Tracking: ${existing.trackingNumber}` : ""}
        {existing.status === "APPROVED" && existing.sampleType === "PAID" && existing.price
          ? ` · ₹${existing.price}`
          : ""}
      </p>
    );
  }

  if (!showForm) {
    return (
      <button onClick={() => setShowForm(true)} className="text-xs text-brand-blue underline mt-2 flex items-center gap-1">
        <FlaskConical size={12} /> Request a sample
      </button>
    );
  }

  return (
    <div className="mt-2 p-3 rounded-lg bg-gray-50 dark:bg-dark-border/40 space-y-2">
      <div className="flex gap-2">
        {(["FREE", "PAID"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setSampleType(t)}
            className={sampleType === t ? "tab-glass-active text-xs" : "tab-glass text-xs"}
          >
            {t === "FREE" ? "Free sample" : "Paid sample"}
          </button>
        ))}
        <input
          type="number"
          min={1}
          value={quantity}
          onChange={(e) => setQuantity(Math.max(1, Number(e.target.value)))}
          className="input-glass text-xs w-16"
        />
      </div>
      <div className="flex gap-2">
        <button onClick={submit} disabled={submitting} className="btn-primary text-xs py-1.5 px-3">
          {submitting ? "Sending…" : "Send request"}
        </button>
        <button onClick={() => setShowForm(false)} className="btn-secondary text-xs py-1.5 px-3">
          Cancel
        </button>
      </div>
    </div>
  );
}
