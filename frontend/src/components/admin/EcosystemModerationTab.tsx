import { useEffect, useState } from "react";
import { Award, CheckCircle2, ShieldAlert, Truck, Users } from "lucide-react";
import { api } from "../../api/client";
import { useAuthStore } from "../../store/authStore";
import { AlertBanner, SurfaceCard } from "../ui";

export default function EcosystemModerationTab() {
  const { user } = useAuthStore();
  const role = user?.role || "";
  const canModerateBrands = ["ADMIN", "SUPER_ADMIN", "COMPLIANCE_OFFICER", "CATALOGUE_MANAGER"].includes(role);
  const canVerifyFleet = ["ADMIN", "SUPER_ADMIN", "LOGISTICS_MANAGER", "WAREHOUSE_MANAGER"].includes(role);
  const canSettleAffiliates = ["ADMIN", "SUPER_ADMIN", "FINANCE_ADMIN", "FINANCE_OFFICER"].includes(role);
  const canViewAffiliates = canSettleAffiliates || role === "MARKETING_MANAGER";

  const [subTab, setSubTab] = useState<"brands" | "fleet" | "affiliates">(
    canModerateBrands ? "brands" : canVerifyFleet ? "fleet" : "affiliates"
  );
  const [brands, setBrands] = useState<any[]>([]);
  const [claims, setClaims] = useState<any[]>([]);
  const [partners, setPartners] = useState<any[]>([]);
  const [affiliates, setAffiliates] = useState<any[]>([]);
  const [commissions, setCommissions] = useState<any[]>([]);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  async function loadAll() {
    setError("");
    const tasks: Promise<any>[] = [];
    if (canModerateBrands) {
      tasks.push(
        api.get("/ecosystem/admin/brands").then((r) => {
          setBrands(r.data?.brands || []);
          setClaims(r.data?.claims || []);
        }).catch((err: any) => setError(err?.response?.data?.error || "Could not load Brand Registry queue."))
      );
    }
    if (canVerifyFleet) {
      tasks.push(
        api.get("/ecosystem/admin/delivery-partners").then((r) => setPartners(r.data || [])).catch((err: any) => setError(err?.response?.data?.error || "Could not load delivery partners."))
      );
    }
    if (canViewAffiliates) {
      tasks.push(
        api.get("/ecosystem/admin/affiliates").then((r) => {
          setAffiliates(r.data?.affiliates || []);
          setCommissions(r.data?.pendingCommissions || []);
        }).catch((err: any) => setError(err?.response?.data?.error || "Could not load affiliate queue."))
      );
    }
    await Promise.all(tasks);
  }

  useEffect(() => {
    loadAll();
  }, [role]);

  async function moderateBrand(id: string, status: "VERIFIED" | "REJECTED" | "REVOKED") {
    try {
      await api.patch(`/ecosystem/admin/brands/${id}/moderate`, { status });
      setNotice(`Brand Registry status updated to ${status}.`);
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Could not update brand status.");
    }
  }

  async function resolveClaim(id: string, status: "REMOVED" | "DISMISSED") {
    try {
      await api.patch(`/ecosystem/admin/brand-claims/${id}`, { status });
      setNotice(`IP claim marked ${status}.`);
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Could not update claim.");
    }
  }

  async function verifyPartner(id: string, verificationStatus: "VERIFIED" | "REJECTED" | "SUSPENDED") {
    try {
      await api.patch(`/ecosystem/admin/delivery-partners/${id}/verify`, { verificationStatus });
      setNotice(`Carrier partner status updated to ${verificationStatus}.`);
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Could not verify carrier.");
    }
  }

  async function settleCommission(id: string, status: "APPROVED" | "PAID") {
    try {
      await api.patch(`/ecosystem/admin/affiliates/commissions/${id}/settle`, {
        status,
        payoutRef: status === "PAID" ? `AFF-PAY-${Date.now().toString(36).toUpperCase()}` : undefined,
      });
      setNotice(`Affiliate commission updated to ${status}.`);
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Could not settle commission.");
    }
  }

  return (
    <div className="space-y-5">
      {notice && <AlertBanner tone="success" title="Updated" message={notice} onDismiss={() => setNotice("")} />}
      {error && <AlertBanner tone="error" title="Error" message={error} onDismiss={() => setError("")} />}

      <div className="flex flex-wrap gap-2">
        {canModerateBrands && (
          <button type="button" onClick={() => setSubTab("brands")} className={subTab === "brands" ? "tab-glass-active text-xs" : "tab-glass text-xs"}>
            <Award size={14} className="inline mr-1" /> Brand Registry &amp; IP ({brands.length})
          </button>
        )}
        {canVerifyFleet && (
          <button type="button" onClick={() => setSubTab("fleet")} className={subTab === "fleet" ? "tab-glass-active text-xs" : "tab-glass text-xs"}>
            <Truck size={14} className="inline mr-1" /> Fleet &amp; Relay Carriers ({partners.length})
          </button>
        )}
        {canViewAffiliates && (
          <button type="button" onClick={() => setSubTab("affiliates")} className={subTab === "affiliates" ? "tab-glass-active text-xs" : "tab-glass text-xs"}>
            <Users size={14} className="inline mr-1" /> Associates &amp; Payouts ({affiliates.length})
          </button>
        )}
      </div>

      {subTab === "brands" && canModerateBrands && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <SurfaceCard className="p-5 space-y-3">
            <h3 className="font-bold text-sm">Trademark Registry Applications</h3>
            {brands.length === 0 ? (
              <p className="text-xs text-slate-500">No brand applications in queue.</p>
            ) : (
              brands.map((b) => (
                <div key={b.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs flex flex-wrap justify-between gap-2">
                  <div>
                    <p className="font-bold">{b.brandName} ({b.trademarkNumber})</p>
                    <p className="text-slate-500">{b.seller?.companyName} · {b.trademarkClass} · <strong>{b.status}</strong></p>
                  </div>
                  <div className="flex gap-1.5">
                    <button type="button" onClick={() => moderateBrand(b.id, "VERIFIED")} className="btn-primary px-2.5 py-1 text-[11px]">Verify</button>
                    <button type="button" onClick={() => moderateBrand(b.id, "REJECTED")} className="tab-glass text-[11px]">Reject</button>
                  </div>
                </div>
              ))
            )}
          </SurfaceCard>
          <SurfaceCard className="p-5 space-y-3">
            <h3 className="font-bold text-sm flex items-center gap-1.5"><ShieldAlert size={15} className="text-red-600" /> Counterfeit &amp; IP Claims</h3>
            {claims.length === 0 ? (
              <p className="text-xs text-slate-500">No open IP infringement claims.</p>
            ) : (
              claims.map((c) => (
                <div key={c.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs space-y-1.5">
                  <p className="font-bold">{c.brand?.brandName} vs {c.targetProduct?.name}</p>
                  <p className="text-slate-500">{c.reason} · Status: <strong>{c.status}</strong></p>
                  {c.status === "OPEN" && (
                    <div className="flex gap-2">
                      <button type="button" onClick={() => resolveClaim(c.id, "REMOVED")} className="btn-primary px-2.5 py-1 text-[11px]">Remove Listing</button>
                      <button type="button" onClick={() => resolveClaim(c.id, "DISMISSED")} className="tab-glass text-[11px]">Dismiss</button>
                    </div>
                  )}
                </div>
              ))
            )}
          </SurfaceCard>
        </div>
      )}

      {subTab === "fleet" && canVerifyFleet && (
        <SurfaceCard className="p-5 space-y-3">
          <h3 className="font-bold text-sm">Delivery &amp; Fleet Partner Verification Queue</h3>
          {partners.length === 0 ? (
            <p className="text-xs text-slate-500">No delivery/fleet partner applications yet.</p>
          ) : (
            <div className="space-y-2.5">
              {partners.map((p) => (
                <div key={p.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-bold">{p.fullName} · {p.vehicleType} ({p.vehicleRegNumber})</p>
                    <p className="text-slate-500">
                      {p.phone} · Cities: {(p.operatingCities || []).join(", ")} · Status: <strong>{p.verificationStatus}</strong> · Assignments: {p._count?.assignments || 0}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => verifyPartner(p.id, "VERIFIED")} className="btn-primary px-3 py-1 text-[11px]">Verify Carrier</button>
                    <button type="button" onClick={() => verifyPartner(p.id, "REJECTED")} className="tab-glass text-[11px]">Reject</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </SurfaceCard>
      )}

      {subTab === "affiliates" && canViewAffiliates && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <SurfaceCard className="p-5 space-y-3">
            <h3 className="font-bold text-sm">Enrolled Associates &amp; Creators ({affiliates.length})</h3>
            {affiliates.map((a) => (
              <div key={a.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs flex justify-between">
                <div>
                  <p className="font-bold">{a.channelName} ({a.affiliateCode})</p>
                  <p className="text-slate-500">{a.platformType} · Clicks: {a.totalClicks} · Orders: {a.totalOrders}</p>
                </div>
                <span className="font-bold text-emerald-700">₹{a.totalEarnedInr.toLocaleString("en-IN")}</span>
              </div>
            ))}
          </SurfaceCard>
          <SurfaceCard className="p-5 space-y-3">
            <h3 className="font-bold text-sm">Affiliate Commissions &amp; Settlements</h3>
            {commissions.length === 0 ? (
              <p className="text-xs text-slate-500">No attributed affiliate orders recorded yet.</p>
            ) : (
              commissions.map((c) => (
                <div key={c.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs flex flex-wrap justify-between items-center gap-2">
                  <div>
                    <p className="font-bold">{c.affiliate?.channelName} · #{c.orderId.slice(-8)}</p>
                    <p className="text-slate-500">Commission: ₹{c.commissionInr} ({c.status})</p>
                  </div>
                  {canSettleAffiliates && c.status !== "PAID" && (
                    <div className="flex gap-1.5">
                      {c.status === "PENDING" && (
                        <button type="button" onClick={() => settleCommission(c.id, "APPROVED")} className="tab-glass text-[11px]">Approve</button>
                      )}
                      <button type="button" onClick={() => settleCommission(c.id, "PAID")} className="btn-primary px-2.5 py-1 text-[11px] inline-flex items-center gap-1">
                        <CheckCircle2 size={12} /> Mark Paid
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </SurfaceCard>
        </div>
      )}
    </div>
  );
}
