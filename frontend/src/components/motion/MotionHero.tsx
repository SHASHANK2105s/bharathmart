import { useState, useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  ShieldCheck,
  Zap,
  Volume2,
  VolumeX,
  Factory,
  Sparkles,
  Award,
  Sliders,
  Play,
  CheckCircle2,
  Settings,
  Film,
} from "lucide-react";
import { motionSound } from "../../utils/motionSound";
import { TECHNOPAC_COMPANY } from "../../data/technopacData";
import EnterpriseVideoBackground from "../EnterpriseVideoBackground";
import BharathMartLogo from "../BharathMartLogo";

export default function MotionHero() {
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const [soundActive, setSoundActive] = useState(false);
  const [activeTelemetryTab, setActiveTelemetryTab] = useState(0);
  const heroRef = useRef<HTMLElement>(null);
  const rafId = useRef<number | null>(null);
  const rectRef = useRef<DOMRect | null>(null);

  // Sync sound state
  useEffect(() => {
    setSoundActive(motionSound.isEnabled());
    return () => {
      if (rafId.current) cancelAnimationFrame(rafId.current);
    };
  }, []);

  const handleToggleSound = () => {
    const newState = motionSound.toggle();
    setSoundActive(newState);
  };

  // 3D Parallax Tilt effect tracking mouse - Optimized with rAF & cached rect
  const handleMouseEnter = () => {
    if (heroRef.current) {
      rectRef.current = heroRef.current.getBoundingClientRect();
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLElement>) => {
    if (!rectRef.current && heroRef.current) {
      rectRef.current = heroRef.current.getBoundingClientRect();
    }
    const rect = rectRef.current;
    if (!rect) return;

    const clientX = e.clientX;
    const clientY = e.clientY;

    if (rafId.current) cancelAnimationFrame(rafId.current);
    rafId.current = requestAnimationFrame(() => {
      const x = (clientX - rect.left) / rect.width - 0.5;
      const y = (clientY - rect.top) / rect.height - 0.5;
      setTilt({
        x: Math.max(-12, Math.min(12, -y * 18)),
        y: Math.max(-14, Math.min(14, x * 22)),
      });
    });
  };

  const handleMouseLeave = () => {
    rectRef.current = null;
    if (rafId.current) cancelAnimationFrame(rafId.current);
    setTilt({ x: 0, y: 0 });
  };

  const telemetryBadges = [
    { label: "COIMBATORE FACILITY", val: "50,000 Sq. Ft.", sub: "In-House Works" },
    { label: "TURNKEY INSTALLATIONS", val: "1,500+ Lines", sub: "Global Deployment" },
    { label: "OPERATING SPEED", val: "120 Bags/Min", sub: "Continuous VFFS" },
    { label: "QUALITY STANDARDS", val: "ISO 9001:2015", sub: "& CE Conformity" },
  ];

  return (
    <section
      ref={heroRef}
      onMouseEnter={handleMouseEnter}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className="relative min-h-[92vh] sm:min-h-screen bg-[#02050E] text-slate-100 overflow-hidden select-none flex flex-col justify-between border-b border-white/10"
      style={{ perspective: "1000px" }}
    >
      {/* =========================================================================
          BACKGROUND LAYER: VIVID BHARATHMART VIDEO & SAFFRON-EMERALD PERSPECTIVE STAGE
          ========================================================================= */}
      <EnterpriseVideoBackground
        src="/videos/hero-bg.mp4"
        poster="/videos/techno-header-poster.png"
        priority="high"
        texture="none"
        vignette="bharath-hero"
        videoOpacity={0.9}
        playbackRate={0.95}
        showControlBadge={true}
      >
        {/* Soft Saffron-Gold & Deep Navy Volumetric Light Beams harmonizing with BharathMartLogo */}
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[110%] h-72 bg-gradient-to-b from-[#FF9900]/12 via-amber-500/5 to-transparent blur-3xl pointer-events-none" />
        <div className="absolute -top-36 left-1/4 w-72 h-[420px] bg-gradient-to-b from-[#1A3FA0]/18 via-blue-500/8 to-transparent blur-3xl transform -rotate-12 pointer-events-none" />
        <div className="absolute -top-36 right-1/4 w-72 h-[420px] bg-gradient-to-b from-emerald-500/16 via-teal-500/8 to-transparent blur-3xl transform rotate-12 pointer-events-none" />

        {/* Subtle 3D Perspective Horizon Grid with Saffron-Gold & Emerald Accent */}
        <div
          className="absolute inset-x-0 bottom-0 h-[55%] opacity-20 pointer-events-none"
          style={{
            backgroundImage: `
              linear-gradient(to right, rgba(255, 153, 0, 0.25) 1px, transparent 1px),
              linear-gradient(to bottom, rgba(16, 185, 129, 0.22) 1px, transparent 1px)
            `,
            backgroundSize: "64px 42px",
            transform: "perspective(450px) rotateX(68deg) translateY(60px)",
            transformOrigin: "bottom center",
          }}
        />
      </EnterpriseVideoBackground>

      {/* =========================================================================
          TOP HUD BAR: BHARATHMART NETWORK STATUS & SOUND CONTROLLER
          ========================================================================= */}
      <div className="relative z-20 max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 pt-6 sm:pt-8 flex items-center justify-between gap-4">
        {/* Left HUD: BharathMart Live Factory-to-Buyer Network Telemetry */}
        <div className="flex items-center gap-2.5 sm:gap-3 bg-slate-900/75 backdrop-blur-xl border border-[#FF9900]/25 px-3 sm:px-4 py-1.5 rounded-full text-xs font-mono shadow-xl">
          <BharathMartLogo variant="icon" height={20} />
          <span className="text-[10px] sm:text-xs font-bold uppercase tracking-widest text-slate-200">
            BHARATHMART NETWORK //{" "}
            <span className="text-[#FF9900]">INDIA MANUFACTURES • BHARAT CONNECTS</span>
          </span>
        </div>

        {/* Right HUD: Cinematic Stream Indicator & Sound FX Synthesizer Toggle */}
        <div className="flex items-center gap-2 sm:gap-3">
          <div className="hidden md:flex items-center gap-1.5 bg-slate-900/75 backdrop-blur-xl border border-white/10 px-3 py-1.5 rounded-full text-xs font-mono shadow-xl text-slate-300">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">
              50,000 SQ. FT. OEM HUBS LIVE
            </span>
          </div>

          <button
            onClick={handleToggleSound}
            onMouseEnter={() => motionSound.playTick()}
            className="flex items-center gap-2 bg-slate-900/80 hover:bg-slate-800 backdrop-blur-xl border border-white/15 hover:border-emerald-500/50 px-3.5 py-1.5 rounded-full text-xs transition-all active:scale-95 text-slate-300 shadow-xl group"
            title={soundActive ? "Mute Motion UI Sound" : "Enable Motion UI Sound FX"}
          >
            {soundActive ? (
              <>
                <Volume2 size={14} className="text-emerald-400 animate-pulse" />
                <span className="font-mono text-[10px] font-bold text-emerald-400 uppercase tracking-wider hidden xs:inline">
                  AUDIO ON
                </span>
                {/* Micro waveform bars */}
                <div className="flex items-end gap-0.5 h-3 ml-1">
                  <span className="w-0.5 h-2 bg-emerald-400 animate-[bounce_0.6s_infinite]" />
                  <span className="w-0.5 h-3 bg-emerald-400 animate-[bounce_0.8s_infinite]" />
                  <span className="w-0.5 h-1.5 bg-emerald-400 animate-[bounce_0.5s_infinite]" />
                </div>
              </>
            ) : (
              <>
                <VolumeX size={14} className="text-slate-400 group-hover:text-emerald-400" />
                <span className="font-mono text-[10px] font-bold text-slate-400 group-hover:text-emerald-400 uppercase tracking-wider hidden xs:inline">
                  SOUND FX
                </span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* =========================================================================
          MAIN HERO KINETIC TYPOGRAPHY & 3D STAGE (THE DUBAI NIGHT EXPERIENCE)
          ========================================================================= */}
      <div
        className="relative z-20 max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-10 sm:py-16 my-auto transition-transform duration-300 ease-out"
        style={{
          transform: `rotateX(${tilt.x}deg) rotateY(${tilt.y}deg)`,
          transformStyle: "preserve-3d",
        }}
      >
        <div className="max-w-4xl">
          {/* BharathMart + Verified OEM Heritage Micro-Badge */}
          <div className="inline-flex items-center gap-2 sm:gap-3 bg-gradient-to-r from-[#FF9900]/20 via-amber-500/15 to-transparent border-l-2 border-[#FF9900] px-3 sm:px-4 py-1.5 mb-5 sm:mb-6 rounded-r-lg backdrop-blur-md">
            <span className="text-[10px] sm:text-xs font-black uppercase tracking-[0.2em] text-[#FF9900] flex items-center gap-1.5">
              <Sparkles size={12} className="text-[#FF9900]" />
              BHARATHMART INDUSTRIAL
            </span>
            <span className="text-white/40 text-xs">•</span>
            <span className="text-[10px] sm:text-xs font-bold text-slate-200 tracking-wider">
              POWERED BY TECHNOPAC AUTOMATION • 25+ YEARS IN INDIA
            </span>
          </div>

          {/* Massive Display Kinetic Headline */}
          <h1 className="text-3xl sm:text-5xl md:text-6xl lg:text-7xl font-black text-white leading-[1.08] tracking-tight uppercase drop-shadow-2xl mb-4 sm:mb-6">
            ENGINEERING PACKAGING{" "}
            <br className="hidden sm:inline" />
            <span className="relative inline-block">
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#FF9900] via-amber-300 to-emerald-400">
                IN HIGH MOTION
              </span>
              {/* Subtle BharathMart Commerce Arc underline pulse */}
              <span className="absolute -bottom-1 left-0 right-0 h-[3px] bg-gradient-to-r from-[#FF9900] via-amber-400 to-emerald-400 rounded-full opacity-90" />
            </span>
          </h1>

          {/* Kinetic Statement */}
          <p className="text-sm sm:text-lg md:text-xl text-slate-200 font-medium leading-relaxed max-w-3xl mb-8 sm:mb-10 pl-4 border-l-2 border-[#FF9900]/80 drop-shadow">
            BharathMart connects pan-India buyers directly with verified factories — featuring precision continuous-motion VFFS bagging, industrial double helical blenders, rotary MAP tray sealers, and turnkey robotic lines engineered in Coimbatore.
          </p>

          {/* High-Impact Interactive Motion CTAs */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3.5 sm:gap-5">
            <a
              href="#virtual-showroom"
              onClick={() => {
                motionSound.playWhoosh();
              }}
              onMouseEnter={() => motionSound.playTick()}
              className="inline-flex items-center justify-center gap-3 px-6 sm:px-8 py-3.5 sm:py-4 bg-gradient-to-r from-[#FF9900] via-amber-500 to-orange-500 hover:from-[#FFA726] hover:to-amber-400 text-slate-950 font-black text-xs sm:text-sm uppercase tracking-wider rounded-xl shadow-[0_10px_35px_rgba(255,153,0,0.35)] transition-all duration-300 hover:scale-[1.03] active:scale-95"
            >
              <span>EXPLORE VIRTUAL SHOWROOM</span>
              <ArrowRight size={16} className="text-slate-950" />
            </a>

            <Link
              to="/contact?type=quote"
              onMouseEnter={() => motionSound.playTick()}
              className="inline-flex items-center justify-center gap-2.5 px-6 sm:px-8 py-3.5 sm:py-4 bg-slate-900/90 hover:bg-slate-800 text-white font-bold text-xs sm:text-sm uppercase tracking-wider rounded-xl border border-white/20 hover:border-emerald-400/60 backdrop-blur-xl shadow-xl transition-all duration-300 hover:scale-[1.02] active:scale-95"
            >
              <Zap size={15} className="text-emerald-400" />
              <span>REQUEST MACHINERY QUOTE</span>
            </Link>

            <a
              href="#centerstage-spotlight"
              onMouseEnter={() => motionSound.playTick()}
              className="inline-flex items-center justify-center gap-2 px-5 py-3.5 text-xs font-semibold text-slate-300 hover:text-white transition group"
            >
              <Play size={14} className="text-cyan-400 group-hover:scale-110 transition-transform" />
              <span>3D Centerstage Zoom</span>
            </a>
          </div>
        </div>
      </div>

      {/* =========================================================================
          BOTTOM TELEMETRY TICKER BAR: 4 REAL-TIME METRICS
          ========================================================================= */}
      <div className="relative z-20 border-t border-white/10 bg-slate-950/70 backdrop-blur-2xl py-4 sm:py-5">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 sm:gap-6">
            {telemetryBadges.map((badge, idx) => (
              <div
                key={idx}
                onMouseEnter={() => {
                  motionSound.playTick();
                  setActiveTelemetryTab(idx);
                }}
                className={`flex flex-col p-2.5 sm:p-3 rounded-xl border transition-all duration-300 cursor-default ${
                  idx === activeTelemetryTab
                    ? "bg-white/[0.07] border-emerald-500/50 shadow-[0_4px_20px_rgba(16,185,129,0.15)]"
                    : "bg-white/[0.02] border-white/5 hover:border-white/15"
                }`}
              >
                <span className="text-[9px] sm:text-[10px] font-mono font-bold tracking-widest text-slate-400 uppercase">
                  {badge.label}
                </span>
                <span className="text-lg sm:text-2xl font-black text-white tracking-tight mt-0.5">
                  {badge.val}
                </span>
                <span className="text-[10px] sm:text-xs font-medium text-emerald-400 flex items-center gap-1 mt-0.5">
                  <CheckCircle2 size={11} />
                  {badge.sub}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
