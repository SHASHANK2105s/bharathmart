import React from "react";

export default function AICatalogQuality({ score }: { score: number }) {
  const pct = Math.round(score * 100);
  return (
    <div className="rounded-lg border p-4">
      <div className="flex items-center justify-between">
        <span className="font-medium">AI Listing Quality</span>
        <span className="font-semibold">{pct}/100</span>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded bg-gray-100 dark:bg-dark-surface">
        <div className="h-full" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-2 text-xs text-gray-500 dark:text-dark-textMuted">Improve specifications, description and images before publishing.</p>
    </div>
  );
}
