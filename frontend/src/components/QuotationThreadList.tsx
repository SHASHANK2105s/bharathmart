import { FormEvent, useEffect, useState } from "react";
import { ChevronDown, ChevronUp, ShieldCheck, FileText, Share2, ShoppingBag, Columns } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { api } from "../api/client";
import { Quotation } from "../types";
import { useAuthStore } from "../store/authStore";
import AIQuoteComparison from "./AIQuoteComparison";
import { loadRazorpayScript, RazorpayHandlerResponse } from "../utils/razorpay";

const statusColors: Record<Quotation["status"], string> = {
  PENDING: "bg-brand-yellow/25 text-brand-text dark:text-dark-text border-brand-yellow/30",
  ACCEPTED: "bg-green-100/60 text-green-700 border-green-200/60",
  REJECTED: "bg-brand-red/15 text-brand-red border-brand-red/25",
  EXPIRED: "bg-gray-100/60 text-gray-500 dark:text-dark-textMuted border-gray-200/60",
  COUNTERED: "bg-brand-blue/10 text-brand-blue border-brand-blue/20",
};

type CounterForm = {
  unitPrice: string;
  moq: string;
  deliveryTimeDays: string;
  validUntil: string;
  taxRatePercent: string;
  shippingCost: string;
  warrantyMonths: string;
  paymentTerms: string;
  terms: string;
};

const EMPTY_COUNTER: CounterForm = {
  unitPrice: "",
  moq: "",
  deliveryTimeDays: "",
  validUntil: "",
  taxRatePercent: "18",
  shippingCost: "0",
  warrantyMonths: "",
  paymentTerms: "",
  terms: "",
};

function summaryLine(q: Quotation) {
  return `₹${q.unitPrice.toLocaleString("en-IN")} / unit · MOQ ${q.moq} · ${q.deliveryTimeDays} day delivery`;
}

function landedTotal(q: Quotation) {
  const base = q.unitPrice * q.moq;
  const disc = Math.max(0, q.discountAmount || 0);
  const net = Math.max(0, base - disc);
  const tax = net * ((q.taxRatePercent ?? 18) / 100);
  return Math.round(net + tax + (q.shippingCost ?? 0));
}

