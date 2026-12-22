import { useEffect, useState } from "react";
import { CheckCircle2, ExternalLink, RefreshCw, ServerCrash, Workflow } from "lucide-react";
import { api } from "../../api/client";
import { AlertBanner, Button, KpiCard, SurfaceCard } from "../ui";

interface CrmPanelItem {
  slug: string;
  label: string;
  department: string;
  tiers: string[];
  description: string;
}

interface CrmSyncEvent {
  id: string;
  eventId: string;
  eventType: string;
  idempotencyKey: string;
  status: string;
  errorMessage?: string | null;
  createdAt: string;
}

interface CrmBridgeStatusResponse {
  enabled: boolean;
  secretConfigured: boolean;
  publicUrl: string;
  health: {
    reachable: boolean;
    baseUrl: string;
    publicUrl: string;
    details?: { panels?: number; uptimeSec?: number };
    error?: string;
  };
  counts: { processed: number; failed: number };
  panels: CrmPanelItem[];
  recentEvents: CrmSyncEvent[];
}

export function resolveCrmPublicBaseUrl(apiPublicUrl?: string): string {
  const envUrl = (import.meta as any).env?.VITE_CRM_URL;
  return String(envUrl || apiPublicUrl || "http://localhost:5000").replace(/\/+$/, "");
}

function entityTypeForEvent(eventType: string): "inquiry" | "buy-requirement" | "service-ticket" | "service-booking" | null {
  if (eventType === "LEAD_INQUIRY") return "inquiry";
  if (eventType === "LEAD_RFQ") return "buy-requirement";
  if (eventType === "SERVICE_COMPLAINT") return "service-ticket";
  if (eventType === "SERVICE_BOOKING") return "service-booking";
  return null;
}

