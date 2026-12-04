import { useEffect, useState } from "react";
import { api } from "../api/client";
import { Product } from "../types";
import ProductCard from "./ProductCard";
import { getRecentlyViewed } from "../utils/recentlyViewed";

export default function RecentlyViewed({ excludeId }: { excludeId?: string }) {
  const [products, setProducts] = useState<Product[]>([]);

  useEffect(() => {
    const ids = getRecentlyViewed(excludeId).slice(0, 10);
    if (ids.length === 0) {
      setProducts([]);
      return;
    }
    Promise.all(
      ids.map((id) =>
        api
          .get(`/products/${id}`)
          .then((res) => res.data as Product)
          .catch(() => null)
      )
    ).then((results) => setProducts(results.filter((p): p is Product => p !== null)));
  }, [excludeId]);

  if (products.length === 0) return null;

  return (
    <div className="mt-12">
      <h2 className="font-display font-bold text-xl mb-4">Recently viewed</h2>
      <div className="flex gap-4 overflow-x-auto pb-2">
        {products.map((p) => (
          <div key={p.id} className="w-48 shrink-0">
            <ProductCard product={p} />
          </div>
        ))}
      </div>
    </div>
  );
}
