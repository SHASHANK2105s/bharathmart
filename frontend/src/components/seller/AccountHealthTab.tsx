import { FormEvent, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, FileCheck2, ShieldAlert, ShieldCheck } from "lucide-react";
import { api } from "../../api/client";
import { AlertBanner, EmptyState, KpiCard, SurfaceCard } from "../ui";

interface PolicyViolation {
  id: string;
  productId?: string | null;
  category: string;
  severity: string;
  pointsDeducted: number;
  title: string;
  description: string;
  status: string;
  appealRootCause?: string | null;
  appealCorrectiveActions?: string | null;
  appealPreventiveSteps?: string | null;
  appealSubmittedAt?: string | null;
  reviewNote?: string | null;
  reviewedAt?: string | null;
  createdAt: string;
}

interface AhrData {
  sellerId: string;
  companyName: string;
  ahrScore: number;
  ratingBand: "HEALTHY" | "AT_RISK" | "CRITICAL";
  metrics: {
    totalOrders: number;
    orderDefectRatePct: number;
    orderDefectTargetPct: number;
    lateShipmentRatePct: number;
    lateShipmentTargetPct: number;
    cancellationRatePct: number;
    cancellationTargetPct: number;
    openViolationsCount: number;
    appealsPendingCount: number;
    reinstatedCount: number;
  };
  violations: PolicyViolation[];
}

