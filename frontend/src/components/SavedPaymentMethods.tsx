import { useEffect, useState } from "react";
import { CreditCard, Smartphone, Trash2, Check } from "lucide-react";
import { api } from "../api/client";
import { SavedPaymentMethod } from "../types";

// Read-only-ish management list for a buyer's saved cards/UPI handles
// (Amazon-parity Phase 4). Rendered on the Checkout page above the "Pay
// Online" button. Actually *using* a saved method to skip re-entering
// details happens inside the Razorpay Checkout widget itself (it shows
// saved cards for the customer_id passed in) — this list is for
// reviewing/removing what's saved and picking a default, same role
// AddressBook plays for shipping addresses.
interface SavedPaymentMethodsProps {
  // Bumped by the parent after a save-card payment completes, to trigger
  // a refetch without this component needing its own polling.
  refreshKey?: number;
}

function methodLabel(m: SavedPaymentMethod): string {
  if (m.methodType === "card") {
    const network = m.cardNetwork || "Card";
    const type = m.cardType ? ` ${m.cardType}` : "";
    return `${network}${type} •••• ${m.cardLast4 || "----"}`;
  }
  if (m.methodType === "upi") {
    return m.upiVpa || "UPI";
  }
  return m.methodType;
}

export default function SavedPaymentMethods({ refreshKey }: SavedPaymentMethodsProps) {
  const [methods, setMethods] = useState<SavedPaymentMethod[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  function refresh() {
    api
      .get<SavedPaymentMethod[]>("/payment-methods")
      .then((res) => setMethods(res.data))
      .catch(() => setError("Couldn't load saved payment methods."))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);

  async function handleSetDefault(id: string) {
    await api.patch(`/payment-methods/${id}`, { isDefault: true });
    refresh();
  }

  async function handleDelete(id: string) {
    await api.delete(`/payment-methods/${id}`);
    refresh();
  }

  if (loading) return null; // don't block checkout rendering on this
  if (methods.length === 0) return null; // nothing saved yet — no empty-state noise on checkout

  return (
    <div className="mb-3">
      <p className="text-xs text-gray-400 mb-2">
        Saved cards (select one in the payment window to skip re-entering your card number)
      </p>
      <div className="space-y-2">
        {error && <p className="text-brand-red text-xs">{error}</p>}
        {methods.map((m) => (
          <div key={m.id} className="flex items-center justify-between gap-3 rounded-xl border border-gray-200 dark:border-dark-border px-3 py-2">
            <div className="flex items-center gap-2 min-w-0">
              {m.methodType === "upi" ? (
                <Smartphone size={14} className="text-brand-blue shrink-0" />
              ) : (
                <CreditCard size={14} className="text-brand-blue shrink-0" />
              )}
              <span className="text-sm truncate">{methodLabel(m)}</span>
              {m.isDefault && (
                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-brand-blue/10 text-brand-blue shrink-0">
                  Default
                </span>
              )}
            </div>
            <div className="flex gap-2 shrink-0">
              {!m.isDefault && (
                <button
                  type="button"
                  onClick={() => handleSetDefault(m.id)}
                  className="icon-btn-glass text-gray-400 hover:text-brand-blue"
                  title="Set as default"
                >
                  <Check size={14} />
                </button>
              )}
              <button
                type="button"
                onClick={() => handleDelete(m.id)}
                className="icon-btn-glass text-gray-400 hover:text-brand-red"
                title="Remove"
              >
                <Trash2 size={14} />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
