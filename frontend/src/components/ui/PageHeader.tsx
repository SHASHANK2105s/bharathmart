import { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";

export interface CrumbItem {
  label: string;
  to?: string;
}

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  eyebrow?: string;
  breadcrumbs?: CrumbItem[];
  actions?: ReactNode;
  className?: string;
}

export function PageHeader({
  title,
  subtitle,
  eyebrow,
  breadcrumbs,
  actions,
  className = "",
}: PageHeaderProps) {
  return (
    <div className={`mb-6 pb-4 border-b border-slate-200 dark:border-slate-800 ${className}`}>
      {breadcrumbs && breadcrumbs.length > 0 && (
        <nav aria-label="Breadcrumb" className="flex items-center flex-wrap gap-1.5 text-xs text-slate-500 dark:text-slate-400 mb-2">
          {breadcrumbs.map((c, idx) => (
            <span key={`${c.label}-${idx}`} className="inline-flex items-center gap-1.5">
              {c.to ? (
                <Link to={c.to} className="hover:text-brand-blue transition-colors font-medium">
                  {c.label}
                </Link>
              ) : (
                <span className="text-slate-700 dark:text-slate-200 font-semibold">{c.label}</span>
              )}
              {idx < breadcrumbs.length - 1 && <ChevronRight size={12} className="text-slate-400" />}
            </span>
          ))}
        </nav>
      )}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="min-w-0">
          {eyebrow && (
            <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-brand-blue dark:text-blue-400 mb-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-[#F97316]" aria-hidden="true" />
              {eyebrow}
            </p>
          )}
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tracking-tight leading-tight">
            {title}
          </h1>
          {subtitle && (
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 max-w-2xl">
              {subtitle}
            </p>
          )}
        </div>
        {actions && <div className="flex items-center gap-2.5 flex-wrap shrink-0">{actions}</div>}
      </div>
    </div>
  );
}
