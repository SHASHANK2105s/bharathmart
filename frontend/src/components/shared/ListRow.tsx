import { ReactNode } from "react";

// Shared building blocks for the admin tab lists, modeled on the
// reference admin console's row pattern (Machines / Company FAQ pages):
// each row is a plain card with a title + status badge(s) on the left,
// and on the right exactly one outlined "Pill" for the row's main
// action plus plain colored "TextAction" buttons for anything else —
// never a row full of solid buttons.

type Variant = "primary" | "outline" | "danger" | "success";

const pillClass: Record<Variant, string> = {
  primary: "pill-primary",
  outline: "pill-outline",
  danger: "pill-danger",
  success: "pill-success",
};

const textClass: Record<Variant, string> = {
  primary: "text-action-primary",
  outline: "text-action-neutral",
  danger: "text-action-danger",
  success: "text-action-success",
};

export function Pill({
  children,
  onClick,
  variant = "outline",
  disabled,
  title,
  type = "button",
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: Variant;
  disabled?: boolean;
  title?: string;
  type?: "button" | "submit";
}) {
  return (
    <button type={type} onClick={onClick} disabled={disabled} title={title} className={pillClass[variant]}>
      {children}
    </button>
  );
}

// Plain-text row action — the lighter-weight half of the pattern
// (e.g. "Delete", "Edit details").
export function TextAction({
  children,
  onClick,
  variant = "outline",
  disabled,
  title,
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: Variant;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <button onClick={onClick} disabled={disabled} title={title} className={textClass[variant]}>
      {children}
    </button>
  );
}

// Rounded status badge — pass the same color classes the tabs already
// keep in their own `statusColors` maps.
export function StatusBadge({ label, className }: { label: string; className: string }) {
  return <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${className}`}>{label}</span>;
}

// Small square icon tile at the left of each row, so every tab's rows
// share the same "avatar + title + meta" skeleton.
export function RowIcon({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 font-bold text-sm ${className}`}>
      {children}
    </div>
  );
}
