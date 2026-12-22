import { useEffect, useState } from "react";
import { Rocket, Clock } from "lucide-react";
import { api } from "../../api/client";
import { useAuthStore } from "../../store/authStore";
import { BoostPricing, Product, ProductBoost } from "../../types";
import { RazorpayHandlerResponse, loadRazorpayScript } from "../../utils/razorpay";

// Preselects a product when the seller clicks "Boost" on a row in the
// Products tab (see SellerDashboard.tsx) — otherwise the seller just picks
// one from the dropdown here.
export default function BoostTab({ initialProductId }: { initialProductId?: string | null }) {
  const { user } = useAuthStore();
  const [products, setProducts] = useState<Product[]>([]);
  const [pricing, setPricing] = useState<BoostPricing | null>(null);
  const [boosts, setBoosts] = useState<ProductBoost[]>([]);
  const [selectedProductId, setSelectedProductId] = useState<string>("");
  const [days, setDays] = useState<number>(7);
  const [customDays, setCustomDays] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  function loadBoosts() {
    api.get<ProductBoost[]>("/boosts/mine").then((res) => setBoosts(res.data)).catch(() => undefined);
  }

  useEffect(() => {
    api.get<Product[]>("/products/mine").then((res) => setProducts(res.data.filter((p) => p.status === "ACTIVE")));
    api.get<BoostPricing>("/boosts/pricing").then((res) => setPricing(res.data));
    loadBoosts();
  }, []);

  useEffect(() => {
    if (initialProductId) setSelectedProductId(initialProductId);
  }, [initialProductId]);

  const effectiveDays = customDays.trim() ? Number(customDays) : days;
  const validDays = pricing != null && Number.isFinite(effectiveDays) && effectiveDays >= pricing.minDays && effectiveDays <= pricing.maxDays;
  const amount = pricing && validDays ? Math.round(pricing.pricePerDayInr * effectiveDays * 100) / 100 : null;

  const now = Date.now();
  const activeBoostByProduct = new Map(
    boosts.filter((b) => b.status === "ACTIVE" && b.endAt && new Date(b.endAt).getTime() > now).map((b) => [b.productId, b])
  );

  async function purchaseBoost() {
    if (!selectedProductId || !validDays || !pricing) return;
    setBusy(true);
    setError("");
    setSuccessMsg("");
    try {
      const res = await api.post("/boosts/checkout", { productId: selectedProductId, days: effectiveDays });
      const { boost, payment } = res.data as {
        boost: ProductBoost;
        payment:
          | { provider: "mock"; requiresAction: false }
          | { provider: "razorpay"; requiresAction: true; keyId: string; razorpayOrderId: string; amount: number; currency: string };
      };

      if (!payment.requiresAction) {
        setSuccessMsg(`Boost activated — this listing will rank higher in search for the next ${boost.days} days.`);
        loadBoosts();
        return;
      }

      await loadRazorpayScript();
      await new Promise<void>((resolve, reject) => {
        const rzp = new window.Razorpay({
          key: payment.keyId,
          amount: Math.round(payment.amount * 100),
          currency: payment.currency,
          order_id: payment.razorpayOrderId,
          name: "BharathMart",
          description: `Boost listing for ${effectiveDays} days`,
          prefill: { name: user?.name, email: user?.email },
          theme: { color: "#1A3FA0" },
          handler: async (response: RazorpayHandlerResponse) => {
            try {
              await api.post(`/boosts/${boost.id}/verify-payment`, {
                razorpayPaymentId: response.razorpay_payment_id,
                razorpaySignature: response.razorpay_signature,
              });
              setSuccessMsg(`Boost activated — this listing will rank higher in search for the next ${effectiveDays} days.`);
              loadBoosts();
              resolve();
            } catch {
              setError(
                `Payment was received but couldn't be verified. Please contact support with payment ID ${response.razorpay_payment_id}.`
              );
              reject(new Error("verification_failed"));
            }
          },
          modal: {
            ondismiss: () => {
              setError("Payment window closed before completing — no charge was made.");
              reject(new Error("dismissed"));
            },
          },
        });
        rzp.on("payment.failed", () => {
          setError("Payment failed — please try again.");
          reject(new Error("payment_failed"));
        });
        rzp.open();
      });
    } catch (err) {
      const message = (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? "Couldn't start the boost purchase. Please try again.";
      setError(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <h3 className="font-display font-bold text-lg mb-1 flex items-center gap-2">
        <Rocket size={18} className="text-brand-blue" /> Sponsored listings
      </h3>
      <p className="text-sm text-gray-500 dark:text-dark-textMuted mb-6 max-w-xl">
        Pay to move one of your listings toward the top of search results for a set number of days — a "Sponsored" tag
        shows on the listing while it's active.
      </p>

      {error && <p className="text-sm text-brand-red mb-4">{error}</p>}
      {successMsg && <p className="text-sm text-green-700 mb-4">{successMsg}</p>}

      <div className="card p-5 mb-8 max-w-xl space-y-3">
        <div>
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Listing to boost</label>
          <select
            value={selectedProductId}
            onChange={(e) => setSelectedProductId(e.target.value)}
            className="input-glass w-full"
          >
            <option value="">Select a live listing…</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {activeBoostByProduct.has(p.id) ? " (already boosted)" : ""}
              </option>
            ))}
          </select>
          {products.length === 0 && (
            <p className="text-xs text-gray-400 mt-1">Only ACTIVE (approved, live) listings can be boosted.</p>
          )}
        </div>

        {pricing && (
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Duration</label>
            <div className="flex gap-2 flex-wrap mb-2">
              {pricing.presets.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setDays(preset);
                    setCustomDays("");
                  }}
                  className={`text-xs font-semibold py-1.5 px-3 rounded-xl border transition-all ${
                    !customDays.trim() && days === preset
                      ? "bg-brand-blue text-white border-brand-blue"
                      : "bg-white dark:bg-slate-800 border-brand-blue/30 text-brand-blue hover:bg-brand-blue/10"
                  }`}
                >
                  {preset} days
                </button>
              ))}
            </div>
            <input
              placeholder={`Custom (${pricing.minDays}-${pricing.maxDays} days)`}
              value={customDays}
              onChange={(e) => setCustomDays(e.target.value.replace(/[^0-9]/g, ""))}
              className="input-glass w-full text-sm"
            />
            <p className="text-xs text-gray-500 dark:text-dark-textMuted mt-1">₹{pricing.pricePerDayInr}/day</p>
          </div>
        )}

        <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-700">
          <span className="text-sm font-semibold">{amount != null ? `₹${amount.toLocaleString("en-IN")}` : "—"}</span>
          <button
            type="button"
            disabled={!selectedProductId || !validDays || busy}
            onClick={purchaseBoost}
            className="btn-primary text-sm disabled:opacity-50"
          >
            {busy ? "Processing…" : "Boost this product"}
          </button>
        </div>
      </div>

      <h4 className="font-semibold text-sm mb-3">Your boosts</h4>
      <div className="space-y-2">
        {boosts.map((b) => {
          const isActive = b.status === "ACTIVE" && b.endAt && new Date(b.endAt).getTime() > now;
          return (
            <div key={b.id} className="card p-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold text-sm truncate">{b.product?.name ?? "Product"}</p>
                <p className="text-xs text-gray-500 dark:text-dark-textMuted flex items-center gap-1">
                  <Clock size={11} />
                  {b.days} days · ₹{b.amountInr.toLocaleString("en-IN")}
                  {b.endAt && isActive ? ` · ends ${new Date(b.endAt).toLocaleDateString("en-IN")}` : ""}
                </p>
              </div>
              <span
                className={`text-xs font-semibold px-2 py-1 rounded-full border shrink-0 ${
                  isActive
                    ? "bg-green-100 text-green-700 border-green-200"
                    : b.status === "PENDING"
                    ? "bg-brand-yellow/25 text-brand-text dark:text-dark-text border-brand-yellow/30"
                    : b.status === "CANCELLED"
                    ? "bg-brand-red/15 text-brand-red border-brand-red/25"
                    : "bg-gray-100 dark:bg-dark-surface text-gray-500 dark:text-dark-textMuted border-gray-200 dark:border-dark-border"
                }`}
              >
                {isActive ? "ACTIVE" : b.status === "ACTIVE" ? "EXPIRED" : b.status}
              </span>
            </div>
          );
        })}
        {boosts.length === 0 && <p className="text-sm text-gray-400">No boosts purchased yet.</p>}
      </div>
    </div>
  );
}
