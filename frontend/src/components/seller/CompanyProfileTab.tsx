import { useEffect, useState } from "react";
import { Building2, Image as ImageIcon, Check, ShieldCheck, FileText, BadgeCheck, Globe2, ScanSearch, AlertTriangle } from "lucide-react";
import { api } from "../../api/client";
import { openProtectedFile } from "../../utils/privateFile";
import { SellerProfile } from "../../types";

interface TrustBadgeRequest {
  id: string;
  tier: "TRUSTSEAL" | "VERIFIED_EXPORTER";
  status: "PENDING" | "APPROVED" | "REJECTED";
  note: string | null;
  createdAt: string;
}

type FormState = {
  companyName: string;
  gstNo: string;
  address: string;
  city: string;
  state: string;
  aboutUs: string;
  yearsInBusiness: string;
  logoUrl: string;
  bannerUrl: string;
};

const EMPTY: FormState = {
  companyName: "",
  gstNo: "",
  address: "",
  city: "",
  state: "",
  aboutUs: "",
  yearsInBusiness: "",
  logoUrl: "",
  bannerUrl: "",
};

interface CompanyProfileTabProps {
  onProfileSaved?: () => Promise<void> | void;
}

export default function CompanyProfileTab({ onProfileSaved }: CompanyProfileTabProps = {}) {
  const [form, setForm] = useState<FormState>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState<"logo" | "banner" | null>(null);
  const [verification, setVerification] = useState<{
    status: "PENDING" | "VERIFIED" | "REJECTED";
    docUrl: string | null;
  }>({ status: "PENDING", docUrl: null });
  const [docUploading, setDocUploading] = useState(false);
  const [docError, setDocError] = useState("");

  // --- GSTIN auto-verification (gap-analysis item) ---
  const [gstin, setGstin] = useState<{
    status: "NOT_SUBMITTED" | "VERIFIED" | "INVALID";
    legalName: string | null;
    tradeName: string | null;
    registeredState: string | null;
    checkedAt: string | null;
  }>({ status: "NOT_SUBMITTED", legalName: null, tradeName: null, registeredState: null, checkedAt: null });
  const [gstinVerifying, setGstinVerifying] = useState(false);
  const [gstinError, setGstinError] = useState("");

  // --- Tiered trust badges (gap-analysis item) ---
  const [membershipTier, setMembershipTier] = useState<SellerProfile["membershipTier"]>("FREE");
  const [trustBadgeTier, setTrustBadgeTier] = useState<"NONE" | "TRUSTSEAL" | "VERIFIED_EXPORTER">("NONE");
  const [trustRequests, setTrustRequests] = useState<TrustBadgeRequest[]>([]);
  const [iecCode, setIecCode] = useState("");
  const [trustBusy, setTrustBusy] = useState<"TRUSTSEAL" | "VERIFIED_EXPORTER" | null>(null);
  const [trustError, setTrustError] = useState("");

  function refreshTrustRequests() {
    api.get<TrustBadgeRequest[]>("/sellers/me/trust-badge-requests").then((res) => setTrustRequests(res.data));
  }

  async function requestTrustBadge(tier: "TRUSTSEAL" | "VERIFIED_EXPORTER") {
    setTrustBusy(tier);
    setTrustError("");
    try {
      await api.post("/sellers/me/trust-badge-requests", {
        tier,
        ...(tier === "VERIFIED_EXPORTER" ? { iecCode: iecCode.trim() } : {}),
      });
      refreshTrustRequests();
    } catch (err: any) {
      setTrustError(err?.response?.data?.error ?? "Couldn't submit that request — try again.");
    } finally {
      setTrustBusy(null);
    }
  }

  const pendingTrustseal = trustRequests.find((r) => r.tier === "TRUSTSEAL" && r.status === "PENDING");
  const pendingExporter = trustRequests.find((r) => r.tier === "VERIFIED_EXPORTER" && r.status === "PENDING");
  const rejectedTrustseal = trustRequests.find((r) => r.tier === "TRUSTSEAL" && r.status === "REJECTED");
  const rejectedExporter = trustRequests.find((r) => r.tier === "VERIFIED_EXPORTER" && r.status === "REJECTED");
  const canRequestTrustseal = membershipTier === "GOLD" || membershipTier === "PLATINUM";

  function loadProfile() {
    return api.get<SellerProfile>("/sellers/me/profile").then((res) => {
      const s = res.data;
      setForm({
        companyName: s.companyName ?? "",
        gstNo: s.gstNo ?? "",
        address: s.address ?? "",
        city: s.city ?? "",
        state: s.state ?? "",
        aboutUs: s.aboutUs ?? "",
        yearsInBusiness: s.yearsInBusiness ? String(s.yearsInBusiness) : "",
        logoUrl: s.logoUrl ?? "",
        bannerUrl: s.bannerUrl ?? "",
      });
      setVerification({ status: s.verificationStatus ?? "PENDING", docUrl: s.verificationDocUrl ?? null });
      setGstin({
        status: s.gstinStatus ?? "NOT_SUBMITTED",
        legalName: s.gstinLegalName ?? null,
        tradeName: s.gstinTradeName ?? null,
        registeredState: s.gstinRegisteredState ?? null,
        checkedAt: s.gstinCheckedAt ?? null,
      });
      setMembershipTier(s.membershipTier ?? "FREE");
      setTrustBadgeTier(s.trustBadgeTier ?? "NONE");
    });
  }

  useEffect(() => {
    loadProfile().finally(() => setLoading(false));
    refreshTrustRequests();
  }, []);

  async function verifyGstin() {
    setGstinVerifying(true);
    setGstinError("");
    try {
      await api.post("/sellers/me/verify-gstin");
      await loadProfile();
    } catch (err: any) {
      setGstinError(err?.response?.data?.error ?? "Couldn't verify that GSTIN — try again.");
    } finally {
      setGstinVerifying(false);
    }
  }

  async function uploadVerificationDoc(file: File) {
    setDocUploading(true);
    setDocError("");
    try {
      const body = new FormData();
      body.append("verificationDoc", file);
      const uploadRes = await api.post("/uploads/verification-doc", body);
      await api.put("/sellers/me/verification-doc", { verificationDocUrl: uploadRes.data.url });
      setVerification({ status: "PENDING", docUrl: uploadRes.data.url });
    } catch (err: any) {
      const serverMessage = err?.response?.data?.error;
      setDocError(
        serverMessage
          ? `Upload failed — ${serverMessage}`
          : "Upload failed — JPEG/PNG/WEBP/GIF or PDF, max 50MB."
      );
    } finally {
      setDocUploading(false);
    }
  }

  async function uploadTo(field: "logoUrl" | "bannerUrl", file: File) {
    setUploading(field === "logoUrl" ? "logo" : "banner");
    setError("");
    try {
      const body = new FormData();
      body.append("image", file);
      const res = await api.post("/uploads/image", body);
      setForm((f) => ({ ...f, [field]: res.data.url }));
    } catch {
      setError("Image upload failed — check file type (JPEG/PNG/WEBP/GIF, max 50MB).");
    } finally {
      setUploading(null);
    }
  }

  async function save() {
    setSaving(true);
    setError("");
    setSaved(false);
    try {
      await api.put("/sellers/me/profile", {
        companyName: form.companyName || undefined,
        // Sent as "" (not undefined) when cleared, so the backend can tell
        // "no change" apart from "seller removed their GSTIN" — see
        // seller.routes.ts's PUT /me/profile.
        gstNo: form.gstNo,
        address: form.address || undefined,
        city: form.city || undefined,
        state: form.state || undefined,
        aboutUs: form.aboutUs || undefined,
        yearsInBusiness: form.yearsInBusiness ? Number(form.yearsInBusiness) : undefined,
        logoUrl: form.logoUrl || undefined,
        bannerUrl: form.bannerUrl || undefined,
      });
      // A changed gstNo triggers server-side auto-verification — reload so
      // the GSTIN card reflects the fresh status right away instead of
      // waiting for the next full page load.
      await loadProfile();
      await onProfileSaved?.();
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch {
      setError("Couldn't save your company profile. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <p className="text-sm text-gray-400">Loading…</p>;

  return (
    <div className="grid md:grid-cols-2 gap-6">
      <div className="card p-5 space-y-3">
        <h3 className="font-semibold text-sm">Company Profile</h3>

        <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">Company name</label>
        <input
          value={form.companyName}
          onChange={(e) => setForm({ ...form, companyName: e.target.value })}
          className="input-glass w-full"
        />

        <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">About Us</label>
        <textarea
          rows={4}
          value={form.aboutUs}
          onChange={(e) => setForm({ ...form, aboutUs: e.target.value })}
          placeholder="Tell buyers what your business does, your certifications, and what makes you trustworthy."
          className="input-glass w-full"
        />

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">GST number</label>
            <input
              value={form.gstNo}
              onChange={(e) => setForm({ ...form, gstNo: e.target.value })}
              className="input-glass w-full"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">Years in business</label>
            <input
              type="number"
              min={0}
              value={form.yearsInBusiness}
              onChange={(e) => setForm({ ...form, yearsInBusiness: e.target.value })}
              className="input-glass w-full"
            />
          </div>
        </div>

        <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">Address</label>
        <input
          value={form.address}
          onChange={(e) => setForm({ ...form, address: e.target.value })}
          className="input-glass w-full"
        />

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">City</label>
            <input
              value={form.city}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
              className="input-glass w-full"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">State</label>
            <input
              value={form.state}
              onChange={(e) => setForm({ ...form, state: e.target.value })}
              className="input-glass w-full"
            />
          </div>
        </div>

        {error && <p className="text-brand-red text-xs">{error}</p>}

        <button onClick={save} disabled={saving} className="btn-primary w-full flex items-center justify-center gap-1.5">
          {saved ? (
            <>
              <Check size={15} /> Saved
            </>
          ) : saving ? (
            "Saving…"
          ) : (
            "Save Profile"
          )}
        </button>
      </div>

      <div className="space-y-6">
        <div className="card p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-semibold text-sm">GST / KYC Verification</h3>
            <span
              className={`text-xs font-semibold px-2 py-1 rounded-full backdrop-blur-sm border ${
                verification.status === "VERIFIED"
                  ? "bg-brand-blue/15 text-brand-blue border-brand-blue/25"
                  : verification.status === "PENDING"
                  ? "bg-brand-yellow/25 text-brand-text dark:text-dark-text border-brand-yellow/30"
                  : "bg-brand-red/15 text-brand-red border-brand-red/25"
              }`}
            >
              {verification.status}
            </span>
          </div>
          {verification.status === "VERIFIED" && (
            <p className="text-xs text-gray-500 dark:text-dark-textMuted flex items-center gap-1 mb-3">
              <ShieldCheck size={13} className="text-brand-blue" /> Your storefront shows the Verified Supplier badge.
            </p>
          )}
          {verification.status === "REJECTED" && (
            <p className="text-brand-red text-xs mb-3">
              Your last submission was rejected. Upload a clearer scan of your GST certificate to resubmit.
            </p>
          )}
          {verification.status === "PENDING" && verification.docUrl && (
            <p className="text-xs text-gray-500 dark:text-dark-textMuted mb-3">Document submitted — awaiting admin review.</p>
          )}
          {verification.docUrl && (
            <button
              type="button"
              onClick={() => openProtectedFile(api, verification.docUrl!).catch(() => setDocError("Failed to open submitted document."))}
              className="text-xs text-brand-blue underline flex items-center gap-1 mb-3"
            >
              <FileText size={13} /> View submitted document
            </button>
          )}
          {docError && <p className="text-brand-red text-xs mb-2">{docError}</p>}
          <label className="btn-secondary text-sm cursor-pointer inline-block">
            {docUploading ? "Uploading…" : verification.docUrl ? "Resubmit GST certificate" : "Upload GST certificate"}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif,application/pdf"
              className="hidden"
              disabled={docUploading}
              onChange={(e) => e.target.files?.[0] && uploadVerificationDoc(e.target.files[0])}
            />
          </label>
        </div>

        <div className="card p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-semibold text-sm">GSTIN Auto-Verification</h3>
            <span
              className={`text-xs font-semibold px-2 py-1 rounded-full backdrop-blur-sm border ${
                gstin.status === "VERIFIED"
                  ? "bg-brand-blue/15 text-brand-blue border-brand-blue/25"
                  : gstin.status === "INVALID"
                  ? "bg-brand-red/15 text-brand-red border-brand-red/25"
                  : "bg-gray-100 dark:bg-dark-surface text-gray-500 dark:text-dark-textMuted border-gray-200 dark:border-dark-border"
              }`}
            >
              {gstin.status === "NOT_SUBMITTED" ? "Not checked" : gstin.status}
            </span>
          </div>
          <p className="text-xs text-gray-500 dark:text-dark-textMuted mb-3">
            Checks your GST number against the registry automatically — a verified, active GSTIN instantly grants the
            Verified Supplier badge above, no document upload or admin wait needed.
          </p>
          {gstin.status === "VERIFIED" && (
            <div className="text-xs text-gray-600 dark:text-dark-textMuted space-y-1 mb-3 bg-brand-blue/5 rounded-lg p-2.5">
              <p className="flex items-center gap-1.5 text-brand-blue font-semibold">
                <ShieldCheck size={13} /> Registration confirmed
              </p>
              {gstin.legalName && <p>Legal name: {gstin.legalName}</p>}
              {gstin.tradeName && <p>Trade name: {gstin.tradeName}</p>}
              {gstin.registeredState && <p>Registered in: {gstin.registeredState}</p>}
            </div>
          )}
          {gstin.status === "INVALID" && (
            <p className="text-brand-red text-xs flex items-center gap-1.5 mb-3">
              <AlertTriangle size={13} /> That GSTIN couldn't be verified — check the number in Company Profile above
              and try again.
            </p>
          )}
          {gstin.status === "NOT_SUBMITTED" && !form.gstNo && (
            <p className="text-xs text-gray-400 mb-3">Add a GST number in Company Profile to get verified.</p>
          )}
          {gstinError && <p className="text-brand-red text-xs mb-2">{gstinError}</p>}
          {form.gstNo && (
            <button
              onClick={verifyGstin}
              disabled={gstinVerifying}
              className="btn-secondary text-xs py-1.5 px-3 flex items-center gap-1.5"
            >
              <ScanSearch size={13} />
              {gstinVerifying ? "Verifying…" : gstin.status === "VERIFIED" ? "Re-check GSTIN" : "Verify GSTIN"}
            </button>
          )}
          {gstin.checkedAt && (
            <p className="text-[10px] text-gray-400 mt-2">
              Last checked {new Date(gstin.checkedAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
            </p>
          )}
        </div>

        <div className="card p-5">
          <h3 className="font-semibold text-sm mb-3">Tiered Trust Badges</h3>
          <p className="text-xs text-gray-500 dark:text-dark-textMuted mb-4">
            BharathMart-native verification seals shown on your storefront, Buy Box, and product cards — building on your free Business KYC Verified flag above.
          </p>

          {/* BharathAssure™ Verification Seal */}
          <div className="flex items-start justify-between gap-3 pb-4 mb-4 border-b border-gray-100">
            <div>
              <p className="text-sm font-semibold flex items-center gap-1.5">
                <BadgeCheck size={15} className="text-[#F97316]" /> BharathAssure™ Verified Seal
              </p>
              <p className="text-xs text-gray-500 dark:text-dark-textMuted mt-0.5">Audited plant/office &amp; Buyer Protection crest. Requires GST/KYC verification and a Gold or Platinum plan.</p>
              {trustBadgeTier === "TRUSTSEAL" || trustBadgeTier === "VERIFIED_EXPORTER" ? (
                <p className="text-xs text-brand-blue mt-1">Approved ✓</p>
              ) : pendingTrustseal ? (
                <p className="text-xs text-gray-500 dark:text-dark-textMuted mt-1">Request submitted — awaiting admin review.</p>
              ) : rejectedTrustseal ? (
                <p className="text-xs text-brand-red mt-1">
                  Last request rejected{rejectedTrustseal.note ? `: ${rejectedTrustseal.note}` : "."}
                </p>
              ) : verification.status !== "VERIFIED" ? (
                <p className="text-xs text-gray-400 mt-1">Complete GST/KYC verification first.</p>
              ) : !canRequestTrustseal ? (
                <p className="text-xs text-gray-400 mt-1">Upgrade to Gold or Platinum to unlock.</p>
              ) : null}
            </div>
            {trustBadgeTier === "NONE" && !pendingTrustseal && verification.status === "VERIFIED" && canRequestTrustseal && (
              <button
                onClick={() => requestTrustBadge("TRUSTSEAL")}
                disabled={trustBusy === "TRUSTSEAL"}
                className="btn-secondary text-xs py-1.5 px-3 shrink-0"
              >
                {trustBusy === "TRUSTSEAL" ? "Submitting…" : "Request BharathAssure"}
              </button>
            )}
          </div>

          {/* Global Exporter */}
          <div>
            <p className="text-sm font-semibold flex items-center gap-1.5">
              <Globe2 size={15} className="text-brand-blue" /> Global Exporter Seal
            </p>
            <p className="text-xs text-gray-500 dark:text-dark-textMuted mt-0.5">Requires BharathAssure™ approval and your Import Export Code (IEC).</p>
            {trustBadgeTier === "VERIFIED_EXPORTER" ? (
              <p className="text-xs text-brand-blue mt-1">Approved ✓</p>
            ) : pendingExporter ? (
              <p className="text-xs text-gray-500 dark:text-dark-textMuted mt-1">Request submitted — awaiting admin review.</p>
            ) : (
              <>
                {rejectedExporter && (
                  <p className="text-xs text-brand-red mt-1">
                    Last request rejected{rejectedExporter.note ? `: ${rejectedExporter.note}` : "."}
                  </p>
                )}
                {trustBadgeTier === "TRUSTSEAL" && (
                  <div className="flex gap-2 mt-2">
                    <input
                      value={iecCode}
                      onChange={(e) => setIecCode(e.target.value.toUpperCase())}
                      placeholder="IEC code"
                      className="input-glass flex-1 text-sm"
                    />
                    <button
                      onClick={() => requestTrustBadge("VERIFIED_EXPORTER")}
                      disabled={trustBusy === "VERIFIED_EXPORTER" || !iecCode.trim()}
                      className="btn-secondary text-xs py-1.5 px-3 shrink-0"
                    >
                      {trustBusy === "VERIFIED_EXPORTER" ? "Submitting…" : "Request"}
                    </button>
                  </div>
                )}
                {trustBadgeTier === "NONE" && (
                  <p className="text-xs text-gray-400 mt-1">Get BharathAssure™ approved first.</p>
                )}
              </>
            )}
          </div>
          {trustError && <p className="text-brand-red text-xs mt-3">{trustError}</p>}
        </div>

        <div className="card p-5">
          <h3 className="font-semibold text-sm mb-3">Logo</h3>
          <div className="flex items-center gap-4">
            <div className="w-20 h-20 rounded-full bg-brand-bg flex items-center justify-center overflow-hidden shrink-0">
              {form.logoUrl ? (
                <img src={form.logoUrl} alt="Company logo" className="w-full h-full object-cover" />
              ) : (
                <Building2 size={28} className="text-gray-300" />
              )}
            </div>
            <label className="btn-secondary text-sm cursor-pointer">
              {uploading === "logo" ? "Uploading…" : "Upload logo"}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                className="hidden"
                disabled={uploading !== null}
                onChange={(e) => e.target.files?.[0] && uploadTo("logoUrl", e.target.files[0])}
              />
            </label>
          </div>
        </div>

        <div className="card p-5">
          <h3 className="font-semibold text-sm mb-3">Storefront banner</h3>
          <div className="w-full h-28 rounded-lg bg-hero-gradient flex items-center justify-center overflow-hidden mb-3">
            {form.bannerUrl ? (
              <img src={form.bannerUrl} alt="Storefront banner" className="w-full h-full object-cover" />
            ) : (
              <ImageIcon size={28} className="text-white/70" />
            )}
          </div>
          <label className="btn-secondary text-sm cursor-pointer inline-block">
            {uploading === "banner" ? "Uploading…" : "Upload banner"}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              className="hidden"
              disabled={uploading !== null}
              onChange={(e) => e.target.files?.[0] && uploadTo("bannerUrl", e.target.files[0])}
            />
          </label>
        </div>
      </div>
    </div>
  );
}
