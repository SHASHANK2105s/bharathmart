import { useState } from "react";
import { api } from "../api/client";

type Quote = {
  id?: string;
  sellerName: string;
  unitPrice: number;
  moq: number;
  deliveryTimeDays: number;
  validUntil?: string;
  terms?: string;
};

export default function AIQuoteComparison({ quotes }: { quotes: Quote[] }) {
  const [result, setResult] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  async function compare() {
    setLoading(true);
    try {
      const { data } = await api.post("/ai/quotes/compare", { quotes });
      setResult(data);
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="rounded-xl border bg-white dark:bg-dark-surface2 p-5 shadow-sm">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h3 className="text-lg font-semibold">AI Quote Comparison</h3>
          <p className="text-sm text-gray-500 dark:text-dark-textMuted">Compare price, MOQ, delivery and commercial terms.</p>
        </div>
        <button onClick={compare} disabled={loading || quotes.length < 2} className="btn-primary">
          {loading ? "Analyzing..." : "Compare Quotes"}
        </button>
      </div>

      {result && (
        <div className="mt-5 space-y-3">
          <div className="rounded-lg bg-gray-50 dark:bg-dark-surface p-4">
            <div className="font-semibold">Recommended: {result.recommended?.sellerName}</div>
            <div className="text-sm text-gray-600 dark:text-dark-textMuted">{result.recommended?.reason}</div>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {(result.ranked || []).map((q: any) => (
              <div key={q.id || q.sellerName} className="rounded-lg border p-4">
                <div className="flex justify-between">
                  <span className="font-medium">{q.sellerName}</span>
                  <span className="font-semibold">{Math.round(q.score * 100)}%</span>
                </div>
                <div className="mt-2 text-sm text-gray-600 dark:text-dark-textMuted">
                  ₹{q.unitPrice} · MOQ {q.moq} · {q.deliveryTimeDays} days
                </div>
                <div className="mt-2 text-xs text-gray-500 dark:text-dark-textMuted">{q.reason}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
