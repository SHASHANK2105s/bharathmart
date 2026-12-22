import { Sun, Moon } from "lucide-react";
import { useOptionalTheme } from "../context/ThemeContext";

interface ThemeToggleProps {
  /** Use on dark/video header chrome where a plain icon button reads better
   *  than a filled pill. Defaults to the pill style used in dashboards. */
  variant?: "pill" | "icon";
  className?: string;
}

export default function ThemeToggle({ variant = "pill", className = "" }: ThemeToggleProps) {
  const ctx = useOptionalTheme();
  const theme = ctx?.theme ?? "light";
  const toggleTheme = ctx?.toggleTheme ?? (() => {});
  const isDark = theme === "dark";

  if (variant === "icon") {
    return (
      <button
        type="button"
        onClick={toggleTheme}
        aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
        title={isDark ? "Switch to light mode" : "Switch to dark mode"}
        className={`inline-flex h-10 w-10 items-center justify-center rounded-full
                    bg-white/80 backdrop-blur-md ring-1 ring-white/50 shadow-glass-sm
                    text-brand-text dark:text-dark-text hover:bg-white dark:hover:bg-dark-surface2 transition-all duration-200
                    dark:bg-dark-surface2/80 dark:ring-white/10 dark:text-dark-text dark:hover:bg-dark-surface2
                    ${className}`}
      >
        {isDark ? <Sun size={18} /> : <Moon size={18} />}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
      className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-medium
                  bg-white/70 backdrop-blur-md ring-1 ring-white/50 shadow-card
                  text-brand-text dark:text-dark-text hover:bg-white dark:hover:bg-dark-surface2 transition-all duration-200
                  dark:bg-dark-surface dark:ring-dark-border dark:text-dark-text dark:hover:bg-dark-surface2
                  ${className}`}
    >
      {isDark ? <Sun size={16} /> : <Moon size={16} />}
      <span>{isDark ? "Light mode" : "Dark mode"}</span>
    </button>
  );
}
