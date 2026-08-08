import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api/client";
import { useCartStore } from "../store/cartStore";
import { useAuthStore } from "../store/authStore";

export default function Checkout() {
  const { items, totalAmount, sellerIds, clear } = useCartStore();
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const [status, setStatus] = useState<"idle" | "placing" | "done" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [placedOrderId, setPlacedOrderId] = useState<string | null>(null);
  const multiSeller = sellerIds().size > 1;

  if (!user || user.role !== "BUYER") {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16 text-center text-gray-400">
        Please log in as a buyer to check out.
      </div>
    );
  }

  if (items.length === 0 && status !== "done") {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16 text-center text-gray-400">
        Your cart is empty — add some products before checking out.
      </div>
    );
  }

  async function handlePlaceOrder() {
    setStatus("placing");
    setErrorMsg(null);
    try {
      const res = await api.post("/orders/checkout", {
        items: items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
      });
      setPlacedOrderId(res.data.id);
      clear();
      setStatus("done");
    } catch (err) {
      const message =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? "Checkout failed. Try again.";
      setErrorMsg(message);
      setStatus("error");
    }
  }

  if (status === "done") {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16 text-center">
        <h1 className="font-display font-bold text-2xl text-brand-blue mb-2">Order Placed!</h1>
        <p className="text-gray-500 mb-1">
          {placedOrderId ? `Order #${placedOrderId.slice(-8)} — ` : ""}
          The seller has been notified and will ship your order.
        </p>
        <button onClick={() => navigate("/dashboard/buyer")} className="btn-primary mt-6">
          View My Orders
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto px-4 py-8">
      <h1 className="font-display font-bold text-2xl mb-6">Checkout</h1>

      {multiSeller && (
        <div className="card p-4 text-sm text-brand-red bg-brand-red/5 mb-4">
          Items from more than one seller are in your cart — go back to the cart and keep only one
          seller's items before checking out.
        </div>
      )}

      <div className="card p-5 mb-4">
        <h3 className="font-semibold text-sm mb-3">Order Summary</h3>
        <div className="space-y-2 mb-3">
          {items.map((item) => (
            <div key={item.productId} className="flex justify-between text-sm">
              <span className="text-brand-text/80">
                {item.product.name} x {item.quantity}
              </span>
              <span className="font-semibold">
                ₹{(item.quantity * (item.product.priceMin ?? item.product.priceMax ?? 0)).toLocaleString("en-IN")}
              </span>
            </div>
          ))}
        </div>
        <div className="border-t border-white/40 pt-3 flex justify-between">
          <span className="font-bold">Total</span>
          <span className="font-bold text-brand-blue">₹{totalAmount().toLocaleString("en-IN")}</span>
        </div>
      </div>

      {status === "error" && errorMsg && <p className="text-brand-red text-sm mb-3">{errorMsg}</p>}

      <button onClick={handlePlaceOrder} disabled={status === "placing" || multiSeller} className="btn-primary w-full">
        {status === "placing" ? "Placing order…" : "Pay & Place Order"}
      </button>
      <p className="text-center text-gray-400 text-xs mt-3">
        Payments are currently in test mode — no real charge will occur.
      </p>
    </div>
  );
}
