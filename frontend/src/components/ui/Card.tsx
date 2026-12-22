import { ReactNode } from "react";
import { Link } from "react-router-dom";
import { BadgeCheck, Clock, MapPin, ShieldCheck, Star, TrendingDown, TrendingUp } from "lucide-react";

export function SurfaceCard({
  children,
  className = "",
  interactive = false,
}: {
  children: ReactNode;
  className?: string;
  interactive?: boolean;
}) {
  return (
    <div
      className={`rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/85 dark:border-slate-800/90 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_4px_12px_rgba(15,23,42,0.02)] ${
        interactive
          ? "hover:-translate-y-0.5 hover:border-brand-blue/45 dark:hover:border-blue-500/60 hover:shadow-[0_10px_24px_rgba(15,23,42,0.08)] transition-all duration-200"
          : ""
      } ${className}`}
    >
      {children}
    </div>
  );
}

interface KpiCardProps {
  title: string;
  value: string | number;
  icon?: ReactNode;
  subtitle?: string;
  trend?: string;
  trendUp?: boolean;
  tone?: "default" | "blue" | "orange" | "emerald" | "red";
  onClick?: () => void;
  className?: string;
}

const KPI_TONE_ICON: Record<NonNullable<KpiCardProps["tone"]>, string> = {
  default: "bg-slate-100 text-slate-700 border border-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
  blue: "bg-blue-50 text-brand-blue border border-blue-200/70 dark:bg-blue-950/60 dark:text-blue-400 dark:border-blue-800/60",
  orange: "bg-orange-50 text-[#F97316] border border-orange-200/70 dark:bg-orange-950/60 dark:text-orange-400 dark:border-orange-800/60",
  emerald: "bg-emerald-50 text-emerald-700 border border-emerald-200/70 dark:bg-emerald-950/60 dark:text-emerald-400 dark:border-emerald-800/60",
  red: "bg-red-50 text-red-600 border border-red-200/70 dark:bg-red-950/60 dark:text-red-400 dark:border-red-800/60",
};

const KPI_TOP_ACCENT: Record<NonNullable<KpiCardProps["tone"]>, string> = {
  default: "border-t-slate-300 dark:border-t-slate-700",
  blue: "border-t-brand-blue dark:border-t-blue-500",
  orange: "border-t-[#F97316] dark:border-t-orange-500",
  emerald: "border-t-emerald-500",
  red: "border-t-red-500",
};

