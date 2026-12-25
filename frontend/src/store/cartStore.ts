import { create } from "zustand";
import { Product, ProductVariant } from "../types";
import { useAuthStore } from "./authStore";
import { effectivePrice } from "../utils/pricing";
import { api } from "../api/client";

// Same constraint the backend enforces at checkout (see order.routes.ts):
// all items in one checkout must belong to a single seller. The cart itself
// doesn't block adding across sellers, but Cart.tsx/Checkout.tsx surface a
// clear warning using sellerIds() below, same as the mobile app's
// CartContext.js does client-side before calling the API.
export interface CartItem {
  productId: string;
  quantity: number;
  product: Product;
  // Which variant (size/color/etc.) this line is for — undefined for a
  // product with no variants, same as before this feature existed. Two
  // cart lines for the same product but different variants are distinct
  // entries (see the productId+variantId key used throughout this store).
  variantId?: string;
  variant?: ProductVariant;
  // Multi-Seller Buy Box: when an item is ordered from an alternative seller offer
  offerId?: string;
  offer?: any;
}

// Two lines are "the same" cart entry only if productId, variantId, and offerId match.
function sameLine(item: CartItem, productId: string, variantId?: string, offerId?: string): boolean {
  return item.productId === productId && item.variantId === variantId && item.offerId === offerId;
}

interface CartState {
  items: CartItem[];
  savedItems: CartItem[];
  loaded: boolean;
  lastError: string | null;
  clearError: () => void;
  load: () => Promise<void>;
  add: (product: Product, quantity?: number, variant?: ProductVariant, offer?: any) => void;
  updateQuantity: (productId: string, quantity: number, variantId?: string, offerId?: string) => void;
  remove: (productId: string, variantId?: string, offerId?: string) => void;
  clear: () => void;
  has: (productId: string, variantId?: string, offerId?: string) => boolean;
  totalItems: () => number;
  totalAmount: () => number;
  sellerIds: () => Set<string>;
  // "Save for later" moves a line item out of the active cart into a
  // separate saved bucket (and back).
  saveForLater: (productId: string, variantId?: string, offerId?: string) => void;
  moveToCart: (productId: string, variantId?: string, offerId?: string) => void;
  removeSaved: (productId: string, variantId?: string, offerId?: string) => void;
}

// --- Amazon-parity Phase 2: server-side persistent cart --------------------
// A signed-in buyer's cart now lives on the server (see
// backend/src/routes/cart.routes.ts) so it follows them across
// devices/browsers instead of being tied to one localStorage. Every method
// below still does an immediate local (optimistic) update first — so every
// existing call site (ProductCard, Header, ProductDetail, Checkout,
// BuyerDashboard, Cart.tsx) keeps working completely unchanged, with the
// same instant feel as before — and then fires the matching API call in
// the background, reconciling `items`/`savedItems` with whatever the
// server actually persisted (quantity clamps, a since-removed product,
// etc.) once the response lands.
//
// A guest (not logged in — no userId, since the backend cart requires
// auth) still gets a client-only cart, same as before this feature
// existed, persisted under a single shared "guest" bucket. On login, that
// guest bucket (plus, for anyone who used the app before this feature
// shipped, their old per-account localStorage cart) is merged into their
// new server-side cart via POST /cart/merge — see the useAuthStore
// subscriber at the bottom of this file.
const GUEST_CART_KEY = "BharathMart_cart_guest";
const GUEST_SAVED_KEY = "BharathMart_saved_guest";

function loadStoredItems(key: string): CartItem[] {
  try {
    const raw = localStorage.getItem(key) || localStorage.getItem(key.replace("BharathMart", "TechnoMart"));
    return raw ? (JSON.parse(raw) as CartItem[]) : [];
  } catch {
    // Corrupted/unparseable localStorage value — fall back to an empty
    // cart rather than crashing the whole app on load.
    return [];
  }
}

function loadStoredSaved(): CartItem[] {
  return loadStoredItems(GUEST_SAVED_KEY);
}

