import React, { useState } from "react";
import { MapPin, CheckCircle2, XCircle, Truck, Clock, ShieldCheck, ChevronRight } from "lucide-react";
import { api } from "../api/client";

interface CourierInfo {
  courierName: string;
  rate: number;
  estimatedDeliveryDays: string;
  cod?: number;
}

interface ServiceabilityResponse {
  serviceable: boolean;
  provider: string;
  estimatedDays: string;
  availableCouriers?: CourierInfo[];
  recommendedCourier?: CourierInfo;
}

export default function PincodeEstimator({ defaultPincode = "" }: { defaultPincode?: string }) {
  const [pincode, setPincode] = useState(defaultPincode);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ServiceabilityResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showCouriers, setShowCouriers] = useState(false);

  const handleCheck = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanPin = pincode.trim();
    if (!/^\d{6}$/.test(cleanPin)) {
      setError("Please enter a valid 6-digit PIN code.");
      setResult(null);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await api.get<ServiceabilityResponse>(`/shipping/serviceability?deliveryPincode=${cleanPin}`);
      setResult(res.data);
    } catch (err: any) {
      setError(err?.response?.data?.error || "Could not verify PIN code delivery. Please try again.");
      setResult(null);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="rounded-2xl border border-sky-100 bg-gradient-to-br from-sky-50/60 via-white to-indigo-50/40 p-4 shadow-sm mb-4">
      <div className="flex items-center gap-2 mb-2.5">
        <MapPin size={16} className="text-sky-600 shrink-0" />
        <span className="text-xs font-semibold uppercase tracking-wider text-sky-900">
          Delivery & Courier Serviceability
        </span>
      </div>

      <form onSubmit={handleCheck} className="flex gap-2">
        <div className="relative flex-1">
          <input
            type="text"
            inputMode="numeric"
            maxLength={6}
            placeholder="Enter 6-digit Pincode (e.g. 560001)"
            value={pincode}
            onChange={(e) => {
              const val = e.target.value.replace(/\D/g, "");
              setPincode(val);
              if (error) setError(null);
            }}
            className="w-full h-10 px-3.5 text-sm rounded-xl border border-gray-200 bg-white shadow-inner focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-transparent transition-all"
          />
        </div>
        <button
          type="submit"
          disabled={loading || pincode.length < 6}
          className="h-10 px-5 rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 text-white text-sm font-medium shadow-sm hover:from-sky-700 hover:to-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed transition-all flex items-center gap-1.5"
        >
          {loading ? (
            <span className="inline-block w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
          ) : (
            "Check"
          )}
        </button>
      </form>

      {error && (
        <div className="mt-2.5 flex items-center gap-1.5 text-xs text-rose-600">
          <XCircle size={14} className="shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {result && result.serviceable && (
        <div className="mt-3 pt-3 border-t border-sky-100 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 size={16} className="text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-emerald-900 flex items-center gap-1.5">
                  Available for Delivery to {pincode}
                </p>
                <p className="text-xs text-gray-600 flex items-center gap-1 mt-0.5">
                  <Clock size={12} className="text-gray-400" />
                  Estimated: <strong className="text-gray-800">{result.estimatedDays}</strong>
                </p>
              </div>
            </div>
            <span className="px-2 py-0.5 text-[11px] font-medium rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
              {result.availableCouriers?.some((c) => c.cod === 1) || !result.availableCouriers?.length
                ? "COD Available"
                : "Prepaid Delivery"}
            </span>
          </div>

          {result.availableCouriers && result.availableCouriers.length > 0 && (
            <div>
              <button
                type="button"
                onClick={() => setShowCouriers(!showCouriers)}
                className="text-xs text-sky-700 font-medium hover:underline inline-flex items-center gap-1 mt-1"
              >
                <Truck size={12} />
                <span>
                  {result.availableCouriers.length} Courier Partner
                  {result.availableCouriers.length > 1 ? "s" : ""} Available (
                  {result.availableCouriers
                    .slice(0, 3)
                    .map((c) => c.courierName)
                    .join(", ")}
                  )
                </span>
                <ChevronRight
                  size={12}
                  className={`transition-transform duration-200 ${showCouriers ? "rotate-90" : ""}`}
                />
              </button>

              {showCouriers && (
                <div className="mt-2 space-y-1.5 bg-white/80 rounded-xl p-2.5 border border-sky-100 text-xs">
                  {result.availableCouriers.map((courier, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between py-1 px-2 rounded-lg hover:bg-sky-50/50"
                    >
                      <span className="font-medium text-gray-800 flex items-center gap-1.5">
                        <Truck size={13} className="text-sky-600" />
                        {courier.courierName}
                      </span>
                      <span className="text-gray-500 text-[11px]">
                        ~{courier.estimatedDeliveryDays} days · ₹{courier.rate}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="flex items-center gap-3 text-[11px] text-gray-500 pt-1">
            <span className="flex items-center gap-1">
              <ShieldCheck size={12} className="text-emerald-600" />
              Verified Shipping
            </span>
            <span>•</span>
            <span>Standard Insurance Included</span>
          </div>
        </div>
      )}

      {result && !result.serviceable && (
        <div className="mt-2.5 flex items-center gap-1.5 text-xs text-amber-700 bg-amber-50 p-2 rounded-lg border border-amber-200">
          <XCircle size={14} className="shrink-0 text-amber-600" />
          <span>Delivery is currently not available to pincode {pincode}. Please verify the code or try another address.</span>
        </div>
      )}
    </div>
  );
}
