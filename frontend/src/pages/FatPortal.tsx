import React, { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import {
  ShieldCheck,
  CheckCircle2,
  Calendar,
  Factory,
  Video,
  Download,
  Clock,
  ArrowRight,
  FileText,
  Activity,
  AlertCircle,
  Play
} from "lucide-react";
import { TECHNOPAC_COMPANY } from "../data/technopacCompany";
import { useAuthStore } from "../store/authStore";
import { useSeo } from "../utils/useSeo";

interface FatInspectionSlot {
  id: string;
  client: string;
  machineModel: string;
  serialNumber: string;
  testDate: string;
  inspectionType: "ON_SITE_COIMBATORE" | "VIRTUAL_STREAM_4K";
  status: "SCHEDULED" | "IN_PROGRESS" | "PASSED";
  productTested: string;
}

const SAMPLE_FAT_SLOTS: FatInspectionSlot[] = [
  {
    id: "FAT-2024-118",
    client: "Patanjali Agro Products",
    machineModel: "TP-VFFS-100S Servo Pouch Line",
    serialNumber: "TP-2024-VFFS-9012",
    testDate: "20 Nov 2024, 10:30 AM",
    inspectionType: "ON_SITE_COIMBATORE",
    status: "SCHEDULED",
    productTested: "Whole Spices & Turmeric Powder (100g, 250g)",
  },
  {
    id: "FAT-2024-116",
    client: "Lanka Bio Tech Exports (Colombo)",
    machineModel: "TP-CW-500 High-Speed Checkweigher",
    serialNumber: "TP-2024-CW-1402",
    testDate: "Today, 02:00 PM",
    inspectionType: "VIRTUAL_STREAM_4K",
    status: "IN_PROGRESS",
    productTested: "Ceylon Tea Foil Pouches (500g)",
  },
  {
    id: "FAT-2024-114",
    client: "Supreme Rice Mills Ltd",
    machineModel: "TP-OM-50 Jumbo Linear Bagging System",
    serialNumber: "TP-2024-OM-4022",
    testDate: "15 Nov 2024",
    inspectionType: "ON_SITE_COIMBATORE",
    status: "PASSED",
    productTested: "Basmati Rice 25kg Woven Bags",
  },
];

interface FatChecklistEntry {
  id: string;
  label: string;
  checked: boolean;
  isLive?: boolean;
}

const SAMPLE_CHECKLIST: FatChecklistEntry[] = [
  { id: "chk1", label: "72-Hour Continuous Dry Run without stoppage or PLC thermal fault", checked: true },
  { id: "chk2", label: "Pouch Seal Hermeticity & Underwater Vacuum Bubble Leak Test (0.5 Bar)", checked: true },
  { id: "chk3", label: "Dynamic Weighing Accuracy Verification within ±0.2g at full rated speed", checked: true },
  { id: "chk4", label: "Safety Interlock E-Stop response time < 150ms with guard doors", checked: false },
  { id: "chk5", label: "Machine acoustic sound level audit: < 75 dBA during full production", checked: false },
];

export default function FatPortal() {
  useSeo({ title: "Factory Acceptance Test (FAT) Portal", robots: "noindex,nofollow" });
  const { user } = useAuthStore();
  const [slots, setSlots] = useState<(FatInspectionSlot & { checklist?: FatChecklistEntry[] })[]>(SAMPLE_FAT_SLOTS);
  const [selectedSlot, setSelectedSlot] = useState<FatInspectionSlot & { checklist?: FatChecklistEntry[] }>(SAMPLE_FAT_SLOTS[0]);
  const [activeChecklist, setActiveChecklist] = useState<FatChecklistEntry[]>(SAMPLE_CHECKLIST);
  const [fatNotice, setFatNotice] = useState("");
  const [fatError, setFatError] = useState("");

  useEffect(() => {
    if (!user) return;
    api.get("/portal/fat/sessions")
      .then((res) => {
        if (res.data?.sessions && res.data.sessions.length > 0) {
          const mapped = res.data.sessions.map((s: any) => ({
            id: s.sessionNumber,
            client: s.clientCompany,
            machineModel: s.machineModel,
            serialNumber: s.machineSerial,
            testDate: new Date(s.scheduledDate).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }),
            inspectionType: "ON_SITE_COIMBATORE" as const,
            status: (s.status === "SCHEDULED" ? "SCHEDULED" : s.status === "LIVE_TRIAL" ? "IN_PROGRESS" : "PASSED") as any,
            productTested: s.notes || "500g High Speed Pouch Packaging",
            checklist: Array.isArray(s.checklist) && s.checklist.length > 0
              ? s.checklist.map((c: any) => ({
                  id: c.id,
                  label: c.description || c.title || c.itemCode || "Pre-dispatch quality check",
                  checked: c.status === "PASSED",
                  isLive: true,
                }))
              : SAMPLE_CHECKLIST,
          }));
          setSlots(mapped);
          setSelectedSlot(mapped[0]);
          setActiveChecklist(mapped[0].checklist || SAMPLE_CHECKLIST);
        }
      })
      .catch((err: any) => {
        setFatError(err?.response?.data?.error || "Showing sample FAT preview; live FAT sessions could not be loaded.");
      });
  }, [user]);

  function selectSlot(slot: FatInspectionSlot & { checklist?: FatChecklistEntry[] }) {
    setSelectedSlot(slot);
    setActiveChecklist(slot.checklist || SAMPLE_CHECKLIST);
    setFatNotice("");
    setFatError("");
  }

  async function toggleChecklistItem(chk: FatChecklistEntry) {
    setFatError("");
    const nextChecked = !chk.checked;
    setActiveChecklist((prev) => prev.map((c) => (c.id === chk.id ? { ...c, checked: nextChecked } : c)));
    if (!chk.isLive) return;
    try {
      await api.patch(`/portal/fat/checklist/${chk.id}`, {
        status: nextChecked ? "PASSED" : "PENDING",
      });
    } catch (err: any) {
      setActiveChecklist((prev) => prev.map((c) => (c.id === chk.id ? { ...c, checked: chk.checked } : c)));
      setFatError(err?.response?.data?.error || "Failed to update live FAT checklist item.");
    }
  }

  function downloadFatCertificate() {
    const passed = activeChecklist.filter((c) => c.checked).length;
    const summary = [
      `TECHNOPAC / BHARATHMART FACTORY ACCEPTANCE TEST (FAT) SIGNOFF`,
      `Session: ${selectedSlot.id}`,
      `Client: ${selectedSlot.client}`,
      `Machine: ${selectedSlot.machineModel} (${selectedSlot.serialNumber})`,
      `Date: ${selectedSlot.testDate}`,
      `Checklist Score: ${passed}/${activeChecklist.length} passed`,
      ``,
      ...activeChecklist.map((c) => `[${c.checked ? "PASS" : "PENDING"}] ${c.label}`),
    ].join("\n");
    const blob = new Blob([summary], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `FAT-Signoff-${selectedSlot.id}.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    setFatNotice(`FAT Signoff summary generated (${passed}/${activeChecklist.length} checks passed).`);
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 py-8 px-4 sm:px-6 lg:px-8">
      <div className="fixed inset-0 bg-[radial-gradient(#1e293b_1px,transparent_1px)] [background-size:24px_24px] opacity-40 pointer-events-none" />

      <div className="max-w-7xl mx-auto relative z-10 space-y-6">
        {!user && (
          <div className="rounded-xl border border-amber-400/40 bg-amber-950/60 px-4 py-3 text-xs text-amber-200 flex items-center justify-between gap-2">
            <span>Sign in to access live customer Factory Acceptance Test sessions and save checklist updates.</span>
            <Link to="/login" className="px-3 py-1 rounded-lg bg-amber-500 text-slate-950 font-bold shrink-0">
              Sign In
            </Link>
          </div>
        )}
        {/* Top Header */}
        <div className="bg-slate-900/90 border border-white/10 rounded-3xl p-6 sm:p-8 backdrop-blur-md shadow-2xl flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <span className="px-3 py-1 rounded-full bg-blue-500/20 text-blue-400 text-xs font-mono uppercase font-bold border border-blue-500/30 flex items-center gap-1.5">
                <ShieldCheck size={13} /> Factory Acceptance Testing (FAT) Hub
              </span>
              <span className="text-xs text-slate-400">• Coimbatore 50,000 Sq. Ft. Facility</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white font-display">
              Pre-Dispatch FAT & Virtual Commissioning Desk
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-1 max-w-2xl">
              Witness live pre-dispatch machinery trials, audit 72-hour continuous test runs, review dynamic loadcell calibration, and sign off on ISO 9001:2015 & CE pre-shipment compliance.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <Link
              to="/book-service"
              className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs uppercase tracking-wider transition shadow-lg flex items-center gap-1.5"
            >
              <Calendar size={14} />
              <span>Book Plant Trial Slot</span>
            </Link>
          </div>
        </div>

        {/* Live FAT Trials Showcase & Inspection HUD */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left: Scheduled FAT Slots */}
          <div className="space-y-3">
            <h3 className="text-sm font-bold uppercase tracking-wider text-slate-400">
              Active Factory Acceptance Runs
            </h3>
            {slots.map((slot) => (
              <button
                key={slot.id}
                onClick={() => selectSlot(slot)}
                className={`w-full text-left p-4 rounded-2xl border transition ${
                  selectedSlot.id === slot.id
                    ? "bg-blue-600/20 border-blue-500 text-white shadow-lg"
                    : "bg-slate-900/80 border-white/10 text-slate-300 hover:bg-white/5"
                }`}
              >
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="font-mono font-bold text-blue-400">{slot.id}</span>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      slot.status === "IN_PROGRESS"
                        ? "bg-amber-500/20 text-amber-300 animate-pulse"
                        : slot.status === "PASSED"
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-blue-500/20 text-blue-300"
                    }`}
                  >
                    ● {slot.status}
                  </span>
                </div>
                <h4 className="text-xs font-bold text-white truncate">{slot.client}</h4>
                <p className="text-[11px] text-slate-400 truncate mt-0.5">{slot.machineModel}</p>
                <div className="flex items-center justify-between text-[10px] text-slate-400 mt-2 pt-2 border-t border-white/5 font-mono">
                  <span>{slot.testDate}</span>
                  <span>{slot.inspectionType === "VIRTUAL_STREAM_4K" ? "📹 4K Virtual Stream" : "🏭 On-Site Coimbatore"}</span>
                </div>
              </button>
            ))}
          </div>

          {/* Right 2-Cols: Live Inspection HUD & 100-Point Quality Checklist */}
          <div className="lg:col-span-2 space-y-6">
            {/* Live Stream / Camera Simulation Box */}
            <div className="bg-slate-900/90 border border-white/10 rounded-2xl p-6 relative overflow-hidden">
              <div className="flex items-center justify-between pb-4 border-b border-white/10 mb-4">
                <div>
                  <span className="text-[10px] uppercase font-bold text-blue-400 tracking-wider block">
                    Active Inspection Station // Bay 03
                  </span>
                  <h3 className="text-base font-bold text-white">
                    {selectedSlot.machineModel} ({selectedSlot.serialNumber})
                  </h3>
                </div>
                <span className="px-2.5 py-1 bg-red-500/20 text-red-400 text-xs font-mono font-bold rounded-full border border-red-500/30 flex items-center gap-1.5 animate-pulse">
                  ● LIVE TRIAL FEED
                </span>
              </div>

              {/* Video preview dummy */}
              <div className="w-full h-56 bg-black/60 rounded-xl border border-white/10 flex flex-col items-center justify-center relative overflow-hidden group">
                <img
                  src="/content/product-image.jpeg"
                  alt="FAT Trial"
                  className="w-full h-full object-cover opacity-35"
                />
                <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center">
                  <div className="w-12 h-12 rounded-full bg-blue-600/80 text-white flex items-center justify-center mb-2 shadow-xl group-hover:scale-110 transition">
                    <Play size={20} className="ml-1" />
                  </div>
                  <p className="text-xs font-bold text-white">
                    Technopac Coimbatore Bay 3 Camera Stream (1080p 60FPS)
                  </p>
                  <p className="text-[10px] text-slate-400 mt-0.5">
                    Live Testing with {selectedSlot.productTested}
                  </p>
                </div>
              </div>

              {/* Quality Checklist */}
              <div className="mt-6 space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                  Pre-Dispatch Engineering Quality Checklist
                </h4>
                {fatError && <p className="text-xs text-red-400">{fatError}</p>}
                {fatNotice && <p className="text-xs text-emerald-300">{fatNotice}</p>}
                <div className="space-y-2 text-xs">
                  {activeChecklist.map((chk) => (
                    <label
                      key={chk.id}
                      className="flex items-center gap-2.5 p-2.5 bg-black/30 rounded-xl border border-white/5 cursor-pointer hover:border-blue-500/30 transition"
                    >
                      <input
                        type="checkbox"
                        checked={chk.checked}
                        onChange={() => toggleChecklistItem(chk)}
                        className="rounded accent-blue-500 w-4 h-4"
                      />
                      <span className="text-slate-200">{chk.label}</span>
                    </label>
                  ))}
                </div>

                <div className="pt-3 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={downloadFatCertificate}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-xl transition shadow-md flex items-center gap-1.5"
                  >
                    <CheckCircle2 size={14} />
                    <span>Generate Official FAT Signoff Certificate</span>
                  </button>
                  <span className="text-[11px] text-slate-400 font-mono">
                    ISO 9001:2015 Pre-Dispatch Certified
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
