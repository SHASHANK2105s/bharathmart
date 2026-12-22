import { useEffect, useState } from "react";
import { FlaskConical } from "lucide-react";
import { api } from "../../api/client";
import { Pill, TextAction, RowIcon, StatusBadge } from "../shared/ListRow";

type SampleStatus = "REQUESTED" | "APPROVED" | "REJECTED" | "SHIPPED" | "DELIVERED";

interface SampleRequest {
  id: string;
  quantity: number;
  sampleType: "FREE" | "PAID";
  price: number | null;
  status: SampleStatus;
  trackingNumber: string | null;
  buyer: { name: string };
  product: { name: string } | null;
}

const statusColors: Record<SampleStatus, string> = {
  REQUESTED: "bg-brand-yellow/25 text-brand-text dark:text-dark-text border-brand-yellow/30",
  APPROVED: "bg-brand-blue/10 text-brand-blue border-brand-blue/20",
  REJECTED: "bg-gray-100/60 text-gray-500 border-gray-200/60",
  SHIPPED: "bg-purple-100/60 text-purple-700 border-purple-200/60",
  DELIVERED: "bg-green-100/60 text-green-700 border-green-200/60",
};

// Deployment-readiness gap-analysis item (IndiaMART-parity): seller-side
// half of the sample-request flow. Modeled on DisputesTab.tsx's row
// pattern like the other admin/seller queues this session added.
export default function SellerSamplesTab() {
  const [samples, setSamples] = useState<SampleRequest[]>([]);
  const [respondingId, setRespondingId] = useState<string | null>(null);
  const [price, setPrice] = useState("");
  const [note, setNote] = useState("");
  const [trackingById, setTrackingById] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  function load() {
    setErrorMsg("");
    api
      .get<SampleRequest[]>("/samples/seller")
      .then((res) => setSamples(res.data || []))
      .catch((err: any) => setErrorMsg(err?.response?.data?.error || "Could not load sample requests."));
  }

  useEffect(load, []);

  async function respond(id: string, approve: boolean) {
    setBusy(true);
    setErrorMsg("");
    try {
      await api.patch(`/samples/${id}/respond`, {
        approve,
        price: approve && price ? Number(price) : undefined,
        sellerNote: note || undefined,
      });
      setRespondingId(null);
      setPrice("");
      setNote("");
      load();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || "Failed to respond to sample request.");
    } finally {
      setBusy(false);
    }
  }

  async function ship(id: string) {
    setBusy(true);
    setErrorMsg("");
    try {
      await api.patch(`/samples/${id}/ship`, { trackingNumber: trackingById[id] || undefined });
      load();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || "Failed to mark sample as shipped.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      {errorMsg && <div className="card p-3 border-red-300 bg-red-50 text-red-700 text-xs">{errorMsg}</div>}
      {samples.map((s) => (
        <div key={s.id} className="card p-4">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <RowIcon className="bg-brand-blue/10 text-brand-blue">
                <FlaskConical size={16} />
              </RowIcon>
              <div className="min-w-0">
                <p className="font-semibold text-sm">
                  {s.buyer?.name ?? "Buyer"} · {s.sampleType === "FREE" ? "Free" : "Paid"} sample × {s.quantity}
                </p>
                {s.product && <p className="text-xs text-gray-500 dark:text-dark-textMuted truncate">{s.product.name}</p>}
              </div>
            </div>
            <StatusBadge label={s.status} className={statusColors[s.status]} />
          </div>

          {s.status === "REQUESTED" && (
            <div className="mt-3 pt-3 border-t border-white/40 space-y-2">
              {respondingId === s.id ? (
                <>
                  {s.sampleType === "PAID" && (
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="Sample price (₹)"
                      value={price}
                      onChange={(e) => setPrice(e.target.value)}
                      className="input-glass text-sm w-full"
                    />
                  )}
                  <textarea
                    placeholder="Note to buyer (optional)"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    className="input-glass text-sm w-full"
                    rows={2}
                  />
                  <div className="flex gap-2">
                    <Pill variant="primary" disabled={busy || (s.sampleType === "PAID" && !price)} onClick={() => respond(s.id, true)}>
                      Approve
                    </Pill>
                    <TextAction variant="danger" onClick={() => respond(s.id, false)}>
                      Reject
                    </TextAction>
                    <TextAction variant="outline" onClick={() => setRespondingId(null)}>
                      Cancel
                    </TextAction>
                  </div>
                </>
              ) : (
                <Pill variant="primary" onClick={() => setRespondingId(s.id)}>
                  Respond
                </Pill>
              )}
            </div>
          )}

          {s.status === "APPROVED" && (
            <div className="mt-3 pt-3 border-t border-white/40 flex gap-2">
              <input
                placeholder="Tracking number (optional)"
                value={trackingById[s.id] ?? ""}
                onChange={(e) => setTrackingById((prev) => ({ ...prev, [s.id]: e.target.value }))}
                className="input-glass text-sm flex-1"
              />
              <Pill variant="primary" disabled={busy} onClick={() => ship(s.id)}>
                Mark shipped
              </Pill>
            </div>
          )}

          {s.status === "SHIPPED" && s.trackingNumber && (
            <p className="text-xs text-gray-500 dark:text-dark-textMuted mt-2">Tracking: {s.trackingNumber}</p>
          )}
        </div>
      ))}
      {samples.length === 0 && <p className="text-sm text-gray-400">No sample requests yet.</p>}
    </div>
  );
}
