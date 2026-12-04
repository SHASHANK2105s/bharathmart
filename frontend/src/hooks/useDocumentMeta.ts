import { useEffect } from "react";

const DEFAULT_TITLE = "TechnoMart — Official Indian B2B & B2C Marketplace | Direct Manufacturers";
const DEFAULT_DESCRIPTION =
  "TechnoMart (Official Website) — India's premier B2B and retail marketplace connecting verified manufacturers, wholesale suppliers, and buyers across India with best price quotes and instant delivery.";
const DEFAULT_CANONICAL = "https://technomart.up.railway.app/";
const DEFAULT_IMAGE = "https://technomart.up.railway.app/icons/icon-512.png";

export interface MetaOptions {
  canonicalUrl?: string;
  imageUrl?: string;
}

export function useDocumentMeta(
  title?: string,
  description?: string,
  options?: MetaOptions
) {
  const canonicalUrl = options?.canonicalUrl;
  const imageUrl = options?.imageUrl;

  useEffect(() => {
    const prevTitle = document.title;
    const metaDesc = document.querySelector('meta[name="description"]');
    const prevDesc = metaDesc?.getAttribute("content") || DEFAULT_DESCRIPTION;

    const ogTitle = document.querySelector('meta[property="og:title"]');
    const ogDesc = document.querySelector('meta[property="og:description"]');
    const twitterTitle = document.querySelector('meta[name="twitter:title"]');
    const twitterDesc = document.querySelector('meta[name="twitter:description"]');
    const canonicalEl = document.querySelector('link[rel="canonical"]');
    const ogUrl = document.querySelector('meta[property="og:url"]');
    const ogImage = document.querySelector('meta[property="og:image"]');
    const twitterImage = document.querySelector('meta[name="twitter:image"]');

    if (title) {
      document.title = title;
      if (ogTitle) ogTitle.setAttribute("content", title);
      if (twitterTitle) twitterTitle.setAttribute("content", title);
    }
    if (description) {
      if (metaDesc) metaDesc.setAttribute("content", description);
      if (ogDesc) ogDesc.setAttribute("content", description);
      if (twitterDesc) twitterDesc.setAttribute("content", description);
    }
    if (canonicalUrl) {
      if (canonicalEl) canonicalEl.setAttribute("href", canonicalUrl);
      if (ogUrl) ogUrl.setAttribute("content", canonicalUrl);
    }
    if (imageUrl) {
      if (ogImage) ogImage.setAttribute("content", imageUrl);
      if (twitterImage) twitterImage.setAttribute("content", imageUrl);
    }

    return () => {
      document.title = prevTitle || DEFAULT_TITLE;
      if (metaDesc) metaDesc.setAttribute("content", prevDesc);
      if (ogTitle) ogTitle.setAttribute("content", prevTitle || DEFAULT_TITLE);
      if (ogDesc) ogDesc.setAttribute("content", prevDesc);
      if (twitterTitle) twitterTitle.setAttribute("content", prevTitle || DEFAULT_TITLE);
      if (twitterDesc) twitterDesc.setAttribute("content", prevDesc);
      if (canonicalEl) canonicalEl.setAttribute("href", DEFAULT_CANONICAL);
      if (ogUrl) ogUrl.setAttribute("content", DEFAULT_CANONICAL);
      if (ogImage) ogImage.setAttribute("content", DEFAULT_IMAGE);
      if (twitterImage) twitterImage.setAttribute("content", DEFAULT_IMAGE);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, description, canonicalUrl, imageUrl]);
}
