import { useEffect } from "react";

export interface SeoProps {
  title?: string;
  description?: string;
  canonical?: string;
  keywords?: string;
  ogImage?: string;
  ogType?: "website" | "article" | "product";
  robots?: string;
}

const DEFAULT_TITLE = "BharathMart — India's Premier Hybrid B2B & B2C Marketplace";
const DEFAULT_DESC = "Official BharathMart marketplace. Connect directly with verified Indian manufacturers, wholesale suppliers, and trusted retail brands with escrow protection.";
const BASE_URL = (
  import.meta.env.VITE_SITE_URL ||
  (typeof window !== "undefined" ? window.location.origin : "https://bharathmart-frontend.onrender.com")
).replace(/\/$/, "");

export function useSeo({
  title,
  description,
  canonical,
  keywords,
  ogImage,
  ogType = "website",
  robots = "index,follow",
}: SeoProps) {
  useEffect(() => {
    const finalTitle = title ? `${title} | BharathMart` : DEFAULT_TITLE;
    document.title = finalTitle;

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

    const finalDesc = description || DEFAULT_DESC;
    setMeta("description", finalDesc);
    setMeta("og:description", finalDesc, true);
    setMeta("twitter:description", finalDesc);
    setMeta("og:title", finalTitle, true);
    setMeta("twitter:title", finalTitle);
    setMeta("og:type", ogType, true);
    setMeta("robots", robots);

    if (keywords) {
      setMeta("keywords", keywords);
    }

    const finalCanonical = canonical
      ? canonical.startsWith("http")
        ? canonical
        : `${BASE_URL}${canonical}`
      : `${BASE_URL}${window.location.pathname}`;
    let linkCanonical = document.querySelector('link[rel="canonical"]');
    if (!linkCanonical) {
      linkCanonical = document.createElement("link");
      linkCanonical.setAttribute("rel", "canonical");
      document.head.appendChild(linkCanonical);
    }
    linkCanonical.setAttribute("href", finalCanonical);
    setMeta("og:url", finalCanonical, true);

    if (ogImage) {
      setMeta("og:image", ogImage, true);
      setMeta("twitter:image", ogImage);
    }

    return () => {
      const robotsEl = document.querySelector('meta[name="robots"]');
      if (robotsEl) robotsEl.setAttribute("content", "index,follow");
    };
  }, [title, description, canonical, keywords, ogImage, ogType, robots]);
}


