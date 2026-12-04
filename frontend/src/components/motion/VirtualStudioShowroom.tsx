import { useState, useRef } from "react";
import { Link } from "react-router-dom";
import {
  Factory,
  ArrowRight,
  ShieldCheck,
  Zap,
  CheckCircle2,
  Sliders,
  Maximize2,
  FileText,
  Video,
  Play,
  Rotate3d,
} from "lucide-react";
import { motionSound } from "../../utils/motionSound";

interface ShowroomItem {
  id: string;
  code: string;
  name: string;
  category: string;
  tagline: string;
  image: string;
  priceEstimate: string;
  speed: string;
  accuracy: string;
  plc: string;
  grade: string;
  power: string;
  dimensions: string;
  description: string;
  specs: { label: string; value: string }[];
  views: { id: string; label: string; image: string }[];
}

const SHOWROOM_ITEMS: ShowroomItem[] = [
  {
    id: "techno-vffs",
    code: "TECHNO-VFFS-120",
    name: "Continuous VFFS Multihead Packaging System",
    category: "Continuous Motion VFFS Automation",
    tagline: "High-Speed Snacks, Granules & Lentils",
    image: "/content/product-image.jpeg",
    priceEstimate: "Direct Factory Pricing",
    speed: "120 Pouches / Min",
    accuracy: "±0.2g Loadcell Precision",
    plc: "Siemens S7-1500 + 10\" Schneider Touch HMI",
    grade: "SS304 / SS316 Food-Grade",
    power: "415V AC, 3-Phase, 8.5 kW",
    dimensions: "2200 x 1650 x 2950 mm",
    description:
      "Engineered by Technopac for continuous high-speed pouching of snacks, dry fruits, grains, and confectionery. Continuous twin-belt film pull combined with 14-head combination weigher ensures zero seal pinch and hermetic airtight closures.",
    specs: [
      { label: "Pouch Format", value: "Pillow, Gusseted, Quad-Seal Doypack" },
      { label: "Film Width Scope", value: "120mm to 480mm Laminate" },
      { label: "Nitrogen Gas Flush", value: "Residual O2 < 0.5% MAP Ready" },
      { label: "Safety Rating", value: "CE Marked / Category 4 Safety Interlocks" },
    ],
    views: [
      { id: "persp", label: "Perspective 3D", image: "/content/product-image.jpeg" },
      { id: "front", label: "Front Elevation", image: "/content/herobanner1.png" },
      { id: "internal", label: "Drive Mechanism", image: "/content/heroBanner2.png" },
      { id: "hmi", label: "Siemens HMI", image: "/content/herobanner3.png" },
    ],
  },
  {
    id: "techno-rotomap",
    code: "TECHNO-ROTOMAP-3600",
    name: "Rotary Cup & MAP Tray Sealing System",
    category: "Thermoforming & Modified Atmosphere",
    tagline: "Sterile Nitrogen Gas Flush Packaging",
    image: "/content/herobanner1.png",
    priceEstimate: "Direct Factory Pricing",
    speed: "60 Trays / Min (3,600 Cups/Hr)",
    accuracy: "Hermetic Leak-Free Seal",
    plc: "Delta Industrial Motion Controller",
    grade: "Anodized Aerospace 6061-T6 + SS304",
    power: "415V, 3-Phase, 6.2 kW",
    dimensions: "1850 x 1400 x 1750 mm",
    description:
      "Automated rotary indexing table system for ready-to-eat meals, fresh dairy, curd cups, and pharmaceuticals. High-vacuum gas purge cycle achieves ultra-low residual oxygen for 4x extended retail shelf life.",
    specs: [
      { label: "Tray Sizing", value: "Up to 260 x 180mm Dual Cavity" },
      { label: "Gas Flush Option", value: "N2 / CO2 Multi-Gas Mixer" },
      { label: "Film Contour Cut", value: "Servo Driven Shear Die" },
      { label: "Tooling Swap Time", value: "< 12 Minutes Quick-Release" },
    ],
    views: [
      { id: "persp", label: "Perspective 3D", image: "/content/herobanner1.png" },
      { id: "front", label: "Front Elevation", image: "/content/product-image.jpeg" },
      { id: "internal", label: "Vacuum Chamber", image: "/content/herobanner3.png" },
      { id: "hmi", label: "Rotary Console", image: "/content/heroBanner2.png" },
    ],
  },
  {
    id: "techno-auger",
    code: "TECHNO-AUGER-65",
    name: "Precision Servo Auger Powder Dosing Line",
    category: "Volumetric & Gravimetric Dosing",
    tagline: "Sub-Gram Accuracy for Spices & Pharma",
    image: "/content/heroBanner2.png",
    priceEstimate: "Direct Factory Pricing",
    speed: "45 – 65 Bottles / Min",
    accuracy: "±0.5% Gravimetric Precision",
    plc: "Omron Sysmac Motion Controller",
    grade: "SS316 Contact Parts Mirror-Polished",
    power: "415V, 3-Phase, 4.8 kW",
    dimensions: "2400 x 1100 x 2100 mm",
    description:
      "Dual-head precision servo auger filler with dust-containment laminar negative hood and rotary magnetic chuck capping. Perfect for infant formula, protein powder, ground spices, and chemical reagents.",
    specs: [
      { label: "Dosing Range", value: "25g to 2,500g Jar / Bottle" },
      { label: "Dust Extraction", value: "Integrated Negative Air Manifold" },
      { label: "No Bottle No Fill", value: "Optical High-Speed Sensor" },
      { label: "Hygienic Clean", value: "Split Hopper Tool-less Washdown" },
    ],
    views: [
      { id: "persp", label: "Perspective 3D", image: "/content/heroBanner2.png" },
      { id: "front", label: "Front Elevation", image: "/content/herobanner1.png" },
      { id: "internal", label: "Auger Flight", image: "/content/product-image.jpeg" },
      { id: "hmi", label: "Omron Touch", image: "/content/herobanner3.png" },
    ],
  },
  {
    id: "techno-casepack",
    code: "TECHNO-CASEPACK-25",
    name: "Robotic End-of-Line Case Packer & Palletizer",
    category: "Secondary Automation & Robotics",
    tagline: "Automated Pick-and-Place Shipper Line",
    image: "/content/herobanner3.png",
    priceEstimate: "Direct Factory Pricing",
    speed: "25 Cartons / Min (Shipper Boxes)",
    accuracy: "100% Barcode & Weight Verify",
    plc: "Rockwell Allen-Bradley GuardLogix",
    grade: "Heavy Tubular Carbon Steel Powder Coated",
    power: "415V, 3-Phase, 12 kW",
    dimensions: "6500 x 2800 x 3100 mm",
    description:
      "Fully integrated secondary packaging cell comprising automatic carton erector, top & bottom self-adhesive taping, delta robotic pick-and-place matrix, and robotic palletizer interface.",
    specs: [
      { label: "Robot Type", value: "4-Axis High-Payload Delta Kinematics" },
      { label: "Carton Scope", value: "Min 200x150x100mm to Max 600x400x400mm" },
      { label: "Tape Application", value: "BOPP 48mm to 75mm Top & Bottom" },
      { label: "Reject Station", value: "Pneumatic Pusher for Underweight Cases" },
    ],
    views: [
      { id: "persp", label: "Perspective 3D", image: "/content/herobanner3.png" },
      { id: "front", label: "Front Elevation", image: "/content/heroBanner2.png" },
      { id: "internal", label: "Delta Arm", image: "/content/product-image.jpeg" },
      { id: "hmi", label: "Safety Console", image: "/content/herobanner1.png" },
    ],
  },
  {
    id: "techno-bagger",
    code: "TECHNO-BAGGER-50KG",
    name: "Heavy-Duty 25 – 50kg Bagging & Sewing Station",
    category: "Bulk Weighing & Bag Sewing Lines",
    tagline: "Industrial Flour, Grains & Fertilizer Baling",
    image: "/content/product-image.jpeg",
    priceEstimate: "Direct Factory Pricing",
    speed: "400 Bags / Hour (50kg Sacks)",
    accuracy: "Class III OIML ±20g per 50kg",
    plc: "Schneider Electric M241 Controller",
    grade: "Hardox Reinforced Steel + SS304 Chute",
    power: "415V, 3-Phase, 5.5 kW",
    dimensions: "3800 x 1400 x 3400 mm",
    description:
      "Rugged gross-weighing bagging station with dust-tight bag mouth clamp, synchronized motorized slat conveyor, and automated Fischbein high-speed oil-bath sewing head.",
    specs: [
      { label: "Bag Compatibility", value: "PP Woven, HDPE, Multi-wall Kraft Paper" },
      { label: "Sewing Head", value: "Automated Thread Cutter + Crepe Tape" },
      { label: "Weigher Type", value: "Dual Shear Beam Stainless Loadcells" },
      { label: "Conveyor Length", value: "3.2m Heavy-Duty Motorized Slat" },
    ],
    views: [
      { id: "persp", label: "Perspective 3D", image: "/content/product-image.jpeg" },
      { id: "front", label: "Front Elevation", image: "/content/herobanner3.png" },
      { id: "internal", label: "Loadcell Mount", image: "/content/heroBanner2.png" },
      { id: "hmi", label: "Batch Controller", image: "/content/herobanner1.png" },
    ],
  },
  {
    id: "techno-blend",
    code: "TECHNO-BLEND-1500",
    name: "Industrial Double Helical Ribbon Blender",
    category: "Powder Processing & Vacuum Transfer",
    tagline: "Homogeneous Dry Mix in Under 6 Minutes",
    image: "/content/herobanner1.png",
    priceEstimate: "Direct Factory Pricing",
    speed: "1,500 Kg / Batch (CV < 3%)",
    accuracy: "Mirror Polish Ra < 0.4 µm",
    plc: "ABB Inverter Frequency Drive",
    grade: "Full Contact Stainless Steel SS316L",
    power: "415V, 3-Phase, 18.5 kW Heavy Motor",
    dimensions: "3200 x 1500 x 2200 mm",
    description:
      "Engineered by Technopac for dry spices, health beverages, protein powders, nutraceuticals, and specialty chemicals. Counter-flow dual helical ribbon ensures complete zero-dead-spot mixing in minimal cycle times.",
    specs: [
      { label: "Working Capacity", value: "1,500 Liters (500 to 3,000L available)" },
      { label: "Discharge Gate", value: "Pneumatic Knife Valve Flush Bottom" },
      { label: "Shaft Sealing", value: "Air-Purged PTFE Gland Packing" },
      { label: "Vacuum Feeding", value: "Dense-Phase Pneumatic Hopper Interface" },
    ],
    views: [
      { id: "persp", label: "Perspective 3D", image: "/content/herobanner1.png" },
      { id: "front", label: "Front Elevation", image: "/content/product-image.jpeg" },
      { id: "internal", label: "Ribbon Helix", image: "/content/heroBanner2.png" },
      { id: "hmi", label: "VFD Drive Panel", image: "/content/herobanner3.png" },
    ],
  },
];

