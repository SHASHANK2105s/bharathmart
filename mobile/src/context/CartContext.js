import React, { createContext, useContext, useEffect, useState } from 'react';
import { api } from '../api/client';
import { useAuth } from './AuthContext';

// Mobile parity catch-up (deployment-readiness gap-analysis item): this
// used to be client-only, in-memory state — lost every time the app
// restarted, with a comment explaining the backend had "no persistent
// server-side cart". That was wrong by the time this was written: the
// backend has had one all along (see backend/src/routes/cart.routes.ts),
// the web app already uses it, mobile just never did. Switched to the
// real endpoints here.
//
// Response rows from the backend look like
// { id, productId, variantId, quantity, product, variant, savedForLater }
// — genuinely different from the old client-only shape CartScreen.js and
// CheckoutScreen.js already read ({ id, qty, Product }). Rather than
// rewrite both screens (real risk of missing a field reference somewhere
// in a plain-JS codebase with no type-checker to catch it), this context
// transforms every response into that exact legacy shape, with variantId/
// variant added as new optional fields neither screen reads yet. Zero
// changes needed to either screen for this phase; variant-selection UI
// on ProductDetailScreen.js is the next piece of work, not done here.
const CartContext = createContext(null);

function toLegacyShape(row) {
  return { id: row.productId, qty: row.quantity, Product: row.product, variantId: row.variantId, variant: row.variant, offerId: row.offerId, offer: row.offer };
}

export function CartProvider({ children }) {
  const { token } = useAuth();
  const [items, setItems] = useState([]);
  const [savedItems, setSavedItems] = useState([]);
  const [loading, setLoading] = useState(false);

  async function refresh() {
    if (!token) {
      setItems([]);
      setSavedItems([]);
      return;
    }
    setLoading(true);
    try {
      const data = await api.getCart(token);
      setItems((data.items || []).map(toLegacyShape));
      setSavedItems((data.savedItems || []).map(toLegacyShape));
    } catch {
      // Non-fatal — screens reading `items` just see an empty/stale cart
      // rather than crashing; the next refresh() (e.g. pull-to-refresh)
      // gets another chance.
    } finally {
      setLoading(false);
    }
  }

  // Load once on mount and whenever login state changes — mirrors the
  // web cart store's own auth-subscribe behaviour (fetch fresh on login,
  // clear on logout) rather than leaving a previous user's cart visible
  // for a moment after switching accounts on the same device.
  useEffect(() => {
    refresh();
  }, [token]);

  async function addToCart(product, qty = 1, variantId, offerId) {
    if (!token) throw new Error('You must be logged in to add items to your cart.');
    const data = await api.addCartItem(token, product.id, qty, variantId, offerId);
    setItems((data.items || []).map(toLegacyShape));
    setSavedItems((data.savedItems || []).map(toLegacyShape));
  }

  async function updateQty(productId, qty, variantId, offerId) {
    const data = await api.updateCartItem(token, productId, { quantity: qty, variantId, offerId });
    setItems((data.items || []).map(toLegacyShape));
    setSavedItems((data.savedItems || []).map(toLegacyShape));
  }

  async function removeItem(productId, variantId, offerId) {
    const data = await api.removeCartItem(token, productId, variantId, offerId);
    setItems((data.items || []).map(toLegacyShape));
    setSavedItems((data.savedItems || []).map(toLegacyShape));
  }

  // Amazon parity: Save for later & move to cart
  async function saveForLater(productId, variantId, offerId) {
    if (!token) return;
    const data = await api.updateCartItem(token, productId, { variantId, offerId, savedForLater: true });
    setItems((data.items || []).map(toLegacyShape));
    setSavedItems((data.savedItems || []).map(toLegacyShape));
  }

  async function moveToCart(productId, variantId, offerId) {
    if (!token) return;
    const data = await api.updateCartItem(token, productId, { variantId, offerId, savedForLater: false });
    setItems((data.items || []).map(toLegacyShape));
    setSavedItems((data.savedItems || []).map(toLegacyShape));
  }

  async function removeSaved(productId, variantId, offerId) {
    if (!token) return;
    const data = await api.removeCartItem(token, productId, variantId, offerId);
    setItems((data.items || []).map(toLegacyShape));
    setSavedItems((data.savedItems || []).map(toLegacyShape));
  }

  async function checkout(optsOrGstin) {
    if (!token) throw new Error('You must be logged in to check out.');
    if (items.length === 0) throw new Error('Your cart is empty.');
    
    const isLegacy = typeof optsOrGstin === 'string' || optsOrGstin === undefined;
    const checkoutPayload = isLegacy
      ? {
          items: items.map((i) => ({
            productId: i.id,
            quantity: i.qty,
            variantId: i.variantId || undefined,
            offerId: i.offerId || undefined,
          })),
          buyerGstin: optsOrGstin || undefined,
        }
      : {
          items: items.map((i) => ({
            productId: i.id,
            quantity: i.qty,
            variantId: i.variantId || undefined,
            offerId: i.offerId || undefined,
          })),
          buyerGstin: optsOrGstin.buyerGstin || undefined,
          addressId: optsOrGstin.addressId || undefined,
          deliverySpeed: optsOrGstin.deliverySpeed || 'STANDARD',
          couponCode: optsOrGstin.couponCode || undefined,
          redeemPoints: optsOrGstin.redeemPoints || undefined,
          paymentMethod: optsOrGstin.paymentMethod || 'ONLINE',
          creditLineId: optsOrGstin.creditLineId || undefined,
          upiUtr: optsOrGstin.upiUtr || undefined,
          upiApp: optsOrGstin.upiApp || undefined,
          upiVpa: optsOrGstin.upiVpa || undefined,
          upiFlow: optsOrGstin.upiFlow || undefined,
          saveUpi: optsOrGstin.saveUpi || false,
          giftWrap: optsOrGstin.giftWrap || false,
          giftMessage: optsOrGstin.giftMessage || undefined,
        };

    const response = await api.checkoutDetailed(token, checkoutPayload);
    // Keep cart intact if asynchronous payment gateway / UPI confirmation is still required
    if (!response.payment?.requiresAction) {
      await api.clearCart(token).catch(() => {});
      setItems([]);
    }
    const primaryOrder = response.orders?.[0] ?? null;
    if (primaryOrder) {
      return {
        ...primaryOrder,
        ...(response.payment ? { _payment: response.payment } : {}),
        _orders: response.orders,
        _ordersCount: response.orders?.length || 1,
      };
    }
    return primaryOrder;
  }

  return (
    <CartContext.Provider
      value={{
        items,
        savedItems,
        loading,
        refresh,
        addToCart,
        updateQty,
        removeItem,
        saveForLater,
        moveToCart,
        removeSaved,
        checkout,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  return useContext(CartContext);
}