export function KpiCard({
  title,
  value,
  icon,
  subtitle,
  trend,
  trendUp,
  tone = "default",
  onClick,
  className = "",
}: KpiCardProps) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={`text-left w-full rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/85 dark:border-slate-800 border-t-2 ${KPI_TOP_ACCENT[tone]} p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] ${
        onClick
          ? "hover:-translate-y-0.5 hover:border-brand-blue/50 hover:shadow-[0_8px_20px_rgba(15,23,42,0.07)] transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue/40"
          : ""
      } ${tone === "red" ? "border-red-200 dark:border-red-900/70" : ""} ${className}`}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-slate-500 dark:text-slate-400">
          {title}
        </span>
        {icon && (
          <span className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${KPI_TONE_ICON[tone]}`}>
            {icon}
          </span>
        )}
      </div>
      <div className="mt-2 flex items-baseline gap-2 flex-wrap">
        <span className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tabular-nums tracking-tight">
          {value}
        </span>
        {trend && (
          <span
            className={`inline-flex items-center gap-0.5 text-[11px] font-semibold px-1.5 py-0.5 rounded-md ${
              trendUp === false
                ? "bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300"
                : "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
            }`}
          >
            {trendUp === false ? <TrendingDown size={11} /> : <TrendingUp size={11} />}
            {trend}
          </span>
        )}
      </div>
      {subtitle && <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{subtitle}</p>}
    </Tag>
  );
}

interface FinancialCardProps {
  label: string;
  amount: string;
  helper?: string;
  badge?: string;
  tone?: "neutral" | "positive" | "warning";
  action?: ReactNode;
}

export function FinancialCard({
  label,
  amount,
  helper,
  badge,
  tone = "neutral",
  action,
}: FinancialCardProps) {
  const accent =
    tone === "positive"
      ? "text-emerald-700 dark:text-emerald-400"
      : tone === "warning"
      ? "text-amber-700 dark:text-amber-400"
      : "text-slate-900 dark:text-white";
  return (
    <SurfaceCard className="p-5 flex flex-col justify-between">
      <div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {label}
          </span>
          {badge && (
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              {badge}
            </span>
          )}
        </div>
        <p className={`text-2xl sm:text-3xl font-bold tabular-nums mt-2 ${accent}`}>{amount}</p>
        {helper && <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{helper}</p>}
      </div>
      {action && <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800">{action}</div>}
    </SurfaceCard>
  );
}

export interface ActionGroupItem {
  label: string;
  description?: string;
  icon: ReactNode;
  to?: string;
  onClick?: () => void;
}

export function ActionCardGroup({
  title,
  items,
  className = "",
}: {
  title: string;
  items: ActionGroupItem[];
  className?: string;
}) {
  return (
    <SurfaceCard className={`p-5 ${className}`}>
      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3">
        {title}
      </h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
        {items.map((item) => {
          const content = (
            <div className="flex items-start gap-3 p-3 rounded-lg bg-slate-50 hover:bg-blue-50/70 dark:bg-slate-800/60 dark:hover:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 transition-colors">
              <span className="w-8 h-8 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-brand-blue dark:text-blue-400 flex items-center justify-center shrink-0">
                {item.icon}
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{item.label}</p>
                {item.description && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1 mt-0.5">{item.description}</p>
                )}
              </div>
            </div>
          );
          if (item.to) {
            return (
              <Link key={item.label} to={item.to} className="block">
                {content}
              </Link>
            );
          }
          return (
            <button key={item.label} type="button" onClick={item.onClick} className="w-full text-left">
              {content}
            </button>
          );
        })}
      </div>
    </SurfaceCard>
  );
}

interface SupplierCardProps {
  id: string;
  companyName: string;
  city?: string | null;
  state?: string | null;
  verified?: boolean;
  rating?: number;
  categoryLabel?: string;
  responseRate?: string;
  quoteTo?: string;
}

export function SupplierCard({
  id,
  companyName,
  city,
  state,
  verified,
  rating,
  categoryLabel = "Verified Manufacturer & Wholesale Supplier",
  responseRate,
  quoteTo,
}: SupplierCardProps) {
  const monogram = companyName.trim().slice(0, 2).toUpperCase();
  return (
    <SurfaceCard interactive className="p-4 sm:p-5 flex flex-col justify-between">
      <div>
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-[#0F172A] to-[#1A3FA0] text-white font-bold text-sm flex items-center justify-center shrink-0 shadow-sm ring-1 ring-slate-900/10">
            {monogram || "BM"}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <Link
                to={`/sellers/${id}`}
                className="font-bold text-sm sm:text-base text-slate-900 dark:text-white hover:text-brand-blue truncate transition-colors"
              >
                {companyName}
              </Link>
              {verified && <BadgeCheck size={16} className="text-brand-blue shrink-0" aria-label="Verified Supplier" />}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1 mt-0.5">{categoryLabel}</p>
          </div>
        </div>

        <div className="mt-3.5 flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          {(city || state) && (
            <span className="inline-flex items-center gap-1 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-md">
              <MapPin size={12} className="text-slate-500 shrink-0" />
              {[city, state].filter(Boolean).join(", ")}
            </span>
          )}
          {rating != null && (
            <span className="inline-flex items-center gap-1 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 px-2 py-0.5 rounded-md font-semibold">
              <Star size={12} className="fill-amber-400 text-amber-500" />
              {rating.toFixed(1)}
            </span>
          )}
          {responseRate && (
            <span className="inline-flex items-center gap-1 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 rounded-md font-medium">
              <Clock size={12} /> {responseRate}
            </span>
          )}
        </div>
      </div>

      <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2">
        <Link
          to={`/sellers/${id}`}
          className="flex-1 text-center py-2 px-3 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-100 transition-colors"
        >
          View Catalog
        </Link>
        <Link
          to={quoteTo || `/post-requirement?supplierId=${encodeURIComponent(id)}&supplier=${encodeURIComponent(companyName)}`}
          className="flex-1 text-center py-2 px-3 rounded-lg text-xs font-semibold bg-[#F97316] hover:bg-[#EA580C] text-white transition-colors"
        >
          Request Quote
        </Link>
      </div>
    </SurfaceCard>
  );
}

interface ServiceCardProps {
  title: string;
  providerName: string;
  category?: string;
  location?: string;
  priceLabel: string;
  pricingModel?: string;
  rating?: number | null;
  verified?: boolean;
  slaLabel?: string;
  isSponsored?: boolean;
  onOpen: () => void;
  actionLabel?: string;
  compareChecked?: boolean;
  onToggleCompare?: () => void;
}

export function ServiceCard({
  title,
  providerName,
  category,
  location,
  priceLabel,
  pricingModel,
  rating,
  verified,
  slaLabel,
  isSponsored,
  onOpen,
  actionLabel = "Book / Request Quote",
  compareChecked,
  onToggleCompare,
}: ServiceCardProps) {
  return (
    <SurfaceCard interactive className="p-4 sm:p-5 flex flex-col justify-between">
      <div>
        <div className="flex items-start justify-between gap-2 mb-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            {category && (
              <span className="text-[11px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-md bg-blue-50 text-brand-blue dark:bg-blue-950/60 dark:text-blue-300">
                {category}
              </span>
            )}
            {isSponsored && (
              <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                Sponsored Service
              </span>
            )}
          </div>
          {onToggleCompare && (
            <label className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-400 cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={!!compareChecked}
                onChange={onToggleCompare}
                className="rounded border-slate-300 text-brand-blue focus:ring-brand-blue"
              />
              Compare
            </label>
          )}
        </div>

        <h3 className="text-base font-bold text-slate-900 dark:text-white leading-snug line-clamp-2">{title}</h3>
        <div className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 mt-1.5">
          <span className="font-medium truncate">{providerName}</span>
          {verified && <ShieldCheck size={14} className="text-emerald-600 shrink-0" />}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          {location && (
            <span className="inline-flex items-center gap-1">
              <MapPin size={12} /> {location}
            </span>
          )}
          {rating != null && rating > 0 && (
            <span className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-300">
              <Star size={12} className="fill-amber-400 text-amber-500" /> {rating.toFixed(1)}
            </span>
          )}
          {slaLabel && <span className="text-[11px] text-slate-500 dark:text-slate-400">· {slaLabel}</span>}
        </div>
      </div>

      <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
        <div>
          <p className="text-sm sm:text-base font-bold text-slate-900 dark:text-white tabular-nums">{priceLabel}</p>
          {pricingModel && <p className="text-[11px] text-slate-500 dark:text-slate-400">{pricingModel}</p>}
        </div>
        <button
          type="button"
          onClick={onOpen}
          className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#0F172A] hover:bg-[#1A3FA0] text-white dark:bg-blue-600 dark:hover:bg-blue-500 transition-colors shrink-0"
        >
          {actionLabel}
        </button>
      </div>
    </SurfaceCard>
  );
}
