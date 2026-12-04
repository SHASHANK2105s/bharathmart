import { useEffect, useState } from "react";
import { api } from "../api/client";
import { Product } from "../types";
import ProductCard from "./ProductCard";

export default function RelatedProducts({ productId, title = "Related products" }: { productId: string; title?: string }) {
  const [products, setProducts] = useState<Product[]>([]);

  useEffect(() => {
    api
      .get(`/recommendations/related/${productId}`)
      .then((res) => setProducts(res.data))
      .catch(() => setProducts([]));
  }, [productId]);

  if (products.length === 0) return null;

  return (
    <div className="mt-12">
      <h2 className="font-display font-bold text-xl mb-4">{title}</h2>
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
