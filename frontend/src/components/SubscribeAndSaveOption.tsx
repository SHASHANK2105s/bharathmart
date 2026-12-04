import { FormEvent, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";
import { Address, SavedPaymentMethod } from "../types";

function addressLabel(a: Address): string {
  return `${a.label ? a.label + " — " : ""}${a.line1}, ${a.city}`;
}

function paymentLabel(m: SavedPaymentMethod): string {
  if (m.methodType === "card") return `${m.cardNetwork || "Card"} •••• ${m.cardLast4 || "----"}`;
  if (m.methodType === "upi") return m.upiVpa || "UPI";
  return m.methodType;
}

// "Subscribe & Save" opt-in on the product page (Phase 6) — a lightweight
// inline form (address + saved-payment-method pickers, not the full
// AddressBook/SavedPaymentMethods management UIs, which are too heavy for
// a product-page widget) rather than a separate page, so a buyer can set
// up a recurring order without leaving the product they're looking at.
// Requires at least one saved address and one saved (non-COD) payment
// method — see the empty-state copy below for what a buyer with neither
// sees instead of a broken form.
export default function SubscribeAndSaveOption({ productId, variantId }: { productId: string; variantId?: string }) {
  const { user } = useAuthStore();
  const [open, setOpen] = useState(false);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<SavedPaymentMethod[]>([]);
  const [addressId, setAddressId] = useState("");
  const [paymentMethodId, setPaymentMethodId] = useState("");
  const [frequency, setFrequency] = useState<"WEEKLY" | "MONTHLY">("MONTHLY");
  const [quantity, setQuantity] = useState(1);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open || addresses.length > 0) return;
    api.get<Address[]>("/addresses").then((res) => {
      setAddresses(res.data);
      setAddressId(res.data.find((a) => a.isDefault)?.id ?? res.data[0]?.id ?? "");
    });
    api.get<SavedPaymentMethod[]>("/payment-methods").then((res) => {
      setPaymentMethods(res.data);
      setPaymentMethodId(res.data.find((m) => m.isDefault)?.id ?? res.data[0]?.id ?? "");
    });
  }, [open, addresses.length]);

  async function subscribe(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.post("/subscribe-and-save", {
        productId,
        variantId,
        quantity,
        frequency,
        addressId,
        savedPaymentMethodId: paymentMethodId,
      });
      setDone(true);
    } catch (err: any) {
      setError(err?.response?.data?.error ?? "Couldn't set up Subscribe & Save. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!user || user.role !== "BUYER") return null;

  if (done) {
    return (
      <p className="text-sm text-green-700 flex items-center gap-1.5">
        <RefreshCw size={14} /> Subscribed — manage it anytime from your dashboard.
      </p>
    );
  }

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="text-sm text-brand-blue underline inline-flex items-center gap-1.5">
        <RefreshCw size={14} /> Subscribe & Save — get this delivered automatically
      </button>
    );
  }

  return (
    <form onSubmit={subscribe} className="card p-3 space-y-2 max-w-sm">
      <p className="text-sm font-semibold">Subscribe & Save</p>

      {addresses.length === 0 || paymentMethods.length === 0 ? (
        <p className="text-xs text-gray-500">
          You'll need at least one saved address and one saved payment method — add those from Checkout or your dashboard, then
          come back here.
        </p>
      ) : (
        <>
          <div className="flex gap-2">
            {(["WEEKLY", "MONTHLY"] as const).map((f) => (
              <button
                type="button"
                key={f}
                onClick={() => setFrequency(f)}
                className={frequency === f ? "tab-glass-active text-xs" : "tab-glass text-xs"}
              >
                {f === "WEEKLY" ? "Every week" : "Every month"}
              </button>
            ))}
          </div>
          <select value={addressId} onChange={(e) => setAddressId(e.target.value)} className="input-glass text-sm w-full">
            {addresses.map((a) => (
              <option key={a.id} value={a.id}>
                {addressLabel(a)}
              </option>
            ))}
          </select>
          <select value={paymentMethodId} onChange={(e) => setPaymentMethodId(e.target.value)} className="input-glass text-sm w-full">
            {paymentMethods.map((m) => (
              <option key={m.id} value={m.id}>
                {paymentLabel(m)}
              </option>
            ))}
          </select>
          <div className="flex items-center gap-2">
            <span className="text-xs text-gray-500">Qty</span>
            <input
              type="number"
              min={1}
              value={quantity}
              onChange={(e) => setQuantity(Math.max(1, Number(e.target.value)))}
              className="input-glass text-sm w-20"
            />
          </div>
          <button type="submit" disabled={busy} className="btn-primary text-sm w-full disabled:opacity-50">
            {busy ? "Setting up…" : "Start subscription"}
          </button>
        </>
      )}
      {error && <p className="text-xs text-brand-red">{error}</p>}
      <button type="button" onClick={() => setOpen(false)} className="text-xs text-gray-400 hover:text-gray-600">
        Cancel
      </button>
    </form>
  );
}

