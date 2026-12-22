import { FormEvent, useEffect, useState } from "react";
import { Award, Globe2, ShieldAlert, ShieldCheck, Trash2, UserPlus, Users } from "lucide-react";
import { api } from "../../api/client";
import { AlertBanner, EmptyState, SurfaceCard } from "../ui";

interface Props {
  mode: "team" | "brands" | "exporter";
}

export default function SellerEcosystemTab({ mode }: Props) {
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  // Team state
  const [members, setMembers] = useState<any[]>([]);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteName, setInviteName] = useState("");
  const [inviteRole, setInviteRole] = useState("LEAD_MANAGER");

  // Brand Registry state
  const [brands, setBrands] = useState<any[]>([]);
  const [claims, setClaims] = useState<any[]>([]);
  const [brandName, setBrandName] = useState("");
  const [trademarkNumber, setTrademarkNumber] = useState("");
  const [trademarkClass, setTrademarkClass] = useState("Class 7 (Machinery)");
  const [officialWebsite, setOfficialWebsite] = useState("");
  const [claimBrandId, setClaimBrandId] = useState("");
  const [claimProductId, setClaimProductId] = useState("");
  const [claimReason, setClaimReason] = useState("");

  // Exporter Desk state
  const [expProfile, setExpProfile] = useState<any>(null);
  const [iecCode, setIecCode] = useState("");
  const [exportReady, setExportReady] = useState(false);
  const [exportCountries, setExportCountries] = useState("");
  const [incoterms, setIncoterms] = useState("FOB, CIF, EXW");
  const [exportCerts, setExportCerts] = useState("ISO 9001, CE");
  const [primaryExportPort, setPrimaryExportPort] = useState("");
  const [intlLeads, setIntlLeads] = useState<any[]>([]);

  async function load() {
    setLoading(true);
    setError("");
    try {
      if (mode === "team") {
        const res = await api.get("/ecosystem/seller-team");
        setMembers(Array.isArray(res.data?.members) ? res.data.members : []);
      } else if (mode === "brands") {
        const res = await api.get("/ecosystem/brands/mine");
        setBrands(Array.isArray(res.data?.brands) ? res.data.brands : []);
        setClaims(Array.isArray(res.data?.claims) ? res.data.claims : []);
      } else if (mode === "exporter") {
        const [pRes, lRes] = await Promise.all([
          api.get("/ecosystem/exporter/profile"),
          api.get("/ecosystem/exporter/international-leads").catch(() => ({ data: [] })),
        ]);
        const p = pRes.data;
        setExpProfile(p);
        setIecCode(p?.iecCode || "");
        setExportReady(Boolean(p?.exportReady));
        setExportCountries(Array.isArray(p?.exportCountries) ? p.exportCountries.join(", ") : "");
        setIncoterms(Array.isArray(p?.acceptedIncoterms) && p.acceptedIncoterms.length ? p.acceptedIncoterms.join(", ") : "FOB, CIF");
        setExportCerts(Array.isArray(p?.exportCertifications) ? p.exportCertifications.join(", ") : "");
        setPrimaryExportPort(p?.primaryExportPort || "");
        setIntlLeads(Array.isArray(lRes.data) ? lRes.data : []);
      }
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to load panel data.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, [mode]);

  async function inviteStaff(e: FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    try {
      await api.post("/ecosystem/seller-team/invite", {
        invitedEmail: inviteEmail.trim(),
        fullName: inviteName.trim(),
        staffRole: inviteRole,
      });
      setInviteEmail("");
      setInviteName("");
      setNotice("Staff invitation saved. Existing users get immediate scoped access; new users auto-activate on signup.");
      await load();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Could not invite team member.");
    }
  }

  async function toggleMemberStatus(m: any) {
    setError("");
    try {
      await api.patch(`/ecosystem/seller-team/${m.id}`, {
        status: m.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE",
      });
      await load();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Could not update member.");
    }
  }

  async function removeMember(id: string) {
    setError("");
    try {
      await api.delete(`/ecosystem/seller-team/${id}`);
      await load();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Could not delete member.");
    }
  }

  async function registerBrand(e: FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    try {
      await api.post("/ecosystem/brands", {
        brandName: brandName.trim(),
        trademarkNumber: trademarkNumber.trim(),
        trademarkClass: trademarkClass.trim(),
        officialWebsite: officialWebsite.trim() || undefined,
      });
      setBrandName("");
      setTrademarkNumber("");
      setOfficialWebsite("");
      setNotice("Brand Trademark submitted for Admin / Compliance verification.");
      await load();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Brand submission failed.");
    }
  }

  async function fileClaim(e: FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    try {
      await api.post(`/ecosystem/brands/${claimBrandId}/claims`, {
        targetProductId: claimProductId.trim(),
        reason: claimReason.trim(),
      });
      setClaimProductId("");
      setClaimReason("");
      setNotice("IP / Counterfeit takedown claim submitted.");
      await load();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Could not file IP claim.");
    }
  }

  async function saveExporter(e: FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    try {
      const allowedIncoterms = ["EXW", "FCA", "FOB", "CIF", "CIP", "DAP", "DDP"];
      const parsedIncoterms = incoterms
        .split(",")
        .map((s) => s.trim().toUpperCase())
        .filter((s) => allowedIncoterms.includes(s));
      await api.put("/ecosystem/exporter/profile", {
        iecCode: iecCode.trim() || null,
        exportReady,
        exportCountries: exportCountries.split(",").map((s) => s.trim()).filter(Boolean),
        acceptedIncoterms: parsedIncoterms,
        exportCertifications: exportCerts.split(",").map((s) => s.trim()).filter(Boolean),
        primaryExportPort: primaryExportPort.trim() || null,
      });
      setNotice("Verified Exporter trade credentials updated.");
      await load();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Could not save exporter settings.");
    }
  }

  return (
    <div className="space-y-5">
      {notice && <AlertBanner tone="success" title="Success" message={notice} onDismiss={() => setNotice("")} />}
      {error && <AlertBanner tone="error" title="Error" message={error} onDismiss={() => setError("")} />}

      {loading ? (
        <SurfaceCard className="p-8 text-center text-sm text-slate-500">Loading workspace...</SurfaceCard>
      ) : mode === "team" ? (
        <>
          <SurfaceCard className="p-5 space-y-4">
            <div>
              <h2 className="font-bold text-base text-slate-900 dark:text-white flex items-center gap-2">
                <Users size={18} className="text-brand-blue" /> Seller Team &amp; Multi-User Permissions
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Invite sales reps, catalog editors, warehouse clerks, or finance staff with scoped Seller Central &amp; IndiaMART LMS permissions.
              </p>
            </div>
            <form onSubmit={inviteStaff} className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
              <input required value={inviteName} onChange={(e) => setInviteName(e.target.value)} placeholder="Staff Full Name" className="input-glass" />
              <input required type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder="staff@company.com" className="input-glass" />
              <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value)} className="input-glass">
                <option value="LEAD_MANAGER">LMS Lead &amp; RFQ Rep</option>
                <option value="CATALOG_EDITOR">Catalog &amp; Pricing Editor</option>
                <option value="ORDER_FULFILLER">Orders &amp; Dispatch Clerk</option>
                <option value="FINANCE_VIEWER">Accounts &amp; Finance Viewer</option>
                <option value="STORE_ADMIN">Store Co-Admin (Full)</option>
              </select>
              <button type="submit" className="btn-primary inline-flex items-center justify-center gap-1.5 py-2">
                <UserPlus size={14} /> Invite Staff Member
              </button>
            </form>
          </SurfaceCard>

          <SurfaceCard className="p-5 space-y-3">
            <h3 className="font-bold text-sm text-slate-900 dark:text-white">Assigned Team Members ({members.length})</h3>
            {members.length === 0 ? (
              <EmptyState icon={<Users size={24} />} title="No staff sub-users yet" description="Add your first sales executive or catalog manager above." />
            ) : (
              <div className="space-y-2.5">
                {members.map((m) => (
                  <div key={m.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <p className="font-bold text-slate-900 dark:text-white">
                        {m.fullName} <span className="font-normal text-slate-500">({m.invitedEmail})</span>
                      </p>
                      <p className="text-slate-500 mt-0.5">
                        Role: <strong>{m.staffRole}</strong> · Status: <strong className={m.status === "ACTIVE" ? "text-emerald-700" : "text-amber-700"}>{m.status}</strong>
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button type="button" onClick={() => toggleMemberStatus(m)} className="tab-glass text-xs">
                        {m.status === "ACTIVE" ? "Suspend" : "Activate"}
                      </button>
                      <button type="button" onClick={() => removeMember(m.id)} className="tab-glass text-xs text-red-600 inline-flex items-center gap-1">
                        <Trash2 size={12} /> Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </SurfaceCard>
        </>
      ) : mode === "brands" ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <SurfaceCard className="lg:col-span-5 p-5 space-y-4">
            <h2 className="font-bold text-base text-slate-900 dark:text-white flex items-center gap-2">
              <Award size={18} className="text-brand-orange" /> Amazon-Style Brand Registry
            </h2>
            <form onSubmit={registerBrand} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Registered Brand Name *</label>
                <input required value={brandName} onChange={(e) => setBrandName(e.target.value)} placeholder="e.g. TECHNOPAC" className="input-glass w-full" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Trademark Reg. No *</label>
                  <input required value={trademarkNumber} onChange={(e) => setTrademarkNumber(e.target.value)} placeholder="TM-IN-4829103" className="input-glass w-full" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Nice Class</label>
                  <input value={trademarkClass} onChange={(e) => setTrademarkClass(e.target.value)} className="input-glass w-full" />
                </div>
              </div>
              <div>
                <label className="block font-semibold mb-1">Official Brand Website</label>
                <input value={officialWebsite} onChange={(e) => setOfficialWebsite(e.target.value)} placeholder="https://technopac.net" className="input-glass w-full" />
              </div>
              <button type="submit" className="btn-primary w-full py-2">Enroll Brand Trademark</button>
            </form>

            {brands.some((b) => b.status === "VERIFIED") && (
              <>
                <hr className="border-slate-200 dark:border-slate-800" />
                <form onSubmit={fileClaim} className="space-y-2.5 text-xs">
                  <p className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <ShieldAlert size={15} className="text-red-600" /> Report Unauthorized / Counterfeit Listing
                  </p>
                  <select required value={claimBrandId} onChange={(e) => setClaimBrandId(e.target.value)} className="input-glass w-full">
                    <option value="">Select verified brand...</option>
                    {brands.filter((b) => b.status === "VERIFIED").map((b) => (
                      <option key={b.id} value={b.id}>{b.brandName} ({b.trademarkNumber})</option>
                    ))}
                  </select>
                  <input required value={claimProductId} onChange={(e) => setClaimProductId(e.target.value)} placeholder="Infringing Product ID" className="input-glass w-full" />
                  <textarea required rows={2} value={claimReason} onChange={(e) => setClaimReason(e.target.value)} placeholder="Describe trademark violation / counterfeit details" className="input-glass w-full" />
                  <button type="submit" className="btn-blue w-full py-2">Submit IP Violation Claim</button>
                </form>
              </>
            )}
          </SurfaceCard>

          <SurfaceCard className="lg:col-span-7 p-5 space-y-4">
            <h3 className="font-bold text-sm text-slate-900 dark:text-white">Enrolled Brands ({brands.length})</h3>
            {brands.length === 0 ? (
              <EmptyState icon={<ShieldCheck size={24} />} title="No registered trademarks yet" description="Enroll your trademark to unlock Verified Brand protection against hijackers." />
            ) : (
              <div className="space-y-2.5">
                {brands.map((b) => (
                  <div key={b.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <p className="font-bold text-slate-900 dark:text-white">{b.brandName} · <span className="font-mono text-slate-500">{b.trademarkNumber}</span></p>
                      <p className="text-slate-500">{b.trademarkClass} ({b.jurisdiction})</p>
                    </div>
                    <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${b.status === "VERIFIED" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>
                      {b.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
            {claims.length > 0 && (
              <div className="pt-2 space-y-2">
                <h4 className="font-bold text-xs uppercase text-slate-500">IP Claims History ({claims.length})</h4>
                {claims.map((c) => (
                  <div key={c.id} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/40 text-xs flex justify-between">
                    <span>{c.brand?.brandName} vs {c.targetProduct?.name || c.targetProductId}</span>
                    <span className="font-bold">{c.status}</span>
                  </div>
                ))}
              </div>
            )}
          </SurfaceCard>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <SurfaceCard className="lg:col-span-6 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-base text-slate-900 dark:text-white flex items-center gap-2">
                <Globe2 size={18} className="text-brand-blue" /> IndiaMART Verified Exporter Desk
              </h2>
              <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-blue-50 text-blue-700">
                Readiness: {expProfile?.readinessScore ?? 0}%
              </span>
            </div>
            <form onSubmit={saveExporter} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">DGFT IEC Code</label>
                  <input value={iecCode} onChange={(e) => setIecCode(e.target.value)} placeholder="3310023780" className="input-glass w-full" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Primary Dispatch Seaport / ICD</label>
                  <input value={primaryExportPort} onChange={(e) => setPrimaryExportPort(e.target.value)} placeholder="Chennai Port / Nhava Sheva" className="input-glass w-full" />
                </div>
              </div>
              <div>
                <label className="block font-semibold mb-1">Target Export Countries (comma-separated)</label>
                <input value={exportCountries} onChange={(e) => setExportCountries(e.target.value)} placeholder="UAE, Kenya, Sri Lanka, Saudi Arabia" className="input-glass w-full" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Accepted Incoterms</label>
                  <input value={incoterms} onChange={(e) => setIncoterms(e.target.value)} placeholder="EXW, FOB, CIF, DDP" className="input-glass w-full" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Export Quality Certifications</label>
                  <input value={exportCerts} onChange={(e) => setExportCerts(e.target.value)} placeholder="ISO 9001, CE, APEDA" className="input-glass w-full" />
                </div>
              </div>
              <label className="flex items-center gap-2 font-semibold cursor-pointer">
                <input type="checkbox" checked={exportReady} onChange={(e) => setExportReady(e.target.checked)} />
                Accepting International Export Quotes &amp; Overseas RFQs
              </label>
              <button type="submit" className="btn-primary w-full py-2">Save Export Credentials</button>
            </form>
          </SurfaceCard>

          <SurfaceCard className="lg:col-span-6 p-5 space-y-3">
            <h3 className="font-bold text-sm text-slate-900 dark:text-white">International &amp; Export BuyLeads ({intlLeads.length})</h3>
            {intlLeads.length === 0 ? (
              <EmptyState icon={<Globe2 size={24} />} title="No open export leads right now" description="Overseas RFQs and FOB/CIF trade requirements match here automatically." />
            ) : (
              <div className="space-y-2.5">
                {intlLeads.map((r) => (
                  <div key={r.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs space-y-1">
                    <p className="font-bold text-slate-900 dark:text-white">{r.title}</p>
                    <p className="text-slate-500">
                      Destination: {r.deliveryCity || "Export"} · Qty: {r.quantity} {r.unit} · Category: {r.category?.name || "Machinery"}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </SurfaceCard>
        </div>
      )}
    </div>
  );
}
