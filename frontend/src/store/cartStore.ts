import { create } from "zustand";
import { Product } from "../types";

// Same constraint the backend enforces at checkout (see order.routes.ts):
// all items in one checkout must belong to a single seller. The cart itself
// doesn't block adding across sellers, but Cart.tsx/Checkout.tsx surface a
// clear warning using sellerIds() below, same as the mobile app's
// CartContext.js does client-side before calling the API.
export interface CartItem {
  productId: string;
  quantity: number;
  product: Product;
}

interface CartState {
  items: CartItem[];
  add: (product: Product, quantity?: number) => void;
  updateQuantity: (productId: string, quantity: number) => void;
  remove: (productId: string) => void;
  clear: () => void;
  has: (productId: string) => boolean;
  totalItems: () => number;
  totalAmount: () => number;
  sellerIds: () => Set<string>;
}

// No persistent server-side cart exists in the backend (checkout takes a
// full items[] array in one call — see POST /orders/checkout), so like
// wishlistStore/compareStore this lives purely in memory for the session.
export const useCartStore = create<CartState>((set, get) => ({
  items: [],
  add: (product, quantity = 1) =>
    set((state) => {
      const existing = state.items.find((i) => i.productId === product.id);
      if (existing) {
        return {
          items: state.items.map((i) =>
            i.productId === product.id ? { ...i, quantity: i.quantity + quantity } : i
          ),
        };
      }
      return { items: [...state.items, { productId: product.id, quantity, product }] };
    }),
  updateQuantity: (productId, quantity) =>
    set((state) => ({
      items: state.items.map((i) => (i.productId === productId ? { ...i, quantity: Math.max(1, quantity) } : i)),
    })),
  remove: (productId) => set((state) => ({ items: state.items.filter((i) => i.productId !== productId) })),
  clear: () => set({ items: [] }),
  has: (productId) => get().items.some((i) => i.productId === productId),
  totalItems: () => get().items.reduce((sum, i) => sum + i.quantity, 0),
  totalAmount: () =>
    get().items.reduce((sum, i) => sum + i.quantity * (i.product.priceMin ?? i.product.priceMax ?? 0), 0),
  sellerIds: () => new Set(get().items.map((i) => i.product.sellerId ?? i.product.seller?.id ?? "")),
}));
