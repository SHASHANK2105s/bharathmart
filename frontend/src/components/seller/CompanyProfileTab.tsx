import { useEffect, useState } from "react";
import { Building2, Image as ImageIcon, Check, ShieldCheck, FileText } from "lucide-react";
import { api } from "../../api/client";
import { SellerProfile } from "../../types";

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

export default function CompanyProfileTab() {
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

  useEffect(() => {
    api
      .get<SellerProfile>("/sellers/me/profile")
      .then((res) => {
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
      })
      .finally(() => setLoading(false));
  }, []);

  async function uploadVerificationDoc(file: File) {
    setDocUploading(true);
    setDocError("");
    try {
      const body = new FormData();
      body.append("verificationDoc", file);
      const uploadRes = await api.post("/uploads/verification-doc", body);
      await api.put("/sellers/me/verification-doc", { verificationDocUrl: uploadRes.data.url });
      setVerification({ status: "PENDING", docUrl: uploadRes.data.url });
    } catch {
      setDocError("Upload failed — JPEG/PNG/WEBP/GIF or PDF, max 10MB.");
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
      setError("Image upload failed — check file type (JPEG/PNG/WEBP/GIF, max 10MB).");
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
        gstNo: form.gstNo || undefined,
        address: form.address || undefined,
        city: form.city || undefined,
        state: form.state || undefined,
        aboutUs: form.aboutUs || undefined,
        yearsInBusiness: form.yearsInBusiness ? Number(form.yearsInBusiness) : undefined,
        logoUrl: form.logoUrl || undefined,
        bannerUrl: form.bannerUrl || undefined,
      });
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

        <label className="block text-xs font-semibold text-brand-text/70">Company name</label>
        <input
          value={form.companyName}
          onChange={(e) => setForm({ ...form, companyName: e.target.value })}
          className="input-glass w-full"
        />

        <label className="block text-xs font-semibold text-brand-text/70">About Us</label>
        <textarea
          rows={4}
          value={form.aboutUs}
          onChange={(e) => setForm({ ...form, aboutUs: e.target.value })}
          placeholder="Tell buyers what your business does, your certifications, and what makes you trustworthy."
          className="input-glass w-full"
        />

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-xs font-semibold text-brand-text/70">GST number</label>
            <input
              value={form.gstNo}
              onChange={(e) => setForm({ ...form, gstNo: e.target.value })}
              className="input-glass w-full"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-brand-text/70">Years in business</label>
            <input
              type="number"
              min={0}
              value={form.yearsInBusiness}
              onChange={(e) => setForm({ ...form, yearsInBusiness: e.target.value })}
              className="input-glass w-full"
            />
          </div>
        </div>

        <label className="block text-xs font-semibold text-brand-text/70">Address</label>
        <input
          value={form.address}
          onChange={(e) => setForm({ ...form, address: e.target.value })}
          className="input-glass w-full"
        />

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-xs font-semibold text-brand-text/70">City</label>
            <input
              value={form.city}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
              className="input-glass w-full"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-brand-text/70">State</label>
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
                  ? "bg-brand-yellow/25 text-brand-text border-brand-yellow/30"
                  : "bg-brand-red/15 text-brand-red border-brand-red/25"
              }`}
            >
              {verification.status}
            </span>
          </div>
          {verification.status === "VERIFIED" && (
            <p className="text-xs text-gray-500 flex items-center gap-1 mb-3">
              <ShieldCheck size={13} className="text-brand-blue" /> Your storefront shows the Verified Supplier badge.
            </p>
          )}
          {verification.status === "REJECTED" && (
            <p className="text-brand-red text-xs mb-3">
              Your last submission was rejected. Upload a clearer scan of your GST certificate to resubmit.
            </p>
          )}
          {verification.status === "PENDING" && verification.docUrl && (
            <p className="text-xs text-gray-500 mb-3">Document submitted — awaiting admin review.</p>
          )}
          {verification.docUrl && (
            <a
              href={verification.docUrl}
              target="_blank"
              rel="noreferrer"
              className="text-xs text-brand-blue underline flex items-center gap-1 mb-3"
            >
              <FileText size={13} /> View submitted document
            </a>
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
