import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../api/client";
import { Product } from "../types";
import ProductCard from "../components/ProductCard";

export default function SearchResults() {
  const [searchParams] = useSearchParams();
  const q = searchParams.get("q") || "";
  const [products, setProducts] = useState<Product[]>([]);

  useEffect(() => {
    api.get("/products", { params: { q } }).then((res) => setProducts(res.data));
  }, [q]);

  return (
    <div className="max-w-7xl mx-auto px-4 py-8">
      <h1 className="font-bold text-xl mb-1">
        Search results for <span className="text-brand-blue">"{q}"</span>
      </h1>
      <p className="text-sm text-gray-500 mb-6">{products.length} products found</p>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
        {products.map((p) => (
          <ProductCard key={p.id} product={p} />
        ))}
        {products.length === 0 && <p className="text-sm text-gray-400 col-span-full">No matching products found.</p>}
      </div>
    </div>
  );
}
