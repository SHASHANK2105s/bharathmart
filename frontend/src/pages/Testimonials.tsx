import { useState } from "react";
import { Link } from "react-router-dom";
import { Star, Play, CheckCircle2, Quote, ArrowRight, Sparkles, Building2, TrendingUp, Award, Clock } from "lucide-react";
import { CLIENT_TESTIMONIALS, CASE_STUDIES_LIST, IMPACT_METRICS, TECHNOPAC_COMPANY } from "../data/technopacCompany";
import { SectionBackground } from "../components/backgrounds/MarketplaceBackgrounds";
import { useSeo } from "../utils/useSeo";

export default function Testimonials() {
  useSeo({
    title: "Customer Stories & Industrial Case Studies",
    description: "Case studies and industrial engineering deployments across Indian food, pharma, and consumer manufacturing plants.",
    canonical: "/testimonials",
  });
  const [activeFilter, setActiveFilter] = useState("ALL");
  const [playingVideo, setPlayingVideo] = useState<string | null>(null);

  const industries = ["ALL", "Food & Beverage", "Food Processing", "Dairy", "Consumer Goods", "Pharmaceuticals", "Biscuits & Snacks"];

  const filteredTestimonials = activeFilter === "ALL"
    ? CLIENT_TESTIMONIALS
    : CLIENT_TESTIMONIALS.filter((t) => t.industry === activeFilter);

  return (
    <div className="w-full min-w-full">
      {/* Hero Banner */}
      <section className="relative overflow-hidden bg-[#0A1628] text-white py-16 md:py-24 px-4 sm:px-6 lg:px-8">
        <SectionBackground variant="hub" priority="high" overlay="navy" />
        <div className="max-w-7xl mx-auto relative z-10 text-center">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/10 backdrop-blur-md border border-white/20 text-blue-200 text-xs sm:text-sm font-medium mb-4">
            <Sparkles size={16} className="text-yellow-400" />
            <span>Proven Engineering Excellence • 500+ Industrial Installations</span>
          </div>
          <h1 className="font-display font-extrabold text-3xl sm:text-4xl md:text-6xl tracking-tight text-white mb-4">
            Client Testimonials & <br />
            <span className="bg-gradient-to-r from-blue-400 via-indigo-200 to-white bg-clip-text text-transparent">
              Success Stories Across Industries
            </span>
          </h1>
          <p className="text-gray-300 text-base sm:text-lg max-w-3xl mx-auto leading-relaxed mb-8">
            Read how global FMCG leaders, pharmaceutical corporations, and regional dairy enterprises rely on Technopac's packaging machinery and turnkey engineering to elevate productivity, accuracy, and operational uptime.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-4">
            <Link
              to="/post-requirement"
              className="px-6 py-3.5 rounded-xl font-semibold bg-blue-600 hover:bg-blue-500 text-white shadow-lg hover:shadow-blue-500/30 transition-all flex items-center gap-2"
            >
              Request Custom Line Quote <ArrowRight size={18} />
            </Link>
            <Link
              to="/products"
              className="px-6 py-3.5 rounded-xl font-semibold bg-white/10 hover:bg-white/20 backdrop-blur-md border border-white/20 text-white transition-all flex items-center gap-2"
            >
              Explore Machinery Catalog
            </Link>
          </div>
        </div>
      </section>

      {/* Impact Metrics Strip */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 -mt-8 relative z-20">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 bg-white dark:bg-dark-surface rounded-3xl p-6 sm:p-8 shadow-xl border border-gray-200 dark:border-dark-border">
          {IMPACT_METRICS.map((metric, idx) => (
            <div key={idx} className="text-center p-3 border-r last:border-r-0 border-gray-100 dark:border-dark-border">
              <div className="font-display font-extrabold text-3xl sm:text-4xl text-brand-blue dark:text-blue-400">
                {metric.number}
              </div>
              <div className="text-xs sm:text-sm font-medium text-gray-600 dark:text-dark-textMuted mt-1">
                {metric.label}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Testimonials Filter & Grid */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        {/* Industry Filter Pills */}
        <div className="flex flex-wrap items-center justify-center gap-2 mb-12">
          {industries.map((ind) => (
            <button
              key={ind}
              onClick={() => setActiveFilter(ind)}
              className={`px-4 py-2 rounded-full text-xs sm:text-sm font-semibold transition-all ${
                activeFilter === ind
                  ? "bg-brand-blue text-white shadow-md shadow-brand-blue/30"
                  : "bg-gray-100 dark:bg-dark-surface2 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-dark-surface"
              }`}
            >
              {ind === "ALL" ? "All Sectors" : ind}
            </button>
          ))}
        </div>

        {/* Testimonials Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
          {filteredTestimonials.map((t) => (
            <div
              key={t.id}
              className="bg-white dark:bg-dark-surface rounded-3xl p-6 sm:p-8 border border-gray-200 dark:border-dark-border shadow-md hover:shadow-xl hover:border-brand-blue/40 transition-all flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between mb-4">
                  <div className="flex gap-1 text-yellow-400">
                    {[...Array(t.rating || 5)].map((_, i) => (
                      <Star key={i} size={16} className="fill-current" />
                    ))}
                  </div>
                  <span className="px-3 py-1 rounded-full text-[11px] font-bold bg-blue-50 dark:bg-blue-900/40 text-brand-blue dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                    {t.industry}
                  </span>
                </div>

                <Quote size={32} className="text-gray-300 dark:text-gray-700 mb-2" />
                <p className="text-sm text-gray-700 dark:text-gray-300 leading-relaxed italic mb-6">
                  "{t.text}"
                </p>
              </div>

              <div className="pt-6 border-t border-gray-100 dark:border-dark-border flex items-center gap-4">
                <div
                  aria-hidden="true"
                  className="w-12 h-12 rounded-full bg-gradient-to-br from-brand-blue to-indigo-700 text-white font-display font-bold text-sm flex items-center justify-center border-2 border-brand-blue/30 shrink-0"
                >
                  {t.name
                    .split(" ")
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((part) => part[0]?.toUpperCase() || "")
                    .join("")}
                </div>
                <div className="min-w-0">
                  <h4 className="font-bold text-sm text-brand-text dark:text-dark-text truncate flex items-center gap-1.5">
                    <span>{t.name}</span>
                    {t.verified && <CheckCircle2 size={14} className="text-emerald-500 shrink-0" />}
                  </h4>
                  <p className="text-xs text-gray-500 dark:text-dark-textMuted truncate">
                    {t.position}, <strong>{t.company}</strong>
                  </p>
                  <p className="text-[11px] text-gray-400 truncate">
                    {t.location}
                  </p>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Video Case Studies Section */}
      <section className="bg-gray-50 dark:bg-dark-surface py-16 px-4 sm:px-6 lg:px-8 border-t border-gray-200 dark:border-dark-border">
        <div className="max-w-7xl mx-auto">
          <div className="text-center max-w-3xl mx-auto mb-12">
            <span className="text-xs font-bold uppercase tracking-widest text-brand-blue">
              OEM Partner Case Studies
            </span>
            <h2 className="font-display font-bold text-2xl sm:text-4xl text-brand-text dark:text-dark-text mt-2 mb-4">
              Flagship Industrial Installations
            </h2>
            <p className="text-sm text-gray-600 dark:text-dark-textMuted">
              Verified automation deployments supplied by BharathMart&apos;s flagship OEM partner Technopac Automation.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            {CASE_STUDIES_LIST.map((study, idx) => (
              <div
                key={idx}
                className="bg-white dark:bg-dark-surface2 rounded-3xl overflow-hidden border border-gray-200 dark:border-dark-border shadow-md group"
              >
                <div className="relative aspect-video bg-slate-900">
                  <img
                    src={study.thumbnail}
                    alt={study.title}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    loading="lazy"
                  />
                  <div className="absolute inset-0 bg-black/40 flex items-center justify-center">
                    <a
                      href="https://www.youtube.com/user/Technopac100"
                      target="_blank"
                      rel="noreferrer"
                      className="w-14 h-14 rounded-full bg-red-600 hover:bg-red-500 text-white flex items-center justify-center shadow-xl transition-all scale-95 group-hover:scale-110"
                    >
                      <Play size={24} className="fill-current ml-1" />
                    </a>
                  </div>
                  <span className="absolute bottom-3 right-3 px-2 py-1 rounded bg-black/75 text-white text-xs font-mono">
                    {study.duration}
                  </span>
                </div>

                <div className="p-6">
                  <span className="text-xs font-bold text-brand-blue uppercase tracking-wider block mb-1">
                    {study.name}
                  </span>
                  <h4 className="font-bold text-base text-brand-text dark:text-dark-text mb-2">
                    {study.title}
                  </h4>
                  <a
                    href="https://www.youtube.com/user/Technopac100"
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs font-semibold text-brand-blue hover:underline flex items-center gap-1 mt-3"
                  >
                    Watch Full Tour on Technopac YouTube <ArrowRight size={14} />
                  </a>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Corporate Client Marquee Strip */}
      <section className="py-12 bg-white dark:bg-dark-surface border-t border-gray-200 dark:border-dark-border">
        <div className="max-w-7xl mx-auto px-4 text-center">
          <p className="text-xs font-bold uppercase tracking-widest text-gray-500 dark:text-gray-400 mb-6">
            Trusted By Fortune 500 & Leading FMCG Brands Worldwide
          </p>
          <div className="flex flex-wrap justify-center items-center gap-8 sm:gap-12 opacity-80">
            {TECHNOPAC_COMPANY.keyClients.map((client) => (
              <span key={client} className="font-display font-bold text-gray-800 dark:text-gray-200 text-base sm:text-lg">
                {client}
              </span>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
