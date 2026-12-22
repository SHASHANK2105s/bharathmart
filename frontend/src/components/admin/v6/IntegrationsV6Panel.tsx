import { FormEvent, useEffect, useState } from "react";
import { Activity, AlertCircle, Webhook } from "lucide-react";
import { api } from "../../../api/client";
import { V6EmptyState, V6PanelShell, V6StatusChip, toneForStatus } from "./V6Shared";

export default function IntegrationsV6Panel() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [subTab, setSubTab] = useState<"providers" | "webhooks" | "incidents" | "changes" | "devApps">("providers");
  const [devApps, setDevApps] = useState<any[]>([]);
  const [incForm, setIncForm] = useState({ serviceKey: "razorpay", title: "", severity: "HIGH", impactSummary: "" });
  const [cfgForm, setCfgForm] = useState({ serviceKey: "razorpay", title: "", description: "", slaTargetPct: "", operationalOwner: "", recoveryInstructions: "" });
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  async function loadAll() {
    setLoading(true);
    setError("");
    try {
      const [res, appsRes] = await Promise.all([
        api.get("/v6/integrations/overview"),
        api.get("/panels/admin/developer-apps").catch(() => ({ data: { apps: [] } })),
      ]);
      setData(res.data);
      setDevApps(appsRes.data?.apps || []);
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to load Partner & Integration workspace.");
    } finally {
      setLoading(false);
    }
  }

  async function reviewDevApp(id: string, reviewStatus: "APPROVED" | "REJECTED" | "SUSPENDED") {
    setError("");
    setMsg("");
    try {
      await api.patch(`/panels/admin/developer-apps/${id}/review`, {
        reviewStatus,
        reviewNote: reviewStatus === "APPROVED" ? "Security & scope verification passed." : `Marked ${reviewStatus} by Integrations reviewer.`,
        promoteProduction: reviewStatus === "APPROVED",
      });
      setMsg(`Developer App marked ${reviewStatus}.`);
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Could not review Developer App.");
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function probeOne(key: string) {
    setError("");
    setMsg("");
    try {
      const r = await api.post(`/v6/integrations/providers/${key}/probe`);
      setMsg(`Probed ${key}: ${r.data?.status} (${r.data?.latencyMs ?? "-"}ms)`);
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Probe failed.");
    }
  }

  async function retryWebhook(id: string) {
    try {
      await api.post(`/v6/integrations/webhooks/${id}/retry`);
      setMsg("Webhook retry evaluated.");
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Webhook retry failed.");
    }
  }

  async function createIncident(e: FormEvent) {
    e.preventDefault();
    try {
      await api.post("/v6/integrations/incidents", incForm);
      setIncForm({ serviceKey: "razorpay", title: "", severity: "HIGH", impactSummary: "" });
      setMsg("Integration incident logged.");
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to log incident.");
    }
  }

  async function resolveIncident(id: string) {
    const resolutionNote = prompt("Enter resolution details:");
    if (!resolutionNote) return;
    await api.patch(`/v6/integrations/incidents/${id}`, { status: "RESOLVED", resolutionNote });
    setMsg("Integration incident resolved.");
    await loadAll();
  }

  async function submitConfigChange(e: FormEvent) {
    e.preventDefault();
    setError("");
    setMsg("");
    try {
      await api.post("/v6/integrations/config-change-requests", {
        serviceKey: cfgForm.serviceKey,
        title: cfgForm.title,
        description: cfgForm.description,
        slaTargetPct: cfgForm.slaTargetPct ? Number(cfgForm.slaTargetPct) : undefined,
        operationalOwner: cfgForm.operationalOwner.trim() || undefined,
        recoveryInstructions: cfgForm.recoveryInstructions.trim() || undefined,
      });
      setCfgForm({ serviceKey: "razorpay", title: "", description: "", slaTargetPct: "", operationalOwner: "", recoveryInstructions: "" });
      setMsg("Integration configuration change request submitted for approval.");
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to submit config change request.");
    }
  }

  return (
    <V6PanelShell
      title="Partner & Integration Management"
      subtitle="Live connectivity verification, SLA targets, webhook delivery logs, and provider recovery playbooks. Secrets are never exposed."
      ownerRole="INTEGRATION_MANAGER"
      loading={loading}
      error={error}
      onRefresh={loadAll}
    >
      {msg && <div className="card p-3 bg-emerald-50 border-emerald-200 text-emerald-700 text-xs font-semibold">{msg}</div>}

      {data && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <div className="card p-3"><p className="text-[11px] text-gray-500">Providers Tracked</p><p className="text-xl font-bold">{data.summary.totalProviders}</p></div>
          <div className="card p-3"><p className="text-[11px] text-gray-500">Live Verified</p><p className="text-xl font-bold text-emerald-600">{data.summary.liveHealthy}</p></div>
          <div className="card p-3"><p className="text-[11px] text-gray-500">Degraded / Down</p><p className="text-xl font-bold text-red-600">{data.summary.degradedOrDown}</p></div>
          <div className="card p-3"><p className="text-[11px] text-gray-500">Unconfigured</p><p className="text-xl font-bold text-gray-600">{data.summary.unconfigured}</p></div>
          <div className="card p-3"><p className="text-[11px] text-gray-500">Open Incidents</p><p className="text-xl font-bold text-amber-600">{data.summary.openIncidents}</p></div>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {[
          { k: "providers", label: `Providers (${data?.providers?.length || 0})` },
          { k: "webhooks", label: `Webhooks (${data?.webhooks?.length || 0})` },
          { k: "incidents", label: `Incidents (${data?.incidents?.length || 0})` },
          { k: "changes", label: `Config Approvals (${data?.configApprovals?.length || 0})` },
          { k: "devApps", label: `SP-API Developer Apps (${devApps.length})` },
        ].map((t) => (
          <button key={t.k} type="button" onClick={() => setSubTab(t.k as any)} className={subTab === t.k ? "tab-glass-active text-xs" : "tab-glass text-xs"}>
            {t.label}
          </button>
        ))}
      </div>

      {data && subTab === "providers" && (
        <div className="grid md:grid-cols-2 gap-3">
          {data.providers.map((p: any) => (
            <div key={p.serviceKey} className="card p-4 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Activity size={14} className="text-brand-blue" />
                  <span className="font-bold text-sm">{p.providerName}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <V6StatusChip label={p.environment} tone={toneForStatus(p.environment)} />
                  <V6StatusChip label={p.status} tone={toneForStatus(p.status)} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-1 text-[11px] text-gray-600 dark:text-dark-textMuted">
                <span>Owner: {p.operationalOwner}</span>
                <span>SLA Target: {p.slaTargetPct}%</span>
                <span>Latency: {p.latencyMs != null ? `${p.latencyMs}ms` : "N/A"}</span>
                <span>Webhook: {p.webhookStatus}</span>
                <span>Failures: {p.failureCount}</span>
                <span>Verified: {p.liveVerified ? "Live Verified" : "Not Verified Live"}</span>
              </div>
              <p className="text-[11px] bg-gray-50 dark:bg-dark-surface p-2 rounded text-gray-600 dark:text-dark-textMuted">
                <strong>Recovery:</strong> {p.recoveryInstructions}
              </p>
              <div className="flex gap-2">
                <button type="button" onClick={() => probeOne(p.serviceKey)} className="tab-glass text-[11px]">Run Active Health Probe</button>
                <button type="button" onClick={() => setExpandedKey(expandedKey === p.serviceKey ? null : p.serviceKey)} className="tab-glass text-[11px]">
                  {expandedKey === p.serviceKey ? "Hide History" : "Status & Error History"}
                </button>
              </div>
              {expandedKey === p.serviceKey && (
                <div className="pt-2 border-t space-y-1.5 text-[11px]">
                  <p className="font-semibold text-gray-500">Recent Health Checks ({p.recentChecks?.length || 0})</p>
                  {(p.recentChecks || []).slice(0, 4).map((c: any, idx: number) => (
                    <div key={idx} className="flex justify-between text-gray-500">
                      <span>{c.status} · {c.latencyMs ?? "-"}ms</span>
                      <span>{c.checkedAt ? new Date(c.checkedAt).toLocaleString("en-IN") : "-"}</span>
                    </div>
                  ))}
                  {Array.isArray(p.errorHistory) && p.errorHistory.length > 0 && (
                    <>
                      <p className="font-semibold text-red-600 pt-1">Recent Error History</p>
                      {p.errorHistory.slice(0, 3).map((eh: any, idx: number) => (
                        <p key={idx} className="text-red-500 truncate">{typeof eh === "string" ? eh : eh.message || JSON.stringify(eh)}</p>
                      ))}
                    </>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {data && subTab === "webhooks" && (
        <div className="space-y-2">
          {(data.webhooks || []).length === 0 ? <V6EmptyState message="No webhook deliveries logged yet." /> : data.webhooks.map((w: any) => (
            <div key={w.id} className="card p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <p className="font-semibold flex items-center gap-2"><Webhook size={13} /> {w.provider} · {w.eventType} <V6StatusChip label={w.status} tone={toneForStatus(w.status)} /></p>
                <p className="text-[11px] text-gray-400">Event ID: {w.eventId} · Signature Valid: {String(w.signatureValid)} · {new Date(w.createdAt).toLocaleString("en-IN")}</p>
              </div>
              {w.status === "FAILED" && <button type="button" onClick={() => retryWebhook(w.id)} className="tab-glass text-xs">Evaluate Retry</button>}
            </div>
          ))}
        </div>
      )}

      {data && subTab === "incidents" && (
        <div className="space-y-4">
          <form onSubmit={createIncident} className="card p-4 grid md:grid-cols-4 gap-3 text-xs">
            <select value={incForm.serviceKey} onChange={(e) => setIncForm({ ...incForm, serviceKey: e.target.value })} className="input-glass">
              {(data.providers || []).map((p: any) => <option key={p.serviceKey} value={p.serviceKey}>{p.providerName}</option>)}
            </select>
            <input required value={incForm.title} onChange={(e) => setIncForm({ ...incForm, title: e.target.value })} placeholder="Incident title…" className="input-glass" />
            <select value={incForm.severity} onChange={(e) => setIncForm({ ...incForm, severity: e.target.value })} className="input-glass">
              {["LOW", "MEDIUM", "HIGH", "CRITICAL"].map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <button type="submit" className="btn-blue text-xs py-2 px-4 inline-flex items-center justify-center gap-1"><AlertCircle size={13} /> Log Incident</button>
            <input required value={incForm.impactSummary} onChange={(e) => setIncForm({ ...incForm, impactSummary: e.target.value })} placeholder="Customer / API impact summary…" className="input-glass md:col-span-4" />
          </form>
          {(data.incidents || []).length === 0 ? <V6EmptyState message="No integration incidents recorded." /> : data.incidents.map((inc: any) => (
            <div key={inc.id} className="card p-4 flex flex-wrap justify-between gap-2 text-xs">
              <div>
                <p className="font-bold flex items-center gap-2">{inc.serviceKey} — {inc.title} <V6StatusChip label={inc.status} tone={toneForStatus(inc.status)} /></p>
                <p className="text-gray-600">{inc.impactSummary}</p>
              </div>
              {inc.status !== "RESOLVED" && <button type="button" onClick={() => resolveIncident(inc.id)} className="tab-glass text-xs">Resolve</button>}
            </div>
          ))}
        </div>
      )}

      {data && subTab === "changes" && (
        <div className="space-y-4">
          <form onSubmit={submitConfigChange} className="card p-4 grid md:grid-cols-4 gap-3 text-xs">
            <select value={cfgForm.serviceKey} onChange={(e) => setCfgForm({ ...cfgForm, serviceKey: e.target.value })} className="input-glass">
              {(data.providers || []).map((p: any) => <option key={p.serviceKey} value={p.serviceKey}>{p.providerName}</option>)}
            </select>
            <input required value={cfgForm.title} onChange={(e) => setCfgForm({ ...cfgForm, title: e.target.value })} placeholder="Change request title" className="input-glass" />
            <input value={cfgForm.operationalOwner} onChange={(e) => setCfgForm({ ...cfgForm, operationalOwner: e.target.value })} placeholder="Operational owner (optional)" className="input-glass" />
            <input type="number" step="0.1" value={cfgForm.slaTargetPct} onChange={(e) => setCfgForm({ ...cfgForm, slaTargetPct: e.target.value })} placeholder="SLA % target (optional)" className="input-glass" />
            <input required value={cfgForm.description} onChange={(e) => setCfgForm({ ...cfgForm, description: e.target.value })} placeholder="Configuration change rationale & rollback impact…" className="input-glass md:col-span-3" />
            <button type="submit" className="btn-blue text-xs py-2 px-4">Request Config Approval</button>
          </form>
          {(data.configApprovals || []).length === 0 ? <V6EmptyState message="No pending configuration change approvals." /> : data.configApprovals.map((c: any) => (
            <div key={c.id} className="card p-4 flex flex-wrap justify-between gap-2 text-xs">
              <div>
                <p className="font-bold">{c.serviceKey} · {c.title}</p>
                <p className="text-gray-500">{c.description}</p>
              </div>
              <V6StatusChip label={c.status} tone={toneForStatus(c.status)} />
            </div>
          ))}
        </div>
      )}

      {data && subTab === "devApps" && (
        <div className="space-y-3">
          {devApps.length === 0 ? (
            <V6EmptyState message="No SP-API Developer Apps submitted yet." />
          ) : (
            devApps.map((app: any) => (
              <div key={app.id} className="card p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <p className="font-bold">{app.appName} · {app.organizationName} ({app.appType})</p>
                  <p className="text-gray-500">
                    Client ID: <span className="font-mono">{app.clientId}</span> · Env: {app.environment} · Scopes: {(app.scopes || []).join(", ")}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <V6StatusChip label={app.reviewStatus} tone={toneForStatus(app.reviewStatus)} />
                  <button type="button" onClick={() => reviewDevApp(app.id, "APPROVED")} className="btn-primary px-2.5 py-1 text-[11px]">Approve Prod</button>
                  <button type="button" onClick={() => reviewDevApp(app.id, "REJECTED")} className="tab-glass px-2.5 py-1 text-[11px]">Reject</button>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </V6PanelShell>
  );
}
