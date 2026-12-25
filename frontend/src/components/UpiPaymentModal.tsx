import { useEffect, useState } from "react";
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  QrCode,
  ShieldCheck,
  Smartphone,
  Sparkles,
  X,
} from "lucide-react";
import { api } from "../api/client";
import UpiQrCode from "./UpiQrCode";
import { UPI_APP_OPTIONS, UpiAppId, getUpiAppMeta, isLikelyMobileDevice } from "../utils/upiApps";

export interface UpiPaymentSessionData {
  orderId: string;
  orderCount: number;
  amount: number;
  upiFlow: "intent" | "qr" | "collect";
  upiApp: string;
  upiVpa?: string | null;
  upiTxRef: string;
  upiUri: string;
  intentUri: string;
  appLinks: Record<UpiAppId, string> & { gpayIos?: string };
  vpa: string;
  merchantName: string;
  canSimulateDemo?: boolean;
}

interface UpiPaymentModalProps {
  session: UpiPaymentSessionData;
  onSuccess: (confirmedUtr?: string) => void;
  onClose: () => void;
}

export default function UpiPaymentModal({ session, onSuccess, onClose }: UpiPaymentModalProps) {
  const [secondsLeft, setSecondsLeft] = useState(300);
  const [utr, setUtr] = useState("");
  const [submittingUtr, setSubmittingUtr] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showQrFallback, setShowQrFallback] = useState(session.upiFlow !== "collect");
  const isMobileBrowser = isLikelyMobileDevice();

  const appMeta = getUpiAppMeta(session.upiApp);

  // 5-minute countdown timer matching Amazon's UPI approval window
  useEffect(() => {
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  // Poll order UPI status every 3s for automatic confirmation (webhook or multi-device)
  useEffect(() => {
    const pollId = window.setInterval(async () => {
      try {
        const res = await api.get<{ verified: boolean; upiUtr?: string | null }>(
          `/orders/${session.orderId}/upi-status`
        );
        if (res.data.verified) {
          onSuccess(res.data.upiUtr || undefined);
        }
      } catch {
        // non-fatal during polling
      }
    }, 3000);
    return () => window.clearInterval(pollId);
  }, [session.orderId, onSuccess]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const mins = Math.floor(secondsLeft / 60);
  const secs = String(secondsLeft % 60).padStart(2, "0");

  async function handleSubmitUtr() {
    const cleaned = utr.trim();
    if (cleaned.length < 6) {
      setErrorMsg("Enter your 12-digit UPI Reference / UTR number from your payment receipt.");
      return;
    }
    setSubmittingUtr(true);
    setErrorMsg(null);
    try {
      await api.post(`/orders/${session.orderId}/submit-upi-utr`, { upiUtr: cleaned });
      onSuccess(cleaned);
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        "Could not submit UTR. Please check and try again.";
      setErrorMsg(msg);
    } finally {
      setSubmittingUtr(false);
    }
  }

  async function handleSimulateDemo() {
    setSimulating(true);
    setErrorMsg(null);
    try {
      const res = await api.post<{ upiUtr: string }>(`/orders/${session.orderId}/confirm-upi-demo`);
      onSuccess(res.data.upiUtr);
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        "Demo simulation failed.";
      setErrorMsg(msg);
    } finally {
      setSimulating(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Complete UPI Payment"
        className="relative z-10 w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 shadow-2xl overflow-hidden"
      >
        {/* Top bar */}
        <div className="px-5 py-4 bg-gradient-to-r from-emerald-600 to-teal-700 text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span
              className={`w-9 h-9 rounded-xl flex items-center justify-center text-xs font-black shadow ${appMeta.bgClass} ${appMeta.textClass} ring-2 ring-white/40`}
            >
              {appMeta.badgeText}
            </span>
            <div>
              <h3 className="font-bold text-sm">Complete UPI Payment</h3>
              <p className="text-[11px] text-emerald-100">
                {session.upiFlow === "collect" && session.upiVpa
                  ? `Request to ${session.upiVpa}`
                  : `${appMeta.name} · 0% Gateway Fee`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center"
            aria-label="Close payment window"
          >
            <X size={16} />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
          {/* Amount & Countdown */}
          <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
            <div>
              <p className="text-[11px] text-gray-500 dark:text-gray-400">Amount Payable</p>
              <p className="text-lg font-extrabold text-gray-900 dark:text-white">
                ₹{session.amount.toLocaleString("en-IN")}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[11px] text-gray-500 dark:text-gray-400 flex items-center justify-end gap-1">
                <Clock size={11} /> Expires in
              </p>
              <p className="text-sm font-mono font-bold text-amber-600 dark:text-amber-400">
                {mins}:{secs}
              </p>
            </div>
          </div>

          {/* Collect Waiting Banner */}
          {session.upiFlow === "collect" && session.upiVpa && (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 p-3.5 text-center space-y-2">
              <div className="flex items-center justify-center gap-2 text-emerald-700 dark:text-emerald-300 font-bold text-xs">
                <Loader2 size={15} className="animate-spin" />
                <span>Waiting for approval in your UPI app…</span>
              </div>
              <p className="text-xs text-gray-600 dark:text-gray-300">
                Open <strong>{appMeta.name}</strong> on your phone and approve the payment request for{" "}
                <strong className="font-mono">{session.upiVpa}</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowQrFallback((v) => !v)}
                className="text-[11px] text-brand-blue underline font-semibold inline-flex items-center gap-1"
              >
                <QrCode size={12} />
                {showQrFallback ? "Hide QR Code" : "Prefer to scan QR code instead?"}
              </button>
            </div>
          )}

          {/* QR + App Intent Buttons */}
          {showQrFallback && (
            <div className="rounded-xl border border-gray-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 p-4 text-center space-y-3">
              <div className="inline-block bg-white p-2.5 rounded-xl shadow-sm border border-gray-200">
                <UpiQrCode value={session.upiUri} size={184} />
              </div>
              <div>
                <p className="text-xs font-semibold text-gray-800 dark:text-gray-100">
                  Scan with Google Pay, PhonePe, Paytm, BHIM, or any UPI app
                </p>
                <p className="text-[11px] font-mono text-gray-500 mt-0.5">
                  VPA: {session.vpa} · Ref: {session.upiTxRef}
                </p>
              </div>

              {/* Primary Selected App Launch — shown prominently on mobile devices; collapsed on desktop so Windows/Mac doesn't pop an OS protocol dialog */}
              {isMobileBrowser ? (
                <>
                  <a
                    href={session.intentUri}
                    className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs inline-flex items-center justify-center gap-2 shadow-sm transition-colors"
                  >
                    <Smartphone size={14} />
                    <span>Pay ₹{session.amount.toLocaleString("en-IN")} in {appMeta.name}</span>
                    <ExternalLink size={12} />
                  </a>

                  <div className="pt-1">
                    <p className="text-[10px] text-gray-400 mb-1.5">Or switch to another installed UPI app:</p>
                    <div className="flex flex-wrap justify-center gap-1.5">
                      {UPI_APP_OPTIONS.filter((a) => a.id !== "other").slice(0, 6).map((app) => (
                        <a
                          key={app.id}
                          href={session.appLinks[app.id] || session.upiUri}
                          className="text-[10px] font-semibold px-2 py-1 rounded-lg border border-gray-200 dark:border-slate-700 hover:border-emerald-500 bg-white dark:bg-slate-900 text-gray-700 dark:text-gray-200 inline-flex items-center gap-1"
                        >
                          <span className={`w-3.5 h-3.5 rounded text-[8px] font-black inline-flex items-center justify-center ${app.bgClass} ${app.textClass}`}>
                            {app.badgeText}
                          </span>
                          {app.shortName}
                        </a>
                      ))}
                      <a
                        href={session.upiUri}
                        className="text-[10px] font-semibold px-2 py-1 rounded-lg border border-gray-200 dark:border-slate-700 hover:border-emerald-500 bg-white dark:bg-slate-900 text-gray-700 dark:text-gray-200"
                      >
                        Any UPI App
                      </a>
                    </div>
                  </div>
                </>
              ) : (
                <p className="text-[11px] text-emerald-700 dark:text-emerald-300 font-medium">
                  Open any UPI app on your phone (GPay, PhonePe, Paytm, BHIM, CRED) and scan this QR code.
                </p>
              )}
            </div>
          )}

          {/* UTR Confirmation */}
          <div className="rounded-xl border border-gray-200 dark:border-slate-700 p-3.5 space-y-2">
            <label className="block text-xs font-semibold text-gray-700 dark:text-gray-200">
              Completed payment? Enter 12-digit UPI Ref / UTR to confirm immediately:
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={utr}
                onChange={(e) => setUtr(e.target.value)}
                placeholder="e.g. 430128910245"
                maxLength={35}
                className="input-glass flex-1 text-xs font-mono py-2"
              />
              <button
                type="button"
                onClick={handleSubmitUtr}
                disabled={submittingUtr || !utr.trim()}
                className="px-3.5 py-2 rounded-xl bg-brand-blue hover:bg-blue-700 text-white text-xs font-bold shrink-0 disabled:opacity-50 inline-flex items-center gap-1"
              >
                <CheckCircle2 size={13} />
                {submittingUtr ? "Saving…" : "Confirm"}
              </button>
            </div>
          </div>

          {session.canSimulateDemo && (
            <button
              type="button"
              onClick={handleSimulateDemo}
              disabled={simulating}
              className="w-full py-2.5 px-3 rounded-xl border border-amber-400/70 bg-amber-50 dark:bg-amber-950/30 hover:bg-amber-100 text-amber-800 dark:text-amber-200 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <Sparkles size={14} />
              {simulating ? "Simulating UPI Approval…" : "Dev / Sandbox Mode: Simulate Instant UPI Approval"}
            </button>
          )}

          {errorMsg && <p className="text-xs text-brand-red font-medium text-center">{errorMsg}</p>}

          <div className="flex items-center justify-between pt-1 text-[11px] text-gray-400">
            <span className="inline-flex items-center gap-1">
              <ShieldCheck size={12} className="text-emerald-600" /> NPCI UPI Secure
            </span>
            <button type="button" onClick={onClose} className="underline hover:text-gray-600">
              Complete later from My Orders
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
