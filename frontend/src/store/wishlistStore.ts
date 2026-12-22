import { create } from "zustand";
import { api } from "../api/client";

interface WishlistState {
  productIds: Set<string>;
  loaded: boolean;
  load: () => Promise<void>;
  add: (productId: string) => Promise<void>;
  remove: (productId: string) => Promise<void>;
  has: (productId: string) => boolean;
}

// Single in-flight promise so pages mounting 20+ ProductCards do not fire 20
// redundant /wishlist requests in parallel.
let inFlightWishlistLoad: Promise<void> | null = null;

export const useWishlistStore = create<WishlistState>((set, get) => ({
  productIds: new Set(),
  loaded: false,
  load: async () => {
    if (get().loaded) return;
    if (inFlightWishlistLoad) return inFlightWishlistLoad;
    inFlightWishlistLoad = api
      .get("/wishlist")
      .then((res) => {
        const ids = new Set<string>(
          Array.isArray(res.data) ? res.data.map((item: { productId: string }) => item.productId) : []
        );
        set({ productIds: ids, loaded: true });
      })
      .catch(() => {
        set({ loaded: true });
      })
      .finally(() => {
        inFlightWishlistLoad = null;
      });
    return inFlightWishlistLoad;
  },
  add: async (productId) => {
    await api.post(`/wishlist/${productId}`);
    set((state) => ({ productIds: new Set(state.productIds).add(productId) }));
  },
  remove: async (productId) => {
    await api.delete(`/wishlist/${productId}`);
    set((state) => {
      const next = new Set(state.productIds);
      next.delete(productId);
      return { productIds: next };
    });
  },
  has: (productId) => get().productIds.has(productId),
}));
