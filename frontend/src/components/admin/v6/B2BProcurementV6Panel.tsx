import { useEffect, useState } from "react";
import { Building2, Check, Download, FileText, X } from "lucide-react";
import { api } from "../../../api/client";
import { V6EmptyState, V6PanelShell, V6StatusChip, toneForStatus } from "./V6Shared";

export default function B2BProcurementV6Panel() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [subTab, setSubTab] = useState<"companies" | "pos" | "requisitions" | "quotations">("companies");
  const [q, setQ] = useState("");

  async function loadAll() {
    setLoading(true);
    setError("");
    try {
      const res = await api.get("/v6/procurement-admin/overview", { params: q ? { q } : undefined });
      setData(res.data);
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to load B2B Company Procurement workspace.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function verifyCompany(id: string, verificationStatus: "VERIFIED" | "REJECTED") {
    const note = prompt(`Verification note for ${verificationStatus}:`);
    try {
      await api.patch(`/v6/procurement-admin/companies/${id}/verify`, { verificationStatus, note: note || undefined });
      setMsg(`Company verification updated to ${verificationStatus}.`);
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Verification update failed.");
    }
  }

  async function downloadPoPdf(poId: string, poNumber: string) {
    try {
      const res = await api.get(`/procurement/purchase-orders/${poId}/pdf`, { responseType: "blob" });
      const url = window.URL.createObjectURL(new Blob([res.data], { type: "application/pdf" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `PO_${poNumber}.pdf`;
      a.click();
      window.URL.revokeObjectURL(url);
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to download PO PDF.");
    }
  }

  return (
    <V6PanelShell
      title="B2B Company & Procurement Governance"
      subtitle="Company accounts, employee spending limits, multi-level PO approvals, quotation comparisons, contract pricing, and duplicate PO protection."
      ownerRole="PROCUREMENT_MANAGER"
      loading={loading}
      error={error}
      onRefresh={loadAll}
    >
      {msg && <div className="card p-3 bg-emerald-50 border-emerald-200 text-emerald-700 text-xs font-semibold">{msg}</div>}

      {data && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <div className="card p-3"><p className="text-[11px] text-gray-500">Companies</p><p className="text-xl font-bold">{data.analytics.totalCompanies}</p></div>
          <div className="card p-3"><p className="text-[11px] text-gray-500">Verified Companies</p><p className="text-xl font-bold text-emerald-600">{data.analytics.verifiedCompanies}</p></div>
          <div className="card p-3"><p className="text-[11px] text-gray-500">Pending Requisitions</p><p className="text-xl font-bold text-amber-600">{data.analytics.pendingRequisitions}</p></div>
          <div className="card p-3"><p className="text-[11px] text-gray-500">Pending POs</p><p className="text-xl font-bold text-amber-600">{data.analytics.pendingPurchaseOrders}</p></div>
          <div className="card p-3"><p className="text-[11px] text-gray-500">Total B2B PO Value</p><p className="text-xl font-bold">₹{data.analytics.totalPoSpendInr.toLocaleString("en-IN")}</p></div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {[
          { k: "companies", label: `Company Accounts (${data?.companies?.length || 0})` },
          { k: "pos", label: `Purchase Orders (${data?.purchaseOrders?.length || 0})` },
          { k: "requisitions", label: `Requisitions (${data?.requisitions?.length || 0})` },
          { k: "quotations", label: `Quotations & Contracts (${data?.quotations?.length || 0})` },
        ].map((t) => (
          <button key={t.k} type="button" onClick={() => setSubTab(t.k as any)} className={subTab === t.k ? "tab-glass-active text-xs" : "tab-glass text-xs"}>
            {t.label}
          </button>
        ))}
        <form onSubmit={(e) => { e.preventDefault(); loadAll(); }} className="ml-auto flex gap-2">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search company or GST…" className="input-glass text-xs w-56" />
          <button type="submit" className="btn-blue text-xs px-3">Search</button>
        </form>
      </div>

      {data && subTab === "companies" && (
        <div className="space-y-3">
          {data.companies.length === 0 ? <V6EmptyState message="No B2B company profiles registered." /> : data.companies.map((c: any) => (
            <div key={c.id} className="card p-4 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-bold text-sm flex items-center gap-2">
                    <Building2 size={14} className="text-brand-blue" /> {c.businessName}
                    <V6StatusChip label={c.verificationStatus} tone={toneForStatus(c.verificationStatus)} />
                    <V6StatusChip label={`GST:${c.gstVerificationStatus}`} tone={toneForStatus(c.gstVerificationStatus)} />
                  </p>
                  <p className="text-gray-500">
                    Admin: {c.user?.name} ({c.user?.email}) · GSTIN: {c.gstNo || "Not submitted"} · Departments: {c.departments?.length || 0} · Employees: {c.members?.length || 0}
                  </p>
                </div>
                <div className="flex gap-2">
                  {c.verificationStatus !== "VERIFIED" && (
                    <button type="button" onClick={() => verifyCompany(c.id, "VERIFIED")} className="btn-blue text-xs py-1 px-2.5"><Check size={12} className="inline mr-1" /> Verify</button>
                  )}
                  {c.verificationStatus !== "REJECTED" && (
                    <button type="button" onClick={() => verifyCompany(c.id, "REJECTED")} className="tab-glass text-xs py-1 px-2.5 text-red-600"><X size={12} className="inline mr-1" /> Reject</button>
                  )}
                </div>
              </div>
              {c.departments?.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {c.departments.map((d: any) => (
                    <span key={d.id} className="text-[11px] px-2 py-0.5 rounded bg-gray-100 dark:bg-dark-surface">
                      {d.name}: Per-order cap ₹{d.perOrderLimitInr.toLocaleString("en-IN")} · Monthly ₹{d.monthlyBudgetInr.toLocaleString("en-IN")}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {data && subTab === "pos" && (
        <div className="space-y-2.5">
          {data.purchaseOrders.length === 0 ? <V6EmptyState message="No B2B Purchase Orders yet." /> : data.purchaseOrders.map((po: any) => (
            <div key={po.id} className="card p-4 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <p className="font-bold flex items-center gap-2"><FileText size={13} /> <span className="font-mono">{po.poNumber}</span> · {po.buyerProfile?.businessName} → {po.seller?.companyName} <V6StatusChip label={po.status} tone={toneForStatus(po.status)} /></p>
                <p className="text-gray-500">Total: ₹{po.totalAmountInr.toLocaleString("en-IN")} (incl. GST) · Dept: {po.department?.name || "General"}</p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-gray-400">{new Date(po.createdAt).toLocaleDateString("en-IN")}</span>
                <button type="button" onClick={() => downloadPoPdf(po.id, po.poNumber)} className="tab-glass text-[11px] inline-flex items-center gap-1">
                  <Download size={11} /> PO PDF
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {data && subTab === "requisitions" && (
        <div className="space-y-2.5">
          {data.requisitions.length === 0 ? <V6EmptyState message="No Purchase Requisitions yet." /> : data.requisitions.map((r: any) => (
            <div key={r.id} className="card p-4 flex justify-between text-xs">
              <div>
                <p className="font-bold"><span className="font-mono">{r.requisitionNumber}</span> · {r.title} <V6StatusChip label={r.status} tone={toneForStatus(r.status)} /></p>
                <p className="text-gray-500">{r.buyerProfile?.businessName} · Est. ₹{r.estimatedTotalInr.toLocaleString("en-IN")} · {r.items?.length || 0} items</p>
              </div>
            </div>
          ))}
        </div>
      )}

      {data && subTab === "quotations" && (
        <div className="space-y-4">
          <div className="space-y-2.5">
            {data.quotations.length === 0 ? <V6EmptyState message="No quotations to compare." /> : data.quotations.map((qt: any) => (
              <div key={qt.id} className="card p-4 flex justify-between text-xs">
                <span><strong>{qt.seller?.companyName}</strong> quoted ₹{qt.totalPrice?.toLocaleString("en-IN")} for {qt.inquiry?.product?.name || "RFQ"}</span>
                <V6StatusChip label={qt.status} tone={toneForStatus(qt.status)} />
              </div>
            ))}
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            <div className="card p-4 space-y-2">
              <h3 className="font-semibold text-xs uppercase text-gray-500">Negotiated &amp; Volume Pricing Contracts ({data.contracts?.length || 0})</h3>
              {(data.contracts || []).length === 0 ? <p className="text-xs text-gray-400">No active negotiated pricing contracts.</p> : data.contracts.map((ct: any) => (
                <div key={ct.id} className="flex justify-between text-xs border-b pb-1">
                  <span>{ct.buyerProfile?.businessName || "Company"} ↔ {ct.seller?.companyName || "Seller"} ({ct.product?.name || "Catalogue"})</span>
                  <span className="font-mono">₹{ct.negotiatedPriceInr?.toLocaleString("en-IN") || ct.unitPriceInr?.toLocaleString("en-IN") || "-"}</span>
                </div>
              ))}
            </div>
            <div className="card p-4 space-y-2">
              <h3 className="font-semibold text-xs uppercase text-gray-500">Recurring Procurement Schedules ({data.recurringSchedules?.length || 0})</h3>
              {(data.recurringSchedules || []).length === 0 ? <p className="text-xs text-gray-400">No recurring B2B schedules configured.</p> : data.recurringSchedules.map((rs: any) => (
                <div key={rs.id} className="flex justify-between text-xs border-b pb-1">
                  <span>{rs.title || rs.frequency} · {rs.buyerProfile?.businessName || "Company"}</span>
                  <V6StatusChip label={rs.isActive ? "ACTIVE" : "PAUSED"} tone={rs.isActive ? "good" : "neutral"} />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </V6PanelShell>
  );
}
