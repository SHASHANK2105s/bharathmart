import { useEffect } from "react";
import { Product } from "../types";

// Injects schema.org Product JSON-LD so Google can show price, stock
// status, and star rating directly in search results (a "rich snippet")
// instead of a plain blue link — this is a genuine click-through-rate
// lever for an e-commerce listing, not cosmetic. Google's crawler does
// execute JavaScript and reads structured data added this way (unlike the
// per-page <title>/description case in useDocumentMeta.ts, which has a
// real limitation for non-JS crawlers — this one doesn't share that
// limitation since Google is the only consumer of this particular tag).
export default function ProductStructuredData({
  product,
  price,
  rating,
}: {
  product: Product;
  price: number | null;
  rating?: { average: number; count: number } | null;
}) {
  useEffect(() => {
    const data: Record<string, unknown> = {
      "@context": "https://schema.org/",
      "@type": "Product",
      name: product.name,
      image: product.images?.length ? product.images : undefined,
      description: product.description,
      sku: product.id,
      brand: product.brand ? { "@type": "Brand", name: product.brand } : undefined,
      offers: price
        ? {
            "@type": "Offer",
            priceCurrency: "INR",
            price,
            availability:
              product.stock == null || product.stock > 0
                ? "https://schema.org/InStock"
                : "https://schema.org/OutOfStock",
          }
        : undefined,
      aggregateRating:
        rating && rating.count > 0
          ? {
              "@type": "AggregateRating",
              ratingValue: rating.average,
              reviewCount: rating.count,
            }
          : undefined,
    };

    const script = document.createElement("script");
    script.type = "application/ld+json";
    script.text = JSON.stringify(data);
    document.head.appendChild(script);
    return () => {
      document.head.removeChild(script);
    };
  }, [product, price, rating]);

  return null;
}
