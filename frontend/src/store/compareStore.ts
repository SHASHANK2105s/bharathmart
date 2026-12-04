import { create } from "zustand";
import { Product } from "../types";

const MAX_COMPARE = 4;

interface CompareState {
  items: Product[];
  add: (product: Product) => void;
  remove: (productId: string) => void;
  clear: () => void;
  has: (productId: string) => boolean;
}

export const useCompareStore = create<CompareState>((set, get) => ({
  items: [],
  add: (product) =>
    set((state) => {
      if (state.items.some((p) => p.id === product.id)) return state;
      if (state.items.length >= MAX_COMPARE) return state;
      return { items: [...state.items, product] };
    }),
  remove: (productId) => set((state) => ({ items: state.items.filter((p) => p.id !== productId) })),
  clear: () => set({ items: [] }),
  has: (productId) => get().items.some((p) => p.id === productId),
}));

export const MAX_COMPARE_ITEMS = MAX_COMPARE;
