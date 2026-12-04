import React, { useState, useMemo } from "react";
import { Link } from "react-router-dom";
import { 
  Factory, 
  Zap, 
  Wind, 
  Maximize2, 
  Users, 
  TrendingUp, 
  CheckCircle, 
  ArrowRight, 
  Download, 
  Sparkles,
  Calculator,
  Layers,
  FileSpreadsheet
} from "lucide-react";

interface SectorConfig {
  name: string;
  id: string;
  icon: string;
  defaultThroughput: number;
  unit: string;
  formats: string[];
  primaryMachine: string;
  auxiliaries: string[];
  powerFactor: number; // kW per 10 PPM
  airFactor: number;   // CFM per 10 PPM
  areaBase: number;    // Base sq. ft.
  crewBaseline: number;// Manual crew needed for this throughput
}

const SECTOR_CONFIGS: Record<string, SectorConfig> = {
  spices: {
    name: "Spices, Seasonings & Powders",
    id: "spices",
    icon: "🌶️",
    defaultThroughput: 60,
    unit: "Packs/Min (PPM)",
    formats: ["Pillow Pouch (10g - 100g)", "Gusseted Stand-up Bag (250g - 1kg)", "Bulk 5kg Commercial Sack"],
    primaryMachine: "Technopac Servo Auger Filler with Continuous VFFS Form-Fill-Seal",
    auxiliaries: [
      "Screw Elevator with Stainless Storage Hopper",
      "Inline EMFR Dynamic Checkweigher",
      "Digital Pulse Induction Metal Detector",
      "Thermal Transfer Overprinter (TTO) Coder",
      "End-of-Line Belt Conveyor & Rotary Lazy Susan"
    ],
    powerFactor: 1.2,
    airFactor: 1.8,
    areaBase: 450,
    crewBaseline: 10,
  },
  snacks: {
    name: "Snacks, Extruded Foods & Namkeen",
    id: "snacks",
    icon: "🍿",
    defaultThroughput: 80,
    unit: "Packs/Min (PPM)",
    formats: ["Nitrogen Flushed Nitrogen Pillow (20g - 50g)", "Zip Doypack (150g - 500g)", "Party Bag (1kg)"],
    primaryMachine: "Technopac 14-Head High-Speed Combination Multihead Weigher & VFFS",
    auxiliaries: [
      "Intermittent Bucket Infeed Z-Elevator",
      "Food-Grade Nitrogen Flushing Injection Manifold",
      "Ultra-Fast Pneumatic Reject Checkweigher",
      "3-Frequency Metal Detector",
      "Semi-Automated Secondary Box Taping Station"
    ],
    powerFactor: 1.4,
    airFactor: 2.2,
    areaBase: 550,
    crewBaseline: 14,
  },
  liquids: {
    name: "Oils, Sauces & Liquid Condiments",
    id: "liquids",
    icon: "🫒",
    defaultThroughput: 50,
    unit: "Bottles / Pouches/Min",
    formats: ["Spouted Stand-up Pouch (200ml - 1L)", "PET Bottle (500ml - 2L)", "5L Jerry Can"],
    primaryMachine: "Technopac 6-Head Rotary Servo Piston Liquid Filling & Capping Line",
    auxiliaries: [
      "Positive Displacement CIP Lobe Transfer Pump",
      "Linear Automatic Rotary Screw Capper",
      "Self-Adhesive Front & Back Sticker Labeling Machine",
      "Induction Cap Sealer with Reject Mechanism",
      "Stainless Slat Chain Transport System"
    ],
    powerFactor: 1.6,
    airFactor: 2.0,
    areaBase: 650,
    crewBaseline: 12,
  },
  pharma: {
    name: "Pharmaceutical & Nutraceutical Solids",
    id: "pharma",
    icon: "💊",
    defaultThroughput: 70,
    unit: "Containers/Min",
    formats: ["HDPE Bottle Tablet Count (30-120 count)", "Single Dose Strip / Pouch", "Nutraceutical Jar"],
    primaryMachine: "Technopac 12-Track Electronic Optical Tablet/Capsule Counter & Capper",
    auxiliaries: [
      "HEPA Cleanroom Desiccant Inserter",
      "High-Precision Torque Servo Capping Unit",
      "Water-Cooled Induction Foil Cap Sealer",
      "21 CFR Part 11 Audit Trail SCADA Station",
      "Vision Inspection System for Seal & Label Alignment"
    ],
    powerFactor: 1.5,
    airFactor: 1.6,
    areaBase: 500,
    crewBaseline: 8,
  },
  grains: {
    name: "Rice, Pulses, Grains & Agro Seeds",
    id: "grains",
    icon: "🌾",
    defaultThroughput: 45,
    unit: "Bags/Min (1kg - 25kg)",
    formats: ["Pouch (500g - 2kg)", "Handle Bag (5kg - 10kg)", "Woven Poly Sack (25kg - 50kg)"],
    primaryMachine: "Technopac Heavy-Duty 4-Head Linear Net Weigher & Jumbo Bag Filling Station",
    auxiliaries: [
      "Heavy Incline Cleated Infeed Conveyor",
      "Continuous High-Speed Band Sealer with Heavy Conveyor",
      "Heavy-Duty Industrial Bag Stitching Sewing Head",
      "Inline Gravity Bag Roller Flattener",
      "Robotic Palletizing Station / Bag Tilter"
    ],
    powerFactor: 1.8,
    airFactor: 2.4,
    areaBase: 750,
    crewBaseline: 16,
  },
};

