import { FormEvent, useEffect, useState } from "react";
import { Building2, ShieldCheck, MapPin, Plus, Trash2, CheckCircle2, Clock } from "lucide-react";
import { api } from "../../api/client";

interface DeliveryLoc {
  label: string;
  city: string;
  state: string;
  pincode: string;
}

interface BuyerProfileData {
  id: string;
  businessName: string;
  businessType: string;
  gstNo: string | null;
  gstVerificationStatus: string;
  gstVerificationSource: string;
  gstLegalName: string | null;
  registeredAddress: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  procurementPreferences: {
    preferredPaymentTerms?: string;
    typicalOrderFrequency?: string;
    qualityStandards?: string[];
  } | null;
  deliveryLocations: DeliveryLoc[] | null;
  verificationStatus: string;
  verificationNote: string | null;
}

interface PurchasingHistory {
  totalOrders: number;
  totalSpend: number;
  totalRfqs: number;
  acceptedQuotations: number;
}

export default function BuyerBusinessProfileTab() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [verifyingGst, setVerifyingGst] = useState(false);
  const [msg, setMsg] = useState<{ text: string; isError?: boolean } | null>(null);
  const [history, setHistory] = useState<PurchasingHistory>({
    totalOrders: 0,
    totalSpend: 0,
    totalRfqs: 0,
    acceptedQuotations: 0,
  });

  const [profileMeta, setProfileMeta] = useState<Partial<BuyerProfileData>>({});
  const [businessName, setBusinessName] = useState("");
  const [businessType, setBusinessType] = useState("PROPRIETORSHIP");
  const [gstNo, setGstNo] = useState("");
  const [registeredAddress, setRegisteredAddress] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [pincode, setPincode] = useState("");
  const [preferredPaymentTerms, setPreferredPaymentTerms] = useState("Escrow Milestone / Net-30");
  const [typicalOrderFrequency, setTypicalOrderFrequency] = useState("Monthly");
  const [qualityStandardsText, setQualityStandardsText] = useState("ISO 9001");
  const [deliveryLocations, setDeliveryLocations] = useState<DeliveryLoc[]>([]);
  const [newLoc, setNewLoc] = useState<DeliveryLoc>({ label: "", city: "", state: "", pincode: "" });

  async function load() {
    setLoading(true);
    try {
      const res = await api.get<{ profile: BuyerProfileData | null; purchasingHistory: PurchasingHistory }>(
        "/buyer-profile/me"
      );
      setHistory(res.data.purchasingHistory);
      const p = res.data.profile;
      if (p) {
        setProfileMeta(p);
        setBusinessName(p.businessName || "");
        setBusinessType(p.businessType || "PROPRIETORSHIP");
        setGstNo(p.gstNo || "");
        setRegisteredAddress(p.registeredAddress || "");
        setCity(p.city || "");
        setState(p.state || "");
        setPincode(p.pincode || "");
        setPreferredPaymentTerms(p.procurementPreferences?.preferredPaymentTerms || "Escrow Milestone / Net-30");
        setTypicalOrderFrequency(p.procurementPreferences?.typicalOrderFrequency || "Monthly");
        setQualityStandardsText((p.procurementPreferences?.qualityStandards || []).join(", "));
        setDeliveryLocations(Array.isArray(p.deliveryLocations) ? p.deliveryLocations : []);
      }
    } catch {
      // Initial empty state allowed
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    try {
      const res = await api.put("/buyer-profile/me", {
        businessName,
        businessType,
        gstNo: gstNo.trim() || undefined,
        registeredAddress: registeredAddress.trim() || undefined,
        city: city.trim() || undefined,
        state: state.trim() || undefined,
        pincode: pincode.trim() || undefined,
        procurementPreferences: {
          preferredPaymentTerms,
          typicalOrderFrequency,
          qualityStandards: qualityStandardsText
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
        },
        deliveryLocations,
      });
      setProfileMeta(res.data.profile);
      setMsg({ text: "Business profile updated securely." });
    } catch (err: any) {
      setMsg({ text: err?.response?.data?.error || "Could not save business profile.", isError: true });
    } finally {
      setSaving(false);
    }
  }

  async function handleVerifyGst() {
    setVerifyingGst(true);
    setMsg(null);
    try {
      const res = await api.post("/buyer-profile/me/verify-gst", { gstNo: gstNo.trim() || undefined });
      setProfileMeta(res.data.profile);
      setMsg({ text: res.data.verificationNotice || "GSTIN check completed." });
    } catch (err: any) {
      setMsg({ text: err?.response?.data?.error || "GST verification failed.", isError: true });
    } finally {
      setVerifyingGst(false);
    }
  }

  function addDeliveryLocation() {
    if (!newLoc.label.trim() || !newLoc.city.trim() || !/^\d{6}$/.test(newLoc.pincode.trim())) {
      setMsg({ text: "Provide location label, city, and valid 6-digit PIN code.", isError: true });
      return;
    }
    setDeliveryLocations((prev) => [...prev, { ...newLoc, pincode: newLoc.pincode.trim() }]);
    setNewLoc({ label: "", city: "", state: "", pincode: "" });
    setMsg(null);
  }

  if (loading) {
    return <div className="card p-6 text-sm text-gray-500">Loading Business Profile…</div>;
  }

  return (
    <div className="space-y-6">
      {/* B2B Purchasing Summary */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="card p-4">
          <p className="text-[11px] uppercase font-bold text-gray-500">Total B2B/Orders</p>
          <p className="text-xl font-black mt-1">{history.totalOrders}</p>
        </div>
        <div className="card p-4">
          <p className="text-[11px] uppercase font-bold text-gray-500">Total Procurement Spend</p>
          <p className="text-xl font-black text-emerald-600 mt-1">₹{history.totalSpend.toLocaleString("en-IN")}</p>
        </div>
        <div className="card p-4">
          <p className="text-[11px] uppercase font-bold text-gray-500">RFQs Posted</p>
          <p className="text-xl font-black mt-1">{history.totalRfqs}</p>
        </div>
        <div className="card p-4">
          <p className="text-[11px] uppercase font-bold text-gray-500">Accepted Quotations</p>
          <p className="text-xl font-black text-brand-blue mt-1">{history.acceptedQuotations}</p>
        </div>
      </div>

      <form onSubmit={handleSave} className="card p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/10 dark:border-white/10 pb-3">
          <div className="flex items-center gap-2">
            <Building2 size={18} className="text-brand-blue" />
            <div>
              <h2 className="font-bold text-base">Enterprise / Buyer Business Profile</h2>
              <p className="text-xs text-gray-500">Protected GST & procurement coordinates used for B2B RFQs & Tax Invoices</p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {profileMeta.verificationStatus === "VERIFIED" ? (
              <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-700 border border-emerald-200">
                <CheckCircle2 size={12} /> Verified Buyer
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 border border-amber-200">
                <Clock size={12} /> {profileMeta.verificationStatus || "PENDING"}
              </span>
            )}
            {profileMeta.gstVerificationStatus && profileMeta.gstVerificationStatus !== "NOT_SUBMITTED" && (
              <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                GST: {profileMeta.gstVerificationStatus} ({profileMeta.gstVerificationSource || "SELF_DECLARED"})
              </span>
            )}
          </div>
        </div>

        {msg && (
          <div
            className={`p-3 rounded-xl text-xs font-medium border ${
              msg.isError
                ? "bg-red-50 text-red-700 border-red-200"
                : "bg-emerald-50 text-emerald-700 border-emerald-200"
            }`}
          >
            {msg.text}
          </div>
        )}

        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="text-xs font-semibold block mb-1">Legal / Company Name *</label>
            <input
              required
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              placeholder="E.g. Shri Lakshmi Engineering Pvt Ltd"
              className="input-glass w-full"
            />
          </div>
          <div>
            <label className="text-xs font-semibold block mb-1">Business Entity Type</label>
            <select value={businessType} onChange={(e) => setBusinessType(e.target.value)} className="input-glass w-full">
              <option value="PROPRIETORSHIP">Sole Proprietorship</option>
              <option value="PARTNERSHIP">Partnership Firm</option>
              <option value="LLP">Limited Liability Partnership (LLP)</option>
              <option value="PVT_LTD">Private Limited (Pvt Ltd)</option>
              <option value="PUBLIC_LTD">Public Limited</option>
              <option value="GOVERNMENT">Government / PSU</option>
              <option value="OTHER">Other Enterprise</option>
            </select>
          </div>
        </div>

        <div className="grid sm:grid-cols-3 gap-3 items-end">
          <div className="sm:col-span-2">
            <label className="text-xs font-semibold block mb-1">15-Digit GSTIN (Optional for B2C, recommended for Input Tax Credit)</label>
            <input
              value={gstNo}
              onChange={(e) => setGstNo(e.target.value.toUpperCase())}
              maxLength={15}
              placeholder="33AABCT9843Z1Z8"
              className="input-glass w-full uppercase font-mono"
            />
          </div>
          <button
            type="button"
            disabled={verifyingGst || !gstNo.trim()}
            onClick={handleVerifyGst}
            className="btn-glass text-xs py-2.5 flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            <ShieldCheck size={14} className="text-brand-blue" />
            <span>{verifyingGst ? "Checking GSTIN…" : "Verify GSTIN"}</span>
          </button>
        </div>

        <div className="grid sm:grid-cols-4 gap-3">
          <div className="sm:col-span-2">
            <label className="text-xs font-semibold block mb-1">Registered Business Address</label>
            <input
              value={registeredAddress}
              onChange={(e) => setRegisteredAddress(e.target.value)}
              placeholder="Plot / Industrial Estate / Street"
              className="input-glass w-full"
            />
          </div>
          <div>
            <label className="text-xs font-semibold block mb-1">City</label>
            <input value={city} onChange={(e) => setCity(e.target.value)} placeholder="Coimbatore" className="input-glass w-full" />
          </div>
          <div>
            <label className="text-xs font-semibold block mb-1">PIN Code</label>
            <input
              value={pincode}
              onChange={(e) => setPincode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              placeholder="641022"
              className="input-glass w-full"
            />
          </div>
        </div>

        <div className="grid sm:grid-cols-3 gap-3 pt-2 border-t border-black/5 dark:border-white/10">
          <div>
            <label className="text-xs font-semibold block mb-1">Preferred Payment Terms</label>
            <input
              value={preferredPaymentTerms}
              onChange={(e) => setPreferredPaymentTerms(e.target.value)}
              className="input-glass w-full"
            />
          </div>
          <div>
            <label className="text-xs font-semibold block mb-1">Order Frequency</label>
            <select
              value={typicalOrderFrequency}
              onChange={(e) => setTypicalOrderFrequency(e.target.value)}
              className="input-glass w-full"
            >
              <option value="One-time CapEx">One-time CapEx</option>
              <option value="Monthly">Monthly Recurring</option>
              <option value="Quarterly">Quarterly Bulk</option>
              <option value="Annual Contract">Annual Rate Contract</option>
            </select>
          </div>
          <div>
            <label className="text-xs font-semibold block mb-1">Quality Standards Required</label>
            <input
              value={qualityStandardsText}
              onChange={(e) => setQualityStandardsText(e.target.value)}
              placeholder="ISO 9001, BIS, CE"
              className="input-glass w-full"
            />
          </div>
        </div>

        {/* Multi-Location Plant / Warehouse Delivery Hubs */}
        <div className="pt-2 border-t border-black/5 dark:border-white/10 space-y-3">
          <div className="flex items-center gap-1.5 text-xs font-bold">
            <MapPin size={14} className="text-brand-blue" />
            <span>Saved Plant / Delivery Locations ({deliveryLocations.length})</span>
          </div>
          {deliveryLocations.length > 0 && (
            <div className="grid sm:grid-cols-2 gap-2">
              {deliveryLocations.map((loc, idx) => (
                <div
                  key={`${loc.label}-${idx}`}
                  className="flex items-center justify-between p-2.5 rounded-xl bg-black/5 dark:bg-white/5 text-xs"
                >
                  <div>
                    <p className="font-semibold">{loc.label}</p>
                    <p className="text-gray-500">
                      {loc.city}, {loc.state} — {loc.pincode}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDeliveryLocations((prev) => prev.filter((_, i) => i !== idx))}
                    className="text-red-500 hover:underline p-1"
                    title="Remove location"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            <input
              placeholder="Site Label (Plant 1)"
              value={newLoc.label}
              onChange={(e) => setNewLoc((l) => ({ ...l, label: e.target.value }))}
              className="input-glass text-xs"
            />
            <input
              placeholder="City"
              value={newLoc.city}
              onChange={(e) => setNewLoc((l) => ({ ...l, city: e.target.value }))}
              className="input-glass text-xs"
            />
            <input
              placeholder="State"
              value={newLoc.state}
              onChange={(e) => setNewLoc((l) => ({ ...l, state: e.target.value }))}
              className="input-glass text-xs"
            />
            <input
              placeholder="PIN (6 digits)"
              value={newLoc.pincode}
              onChange={(e) => setNewLoc((l) => ({ ...l, pincode: e.target.value.replace(/\D/g, "").slice(0, 6) }))}
              className="input-glass text-xs"
            />
            <button type="button" onClick={addDeliveryLocation} className="btn-glass text-xs flex items-center justify-center gap-1">
              <Plus size={13} /> Add Site
            </button>
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <button type="submit" disabled={saving} className="btn-primary text-xs px-6 py-2.5 disabled:opacity-50">
            {saving ? "Saving…" : "Save Business Profile"}
          </button>
        </div>
      </form>
    </div>
  );
}
