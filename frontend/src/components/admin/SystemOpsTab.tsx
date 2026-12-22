import { useEffect, useState } from "react";
import { Activity, AlertTriangle, CheckCircle2, RefreshCw, Shield, Wrench } from "lucide-react";
import { api } from "../../api/client";

interface AuditLogEntry {
  id: string;
  timestamp: string;
  action: string;
  severity: "INFO" | "WARNING" | "CRITICAL";
  actorEmail?: string;
  actorRole?: string;
  resource?: string;
  status: "SUCCESS" | "FAILURE";
  details?: Record<string, unknown>;
}

interface MaintenanceStatus {
  active: boolean;
  message?: string;
  estimatedEnd?: string;
  updatedAt?: string;
}

interface QueueMetrics {
  depth?: number;
  active?: number;
  completed?: number;
  failed?: number;
  [key: string]: unknown;
}

export default function SystemOpsTab() {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [totalLogs, setTotalLogs] = useState(0);
  const [severity, setSeverity] = useState<string>("");
  const [actionFilter, setActionFilter] = useState<string>("");
  const [maintenance, setMaintenance] = useState<MaintenanceStatus>({ active: false });
  const [messageInput, setMessageInput] = useState("Scheduled BharathMart platform maintenance in progress.");
  const [estimatedEndInput, setEstimatedEndInput] = useState("");
  const [queueMetrics, setQueueMetrics] = useState<QueueMetrics | null>(null);
  const [sreData, setSreData] = useState<any>(null);
  const [launchData, setLaunchData] = useState<any>(null);
  const [dbHealth, setDbHealth] = useState<any>(null);
  const [dbStats, setDbStats] = useState<any>(null);
  const [busy, setBusy] = useState(false);

  async function loadAll() {
    setBusy(true);
    try {
      const [logsRes, maintRes, qRes, sreRes, launchRes, dbHealthRes, dbStatsRes] = await Promise.allSettled([
        api.get("/admin/audit-logs", {
          params: {
            severity: severity || undefined,
            action: actionFilter || undefined,
            limit: 60,
          },
        }),
        api.get("/admin/system/maintenance"),
        api.get("/admin/queue-metrics"),
        api.get("/admin/v3/sre/overview"),
        api.get("/admin/v3/launch-assurance"),
        api.get("/database/health"),
        api.get("/database/stats"),
      ]);
      if (logsRes.status === "fulfilled") {
        setLogs(logsRes.value.data.logs || []);
        setTotalLogs(logsRes.value.data.total || 0);
      }
      if (maintRes.status === "fulfilled" && maintRes.value.data?.maintenance) {
        const m = maintRes.value.data.maintenance;
        setMaintenance(m);
        if (m.message) setMessageInput(m.message);
        if (m.estimatedEnd) setEstimatedEndInput(m.estimatedEnd);
      }
      if (qRes.status === "fulfilled") {
        setQueueMetrics(qRes.value.data || null);
      }
      if (sreRes.status === "fulfilled") {
        setSreData(sreRes.value.data || null);
      }
      if (launchRes.status === "fulfilled") {
        setLaunchData(launchRes.value.data || null);
      }
      if (dbHealthRes.status === "fulfilled") {
        setDbHealth(dbHealthRes.value.data || null);
      }
      if (dbStatsRes.status === "fulfilled") {
        setDbStats(dbStatsRes.value.data || null);
      }
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [severity, actionFilter]);

  async function toggleMaintenance(nextActive: boolean) {
    setBusy(true);
    try {
      const res = await api.post("/admin/system/maintenance", {
        active: nextActive,
        message: messageInput.trim() || undefined,
        estimatedEnd: estimatedEndInput.trim() || undefined,
      });
      setMaintenance(res.data.maintenance);
      await loadAll();
    } catch (err: any) {
      alert(err?.response?.data?.error || "Failed to toggle maintenance mode");
    } finally {
      setBusy(false);
    }
  }

  async function runSreAction(endpoint: string) {
    setBusy(true);
    try {
      await api.post(endpoint);
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  async function ackOrResolveSre(id: string, status: "ACKNOWLEDGED" | "RESOLVED") {
    const note = status === "RESOLVED" ? prompt("Root cause & resolution summary:") || "Verified resolved" : "Acknowledged by SRE";
    await api.patch(`/admin/v3/sre/incidents/${id}`, { status, ...(status === "RESOLVED" ? { rootCauseSummary: note } : { note }) });
    await loadAll();
  }

  return (
    <div className="space-y-6">
      <div className="grid lg:grid-cols-2 gap-6">
        {/* Platform Maintenance Gate */}
        <div className="card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Wrench size={18} className="text-brand-blue" />
              <h3 className="font-semibold text-sm">Platform Maintenance Gate</h3>
            </div>
            <span
              className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                maintenance.active
                  ? "bg-brand-red/15 text-brand-red"
                  : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
              }`}
            >
              {maintenance.active ? "MAINTENANCE ACTIVE" : "LIVE ONLINE"}
            </span>
          </div>

          <p className="text-xs text-gray-500 dark:text-dark-textMuted">
            When enabled, customer checkout and write traffic receive HTTP 503 with the notice below while admin operations stay accessible.
          </p>

          <div className="space-y-2.5">
            <input
              value={messageInput}
              onChange={(e) => setMessageInput(e.target.value)}
              placeholder="Maintenance banner message"
              className="input-glass text-xs w-full"
            />
            <input
              value={estimatedEndInput}
              onChange={(e) => setEstimatedEndInput(e.target.value)}
              placeholder="Estimated resume time (optional, e.g. 02:30 AM IST)"
              className="input-glass text-xs w-full"
            />
            <div className="flex gap-2">
              <button
                onClick={() => toggleMaintenance(!maintenance.active)}
                disabled={busy}
                className={`text-xs font-bold px-4 py-2 rounded-xl text-white transition disabled:opacity-50 ${
                  maintenance.active ? "bg-emerald-600 hover:bg-emerald-500" : "bg-brand-red hover:opacity-90"
                }`}
              >
                {maintenance.active ? "Disable Maintenance Mode" : "Enable Maintenance Mode"}
              </button>
              <button onClick={loadAll} disabled={busy} className="tab-glass text-xs flex items-center gap-1">
                <RefreshCw size={12} className={busy ? "animate-spin" : ""} /> Refresh
              </button>
            </div>
          </div>
        </div>

        {/* High-Load Queue Metrics */}
        <div className="card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Activity size={18} className="text-brand-purple" />
              <h3 className="font-semibold text-sm">Background Job &amp; Queue Telemetry</h3>
            </div>
            <span className="text-[11px] text-gray-400">Live runtime metrics</span>
          </div>

          {!queueMetrics ? (
            <p className="text-xs text-gray-400 py-4">Queue telemetry unavailable.</p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {Object.entries(queueMetrics).map(([k, v]) => (
                <div key={k} className="p-3 rounded-xl bg-gray-50 dark:bg-dark-surface border border-gray-100 dark:border-dark-border">
                  <p className="text-[10px] uppercase tracking-wider text-gray-400 font-semibold">{k}</p>
                  <p className="text-base font-bold mt-1 font-mono">{String(v ?? 0)}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Security & Compliance Audit Logs */}
      <div className="card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Shield size={18} className="text-emerald-600" />
            <div>
              <h3 className="font-semibold text-sm">Security &amp; Financial Audit Trail ({totalLogs})</h3>
              <p className="text-xs text-gray-500 dark:text-dark-textMuted">
                Immutable trace of admin role changes, bans, maintenance switches, refunds, and seller payouts
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <select
              value={severity}
              onChange={(e) => setSeverity(e.target.value)}
              className="input-glass text-xs py-1.5 px-2.5"
            >
              <option value="">All severities</option>
              <option value="INFO">INFO</option>
              <option value="WARNING">WARNING</option>
              <option value="CRITICAL">CRITICAL</option>
            </select>
            <select
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="input-glass text-xs py-1.5 px-2.5"
            >
              <option value="">All actions</option>
              <option value="ADMIN_ACTION">ADMIN_ACTION</option>
              <option value="ROLE_CHANGED">ROLE_CHANGED</option>
              <option value="USER_SUSPENDED">USER_SUSPENDED</option>
              <option value="SELLER_PAYOUT_PROCESSED">SELLER_PAYOUT_PROCESSED</option>
              <option value="PAYMENT_PROCESSED">PAYMENT_PROCESSED</option>
              <option value="REFUND_ISSUED">REFUND_ISSUED</option>
              <option value="MAINTENANCE_TOGGLED">MAINTENANCE_TOGGLED</option>
              <option value="CONFIG_CHANGED">CONFIG_CHANGED</option>
              <option value="SECURITY_ALERT">SECURITY_ALERT</option>
            </select>
          </div>
        </div>

        <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
          {logs.length === 0 ? (
            <p className="text-xs text-gray-400 py-8 text-center">No audit events match this filter yet.</p>
          ) : (
            logs.map((log) => (
              <div
                key={log.id}
                className="p-3 rounded-xl border border-gray-100 dark:border-dark-border flex items-start justify-between gap-3 text-xs"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    {log.status === "SUCCESS" ? (
                      <CheckCircle2 size={13} className="text-emerald-600 shrink-0" />
                    ) : (
                      <AlertTriangle size={13} className="text-brand-red shrink-0" />
                    )}
                    <span className="font-mono font-bold text-[11px]">{log.action}</span>
                    <span
                      className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                        log.severity === "CRITICAL"
                          ? "bg-brand-red/15 text-brand-red"
                          : log.severity === "WARNING"
                          ? "bg-amber-500/15 text-amber-600"
                          : "bg-blue-500/10 text-blue-600"
                      }`}
                    >
                      {log.severity}
                    </span>
                    {log.resource && <span className="text-gray-500 truncate">{log.resource}</span>}
                  </div>
                  <p className="text-[11px] text-gray-500 dark:text-dark-textMuted">
                    {log.actorEmail || log.actorRole || "System"} · {new Date(log.timestamp).toLocaleString("en-IN")}
                  </p>
                </div>
                {log.details && (
                  <span className="text-[10px] font-mono text-gray-400 max-w-xs truncate shrink-0">
                    {JSON.stringify(log.details)}
                  </span>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Live Database Engine & Table Metrics */}
      {(dbHealth || dbStats) && (
        <div className="card p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-semibold text-sm">PostgreSQL Database &amp; Cache Telemetry</h3>
              <p className="text-[11px] text-gray-500">
                Engine: {dbHealth?.engine || "PostgreSQL"} · Ping Latency: {dbHealth?.pingLatencyMs ?? "-"}ms · Checked: {dbHealth?.timestamp ? new Date(dbHealth.timestamp).toLocaleTimeString("en-IN") : "-"}
              </p>
            </div>
            <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${dbHealth?.status === "HEALTHY" ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-800"}`}>
              {dbHealth?.status || "ONLINE"}
            </span>
          </div>
          {dbStats && typeof dbStats === "object" && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              {Object.entries(dbStats)
                .filter(([, val]) => typeof val === "number" || typeof val === "string" || typeof val === "boolean")
                .slice(0, 8)
                .map(([k, val]) => (
                  <div key={k} className="p-2.5 rounded-xl bg-gray-50 dark:bg-dark-surface border border-gray-100 dark:border-dark-border">
                    <p className="text-[10px] uppercase text-gray-400 font-semibold truncate">{k}</p>
                    <p className="font-mono font-bold mt-0.5">{String(val)}</p>
                  </div>
                ))}
            </div>
          )}
        </div>
      )}

      {/* V7 Module 1: SRE SLOs, Synthetic Journeys, Capacity & Incidents */}
      {sreData && (
        <div className="card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-semibold text-sm flex items-center gap-2"><Activity size={16} className="text-brand-blue" /> SRE, SLO Error Budgets &amp; Synthetics</h3>
              <p className="text-[11px] text-gray-500">
                P50: {sreData.http?.window5m?.p50LatencyMs ?? 0}ms · P95: {sreData.http?.window5m?.p95LatencyMs ?? 0}ms · P99: {sreData.http?.window5m?.p99LatencyMs ?? 0}ms · RPM: {sreData.http?.window5m?.requestsPerMin ?? 0} · MTTA: {sreData.metrics?.avgMttaSec ?? "-"}s · MTTR: {sreData.metrics?.avgMttrSec ?? "-"}s
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy} onClick={() => runSreAction("/admin/v3/sre/slos/evaluate")} className="tab-glass text-xs">Evaluate SLOs</button>
              <button type="button" disabled={busy} onClick={() => runSreAction("/admin/v3/sre/synthetics/run")} className="tab-glass text-xs">Run Non-Financial Synthetics</button>
              <button type="button" disabled={busy} onClick={() => runSreAction("/admin/v3/sre/capacity/capture")} className="tab-glass text-xs">Capture Capacity</button>
            </div>
          </div>

          <div className="grid sm:grid-cols-3 gap-2.5 text-xs">
            {(sreData.slos || []).map((s: any) => {
              const latest = (sreData.latestSnapshots || []).find((snap: any) => snap.sloKey === s.sloKey);
              return (
                <div key={s.id} className="p-3 rounded-xl border border-gray-100 dark:border-dark-border">
                  <p className="font-bold">{s.name}</p>
                  <p className="text-[11px] text-gray-500">Target: {s.targetPct}% {s.targetMs ? `(<= ${s.targetMs}ms)` : ""}</p>
                  {latest && (
                    <p className="text-[11px] text-emerald-600 font-semibold mt-1">
                      Observed: {latest.observedPct}% · Budget Remaining: {latest.budgetRemainingPct}%
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          {(sreData.syntheticRuns || []).length > 0 && (
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
              {sreData.syntheticRuns.slice(0, 4).map((run: any) => (
                <div key={run.id} className="p-2.5 rounded-lg bg-gray-50 dark:bg-dark-surface flex justify-between items-center">
                  <span className="truncate">{run.journeyName}</span>
                  <span className={`font-bold text-[10px] px-1.5 py-0.5 rounded ${run.status === "PASSED" ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-700"}`}>{run.status} ({run.latencyMs}ms)</span>
                </div>
              ))}
            </div>
          )}

          {(sreData.capacitySnapshots || []).length > 0 && (
            <div className="p-3 rounded-xl bg-blue-50/60 border border-blue-200 text-xs">
              <strong>Latest Capacity Check:</strong> DB Conns {sreData.capacitySnapshots[0].dbConnectionsActive}/{sreData.capacitySnapshots[0].dbConnectionsMax} · DB Size {sreData.capacitySnapshots[0].dbSizeMb} MB · Queue {sreData.capacitySnapshots[0].queueDepth} — {sreData.capacitySnapshots[0].recommendation}
            </div>
          )}

          {(sreData.incidents || []).length > 0 && (
            <div className="space-y-1.5 text-xs">
              <h4 className="font-semibold text-[11px] uppercase text-gray-500">SRE Incidents ({sreData.incidents.length})</h4>
              {sreData.incidents.slice(0, 6).map((inc: any) => (
                <div key={inc.id} className="p-2.5 rounded border flex flex-wrap justify-between items-center gap-2">
                  <span><strong className="font-mono">{inc.incidentNumber}</strong> [{inc.severity}] {inc.title} · <em>{inc.status}</em></span>
                  <div className="flex gap-1.5">
                    {inc.status === "OPEN" && <button type="button" onClick={() => ackOrResolveSre(inc.id, "ACKNOWLEDGED")} className="tab-glass text-[10px]">Acknowledge</button>}
                    {inc.status !== "RESOLVED" && inc.status !== "POSTMORTEM_COMPLETE" && <button type="button" onClick={() => ackOrResolveSre(inc.id, "RESOLVED")} className="btn-blue text-[10px] px-2 py-0.5">Resolve + RCA</button>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* V7 Module 10: Final Commercial Launch Assurance Checklist */}
      {launchData && (
        <div className="card p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold text-sm">Launch Assurance Checklist</h3>
            <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-amber-100 text-amber-800">{launchData.classification}</span>
          </div>
          <div className="grid md:grid-cols-2 gap-2 text-xs">
            {(launchData.checks || []).map((c: any) => (
              <div key={c.key} className="p-2.5 rounded border flex items-center justify-between gap-2">
                <div>
                  <p className="font-semibold">{c.label}</p>
                  <p className="text-[11px] text-gray-500">{c.detail}</p>
                </div>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded shrink-0 ${c.stage === "DEV_AND_STAGING_VERIFIED" || c.stage === "PRODUCTION_CONFIGURED" ? "bg-emerald-100 text-emerald-700" : c.stage === "PENDING_RUN" ? "bg-amber-100 text-amber-800" : "bg-red-100 text-red-700"}`}>
                  {c.stage}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