function persistItems(key: string, items: CartItem[]) {
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // Storage full or unavailable (e.g. private browsing on some
    // browsers) — the cart still works for the current session in
    // memory, it just won't survive a reload. Not worth surfacing to
    // the user over.
  }
}

// Pre-Phase-2 installs kept each account's cart under its own
// `TechnoMart_cart_<userId>` / `TechnoMart_saved_<userId>` key. Those
// keys are dead code going forward (the server is now the source of
// truth for signed-in buyers), but a buyer who added items under the old
// scheme and hasn't logged in since deserves to see them again once —
// this reads and clears that legacy key so it gets folded into the same
// merge-on-login call as the guest cart, then never looked at again.
function takeLegacyItems(userId: string, kind: "cart" | "saved"): CartItem[] {
  const key = `TechnoMart_${kind}_${userId}`;
  const items = loadStoredItems(key);
  if (items.length > 0) localStorage.removeItem(key);
  return items;
}

// Shape of one row as returned by GET/POST/PATCH/DELETE on /cart — see
// cartItemInclude in cart.routes.ts. Deliberately loose (Product/
// ProductVariant already have their own frontend types) rather than a
// full duplicate interface.
interface ServerCartRow {
  productId: string;
  quantity: number;
  variantId: string | null;
  offerId?: string | null;
  product: Product;
  variant: ProductVariant | null;
  offer?: any;
}
interface ServerCartResponse {
  items: ServerCartRow[];
  savedItems: ServerCartRow[];
}

function mapRow(row: ServerCartRow): CartItem {
  return {
    productId: row.productId,
    quantity: row.quantity,
    product: row.product,
    variantId: row.variantId ?? undefined,
    variant: row.variant ?? undefined,
    offerId: row.offerId ?? undefined,
    offer: row.offer ?? undefined,
  };
}

function applyServerCart(data: ServerCartResponse) {
  useCartStore.setState({
    items: data.items.map(mapRow),
    savedItems: data.savedItems.map(mapRow),
    loaded: true,
  });
}

// The pure local-state reducer shared by both the guest (localStorage-
// only) path and the optimistic-update-then-reconcile path used for
// signed-in buyers.
function addLocal(items: CartItem[], product: Product, quantity: number, variant?: ProductVariant, offer?: any): CartItem[] {
  const offerId = offer?.id;
  const existing = items.find((i) => sameLine(i, product.id, variant?.id, offerId));
  return existing
    ? items.map((i) => (sameLine(i, product.id, variant?.id, offerId) ? { ...i, quantity: i.quantity + quantity } : i))
    : [...items, { productId: product.id, quantity, product, variantId: variant?.id, variant, offerId, offer }];
}

// Tracks whose bucket the cart is currently reading/writing to. Kept
// outside the store itself since it's plumbing, not UI-facing state.
let activeUserId: string | null = useAuthStore.getState().user?.id ?? null;