export default function UnifiedCrmHub({ compact = false }: { compact?: boolean }) {
  const [status, setStatus] = useState<CrmBridgeStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [resyncBusyId, setResyncBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  async function loadStatus() {
    setLoading(true);
    setError("");
    try {
      const res = await api.get("/crm-bridge/status");
      setStatus(res.data);
    } catch (err: any) {
      setError(err?.response?.data?.error || "Could not load CRM connection status.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadStatus();
  }, []);

  async function retrySync(ev: CrmSyncEvent) {
    const entityType = entityTypeForEvent(ev.eventType);
    if (!entityType) return;
    setResyncBusyId(ev.id);
    setNotice("");
    setError("");
    try {
      const res = await api.post(`/crm-bridge/sync/${entityType}/${ev.eventId}`);
      setNotice(`Synced ${ev.eventType} to CRM (${res.data?.crmEntityId || "OK"}).`);
      await loadStatus();
    } catch (err: any) {
      setError(err?.response?.data?.error || "Manual CRM resync failed — check CRM server status.");
      await loadStatus();
    } finally {
      setResyncBusyId(null);
    }
  }

  const crmUrl = resolveCrmPublicBaseUrl(status?.publicUrl);
  const groupedPanels = (status?.panels ?? []).reduce<Record<string, CrmPanelItem[]>>((acc, panel) => {
    acc[panel.department] = acc[panel.department] || [];
    acc[panel.department].push(panel);
    return acc;
  }, {});

  if (compact) {
    return (
      <SurfaceCard className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-brand-navy text-white flex items-center justify-center shrink-0">
            <Workflow size={18} />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <p className="font-semibold text-sm text-slate-900 dark:text-white">Technopac Operations CRM</p>
              <span
                className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                  status?.health?.reachable
                    ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                    : "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                }`}
              >
                {loading ? "Checking…" : status?.health?.reachable ? "Live & Syncing" : "CRM Standalone"}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Marketplace inquiries, RFQs, orders &amp; service tickets sync automatically to CRM ({crmUrl}).
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap shrink-0">
          {(status?.panels ?? []).slice(0, 3).map((panel) => (
            <a
              key={panel.slug}
              href={`${crmUrl}/${panel.slug}`}
              target="_blank"
              rel="noreferrer"
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 inline-flex items-center gap-1"
            >
              <span>{panel.label.replace(/ Console| Panel| Workboard| Desk| Workspace/g, "")}</span>
              <ExternalLink size={12} />
            </a>
          ))}
        </div>
      </SurfaceCard>
    );
  }

  return (
    <div className="space-y-4">
      {notice && <AlertBanner tone="success" title="CRM Sync Complete" message={notice} onDismiss={() => setNotice("")} />}
      {error && <AlertBanner tone="warning" title="CRM Bridge Notice" message={error} onDismiss={() => setError("")} />}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <KpiCard
          title="CRM Engine Status"
          value={loading ? "Checking" : status?.health?.reachable ? "Connected" : "Offline"}
          subtitle={status?.health?.reachable ? `${status.health.details?.panels ?? 19} panels active at ${crmUrl}` : `Start C:\\samp\\crm (npm start) on ${crmUrl}`}
          tone={status?.health?.reachable ? "emerald" : "orange"}
          icon={status?.health?.reachable ? <CheckCircle2 size={17} /> : <ServerCrash size={17} />}
        />
        <KpiCard
          title="Synced Marketplace Events"
          value={status?.counts?.processed ?? 0}
          subtitle="Inquiries, B2B RFQs, orders & service jobs"
          tone="blue"
        />
        <KpiCard
          title="Pending / Failed Relays"
          value={status?.counts?.failed ?? 0}
          subtitle="Retry failed relays inline below"
          tone={(status?.counts?.failed ?? 0) > 0 ? "red" : "default"}
        />
      </div>

      <SurfaceCard className="p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h3 className="font-bold text-sm text-slate-900 dark:text-white">Integrated CRM Panels ({status?.panels?.length ?? 0})</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Single-click launch into role-scoped Technopac CRM workflows (Sales, Service, AMC, Production, Purchase, Accounts &amp; Super Admin).
            </p>
          </div>
          <Button variant="outline" size="xs" onClick={loadStatus} disabled={loading}>
            <RefreshCw size={13} className={loading ? "animate-spin" : ""} /> Refresh Status
          </Button>
        </div>

        <div className="space-y-4">
          {Object.entries(groupedPanels).map(([dept, items]) => (
            <div key={dept}>
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">{dept}</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {items.map((panel) => (
                  <a
                    key={panel.slug}
                    href={`${crmUrl}/${panel.slug}`}
                    target="_blank"
                    rel="noreferrer"
                    className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 hover:bg-blue-50/60 dark:bg-slate-800/40 dark:hover:bg-slate-800 transition-colors flex items-start justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{panel.label}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5">{panel.description}</p>
                    </div>
                    <ExternalLink size={13} className="text-brand-blue shrink-0 mt-0.5" />
                  </a>
                ))}
              </div>
            </div>
          ))}
        </div>
      </SurfaceCard>

      <SurfaceCard className="p-4 sm:p-5 space-y-3">
        <h3 className="font-bold text-sm text-slate-900 dark:text-white">Recent Marketplace &rarr; CRM Relay Log</h3>
        {(status?.recentEvents ?? []).length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            No relay events recorded yet. Submitting a Product Inquiry, B2B RFQ, Order, Service Ticket, or Service Booking triggers automatic CRM sync.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <th className="py-2 pr-3">Event Type</th>
                  <th className="py-2 pr-3">Source ID</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Detail</th>
                  <th className="py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {status!.recentEvents.map((ev) => {
                  const canRetry = Boolean(entityTypeForEvent(ev.eventType)) && ev.status !== "PROCESSED";
                  return (
                    <tr key={ev.id} className="border-b border-slate-100 dark:border-slate-800 last:border-b-0">
                      <td className="py-2 pr-3 font-semibold text-slate-900 dark:text-white">{ev.eventType}</td>
                      <td className="py-2 pr-3 font-mono text-slate-600 dark:text-slate-300">{ev.eventId.slice(0, 12)}</td>
                      <td className="py-2 pr-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            ev.status === "PROCESSED"
                              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                              : "bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300"
                          }`}
                        >
                          {ev.status}
                        </span>
                      </td>
                      <td className="py-2 pr-3 text-slate-500 dark:text-slate-400 max-w-xs truncate">
                        {ev.errorMessage || new Date(ev.createdAt).toLocaleString("en-IN")}
                      </td>
                      <td className="py-2 text-right">
                        {canRetry && (
                          <button
                            type="button"
                            onClick={() => retrySync(ev)}
                            disabled={resyncBusyId === ev.id}
                            className="px-2.5 py-1 rounded-lg bg-brand-blue text-white font-semibold hover:bg-blue-700 disabled:opacity-50"
                          >
                            {resyncBusyId === ev.id ? "Retrying…" : "Retry Sync"}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </SurfaceCard>
    </div>
  );
}
