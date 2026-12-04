import { FormEvent, useState } from "react";
import { Plus, Trash2, FileText, X } from "lucide-react";
import { api } from "../../api/client";
import { Product } from "../../types";

interface LineRow {
  productId?: string;
  itemName: string;
  sku?: string;
  quantity: number;
  unitPrice: number;
  taxRatePercent: number;
  discountAmount: number;
}

export default function QuotationBuilderModal({
  leadType,
  leadId,
  buyerName,
  products,
  sellerCompanyName,
  onClose,
  onSuccess,
}: {
  leadType: "INQUIRY" | "BUY_REQUIREMENT";
  leadId: string;
  buyerName: string;
  products: Product[];
  sellerCompanyName: string;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const defaultExpiry = new Date(Date.now() + 14 * 86400_000).toISOString().slice(0, 10);
  const [lines, setLines] = useState<LineRow[]>([
    { itemName: "", quantity: 1, unitPrice: 0, taxRatePercent: 18, discountAmount: 0 },
  ]);
  const [deliveryTimeDays, setDeliveryTimeDays] = useState("7");
  const [validUntil, setValidUntil] = useState(defaultExpiry);
  const [shippingCost, setShippingCost] = useState("0");
  const [discountAmount, setDiscountAmount] = useState("0");
  const [warrantyMonths, setWarrantyMonths] = useState("12");
  const [paymentTerms, setPaymentTerms] = useState("50% Advance, 50% Against Dispatch");
  const [deliveryTerms, setDeliveryTerms] = useState("Ex-Works / Insured Surface Freight");
  const [terms, setTerms] = useState("GST 18% extra unless noted. Subject to final spec confirmation.");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  function selectCatalogProduct(idx: number, productId: string) {
    const p = products.find((item) => item.id === productId);
    if (!p) return;
    setLines((prev) =>
      prev.map((row, i) =>
        i === idx
          ? {
              ...row,
              productId: p.id,
              itemName: p.name,
              sku: p.hsnCode || undefined,
              quantity: Math.max(1, p.moq || 1),
              unitPrice: p.priceFixed ?? p.priceMin ?? 1000,
              taxRatePercent: p.gstRatePercent ?? 18,
            }
          : row
      )
    );
  }

  const grossSubtotal = lines.reduce((sum, l) => sum + l.quantity * l.unitPrice, 0);
  const totalLineDiscount = lines.reduce((sum, l) => sum + Math.max(0, l.discountAmount), 0);
  const quoteDisc = Math.max(0, Number(discountAmount) || 0);
  const netBeforeTax = Math.max(0, grossSubtotal - totalLineDiscount - quoteDisc);
  const estTax = lines.reduce((sum, l) => {
    const lineNet = Math.max(0, l.quantity * l.unitPrice - l.discountAmount);
    return sum + lineNet * ((l.taxRatePercent ?? 18) / 100);
  }, 0);
  const shipping = Math.max(0, Number(shippingCost) || 0);
  const totalQty = Math.max(1, lines.reduce((sum, l) => sum + Math.max(1, l.quantity), 0));
  const grandTotal = Math.round(netBeforeTax + estTax + shipping);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const validLines = lines.filter((l) => l.itemName.trim() && l.unitPrice > 0 && l.quantity > 0);
    if (validLines.length === 0) {
      setError("Add at least one line item with item name, quantity, and unit price.");
      return;
    }

    setSubmitting(true);
    setError("");
    try {
      const endpoint =
        leadType === "INQUIRY"
          ? `/inquiries/${leadId}/quotations`
          : `/inquiries/buy-requirements/${leadId}/quotations`;

      await api.post(endpoint, {
        unitPrice: validLines[0].unitPrice,
        moq: totalQty,
        deliveryTimeDays: Math.max(1, Number(deliveryTimeDays) || 7),
        validUntil,
        taxRatePercent: validLines[0].taxRatePercent,
        shippingCost: shipping,
        discountAmount: quoteDisc,
        warrantyMonths: warrantyMonths ? Number(warrantyMonths) : undefined,
        paymentTerms: paymentTerms.trim() || undefined,
        deliveryTerms: deliveryTerms.trim() || undefined,
        terms: terms.trim() || undefined,
        items: validLines.map((l) => ({
          productId: l.productId,
          itemName: l.itemName.trim(),
          sku: l.sku?.trim() || undefined,
          quantity: l.quantity,
          unitPrice: l.unitPrice,
          taxRatePercent: l.taxRatePercent,
          discountAmount: l.discountAmount,
        })),
      });

      onSuccess();
      onClose();
    } catch (err: any) {
      setError(err?.response?.data?.error || "Could not create quotation.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 border border-black/15 dark:border-white/15 rounded-2xl max-w-4xl w-full p-6 shadow-2xl space-y-4 my-8">
        <div className="flex items-start justify-between border-b border-black/10 dark:border-white/10 pb-3">
          <div>
            <p className="text-[11px] uppercase font-bold text-brand-blue">{sellerCompanyName} — Official Quotation Builder</p>
            <h3 className="font-bold text-lg flex items-center gap-2">
              <FileText size={18} className="text-brand-blue" /> Commercial Quotation for {buyerName}
            </h3>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-black/5">
            <X size={18} />
          </button>
        </div>

        {error && <div className="p-3 rounded-xl bg-red-50 text-red-700 text-xs font-medium">{error}</div>}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold">Line Items (Pick from catalog or enter custom SKU)</span>
              <button
                type="button"
                onClick={() =>
                  setLines((prev) => [
                    ...prev,
                    { itemName: "", quantity: 1, unitPrice: 0, taxRatePercent: 18, discountAmount: 0 },
                  ])
                }
                className="text-xs text-brand-blue font-semibold inline-flex items-center gap-1 hover:underline"
              >
                <Plus size={13} /> Add Line Item
              </button>
            </div>

            {lines.map((row, idx) => (
              <div key={idx} className="p-3 rounded-xl bg-black/5 dark:bg-white/5 grid grid-cols-12 gap-2 items-end text-xs">
                <div className="col-span-12 sm:col-span-4">
                  <label className="text-[10px] text-gray-500 block mb-1">Catalog Item (Optional)</label>
                  <select
                    value={row.productId || ""}
                    onChange={(e) => selectCatalogProduct(idx, e.target.value)}
                    className="input-glass w-full text-xs mb-1.5"
                  >
                    <option value="">Custom item / manual entry…</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <input
                    required
                    placeholder="Item description *"
                    value={row.itemName}
                    onChange={(e) =>
                      setLines((prev) => prev.map((r, i) => (i === idx ? { ...r, itemName: e.target.value } : r)))
                    }
                    className="input-glass w-full text-xs"
                  />
                </div>
                <div className="col-span-4 sm:col-span-2">
                  <label className="text-[10px] text-gray-500 block mb-1">Qty *</label>
                  <input
                    required
                    type="number"
                    min="1"
                    value={row.quantity}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, quantity: Math.max(1, Number(e.target.value)) } : r))
                      )
                    }
                    className="input-glass w-full text-xs"
                  />
                </div>
                <div className="col-span-4 sm:col-span-2">
                  <label className="text-[10px] text-gray-500 block mb-1">Unit Rate (₹) *</label>
                  <input
                    required
                    type="number"
                    min="1"
                    step="0.01"
                    value={row.unitPrice || ""}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, unitPrice: Number(e.target.value) } : r))
                      )
                    }
                    className="input-glass w-full text-xs"
                  />
                </div>
                <div className="col-span-4 sm:col-span-2">
                  <label className="text-[10px] text-gray-500 block mb-1">GST %</label>
                  <input
                    type="number"
                    min="0"
                    max="28"
                    value={row.taxRatePercent}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, taxRatePercent: Number(e.target.value) } : r))
                      )
                    }
                    className="input-glass w-full text-xs"
                  />
                </div>
                <div className="col-span-10 sm:col-span-1">
                  <label className="text-[10px] text-gray-500 block mb-1">Disc ₹</label>
                  <input
                    type="number"
                    min="0"
                    value={row.discountAmount}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, discountAmount: Number(e.target.value) } : r))
                      )
                    }
                    className="input-glass w-full text-xs"
                  />
                </div>
                <div className="col-span-2 sm:col-span-1 flex justify-end pb-1">
                  {lines.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-red-500 p-1"
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="grid sm:grid-cols-5 gap-3 text-xs">
            <div>
              <label className="font-semibold block mb-1">Delivery (Days) *</label>
              <input
                required
                type="number"
                min="1"
                value={deliveryTimeDays}
                onChange={(e) => setDeliveryTimeDays(e.target.value)}
                className="input-glass w-full"
              />
            </div>
            <div>
              <label className="font-semibold block mb-1">Valid Until *</label>
              <input
                required
                type="date"
                value={validUntil}
                onChange={(e) => setValidUntil(e.target.value)}
                className="input-glass w-full"
              />
            </div>
            <div>
              <label className="font-semibold block mb-1">Shipping / Freight (₹)</label>
              <input
                type="number"
                min="0"
                value={shippingCost}
                onChange={(e) => setShippingCost(e.target.value)}
                className="input-glass w-full"
              />
            </div>
            <div>
              <label className="font-semibold block mb-1">Quote Discount (₹)</label>
              <input
                type="number"
                min="0"
                value={discountAmount}
                onChange={(e) => setDiscountAmount(e.target.value)}
                className="input-glass w-full"
              />
            </div>
            <div>
              <label className="font-semibold block mb-1">Warranty (Months)</label>
              <input
                type="number"
                min="0"
                value={warrantyMonths}
                onChange={(e) => setWarrantyMonths(e.target.value)}
                className="input-glass w-full"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="font-semibold block mb-1">Payment Terms</label>
              <input value={paymentTerms} onChange={(e) => setPaymentTerms(e.target.value)} className="input-glass w-full" />
            </div>
            <div>
              <label className="font-semibold block mb-1">Delivery Terms</label>
              <input value={deliveryTerms} onChange={(e) => setDeliveryTerms(e.target.value)} className="input-glass w-full" />
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold block mb-1">Commercial Terms & Conditions</label>
            <textarea rows={2} value={terms} onChange={(e) => setTerms(e.target.value)} className="input-glass w-full text-xs" />
          </div>

          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div>
              <span className="text-gray-600 dark:text-gray-300">
                Subtotal: ₹{grossSubtotal.toLocaleString("en-IN")} · Tax est: ₹{Math.round(estTax).toLocaleString("en-IN")} · Freight: ₹{shipping.toLocaleString("en-IN")}
              </span>
              <p className="text-sm font-black text-emerald-700 dark:text-emerald-300">
                Authoritative Server Grand Total ≈ ₹{grandTotal.toLocaleString("en-IN")}
              </p>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={onClose} className="btn-glass text-xs">
                Cancel
              </button>
              <button type="submit" disabled={submitting} className="btn-primary text-xs px-5">
                {submitting ? "Sending Quotation…" : "Send Official Quotation"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
