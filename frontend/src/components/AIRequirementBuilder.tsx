import { useState } from "react";
import { Sparkles, ArrowRight, Loader2, MapPin } from "lucide-react";
import { matchSuppliers, parseRequirement } from "../utils/aiSearch";
import { useSelectedCity } from "./LocationSelector";

export default function AIRequirementBuilder() {
  const [text, setText] = useState("");
  const [parsed, setParsed] = useState<any>(null);
  const [matches, setMatches] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const city = useSelectedCity();

  async function build() {
    if (!text.trim()) return;
    setLoading(true);
    try {
      const requirement = await parseRequirement(text);
      setParsed(requirement);
      const result = await matchSuppliers(requirement, city === "All India" ? undefined : city);
      setMatches(result.sellers || []);
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="card p-5 border-brand-blue/10 bg-gradient-to-br from-white to-blue-50/40">
      <div className="flex items-center gap-2 mb-2">
        <span className="p-2 rounded-xl bg-brand-blue/10 text-brand-blue"><Sparkles size={18} /></span>
        <div>
          <h2 className="font-display font-bold text-lg">Tell us what you need</h2>
          <p className="text-xs text-gray-500 dark:text-dark-textMuted">Describe the requirement in your own words. AI will find suitable suppliers.</p>
        </div>
      </div>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={3}
        placeholder="Example: I need 2,000 food-grade 250g stand-up pouches with 4-colour printing, delivered to Bengaluru within 20 days, budget ₹3 lakh."
        className="input-glass w-full resize-none mt-3"
      />
      <button disabled={loading || !text.trim()} onClick={build} className="btn-primary mt-3 inline-flex items-center gap-2 disabled:opacity-50">
        {loading ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
        Find matching suppliers
        <ArrowRight size={15} />
      </button>

      {parsed && (
        <div className="mt-5 rounded-xl bg-white dark:bg-dark-surface2 border p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-400 mb-2">AI understood</p>
          <div className="flex flex-wrap gap-2 text-xs">
            {parsed.product && <span className="px-2 py-1 rounded-full bg-blue-50 text-blue-700">Product: {parsed.product}</span>}
            {parsed.quantity && <span className="px-2 py-1 rounded-full bg-gray-100 dark:bg-dark-surface">Qty: {parsed.quantity} {parsed.unit || ""}</span>}
            {parsed.budgetMax && <span className="px-2 py-1 rounded-full bg-gray-100 dark:bg-dark-surface">Budget: ₹{parsed.budgetMax.toLocaleString("en-IN")}</span>}
            {(parsed.city || city !== "All India") && <span className="px-2 py-1 rounded-full bg-gray-100 dark:bg-dark-surface inline-flex items-center gap-1"><MapPin size={11} /> {parsed.city || city}</span>}
          </div>
        </div>
      )}

      {matches.length > 0 && (
        <div className="mt-5 grid md:grid-cols-2 gap-3">
          {matches.map((m) => (
            <div key={m.sellerId} className="rounded-xl border bg-white dark:bg-dark-surface2 p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-semibold">{m.seller?.companyName}</h3>
                  <p className="text-xs text-gray-500 dark:text-dark-textMuted">{m.seller?.city || "India-wide"}</p>
                </div>
                <span className="text-sm font-bold text-brand-blue">{Math.round(m.score)}% match</span>
              </div>
              <p className="text-xs text-gray-500 dark:text-dark-textMuted mt-2">{m.reasons?.join(" • ")}</p>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
