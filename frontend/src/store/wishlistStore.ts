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

export const useWishlistStore = create<WishlistState>((set, get) => ({
  productIds: new Set(),
  loaded: false,
  load: async () => {
    if (get().loaded) return;
    try {
      const res = await api.get("/wishlist");
      const ids = new Set<string>(res.data.map((item: { productId: string }) => item.productId));
      set({ productIds: ids, loaded: true });
    } catch {
      // Not logged in as a buyer, or request failed — leave wishlist empty.
      set({ loaded: true });
    }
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
