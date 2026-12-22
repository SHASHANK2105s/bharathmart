import { useState } from "react";
import { Link } from "react-router-dom";
import { Building2, Sparkles } from "lucide-react";
import { api } from "../api/client";

export default function AIRequirementRFQ() {
  const [text, setText] = useState("");
  const [result, setResult] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  async function findSuppliers() {
    setLoading(true);
    try {
      const { data } = await api.post("/ai/rfq/match-suppliers", {
        requirementText: text,
        maxSuppliers: 8,
      });
      setResult(data);
    } finally {
      setLoading(false);
    }
  }

  const parsedEntries = result?.requirement && typeof result.requirement === "object"
    ? Object.entries(result.requirement).filter(([, v]) => v !== null && v !== undefined && v !== "")
    : [];

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-4">
      <div className="flex items-start gap-2.5">
        <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-brand-blue dark:text-blue-400 flex items-center justify-center shrink-0">
          <Sparkles size={16} />
        </div>
        <div>
          <h3 className="text-base font-bold text-slate-900 dark:text-white">Match Verified Suppliers Instantly</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Describe your requirement in plain language to extract key commercial specs and shortlist matching manufacturers.
          </p>
        </div>
      </div>

      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={3}
        className="input-glass w-full text-xs sm:text-sm"
        placeholder="Example: Need 2,000 food-grade 250g pouches with 4-colour printing delivered to Bengaluru within 20 days."
      />

      <button
        type="button"
        onClick={findSuppliers}
        disabled={!text.trim() || loading}
        className="px-4 py-2 rounded-lg bg-[#0F172A] hover:bg-brand-blue text-white text-xs font-semibold transition disabled:opacity-50"
      >
        {loading ? "Matching suppliers..." : "Find Matching Suppliers"}
      </button>

      {result && (
        <div className="space-y-4 pt-2 border-t border-slate-100 dark:border-slate-800">
          {parsedEntries.length > 0 && (
            <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-3.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                Extracted Commercial Specifications
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                {parsedEntries.map(([k, v]) => (
                  <div key={k} className="bg-white dark:bg-slate-900 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700">
                    <span className="text-[10px] uppercase text-slate-400 block">{k.replace(/([A-Z])/g, " $1")}</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-100 truncate block">
                      {Array.isArray(v) ? v.join(", ") : String(v)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(result.suppliers || []).map((s: any) => (
              <div key={s.sellerId} className="rounded-lg border border-slate-200 dark:border-slate-700 p-3.5 flex flex-col justify-between bg-slate-50/50 dark:bg-slate-800/40">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sm text-slate-900 dark:text-white flex items-center gap-1.5 truncate">
                      <Building2 size={14} className="text-brand-blue shrink-0" />
                      {s.companyName}
                    </span>
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 shrink-0">
                      {Math.round(s.matchScore * 100)}% Match
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400">{s.reason}</p>
                </div>
                <Link
                  to={`/sellers/${s.sellerId}`}
                  className="mt-3 text-xs font-semibold text-brand-blue hover:underline"
                >
                  View Storefront →
                </Link>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
