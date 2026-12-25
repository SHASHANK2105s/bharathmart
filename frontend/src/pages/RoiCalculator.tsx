import { useState, useMemo, useEffect } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import { useSeo } from "../utils/useSeo";
import {
  Calculator,
  TrendingUp,
  Clock,
  ShieldCheck,
  Download,
  CheckCircle2,
  Sparkles,
  PhoneCall,
  FileText,
  Factory,
  ChevronRight,
  Info,
  DollarSign,
  Send,
  Building2,
  User,
  Mail,
  Phone,
  MapPin,
  X,
} from "lucide-react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  BarChart,
  Bar,
} from "recharts";
import { TECHNOPAC_COMPANY } from "../data/technopacCompany";
import { IndustrialBackground } from "../components/backgrounds/MarketplaceBackgrounds";

interface PresetItem {
  id: string;
  name: string;
  model: string;
  industry: string;
  defaultCost: number;
  typicalWorkers: number;
  typicalScrapMonthly: number;
  powerKw: string;
  throughput: string;
  description: string;
}

const PRESETS: PresetItem[] = [
  {
    id: "vffs-multihead",
    name: "Continuous-Motion VFFS Form-Fill-Seal Packaging Line",
    model: "TP-VFFS-100C",
    industry: "Snacks, Grains & Spices",
    defaultCost: 1850000,
    typicalWorkers: 6,
    typicalScrapMonthly: 28000,
    powerKw: "4.8 kW",
    throughput: "80 - 120 Bags/Min",
    description: "Replaces manual hand-weighing, pouch forming, and heat sealing with 14-head dimple pan weigher and continuous servo pull.",
  },
  {
    id: "auger-powder",
    name: "Precision Servo Auger Cleanroom Powder Packaging Line",
    model: "TP-AUG-50S",
    industry: "Dairy, Spices, Flour & Pharma",
    defaultCost: 1450000,
    typicalWorkers: 5,
    typicalScrapMonthly: 35000,
    powerKw: "4.2 kW",
    throughput: "40 - 65 Bags/Min",
    description: "Negative-pressure dust-tight volumetric auger filling eliminating expensive product giveaway and powder dispersion.",
  },
  {
    id: "liquid-bottling",
    name: "Rotary Ghee & Edible Oil Monoblock Bottling Line",
    model: "TP-MONO-60B",
    industry: "Edible Oils, Ghee, Syrups & Condiments",
    defaultCost: 2450000,
    typicalWorkers: 8,
    typicalScrapMonthly: 45000,
    powerKw: "6.5 kW",
    throughput: "50 - 75 Bottles/Min",
    description: "Integrated bottle rinser, servo gravimetric filling, nitrogen dosing, and rotary chuck capping in one compact monoblock.",
  },
  {
    id: "case-packer",
    name: "Fully Automated End-of-Line Secondary Case Packer",
    model: "TP-CASE-25D",
    industry: "FMCG, Food & Secondary Packaging",
    defaultCost: 3250000,
    typicalWorkers: 10,
    typicalScrapMonthly: 20000,
    powerKw: "7.8 kW",
    throughput: "20 - 30 Cases/Min",
    description: "High-speed delta robotic carton pick-and-place, bottom/top flap tape sealing, and automated palletizer infeed.",
  },
];

function formatINR(amount: number): string {
  return "₹" + Math.round(amount).toLocaleString("en-IN");
}

