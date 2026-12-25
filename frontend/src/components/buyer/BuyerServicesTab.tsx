import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Wrench, Bookmark, CheckCircle2, CreditCard, Star, Layers, AlertCircle } from "lucide-react";
import { api } from "../../api/client";
import { useCartStore } from "../../store/cartStore";
import { loadRazorpayScript, RazorpayHandlerResponse } from "../../utils/razorpay";
import CriteriaStarRating, {
  SERVICE_RATING_CRITERIA,
  hasAllCriteriaRated,
} from "../CriteriaStarRating";

export default function BuyerServicesTab() {
  const loadCart = useCartStore((s) => s.load);
  const [bookings, setBookings] = useState<any[]>([]);
  const [amcs, setAmcs] = useState<any[]>([]);
  const [savedCarts, setSavedCarts] = useState<any[]>([]);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [newCartName, setNewCartName] = useState("");
  const [msg, setMsg] = useState<{ text: string; isError?: boolean } | null>(null);
  const [ratingWoId, setRatingWoId] = useState<string | null>(null);
  const [serviceCriteria, setServiceCriteria] = useState<Record<string, number>>({});
  const [serviceComment, setServiceComment] = useState("");
  const [serviceRatingErr, setServiceRatingErr] = useState<string | null>(null);
  const [serviceHighlightMissing, setServiceHighlightMissing] = useState(false);
  const [submittingServiceReview, setSubmittingServiceReview] = useState(false);

  async function loadAll() {
    const [bRes, aRes, sRes, tRes] = await Promise.all([
      api.get("/services/bookings/mine").catch(() => ({ data: [] })),
      api.get("/services/amc-contracts/mine").catch(() => ({ data: [] })),
      api.get("/commerce/saved-carts").catch(() => ({ data: [] })),
      api.get("/commerce/transactions/mine").catch(() => ({ data: [] })),
    ]);
    setBookings(Array.isArray(bRes.data) ? bRes.data : []);
    setAmcs(Array.isArray(aRes.data) ? aRes.data : []);
    setSavedCarts(Array.isArray(sRes.data) ? sRes.data : []);
    setTransactions(Array.isArray(tRes.data) ? tRes.data : []);
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleRespondQuote(quotationId: string, action: "ACCEPT" | "REJECT") {
    try {
      await api.post(`/services/quotations/${quotationId}/respond`, { action });
      setMsg({ text: `Service quotation ${action.toLowerCase()}ed.` });
      loadAll();
    } catch (err: any) {
      setMsg({ text: err?.response?.data?.error || "Could not respond to quote.", isError: true });
    }
  }

  async function handlePayWorkOrder(workOrderId: string) {
    try {
      const res = await api.post(`/services/work-orders/${workOrderId}/pay`, { action: "INITIATE" });
      if (res.data?.status === "PAYMENT_CREATED" && res.data?.payment?.orderId) {
        const pay = res.data.payment;
        await loadRazorpayScript();
        const rzp = new window.Razorpay({
          key: pay.keyId,
          amount: Math.round(Number(pay.amount) * 100),
          currency: pay.currency || "INR",
          order_id: pay.orderId,
          name: "BharathMart Services",
          description: "Service Work Order Settlement",
          handler: async (resp: RazorpayHandlerResponse) => {
            await api.post(`/services/work-orders/${workOrderId}/pay`, {
              action: "VERIFY",
              razorpayOrderId: resp.razorpay_order_id,
              razorpayPaymentId: resp.razorpay_payment_id,
              razorpaySignature: resp.razorpay_signature,
            });
            setMsg({ text: "Work order payment verified and settled." });
            loadAll();
          },
        });
        rzp.open();
        return;
      }
      setMsg({ text: "Work order payment recorded cleanly." });
      loadAll();
    } catch (err: any) {
      setMsg({ text: err?.response?.data?.error || "Service payment failed.", isError: true });
    }
  }

  async function handleAmcAction(amcId: string, action: "LOG_VISIT" | "RENEW" | "CANCEL") {
    try {
      await api.patch(`/services/amc-contracts/${amcId}`, { action });
      setMsg({ text: `AMC contract ${action.toLowerCase().replace("_", " ")} complete.` });
      loadAll();
    } catch (err: any) {
      setMsg({ text: err?.response?.data?.error || "Could not update AMC contract.", isError: true });
    }
  }

  async function handleSignoffWorkOrder(workOrderId: string) {
    try {
      await api.patch(`/services/work-orders/${workOrderId}/status`, {
        status: "CUSTOMER_APPROVED",
        customerSignoffName: "Verified Customer Approval",
      });
      setMsg({ text: "Work order signed off as CUSTOMER_APPROVED." });
      loadAll();
    } catch (err: any) {
      setMsg({ text: err?.response?.data?.error || "Signoff failed.", isError: true });
    }
  }

  async function handleSubmitServiceReview(workOrderId: string) {
    if (!hasAllCriteriaRated(serviceCriteria, SERVICE_RATING_CRITERIA)) {
      setServiceHighlightMissing(true);
      setServiceRatingErr("Please rate all 5 service performance criteria before submitting.");
      return;
    }
    setSubmittingServiceReview(true);
    setServiceRatingErr(null);
    setServiceHighlightMissing(false);
    try {
      await api.post(`/services/work-orders/${workOrderId}/review`, {
        workQuality: serviceCriteria.workQuality,
        punctuality: serviceCriteria.punctuality,
        professionalism: serviceCriteria.professionalism,
        communication: serviceCriteria.communication,
        valueForMoney: serviceCriteria.valueForMoney,
        comment: serviceComment.trim() || "Verified work order review submitted.",
      });
      setRatingWoId(null);
      setServiceCriteria({});
      setServiceComment("");
      setMsg({ text: "Multi-criteria verified service review submitted." });
      loadAll();
    } catch (err: any) {
      setMsg({ text: err?.response?.data?.error || "Could not submit review.", isError: true });
    } finally {
      setSubmittingServiceReview(false);
    }
  }

  async function handleSaveActiveCart(e: React.FormEvent) {
    e.preventDefault();
    if (!newCartName.trim()) return;
    try {
      await api.post("/commerce/saved-carts", { name: newCartName.trim() });
      setNewCartName("");
      setMsg({ text: "Active cart saved for later reuse." });
      loadAll();
    } catch (err: any) {
      setMsg({ text: err?.response?.data?.error || "Could not save cart (make sure cart has items).", isError: true });
    }
  }

  return (
    <div className="space-y-6">
      {msg && (
        <div className={`p-3 rounded-xl text-xs flex items-center gap-2 ${msg.isError ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}>
          {msg.isError ? <AlertCircle size={14} /> : <CheckCircle2 size={14} />}
          <span>{msg.text}</span>
        </div>
      )}

      {/* Service Bookings & Work Orders */}
      <div className="card p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-sm flex items-center gap-2">
            <Wrench size={15} className="text-brand-blue" /> My Service Bookings & Work Orders ({bookings.length})
          </h3>
          <Link to="/services" className="btn-primary text-xs">Browse Services</Link>
        </div>

        {bookings.length === 0 ? (
          <p className="text-xs text-gray-400">No services booked yet. Discover installation, repair & AMC services in /services.</p>
        ) : (
          <div className="space-y-3 text-xs">
            {bookings.map((b) => {
              const wo = b.workOrder;
              const openQuote = b.quotations?.find((q: any) => q.status === "SENT" || q.status === "REVISED");
              return (
                <div key={b.id} className="p-3.5 rounded-xl border border-gray-200 dark:border-slate-700 space-y-2">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div>
                      <span className="font-bold">{b.serviceListing?.title}</span>
                      <span className="text-gray-400 ml-2">#{b.bookingNumber} · {b.provider?.businessName}</span>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-brand-blue/10 text-brand-blue font-bold">
                      {wo?.status || b.status}
                    </span>
                  </div>
                  {b.quotedTotal != null && (
                    <p className="font-semibold">Total / Quoted: ₹{b.quotedTotal.toLocaleString("en-IN")} · Payment: {b.paymentStatus}</p>
                  )}
                  {(wo?.completionReport || wo?.afterPhotos?.length > 0) && (
                    <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 space-y-1.5">
                      {wo.completionReport && <p className="text-slate-700 dark:text-slate-300">Report: {wo.completionReport}</p>}
                      {Array.isArray(wo.afterPhotos) && wo.afterPhotos.length > 0 && (
                        <div className="flex gap-2 flex-wrap">
                          {wo.afterPhotos.map((src: string, idx: number) => (
                            <img key={idx} src={src} alt="Completion evidence" className="w-16 h-16 rounded-lg object-cover border border-slate-200" />
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {openQuote && (
                      <>
                        <button type="button" onClick={() => handleRespondQuote(openQuote.id, "ACCEPT")} className="btn-primary text-xs">
                          Accept Quote (₹{openQuote.totalAmount.toLocaleString("en-IN")})
                        </button>
                        <button type="button" onClick={() => handleRespondQuote(openQuote.id, "REJECT")} className="btn-secondary text-xs">
                          Reject Quote
                        </button>
                      </>
                    )}
                    {wo && wo.paymentStatus === "unpaid" && (wo.finalAmount || 0) > 0 && (
                      <button type="button" onClick={() => handlePayWorkOrder(wo.id)} className="btn-secondary text-xs inline-flex items-center gap-1">
                        <CreditCard size={12} /> Pay Service
                      </button>
                    )}
                    {wo?.status === "COMPLETED" && (
                      <button type="button" onClick={() => handleSignoffWorkOrder(wo.id)} className="btn-primary text-xs">
                        Approve & Sign Off
                      </button>
                    )}
                    {wo && ["COMPLETED", "CUSTOMER_APPROVED", "SETTLED"].includes(wo.status) && !wo.review && (
                      <button
                        type="button"
                        onClick={() => {
                          setRatingWoId((cur) => (cur === wo.id ? null : wo.id));
                          setServiceRatingErr(null);
                          setServiceHighlightMissing(false);
                        }}
                        className="btn-secondary text-xs inline-flex items-center gap-1"
                      >
                        <Star size={12} /> {ratingWoId === wo.id ? "Close Rating Form" : "Rate Service Performance"}
                      </button>
                    )}
                  </div>

                  {wo && ratingWoId === wo.id && (
                    <div className="pt-3 mt-2 border-t border-slate-200 dark:border-slate-700 space-y-3">
                      <CriteriaStarRating
                        criteria={SERVICE_RATING_CRITERIA}
                        values={serviceCriteria}
                        onChange={(next) => {
                          setServiceCriteria(next);
                          if (hasAllCriteriaRated(next, SERVICE_RATING_CRITERIA)) {
                            setServiceRatingErr(null);
                            setServiceHighlightMissing(false);
                          }
                        }}
                        validationError={serviceRatingErr}
                        highlightMissing={serviceHighlightMissing}
                        title="Rate Completed Service Work Order"
                        subtitle="Score technician execution across all 5 quality & SLA dimensions"
                      />
                      <textarea
                        rows={2}
                        placeholder="Share feedback on installation precision, technician conduct, and timing..."
                        value={serviceComment}
                        onChange={(e) => setServiceComment(e.target.value)}
                        className="input-glass w-full text-xs"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={submittingServiceReview}
                          onClick={() => handleSubmitServiceReview(wo.id)}
                          className="btn-primary text-xs"
                        >
                          {submittingServiceReview ? "Submitting…" : "Submit Service Rating"}
                        </button>
                        <button type="button" onClick={() => setRatingWoId(null)} className="btn-secondary text-xs">
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Unified Product + Service Transactions */}
      {transactions.length > 0 && (
        <div className="card p-5 space-y-3">
          <h3 className="font-bold text-sm flex items-center gap-2"><Layers size={15} /> Unified Product + Service Transactions ({transactions.length})</h3>
          <div className="space-y-2 text-xs">
            {transactions.map((t) => (
              <div key={t.id} className="p-3 rounded-xl border border-gray-200 dark:border-slate-700 flex items-center justify-between flex-wrap gap-2">
                <div>
                  <span className="font-bold">{t.referenceCode}</span> · {t.transactionKind} · Total ₹{t.grandTotal.toLocaleString("en-IN")}
                </div>
                <span className="text-gray-500">
                  {t.orders?.length || 0} Product Order(s) · {t.serviceBookings?.length || 0} Service Work Order(s)
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Saved Carts */}
      <div className="card p-5 space-y-3">
        <h3 className="font-bold text-sm flex items-center gap-2"><Bookmark size={15} /> Saved Cart Templates ({savedCarts.length})</h3>
        <form onSubmit={handleSaveActiveCart} className="flex gap-2 text-xs">
          <input placeholder="Save current cart as (e.g. Monthly Spares Kit)" value={newCartName} onChange={(e) => setNewCartName(e.target.value)} className="input-glass flex-1" />
          <button type="submit" className="btn-primary">Save Active Cart</button>
        </form>
        <div className="space-y-2 text-xs">
          {savedCarts.map((sc) => (
            <div key={sc.id} className="p-2.5 rounded-xl border border-gray-100 dark:border-slate-800 flex items-center justify-between gap-2">
              <span><strong>{sc.name}</strong> ({Array.isArray(sc.itemsJson) ? sc.itemsJson.length : 0} line items)</span>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await api.post(`/commerce/saved-carts/${sc.id}/restore`);
                    loadCart();
                    setMsg({ text: `Restored "${sc.name}" into your cart.` });
                  } catch (err: any) {
                    setMsg({ text: err?.response?.data?.error || `Could not restore "${sc.name}".`, isError: true });
                  }
                }}
                className="btn-secondary text-xs"
              >
                Load into Cart
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* AMC Contracts */}
      {amcs.length > 0 && (
        <div className="card p-5 space-y-2 text-xs">
          <h3 className="font-bold text-sm">Active AMC &amp; Recurring Maintenance Contracts ({amcs.length})</h3>
          {amcs.map((a) => (
            <div key={a.id} className="p-2.5 rounded-lg border border-gray-100 dark:border-slate-800 flex items-center justify-between flex-wrap gap-2">
              <span><strong>{a.contractNumber}</strong> · {a.frequency} · Next Due: {new Date(a.nextServiceDate).toLocaleDateString("en-IN")} · <strong className="text-emerald-600">{a.status}</strong></span>
              <div className="flex gap-2">
                {a.status === "ACTIVE" && (
                  <>
                    <button type="button" onClick={() => handleAmcAction(a.id, "LOG_VISIT")} className="btn-secondary text-xs">Log Visit</button>
                    <button type="button" onClick={() => handleAmcAction(a.id, "RENEW")} className="btn-primary text-xs">Renew 1Yr</button>
                    <button type="button" onClick={() => handleAmcAction(a.id, "CANCEL")} className="btn-secondary text-xs text-red-600">Cancel</button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
