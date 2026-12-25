import { Link } from "react-router-dom";
import { ArrowRight, Store, Wrench, CheckCircle2 } from "lucide-react";

const STEPS = [
  { step: "1", title: "Verify Business KYC / GST", desc: "Instant TrustSeal & bank onboarding" },
  { step: "2", title: "Publish Products & Services", desc: "B2C SKUs, B2B bulk tiers, or AMC plans" },
  { step: "3", title: "Receive Orders, RFQs & Bookings", desc: "Smart CRM leads & automated payouts" },
];

export default function StartSellingBanner() {
  return (
    <section className="max-w-7xl mx-auto px-4 my-10">
      <div className="relative overflow-hidden rounded-3xl bg-[#2E1666] bg-premium-gradient text-white p-7 sm:p-10 md:p-12 shadow-[0_24px_60px_rgba(108,62,201,0.35)] border border-white/25 ring-1 ring-white/20">
        {/* Crisp studio factory photo wash + violet-rose gradient (zero <video> elements) */}
        <img
          src="/images/backgrounds/ecosystem-scene-1-manufacturing.webp"
          alt=""
          loading="lazy"
          decoding="async"
          className="absolute inset-0 w-full h-full object-cover opacity-20 mix-blend-luminosity pointer-events-none"
          aria-hidden="true"
        />
        <div className="absolute inset-0 bg-gradient-to-br from-[#3D1D82]/85 via-[#6C3EC9]/70 to-[#9B277B]/85 pointer-events-none" aria-hidden="true" />
        <div
          className="absolute inset-0 bg-glass-sheen-soft opacity-60 pointer-events-none"
          aria-hidden="true"
        />
        <div className="decor-blob w-64 h-64 bg-white/15 -top-16 -right-12" aria-hidden="true" />
        <div className="decor-blob w-56 h-56 bg-brand-yellow/25 -bottom-20 -left-10" aria-hidden="true" />

        <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 space-y-4">
            <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 border border-white/25 text-[11px] font-bold uppercase tracking-wider">
              <Store size={13} />
              <span>Unified Seller &amp; Service Partner Hub</span>
            </span>

            <h2 className="font-display font-extrabold text-2xl sm:text-3xl md:text-4xl leading-tight text-white">
              Start Selling on BharathMart Today
            </h2>

            <p className="text-sm sm:text-base text-white/90 max-w-2xl leading-relaxed">
              Get a free listing in 3 simple steps — sell B2C retail goods, quote bulk B2B machinery orders, or take service bookings from lakhs of verified buyers across India.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Link
                to="/sell"
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-white text-brand-purple font-bold text-sm shadow-lg hover:bg-slate-100 hover:-translate-y-0.5 transition"
              >
                <span>Start Selling Now</span>
                <ArrowRight size={16} />
              </Link>
              <Link
                to="/services"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white/15 hover:bg-white/25 border border-white/30 text-white font-semibold text-sm backdrop-blur-md transition"
              >
                <Wrench size={15} />
                <span>Offer Engineering Services</span>
              </Link>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="rounded-2xl bg-white/15 backdrop-blur-lg border border-white/30 p-5 space-y-3.5 shadow-inner">
              <div className="text-xs font-bold uppercase tracking-wider text-brand-yellow flex items-center gap-1.5">
                <CheckCircle2 size={14} />
                <span>How Onboarding Works</span>
              </div>
              {STEPS.map((item) => (
                <div
                  key={item.step}
                  className="flex items-start gap-3 rounded-xl bg-black/15 border border-white/15 px-3.5 py-2.5"
                >
                  <span className="w-6 h-6 rounded-full bg-white text-brand-purple font-extrabold text-xs flex items-center justify-center shrink-0 mt-0.5">
                    {item.step}
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm font-bold text-white">{item.title}</div>
                    <div className="text-[11px] text-white/80">{item.desc}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