export default function AccountHealthTab() {
  const [data, setData] = useState<AhrData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [appealingId, setAppealingId] = useState<string | null>(null);
  const [poaForm, setPoaForm] = useState({
    rootCause: "",
    correctiveActions: "",
    preventiveSteps: "",
    evidenceUrl: "",
  });
  const [submitting, setSubmitting] = useState(false);

  async function load() {
    setLoading(true);
    setError("");
    try {
      const res = await api.get<AhrData>("/panels/account-health/me");
      setData(res.data);
    } catch (e: any) {
      setError(e?.response?.data?.error || "Could not load Account Health metrics.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function submitAppeal(e: FormEvent, violationId: string) {
    e.preventDefault();
    setSubmitting(true);
    setError("");
    setNotice("");
    try {
      await api.post(`/panels/account-health/violations/${violationId}/appeal`, {
        rootCause: poaForm.rootCause.trim(),
        correctiveActions: poaForm.correctiveActions.trim(),
        preventiveSteps: poaForm.preventiveSteps.trim(),
        evidenceUrl: poaForm.evidenceUrl.trim() || undefined,
      });
      setAppealingId(null);
      setPoaForm({ rootCause: "", correctiveActions: "", preventiveSteps: "", evidenceUrl: "" });
      setNotice("Plan of Action appeal submitted for Seller Performance review.");
      await load();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Could not submit Plan of Action.");
    } finally {
      setSubmitting(false);
    }
  }

  const bandColor =
    data?.ratingBand === "HEALTHY"
      ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300"
      : data?.ratingBand === "AT_RISK"
      ? "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300"
      : "bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <ShieldCheck size={20} className="text-emerald-600" />
            Account Health &amp; Policy Compliance (AHR)
          </h2>
          <p className="text-xs text-slate-500">
            Amazon-style fulfillment defect thresholds, compliance warnings, and Plan of Action (POA) appeals.
          </p>
        </div>
        {data && (
          <span className={`px-3 py-1.5 rounded-full border text-xs font-bold ${bandColor}`}>
            AHR Score: {data.ahrScore} / 1000 · {data.ratingBand}
          </span>
        )}
      </div>

      {notice && <AlertBanner tone="success" title="Appeal Submitted" message={notice} onDismiss={() => setNotice("")} />}
      {error && <AlertBanner tone="error" title="Notice" message={error} onDismiss={() => setError("")} />}

      {loading && !data ? (
        <SurfaceCard className="p-6 text-xs text-slate-400">Loading Account Health scorecard…</SurfaceCard>
      ) : data ? (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard
              title="Account Health Rating"
              value={`${data.ahrScore} / 1000`}
              subtitle={data.ratingBand}
              icon={<ShieldCheck size={16} />}
            />
            <KpiCard
              title="Order Defect Rate (ODR)"
              value={`${data.metrics.orderDefectRatePct}%`}
              subtitle={`Target < ${data.metrics.orderDefectTargetPct}%`}
              icon={<AlertTriangle size={16} />}
            />
            <KpiCard
              title="Late Shipment Rate"
              value={`${data.metrics.lateShipmentRatePct}%`}
              subtitle={`Target < ${data.metrics.lateShipmentTargetPct}%`}
              icon={<FileCheck2 size={16} />}
            />
            <KpiCard
              title="Cancellation Rate"
              value={`${data.metrics.cancellationRatePct}%`}
              subtitle={`Target < ${data.metrics.cancellationTargetPct}%`}
              icon={<ShieldAlert size={16} />}
            />
          </div>

          <SurfaceCard className="p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                Policy Warnings &amp; Plan of Action Appeals ({data.violations.length})
              </h3>
              <button type="button" onClick={load} className="btn-secondary text-xs py-1.5 px-3">
                Refresh
              </button>
            </div>

            {data.violations.length === 0 ? (
              <EmptyState
                icon={<CheckCircle2 size={22} className="text-emerald-600" />}
                title="Zero Policy Violations"
                description="Your catalog and fulfillment metrics meet all BharathMart seller performance standards."
              />
            ) : (
              <div className="space-y-3">
                {data.violations.map((v) => (
                  <div
                    key={v.id}
                    className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-sm text-slate-900 dark:text-white">{v.title}</span>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800">
                            {v.category.replace(/_/g, " ")}
                          </span>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-800">
                            -{v.pointsDeducted} AHR pts ({v.severity})
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">{v.description}</p>
                      </div>
                      <span
                        className={`text-[11px] font-bold px-2.5 py-1 rounded-full ${
                          v.status === "REINSTATED"
                            ? "bg-emerald-100 text-emerald-700"
                            : v.status === "APPEAL_SUBMITTED" || v.status === "UNDER_REVIEW"
                            ? "bg-blue-100 text-blue-700"
                            : "bg-red-100 text-red-700"
                        }`}
                      >
                        {v.status.replace(/_/g, " ")}
                      </span>
                    </div>

                    {v.reviewNote && (
                      <p className="text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2">
                        <strong>Reviewer Decision Note:</strong> {v.reviewNote}
                      </p>
                    )}

                    {(v.status === "OPEN" || v.status === "UPHELD") && appealingId !== v.id && (
                      <button
                        type="button"
                        onClick={() => {
                          setAppealingId(v.id);
                          setPoaForm({ rootCause: "", correctiveActions: "", preventiveSteps: "", evidenceUrl: "" });
                        }}
                        className="btn-primary text-xs py-1.5 px-3"
                      >
                        Submit Plan of Action (Appeal)
                      </button>
                    )}

                    {appealingId === v.id && (
                      <form onSubmit={(e) => submitAppeal(e, v.id)} className="pt-2 border-t border-slate-200 dark:border-slate-700 space-y-2.5">
                        <textarea
                          required
                          minLength={10}
                          rows={2}
                          placeholder="1. Root cause — why did this issue occur?"
                          value={poaForm.rootCause}
                          onChange={(e) => setPoaForm({ ...poaForm, rootCause: e.target.value })}
                          className="input-glass w-full text-xs"
                        />
                        <textarea
                          required
                          minLength={10}
                          rows={2}
                          placeholder="2. Corrective actions taken immediately for affected orders/listings"
                          value={poaForm.correctiveActions}
                          onChange={(e) => setPoaForm({ ...poaForm, correctiveActions: e.target.value })}
                          className="input-glass w-full text-xs"
                        />
                        <textarea
                          required
                          minLength={10}
                          rows={2}
                          placeholder="3. Preventive SOP steps to prevent recurrence"
                          value={poaForm.preventiveSteps}
                          onChange={(e) => setPoaForm({ ...poaForm, preventiveSteps: e.target.value })}
                          className="input-glass w-full text-xs"
                        />
                        <input
                          placeholder="Supporting invoice / QC document URL (optional)"
                          value={poaForm.evidenceUrl}
                          onChange={(e) => setPoaForm({ ...poaForm, evidenceUrl: e.target.value })}
                          className="input-glass w-full text-xs"
                        />
                        <div className="flex gap-2">
                          <button type="submit" disabled={submitting} className="btn-primary text-xs py-1.5 px-4">
                            {submitting ? "Submitting…" : "Submit Appeal"}
                          </button>
                          <button type="button" onClick={() => setAppealingId(null)} className="btn-secondary text-xs py-1.5 px-3">
                            Cancel
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                ))}
              </div>
            )}
          </SurfaceCard>
        </>
      ) : null}
    </div>
  );
}