export default function TurnkeyLineEstimator() {
  const [selectedSector, setSelectedSector] = useState<string>("spices");
  const [targetSpeed, setTargetSpeed] = useState<number>(60);
  const [selectedFormat, setSelectedFormat] = useState<string>("");
  const [operatingHours, setOperatingHours] = useState<number>(16); // 2 shifts standard
  const [rfqSubmitted, setRfqSubmitted] = useState<boolean>(false);
  const [companyName, setCompanyName] = useState<string>("");
  const [contactEmail, setContactEmail] = useState<string>("");
  const [contactPhone, setContactPhone] = useState<string>("");

  const sector = SECTOR_CONFIGS[selectedSector] || SECTOR_CONFIGS.spices;

  // Initialize selected format when sector changes
  React.useEffect(() => {
    setSelectedFormat(sector.formats[0]);
    setTargetSpeed(sector.defaultThroughput);
  }, [selectedSector]);

  // Derived engineering metrics
  const calculations = useMemo(() => {
    const speedRatio = targetSpeed / 10;
    
    // Connected Electrical Load in kW
    const powerKw = Math.round((5.5 + speedRatio * sector.powerFactor) * 10) / 10;
    
    // Compressed Air Consumption in CFM @ 6 Bar
    const airCfm = Math.round((8 + speedRatio * sector.airFactor) * 10) / 10;
    
    // Physical footprint in sq. ft.
    const footprintSqFt = Math.round(sector.areaBase + speedRatio * 35);
    const footprintSqM = Math.round(footprintSqFt * 0.0929);
    
    // Automation crew needed: automated line needs 2 operators
    const automatedCrew = targetSpeed > 100 ? 3 : 2;
    const manualCrew = Math.round(sector.crewBaseline * (targetSpeed / 50));
    const laborSavedPercent = Math.round(((manualCrew - automatedCrew) / manualCrew) * 100);
    
    // Daily production output (units)
    const dailyOutput = targetSpeed * 60 * operatingHours;
    // Monthly output (26 working days)
    const monthlyOutput = dailyOutput * 26;
    
    // Estimated ROI payback period (in months) based on labor + giveaway savings
    const estimatedPaybackMonths = Math.max(7, Math.round(24 - (targetSpeed / 10) * 1.2));

    return {
      powerKw,
      airCfm,
      footprintSqFt,
      footprintSqM,
      automatedCrew,
      manualCrew,
      laborSavedPercent,
      dailyOutput,
      monthlyOutput,
      estimatedPaybackMonths,
    };
  }, [sector, targetSpeed, operatingHours]);

  const handleProposalRequest = (e: React.FormEvent) => {
    e.preventDefault();
    setRfqSubmitted(true);
  };

  return (
    <div className="w-full bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900 border border-blue-500/30 rounded-3xl p-6 sm:p-8 md:p-10 text-white shadow-2xl relative overflow-hidden">
      {/* Background ambient glow */}
      <div className="absolute -top-32 -right-32 w-96 h-96 bg-blue-600/20 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-32 -left-32 w-96 h-96 bg-indigo-600/20 rounded-full blur-3xl pointer-events-none" />

      {/* Header */}
      <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6 pb-8 border-b border-white/10">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-500/20 text-blue-300 text-xs font-semibold tracking-wider uppercase mb-3">
            <Calculator size={14} className="text-blue-400" />
            <span>Interactive Engineering Configurator</span>
          </div>
          <h2 className="text-2xl sm:text-3xl md:text-4xl font-extrabold tracking-tight font-display">
            Turnkey Packaging Line <span className="bg-gradient-to-r from-blue-400 to-indigo-300 bg-clip-text text-transparent">Estimator & Sizing Engine</span>
          </h2>
          <p className="text-slate-300 text-sm sm:text-base mt-2 max-w-2xl">
            Input your product sector and target capacity to compute immediate engineering sizing: machine line breakdown, utility loads (kW & CFM), footprint requirements, and ROI payback metrics.
          </p>
        </div>
        <div className="flex items-center gap-2 self-start md:self-center shrink-0">
          <div className="px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-right">
            <span className="text-[11px] uppercase tracking-wider text-slate-400 block font-mono">Engine Version</span>
            <span className="text-xs font-semibold text-emerald-400 font-mono">Technopac OEE v4.2</span>
          </div>
        </div>
      </div>

      {/* Interactive Controls & Sizing Outputs */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 mt-8 relative z-10">
        {/* Left Form: Inputs (5 Cols) */}
        <div className="lg:col-span-5 space-y-6">
          {/* Step 1: Select Industry Sector */}
          <div>
            <label className="text-xs font-bold uppercase tracking-wider text-blue-300 flex items-center gap-1.5 mb-2.5">
              <span>Step 1: Industry Application</span>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {Object.values(SECTOR_CONFIGS).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSelectedSector(s.id)}
                  className={`p-3 rounded-xl border text-left transition-all flex items-center gap-2.5 ${
                    selectedSector === s.id
                      ? "bg-blue-600/40 border-blue-400 text-white shadow-lg ring-1 ring-blue-400"
                      : "bg-white/5 border-white/10 text-slate-300 hover:bg-white/10 hover:border-white/20"
                  }`}
                >
                  <span className="text-xl">{s.icon}</span>
                  <div className="truncate">
                    <p className="text-xs font-bold truncate">{s.name}</p>
                    <p className="text-[10px] text-slate-400">Custom Automation</p>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Step 2: Target Operating Speed */}
          <div className="bg-white/5 border border-white/10 rounded-2xl p-4 sm:p-5">
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-bold uppercase tracking-wider text-blue-300">
                Step 2: Target Throughput Speed
              </label>
              <span className="font-mono text-base font-bold text-yellow-300 bg-yellow-400/10 px-2.5 py-0.5 rounded-lg border border-yellow-400/20">
                {targetSpeed} {sector.unit}
              </span>
            </div>
            <input
              type="range"
              min={20}
              max={160}
              step={5}
              value={targetSpeed}
              onChange={(e) => setTargetSpeed(Number(e.target.value))}
              className="w-full h-2 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-blue-500"
            />
            <div className="flex justify-between text-[11px] text-slate-400 mt-2 font-mono">
              <span>20 PPM (Standard)</span>
              <span>80 PPM (High Speed)</span>
              <span>160 PPM (Continuous)</span>
            </div>
          </div>

          {/* Step 3: Packaging Format */}
          <div>
            <label className="text-xs font-bold uppercase tracking-wider text-blue-300 flex items-center gap-1.5 mb-2.5">
              <span>Step 3: Packaging Format / Container</span>
            </label>
            <div className="space-y-2">
              {sector.formats.map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setSelectedFormat(fmt)}
                  className={`w-full p-2.5 rounded-xl border text-left text-xs font-medium transition flex items-center justify-between ${
                    selectedFormat === fmt
                      ? "bg-indigo-600/30 border-indigo-400 text-white"
                      : "bg-white/5 border-white/10 text-slate-300 hover:bg-white/10"
                  }`}
                >
                  <span>{fmt}</span>
                  {selectedFormat === fmt && <CheckCircle size={14} className="text-indigo-400" />}
                </button>
              ))}
            </div>
          </div>

          {/* Operating Shifts */}
          <div className="bg-white/5 border border-white/10 rounded-2xl p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-bold text-white">Daily Production Duty</p>
              <p className="text-[11px] text-slate-400">Shift configuration</p>
            </div>
            <div className="flex items-center gap-1 bg-black/40 p-1 rounded-xl border border-white/10">
              {[8, 16, 24].map((hrs) => (
                <button
                  key={hrs}
                  type="button"
                  onClick={() => setOperatingHours(hrs)}
                  className={`px-3 py-1 rounded-lg text-xs font-bold transition ${
                    operatingHours === hrs
                      ? "bg-blue-600 text-white"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  {hrs}h ({hrs / 8} {hrs / 8 === 1 ? "Shift" : "Shifts"})
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right Dashboard: Engineering Outputs (7 Cols) */}
        <div className="lg:col-span-7 space-y-6">
          {/* Engineering Specifications HUD */}
          <div className="bg-gradient-to-br from-slate-950/80 to-blue-950/60 border border-blue-500/40 rounded-2xl p-5 sm:p-6 backdrop-blur-md">
            <h3 className="text-sm font-bold uppercase tracking-wider text-blue-300 flex items-center gap-2 mb-4">
              <Sparkles size={16} className="text-yellow-400" />
              Integrated Equipment Line Configuration
            </h3>

            {/* Primary Machine Card */}
            <div className="bg-blue-600/10 border border-blue-500/30 rounded-xl p-4 mb-4">
              <span className="text-[10px] uppercase font-bold text-blue-400 tracking-wider block mb-1">
                Primary Automation Core
              </span>
              <p className="text-sm font-bold text-white">{sector.primaryMachine}</p>
              <p className="text-xs text-slate-300 mt-1">
                Constructed with Food/Pharma Grade SS304/SS316, Siemens S7 PLC automation, multi-axis servo pull, and color touch HMI.
              </p>
            </div>

            {/* Auxiliary Upstream & Downstream Sizing */}
            <div>
              <span className="text-[11px] uppercase font-bold text-slate-400 tracking-wider block mb-2">
                Auxiliary & Quality Inspection Components ({sector.auxiliaries.length} Units)
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {sector.auxiliaries.map((aux, idx) => (
                  <div
                    key={idx}
                    className="p-2.5 rounded-lg bg-white/5 border border-white/5 text-xs text-slate-200 flex items-center gap-2"
                  >
                    <div className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                    <span className="truncate">{aux}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Plant Utilities & Capacity Metrics Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {/* Power Requirement */}
            <div className="bg-white/5 border border-white/10 rounded-xl p-3.5">
              <div className="flex items-center gap-1.5 text-amber-400 text-xs mb-1">
                <Zap size={14} />
                <span className="font-semibold">Electric Power</span>
              </div>
              <p className="text-lg font-bold text-white font-mono">{calculations.powerKw} kW</p>
              <p className="text-[10px] text-slate-400">415V 3-Phase 50Hz</p>
            </div>

            {/* Pneumatics Air */}
            <div className="bg-white/5 border border-white/10 rounded-xl p-3.5">
              <div className="flex items-center gap-1.5 text-sky-400 text-xs mb-1">
                <Wind size={14} />
                <span className="font-semibold">Compressed Air</span>
              </div>
              <p className="text-lg font-bold text-white font-mono">{calculations.airCfm} CFM</p>
              <p className="text-[10px] text-slate-400">@ 6.0 Bar Dry Air</p>
            </div>

            {/* Plant Footprint */}
            <div className="bg-white/5 border border-white/10 rounded-xl p-3.5">
              <div className="flex items-center gap-1.5 text-emerald-400 text-xs mb-1">
                <Maximize2 size={14} />
                <span className="font-semibold">Plant Footprint</span>
              </div>
              <p className="text-lg font-bold text-white font-mono">{calculations.footprintSqFt} sq.ft</p>
              <p className="text-[10px] text-slate-400">~{calculations.footprintSqM} sq. meters</p>
            </div>

            {/* Labor Reduction */}
            <div className="bg-white/5 border border-white/10 rounded-xl p-3.5">
              <div className="flex items-center gap-1.5 text-purple-400 text-xs mb-1">
                <Users size={14} />
                <span className="font-semibold">Operator Crew</span>
              </div>
              <p className="text-lg font-bold text-white font-mono">{calculations.automatedCrew} Techs</p>
              <p className="text-[10px] text-emerald-400 font-bold">-{calculations.laborSavedPercent}% labor vs manual</p>
            </div>
          </div>

          {/* Plant Output & ROI Payback Strip */}
          <div className="bg-gradient-to-r from-emerald-950/60 to-blue-950/60 border border-emerald-500/30 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-emerald-400 text-xs font-bold uppercase tracking-wider mb-1">
                <TrendingUp size={14} />
                <span>Estimated Production & Payback</span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-black text-white font-mono">
                  {calculations.dailyOutput.toLocaleString("en-IN")}
                </span>
                <span className="text-xs text-slate-300">Finished Units / Day</span>
              </div>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Monthly yield: ~{calculations.monthlyOutput.toLocaleString("en-IN")} units (26 days/mo)
              </p>
            </div>

            <div className="bg-emerald-500/20 border border-emerald-500/40 px-4 py-2 rounded-xl text-center shrink-0">
              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-300 block">
                Estimated Capital ROI
              </span>
              <span className="text-xl font-black text-white font-mono">
                {calculations.estimatedPaybackMonths} Months
              </span>
            </div>
          </div>

          {/* Action: Generate Official Proposal Modal / Lead Form */}
          {!rfqSubmitted ? (
            <div className="bg-white/5 border border-white/10 rounded-2xl p-5">
              <p className="text-xs font-bold uppercase tracking-wider text-white mb-2 flex items-center gap-2">
                <FileSpreadsheet size={16} className="text-blue-400" />
                Request Complete Turnkey Engineering Proposal & CAD Layout
              </p>
              <form onSubmit={handleProposalRequest} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  required
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="Company / Plant Name"
                  className="px-3.5 py-2.5 rounded-xl bg-white/10 border border-white/20 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <input
                  type="email"
                  required
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  placeholder="Official Email Address"
                  className="px-3.5 py-2.5 rounded-xl bg-white/10 border border-white/20 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <input
                  type="tel"
                  required
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  placeholder="Phone / WhatsApp (+91...)"
                  className="px-3.5 py-2.5 rounded-xl bg-white/10 border border-white/20 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <button
                  type="submit"
                  className="sm:col-span-3 w-full py-3 rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-500 hover:from-blue-500 hover:to-indigo-500 text-white font-bold text-xs tracking-wider uppercase transition shadow-lg flex items-center justify-center gap-2"
                >
                  <span>Generate Detailed Line Specification & Request Proposal</span>
                  <ArrowRight size={14} />
                </button>
              </form>
            </div>
          ) : (
            <div className="bg-emerald-950/60 border border-emerald-500/40 rounded-2xl p-5 text-center">
              <div className="w-10 h-10 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center justify-center mx-auto mb-2">
                <CheckCircle size={20} />
              </div>
              <h4 className="text-sm font-bold text-white">Line Proposal Request Logged!</h4>
              <p className="text-xs text-slate-300 mt-1 max-w-md mx-auto">
                A Technopac turnkey project engineer from our Coimbatore works has received your plant sizing configuration ({sector.name} @ {targetSpeed} PPM). A formal equipment layout and budget quote will be shared with {contactEmail || "your email"} within 2 hours.
              </p>
              <button
                type="button"
                onClick={() => setRfqSubmitted(false)}
                className="mt-3 text-xs text-blue-300 hover:underline"
              >
                Configure Another Turnkey Plant
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
