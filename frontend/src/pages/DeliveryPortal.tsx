import { FormEvent, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Truck,
  MapPin,
  CheckCircle2,
  PackageCheck,
  Clock,
  ShieldCheck,
  Navigation,
} from "lucide-react";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";
import { AlertBanner, KpiCard, PageHeader, SurfaceCard, EmptyState } from "../components/ui";
import { useSeo } from "../utils/useSeo";

interface OpenLoad {
  orderId: string;
  status: string;
  pickupCity: string;
  pickupState: string;
  sellerName: string;
  dropCity: string;
  dropState: string;
  dropPincode: string;
  itemCount: number;
  estimatedPayoutInr: number;
}

interface DeliveryAssignmentItem {
  id: string;
  orderId: string;
  pickupCity: string;
  dropCity: string;
  payoutInr: number;
  status: string;
  podNote?: string | null;
  claimedAt: string;
  deliveredAt?: string | null;
  order?: {
    id: string;
    status: string;
    totalAmount: number;
    seller?: { companyName: string };
  };
}

interface PartnerProfileData {
  id: string;
  fullName: string;
  phone: string;
  vehicleType: string;
  vehicleRegNumber: string;
  licenseNumber?: string | null;
  operatingCities: string[];
  isAvailable: boolean;
  verificationStatus: "PENDING" | "VERIFIED" | "REJECTED" | "SUSPENDED";
  totalDeliveries: number;
  rating: number;
  assignments: DeliveryAssignmentItem[];
}

