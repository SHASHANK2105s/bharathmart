import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Search, Check, Truck, PackageCheck, Clock, MapPinned, X, RotateCcw, PackageSearch, Navigation, QrCode } from "lucide-react";
import { api } from "../api/client";
import { useSeo } from "../utils/useSeo";

interface TrackingEvent {
  status: string;
  description: string;
  timestamp: string;
}

interface TrackedOrder {
  id: string;
  status: string;
  sellerName: string;
  items: { name: string; image: string | null; quantity: number }[];
  createdAt: string;
  confirmedAt: string | null;
  shippedAt: string | null;
  outForDeliveryAt: string | null;
  deliveredAt: string | null;
  cancelledAt: string | null;
  estimatedDeliveryAt: string | null;
  trackingNumber: string | null;
  carrier: string | null;
  returnReason: string | null;
  trackingTimeline?: TrackingEvent[];
}

const STEPS: { key: string; label: string; icon: typeof Clock }[] = [
  { key: "PLACED", label: "Placed", icon: Clock },
  { key: "CONFIRMED", label: "Confirmed", icon: Check },
  { key: "SHIPPED", label: "Shipped", icon: Truck },
  { key: "OUT_FOR_DELIVERY", label: "Out for delivery", icon: MapPinned },
  { key: "DELIVERED", label: "Delivered", icon: PackageCheck },
];

