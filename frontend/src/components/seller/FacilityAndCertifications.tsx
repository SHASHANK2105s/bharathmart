import { useEffect, useState } from "react";
import { Factory, Award, Plus, X } from "lucide-react";
import { api } from "../../api/client";

// Deployment-readiness gap-analysis item (IndiaMART-parity): factory/
// facility media + admin-verified certifications, the other half of
// "B2B trust signals" this project already mostly has (TrustSEAL,
// Verified Exporter, response-rate badge). Kept as a separate
// self-contained component rather than folding into CompanyProfileTab.tsx
// directly — that file is already 500+ lines managing its own form state,
// and this section has a genuinely different save lifecycle (facility
// media saves immediately via its own PUT call; certifications are a
// list with independent submit-then-await-admin-review state, not a
// field in a single "Save profile" form).

interface Certification {
  id: string;
  name: string;
  issuingBody: string | null;
  documentUrl: string | null;
  status: "PENDING" | "VERIFIED" | "REJECTED";
  createdAt: string;
}

const STATUS_STYLES: Record<Certification["status"], string> = {
  PENDING: "bg-brand-yellow/20 text-brand-text dark:text-dark-text",
  VERIFIED: "bg-green-600/10 text-green-700",
  REJECTED: "bg-gray-500/10 text-gray-500",
};