export default function DeliveryPortal() {
  useSeo({ title: "Fleet & Delivery Partner Portal", robots: "noindex,nofollow" });
  const { user } = useAuthStore();
  const [loading, setLoading] = useState(true);
  const [enrolled, setEnrolled] = useState(false);
  const [profile, setProfile] = useState<PartnerProfileData | null>(null);
  const [openLoads, setOpenLoads] = useState<OpenLoad[]>([]);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [podNotes, setPodNotes] = useState<Record<string, string>>({});

  // Onboarding form
  const [fullName, setFullName] = useState(user?.name || "");
  const [phone, setPhone] = useState(user?.phone || "");
  const [vehicleType, setVehicleType] = useState("CARGO_VAN");
  const [vehicleRegNumber, setVehicleRegNumber] = useState("");
  const [licenseNumber, setLicenseNumber] = useState("");
  const [citiesInput, setCitiesInput] = useState("Coimbatore, Bengaluru, Chennai");
  const [savingEnroll, setSavingEnroll] = useState(false);

  async function loadAll() {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const meRes = await api.get("/ecosystem/delivery-partner/me");
      const isEnrolled = Boolean(meRes.data?.enrolled);
      setEnrolled(isEnrolled);
      setProfile(meRes.data?.profile || null);
      if (isEnrolled) {
        const loadsRes = await api.get("/ecosystem/delivery-partner/loads").catch(() => ({ data: { openLoads: [] } }));
        setOpenLoads(loadsRes.data?.openLoads || []);
      }
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to load Fleet & Delivery Partner workspace.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, [user]);

  async function handleEnroll(e: FormEvent) {
    e.preventDefault();
    setSavingEnroll(true);
    setError("");
    setNotice("");
    try {
      await api.post("/ecosystem/delivery-partner/enroll", {
        fullName: fullName.trim() || user?.name || "Fleet Driver",
        phone: phone.trim(),
        vehicleType,
        vehicleRegNumber: vehicleRegNumber.trim(),
        licenseNumber: licenseNumber.trim() || undefined,
        operatingCities: citiesInput.split(",").map((c) => c.trim()).filter(Boolean),
      });
      setNotice("Carrier profile submitted. Once verified by Logistics Admin, you can claim live loads.");
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Could not submit carrier profile.");
    } finally {
      setSavingEnroll(false);
    }
  }

  async function toggleAvailability() {
    if (!profile) return;
    setError("");
    try {
      await api.put("/ecosystem/delivery-partner/me", { isAvailable: !profile.isAvailable });
      setNotice(`Duty status updated to ${!profile.isAvailable ? "On Duty" : "Offline"}.`);
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to toggle availability.");
    }
  }

  async function claimLoad(orderId: string) {
    setError("");
    setNotice("");
    try {
      await api.post(`/ecosystem/delivery-partner/loads/${orderId}/claim`);
      setNotice(`Load #${orderId.slice(-8)} claimed. Update transit milestones below.`);
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Could not claim load.");
    }
  }

  async function updateAssignmentStatus(id: string, status: "PICKED_UP" | "IN_TRANSIT" | "DELIVERED") {
    setError("");
    setNotice("");
    try {
      await api.patch(`/ecosystem/delivery-partner/assignments/${id}/status`, {
        status,
        podNote: podNotes[id]?.trim() || undefined,
      });
      setNotice(`Assignment status updated to ${status}.`);
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to update delivery status.");
    }
  }

  if (!user) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-12">
        <SurfaceCard className="p-8 text-center space-y-4">
          <Truck size={36} className="mx-auto text-brand-blue" />
          <h1 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
            BharathMart Flex &amp; Relay Carrier Portal
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 max-w-xl mx-auto">
            Claim verified last-mile deliveries or heavy industrial freight loads between Coimbatore hubs, regional warehouses, and factories across India.
          </p>
          <div className="flex justify-center gap-3 pt-2">
            <Link to="/signup?portal=delivery" className="btn-primary px-5 py-2.5 text-sm">
              Register Vehicle / Fleet
            </Link>
            <Link to="/login?redirect=/dashboard/delivery" className="btn-glass px-5 py-2.5 text-sm">
              Partner Sign In
            </Link>
          </div>
        </SurfaceCard>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <PageHeader
        eyebrow="Amazon Flex & Relay Carrier Network"
        title="Fleet & Last-Mile Delivery Portal"
        subtitle="Browse dispatch-ready industrial & retail shipments, manage transit milestones, and log proof of delivery."
        actions={
          profile ? (
            <button
              type="button"
              onClick={toggleAvailability}
              className={`px-4 py-2 rounded-xl text-xs font-bold border ${
                profile.isAvailable
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : "bg-slate-100 text-slate-600 border-slate-300"
              }`}
            >
              {profile.isAvailable ? "● On Duty (Accepting Loads)" : "○ Off Duty"}
            </button>
          ) : undefined
        }
      />

      {notice && <AlertBanner tone="success" title="Update" message={notice} onDismiss={() => setNotice("")} />}
      {error && <AlertBanner tone="error" title="Carrier Notice" message={error} onDismiss={() => setError("")} />}

      {loading ? (
        <SurfaceCard className="p-8 text-center text-sm text-slate-500">Loading Fleet Dispatch Board...</SurfaceCard>
      ) : !enrolled || !profile ? (
        <SurfaceCard className="p-6 sm:p-8 max-w-2xl">
          <h2 className="font-display font-bold text-lg text-slate-900 dark:text-white mb-2 flex items-center gap-2">
            <Truck size={18} className="text-brand-blue" /> Driver &amp; Fleet Carrier Onboarding
          </h2>
          <form onSubmit={handleEnroll} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-semibold mb-1">Full Name / Fleet Entity *</label>
                <input required value={fullName} onChange={(e) => setFullName(e.target.value)} className="input-glass w-full" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Mobile Number *</label>
                <input required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="9876543210" className="input-glass w-full" />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block font-semibold mb-1">Vehicle Type</label>
                <select value={vehicleType} onChange={(e) => setVehicleType(e.target.value)} className="input-glass w-full">
                  <option value="TWO_WHEELER">Two-Wheeler (Last Mile)</option>
                  <option value="CARGO_VAN">Cargo Van / LCV</option>
                  <option value="MINI_TRUCK">Mini Truck (14ft–17ft)</option>
                  <option value="HEAVY_FREIGHT">Heavy Freight / Flatbed</option>
                  <option value="COURIER_FLEET">Multi-Vehicle Courier Fleet</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Vehicle Registration *</label>
                <input required value={vehicleRegNumber} onChange={(e) => setVehicleRegNumber(e.target.value)} placeholder="TN-37-BM-2026" className="input-glass w-full" />
              </div>
              <div>
                <label className="block font-semibold mb-1">DL / Permit Number</label>
                <input value={licenseNumber} onChange={(e) => setLicenseNumber(e.target.value)} placeholder="TN37 20200012345" className="input-glass w-full" />
              </div>
            </div>
            <div>
              <label className="block font-semibold mb-1">Operating Cities (comma-separated) *</label>
              <input required value={citiesInput} onChange={(e) => setCitiesInput(e.target.value)} className="input-glass w-full" />
            </div>
            <button type="submit" disabled={savingEnroll} className="btn-primary px-5 py-2.5 text-sm">
              {savingEnroll ? "Submitting..." : "Submit Carrier Onboarding"}
            </button>
          </form>
        </SurfaceCard>
      ) : (
        <>
          {profile.verificationStatus !== "VERIFIED" && (
            <AlertBanner
              tone="warning"
              title={`Carrier Verification: ${profile.verificationStatus}`}
              message="Logistics Admin reviews your vehicle registration and license before load claiming is unlocked."
            />
          )}

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard title="Vehicle Class" value={profile.vehicleType.replace("_", " ")} subtitle={profile.vehicleRegNumber} icon={<Truck size={17} />} tone="blue" />
            <KpiCard title="Completed Deliveries" value={profile.totalDeliveries} subtitle={`Rating: ${profile.rating.toFixed(1)}★`} icon={<PackageCheck size={17} />} tone="emerald" />
            <KpiCard title="Active Routes" value={profile.assignments.filter((a) => !["DELIVERED", "CANCELLED"].includes(a.status)).length} subtitle="In transit / claimed" icon={<Navigation size={17} />} tone="orange" />
            <KpiCard title="Available Loads" value={openLoads.length} subtitle={profile.operatingCities.slice(0, 2).join(", ")} icon={<Clock size={17} />} tone="default" />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <SurfaceCard className="lg:col-span-6 p-5 space-y-3">
              <h2 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                <MapPin size={16} className="text-brand-orange" /> Relay Load Board ({openLoads.length})
              </h2>
              {openLoads.length === 0 ? (
                <EmptyState icon={<Truck size={24} />} title="No open loads right now" description="Confirmed marketplace orders awaiting pickup appear here automatically." />
              ) : (
                <div className="space-y-3">
                  {openLoads.map((load) => (
                    <div key={load.orderId} className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30 text-xs flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="font-bold text-slate-900 dark:text-white">
                          #{load.orderId.slice(-8)} · {load.pickupCity} → {load.dropCity} {load.dropPincode ? `(${load.dropPincode})` : ""}
                        </p>
                        <p className="text-slate-500 mt-0.5">
                          Seller: {load.sellerName} · Items: {load.itemCount} · Est. Carrier Payout: <strong className="text-emerald-700">₹{load.estimatedPayoutInr.toLocaleString("en-IN")}</strong>
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={profile.verificationStatus !== "VERIFIED"}
                        onClick={() => claimLoad(load.orderId)}
                        className="btn-primary px-3.5 py-1.5 text-xs disabled:opacity-50"
                      >
                        Claim Load
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </SurfaceCard>

            <SurfaceCard className="lg:col-span-6 p-5 space-y-3">
              <h2 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                <ShieldCheck size={16} className="text-emerald-600" /> My Route Assignments ({profile.assignments.length})
              </h2>
              {profile.assignments.length === 0 ? (
                <EmptyState icon={<CheckCircle2 size={24} />} title="No claimed routes yet" description="Claim an open load on the left to begin pickup & Proof of Delivery tracking." />
              ) : (
                <div className="space-y-3">
                  {profile.assignments.map((a) => (
                    <div key={a.id} className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-bold">#{a.orderId.slice(-8)} · {a.pickupCity} → {a.dropCity}</span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700">{a.status}</span>
                      </div>
                      <p className="text-slate-500">Payout: ₹{a.payoutInr.toLocaleString("en-IN")}{a.podNote ? ` · POD: ${a.podNote}` : ""}</p>
                      {a.status !== "DELIVERED" && a.status !== "CANCELLED" && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <input
                            value={podNotes[a.id] || ""}
                            onChange={(e) => setPodNotes((p) => ({ ...p, [a.id]: e.target.value }))}
                            placeholder="POD note / receiver name"
                            className="input-glass text-xs flex-1 min-w-[140px]"
                          />
                          {a.status === "CLAIMED" && (
                            <button type="button" onClick={() => updateAssignmentStatus(a.id, "PICKED_UP")} className="btn-blue text-xs px-3 py-1.5">
                              Mark Picked Up
                            </button>
                          )}
                          {(a.status === "CLAIMED" || a.status === "PICKED_UP") && (
                            <button type="button" onClick={() => updateAssignmentStatus(a.id, "IN_TRANSIT")} className="tab-glass text-xs">
                              In Transit
                            </button>
                          )}
                          <button type="button" onClick={() => updateAssignmentStatus(a.id, "DELIVERED")} className="btn-primary text-xs px-3 py-1.5">
                            Deliver + Log POD
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </SurfaceCard>
          </div>
        </>
      )}
    </div>
  );
}
