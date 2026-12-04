import { useEffect, useState } from "react";
import { Download, ShieldAlert, Cookie } from "lucide-react";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";

// DPDP Act 2023 compliance (deployment-readiness gap-analysis item): the
// two data-principal rights that need a real UI, not just a backend
// endpoint. Correction is already covered by the existing profile-edit
// forms elsewhere, so this only covers access (export) and erasure
// (delete), plus the cookie/analytics consent toggles that back the
// cookie banner shown to logged-out visitors (see CookieConsentBanner.tsx).
export default function PrivacyDataTab() {
  const { logout } = useAuthStore();
  const [consent, setConsent] = useState({ analyticsCookies: false, marketingCookies: false });
  const [consentLoading, setConsentLoading] = useState(true);
  const [consentSaving, setConsentSaving] = useState(false);

  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  useEffect(() => {
    api
      .get("/privacy/consent")
      .then((res) => setConsent({ analyticsCookies: !!res.data.analyticsCookies, marketingCookies: !!res.data.marketingCookies }))
      .finally(() => setConsentLoading(false));
  }, []);

  async function updateConsent(next: { analyticsCookies: boolean; marketingCookies: boolean }) {
    setConsent(next);
    setConsentSaving(true);
    try {
      await api.post("/privacy/consent", next);
    } finally {
      setConsentSaving(false);
    }
  }

  async function downloadMyData() {
    setExporting(true);
    setExportError("");
    try {
      const res = await api.get("/privacy/my-data");
      // Trigger a real browser download of the JSON export, rather than
      // just showing it in-page — this is meant to be something a person
      // can keep, not just glance at.
      const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "technomart-my-data.json";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setExportError("Couldn't generate your data export right now. Please try again.");
    } finally {
      setExporting(false);
    }
  }

  async function confirmDelete() {
    setDeleting(true);
    setDeleteError("");
    try {
      await api.post("/privacy/delete-account", { password: deletePassword });
      logout();
    } catch (err: any) {
      setDeleteError(err?.response?.data?.error ?? "Couldn't delete your account. Please check your password and try again.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="card p-5">
        <h3 className="font-semibold text-sm mb-1 flex items-center gap-2">
          <Cookie size={16} className="text-brand-blue" /> Cookie & Analytics Consent
        </h3>
        <p className="text-xs text-gray-500 dark:text-dark-textMuted mb-4">
          Necessary cookies (login sessions, cart) are always on since the site can't function without them.
          These two are optional — separate from the "send me offers via WhatsApp/SMS" checkbox in your
          profile, which only controls marketing messages, not cookies.
        </p>
        {consentLoading ? (
          <p className="text-xs text-gray-400">Loading…</p>
        ) : (
          <div className="space-y-3">
            <label className="flex items-center justify-between text-sm">
              <span>Analytics cookies (help us understand how the site is used)</span>
              <input
                type="checkbox"
                checked={consent.analyticsCookies}
                disabled={consentSaving}
                onChange={(e) => updateConsent({ ...consent, analyticsCookies: e.target.checked })}
                className="h-4 w-4"
              />
            </label>
            <label className="flex items-center justify-between text-sm">
              <span>Marketing cookies (personalized offers on this site)</span>
              <input
                type="checkbox"
                checked={consent.marketingCookies}
                disabled={consentSaving}
                onChange={(e) => updateConsent({ ...consent, marketingCookies: e.target.checked })}
                className="h-4 w-4"
              />
            </label>
          </div>
        )}
      </div>

      <div className="card p-5">
        <h3 className="font-semibold text-sm mb-1 flex items-center gap-2">
          <Download size={16} className="text-brand-blue" /> Download Your Data
        </h3>
        <p className="text-xs text-gray-500 dark:text-dark-textMuted mb-3">
          Get a copy of your orders, reviews, inquiries, addresses, and everything else tied to your account,
          as a JSON file — your right to access your data under the DPDP Act, 2023.
        </p>
        {exportError && <p className="text-xs text-brand-red mb-2">{exportError}</p>}
        <button onClick={downloadMyData} disabled={exporting} className="btn-secondary text-xs py-2 px-4">
          {exporting ? "Preparing…" : "Download my data"}
        </button>
      </div>

      <div className="card p-5 border border-brand-red/30">
        <h3 className="font-semibold text-sm mb-1 flex items-center gap-2 text-brand-red">
          <ShieldAlert size={16} /> Delete Your Account
        </h3>
        <p className="text-xs text-gray-500 dark:text-dark-textMuted mb-3">
          This permanently removes your name, email, and phone number from your account. Your order and
          review history stays (the other party to those transactions has a legitimate right to keep their
          own records), but it will no longer be linked to you personally. This can't be undone — you'd need
          to sign up again as a brand-new account.
        </p>
        {!showDeleteConfirm ? (
          <button onClick={() => setShowDeleteConfirm(true)} className="btn-secondary text-xs py-2 px-4 text-brand-red border-brand-red/30">
            Delete my account
          </button>
        ) : (
          <div className="space-y-2 max-w-xs">
            <input
              type="password"
              placeholder="Confirm your password"
              value={deletePassword}
              onChange={(e) => setDeletePassword(e.target.value)}
              className="input-glass text-sm"
            />
            {deleteError && <p className="text-xs text-brand-red">{deleteError}</p>}
            <div className="flex gap-2">
              <button
                onClick={confirmDelete}
                disabled={deleting || !deletePassword}
                className="btn-primary bg-brand-red hover:bg-brand-red/90 text-xs py-2 px-4"
              >
                {deleting ? "Deleting…" : "Yes, permanently delete"}
              </button>
              <button
                onClick={() => {
                  setShowDeleteConfirm(false);
                  setDeletePassword("");
                  setDeleteError("");
                }}
                className="btn-secondary text-xs py-2 px-4"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>

      <p className="text-xs text-gray-400">
        Questions about how your data is used, or a grievance about how it's been handled? See our{" "}
        <a href="/privacy" className="text-brand-blue underline">
          Privacy Policy
        </a>{" "}
        for our Grievance Officer's contact details.
      </p>
    </div>
  );
}
