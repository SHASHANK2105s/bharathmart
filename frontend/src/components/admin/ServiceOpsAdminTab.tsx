import { useEffect, useState } from "react";
import { Wrench, BarChart3, ShieldCheck, Scale, CheckCircle2, AlertTriangle } from "lucide-react";
import { api } from "../../api/client";

export default function ServiceOpsAdminTab() {
  const [overview, setOverview] = useState<any>(null);
  const [bi, setBi] = useState<any>(null);
  const [compliance, setCompliance] = useState<any>(null);
  const [plans, setPlans] = useState<any[]>([]);
  const [catName, setCatName] = useState("");
  const [catComm, setCatComm] = useState("10");
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  async function load() {
    const [ovRes, biRes, compRes, planRes] = await Promise.all([
      api.get("/services/admin/overview").catch(() => ({ data: null })),
      api.get("/commerce/analytics/consolidated").catch(() => ({ data: null })),
      api.get("/commerce/compliance/ecommerce-2027").catch(() => ({ data: null })),
      api.get("/commerce/monetisation/plans").catch(() => ({ data: [] })),
    ]);
    setOverview(ovRes.data);
    setBi(biRes.data);
    setCompliance(compRes.data);
    setPlans(Array.isArray(planRes.data) ? planRes.data : []);
  }

  useEffect(() => {
    load();
  }, []);

  async function handleCreateCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!catName.trim()) return;
    setErrorMsg("");
    try {
      await api.post("/services/admin/categories", { name: catName.trim(), commissionPercent: Number(catComm) || 10 });
      setCatName("");
      setStatusMsg("Service category created.");
      load();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || "Could not create service category.");
    }
  }

  async function handleVerifyProvider(providerId: string, verificationStatus: "VERIFIED" | "REJECTED") {
    setErrorMsg("");
    try {
      await api.patch(`/services/admin/providers/${providerId}/verify`, { verificationStatus });
      setStatusMsg(`Provider marked ${verificationStatus}.`);
      load();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || "Could not update provider verification.");
    }
  }

  async function handleSlaSweep() {
    setErrorMsg("");
    try {
      const res = await api.post("/services/admin/sla-sweep");
      setStatusMsg(`SLA sweep complete: ${res.data?.newlyBreachedCount ?? 0} newly flagged breaches.`);
      load();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || "Could not execute SLA sweep.");
    }
  }

  async function handleToggleCategory(cat: any) {
    setErrorMsg("");
    try {
      await api.patch(`/services/admin/categories/${cat.id}`, { isActive: !cat.isActive });
      setStatusMsg(`Category "${cat.name}" updated.`);
      load();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || "Could not update service category.");
    }
  }

  async function handleResolveDispute(woId: string, resolution: "SETTLE" | "REFUND") {
    setErrorMsg("");
    try {
      await api.patch(`/services/admin/work-orders/${woId}/resolve-dispute`, {
        resolution,
        note: `Resolved via Admin Service Ops (${resolution})`,
      });
      setStatusMsg(`Work order dispute resolved (${resolution}).`);
      load();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || "Could not resolve work order dispute.");
    }
  }

  async function handleLegalToggle(ruleRef: string, legalCounselStatus: "APPROVED" | "ACTION_REQUIRED" | "PENDING_LEGAL_REVIEW") {
    setErrorMsg("");
    try {
      await api.patch(`/commerce/compliance/ecommerce-2027/${ruleRef}`, { legalCounselStatus });
      setStatusMsg(`Compliance rule ${ruleRef} marked ${legalCounselStatus}.`);
      load();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || "Could not update legal compliance status.");
    }
  }

  return (
    <div className="space-y-6">
      {errorMsg && <div className="p-3 rounded-xl bg-red-50 text-red-700 text-xs font-semibold">{errorMsg}</div>}
      {statusMsg && <div className="p-3 rounded-xl bg-emerald-50 text-emerald-700 text-xs font-semibold">{statusMsg}</div>}

      {/* Consolidated Commercial + Services Analytics */}
      {bi && (
        <div className="card p-5 space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h3 className="font-bold text-sm flex items-center gap-2"><BarChart3 size={15} className="text-brand-blue" /> Consolidated Marketplace Analytics (B2C + B2B + Services)</h3>
            <button type="button" onClick={handleSlaSweep} className="btn-secondary text-xs">Run Service SLA Breach Sweep</button>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-blue-50/70 dark:bg-slate-800">
              <span className="text-gray-500 block">Product GMV</span>
              <strong className="text-base">₹{bi.marketplace?.productGmvInr?.toLocaleString("en-IN")}</strong>
            </div>
            <div className="p-3 rounded-xl bg-purple-50/70 dark:bg-slate-800">
              <span className="text-gray-500 block">B2B PO Value ({bi.b2b?.quoteConversionPct}% Quote Conv)</span>
              <strong className="text-base">₹{bi.b2b?.enterprisePoValueInr?.toLocaleString("en-IN")}</strong>
            </div>
            <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-slate-800">
              <span className="text-gray-500 block">Services Revenue ({bi.services?.completedWorkOrders} Jobs)</span>
              <strong className="text-base">₹{bi.services?.serviceGrossRevenueInr?.toLocaleString("en-IN")}</strong>
            </div>
            <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-slate-800">
              <span className="text-gray-500 block">Service SLA Compliance</span>
              <strong className="text-base">{bi.services?.slaCompliancePct}% ({bi.services?.totalBookings} Bookings)</strong>
            </div>
          </div>
        </div>
      )}

      {/* Service Categories CRUD */}
      <div className="card p-5 space-y-3">
        <h3 className="font-bold text-sm flex items-center gap-2"><Wrench size={15} /> Configurable Service Categories ({overview?.categories?.length || 0})</h3>
        <form onSubmit={handleCreateCategory} className="flex gap-2 text-xs">
          <input placeholder="New Service Category Name" value={catName} onChange={(e) => setCatName(e.target.value)} className="input-glass flex-1" required />
          <input type="number" placeholder="Comm %" value={catComm} onChange={(e) => setCatComm(e.target.value)} className="input-glass w-24" />
          <button type="submit" className="btn-primary">Create Category</button>
        </form>
        <div className="flex flex-wrap gap-2 text-xs">
          {(overview?.categories || []).map((c: any) => (
            <button
              key={c.id}
              type="button"
              onClick={() => handleToggleCategory(c)}
              title="Click to toggle category active status"
              className={`px-2.5 py-1 rounded-lg font-medium border transition ${
                c.isActive !== false
                  ? "bg-gray-100 dark:bg-slate-800 border-transparent"
                  : "bg-red-50 text-red-700 border-red-200 line-through"
              }`}
            >
              {c.name} ({c.commissionPercent}%)
            </button>
          ))}
        </div>
      </div>

      {/* Active / Disputed Work Orders Oversight */}
      {overview?.workOrders?.length > 0 && (
        <div className="card p-5 space-y-2.5 text-xs">
          <h3 className="font-bold text-sm">Service Work Orders &amp; Disputes Oversight ({overview.workOrders.length})</h3>
          {overview.workOrders.slice(0, 12).map((wo: any) => (
            <div key={wo.id} className="p-2.5 rounded-lg border border-gray-200 dark:border-slate-700 flex items-center justify-between flex-wrap gap-2">
              <span>
                <strong>{wo.workOrderNumber}</strong> · {wo.provider?.businessName} · Status: <strong>{wo.status}</strong>
                {wo.slaBreached && <span className="ml-2 text-red-600 font-bold">SLA BREACHED</span>}
              </span>
              {wo.status === "DISPUTED" && (
                <div className="flex gap-2">
                  <button type="button" onClick={() => handleResolveDispute(wo.id, "SETTLE")} className="btn-primary text-xs">Settle Provider</button>
                  <button type="button" onClick={() => handleResolveDispute(wo.id, "REFUND")} className="btn-secondary text-xs text-red-600">Refund Buyer</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Provider Verifications */}
      <div className="card p-5 space-y-3">
        <h3 className="font-bold text-sm flex items-center gap-2"><ShieldCheck size={15} /> Service Providers Verification ({overview?.providers?.length || 0})</h3>
        <div className="space-y-2 text-xs">
          {(overview?.providers || []).map((p: any) => (
            <div key={p.id} className="p-3 rounded-xl border border-gray-200 dark:border-slate-700 flex items-center justify-between flex-wrap gap-2">
              <div>
                <strong>{p.businessName}</strong> · {p.city || "India"} · {p._count?.listings || 0} Services · Status: <strong>{p.verificationStatus}</strong>
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => handleVerifyProvider(p.id, "VERIFIED")} className="btn-primary text-xs">Approve</button>
                <button type="button" onClick={() => handleVerifyProvider(p.id, "REJECTED")} className="btn-secondary text-xs">Reject</button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Monetisation Plans Overview */}
      <div className="card p-5 space-y-2 text-xs">
        <h3 className="font-bold text-sm">Commercial Monetisation Tiers ({plans.length} plans across Buyer / Seller / Service Provider)</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
          {plans.map((p) => (
            <div key={p.planCode} className="p-2.5 rounded-lg border border-gray-100 dark:border-slate-800">
              <span className="text-[10px] font-bold text-brand-blue">{p.targetRole}</span>
              <p className="font-bold">{p.displayName}</p>
              <p className="text-gray-500">₹{p.priceInr.toLocaleString("en-IN")} / {p.durationDays}d</p>
            </div>
          ))}
        </div>
      </div>

      {/* Consumer Protection (E-Commerce) Rules & 2026 Amendment (Effective 1 Jan 2027) Legal Checklist */}
      {compliance && (
        <div className="card p-5 space-y-3">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div>
              <h3 className="font-bold text-sm flex items-center gap-2"><Scale size={15} /> Consumer Protection (E-Commerce) Rules & 2026 Amendment (Effective 1 Jan 2027) Checklist</h3>
              <p className="text-xs text-amber-700 dark:text-amber-300 mt-1 flex items-center gap-1">
                <AlertTriangle size={13} /> {compliance.disclaimer}
              </p>
            </div>
            <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-gray-100 dark:bg-slate-800">
              Legal Signoffs: {compliance.legalApprovedCount} / {compliance.totalItems}
            </span>
          </div>
          <div className="space-y-2 text-xs">
            {compliance.items.map((item: any) => (
              <div key={item.ruleRef} className="p-3 rounded-xl border border-gray-200 dark:border-slate-700 flex items-center justify-between flex-wrap gap-2">
                <div className="max-w-2xl">
                  <span className="font-mono text-[10px] text-gray-400 mr-2">{item.ruleRef}</span>
                  <span className="font-semibold">{item.title}</span>
                  <span className="ml-2 text-[11px] text-emerald-700 font-semibold">System: {item.systemControlStatus}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-bold text-[11px]">{item.legalCounselStatus}</span>
                  <button type="button" onClick={() => handleLegalToggle(item.ruleRef, "APPROVED")} className="btn-secondary text-xs inline-flex items-center gap-1">
                    <CheckCircle2 size={12} /> Record Counsel Signoff
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
