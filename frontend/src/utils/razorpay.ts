// Shared Razorpay Checkout widget loader + types — used by any flow that
// opens the widget (buyer checkout in Checkout.tsx, seller boost purchase
// in BoostTab.tsx). Kept in one place so the `Window.Razorpay` global
// augmentation only exists once; TypeScript rejects two `declare global`
// blocks that give the same window property structurally different types.

// Minimal shape of what Razorpay's Checkout widget hands back to the
// `handler` callback on success.
export interface RazorpayHandlerResponse {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
}

// The full Razorpay SDK type surface is large; this is only the slice
// actually used across this app (constructor options + .open() + .on()).
export interface RazorpayInstance {
  open: () => void;
  on: (event: "payment.failed", handler: (response: unknown) => void) => void;
}
export interface RazorpayOptions {
  key: string;
  amount: number;
  currency: string;
  order_id: string;
  name: string;
  description?: string;
  prefill?: {
    name?: string;
    email?: string;
    contact?: string;
    method?: "upi" | "card" | "netbanking" | "wallet" | "emi";
    vpa?: string;
  };
  config?: {
    display?: {
      blocks?: Record<string, unknown>;
      sequence?: string[];
      preferences?: { show_default_blocks?: boolean };
    };
  };
  theme?: { color?: string };
  // Ties this payment to a buyer's saved Razorpay customer id, so the
  // widget can show/offer their previously-saved cards. Only meaningful
  // for buyer checkout (Checkout.tsx) — omitted everywhere else.
  customer_id?: string;
  handler: (response: RazorpayHandlerResponse) => void;
  modal?: { ondismiss?: () => void };
}
declare global {
  interface Window {
    Razorpay: new (options: RazorpayOptions) => RazorpayInstance;
  }
}

let razorpayScriptPromise: Promise<void> | null = null;
// Loads Razorpay's Checkout widget script once and caches the promise —
// safe to call on every checkout/boost-purchase attempt without
// re-injecting the script tag each time.
export function loadRazorpayScript(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  if (!razorpayScriptPromise) {
    razorpayScriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://checkout.razorpay.com/v1/checkout.js";
      script.onload = () => resolve();
      script.onerror = () => reject(new Error("Failed to load the Razorpay checkout script — check your connection."));
      document.body.appendChild(script);
    });
  }
  return razorpayScriptPromise;
}
