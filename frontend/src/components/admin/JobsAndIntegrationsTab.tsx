import { useEffect, useState } from "react";
import { Activity, Cpu, Play, RefreshCw, RotateCcw, Server } from "lucide-react";
import { api } from "../../api/client";
import { Pill, StatusBadge, TextAction } from "./shared";

export default function JobsAndIntegrationsTab() {
  const [subTab, setSubTab] = useState<"jobs" | "integrations" | "observability">("jobs");
  const [jobsData, setJobsData] = useState<any>(null);
  const [outboxData, setOutboxData] = useState<any>(null);
  const [integrations, setIntegrations] = useState<any[]>([]);
  const [obs, setObs] = useState<any>(null);
  const [busy, setBusy] = useState(false);

  async function loadAll() {
    setBusy(true);
    try {
      const [jRes, oRes, iRes, obRes] = await Promise.all([
        api.get("/admin/v3/jobs"),
        api.get("/admin/v3/outbox"),
        api.get("/admin/v3/integrations"),
        api.get("/admin/v3/observability"),
      ]);
      setJobsData(jRes.data);
      setOutboxData(oRes.data);
      setIntegrations(iRes.data?.integrations || []);
      setObs(obRes.data);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    loadAll().catch(() => undefined);
  }, []);

  async function replayDlq(id: string) {
    await api.post(`/admin/v3/jobs/${id}/replay`);
    await loadAll();
  }

  async function drainJobs() {
    await api.post("/admin/v3/jobs/drain");
    await loadAll();
  }

  async function dispatchOutbox() {
    await api.post("/admin/v3/outbox/dispatch");
    await loadAll();
  }

  async function probeAll() {
    setBusy(true);
    try {
      const res = await api.post("/admin/v3/integrations/probe-all");
      setIntegrations(res.data?.integrations || []);
    } finally {
      setBusy(false);
    }
  }

  async function probeOne(key: string) {
    await api.post(`/admin/v3/integrations/${key}/probe`);
    await loadAll();
  }

  async function evaluateObs() {
    await api.post("/admin/v3/observability/evaluate");
    await loadAll();
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <button onClick={() => setSubTab("jobs")} className={subTab === "jobs" ? "tab-glass-active" : "tab-glass"}>
            Jobs &amp; Outbox
          </button>
          <button onClick={() => setSubTab("integrations")} className={subTab === "integrations" ? "tab-glass-active" : "tab-glass"}>
            Integration Health
          </button>
          <button onClick={() => setSubTab("observability")} className={subTab === "observability" ? "tab-glass-active" : "tab-glass"}>
            Observability &amp; Alerts
          </button>
        </div>
        <Pill variant="outline" disabled={busy} onClick={loadAll}>
          <RefreshCw size={14} className={`inline mr-1 ${busy ? "animate-spin" : ""}`} /> Refresh
        </Pill>
      </div>

      {subTab === "jobs" && jobsData && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="card p-3"><p className="text-xs text-gray-500">Pending Jobs</p><p className="text-xl font-bold">{jobsData.queued}</p></div>
            <div className="card p-3"><p className="text-xs text-gray-500">Running</p><p className="text-xl font-bold">{jobsData.active}</p></div>
            <div className="card p-3"><p className="text-xs text-gray-500">Completed</p><p className="text-xl font-bold text-emerald-600">{jobsData.completed}</p></div>
            <div className="card p-3"><p className="text-xs text-gray-500">Unreplayed DLQ</p><p className="text-xl font-bold text-red-600">{jobsData.deadLetterCount}</p></div>
          </div>

          <div className="card p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-gray-600">
              Transactional Outbox — Pending: <strong>{outboxData?.counts?.pending ?? 0}</strong> · Failed: <strong>{outboxData?.counts?.failed ?? 0}</strong> · Dispatched: <strong>{outboxData?.counts?.dispatched ?? 0}</strong>
            </div>
            <div className="flex gap-2">
              <Pill variant="outline" onClick={dispatchOutbox}><Play size={12} className="inline mr-1" /> Dispatch Outbox</Pill>
              <Pill variant="primary" onClick={drainJobs}><Cpu size={12} className="inline mr-1" /> Run Worker Drain</Pill>
            </div>
          </div>

          <div className="card p-4 space-y-2">
            <h3 className="font-semibold text-sm">Dead-Letter Queue (Safe Replay)</h3>
            {jobsData.deadLetters?.length === 0 ? (
              <p className="text-xs text-gray-400">No failed jobs in dead-letter queue.</p>
            ) : (
              jobsData.deadLetters.map((d: any) => (
                <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 text-xs border-b border-gray-100 dark:border-dark-border pb-2">
                  <div>
                    <span className="font-mono font-semibold">{d.jobType}</span> · Attempts: {d.attempts}
                    <p className="text-red-600">{d.errorMessage}</p>
                  </div>
                  {d.replayedAt ? (
                    <StatusBadge label="REPLAYED" className="bg-green-100 text-green-700" />
                  ) : (
                    <TextAction variant="outline" onClick={() => replayDlq(d.id)}>
                      <RotateCcw size={12} className="inline mr-1" /> Replay Safely
                    </TextAction>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {subTab === "integrations" && (
        <div className="space-y-4">
          <div className="flex justify-between items-center">
            <p className="text-xs text-gray-500">Live active connectivity probes (credentials never exposed).</p>
            <Pill variant="primary" disabled={busy} onClick={probeAll}>Probe All Integrations</Pill>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {integrations.map((intg) => (
              <div key={intg.serviceKey} className="card p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Server size={15} className="text-brand-blue" />
                    <span className="font-semibold text-sm">{intg.serviceName}</span>
                  </div>
                  <StatusBadge
                    label={intg.status}
                    className={
                      intg.status === "HEALTHY"
                        ? "bg-green-100 text-green-700"
                        : intg.status === "DOWN"
                        ? "bg-red-100 text-red-700"
                        : intg.status === "DEGRADED"
                        ? "bg-amber-100 text-amber-800"
                        : "bg-gray-100 text-gray-600"
                    }
                  />
                </div>
                <p className="text-xs text-gray-500">
                  Category: {intg.category} · Configured: {intg.configured ? "Yes" : "No"} · Latency: {intg.latencyMs != null ? `${intg.latencyMs}ms` : "N/A"} · Error Rate: {intg.errorRate}%
                </p>
                {intg.lastError && <p className="text-[11px] text-amber-700 dark:text-amber-400">{intg.lastError}</p>}
                <TextAction variant="outline" onClick={() => probeOne(intg.serviceKey)}>Re-Probe</TextAction>
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === "observability" && obs && (
        <div className="space-y-4">
          <div className="flex justify-between items-center">
            <div className="text-xs text-gray-500 flex items-center gap-2">
              <Activity size={14} className="text-brand-blue" />
              5m Window: {obs.http?.window5m?.count ?? 0} reqs · P95: {obs.http?.window5m?.p95LatencyMs ?? 0}ms · Error Rate: {obs.http?.window5m?.errorRatePct ?? 0}%
            </div>
            <Pill variant="primary" onClick={evaluateObs}>Evaluate Self-Monitoring Rules</Pill>
          </div>
          <div className="card p-4 space-y-2">
            <h3 className="font-semibold text-sm">Distributed Cron Leases</h3>
            {obs.cronLeases?.map((c: any) => (
              <div key={c.jobName} className="flex justify-between text-xs border-b border-gray-100 dark:border-dark-border pb-1">
                <span className="font-mono">{c.jobName}</span>
                <span>Locked by {c.lockedBy} · Status: <strong>{c.lastStatus || "IDLE"}</strong></span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
