import { useEffect, useState } from "react";
import { api } from "../api/client";
import { Product } from "../types";
import AICompatibility from "./AICompatibility";

type Props = {
  product: Product;
};

// AI Major v5 upgrade package: thin wrapper around AICompatibility that
// gathers a small set of same-category products as candidates and checks
// them against POST /api/ai/v5/compatibility/check, so ProductDetail can
// drop this in with just the current product. Same graceful-degradation
// contract as the rest of the v5 components — silently renders nothing if
// there's no category, no other same-category products, or the AI Core
// service is offline.
export default function AICompatibilityAuto({ product }: Props) {
  const [result, setResult] = useState<any>(null);

  useEffect(() => {
    if (!product.category?.slug) {
      setResult(null);
      return;
    }
    let cancelled = false;
    api
      .get("/products", { params: { category: product.category.slug } })
      .then(({ data }) => {
        const candidates = (data as Product[])
          .filter((p) => p.id !== product.id)
          .slice(0, 6);
        if (candidates.length === 0) return null;
        return api.post("/ai/v5/compatibility/check", {
          primaryProduct: product,
          candidateProducts: candidates,
        });
      })
      .then((res) => {
        if (!cancelled) setResult(res ? res.data : null);
      })
      .catch(() => {
        if (!cancelled) setResult(null);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product.id, product.category?.slug]);

  if (!result) return null;
  return <AICompatibility result={result} />;
}
