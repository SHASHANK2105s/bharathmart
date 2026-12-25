import React, { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import {
  Factory,
  Cpu,
  FileText,
  ShieldCheck,
  Wrench,
  Download,
  AlertCircle,
  Clock,
  CheckCircle2,
  Package,
  Layers,
  ArrowRight,
  TrendingUp,
  Activity,
  PhoneCall,
  Calendar,
  Sparkles,
  Zap,
  Printer
} from "lucide-react";
import { useAuthStore } from "../store/authStore";
import { TECHNOPAC_COMPANY } from "../data/technopacCompany";
import { useSeo } from "../utils/useSeo";

interface InstalledMachine {
  id: string;
  serialNumber: string;
  model: string;
  name: string;
  plantLocation: string;
  commissionedDate: string;
  operatingSpeed: string;
  oeeScore: number;
  status: "OPTIMAL" | "MAINTENANCE_DUE" | "ALERT";
  warrantyUntil: string;
}

const SAMPLE_INSTALLED_MACHINES: InstalledMachine[] = [
  {
    id: "m-01",
    serialNumber: "TP-2024-VFFS-8841",
    model: "TP-VFFS-100S",
    name: "Continuous Motion High-Speed VFFS Pouch Packaging Line",
    plantLocation: "Line 1 - Spices Packaging Division",
    commissionedDate: "14 Jan 2024",
    operatingSpeed: "85 PPM",
    oeeScore: 94.2,
    status: "OPTIMAL",
    warrantyUntil: "14 Jan 2027 (Extended Industrial AMC)",
  },
  {
    id: "m-02",
    serialNumber: "TP-2023-AF-4109",
    model: "TP-AF-Servo-Dual",
    name: "High-Precision Twin-Head Servo Auger Powder Filler",
    plantLocation: "Line 2 - Flour & Seasoning Mix Plant",
    commissionedDate: "08 Nov 2023",
    operatingSpeed: "65 Fills/Min",
    oeeScore: 91.8,
    status: "MAINTENANCE_DUE",
    warrantyUntil: "08 Nov 2025 (Standard OEM Warranty)",
  },
  {
    id: "m-03",
    serialNumber: "TP-2024-CW-1120",
    model: "TP-CW-500",
    name: "Dynamic High-Speed Checkweigher with Rejector",
    plantLocation: "Line 1 - Outfeed QA Station",
    commissionedDate: "15 Jan 2024",
    operatingSpeed: "120 Packs/Min",
    oeeScore: 98.4,
    status: "OPTIMAL",
    warrantyUntil: "15 Jan 2026 (OEM Comprehensive)",
  },
];

export default function ClientPanel() {
  useSeo({ title: "Enterprise Client & Plant Portal", robots: "noindex,nofollow" });
  const { user } = useAuthStore();
  const [activeTab, setActiveTab] = useState<"machinery" | "fat" | "docs" | "rfqs" | "spares">("machinery");
  const [sparesRequested, setSparesRequested] = useState<string | null>(null);
  const [machines, setMachines] = useState<InstalledMachine[]>(SAMPLE_INSTALLED_MACHINES);
  const [plantOee, setPlantOee] = useState<number>(94.8);
  const [loading, setLoading] = useState<boolean>(true);
  const [portalNotice, setPortalNotice] = useState<string>("");

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    api.get("/portal/client/overview")
      .then((res) => {
        if (res.data?.machines && res.data.machines.length > 0) {
          setMachines(res.data.machines.map((m: any) => ({
            id: m.id,
            serialNumber: m.serialNumber,
            model: m.modelNumber,
            name: m.machineName,
            plantLocation: m.plantLocation,
            commissionedDate: new Date(m.commissionDate).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }),
            operatingSpeed: `${m.lineSpeed} BPM`,
            oeeScore: m.currentOee,
            status: m.operatingStatus === "RUNNING" ? "OPTIMAL" : m.operatingStatus === "MAINTENANCE" ? "MAINTENANCE_DUE" : "ALERT",
            warrantyUntil: `${new Date(m.warrantyExpiry).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })} (${m.amcStatus} AMC)`,
          })));
          if (res.data.aggregateOee) {
            setPlantOee(res.data.aggregateOee);
          }
        }
      })
      .catch((err: any) => {
        setPortalNotice(err?.response?.data?.error || "Showing sample telemetry preview; live client assets unavailable.");
      })
      .finally(() => setLoading(false));
  }, [user]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="space-y-6 text-slate-100">
        {portalNotice && (
          <div className="rounded-xl border border-blue-300 bg-blue-50 px-4 py-3 text-xs text-blue-900 flex items-center justify-between gap-2">
            <span>{portalNotice}</span>
            <button type="button" onClick={() => setPortalNotice("")} className="font-bold underline">Dismiss</button>
          </div>
        )}
        {/* Top Header & Factory RM Bar */}
        <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-lg flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <span className="px-3 py-1 rounded-full bg-blue-500/20 text-blue-400 text-xs font-mono uppercase font-bold border border-blue-500/30 flex items-center gap-1.5">
                <Factory size={13} /> Technopac Client Portal
              </span>
              <span className="text-xs text-slate-400">• Plant ID: TP-ENT-9021</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white font-display">
              {user?.companyName || user?.name || "Enterprise Plant Operations"}
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-1 max-w-2xl">
              Real-time oversight of commissioned packaging machinery, Factory Acceptance Test (FAT) records, engineering drawings, and direct Coimbatore factory dispatch.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <Link
              to="/book-service"
              className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs uppercase tracking-wider transition shadow-lg flex items-center gap-1.5"
            >
              <Wrench size={14} />
              <span>Raise Breakdown Ticket</span>
            </Link>
            <a
              href={`tel:${TECHNOPAC_COMPANY.contact.phonePrimary}`}
              className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-slate-200 font-semibold text-xs transition flex items-center gap-1.5"
            >
              <PhoneCall size={14} className="text-emerald-400" />
              <span>Coimbatore Desk: {TECHNOPAC_COMPANY.contact.phonePrimary}</span>
            </a>
          </div>
        </div>

        {/* Tab Navigation Navigation */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 border-b border-white/10 text-xs sm:text-sm font-semibold">
          {[
            { id: "machinery", label: `Commissioned Machinery (${machines.length})`, icon: Cpu },
            { id: "fat", label: "FAT Inspection Certificates", icon: ShieldCheck },
            { id: "docs", label: "P&ID Drawings & SOP Manuals", icon: FileText },
            { id: "rfqs", label: "Turnkey Line Proposals & RFQs", icon: Layers },
            { id: "spares", label: "OEM Spares & Consumables", icon: Package },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={`px-4 py-3 rounded-2xl transition-all flex items-center gap-2 shrink-0 ${
                  active
                    ? "bg-blue-600 text-white shadow-lg shadow-blue-600/30 font-bold"
                    : "text-slate-400 hover:text-white hover:bg-white/5"
                }`}
              >
                <Icon size={16} className={active ? "text-white" : "text-slate-400"} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Tab 1: Installed Machinery & Plant Status */}
        {activeTab === "machinery" && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="bg-slate-900/80 border border-white/10 rounded-2xl p-5">
                <span className="text-xs uppercase font-bold text-slate-400 block mb-1">Total Plant OEE</span>
                <div className="flex items-baseline gap-2">
                  <span className="text-3xl font-black text-emerald-400 font-mono">{plantOee}%</span>
                  <span className="text-xs text-slate-300">Optimal Performance</span>
                </div>
                <div className="w-full bg-slate-800 h-1.5 rounded-full mt-3 overflow-hidden">
                  <div className="bg-emerald-500 h-full rounded-full" style={{ width: `${Math.min(plantOee, 100)}%` }} />
                </div>
              </div>

              <div className="bg-slate-900/80 border border-white/10 rounded-2xl p-5">
                <span className="text-xs uppercase font-bold text-slate-400 block mb-1">Active Automated Lines</span>
                <div className="flex items-baseline gap-2">
                  <span className="text-3xl font-black text-white font-mono">{machines.length} Units</span>
                  <span className="text-xs text-slate-300">Continuous Production</span>
                </div>
                <p className="text-[11px] text-blue-400 mt-2">Next preventive service: in 14 days</p>
              </div>

              <div className="bg-slate-900/80 border border-white/10 rounded-2xl p-5">
                <span className="text-xs uppercase font-bold text-slate-400 block mb-1">Warranty & AMC Status</span>
                <div className="flex items-baseline gap-2">
                  <span className="text-3xl font-black text-amber-400 font-mono">Active</span>
                  <span className="text-xs text-slate-300">Coimbatore SLA: &lt; 4 Hours</span>
                </div>
                <p className="text-[11px] text-slate-400 mt-2">Covered under Comprehensive OEM AMC</p>
              </div>
            </div>

            <div className="space-y-4">
              <h3 className="text-base font-bold text-white">Active Plant Machinery</h3>
              <div className="grid grid-cols-1 gap-4">
                {machines.map((m) => (
                  <div
                    key={m.id}
                    className="bg-slate-900/80 border border-white/10 rounded-2xl p-5 hover:border-blue-500/40 transition flex flex-col md:flex-row md:items-center justify-between gap-5"
                  >
                    <div className="space-y-1.5 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-blue-500/20 text-blue-300 text-[10px] font-mono font-bold">
                          {m.model}
                        </span>
                        <span className="text-xs font-mono text-slate-400">SN: {m.serialNumber}</span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            m.status === "OPTIMAL"
                              ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30"
                              : "bg-amber-500/20 text-amber-400 border border-amber-500/30"
                          }`}
                        >
                          {m.status === "OPTIMAL" ? "● Running Optimal" : "▲ Preventive Service Due"}
                        </span>
                      </div>
                      <h4 className="text-base font-bold text-white">{m.name}</h4>
                      <div className="flex flex-wrap items-center gap-4 text-xs text-slate-400 pt-1">
                        <span>📍 {m.plantLocation}</span>
                        <span>⚡ Rated Speed: <strong className="text-white">{m.operatingSpeed}</strong></span>
                        <span>🛡️ Warranty: {m.warrantyUntil}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <Link
                        to={`/book-service?machine=${encodeURIComponent(m.model)}&sn=${encodeURIComponent(m.serialNumber)}`}
                        className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition flex items-center gap-1.5"
                      >
                        <Wrench size={13} />
                        <span>Schedule Service</span>
                      </Link>
                      <button
                        onClick={() => setActiveTab("docs")}
                        className="px-3.5 py-2 rounded-xl bg-blue-600/30 hover:bg-blue-600 text-blue-200 hover:text-white text-xs font-semibold transition flex items-center gap-1.5"
                      >
                        <FileText size={13} />
                        <span>Docs & Manuals</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Tab 2: FAT & SAT Certificates */}
        {activeTab === "fat" && (
          <div className="bg-slate-900/80 border border-white/10 rounded-2xl p-6 space-y-6">
            <div>
              <h3 className="text-lg font-bold text-white">Factory Acceptance Test (FAT) & SAT Records</h3>
              <p className="text-xs text-slate-400 mt-1">
                Download certified pre-dispatch trial audit documents signed by Technopac Quality Assurance at Coimbatore Works.
              </p>
            </div>

            <div className="divide-y divide-white/5">
              {[
                {
                  title: "Pre-Dispatch FAT Witness Certificate (SN: TP-2024-VFFS-8841)",
                  date: "10 Jan 2024",
                  signee: "Lead QA Engineer, Coimbatore Works",
                  fileSize: "2.4 MB PDF",
                },
                {
                  title: "Site Acceptance Test (SAT) Commissioning Signoff (Plant Line 1)",
                  date: "14 Jan 2024",
                  signee: "Technopac Field Erection Lead & Client Plant Manager",
                  fileSize: "1.8 MB PDF",
                },
                {
                  title: "Dynamic Accuracy Calibration Audit ±0.2g (German EMFR Loadcell)",
                  date: "15 Jan 2024",
                  signee: "Metrology & Sensor Lab, Coimbatore",
                  fileSize: "1.1 MB PDF",
                },
                {
                  title: "CE Declaration of Conformity & Machine Safety Directive 2006/42/EC",
                  date: "05 Jan 2024",
                  signee: "Technopac Automation Executive Director",
                  fileSize: "850 KB PDF",
                },
              ].map((doc, idx) => (
                <div key={idx} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-blue-500/10 text-blue-400 flex items-center justify-center shrink-0 border border-blue-500/20">
                      <ShieldCheck size={20} />
                    </div>
                    <div>
                      <p className="text-sm font-bold text-white">{doc.title}</p>
                      <p className="text-xs text-slate-400 mt-0.5">
                        Issued: {doc.date} • Signee: {doc.signee}
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => setPortalNotice(`Document request queued: ${doc.title} (${doc.fileSize}). Connect with Coimbatore Desk if offline access is needed.`)}
                    className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold flex items-center gap-1.5 shrink-0 transition"
                  >
                    <Download size={13} />
                    <span>Download Certificate ({doc.fileSize})</span>
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Tab 3: P&ID Drawings & Manuals */}
        {activeTab === "docs" && (
          <div className="bg-slate-900/80 border border-white/10 rounded-2xl p-6 space-y-6">
            <div>
              <h3 className="text-lg font-bold text-white">Engineering Blueprints, P&ID & Ladder Logic</h3>
              <p className="text-xs text-slate-400 mt-1">
                Authorized schematics and operating procedures for plant technicians and maintenance staff.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {[
                { name: "Piping & Instrumentation Diagram (P&ID)", type: "Plant Layout DWG / PDF", size: "14.2 MB", icon: Layers },
                { name: "3-Phase 415V Electrical Schematics", type: "Circuit Schematic PDF", size: "6.8 MB", icon: Zap },
                { name: "Pneumatic Air Piping & Valve Manifold Map", type: "Festo / SMC Diagram", size: "3.5 MB", icon: Activity },
                { name: "Siemens S7-1200 PLC Ladder Logic Backup", type: "TIA Portal V17 Project Archive", size: "48 MB", icon: Cpu },
                { name: "SOP Maintenance & Preventive Inspection Manual", type: "Official Technopac Manual", size: "9.2 MB", icon: FileText },
                { name: "Recommended Spares & Wear Parts Catalog", type: "Parts Identification Chart", size: "4.1 MB", icon: Package },
              ].map((item, idx) => {
                const ItemIcon = item.icon;
                return (
                  <div key={idx} className="bg-black/30 border border-white/10 rounded-xl p-4 flex flex-col justify-between hover:border-blue-500/40 transition">
                    <div className="flex items-start gap-3 mb-3">
                      <div className="p-2.5 rounded-lg bg-blue-500/10 text-blue-400 border border-blue-500/20">
                        <ItemIcon size={18} />
                      </div>
                      <div>
                        <p className="text-xs font-bold text-white">{item.name}</p>
                        <p className="text-[11px] text-slate-400">{item.type}</p>
                      </div>
                    </div>
                    <button
                      onClick={() => setPortalNotice(`Engineering repository request logged for: ${item.name} (${item.size}).`)}
                      className="w-full py-2 bg-white/5 hover:bg-blue-600 text-slate-300 hover:text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition"
                    >
                      <Download size={13} />
                      <span>Download Archive ({item.size})</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Tab 4: Active RFQs & Proposals */}
        {activeTab === "rfqs" && (
          <div className="bg-slate-900/80 border border-white/10 rounded-2xl p-6 space-y-6">
            <div className="flex items-center justify-between flex-wrap gap-4">
              <div>
                <h3 className="text-lg font-bold text-white">Commercial Line Proposals & Active RFQs</h3>
                <p className="text-xs text-slate-400 mt-1">
                  Track budgetary estimates, quotation revisions, and plant expansion tenders.
                </p>
              </div>
              <Link
                to="/post-requirement"
                className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold transition shadow-lg flex items-center gap-1.5"
              >
                <span>Initiate New Line Expansion RFQ</span>
                <ArrowRight size={13} />
              </Link>
            </div>

            <div className="space-y-4">
              <div className="bg-black/30 border border-blue-500/30 rounded-xl p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-mono font-bold text-blue-400 bg-blue-500/10 px-2.5 py-0.5 rounded border border-blue-500/20">
                      RFQ #TP-RFQ-2024-098
                    </span>
                    <span className="text-xs text-slate-400">Target Line: Spices Turnkey Automation Line (80 PPM)</span>
                  </div>
                  <span className="text-[10px] font-bold uppercase tracking-wider bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded border border-emerald-500/30">
                    Proposal Ready for Review
                  </span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Technopac Coimbatore engineering team has submitted the complete equipment schedule (Servo Auger + High-Speed VFFS + Checkweigher + Outfeed Lazy Susan).
                </p>
                <div className="flex items-center gap-3 pt-2">
                  <button
                    onClick={() => setPortalNotice("Technical Proposal & Layout PDF is prepared in your RFQ thread under Buyer Dashboard -> RFQs & Quotes.")}
                    className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition flex items-center gap-1.5"
                  >
                    <FileText size={13} />
                    <span>View Engineering Proposal & Layout PDF</span>
                  </button>
                  <Link
                    to="/contact"
                    className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition"
                  >
                    Schedule Revision Call with Chief Engineer
                  </Link>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Tab 5: Spares & Consumables Ordering */}
        {activeTab === "spares" && (
          <div className="bg-slate-900/80 border border-white/10 rounded-2xl p-6 space-y-6">
            <div>
              <h3 className="text-lg font-bold text-white">OEM Fast-Track Spares & Wear Consumables</h3>
              <p className="text-xs text-slate-400 mt-1">
                Guaranteed genuine factory replacement parts dispatched from Coimbatore central warehouse within 24 hours.
              </p>
            </div>

            {sparesRequested && (
              <div className="p-4 bg-emerald-950/60 border border-emerald-500/40 rounded-xl text-xs text-emerald-300 flex items-center justify-between">
                <span>✓ Requisition dispatched for: <strong>{sparesRequested}</strong>. A logistics engineer will call with courier AWB tracking.</span>
                <button onClick={() => setSparesRequested(null)} className="text-slate-400 hover:text-white">Dismiss</button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {[
                { name: "Continuous Teflon Sealing Belts (Pack of 10)", partNo: "TP-SP-TEF-01", price: "₹4,200", compat: "Fits All Continuous Band Sealers & VFFS" },
                { name: "High-Temperature Cartridge Heaters 400W", partNo: "TP-SP-HTR-400", price: "₹2,800", compat: "Horizontal & Vertical Sealing Jaws" },
                { name: "Rotary Serrated Cutting Knife & Anvil Set", partNo: "TP-SP-BLD-88", price: "₹6,500", compat: "TP-VFFS-100S / 80S Lines" },
                { name: "German EMFR Checkweigher Loadcell 500g", partNo: "TP-SP-LC-500", price: "₹22,000", compat: "TP-CW-500 Inspection Series" },
                { name: "Solid-State Relay (SSR) 40A 480V", partNo: "TP-SP-SSR-40", price: "₹1,950", compat: "All PID Heat Control Loops" },
                { name: "Silicone Pulling Belts with High Friction Grip", partNo: "TP-SP-BELT-22", price: "₹5,400", compat: "Vacuum / Friction Film Transport" },
              ].map((spare, idx) => (
                <div key={idx} className="bg-black/30 border border-white/10 rounded-xl p-4 flex flex-col justify-between hover:border-emerald-500/30 transition">
                  <div className="space-y-1 mb-3">
                    <span className="text-[10px] font-mono font-bold text-slate-400">{spare.partNo}</span>
                    <h4 className="text-xs font-bold text-white">{spare.name}</h4>
                    <p className="text-[10px] text-slate-400">{spare.compat}</p>
                    <p className="text-sm font-bold text-emerald-400 font-mono pt-1">{spare.price}</p>
                  </div>
                  <button
                    onClick={async () => {
                      setSparesRequested(spare.name);
                      if (user) {
                        await api
                          .post("/support/tickets", {
                            subject: `Spare Part Requisition: ${spare.name} (${spare.partNo})`,
                            category: "ORDERS",
                            message: `Automated plant spare requisition from Client Portal: ${spare.name} [${spare.partNo}], compat: ${spare.compat}.`,
                          })
                          .catch(() => undefined);
                      }
                    }}
                    className="w-full py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold uppercase tracking-wider transition flex items-center justify-center gap-1.5"
                  >
                    <Package size={13} />
                    <span>Quick Requisition</span>
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
