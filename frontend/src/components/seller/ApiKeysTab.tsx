import { FormEvent, useEffect, useState } from "react";
import { KeyRound, Copy, Check, Trash2, Webhook, RefreshCw } from "lucide-react";
import { api } from "../../api/client";
import { SellerApiKey } from "../../types";

const SCOPE_OPTIONS = ["products:read", "products:write", "orders:read", "orders:ship", "returns:read", "webhooks:manage"];

export default function ApiKeysTab() {
  const [keys, setKeys] = useState<any[]>([]);
  const [newKeyName, setNewKeyName] = useState("");
  const [environment, setEnvironment] = useState<"PRODUCTION" | "SANDBOX">("PRODUCTION");
  const [selectedScopes, setSelectedScopes] = useState<string[]>(["products:read", "products:write", "orders:read"]);
  const [rateLimitPerMin, setRateLimitPerMin] = useState("60");
  const [usage, setUsage] = useState<any>(null);
  const [creating, setCreating] = useState(false);
  // The raw key/secret are held ONLY in local state, shown once, never
  // persisted anywhere — refreshing the page loses them permanently, same
  // as the backend itself never being able to show them again.
  const [revealedKey, setRevealedKey] = useState<{ name: string; apiKey: string } | null>(null);
  const [revealedWebhookSecret, setRevealedWebhookSecret] = useState<string | null>(null);
  const [copied, setCopied] = useState<"key" | "secret" | null>(null);
  const [webhookEditingId, setWebhookEditingId] = useState<string | null>(null);
  const [webhookUrlInput, setWebhookUrlInput] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  function load() {
    setErrorMsg("");
    Promise.all([
      api.get<SellerApiKey[]>("/seller/api-keys"),
      api.get("/seller/api-keys/usage").catch(() => ({ data: null })),
    ])
      .then(([kRes, uRes]) => {
        setKeys(kRes.data || []);
        setUsage(uRes.data || null);
      })
      .catch((err: any) => setErrorMsg(err?.response?.data?.error || "Failed to load API keys."));
  }

  useEffect(load, []);

  async function createKey(e: FormEvent) {
    e.preventDefault();
    setCreating(true);
    setErrorMsg("");
    try {
      const res = await api.post("/seller/api-keys", {
        name: newKeyName,
        environment,
        scopes: selectedScopes,
        rateLimitPerMin: Number(rateLimitPerMin) || 60,
        expiresInDays: 365,
      });
      setRevealedKey({ name: res.data.name, apiKey: res.data.apiKey });
      setNewKeyName("");
      load();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || "Failed to create API key.");
    } finally {
      setCreating(false);
    }
  }

  async function rotateKey(id: string) {
    if (!confirm("Rotate this API key? The old key will be revoked immediately.")) return;
    setErrorMsg("");
    try {
      const res = await api.post(`/seller/api-keys/${id}/rotate`);
      setRevealedKey({ name: res.data.name, apiKey: res.data.apiKey });
      load();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || "Failed to rotate API key.");
    }
  }

  async function rotateWebhookSecret(id: string) {
    if (!confirm("Rotate webhook signing secret?")) return;
    try {
      const res = await api.post(`/seller/api-keys/${id}/rotate-webhook-secret`);
      if (res.data.webhookSecret) setRevealedWebhookSecret(res.data.webhookSecret);
      load();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || "Failed to rotate webhook secret.");
    }
  }

  async function revoke(id: string) {
    setErrorMsg("");
    try {
      await api.delete(`/seller/api-keys/${id}`);
      load();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || "Failed to revoke API key.");
    }
  }

  async function saveWebhook(id: string) {
    setErrorMsg("");
    try {
      const res = await api.patch(`/seller/api-keys/${id}/webhook`, { webhookUrl: webhookUrlInput || undefined });
      if (res.data.webhookSecret) setRevealedWebhookSecret(res.data.webhookSecret);
      setWebhookEditingId(null);
      load();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || "Failed to update webhook URL.");
    }
  }

  function copy(text: string, which: "key" | "secret") {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(which);
      setTimeout(() => setCopied(null), 2000);
    });
  }

  return (
    <div className="space-y-4">
      {errorMsg && <div className="card p-3 border-red-300 bg-red-50 text-red-700 text-xs">{errorMsg}</div>}
      <div className="card p-4">
        <p className="text-sm font-semibold mb-1 flex items-center gap-1.5">
          <KeyRound size={14} className="text-brand-blue" /> API Keys
        </p>
        <p className="text-xs text-gray-500 mb-3">
          Scoped, rate-limited Partner API for ERP &amp; warehouse catalog/order/return sync. OpenAPI 3.0 Spec: <code className="bg-white/60 px-1 rounded">/api/v1/seller/openapi.json</code> ·{" "}
          <a href="/developer-portal" className="text-brand-blue underline font-semibold">Open SP-API Developer Portal →</a>
        </p>

        <form onSubmit={createKey} className="space-y-2 mb-4">
          <div className="flex flex-wrap gap-2">
            <input
              required
              placeholder="Key name (e.g. 'Warehouse sync')"
              value={newKeyName}
              onChange={(e) => setNewKeyName(e.target.value)}
              className="input-glass text-sm flex-1 min-w-[200px]"
            />
            <select value={environment} onChange={(e) => setEnvironment(e.target.value as any)} className="input-glass text-xs">
              <option value="PRODUCTION">PRODUCTION</option>
              <option value="SANDBOX">SANDBOX</option>
            </select>
            <input type="number" min={10} max={600} value={rateLimitPerMin} onChange={(e) => setRateLimitPerMin(e.target.value)} placeholder="Req/min" className="input-glass text-xs w-24" />
            <button type="submit" disabled={creating} className="btn-primary text-sm disabled:opacity-50">
              {creating ? "Creating…" : "Create key"}
            </button>
          </div>
          <div className="flex flex-wrap gap-2 text-[11px]">
            {SCOPE_OPTIONS.map((sc) => (
              <label key={sc} className="inline-flex items-center gap-1 bg-white/50 px-2 py-0.5 rounded border">
                <input
                  type="checkbox"
                  checked={selectedScopes.includes(sc)}
                  onChange={() =>
                    setSelectedScopes((prev) =>
                      prev.includes(sc) ? prev.filter((x) => x !== sc) : [...prev, sc],
                    )
                  }
                />
                {sc}
              </label>
            ))}
          </div>
        </form>

        {revealedKey && (
          <div className="bg-brand-yellow/15 border border-brand-yellow/30 rounded-lg p-3 mb-3">
            <p className="text-xs font-semibold mb-1">
              Copy this now — "{revealedKey.name}" won't be shown again after you leave this page.
            </p>
            <div className="flex gap-2">
              <code className="bg-white/70 rounded px-2 py-1 text-xs flex-1 overflow-x-auto">{revealedKey.apiKey}</code>
              <button onClick={() => copy(revealedKey.apiKey, "key")} className="btn-secondary text-xs shrink-0 inline-flex items-center gap-1">
                {copied === "key" ? <Check size={12} /> : <Copy size={12} />} {copied === "key" ? "Copied" : "Copy"}
              </button>
            </div>
          </div>
        )}

        {revealedWebhookSecret && (
          <div className="bg-brand-yellow/15 border border-brand-yellow/30 rounded-lg p-3 mb-3">
            <p className="text-xs font-semibold mb-1">Webhook secret — copy this now, needed to verify deliveries at your endpoint.</p>
            <div className="flex gap-2">
              <code className="bg-white/70 rounded px-2 py-1 text-xs flex-1 overflow-x-auto">{revealedWebhookSecret}</code>
              <button onClick={() => copy(revealedWebhookSecret, "secret")} className="btn-secondary text-xs shrink-0 inline-flex items-center gap-1">
                {copied === "secret" ? <Check size={12} /> : <Copy size={12} />} {copied === "secret" ? "Copied" : "Copy"}
              </button>
            </div>
          </div>
        )}

        <div className="space-y-2">
          {keys.map((k) => (
            <div key={k.id} className="bg-white/40 rounded-lg p-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium">
                    {k.name} {k.revokedAt && <span className="text-xs text-brand-red font-normal">(revoked)</span>}
                  </p>
                  <p className="text-xs text-gray-400">
                    {k.environment === "SANDBOX" ? "bm_test_" : "bm_live_"}{k.keyPrefix}… · {k.rateLimitPerMin || 60} rpm · Scopes: {(k.scopes || []).join(", ")} · {k.lastUsedAt ? `last used ${new Date(k.lastUsedAt).toLocaleDateString()}` : "never used"}
                  </p>
                </div>
                {!k.revokedAt && (
                  <div className="flex gap-1.5 shrink-0">
                    <button onClick={() => rotateKey(k.id)} className="icon-btn-glass text-brand-blue" title="Rotate Key">
                      <RefreshCw size={13} />
                    </button>
                    {k.webhookUrl && (
                      <button onClick={() => rotateWebhookSecret(k.id)} className="text-[11px] px-2 py-0.5 rounded border text-gray-600" title="Rotate Webhook Secret">
                        Rotate WH Secret
                      </button>
                    )}
                    <button onClick={() => revoke(k.id)} className="icon-btn-glass text-gray-400 hover:text-brand-red" title="Revoke">
                      <Trash2 size={14} />
                    </button>
                  </div>
                )}
              </div>

              {!k.revokedAt && (
                <div className="mt-2 pt-2 border-t border-white/40">
                  {webhookEditingId === k.id ? (
                    <div className="flex gap-2">
                      <input
                        placeholder="https://your-endpoint.example.com/webhook"
                        value={webhookUrlInput}
                        onChange={(e) => setWebhookUrlInput(e.target.value)}
                        className="input-glass text-xs flex-1"
                      />
                      <button onClick={() => saveWebhook(k.id)} className="btn-secondary text-xs shrink-0">
                        Save
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => {
                        setWebhookEditingId(k.id);
                        setWebhookUrlInput(k.webhookUrl || "");
                      }}
                      className="text-xs text-brand-blue inline-flex items-center gap-1"
                    >
                      <Webhook size={12} /> {k.webhookUrl ? k.webhookUrl : "Set up a webhook"}
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
          {keys.length === 0 && <p className="text-xs text-gray-400">No API keys yet.</p>}
        </div>
      </div>

      {usage && (
        <div className="card p-4 space-y-2 text-xs">
          <div className="flex justify-between items-center">
            <h4 className="font-semibold">Partner API Usage &amp; Webhook Deliveries (24h)</h4>
            <span>Calls: <strong>{usage.callsLast24h}</strong> · Errors: <strong className="text-red-600">{usage.errorCallsLast24h}</strong></span>
          </div>
          {(usage.webhookDeliveries || []).length === 0 ? (
            <p className="text-gray-400">No partner webhook deliveries logged yet.</p>
          ) : (
            usage.webhookDeliveries.slice(0, 8).map((d: any) => (
              <div key={d.id} className="flex justify-between border-b pb-1">
                <span>{d.eventType} → {d.targetUrl}</span>
                <span>{d.status} ({d.httpStatus || "-"})</span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

