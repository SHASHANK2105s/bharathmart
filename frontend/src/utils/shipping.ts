// Free-shipping threshold for the cart progress bar.
// No threshold existed in .env/config, so this defaults to ₹499 (a common
// Indian marketplace free-delivery cutoff). Change this single constant —
// or wire it up to VITE_FREE_SHIPPING_THRESHOLD in frontend/.env — to
// adjust it without touching Cart.tsx.
export const FREE_SHIPPING_THRESHOLD = Number(
  import.meta.env.VITE_FREE_SHIPPING_THRESHOLD ?? 499
);
