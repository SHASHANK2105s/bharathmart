import { useState, useRef } from "react";
import {
  Factory,
  ShieldCheck,
  Zap,
  ArrowRight,
  Gauge,
  CheckCircle2,
  TrendingUp,
  Cpu,
  Globe2,
} from "lucide-react";
import { motionSound } from "../../utils/motionSound";
import { Link } from "react-router-dom";

interface ScrollyPhase {
  id: string;
  step: string;
  titlePrefix: string;
  titleHighlight: string;
  highlightColor: string;
  borderGlow: string;
  tagline: string;
  description: string;
  stats: { label: string; value: string; detail: string }[];
  tags: string[];
  ctaText: string;
  ctaLink: string;
}

const PHASES: ScrollyPhase[] = [
  {
    id: "phase-1",
    step: "01 // MANUFACTURING HERITAGE",
    titlePrefix: "25+ YEARS OF ENGINEERING LEGACY.",
    titleHighlight: "50,000 SQ. FT. WORKS.",
    highlightColor: "from-emerald-400 via-teal-300 to-cyan-400",
    borderGlow: "border-emerald-500/40 shadow-emerald-500/10",
    tagline: "In-House Precision CNC Machining & Sanitary SS316 Works in Coimbatore",
    description:
      "Since 1999, Technopac Automation has engineered heavy-duty packaging and processing machinery. Over 1,500 turnkey lines deployed across Food, Pharma, Chemical, and FMCG sectors worldwide with strict ISO 9001:2015 quality control.",
    stats: [
      { label: "Coimbatore Facility Footprint", value: "50,000 Sq. Ft.", detail: "In-House Machining & Assembly" },
      { label: "Turnkey Plants Commissioned", value: "1,500+ Lines", detail: "Global & Pan-India Deployment" },
      { label: "Engineering Excellence", value: "25+ Years", detail: "Continuous Innovation Since 1999" },
    ],
    tags: ["Coimbatore In-House Works", "Laser Precision CNC", "Sanitary SS304/SS316", "ISO 9001:2015 & CE Certified"],
    ctaText: "Explore 50k Sq. Ft. Facility",
    ctaLink: "/quality-infrastructure",
  },
  {
    id: "phase-2",
    step: "02 // 100% FAT VERIFICATION",
    titlePrefix: "72-HOUR RIGOROUS FAT TESTING.",
    titleHighlight: "ZERO DOWNTIME TOLERANCE.",
    highlightColor: "from-cyan-400 via-blue-400 to-indigo-400",
    borderGlow: "border-cyan-500/40 shadow-cyan-500/10",
    tagline: "Continuous Motion Dry & Wet Trials with Actual Customer Packaging Substrates",
    description:
      "Every Technopac machine undergoes a non-stop 72-hour Factory Acceptance Test (FAT) with precision multihead loadcells, pneumatic timing analysis, and thermal seal integrity checks before dispatch. Official FAT sign-off certificates issued.",
    stats: [
      { label: "Target Line Efficiency (OEE)", value: "99.8%", detail: "Engineered for Zero Unplanned Stops" },
      { label: "Continuous FAT Pre-Dispatch", value: "72 Hours", detail: "Full-Speed Film & Product Trials" },
      { label: "MAP Gas Purge Residual", value: "< 0.5% O2", detail: "Nitrogen Flushing for Extended Life" },
    ],
    tags: ["72h Continuous FAT Sign-off", "Class III OIML Gravimetric Accuracy", "CE Category 4 Safety Interlocks", "Siemens & Rockwell Safety Sync"],
    ctaText: "Book Live FAT Demonstration",
    ctaLink: "/contact?type=demo",
  },
  {
    id: "phase-3",
    step: "03 // COMPLETE TURNKEY PLANTS",
    titlePrefix: "RAW BULK PROCESSING",
    titleHighlight: "TO SECONDARY PALLET.",
    highlightColor: "from-amber-400 via-orange-400 to-yellow-300",
    borderGlow: "border-amber-500/40 shadow-amber-500/10",
    tagline: "Single-Source Responsibility from Pre-Processing to Secondary Robotics",
    description:
      "From raw bulk ribbon blending and dense-phase pneumatic transfer to high-speed continuous VFFS, container dosing, automatic carton packing, and 4-axis delta robotic palletizing with 24/7 pan-India AMC desk support.",
    stats: [
      { label: "Integrated Lifecycle Stages", value: "6 Stages", detail: "Audit to 24/7 Handover & Care" },
      { label: "Pan-India Dedicated AMC Team", value: "450+ Engineers", detail: "Coimbatore, Mumbai, Delhi, Hyd" },
      { label: "Guaranteed Spares Availability", value: "< 48 Hours", detail: "Direct Factory Genuine Parts" },
    ],
    tags: ["Single-Source Turnkey Sizing", "Pneumatic Vacuum Transfer", "Automated Case Packaging", "24/7 Emergency Video Diagnosis"],
    ctaText: "Estimate Turnkey Plant",
    ctaLink: "/turnkey-solutions",
  },
];

