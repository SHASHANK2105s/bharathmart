import { useState } from "react";
import { Link } from "react-router-dom";
import { Factory, ShieldCheck, ArrowRight, Wrench, Play, Image as ImageIcon } from "lucide-react";

const GALLERY_SCENES = [
  {
    id: "factory",
    label: "Automation Bay",
    caption: "ISO-audited precision packaging lines & robotic palletizers",
    image: "/images/backgrounds/brand-factory-showcase.jpg",
  },
  {
    id: "ecosystem",
    label: "Smart Factory & B2B",
    caption: "Robotic assembly, automated palletization & field tablet diagnostics",
    image: "/images/backgrounds/hero-ecosystem-hd.jpg",
  },
  {
    id: "services",
    label: "Field Engineering",
    caption: "Verified installation & AMC engineers across 28+ Indian states",
    image: "/images/backgrounds/services-engineering.webp",
  },
  {
    id: "hub",
    label: "Logistics Park",
    caption: "Pan-India fulfillment corridors & freight container dispatch",
    image: "/images/backgrounds/commerce-hub-india.webp",
  },
];

export default function BrandShowcase() {
  const [activeSceneIdx, setActiveSceneIdx] = useState(0);
  const [showMotionClip, setShowMotionClip] = useState(false);
  const activeScene = GALLERY_SCENES[activeSceneIdx];

  return (
    <section className="relative bg-[#0B1224] bg-gradient-to-br from-[#0B1224] via-[#131C3A] to-[#1A2952] text-white overflow-hidden rounded-3xl border border-white/10 shadow-[0_24px_64px_rgba(11,18,36,0.35)]">
      {/* Ambient architectural sweeps */}
      <div className="showcase-beam" aria-hidden="true" />
      <div className="showcase-diagonal" aria-hidden="true" />
      <div className="decor-blob w-96 h-96 bg-brand-blue/25 -top-24 -left-24" aria-hidden="true" />
      <div className="decor-blob w-80 h-80 bg-brand-purple/25 -bottom-24 -right-24" aria-hidden="true" />

      <div className="relative z-10 max-w-7xl mx-auto px-5 sm:px-8 lg:px-10 py-12 sm:py-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
          {/* Left narrative column */}
          <div className="lg:col-span-6 space-y-5">
            <div className="inline-flex items-center gap-2 bg-white/10 border border-white/20 backdrop-blur-md px-3.5 py-1 rounded-full text-[11px] font-bold tracking-[0.16em] uppercase text-brand-yellow">
              <ShieldCheck size={14} />
              <span>Unified Industrial &amp; Retail Network</span>
            </div>

            <h2 className="font-display font-extrabold text-3xl sm:text-4xl lg:text-[2.75rem] tracking-tight leading-[1.08] uppercase text-white">
              REAL FACTORIES.{" "}
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#FF9933] via-[#FFC93C] to-[#22C55E]">
                REAL SUPPLIERS.
              </span>{" "}
              ONE MARKETPLACE.
            </h2>

            <p className="text-sm sm:text-base text-slate-200 leading-relaxed">
              Source directly from ISO-audited OEM machinery makers, GST-verified B2B wholesalers, and retail storefronts — backed by pan-India installation engineers and milestone-protected payments.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                to="/suppliers"
                className="btn-blue text-xs sm:text-sm py-3 px-5 shadow-lg"
              >
                <Factory size={16} />
                <span>Explore Verified Suppliers</span>
                <ArrowRight size={15} />
              </Link>
              <Link
                to="/services"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-xs sm:text-sm font-semibold text-white backdrop-blur-md transition"
              >
                <Wrench size={15} className="text-[#FFC93C]" />
                <span>Book Service Engineers</span>
              </Link>
            </div>
          </div>

          {/* Right visual film & factory showcase column */}
          <div className="lg:col-span-6 space-y-3">
            <div className="relative rounded-2xl overflow-hidden border border-white/20 ring-1 ring-white/10 shadow-[0_20px_50px_rgba(0,0,0,0.45)] aspect-[16/9] bg-[#080F20]">
              {showMotionClip ? (
                <video
                  autoPlay
                  muted
                  loop
                  playsInline
                  poster="/images/backgrounds/brand-factory-showcase.jpg"
                  className="w-full h-full object-cover"
                >
                  <source src="/videos/hero-bg.mp4" type="video/mp4" />
                </video>
              ) : (
                <img
                  src={activeScene.image}
                  alt={activeScene.label}
                  className="w-full h-full object-cover transition-all duration-500"
                />
              )}
              <div
                className="absolute inset-0 bg-gradient-to-t from-[#080F20]/85 via-transparent to-[#080F20]/25 pointer-events-none"
                aria-hidden="true"
              />

              {/* Top toggle between Flow film and Industrial Photography */}
              <div className="absolute top-3 right-3 flex items-center gap-1.5 bg-slate-950/75 backdrop-blur-md border border-white/20 rounded-full p-1 text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => setShowMotionClip(true)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full transition ${
                    showMotionClip ? "bg-[#F97316] text-white" : "text-slate-300 hover:text-white"
                  }`}
                >
                  <Play size={11} />
                  <span>Showcase Film</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowMotionClip(false)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full transition ${
                    !showMotionClip ? "bg-brand-blue text-white" : "text-slate-300 hover:text-white"
                  }`}
                >
                  <ImageIcon size={11} />
                  <span>Facility Photos</span>
                </button>
              </div>

              {/* Bottom caption strip */}
              <div className="absolute bottom-3 left-3.5 right-3.5 flex items-end justify-between gap-2">
                <div>
                  <span className="inline-block px-2 py-0.5 rounded bg-[#FF9933]/90 text-slate-950 font-bold text-[10px] uppercase tracking-wider mb-1">
                    {showMotionClip ? "Made in India Commerce Reel" : activeScene.label}
                  </span>
                  <p className="text-xs sm:text-sm font-medium text-white drop-shadow">
                    {showMotionClip
                      ? "From Indian artisan exports & industrial CNC hubs to automated fulfillment"
                      : activeScene.caption}
                  </p>
                </div>
              </div>
            </div>

            {/* Thumbnail strip to preview industrial scenes */}
            <div className="grid grid-cols-4 gap-2.5">
              {GALLERY_SCENES.map((scene, idx) => {
                const isSelected = !showMotionClip && idx === activeSceneIdx;
                return (
                  <button
                    key={scene.id}
                    type="button"
                    onClick={() => {
                      setShowMotionClip(false);
                      setActiveSceneIdx(idx);
                    }}
                    className={`group relative rounded-xl overflow-hidden border transition text-left ${
                      isSelected
                        ? "border-[#FF9933] ring-2 ring-[#FF9933]/40"
                        : "border-white/20 hover:border-white/50"
                    }`}
                  >
                    <div className="aspect-[16/10] bg-slate-900">
                      <img
                        src={scene.image}
                        alt={scene.label}
                        loading="lazy"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    </div>
                    <div className="bg-slate-950/85 px-2 py-1 text-[10px] font-semibold text-white truncate">
                      {scene.label}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Bottom 4 Trust Stat Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mt-10">
          {[
            { value: "320+ Machines", label: "Precision Industrial SKUs & Spares" },
            { value: "KYB + GST", label: "Verified Manufacturers & Wholesalers" },
            { value: "28+ States", label: "Field Service & Installation Coverage" },
            { value: "100% Tracked", label: "Escrow Orders, RFQs & Work Orders" },
          ].map((stat) => (
            <div
              key={stat.value}
              className="rounded-2xl bg-white/10 backdrop-blur-md border border-white/15 px-4 py-3.5"
            >
              <div className="font-display font-bold text-lg sm:text-xl text-white">
                {stat.value}
              </div>
              <div className="text-xs text-slate-300 mt-0.5">{stat.label}</div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
