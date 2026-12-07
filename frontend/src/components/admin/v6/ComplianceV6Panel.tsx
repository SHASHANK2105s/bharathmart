import { FormEvent, useEffect, useState } from "react";
import { Calendar, Download, FileCheck2, Gavel, Scale, ShieldCheck } from "lucide-react";
import { api } from "../../../api/client";
import { V6EmptyState, V6PanelShell, V6StatusChip, toneForStatus } from "./V6Shared";

export default function ComplianceV6Panel() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [subTab, setSubTab] = useState<"checklist" | "policies" | "grievances" | "documents" | "privacyV7" | "tax" | "dsr">("checklist");

  const [policyForm, setPolicyForm] = useState({ policyType: "PRIVACY_POLICY", version: "", title: "", summary: "", content: "" });
  const [grvForm, setGrvForm] = useState({ complainantEmail: "", category: "CONSUMER_COMPLAINT", subject: "", description: "", priority: "MEDIUM" });
  const [noticeForm, setNoticeForm] = useState({ authority: "CCPA", subject: "", category: "E_COMMERCE_RULES", dueDate: "", documentUrl: "" });
  const [docForm, setDocForm] = useState({ title: "", docType: "AGREEMENT", fileUrl: "", version: "1.0", notes: "" });
  const [privacyExtras, setPrivacyExtras] = useState<{ inventory: any[]; retention: any; breaches: any[] }>({ inventory: [], retention: { rules: [], logs: [] }, breaches: [] });
  const [breachForm, setBreachForm] = useState({ title: "", severity: "HIGH", affectedDataTypesCsv: "email, phone", estimatedAffectedUsers: "0", containmentSummary: "" });

  async function loadAll() {
    setLoading(true);
    setError("");
    try {
      const [res, invRes, retRes, brRes] = await Promise.all([
        api.get("/v6/compliance/overview"),
        api.get("/v6/compliance/data-inventory").catch(() => ({ data: [] })),
        api.get("/v6/compliance/retention-overview").catch(() => ({ data: { rules: [], logs: [] } })),
        api.get("/v6/compliance/breaches").catch(() => ({ data: [] })),
      ]);
      setData(res.data);
      setPrivacyExtras({
        inventory: invRes.data || [],
        retention: retRes.data || { rules: [], logs: [] },
        breaches: brRes.data || [],
      });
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

  async function assignGrievance(id: string) {
    const assignedOfficerId = prompt("Enter Compliance Officer User ID to assign:");
    if (!assignedOfficerId?.trim()) return;
    try {
      await api.patch(`/v6/compliance/grievances/${id}`, { assignedOfficerId: assignedOfficerId.trim(), status: "IN_PROGRESS" });
      setMsg("Grievance assigned.");
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to assign grievance.");
    }
  }

  async function createNotice(e: FormEvent) {
    e.preventDefault();
    setError("");
    setMsg("");
    try {
      await api.post("/v6/compliance/notices", {
        authority: noticeForm.authority,
        subject: noticeForm.subject,
        category: noticeForm.category,
        dueDate: noticeForm.dueDate ? new Date(noticeForm.dueDate).toISOString() : undefined,
        documentUrl: noticeForm.documentUrl.trim() || undefined,
      });
      setNoticeForm({ authority: "CCPA", subject: "", category: "E_COMMERCE_RULES", dueDate: "", documentUrl: "" });
      setMsg("Regulatory notice recorded.");
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to record regulatory notice.");
    }
  }

  async function updateNoticeStatus(id: string, status: string) {
    const responseSummary = status === "RESPONDED" || status === "CLOSED" ? prompt("Response summary filed with authority:") || undefined : undefined;
    try {
      await api.patch(`/v6/compliance/notices/${id}`, { status, responseSummary });
      setMsg(`Notice marked ${status}.`);
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to update regulatory notice.");
    }
  }

  async function createLegalDoc(e: FormEvent) {
    e.preventDefault();
    setError("");
    setMsg("");
    try {
      await api.post("/v6/compliance/documents", {
        title: docForm.title,
        docType: docForm.docType,
        version: docForm.version,
        fileUrl: docForm.fileUrl.trim() || undefined,
        notes: docForm.notes.trim() || undefined,
      });
      setDocForm({ title: "", docType: "AGREEMENT", fileUrl: "", version: "1.0", notes: "" });
      setMsg("Document added to Legal Repository.");
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to store legal document.");
    }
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

  async function runRetentionSweep(dryRun: boolean) {
    const res = await api.post("/v6/compliance/retention/run", { dryRun });
    setMsg(`Retention sweep (${dryRun ? "dry-run" : "executed"}): ${res.data?.summary?.length || 0} rule(s) evaluated.`);
    await loadAll();
  }

  async function toggleLegalHold(entityKey: string, hasHold: boolean) {
    const reason = prompt(`Audit reason to ${hasHold ? "release" : "place"} legal hold on ${entityKey}:`);
    if (!reason || reason.trim().length < 3) return;
    const holdUntil = hasHold ? null : new Date(Date.now() + 90 * 24 * 3600 * 1000).toISOString();
    await api.post(`/v6/compliance/retention/${entityKey}/legal-hold`, { holdUntil, reason: reason.trim() });
    setMsg(`Legal hold updated for ${entityKey}.`);
    await loadAll();
  }

  async function createBreach(e: FormEvent) {
    e.preventDefault();
    await api.post("/v6/compliance/breaches", {
      title: breachForm.title,
      severity: breachForm.severity,
      affectedDataTypes: breachForm.affectedDataTypesCsv.split(",").map((s) => s.trim()).filter(Boolean),
      estimatedAffectedUsers: Number(breachForm.estimatedAffectedUsers) || 0,
      containmentSummary: breachForm.containmentSummary.trim() || undefined,
    });
    setBreachForm({ title: "", severity: "HIGH", affectedDataTypesCsv: "email, phone", estimatedAffectedUsers: "0", containmentSummary: "" });
    setMsg("Data breach register entry opened with 6h CERT-In / 72h DPB SLA countdown.");
    await loadAll();
  }

  async function updateBreachStatus(id: string, status: string) {
    await api.patch(`/v6/compliance/breaches/${id}`, {
      status,
      ...(status === "NOTIFIED_CERT_IN" ? { markCertInNotified: true } : {}),
      ...(status === "NOTIFIED_DPB" ? { markDpbNotified: true } : {}),
    });
    setMsg(`Breach record transitioned to ${status}.`);
    await loadAll();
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
          { k: "grievances", label: `Grievances & Notices (${(data?.grievances?.length || 0) + (data?.notices?.length || 0)})` },
          { k: "documents", label: `Legal Docs & Seller Expiry (${(data?.legalDocs?.length || 0) + (data?.expiringAuthCerts?.length || 0) + (data?.sellerCertifications?.length || 0)})` },
          { k: "privacyV7", label: `DPDP RoPA, Holds & Breaches (${privacyExtras.breaches.length})` },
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
                <p className="text-gray-600">{g.complainantEmail} · SLA Due: {new Date(g.slaDueAt).toLocaleString("en-IN")}{g.assignedOfficerId ? ` · Officer: ${g.assignedOfficerId}` : ""}</p>
              </div>
              {g.status !== "RESOLVED" && (
                <div className="flex gap-2">
                  <button type="button" onClick={() => assignGrievance(g.id)} className="tab-glass text-xs">Assign</button>
                  <button type="button" onClick={() => resolveGrievance(g.id)} className="tab-glass text-xs">Resolve</button>
                </div>
              )}
            </div>
          ))}

          <div className="pt-2 border-t space-y-3">
            <h3 className="font-semibold text-xs uppercase text-gray-500">Regulatory Notices ({data.notices?.length || 0})</h3>
            <form onSubmit={createNotice} className="card p-4 grid md:grid-cols-3 gap-3 text-xs">
              <select value={noticeForm.authority} onChange={(e) => setNoticeForm({ ...noticeForm, authority: e.target.value })} className="input-glass">
                {["CCPA", "GSTN", "CERT_IN", "MEITY", "RBI", "OTHER"].map((a) => <option key={a} value={a}>{a}</option>)}
              </select>
              <input required value={noticeForm.category} onChange={(e) => setNoticeForm({ ...noticeForm, category: e.target.value })} placeholder="Notice category" className="input-glass" />
              <input type="date" value={noticeForm.dueDate} onChange={(e) => setNoticeForm({ ...noticeForm, dueDate: e.target.value })} className="input-glass" />
              <input required value={noticeForm.subject} onChange={(e) => setNoticeForm({ ...noticeForm, subject: e.target.value })} placeholder="Notice subject" className="input-glass md:col-span-2" />
              <input value={noticeForm.documentUrl} onChange={(e) => setNoticeForm({ ...noticeForm, documentUrl: e.target.value })} placeholder="Document URL (optional)" className="input-glass" />
              <button type="submit" className="btn-blue text-xs py-2 px-4 w-fit">Record Notice</button>
            </form>
            {(data.notices || []).map((n: any) => (
              <div key={n.id} className="card p-4 flex flex-wrap justify-between gap-2 text-xs">
                <div>
                  <p className="font-bold flex items-center gap-2">{n.authority} · <span className="font-mono">{n.noticeNumber}</span> <V6StatusChip label={n.status} tone={toneForStatus(n.status)} /></p>
                  <p className="text-gray-600">{n.subject} ({n.category}){n.responseSummary ? ` — ${n.responseSummary}` : ""}</p>
                </div>
                <div className="flex gap-1.5">
                  {["IN_REVIEW", "RESPONDED", "CLOSED"].map((st) => (
                    <button key={st} type="button" onClick={() => updateNoticeStatus(n.id, st)} className="tab-glass text-[11px] py-1 px-2">{st}</button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {data && subTab === "documents" && (
        <div className="space-y-4">
          <form onSubmit={createLegalDoc} className="card p-4 grid md:grid-cols-3 gap-3 text-xs">
            <input required value={docForm.title} onChange={(e) => setDocForm({ ...docForm, title: e.target.value })} placeholder="Document title" className="input-glass" />
            <select value={docForm.docType} onChange={(e) => setDocForm({ ...docForm, docType: e.target.value })} className="input-glass">
              {["AGREEMENT", "POLICY", "STATUTORY_FILING", "DPO_RECORD", "TAX_CERTIFICATE", "SOP"].map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <input value={docForm.version} onChange={(e) => setDocForm({ ...docForm, version: e.target.value })} placeholder="Version" className="input-glass" />
            <input value={docForm.fileUrl} onChange={(e) => setDocForm({ ...docForm, fileUrl: e.target.value })} placeholder="Secure document URL / reference…" className="input-glass md:col-span-2" />
            <button type="submit" className="btn-blue text-xs py-2 px-4">Add Legal Doc</button>
          </form>

          <div className="card p-4 space-y-2">
            <h3 className="font-semibold text-xs uppercase text-gray-500">Legal Document Repository ({data.legalDocs?.length || 0})</h3>
            {(data.legalDocs || []).length === 0 ? <V6EmptyState message="No legal repository documents added." /> : data.legalDocs.map((doc: any) => (
              <div key={doc.id} className="flex items-center justify-between text-xs border-b pb-1.5 gap-2">
                <span><strong>{doc.title}</strong> ({doc.docType} v{doc.version})</span>
                <span className="font-mono text-[11px] text-brand-blue truncate max-w-[260px]">{doc.fileUrl || "Stored in repository"}</span>
              </div>
            ))}
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            <div className="card p-4 space-y-2">
              <h3 className="font-semibold text-xs uppercase text-gray-500">Expiring Brand Auth Certificates ({data.expiringAuthCerts?.length || 0})</h3>
              {(data.expiringAuthCerts || []).length === 0 ? <p className="text-xs text-gray-400">No expiring authorization certificates.</p> : data.expiringAuthCerts.map((c: any) => (
                <div key={c.id} className="flex justify-between text-xs border-b pb-1">
                  <span>{c.brandName || c.seller?.businessName || c.id}</span>
                  <span className="text-amber-700">{c.validUntil ? new Date(c.validUntil).toLocaleDateString("en-IN") : "Check expiry"}</span>
                </div>
              ))}
            </div>
            <div className="card p-4 space-y-2">
              <h3 className="font-semibold text-xs uppercase text-gray-500">Seller GST / ISO / BIS Certifications ({data.sellerCertifications?.length || 0})</h3>
              {(data.sellerCertifications || []).length === 0 ? <p className="text-xs text-gray-400">No seller compliance certifications expiring soon.</p> : data.sellerCertifications.map((sc: any) => (
                <div key={sc.id} className="flex justify-between text-xs border-b pb-1">
                  <span>{sc.seller?.businessName || sc.sellerId} · {sc.name || sc.certType || "Cert"}</span>
                  <span className="text-gray-500">{sc.expiresAt ? new Date(sc.expiresAt).toLocaleDateString("en-IN") : sc.status}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {data && subTab === "privacyV7" && (
        <div className="space-y-4">
          <div className="card p-4 space-y-2 text-xs">
            <div className="flex flex-wrap justify-between items-center gap-2">
              <h3 className="font-semibold uppercase text-gray-500">DPDP Data Inventory / RoPA ({privacyExtras.inventory.length})</h3>
            </div>
            {privacyExtras.inventory.map((a: any) => (
              <div key={a.id} className="border-b pb-1.5 flex flex-wrap justify-between gap-2">
                <span><strong>{a.dataCategory}</strong> ({a.retentionDays}d retention · {a.storageLocation})</span>
                {a.taxLegalHoldRequired && <V6StatusChip label="STATUTORY_TAX_HOLD" tone="warn" />}
              </div>
            ))}
          </div>

          <div className="card p-4 space-y-2 text-xs">
            <div className="flex flex-wrap justify-between items-center gap-2">
              <h3 className="font-semibold uppercase text-gray-500">Retention Rules &amp; Legal Holds ({privacyExtras.retention.rules?.length || 0})</h3>
              <div className="flex gap-2">
                <button type="button" onClick={() => runRetentionSweep(true)} className="tab-glass text-[11px]">Dry-Run Retention</button>
                <button type="button" onClick={() => runRetentionSweep(false)} className="btn-blue text-[11px] py-1 px-2.5">Execute Retention</button>
              </div>
            </div>
            {(privacyExtras.retention.rules || []).map((r: any) => {
              const hasHold = Boolean(r.legalHoldUntil && new Date(r.legalHoldUntil) > new Date());
              return (
                <div key={r.id} className="flex flex-wrap justify-between items-center border-b pb-1.5 gap-2">
                  <span><strong>{r.entityKey}</strong> ({r.retentionDays}d · {r.action}) · Last count: {r.lastAffectedCount}</span>
                  <button type="button" onClick={() => toggleLegalHold(r.entityKey, hasHold)} className="tab-glass text-[11px]">
                    {hasHold ? `Hold Until ${new Date(r.legalHoldUntil).toLocaleDateString("en-IN")} (Release)` : "Place 90d Legal Hold"}
                  </button>
                </div>
              );
            })}
          </div>

          <div className="card p-4 space-y-3 text-xs">
            <h3 className="font-semibold uppercase text-gray-500">DPDP Data Breach Register ({privacyExtras.breaches.length})</h3>
            <form onSubmit={createBreach} className="grid md:grid-cols-4 gap-2">
              <input required value={breachForm.title} onChange={(e) => setBreachForm({ ...breachForm, title: e.target.value })} placeholder="Breach title" className="input-glass" />
              <select value={breachForm.severity} onChange={(e) => setBreachForm({ ...breachForm, severity: e.target.value })} className="input-glass">
                {["LOW", "MEDIUM", "HIGH", "CRITICAL"].map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <input value={breachForm.affectedDataTypesCsv} onChange={(e) => setBreachForm({ ...breachForm, affectedDataTypesCsv: e.target.value })} placeholder="Affected fields CSV" className="input-glass" />
              <button type="submit" className="btn-blue text-xs px-3">Log Breach (6h CERT-In)</button>
            </form>
            {privacyExtras.breaches.map((b: any) => (
              <div key={b.id} className="p-2.5 border rounded flex flex-wrap justify-between items-center gap-2">
                <span><strong className="font-mono">{b.breachNumber}</strong> [{b.severity}] {b.title} · CERT-In Due: {new Date(b.certInDueAt).toLocaleString("en-IN")} <V6StatusChip label={b.status} tone={toneForStatus(b.status)} /></span>
                <div className="flex gap-1.5">
                  {b.status === "DETECTED" && <button type="button" onClick={() => updateBreachStatus(b.id, "CONTAINED")} className="tab-glass text-[10px]">Contained</button>}
                  {b.status !== "CLOSED" && <button type="button" onClick={() => updateBreachStatus(b.id, "NOTIFIED_CERT_IN")} className="tab-glass text-[10px]">CERT-In Notified</button>}
                  {b.status !== "CLOSED" && <button type="button" onClick={() => updateBreachStatus(b.id, "CLOSED")} className="btn-blue text-[10px] px-2 py-0.5">Approve Closure</button>}
                </div>
              </div>
            ))}
          </div>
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
