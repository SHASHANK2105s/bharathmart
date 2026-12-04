import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

// Shared breadcrumb trail: Home > {top-level category} > {subcategory} > {page}.
// Used by ProductDetail (section 3) and CategoryListing (section 4) so both
// pages render an identical trail rather than two ad-hoc implementations.
export default function Breadcrumb({ items }: { items: BreadcrumbItem[] }) {
  const { t } = useTranslation();

  return (
    <nav aria-label="Breadcrumb" className="mb-4 overflow-x-auto">
      <ol className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-dark-textMuted whitespace-nowrap">
        <li className="flex items-center gap-1.5">
          <Link to="/" className="hover:text-brand-blue transition-colors">
            {t("common.home")}
          </Link>
          <ChevronRight size={12} className="text-gray-300" />
        </li>
        {items.map((item, i) => {
          const isLast = i === items.length - 1;
          return (
            <li key={`${item.label}-${i}`} className="flex items-center gap-1.5">
              {item.href && !isLast ? (
                <Link to={item.href} className="hover:text-brand-blue transition-colors">
                  {item.label}
                </Link>
              ) : (
                <span className={isLast ? "text-brand-text dark:text-dark-text font-medium truncate max-w-[200px]" : ""}>
                  {item.label}
                </span>
              )}
              {!isLast && <ChevronRight size={12} className="text-gray-300" />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
