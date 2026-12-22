import { FormEvent, useEffect, useState } from "react";
import { BookOpen, CheckCircle2, GitBranch, Lock, Rocket, ShieldAlert, Wrench } from "lucide-react";
import { api } from "../../../api/client";
import { useAuthStore } from "../../../store/authStore";
import { V6EmptyState, V6PanelShell, V6StatusChip, toneForStatus } from "./V6Shared";

export default function DevOpsV6Panel() {
  const { user } = useAuthStore();
  const isSuperAdmin = user?.role === "SUPER_ADMIN";
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [subTab, setSubTab] = useState<"dashboard" | "releases" | "flags" | "runbooks">("dashboard");
  const [envFilter, setEnvFilter] = useState("ALL");
  const [searchQ, setSearchQ] = useState("");

  const [relForm, setRelForm] = useState({
    versionTag: "",
    environment: "STAGING",
    gitCommitSha: "",
    releaseNotes: "",
    buildVerified: true,
    testVerified: true,
    previousVersionTag: "",
  });
  const [flagName, setFlagName] = useState("");
  const [flagReason, setFlagReason] = useState("");
  const [maintMsg, setMaintMsg] = useState("Scheduled maintenance window in progress.");
  const [fromRelId, setFromRelId] = useState("");
  const [toRelId, setToRelId] = useState("");
  const [compareResult, setCompareResult] = useState<any>(null);

  async function load(probeSsl = false) {
    setLoading(true);
    setError("");
    try {
      const res = await api.get("/v6/devops/overview", { params: probeSsl ? { probeSsl: "1" } : undefined });
      setData(res.data);
      if (res.data?.maintenance?.message) setMaintMsg(res.data.maintenance.message);
      if (Array.isArray(res.data?.releases) && res.data.releases.length >= 2) {
        setFromRelId((prev) => prev || res.data.releases[1].id);
        setToRelId((prev) => prev || res.data.releases[0].id);
      }
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to load DevOps & Deployment workspace.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load(false);
  }, []);

  async function createRelease(e: FormEvent) {
    e.preventDefault();
    setError("");
    setMsg("");
    try {
      await api.post("/v6/devops/releases", relForm);
      setMsg(`Release ${relForm.versionTag} registered.`);
      setRelForm({
        versionTag: "",
        environment: "STAGING",
        gitCommitSha: "",
        releaseNotes: "",
        buildVerified: true,
        testVerified: true,
        previousVersionTag: "",
      });
      await load(false);
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to create release record.");
    }
  }

  async function approveRelease(id: string, decision: "APPROVED" | "REJECTED") {
    const note = prompt(`Enter ${decision} note (min 3 chars):`);
    if (!note || note.trim().length < 3) return;
    setError("");
    setMsg("");
    try {
      await api.post(`/v6/devops/releases/${id}/approve`, { decision, note: note.trim() });
      setMsg(`Release ${decision.toLowerCase()}.`);
      await load(false);
    } catch (e: any) {
      setError(e?.response?.data?.error || "Approval action rejected.");
    }
  }

  async function recordDeploy(id: string, action: "DEPLOY" | "ROLLBACK" | "FAIL") {
    if (!confirm(`Confirm recording ${action} for this release?`)) return;
    const note = prompt("Enter deployment audit note:");
    if (!note || note.trim().length < 3) return;
    setError("");
    setMsg("");
    try {
      await api.post(`/v6/devops/releases/${id}/record-deploy`, { action, note: note.trim() });
      setMsg(`Deployment event ${action} recorded.`);
      await load(false);
    } catch (e: any) {
      setError(e?.response?.data?.error || "Deployment action blocked.");
    }
  }

  async function toggleFlag(key: string) {
    if (!data?.featureFlags) return;
    const reason = flagReason.trim() || `Toggled ${key} from DevOps panel`;
    const nextFlags = { ...data.featureFlags, [key]: !data.featureFlags[key] };
    try {
      await api.put("/v6/devops/feature-flags", { featureFlags: nextFlags, reason });
      setMsg(`Feature flag "${key}" updated.`);
      await load(false);
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to update feature flag.");
    }
  }

  async function addFlag(e: FormEvent) {
    e.preventDefault();
    if (!flagName.trim() || !flagReason.trim()) return;
    const nextFlags = { ...(data?.featureFlags || {}), [flagName.trim()]: true };
    try {
      await api.put("/v6/devops/feature-flags", { featureFlags: nextFlags, reason: flagReason.trim() });
      setFlagName("");
      setFlagReason("");
      setMsg("Feature flag added.");
      await load(false);
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to add feature flag.");
    }
  }

  async function toggleMaintenance(active: boolean) {
    if (!confirm(`${active ? "Enable" : "Disable"} platform maintenance mode?`)) return;
    try {
      await api.post("/v6/devops/maintenance", { active, message: maintMsg });
      setMsg(`Maintenance mode ${active ? "enabled" : "disabled"}.`);
      await load(false);
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to toggle maintenance mode.");
    }
  }

  async function compareReleases() {
    if (!fromRelId || !toRelId) return;
    setError("");
    try {
      const res = await api.get("/v6/devops/releases/compare", { params: { fromId: fromRelId, toId: toRelId } });
      setCompareResult(res.data);
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to compare releases.");
    }
  }

  const filteredReleases = (data?.releases || []).filter((r: any) => {
    if (envFilter !== "ALL" && r.environment !== envFilter) return false;
    if (searchQ && !`${r.versionTag} ${r.releaseNotes}`.toLowerCase().includes(searchQ.toLowerCase())) return false;
    return true;
  });

  return (
    <V6PanelShell
      title="DevOps & Deployment Governance"
      subtitle="Monitors environments, service health, migrations, feature flags, and approval-gated releases. Secrets and shell access are strictly blocked."
      ownerRole="DEVOPS_ENGINEER"
      loading={loading}
      error={error}
      onRefresh={() => load(false)}
      actions={
        <button type="button" onClick={() => load(true)} className="tab-glass text-xs">
          Check Live TLS/SSL
        </button>
      }
    >
      {msg && <div className="card p-3 bg-emerald-50 border-emerald-200 text-emerald-700 text-xs font-semibold">{msg}</div>}

      <div className="flex flex-wrap gap-2">
        {[
          { k: "dashboard", label: "Environment & Health" },
          { k: "releases", label: `Releases & Approvals (${data?.releases?.length || 0})` },
          { k: "flags", label: "Feature Flags & Maintenance" },
          { k: "runbooks", label: `Recovery Runbooks (${data?.runbooks?.length || 0})` },
        ].map((t) => (
          <button key={t.k} type="button" onClick={() => setSubTab(t.k as any)} className={subTab === t.k ? "tab-glass-active text-xs" : "tab-glass text-xs"}>
            {t.label}
          </button>
        ))}
      </div>

      {data && subTab === "dashboard" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="card p-4">
              <p className="text-[11px] text-gray-500">App Version</p>
              <p className="text-lg font-bold font-mono">{data.applicationVersion || "v6"}</p>
              <p className="text-[11px] text-gray-400">ENV: {data.nodeEnv || "unknown"}</p>
            </div>
            <div className="card p-4">
              <p className="text-[11px] text-gray-500">Production Status</p>
              <div className="mt-1"><V6StatusChip label={data.environments?.production?.status || "UNKNOWN"} tone={toneForStatus(data.environments?.production?.status || "UNKNOWN")} /></div>
              <p className="text-[11px] text-gray-400 mt-1">{data.environments?.production?.domain || "-"}</p>
            </div>
            <div className="card p-4">
              <p className="text-[11px] text-gray-500">Staging Status</p>
              <div className="mt-1"><V6StatusChip label={data.environments?.staging?.status || "UNKNOWN"} tone={toneForStatus(data.environments?.staging?.status || "UNKNOWN")} /></div>
              <p className="text-[11px] text-gray-400 mt-1">{data.environments?.staging?.versionTag || "-"}</p>
            </div>
            <div className="card p-4">
              <p className="text-[11px] text-gray-500">Failed Deploy Events</p>
              <p className={`text-lg font-bold ${(data.failedDeploymentEventsCount ?? 0) > 0 ? "text-red-600" : "text-emerald-600"}`}>
                {data.failedDeploymentEventsCount ?? 0}
              </p>
            </div>
          </div>

          <div className="grid md:grid-cols-3 gap-3">
            <div className="card p-4 space-y-1">
              <div className="flex justify-between items-center">
                <span className="font-semibold text-xs">Backend &amp; API</span>
                <V6StatusChip label={data.health?.backend?.status || "UNKNOWN"} tone="good" />
              </div>
              <p className="text-xs text-gray-500">Uptime: {data.health?.backend?.uptimeSeconds ?? 0}s · P95: {data.health?.backend?.apiP95LatencyMs ?? 0}ms · Err: {data.health?.backend?.apiErrorRatePct ?? 0}%</p>
            </div>
            <div className="card p-4 space-y-1">
              <div className="flex justify-between items-center">
                <span className="font-semibold text-xs">PostgreSQL &amp; Migrations</span>
                <V6StatusChip label={data.health?.database?.status || "UNKNOWN"} tone={toneForStatus(data.health?.database?.status || "UNKNOWN")} />
              </div>
              <p className="text-xs text-gray-500">Latency: {data.health?.database?.latencyMs ?? 0}ms · Applied: {data.health?.database?.appliedMigrationsCount ?? 0}</p>
            </div>
            <div className="card p-4 space-y-1">
              <div className="flex justify-between items-center">
                <span className="font-semibold text-xs">Redis &amp; SSL</span>
                <V6StatusChip label={data.health?.redis?.status || "UNKNOWN"} tone={toneForStatus(data.health?.redis?.status || "UNKNOWN")} />
              </div>
              <p className="text-xs text-gray-500">
                SSL ({data.sslAndDomain?.hostname || "-"}): {data.sslAndDomain?.daysRemaining != null ? `${data.sslAndDomain.daysRemaining}d left` : (data.sslAndDomain?.error || "Not checked")}
              </p>
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            <div className="card p-4 space-y-2">
              <h3 className="font-semibold text-xs uppercase tracking-wider text-gray-500">AI Services Health</h3>
              {(data.health?.aiServices || []).map((ai: any) => (
                <div key={ai.key} className="flex items-center justify-between text-xs border-b border-gray-100 dark:border-dark-border pb-1.5">
                  <span>{ai.name}</span>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-gray-400">{ai.latencyMs != null ? `${ai.latencyMs}ms` : "-"}</span>
                    <V6StatusChip label={ai.status} tone={toneForStatus(ai.status)} />
                  </div>
                </div>
              ))}
            </div>
            <div className="card p-4 space-y-2">
              <h3 className="font-semibold text-xs uppercase tracking-wider text-gray-500">Recent Prisma Migrations</h3>
              {(data.migrations || []).slice(0, 6).map((m: any) => (
                <div key={m.name} className="flex items-center justify-between text-xs border-b border-gray-100 dark:border-dark-border pb-1.5">
                  <span className="font-mono text-[11px] truncate max-w-[240px]">{m.name}</span>
                  <V6StatusChip label={m.status} tone={toneForStatus(m.status)} />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {data && subTab === "releases" && (
        <div className="space-y-4">
          <div className="card p-3 bg-amber-50/70 border-amber-200 text-amber-900 text-xs flex items-center gap-2">
            <Lock size={14} className="shrink-0" />
            <span>Safety policy: No arbitrary shell execution, no destructive auto-migrations, and Production releases require Super Admin approval (no self-approval).</span>
          </div>

          <form onSubmit={createRelease} className="card p-4 grid md:grid-cols-3 gap-3 text-xs">
            <input required value={relForm.versionTag} onChange={(e) => setRelForm({ ...relForm, versionTag: e.target.value })} placeholder="Version tag (e.g. v6.0.1)" className="input-glass" />
            <select value={relForm.environment} onChange={(e) => setRelForm({ ...relForm, environment: e.target.value })} className="input-glass">
              <option value="STAGING">STAGING</option>
              <option value="PRODUCTION">PRODUCTION</option>
            </select>
            <input value={relForm.gitCommitSha} onChange={(e) => setRelForm({ ...relForm, gitCommitSha: e.target.value })} placeholder="Git commit SHA (optional)" className="input-glass" />
            <input value={relForm.previousVersionTag} onChange={(e) => setRelForm({ ...relForm, previousVersionTag: e.target.value })} placeholder="Rollback target tag (e.g. v5.0.0)" className="input-glass" />
            <input required value={relForm.releaseNotes} onChange={(e) => setRelForm({ ...relForm, releaseNotes: e.target.value })} placeholder="Release notes & migration impact…" className="input-glass md:col-span-2" />
            <div className="flex flex-wrap items-center gap-4 md:col-span-2">
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={relForm.buildVerified} onChange={(e) => setRelForm({ ...relForm, buildVerified: e.target.checked })} /> Build Verified</label>
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={relForm.testVerified} onChange={(e) => setRelForm({ ...relForm, testVerified: e.target.checked })} /> Tests Verified</label>
            </div>
            <button type="submit" className="btn-blue text-xs py-2 px-4 inline-flex items-center justify-center gap-1.5">
              <Rocket size={13} /> Register Release
            </button>
          </form>

          <div className="flex flex-wrap gap-2">
            {["ALL", "STAGING", "PRODUCTION"].map((env) => (
              <button key={env} type="button" onClick={() => setEnvFilter(env)} className={envFilter === env ? "tab-glass-active text-xs" : "tab-glass text-xs"}>
                {env}
              </button>
            ))}
            <input value={searchQ} onChange={(e) => setSearchQ(e.target.value)} placeholder="Search version or notes…" className="input-glass text-xs ml-auto w-60" />
          </div>

          {(data?.releases || []).length >= 2 && (
            <div className="card p-4 space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold">Version Comparison:</span>
                <select value={fromRelId} onChange={(e) => setFromRelId(e.target.value)} className="input-glass text-xs">
                  {data.releases.map((r: any) => (
                    <option key={r.id} value={r.id}>{r.versionTag} ({r.environment})</option>
                  ))}
                </select>
                <span className="text-gray-400">vs</span>
                <select value={toRelId} onChange={(e) => setToRelId(e.target.value)} className="input-glass text-xs">
                  {data.releases.map((r: any) => (
                    <option key={r.id} value={r.id}>{r.versionTag} ({r.environment})</option>
                  ))}
                </select>
                <button type="button" onClick={compareReleases} className="btn-blue text-xs py-1.5 px-3">Compare</button>
              </div>
              {compareResult?.diff && (
                <div className="grid sm:grid-cols-5 gap-2 text-[11px] bg-gray-50 dark:bg-dark-surface p-3 rounded-lg">
                  <div><span className="text-gray-400">Environment:</span> <strong>{compareResult.diff.environmentChanged ? `${compareResult.from?.environment} → ${compareResult.to?.environment}` : "Same"}</strong></div>
                  <div><span className="text-gray-400">Commit Diff:</span> <strong>{compareResult.diff.commitChanged ? "Changed" : "Identical"}</strong></div>
                  <div><span className="text-gray-400">Migrations:</span> <strong>{compareResult.diff.migrationStatusChanged ? "Changed" : "Aligned"}</strong></div>
                  <div><span className="text-gray-400">Verified:</span> <strong>{compareResult.diff.verificationDelta?.fromVerified ? "Yes" : "No"} → {compareResult.diff.verificationDelta?.toVerified ? "Yes" : "No"}</strong></div>
                  <div><span className="text-gray-400">Rollback Ready:</span> <strong>{compareResult.diff.rollbackReady ? "Yes" : "No"}</strong></div>
                </div>
              )}
            </div>
          )}

          {filteredReleases.length === 0 ? (
            <V6EmptyState message="No release records match this filter." />
          ) : (
            <div className="space-y-2.5">
              {filteredReleases.map((r: any) => (
                <div key={r.id} className="card p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <GitBranch size={14} className="text-brand-blue" />
                      <span className="font-mono font-bold text-sm">{r.versionTag}</span>
                      <V6StatusChip label={r.environment} tone={toneForStatus(r.environment)} />
                      <V6StatusChip label={r.status} tone={toneForStatus(r.status)} />
                      {r.buildVerified && r.testVerified && <span className="text-[11px] text-emerald-600 inline-flex items-center gap-1"><CheckCircle2 size={12} /> Verified</span>}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {r.status === "PENDING_APPROVAL" && isSuperAdmin && (
                        <>
                          <button type="button" onClick={() => approveRelease(r.id, "APPROVED")} className="btn-blue text-[11px] py-1 px-2.5">Approve Prod</button>
                          <button type="button" onClick={() => approveRelease(r.id, "REJECTED")} className="tab-glass text-[11px] py-1 px-2.5 text-red-600">Reject</button>
                        </>
                      )}
                      {(r.status === "APPROVED" || (r.environment === "STAGING" && r.status === "DRAFT")) && (
                        <button type="button" onClick={() => recordDeploy(r.id, "DEPLOY")} className="tab-glass text-[11px] py-1 px-2.5">Record Deploy</button>
                      )}
                      {r.status === "DEPLOYED" && r.rollbackReady && r.previousVersionTag && (
                        <button type="button" onClick={() => recordDeploy(r.id, "ROLLBACK")} className="tab-glass text-[11px] py-1 px-2.5 text-amber-700">Record Rollback</button>
                      )}
                    </div>
                  </div>
                  <p className="text-xs text-gray-600 dark:text-dark-textMuted">{r.releaseNotes}</p>
                  <p className="text-[11px] text-gray-400">
                    Commit: {r.gitCommitSha || "N/A"} · Rollback Target: {r.previousVersionTag || "None"} · Created: {new Date(r.createdAt).toLocaleString("en-IN")}
                    {r.deployedAt ? ` · Deployed: ${new Date(r.deployedAt).toLocaleString("en-IN")}` : ""}
                  </p>
                  {Array.isArray(r.deploymentEvents) && r.deploymentEvents.length > 0 && (
                    <div className="pt-1 border-t border-gray-100 dark:border-dark-border space-y-1">
                      {r.deploymentEvents.slice(0, 3).map((ev: any) => (
                        <div key={ev.id} className="text-[11px] flex items-center justify-between text-gray-500">
                          <span>[{ev.action || ev.status}] {ev.note || "Deployment event recorded"}</span>
                          <span>{new Date(ev.createdAt).toLocaleString("en-IN")}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {data && subTab === "flags" && (
        <div className="grid md:grid-cols-2 gap-4">
          <div className="card p-4 space-y-3">
            <h3 className="font-semibold text-sm flex items-center gap-2"><ShieldAlert size={15} /> Feature Flags</h3>
            <input value={flagReason} onChange={(e) => setFlagReason(e.target.value)} placeholder="Audit reason for flag change…" className="input-glass text-xs w-full" />
            <div className="space-y-2">
              {Object.entries(data.featureFlags || {}).map(([k, v]) => (
                <div key={k} className="flex items-center justify-between text-xs border-b border-gray-100 dark:border-dark-border pb-2">
                  <span className="font-mono">{k}</span>
                  <button type="button" onClick={() => toggleFlag(k)} className={v ? "btn-blue text-[11px] py-1 px-3" : "tab-glass text-[11px] py-1 px-3"}>
                    {v ? "ENABLED" : "DISABLED"}
                  </button>
                </div>
              ))}
            </div>
            <form onSubmit={addFlag} className="flex gap-2 pt-2">
              <input value={flagName} onChange={(e) => setFlagName(e.target.value)} placeholder="newFlagKey" className="input-glass text-xs flex-1" />
              <button type="submit" className="tab-glass text-xs">Add Flag</button>
            </form>
          </div>

          <div className="card p-4 space-y-3">
            <h3 className="font-semibold text-sm flex items-center gap-2"><Wrench size={15} /> Maintenance Mode Gate</h3>
            <V6StatusChip label={data.maintenance?.maintenanceActive ? "MAINTENANCE_ACTIVE" : "LIVE_ONLINE"} tone={data.maintenance?.maintenanceActive ? "bad" : "good"} />
            <input value={maintMsg} onChange={(e) => setMaintMsg(e.target.value)} className="input-glass text-xs w-full" />
            <button
              type="button"
              onClick={() => toggleMaintenance(!data.maintenance?.maintenanceActive)}
              className={`text-xs font-bold px-4 py-2 rounded-xl text-white ${data.maintenance?.maintenanceActive ? "bg-emerald-600" : "bg-red-600"}`}
            >
              {data.maintenance?.maintenanceActive ? "Disable Maintenance Mode" : "Enable Maintenance Mode"}
            </button>
          </div>
        </div>
      )}

      {data && subTab === "runbooks" && (
        <div className="space-y-3">
          {(data.runbooks || []).map((rb: any) => (
            <div key={rb.id} className="card p-4 space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="font-bold text-sm flex items-center gap-2"><BookOpen size={14} /> {rb.title}</h4>
                <V6StatusChip label={rb.severity} tone={toneForStatus(rb.severity)} />
              </div>
              <ul className="list-disc pl-5 text-xs text-gray-600 dark:text-dark-textMuted space-y-1">
                {(Array.isArray(rb.stepsJson) ? rb.stepsJson : []).map((st: string, i: number) => (
                  <li key={i}>{st}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </V6PanelShell>
  );
}