export const useCartStore = create<CartState>((set, get) => ({
  items: activeUserId ? [] : loadStoredItems(GUEST_CART_KEY),
  savedItems: activeUserId ? [] : loadStoredSaved(),
  loaded: !activeUserId,
  lastError: null,
  clearError: () => set({ lastError: null }),
  load: async () => {
    if (!activeUserId) {
      set({ items: loadStoredItems(GUEST_CART_KEY), savedItems: loadStoredSaved(), loaded: true });
      return;
    }
    try {
      const res = await api.get<ServerCartResponse>("/cart");
      applyServerCart(res.data);
    } catch {
      // Not logged in as a buyer (e.g. a seller account), or the request
      // failed — leave whatever's currently in state and mark loaded so
      // callers don't spin forever.
      set({ loaded: true });
    }
  },
  add: (product, quantity = 1, variant, offer) => {
    // Cart is B2C-only — wholesale (MOQ/quote) listings go through
    // Request Quote instead.
    if (product.seller?.accountType !== "B2C") return;
    const minQty = Math.max(1, Number(offer?.minOrderQty ?? product.moq ?? 1) || 1);
    const effectiveQty = Math.max(minQty, quantity);
    set((state) => {
      const items = addLocal(state.items, product, effectiveQty, variant, offer);
      if (!activeUserId) persistItems(GUEST_CART_KEY, items);
      return { items, lastError: null };
    });
    if (activeUserId) {
      api
        .post<ServerCartResponse>("/cart/items", {
          productId: product.id,
          quantity: effectiveQty,
          variantId: variant?.id,
          offerId: offer?.id,
        })
        .then((res) => applyServerCart(res.data))
        .catch((err: any) => {
          set({ lastError: err?.response?.data?.error || "Could not update cart on server." });
        });
    }
  },
  updateQuantity: (productId, quantity, variantId, offerId) => {
    const targetItem = get().items.find((i) => sameLine(i, productId, variantId, offerId));
    const minQty = Math.max(1, Number(targetItem?.offer?.minOrderQty ?? targetItem?.product?.moq ?? 1) || 1);
    const clamped = Math.max(minQty, quantity);
    set((state) => {
      const items = state.items.map((i) => (sameLine(i, productId, variantId, offerId) ? { ...i, quantity: clamped } : i));
      if (!activeUserId) persistItems(GUEST_CART_KEY, items);
      return { items, lastError: null };
    });
    if (activeUserId) {
      api
        .patch<ServerCartResponse>(`/cart/items/${productId}`, { quantity: clamped, variantId, offerId })
        .then((res) => applyServerCart(res.data))
        .catch((err: any) => {
          set({ lastError: err?.response?.data?.error || "Requested quantity exceeds available stock or MOQ." });
          get().load().catch(() => undefined);
        });
    }
  },
  remove: (productId, variantId, offerId) => {
    set((state) => {
      const items = state.items.filter((i) => !sameLine(i, productId, variantId, offerId));
      if (!activeUserId) persistItems(GUEST_CART_KEY, items);
      return { items };
    });
    if (activeUserId) {
      api
        .delete<ServerCartResponse>(`/cart/items/${productId}`, { params: { variantId, offerId } })
        .then((res) => applyServerCart(res.data))
        .catch(() => undefined);
    }
  },
  clear: () => {
    if (!activeUserId) persistItems(GUEST_CART_KEY, []);
    set({ items: [] });
    if (activeUserId) {
      api
        .delete<ServerCartResponse>("/cart")
        .then((res) => applyServerCart(res.data))
        .catch(() => undefined);
    }
  },
  has: (productId, variantId, offerId) => get().items.some((i) => sameLine(i, productId, variantId, offerId)),
  totalItems: () => get().items.reduce((sum, i) => sum + i.quantity, 0),
  totalAmount: () =>
    get().items.reduce((sum, i) => {
      const price = i.offer?.price != null ? i.offer.price : effectivePrice(i.product, i.variant);
      return sum + i.quantity * price;
    }, 0),
  sellerIds: () =>
    new Set(
      get().items.map((i) => i.offer?.sellerId ?? i.product.sellerId ?? i.product.seller?.id ?? "")
    ),
  saveForLater: (productId, variantId, offerId) => {
    set((state) => {
      const moving = state.items.find((i) => sameLine(i, productId, variantId, offerId));
      if (!moving) return state;
      const items = state.items.filter((i) => !sameLine(i, productId, variantId, offerId));
      // Replaces any existing saved entry for the same product+variant
      // rather than duplicating it, same de-dup behavior `add` already
      // gives the cart.
      const savedItems = [...state.savedItems.filter((i) => !sameLine(i, productId, variantId, offerId)), moving];
      if (!activeUserId) {
        persistItems(GUEST_CART_KEY, items);
        persistItems(GUEST_SAVED_KEY, savedItems);
      }
      return { items, savedItems };
    });
    if (activeUserId) {
      api
        .patch<ServerCartResponse>(`/cart/items/${productId}`, { savedForLater: true, variantId, offerId })
        .then((res) => applyServerCart(res.data))
        .catch(() => undefined);
    }
  },
  moveToCart: (productId, variantId, offerId) => {
    set((state) => {
      const moving = state.savedItems.find((i) => sameLine(i, productId, variantId, offerId));
      if (!moving) return state;
      const savedItems = state.savedItems.filter((i) => !sameLine(i, productId, variantId, offerId));
      const existing = state.items.find((i) => sameLine(i, productId, variantId, offerId));
      const items = existing
        ? state.items.map((i) => (sameLine(i, productId, variantId, offerId) ? { ...i, quantity: i.quantity + moving.quantity } : i))
        : [...state.items, moving];
      if (!activeUserId) {
        persistItems(GUEST_CART_KEY, items);
        persistItems(GUEST_SAVED_KEY, savedItems);
      }
      return { items, savedItems };
    });
    if (activeUserId) {
      api
        .patch<ServerCartResponse>(`/cart/items/${productId}`, { savedForLater: false, variantId, offerId })
        .then((res) => applyServerCart(res.data))
        .catch(() => undefined);
    }
  },
  removeSaved: (productId, variantId, offerId) => {
    set((state) => {
      const savedItems = state.savedItems.filter((i) => !sameLine(i, productId, variantId, offerId));
      if (!activeUserId) persistItems(GUEST_SAVED_KEY, savedItems);
      return { savedItems };
    });
    if (activeUserId) {
      api
        .delete<ServerCartResponse>(`/cart/items/${productId}`, { params: { variantId, offerId } })
        .then((res) => applyServerCart(res.data))
        .catch(() => undefined);
    }
  },
}));

