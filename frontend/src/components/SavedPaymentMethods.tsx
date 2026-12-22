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
  allowAddUpi?: boolean;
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

export default function SavedPaymentMethods({ refreshKey, allowAddUpi = false }: SavedPaymentMethodsProps) {
  const [methods, setMethods] = useState<SavedPaymentMethod[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [newUpiVpa, setNewUpiVpa] = useState("");
  const [savingUpi, setSavingUpi] = useState(false);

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

  async function handleAddUpi(e: React.FormEvent) {
    e.preventDefault();
    const vpa = newUpiVpa.trim();
    if (!vpa) return;
    setSavingUpi(true);
    setError("");
    try {
      await api.post("/payment-methods/upi", { vpa, setAsDefault: methods.length === 0 });
      setNewUpiVpa("");
      refresh();
    } catch (err: any) {
      setError(err?.response?.data?.error || "Enter a valid UPI ID (e.g. name@okaxis).");
    } finally {
      setSavingUpi(false);
    }
  }

  async function handleSetDefault(id: string) {
    await api.patch(`/payment-methods/${id}`, { isDefault: true });
    refresh();
  }

  async function handleDelete(id: string) {
    await api.delete(`/payment-methods/${id}`);
    refresh();
  }

  if (loading) return null; // don't block checkout rendering on this
  if (methods.length === 0 && !allowAddUpi) return null; // hide empty noise on checkout

  return (
    <div className="mb-3">
      {allowAddUpi && (
        <div className="card p-4 mb-3">
          <h3 className="font-semibold text-sm text-slate-900 dark:text-white mb-1">Saved Payment Methods &amp; UPI</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
            Save your UPI ID (VPA) for 1-tap checkout or manage cards saved during online payments.
          </p>
          <form onSubmit={handleAddUpi} className="flex flex-wrap gap-2">
            <input
              type="text"
              value={newUpiVpa}
              onChange={(e) => setNewUpiVpa(e.target.value)}
              placeholder="e.g. anita@okhdfcbank"
              className="input-glass flex-1 min-w-[12rem] text-xs py-2"
            />
            <button type="submit" disabled={savingUpi || !newUpiVpa.trim()} className="btn-primary text-xs py-2 px-4 disabled:opacity-50">
              {savingUpi ? "Saving..." : "Save UPI ID"}
            </button>
          </form>
        </div>
      )}
      {methods.length === 0 ? (
        allowAddUpi ? (
          <div className="card p-6 text-center text-xs text-slate-500 dark:text-slate-400">
            No saved cards or UPI IDs yet. Save a UPI handle above or check the “save card” option at checkout.
          </div>
        ) : null
      ) : (
        <>
          <p className="text-xs text-gray-400 mb-2">
            Saved payment methods (select a card in Razorpay or a saved UPI handle for 1-tap checkout)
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
        </>
      )}
      {error && methods.length === 0 && <p className="text-brand-red text-xs mt-2">{error}</p>}
    </div>
  );
}
