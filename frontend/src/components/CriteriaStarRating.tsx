import { useState } from "react";
import { AlertCircle, Star } from "lucide-react";

export interface RatingCriterion {
  key: string;
  label: string;
  hint?: string;
}

export const PRODUCT_RATING_CRITERIA: RatingCriterion[] = [
  { key: "quality", label: "Build & Material Quality", hint: "Durability, finish & components" },
  { key: "value", label: "Value for Money", hint: "Price vs commercial output" },
  { key: "packaging", label: "Packaging & Protection", hint: "Transit safety & crating" },
  { key: "accuracy", label: "Spec & Photo Accuracy", hint: "Matched datasheet & listing" },
  { key: "delivery", label: "Delivery & Timeliness", hint: "Dispatch speed & handoff" },
];

export const SERVICE_RATING_CRITERIA: RatingCriterion[] = [
  { key: "workQuality", label: "Work Quality", hint: "Precision, calibration & finish" },
  { key: "punctuality", label: "Punctuality & SLA", hint: "On-time arrival & turnaround" },
  { key: "professionalism", label: "Technician Professionalism", hint: "Safety & site conduct" },
  { key: "communication", label: "Communication", hint: "Clear updates & coordination" },
  { key: "valueForMoney", label: "Value for Money", hint: "Billing clarity vs quote" },
];

export const SELLER_RATING_CRITERIA: RatingCriterion[] = [
  { key: "response", label: "Response Speed", hint: "Quote & enquiry turnaround" },
  { key: "quality", label: "Product Quality", hint: "Consistency across lots" },
  { key: "pricing", label: "Pricing Transparency", hint: "GST invoices & fair slabs" },
  { key: "dispatch", label: "On-Time Dispatch", hint: "Lead-time commitment" },
  { key: "support", label: "After-Sales Support", hint: "Spares & resolution help" },
];

export function hasAllCriteriaRated(values: Record<string, number>, criteria: RatingCriterion[]): boolean {
  return criteria.every((c) => (values[c.key] || 0) >= 1 && (values[c.key] || 0) <= 5);
}

export function computeCriteriaAverage(values: Record<string, number>, criteria: RatingCriterion[]): number {
  const rated = criteria.map((c) => values[c.key] || 0).filter((v) => v >= 1 && v <= 5);
  if (rated.length === 0) return 0;
  return Math.round((rated.reduce((s, n) => s + n, 0) / rated.length) * 10) / 10;
}

const RATING_LABELS: Record<number, string> = {
  1: "Poor",
  2: "Fair",
  3: "Good",
  4: "Very Good",
  5: "Excellent",
};

export interface CriteriaStarRatingProps {
  criteria: RatingCriterion[];
  values: Record<string, number>;
  onChange: (nextValues: Record<string, number>) => void;
  validationError?: string | null;
  highlightMissing?: boolean;
  title?: string;
  subtitle?: string;
  disabled?: boolean;
}

export default function CriteriaStarRating({
  criteria,
  values,
  onChange,
  validationError,
  highlightMissing = false,
  title = "Rate Your Experience",
  subtitle = "Hover to preview and click stars on each row",
  disabled = false,
}: CriteriaStarRatingProps) {
  const [hovered, setHovered] = useState<{ key: string; star: number } | null>(null);

  const ratedCount = criteria.filter((c) => (values[c.key] || 0) >= 1).length;
  const overallAvg = computeCriteriaAverage(values, criteria);

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
        <div>
          <p className="text-sm font-bold text-slate-900 dark:text-white">{title}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
        </div>
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-xs font-bold text-amber-800 dark:text-amber-300">
          <Star size={13} className="fill-amber-400 text-amber-500" />
          <span>{overallAvg > 0 ? `${overallAvg.toFixed(1)} / 5` : "Not rated"}</span>
          <span className="font-normal text-amber-700/80 dark:text-amber-400/80">
            ({ratedCount}/{criteria.length})
          </span>
        </div>
      </div>

      {validationError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 dark:border-rose-800 dark:bg-rose-950/40 px-3.5 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300"
        >
          <AlertCircle size={14} className="shrink-0" />
          <span>{validationError}</span>
        </div>
      )}

      <div className="space-y-2" role="group" aria-label={title}>
        {criteria.map((c) => {
          const selected = values[c.key] || 0;
          const hoverStar = hovered?.key === c.key ? hovered.star : 0;
          const activePreview = Math.max(selected, hoverStar);
          const isMissing = highlightMissing && selected < 1;

          return (
            <div
              key={c.key}
              className={`flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 rounded-xl px-3.5 py-2.5 border transition-colors ${
                isMissing
                  ? "bg-rose-50/50 dark:bg-rose-950/20 border-rose-300 dark:border-rose-800"
                  : hoverStar > 0
                  ? "bg-slate-50 dark:bg-slate-800/80 border-blue-300 dark:border-blue-700"
                  : "bg-slate-50/75 dark:bg-slate-800/45 border-slate-200/85 dark:border-slate-700/80 hover:border-slate-300 dark:hover:border-slate-600"
              }`}
              onMouseLeave={() => {
                if (hovered?.key === c.key) setHovered(null);
              }}
            >
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 leading-snug">
                  {c.label}
                </p>
                {c.hint && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {c.hint}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0 ml-auto">
                <div className="flex items-center gap-1" role="radiogroup" aria-label={c.label}>
                  {[1, 2, 3, 4, 5].map((star) => {
                    const isSelected = star <= selected;
                    const isHoveredPreview = !isSelected && star <= hoverStar;

                    return (
                      <button
                        key={star}
                        type="button"
                        disabled={disabled}
                        role="radio"
                        aria-checked={selected === star}
                        aria-label={`Rate ${c.label} ${star} out of 5 stars`}
                        onMouseEnter={() => !disabled && setHovered({ key: c.key, star })}
                        onFocus={() => !disabled && setHovered({ key: c.key, star })}
                        onBlur={() => {
                          if (hovered?.key === c.key) setHovered(null);
                        }}
                        onClick={() => {
                          if (disabled) return;
                          onChange({ ...values, [c.key]: star });
                        }}
                        className="p-0.5 rounded-md cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue transition-transform duration-150 hover:scale-110 disabled:opacity-60 disabled:cursor-not-allowed"
                      >
                        <Star
                          size={24}
                          strokeWidth={1.6}
                          className="transition-colors duration-150"
                          fill={
                            isSelected
                              ? "#F59E0B"
                              : isHoveredPreview
                              ? "#D9CCA8"
                              : "#CBD5E1"
                          }
                          color={
                            isSelected
                              ? "#D97706"
                              : isHoveredPreview
                              ? "#BFA972"
                              : "#94A3B8"
                          }
                        />
                      </button>
                    );
                  })}
                </div>
                <span className="w-16 text-right text-[11px] font-semibold tabular-nums text-slate-600 dark:text-slate-300">
                  {activePreview > 0 ? `${activePreview}/5 · ${RATING_LABELS[activePreview]}` : "Select"}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
