import { ReactNode } from "react";
import { AlertTriangle, Inbox, RefreshCw } from "lucide-react";

export function V6PanelShell({
  title,
  subtitle,
  ownerRole,
  loading,
  error,
  onRefresh,
  actions,
  children,
}: {
  title: string;
  subtitle: string;
  ownerRole: string;
  loading: boolean;
  error: string;
  onRefresh: () => void;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-bold font-display">{title}</h2>
            <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-brand-blue/10 text-brand-blue border border-brand-blue/20">
              Owner: {ownerRole}
            </span>
          </div>
          <p className="text-xs text-gray-500 dark:text-dark-textMuted mt-0.5">{subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {actions}
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="tab-glass text-xs inline-flex items-center gap-1.5"
          >
            <RefreshCw size={13} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="card p-3 border-red-300 bg-red-50 text-red-700 text-xs flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <AlertTriangle size={14} className="shrink-0" />
            {error}
          </span>
          <button type="button" onClick={onRefresh} className="underline font-semibold shrink-0">
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="card p-10 text-center text-xs text-gray-400">Loading live operational data…</div>
      ) : (
        children
      )}
    </div>
  );
}

export function V6EmptyState({ message }: { message: string }) {
  return (
    <div className="card p-8 text-center text-xs text-gray-400 flex flex-col items-center gap-2">
      <Inbox size={20} className="opacity-50" />
      <span>{message}</span>
    </div>
  );
}

export function V6StatusChip({ label, tone = "neutral" }: { label: string; tone?: "good" | "warn" | "bad" | "info" | "neutral" }) {
  const cls =
    tone === "good"
      ? "bg-emerald-100 text-emerald-700 border-emerald-200"
      : tone === "warn"
      ? "bg-amber-100 text-amber-800 border-amber-200"
      : tone === "bad"
      ? "bg-red-100 text-red-700 border-red-200"
      : tone === "info"
      ? "bg-blue-100 text-blue-700 border-blue-200"
      : "bg-gray-100 text-gray-700 border-gray-200";
  return <span className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full border ${cls}`}>{label}</span>;
}

export function toneForStatus(status: string): "good" | "warn" | "bad" | "info" | "neutral" {
  const s = (status || "").toUpperCase();
  if (["HEALTHY", "UP", "ONLINE", "DEPLOYED", "APPROVED", "VERIFIED", "RESOLVED", "ACTIVE", "PASS", "FILED", "COMPLETED", "CLEARED"].includes(s)) {
    return "good";
  }
  if (["DOWN", "FAILED", "CRITICAL", "FAIL", "REJECTED", "SUSPENDED", "OVERDUE", "BLOCKED", "MISMATCH"].includes(s)) {
    return "bad";
  }
  if (["DEGRADED", "WARN", "PENDING", "PENDING_APPROVAL", "OPEN", "TRIAGED", "INVESTIGATING", "HIGH", "FLAGGED", "UNDER_REVIEW", "IN_PROGRESS"].includes(s)) {
    return "warn";
  }
  if (["STAGING", "SANDBOX", "INFO"].includes(s)) return "info";
  return "neutral";
}