export default function VirtualStudioShowroom() {
  const [selectedItemIndex, setSelectedItemIndex] = useState(0);
  const [activeViewId, setActiveViewId] = useState("persp");
  const [neonTheme, setNeonTheme] = useState<"emerald" | "cyan" | "saffron" | "titanium">("emerald");
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const showroomStageRef = useRef<HTMLDivElement>(null);

  const currentItem = SHOWROOM_ITEMS[selectedItemIndex];
  const activeView = currentItem.views.find((v) => v.id === activeViewId) || currentItem.views[0];

  const handleMouseMoveStage = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!showroomStageRef.current) return;
    const rect = showroomStageRef.current.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({
      x: Math.max(-10, Math.min(10, -y * 15)),
      y: Math.max(-12, Math.min(12, x * 18)),
    });
  };

  const handleMouseLeaveStage = () => {
    setTilt({ x: 0, y: 0 });
  };

  // Color schemes for overhead neon ceiling tubes
  const neonStyles = {
    emerald: {
      strip: "from-emerald-400 via-teal-400 to-emerald-500",
      glow: "shadow-[0_0_50px_rgba(16,185,129,0.35)]",
      border: "border-emerald-500/50",
      accent: "text-emerald-400",
      bgGlow: "bg-emerald-500/10",
    },
    cyan: {
      strip: "from-cyan-400 via-blue-400 to-indigo-500",
      glow: "shadow-[0_0_50px_rgba(6,182,212,0.35)]",
      border: "border-cyan-500/50",
      accent: "text-cyan-400",
      bgGlow: "bg-cyan-500/10",
    },
    saffron: {
      strip: "from-amber-400 via-orange-400 to-yellow-500",
      glow: "shadow-[0_0_50px_rgba(245,158,11,0.35)]",
      border: "border-amber-500/50",
      accent: "text-amber-400",
      bgGlow: "bg-amber-500/10",
    },
    titanium: {
      strip: "from-slate-200 via-white to-slate-400",
      glow: "shadow-[0_0_50px_rgba(255,255,255,0.25)]",
      border: "border-white/40",
      accent: "text-white",
      bgGlow: "bg-white/10",
    },
  };

  const currentNeon = neonStyles[neonTheme];

  return (
    <section
      id="virtual-showroom"
      className="py-24 lg:py-36 bg-[#02050E] text-slate-100 border-b border-white/10 relative overflow-hidden select-none"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
        {/* Section Intro */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-12 sm:mb-16">
          <div>
            <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-slate-900 border border-emerald-500/30 text-emerald-400 text-xs font-mono font-bold tracking-wider mb-4 shadow-lg">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
              <span>INTERACTIVE SPLIT-SCREEN SHOWROOM</span>
            </div>
            <h2 className="text-3xl sm:text-5xl font-black text-white uppercase tracking-tight">
              TECHNOPAC MACHINERY{" "}
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 via-cyan-300 to-teal-400">
                STUDIO REVEAL
              </span>
            </h2>
            <p className="text-slate-400 text-xs sm:text-base mt-2 max-w-xl">
              Inspired by luxury automotive configuration studios. Switch models, change neon studio atmospheres, and inspect multi-angle engineering perspectives in real-time.
            </p>
          </div>

          {/* Studio Neon Ambience Selector */}
          <div className="flex items-center gap-2 bg-slate-900/90 border border-white/15 p-2 rounded-2xl backdrop-blur-xl">
            <span className="text-[10px] font-mono text-slate-400 uppercase tracking-widest px-2 font-bold">
              NEON AMBIENCE:
            </span>
            <button
              onClick={() => {
                setNeonTheme("emerald");
                motionSound.playBeam();
              }}
              className={`w-6 h-6 rounded-full bg-emerald-400 border-2 transition-transform ${
                neonTheme === "emerald" ? "border-white scale-125 shadow-lg shadow-emerald-400/50" : "border-transparent opacity-60 hover:opacity-100"
              }`}
              title="Cyber Emerald"
            />
            <button
              onClick={() => {
                setNeonTheme("cyan");
                motionSound.playBeam();
              }}
              className={`w-6 h-6 rounded-full bg-cyan-400 border-2 transition-transform ${
                neonTheme === "cyan" ? "border-white scale-125 shadow-lg shadow-cyan-400/50" : "border-transparent opacity-60 hover:opacity-100"
              }`}
              title="Electric Cyan"
            />
            <button
              onClick={() => {
                setNeonTheme("saffron");
                motionSound.playBeam();
              }}
              className={`w-6 h-6 rounded-full bg-amber-400 border-2 transition-transform ${
                neonTheme === "saffron" ? "border-white scale-125 shadow-lg shadow-amber-400/50" : "border-transparent opacity-60 hover:opacity-100"
              }`}
              title="Warm Saffron"
            />
            <button
              onClick={() => {
                setNeonTheme("titanium");
                motionSound.playBeam();
              }}
              className={`w-6 h-6 rounded-full bg-white border-2 transition-transform ${
                neonTheme === "titanium" ? "border-amber-400 scale-125 shadow-lg shadow-white/50" : "border-transparent opacity-60 hover:opacity-100"
              }`}
              title="Stealth Titanium"
            />
          </div>
        </div>

        {/* Machine Tabs Nav (Quick switcher across the catalog) */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-4 mb-8">
          {SHOWROOM_ITEMS.map((item, idx) => (
            <button
              key={item.id}
              onClick={() => {
                motionSound.playWhoosh();
                setSelectedItemIndex(idx);
                setActiveViewId("persp");
              }}
              onMouseEnter={() => motionSound.playTick()}
              className={`px-4 sm:px-5 py-2.5 rounded-xl font-mono text-xs font-bold whitespace-nowrap transition-all border flex items-center gap-2 ${
                idx === selectedItemIndex
                  ? `bg-slate-900 text-white ${currentNeon.border} shadow-lg scale-105`
                  : "bg-white/[0.03] text-slate-400 border-white/10 hover:text-white"
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${idx === selectedItemIndex ? currentNeon.accent : "bg-slate-600"}`} />
              <span>{item.code}</span>
            </button>
          ))}
        </div>

        {/* =========================================================================
            THE SPLIT SCREEN LAYOUT: LEFT TYPOGRAPHY & SPECS // RIGHT 3D STUDIO
            ========================================================================= */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 sm:gap-12 items-center">
          {/* LEFT COLUMN: BOLD DISPLAY TYPOGRAPHY & TECHNICAL SPECS (Like the video's specs panel) */}
          <div className="lg:col-span-5 flex flex-col justify-between space-y-6">
            <div>
              {/* Category Pill */}
              <div className="flex items-center gap-2 text-xs font-mono font-bold text-slate-400 mb-2">
                <span className="px-2.5 py-0.5 rounded bg-white/[0.05] border border-white/10">
                  {currentItem.category}
                </span>
                <span>•</span>
                <span className={currentNeon.accent}>{currentItem.tagline}</span>
              </div>

              {/* Huge Bold Machine Headline */}
              <h3 className="text-3xl sm:text-4xl md:text-5xl font-black text-white leading-none uppercase tracking-tight mb-4">
                {currentItem.name}
              </h3>

              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed font-normal mb-6">
                {currentItem.description}
              </p>

              {/* Price & Factory Direct Banner */}
              <div className="bg-slate-900/90 border border-white/10 rounded-2xl p-4 mb-6 flex items-center justify-between">
                <div>
                  <div className="text-[10px] font-mono text-slate-400 uppercase tracking-wider">
                    PRICING & SOURCING
                  </div>
                  <div className="text-2xl font-black text-emerald-400 font-mono mt-0.5">
                    {currentItem.priceEstimate}
                  </div>
                </div>
                <div className="text-right">
                  <span className="px-2.5 py-1 rounded-md bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-[10px] font-mono font-bold">
                    COIMBATORE WORKS
                  </span>
                  <div className="text-[10px] text-slate-400 mt-1">Direct Engineering Support</div>
                </div>
              </div>

              {/* Technical Telemetry Grid (6 Key Specs) */}
              <div className="grid grid-cols-2 gap-3 text-xs mb-8">
                <div className="bg-white/[0.03] p-3 rounded-xl border border-white/5">
                  <span className="text-[10px] font-mono text-slate-400 uppercase">OPERATING SPEED</span>
                  <div className="font-bold text-white mt-0.5">{currentItem.speed}</div>
                </div>
                <div className="bg-white/[0.03] p-3 rounded-xl border border-white/5">
                  <span className="text-[10px] font-mono text-slate-400 uppercase">ACCURACY</span>
                  <div className={`font-bold mt-0.5 ${currentNeon.accent}`}>{currentItem.accuracy}</div>
                </div>
                <div className="bg-white/[0.03] p-3 rounded-xl border border-white/5">
                  <span className="text-[10px] font-mono text-slate-400 uppercase">CONTROLLER (PLC)</span>
                  <div className="font-bold text-white mt-0.5 line-clamp-1">{currentItem.plc}</div>
                </div>
                <div className="bg-white/[0.03] p-3 rounded-xl border border-white/5">
                  <span className="text-[10px] font-mono text-slate-400 uppercase">MATERIAL GRADE</span>
                  <div className="font-bold text-cyan-300 mt-0.5">{currentItem.grade}</div>
                </div>
              </div>
            </div>

            {/* CTAs */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <Link
                to="/contact?type=quote"
                onMouseEnter={() => motionSound.playTick()}
                className="inline-flex items-center justify-center gap-2 px-6 py-4 bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-slate-950 font-black text-xs uppercase tracking-wider rounded-xl shadow-xl shadow-emerald-500/20 active:scale-95 transition text-center"
              >
                <span>REQUEST OFFICIAL QUOTE</span>
                <ArrowRight size={15} />
              </Link>
              <Link
                to="/contact?type=demo"
                onMouseEnter={() => motionSound.playTick()}
                className="inline-flex items-center justify-center gap-2 px-5 py-4 bg-white/10 hover:bg-white/20 text-white font-bold text-xs uppercase tracking-wider rounded-xl border border-white/15 transition text-center"
              >
                <span>BOOK LIVE DEMO</span>
              </Link>
            </div>
          </div>

          {/* RIGHT COLUMN: 3D VIRTUAL STUDIO SHOWROOM STAGE (The video's car garage stage) */}
          <div className="lg:col-span-7">
            <div
              ref={showroomStageRef}
              onMouseMove={handleMouseMoveStage}
              onMouseLeave={handleMouseLeaveStage}
              className={`relative bg-gradient-to-b from-slate-950 via-[#050C19] to-slate-950 rounded-3xl p-6 sm:p-10 border ${currentNeon.border} ${currentNeon.glow} shadow-2xl transition-all duration-500 overflow-hidden`}
              style={{ perspective: "1000px" }}
            >
              {/* Overhead Neon Strip Tube (The iconic studio fixture from the video) */}
              <div className="relative mx-auto w-4/5 h-2 rounded-full mb-8 overflow-hidden shadow-2xl">
                <div className={`w-full h-full bg-gradient-to-r ${currentNeon.strip}`} />
                <div className="absolute inset-0 bg-white/40 blur-[2px]" />
              </div>

              {/* Perspective Angle Switcher Pills */}
              <div className="flex items-center justify-center gap-2 mb-6">
                {currentItem.views.map((v) => (
                  <button
                    key={v.id}
                    onClick={() => {
                      motionSound.playTick();
                      setActiveViewId(v.id);
                    }}
                    className={`px-3 py-1 rounded-lg text-xs font-mono font-semibold transition-all border ${
                      v.id === activeViewId
                        ? `bg-white/10 text-white ${currentNeon.border}`
                        : "bg-white/[0.03] text-slate-400 border-white/5 hover:text-white"
                    }`}
                  >
                    {v.label}
                  </button>
                ))}
              </div>

              {/* The Studio Pedestal & Machine Display */}
              <div
                className="relative h-[320px] sm:h-[420px] flex items-center justify-center transition-transform duration-300 ease-out"
                style={{
                  transform: `rotateX(${tilt.x}deg) rotateY(${tilt.y}deg)`,
                  transformStyle: "preserve-3d",
                }}
              >
                {/* Volumetric Floor Laser Rings */}
                <div className="absolute bottom-6 w-3/4 h-24 rounded-full border border-white/15 bg-gradient-to-t from-white/5 to-transparent pointer-events-none transform rotateX-60" />

                {/* The Machine Render */}
                <img
                  src={activeView.image}
                  alt={currentItem.name}
                  className="max-h-[280px] sm:max-h-[380px] w-auto object-contain filter drop-shadow-[0_20px_50px_rgba(0,0,0,0.9)] transition-all duration-500"
                />
              </div>

              {/* Bottom Mirror Reflection Bar */}
              <div className="mt-4 pt-4 border-t border-white/10 flex items-center justify-between text-xs text-slate-400 font-mono">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  <span>STUDIO SIMULATION // REAL-TIME 3D PERSPECTIVE</span>
                </div>
                <div className="text-[11px] text-slate-500 hidden sm:block">
                  MOVE MOUSE TO TILT 360°
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
