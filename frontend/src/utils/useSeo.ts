import { useEffect } from "react";

export interface SeoProps {
  title?: string;
  description?: string;
  canonical?: string;
  keywords?: string;
  ogImage?: string;
  ogType?: "website" | "article" | "product";
}

const DEFAULT_TITLE = "BharathMart — India's Premier Hybrid B2B & B2C Marketplace";
const DEFAULT_DESC = "Official BharathMart marketplace. Connect directly with verified Indian manufacturers, wholesale suppliers, and trusted retail brands with escrow protection.";
const BASE_URL = (
  import.meta.env.VITE_SITE_URL ||
  (typeof window !== "undefined" ? window.location.origin : "https://bharathmart.up.railway.app")
).replace(/\/$/, "");

export function useSeo({
  title,
  description,
  canonical,
  keywords,
  ogImage,
  ogType = "website",
}: SeoProps) {
  useEffect(() => {
    // 1. Update Title
    const finalTitle = title ? `${title} | BharathMart` : DEFAULT_TITLE;
    document.title = finalTitle;

    // Helper to set or create meta tag
    const setMeta = (name: string, content: string, isProperty = false) => {
      const attr = isProperty ? "property" : "name";
      let el = document.querySelector(`meta[${attr}="${name}"]`);
      if (!el) {
        el = document.createElement("meta");
        el.setAttribute(attr, name);
        document.head.appendChild(el);
      }
      el.setAttribute("content", content);
    };

    // 2. Update Meta Description
    const finalDesc = description || DEFAULT_DESC;
    setMeta("description", finalDesc);
    setMeta("og:description", finalDesc, true);
    setMeta("twitter:description", finalDesc);

    // 3. Update OG Title
    setMeta("og:title", finalTitle, true);
    setMeta("twitter:title", finalTitle);

    // 4. Update OG Type
    setMeta("og:type", ogType, true);

    // 5. Update Keywords
    if (keywords) {
      setMeta("keywords", keywords);
    }

    // 6. Update Canonical Link
    const finalCanonical = canonical ? (canonical.startsWith("http") ? canonical : `${BASE_URL}${canonical}`) : `${BASE_URL}${window.location.pathname}`;
    let linkCanonical = document.querySelector('link[rel="canonical"]');
    if (!linkCanonical) {
      linkCanonical = document.createElement("link");
      linkCanonical.setAttribute("rel", "canonical");
      document.head.appendChild(linkCanonical);
    }
    linkCanonical.setAttribute("href", finalCanonical);
    setMeta("og:url", finalCanonical, true);

    // 7. Update OG Image
    if (ogImage) {
      setMeta("og:image", ogImage, true);
      setMeta("twitter:image", ogImage);
    }
  }, [title, description, canonical, keywords, ogImage, ogType]);
}


