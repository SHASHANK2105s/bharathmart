import { ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";

interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({ icon, title, description, action, className = "" }: EmptyStateProps) {
  return (
    <div
      className={`rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-6 py-12 text-center flex flex-col items-center justify-center ${className}`}
    >
      {icon && (
        <div className="w-12 h-12 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center mb-3">
          {icon}
        </div>
      )}
      <h3 className="text-base font-bold text-slate-900 dark:text-white">{title}</h3>
      {description && (
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-md">{description}</p>
      )}
      {action && <div className="mt-4 flex items-center justify-center gap-2 flex-wrap">{action}</div>}
    </div>
  );
}

export function SkeletonBlock({ className = "h-4 w-full" }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`animate-pulse motion-reduce:animate-none rounded-lg bg-slate-200/80 dark:bg-slate-800 ${className}`}
    />
  );
}

export function CardGridSkeleton({
  count = 8,
  colsClass = "grid-cols-2 md:grid-cols-3 lg:grid-cols-4",
}: {
  count?: number;
  colsClass?: string;
}) {
  return (
    <div className={`grid ${colsClass} gap-4`}>
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-3"
        >
          <SkeletonBlock className="aspect-square w-full rounded-lg" />
          <SkeletonBlock className="h-4 w-4/5" />
          <SkeletonBlock className="h-3 w-1/2" />
          <SkeletonBlock className="h-6 w-2/3" />
          <SkeletonBlock className="h-9 w-full rounded-lg" />
        </div>
      ))}
    </div>
  );
}

export function AlertBanner({
  tone,
  variant,
  title,
  message,
  onDismiss,
  action,
  className = "",
}: {
  tone?: "info" | "success" | "warning" | "error";
  variant?: "info" | "success" | "warning" | "error";
  title?: string;
  message: ReactNode;
  onDismiss?: () => void;
  action?: ReactNode;
  className?: string;
}) {
  const toneStyles: Record<string, { wrap: string; Icon: typeof Info }> = {
    info: {
      wrap: "bg-blue-50 border-blue-200 text-blue-900 dark:bg-blue-950/50 dark:border-blue-800 dark:text-blue-200",
      Icon: Info,
    },
    success: {
      wrap: "bg-emerald-50 border-emerald-200 text-emerald-900 dark:bg-emerald-950/50 dark:border-emerald-800 dark:text-emerald-200",
      Icon: CheckCircle2,
    },
    warning: {
      wrap: "bg-amber-50 border-amber-200 text-amber-900 dark:bg-amber-950/50 dark:border-amber-800 dark:text-amber-200",
      Icon: AlertTriangle,
    },
    error: {
      wrap: "bg-red-50 border-red-200 text-red-900 dark:bg-red-950/50 dark:border-red-800 dark:text-red-200",
      Icon: AlertTriangle,
    },
  };
  const { wrap, Icon } = toneStyles[variant ?? tone ?? "info"];

  return (
    <div className={`rounded-xl border px-4 py-3 flex items-start justify-between gap-3 text-sm ${wrap} ${className}`}>
      <div className="flex items-start gap-2.5 min-w-0">
        <Icon size={17} className="shrink-0 mt-0.5" />
        <div className="min-w-0">
          {title && <p className="font-bold text-xs uppercase tracking-wide mb-0.5">{title}</p>}
          <p className="text-xs sm:text-sm leading-snug">{message}</p>
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {action}
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss message"
            className="p-1 rounded-lg opacity-70 hover:opacity-100 transition"
          >
            <X size={15} />
          </button>
        )}
      </div>
    </div>
  );
}
