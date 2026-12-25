import { Link } from "react-router-dom";
import { ArrowRight, Store, Wrench, CheckCircle2, ShieldCheck } from "lucide-react";

const STEPS = [
  { step: "01", title: "Verify Business KYC / GST", desc: "Automated GSTIN check & bank settlement setup" },
  { step: "02", title: "Publish Catalog & Services", desc: "List B2C SKUs, B2B bulk slabs, spares & AMC plans" },
  { step: "03", title: "Capture Orders & BuyLeads", desc: "Direct checkouts, structured RFQs & field service bookings" },
];

export default function StartSellingBanner() {
  return (
    <section className="max-w-7xl mx-auto px-4 my-10">
      <div className="relative overflow-hidden rounded-3xl bg-[#0A1628] text-white border border-slate-800 shadow-[0_24px_60px_rgba(10,22,40,0.28)]">
        {/* Crisp Tricolour Institutional Accent Edge */}
        <div className="h-1 w-full bg-gradient-to-r from-[#FF9933] via-white to-[#138808]" aria-hidden="true" />

        {/* Subtle Factory Photo Backdrop (zero <video> elements by design) */}
        <img
          src="/images/backgrounds/ecosystem-scene-1-manufacturing.webp"
          alt=""
          loading="lazy"
          decoding="async"
          className="absolute inset-0 w-full h-full object-cover opacity-20 pointer-events-none"
          aria-hidden="true"
        />
        <div
          className="absolute inset-0 bg-gradient-to-r from-[#081224]/95 via-[#0F1F42]/85 to-[#0A1628]/90 pointer-events-none"
          aria-hidden="true"
        />

        <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center p-7 sm:p-10 md:p-12">
          <div className="lg:col-span-7 space-y-4">
            <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#FF9933]/15 border border-[#FF9933]/35 text-[11px] font-bold uppercase tracking-wider text-[#FFC93C]">
              <Store size={13} />
              <span>Unified Seller &amp; Service Partner Hub</span>
            </span>

            <h2 className="font-display font-extrabold text-2xl sm:text-3xl md:text-4xl leading-tight text-white">
              Scale Your Factory, Wholesale &amp; Engineering Services on BharathMart
            </h2>

            <p className="text-sm sm:text-base text-slate-200 max-w-2xl leading-relaxed">
              Get a free listing in 3 simple steps — sell B2C retail products, quote bulk B2B machinery RFQs, and manage GST invoices, BuyLeads &amp; installation bookings from one unified workspace.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Link
                to="/signup?role=SELLER"
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-gradient-to-r from-[#FF9933] to-[#F97316] hover:brightness-105 text-slate-950 font-extrabold text-sm shadow-lg transition"
              >
                <span>Start Selling Free</span>
                <ArrowRight size={16} />
              </Link>
              <Link
                to="/sell"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white/10 hover:bg-white/20 border border-white/25 text-white font-semibold text-sm backdrop-blur-md transition"
              >
                <ShieldCheck size={15} className="text-emerald-300" />
                <span>Compare Seller Plans</span>
              </Link>
              <Link
                to="/services"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white/10 hover:bg-white/20 border border-white/25 text-white font-semibold text-sm backdrop-blur-md transition"
              >
                <Wrench size={15} className="text-[#FFC93C]" />
                <span>Offer Services</span>
              </Link>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="rounded-2xl bg-white text-slate-900 p-5 sm:p-6 space-y-3 shadow-2xl border border-slate-200">
              <div className="text-xs font-bold uppercase tracking-wider text-brand-blue flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 size={14} className="text-emerald-600" />
                  <span>Fast-Track Onboarding</span>
                </span>
                <span className="text-[11px] font-semibold text-slate-500">₹0 Starter Plan</span>
              </div>
              {STEPS.map((item) => (
                <div
                  key={item.step}
                  className="flex items-start gap-3 rounded-xl bg-slate-50 border border-slate-200/80 px-3.5 py-2.5"
                >
                  <span className="w-7 h-7 rounded-lg bg-[#0A1628] text-white font-mono font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                    {item.step}
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm font-bold text-slate-900">{item.title}</div>
                    <div className="text-[11px] text-slate-600">{item.desc}</div>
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