export default function ScrollytellingMotion() {
  const [activePhaseIndex, setActivePhaseIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  const activePhase = PHASES[activePhaseIndex];

  return (
    <section
      ref={containerRef}
      className="py-20 lg:py-32 bg-[#030611] text-slate-100 border-b border-white/10 relative overflow-hidden"
    >
      {/* Background Ambient Glows */}
      <div className="absolute top-1/3 left-1/2 -translate-x-1/2 w-[800px] h-[400px] bg-gradient-to-r from-emerald-500/10 via-cyan-500/10 to-amber-500/10 blur-[140px] pointer-events-none" />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
        {/* Phase Selector Pills (Interactive Scrolly Bar) */}
        <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-4 mb-12 sm:mb-16">
          {PHASES.map((phase, idx) => (
            <button
              key={phase.id}
              onClick={() => {
                motionSound.playWhoosh();
                setActivePhaseIndex(idx);
              }}
              onMouseEnter={() => motionSound.playTick()}
              className={`px-4 sm:px-6 py-2.5 sm:py-3 rounded-full text-xs font-mono font-bold tracking-wider transition-all duration-300 border flex items-center gap-2.5 ${
                idx === activePhaseIndex
                  ? "bg-slate-900 text-white border-emerald-400 shadow-[0_0_25px_rgba(16,185,129,0.25)] scale-105"
                  : "bg-white/[0.03] text-slate-400 border-white/10 hover:text-white hover:border-white/20"
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  idx === activePhaseIndex ? "bg-emerald-400 animate-pulse" : "bg-slate-600"
                }`}
              />
              <span>{phase.step}</span>
            </button>
          ))}
        </div>

        {/* High-Impact Kinetic Card */}
        <div className={`relative bg-slate-950/90 backdrop-blur-2xl rounded-3xl p-6 sm:p-10 lg:p-14 border ${activePhase.borderGlow} shadow-2xl transition-all duration-500`}>
          {/* Top Tagline */}
          <div className="flex items-center gap-2 mb-4">
            <span className="text-xs font-mono font-bold uppercase tracking-widest text-emerald-400">
              {activePhase.tagline}
            </span>
          </div>

          {/* Kinetic Headline */}
          <h2 className="text-2xl sm:text-4xl md:text-5xl lg:text-6xl font-black text-white leading-tight uppercase tracking-tight mb-6">
            {activePhase.titlePrefix} <br className="hidden sm:inline" />
            <span className={`text-transparent bg-clip-text bg-gradient-to-r ${activePhase.highlightColor}`}>
              {activePhase.titleHighlight}
            </span>
          </h2>

          <p className="text-sm sm:text-base lg:text-lg text-slate-300 leading-relaxed max-w-4xl font-normal mb-10">
            {activePhase.description}
          </p>

          {/* Three Key Metrics Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-6 mb-10">
            {activePhase.stats.map((stat, i) => (
              <div
                key={i}
                className="bg-white/[0.03] hover:bg-white/[0.06] border border-white/10 rounded-2xl p-4 sm:p-5 transition-all duration-300 group"
              >
                <div className="text-[11px] font-mono text-slate-400 uppercase tracking-wider mb-1">
                  {stat.label}
                </div>
                <div className="text-2xl sm:text-3xl font-black text-white group-hover:text-emerald-400 transition-colors">
                  {stat.value}
                </div>
                <div className="text-xs text-slate-400 mt-1">
                  {stat.detail}
                </div>
              </div>
            ))}
          </div>

          {/* Verification Badges & CTA Row */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6 pt-6 border-t border-white/10">
            <div className="flex flex-wrap items-center gap-2">
              {activePhase.tags.map((tag, tIdx) => (
                <span
                  key={tIdx}
                  className="px-3 py-1 rounded-md bg-white/[0.04] border border-white/10 text-[11px] font-mono font-semibold text-slate-300"
                >
                  ✓ {tag}
                </span>
              ))}
            </div>

            <Link
              to={activePhase.ctaLink}
              onMouseEnter={() => motionSound.playTick()}
              className="inline-flex items-center justify-center gap-2 px-6 py-3.5 bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-slate-950 font-bold text-xs uppercase tracking-wider rounded-xl shadow-lg shadow-emerald-500/20 active:scale-95 transition-all self-start sm:self-auto"
            >
              <span>{activePhase.ctaText}</span>
              <ArrowRight size={15} />
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
