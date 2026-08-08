import React, { createContext, useContext, useState } from 'react';
import { api } from '../api/client';
import { useAuth } from './AuthContext';

// Phase 4's backend has no persistent server-side cart (see
// backend/src/routes/order.routes.ts) — checkout takes the full list of
// {productId, quantity} items in a single call. So the cart itself lives
// here, client-side, for the lifetime of the app session. Item shape is
// kept identical to the old server-cart shape ({ id, qty, Product }) so
// CartScreen.js and CheckoutScreen.js don't need any changes.
const CartContext = createContext(null);

export function CartProvider({ children }) {
  const { token } = useAuth();
  const [items, setItems] = useState([]);
  const [loading] = useState(false);

  // Kept for API-compatibility with screens that call refresh() on mount;
  // there's nothing to fetch since the cart is already in memory.
  async function refresh() {}

  async function addToCart(product, qty = 1) {
    setItems((prev) => {
      const existing = prev.find((i) => i.id === product.id);
      if (existing) {
        return prev.map((i) => (i.id === product.id ? { ...i, qty: i.qty + qty } : i));
      }
      return [...prev, { id: product.id, qty, Product: product }];
    });
  }

  async function updateQty(itemId, qty) {
    setItems((prev) => prev.map((i) => (i.id === itemId ? { ...i, qty } : i)));
  }

  async function removeItem(itemId) {
    setItems((prev) => prev.filter((i) => i.id !== itemId));
  }

  async function checkout() {
    if (!token) throw new Error('You must be logged in to check out.');
    if (items.length === 0) throw new Error('Your cart is empty.');
    // All items in one checkout must be from the same seller (Phase 4 backend
    // constraint) — surface a clear error client-side before hitting the API.
    const sellerIds = new Set(items.map((i) => i.Product?.sellerId ?? i.Product?.seller?.id));
    if (sellerIds.size > 1) {
      throw new Error('Items from more than one seller are in your cart — checkout one seller at a time.');
    }
    const order = await api.checkout(
      token,
      items.map((i) => ({ productId: i.id, quantity: i.qty }))
    );
    setItems([]);
    return order;
  }

  return (
    <CartContext.Provider value={{ items, loading, refresh, addToCart, updateQty, removeItem, checkout }}>
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  return useContext(CartContext);
}
