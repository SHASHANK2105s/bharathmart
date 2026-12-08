import { FormEvent, useEffect, useState } from "react";
import { ShieldCheck, Smartphone, History, Trash2, KeyRound, AlertTriangle } from "lucide-react";
import { api } from "../../api/client";

export default function AccountSecurityTab() {
  const [mfaStatus, setMfaStatus] = useState<{ isEnabled: boolean; verifiedAt?: string | null; remainingRecoveryCodes: number } | null>(null);
  const [setupData, setSetupData] = useState<{ manualSecret: string; otpauthUri: string; recoveryCodes: string[]; devPreviewCode?: string } | null>(null);
  const [totpCode, setTotpCode] = useState("");
  const [sessions, setSessions] = useState<any[]>([]);
  const [history, setHistory] = useState<any[]>([]);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  async function loadAll() {
    try {
      const [mRes, sRes, hRes] = await Promise.all([
        api.get("/security/mfa/status"),
        api.get("/security/sessions"),
        api.get("/security/login-history"),
      ]);
      setMfaStatus(mRes.data);
      setSessions(sRes.data || []);
      setHistory(hRes.data || []);
    } catch {
      // non-fatal
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function startMfaSetup() {
    setErr("");
    setMsg("");
    try {
      const res = await api.post("/security/mfa/setup");
      setSetupData(res.data);
    } catch (e: any) {
      setErr(e?.response?.data?.error || "Could not start MFA setup.");
    }
  }

  async function enableMfa(e: FormEvent) {
    e.preventDefault();
    setErr("");
    try {
      await api.post("/security/mfa/enable", { code: totpCode.trim() });
      setSetupData(null);
      setTotpCode("");
      setMsg("Authenticator TOTP MFA is now active on your account.");
      loadAll();
    } catch (e: any) {
      setErr(e?.response?.data?.error || "Invalid TOTP verification code.");
    }
  }

  async function disableMfa(e: FormEvent) {
    e.preventDefault();
    setErr("");
    try {
      await api.post("/security/mfa/disable", { code: totpCode.trim() });
      setTotpCode("");
      setMsg("MFA disabled.");
      loadAll();
    } catch (e: any) {
      setErr(e?.response?.data?.error || "Invalid verification or recovery code.");
    }
  }

  async function revokeSession(id: string) {
    try {
      await api.delete(`/security/sessions/${id}`);
      setMsg("Session revoked.");
      loadAll();
    } catch (e: any) {
      setErr(e?.response?.data?.error || "Could not revoke session.");
    }
  }

  async function revokeAllOtherSessions() {
    try {
      const keep =
        localStorage.getItem("bharathmart_refresh_token") ||
        localStorage.getItem("technomart_refresh_token") ||
        localStorage.getItem("refreshToken");
      const res = await api.delete("/security/sessions", { data: { keepRefreshToken: keep } });
      setMsg(`Revoked ${res.data?.revokedCount || 0} other active session(s).`);
      loadAll();
    } catch (e: any) {
      setErr(e?.response?.data?.error || "Could not revoke sessions.");
    }
  }

  return (
    <div className="space-y-5">
      {msg && <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 text-xs">{msg}</div>}
      {err && <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-700 text-xs">{err}</div>}

      {/* MFA Panel */}
      <div className="card p-5 space-y-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h3 className="font-bold text-sm flex items-center gap-2">
              <ShieldCheck size={17} className="text-brand-blue" /> Multi-Factor Authentication (TOTP)
            </h3>
            <p className="text-xs text-gray-500">
              Protect logins with a 6-digit authenticator app code and emergency recovery codes.
            </p>
          </div>
          <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${mfaStatus?.isEnabled ? "bg-emerald-100 text-emerald-700" : "bg-gray-100 text-gray-600"}`}>
            {mfaStatus?.isEnabled ? `Enabled (${mfaStatus.remainingRecoveryCodes} recovery codes left)` : "Not Enabled"}
          </span>
        </div>

        {!mfaStatus?.isEnabled && !setupData && (
          <button type="button" onClick={startMfaSetup} className="btn-primary text-xs inline-flex items-center gap-1.5">
            <KeyRound size={14} /> Enable Authenticator MFA
          </button>
        )}

        {setupData && (
          <form onSubmit={enableMfa} className="p-4 rounded-xl bg-black/5 dark:bg-white/5 space-y-3 text-xs">
            <p className="font-semibold">Step 1: Add this secret key in Google Authenticator / Authy / Microsoft Authenticator:</p>
            <code className="block p-2 rounded bg-white dark:bg-black/40 font-mono select-all">{setupData.manualSecret}</code>
            {setupData.devPreviewCode && (
              <p className="text-amber-700 font-mono">Dev preview code: {setupData.devPreviewCode}</p>
            )}
            <div>
              <p className="font-semibold mb-1">Save these one-time recovery codes securely:</p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 font-mono text-[11px]">
                {setupData.recoveryCodes.map((c) => <span key={c} className="p-1 rounded bg-white/80 dark:bg-black/30">{c}</span>)}
              </div>
            </div>
            <div className="flex gap-2">
              <input required placeholder="Enter 6-digit TOTP code" value={totpCode} onChange={(e) => setTotpCode(e.target.value)} className="input-glass w-48" />
              <button type="submit" className="btn-primary text-xs">Verify &amp; Activate MFA</button>
            </div>
          </form>
        )}

        {mfaStatus?.isEnabled && (
          <form onSubmit={disableMfa} className="flex gap-2 items-center pt-1">
            <input required placeholder="Authenticator / recovery code to disable" value={totpCode} onChange={(e) => setTotpCode(e.target.value)} className="input-glass text-xs w-64" />
            <button type="submit" className="btn-secondary text-xs text-red-600">Disable MFA</button>
          </form>
        )}
      </div>

      {/* Active Sessions */}
      <div className="card p-5 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h3 className="font-bold text-sm flex items-center gap-2">
            <Smartphone size={17} className="text-brand-blue" /> Active Sessions ({sessions.length})
          </h3>
          {sessions.length > 1 && (
            <button type="button" onClick={revokeAllOtherSessions} className="btn-glass text-xs text-red-600">
              Sign Out Other Devices
            </button>
          )}
        </div>
        <div className="space-y-2 text-xs">
          {sessions.map((s) => (
            <div key={s.id} className="p-3 rounded-xl bg-black/5 dark:bg-white/5 flex items-center justify-between gap-3">
              <div>
                <p className="font-semibold">
                  {s.deviceLabel || "Browser / API Session"} {s.isCurrent && <span className="text-emerald-600 font-bold">(Current)</span>}
                </p>
                <p className="text-gray-500">
                  IP: {s.ipAddress || "Unknown"} · Last active: {new Date(s.lastUsedAt).toLocaleString("en-IN")}
                </p>
              </div>
              <button type="button" onClick={() => revokeSession(s.id)} className="text-red-600 hover:underline inline-flex items-center gap-1" aria-label="Revoke session">
                <Trash2 size={13} /> Revoke
              </button>
            </div>
          ))}
          {sessions.length === 0 && <p className="text-xs text-gray-400">No active refresh sessions recorded.</p>}
        </div>
      </div>

      {/* Login History */}
      <div className="card p-5 space-y-3">
        <h3 className="font-bold text-sm flex items-center gap-2">
          <History size={17} className="text-brand-blue" /> Recent Login Activity
        </h3>
        <div className="space-y-1.5 text-xs">
          {history.map((h) => (
            <div key={h.id} className="p-2.5 rounded-lg bg-black/5 dark:bg-white/5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {h.isSuspicious && <AlertTriangle size={14} className="text-amber-600 shrink-0" />}
                <span>
                  <strong>{h.success ? "Success" : "Failed"}</strong> ({h.authMethod}) · {h.deviceLabel || "Device"} · IP {h.ipAddress || "—"}
                </span>
              </div>
              <span className="text-gray-400">{new Date(h.createdAt).toLocaleString("en-IN")}</span>
            </div>
          ))}
          {history.length === 0 && <p className="text-xs text-gray-400">No recorded sign-in events yet.</p>}
        </div>
      </div>
    </div>
  );
}
