import { useState } from "react";
import { Link } from "react-router-dom";
import {
  CheckCircle2,
  ArrowRight,
  Factory,
  Sparkles,
  PhoneCall,
  ShieldCheck,
  Cog,
  Cpu,
  Layers,
  Wrench,
  Zap,
  Building,
  Wind,
  Gauge,
  Package,
  FileCheck,
  Compass,
  Check
} from "lucide-react";
import {
  INDUSTRY_SECTORS,
  TECHNOPAC_COMPANY,
  ENGINEERING_CAPABILITIES,
  TURNKEY_MEGA_PROJECTS,
  PROJECT_EXECUTION_LIFECYCLE,
  EngineeringCapability
} from "../data/technopacCompany";
import { IndustrialBackground } from "../components/backgrounds/MarketplaceBackgrounds";
import { useSeo } from "../utils/useSeo";

const iconMap: Record<string, any> = {
  process: Cog,
  mechanical: Wrench,
  electrical: Zap,
  automation: Cpu,
  civil: Building,
  hvac: Wind,
  utility: Gauge,
  packaging: Package,
  compliance: FileCheck
};

export default function Industries() {
  useSeo({
    title: "Industries Served & Commercial Sectors",
    description: "Explore food processing, pharma, chemicals, agro commodities, and heavy manufacturing supply chains on BharathMart.",
    canonical: "/industries",
  });
  const [selectedIndustry, setSelectedIndustry] = useState(INDUSTRY_SECTORS[0]);
  const [selectedServiceId, setSelectedServiceId] = useState<string>("process");
  const [selectedMegaProjectId, setSelectedMegaProjectId] = useState<"food" | "pharma" | "chemical">("food");

  const activeService: EngineeringCapability =
    ENGINEERING_CAPABILITIES.find((s) => s.id === selectedServiceId) || ENGINEERING_CAPABILITIES[0];

  const activeMegaProject = TURNKEY_MEGA_PROJECTS[selectedMegaProjectId];

  return (
    <div className="w-full min-w-full">
      {/* Hero Banner matching Technopac /industry-we-serve */}
      <section className="relative overflow-hidden bg-[#0F172A] text-white py-16 md:py-24 px-4 sm:px-6 lg:px-8">
        <IndustrialBackground priority="high" overlay="navy" />
        <div className="max-w-7xl mx-auto relative z-10 text-center md:text-left">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-cyan-500/20 backdrop-blur-md border border-cyan-500/40 text-cyan-300 text-xs sm:text-sm font-medium mb-4">
            <Sparkles size={16} className="text-cyan-400" />
            <span>Comprehensive Engineering Solutions • 25+ Years Experience</span>
          </div>
          <h1 className="font-display font-extrabold text-3xl sm:text-4xl md:text-6xl tracking-tight text-white mb-6">
            Our Engineering Services & <br />
            <span className="bg-gradient-to-r from-blue-400 via-cyan-200 to-white bg-clip-text text-transparent">
              Turnkey Industrial Solutions
            </span>
          </h1>
          <p className="text-gray-300 text-base sm:text-lg max-w-4xl leading-relaxed mb-8">
            At Technopac Solutions, we provide end-to-end engineering, design, and turnkey project services for process-driven industries. From initial concept and 3D plant layout to final commissioning and 21 CFR compliance, we deliver excellence at every stage.
          </p>

          <div className="flex flex-wrap items-center gap-4 justify-center md:justify-start">
            <Link
              to="/post-requirement"
              className="px-6 py-3.5 rounded-xl font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 shadow-lg hover:shadow-cyan-500/30 transition-all flex items-center gap-2 font-bold"
            >
              Get Engineering Assessment <ArrowRight size={18} />
            </Link>
            <Link
              to="/turnkey-solutions"
              className="px-6 py-3.5 rounded-xl font-semibold bg-white/10 hover:bg-white/20 backdrop-blur-md border border-white/20 text-white transition-all flex items-center gap-2"
            >
              <Factory size={18} /> View Turnkey Plants
            </Link>
          </div>
        </div>
      </section>

      {/* 9 Core Engineering Disciplines - Interactive Navigator (Technopac Parity) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="text-center max-w-3xl mx-auto mb-12">
          <span className="text-xs font-bold uppercase tracking-widest text-brand-blue">
            Multi-Disciplinary Engineering Capabilities
          </span>
          <h2 className="font-display font-bold text-2xl sm:text-4xl text-brand-text dark:text-dark-text mt-2 mb-4">
            Comprehensive Industrial Engineering Disciplines
          </h2>
          <p className="text-sm text-gray-600 dark:text-dark-textMuted">
            Select a specialized engineering domain below to inspect our deliverable blueprints, technical applications, and operational ROI benefits.
          </p>
        </div>

        {/* Discipline Navigation Pills */}
        <div className="flex flex-wrap gap-2 justify-center mb-10">
          {ENGINEERING_CAPABILITIES.map((cap) => {
            const Icon = iconMap[cap.id] || Cog;
            const isSelected = selectedServiceId === cap.id;
            return (
              <button
                key={cap.id}
                onClick={() => setSelectedServiceId(cap.id)}
                className={`px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-semibold flex items-center gap-2 transition-all ${
                  isSelected
                    ? "bg-brand-blue text-white shadow-lg shadow-brand-blue/30 scale-102"
                    : "bg-gray-100 dark:bg-dark-surface2 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-dark-surface"
                }`}
              >
                <Icon size={16} />
                <span>{cap.title}</span>
              </button>
            );
          })}
        </div>

        {/* Selected Discipline Deep-Dive Card */}
        <div className="bg-white dark:bg-dark-surface rounded-3xl p-6 sm:p-10 border border-gray-200 dark:border-dark-border shadow-xl">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center mb-8">
            <div className="lg:col-span-7">
              <span className="text-xs font-bold uppercase tracking-widest text-brand-blue">
                Engineering Discipline Spotlight
              </span>
              <h3 className="font-display font-bold text-2xl sm:text-3xl text-brand-text dark:text-dark-text mt-1 mb-4">
                {activeService.title}
              </h3>
              <p className="text-sm sm:text-base text-gray-700 dark:text-gray-300 leading-relaxed mb-6">
                {activeService.description}
              </p>

              {/* Key Benefits Badges */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {activeService.benefits.map((b, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 flex items-center gap-2.5"
                  >
                    <CheckCircle2 size={16} className="text-emerald-500 shrink-0" />
                    <span className="text-xs font-semibold text-emerald-900 dark:text-emerald-200">{b}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="relative rounded-2xl overflow-hidden aspect-[4/3] bg-slate-900 shadow-md">
                <img
                  src={activeService.image}
                  alt={activeService.title}
                  className="w-full h-full object-cover"
                  loading="lazy"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 pt-8 border-t border-gray-100 dark:border-dark-border">
            {/* Applications */}
            <div className="bg-gray-50 dark:bg-dark-surface2 p-6 rounded-2xl border border-gray-100 dark:border-dark-border">
              <h4 className="font-display font-bold text-sm sm:text-base text-brand-text dark:text-dark-text mb-4 flex items-center gap-2">
                <Compass size={18} className="text-brand-blue" /> Typical Industrial Applications
              </h4>
              <ul className="space-y-2.5">
                {activeService.applications.map((app, idx) => (
                  <li key={idx} className="flex items-start gap-2.5 text-xs sm:text-sm text-gray-600 dark:text-dark-textMuted">
                    <Check size={14} className="text-brand-blue shrink-0 mt-0.5" />
                    <span>{app}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Deliverables */}
            <div className="bg-blue-50/50 dark:bg-dark-surface2 p-6 rounded-2xl border border-blue-100 dark:border-dark-border">
              <h4 className="font-display font-bold text-sm sm:text-base text-brand-text dark:text-dark-text mb-4 flex items-center gap-2">
                <FileCheck size={18} className="text-brand-blue" /> Engineering Deliverables
              </h4>
              <ul className="space-y-2.5">
                {activeService.deliverables.map((del, idx) => (
                  <li key={idx} className="flex items-start gap-2.5 text-xs sm:text-sm text-gray-600 dark:text-dark-textMuted">
                    <CheckCircle2 size={14} className="text-emerald-500 shrink-0 mt-0.5" />
                    <span>{del}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* Turnkey Mega-Projects Section (Food, Pharma, Chemical) */}
      <section className="bg-gray-50 dark:bg-dark-surface py-16 px-4 sm:px-6 lg:px-8 border-t border-gray-200 dark:border-dark-border">
        <div className="max-w-7xl mx-auto">
          <div className="text-center max-w-3xl mx-auto mb-12">
            <span className="text-xs font-bold uppercase tracking-widest text-brand-blue">
              Industrial Turnkey Execution
            </span>
            <h2 className="font-display font-bold text-2xl sm:text-4xl text-brand-text dark:text-dark-text mt-2 mb-4">
              Sector Mega-Projects & Greenfield Plants
            </h2>
            <p className="text-sm text-gray-600 dark:text-dark-textMuted">
              Complete turnkey design, fabrication, and commissioning for major industrial sectors.
            </p>
          </div>

          {/* Mega-Project Selector Buttons */}
          <div className="flex justify-center gap-3 mb-10">
            {(["food", "pharma", "chemical"] as const).map((key) => {
              const item = TURNKEY_MEGA_PROJECTS[key];
              const isSelected = selectedMegaProjectId === key;
              return (
                <button
                  key={key}
                  onClick={() => setSelectedMegaProjectId(key)}
                  className={`px-5 py-3 rounded-2xl font-bold text-xs sm:text-sm transition-all ${
                    isSelected
                      ? "bg-slate-900 text-white shadow-xl ring-2 ring-brand-blue dark:bg-white dark:text-slate-900"
                      : "bg-white dark:bg-dark-surface2 text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-dark-border hover:bg-gray-100"
                  }`}
                >
                  {item.title}
                </button>
              );
            })}
          </div>

          {/* Selected Mega-Project Display */}
          <div className="bg-white dark:bg-dark-surface2 rounded-3xl overflow-hidden border border-gray-200 dark:border-dark-border shadow-xl grid grid-cols-1 lg:grid-cols-12">
            <div className="lg:col-span-5 relative min-h-[300px]">
              <img
                src={activeMegaProject.image}
                alt={activeMegaProject.title}
                className="w-full h-full object-cover"
                loading="lazy"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent flex items-end p-6 text-white">
                <div>
                  <span className="text-xs font-bold uppercase tracking-wider text-cyan-300">
                    Turnkey Engineering Excellence
                  </span>
                  <h4 className="font-display font-bold text-xl">{activeMegaProject.title}</h4>
                </div>
              </div>
            </div>

            <div className="lg:col-span-7 p-6 sm:p-10 flex flex-col justify-between">
              <div>
                <h3 className="font-display font-bold text-xl sm:text-2xl text-brand-text dark:text-dark-text mb-3">
                  {activeMegaProject.title}
                </h3>
                <p className="text-sm text-gray-700 dark:text-gray-300 leading-relaxed mb-6">
                  {activeMegaProject.description}
                </p>

                <h4 className="text-xs font-bold uppercase tracking-wider text-brand-blue mb-3">
                  Turnkey Plant Engineering Modules:
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-6">
                  {activeMegaProject.capabilities.map((cap, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded-xl bg-gray-50 dark:bg-dark-surface border border-gray-100 dark:border-dark-border flex items-center gap-2 text-xs font-semibold text-gray-800 dark:text-gray-200"
                    >
                      <CheckCircle2 size={15} className="text-brand-blue shrink-0" />
                      <span>{cap}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-4 border-t border-gray-100 dark:border-dark-border flex items-center gap-4">
                <Link
                  to="/post-requirement"
                  className="px-6 py-3 rounded-xl font-bold text-xs sm:text-sm bg-brand-blue hover:bg-blue-700 text-white shadow-md transition-all flex items-center gap-2"
                >
                  Consult Mega-Project Team <ArrowRight size={16} />
                </Link>
                <Link
                  to="/turnkey-solutions"
                  className="text-xs font-semibold text-gray-600 dark:text-gray-300 hover:text-brand-blue"
                >
                  Explore Standard Turnkey Lines →
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 6-Step Project Execution Lifecycle (Technopac OW) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="text-center max-w-3xl mx-auto mb-12">
          <span className="text-xs font-bold uppercase tracking-widest text-brand-blue">
            Turnkey Delivery Framework
          </span>
          <h2 className="font-display font-bold text-2xl sm:text-4xl text-brand-text dark:text-dark-text mt-2 mb-4">
            Our 6-Step Project Execution Lifecycle
          </h2>
          <p className="text-sm text-gray-600 dark:text-dark-textMuted">
            From initial consultation to final commissioning and ongoing post-warranty support, our structured engineering process ensures predictable milestones and zero downtime.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4">
          {PROJECT_EXECUTION_LIFECYCLE.map((step) => (
            <div
              key={step.step}
              className="bg-white dark:bg-dark-surface rounded-2xl p-5 border border-gray-200 dark:border-dark-border shadow-sm flex flex-col justify-between"
            >
              <div>
                <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-900/40 text-brand-blue font-bold text-sm flex items-center justify-center mb-3">
                  0{step.step}
                </div>
                <h4 className="font-display font-bold text-sm text-brand-text dark:text-dark-text mb-2">
                  {step.title}
                </h4>
                <p className="text-xs text-gray-600 dark:text-dark-textMuted leading-relaxed">
                  {step.description}
                </p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Industries Selector & Detail Grid */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 border-t border-gray-200 dark:border-dark-border">
        <div className="text-center max-w-3xl mx-auto mb-12">
          <span className="text-xs font-bold uppercase tracking-widest text-brand-blue">
            Industry Sector Explorer
          </span>
          <h2 className="font-display font-bold text-2xl sm:text-4xl text-brand-text dark:text-dark-text mt-2 mb-4">
            Packaging Solutions by Sector
          </h2>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Navigation Sidebar */}
          <div className="lg:col-span-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 px-3 mb-2">
              Select Industry Sector
            </h3>
            {INDUSTRY_SECTORS.map((ind) => {
              const isSelected = selectedIndustry.id === ind.id;
              return (
                <button
                  key={ind.id}
                  onClick={() => setSelectedIndustry(ind)}
                  className={`w-full text-left p-4 rounded-2xl border transition-all duration-200 flex items-center justify-between ${
                    isSelected
                      ? "bg-white dark:bg-dark-surface border-brand-blue ring-2 ring-brand-blue/30 shadow-lg text-brand-blue dark:text-blue-400"
                      : "bg-gray-50 dark:bg-dark-surface2 border-gray-200 dark:border-dark-border text-gray-700 dark:text-gray-300 hover:bg-white dark:hover:bg-dark-surface"
                  }`}
                >
                  <div>
                    <div className="font-display font-bold text-sm sm:text-base">{ind.name}</div>
                    <div className="text-xs text-gray-500 dark:text-dark-textMuted line-clamp-1 mt-0.5">
                      {ind.subtitle}
                    </div>
                  </div>
                  <ArrowRight size={16} className={`shrink-0 ml-2 ${isSelected ? "text-brand-blue" : "text-gray-400"}`} />
                </button>
              );
            })}
          </div>

          {/* Active Industry Deep Dive Panel */}
          <div className="lg:col-span-8 bg-white dark:bg-dark-surface rounded-3xl p-6 sm:p-10 border border-gray-200 dark:border-dark-border shadow-xl">
            <div className="relative rounded-2xl overflow-hidden h-64 sm:h-80 mb-8 bg-slate-900">
              <img
                src={selectedIndustry.imageUrl}
                alt={selectedIndustry.name}
                className="w-full h-full object-cover opacity-90"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent flex flex-col justify-end p-6 sm:p-8 text-white">
                <span className="text-xs font-bold uppercase tracking-widest text-blue-300 mb-1">
                  Sector Specialization
                </span>
                <h2 className="font-display font-bold text-2xl sm:text-3xl">{selectedIndustry.name}</h2>
                <p className="text-sm text-gray-300 mt-1">{selectedIndustry.subtitle}</p>
              </div>
            </div>

            <div className="mb-8">
              <h3 className="font-display font-bold text-xl text-brand-text dark:text-dark-text mb-3">
                Overview & Engineering Approach
              </h3>
              <p className="text-sm sm:text-base text-gray-700 dark:text-gray-300 leading-relaxed">
                {selectedIndustry.description}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-8 mb-8">
              {/* Critical Challenges Solved */}
              <div className="bg-gray-50 dark:bg-dark-surface2 p-6 rounded-2xl border border-gray-100 dark:border-dark-border">
                <h4 className="font-display font-bold text-base text-brand-text dark:text-dark-text mb-4 flex items-center gap-2">
                  <ShieldCheck size={18} className="text-emerald-500" /> Key Operational Challenges Solved
                </h4>
                <ul className="space-y-3">
                  {selectedIndustry.keyChallengesSolved.map((item, idx) => (
                    <li key={idx} className="flex items-start gap-2.5 text-xs sm:text-sm text-gray-600 dark:text-dark-textMuted">
                      <CheckCircle2 size={16} className="text-emerald-500 shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Recommended Machinery */}
              <div className="bg-blue-50/50 dark:bg-dark-surface2 p-6 rounded-2xl border border-blue-100 dark:border-dark-border">
                <h4 className="font-display font-bold text-base text-brand-text dark:text-dark-text mb-4 flex items-center gap-2">
                  <Cog size={18} className="text-brand-blue" /> Recommended Technopac Machinery
                </h4>
                <div className="flex flex-wrap gap-2">
                  {selectedIndustry.recommendedMachinery.map((mach, idx) => (
                    <span
                      key={idx}
                      className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-white dark:bg-dark-surface text-brand-blue dark:text-blue-300 border border-blue-200 dark:border-dark-border shadow-xs"
                    >
                      {mach}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="pt-6 border-t border-gray-100 dark:border-dark-border flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="text-xs text-gray-500 dark:text-dark-textMuted text-center sm:text-left">
                Speak directly with our senior industry application engineers in Coimbatore.
              </div>
              <div className="flex gap-3 w-full sm:w-auto">
                <Link
                  to="/post-requirement"
                  className="flex-1 sm:flex-none px-6 py-3 rounded-xl font-semibold bg-brand-blue hover:bg-blue-700 text-white shadow-md text-sm text-center"
                >
                  Request {selectedIndustry.name} Quote
                </Link>
                <a
                  href={`tel:${TECHNOPAC_COMPANY.contact.phonePrimary}`}
                  className="px-4 py-3 rounded-xl font-semibold bg-gray-100 dark:bg-dark-surface2 text-gray-700 dark:text-gray-300 hover:bg-gray-200 text-sm flex items-center gap-2"
                >
                  <PhoneCall size={16} /> Call
                </a>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Enterprise Trust Strip */}
      <section className="bg-gray-50 dark:bg-dark-surface py-12 px-4 border-t border-gray-200 dark:border-dark-border">
        <div className="max-w-7xl mx-auto text-center">
          <p className="text-xs font-bold uppercase tracking-widest text-gray-500 dark:text-gray-400 mb-6">
            Trusted by Leaders Across These Industries Worldwide
          </p>
          <div className="flex flex-wrap justify-center items-center gap-6 sm:gap-10 opacity-75">
            {TECHNOPAC_COMPANY.keyClients.map((client) => (
              <span key={client} className="font-display font-bold text-gray-700 dark:text-gray-300 text-sm sm:text-base">
                {client}
              </span>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
