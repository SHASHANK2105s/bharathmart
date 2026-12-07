import { FormEvent, useEffect, useState } from "react";
import { Calendar, Download, FileCheck2, Gavel, Scale, ShieldCheck } from "lucide-react";
import { api } from "../../../api/client";
import { V6EmptyState, V6PanelShell, V6StatusChip, toneForStatus } from "./V6Shared";

export default function ComplianceV6Panel() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [subTab, setSubTab] = useState<"checklist" | "policies" | "grievances" | "tax" | "dsr">("checklist");

  const [policyForm, setPolicyForm] = useState({ policyType: "PRIVACY_POLICY", version: "", title: "", summary: "", content: "" });
  const [grvForm, setGrvForm] = useState({ complainantEmail: "", category: "CONSUMER_COMPLAINT", subject: "", description: "", priority: "MEDIUM" });

  async function loadAll() {
    setLoading(true);
    setError("");
    try {
      const res = await api.get("/v6/compliance/overview");
      setData(res.data);
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to load Compliance workspace.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function publishPolicy(e: FormEvent) {
    e.preventDefault();
    setError("");
    setMsg("");
    try {
      await api.post("/v6/compliance/policies", { ...policyForm, activate: true });
      setPolicyForm({ policyType: "PRIVACY_POLICY", version: "", title: "", summary: "", content: "" });
      setMsg("Policy version published & activated.");
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to publish policy version.");
    }
  }

  async function createGrievance(e: FormEvent) {
    e.preventDefault();
    try {
      await api.post("/v6/compliance/grievances", grvForm);
      setGrvForm({ complainantEmail: "", category: "CONSUMER_COMPLAINT", subject: "", description: "", priority: "MEDIUM" });
      setMsg("Grievance recorded with SLA deadline.");
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to log grievance.");
    }
  }

  async function resolveGrievance(id: string) {
    const resolutionNote = prompt("Enter grievance resolution summary:");
    if (!resolutionNote) return;
    await api.patch(`/v6/compliance/grievances/${id}`, { status: "RESOLVED", resolutionNote });
    setMsg("Grievance marked resolved.");
    await loadAll();
  }

  async function markTaxFiled(id: string) {
    const referenceNumber = prompt("Enter GSTN / Challan / ARN reference number:");
    if (!referenceNumber) return;
    await api.patch(`/v6/compliance/tax-tasks/${id}`, { status: "FILED", referenceNumber });
    setMsg("Tax filing status updated.");
    await loadAll();
  }

  async function updateDsr(id: string, status: string) {
    await api.patch(`/v6/compliance/dsr/${id}`, { status });
    setMsg(`Data Subject Request set to ${status}.`);
    await loadAll();
  }

  async function exportEvidence() {
    const res = await api.get("/v6/compliance/evidence-export", { responseType: "blob" });
    const url = window.URL.createObjectURL(new Blob([res.data], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `BharathMart_Compliance_Evidence_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    window.URL.revokeObjectURL(url);
  }

  return (
    <V6PanelShell
      title="Legal, Compliance & Governance"
      subtitle="Policy versioning, consent records, consumer grievances, DPDP data requests, GST/TCS calendar, and CA/legal review tracking."
      ownerRole="COMPLIANCE_OFFICER"
      loading={loading}
      error={error}
      onRefresh={loadAll}
      actions={
        <button type="button" onClick={exportEvidence} className="btn-blue text-xs py-1.5 px-3 inline-flex items-center gap-1.5">
          <Download size={13} /> Export Evidence Bundle
        </button>
      }
    >
      {msg && <div className="card p-3 bg-emerald-50 border-emerald-200 text-emerald-700 text-xs font-semibold">{msg}</div>}

      <div className="flex flex-wrap gap-2">
        {[
          { k: "checklist", label: "India Compliance & CA Review" },
          { k: "policies", label: `Policies & Consent (${data?.policies?.length || 0})` },
          { k: "grievances", label: `Grievances & Notices (${data?.grievances?.length || 0})` },
          { k: "tax", label: `GST & Tax Calendar (${data?.taxTasks?.length || 0})` },
          { k: "dsr", label: `DPDP Requests (${data?.dataSubjectRequests?.length || 0})` },
        ].map((t) => (
          <button key={t.k} type="button" onClick={() => setSubTab(t.k as any)} className={subTab === t.k ? "tab-glass-active text-xs" : "tab-glass text-xs"}>
            {t.label}
          </button>
        ))}
      </div>

      {data && subTab === "checklist" && (
        <div className="space-y-4">
          <div className="card p-3 bg-amber-50 border-amber-200 text-amber-900 text-xs">
            <strong>Disclaimer:</strong> {data.caAndLegalAdvisory?.disclaimer}
          </div>
          <div className="space-y-2.5">
            {(data.checklist || []).map((c: any, idx: number) => (
              <div key={idx} className="card p-4 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-sm flex items-center gap-2"><Scale size={14} className="text-brand-blue" /> {c.framework}</span>
                  <V6StatusChip label={c.evidenceStatus} tone={c.evidenceStatus === "ACTION_REQUIRED" ? "warn" : "info"} />
                </div>
                <p className="text-xs text-gray-700 dark:text-dark-text">{c.requirement}</p>
                <p className="text-[11px] text-amber-700 dark:text-amber-300">CA / Legal Review Required: {c.reviewNote}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {data && subTab === "policies" && (
        <div className="space-y-4">
          <div className="card p-3 text-xs flex justify-between">
            <span>Consent Records on file: <strong>{data.consentCount}</strong></span>
            <span>Retention Rules configured: <strong>{data.retentionRules?.length || 0}</strong></span>
          </div>
          <form onSubmit={publishPolicy} className="card p-4 grid md:grid-cols-3 gap-3 text-xs">
            <select value={policyForm.policyType} onChange={(e) => setPolicyForm({ ...policyForm, policyType: e.target.value })} className="input-glass">
              <option value="TERMS_OF_SERVICE">TERMS_OF_SERVICE</option>
              <option value="PRIVACY_POLICY">PRIVACY_POLICY</option>
              <option value="SELLER_AGREEMENT">SELLER_AGREEMENT</option>
              <option value="BUYER_POLICY">BUYER_POLICY</option>
            </select>
            <input required value={policyForm.version} onChange={(e) => setPolicyForm({ ...policyForm, version: e.target.value })} placeholder="Version (e.g. 2026.12-v2)" className="input-glass" />
            <input required value={policyForm.title} onChange={(e) => setPolicyForm({ ...policyForm, title: e.target.value })} placeholder="Policy title" className="input-glass" />
            <input required value={policyForm.summary} onChange={(e) => setPolicyForm({ ...policyForm, summary: e.target.value })} placeholder="Change summary…" className="input-glass md:col-span-3" />
            <textarea required rows={3} value={policyForm.content} onChange={(e) => setPolicyForm({ ...policyForm, content: e.target.value })} placeholder="Full policy text / legal notice…" className="input-glass md:col-span-3" />
            <button type="submit" className="btn-blue text-xs py-2 px-4 inline-flex items-center gap-1.5 w-fit"><FileCheck2 size={13} /> Publish New Version</button>
          </form>
          {(data.policies || []).length === 0 ? <V6EmptyState message="No published policy versions yet." /> : data.policies.map((p: any) => (
            <div key={p.id} className="card p-4 flex flex-wrap justify-between gap-2 text-xs">
              <div>
                <p className="font-bold flex items-center gap-2">{p.policyType} · {p.version} {p.isActive && <V6StatusChip label="ACTIVE" tone="good" />}</p>
                <p className="text-gray-600">{p.title} — {p.summary}</p>
              </div>
              <span className="text-[11px] text-gray-400">Effective: {new Date(p.effectiveFrom).toLocaleDateString("en-IN")}</span>
            </div>
          ))}
        </div>
      )}

      {data && subTab === "grievances" && (
        <div className="space-y-4">
          <form onSubmit={createGrievance} className="card p-4 grid md:grid-cols-3 gap-3 text-xs">
            <input required type="email" value={grvForm.complainantEmail} onChange={(e) => setGrvForm({ ...grvForm, complainantEmail: e.target.value })} placeholder="Complainant email" className="input-glass" />
            <select value={grvForm.category} onChange={(e) => setGrvForm({ ...grvForm, category: e.target.value })} className="input-glass">
              {["CONSUMER_COMPLAINT", "SELLER_DISPUTE", "IP_TAKEDOWN", "DATA_PRIVACY", "BILLING_GST", "OTHER"].map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <select value={grvForm.priority} onChange={(e) => setGrvForm({ ...grvForm, priority: e.target.value })} className="input-glass">
              {["LOW", "MEDIUM", "HIGH", "URGENT"].map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
            <input required value={grvForm.subject} onChange={(e) => setGrvForm({ ...grvForm, subject: e.target.value })} placeholder="Grievance subject" className="input-glass md:col-span-3" />
            <input required value={grvForm.description} onChange={(e) => setGrvForm({ ...grvForm, description: e.target.value })} placeholder="Detailed description…" className="input-glass md:col-span-2" />
            <button type="submit" className="btn-blue text-xs py-2 px-4 inline-flex items-center justify-center gap-1"><Gavel size={13} /> Log Grievance</button>
          </form>
          {(data.grievances || []).length === 0 ? <V6EmptyState message="No grievances logged." /> : data.grievances.map((g: any) => (
            <div key={g.id} className="card p-4 flex flex-wrap justify-between gap-2 text-xs">
              <div>
                <p className="font-bold flex items-center gap-2"><span className="font-mono">{g.grievanceNumber}</span> {g.subject} <V6StatusChip label={g.status} tone={toneForStatus(g.status)} /></p>
                <p className="text-gray-600">{g.complainantEmail} · SLA Due: {new Date(g.slaDueAt).toLocaleString("en-IN")}</p>
              </div>
              {g.status !== "RESOLVED" && <button type="button" onClick={() => resolveGrievance(g.id)} className="tab-glass text-xs">Resolve</button>}
            </div>
          ))}
        </div>
      )}

      {data && subTab === "tax" && (
        <div className="space-y-2.5">
          {(data.taxTasks || []).map((t: any) => (
            <div key={t.id} className="card p-4 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <p className="font-bold flex items-center gap-2"><Calendar size={13} /> {t.filingType} ({t.periodLabel}) <V6StatusChip label={t.status} tone={toneForStatus(t.status)} /></p>
                <p className="text-gray-600">Due: {new Date(t.dueDate).toLocaleDateString("en-IN")} · {t.notes}</p>
                {t.referenceNumber && <p className="text-[11px] font-mono text-emerald-700">Ref: {t.referenceNumber}</p>}
              </div>
              {t.status !== "FILED" && <button type="button" onClick={() => markTaxFiled(t.id)} className="btn-blue text-xs py-1 px-3">Mark Filed</button>}
            </div>
          ))}
        </div>
      )}

      {data && subTab === "dsr" && (
        <div className="space-y-2.5">
          {(data.dataSubjectRequests || []).length === 0 ? <V6EmptyState message="No DPDP Data Access / Correction / Erasure requests pending." /> : data.dataSubjectRequests.map((d: any) => (
            <div key={d.id} className="card p-4 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <p className="font-bold flex items-center gap-2"><ShieldCheck size={13} /> {d.requestNumber} · {d.requestType} <V6StatusChip label={d.status} tone={toneForStatus(d.status)} /></p>
                <p className="text-gray-500">User ID: {d.userId} · SLA Due: {new Date(d.slaDueAt).toLocaleDateString("en-IN")}</p>
              </div>
              {d.status !== "COMPLETED" && (
                <div className="flex gap-2">
                  <button type="button" onClick={() => updateDsr(d.id, "COMPLETED")} className="btn-blue text-xs py-1 px-3">Mark Completed</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </V6PanelShell>
  );
}
