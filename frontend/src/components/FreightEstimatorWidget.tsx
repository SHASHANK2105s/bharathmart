import { FormEvent, useState } from "react";
import { Truck } from "lucide-react";
import { api } from "../api/client";

export default function FreightEstimatorWidget({
  productId,
  originCity,
  defaultWeightKg,
  lengthCm,
  widthCm,
  heightCm,
}: {
  productId: string;
  originCity?: string | null;
  defaultWeightKg?: number | null;
  lengthCm?: number | null;
  widthCm?: number | null;
  heightCm?: number | null;
}) {
  const [open, setOpen] = useState(false);
  const [destCity, setDestCity] = useState("");
  const [destPin, setDestPin] = useState("");
  const [weightKg, setWeightKg] = useState(String(defaultWeightKg || 25));
  const [craneRequired, setCraneRequired] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [err, setErr] = useState("");

  async function calculate(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setErr("");
    try {
      const { data } = await api.post("/freight/estimate", {
        productId,
        originCity: originCity || "Coimbatore",
        originPincode: "641022",
        destinationCity: destCity.trim() || "Destination",
        destinationPincode: destPin.trim(),
        weightKg: Number(weightKg) || 25,
        lengthCm: lengthCm || undefined,
        widthCm: widthCm || undefined,
        heightCm: heightCm || undefined,
        craneRequired,
      });
      setResult(data.breakdown);
    } catch (e: any) {
      setErr(e?.response?.data?.error || "Enter a valid 6-digit destination PIN code.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="my-3">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="text-xs font-bold text-brand-blue hover:underline inline-flex items-center gap-1.5"
      >
        <Truck size={14} /> {open ? "Hide LTL / FTL Freight Calculator" : "Estimate LTL / Heavy Machinery Freight"}
      </button>

      {open && (
        <form onSubmit={calculate} className="mt-2 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 space-y-2.5 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              required
              placeholder="Destination City"
              value={destCity}
              onChange={(e) => setDestCity(e.target.value)}
              className="input-glass text-xs"
            />
            <input
              required
              placeholder="6-digit Dest PIN"
              maxLength={6}
              value={destPin}
              onChange={(e) => setDestPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
              className="input-glass text-xs"
            />
            <input
              required
              type="number"
              min="1"
              placeholder="Weight (kg)"
              value={weightKg}
              onChange={(e) => setWeightKg(e.target.value)}
              className="input-glass text-xs"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={craneRequired} onChange={(e) => setCraneRequired(e.target.checked)} />
              <span>Require hydraulic tail-lift / crane unloading</span>
            </label>
            <button type="submit" disabled={loading} className="btn-primary text-xs py-1.5 px-3">
              {loading ? "Calculating…" : "Calculate Freight"}
            </button>
          </div>
          {err && <p className="text-red-500">{err}</p>}
          {result && (
            <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 space-y-1">
              <p className="font-bold text-emerald-700 dark:text-emerald-400">
                {result.freightMode} ({result.carrierName}): ₹{Number(result.estimatedCostInr).toLocaleString("en-IN")} · ~{result.estimatedDays} business days
              </p>
              <p className="text-[11px] text-gray-500">
                Zone: {result.zone} · Chargeable Weight: {result.chargeableWeightKg} kg
                {result.craneSurchargeInr > 0 ? ` (includes ₹${result.craneSurchargeInr} crane surcharge)` : ""}
              </p>
            </div>
          )}
        </form>
      )}
    </div>
  );
}
