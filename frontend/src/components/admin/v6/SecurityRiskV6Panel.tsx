import { FormEvent, useEffect, useState } from "react";
import { AlertOctagon, KeyRound, ScanSearch, ShieldAlert } from "lucide-react";
import { api } from "../../../api/client";
import { V6EmptyState, V6PanelShell, V6StatusChip, toneForStatus } from "./V6Shared";

export default function SecurityRiskV6Panel() {
  const [overview, setOverview] = useState<any>(null);
  const [incidents, setIncidents] = useState<any[]>([]);
  const [fraudCases, setFraudCases] = useState<any[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [subTab, setSubTab] = useState<"monitoring" | "incidents" | "fraud" | "sessions" | "scans">("monitoring");
  const [sessionQ, setSessionQ] = useState("");

  const [incForm, setIncForm] = useState({ title: "", description: "", category: "ACCOUNT_TAKEOVER", severity: "HIGH" });
  const [fraudForm, setFraudForm] = useState({ targetType: "SELLER", targetId: "", riskType: "SUSPICIOUS_SELLER", severity: "MEDIUM", evidenceSummary: "" });
  const [editingIncidentId, setEditingIncidentId] = useState<string | null>(null);
  const [incUpdate, setIncUpdate] = useState({ evidenceUrlToAdd: "", escalatedToId: "", resolutionSummary: "", postIncidentReport: "", note: "" });

  async function loadAll() {
    setLoading(true);
    setError("");
    try {
      const [ov, inc, frd, sess] = await Promise.all([
        api.get("/v6/security-risk/overview"),
        api.get("/v6/security-risk/incidents"),
        api.get("/v6/security-risk/fraud-cases"),
        api.get("/v6/security-risk/sessions", { params: sessionQ ? { q: sessionQ } : undefined }),
      ]);
      setOverview(ov.data);
      setIncidents(inc.data || []);
      setFraudCases(frd.data || []);
      setSessions(sess.data || []);
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to load Security & Risk workspace.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function createIncident(e: FormEvent) {
    e.preventDefault();
    setError("");
    setMsg("");
    try {
      await api.post("/v6/security-risk/incidents", incForm);
      setIncForm({ title: "", description: "", category: "ACCOUNT_TAKEOVER", severity: "HIGH" });
      setMsg("Security incident opened.");
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Could not create incident.");
    }
  }

  async function transitionIncident(id: string, status: string) {
    const note = prompt(`Transition note for ${status}:`);
    if (!note || note.trim().length < 2) return;
    try {
      await api.patch(`/v6/security-risk/incidents/${id}`, { status, note: note.trim() });
      setMsg(`Incident transitioned to ${status}.`);
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Incident transition failed.");
    }
  }

  async function saveIncidentDetails(e: FormEvent, id: string) {
    e.preventDefault();
    setError("");
    setMsg("");
    try {
      await api.patch(`/v6/security-risk/incidents/${id}`, {
        evidenceUrlToAdd: incUpdate.evidenceUrlToAdd.trim() || undefined,
        escalatedToId: incUpdate.escalatedToId.trim() || undefined,
        resolutionSummary: incUpdate.resolutionSummary.trim() || undefined,
        postIncidentReport: incUpdate.postIncidentReport.trim() || undefined,
        note: incUpdate.note.trim() || "Updated incident evidence/escalation/post-incident record",
      });
      setEditingIncidentId(null);
      setIncUpdate({ evidenceUrlToAdd: "", escalatedToId: "", resolutionSummary: "", postIncidentReport: "", note: "" });
      setMsg("Incident evidence & post-incident documentation saved.");
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to update incident details.");
    }
  }

  function prefillFraudCase(targetType: string, targetId: string, riskType: string, severity: string, evidenceSummary: string) {
    setFraudForm({ targetType, targetId, riskType, severity, evidenceSummary });
    setSubTab("fraud");
  }

  async function createFraudCase(e: FormEvent) {
    e.preventDefault();
    try {
      await api.post("/v6/security-risk/fraud-cases", fraudForm);
      setFraudForm({ targetType: "SELLER", targetId: "", riskType: "SUSPICIOUS_SELLER", severity: "MEDIUM", evidenceSummary: "" });
      setMsg("Manual fraud investigation case created.");
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to open fraud case.");
    }
  }

  async function decideFraudCase(id: string, status: string) {
    const decisionNote = prompt("Enter investigation evidence & rationale (min 5 chars):");
    if (!decisionNote || decisionNote.trim().length < 5) return;
    try {
      await api.patch(`/v6/security-risk/fraud-cases/${id}/decide`, { status, decisionNote: decisionNote.trim() });
      setMsg(`Fraud case marked ${status}.`);
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Decision failed.");
    }
  }

  async function revokeSession(id: string) {
    if (!confirm("Revoke this user session immediately?")) return;
    try {
      await api.post(`/v6/security-risk/sessions/${id}/revoke`);
      setMsg("User session revoked.");
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Could not revoke session.");
    }
  }

  async function runSecurityScan() {
    try {
      await api.post("/v6/security-risk/scans/run");
      setMsg("Runtime security & configuration audit completed.");
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Security scan failed.");
    }
  }

  const m = overview?.monitoring;

  return (
    <V6PanelShell
      title="Security & Risk Operations"
      subtitle="Grounded authentication monitoring, manual fraud investigations, incident lifecycle, session revocation, and configuration audits."
      ownerRole="SECURITY_OFFICER"
      loading={loading}
      error={error}
      onRefresh={loadAll}
      actions={
        <button type="button" onClick={runSecurityScan} className="btn-blue text-xs py-1.5 px-3 inline-flex items-center gap-1.5">
          <ScanSearch size={13} /> Run Security Audit
        </button>
      }
    >
      {msg && <div className="card p-3 bg-emerald-50 border-emerald-200 text-emerald-700 text-xs font-semibold">{msg}</div>}

      <div className="flex flex-wrap gap-2">
        {[
          { k: "monitoring", label: "Security Monitoring" },
          { k: "incidents", label: `Incidents (${incidents.length})` },
          { k: "fraud", label: `Fraud Cases (${fraudCases.length})` },
          { k: "sessions", label: `Active Sessions (${sessions.length})` },
          { k: "scans", label: `Vulnerability & Scans (${overview?.recentScans?.length || 0})` },
        ].map((t) => (
          <button key={t.k} type="button" onClick={() => setSubTab(t.k as any)} className={subTab === t.k ? "tab-glass-active text-xs" : "tab-glass text-xs"}>
            {t.label}
          </button>
        ))}
      </div>

      {overview && subTab === "monitoring" && (
        <div className="space-y-4">
          <p className="text-[11px] text-gray-500">{overview.evidenceNote}</p>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="card p-4"><p className="text-[11px] text-gray-500">Suspicious Logins (14d)</p><p className="text-xl font-bold">{m.suspiciousLoginsCount}</p></div>
            <div className="card p-4"><p className="text-[11px] text-gray-500">Failed Logins (14d)</p><p className="text-xl font-bold text-amber-600">{m.failedLoginsCount}</p></div>
            <div className="card p-4"><p className="text-[11px] text-gray-500">Open Incidents</p><p className="text-xl font-bold text-red-600">{m.openIncidentsCount}</p></div>
            <div className="card p-4"><p className="text-[11px] text-gray-500">Admin MFA Coverage</p><p className="text-xl font-bold">{m.privilegedMfaCoverage.enabled}/{m.privilegedMfaCoverage.total}</p></div>
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            <div className="card p-4 space-y-2">
              <h3 className="font-semibold text-xs uppercase text-gray-500">Brute-Force IP Indicators (&gt;=3 failures)</h3>
              {m.bruteForceIps.length === 0 ? (
                <p className="text-xs text-gray-400">No brute-force IP spikes in window.</p>
              ) : (
                m.bruteForceIps.map((b: any) => (
                  <div key={b.ip} className="flex justify-between text-xs border-b pb-1">
                    <span className="font-mono">{b.ip}</span>
                    <V6StatusChip label={`${b.attempts} failed attempts`} tone="bad" />
                  </div>
                ))
              )}
            </div>
            <div className="card p-4 space-y-2">
              <h3 className="font-semibold text-xs uppercase text-gray-500">Recent Security Events</h3>
              {(overview.securityEvents || []).slice(0, 8).map((ev: any) => (
                <div key={ev.id} className="flex items-center justify-between text-xs border-b pb-1 gap-2">
                  <span className="truncate">{ev.eventType}: {ev.description}</span>
                  <V6StatusChip label={ev.severity} tone={toneForStatus(ev.severity)} />
                </div>
              ))}
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            <div className="card p-4 space-y-2">
              <h3 className="font-semibold text-xs uppercase text-gray-500">Suspicious Payout Account Changes ({overview.suspiciousPayoutChanges?.length || 0})</h3>
              {(overview.suspiciousPayoutChanges || []).length === 0 ? (
                <p className="text-xs text-gray-400">No recent seller payout account changes.</p>
              ) : (
                overview.suspiciousPayoutChanges.slice(0, 6).map((p: any) => (
                  <div key={p.id} className="flex items-center justify-between text-xs border-b pb-1.5 gap-2">
                    <span className="truncate">{p.seller?.businessName || p.sellerId} · {p.bankName || "Bank"} ({p.ifscCode || "IFSC"})</span>
                    <button
                      type="button"
                      onClick={() => prefillFraudCase("PAYOUT", p.id, "PAYOUT_CHANGE", "HIGH", `Review payout change for seller ${p.seller?.businessName || p.sellerId} (IFSC ${p.ifscCode || "N/A"})`)}
                      className="tab-glass text-[10px] py-0.5 px-2 shrink-0"
                    >
                      Open Fraud Case
                    </button>
                  </div>
                ))
              )}
            </div>
            <div className="card p-4 space-y-2">
              <h3 className="font-semibold text-xs uppercase text-gray-500">
                Duplicate Accounts ({overview.duplicateAccountIndicators?.length || 0}) &amp; Abuse / Returns ({(overview.productAbuseReports?.length || 0) + (overview.pendingReturnsReview?.length || 0)})
              </h3>
              {(overview.duplicateAccountIndicators || []).slice(0, 3).map((d: any, i: number) => (
                <div key={`dup-${i}`} className="flex items-center justify-between text-xs border-b pb-1.5 gap-2">
                  <span className="truncate">Duplicate GST/Phone: {d.identifier || d.value || JSON.stringify(d)}</span>
                  <button
                    type="button"
                    onClick={() => prefillFraudCase("BUYER", String(d.primaryUserId || d.identifier || "dup"), "DUPLICATE_ACCOUNT", "MEDIUM", `Duplicate account signal: ${JSON.stringify(d)}`)}
                    className="tab-glass text-[10px] py-0.5 px-2 shrink-0"
                  >
                    Investigate
                  </button>
                </div>
              ))}
              {(overview.productAbuseReports || []).slice(0, 3).map((ab: any) => (
                <div key={ab.id} className="flex items-center justify-between text-xs border-b pb-1.5 gap-2">
                  <span className="truncate">Product Abuse: {ab.title || ab.productName || ab.id}</span>
                  <button
                    type="button"
                    onClick={() => prefillFraudCase("PRODUCT", ab.id, "PRODUCT_ABUSE", "MEDIUM", `Product abuse signal on ${ab.title || ab.id}`)}
                    className="tab-glass text-[10px] py-0.5 px-2 shrink-0"
                  >
                    Open Case
                  </button>
                </div>
              ))}
              {(overview.pendingReturnsReview || []).slice(0, 3).map((rt: any) => (
                <div key={rt.id} className="flex items-center justify-between text-xs border-b pb-1.5 gap-2">
                  <span className="truncate">Refund/Return Review: {rt.reason || rt.id}</span>
                  <button
                    type="button"
                    onClick={() => prefillFraudCase("ORDER", rt.orderId || rt.id, "ABNORMAL_REFUND", "MEDIUM", `Return/refund review (${rt.status}): ${rt.reason || rt.id}`)}
                    className="tab-glass text-[10px] py-0.5 px-2 shrink-0"
                  >
                    Review
                  </button>
                </div>
              ))}
              {(overview.duplicateAccountIndicators?.length || 0) + (overview.productAbuseReports?.length || 0) + (overview.pendingReturnsReview?.length || 0) === 0 && (
                <p className="text-xs text-gray-400">No unreviewed duplicate account, product abuse, or abnormal refund indicators.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {subTab === "incidents" && (
        <div className="space-y-4">
          <form onSubmit={createIncident} className="card p-4 grid md:grid-cols-4 gap-3 text-xs">
            <input required value={incForm.title} onChange={(e) => setIncForm({ ...incForm, title: e.target.value })} placeholder="Incident title…" className="input-glass md:col-span-2" />
            <select value={incForm.category} onChange={(e) => setIncForm({ ...incForm, category: e.target.value })} className="input-glass">
              {["ACCOUNT_TAKEOVER", "BRUTE_FORCE", "API_ABUSE", "DATA_EXPOSURE", "FRAUD_RING", "MALWARE", "PRIVILEGE_ABUSE"].map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <select value={incForm.severity} onChange={(e) => setIncForm({ ...incForm, severity: e.target.value })} className="input-glass">
              {["LOW", "MEDIUM", "HIGH", "CRITICAL"].map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <input required value={incForm.description} onChange={(e) => setIncForm({ ...incForm, description: e.target.value })} placeholder="Evidence & initial impact description…" className="input-glass md:col-span-3" />
            <button type="submit" className="btn-blue text-xs py-2 px-4 inline-flex items-center justify-center gap-1.5"><ShieldAlert size={13} /> Open Incident</button>
          </form>

          {incidents.length === 0 ? (
            <V6EmptyState message="No security incidents recorded." />
          ) : (
            incidents.map((inc) => (
              <div key={inc.id} className="card p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold">{inc.incidentNumber}</span>
                    <V6StatusChip label={inc.severity} tone={toneForStatus(inc.severity)} />
                    <V6StatusChip label={inc.status} tone={toneForStatus(inc.status)} />
                    <span className="text-xs font-semibold">{inc.title}</span>
                  </div>
                  <div className="flex gap-1.5 flex-wrap">
                    {["INVESTIGATING", "CONTAINED", "RESOLVED"].map((st) => (
                      <button key={st} type="button" onClick={() => transitionIncident(inc.id, st)} className="tab-glass text-[11px] py-1 px-2">
                        {st}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        setEditingIncidentId(editingIncidentId === inc.id ? null : inc.id);
                        setIncUpdate({
                          evidenceUrlToAdd: "",
                          escalatedToId: inc.escalatedToId || "",
                          resolutionSummary: inc.resolutionSummary || "",
                          postIncidentReport: inc.postIncidentReport || "",
                          note: "",
                        });
                      }}
                      className="tab-glass text-[11px] py-1 px-2"
                    >
                      Evidence &amp; Report
                    </button>
                  </div>
                </div>
                <p className="text-xs text-gray-600">{inc.description}</p>
                {(inc.resolutionSummary || inc.postIncidentReport || (Array.isArray(inc.evidenceUrls) && inc.evidenceUrls.length > 0)) && (
                  <div className="text-[11px] text-gray-500 space-y-0.5 bg-gray-50 dark:bg-dark-surface p-2 rounded">
                    {Array.isArray(inc.evidenceUrls) && inc.evidenceUrls.length > 0 && (
                      <p>Evidence: {inc.evidenceUrls.join(", ")}</p>
                    )}
                    {inc.resolutionSummary && <p>Resolution: {inc.resolutionSummary}</p>}
                    {inc.postIncidentReport && <p>Post-Incident Report: {inc.postIncidentReport}</p>}
                  </div>
                )}
                {editingIncidentId === inc.id && (
                  <form onSubmit={(e) => saveIncidentDetails(e, inc.id)} className="grid md:grid-cols-2 gap-2 pt-2 border-t text-xs">
                    <input value={incUpdate.evidenceUrlToAdd} onChange={(e) => setIncUpdate({ ...incUpdate, evidenceUrlToAdd: e.target.value })} placeholder="Attach evidence URL…" className="input-glass" />
                    <input value={incUpdate.escalatedToId} onChange={(e) => setIncUpdate({ ...incUpdate, escalatedToId: e.target.value })} placeholder="Escalate to User/Officer ID (optional)…" className="input-glass" />
                    <input value={incUpdate.resolutionSummary} onChange={(e) => setIncUpdate({ ...incUpdate, resolutionSummary: e.target.value })} placeholder="Resolution summary…" className="input-glass md:col-span-2" />
                    <textarea rows={2} value={incUpdate.postIncidentReport} onChange={(e) => setIncUpdate({ ...incUpdate, postIncidentReport: e.target.value })} placeholder="Post-incident report (root cause, timeline, remediation)…" className="input-glass md:col-span-2" />
                    <input value={incUpdate.note} onChange={(e) => setIncUpdate({ ...incUpdate, note: e.target.value })} placeholder="Audit timeline note…" className="input-glass" />
                    <button type="submit" className="btn-blue text-xs py-1.5 px-3">Save Incident Record</button>
                  </form>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {subTab === "fraud" && (
        <div className="space-y-4">
          <div className="card p-3 bg-blue-50 border-blue-200 text-blue-900 text-xs">
            Guardrail: Customers and sellers are NEVER automatically suspended solely on unverified AI predictions. Human Security Officer investigation is mandatory.
          </div>
          <form onSubmit={createFraudCase} className="card p-4 grid md:grid-cols-4 gap-3 text-xs">
            <select value={fraudForm.targetType} onChange={(e) => setFraudForm({ ...fraudForm, targetType: e.target.value })} className="input-glass">
              {["BUYER", "SELLER", "ORDER", "PAYOUT", "PRODUCT"].map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
            <input required value={fraudForm.targetId} onChange={(e) => setFraudForm({ ...fraudForm, targetId: e.target.value })} placeholder="Target Entity ID…" className="input-glass" />
            <select value={fraudForm.riskType} onChange={(e) => setFraudForm({ ...fraudForm, riskType: e.target.value })} className="input-glass">
              {["SUSPICIOUS_BUYER", "SUSPICIOUS_SELLER", "DUPLICATE_ACCOUNT", "PAYMENT_RISK", "ABNORMAL_REFUND", "PAYOUT_CHANGE", "PRODUCT_ABUSE"].map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
            <select value={fraudForm.severity} onChange={(e) => setFraudForm({ ...fraudForm, severity: e.target.value })} className="input-glass">
              {["LOW", "MEDIUM", "HIGH", "CRITICAL"].map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <input required value={fraudForm.evidenceSummary} onChange={(e) => setFraudForm({ ...fraudForm, evidenceSummary: e.target.value })} placeholder="Observed fraud/risk evidence…" className="input-glass md:col-span-3" />
            <button type="submit" className="btn-blue text-xs py-2 px-4 inline-flex items-center justify-center gap-1"><AlertOctagon size={13} /> Open Case</button>
          </form>

          {fraudCases.length === 0 ? <V6EmptyState message="No fraud investigation cases." /> : fraudCases.map((c) => (
            <div key={c.id} className="card p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold flex items-center gap-2">
                  <span className="font-mono">{c.caseNumber}</span> {c.riskType} ({c.targetType}:{c.targetId})
                  <V6StatusChip label={c.status} tone={toneForStatus(c.status)} />
                </p>
                <p className="text-xs text-gray-600 mt-1">{c.evidenceSummary}</p>
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => decideFraudCase(c.id, "CLEARED")} className="tab-glass text-xs">Clear</button>
                <button type="button" onClick={() => decideFraudCase(c.id, "CONFIRMED_ACTIONED")} className="tab-glass text-xs text-red-600">Confirm Action</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {subTab === "sessions" && (
        <div className="space-y-3">
          <div className="flex gap-2">
            <input value={sessionQ} onChange={(e) => setSessionQ(e.target.value)} placeholder="Search active sessions by user name/email…" className="input-glass text-xs w-72" />
            <button type="button" onClick={loadAll} className="btn-blue text-xs px-4">Filter</button>
          </div>
          {sessions.length === 0 ? <V6EmptyState message="No active sessions found." /> : sessions.map((s) => (
            <div key={s.id} className="card p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <p className="font-semibold flex items-center gap-2"><KeyRound size={13} /> {s.user?.name} ({s.user?.email}) · <span className="font-mono">{s.user?.role}</span></p>
                <p className="text-[11px] text-gray-400">IP: {s.ipAddress || "unknown"} · Device: {s.deviceLabel || "Browser"} · Last used: {new Date(s.lastUsedAt).toLocaleString("en-IN")}</p>
              </div>
              <button type="button" onClick={() => revokeSession(s.id)} className="tab-glass text-xs text-red-600">Revoke Session</button>
            </div>
          ))}
        </div>
      )}

      {subTab === "scans" && (
        <div className="space-y-3">
          {(overview?.recentScans || []).length === 0 ? <V6EmptyState message="No security scans executed yet. Click 'Run Security Audit'." /> : overview.recentScans.map((sc: any) => (
            <div key={sc.id} className="card p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-xs">{sc.scannerName} ({sc.scanType})</span>
                <V6StatusChip label={sc.status} tone={toneForStatus(sc.status)} />
              </div>
              <p className="text-xs text-gray-600">{sc.summary}</p>
              <div className="space-y-1">
                {(Array.isArray(sc.findingsJson) ? sc.findingsJson : []).map((f: any) => (
                  <div key={f.id} className="text-[11px] bg-gray-50 dark:bg-dark-surface p-2 rounded flex justify-between gap-2">
                    <span><strong>[{f.severity}]</strong> {f.title} — <span className="text-gray-500">{f.evidence}</span></span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </V6PanelShell>
  );
}
