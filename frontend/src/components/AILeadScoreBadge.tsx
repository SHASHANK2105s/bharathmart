export default function AILeadScoreBadge({ score, label }: { score: number; label?: string }) {
  const pct = Math.round(score * 100);
  const text = label || (pct >= 85 ? "High intent" : pct >= 65 ? "Warm lead" : "Low intent");

  return (
    <span className="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium">
      <span>AI {pct}%</span>
      <span className="text-gray-500 dark:text-dark-textMuted">{text}</span>
    </span>
  );
}
