import { useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, ArrowRight, Cog, Cpu, ShieldCheck, Wrench, Factory, FileText, PhoneCall, Layers, Sparkles } from "lucide-react";
import { TURNKEY_SOLUTIONS_LIST, TECHNOPAC_COMPANY } from "../data/technopacCompany";
import TurnkeyLineEstimator from "../components/TurnkeyLineEstimator";
import { ManufacturingBackground } from "../components/backgrounds/MarketplaceBackgrounds";
import { useSeo } from "../utils/useSeo";

export default function TurnkeySolutions() {
  useSeo({
    title: "Turnkey Plant Solutions & Line Engineering",
    description: "End-to-end packaging and processing turnkey project planning, layout simulation, FAT staging, and installation via BharathMart.",
    canonical: "/turnkey-solutions",
  });
  const [activeSolution, setActiveSolution] = useState(TURNKEY_SOLUTIONS_LIST[0]);
  const [selectedIndustry, setSelectedIndustry] = useState<string>("All");

  const filteredSolutions = selectedIndustry === "All"
    ? TURNKEY_SOLUTIONS_LIST
    : TURNKEY_SOLUTIONS_LIST.filter(s => s.industry.toLowerCase().includes(selectedIndustry.toLowerCase()));

  const turnkeyProcessSteps = [
    {
      step: "01",
      title: "Process Engineering & Feasibility",
      desc: "Comprehensive plant site survey, product rheology testing, target throughput calculation, and ROI feasibility analysis.",
      icon: FileText,
    },
    {
      step: "02",
      title: "3D Digital Twinning & Line Balancing",
      desc: "Full 3D CAD modeling of factory layout, OEE line balancing, piping & instrumentation diagram (P&ID), and operator ergonomic flow.",
      icon: Cpu,
    },
    {
      step: "03",
      title: "Precision In-House Manufacturing",
      desc: "50,000 sq ft Coimbatore manufacturing plant execution using CNC laser cutting, CNC press brakes, TIG/MIG orbital welding, and precision assembly.",
      icon: Factory,
    },
    {
      step: "04",
      title: "Factory Acceptance Test (FAT)",
      desc: "Complete pre-dispatch dry-run and full-speed live product trials witnessed by client engineering team prior to shipment.",
      icon: ShieldCheck,
    },
    {
      step: "05",
      title: "Site Erection & Commissioning",
      desc: "Experienced Technopac automation engineers manage mechanical installation, electrical wiring, PLC/SCADA integration, and Site Acceptance Test (SAT).",
      icon: Wrench,
    },
    {
      step: "06",
      title: "Training & 24/7 Global Tele-Support",
      desc: "Comprehensive hands-on training for plant technicians, complete bilingual SOP manuals, spare parts inventory kit, and IoT remote diagnostics.",
      icon: Cog,
    },
  ];

  return (
    <div className="w-full min-w-full">
      {/* Hero Banner */}
      <section className="relative overflow-hidden bg-[#0A1628] text-white py-16 md:py-24 px-4 sm:px-6 lg:px-8">
        <ManufacturingBackground priority="high" overlay="navy" />
        <div className="max-w-7xl mx-auto relative z-10 text-center md:text-left">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/10 backdrop-blur-md border border-white/20 text-blue-200 text-xs sm:text-sm font-medium mb-4">
            <Sparkles size={16} className="text-yellow-400" />
            <span>Turnkey Project Execution by Technopac</span>
          </div>
          <h1 className="font-display font-extrabold text-3xl sm:text-4xl md:text-6xl tracking-tight text-white mb-6">
            End-to-End Industrial <br />
            <span className="bg-gradient-to-r from-blue-400 via-indigo-200 to-white bg-clip-text text-transparent">
              Turnkey Automation Plants
            </span>
          </h1>
          <p className="text-gray-300 text-base sm:text-lg max-w-3xl leading-relaxed mb-8">
            From raw ingredient intake and precision processing to high-speed primary pouch packaging, carton boxing, and robotic palletizing — we design, manufacture, and commission fully integrated automated lines tailored to your production goals.
          </p>

          <div className="flex flex-wrap items-center gap-4 justify-center md:justify-start">
            <Link
              to="/post-requirement"
              className="px-6 py-3.5 rounded-xl font-semibold bg-blue-600 hover:bg-blue-500 text-white shadow-lg hover:shadow-blue-500/30 transition-all flex items-center gap-2"
            >
              Request Turnkey Proposal <ArrowRight size={18} />
            </Link>
            <a
              href={`tel:${TECHNOPAC_COMPANY.contact.phonePrimary}`}
              className="px-6 py-3.5 rounded-xl font-semibold bg-white/10 hover:bg-white/20 backdrop-blur-md border border-white/20 text-white transition-all flex items-center gap-2"
            >
              <PhoneCall size={18} /> Speak with Project Engineer
            </a>
          </div>

          {/* Quick Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-12 pt-8 border-t border-white/10">
            <div>
              <div className="font-display font-bold text-2xl sm:text-3xl text-white">500+</div>
              <div className="text-xs sm:text-sm text-gray-300">Turnkey Lines Commissioned</div>
            </div>
            <div>
              <div className="font-display font-bold text-2xl sm:text-3xl text-blue-400">25+ Years</div>
              <div className="text-xs sm:text-sm text-gray-300">Engineering Heritage</div>
            </div>
            <div>
              <div className="font-display font-bold text-2xl sm:text-3xl text-yellow-400">10+ Countries</div>
              <div className="text-xs sm:text-sm text-gray-300">Global Export Footprint</div>
            </div>
            <div>
              <div className="font-display font-bold text-2xl sm:text-3xl text-emerald-400">100% In-House</div>
              <div className="text-xs sm:text-sm text-gray-300">Coimbatore Manufacturing</div>
            </div>
          </div>
        </div>
      </section>

      {/* Interactive Turnkey Plant Sizing Engine */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 -mt-8 mb-16 relative z-20">
        <TurnkeyLineEstimator />
      </section>

      {/* Featured Turnkey Plants Showcase */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="text-center max-w-3xl mx-auto mb-12">
          <h2 className="font-display font-bold text-2xl sm:text-4xl text-brand-text dark:text-dark-text mb-4">
            Featured Turnkey Solutions by Industry
          </h2>
          <p className="text-gray-600 dark:text-dark-textMuted text-sm sm:text-base">
            Each turnkey line is custom engineered to maximize overall equipment effectiveness (OEE), eliminate manual product touchpoints, and comply with international hygienic standards.
          </p>

          {/* Industry Filter Pills */}
          <div className="flex flex-wrap justify-center gap-2 mt-6">
            {["All", "Food & Spices", "Pharmaceuticals", "Chemicals & Agro", "Agro Commodities"].map((ind) => (
              <button
                key={ind}
                onClick={() => setSelectedIndustry(ind)}
                className={`px-4 py-2 rounded-full text-xs sm:text-sm font-semibold transition-all ${
                  selectedIndustry === ind
                    ? "bg-brand-blue text-white shadow-md"
                    : "bg-gray-100 dark:bg-dark-surface2 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-dark-border"
                }`}
              >
                {ind}
              </button>
            ))}
          </div>
        </div>

        {/* Detailed Solutions Grid / Selector */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
          {/* Solution Selector List */}
          <div className="space-y-4">
            {filteredSolutions.map((sol) => {
              const isSelected = activeSolution.id === sol.id;
              return (
                <div
                  key={sol.id}
                  onClick={() => setActiveSolution(sol)}
                  className={`cursor-pointer p-5 rounded-2xl border transition-all duration-200 ${
                    isSelected
                      ? "bg-white dark:bg-dark-surface border-brand-blue ring-2 ring-brand-blue/30 shadow-lg"
                      : "bg-white/60 dark:bg-dark-surface/60 border-gray-200 dark:border-dark-border hover:bg-white dark:hover:bg-dark-surface"
                  }`}
                >
                  <div className="text-xs font-bold uppercase tracking-wider text-brand-blue mb-1">
                    {sol.industry}
                  </div>
                  <h3 className="font-display font-bold text-base sm:text-lg text-brand-text dark:text-dark-text mb-2">
                    {sol.title}
                  </h3>
                  <p className="text-xs text-gray-500 dark:text-dark-textMuted line-clamp-2">
                    {sol.subtitle}
                  </p>
                  <div className="mt-3 flex items-center justify-between text-xs font-semibold text-brand-blue">
                    <span>Target: {sol.targetOutput}</span>
                    <ArrowRight size={14} className={isSelected ? "translate-x-1 transition-transform" : ""} />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Active Solution Deep Dive Card */}
          <div className="lg:col-span-2 bg-white dark:bg-dark-surface rounded-3xl p-6 sm:p-8 border border-gray-200 dark:border-dark-border shadow-xl">
            <div className="relative rounded-2xl overflow-hidden h-64 sm:h-80 mb-6 bg-slate-900">
              <img
                src={activeSolution.imageUrl}
                alt={activeSolution.title}
                className="w-full h-full object-cover opacity-90 hover:scale-105 transition-transform duration-500"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent flex flex-col justify-end p-6 text-white">
                <span className="text-xs font-bold uppercase tracking-widest text-blue-300 mb-1">
                  {activeSolution.industry} Turnkey Plant
                </span>
                <h3 className="font-display font-bold text-xl sm:text-2xl">{activeSolution.title}</h3>
                <p className="text-xs sm:text-sm text-gray-300 mt-1">{activeSolution.subtitle}</p>
              </div>
            </div>

            <p className="text-sm sm:text-base text-gray-700 dark:text-gray-300 leading-relaxed mb-6">
              {activeSolution.description}
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 mb-8">
              <div>
                <h4 className="font-bold text-sm text-brand-text dark:text-dark-text uppercase tracking-wider mb-3 flex items-center gap-2">
                  <Layers size={16} className="text-brand-blue" /> Integrated Line Machinery
                </h4>
                <ul className="space-y-2">
                  {activeSolution.lineComponents.map((comp, idx) => (
                    <li key={idx} className="flex items-start gap-2 text-xs sm:text-sm text-gray-600 dark:text-dark-textMuted">
                      <CheckCircle2 size={16} className="text-emerald-500 shrink-0 mt-0.5" />
                      <span>{comp}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="space-y-6">
                <div>
                  <h4 className="font-bold text-sm text-brand-text dark:text-dark-text uppercase tracking-wider mb-2">
                    Production Capacity / Output
                  </h4>
                  <div className="p-3.5 rounded-xl bg-blue-50 dark:bg-dark-surface2 border border-blue-100 dark:border-dark-border text-xs sm:text-sm font-semibold text-brand-blue dark:text-blue-400">
                    {activeSolution.targetOutput}
                  </div>
                </div>

                <div>
                  <h4 className="font-bold text-sm text-brand-text dark:text-dark-text uppercase tracking-wider mb-2">
                    Standards & Regulatory Compliance
                  </h4>
                  <div className="flex flex-wrap gap-2">
                    {activeSolution.compliance.map((std, i) => (
                      <span
                        key={i}
                        className="px-3 py-1 rounded-full text-xs font-semibold bg-gray-100 dark:bg-dark-surface2 text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-dark-border"
                      >
                        {std}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="pt-6 border-t border-gray-100 dark:border-dark-border flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="text-xs text-gray-500 dark:text-dark-textMuted text-center sm:text-left">
                Need a line layout drawing or customized capacity? Our engineering team provides detailed 3D CAD plans.
              </div>
              <Link
                to="/post-requirement"
                className="w-full sm:w-auto px-6 py-3 rounded-xl font-semibold bg-brand-blue hover:bg-blue-700 text-white shadow-md text-sm text-center shrink-0"
              >
                Request Custom Line Proposal
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* The 6-Step Turnkey Lifecycle */}
      <section className="bg-gray-50 dark:bg-dark-surface py-16 px-4 sm:px-6 lg:px-8 border-y border-gray-200 dark:border-dark-border">
        <div className="max-w-7xl mx-auto">
          <div className="text-center max-w-3xl mx-auto mb-14">
            <span className="text-xs font-bold uppercase tracking-widest text-brand-blue">
              The Technopac Engineering Method
            </span>
            <h2 className="font-display font-bold text-2xl sm:text-4xl text-brand-text dark:text-dark-text mt-2 mb-4">
              From Concept to Commissioning
            </h2>
            <p className="text-gray-600 dark:text-dark-textMuted text-sm sm:text-base">
              Over 25 years of refining turnkey execution gives our clients absolute certainty in delivery timelines, operational safety, and production yields.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {turnkeyProcessSteps.map((step) => (
              <div
                key={step.step}
                className="bg-white dark:bg-dark-surface2 p-6 rounded-2xl border border-gray-200 dark:border-dark-border shadow-sm hover:shadow-md transition-shadow relative overflow-hidden"
              >
                <div className="text-4xl font-extrabold font-display text-gray-100 dark:text-dark-border absolute right-4 top-4 select-none pointer-events-none">
                  {step.step}
                </div>
                <div className="w-12 h-12 rounded-xl bg-blue-50 dark:bg-blue-900/40 text-brand-blue dark:text-blue-400 flex items-center justify-center mb-4">
                  <step.icon size={22} />
                </div>
                <h3 className="font-display font-bold text-lg text-brand-text dark:text-dark-text mb-2">
                  {step.title}
                </h3>
                <p className="text-xs sm:text-sm text-gray-600 dark:text-dark-textMuted leading-relaxed">
                  {step.desc}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Call to action */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 text-center">
        <div className="bg-gradient-to-r from-brand-blue to-indigo-900 rounded-3xl p-8 sm:p-12 text-white shadow-xl">
          <h2 className="font-display font-extrabold text-2xl sm:text-4xl mb-4">
            Plan Your Turnkey Plant with Technopac Engineers
          </h2>
          <p className="text-blue-100 max-w-2xl mx-auto text-sm sm:text-base mb-8">
            Send us your product samples, pouch dimensions, and required speed. We will return a complete 3D layout simulation and commercial proposal within 48 hours.
          </p>
          <div className="flex flex-wrap justify-center gap-4">
            <Link
              to="/post-requirement"
              className="px-8 py-3.5 rounded-xl font-bold bg-white text-brand-blue hover:bg-gray-100 shadow-md transition-all"
            >
              Submit Project Specifications
            </Link>
            <Link
              to="/contact"
              className="px-8 py-3.5 rounded-xl font-bold bg-white/10 hover:bg-white/20 backdrop-blur-md border border-white/20 text-white transition-all"
            >
              Contact Coimbatore Head Office
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
