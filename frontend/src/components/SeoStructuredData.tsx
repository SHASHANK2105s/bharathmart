import { useEffect } from "react";

interface SeoStructuredDataProps {
  id: string;
  schema: Record<string, unknown> | null;
}

/**
 * Dynamically injects Schema.org JSON-LD (<script type="application/ld+json">)
 * into document.head for Google Rich Snippets (Product, AggregateRating, Service, Organization).
 */
export default function SeoStructuredData({ id, schema }: SeoStructuredDataProps) {
  const serialized = schema ? JSON.stringify(schema) : "";

  useEffect(() => {
    if (!serialized) return;
    const domId = `bm-jsonld-${id}`;
    let el = document.getElementById(domId) as HTMLScriptElement | null;
    if (!el) {
      el = document.createElement("script");
      el.type = "application/ld+json";
      el.id = domId;
      document.head.appendChild(el);
    }
    el.textContent = serialized;
    return () => {
      const existing = document.getElementById(domId);
      if (existing) existing.remove();
    };
  }, [id, serialized]);

  return null;
}
