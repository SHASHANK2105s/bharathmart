import { useState, useRef } from "react";
import { Link } from "react-router-dom";
import {
  ZoomIn,
  ZoomOut,
  Maximize2,
  Sliders,
  CheckCircle2,
  ShieldCheck,
  Zap,
  ArrowRight,
  Eye,
  Camera,
  Play,
  RotateCcw,
} from "lucide-react";
import { motionSound } from "../../utils/motionSound";

export default function CenterstageSpotlightZoom() {
  const [zoomLevel, setZoomLevel] = useState(1.0);
  const [activeBeam, setActiveBeam] = useState<"headlights" | "laser" | "underglow" | "all">("all");
  const [activeMachineIndex, setActiveMachineIndex] = useState(0);

  const machines = [
    {
      id: "titan-vffs",
      name: "Technopac Continuous High-Speed VFFS Multihead System",
      category: "Continuous Motion Form-Fill-Seal Automation",
      code: "TECHNOPAC-VFFS-120-SS316",
      image: "/content/product-image.jpeg",
      priceEstimate: "Direct Factory Pricing",
      speed: "120 Pouches / Min",
      accuracy: "±0.2g Gravimetric Loadcell",
      plc: "Siemens S7-1500 PLC + 10\" Schneider Touch HMI",
      grade: "Stainless Steel SS304 / SS316 Food-Grade",
      power: "415V AC, 3-Phase, 50Hz, 8.5 kW",
      highlights: [
        "Continuous motion dual servo belt pull",
        "14-Head combination multihead weigher",
        "Nitrogen gas flush ready (MAP < 0.5% O2)",
        "Automated pneumatic web tracking & splicing",
      ],
      zoomPoints: [
        { label: "14-Head Precision Weighing Bucket", top: "28%", left: "50%", note: "IP65 Washdown Loadcells" },
        { label: "Servo Dual-Belt Film Drive", top: "54%", left: "42%", note: "Brushless AC Synchronous" },
        { label: "Horizontal Heat Seal Jaw & Cutter", top: "72%", left: "52%", note: "PID Heated Precision Shear" },
      ],
    },
    {
      id: "ribbon-blend",
      name: "Technopac Industrial Double Helical Ribbon Blender",
      category: "Heavy-Duty Powder Processing & Blending",
      code: "TECHNOPAC-BLEND-1500",
      image: "/content/herobanner1.png",
      priceEstimate: "Direct Factory Pricing",
      speed: "1,500 Kg / Batch (CV < 3%)",
      accuracy: "Mirror Polish Ra < 0.4 µm",
      plc: "ABB Inverter Frequency Drive + Auto-Reversing",
      grade: "Full Contact Stainless Steel SS316L",
      power: "415V, 3-Phase, 18.5 kW Heavy Drive",
      highlights: [
        "Counter-flow double helical ribbon agitator",
        "Pneumatic knife gate zero-dead-space discharge",
        "Dense-phase pneumatic vacuum conveyor ready",
        "Pneumatic lid safety interlock grid",
      ],
      zoomPoints: [
        { label: "Double Helical Ribbon Flight", top: "35%", left: "48%", note: "Precision Balanced Counter-Flow" },
        { label: "Pneumatic Zero-Dead-Zone Discharge", top: "68%", left: "52%", note: "Instant Clean Drop Valve" },
      ],
    },
    {
      id: "robopack-pallet",
      name: "Technopac RoboPack End-of-Line Secondary Case Packer",
      category: "Secondary Automation & Robotic Palletizing",
      code: "TECHNOPAC-ROBOPACK-25",
      image: "/content/herobanner3.png",
      priceEstimate: "Direct Factory Pricing",
      speed: "25 Cartons / Min (Shipper Cases)",
      accuracy: "100% Barcode & Weight Verify",
      plc: "Rockwell Allen-Bradley GuardLogix Safety PLC",
      grade: "Heavy Tubular Carbon Steel Powder Coated",
      power: "415V, 3-Phase, 12 kW",
      highlights: [
        "Automated carton erector & bottom taper",
        "4-Axis high-speed delta pick-and-place matrix",
        "Top & bottom self-adhesive taping station",
        "EtherNet/IP synchronized upstream line integration",
      ],
      zoomPoints: [
        { label: "High-Speed Delta Kinematics", top: "38%", left: "46%", note: "4-Axis Vacuum Gripper Head" },
        { label: "Self-Adhesive Case Taping Station", top: "66%", left: "54%", note: "Precision Tape Cutter Head" },
      ],
    },
  ];

  const currentMachine = machines[activeMachineIndex];

  const handleZoom = (newZoom: number) => {
    const clamped = Math.max(1.0, Math.min(2.4, newZoom));
    setZoomLevel(clamped);
    motionSound.playZoom();
  };

  const toggleBeam = (beam: "headlights" | "laser" | "underglow" | "all") => {
    setActiveBeam(beam);
    motionSound.playBeam();
  };

  return (
    <section
      id="centerstage-spotlight"
      className="py-20 lg:py-32 bg-[#02040B] text-slate-100 border-b border-white/10 relative overflow-hidden select-none"
    >
      {/* Studio Ceiling Lighting Strip (Signature Dubai video atmosphere) */}
      <div className="absolute top-0 inset-x-0 h-40 bg-gradient-to-b from-emerald-500/15 via-cyan-500/5 to-transparent pointer-events-none" />

      {/* Cyber Floor Grid Perspective */}
      <div
        className="absolute inset-x-0 bottom-0 h-96 opacity-25 pointer-events-none"
        style={{
          backgroundImage:
            "linear-gradient(to right, rgba(16,185,129,0.2) 1px, transparent 1px), linear-gradient(to bottom, rgba(6,182,212,0.2) 1px, transparent 1px)",
          backgroundSize: "40px 40px",
          transform: "perspective(400px) rotateX(72deg) translateY(40px)",
          transformOrigin: "bottom center",
        }}
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
        {/* Header Section */}
        <div className="text-center max-w-3xl mx-auto mb-10 sm:mb-12">
          <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-slate-900 border border-emerald-500/30 text-emerald-400 text-xs font-mono font-bold tracking-wider mb-4 shadow-lg">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
            <span>CENTERSTAGE 3D SPOTLIGHT & DEEP ZOOM</span>
          </div>
          <h2 className="text-2xl sm:text-4xl md:text-5xl font-black text-white uppercase tracking-tight">
            TECHNOPAC MACHINERY{" "}
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 via-cyan-300 to-teal-400">
              UNDER THE BEAM
            </span>
          </h2>
          <p className="text-slate-400 text-xs sm:text-sm md:text-base mt-3 max-w-2xl mx-auto">
            Modeled after luxury automotive studio reveals. Explore Technopac's flagship industrial machinery with interactive optical zoom, volumetric lighting controls, and live FAT engineering telemetry.
          </p>
        </div>

        {/* Machine Switcher Tabs */}
        <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3 mb-8">
          {machines.map((m, idx) => (
            <button
              key={m.id}
              onClick={() => {
                motionSound.playWhoosh();
                setActiveMachineIndex(idx);
                setZoomLevel(1.0);
              }}
              onMouseEnter={() => motionSound.playTick()}
              className={`px-4 sm:px-5 py-2 sm:py-2.5 rounded-xl text-xs font-semibold tracking-wide transition-all border ${
                idx === activeMachineIndex
                  ? "bg-slate-900 text-white border-emerald-400 shadow-[0_0_20px_rgba(16,185,129,0.3)] scale-105"
                  : "bg-white/[0.03] text-slate-400 border-white/10 hover:text-white"
              }`}
            >
              {m.name.split(" ")[1]} {m.name.split(" ")[2]}
            </button>
          ))}
        </div>

        {/* =========================================================================
            THE 3D SPOTLIGHT PEDESTAL (THE BUGATTI CHIRON CENTERSTAGE STAGE)
            ========================================================================= */}
        <div className="relative bg-gradient-to-b from-slate-950/90 via-[#050B17]/95 to-slate-950 rounded-3xl border border-white/15 p-4 sm:p-8 shadow-[0_25px_80px_rgba(0,0,0,0.8)] overflow-hidden">
          {/* Volumetric Overhead Beams */}
          <div className="absolute top-0 left-1/2 -translate-x-1/2 w-3/4 h-64 bg-gradient-to-b from-emerald-400/20 via-cyan-400/10 to-transparent blur-2xl pointer-events-none" />

          {/* Interactive Lighting Controls Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-6 border-b border-white/10">
            {/* Machine Specs Pill */}
            <div className="flex items-center gap-2 text-xs font-mono text-slate-300">
              <span className="px-2.5 py-1 rounded bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 font-bold">
                {currentMachine.code}
              </span>
              <span className="hidden sm:inline text-slate-400">|</span>
              <span className="hidden sm:inline text-cyan-400 font-semibold">{currentMachine.category}</span>
            </div>

            {/* Studio Light Beam Toggles */}
            <div className="flex items-center gap-1.5 bg-slate-900/90 p-1 rounded-xl border border-white/10 text-xs font-mono">
              <span className="text-[10px] text-slate-400 px-2 uppercase font-bold hidden sm:inline">Lighting:</span>
              <button
                onClick={() => toggleBeam("headlights")}
                className={`px-2.5 py-1 rounded-lg transition text-[11px] ${
                  activeBeam === "headlights" ? "bg-emerald-500 text-slate-950 font-bold" : "text-slate-300 hover:bg-white/10"
                }`}
              >
                Beam Spot
              </button>
              <button
                onClick={() => toggleBeam("laser")}
                className={`px-2.5 py-1 rounded-lg transition text-[11px] ${
                  activeBeam === "laser" ? "bg-cyan-500 text-slate-950 font-bold" : "text-slate-300 hover:bg-white/10"
                }`}
              >
                Laser Floor
              </button>
              <button
                onClick={() => toggleBeam("all")}
                className={`px-2.5 py-1 rounded-lg transition text-[11px] ${
                  activeBeam === "all" ? "bg-emerald-400 text-slate-950 font-bold" : "text-slate-300 hover:bg-white/10"
                }`}
              >
                Full Studio
              </button>
            </div>

            {/* Optical Zoom Controls */}
            <div className="flex items-center gap-2 bg-slate-900/90 p-1 rounded-xl border border-white/10">
              <button
                onClick={() => handleZoom(zoomLevel - 0.3)}
                disabled={zoomLevel <= 1.0}
                className="w-8 h-8 rounded-lg bg-white/5 hover:bg-white/15 disabled:opacity-30 text-white flex items-center justify-center transition"
                title="Zoom Out"
              >
                <ZoomOut size={14} />
              </button>
              <span className="text-xs font-mono font-bold text-emerald-400 px-1 min-w-[48px] text-center">
                {zoomLevel.toFixed(1)}x
              </span>
              <button
                onClick={() => handleZoom(zoomLevel + 0.3)}
                disabled={zoomLevel >= 2.4}
                className="w-8 h-8 rounded-lg bg-white/5 hover:bg-white/15 disabled:opacity-30 text-white flex items-center justify-center transition"
                title="Zoom In"
              >
                <ZoomIn size={14} />
              </button>
              <button
                onClick={() => handleZoom(1.0)}
                className="w-8 h-8 rounded-lg bg-white/5 hover:bg-white/15 text-slate-400 hover:text-white flex items-center justify-center transition"
                title="Reset Zoom"
              >
                <RotateCcw size={13} />
              </button>
            </div>
          </div>

          {/* =========================================================================
              THE MAIN VIEWPORT: ZOOMABLE MACHINERY SHOWCASE
              ========================================================================= */}
          <div className="relative h-[360px] sm:h-[460px] md:h-[540px] my-6 flex items-center justify-center overflow-hidden rounded-2xl bg-[#030611] border border-white/10 shadow-inner group cursor-grab active:cursor-grabbing">
            {/* Floor Stage Laser Grid Reflection */}
            <div className="absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-emerald-500/10 via-cyan-500/5 to-transparent pointer-events-none" />

            {/* Dynamic Headlight/Laser Beams on Machine */}
            {(activeBeam === "headlights" || activeBeam === "all") && (
              <>
                <div className="absolute top-1/4 left-1/3 w-32 h-64 bg-cyan-400/25 blur-3xl transform -rotate-45 pointer-events-none animate-pulse" />
                <div className="absolute top-1/4 right-1/3 w-32 h-64 bg-emerald-400/25 blur-3xl transform rotate-45 pointer-events-none animate-pulse" />
              </>
            )}

            {/* The Machine Image with 3D Zoom Transform */}
            <div
              className="relative transition-transform duration-500 ease-out flex items-center justify-center max-w-full max-h-full p-4"
              style={{
                transform: `scale(${zoomLevel})`,
              }}
            >
              <img
                src={currentMachine.image}
                alt={currentMachine.name}
                className="max-h-[320px] sm:max-h-[420px] md:max-h-[480px] w-auto object-contain filter drop-shadow-[0_20px_45px_rgba(0,0,0,0.9)] rounded-xl"
              />

              {/* Floating Technical Telemetry Callout Markers */}
              {zoomLevel >= 1.3 &&
                currentMachine.zoomPoints.map((pt, pIdx) => (
                  <div
                    key={pIdx}
                    className="absolute z-30 transition-all duration-300 pointer-events-auto"
                    style={{ top: pt.top, left: pt.left }}
                  >
                    <div className="relative group/point">
                      <span className="flex h-4 w-4">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-cyan-400 opacity-75" />
                        <span className="relative inline-flex rounded-full h-4 w-4 bg-cyan-500 border-2 border-white items-center justify-center text-[8px] font-bold text-slate-950">
                          +
                        </span>
                      </span>

                      {/* Tooltip HUD */}
                      <div className="absolute left-6 -top-2 w-48 bg-slate-900/95 backdrop-blur-xl border border-cyan-400/60 p-2.5 rounded-xl shadow-2xl text-[11px] text-white opacity-0 group-hover/point:opacity-100 transition-opacity pointer-events-none">
                        <div className="font-bold text-cyan-300">{pt.label}</div>
                        <div className="text-[10px] text-slate-400 mt-0.5">{pt.note}</div>
                      </div>
                    </div>
                  </div>
                ))}
            </div>

            {/* Bottom HUD Overlay over the machine */}
            <div className="absolute bottom-4 left-4 right-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 pointer-events-none">
              <div className="bg-slate-950/80 backdrop-blur-xl border border-white/15 px-4 py-2 rounded-xl text-xs flex items-center gap-3">
                <span className="text-slate-400 font-mono text-[11px]">COIMBATORE WORKS:</span>
                <span className="text-sm font-black text-emerald-400 font-mono">50,000 SQ. FT. PLANT</span>
                <span className="text-[10px] text-cyan-400 font-bold bg-cyan-500/10 px-2 py-0.5 rounded border border-cyan-500/20">
                  ISO 9001:2015 & CE
                </span>
              </div>

              <div className="bg-slate-950/80 backdrop-blur-xl border border-white/15 px-4 py-2 rounded-xl text-xs flex items-center gap-3">
                <span className="text-slate-400 font-mono text-[11px]">FAT ACCEPTANCE:</span>
                <span className="text-xs font-bold text-emerald-400 flex items-center gap-1">
                  <CheckCircle2 size={13} />
                  72-HOUR DRY & WET TRIAL VERIFIED
                </span>
              </div>
            </div>
          </div>

          {/* =========================================================================
              TELEMETRY SPECIFICATIONS & ACTION BAR
              ========================================================================= */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4 pt-4 pb-6 border-b border-white/10 text-xs">
            <div className="bg-white/[0.03] p-3 rounded-xl border border-white/5">
              <span className="text-[10px] font-mono text-slate-400 uppercase">OPERATING SPEED</span>
              <div className="text-sm font-bold text-white mt-0.5">{currentMachine.speed}</div>
            </div>
            <div className="bg-white/[0.03] p-3 rounded-xl border border-white/5">
              <span className="text-[10px] font-mono text-slate-400 uppercase">ACCURACY TOLERANCE</span>
              <div className="text-sm font-bold text-emerald-400 mt-0.5">{currentMachine.accuracy}</div>
            </div>
            <div className="bg-white/[0.03] p-3 rounded-xl border border-white/5">
              <span className="text-[10px] font-mono text-slate-400 uppercase">PLC & CONTROL</span>
              <div className="text-sm font-bold text-white mt-0.5 line-clamp-1">{currentMachine.plc}</div>
            </div>
            <div className="bg-white/[0.03] p-3 rounded-xl border border-white/5">
              <span className="text-[10px] font-mono text-slate-400 uppercase">MATERIAL SPEC</span>
              <div className="text-sm font-bold text-cyan-400 mt-0.5">{currentMachine.grade}</div>
            </div>
          </div>

          {/* Actions & Next Steps */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-6">
            <div className="flex flex-wrap items-center gap-2">
              {currentMachine.highlights.map((h, i) => (
                <span
                  key={i}
                  className="px-2.5 py-1 rounded bg-white/[0.03] border border-white/10 text-[10px] font-mono text-slate-300"
                >
                  ✓ {h}
                </span>
              ))}
            </div>

            <div className="flex items-center gap-3">
              <Link
                to="/contact?type=quote"
                onMouseEnter={() => motionSound.playTick()}
                className="px-6 py-3 bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-slate-950 font-black text-xs uppercase tracking-wider rounded-xl shadow-lg shadow-emerald-500/20 active:scale-95 transition"
              >
                REQUEST OFFICIAL QUOTE
              </Link>
              <Link
                to="/contact?type=demo"
                onMouseEnter={() => motionSound.playTick()}
                className="px-5 py-3 bg-white/10 hover:bg-white/20 text-white font-bold text-xs uppercase tracking-wider rounded-xl border border-white/15 transition"
              >
                BOOK LIVE FAT DEMO
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
