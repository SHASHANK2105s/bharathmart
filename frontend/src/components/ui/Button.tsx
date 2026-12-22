import { ButtonHTMLAttributes, ReactNode } from "react";

export type ButtonVariant = "primary" | "secondary" | "navy" | "outline" | "ghost" | "danger";
export type ButtonSize = "xs" | "sm" | "md" | "lg";

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-[#F97316] hover:bg-[#EA580C] text-white shadow-sm border border-[#F97316] hover:border-[#EA580C]",
  secondary:
    "bg-[#1A3FA0] hover:bg-[#163386] text-white shadow-sm border border-[#1A3FA0] dark:bg-blue-600 dark:border-blue-600 dark:hover:bg-blue-500",
  navy:
    "bg-[#0F172A] hover:bg-slate-800 text-white shadow-sm border border-[#0F172A] dark:bg-slate-800 dark:border-slate-700 dark:hover:bg-slate-700",
  outline:
    "bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 dark:bg-slate-900 dark:hover:bg-slate-800 dark:text-slate-100 dark:border-slate-700",
  ghost:
    "bg-transparent hover:bg-slate-100 text-slate-700 border border-transparent dark:text-slate-200 dark:hover:bg-slate-800",
  danger:
    "bg-red-600 hover:bg-red-700 text-white shadow-sm border border-red-600",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: "px-2.5 py-1 text-xs rounded-lg gap-1",
  sm: "px-3 py-1.5 text-xs rounded-lg gap-1.5",
  md: "px-4 py-2 text-sm rounded-xl gap-2",
  lg: "px-5 py-2.5 text-sm rounded-xl gap-2",
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
  loading?: boolean;
}

export function Button({
  variant = "primary",
  size = "md",
  leftIcon,
  rightIcon,
  loading = false,
  disabled,
  className = "",
  children,
  type = "button",
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center font-semibold transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue/40 disabled:opacity-55 disabled:cursor-not-allowed active:scale-[0.98] motion-reduce:transform-none ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
      {...rest}
    >
      {leftIcon && <span className="shrink-0">{leftIcon}</span>}
      <span>{children}</span>
      {rightIcon && <span className="shrink-0">{rightIcon}</span>}
    </button>
  );
}
