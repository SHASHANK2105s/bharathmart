import { useEffect, useState } from "react";
import { Sparkles, CheckCircle2, AlertTriangle, Edit3, Check } from "lucide-react";
import { api } from "../../api/client";

interface Dimension {
  key: string;
  label: string;
  maxPoints: number;
  score: number;
  passed: boolean;
  tip: string;
}

interface ListingEval {
  productId: string;
  name: string;
  status: string;
  score: number;
  grade: string;
  dimensions: Dimension[];
  recommendations: string[];
  draftSuggestion: {
    name: string;
    description: string;
    brand: string;
    hsnCode: string;
    specs: Record<string, string>;
    requiresSellerApproval: boolean;
  };
}

export default function ListingIqTab() {
  const [loading, setLoading] = useState(true);
  const [avgScore, setAvgScore] = useState(0);
  const [evaluations, setEvaluations] = useState<ListingEval[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const [draftDesc, setDraftDesc] = useState("");
  const [draftBrand, setDraftBrand] = useState("");
  const [draftHsn, setDraftHsn] = useState("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");

  async function load() {
    setLoading(true);
    try {
      const { data } = await api.get("/seller-intelligence/listing-iq");
      setAvgScore(data.avgScore || 0);
      setEvaluations(data.evaluations || []);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  function openDraftEditor(ev: ListingEval) {
    setEditingId(ev.productId);
    setDraftName(ev.draftSuggestion.name);
    setDraftDesc(ev.draftSuggestion.description);
    setDraftBrand(ev.draftSuggestion.brand);
    setDraftHsn(ev.draftSuggestion.hsnCode);
    setMsg("");
  }

  async function approveAndApply(productId: string) {
    setSaving(true);
    setMsg("");
    try {
      await api.post(`/seller-intelligence/listing-iq/${productId}/apply`, {
        name: draftName,
        description: draftDesc,
        brand: draftBrand,
        hsnCode: draftHsn,
      });
      setEditingId(null);
      setMsg("Seller-approved improvements applied to product listing.");
      load();
    } catch (err: any) {
      setMsg(err?.response?.data?.error || "Could not apply listing updates.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <div className="card p-6 text-sm text-gray-500">Analyzing Catalog Listing IQ…</div>;

  return (
    <div className="space-y-5">
      <div className="card p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-bold text-base flex items-center gap-2">
            <Sparkles size={18} className="text-brand-blue" /> AI Listing Intelligence (11-Dimension Listing IQ)
          </h2>
          <p className="text-xs text-gray-500 mt-0.5">
            Every product is scored across title, image count/validity, description, specifications, category, keywords, pricing, stock, documents, and SEO. AI suggestions require your explicit approval before updating listings.
          </p>
        </div>
        <div className="text-right">
          <p className="text-[11px] uppercase font-bold text-gray-500">Catalog Average Score</p>
          <p className="text-3xl font-black text-brand-blue">{avgScore}/100</p>
        </div>
      </div>

      {msg && (
        <div className="p-3 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-semibold">
          {msg}
        </div>
      )}

      <div className="space-y-4">
        {evaluations.map((ev) => {
          const isEditing = editingId === ev.productId;
          return (
            <div key={ev.productId} className="card p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-bold text-sm">{ev.name}</h3>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-black/5 dark:bg-white/10 font-semibold">
                      {ev.status}
                    </span>
                  </div>
                  <p className="text-xs text-gray-500 mt-0.5">
                    {ev.recommendations.length === 0
                      ? "All 11 quality dimensions passed!"
                      : `${ev.recommendations.length} improvement opportunity(ies) detected`}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <span
                      className={`text-sm font-black px-3 py-1 rounded-full border ${
                        ev.score >= 80
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                          : ev.score >= 60
                          ? "bg-amber-50 text-amber-700 border-amber-200"
                          : "bg-rose-50 text-rose-700 border-rose-200"
                      }`}
                    >
                      IQ {ev.score}/100 ({ev.grade})
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => (isEditing ? setEditingId(null) : openDraftEditor(ev))}
                    className="btn-glass text-xs inline-flex items-center gap-1.5"
                  >
                    <Edit3 size={13} /> {isEditing ? "Close Draft" : "Review Improvement Draft"}
                  </button>
                </div>
              </div>

              {/* 11 Dimension Chips */}
              <div className="grid sm:grid-cols-3 lg:grid-cols-4 gap-2 text-xs">
                {ev.dimensions.map((d) => (
                  <div
                    key={d.key}
                    title={d.tip}
                    className={`p-2.5 rounded-xl border ${
                      d.passed
                        ? "bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200/70 dark:border-emerald-900"
                        : "bg-amber-50/50 dark:bg-amber-950/20 border-amber-200/70 dark:border-amber-900"
                    }`}
                  >
                    <div className="flex items-center justify-between font-semibold">
                      <span className="flex items-center gap-1 truncate">
                        {d.passed ? (
                          <CheckCircle2 size={12} className="text-emerald-600 shrink-0" />
                        ) : (
                          <AlertTriangle size={12} className="text-amber-600 shrink-0" />
                        )}
                        {d.label}
                      </span>
                      <span className="font-mono text-[10px]">
                        {d.score}/{d.maxPoints}
                      </span>
                    </div>
                    {!d.passed && <p className="text-[10px] text-gray-600 dark:text-gray-300 mt-1">{d.tip}</p>}
                  </div>
                ))}
              </div>

              {isEditing && (
                <div className="p-4 rounded-xl bg-black/5 dark:bg-white/5 border border-brand-blue/30 space-y-3 text-xs">
                  <p className="font-bold text-brand-blue">
                    Draft Optimization Review (Seller Approval Required Before Publishing)
                  </p>
                  <div className="grid sm:grid-cols-3 gap-2">
                    <div className="sm:col-span-2">
                      <label className="font-semibold block mb-1">Proposed Product Title</label>
                      <input value={draftName} onChange={(e) => setDraftName(e.target.value)} className="input-glass w-full text-xs" />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="font-semibold block mb-1">Brand</label>
                        <input value={draftBrand} onChange={(e) => setDraftBrand(e.target.value)} className="input-glass w-full text-xs" />
                      </div>
                      <div>
                        <label className="font-semibold block mb-1">HSN Code</label>
                        <input value={draftHsn} onChange={(e) => setDraftHsn(e.target.value)} className="input-glass w-full text-xs" />
                      </div>
                    </div>
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">Proposed Product Description</label>
                    <textarea rows={3} value={draftDesc} onChange={(e) => setDraftDesc(e.target.value)} className="input-glass w-full text-xs" />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setEditingId(null)} className="btn-glass text-xs">
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => approveAndApply(ev.productId)}
                      className="btn-primary text-xs inline-flex items-center gap-1"
                    >
                      <Check size={13} /> {saving ? "Applying…" : "Approve & Publish Draft"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
        {evaluations.length === 0 && (
          <div className="card p-6 text-center text-sm text-gray-400">
            Add products in Product Manager to view AI Listing IQ evaluations.
          </div>
        )}
      </div>
    </div>
  );
}