// A page refresh while already signed in has no login *transition* for
// the subscriber below to react to, so kick off the initial fetch here
// too. Fire-and-forget: the store starts with empty items for a
// signed-in buyer until this resolves (see the `loaded` flag).
if (activeUserId) {
  useCartStore.getState().load();
}

// Whenever the logged-in account changes (login, logout, or switching
// accounts), swap which bucket the cart reads/writes from.
useAuthStore.subscribe((state, prevState) => {
  const newUserId = state.user?.id ?? null;
  const prevUserId = prevState.user?.id ?? null;
  if (newUserId === prevUserId) return;

  const wasGuest = prevUserId === null;
  activeUserId = newUserId;

  if (newUserId && wasGuest) {
    // Login/signup: fold whatever was sitting in the guest cart — plus
    // any pre-Phase-2 per-account localStorage cart from before this
    // feature existed — into the buyer's new server-side cart.
    const guestItems = loadStoredItems(GUEST_CART_KEY);
    const guestSaved = loadStoredSaved();
    const legacyItems = takeLegacyItems(newUserId, "cart");
    const legacySaved = takeLegacyItems(newUserId, "saved");
    const mergeLines = [
      ...guestItems.map((i) => ({ productId: i.productId, quantity: i.quantity, variantId: i.variantId, offerId: i.offerId })),
      ...legacyItems.map((i) => ({ productId: i.productId, quantity: i.quantity, variantId: i.variantId, offerId: i.offerId })),
      ...guestSaved.map((i) => ({ productId: i.productId, quantity: i.quantity, variantId: i.variantId, offerId: i.offerId, savedForLater: true })),
      ...legacySaved.map((i) => ({ productId: i.productId, quantity: i.quantity, variantId: i.variantId, offerId: i.offerId, savedForLater: true })),
    ];

    if (mergeLines.length === 0) {
      useCartStore.getState().load();
      return;
    }
    api
      .post<ServerCartResponse>("/cart/merge", { items: mergeLines })
      .then((res) => {
        // Only clear the guest bucket once the merge actually landed
        // server-side — if it failed (offline, etc.) leave it in place
        // so nothing is lost; the next successful login retries the
        // merge.
        persistItems(GUEST_CART_KEY, []);
        persistItems(GUEST_SAVED_KEY, []);
        applyServerCart(res.data);
      })
      .catch(() => {
        useCartStore.getState().load();
      });
  } else if (newUserId) {
    // Switched between two logged-in accounts on the same browser.
    useCartStore.setState({ items: [], savedItems: [], loaded: false });
    useCartStore.getState().load();
  } else {
    // Logout: fall back to the shared guest bucket.
    useCartStore.setState({ items: loadStoredItems(GUEST_CART_KEY), savedItems: loadStoredSaved(), loaded: true });
  }
});

