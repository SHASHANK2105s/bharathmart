import { FormEvent, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, ShieldAlert, ShieldCheck } from "lucide-react";
import { api } from "../../api/client";
import { AlertBanner, KpiCard, SurfaceCard } from "../ui";

export default function AccountHealthAdminTab() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [issueForm, setIssueForm] = useState({
    sellerId: "",
    category: "LATE_SHIPMENT",
    severity: "MEDIUM",
    pointsDeducted: "40",
    title: "",
    description: "",
  });
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});

  async function load() {
    setLoading(true);
    setError("");
    try {
      const res = await api.get("/panels/admin/account-health", {
        params: statusFilter !== "ALL" ? { status: statusFilter } : undefined,
      });
      setData(res.data);
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to load seller Account Health queue.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, [statusFilter]);

  async function issueViolation(e: FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    try {
      await api.post("/panels/admin/account-health/violations", {
        ...issueForm,
        pointsDeducted: Number(issueForm.pointsDeducted) || 40,
      });
      setIssueForm({ sellerId: "", category: "LATE_SHIPMENT", severity: "MEDIUM", pointsDeducted: "40", title: "", description: "" });
      setNotice("Policy violation issued and seller notified.");
      await load();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Could not issue policy warning.");
    }
  }

  async function reviewAppeal(id: string, decision: "REINSTATED" | "UPHELD") {
    setError("");
    setNotice("");
    try {
      const note = reviewNotes[id]?.trim() || (decision === "REINSTATED" ? "Plan of Action approved and listing/score reinstated." : "Appeal denied — insufficient corrective documentation.");
      await api.patch(`/panels/admin/account-health/violations/${id}/review`, { decision, reviewNote: note });
      setNotice(`Violation marked ${decision}.`);
      await load();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Could not save review decision.");
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <ShieldCheck size={20} className="text-brand-blue" />
            Seller Account Health &amp; Policy Appeals Desk
          </h2>
          <p className="text-xs text-slate-500">
            Issue compliance warnings, track seller AHR bands, and adjudicate Plan of Action appeals.
          </p>
        </div>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="input-glass text-xs">
          <option value="ALL">All Statuses</option>
          <option value="OPEN">Open</option>
          <option value="APPEAL_SUBMITTED">Appeal Submitted</option>
          <option value="REINSTATED">Reinstated</option>
          <option value="UPHELD">Upheld</option>
        </select>
      </div>

      {notice && <AlertBanner tone="success" title="Updated" message={notice} onDismiss={() => setNotice("")} />}
      {error && <AlertBanner tone="error" title="Error" message={error} onDismiss={() => setError("")} />}

      {data && (
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          <KpiCard title="Total Notices" value={data.summary.totalViolations} icon={<ShieldAlert size={16} />} />
          <KpiCard title="Open Warnings" value={data.summary.openCount} icon={<AlertTriangle size={16} />} />
          <KpiCard title="Appeals Pending" value={data.summary.appealsPendingCount} icon={<ShieldCheck size={16} />} />
          <KpiCard title="Reinstated" value={data.summary.reinstatedCount} icon={<CheckCircle2 size={16} />} />
        </div>
      )}

      <SurfaceCard className="p-5">
        <h3 className="font-bold text-sm mb-3">Issue Policy Notice / AHR Deduction</h3>
        <form onSubmit={issueViolation} className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
          <select
            required
            value={issueForm.sellerId}
            onChange={(e) => setIssueForm({ ...issueForm, sellerId: e.target.value })}
            className="input-glass"
          >
            <option value="">Select Seller Store *</option>
            {(data?.sellersOverview || []).map((s: any) => (
              <option key={s.id} value={s.id}>
                {s.companyName} (AHR {s.ahrScore})
              </option>
            ))}
          </select>
          <select
            value={issueForm.category}
            onChange={(e) => setIssueForm({ ...issueForm, category: e.target.value })}
            className="input-glass"
          >
            {["INTELLECTUAL_PROPERTY", "AUTHENTICITY", "RESTRICTED_PRODUCT", "LATE_SHIPMENT", "ORDER_DEFECT", "PRICING_ABUSE"].map((c) => (
              <option key={c} value={c}>{c.replace(/_/g, " ")}</option>
            ))}
          </select>
          <select
            value={issueForm.severity}
            onChange={(e) => setIssueForm({ ...issueForm, severity: e.target.value })}
            className="input-glass"
          >
            {["LOW", "MEDIUM", "HIGH", "CRITICAL"].map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <input
            type="number"
            min="5"
            max="500"
            value={issueForm.pointsDeducted}
            onChange={(e) => setIssueForm({ ...issueForm, pointsDeducted: e.target.value })}
            placeholder="Points deducted"
            className="input-glass"
          />
          <input
            required
            placeholder="Violation headline *"
            value={issueForm.title}
            onChange={(e) => setIssueForm({ ...issueForm, title: e.target.value })}
            className="input-glass md:col-span-2"
          />
          <input
            required
            placeholder="Details & remediation instructions *"
            value={issueForm.description}
            onChange={(e) => setIssueForm({ ...issueForm, description: e.target.value })}
            className="input-glass md:col-span-2"
          />
          <button type="submit" className="btn-primary text-xs py-2 px-4 md:col-span-4 justify-self-start">
            Issue Violation Notice
          </button>
        </form>
      </SurfaceCard>

      {loading && !data ? (
        <SurfaceCard className="p-6 text-xs text-slate-400">Loading violations queue…</SurfaceCard>
      ) : data && (
        <SurfaceCard className="p-5 space-y-3">
          <h3 className="font-bold text-sm">Violations &amp; Appeal Adjudication Queue ({data.violations.length})</h3>
          {data.violations.length === 0 ? (
            <p className="text-xs text-slate-500">No violations match this filter.</p>
          ) : (
            data.violations.map((v: any) => (
              <div key={v.id} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                <div className="flex flex-wrap justify-between gap-2">
                  <div>
                    <p className="font-bold text-sm">{v.title} — {v.seller?.companyName || v.sellerId}</p>
                    <p className="text-slate-500">{v.category} · {v.severity} · -{v.pointsDeducted} pts</p>
                  </div>
                  <span className="font-bold px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800">
                    {v.status}
                  </span>
                </div>
                <p className="text-slate-600 dark:text-slate-300">{v.description}</p>
                {v.appealRootCause && (
                  <div className="p-3 rounded-lg bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 space-y-1">
                    <p className="font-bold text-blue-900 dark:text-blue-200">Seller Plan of Action:</p>
                    <p><strong>Root Cause:</strong> {v.appealRootCause}</p>
                    <p><strong>Corrective:</strong> {v.appealCorrectiveActions}</p>
                    <p><strong>Preventive:</strong> {v.appealPreventiveSteps}</p>
                  </div>
                )}
                {v.status !== "REINSTATED" && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <input
                      placeholder="Review note…"
                      value={reviewNotes[v.id] || ""}
                      onChange={(e) => setReviewNotes({ ...reviewNotes, [v.id]: e.target.value })}
                      className="input-glass flex-1 min-w-[200px] text-xs py-1.5"
                    />
                    <button type="button" onClick={() => reviewAppeal(v.id, "REINSTATED")} className="btn-primary text-xs py-1.5 px-3">
                      Approve &amp; Reinstate
                    </button>
                    <button type="button" onClick={() => reviewAppeal(v.id, "UPHELD")} className="tab-glass text-xs py-1.5 px-3">
                      Uphold Strike
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </SurfaceCard>
      )}
    </div>
  );
}
