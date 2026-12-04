import { Truck, Zap, Rocket } from "lucide-react";
import { DeliveryOption } from "../types";

// Phase 7 (delivery options at checkout gap-analysis item). Two modes:
// - selectable (Checkout.tsx): buyer picks a speed, price difference shown
//   per option, selection controlled by the parent (mirrors the
//   Payment Method buttons right below it in Checkout.tsx).
// - read-only (ProductDetail.tsx): just the estimate(s), no picking —
//   the actual choice happens at checkout, this is a preview.
export default function DeliveryOptions({
  options,
  selected,
  onSelect,
  loading,
  compact,
}: {
  options: DeliveryOption[];
  selected?: DeliveryOption["speed"];
  onSelect?: (speed: DeliveryOption["speed"]) => void;
  loading?: boolean;
  compact?: boolean;
}) {
  const iconFor = (speed: DeliveryOption["speed"]) =>
    speed === "SAME_DAY" ? <Zap size={14} /> : speed === "EXPRESS" ? <Rocket size={14} /> : <Truck size={14} />;

  const formatEta = (iso: string, speed: DeliveryOption["speed"]) =>
    speed === "SAME_DAY"
      ? "Today"
      : new Date(iso).toLocaleDateString("en-IN", { weekday: compact ? undefined : "short", day: "numeric", month: "short" });

  if (loading) {
    return <p className="text-xs text-gray-400">Checking delivery options…</p>;
  }

  if (options.length === 0) {
    return <p className="text-xs text-gray-400">Delivery estimate unavailable — add or select a shipping address.</p>;
  }

  const selectable = !!onSelect;

  return (
    <div className={compact ? "space-y-1.5" : "space-y-2"}>
      {options.map((option) => {
        const isSelected = selected === option.speed;
        return (
          <button
            key={option.speed}
            type="button"
            disabled={!selectable}
            onClick={() => onSelect?.(option.speed)}
            className={`w-full flex items-center justify-between text-left rounded-xl border px-3 py-2 transition-colors ${
              selectable ? "cursor-pointer" : "cursor-default"
            } ${
              isSelected
                ? "border-brand-blue bg-brand-blue/5"
                : selectable
                ? "border-gray-200 hover:border-brand-blue/40"
                : "border-gray-100"
            }`}
          >
            <span className="flex items-center gap-2 text-sm">
              <span className={isSelected ? "text-brand-blue" : "text-gray-400"}>{iconFor(option.speed)}</span>
              <span>
                <span className="font-medium">{option.label}</span>
                <span className="text-gray-400"> · {formatEta(option.etaDate, option.speed)}</span>
              </span>
            </span>
            <span className={`text-sm font-semibold ${option.charge > 0 ? "text-brand-text" : "text-brand-blue"}`}>
              {option.charge > 0 ? `+₹${option.charge.toLocaleString("en-IN")}` : "Free"}
            </span>
          </button>
        );
      })}
    </div>
  );
}