export default function FacilityAndCertifications() {
  const [facilityPhotos, setFacilityPhotos] = useState<string[]>([]);
  const [facilityVideoUrl, setFacilityVideoUrl] = useState("");
  const [photoUploading, setPhotoUploading] = useState(false);
  const [mediaSaving, setMediaSaving] = useState(false);
  const [mediaSaved, setMediaSaved] = useState(false);

  const [certifications, setCertifications] = useState<Certification[]>([]);
  const [showCertForm, setShowCertForm] = useState(false);
  const [certName, setCertName] = useState("");
  const [certIssuingBody, setCertIssuingBody] = useState("");
  const [certDocUrl, setCertDocUrl] = useState("");
  const [certDocUploading, setCertDocUploading] = useState(false);
  const [certSubmitting, setCertSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    api
      .get("/sellers/me/profile")
      .then((res) => {
        setFacilityPhotos(res.data.facilityPhotos ?? []);
        setFacilityVideoUrl(res.data.facilityVideoUrl ?? "");
      })
      .catch((err: any) => setErrorMsg(err?.response?.data?.error || "Could not load facility profile."));
    api
      .get("/sellers/me/certifications")
      .then((res) => setCertifications(res.data))
      .catch((err: any) => setErrorMsg(err?.response?.data?.error || "Could not load certifications."));
  }, []);

  async function addPhoto(file: File) {
    setPhotoUploading(true);
    setErrorMsg("");
    try {
      const body = new FormData();
      body.append("image", file);
      const res = await api.post("/uploads/image", body);
      setFacilityPhotos((prev) => [...prev, res.data.url]);
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || "Photo upload failed.");
    } finally {
      setPhotoUploading(false);
    }
  }

  function removePhoto(url: string) {
    setFacilityPhotos((prev) => prev.filter((p) => p !== url));
  }

  async function saveMedia() {
    setMediaSaving(true);
    setMediaSaved(false);
    setErrorMsg("");
    try {
      await api.put("/sellers/me/profile", { facilityPhotos, facilityVideoUrl: facilityVideoUrl || undefined });
      setMediaSaved(true);
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || "Could not save facility media.");
    } finally {
      setMediaSaving(false);
    }
  }

  async function uploadCertDoc(file: File) {
    setCertDocUploading(true);
    setErrorMsg("");
    try {
      const body = new FormData();
      body.append("verificationDoc", file);
      const res = await api.post("/uploads/verification-doc", body);
      setCertDocUrl(res.data.url);
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || "Certificate document upload failed.");
    } finally {
      setCertDocUploading(false);
    }
  }

  async function submitCertification() {
    if (!certName.trim()) return;
    setCertSubmitting(true);
    setErrorMsg("");
    try {
      const res = await api.post("/sellers/me/certifications", {
        name: certName,
        issuingBody: certIssuingBody || undefined,
        documentUrl: certDocUrl || undefined,
      });
      setCertifications((prev) => [res.data, ...prev]);
      setCertName("");
      setCertIssuingBody("");
      setCertDocUrl("");
      setShowCertForm(false);
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || "Failed to submit certification.");
    } finally {
      setCertSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      {errorMsg && (
        <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      )}
      <div className="card p-5">
        <h3 className="font-semibold text-sm mb-1 flex items-center gap-2">
          <Factory size={16} className="text-brand-blue" /> Factory / Facility Media
        </h3>
        <p className="text-xs text-gray-500 dark:text-dark-textMuted mb-3">
          Shown on your storefront — buyers on B2B platforms consistently trust listings with real facility photos
          more than text-only profiles.
        </p>
        <div className="flex flex-wrap gap-2 mb-3">
          {facilityPhotos.map((url) => (
            <div key={url} className="relative">
              <img src={url} alt="Facility" className="w-20 h-20 object-cover rounded-lg" />
              <button
                onClick={() => removePhoto(url)}
                className="absolute -top-1.5 -right-1.5 bg-brand-red text-white rounded-full w-5 h-5 flex items-center justify-center"
              >
                <X size={12} />
              </button>
            </div>
          ))}
          {facilityPhotos.length < 10 && (
            <label className="w-20 h-20 rounded-lg border-2 border-dashed border-gray-300 dark:border-dark-border flex items-center justify-center cursor-pointer text-gray-400">
              {photoUploading ? "…" : <Plus size={20} />}
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => e.target.files?.[0] && addPhoto(e.target.files[0])}
              />
            </label>
          )}
        </div>
        <input
          value={facilityVideoUrl}
          onChange={(e) => setFacilityVideoUrl(e.target.value)}
          placeholder="Facility tour video URL (YouTube, Vimeo, etc.)"
          className="input-glass text-sm w-full mb-3"
        />
        <button onClick={saveMedia} disabled={mediaSaving} className="btn-primary text-xs py-2 px-4">
          {mediaSaving ? "Saving…" : "Save facility media"}
        </button>
        {mediaSaved && <span className="text-xs text-green-600 ml-2">Saved</span>}
      </div>

      <div className="card p-5">
        <div className="flex items-center justify-between mb-1">
          <h3 className="font-semibold text-sm flex items-center gap-2">
            <Award size={16} className="text-brand-blue" /> Certifications
          </h3>
          <button onClick={() => setShowCertForm((v) => !v)} className="text-xs text-brand-blue underline">
            {showCertForm ? "Cancel" : "+ Add certification"}
          </button>
        </div>
        <p className="text-xs text-gray-500 dark:text-dark-textMuted mb-3">
          ISO, ISI, or other quality certifications — reviewed by our team before showing publicly, so buyers can
          trust what's displayed.
        </p>

        {showCertForm && (
          <div className="p-3 rounded-lg bg-gray-50 dark:bg-dark-border/40 space-y-2 mb-3">
            <input
              value={certName}
              onChange={(e) => setCertName(e.target.value)}
              placeholder="Certification name (e.g. ISO 9001:2015)"
              className="input-glass text-sm w-full"
            />
            <input
              value={certIssuingBody}
              onChange={(e) => setCertIssuingBody(e.target.value)}
              placeholder="Issuing body (optional)"
              className="input-glass text-sm w-full"
            />
            <label className="text-xs text-brand-blue underline cursor-pointer">
              {certDocUploading ? "Uploading…" : certDocUrl ? "Document attached ✓" : "Attach certificate document"}
              <input
                type="file"
                accept="image/*,application/pdf"
                className="hidden"
                onChange={(e) => e.target.files?.[0] && uploadCertDoc(e.target.files[0])}
              />
            </label>
            <button
              onClick={submitCertification}
              disabled={certSubmitting || !certName.trim()}
              className="btn-primary text-xs py-2 px-4 block"
            >
              {certSubmitting ? "Submitting…" : "Submit for review"}
            </button>
          </div>
        )}

        <div className="space-y-2">
          {certifications.map((c) => (
            <div key={c.id} className="flex items-center justify-between text-sm p-2 rounded-lg bg-gray-50 dark:bg-dark-border/30">
              <div>
                <p className="font-medium">{c.name}</p>
                {c.issuingBody && <p className="text-xs text-gray-500 dark:text-dark-textMuted">{c.issuingBody}</p>}
              </div>
              <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${STATUS_STYLES[c.status]}`}>
                {c.status}
              </span>
            </div>
          ))}
          {certifications.length === 0 && <p className="text-xs text-gray-400">No certifications submitted yet.</p>}
        </div>
      </div>
    </div>
  );
}
