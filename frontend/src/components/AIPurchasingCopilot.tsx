import { useEffect, useState } from "react";
import { Sparkles, CheckCircle2, HelpCircle, Factory, Send, BarChart3, ArrowRight } from "lucide-react";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";
import { Link } from "react-router-dom";

interface SupplierCandidate {
  sellerId: string;
  companyName: string;
  city?: string | null;
  state?: string | null;
  verificationStatus: string;
  gstVerified?: boolean;
  rating: number;
  shortlistScore: number;
  sampleProduct?: { id: string; name: string; priceFixed?: number | null; moq?: number };
  signals?: {
    keywordRelevancePct: number;
    verificationStatus: string;
    gstVerified: boolean;
    responseRatePct: number;
    fulfillmentRatePct: number;
    locationMatch: boolean;
  };
}

export default function AIPurchasingCopilot() {
  const { user } = useAuthStore();
  const [text, setText] = useState("");
  const [preferredLocation, setPreferredLocation] = useState("");
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [workflowId, setWorkflowId] = useState<string>("");
  const [analysis, setAnalysis] = useState<any>(null);
  const [clarifyingAnswers, setClarifyingAnswers] = useState<Record<string, string>>({});
  const [shortlist, setShortlist] = useState<SupplierCandidate[]>([]);
  const [selectedSellerIds, setSelectedSellerIds] = useState<string[]>([]);
  const [rfqSubject, setRfqSubject] = useState("Request for Quotation — BharathMart B2B Sourcing");
  const [rfqBody, setRfqBody] = useState("");
  const [dispatchedResult, setDispatchedResult] = useState<{ rfqId: string; dispatchedCount: number } | null>(null);

  // Step 8-9: Optional live RFQ quote comparison directly inside Copilot
  const [myRfqs, setMyRfqs] = useState<any[]>([]);
  const [selectedCompareRfqId, setSelectedCompareRfqId] = useState("");
  const [quoteComparison, setQuoteComparison] = useState<any>(null);

  useEffect(() => {
    if (user?.role === "BUYER") {
      api
        .get("/inquiries/buy-requirements/mine")
        .then((res) => {
          const withQuotes = (res.data || []).filter((r: any) => (r.quotations?.length || 0) >= 2);
          setMyRfqs(withQuotes);
          if (withQuotes[0]) setSelectedCompareRfqId(withQuotes[0].id);
        })
        .catch(() => {});
    }
  }, [user]);

  async function analyzeRequirement() {
    if (!text.trim()) return;
    setLoading(true);
    setError("");
    try {
      const { data } = await api.post("/ai/v5/procurement/create", { requirementText: text });
      setWorkflowId(data.workflowId || "");
      setAnalysis(data.requirement);
      if (data.requirement?.entities?.location && !preferredLocation) {
        setPreferredLocation(data.requirement.entities.location);
      }
      setStep(2);
    } catch (err: any) {
      setError(err?.response?.data?.error || "Could not analyze procurement requirement.");
    } finally {
      setLoading(false);
    }
  }

  async function matchSuppliers() {
    setLoading(true);
    setError("");
    try {
      const enrichedText = [
        text,
        ...Object.entries(clarifyingAnswers)
          .filter(([, v]) => v.trim())
          .map(([k, v]) => `${k}: ${v}`),
      ].join(". ");

      const [{ data: shortlistRes }, { data: draftRes }] = await Promise.all([
        api.post("/ai/v5/procurement/shortlist", {
          workflowId,
          requirementText: enrichedText,
          categoryId: analysis?.suggestedCategory?.id,
          preferredLocation: preferredLocation.trim() || undefined,
          maxSuppliers: 6,
        }),
        api.post("/ai/v5/procurement/rfq-draft", {
          requirement: { rawText: enrichedText },
        }),
      ]);

      const found: SupplierCandidate[] = shortlistRes.shortlist || [];
      setShortlist(found);
      setSelectedSellerIds(found.slice(0, 4).map((s) => s.sellerId));
      setRfqSubject(draftRes?.draft?.subject || "Request for Quotation — BharathMart");
      setRfqBody(draftRes?.draft?.body || enrichedText);
      setStep(3);
    } catch (err: any) {
      setError(err?.response?.data?.error || "Could not shortlist suppliers.");
    } finally {
      setLoading(false);
    }
  }

  async function authorizeAndDispatchRfq() {
    if (!user) {
      setError("Please sign in as a Buyer to dispatch RFQs to selected suppliers.");
      return;
    }
    if (!analysis?.suggestedCategory?.id) {
      setError("Missing category classification — please select or clarify requirement details.");
      return;
    }
    if (selectedSellerIds.length === 0) {
      setError("Select at least one verified supplier before dispatching.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const qtyObj = analysis?.constraints?.quantity;
      const rfqRes = await api.post("/inquiries/buy-requirements", {
        categoryId: analysis.suggestedCategory.id,
        description: rfqBody.trim() || text.trim(),
        quantity: qtyObj ? `${qtyObj.value} ${qtyObj.unit}` : undefined,
        unitOfMeasurement: qtyObj?.unit || undefined,
        targetPrice: analysis?.constraints?.budgetMax || undefined,
        deliveryCity: preferredLocation || analysis?.entities?.location || undefined,
        deliveryTimeline: analysis?.constraints?.deliveryDays ? `${analysis.constraints.deliveryDays} days` : undefined,
        technicalSpecs: { ...(analysis?.extractedSpecs || {}), ...clarifyingAnswers },
        preferredSupplierLocation: preferredLocation || undefined,
        status: "OPEN",
      });

      const dispatchRes = await api.post(`/inquiries/buy-requirements/${rfqRes.data.id}/dispatch`, {
        sellerIds: selectedSellerIds,
        customMessage: rfqSubject,
      });

      setDispatchedResult({
        rfqId: rfqRes.data.id,
        dispatchedCount: dispatchRes.data.dispatchedCount,
      });
      setStep(4);
    } catch (err: any) {
      setError(err?.response?.data?.error || "Could not create and dispatch RFQ.");
    } finally {
      setLoading(false);
    }
  }

  async function runQuoteComparison() {
    const targetRfq = myRfqs.find((r) => r.id === selectedCompareRfqId);
    if (!targetRfq || !targetRfq.quotations?.length) return;
    setLoading(true);
    setError("");
    try {
      const qIds = targetRfq.quotations.slice(0, 8).map((q: any) => q.id);
      const { data } = await api.post("/ai/v5/procurement/compare-quotes", { quotationIds: qIds });
      setQuoteComparison(data);
    } catch (err: any) {
      setError(err?.response?.data?.error || "Could not compare received quotations.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="bg-gradient-to-br from-slate-900/95 via-indigo-950/90 to-slate-900/95 border border-indigo-400/25 rounded-2xl p-5 space-y-4 text-slate-100 shadow-xl">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center">
            <Sparkles size={16} className="text-indigo-300" />
          </div>
          <div>
            <h3 className="font-bold text-sm text-white">AI Procurement Copilot</h3>
            <p className="text-[11px] text-slate-400">
              Guided 9-step sourcing: Parse Specs → Clarify Gaps → Rank Real Suppliers → Dispatch Authorized RFQ
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1 text-[10px] font-semibold">
          {["1. Analyze", "2. Clarify", "3. Shortlist & Send", "4. Dispatched"].map((label, idx) => (
            <span
              key={label}
              className={`px-2 py-0.5 rounded-full border ${
                step === idx + 1
                  ? "bg-indigo-500/30 border-indigo-400 text-white"
                  : step > idx + 1
                  ? "bg-emerald-500/20 border-emerald-500/30 text-emerald-300"
                  : "bg-white/5 border-white/10 text-slate-400"
              }`}
            >
              {label}
            </span>
          ))}
        </div>
      </div>

      {error && (
        <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-xs">{error}</div>
      )}

      {/* Step 1: Requirement Input */}
      <div className="space-y-2">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={3}
          placeholder="Example: Need 50 units of 3HP SS304 centrifugal water pump in Pune within 14 days, target ₹12,00,000, ISO certified..."
          className="w-full rounded-xl p-3 bg-slate-950/90 border border-white/15 focus:border-indigo-400 text-xs text-white outline-none"
        />
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={preferredLocation}
            onChange={(e) => setPreferredLocation(e.target.value)}
            placeholder="Preferred supplier city (optional, e.g. Coimbatore)"
            className="flex-1 min-w-[200px] rounded-xl px-3 py-2 bg-slate-950/90 border border-white/15 text-xs text-white outline-none"
          />
          <button
            type="button"
            disabled={loading || text.trim().length < 5}
            onClick={analyzeRequirement}
            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold disabled:opacity-50 inline-flex items-center gap-1.5"
          >
            <Sparkles size={13} />
            <span>{loading && step === 1 ? "Analyzing…" : "Analyze & Extract Specs"}</span>
          </button>
        </div>
      </div>

      {/* Step 2: Extracted Specs + Missing Info + Clarifying Questions */}
      {step >= 2 && analysis && (
        <div className="p-4 rounded-xl bg-white/5 border border-white/10 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-indigo-300">
              Extracted Requirements & Detected Category:{" "}
              <span className="text-white">{analysis.suggestedCategory?.name || "General Industrial"}</span>
            </span>
            <span className="text-[11px] text-emerald-300">Confidence: {Math.round((analysis.confidence || 0.8) * 100)}%</span>
          </div>

          <div className="grid sm:grid-cols-4 gap-2 text-xs">
            <div className="p-2 rounded-lg bg-slate-950/70 border border-white/10">
              <p className="text-[10px] text-slate-400">Quantity</p>
              <p className="font-semibold">
                {analysis.constraints?.quantity
                  ? `${analysis.constraints.quantity.value} ${analysis.constraints.quantity.unit}`
                  : "Not specified"}
              </p>
            </div>
            <div className="p-2 rounded-lg bg-slate-950/70 border border-white/10">
              <p className="text-[10px] text-slate-400">Max Budget</p>
              <p className="font-semibold">
                {analysis.constraints?.budgetMax
                  ? `₹${Number(analysis.constraints.budgetMax).toLocaleString("en-IN")}`
                  : "Not specified"}
              </p>
            </div>
            <div className="p-2 rounded-lg bg-slate-950/70 border border-white/10">
              <p className="text-[10px] text-slate-400">Delivery Timeline</p>
              <p className="font-semibold">
                {analysis.constraints?.deliveryDays ? `${analysis.constraints.deliveryDays} days` : "Not specified"}
              </p>
            </div>
            <div className="p-2 rounded-lg bg-slate-950/70 border border-white/10">
              <p className="text-[10px] text-slate-400">Detected Location</p>
              <p className="font-semibold">{analysis.entities?.location || preferredLocation || "Pan-India"}</p>
            </div>
          </div>

          {(analysis.clarifyingQuestions || []).length > 0 && (
            <div className="space-y-2 pt-1">
              <p className="text-[11px] font-bold text-amber-300 flex items-center gap-1">
                <HelpCircle size={13} /> Missing details identified — answer optional questions to improve supplier ranking:
              </p>
              <div className="space-y-2">
                {analysis.clarifyingQuestions.map((q: string, idx: number) => {
                  const key = analysis.missingInfo?.[idx] || `detail_${idx}`;
                  return (
                    <div key={key} className="space-y-1">
                      <label className="text-[11px] text-slate-300 block">{q}</label>
                      <input
                        value={clarifyingAnswers[key] || ""}
                        onChange={(e) => setClarifyingAnswers((prev) => ({ ...prev, [key]: e.target.value }))}
                        placeholder="Add clarification (optional)..."
                        className="w-full rounded-lg px-3 py-1.5 bg-slate-950 border border-white/15 text-xs text-white outline-none"
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="button"
              disabled={loading}
              onClick={matchSuppliers}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Factory size={13} />
              <span>{loading ? "Matching Verified Suppliers…" : "Match & Rank Verified Suppliers"}</span>
            </button>
          </div>
        </div>
      )}

      {/* Step 3: Transparent Supplier Shortlist + Authorized RFQ Dispatch */}
      {step >= 3 && (
        <div className="p-4 rounded-xl bg-white/5 border border-white/10 space-y-3">
          <p className="text-xs font-bold text-emerald-300">
            Verified Supplier Matches ({shortlist.length}) — Ranked by transparent relevance & trust signals
          </p>

          {shortlist.length === 0 ? (
            <p className="text-xs text-slate-300">
              No active suppliers matched these exact keywords yet. You can still submit the structured RFQ form below so all category sellers receive it.
            </p>
          ) : (
            <div className="space-y-2">
              {shortlist.map((s) => {
                const checked = selectedSellerIds.includes(s.sellerId);
                return (
                  <label
                    key={s.sellerId}
                    className={`flex items-start justify-between gap-3 p-3 rounded-xl border cursor-pointer transition ${
                      checked
                        ? "bg-emerald-500/15 border-emerald-400/40"
                        : "bg-slate-950/60 border-white/10 hover:border-white/25"
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedSellerIds((prev) =>
                            prev.includes(s.sellerId) ? prev.filter((id) => id !== s.sellerId) : [...prev, s.sellerId]
                          )
                        }
                        className="mt-1 accent-emerald-500"
                      />
                      <div>
                        <p className="text-xs font-bold text-white">
                          {s.companyName}{" "}
                          <span className="text-[10px] font-normal text-slate-400">
                            {s.city ? `• ${s.city}` : ""}
                          </span>
                        </p>
                        {s.sampleProduct && (
                          <p className="text-[11px] text-indigo-300 mt-0.5">
                            Matched Catalog Item: {s.sampleProduct.name}
                            {s.sampleProduct.priceFixed
                              ? ` (₹${Number(s.sampleProduct.priceFixed).toLocaleString("en-IN")})`
                              : ""}
                          </p>
                        )}
                        {s.signals && (
                          <div className="flex flex-wrap gap-1.5 mt-1.5 text-[10px] text-slate-300">
                            <span className="px-1.5 py-0.5 rounded bg-white/10">
                              Match {s.signals.keywordRelevancePct}%
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-white/10">
                              Fulfillment {s.signals.fulfillmentRatePct}%
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-white/10">
                              {s.signals.verificationStatus}
                            </span>
                            {s.signals.gstVerified && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">GST Validated</span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="text-xs font-black text-emerald-400">
                        Score {Math.round(s.shortlistScore * 100)}
                      </span>
                      <p className="text-[10px] text-slate-400">★ {Number(s.rating || 0).toFixed(1)}</p>
                    </div>
                  </label>
                );
              })}

              <div className="pt-2 space-y-2">
                <label className="text-[11px] font-bold text-slate-300 block">
                  Review & Edit Draft RFQ Message Before Sending (Buyer Approval Required)
                </label>
                <input
                  value={rfqSubject}
                  onChange={(e) => setRfqSubject(e.target.value)}
                  className="w-full rounded-lg px-3 py-1.5 bg-slate-950 border border-white/15 text-xs text-white"
                />
                <textarea
                  rows={3}
                  value={rfqBody}
                  onChange={(e) => setRfqBody(e.target.value)}
                  className="w-full rounded-lg px-3 py-2 bg-slate-950 border border-white/15 text-xs text-white"
                />
                <button
                  type="button"
                  disabled={loading || selectedSellerIds.length === 0}
                  onClick={authorizeAndDispatchRfq}
                  className="w-full py-2.5 rounded-xl bg-gradient-to-r from-indigo-500 to-emerald-500 hover:opacity-95 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  <Send size={13} />
                  <span>
                    {loading
                      ? "Sending RFQ…"
                      : `Approve & Request Quotations from ${selectedSellerIds.length} Selected Supplier(s)`}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {step === 4 && dispatchedResult && (
        <div className="p-4 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-2 text-xs text-emerald-200">
            <CheckCircle2 size={16} className="text-emerald-400" />
            <span>
              RFQ published and dispatched to {dispatchedResult.dispatchedCount} verified suppliers! Compare incoming quotes in your RFQ Dashboard.
            </span>
          </div>
          <Link
            to="/dashboard/buyer?tab=business"
            className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1"
          >
            <span>Open RFQ Dashboard</span>
            <ArrowRight size={12} />
          </Link>
        </div>
      )}

      {/* Steps 8-9: Compare Received Quotations for Existing Buyer RFQs */}
      {myRfqs.length > 0 && (
        <div className="pt-3 border-t border-white/10 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-bold text-indigo-300 flex items-center gap-1.5">
              <BarChart3 size={14} /> AI Quote Comparison Assistant (Existing RFQs with ≥2 Quotes)
            </p>
            <div className="flex items-center gap-2">
              <select
                value={selectedCompareRfqId}
                onChange={(e) => setSelectedCompareRfqId(e.target.value)}
                className="bg-slate-950 border border-white/15 rounded-lg px-2.5 py-1 text-xs text-white"
              >
                {myRfqs.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.description.slice(0, 40)}… ({r.quotations.length} quotes)
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={runQuoteComparison}
                disabled={loading}
                className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold"
              >
                Compare Quotes
              </button>
            </div>
          </div>

          {quoteComparison?.recommendation && (
            <div className="p-3 rounded-xl bg-slate-950/80 border border-indigo-400/30 text-xs space-y-1">
              <p className="font-bold text-emerald-300">
                Top Ranked Option: {quoteComparison.recommendation.sellerName} — Landed ₹
                {Number(quoteComparison.recommendation.landedCost || quoteComparison.recommendation.unitPrice).toLocaleString("en-IN")} •{" "}
                {quoteComparison.recommendation.deliveryDays} days delivery (Score{" "}
                {Math.round((quoteComparison.recommendation.score || 0) * 100)}%)
              </p>
              <p className="text-[11px] text-slate-400">{quoteComparison.disclaimer}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
