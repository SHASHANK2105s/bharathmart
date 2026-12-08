import { useEffect, useState } from "react";
import { Heart } from "lucide-react";
import { api } from "../api/client";
import { Product } from "../types";
import ProductCard from "../components/ProductCard";

interface WishlistItem {
  id: string;
  product: Product;
}

export default function Wishlist() {
  const [items, setItems] = useState<WishlistItem[] | null>(null);

  useEffect(() => {
    api
      .get("/wishlist")
      .then((res) => setItems(res.data))
      .catch(() => setItems([]));
  }, []);

  return (
    <div className="max-w-7xl mx-auto px-4 py-8">
      <h1 className="font-display font-bold text-2xl mb-1 flex items-center gap-2">
        <Heart className="text-brand-red" size={22} /> My Wishlist
      </h1>
      <p className="text-sm text-gray-500 dark:text-dark-textMuted mb-6">Products you've saved for later.</p>

      {items === null ? (
        <div className="text-center text-gray-400 py-16">Loading...</div>
      ) : items.length === 0 ? (
        <div className="text-center text-gray-400 py-16">
          Nothing saved yet — tap the heart icon on any product to add it here.
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {items.map((item) => (
            <ProductCard key={item.id} product={item.product} />
          ))}
        </div>
      )}
    </div>
  );
}
