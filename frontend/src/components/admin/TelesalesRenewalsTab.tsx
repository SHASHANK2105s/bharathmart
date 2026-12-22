import { useEffect, useState } from "react";
import { CalendarClock, Landmark, PhoneCall, UserCheck } from "lucide-react";
import { api } from "../../api/client";
import { useAuthStore } from "../../store/authStore";
import { AlertBanner, KpiCard, SurfaceCard } from "../ui";

export default function TelesalesRenewalsTab() {
  const { user } = useAuthStore();
  const canApproveNach = ["ADMIN", "SUPER_ADMIN", "FINANCE_ADMIN", "FINANCE_OFFICER"].includes(user?.role || "");

  const [data, setData] = useState<any>(null);
  const [stageFilter, setStageFilter] = useState("ALL");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({
    accountManagerName: "",
    accountManagerPhone: "",
    accountManagerEmail: "",
    telesalesStage: "RENEWAL_DUE",
    recommendedPlan: "GOLD",
    lastCallNotes: "",
    nachMandateStatus: "NOT_ENROLLED",
  });

  async function load() {
    setLoading(true);
    setError("");
    try {
      const res = await api.get("/panels/admin/telesales", {
        params: stageFilter !== "ALL" ? { stage: stageFilter } : undefined,
      });
      setData(res.data);
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to load Telesales & Renewals pipeline.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, [stageFilter]);

  function startEdit(row: any) {
    const a = row.assignment || {};
    setEditingId(row.sellerId);
    setEditForm({
      accountManagerName: a.accountManagerName && a.accountManagerName !== "Unassigned" ? a.accountManagerName : (user?.name || "Account Manager"),
      accountManagerPhone: a.accountManagerPhone || "",
      accountManagerEmail: a.accountManagerEmail || user?.email || "",
      telesalesStage: a.telesalesStage || "ONBOARDED",
      recommendedPlan: a.recommendedPlan || "GOLD",
      lastCallNotes: a.lastCallNotes || "",
      nachMandateStatus: a.nachMandateStatus || "NOT_ENROLLED",
    });
  }

  async function saveAssignment(sellerId: string) {
    setError("");
    setNotice("");
    try {
      await api.put(`/panels/admin/telesales/${sellerId}`, {
        accountManagerName: editForm.accountManagerName.trim(),
        accountManagerPhone: editForm.accountManagerPhone.trim() || undefined,
        accountManagerEmail: editForm.accountManagerEmail.trim() || undefined,
        telesalesStage: editForm.telesalesStage,
        recommendedPlan: editForm.recommendedPlan,
        lastCallNotes: editForm.lastCallNotes.trim() || undefined,
        ...(canApproveNach || editForm.nachMandateStatus !== "ACTIVE"
          ? { nachMandateStatus: editForm.nachMandateStatus }
          : {}),
      });
      setEditingId(null);
      setNotice("Account manager assignment & renewal disposition saved.");
      await load();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Could not update assignment.");
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <PhoneCall size={20} className="text-brand-orange" />
            Telesales, Account Managers &amp; NACH Mandates
          </h2>
          <p className="text-xs text-slate-500">
            IndiaMART-style seller package renewals, dedicated Relationship Manager assignment, and bank NACH autopay tracking.
          </p>
        </div>
        <select value={stageFilter} onChange={(e) => setStageFilter(e.target.value)} className="input-glass text-xs">
          <option value="ALL">All Lifecycle Stages</option>
          {["ONBOARDED", "TRIAL_NURTURE", "RENEWAL_DUE", "UPSELL_PITCHED", "RENEWED", "CHURN_RISK"].map((s) => (
            <option key={s} value={s}>{s.replace(/_/g, " ")}</option>
          ))}
        </select>
      </div>

      {notice && <AlertBanner tone="success" title="Saved" message={notice} onDismiss={() => setNotice("")} />}
      {error && <AlertBanner tone="error" title="Error" message={error} onDismiss={() => setError("")} />}

      {data && (
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          <KpiCard title="Total Sellers" value={data.summary.totalSellers} icon={<UserCheck size={16} />} />
          <KpiCard title="RM Assigned" value={data.summary.assignedCount} icon={<PhoneCall size={16} />} />
          <KpiCard title="Renewal / Churn Queue" value={data.summary.renewalDueCount} icon={<CalendarClock size={16} />} />
          <KpiCard title="Active NACH Mandates" value={data.summary.activeNachCount} subtitle={`${data.summary.pendingNachCount} pending bank`} icon={<Landmark size={16} />} />
        </div>
      )}

      {loading && !data ? (
        <SurfaceCard className="p-6 text-xs text-slate-400">Loading seller renewal pipeline…</SurfaceCard>
      ) : data && (
        <SurfaceCard className="p-5 space-y-3">
          <h3 className="font-bold text-sm">Seller Accounts ({data.sellers.length})</h3>
          {data.sellers.map((row: any) => (
            <div key={row.sellerId} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-bold text-sm text-slate-900 dark:text-white">
                    {row.companyName} · <span className="text-brand-blue">{row.membershipTier}</span> ({row.accountType})
                  </p>
                  <p className="text-slate-500">
                    Owner: {row.owner?.name} ({row.owner?.phone || row.owner?.email}) · RM: <strong>{row.assignment.accountManagerName}</strong> · Stage: <strong>{row.assignment.telesalesStage}</strong> · NACH: <strong>{row.assignment.nachMandateStatus}</strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => (editingId === row.sellerId ? setEditingId(null) : startEdit(row))}
                  className="tab-glass text-xs"
                >
                  {editingId === row.sellerId ? "Close" : "Log Call / Assign"}
                </button>
              </div>

              {row.assignment.lastCallNotes && editingId !== row.sellerId && (
                <p className="text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-900/50 rounded-lg px-3 py-1.5">
                  Last Note: {row.assignment.lastCallNotes}
                </p>
              )}

              {editingId === row.sellerId && (
                <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-700">
                  <input
                    placeholder="Account Manager Name"
                    value={editForm.accountManagerName}
                    onChange={(e) => setEditForm({ ...editForm, accountManagerName: e.target.value })}
                    className="input-glass"
                  />
                  <input
                    placeholder="Manager Phone"
                    value={editForm.accountManagerPhone}
                    onChange={(e) => setEditForm({ ...editForm, accountManagerPhone: e.target.value })}
                    className="input-glass"
                  />
                  <select
                    value={editForm.telesalesStage}
                    onChange={(e) => setEditForm({ ...editForm, telesalesStage: e.target.value })}
                    className="input-glass"
                  >
                    {["ONBOARDED", "TRIAL_NURTURE", "RENEWAL_DUE", "UPSELL_PITCHED", "RENEWED", "CHURN_RISK"].map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                  <select
                    value={editForm.nachMandateStatus}
                    onChange={(e) => setEditForm({ ...editForm, nachMandateStatus: e.target.value })}
                    disabled={!canApproveNach && editForm.nachMandateStatus === "ACTIVE"}
                    className="input-glass"
                  >
                    <option value="NOT_ENROLLED">NACH: Not Enrolled</option>
                    <option value="PENDING_BANK">NACH: Pending Bank</option>
                    <option value="PAUSED">NACH: Paused</option>
                    {canApproveNach && <option value="ACTIVE">NACH: Active (Finance)</option>}
                    {canApproveNach && <option value="FAILED">NACH: Failed (Finance)</option>}
                  </select>
                  <input
                    placeholder="Call disposition & upsell notes…"
                    value={editForm.lastCallNotes}
                    onChange={(e) => setEditForm({ ...editForm, lastCallNotes: e.target.value })}
                    className="input-glass md:col-span-3"
                  />
                  <button type="button" onClick={() => saveAssignment(row.sellerId)} className="btn-primary text-xs py-1.5 px-4">
                    Save Assignment
                  </button>
                </div>
              )}
            </div>
          ))}
        </SurfaceCard>
      )}
    </div>
  );
}
