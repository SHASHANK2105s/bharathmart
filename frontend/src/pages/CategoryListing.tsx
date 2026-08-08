import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { api } from "../api/client";
import { Category, Product } from "../types";
import ProductCard from "../components/ProductCard";

export default function CategoryListing() {
  const { slug } = useParams();
  const [category, setCategory] = useState<Category | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");

  useEffect(() => {
    if (!slug) return;
    api.get(`/categories/${slug}`).then((res) => setCategory(res.data));
  }, [slug]);

  useEffect(() => {
    if (!slug) return;
    const params: Record<string, string> = { category: slug };
    if (minPrice) params.minPrice = minPrice;
    if (maxPrice) params.maxPrice = maxPrice;
    api.get("/products", { params }).then((res) => setProducts(res.data));
  }, [slug, minPrice, maxPrice]);

  return (
    <div className="max-w-7xl mx-auto px-4 py-8">
      <h1 className="font-bold text-2xl mb-1">{category?.name || "Category"}</h1>
      <p className="text-sm text-gray-500 mb-6">{products.length} products found</p>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
        <aside className="card p-4 h-fit">
          <h3 className="font-semibold text-sm mb-3">Filters</h3>
          {category?.children && category.children.length > 0 && (
            <div className="mb-4">
              <p className="text-xs font-semibold text-gray-500 mb-2">Subcategories</p>
              <ul className="space-y-1 text-sm">
                {category.children.map((c) => (
                  <li key={c.id}>
                    <a href={`/category/${c.slug}`} className="hover:text-brand-blue">
                      {c.name}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div>
            <p className="text-xs font-semibold text-gray-500 mb-2">Price Range (₹)</p>
            <div className="flex gap-2">
              <input
                value={minPrice}
                onChange={(e) => setMinPrice(e.target.value)}
                placeholder="Min"
                className="input-glass w-1/2 rounded-lg"
              />
              <input
                value={maxPrice}
                onChange={(e) => setMaxPrice(e.target.value)}
                placeholder="Max"
                className="input-glass w-1/2 rounded-lg"
              />
            </div>
          </div>
        </aside>

        <div className="md:col-span-3 grid grid-cols-2 sm:grid-cols-3 gap-4">
          {products.map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
          {products.length === 0 && <p className="text-sm text-gray-400 col-span-full">No products match your filters.</p>}
        </div>
      </div>
    </div>
  );
}
