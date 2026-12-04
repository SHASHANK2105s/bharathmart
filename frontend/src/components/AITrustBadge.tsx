import React from "react";

export default function AITrustBadge({ score, band }: { score: number; band: string }) {
  return (
    <div className="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs">
      <span className="font-semibold">Trust {Math.round(score * 100)}%</span>
      <span className="text-gray-500 dark:text-dark-textMuted">{band.split("_").join(" ")}</span>
    </div>
  );
}
