import { useState, useRef } from "react";
import { Link } from "react-router-dom";
import {
  Factory,
  Zap,
  ShieldCheck,
  Lock,
  Truck,
  Layers,
  ArrowRight,
  Sparkles,
  CheckCircle2,
  Wrench,
  Gauge,
  Cpu,
} from "lucide-react";
import { motionSound } from "../../utils/motionSound";

interface FloatingCardItem {
  id: string;
  step: string;
  title: string;
  subtitle: string;
  description: string;
  metric: string;
  metricLabel: string;
  icon: any;
  borderGlow: string;
  bgGradient: string;
  badgeColor: string;
  link: string;
}

const CARDS: FloatingCardItem[] = [
  {
    id: "card-inhouse-works",
    step: "01",
    title: "50,000 Sq. Ft. Coimbatore Facility",
    subtitle: "In-House Precision Works",
    description:
      "Complete CNC laser plate cutting, precision CNC bending, and sanitary SS304/SS316 TIG welding under one roof. Zero outsourced shortcuts ensure strict dimensional tolerances.",
    metric: "50,000 Sq. Ft.",
    metricLabel: "Dedicated Manufacturing Works",
    icon: Factory,
    borderGlow: "border-emerald-500/40 hover:border-emerald-400 hover:shadow-[0_15px_40px_rgba(16,185,129,0.25)]",
    bgGradient: "from-emerald-500/10 via-slate-900 to-slate-950",
    badgeColor: "bg-emerald-500/20 text-emerald-300 border-emerald-500/30",
    link: "/quality-infrastructure",
  },
  {
    id: "card-vffs-speed",
    step: "02",
    title: "Continuous Motion VFFS Bagging",
    subtitle: "Up to 120 Pouches / Minute",
    description:
      "Continuous-motion twin-servo film pull eliminates the jarring start-stop stress of intermittent machines, drastically extending sealing jaw life and ensuring leak-free hermetic seals.",
    metric: "120 PPM",
    metricLabel: "Continuous Operating Speed",
    icon: Zap,
    borderGlow: "border-cyan-500/40 hover:border-cyan-400 hover:shadow-[0_15px_40px_rgba(6,182,212,0.25)]",
    bgGradient: "from-cyan-500/10 via-slate-900 to-slate-950",
    badgeColor: "bg-cyan-500/20 text-cyan-300 border-cyan-500/30",
    link: "/category/machinery",
  },
  {
    id: "card-map-flush",
    step: "03",
    title: "Hermetic MAP Gas Flushing",
    subtitle: "Residual O2 Under 0.5%",
    description:
      "Sterile nitrogen gas purge and vacuum sealing technology engineered for ready-to-eat meals, curd cups, snacks, and pharmaceuticals, multiplying retail shelf-life up to 4x.",
    metric: "< 0.5% O2",
    metricLabel: "Modified Atmosphere Residual",
    icon: Gauge,
    borderGlow: "border-blue-500/40 hover:border-blue-400 hover:shadow-[0_15px_40px_rgba(59,130,246,0.25)]",
    bgGradient: "from-blue-500/10 via-slate-900 to-slate-950",
    badgeColor: "bg-blue-500/20 text-blue-300 border-blue-500/30",
    link: "/category/machinery",
  },
  {
    id: "card-multihead-accuracy",
    step: "04",
    title: "±0.2g High-Speed Gravimetric Dosing",
    subtitle: "Multihead & Auger Precision",
    description:
      "Class III OIML combination weighers and twin-servo auger dosing eliminate product giveaway on expensive powders, spices, lentils, and confectionery with tool-less rapid washdown.",
    metric: "±0.2g",
    metricLabel: "Loadcell Gravimetric Accuracy",
    icon: ShieldCheck,
    borderGlow: "border-teal-500/40 hover:border-teal-400 hover:shadow-[0_15px_40px_rgba(20,184,166,0.25)]",
    bgGradient: "from-teal-500/10 via-slate-900 to-slate-950",
    badgeColor: "bg-teal-500/20 text-teal-300 border-teal-500/30",
    link: "/category/machinery",
  },
  {
    id: "card-turnkey-plant",
    step: "05",
    title: "Single-Source Turnkey Plants",
    subtitle: "Raw Bulk to Palletizer",
    description:
      "From double helical ribbon blenders and dense-phase vacuum hoppers to secondary case erectors, automatic taping, and delta robotic palletizers with Rockwell and Siemens safety sync.",
    metric: "1,500+",
    metricLabel: "Plants Successfully Running",
    icon: Layers,
    borderGlow: "border-amber-500/40 hover:border-amber-400 hover:shadow-[0_15px_40px_rgba(245,158,11,0.25)]",
    bgGradient: "from-amber-500/10 via-slate-900 to-slate-950",
    badgeColor: "bg-amber-500/20 text-amber-300 border-amber-500/30",
    link: "/turnkey-solutions",
  },
  {
    id: "card-amc-spares",
    step: "06",
    title: "24/7 Pan-India AMC & Genuine Spares",
    subtitle: "Zero Unplanned Plant Downtime",
    description:
      "Strategic regional engineer hubs across Coimbatore, Mumbai, Delhi, and Hyderabad. Remote high-definition video diagnostics with guaranteed dispatch of genuine spares within 48 hours.",
    metric: "< 48 Hours",
    metricLabel: "Genuine Spares Dispatch SLA",
    icon: Wrench,
    borderGlow: "border-purple-500/40 hover:border-purple-400 hover:shadow-[0_15px_40px_rgba(168,85,247,0.25)]",
    bgGradient: "from-purple-500/10 via-slate-900 to-slate-950",
    badgeColor: "bg-purple-500/20 text-purple-300 border-purple-500/30",
    link: "/contact?type=service",
  },
];

