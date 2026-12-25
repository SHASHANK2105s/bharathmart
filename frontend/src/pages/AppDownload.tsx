import { useState, useId, useEffect } from "react";
import {
  Smartphone,
  Download,
  CheckCircle,
  Zap,
  Bell,
  MessageSquare,
  ArrowRight,
  Copy,
  Check,
  ExternalLink,
  ShieldCheck,
  Factory,
  Cpu,
  Wrench,
  Sparkles,
} from "lucide-react";
import { Link } from "react-router-dom";
import { ManufacturingBackground } from "../components/backgrounds/MarketplaceBackgrounds";
import { useSeo } from "../utils/useSeo";

export default function AppDownload() {
  useSeo({
    title: "BharathMart Mobile App (Android & PWA)",
    description: "Download the BharathMart mobile app for live RFQ tracking, courier telemetry, field technician dispatch, and instant B2B/B2C checkout.",
    canonical: "/app",
  });
  const [copied, setCopied] = useState(false);
  const configuredApkUrl = import.meta.env.VITE_APK_DOWNLOAD_URL?.trim();
  const [downloadUrl] = useState(configuredApkUrl || "/downloads/BharathMart.apk");
  const [fullApkUrl, setFullApkUrl] = useState(
    configuredApkUrl && /^https?:\/\//i.test(configuredApkUrl)
      ? configuredApkUrl
      : "https://bharathmart-frontend.onrender.com/downloads/BharathMart.apk"
  );

  useEffect(() => {
    if (configuredApkUrl && /^https?:\/\//i.test(configuredApkUrl)) {
      setFullApkUrl(configuredApkUrl);
      return;
    }
    if (typeof window !== "undefined") {
      const liveUrl = `${window.location.origin}${downloadUrl.startsWith("/") ? downloadUrl : `/${downloadUrl}`}`;
      setFullApkUrl(liveUrl);
    }
  }, [configuredApkUrl, downloadUrl]);

  const qrCodeUrl = `https://api.qrserver.com/v1/create-qr-code/?size=240x240&margin=8&data=${encodeURIComponent(fullApkUrl)}`;

  function handleCopyLink() {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(fullApkUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    }
  }

  const features = [
    {
      icon: Factory,
      title: "Full 320+ Machinery Catalog",
      desc: "Explore continuous VFFS, ribbon blenders, auger fillers, and turnkey lines with full technical specs & drawings offline.",
    },
    {
      icon: Zap,
      title: "Direct RFQ & Price Quotes",
      desc: "Request instant factory pricing, customize machine models, and receive engineering sign-off on your requirements.",
    },
    {
      icon: Bell,
      title: "Instant Live Alerts",
      desc: "Immediate push notifications for quote responses, dispatch status, and Factory Acceptance Test (FAT) schedules.",
    },
    {
      icon: Wrench,
      title: "Service & AMC Desk",
      desc: "Schedule emergency maintenance, request OEM genuine spare parts, and book technician visits directly from your smartphone.",
    },
    {
      icon: MessageSquare,
      title: "Direct Engineering Chat",
      desc: "Connect directly with Technopac Coimbatore automation engineers to negotiate specs, line integrations, and delivery timelines.",
    },
    {
      icon: ShieldCheck,
      title: "Verified ISO 9001:2015",
      desc: "CE certified manufacturing standards, official warranty documentation, and verified machine FAT sign-off reports.",
    },
  ];

  return (
    <div className="min-h-screen bg-[#091426] text-slate-100 py-12 px-4 sm:px-6 lg:px-8 relative overflow-hidden">
      {/* Subtle branded manufacturing backdrop (replaces heavy blur spheres) */}
      <ManufacturingBackground priority="high" overlay="navy" className="absolute inset-x-0 top-0 h-[420px]" />

      <div className="max-w-6xl mx-auto relative z-10">
        {/* Top Header */}
        <div className="text-center max-w-3xl mx-auto mb-12 sm:mb-16">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-xs font-mono font-bold uppercase tracking-wider mb-5 shadow-[0_0_20px_rgba(16,185,129,0.2)]">
            <Smartphone size={14} className="text-emerald-400" />
            <span>OFFICIAL BHARATHMART ANDROID APPLICATION</span>
          </div>

          <h1 className="text-3xl sm:text-5xl lg:text-6xl font-black text-white tracking-tight uppercase mb-4 leading-tight">
            Packaging Machinery{" "}
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 via-cyan-300 to-teal-400">
              On Your Phone
            </span>
          </h1>

          <p className="text-sm sm:text-base md:text-lg text-slate-300 leading-relaxed font-normal">
            Direct access to Technopac Automation&apos;s Coimbatore engineering works. Browse 320+ packaging machines, request instant RFQs, and track production lines anytime, anywhere.
          </p>
        </div>

        {/* Main APK Download Card */}
        <div className="bg-slate-900/90 backdrop-blur-2xl rounded-3xl border border-emerald-500/30 shadow-[0_20px_60px_rgba(0,0,0,0.8)] overflow-hidden mb-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 p-6 sm:p-10 lg:p-12 items-center">
            {/* Left: Actions & Information */}
            <div className="lg:col-span-7 space-y-6">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="px-3 py-1 rounded-md bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-mono font-bold">
                  RELEASE v1.0.0
                </span>
                <span className="px-3 py-1 rounded-md bg-white/5 border border-white/10 text-slate-300 text-xs font-mono">
                  80.3 MB
                </span>
                <span className="px-3 py-1 rounded-md bg-white/5 border border-white/10 text-slate-300 text-xs font-mono">
                  ANDROID 8.0+
                </span>
              </div>

              <h2 className="text-2xl sm:text-3xl font-black text-white tracking-tight uppercase">
                Download Official APK File
              </h2>

              <p className="text-sm text-slate-300 leading-relaxed">
                The APK is hosted directly on high-speed Railway infrastructure. No app store login required. Tap below to download the installable package directly to your Android device.
              </p>

              {/* Download Buttons */}
              <div className="flex flex-wrap items-center gap-3.5 pt-2">
                <a
                  href={downloadUrl}
                  download="BharathMart.apk"
                  className="inline-flex items-center gap-2.5 px-6 sm:px-8 py-3.5 sm:py-4 bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-500 hover:from-emerald-400 hover:to-cyan-400 text-slate-950 font-black text-xs sm:text-sm uppercase tracking-wider rounded-xl shadow-[0_10px_35px_rgba(16,185,129,0.35)] transition-all transform hover:scale-[1.02] active:scale-95 cursor-pointer"
                >
                  <Download size={18} />
                  <span>DOWNLOAD ANDROID APK (80.3 MB)</span>
                </a>

                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="inline-flex items-center gap-2 px-4 sm:px-5 py-3.5 sm:py-4 bg-slate-800/80 hover:bg-slate-700 text-slate-200 text-xs font-bold uppercase tracking-wider rounded-xl border border-white/15 transition cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check size={16} className="text-emerald-400" />
                      <span className="text-emerald-400">Link Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy size={16} className="text-slate-400" />
                      <span>Copy Link</span>
                    </>
                  )}
                </button>
              </div>

              {/* Direct Link Box */}
              <div className="p-3 rounded-xl bg-slate-950/80 border border-white/10 flex items-center justify-between gap-3 text-xs">
                <span className="font-mono text-slate-400 shrink-0">DIRECT URL:</span>
                <a
                  href={fullApkUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-mono text-emerald-400 hover:text-emerald-300 truncate"
                >
                  {fullApkUrl}
                </a>
                <ExternalLink size={13} className="text-slate-400 shrink-0" />
              </div>

              {/* Step-by-Step Installation Guide */}
              <div className="pt-4 border-t border-white/10 space-y-2.5">
                <div className="text-xs font-mono font-bold uppercase tracking-wider text-slate-400">
                  Easy 3-Step Android Installation:
                </div>
                <div className="space-y-2 text-xs text-slate-300">
                  <div className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-emerald-500/20 text-emerald-400 font-bold flex items-center justify-center shrink-0 text-[11px] mt-0.5">
                      1
                    </span>
                    <span>Tap <strong>Download Android APK</strong> on your smartphone.</span>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-emerald-500/20 text-emerald-400 font-bold flex items-center justify-center shrink-0 text-[11px] mt-0.5">
                      2
                    </span>
                    <span>When prompted by Chrome or browser, select <strong>Download anyway</strong> and then tap <strong>Open</strong>.</span>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-emerald-500/20 text-emerald-400 font-bold flex items-center justify-center shrink-0 text-[11px] mt-0.5">
                      3
                    </span>
                    <span>Tap <strong>Install</strong> to launch BharathMart on your phone.</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Right: QR Code Scanner */}
            <div className="lg:col-span-5 flex flex-col items-center justify-center p-6 sm:p-8 bg-gradient-to-b from-white/[0.04] to-transparent rounded-2xl border border-white/10 text-center">
              <div className="p-3 bg-white rounded-2xl shadow-2xl mb-4 inline-block">
                <img
                  src={qrCodeUrl}
                  alt="Scan QR code to install BharathMart APK"
                  className="w-48 h-48 rounded-xl object-contain"
                />
              </div>

              <div className="text-sm font-bold text-white mb-1">
                Scan with Phone Camera
              </div>
              <p className="text-xs text-slate-400 max-w-xs mb-4">
                Point any smartphone camera or QR scanner at the code to trigger the APK download instantly.
              </p>

              <div className="w-full max-w-xs pt-3 border-t border-white/10">
                <a
                  href={downloadUrl}
                  download="BharathMart.apk"
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-slate-950 font-bold text-xs uppercase tracking-wider rounded-xl transition shadow-md"
                >
                  <Download size={14} /> Download APK Directly
                </a>
              </div>
            </div>
          </div>
        </div>

        {/* Features Inside Mobile App */}
        <div className="mb-16">
          <div className="text-center mb-10">
            <span className="text-emerald-400 text-xs font-mono font-bold uppercase tracking-wider mb-2 block">
              NATIVE CAPABILITIES
            </span>
            <h2 className="text-2xl sm:text-4xl font-black text-white tracking-tight uppercase">
              Engineered for Mobile Precision
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {features.map((f, idx) => (
              <div
                key={idx}
                className="p-6 rounded-2xl bg-slate-900/70 border border-white/10 hover:border-emerald-500/40 transition-all group"
              >
                <div className="w-12 h-12 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
                  <f.icon size={22} />
                </div>
                <h3 className="font-bold text-white text-base mb-2">{f.title}</h3>
                <p className="text-xs text-slate-400 leading-relaxed">{f.desc}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Bottom Navigation Link */}
        <div className="text-center pt-4">
          <Link
            to="/"
            className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-400 hover:text-emerald-300 transition"
          >
            ← Return to Machinery Showroom
          </Link>
        </div>
      </div>
    </div>
  );
}
