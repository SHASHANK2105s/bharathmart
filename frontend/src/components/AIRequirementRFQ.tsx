import { useState } from "react";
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

  return (
    <section className="rounded-xl border bg-white dark:bg-dark-surface2 p-5 shadow-sm">
      <h3 className="text-lg font-semibold">Find Suppliers for My Requirement</h3>
      <p className="mt-1 text-sm text-gray-500 dark:text-dark-textMuted">
        Describe the requirement naturally. AI will structure it and rank suitable suppliers.
      </p>

      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={4}
        className="mt-4 w-full rounded-lg border p-3"
        placeholder="Example: Need 2,000 food-grade 250g pouches with 4-colour printing delivered to Bengaluru within 20 days."
      />

      <button
        onClick={findSuppliers}
        disabled={!text.trim() || loading}
        className="btn-primary mt-3"
      >
        {loading ? "Finding suppliers..." : "Find Matching Suppliers"}
      </button>

      {result && (
        <div className="mt-5">
          <div className="rounded-lg bg-gray-50 dark:bg-dark-surface p-4">
            <div className="font-medium">Structured requirement</div>
            <pre className="mt-2 overflow-auto text-xs">{JSON.stringify(result.requirement, null, 2)}</pre>
          </div>

          <div className="mt-4 space-y-3">
            {(result.suppliers || []).map((s: any) => (
              <div key={s.sellerId} className="rounded-lg border p-4">
                <div className="flex justify-between gap-3">
                  <span className="font-medium">{s.companyName}</span>
                  <span className="font-semibold">{Math.round(s.matchScore * 100)}%</span>
                </div>
                <p className="mt-1 text-sm text-gray-600 dark:text-dark-textMuted">{s.reason}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