function ThreadCard({
  thread,
  viewerRole,
  viewerUserId,
  onChanged,
}: {
  thread: Quotation[];
  viewerRole: "BUYER" | "SELLER";
  viewerUserId: string;
  onChanged: () => void;
}) {
  const navigate = useNavigate();
  const tip = thread[thread.length - 1];
  const history = thread.slice(0, -1);
  const [showHistory, setShowHistory] = useState(false);
  const [busy, setBusy] = useState(false);
  const [countering, setCountering] = useState(false);
  const [converting, setConverting] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<"ONLINE" | "UPI_DIRECT" | "COD">("ONLINE");
  const [addressId, setAddressId] = useState("");
  const [addresses, setAddresses] = useState<Array<{ id: string; label?: string; line1: string; city: string; pincode: string }>>([]);
  const [buyerGstin, setBuyerGstin] = useState("");

  useEffect(() => {
    if (viewerRole !== "BUYER" || !converting || addresses.length > 0) return;
    api
      .get("/addresses")
      .then((res) => {
        const list = Array.isArray(res.data) ? res.data : [];
        setAddresses(list);
        if (list[0]?.id && !addressId) setAddressId(list[0].id);
      })
      .catch(() => undefined);
  }, [viewerRole, converting, addresses.length, addressId]);
  const [shareUrl, setShareUrl] = useState("");
  const [form, setForm] = useState<CounterForm>({
    ...EMPTY_COUNTER,
    unitPrice: String(tip.unitPrice),
    moq: String(tip.moq),
    deliveryTimeDays: String(tip.deliveryTimeDays),
    taxRatePercent: String(tip.taxRatePercent ?? 18),
    shippingCost: String(tip.shippingCost ?? 0),
    warrantyMonths: tip.warrantyMonths ? String(tip.warrantyMonths) : "",
    paymentTerms: tip.paymentTerms || "",
  });
  const [error, setError] = useState("");

  const isMyTurn = tip.status === "PENDING" && tip.proposedByUserId !== viewerUserId;
  const isMyOffer = tip.proposedByUserId === viewerUserId;

  async function act(action: "accept" | "reject") {
    setBusy(true);
    setError("");
    try {
      await api.patch(`/quotations/${tip.id}/${action}`);
      onChanged();
    } catch (err: any) {
      setError(err?.response?.data?.error || "Couldn't update that offer. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function downloadProforma() {
    setBusy(true);
    setError("");
    try {
      const res = await api.get(`/quotations/${tip.id}/proforma`, { responseType: "blob" });
      const blob = new Blob([res.data], { type: "application/pdf" });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `Proforma_Quotation_${tip.id.slice(-6).toUpperCase()}.pdf`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);
    } catch {
      setError("Could not download Proforma Invoice. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function createShareLink() {
    setBusy(true);
    setError("");
    try {
      const { data } = await api.post(`/quotations/${tip.id}/share`);
      const fullUrl = `${window.location.origin}${data.shareUrl}`;
      setShareUrl(fullUrl);
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(fullUrl).catch(() => {});
      }
    } catch {
      setError("Could not generate share link.");
    } finally {
      setBusy(false);
    }
  }

  async function convertToOrder(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await api.post(`/quotations/${tip.id}/convert-to-order`, {
        quantity: tip.moq,
        paymentMethod,
        addressId: addressId || undefined,
        buyerGstin: buyerGstin.trim() ? buyerGstin.trim().toUpperCase() : undefined,
      });
      const payment = res.data?.payment;
      const rzpOrderId = payment?.razorpayOrderId || payment?.orderId;
      const createdOrderId = res.data?.order?.id;
      if (payment?.provider === "razorpay" && payment?.requiresAction && rzpOrderId && createdOrderId) {
        await loadRazorpayScript();
        const rzp = new window.Razorpay({
          key: payment.keyId,
          amount: Math.round(Number(payment.amount) * 100),
          currency: payment.currency || "INR",
          order_id: rzpOrderId,
          name: "BharathMart B2B Procurement",
          description: `B2B Order #${String(createdOrderId).slice(-8)}`,
          handler: async (resp: RazorpayHandlerResponse) => {
            try {
              await api.post(`/orders/${createdOrderId}/verify-payment`, {
                razorpayOrderId: resp.razorpay_order_id,
                razorpayPaymentId: resp.razorpay_payment_id,
                razorpaySignature: resp.razorpay_signature,
              });
              setConverting(false);
              onChanged();
              navigate("/dashboard/buyer?tab=orders");
            } catch {
              setError("Payment authorized, but server verification failed. Check My Orders.");
            }
          },
        });
        rzp.open();
        return;
      }
      setConverting(false);
      onChanged();
      navigate("/dashboard/buyer?tab=orders");
    } catch (err: any) {
      setError(err?.response?.data?.error || "Could not convert quotation to order.");
    } finally {
      setBusy(false);
    }
  }

  async function submitCounter(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.post(`/quotations/${tip.id}/counter`, {
        unitPrice: Number(form.unitPrice),
        moq: Number(form.moq),
        deliveryTimeDays: Number(form.deliveryTimeDays),
        validUntil: form.validUntil,
        taxRatePercent: form.taxRatePercent ? Number(form.taxRatePercent) : undefined,
        shippingCost: form.shippingCost ? Number(form.shippingCost) : undefined,
        warrantyMonths: form.warrantyMonths ? Number(form.warrantyMonths) : undefined,
        paymentTerms: form.paymentTerms.trim() || undefined,
        terms: form.terms || undefined,
      });
      setForm(EMPTY_COUNTER);
      setCountering(false);
      onChanged();
    } catch (err: any) {
      setError(err?.response?.data?.error ?? "Couldn't send that counter-offer. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="bg-white/50 dark:bg-white/5 rounded-xl border border-black/10 dark:border-white/10 p-3.5 space-y-2.5">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <p className="font-semibold text-sm">{tip.seller?.companyName}</p>
            {tip.seller?.verificationStatus === "VERIFIED" && <ShieldCheck size={13} className="text-brand-blue" />}
            {tip.revisionNumber && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/10 font-mono">
                Rev #{tip.revisionNumber}
              </span>
            )}
          </div>
          <p className="text-sm font-medium mt-0.5">{summaryLine(tip)}</p>
          <p className="text-xs text-gray-500 dark:text-dark-textMuted mt-0.5">
            Est. Landed (incl. GST & freight): <strong>₹{landedTotal(tip).toLocaleString("en-IN")}</strong>
            {" · "}Valid till {new Date(tip.validUntil).toLocaleDateString()}
            {tip.seller?.rating ? ` · ${tip.seller.rating.toFixed(1)}★` : ""}
          </p>
          {(tip.paymentTerms || tip.warrantyMonths) && (
            <p className="text-[11px] text-gray-500 dark:text-dark-textMuted mt-0.5">
              {tip.paymentTerms ? `Payment: ${tip.paymentTerms}` : ""}
              {tip.paymentTerms && tip.warrantyMonths ? " · " : ""}
              {tip.warrantyMonths ? `Warranty: ${tip.warrantyMonths} months` : ""}
            </p>
          )}
          {tip.items && tip.items.length > 0 && (
            <div className="mt-1.5 text-[11px] bg-black/5 dark:bg-white/5 rounded-lg p-2 space-y-0.5">
              {tip.items.map((it, idx) => (
                <div key={idx} className="flex justify-between gap-2">
                  <span>
                    {it.itemName} × {it.quantity}
                  </span>
                  <span className="font-semibold">₹{Number(it.lineTotal ?? it.quantity * it.unitPrice).toLocaleString("en-IN")}</span>
                </div>
              ))}
            </div>
          )}
          {tip.terms && <p className="text-xs text-gray-500 dark:text-dark-textMuted mt-1">{tip.terms}</p>}
          {isMyOffer && tip.status === "PENDING" && (
            <p className="text-xs text-brand-blue mt-1 font-medium">Waiting for the other party to respond…</p>
          )}
        </div>
        <div className="flex flex-col items-end gap-2 shrink-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              disabled={busy}
              onClick={createShareLink}
              title="Generate secure share link"
              className="text-[11px] py-1 px-2 rounded-lg bg-black/5 dark:bg-white/10 hover:bg-black/10 font-medium inline-flex items-center gap-1"
            >
              <Share2 size={11} /> Share
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={downloadProforma}
              title="Download Official B2B Commercial Proforma Invoice PDF"
              className="text-[11px] py-1 px-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-400 font-semibold hover:bg-emerald-600 hover:text-white transition-all flex items-center gap-1"
            >
              <FileText size={12} />
              <span>Proforma PDF</span>
            </button>
            <span className={`text-xs font-semibold px-2 py-1 rounded-full border ${statusColors[tip.status]}`}>
              {thread.length > 1 && tip.status === "PENDING" ? "COUNTER OFFER" : tip.status}
            </span>
          </div>

          {isMyTurn && (
            <div className="flex gap-1">
              <button
                disabled={busy}
                onClick={() => act("accept")}
                className="text-xs py-1 px-2.5 rounded-lg bg-brand-blue text-white font-semibold hover:opacity-90 disabled:opacity-50"
              >
                Accept
              </button>
              <button
                disabled={busy}
                onClick={() => setCountering((v) => !v)}
                className="text-xs py-1 px-2.5 rounded-lg bg-white/70 border border-brand-blue/40 text-brand-blue font-semibold hover:bg-brand-blue hover:text-white disabled:opacity-50"
              >
                Counter
              </button>
              <button
                disabled={busy}
                onClick={() => act("reject")}
                className="text-xs py-1 px-2.5 rounded-lg bg-white/50 border border-gray-300/60 text-gray-600 font-semibold hover:bg-white/80 disabled:opacity-50"
              >
                Reject
              </button>
            </div>
          )}

          {tip.status === "ACCEPTED" && viewerRole === "BUYER" && (
            <button
              type="button"
              onClick={() => setConverting((v) => !v)}
              className="text-xs py-1.5 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-1.5"
            >
              <ShoppingBag size={13} />
              <span>Convert to Order</span>
            </button>
          )}
        </div>
      </div>

      {shareUrl && (
        <div className="text-[11px] bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 rounded-lg p-2 flex items-center justify-between gap-2">
          <span className="truncate font-mono">{shareUrl}</span>
          <span className="text-blue-600 font-semibold shrink-0">Copied / Ready</span>
        </div>
      )}

      {converting && tip.status === "ACCEPTED" && viewerRole === "BUYER" && (
        <form onSubmit={convertToOrder} className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800 grid sm:grid-cols-4 gap-2 items-end">
          <div>
            <label className="text-[11px] font-semibold block mb-1">Delivery Address</label>
            <select
              value={addressId}
              onChange={(e) => setAddressId(e.target.value)}
              className="input-glass text-xs w-full"
            >
              {addresses.length === 0 ? (
                <option value="">Default / Profile Address</option>
              ) : (
                addresses.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label || a.city} — {a.line1} ({a.pincode})
                  </option>
                ))
              )}
            </select>
          </div>
          <div>
            <label className="text-[11px] font-semibold block mb-1">Payment Method</label>
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as any)}
              className="input-glass text-xs w-full"
            >
              <option value="ONLINE">Online / Escrow Payment</option>
              <option value="UPI_DIRECT">UPI Direct</option>
              <option value="COD">Cash / Pay on Delivery</option>
            </select>
          </div>
          <div>
            <label className="text-[11px] font-semibold block mb-1">Buyer GSTIN (Optional)</label>
            <input
              value={buyerGstin}
              onChange={(e) => setBuyerGstin(e.target.value.toUpperCase())}
              maxLength={15}
              placeholder="15-char GSTIN"
              className="input-glass text-xs w-full uppercase"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="py-2 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold disabled:opacity-50"
          >
            {busy ? "Creating Order…" : `Confirm Order (₹${landedTotal(tip).toLocaleString("en-IN")})`}
          </button>
        </form>
      )}

      {history.length > 0 && (
        <div>
          <button
            onClick={() => setShowHistory((v) => !v)}
            className="text-xs text-gray-500 font-medium inline-flex items-center gap-1 hover:text-gray-700"
          >
            {showHistory ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
            {showHistory ? "Hide" : "Show"} negotiation history ({history.length})
          </button>
          {showHistory && (
            <div className="mt-2 space-y-1.5 border-l-2 border-gray-200/70 pl-3">
              {history.map((h) => (
                <div key={h.id} className="text-xs text-gray-500 dark:text-dark-textMuted">
                  <span className="font-semibold">
                    {h.proposedBy === "BUYER" ? "Buyer" : h.seller?.companyName ?? "Seller"}:
                  </span>{" "}
                  {summaryLine(h)}
                  <span className={`ml-1.5 px-1.5 py-0.5 rounded-full border text-[10px] ${statusColors[h.status]}`}>
                    {h.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {countering && (
        <form onSubmit={submitCounter} className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-black/10 dark:border-white/10">
          <input
            required
            type="number"
            min="0"
            step="0.01"
            placeholder="Counter unit price (₹)"
            value={form.unitPrice}
            onChange={(e) => setForm((f) => ({ ...f, unitPrice: e.target.value }))}
            className="input-glass text-xs"
          />
          <input
            required
            type="number"
            min="1"
            placeholder="Quantity / MOQ"
            value={form.moq}
            onChange={(e) => setForm((f) => ({ ...f, moq: e.target.value }))}
            className="input-glass text-xs"
          />
          <input
            required
            type="number"
            min="1"
            placeholder="Delivery (days)"
            value={form.deliveryTimeDays}
            onChange={(e) => setForm((f) => ({ ...f, deliveryTimeDays: e.target.value }))}
            className="input-glass text-xs"
          />
          <input
            required
            type="date"
            value={form.validUntil}
            onChange={(e) => setForm((f) => ({ ...f, validUntil: e.target.value }))}
            className="input-glass text-xs"
          />
          <input
            type="number"
            min="0"
            placeholder="Shipping cost (₹)"
            value={form.shippingCost}
            onChange={(e) => setForm((f) => ({ ...f, shippingCost: e.target.value }))}
            className="input-glass text-xs"
          />
          <input
            type="number"
            min="0"
            placeholder="Warranty (months)"
            value={form.warrantyMonths}
            onChange={(e) => setForm((f) => ({ ...f, warrantyMonths: e.target.value }))}
            className="input-glass text-xs"
          />
          <input
            placeholder="Payment terms (e.g. 50% Adv)"
            value={form.paymentTerms}
            onChange={(e) => setForm((f) => ({ ...f, paymentTerms: e.target.value }))}
            className="input-glass text-xs col-span-2"
          />
          <textarea
            placeholder="Additional commercial terms — optional"
            value={form.terms}
            onChange={(e) => setForm((f) => ({ ...f, terms: e.target.value }))}
            className="input-glass text-xs col-span-2 sm:col-span-4"
            rows={2}
          />
          <button
            type="submit"
            disabled={busy}
            className="col-span-2 sm:col-span-4 text-xs py-2 px-3 rounded-lg bg-brand-blue text-white font-semibold hover:opacity-90 disabled:opacity-50"
          >
            {busy ? "Sending…" : "Send Counter-Offer"}
          </button>
        </form>
      )}

      {error && <p className="text-xs text-brand-red font-medium">{error}</p>}
    </div>
  );
}

export default function QuotationThreadList({
  inquiryId,
  buyRequirementId,
  viewerRole,
}: {
  inquiryId?: string;
  buyRequirementId?: string;
  viewerRole: "BUYER" | "SELLER";
}) {
  const { user } = useAuthStore();
  const [quotations, setQuotations] = useState<Quotation[]>([]);
  const [loading, setLoading] = useState(true);
  const [showMatrix, setShowMatrix] = useState(true);

  const endpoint = inquiryId
    ? `/inquiries/${inquiryId}/quotations`
    : buyRequirementId
    ? `/inquiries/buy-requirements/${buyRequirementId}/quotations`
    : null;

  function load() {
    if (!endpoint) {
      setLoading(false);
      return;
    }
    setLoading(true);
    api
      .get<Quotation[]>(endpoint)
      .then((res) => setQuotations(res.data))
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inquiryId, buyRequirementId]);

  if (loading) return <p className="text-xs text-gray-400">Loading quotations…</p>;
  if (quotations.length === 0) {
    return (
      <p className="text-xs text-gray-400">
        {viewerRole === "BUYER"
          ? "No quotations received yet — matching sellers can respond from their Lead Manager."
          : "No quotation sent on this lead yet."}
      </p>
    );
  }

  const threads = new Map<string, Quotation[]>();
  for (const q of quotations) {
    const rootId = q.threadRootId ?? q.id;
    if (!threads.has(rootId)) threads.set(rootId, []);
    threads.get(rootId)!.push(q);
  }
  const threadList = Array.from(threads.values()).map((t) => [...t].sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
  threadList.sort((a, b) => b[b.length - 1].createdAt.localeCompare(a[a.length - 1].createdAt));
  const tips = threadList.map((t) => t[t.length - 1]);

  return (
    <div className="space-y-3">
      {/* Side-by-Side Quotation Comparison Matrix (Section 4.5) */}
      {viewerRole === "BUYER" && tips.length >= 2 && (
        <div className="rounded-xl border border-black/10 dark:border-white/10 overflow-hidden bg-white/60 dark:bg-white/5">
          <div className="flex items-center justify-between px-3 py-2 bg-black/5 dark:bg-white/10">
            <span className="text-xs font-bold flex items-center gap-1.5">
              <Columns size={13} className="text-brand-blue" /> Side-by-Side Supplier Comparison ({tips.length})
            </span>
            <button
              type="button"
              onClick={() => setShowMatrix((v) => !v)}
              className="text-[11px] font-semibold text-brand-blue hover:underline"
            >
              {showMatrix ? "Collapse Table" : "Expand Table"}
            </button>
          </div>
          {showMatrix && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px]">
                <thead>
                  <tr className="border-b border-black/10 dark:border-white/10 text-gray-500">
                    <th className="p-2 font-semibold">Attribute</th>
                    {tips.map((tip) => (
                      <th key={tip.id} className="p-2 font-bold min-w-[140px]">
                        <div className="flex items-center gap-1">
                          <span>{tip.seller?.companyName || "Seller"}</span>
                          {tip.seller?.verificationStatus === "VERIFIED" && (
                            <ShieldCheck size={12} className="text-brand-blue shrink-0" />
                          )}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/5 dark:divide-white/5">
                  <tr>
                    <td className="p-2 font-medium text-gray-500">Product / Items</td>
                    {tips.map((t) => (
                      <td key={t.id} className="p-2">
                        {t.items?.length ? t.items.map((i) => `${i.itemName} (×${i.quantity})`).join(", ") : "Standard RFQ Scope"}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="p-2 font-medium text-gray-500">Unit Price</td>
                    {tips.map((t) => (
                      <td key={t.id} className="p-2 font-bold">₹{t.unitPrice.toLocaleString("en-IN")}</td>
                    ))}
                  </tr>
                  <tr>
                    <td className="p-2 font-medium text-gray-500">MOQ / Quantity</td>
                    {tips.map((t) => (
                      <td key={t.id} className="p-2">{t.moq}</td>
                    ))}
                  </tr>
                  <tr>
                    <td className="p-2 font-medium text-gray-500">GST / Tax %</td>
                    {tips.map((t) => (
                      <td key={t.id} className="p-2">{t.taxRatePercent ?? 18}%</td>
                    ))}
                  </tr>
                  <tr>
                    <td className="p-2 font-medium text-gray-500">Shipping</td>
                    {tips.map((t) => (
                      <td key={t.id} className="p-2">₹{(t.shippingCost ?? 0).toLocaleString("en-IN")}</td>
                    ))}
                  </tr>
                  <tr>
                    <td className="p-2 font-medium text-gray-500">Est. Total Landed</td>
                    {tips.map((t) => (
                      <td key={t.id} className="p-2 font-black text-emerald-700 dark:text-emerald-400">
                        ₹{landedTotal(t).toLocaleString("en-IN")}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="p-2 font-medium text-gray-500">Delivery Timeline</td>
                    {tips.map((t) => (
                      <td key={t.id} className="p-2">{t.deliveryTimeDays} days</td>
                    ))}
                  </tr>
                  <tr>
                    <td className="p-2 font-medium text-gray-500">Warranty</td>
                    {tips.map((t) => (
                      <td key={t.id} className="p-2">{t.warrantyMonths ? `${t.warrantyMonths} mos` : "Standard"}</td>
                    ))}
                  </tr>
                  <tr>
                    <td className="p-2 font-medium text-gray-500">Payment Terms</td>
                    {tips.map((t) => (
                      <td key={t.id} className="p-2">{t.paymentTerms || "Escrow / Online"}</td>
                    ))}
                  </tr>
                  <tr>
                    <td className="p-2 font-medium text-gray-500">Valid Until</td>
                    {tips.map((t) => (
                      <td key={t.id} className="p-2">{new Date(t.validUntil).toLocaleDateString()}</td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {threadList.map((thread) => (
        <ThreadCard
          key={thread[0].id}
          thread={thread}
          viewerRole={viewerRole}
          viewerUserId={user?.id ?? ""}
          onChanged={load}
        />
      ))}

      {viewerRole === "BUYER" && threadList.length >= 2 && (
        <div className="pt-1">
          <AIQuoteComparison
            quotes={tips.map((tip) => ({
              id: tip.id,
              sellerName: tip.seller?.companyName || "Seller",
              unitPrice: tip.unitPrice,
              moq: tip.moq,
              deliveryTimeDays: tip.deliveryTimeDays,
              validUntil: tip.validUntil,
              terms: tip.terms ?? undefined,
            }))}
          />
        </div>
      )}
    </div>
  );
}
