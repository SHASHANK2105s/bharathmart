import React, { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import {
  Globe2,
  TrendingUp,
  FileText,
  ShieldCheck,
  CheckCircle2,
  Package,
  ArrowRight,
  Download,
  Building2,
  Sparkles,
  MapPin,
  Clock
} from "lucide-react";
import { TECHNOPAC_COMPANY } from "../data/technopacCompany";
import { useAuthStore } from "../store/authStore";
import { useSeo } from "../utils/useSeo";

interface DistributorDeal {
  id: string;
  clientCountry: string;
  projectName: string;
  scope: string;
  dealValue: string;
  stage: "INQUIRY" | "PROPOSAL_SHARED" | "FAT_COMPLETED" | "SHIPPED";
  targetShipment: string;
}

const SAMPLE_DEALS: DistributorDeal[] = [
  {
    id: "EXP-2024-51",
    clientCountry: "Colombo, Sri Lanka",
    projectName: "Ceylon Tea Bagging & Vacuum Line Expansion",
    scope: "2x TP-VFFS-100S + Multihead Weigher",
    dealValue: "$124,000 USD",
    stage: "FAT_COMPLETED",
    targetShipment: "28 Nov 2024",
  },
  {
    id: "EXP-2024-49",
    clientCountry: "Nairobi, Kenya",
    projectName: "East Africa Maize Flour & Grain Packing Plant",
    scope: "Turnkey Open Mouth Jumbo Line (TP-OM-50)",
    dealValue: "$88,500 USD",
    stage: "SHIPPED",
    targetShipment: "Shipped via Cochin Port",
  },
  {
    id: "EXP-2024-44",
    clientCountry: "Dubai, UAE",
    projectName: "Gulf Date Syrup & Sauce Bottling Line",
    scope: "6-Head Rotary Servo Liquid Monoblock",
    dealValue: "$142,000 USD",
    stage: "PROPOSAL_SHARED",
    targetShipment: "Q1 2025",
  },
];

export default function DistributorPortal() {
  useSeo({ title: "Global Export & Distributor Portal", robots: "noindex,nofollow" });
  const { user } = useAuthStore();
  const [deals, setDeals] = useState<DistributorDeal[]>(SAMPLE_DEALS);
  const [registeredDeal, setRegisteredDeal] = useState(false);
  const [pipelineTotalUsd, setPipelineTotalUsd] = useState("$625,000 USD");
  const [selectedDealId, setSelectedDealId] = useState<string | null>(null);
  const [exportForm, setExportForm] = useState({
    destinationCountry: "",
    destinationPort: "",
    machinesSummary: "",
    totalValueUsd: "",
    containerType: "40FT_HC" as "20FT_STD" | "40FT_STD" | "40FT_HC" | "LCL" | "AIR",
    lcNumber: "",
  });
  const [exportSubmitting, setExportSubmitting] = useState(false);
  const [exportError, setExportError] = useState("");
  const [exportSuccess, setExportSuccess] = useState("");

  function loadConsignments() {
    if (!user) return;
    api.get("/portal/distributor/consignments")
      .then((res) => {
        if (res.data?.consignments && res.data.consignments.length > 0) {
          setDeals(res.data.consignments.map((c: any) => ({
            id: c.consignmentNumber,
            clientCountry: `${c.destinationPort}, ${c.destinationCountry}`,
            projectName: c.machinesSummary,
            scope: `${c.containerType} Container (${c.containerNumber || 'Pending Assignment'})`,
            dealValue: `$${c.totalValueUsd.toLocaleString()} USD`,
            stage: c.status === "CUSTOMS_CLEARED" ? "FAT_COMPLETED" : c.status === "AT_SEA" ? "SHIPPED" : "PROPOSAL_SHARED",
            targetShipment: c.etd ? `ETD: ${new Date(c.etd).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}` : "Scheduled Q1 2025",
          })));
          if (res.data.pipelineUsd) {
            setPipelineTotalUsd(`$${res.data.pipelineUsd.toLocaleString()} USD`);
          }
        }
      })
      .catch((err: any) => {
        setExportError(err?.response?.data?.error || "Showing sample distributor pipeline; live consignments unavailable.");
      });
  }

  useEffect(() => {
    loadConsignments();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  async function submitExportProject() {
    setExportError("");
    setExportSuccess("");
    setExportSubmitting(true);
    try {
      const res = await api.post("/portal/distributor/consignment/create", {
        destinationCountry: exportForm.destinationCountry,
        destinationPort: exportForm.destinationPort,
        machinesSummary: exportForm.machinesSummary,
        totalValueUsd: Number(exportForm.totalValueUsd),
        containerType: exportForm.containerType,
        lcNumber: exportForm.lcNumber.trim() || undefined,
      });
      setExportSuccess(`Export project ${res.data?.consignment?.consignmentNumber || ""} registered.`);
      setRegisteredDeal(false);
      setExportForm({
        destinationCountry: "",
        destinationPort: "",
        machinesSummary: "",
        totalValueUsd: "",
        containerType: "40FT_HC",
        lcNumber: "",
      });
      loadConsignments();
    } catch (err: any) {
      setExportError(err?.response?.data?.error || "Failed to register export consignment.");
    } finally {
      setExportSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 py-8 px-4 sm:px-6 lg:px-8">
      <div className="fixed inset-0 bg-[radial-gradient(#1e293b_1px,transparent_1px)] [background-size:24px_24px] opacity-40 pointer-events-none" />

      <div className="max-w-7xl mx-auto relative z-10 space-y-6">
        {!user && (
          <div className="rounded-xl border border-amber-400/40 bg-amber-950/60 px-4 py-3 text-xs text-amber-200 flex items-center justify-between gap-2">
            <span>Sign in with a Distributor or Admin account to load live export consignments and register deals.</span>
            <Link to="/login" className="px-3 py-1 rounded-lg bg-amber-500 text-slate-950 font-bold shrink-0">
              Sign In
            </Link>
          </div>
        )}
        {/* Top Header */}
        <div className="bg-slate-900/90 border border-white/10 rounded-3xl p-6 sm:p-8 backdrop-blur-md shadow-2xl flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <span className="px-3 py-1 rounded-full bg-purple-500/20 text-purple-400 text-xs font-mono uppercase font-bold border border-purple-500/30 flex items-center gap-1.5">
                <Globe2 size={13} /> Global Channel & Export Partner Gateway
              </span>
              <span className="text-xs text-slate-400">• IEC Accreditation: 0405012391</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white font-display">
              International Distributor Portal
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-1 max-w-2xl">
              Register international packaging automation projects, download dealer price lists, track export container stuffing from Cochin & Chennai ports, and access multilingual technical brochures.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              onClick={() => setRegisteredDeal((prev) => !prev)}
              className="px-4 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs uppercase tracking-wider transition shadow-lg flex items-center gap-1.5"
            >
              <span>Register New Export Project</span>
              <ArrowRight size={14} />
            </button>
          </div>
        </div>

        {exportSuccess && (
          <div className="bg-emerald-950/60 border border-emerald-500/40 rounded-2xl p-4 text-xs text-emerald-200">
            ✓ {exportSuccess}
          </div>
        )}

        {registeredDeal && (
          <div className="bg-purple-950/60 border border-purple-500/40 rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-purple-100 uppercase tracking-wider">Register New Export Consignment</p>
              <button
                type="button"
                onClick={() => setRegisteredDeal(false)}
                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-xs text-slate-200"
              >
                Close
              </button>
            </div>
            {exportError && <p className="text-xs text-red-400">{exportError}</p>}
            <div className="grid sm:grid-cols-3 gap-2.5">
              <input
                placeholder="Destination Country (e.g. UAE)"
                value={exportForm.destinationCountry}
                onChange={(e) => setExportForm((p) => ({ ...p, destinationCountry: e.target.value }))}
                className="bg-slate-950 border border-white/15 rounded-xl px-3 py-2 text-xs text-white"
              />
              <input
                placeholder="Destination Port (e.g. Jebel Ali)"
                value={exportForm.destinationPort}
                onChange={(e) => setExportForm((p) => ({ ...p, destinationPort: e.target.value }))}
                className="bg-slate-950 border border-white/15 rounded-xl px-3 py-2 text-xs text-white"
              />
              <input
                type="number"
                min="1"
                placeholder="Total Value (USD)"
                value={exportForm.totalValueUsd}
                onChange={(e) => setExportForm((p) => ({ ...p, totalValueUsd: e.target.value }))}
                className="bg-slate-950 border border-white/15 rounded-xl px-3 py-2 text-xs text-white"
              />
            </div>
            <div className="grid sm:grid-cols-3 gap-2.5">
              <input
                placeholder="Machinery / Line Scope"
                value={exportForm.machinesSummary}
                onChange={(e) => setExportForm((p) => ({ ...p, machinesSummary: e.target.value }))}
                className="sm:col-span-2 bg-slate-950 border border-white/15 rounded-xl px-3 py-2 text-xs text-white"
              />
              <select
                value={exportForm.containerType}
                onChange={(e) => setExportForm((p) => ({ ...p, containerType: e.target.value as any }))}
                className="bg-slate-950 border border-white/15 rounded-xl px-3 py-2 text-xs text-white"
              >
                <option value="20FT_STD">20FT STD</option>
                <option value="40FT_STD">40FT STD</option>
                <option value="40FT_HC">40FT HC</option>
                <option value="LCL">LCL</option>
                <option value="AIR">AIR</option>
              </select>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                placeholder="LC / Bank Reference (optional)"
                value={exportForm.lcNumber}
                onChange={(e) => setExportForm((p) => ({ ...p, lcNumber: e.target.value }))}
                className="bg-slate-950 border border-white/15 rounded-xl px-3 py-2 text-xs text-white w-64"
              />
              <button
                type="button"
                disabled={exportSubmitting}
                onClick={submitExportProject}
                className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold disabled:opacity-50"
              >
                {exportSubmitting ? "Registering..." : "Create Export Consignment"}
              </button>
            </div>
          </div>
        )}

        {/* Global Performance Metrics */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-slate-900/80 border border-white/10 p-5 rounded-2xl">
            <span className="text-xs font-bold uppercase text-slate-400 block mb-1">Active Export Deals</span>
            <p className="text-3xl font-black text-purple-400 font-mono">{deals.length} Projects</p>
            <p className="text-[11px] text-slate-400 mt-1">Across 10+ target countries</p>
          </div>

          <div className="bg-slate-900/80 border border-white/10 p-5 rounded-2xl">
            <span className="text-xs font-bold uppercase text-slate-400 block mb-1">Pipeline Volume</span>
            <p className="text-3xl font-black text-emerald-400 font-mono">{pipelineTotalUsd}</p>
            <p className="text-[11px] text-slate-400 mt-1">Confirmed orders in queue</p>
          </div>

          <div className="bg-slate-900/80 border border-white/10 p-5 rounded-2xl">
            <span className="text-xs font-bold uppercase text-slate-400 block mb-1">Export Accreditation</span>
            <p className="text-3xl font-black text-white font-mono">IEC Verified</p>
            <p className="text-[11px] text-slate-400 mt-1">Govt of India Export Certified</p>
          </div>

          <div className="bg-slate-900/80 border border-white/10 p-5 rounded-2xl">
            <span className="text-xs font-bold uppercase text-slate-400 block mb-1">Container Dispatch</span>
            <p className="text-3xl font-black text-cyan-400 font-mono">24 Days</p>
            <p className="text-[11px] text-slate-400 mt-1">Average Ex-Works to Port dispatch</p>
          </div>
        </div>

        {/* Deals Pipeline Table */}
        <div className="bg-slate-900/80 border border-white/10 rounded-2xl p-6 space-y-4">
          <h3 className="text-base font-bold text-white">Registered International Projects Pipeline</h3>
          <div className="divide-y divide-white/5">
            {deals.map((deal) => (
              <div key={deal.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-purple-400 bg-purple-500/10 px-2 py-0.5 rounded border border-purple-500/20">
                      {deal.id}
                    </span>
                    <span className="text-xs text-slate-300 font-semibold">{deal.clientCountry}</span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300">
                      ● {deal.stage}
                    </span>
                  </div>
                  <h4 className="text-sm font-bold text-white">{deal.projectName}</h4>
                  <p className="text-xs text-slate-400">{deal.scope} • Target: {deal.targetShipment}</p>
                </div>

                <div className="text-right shrink-0">
                  <p className="text-base font-mono font-black text-emerald-400">{deal.dealValue}</p>
                  <button
                    type="button"
                    onClick={() => setSelectedDealId((prev) => (prev === deal.id ? null : deal.id))}
                    className="mt-1 text-xs text-purple-400 hover:text-purple-300 font-semibold underline"
                  >
                    {selectedDealId === deal.id ? "Hide Export Paperwork" : "View Export Paperwork"}
                  </button>
                  {selectedDealId === deal.id && (
                    <div className="mt-2 p-2.5 rounded-xl bg-black/40 border border-purple-500/30 text-left text-[11px] text-slate-300 space-y-0.5 max-w-xs">
                      <p>IEC Exporter Code: <strong className="text-white">0405012391</strong></p>
                      <p>Consignment Ref: <strong className="text-white">{deal.id}</strong></p>
                      <p>Destination: <strong className="text-white">{deal.clientCountry}</strong></p>
                      <p>Container / Dispatch: <strong className="text-white">{deal.targetShipment}</strong></p>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
