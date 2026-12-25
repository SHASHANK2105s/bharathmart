import { FormEvent, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Code2, Copy, KeyRound, Play, RefreshCw, Send, ShieldCheck, Trash2 } from "lucide-react";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";
import { AlertBanner, EmptyState, SurfaceCard } from "../components/ui";
import { useSeo } from "../utils/useSeo";

const AVAILABLE_SCOPES = [
  "products:read",
  "products:write",
  "orders:read",
  "orders:ship",
  "returns:read",
  "webhooks:manage",
];

export default function DeveloperPortal() {
  useSeo({ title: "SP-API Developer Console", robots: "noindex,nofollow" });
  const { user } = useAuthStore();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [revealedSecret, setRevealedSecret] = useState<{ clientId: string; clientSecret: string } | null>(null);
  const [sandboxOutput, setSandboxOutput] = useState<any>(null);
  const [form, setForm] = useState({
    organizationName: "",
    appName: "",
    appType: "PRIVATE_SELLER_ERP",
    description: "",
    callbackUrl: "https://erp.example.com/oauth/callback",
    webhookUrl: "",
    scopes: ["products:read", "orders:read"] as string[],
    environment: "SANDBOX" as "SANDBOX" | "PRODUCTION",
  });

  async function load() {
    if (!user) return;
    setLoading(true);
    setError("");
    try {
      const res = await api.get("/panels/developer-apps/mine");
      setData(res.data);
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to load Developer Console.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, [user]);

  function toggleScope(scope: string) {
    setForm((prev) => ({
      ...prev,
      scopes: prev.scopes.includes(scope) ? prev.scopes.filter((s) => s !== scope) : [...prev.scopes, scope],
    }));
  }

  async function registerApp(e: FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    try {
      const res = await api.post("/panels/developer-apps", {
        ...form,
        webhookUrl: form.webhookUrl.trim() || undefined,
      });
      setRevealedSecret({ clientId: res.data.app.clientId, clientSecret: res.data.clientSecret });
      setForm({
        organizationName: "",
        appName: "",
        appType: "PRIVATE_SELLER_ERP",
        description: "",
        callbackUrl: "https://erp.example.com/oauth/callback",
        webhookUrl: "",
        scopes: ["products:read", "orders:read"],
        environment: "SANDBOX",
      });
      setNotice("Developer application registered. Store your Client Secret now — it will not be displayed again.");
      await load();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Could not register developer app.");
    }
  }

  async function submitForReview(id: string) {
    try {
      await api.post(`/panels/developer-apps/${id}/submit`);
      setNotice("App submitted for BharathMart SP-API review.");
      await load();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Submission failed.");
    }
  }

  async function rotateSecret(id: string) {
    try {
      const res = await api.post(`/panels/developer-apps/${id}/rotate-secret`);
      setRevealedSecret({ clientId: res.data.clientId, clientSecret: res.data.clientSecret });
      setNotice("Client secret rotated cleanly.");
      await load();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Could not rotate client secret.");
    }
  }

  async function runSandboxTest(id: string) {
    try {
      const res = await api.post(`/panels/developer-apps/${id}/sandbox-test`);
      setSandboxOutput(res.data);
      await load();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Sandbox diagnostic failed.");
    }
  }

  async function removeApp(id: string) {
    try {
      await api.delete(`/panels/developer-apps/${id}`);
      await load();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Could not remove app.");
    }
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-brand-blue bg-blue-50 dark:bg-blue-950/60 px-2.5 py-1 rounded-full">
            <Code2 size={13} /> Amazon SP-API &amp; IndiaMART Partner API Console
          </span>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white mt-2">
            BharathMart Solution Provider &amp; Developer Portal
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Register ERP connectors, Tally/Zoho CRM sync apps, repricing bots, and OAuth apps with live sandbox testing.
          </p>
        </div>
        {!user && (
          <Link to="/login" className="btn-primary text-xs px-4 py-2">
            Sign In as Developer / Seller
          </Link>
        )}
      </div>

      {notice && <AlertBanner tone="success" title="Developer Console" message={notice} onDismiss={() => setNotice("")} />}
      {error && <AlertBanner tone="error" title="Error" message={error} onDismiss={() => setError("")} />}

      {revealedSecret && (
        <SurfaceCard className="p-4 border-amber-300 bg-amber-50/80 dark:bg-amber-950/40 space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
              <KeyRound size={14} /> One-Time App Credentials (Copy &amp; Store Securely)
            </p>
            <button type="button" onClick={() => setRevealedSecret(null)} className="text-xs underline">
              Dismiss
            </button>
          </div>
          <div className="grid sm:grid-cols-2 gap-2 text-xs font-mono">
            <div className="p-2 rounded bg-white dark:bg-slate-900 border flex items-center justify-between gap-2">
              <span className="truncate">Client ID: {revealedSecret.clientId}</span>
              <button type="button" onClick={() => navigator.clipboard?.writeText(revealedSecret.clientId)} aria-label="Copy client id">
                <Copy size={13} />
              </button>
            </div>
            <div className="p-2 rounded bg-white dark:bg-slate-900 border flex items-center justify-between gap-2">
              <span className="truncate">Secret: {revealedSecret.clientSecret}</span>
              <button type="button" onClick={() => navigator.clipboard?.writeText(revealedSecret.clientSecret)} aria-label="Copy client secret">
                <Copy size={13} />
              </button>
            </div>
          </div>
        </SurfaceCard>
      )}

      {user ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <SurfaceCard className="p-5 space-y-3 lg:col-span-1">
            <h2 className="font-bold text-sm text-slate-900 dark:text-white">Register New SP-API App</h2>
            <form onSubmit={registerApp} className="space-y-3 text-xs">
              <input
                required
                placeholder="Organization / ISV Name *"
                value={form.organizationName}
                onChange={(e) => setForm({ ...form, organizationName: e.target.value })}
                className="input-glass w-full"
              />
              <input
                required
                placeholder="Application Name *"
                value={form.appName}
                onChange={(e) => setForm({ ...form, appName: e.target.value })}
                className="input-glass w-full"
              />
              <select
                value={form.appType}
                onChange={(e) => setForm({ ...form, appType: e.target.value })}
                className="input-glass w-full"
              >
                <option value="PRIVATE_SELLER_ERP">Private Seller / ERP Sync</option>
                <option value="PUBLIC_APPSTORE">Public Marketplace AppStore</option>
                <option value="HYBRID_CONNECTOR">Tally / CRM Lead Connector</option>
              </select>
              <textarea
                required
                minLength={10}
                rows={2}
                placeholder="Integration scope & architecture summary *"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                className="input-glass w-full"
              />
              <input
                required
                type="url"
                placeholder="OAuth Callback URL *"
                value={form.callbackUrl}
                onChange={(e) => setForm({ ...form, callbackUrl: e.target.value })}
                className="input-glass w-full"
              />
              <input
                type="url"
                placeholder="Webhook Endpoint URL (optional)"
                value={form.webhookUrl}
                onChange={(e) => setForm({ ...form, webhookUrl: e.target.value })}
                className="input-glass w-full"
              />
              <div>
                <p className="font-semibold text-slate-600 dark:text-slate-300 mb-1.5">API Scopes</p>
                <div className="flex flex-wrap gap-1.5">
                  {AVAILABLE_SCOPES.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => toggleScope(s)}
                      className={`px-2 py-1 rounded border text-[11px] font-medium ${
                        form.scopes.includes(s)
                          ? "bg-brand-blue text-white border-brand-blue"
                          : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700"
                      }`}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
              <button type="submit" className="btn-primary w-full py-2 text-xs">
                Create App &amp; Generate Credentials
              </button>
            </form>
          </SurfaceCard>

          <div className="lg:col-span-2 space-y-5">
            <SurfaceCard className="p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-sm">My Solution Provider Apps ({data?.myApps?.length || 0})</h2>
                <button type="button" onClick={load} className="btn-secondary text-xs py-1 px-2.5 inline-flex items-center gap-1">
                  <RefreshCw size={12} /> Refresh
                </button>
              </div>
              {loading && !data ? (
                <p className="text-xs text-slate-400">Loading applications…</p>
              ) : (data?.myApps || []).length === 0 ? (
                <EmptyState
                  icon={<Code2 size={22} />}
                  title="No SP-API apps registered yet"
                  description="Register an ERP, inventory sync, or BuyLead CRM connector to obtain OAuth Client ID and Sandbox access."
                />
              ) : (
                <div className="space-y-3">
                  {data.myApps.map((app: any) => (
                    <div key={app.id} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 text-xs space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-bold text-sm text-slate-900 dark:text-white">
                            {app.appName} <span className="text-xs font-normal text-slate-500">({app.organizationName})</span>
                          </p>
                          <p className="font-mono text-[11px] text-slate-500">
                            Client ID: {app.clientId} · Secret: {app.clientSecretPrefix}•••• · Sandbox Pings: {app.sandboxCallsCount}
                          </p>
                        </div>
                        <span className="px-2.5 py-0.5 rounded-full font-bold bg-blue-50 text-brand-blue dark:bg-blue-950/60 dark:text-blue-300">
                          {app.reviewStatus} · {app.environment}
                        </span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-300">{app.description}</p>
                      <div className="flex flex-wrap gap-1.5">
                        {(app.scopes || []).map((sc: string) => (
                          <span key={sc} className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-mono">
                            {sc}
                          </span>
                        ))}
                      </div>
                      {app.reviewNote && (
                        <p className="text-[11px] text-slate-500">Review note: {app.reviewNote}</p>
                      )}
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button type="button" onClick={() => runSandboxTest(app.id)} className="btn-primary text-[11px] py-1 px-2.5 inline-flex items-center gap-1">
                          <Play size={11} /> Test Sandbox API
                        </button>
                        {app.reviewStatus === "DRAFT" && (
                          <button type="button" onClick={() => submitForReview(app.id)} className="tab-glass text-[11px] py-1 px-2.5 inline-flex items-center gap-1">
                            <Send size={11} /> Submit for Review
                          </button>
                        )}
                        <button type="button" onClick={() => rotateSecret(app.id)} className="tab-glass text-[11px] py-1 px-2.5 inline-flex items-center gap-1">
                          <RefreshCw size={11} /> Rotate Secret
                        </button>
                        <button type="button" onClick={() => removeApp(app.id)} className="text-red-600 hover:underline text-[11px] px-2 inline-flex items-center gap-1">
                          <Trash2 size={11} /> Delete
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </SurfaceCard>

            {sandboxOutput && (
              <SurfaceCard className="p-4 space-y-2 border-emerald-300 bg-emerald-50/40 dark:bg-emerald-950/20">
                <p className="text-xs font-bold text-emerald-700 flex items-center gap-1.5">
                  <ShieldCheck size={14} /> Sandbox Diagnostic Result
                </p>
                <pre className="text-[11px] font-mono overflow-x-auto bg-slate-950 text-emerald-300 p-3 rounded-lg">
                  {JSON.stringify(sandboxOutput, null, 2)}
                </pre>
              </SurfaceCard>
            )}

            <SurfaceCard className="p-5 space-y-3">
              <h2 className="font-bold text-sm">Selling Partner &amp; Lead API Directory</h2>
              <div className="space-y-2 text-xs">
                {(data?.spApiEndpoints || []).map((ep: any) => (
                  <div key={ep.path} className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono font-bold text-brand-blue">{ep.method} {ep.path}</span>
                      <p className="text-slate-500 text-[11px]">{ep.description}</p>
                    </div>
                    <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                      {ep.scope}
                    </span>
                  </div>
                ))}
              </div>
            </SurfaceCard>
          </div>
        </div>
      ) : (
        <SurfaceCard className="p-6 text-center space-y-3">
          <p className="text-sm font-semibold">Sign in to register SP-API apps, obtain Client Secrets, and run Sandbox diagnostics.</p>
          <Link to="/login" className="btn-primary inline-flex text-xs px-5 py-2.5">
            Sign In to Developer Portal
          </Link>
        </SurfaceCard>
      )}
    </div>
  );
}
