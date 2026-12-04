import { Link } from "react-router-dom";
import { UserPlus, Building2, PackagePlus, ShieldCheck, Users, TrendingUp } from "lucide-react";
import EnterpriseVideoBackground from "./EnterpriseVideoBackground";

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
    <div className="relative bg-[#070E24] rounded-3xl p-8 text-white overflow-hidden shadow-2xl border border-[#FF9900]/20">
      {/* Crisp High-Visibility BharathMart Commerce Video Backdrop */}
      <EnterpriseVideoBackground
        src="/videos/start-selling-bg.mp4"
        texture="none"
        vignette="bharath-commerce"
        videoOpacity={0.88}
        priority="deferred"
        className="absolute inset-0 w-full h-full rounded-3xl"
      />
      <div className="decor-blob w-64 h-64 bg-[#FF9900]/15 -left-16 -bottom-16 pointer-events-none" />
      <div className="absolute inset-x-0 top-0 h-1/2 bg-glass-sheen-soft pointer-events-none" />

      <div className="relative flex flex-col md:flex-row items-start md:items-center justify-between gap-6 mb-6">
        <div>
          <h3 className="font-display font-bold text-xl md:text-2xl">Get a free listing in 3 simple steps</h3>
          <p className="text-white/90 text-sm mt-1">Join thousands of Indian manufacturers, machinery OEM partners and suppliers already selling on BharathMart.</p>
        </div>
        <Link
          to="/signup"
          className="relative shrink-0 bg-white/90 backdrop-blur-md text-brand-purple font-semibold px-6 py-3 rounded-xl ring-1 ring-white/60 shadow-glass-sm hover:-translate-y-0.5 hover:shadow-glass transition-all duration-200"
        >
          Start Selling
        </Link>
      </div>

      <div className="relative grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        {steps.map((s, i) => (
          <div key={s.title} className="bg-white/15 backdrop-blur-sm border border-white/25 rounded-2xl p-4">
            <div className="flex items-center gap-2 mb-2">
              <span className="w-6 h-6 rounded-full bg-white/25 flex items-center justify-center text-xs font-bold">{i + 1}</span>
              <s.icon size={18} />
            </div>
            <p className="font-semibold text-sm">{s.title}</p>
            <p className="text-white/75 text-xs mt-0.5">{s.desc}</p>
          </div>
        ))}
      </div>

      <div className="relative flex flex-wrap gap-x-6 gap-y-2">
        {trustBadges.map((b) => (
          <span key={b.text} className="flex items-center gap-1.5 text-xs text-white/85">
            <b.icon size={14} /> {b.text}
          </span>
        ))}
      </div>
    </div>
  );
}
