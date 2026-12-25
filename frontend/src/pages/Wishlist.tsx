import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Heart } from "lucide-react";
import { api } from "../api/client";
import { Product } from "../types";
import ProductCard from "../components/ProductCard";
import { useAuthStore } from "../store/authStore";
import { useSeo } from "../utils/useSeo";

interface WishlistItem {
  id: string;
  product: Product;
}

export default function Wishlist() {
  useSeo({
    title: "Saved Wishlist",
    robots: "noindex,nofollow",
  });
  const { user } = useAuthStore();
  const [items, setItems] = useState<WishlistItem[] | null>(null);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    if (!user) {
      setItems([]);
      return;
    }
    setLoadError("");
    api
      .get("/wishlist")
      .then((res) => setItems(res.data))
      .catch((err) => {
        setLoadError(err?.response?.data?.error || "Could not load your saved wishlist.");
        setItems([]);
      });
  }, [user]);

  return (
    <div className="max-w-7xl mx-auto px-4 py-8">
      <h1 className="font-display font-bold text-2xl mb-1 flex items-center gap-2">
        <Heart className="text-brand-red" size={22} /> My Wishlist
      </h1>
      <p className="text-sm text-gray-500 dark:text-dark-textMuted mb-6">Products you've saved for later.</p>

      {!user ? (
        <div className="card p-8 text-center space-y-3">
          <p className="text-sm text-gray-600 dark:text-dark-textMuted">
            Sign in to view and sync your saved wishlist across devices.
          </p>
          <Link to="/login" className="btn-primary inline-block text-xs px-5 py-2.5">
            Sign In to View Wishlist
          </Link>
        </div>
      ) : loadError ? (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">{loadError}</div>
      ) : items === null ? (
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
