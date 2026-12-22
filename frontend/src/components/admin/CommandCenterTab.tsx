import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Download, RefreshCw, Search, ShieldAlert, UserPlus } from "lucide-react";
import { api } from "../../api/client";
import { Pill, StatusBadge, TextAction } from "./shared";

interface OpsAlertActivity {
  id: string;
  actorName?: string | null;
  action: string;
  note?: string | null;
  createdAt: string;
}

interface OpsAlert {
  id: string;
  category: string;
  severity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  title: string;
  description: string;
  entityType?: string | null;
  entityId?: string | null;
  drillDownPath?: string | null;
  recommendedAction?: string | null;
  status: "OPEN" | "ACKNOWLEDGED" | "IN_PROGRESS" | "RESOLVED" | "DISMISSED";
  assignedToId?: string | null;
  assignedToName?: string | null;
  resolutionNote?: string | null;
  createdAt: string;
  activities: OpsAlertActivity[];
}

interface CommandCenterSnapshot {
  generatedAt: string;
  metrics: {
    totalOrders: number;
    ordersAwaitingProcessing: number;
    failedOrders: number;
    paymentFailures: number;
    pendingRefunds: number;
    pendingSettlements: number;
    delayedShipments: number;
    openDisputes: number;
    pendingSellerVerification: number;
    pendingProductApprovals: number;
    unansweredRfqs: number;
    failedBackgroundJobs: number;
    integrationOutages: number;
    databaseHealth: { status: string; latencyMs: number };
    aiServiceHealth: { total: number; healthy: number; status: string };
    notificationDeliveryFailures: number;
    criticalSecurityAlerts: number;
    activeReleasesCount?: number;
    openSecurityIncidentsCount?: number;
    complianceDeadlinesCount?: number;
    warehouseExceptionsCount?: number;
    purchaseApprovalBacklogCount?: number;
    financialDiscrepanciesCount?: number;
    supportSlaBreachesCount?: number;
  };
  roleView?: string;
  exceptionQueue: OpsAlert[];
}

const severityStyles: Record<string, string> = {
  CRITICAL: "bg-red-100 text-red-700 border-red-200",
  HIGH: "bg-orange-100 text-orange-700 border-orange-200",
  MEDIUM: "bg-yellow-100 text-yellow-800 border-yellow-200",
  LOW: "bg-blue-100 text-blue-700 border-blue-200",
};

const statusStyles: Record<string, string> = {
  OPEN: "bg-red-50 text-red-700 border-red-200",
  ACKNOWLEDGED: "bg-amber-50 text-amber-700 border-amber-200",
  IN_PROGRESS: "bg-blue-50 text-blue-700 border-blue-200",
  RESOLVED: "bg-green-50 text-green-700 border-green-200",
  DISMISSED: "bg-gray-100 text-gray-600 border-gray-200",
};

