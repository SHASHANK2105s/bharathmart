import React, { useState } from "react";
import { api } from "../api/client";

export default function AIPurchasingCopilot() {
  const [text, setText] = useState("");
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  async function start() {
    setLoading(true);
    try {
      const { data } = await api.post("/ai/v5/procurement/create", {
        requirementText: text,
      });
      setData(data);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="rounded-2xl border bg-white dark:bg-dark-surface2 p-6 shadow-sm">
      <div className="text-xl font-semibold">AI Procurement Copilot</div>
      <p className="mt-1 text-sm text-gray-500 dark:text-dark-textMuted">
        Describe what you need. TechnoMart will structure the requirement and prepare the sourcing workflow.
      </p>
      <textarea
        className="mt-4 w-full rounded-xl border p-3"
        rows={5}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Example: Need 10,000 food-grade pouches, 250g, 4-colour printing, delivered to Bengaluru within 15 days."
      />
      <button className="btn-primary mt-3" disabled={!text.trim() || loading} onClick={start}>
        {loading ? "Understanding..." : "Start Procurement"}
      </button>

      {data && (
        <div className="mt-5 rounded-xl bg-gray-50 dark:bg-dark-surface p-4">
          <div className="font-medium">AI understood</div>
          <pre className="mt-2 overflow-auto text-xs">{JSON.stringify(data.requirement, null, 2)}</pre>
          <div className="mt-3 text-sm">
            Next step: <strong>{data.nextAction}</strong>
          </div>
          <div className="mt-2 text-xs text-gray-500 dark:text-dark-textMuted">
            AI prepares the workflow; sending RFQs requires buyer approval.
          </div>
        </div>
      )}
    </div>
  );
}