export default function PerspectiveCardsMotion() {
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const [hoveredCard, setHoveredCard] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({
      x: Math.max(-8, Math.min(8, -y * 12)),
      y: Math.max(-10, Math.min(10, x * 14)),
    });
  };

  const handleMouseLeave = () => {
    setTilt({ x: 0, y: 0 });
  };

  return (
    <section
      ref={containerRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className="py-24 lg:py-36 bg-[#03050F] text-slate-100 border-b border-white/10 relative overflow-hidden select-none"
      style={{ perspective: "1200px" }}
    >
      {/* Background Volumetric Highlights */}
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[900px] h-[500px] bg-gradient-to-tr from-emerald-500/10 via-cyan-500/10 to-teal-500/10 blur-[160px] pointer-events-none" />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
        {/* The Signature Video Transition Statement */}
        <div className="text-center max-w-4xl mx-auto mb-16 sm:mb-20">
          <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-slate-900 border border-emerald-500/30 text-emerald-400 text-xs font-mono font-bold tracking-wider mb-4 shadow-lg">
            <Sparkles size={13} className="text-emerald-400" />
            <span>THE TECHNOPAC ADVANTAGE</span>
          </div>

          <h2 className="text-2xl sm:text-4xl md:text-5xl lg:text-6xl font-black text-white leading-tight uppercase tracking-tight">
            WE DON'T JUST BUILD MACHINES. <br className="hidden sm:inline" />
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 via-cyan-300 to-teal-400">
              WE ENGINEER PRODUCTION VALUE.
            </span>
          </h2>
          <p className="text-slate-400 text-xs sm:text-base md:text-lg mt-4 max-w-2xl mx-auto">
            From raw stainless plate cutting in our 50,000 sq. ft. Coimbatore works to your continuous 24/7 operating floor. The 6 pillars that make Technopac India's most trusted machinery partner.
          </p>
        </div>

        {/* 3D Isometric Perspective Floating Cards Grid */}
        <div
          className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8 transition-transform duration-500 ease-out"
          style={{
            transform: `rotateX(${tilt.x}deg) rotateY(${tilt.y}deg)`,
            transformStyle: "preserve-3d",
          }}
        >
          {CARDS.map((card) => {
            const Icon = card.icon;
            const isHovered = hoveredCard === card.id;

            return (
              <div
                key={card.id}
                onMouseEnter={() => {
                  motionSound.playTick();
                  setHoveredCard(card.id);
                }}
                onMouseLeave={() => setHoveredCard(null)}
                className={`group relative bg-gradient-to-b ${card.bgGradient} rounded-3xl p-6 sm:p-8 border ${card.borderGlow} transition-all duration-300 backdrop-blur-xl shadow-2xl flex flex-col justify-between`}
                style={{
                  transform: isHovered ? "translateZ(30px) scale(1.02)" : "translateZ(0px)",
                  transformStyle: "preserve-3d",
                }}
              >
                {/* Top Step & Icon */}
                <div>
                  <div className="flex items-center justify-between mb-6">
                    <span className={`px-2.5 py-1 rounded-md text-xs font-mono font-black border ${card.badgeColor}`}>
                      {card.step} // {card.subtitle}
                    </span>
                    <div className="w-10 h-10 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center text-white group-hover:scale-110 group-hover:text-emerald-400 transition-all shadow-inner">
                      <Icon size={18} />
                    </div>
                  </div>

                  {/* Card Title */}
                  <h3 className="text-lg sm:text-xl font-black text-white tracking-tight mb-2 group-hover:text-emerald-300 transition-colors">
                    {card.title}
                  </h3>

                  <p className="text-xs sm:text-sm text-slate-300 leading-relaxed font-normal mb-6">
                    {card.description}
                  </p>
                </div>

                {/* Bottom Metric & Link */}
                <div className="pt-4 border-t border-white/10 flex items-center justify-between">
                  <div>
                    <div className="text-lg sm:text-xl font-black text-white font-mono">{card.metric}</div>
                    <div className="text-[10px] text-slate-400 uppercase tracking-wider">{card.metricLabel}</div>
                  </div>

                  <Link
                    to={card.link}
                    className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 flex items-center justify-center text-white group-hover:bg-emerald-500 group-hover:text-slate-950 transition-all active:scale-95"
                    title={`Explore ${card.title}`}
                  >
                    <ArrowRight size={14} />
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