// Public guest order tracking (gap-analysis item — Amazon-style "track
// your package with order number + email/phone", no account required).
export default function TrackOrder() {
  useSeo({
    title: "Track Order & Live Courier Status",
    description: "Track your BharathMart package, courier AWB scans, Digital Product Passport, and delivery ETA.",
    canonical: "/track-order",
  });
  const [searchParams] = useSearchParams();
  const [orderId, setOrderId] = useState("");
  const [contact, setContact] = useState("");
  const [result, setResult] = useState<TrackedOrder | null>(null);
  const [liveTelemetry, setLiveTelemetry] = useState<any>(null);
  const [dppCode, setDppCode] = useState("");
  const [dppInfo, setDppInfo] = useState<any>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const token = searchParams.get("token")?.trim();
    if (!token) return;
    api.get(`/edge/tracking/public/${encodeURIComponent(token)}`).then((r) => setLiveTelemetry(r.data)).catch(() => undefined);
  }, [searchParams]);

  async function handleTrack(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    setResult(null);
    try {
      const res = await api.get("/orders/track", { params: { orderId: orderId.trim(), contact: contact.trim() } });
      setResult(res.data);
    } catch (err: any) {
      setError(err?.response?.data?.error ?? "Couldn't find that order — check the order ID and contact details.");
    } finally {
      setLoading(false);
    }
  }

  async function handleDppScan(e: React.FormEvent) {
    e.preventDefault();
    if (!dppCode.trim()) return;
    setDppInfo(null);
    try {
      const res = await api.get(`/future/asset-passports/scan/${encodeURIComponent(dppCode.trim())}`);
      setDppInfo(res.data);
    } catch {
      setError("Digital Asset Passport code not found.");
    }
  }

  const currentIndex = result ? STEPS.findIndex((s) => s.key === result.status) : -1;
  const timestamps: Record<string, string | null | undefined> = result
    ? {
        PLACED: result.createdAt,
        CONFIRMED: result.confirmedAt,
        SHIPPED: result.shippedAt,
        OUT_FOR_DELIVERY: result.outForDeliveryAt,
        DELIVERED: result.deliveredAt,
      }
    : {};

  return (
    <div className="max-w-2xl mx-auto px-4 py-10">
      <h1 className="font-display font-bold text-2xl mb-1 flex items-center gap-2">
        <Search className="text-brand-blue" size={22} /> Track Your Order
      </h1>
      <p className="text-sm text-gray-500 dark:text-dark-textMuted mb-6">No account needed — just your order ID and the email or phone you used to order.</p>

      <form onSubmit={handleTrack} className="card p-5 mb-6 space-y-3">
        <input
          value={orderId}
          onChange={(e) => setOrderId(e.target.value)}
          placeholder="Order ID"
          required
          className="input-glass w-full"
        />
        <input
          value={contact}
          onChange={(e) => setContact(e.target.value)}
          placeholder="Email or phone used to place the order"
          required
          className="input-glass w-full"
        />
        <button type="submit" disabled={loading} className="btn-primary w-full">
          {loading ? "Searching…" : "Track Order"}
        </button>
      </form>

      <form onSubmit={handleDppScan} className="card p-4 mb-6 flex flex-wrap gap-2 items-center">
        <QrCode size={18} className="text-emerald-600 shrink-0" />
        <input
          value={dppCode}
          onChange={(e) => setDppCode(e.target.value)}
          placeholder="Or scan Machinery QR Passport Code (BM-DPP-...)"
          className="input-glass flex-1 text-xs"
        />
        <button type="submit" className="btn-secondary text-xs">Scan Passport</button>
      </form>

      {dppInfo?.passport && (
        <div className="card p-4 mb-6 border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/30 text-xs space-y-1">
          <div className="font-bold text-sm text-brand-blue dark:text-blue-300">
            {dppInfo.passport.productName} — {dppInfo.passport.passportCode}
          </div>
          <p className="text-slate-600 dark:text-slate-300">
            Serial: {dppInfo.passport.serialNumber || "N/A"} • Compatible Spares: {dppInfo.compatibleSpares?.length || 0}
          </p>
        </div>
      )}

      {error && <p className="text-brand-red text-sm text-center mb-6">{error}</p>}

      {liveTelemetry && (
        <div className="card p-4 mb-6 border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-sm text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
              <Navigation size={15} /> Live {liveTelemetry.entityType === "WORK_ORDER" ? "Engineer" : "Dispatch"} Telemetry
            </span>
            <span className="text-xs font-bold px-2 py-0.5 rounded bg-emerald-600 text-white">
              ETA {liveTelemetry.etaMinutes} min
            </span>
          </div>
          <p className="text-xs text-slate-700 dark:text-slate-300 mt-1">
            Assigned: <strong>{liveTelemetry.courierOrTechName}</strong> • GPS {Number(liveTelemetry.lat).toFixed(4)}, {Number(liveTelemetry.lng).toFixed(4)}
            {liveTelemetry.statusNote ? ` — ${liveTelemetry.statusNote}` : ""}
          </p>
        </div>
      )}

      {result && (
        <div className="card p-5">
          <p className="font-semibold text-sm">Order #{result.id.slice(-8)} — {result.sellerName}</p>
          <div className="mt-2 space-y-1">
            {result.items.map((item, i) => (
              <p key={i} className="text-xs text-gray-500 dark:text-dark-textMuted">{item.name} x {item.quantity}</p>
            ))}
          </div>

          {result.status === "CANCELLED" ? (
            <div className="flex items-center gap-2 text-brand-red text-sm mt-4">
              <X size={16} /> Order cancelled
              {result.cancelledAt && ` on ${new Date(result.cancelledAt).toLocaleDateString("en-IN")}`}
            </div>
          ) : result.returnReason ? (
            <div className="flex items-center gap-2 text-brand-blue text-sm mt-4">
              <RotateCcw size={16} /> Return requested — "{result.returnReason}"
            </div>
          ) : (
            <>
              <div className="flex items-center mt-5">
                {STEPS.map((step, i) => {
                  const Icon = step.icon;
                  const done = i <= currentIndex;
                  const ts = timestamps[step.key];
                  return (
                    <div key={step.key} className="flex items-center flex-1 last:flex-none">
                      <div className="flex flex-col items-center gap-1">
                        <div
                          className={`w-7 h-7 rounded-full flex items-center justify-center border ${
                            done ? "bg-brand-blue border-brand-blue text-white" : "bg-white/50 border-gray-300 dark:border-dark-border text-gray-300"
                          }`}
                        >
                          <Icon size={13} />
                        </div>
                        <span className={`text-[11px] font-medium ${done ? "text-brand-blue" : "text-gray-400"}`}>{step.label}</span>
                        {ts && <span className="text-[10px] text-gray-400">{new Date(ts).toLocaleDateString("en-IN")}</span>}
                      </div>
                      {i < STEPS.length - 1 && (
                        <div className={`h-0.5 flex-1 mx-1 -mt-5 ${i < currentIndex ? "bg-brand-blue" : "bg-gray-200 dark:bg-dark-surface2"}`} />
                      )}
                    </div>
                  );
                })}
              </div>
              {result.trackingNumber && (
                <p className="text-xs text-gray-500 dark:text-dark-textMuted mt-3">
                  Tracking: <span className="font-mono">{result.trackingNumber}</span>
                  {result.carrier && ` via ${result.carrier}`}
                </p>
              )}
              {result.trackingTimeline && result.trackingTimeline.length > 0 && (
                <div className="mt-4 pt-3 border-t border-white/40">
                  <p className="text-xs font-semibold text-brand-text/70 flex items-center gap-1.5 mb-2">
                    <PackageSearch size={13} /> Courier tracking timeline
                  </p>
                  <div className="space-y-2.5">
                    {result.trackingTimeline
                      .slice()
                      .reverse()
                      .map((event, i) => (
                        <div key={i} className="flex gap-2.5 text-xs">
                          <div className="flex flex-col items-center pt-0.5">
                            <div className={`w-2 h-2 rounded-full ${i === 0 ? "bg-brand-blue" : "bg-gray-300"}`} />
                            {i < result.trackingTimeline!.length - 1 && <div className="w-px flex-1 bg-gray-200 dark:bg-dark-surface2 mt-1" />}
                          </div>
                          <div className="pb-2">
                            <p className={`font-semibold ${i === 0 ? "text-brand-blue" : "text-brand-text/80"}`}>{event.status}</p>
                            <p className="text-gray-500 dark:text-dark-textMuted">{event.description}</p>
                            <p className="text-[10px] text-gray-400 mt-0.5">
                              {new Date(event.timestamp).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
                            </p>
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              )}
              {result.status !== "DELIVERED" && result.estimatedDeliveryAt && (
                <p className="text-xs text-gray-400 mt-1">
                  Estimated delivery: {new Date(result.estimatedDeliveryAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
                </p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
