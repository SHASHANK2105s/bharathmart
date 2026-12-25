import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Languages, Check, ChevronDown } from "lucide-react";
import { SUPPORTED_LANGUAGES } from "../i18n";

// Switches the whole site's UI language in place (persisted to
// localStorage via i18next-browser-languagedetector) — no page navigation,
// no separate "coming soon" route. See src/i18n/ for the translation files
// and src/i18n/index.ts for the list of supported languages.
export default function LanguageToggle({
  buttonClassName,
}: {
  buttonClassName?: string;
} = {}) {
  const { i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const current =
    SUPPORTED_LANGUAGES.find((l) => l.code === i18n.resolvedLanguage) ??
    SUPPORTED_LANGUAGES[0];

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  function selectLanguage(code: string) {
    i18n.changeLanguage(code);
    setOpen(false);
  }

  return (
    <div className="relative shrink-0" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={
          buttonClassName ||
          "flex items-center gap-1 text-xs font-semibold text-gray-600 dark:text-slate-200 hover:text-brand-blue px-2 py-1 rounded-lg hover:bg-white/50 transition"
        }
        title="Change language"
      >
        <Languages size={14} />
        {current.nativeName}
        <ChevronDown size={12} className={open ? "rotate-180 transition-transform" : "transition-transform"} />
      </button>

      {open && (
        <ul
          role="listbox"
          className="absolute right-0 mt-1 w-44 max-h-72 overflow-y-auto rounded-lg border border-gray-100 bg-white dark:bg-dark-surface2 py-1 shadow-lg z-50"
        >
          {SUPPORTED_LANGUAGES.map((lang) => {
            const isActive = lang.code === current.code;
            return (
              <li key={lang.code} role="option" aria-selected={isActive}>
                <button
                  type="button"
                  onClick={() => selectLanguage(lang.code)}
                  className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-gray-50 dark:hover:bg-dark-surface ${
                    isActive ? "text-brand-blue font-semibold" : "text-gray-600 dark:text-dark-textMuted"
                  }`}
                >
                  <span className="flex flex-col leading-tight">
                    <span>{lang.nativeName}</span>
                    <span className="text-[11px] text-gray-400">{lang.englishName}</span>
                  </span>
                  {isActive && <Check size={14} />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
