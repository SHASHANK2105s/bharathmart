import { Link } from "react-router-dom";
import { UserPlus, Building2, PackagePlus, ShieldCheck, Users, TrendingUp } from "lucide-react";
import { IndustrialBackground } from "./backgrounds/MarketplaceBackgrounds";

const steps = [
  { icon: UserPlus, title: "Create Account", desc: "Sign up as a seller in under a minute." },
  { icon: Building2, title: "Add Business", desc: "Tell buyers about your company & GST details." },
  { icon: PackagePlus, title: "Add Products & Services", desc: "List your catalog and start receiving inquiries." },
];

const trustBadges = [
  { icon: Users, text: "Trusted by 40,000+ sellers" },
  { icon: ShieldCheck, text: "Verified sellers get 3x more leads" },
  { icon: TrendingUp, text: "Increase buyer engagement" },
];

export default function StartSellingBanner() {
  return (
    <div className="relative bg-[#0B1528] rounded-3xl p-8 text-white overflow-hidden shadow-xl border border-slate-200/20">
      {/* Clean industrial & commercial facility backdrop (no distracting video) */}
      <IndustrialBackground className="absolute inset-0 w-full h-full rounded-3xl" />

      <div className="relative z-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6 mb-6">
        <div>
          <h3 className="font-display font-bold text-xl md:text-2xl text-white">Get a free listing in 3 simple steps</h3>
          <p className="text-slate-200 text-sm mt-1">Join thousands of Indian manufacturers, machinery OEM partners, retail sellers, and service providers on BharathMart.</p>
        </div>
        <Link
          to="/signup"
          className="relative shrink-0 bg-[#F97316] hover:bg-[#EA580C] text-white font-semibold px-6 py-3 rounded-xl shadow-md hover:-translate-y-0.5 transition-all duration-200"
        >
          Start Selling
        </Link>
      </div>

      <div className="relative z-10 grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        {steps.map((s, i) => (
          <div key={s.title} className="bg-slate-900/75 border border-white/15 rounded-2xl p-4">
            <div className="flex items-center gap-2 mb-2">
              <span className="w-6 h-6 rounded-full bg-[#F97316] text-white flex items-center justify-center text-xs font-bold">{i + 1}</span>
              <s.icon size={18} className="text-slate-100" />
            </div>
            <p className="font-semibold text-sm text-white">{s.title}</p>
            <p className="text-slate-300 text-xs mt-0.5">{s.desc}</p>
          </div>
        ))}
      </div>

      <div className="relative z-10 flex flex-wrap gap-x-6 gap-y-2">
        {trustBadges.map((b) => (
          <span key={b.text} className="flex items-center gap-1.5 text-xs text-slate-200">
            <b.icon size={14} className="text-[#F97316]" /> {b.text}
          </span>
        ))}
      </div>
    </div>
  );
}
