import { FormEvent, useEffect, useState } from "react";
import { KeyRound, Copy, Check, Trash2, Webhook } from "lucide-react";
import { api } from "../../api/client";
import { SellerApiKey } from "../../types";

// Seller dashboard's API key + webhook management (Phase 8). See
// docs/seller-api.md (repo root) for the actual API reference this
// dashboard issues credentials for.
export default function ApiKeysTab() {
  const [keys, setKeys] = useState<SellerApiKey[]>([]);
  const [newKeyName, setNewKeyName] = useState("");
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
    api
      .get<SellerApiKey[]>("/seller/api-keys")
      .then((res) => setKeys(res.data))
      .catch((err: any) => setErrorMsg(err?.response?.data?.error || "Failed to load API keys."));
  }

  useEffect(load, []);

  async function createKey(e: FormEvent) {
    e.preventDefault();
    setCreating(true);
    setErrorMsg("");
    try {
      const res = await api.post("/seller/api-keys", { name: newKeyName });
      setRevealedKey({ name: res.data.name, apiKey: res.data.apiKey });
      setNewKeyName("");
      load();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || "Failed to create API key.");
    } finally {
      setCreating(false);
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
          For your own systems (ERP, warehouse software) to sync your catalog and inventory without the dashboard. See{" "}
          <code className="bg-white/60 px-1 rounded">docs/seller-api.md</code> for the full reference.
        </p>

        <form onSubmit={createKey} className="flex gap-2 mb-3">
          <input
            required
            placeholder="Key name (e.g. 'Warehouse sync')"
            value={newKeyName}
            onChange={(e) => setNewKeyName(e.target.value)}
            className="input-glass text-sm flex-1"
          />
          <button type="submit" disabled={creating} className="btn-primary text-sm disabled:opacity-50">
            {creating ? "Creating…" : "Create key"}
          </button>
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
                    bm_live_{k.keyPrefix}… · {k.lastUsedAt ? `last used ${new Date(k.lastUsedAt).toLocaleDateString()}` : "never used"}
                  </p>
                </div>
                {!k.revokedAt && (
                  <button onClick={() => revoke(k.id)} className="icon-btn-glass text-gray-400 hover:text-brand-red shrink-0" title="Revoke">
                    <Trash2 size={14} />
                  </button>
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
    </div>
  );
}

