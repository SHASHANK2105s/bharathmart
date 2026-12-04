import { useEffect, useState } from "react";
import { CheckCircle2, Loader2, Plus, ShieldCheck, Smartphone, Trash2, AlertCircle } from "lucide-react";
import { api } from "../api/client";
import { SavedPaymentMethod } from "../types";
import {
  POPULAR_UPI_HANDLES,
  UPI_APP_OPTIONS,
  UpiAppId,
  detectUpiAppFromVpa,
  getUpiAppMeta,
} from "../utils/upiApps";

export interface UpiSelectionState {
  mode: "app" | "vpa" | "saved";
  appId: UpiAppId;
  vpa: string;
  vpaVerified: boolean;
  vpaMeta?: {
    appName?: string;
    bankName?: string;
    customerName?: string;
    verifiedByGateway?: boolean;
  };
  saveUpi: boolean;
}

interface AmazonUpiSelectorProps {
  value: UpiSelectionState;
  onChange: (next: UpiSelectionState) => void;
  amount: number;
  refreshKey?: number;
}

export default function AmazonUpiSelector({
  value,
  onChange,
  amount,
  refreshKey = 0,
}: AmazonUpiSelectorProps) {
  const [savedUpis, setSavedUpis] = useState<SavedPaymentMethod[]>([]);
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [didAutoSelectSaved, setDidAutoSelectSaved] = useState(false);

  useEffect(() => {
    api
      .get<SavedPaymentMethod[]>("/payment-methods")
      .then((res) => {
        const upis = (res.data || []).filter((m) => m.methodType === "upi" && m.upiVpa);
        setSavedUpis(upis);
        if (!didAutoSelectSaved && upis.length > 0 && value.mode === "app" && !value.vpa) {
          const def = upis.find((u) => u.isDefault) || upis[0];
          const appMeta = detectUpiAppFromVpa(def.upiVpa);
          setDidAutoSelectSaved(true);
          onChange({
            ...value,
            mode: "saved",
            appId: appMeta.id,
            vpa: def.upiVpa || "",
            vpaVerified: true,
            vpaMeta: { appName: def.cardNetwork || appMeta.name },
          });
        }
      })
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);

  async function handleDeleteSavedUpi(id: string) {
    try {
      await api.delete(`/payment-methods/${id}`);
      setSavedUpis((prev) => prev.filter((item) => item.id !== id));
    } catch {
      // ignore
    }
  }

  async function handleVerifyVpa() {
    const trimmed = value.vpa.trim().toLowerCase();
    if (!trimmed) {
      setVerifyError("Enter your UPI ID first (e.g. name@okicici)");
      return;
    }
    setVerifying(true);
    setVerifyError(null);
    try {
      const res = await api.post<{
        valid: boolean;
        vpa: string;
        appId?: UpiAppId;
        appName?: string;
        bankName?: string;
        customerName?: string;
        verifiedByGateway?: boolean;
      }>("/payments/upi/verify-vpa", { vpa: trimmed });

      onChange({
        ...value,
        mode: "vpa",
        vpa: res.data.vpa,
        vpaVerified: true,
        vpaMeta: {
          appName: res.data.appName,
          bankName: res.data.bankName,
          customerName: res.data.customerName,
          verifiedByGateway: res.data.verifiedByGateway,
        },
      });
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        "Could not verify this UPI ID. Check format (e.g. name@okicici).";
      setVerifyError(msg);
      onChange({ ...value, vpaVerified: false, vpaMeta: undefined });
    } finally {
      setVerifying(false);
    }
  }

  function applyHandleChip(handle: string) {
    const current = value.vpa.trim();
    const prefix = current.includes("@") ? current.split("@")[0] : current;
    const nextVpa = `${prefix || "yourname"}${handle}`;
    setVerifyError(null);
    onChange({
      ...value,
      mode: "vpa",
      vpa: nextVpa,
      vpaVerified: false,
      vpaMeta: undefined,
    });
  }

  return (
    <div className="space-y-4">
      {/* Banner */}
      <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 text-xs">
        <span className="flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-300">
          <ShieldCheck size={14} />
          All UPI Apps Supported · 0% Gateway Fee
        </span>
        <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
          ₹{amount.toLocaleString("en-IN")}
        </span>
      </div>

      {/* 1. Saved UPI IDs (1-Tap Amazon Style) */}
      {savedUpis.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-gray-700 dark:text-gray-200 mb-2">
            Your Saved UPI IDs
          </p>
          <div className="space-y-2">
            {savedUpis.map((saved) => {
              const appMeta = detectUpiAppFromVpa(saved.upiVpa);
              const isSelected = value.mode === "saved" && value.vpa === saved.upiVpa;
              return (
                <div
                  key={saved.id}
                  onClick={() => {
                    setVerifyError(null);
                    onChange({
                      ...value,
                      mode: "saved",
                      appId: appMeta.id,
                      vpa: saved.upiVpa || "",
                      vpaVerified: true,
                      vpaMeta: { appName: appMeta.name },
                    });
                  }}
                  className={`flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border cursor-pointer transition-all ${
                    isSelected
                      ? "border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/30 ring-1 ring-emerald-500"
                      : "border-gray-200 dark:border-gray-700 hover:border-gray-300"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-7 h-7 rounded-lg flex items-center justify-center text-[11px] font-extrabold shrink-0 ${appMeta.bgClass} ${appMeta.textClass}`}
                    >
                      {appMeta.badgeText}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-bold font-mono text-gray-900 dark:text-white truncate">
                        {saved.upiVpa}
                      </p>
                      <p className="text-[10px] text-gray-500 dark:text-gray-400">
                        {saved.cardNetwork || appMeta.name}
                        {saved.isDefault ? " · Default" : ""}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteSavedUpi(saved.id);
                    }}
                    className="p-1 text-gray-400 hover:text-brand-red"
                    title="Remove saved UPI ID"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 2. Pay with any UPI App (App Grid) */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <p className="text-xs font-semibold text-gray-700 dark:text-gray-200">
            Select a UPI App (Instant Intent & QR)
          </p>
          <span className="text-[10px] text-gray-400">GPay · PhonePe · Paytm · BHIM & more</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {UPI_APP_OPTIONS.map((app) => {
            const selected = value.mode === "app" && value.appId === app.id;
            return (
              <button
                key={app.id}
                type="button"
                onClick={() => {
                  setVerifyError(null);
                  onChange({
                    ...value,
                    mode: "app",
                    appId: app.id,
                  });
                }}
                className={`p-2.5 rounded-xl border text-left transition-all flex items-center gap-2 ${
                  selected
                    ? "border-emerald-600 bg-emerald-50/80 dark:bg-emerald-950/35 ring-1 ring-emerald-500 shadow-sm"
                    : "border-gray-200 dark:border-gray-700 hover:border-emerald-300 bg-white/60 dark:bg-white/5"
                }`}
              >
                <span
                  className={`w-8 h-8 rounded-lg flex items-center justify-center text-xs font-black shrink-0 shadow-sm ${app.bgClass} ${app.textClass}`}
                >
                  {app.badgeText}
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-gray-900 dark:text-white truncate">
                    {app.shortName}
                  </p>
                  <p className="text-[10px] text-gray-500 dark:text-gray-400 truncate">
                    {app.tagline}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Other UPI IDs / Enter UPI ID (Amazon Collect Flow) */}
      <div
        className={`rounded-xl border p-3.5 transition-all ${
          value.mode === "vpa"
            ? "border-emerald-600 bg-emerald-50/40 dark:bg-emerald-950/20 ring-1 ring-emerald-500"
            : "border-gray-200 dark:border-gray-700"
        }`}
      >
        <button
          type="button"
          onClick={() =>
            onChange({
              ...value,
              mode: "vpa",
            })
          }
          className="w-full flex items-center justify-between text-left"
        >
          <span className="flex items-center gap-2 text-xs font-semibold text-gray-800 dark:text-gray-100">
            <Plus size={14} className="text-emerald-600" />
            Other UPI IDs / Enter UPI ID (e.g. name@okicici, name@ybl)
          </span>
          <Smartphone size={14} className="text-gray-400" />
        </button>

        {value.mode === "vpa" && (
          <div className="mt-3 space-y-2.5">
            <div className="flex gap-2">
              <input
                type="text"
                value={value.vpa}
                onChange={(e) => {
                  setVerifyError(null);
                  onChange({
                    ...value,
                    vpa: e.target.value,
                    vpaVerified: false,
                    vpaMeta: undefined,
                  });
                }}
                placeholder="Enter your UPI ID (e.g. 9876543210@ybl)"
                className="input-glass flex-1 text-xs font-mono py-2"
                autoComplete="off"
              />
              <button
                type="button"
                onClick={handleVerifyVpa}
                disabled={verifying || !value.vpa.trim()}
                className="px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-500 text-slate-950 font-bold text-xs shrink-0 disabled:opacity-50 flex items-center gap-1.5 transition-colors"
              >
                {verifying ? (
                  <>
                    <Loader2 size={13} className="animate-spin" /> Checking
                  </>
                ) : (
                  "Verify"
                )}
              </button>
            </div>

            {/* Quick NPCI Handle Chips */}
            <div className="flex flex-wrap gap-1.5">
              {POPULAR_UPI_HANDLES.map((handle) => (
                <button
                  key={handle}
                  type="button"
                  onClick={() => applyHandleChip(handle)}
                  className="text-[11px] font-mono px-2 py-0.5 rounded-full border border-gray-200 dark:border-gray-700 hover:border-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 text-gray-600 dark:text-gray-300 transition-colors"
                >
                  {handle}
                </button>
              ))}
            </div>

            {verifyError && (
              <p className="flex items-center gap-1.5 text-xs text-brand-red font-medium">
                <AlertCircle size={13} />
                {verifyError}
              </p>
            )}

            {value.vpaVerified && (
              <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-100/70 dark:bg-emerald-950/40 px-2.5 py-1.5 rounded-lg font-medium">
                <CheckCircle2 size={14} className="shrink-0" />
                <span>
                  Verified UPI ID
                  {value.vpaMeta?.customerName ? ` · ${value.vpaMeta.customerName}` : ""}
                  {value.vpaMeta?.appName ? ` (${value.vpaMeta.appName}${value.vpaMeta.bankName ? ` · ${value.vpaMeta.bankName}` : ""})` : ""}
                </span>
              </div>
            )}

            <label className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-300 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={value.saveUpi}
                onChange={(e) => onChange({ ...value, saveUpi: e.target.checked })}
                className="rounded text-emerald-600"
              />
              Save this UPI ID securely for faster 1-tap checkout
            </label>
          </div>
        )}
      </div>

      {/* Selected summary */}
      <p className="text-[11px] text-gray-500 dark:text-gray-400">
        {value.mode === "app"
          ? `Selected: ${getUpiAppMeta(value.appId).name} — you'll get a scannable QR & instant app launch on the next step.`
          : value.mode === "saved"
          ? `Selected saved UPI ID: ${value.vpa} — we'll send a collect request directly to your app.`
          : `Enter and verify your UPI ID above to receive an instant payment request in your UPI app.`}
      </p>
    </div>
  );
}
