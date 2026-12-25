import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Wrench,
  AlertTriangle,
  Clock,
  ShieldCheck,
  Phone,
  CheckCircle2,
  FileText,
  Calendar,
  Building2,
  Truck,
  Sparkles,
} from "lucide-react";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";
import { TECHNOPAC_COMPANY, TECHNOPAC_PRODUCTS } from "../data/technopacData";
import { ServicesBackground } from "../components/backgrounds/MarketplaceBackgrounds";
import { AlertBanner } from "../components/ui";
import { useSeo } from "../utils/useSeo";

export default function BookService() {
  useSeo({
    title: "Book Machinery Service & AMC Dispatch",
    description: "Schedule breakdown repairs, preventive maintenance, calibration, and annual maintenance contracts on BharathMart.",
    canonical: "/book-service",
  });
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const [model, setModel] = useState("tp-vffs-servo-100");
  const [serialNo, setSerialNo] = useState("");
  const [serviceType, setServiceType] = useState<"BREAKDOWN" | "PREVENTIVE" | "AMC" | "SPARES" | "CALIBRATION" | "TRAINING">("PREVENTIVE");
  const [urgency, setUrgency] = useState<"CRITICAL" | "HIGH" | "SCHEDULED">("SCHEDULED");
  const [companyName, setCompanyName] = useState("");
  const [contactPerson, setContactPerson] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [plantLocation, setPlantLocation] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [submittedTicket, setSubmittedTicket] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitError("");
    if (!user) {
      setSubmitError("Please sign in first so your service ticket can be registered and tracked.");
      navigate("/login");
      return;
    }
    setSubmitting(true);
    try {
      const mappedTicketType =
        serviceType === "AMC" || serviceType === "TRAINING"
          ? "PREVENTIVE"
          : serviceType === "SPARES"
          ? "SPARES_INSTALL"
          : serviceType;
      const res = await api.post("/portal/service/ticket/create", {
        ticketType: mappedTicketType,
        priority: urgency === "CRITICAL" ? "CRITICAL" : urgency === "HIGH" ? "HIGH" : "MEDIUM",
        title: `${serviceType} Service Request — ${model}${serialNo ? ` (${serialNo})` : ""}`,
        issueDescription: notes || `Service requested for ${companyName || user.name} (${email || user.email})`,
        plantLocation: plantLocation || "India",
        contactPerson: contactPerson || user.name,
        contactPhone: phone.trim() || user.phone || "",
      });
      setSubmittedTicket(res.data?.ticket?.ticketNumber || res.data?.ticket?.id);
    } catch (err: any) {
      setSubmitError(err?.response?.data?.error || "Could not submit service request. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ServicesBackground>
    <div className="max-w-7xl mx-auto px-4 py-8 animate-fadeIn">
      {/* Top Breadcrumb & Hero */}
      <div className="mb-8">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-2">
          <Link to="/" className="hover:text-emerald-600 dark:hover:text-emerald-400">Home</Link>
          <span>/</span>
          <Link to="/services" className="hover:text-emerald-600 dark:hover:text-emerald-400">Services</Link>
          <span>/</span>
          <span className="text-emerald-600 dark:text-emerald-400">Engineering Service Desk</span>
        </div>
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-gray-200 dark:border-slate-800 pb-6">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-xs font-bold uppercase tracking-wider mb-3">
              <Wrench size={14} /> Technopac After-Sales & Engineering Service Desk
            </div>
            <h1 className="text-2xl sm:text-3xl md:text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              Book Machine Service & Preventive Maintenance
            </h1>
            <p className="text-xs sm:text-sm md:text-base text-gray-600 dark:text-gray-400 mt-2 max-w-2xl">
              Official service booking for Technopac packaging machinery, VFFS systems, ribbon blenders, and turnkey automation lines. Factory-certified service engineers dispatched nationwide from Coimbatore, Hyderabad, and Mysuru.
            </p>
          </div>
          <div className="flex items-center gap-3 w-full md:w-auto">
            <a
              href={`tel:${TECHNOPAC_COMPANY.contact.phonePrimary}`}
              className="w-full md:w-auto px-4 py-2.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-sm transition-all active:scale-95 text-center"
            >
              <AlertTriangle size={15} /> <span className="hidden xs:inline">24/7 </span>Breakdown Hotline: {TECHNOPAC_COMPANY.contact.phonePrimary}
            </a>
          </div>
        </div>
      </div>

      {!user && (
        <div className="mb-6">
          <AlertBanner
            tone="info"
            title="Sign in required to dispatch a service ticket"
            message="You can browse SLA timelines and fill out diagnostics below. Sign in or register so your request links directly to your account & work-order tracker."
            action={
              <Link to="/login" className="text-xs font-bold underline text-brand-blue">
                Sign In
              </Link>
            }
          />
        </div>
      )}

      {submitError && (
        <div className="mb-6 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold">
          {submitError}
        </div>
      )}

      {submittedTicket ? (
        <div className="max-w-2xl mx-auto bg-white dark:bg-slate-900 border-2 border-emerald-500/40 rounded-2xl p-8 text-center shadow-xl animate-scaleIn">
          <div className="w-16 h-16 bg-emerald-500/10 text-emerald-500 rounded-full flex items-center justify-center mx-auto mb-4">
            <CheckCircle2 size={36} />
          </div>
          <span className="text-xs font-bold uppercase tracking-widest text-emerald-500 bg-emerald-500/10 px-3 py-1 rounded-full">
            Service Request Confirmed
          </span>
          <h2 className="text-2xl font-black text-slate-900 dark:text-white mt-3">
            Ticket Assigned: <span className="font-mono text-emerald-500">{submittedTicket}</span>
          </h2>
          <p className="text-sm text-gray-600 dark:text-gray-300 mt-2 max-w-md mx-auto">
            Our Senior Service Dispatch Engineer from the Coimbatore Headquarters has received your technical dispatch request for <strong>{companyName || "your plant"}</strong>.
          </p>

          <div className="grid grid-cols-2 gap-3 my-6 p-4 rounded-xl bg-gray-50 dark:bg-slate-800/60 text-left text-xs border border-gray-200 dark:border-slate-700">
            <div>
              <span className="text-gray-400 block font-medium">Machine Model:</span>
              <span className="font-bold text-slate-800 dark:text-slate-200 uppercase">{model}</span>
            </div>
            <div>
              <span className="text-gray-400 block font-medium">Service Category:</span>
              <span className="font-bold text-slate-800 dark:text-slate-200">{serviceType}</span>
            </div>
            <div>
              <span className="text-gray-400 block font-medium">Target Urgency:</span>
              <span className="font-bold text-emerald-500">{urgency}</span>
            </div>
            <div>
              <span className="text-gray-400 block font-medium">Plant Site:</span>
              <span className="font-bold text-slate-800 dark:text-slate-200">{plantLocation || "India"}</span>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <a
              href={`https://wa.me/91${TECHNOPAC_COMPANY.contact.whatsapp}?text=${encodeURIComponent(`Hello Technopac Service Desk, following up on Service Ticket ${submittedTicket} for ${companyName}`)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full sm:w-auto px-6 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center gap-2 transition-all shadow-md"
            >
              💬 Instant WhatsApp Technical Follow-Up
            </a>
            <button
              onClick={() => setSubmittedTicket(null)}
              className="w-full sm:w-auto px-6 py-3 rounded-xl bg-gray-100 hover:bg-gray-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-gray-800 dark:text-gray-200 font-bold text-xs transition-all"
            >
              Book Another Service Request
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Main Form */}
          <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-2xl p-6 md:p-8 shadow-sm">
            <form onSubmit={handleSubmit} className="space-y-6">
              {/* Service Category Selector */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 dark:text-gray-300 mb-3">
                  1. Select Service Category
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 sm:gap-3">
                  {[
                    { id: "BREAKDOWN", label: "🚨 Emergency Breakdown", desc: "Line stopped, urgent engineer visit" },
                    { id: "PREVENTIVE", label: "🛠️ Preventive Maintenance", desc: "Quarterly audit & wear inspection" },
                    { id: "AMC", label: "📜 AMC Contract / Renewal", desc: "Annual maintenance agreement" },
                    { id: "SPARES", label: "📦 Genuine Spare Parts", desc: "Heater bands, blades, loadcells" },
                    { id: "CALIBRATION", label: "🛡️ Calibration & Validation", desc: "21 CFR Part 11 & weighcell cert" },
                    { id: "TRAINING", label: "🎓 Operator Training", desc: "HMI, recipe setup & safety training" },
                  ].map((s) => (
                    <button
                      type="button"
                      key={s.id}
                      onClick={() => {
                        setServiceType(s.id as any);
                        if (s.id === "BREAKDOWN") setUrgency("CRITICAL");
                      }}
                      className={`text-left p-3.5 rounded-xl border transition-all active:scale-95 ${
                        serviceType === s.id
                          ? "border-emerald-500 bg-emerald-500/10 text-emerald-950 dark:text-emerald-100 ring-2 ring-emerald-500/30"
                          : "border-gray-200 dark:border-slate-800 bg-gray-50/50 dark:bg-slate-800/40 hover:border-gray-300 dark:hover:border-slate-700 text-gray-800 dark:text-gray-200"
                      }`}
                    >
                      <span className="block text-xs font-bold">{s.label}</span>
                      <span className="text-[11px] text-gray-500 dark:text-gray-400 mt-1 block leading-tight">{s.desc}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Machine & Urgency */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 dark:text-gray-300 mb-2">
                    Machine Model
                  </label>
                  <select
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-white outline-none focus:border-emerald-500 transition-colors"
                  >
                    {TECHNOPAC_PRODUCTS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.model} — {p.name}
                      </option>
                    ))}
                    <option value="other">Other / Custom SPM Machine</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 dark:text-gray-300 mb-2">
                    Machine Serial Number (if known)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. TP-2024-VFFS-1082"
                    value={serialNo}
                    onChange={(e) => setSerialNo(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-xs text-slate-800 dark:text-white outline-none focus:border-emerald-500 transition-colors"
                  />
                </div>
              </div>

              {/* Urgency Level */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 dark:text-gray-300 mb-2">
                  Breakdown Priority / SLA Urgency
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">
                  {[
                    { id: "CRITICAL", label: "🚨 Critical (Line Stopped)", time: "Immediate 2-4h response" },
                    { id: "HIGH", label: "⚡ High (Partial Issue)", time: "Same-day 12h response" },
                    { id: "SCHEDULED", label: "📅 Scheduled Visit", time: "Within 2-3 business days" },
                  ].map((u) => (
                    <button
                      type="button"
                      key={u.id}
                      onClick={() => setUrgency(u.id as any)}
                      className={`p-3 rounded-xl border text-center transition-all active:scale-95 ${
                        urgency === u.id
                          ? "border-emerald-500 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-extrabold ring-1 ring-emerald-500"
                          : "border-gray-200 dark:border-slate-800 text-gray-600 dark:text-gray-400 hover:border-gray-300"
                      }`}
                    >
                      <span className="block text-xs">{u.label}</span>
                      <span className="text-[10px] text-gray-400 block mt-0.5">{u.time}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Contact & Plant Details */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 dark:text-gray-300 mb-1">
                    Company / Factory Name *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Apex Agro Foods Ltd."
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-xs text-slate-800 dark:text-white outline-none focus:border-emerald-500 transition-colors"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 dark:text-gray-300 mb-1">
                    Contact Person Name *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Plant Head / Maintenance Manager"
                    value={contactPerson}
                    onChange={(e) => setContactPerson(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-xs text-slate-800 dark:text-white outline-none focus:border-emerald-500 transition-colors"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 dark:text-gray-300 mb-1">
                    Direct Phone Number *
                  </label>
                  <input
                    type="tel"
                    required
                    placeholder="+91 98432 XXXXX"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-xs text-slate-800 dark:text-white outline-none focus:border-emerald-500 transition-colors"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 dark:text-gray-300 mb-1">
                    Corporate Email *
                  </label>
                  <input
                    type="email"
                    required
                    placeholder="maintenance@company.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-xs text-slate-800 dark:text-white outline-none focus:border-emerald-500 transition-colors"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 dark:text-gray-300 mb-1">
                  Plant Address & City *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Plot No., Industrial Estate, City, State, Pincode"
                  value={plantLocation}
                  onChange={(e) => setPlantLocation(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-xs text-slate-800 dark:text-white outline-none focus:border-emerald-500 transition-colors"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 dark:text-gray-300 mb-1">
                  Issue Description & Spare Parts Needed
                </label>
                <textarea
                  rows={3}
                  placeholder="Describe the symptoms, error codes on HMI, mechanical noise, or specific spare part codes needed..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-xs text-slate-800 dark:text-white outline-none focus:border-emerald-500 transition-colors"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-sm uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/20 transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <Wrench size={18} />
                {submitting ? "Submitting Dispatch Booking..." : "Confirm Service Dispatch Booking ➔"}
              </button>
            </form>
          </div>

          {/* Right Info Sidebar */}
          <div className="space-y-6">
            {/* Technopac Guarantee Card */}
            <div className="bg-slate-900 text-white border border-slate-800 rounded-2xl p-6 relative overflow-hidden shadow-md">
              <div className="absolute top-0 right-0 w-32 h-32 bg-emerald-500/10 rounded-full blur-2xl pointer-events-none" />
              <div className="flex items-center gap-2 text-emerald-400 text-xs font-bold uppercase tracking-wider mb-2">
                <ShieldCheck size={16} /> Certified Technopac Service
              </div>
              <h3 className="text-lg font-bold text-white mb-3">Service Guarantee Pillars</h3>
              <ul className="space-y-3 text-xs text-gray-300">
                <li className="flex items-start gap-2">
                  <CheckCircle2 size={15} className="text-emerald-400 shrink-0 mt-0.5" />
                  <span><strong>100% Genuine OEM Spares:</strong> Precision hardened cutters, Omron/Siemens drives & loadcells.</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 size={15} className="text-emerald-400 shrink-0 mt-0.5" />
                  <span><strong>Remote PLC Diagnostics:</strong> Real-time tele-diagnostics via secure industrial router for zero-delay troubleshooting.</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 size={15} className="text-emerald-400 shrink-0 mt-0.5" />
                  <span><strong>Dedicated Regional Hubs:</strong> Rapid on-site technician dispatch from Coimbatore, Hyderabad, and Mysuru.</span>
                </li>
              </ul>
            </div>

            {/* Regional Support Hubs */}
            <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm">
              <h4 className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-4">
                Service Hubs Nationwide
              </h4>
              <div className="space-y-4 text-xs">
                <div>
                  <span className="font-bold text-slate-800 dark:text-white block">📍 Coimbatore Headquarters (Global Plant)</span>
                  <span className="text-gray-500 dark:text-gray-400">Saravanampatti, Coimbatore – 641035</span>
                  <span className="text-emerald-500 font-semibold block mt-0.5">+91 98432 62378</span>
                </div>
                <div className="border-t border-gray-100 dark:border-slate-800 pt-3">
                  <span className="font-bold text-slate-800 dark:text-white block">📍 Hyderabad Regional Service Hub</span>
                  <span className="text-gray-500 dark:text-gray-400">Industrial Service & Spares Distribution Desk</span>
                  <span className="text-emerald-500 font-semibold block mt-0.5">+91 97871 62378</span>
                </div>
                <div className="border-t border-gray-100 dark:border-slate-800 pt-3">
                  <span className="font-bold text-slate-800 dark:text-white block">📍 Mysuru Engineering & AMC Support</span>
                  <span className="text-gray-500 dark:text-gray-400">Karnataka & Western Ghats Processing Hub</span>
                  <span className="text-emerald-500 font-semibold block mt-0.5">+91 89400 02378</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
    </ServicesBackground>
  );
}
