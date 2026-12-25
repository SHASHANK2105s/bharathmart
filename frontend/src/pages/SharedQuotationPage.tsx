import { useEffect, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { ShieldCheck, FileText, ArrowLeft } from "lucide-react";
import { api } from "../api/client";
import { useSeo } from "../utils/useSeo";

export default function SharedQuotationPage() {
  useSeo({ title: "Shared Commercial Quotation", robots: "noindex,nofollow" });
  const { token } = useParams();
  const [quote, setQuote] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!token) return;
    api
      .get(`/quotations/shared/${token}`)
      .then((res) => setQuote(res.data))
      .catch(() => setError("Shared quotation link is invalid or has expired."))
      .finally(() => setLoading(false));
  }, [token]);

  if (loading) return <div className="max-w-3xl mx-auto px-4 py-16 text-center text-sm text-gray-500">Loading shared quotation…</div>;
  if (error || !quote) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-3">
        <p className="text-red-500 font-semibold">{error || "Not found"}</p>
        <Link to="/" className="btn-primary inline-block text-xs">
          Back to Marketplace
        </Link>
      </div>
    );
  }

  const subtotal = quote.unitPrice * quote.moq;
  const gst = subtotal * ((quote.taxRatePercent ?? 18) / 100);
  const grandTotal = subtotal - (quote.discountAmount || 0) + gst + (quote.shippingCost || 0);

  return (
    <div className="max-w-4xl mx-auto px-4 py-8 space-y-5">
      <div className="flex items-center justify-between gap-3">
        <Link to="/" className="inline-flex items-center gap-1.5 text-xs text-brand-blue font-semibold hover:underline">
          <ArrowLeft size={14} /> BharathMart Marketplace
        </Link>
        <span className="text-xs font-bold px-3 py-1 rounded-full bg-brand-blue/15 text-brand-blue">
          Status: {quote.status} • Rev #{quote.revisionNumber || 1}
        </span>
      </div>

      <div className="card p-6 space-y-4">
        <div className="flex flex-wrap justify-between gap-4 border-b border-black/10 dark:border-white/10 pb-4">
          <div>
            <p className="text-xs uppercase font-bold text-gray-500">Commercial Quotation</p>
            <h1 className="text-xl font-black mt-0.5 flex items-center gap-2">
              <FileText size={18} className="text-brand-blue" /> {quote.contextSummary}
            </h1>
            <p className="text-xs text-gray-500 mt-1">
              Valid until: <strong>{new Date(quote.validUntil).toLocaleDateString("en-IN")}</strong>
            </p>
          </div>
          <div className="text-right">
            <p className="font-bold text-sm flex items-center justify-end gap-1">
              {quote.seller?.companyName}
              {quote.seller?.verificationStatus === "VERIFIED" && <ShieldCheck size={14} className="text-brand-blue" />}
            </p>
            <p className="text-xs text-gray-500">
              {[quote.seller?.city, quote.seller?.state].filter(Boolean).join(", ")}
            </p>
            {quote.seller?.gstNo && <p className="text-xs font-mono text-gray-500">GSTIN: {quote.seller.gstNo}</p>}
          </div>
        </div>

        <div className="grid sm:grid-cols-4 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-black/5 dark:bg-white/5">
            <p className="text-gray-500">Unit Rate</p>
            <p className="text-base font-black">₹{Number(quote.unitPrice).toLocaleString("en-IN")}</p>
          </div>
          <div className="p-3 rounded-xl bg-black/5 dark:bg-white/5">
            <p className="text-gray-500">MOQ / Quantity</p>
            <p className="text-base font-black">{quote.moq}</p>
          </div>
          <div className="p-3 rounded-xl bg-black/5 dark:bg-white/5">
            <p className="text-gray-500">Delivery Time</p>
            <p className="text-base font-black">{quote.deliveryTimeDays} Days</p>
          </div>
          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30">
            <p className="text-emerald-700 dark:text-emerald-300">Est. Landed Total</p>
            <p className="text-base font-black text-emerald-700 dark:text-emerald-300">
              ₹{Math.round(grandTotal).toLocaleString("en-IN")}
            </p>
          </div>
        </div>

        {quote.items?.length > 0 && (
          <div className="overflow-x-auto border rounded-xl">
            <table className="w-full text-xs text-left">
              <thead className="bg-black/5 dark:bg-white/5">
                <tr>
                  <th className="p-2.5">Item</th>
                  <th className="p-2.5">Qty</th>
                  <th className="p-2.5">Unit Price</th>
                  <th className="p-2.5">GST %</th>
                  <th className="p-2.5 text-right">Line Total</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {quote.items.map((it: any, idx: number) => (
                  <tr key={idx}>
                    <td className="p-2.5 font-medium">{it.itemName}</td>
                    <td className="p-2.5">{it.quantity}</td>
                    <td className="p-2.5">₹{Number(it.unitPrice).toLocaleString("en-IN")}</td>
                    <td className="p-2.5">{it.taxRatePercent ?? 18}%</td>
                    <td className="p-2.5 text-right font-bold">₹{Number(it.lineTotal).toLocaleString("en-IN")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="text-xs text-gray-600 dark:text-gray-300 space-y-1">
          {quote.paymentTerms && <p><strong>Payment Terms:</strong> {quote.paymentTerms}</p>}
          {quote.deliveryTerms && <p><strong>Delivery Terms:</strong> {quote.deliveryTerms}</p>}
          {quote.warrantyMonths && <p><strong>Warranty:</strong> {quote.warrantyMonths} months</p>}
          {quote.terms && <p><strong>Additional Terms:</strong> {quote.terms}</p>}
        </div>
      </div>
    </div>
  );
}
