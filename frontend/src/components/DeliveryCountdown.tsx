import { useState, useEffect } from "react";
import { Clock, MapPin, ShieldCheck, Zap } from "lucide-react";

interface DeliveryCountdownProps {
  pincode?: string;
  city?: string;
  compact?: boolean;
}

export default function DeliveryCountdown({
  pincode = "560001",
  city = "Bengaluru",
  compact = false,
}: DeliveryCountdownProps) {
  const [timeLeft, setTimeLeft] = useState<{ hours: number; minutes: number; seconds: number }>({
    hours: 3,
    minutes: 42,
    seconds: 15,
  });

  const [deliveryDateText, setDeliveryDateText] = useState("Tomorrow");

  useEffect(() => {
    function calculateCutoff() {
      const now = new Date();
      const cutoff = new Date();

      // Cutoff time: 6:00 PM (18:00) every day for next-day dispatch
      cutoff.setHours(18, 0, 0, 0);

      let diff = cutoff.getTime() - now.getTime();
      let targetDelivery = new Date();

      if (diff <= 0) {
        // Cutoff passed for today, next cutoff is tomorrow 18:00
        cutoff.setDate(cutoff.getDate() + 1);
        diff = cutoff.getTime() - now.getTime();
        targetDelivery.setDate(targetDelivery.getDate() + 2); // 2 days out
      } else {
        targetDelivery.setDate(targetDelivery.getDate() + 1); // Tomorrow
      }

      const totalSeconds = Math.max(0, Math.floor(diff / 1000));
      const hours = Math.floor(totalSeconds / 3600);
      const minutes = Math.floor((totalSeconds % 3600) / 60);
      const seconds = totalSeconds % 60;

      setTimeLeft({ hours, minutes, seconds });

      // Format date e.g. "Tomorrow, Oct 28" or "Thursday, Oct 29"
      const isTomorrow = targetDelivery.getDate() === now.getDate() + 1;
      const dayName = targetDelivery.toLocaleDateString("en-IN", { weekday: "short" });
      const monthName = targetDelivery.toLocaleDateString("en-IN", { month: "short" });
      const dayNum = targetDelivery.getDate();

      setDeliveryDateText(isTomorrow ? `Tomorrow, ${monthName} ${dayNum}` : `${dayName}, ${monthName} ${dayNum}`);
    }

    calculateCutoff();
    const interval = setInterval(calculateCutoff, 1000);
    return () => clearInterval(interval);
  }, []);

  if (compact) {
    return (
      <div className="inline-flex items-center gap-1.5 text-xs text-gray-700 bg-amber-50/80 border border-amber-200/80 px-2.5 py-1 rounded-lg">
        <Clock size={12} className="text-amber-600 animate-pulse" />
        <span>
          FREE Delivery <strong className="text-emerald-700 font-bold">{deliveryDateText}</strong> if ordered in{" "}
          <strong className="text-amber-800 font-mono">
            {timeLeft.hours}h {timeLeft.minutes}m
          </strong>
        </span>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-emerald-200/80 bg-gradient-to-r from-emerald-50/60 via-amber-50/40 to-white p-3.5 shadow-sm space-y-2">
      {/* Delivery Guarantee */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5 text-sm text-gray-900 font-semibold">
          <Zap size={16} className="text-amber-500 fill-amber-500" />
          <span>
            FREE Delivery <span className="text-emerald-700 font-bold underline decoration-emerald-400">{deliveryDateText}</span>
          </span>
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
          Fast Express
        </span>
      </div>

      {/* Countdown Timer */}
      <div className="flex items-center gap-2 text-xs text-gray-600">
        <Clock size={14} className="text-amber-600 shrink-0" />
        <span>
          Order within{" "}
          <span className="font-bold text-gray-900 bg-amber-100/80 px-1.5 py-0.5 rounded font-mono text-[13px] border border-amber-300/60">
            {String(timeLeft.hours).padStart(2, "0")}h {String(timeLeft.minutes).padStart(2, "0")}m{" "}
            {String(timeLeft.seconds).padStart(2, "0")}s
          </span>
        </span>
      </div>

      {/* Location Pin */}
      <div className="flex items-center gap-1.5 text-xs text-gray-500 pt-1 border-t border-gray-100">
        <MapPin size={13} className="text-gray-400 shrink-0" />
        <span>
          Delivering to <strong className="text-gray-700">{city} {pincode}</strong>
        </span>
        <span className="text-brand-blue hover:underline cursor-pointer font-medium ml-1">
          Change
        </span>
      </div>

      {/* Trust Guarantee Strip */}
      <div className="flex items-center gap-3 text-[11px] text-gray-500 pt-0.5">
        <span className="inline-flex items-center gap-1">
          <ShieldCheck size={12} className="text-emerald-600" /> 100% Escrow Safe
        </span>
        <span className="inline-flex items-center gap-1">
          ✓ 7-Day Replacement
        </span>
      </div>
    </div>
  );
}