export default function RoiCalculator() {
  useSeo({
    title: "Automation ROI & Payback Calculator",
    description: "Calculate machinery capital payback timeline, labor savings, and 5-year automation ROI before issuing an RFQ on BharathMart.",
    canonical: "/roi-calculator",
  });
  const [presets, setPresets] = useState<PresetItem[]>(PRESETS);
  const [selectedPresetId, setSelectedPresetId] = useState<string>("vffs-multihead");
  const [machineCost, setMachineCost] = useState<number>(1850000);
  const [workersPerShift, setWorkersPerShift] = useState<number>(6);
  const [shiftsPerDay, setShiftsPerDay] = useState<number>(2);
  const [monthlyWage, setMonthlyWage] = useState<number>(18000);
  const [monthlyScrapLoss, setMonthlyScrapLoss] = useState<number>(28000);

  // Proposal modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [clientCompany, setClientCompany] = useState("");
  const [contactName, setContactName] = useState("");
  const [clientEmail, setClientEmail] = useState("");
  const [clientPhone, setClientPhone] = useState("");
  const [clientCity, setClientCity] = useState("Coimbatore");
  const [clientState, setClientState] = useState("Tamil Nadu");
  const [isGenerating, setIsGenerating] = useState(false);
  const [downloadSuccess, setDownloadSuccess] = useState(false);

  useEffect(() => {
    let active = true;
    api
      .get("/proposals/presets")
      .then((res) => {
        if (!active) return;
        const rows = Array.isArray(res.data?.presets) ? res.data.presets : [];
        if (rows.length === 0) return;
        setPresets(
          rows.map((r: any) => {
            const fallback = PRESETS.find((p) => p.id === r.id);
            return {
              id: r.id,
              name: r.name,
              model: r.model,
              industry: r.industry,
              defaultCost: r.defaultPrice ?? fallback?.defaultCost ?? 1850000,
              typicalWorkers: r.typicalReplacedLabor ?? fallback?.typicalWorkers ?? 6,
              typicalScrapMonthly: fallback?.typicalScrapMonthly ?? 28000,
              powerKw: r.powerKw || fallback?.powerKw || "4.8 kW",
              throughput: r.throughput || fallback?.throughput || "60 Bags/Min",
              description: Array.isArray(r.specs)
                ? r.specs.slice(0, 2).join(" • ")
                : fallback?.description || "",
            };
          })
        );
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const activePreset = useMemo(
    () => presets.find((p) => p.id === selectedPresetId) || presets[0],
    [presets, selectedPresetId]
  );

  const handleSelectPreset = (preset: PresetItem) => {
    setSelectedPresetId(preset.id);
    setMachineCost(preset.defaultCost);
    setWorkersPerShift(preset.typicalWorkers);
    setMonthlyScrapLoss(preset.typicalScrapMonthly);
  };

  // Financial and ROI Calculations
  const calculations = useMemo(() => {
    const totalWorkers = workersPerShift * shiftsPerDay;
    const monthlyLaborExpense = totalWorkers * monthlyWage;
    const annualLaborExpense = monthlyLaborExpense * 12;

    // Automation typically replaces ~85% of manual packing floor labor
    const annualLaborSavings = annualLaborExpense * 0.85;

    // Modern multihead / gravimetric filler reduces product giveaway and film scrap by ~75%
    const annualScrapSavings = monthlyScrapLoss * 12 * 0.75;

    const totalAnnualSavings = annualLaborSavings + annualScrapSavings;
    const monthlyNetSavings = totalAnnualSavings / 12;

    const paybackMonths =
      totalAnnualSavings > 0
        ? Number(((machineCost / totalAnnualSavings) * 12).toFixed(1))
        : 12.0;

    const fiveYearNetGain = totalAnnualSavings * 5 - machineCost;
    const fiveYearRoiPercent =
      machineCost > 0
        ? Math.round((fiveYearNetGain / machineCost) * 100)
        : 0;

    // Yearly projection for Recharts AreaChart
    const projectionData = [
      { year: "Year 0", manualCost: 0, automatedSavings: 0, netBenefit: -machineCost },
      {
        year: "Year 1",
        manualCost: Math.round(annualLaborExpense + monthlyScrapLoss * 12),
        automatedSavings: Math.round(totalAnnualSavings),
        netBenefit: Math.round(totalAnnualSavings - machineCost),
      },
      {
        year: "Year 2",
        manualCost: Math.round((annualLaborExpense + monthlyScrapLoss * 12) * 2),
        automatedSavings: Math.round(totalAnnualSavings * 2),
        netBenefit: Math.round(totalAnnualSavings * 2 - machineCost),
      },
      {
        year: "Year 3",
        manualCost: Math.round((annualLaborExpense + monthlyScrapLoss * 12) * 3),
        automatedSavings: Math.round(totalAnnualSavings * 3),
        netBenefit: Math.round(totalAnnualSavings * 3 - machineCost),
      },
      {
        year: "Year 4",
        manualCost: Math.round((annualLaborExpense + monthlyScrapLoss * 12) * 4),
        automatedSavings: Math.round(totalAnnualSavings * 4),
        netBenefit: Math.round(totalAnnualSavings * 4 - machineCost),
      },
      {
        year: "Year 5",
        manualCost: Math.round((annualLaborExpense + monthlyScrapLoss * 12) * 5),
        automatedSavings: Math.round(totalAnnualSavings * 5),
        netBenefit: Math.round(fiveYearNetGain),
      },
    ];

    // Cost Breakdown Bar Data
    const breakdownData = [
      { category: "Labor Savings", amount: Math.round(annualLaborSavings) },
      { category: "Giveaway/Scrap Saved", amount: Math.round(annualScrapSavings) },
    ];

    return {
      totalWorkers,
      annualLaborSavings,
      annualScrapSavings,
      totalAnnualSavings,
      monthlyNetSavings,
      paybackMonths,
      fiveYearNetGain,
      fiveYearRoiPercent,
      projectionData,
      breakdownData,
    };
  }, [machineCost, workersPerShift, shiftsPerDay, monthlyWage, monthlyScrapLoss]);

  // Handle PDF Generation and Direct Download
  const [proposalError, setProposalError] = useState("");
  const handleDownloadProposal = async (e: React.FormEvent) => {
    e.preventDefault();
    setProposalError("");
    if (!clientCompany || !contactName || !clientEmail || !clientPhone) {
      setProposalError("Please fill in company name, contact person, email, and phone number.");
      return;
    }

    setIsGenerating(true);
    setDownloadSuccess(false);

    try {
      const response = await api.post(
        "/proposals/download-pdf",
        {
          presetId: activePreset.id,
          customPrice: machineCost,
          client: {
            companyName: clientCompany,
            contactPerson: contactName,
            email: clientEmail,
            phone: clientPhone,
            city: clientCity,
            state: clientState,
          },
          projectTitle: `${activePreset.name} Automated Packaging System`,
          industry: activePreset.industry,
          roi: {
            annualLaborSavings: calculations.annualLaborSavings,
            annualScrapSavings: calculations.annualScrapSavings,
            totalAnnualSavings: calculations.totalAnnualSavings,
            paybackMonths: calculations.paybackMonths,
            fiveYearNetRoi: calculations.fiveYearNetGain,
          },
        },
        { responseType: "blob" }
      );

      const blob = new Blob([response.data], { type: "application/pdf" });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Technopac_Engineering_Proposal_${activePreset.model}.pdf`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);

      setDownloadSuccess(true);
      setTimeout(() => {
        setIsModalOpen(false);
        setDownloadSuccess(false);
      }, 2500);
    } catch (err: any) {
      console.error("Proposal download error:", err);
      setProposalError("Unable to generate PDF at this moment. Please call our Coimbatore engineering desk.");
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="w-full min-h-screen bg-[#070B14] text-slate-100 font-sans pb-24">
      {/* Top Banner / Hero */}
      <section className="relative overflow-hidden bg-[#0B1528] border-b border-white/10 pt-10 pb-12 px-4 sm:px-6 lg:px-8">
        <IndustrialBackground priority="high" overlay="navy" />
        
        <div className="max-w-7xl mx-auto relative z-10">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-semibold tracking-wide uppercase">
              <Sparkles size={14} />
              CapEx Decision & Payback Modeler
            </div>

            <div className="flex items-center gap-3 text-xs text-slate-400">
              <span className="flex items-center gap-1">
                <ShieldCheck size={14} className="text-blue-400" />
                ISO 9001:2015 & CE Certified
              </span>
              <span className="hidden sm:inline">•</span>
              <span className="hidden sm:inline">Coimbatore 50,000 Sq. Ft. Manufacturing Plant</span>
            </div>
          </div>

          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-black tracking-tight text-white mb-3">
            Packaging Automation <span className="text-transparent bg-clip-text bg-gradient-to-r from-blue-400 via-indigo-300 to-emerald-400">ROI & Payback Calculator</span>
          </h1>

          <p className="text-slate-300 text-sm sm:text-base max-w-3xl leading-relaxed">
            Evaluate your capital expenditure (CapEx) return for continuous VFFS baggers, auger powder lines, rotary bottling monoblocks, and secondary case packers. Calculate labor savings, weight giveaway reduction, and payback timeline in real time.
          </p>
        </div>
      </section>

      {/* Main Content Workspace */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-8">
        {/* Machinery Presets Bar */}
        <div className="mb-8">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-2">
              <Factory size={15} className="text-blue-400" />
              1. Select Packaging Equipment Preset
            </h2>
            <span className="text-xs text-blue-400">Values pre-fill standard Coimbatore benchmarks</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {presets.map((preset) => {
              const isSelected = preset.id === selectedPresetId;
              return (
                <button
                  key={preset.id}
                  onClick={() => handleSelectPreset(preset)}
                  className={`text-left p-4 rounded-xl border transition-all duration-200 relative ${
                    isSelected
                      ? "bg-blue-950/40 border-blue-500 shadow-lg shadow-blue-950/60 ring-1 ring-blue-500"
                      : "bg-slate-900/60 border-slate-800 hover:border-slate-700 hover:bg-slate-900/90"
                  }`}
                >
                  {isSelected && (
                    <div className="absolute top-2.5 right-2.5 w-2.5 h-2.5 rounded-full bg-emerald-400 shadow-sm shadow-emerald-400" />
                  )}
                  <span className="text-[10px] font-bold text-blue-400 uppercase tracking-wider">
                    {preset.model}
                  </span>
                  <h3 className="text-sm font-bold text-white mt-1 leading-snug line-clamp-2">
                    {preset.name}
                  </h3>
                  <div className="mt-3 flex items-center justify-between text-xs text-slate-300">
                    <span className="font-extrabold text-emerald-400">{formatINR(preset.defaultCost)}</span>
                    <span className="text-[11px] text-slate-400">{preset.throughput}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Two-Column Grid: Left Controls, Right Real-Time Results & Chart */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Column: Interactive Parameters (5 Cols) */}
          <div className="lg:col-span-5 space-y-6 bg-slate-900/60 border border-slate-800 rounded-2xl p-6 backdrop-blur-sm">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h2 className="text-sm font-bold uppercase tracking-wider text-white flex items-center gap-2">
                <Calculator size={16} className="text-emerald-400" />
                2. Operational Parameters
              </h2>
              <span className="text-[11px] text-slate-400">Adjust to your plant scale</span>
            </div>

            {/* Parameter 1: Machine Investment Cost */}
            <div>
              <div className="flex justify-between items-center mb-1.5">
                <label className="text-xs font-semibold text-slate-300">
                  Target Machine Investment (CapEx)
                </label>
                <span className="text-sm font-black text-emerald-400">{formatINR(machineCost)}</span>
              </div>
              <input
                type="range"
                min={800000}
                max={6000000}
                step={50000}
                value={machineCost}
                onChange={(e) => setMachineCost(Number(e.target.value))}
                className="w-full h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-emerald-500"
              />
              <div className="flex justify-between text-[10px] text-slate-500 mt-1">
                <span>₹8 Lakh</span>
                <span>₹35 Lakh</span>
                <span>₹60 Lakh</span>
              </div>
            </div>

            {/* Parameter 2: Manual Workers Replaced Per Shift */}
            <div>
              <div className="flex justify-between items-center mb-1.5">
                <label className="text-xs font-semibold text-slate-300">
                  Manual Packing Workers per Shift
                </label>
                <span className="text-sm font-black text-blue-400">{workersPerShift} Workers</span>
              </div>
              <input
                type="range"
                min={1}
                max={20}
                step={1}
                value={workersPerShift}
                onChange={(e) => setWorkersPerShift(Number(e.target.value))}
                className="w-full h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-blue-500"
              />
              <div className="flex justify-between text-[10px] text-slate-500 mt-1">
                <span>1 Worker</span>
                <span>10 Workers</span>
                <span>20 Workers</span>
              </div>
            </div>

            {/* Parameter 3: Operational Shifts per Day */}
            <div>
              <label className="text-xs font-semibold text-slate-300 block mb-2">
                Operational Shifts per Day
              </label>
              <div className="grid grid-cols-3 gap-2">
                {[1, 2, 3].map((shiftCount) => (
                  <button
                    key={shiftCount}
                    onClick={() => setShiftsPerDay(shiftCount)}
                    className={`py-2 px-3 rounded-lg text-xs font-bold border transition ${
                      shiftsPerDay === shiftCount
                        ? "bg-blue-600 border-blue-400 text-white shadow-md shadow-blue-600/30"
                        : "bg-slate-800/80 border-slate-700 text-slate-300 hover:bg-slate-800"
                    }`}
                  >
                    {shiftCount} {shiftCount === 1 ? "Shift (8h)" : shiftCount === 2 ? "Shifts (16h)" : "Shifts (24h)"}
                  </button>
                ))}
              </div>
            </div>

            {/* Parameter 4: Average Monthly Wage per Worker */}
            <div>
              <div className="flex justify-between items-center mb-1.5">
                <label className="text-xs font-semibold text-slate-300">
                  Average Monthly Wage per Operator
                </label>
                <span className="text-sm font-black text-indigo-400">{formatINR(monthlyWage)} /mo</span>
              </div>
              <input
                type="range"
                min={12000}
                max={40000}
                step={1000}
                value={monthlyWage}
                onChange={(e) => setMonthlyWage(Number(e.target.value))}
                className="w-full h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-indigo-500"
              />
              <div className="flex justify-between text-[10px] text-slate-500 mt-1">
                <span>₹12,000</span>
                <span>₹25,000</span>
                <span>₹40,000</span>
              </div>
            </div>

            {/* Parameter 5: Material Giveaway & Scrap Loss */}
            <div>
              <div className="flex justify-between items-center mb-1.5">
                <label className="text-xs font-semibold text-slate-300">
                  Current Product Giveaway & Scrap Loss
                </label>
                <span className="text-sm font-black text-amber-400">{formatINR(monthlyScrapLoss)} /mo</span>
              </div>
              <input
                type="range"
                min={5000}
                max={100000}
                step={5000}
                value={monthlyScrapLoss}
                onChange={(e) => setMonthlyScrapLoss(Number(e.target.value))}
                className="w-full h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-amber-500"
              />
              <div className="flex justify-between text-[10px] text-slate-500 mt-1">
                <span>₹5,000/mo</span>
                <span>₹50,000/mo</span>
                <span>₹1,00,000/mo</span>
              </div>
              <p className="text-[11px] text-slate-500 mt-1.5 flex items-center gap-1">
                <Info size={12} />
                Gravimetric multihead precision cuts overfill giveaway by up to 75%.
              </p>
            </div>

            {/* Active Machine Specs Card */}
            <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-4 text-xs space-y-2">
              <div className="text-slate-400 font-semibold uppercase tracking-wider text-[10px]">
                Preset Specifications ({activePreset.model})
              </div>
              <div className="text-slate-200 leading-relaxed font-medium">
                {activePreset.description}
              </div>
              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-800 text-[11px]">
                <div>
                  <span className="text-slate-400">Connected Load: </span>
                  <span className="font-bold text-white">{activePreset.powerKw}</span>
                </div>
                <div>
                  <span className="text-slate-400">Design Speed: </span>
                  <span className="font-bold text-white">{activePreset.throughput}</span>
                </div>
              </div>
            </div>

            {/* Download Proposal Button */}
            <button
              onClick={() => setIsModalOpen(true)}
              className="w-full py-3.5 px-4 rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-emerald-600 hover:from-blue-500 hover:to-emerald-500 text-white font-extrabold text-sm shadow-lg shadow-blue-900/40 flex items-center justify-center gap-2 transition"
            >
              <Download size={16} />
              Download Commercial Proposal (PDF)
            </button>
          </div>

          {/* Right Column: Scorecard, Cumulative 5-Year Chart & Breakdown (7 Cols) */}
          <div className="lg:col-span-7 space-y-6">
            {/* Top 3 High-Impact KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* Card 1: Payback Period */}
              <div className="bg-gradient-to-br from-emerald-950/40 via-slate-900/90 to-slate-900/60 border border-emerald-500/40 rounded-2xl p-5 shadow-lg relative overflow-hidden">
                <div className="flex items-center justify-between text-emerald-400 text-xs font-bold uppercase tracking-wider mb-2">
                  <span>Payback Period</span>
                  <Clock size={16} />
                </div>
                <div className="text-3xl font-black text-white">
                  {calculations.paybackMonths}{" "}
                  <span className="text-base font-bold text-emerald-400">Months</span>
                </div>
                <div className="text-[11px] text-emerald-300/80 mt-2 font-medium">
                  {calculations.paybackMonths < 12
                    ? "✨ Sub-1 Year Capital Recovery"
                    : calculations.paybackMonths < 18
                    ? "⚡ Rapid 1.5-Year Capital Recovery"
                    : "Standard Industrial Recovery"}
                </div>
              </div>

              {/* Card 2: Annual Operational Savings */}
              <div className="bg-gradient-to-br from-blue-950/40 via-slate-900/90 to-slate-900/60 border border-blue-500/40 rounded-2xl p-5 shadow-lg relative overflow-hidden">
                <div className="flex items-center justify-between text-blue-400 text-xs font-bold uppercase tracking-wider mb-2">
                  <span>Annual Savings</span>
                  <DollarSign size={16} />
                </div>
                <div className="text-2xl sm:text-3xl font-black text-white">
                  {formatINR(calculations.totalAnnualSavings)}
                </div>
                <div className="text-[11px] text-blue-300/80 mt-2 font-medium">
                  ~{formatINR(calculations.monthlyNetSavings)} Net Cash/Month
                </div>
              </div>

              {/* Card 3: 5-Year Cumulative ROI */}
              <div className="bg-gradient-to-br from-indigo-950/40 via-slate-900/90 to-slate-900/60 border border-indigo-500/40 rounded-2xl p-5 shadow-lg relative overflow-hidden">
                <div className="flex items-center justify-between text-indigo-400 text-xs font-bold uppercase tracking-wider mb-2">
                  <span>5-Year Net Benefit</span>
                  <TrendingUp size={16} />
                </div>
                <div className="text-2xl sm:text-3xl font-black text-white">
                  {formatINR(calculations.fiveYearNetGain)}
                </div>
                <div className="text-[11px] text-indigo-300/80 mt-2 font-medium">
                  {calculations.fiveYearRoiPercent}% Return on Capital
                </div>
              </div>
            </div>

            {/* Recharts 5-Year Cumulative Cash Flow Area Chart */}
            <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-6 backdrop-blur-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <div>
                  <h3 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
                    <TrendingUp size={16} className="text-blue-400" />
                    5-Year Cumulative Cash Flow & Break-Even Projection
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Cumulative automated plant savings vs manual labor overhead
                  </p>
                </div>
                <span className="text-xs px-2.5 py-1 rounded-md bg-emerald-500/10 text-emerald-400 font-semibold border border-emerald-500/20">
                  Break-Even: Month {calculations.paybackMonths}
                </span>
              </div>

              <div className="h-64 sm:h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={calculations.projectionData}
                    margin={{ top: 10, right: 10, left: -10, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="colorSavings" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10B981" stopOpacity={0.4} />
                        <stop offset="95%" stopColor="#10B981" stopOpacity={0.0} />
                      </linearGradient>
                      <linearGradient id="colorManual" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#6366F1" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#6366F1" stopOpacity={0.0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                    <XAxis dataKey="year" stroke="#64748B" fontSize={11} />
                    <YAxis
                      stroke="#64748B"
                      fontSize={11}
                      tickFormatter={(val) => `₹${(val / 100000).toFixed(0)}L`}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#0F172A",
                        borderColor: "#334155",
                        borderRadius: "10px",
                        fontSize: "12px",
                      }}
                      formatter={(val: any) => [formatINR(Number(val)), ""]}
                    />
                    <Legend wrapperStyle={{ fontSize: "11px", paddingTop: "10px" }} />
                    <Area
                      type="monotone"
                      dataKey="automatedSavings"
                      name="Cumulative Automation Savings"
                      stroke="#10B981"
                      strokeWidth={2.5}
                      fillOpacity={1}
                      fill="url(#colorSavings)"
                    />
                    <Area
                      type="monotone"
                      dataKey="manualCost"
                      name="Manual Labor & Scrap Burden"
                      stroke="#6366F1"
                      strokeWidth={2}
                      fillOpacity={1}
                      fill="url(#colorManual)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Breakdown & Turnkey Plant CTA Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Savings Breakdown Chart */}
              <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-5">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 mb-3 flex items-center gap-1.5">
                  <DollarSign size={14} className="text-emerald-400" />
                  Annual Savings Breakdown
                </h4>
                <div className="h-44 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={calculations.breakdownData}
                      margin={{ top: 10, right: 10, left: -15, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                      <XAxis dataKey="category" stroke="#64748B" fontSize={10} />
                      <YAxis
                        stroke="#64748B"
                        fontSize={10}
                        tickFormatter={(val) => `₹${(val / 100000).toFixed(0)}L`}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "#0F172A",
                          borderColor: "#334155",
                          borderRadius: "8px",
                          fontSize: "11px",
                        }}
                        formatter={(val: any) => [formatINR(Number(val)), "Amount"]}
                      />
                      <Bar dataKey="amount" fill="#3B82F6" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Turnkey Solutions Callout Card */}
              <div className="bg-gradient-to-br from-slate-900 via-slate-900/90 to-blue-950/40 border border-blue-500/30 rounded-2xl p-5 flex flex-col justify-between">
                <div>
                  <div className="text-[10px] font-black uppercase tracking-wider text-blue-400 mb-1">
                    End-to-End Plant Integration
                  </div>
                  <h4 className="text-base font-extrabold text-white">
                    Need a Full Turnkey Line?
                  </h4>
                  <p className="text-xs text-slate-300 mt-2 leading-relaxed">
                    We engineer complete plants including ribbon blenders, z-bucket elevators, continuous VFFS baggers, checkweighers, and case tapers with 100% FAT trial verification.
                  </p>
                </div>

                <div className="pt-4 flex flex-col sm:flex-row gap-2 mt-2">
                  <Link
                    to="/turnkey-solutions"
                    className="flex-1 py-2 px-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition text-center"
                  >
                    Explore Turnkey Plants
                    <ChevronRight size={14} />
                  </Link>

                  <a
                    href={`tel:${TECHNOPAC_COMPANY.contact.phonePrimary}`}
                    className="py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs flex items-center justify-center gap-1.5 transition"
                  >
                    <PhoneCall size={13} className="text-emerald-400" />
                    Call Sales
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Commercial Proposal Request Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fade-in">
          <div className="bg-[#0B1528] border border-blue-500/30 rounded-2xl w-full max-w-lg p-6 shadow-2xl relative">
            <button
              onClick={() => setIsModalOpen(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition"
            >
              <X size={18} />
            </button>

            <div className="flex items-center gap-2 mb-1">
              <div className="p-2 rounded-xl bg-blue-500/10 text-blue-400 border border-blue-500/20">
                <FileText size={20} />
              </div>
              <div>
                <h3 className="text-lg font-black text-white">
                  Generate Engineering Proposal
                </h3>
                <p className="text-xs text-slate-400">
                  Technopac Coimbatore Official Letterhead (PDF)
                </p>
              </div>
            </div>

            <div className="my-4 p-3 rounded-xl bg-slate-900/80 border border-slate-800 text-xs space-y-1">
              <div className="flex justify-between text-slate-300">
                <span>Selected Equipment:</span>
                <span className="font-bold text-white">{activePreset.model}</span>
              </div>
              <div className="flex justify-between text-slate-300">
                <span>Total Machine CapEx:</span>
                <span className="font-bold text-emerald-400">{formatINR(machineCost)}</span>
              </div>
              <div className="flex justify-between text-slate-300">
                <span>Projected Payback:</span>
                <span className="font-bold text-blue-400">{calculations.paybackMonths} Months</span>
              </div>
            </div>

            {downloadSuccess ? (
              <div className="py-8 text-center space-y-3">
                <div className="w-12 h-12 rounded-full bg-emerald-500/20 border border-emerald-500 text-emerald-400 flex items-center justify-center mx-auto">
                  <CheckCircle2 size={24} />
                </div>
                <h4 className="text-base font-bold text-white">Proposal Generated Successfully!</h4>
                <p className="text-xs text-slate-300">
                  Your official 2-page engineering proposal has downloaded. A Technopac automation engineer will also review your line specifications.
                </p>
              </div>
            ) : (
              <form onSubmit={handleDownloadProposal} className="space-y-3.5">
                {proposalError && (
                  <div className="p-2.5 rounded-lg bg-red-500/15 border border-red-400/40 text-xs text-red-200">
                    {proposalError}
                  </div>
                )}
                <div>
                  <label className="text-xs font-semibold text-slate-300 block mb-1">
                    Company / Factory Name *
                  </label>
                  <div className="relative">
                    <Building2 size={15} className="absolute left-3 top-3 text-slate-500" />
                    <input
                      type="text"
                      required
                      placeholder="e.g. Coimbatore Agri Foods Pvt Ltd"
                      value={clientCompany}
                      onChange={(e) => setClientCompany(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 bg-slate-900 border border-slate-800 rounded-lg text-xs text-white focus:outline-none focus:border-blue-500 transition"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-slate-300 block mb-1">
                      Contact Person *
                    </label>
                    <div className="relative">
                      <User size={15} className="absolute left-3 top-3 text-slate-500" />
                      <input
                        type="text"
                        required
                        placeholder="e.g. Mr. S. Sundaram"
                        value={contactName}
                        onChange={(e) => setContactName(e.target.value)}
                        className="w-full pl-9 pr-3 py-2 bg-slate-900 border border-slate-800 rounded-lg text-xs text-white focus:outline-none focus:border-blue-500 transition"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-slate-300 block mb-1">
                      Phone Number *
                    </label>
                    <div className="relative">
                      <Phone size={15} className="absolute left-3 top-3 text-slate-500" />
                      <input
                        type="tel"
                        required
                        placeholder="e.g. +91 98422 12345"
                        value={clientPhone}
                        onChange={(e) => setClientPhone(e.target.value)}
                        className="w-full pl-9 pr-3 py-2 bg-slate-900 border border-slate-800 rounded-lg text-xs text-white focus:outline-none focus:border-blue-500 transition"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-300 block mb-1">
                    Corporate Email *
                  </label>
                  <div className="relative">
                    <Mail size={15} className="absolute left-3 top-3 text-slate-500" />
                    <input
                      type="email"
                      required
                      placeholder="e.g. purchase@coimbatorefoods.com"
                      value={clientEmail}
                      onChange={(e) => setClientEmail(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 bg-slate-900 border border-slate-800 rounded-lg text-xs text-white focus:outline-none focus:border-blue-500 transition"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-slate-300 block mb-1">
                      City / Industrial Area
                    </label>
                    <div className="relative">
                      <MapPin size={15} className="absolute left-3 top-3 text-slate-500" />
                      <input
                        type="text"
                        value={clientCity}
                        onChange={(e) => setClientCity(e.target.value)}
                        className="w-full pl-9 pr-3 py-2 bg-slate-900 border border-slate-800 rounded-lg text-xs text-white focus:outline-none focus:border-blue-500 transition"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-slate-300 block mb-1">
                      State
                    </label>
                    <input
                      type="text"
                      value={clientState}
                      onChange={(e) => setClientState(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-lg text-xs text-white focus:outline-none focus:border-blue-500 transition"
                    />
                  </div>
                </div>

                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={isGenerating}
                    className="w-full py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs shadow-lg shadow-emerald-900/40 flex items-center justify-center gap-2 transition disabled:opacity-50"
                  >
                    {isGenerating ? (
                      <>
                        <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        Generating Official PDF Proposal...
                      </>
                    ) : (
                      <>
                        <Download size={15} />
                        Download 2-Page Commercial Proposal (PDF)
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
