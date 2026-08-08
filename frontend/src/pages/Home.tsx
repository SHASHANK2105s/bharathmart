import { FormEvent, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Search } from "lucide-react";
import { api } from "../api/client";
import { Category, Product } from "../types";
import CategoryCard from "../components/CategoryCard";
import ProductCard from "../components/ProductCard";

export default function Home() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [query, setQuery] = useState("");
  const navigate = useNavigate();

  useEffect(() => {
    api.get("/categories").then((res) => setCategories(res.data));
    api.get("/products").then((res) => setProducts(res.data));
  }, []);

  function handleSearch(e: FormEvent) {
    e.preventDefault();
    if (query.trim()) navigate(`/search?q=${encodeURIComponent(query.trim())}`);
  }

  return (
    <div>
      {/* Hero */}
      <section className="bg-hero-gradient relative overflow-hidden">
        <div className="decor-blob -right-10 -top-10 w-72 h-72 bg-brand-yellow/25" />
        <div className="decor-blob -left-16 bottom-0 w-64 h-64 bg-brand-red/20" />
        <div className="decor-blob left-1/3 -top-24 w-56 h-56 bg-white/10" />
        <div className="max-w-5xl mx-auto px-4 py-16 relative text-center">
          <h1 className="text-white font-display font-extrabold text-3xl md:text-4xl mb-3">
            India Manufactures. BharathMart Connects.
          </h1>
          <p className="text-white/80 mb-8">
            Search millions of products and connect with verified suppliers across India.
          </p>
          <form
            onSubmit={handleSearch}
            className="flex max-w-xl mx-auto rounded-2xl overflow-hidden bg-white/20 backdrop-blur-lg border border-white/30 ring-1 ring-white/20 shadow-glass-lg"
          >
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="What are you looking for?"
              className="flex-1 px-4 py-3 outline-none text-sm bg-transparent text-white placeholder:text-white/70"
            />
            <button type="submit" className="btn-primary rounded-none px-6 flex items-center gap-2">
              <Search size={18} /> Search
            </button>
          </form>
        </div>
      </section>

      {/* Trending categories */}
      <section className="max-w-7xl mx-auto px-4 py-10">
        <h2 className="font-bold text-xl mb-6">Trending Categories</h2>
        <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-6">
          {categories.map((cat, i) => (
            <CategoryCard key={cat.id} category={cat} index={i} />
          ))}
          {categories.length === 0 && (
            <p className="text-sm text-gray-400 col-span-full">
              No categories yet — run the seed script to populate sample data.
            </p>
          )}
        </div>
      </section>

      {/* Popular products */}
      <section className="max-w-7xl mx-auto px-4 py-10">
        <div className="flex items-center justify-between mb-6">
          <h2 className="font-bold text-xl">Popular Products</h2>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
          {products.map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
          {products.length === 0 && <p className="text-sm text-gray-400 col-span-full">No products listed yet.</p>}
        </div>
      </section>

      {/* Post requirement CTA */}
      <section className="max-w-7xl mx-auto px-4 pb-16">
        <div className="relative bg-premium-gradient rounded-3xl p-8 flex flex-col md:flex-row items-center justify-between gap-4 text-white overflow-hidden shadow-glass-lg">
          <div className="decor-blob w-56 h-56 bg-white/15 -right-16 -top-16" />
          <div className="absolute inset-x-0 top-0 h-1/2 bg-glass-sheen-soft pointer-events-none" />
          <div className="relative">
            <h3 className="font-display font-bold text-xl">Can't find what you need?</h3>
            <p className="text-white/80 text-sm">Post your requirement and let sellers come to you.</p>
          </div>
          <a
            href="/post-requirement"
            className="relative bg-white/90 backdrop-blur-md text-brand-purple font-semibold px-5 py-2.5 rounded-xl shrink-0 ring-1 ring-white/60 shadow-glass-sm hover:-translate-y-0.5 hover:shadow-glass transition-all duration-200"
          >
            Post Your Requirement
          </a>
        </div>
      </section>
    </div>
  );
}