export default function CommandCenterTab({ onNavigateTab }: { onNavigateTab?: (tabKey: string) => void }) {
  const [data, setData] = useState<CommandCenterSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [q, setQ] = useState("");
  const [severity, setSeverity] = useState("ALL");
  const [status, setStatus] = useState("ALL");
  const [category, setCategory] = useState("ALL");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [activeAlertId, setActiveAlertId] = useState<string | null>(null);
  const [resolutionNote, setResolutionNote] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const [staffUsers, setStaffUsers] = useState<Array<{ id: string; name: string; email: string }>>([]);
  const [errorMsg, setErrorMsg] = useState("");

  async function load(sync = false) {
    setLoading(true);
    setErrorMsg("");
    try {
      const res = await api.get<CommandCenterSnapshot>("/admin/v3/command-center", {
        params: {
          sync: sync ? "1" : undefined,
          q: q.trim() || undefined,
          severity: severity !== "ALL" ? severity : undefined,
          status: status !== "ALL" ? status : undefined,
          category: category !== "ALL" ? category : undefined,
          from: fromDate || undefined,
          to: toDate || undefined,
        },
      });
      setData(res.data);
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || "Failed to load command center snapshot.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load(true);
    api
      .get("/admin/v3/team/employees")
      .then((res) => setStaffUsers(res.data?.staffUsers || []))
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleSync() {
    setSyncing(true);
    try {
      await load(true);
    } finally {
      setSyncing(false);
    }
  }

  async function acknowledge(id: string) {
    await api.patch(`/admin/v3/command-center/alerts/${id}/acknowledge`, {});
    await load(false);
  }

  async function assign(id: string) {
    if (!assigneeId) return;
    await api.patch(`/admin/v3/command-center/alerts/${id}/assign`, { assignedToId: assigneeId });
    setAssigneeId("");
    await load(false);
  }

  async function resolve(id: string, nextStatus: "RESOLVED" | "DISMISSED") {
    if (resolutionNote.trim().length < 3) return;
    await api.patch(`/admin/v3/command-center/alerts/${id}/resolve`, {
      status: nextStatus,
      resolutionNote: resolutionNote.trim(),
    });
    setResolutionNote("");
    setActiveAlertId(null);
    await load(false);
  }

  async function exportCsv() {
    const res = await api.get("/admin/v3/command-center/export", {
      params: { severity, status, category, q },
      responseType: "blob",
    });
    const url = window.URL.createObjectURL(new Blob([res.data], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "BharathMart_Command_Center_Alerts.csv";
    a.click();
    window.URL.revokeObjectURL(url);
  }

  function handleDrillDown(path?: string | null) {
    if (!path || !onNavigateTab) return;
    const match = path.match(/tab=([a-zA-Z0-9_]+)/);
    if (match) onNavigateTab(match[1]);
  }

  const m = data?.metrics;

  const metricTiles = m
    ? [
        { label: "Total Orders", value: m.totalOrders, tab: "orders" },
        { label: "Awaiting Processing", value: m.ordersAwaitingProcessing, tab: "orders" },
        { label: "Failed Orders", value: m.failedOrders, tab: "orders", warn: m.failedOrders > 0 },
        { label: "Payment Failures", value: m.paymentFailures, tab: "reconciliation", warn: m.paymentFailures > 0 },
        { label: "Pending Refunds", value: m.pendingRefunds, tab: "returns", warn: m.pendingRefunds > 0 },
        { label: "Pending Settlements", value: m.pendingSettlements, tab: "financeSummary", warn: m.pendingSettlements > 0 },
        { label: "Delayed Shipments", value: m.delayedShipments, tab: "orders", warn: m.delayedShipments > 0 },
        { label: "Open Disputes", value: m.openDisputes, tab: "disputes", warn: m.openDisputes > 0 },
        { label: "Pending Seller KYC", value: m.pendingSellerVerification, tab: "sellers" },
        { label: "Pending Products", value: m.pendingProductApprovals, tab: "products" },
        { label: "Unanswered RFQs", value: m.unansweredRfqs, tab: "governance" },
        { label: "Failed Jobs (DLQ)", value: m.failedBackgroundJobs, tab: "jobsIntegrations", warn: m.failedBackgroundJobs > 0 },
        { label: "Integration Outages", value: m.integrationOutages, tab: "jobsIntegrations", warn: m.integrationOutages > 0 },
        { label: "DB Health", value: `${m.databaseHealth.status} (${m.databaseHealth.latencyMs}ms)`, tab: "jobsIntegrations", warn: m.databaseHealth.status !== "HEALTHY" },
        { label: "AI Services", value: `${m.aiServiceHealth.healthy}/${m.aiServiceHealth.total} (${m.aiServiceHealth.status})`, tab: "jobsIntegrations" },
        { label: "Notification Failures", value: m.notificationDeliveryFailures, tab: "jobsIntegrations", warn: m.notificationDeliveryFailures > 0 },
        { label: "Critical Security Alerts", value: m.criticalSecurityAlerts, tab: "securityRiskV6", warn: m.criticalSecurityAlerts > 0 },
        { label: "Active Releases", value: m.activeReleasesCount ?? 0, tab: "devopsV6" },
        { label: "Security Incidents", value: m.openSecurityIncidentsCount ?? 0, tab: "securityRiskV6", warn: (m.openSecurityIncidentsCount ?? 0) > 0 },
        { label: "Compliance Deadlines", value: m.complianceDeadlinesCount ?? 0, tab: "complianceV6", warn: (m.complianceDeadlinesCount ?? 0) > 0 },
        { label: "Warehouse Exceptions", value: m.warehouseExceptionsCount ?? 0, tab: "logisticsV6", warn: (m.warehouseExceptionsCount ?? 0) > 0 },
        { label: "B2B Approval Backlog", value: m.purchaseApprovalBacklogCount ?? 0, tab: "procurementV6" },
        { label: "Finance Discrepancies", value: m.financialDiscrepanciesCount ?? 0, tab: "reconciliation", warn: (m.financialDiscrepanciesCount ?? 0) > 0 },
        { label: "Support SLA Breaches", value: m.supportSlaBreachesCount ?? 0, tab: "supportTickets", warn: (m.supportSlaBreachesCount ?? 0) > 0 },
      ]
    : [];

  const criticalTiles = metricTiles.filter((t) => t.warn);
  const routineTiles = metricTiles.filter((t) => !t.warn);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <ShieldAlert size={20} className="text-brand-blue" />
            Marketplace Command Center &amp; Exception Queue
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Active critical alerts prioritized above platform health telemetry.
          </p>
        </div>
        <div className="flex gap-2">
          <Pill variant="outline" onClick={exportCsv}>
            <Download size={14} className="inline mr-1" /> Export CSV
          </Pill>
          <Pill variant="primary" disabled={syncing} onClick={handleSync}>
            <RefreshCw size={14} className={`inline mr-1 ${syncing ? "animate-spin" : ""}`} />
            {syncing ? "Syncing..." : "Scan & Sync Exceptions"}
          </Pill>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">{errorMsg}</div>
      )}

      {/* Priority Critical Alert Signals (distinct visual prominence) */}
      {criticalTiles.length > 0 && (
        <div className="rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50/70 dark:bg-red-950/30 p-4 space-y-2.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-red-700 dark:text-red-300">
            Immediate Attention Required ({criticalTiles.length})
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {criticalTiles.map((tile) => (
              <button
                key={tile.label}
                type="button"
                onClick={() => onNavigateTab?.(tile.tab)}
                className="rounded-lg bg-white dark:bg-slate-900 border border-red-300 dark:border-red-800 p-3 text-left hover:border-red-500 transition shadow-xs"
              >
                <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 truncate">{tile.label}</p>
                <p className="text-lg font-bold text-red-600 dark:text-red-400 mt-0.5 tabular-nums">{tile.value}</p>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Routine Platform Telemetry Grid */}
      {routineTiles.length > 0 && (
        <details className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4" open>
          <summary className="cursor-pointer text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 select-none">
            Live Platform Telemetry ({routineTiles.length} healthy signals)
          </summary>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 mt-3">
            {routineTiles.map((tile) => (
              <button
                key={tile.label}
                type="button"
                onClick={() => onNavigateTab?.(tile.tab)}
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-2.5 text-left hover:border-brand-blue/50 transition"
              >
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{tile.label}</p>
                <p className="text-sm font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums">{tile.value}</p>
              </button>
            ))}
          </div>
        </details>
      )}

      {/* Filters */}
      <div className="card p-4 flex flex-wrap gap-2 items-center">
        <div className="relative flex-1 min-w-[200px]">
          <Search size={14} className="absolute left-3 top-2.5 text-gray-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search alerts, order IDs, entities..."
            className="input-glass pl-8 text-sm w-full"
          />
        </div>
        <select value={severity} onChange={(e) => setSeverity(e.target.value)} className="input-glass text-xs">
          <option value="ALL">All Severities</option>
          <option value="CRITICAL">CRITICAL</option>
          <option value="HIGH">HIGH</option>
          <option value="MEDIUM">MEDIUM</option>
          <option value="LOW">LOW</option>
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value)} className="input-glass text-xs">
          <option value="ALL">All Statuses</option>
          <option value="OPEN">OPEN</option>
          <option value="ACKNOWLEDGED">ACKNOWLEDGED</option>
          <option value="IN_PROGRESS">IN_PROGRESS</option>
          <option value="RESOLVED">RESOLVED</option>
          <option value="DISMISSED">DISMISSED</option>
        </select>
        <select value={category} onChange={(e) => setCategory(e.target.value)} className="input-glass text-xs">
          <option value="ALL">All Categories</option>
          {["ORDER", "PAYMENT", "REFUND", "SHIPMENT", "DISPUTE", "JOB_FAILURE", "INTEGRATION", "DATABASE", "SECURITY", "INVENTORY", "RFQ", "RELEASE", "COMPLIANCE", "PROCUREMENT", "RECONCILIATION"].map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="input-glass text-xs" />
        <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="input-glass text-xs" />
        <Pill variant="primary" onClick={() => load(false)}>Apply</Pill>
      </div>

      {/* Actionable Exception Queue */}
      <div className="space-y-3">
        {loading && !data ? (
          <div className="card p-8 text-center text-sm text-gray-500">Loading operational exception queue...</div>
        ) : (data?.exceptionQueue?.length || 0) === 0 ? (
          <div className="card p-8 text-center text-sm text-emerald-600 flex flex-col items-center gap-2">
            <CheckCircle2 size={28} />
            No operational exceptions match your current filters.
          </div>
        ) : (
          data!.exceptionQueue.map((alert) => (
            <div key={alert.id} className="card p-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge label={alert.severity} className={severityStyles[alert.severity] || ""} />
                    <StatusBadge label={alert.status} className={statusStyles[alert.status] || ""} />
                    <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-gray-100 dark:bg-dark-border">{alert.category}</span>
                    {alert.assignedToName && (
                      <span className="text-xs text-brand-blue font-medium">Assigned: {alert.assignedToName}</span>
                    )}
                  </div>
                  <p className="font-semibold text-sm flex items-center gap-1.5">
                    <AlertTriangle size={14} className="text-amber-500 shrink-0" />
                    {alert.title}
                  </p>
                  <p className="text-xs text-gray-600 dark:text-dark-textMuted">{alert.description}</p>
                  {alert.recommendedAction && (
                    <p className="text-xs text-brand-blue dark:text-blue-300">Recommended Action: {alert.recommendedAction}</p>
                  )}
                  {alert.resolutionNote && (
                    <p className="text-xs text-emerald-700 dark:text-emerald-400">Resolution: {alert.resolutionNote}</p>
                  )}
                </div>
                <div className="flex flex-wrap gap-2 shrink-0">
                  {alert.drillDownPath && (
                    <TextAction variant="outline" onClick={() => handleDrillDown(alert.drillDownPath)}>
                      Open Workflow
                    </TextAction>
                  )}
                  {alert.status === "OPEN" && (
                    <TextAction variant="outline" onClick={() => acknowledge(alert.id)}>
                      Acknowledge
                    </TextAction>
                  )}
                  {alert.status !== "RESOLVED" && alert.status !== "DISMISSED" && (
                    <Pill
                      variant="primary"
                      onClick={() => setActiveAlertId(activeAlertId === alert.id ? null : alert.id)}
                    >
                      {activeAlertId === alert.id ? "Close" : "Manage / Resolve"}
                    </Pill>
                  )}
                </div>
              </div>

              {activeAlertId === alert.id && (
                <div className="pt-3 border-t border-gray-200/60 dark:border-dark-border space-y-3">
                  <div className="flex flex-wrap gap-2 items-center">
                    <select
                      value={assigneeId}
                      onChange={(e) => setAssigneeId(e.target.value)}
                      className="input-glass text-xs"
                    >
                      <option value="">Assign employee...</option>
                      {staffUsers.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name} ({u.email})
                        </option>
                      ))}
                    </select>
                    <Pill variant="outline" disabled={!assigneeId} onClick={() => assign(alert.id)}>
                      <UserPlus size={12} className="inline mr-1" /> Assign
                    </Pill>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <input
                      value={resolutionNote}
                      onChange={(e) => setResolutionNote(e.target.value)}
                      placeholder="Enter resolution or investigation notes (min 3 chars)..."
                      className="input-glass text-sm flex-1 min-w-[240px]"
                    />
                    <Pill variant="primary" disabled={resolutionNote.trim().length < 3} onClick={() => resolve(alert.id, "RESOLVED")}>
                      Mark Resolved
                    </Pill>
                    <Pill variant="outline" disabled={resolutionNote.trim().length < 3} onClick={() => resolve(alert.id, "DISMISSED")}>
                      Dismiss
                    </Pill>
                  </div>
                  {alert.activities?.length > 0 && (
                    <div className="text-xs text-gray-500 space-y-1">
                      <p className="font-semibold">Activity History:</p>
                      {alert.activities.map((act) => (
                        <div key={act.id} className="flex gap-2">
                          <span className="font-mono text-[10px]">{new Date(act.createdAt).toLocaleString()}</span>
                          <span className="font-medium">{act.action}</span>
                          <span>by {act.actorName || "System"}</span>
                          {act.note && <span>— {act.note}</span>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
