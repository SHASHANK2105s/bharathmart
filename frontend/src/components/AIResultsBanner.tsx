import { Sparkles, CheckCircle2 } from "lucide-react";

export default function AIResultsBanner({ intent, explanation }: { intent?: any; explanation?: string[] }) {
  if (!intent && !explanation?.length) return null;
  return (
    <div className="mb-5 rounded-2xl border border-brand-blue/10 bg-brand-blue/5 p-4">
      <div className="flex items-start gap-3">
        <div className="p-2 rounded-xl bg-white dark:bg-dark-surface2 text-brand-blue shadow-sm"><Sparkles size={17} /></div>
        <div className="min-w-0">
          <p className="font-semibold text-sm">AI understood your search</p>
          <div className="flex flex-wrap gap-2 mt-2">
            {intent?.product && <span className="text-xs rounded-full bg-white dark:bg-dark-surface2 px-2 py-1">Product: {intent.product}</span>}
            {intent?.quantity && <span className="text-xs rounded-full bg-white dark:bg-dark-surface2 px-2 py-1">Qty: {intent.quantity} {intent.unit || ""}</span>}
            {intent?.budgetMax && <span className="text-xs rounded-full bg-white dark:bg-dark-surface2 px-2 py-1">Budget ≤ ₹{Number(intent.budgetMax).toLocaleString("en-IN")}</span>}
            {intent?.city && <span className="text-xs rounded-full bg-white dark:bg-dark-surface2 px-2 py-1">Location: {intent.city}</span>}
          </div>
          {!!explanation?.length && <p className="text-xs text-gray-500 dark:text-dark-textMuted mt-2 flex items-center gap-1"><CheckCircle2 size={12} /> {explanation[0]}</p>}
        </div>
      </div>
    </div>
  );
}
