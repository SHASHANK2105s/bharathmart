import { Link } from "react-router-dom";
import { CheckCircle2, ShieldCheck, Factory, Award, ArrowRight, PhoneCall, Cpu, Sparkles } from "lucide-react";
import { TECHNOPAC_COMPANY } from "../data/technopacCompany";
import { ManufacturingBackground } from "../components/backgrounds/MarketplaceBackgrounds";
import { useSeo } from "../utils/useSeo";

export default function QualityInfrastructure() {
  useSeo({
    title: "Quality Standards & Manufacturing Infrastructure",
    description: "ISO-audited quality checks, CNC machining bays, FAT inspection protocols, and PLC engineering verification on BharathMart.",
    canonical: "/quality-infrastructure",
  });
  const infraHighlights = [
    {
      title: "50,000+ Sq. Ft. Manufacturing Facility",
      desc: "Our primary manufacturing and integration complex located in Saravanampatti, Coimbatore is purpose-built for heavy machinery assembly, sanitary polishing, and full-line testing.",
      icon: Factory,
      specs: ["Dedicated Cleanroom Fabrication Bay", "High-Bay Cranes up to 10 Metric Tons", "Isolated Stainless Steel Polishing Zone"],
    },
    {
      title: "Precision CNC Laser & Machining Center",
      desc: "Equipped with multi-axis CNC fiber laser cutting systems, precision CNC press brakes, and CNC turning centers to produce components with micrometer tolerance.",
      icon: Cpu,
      specs: ["High-Precision 6kW Fiber Laser", "Multi-Axis CNC Synchronized Press Brake", "TIG/MIG Automated Orbital Welding"],
    },
    {
      title: "Factory Acceptance Testing (FAT) Staging Rigs",
      desc: "Before any equipment leaves Coimbatore, it undergoes rigorous full-load dry testing and live product trials under real factory conditions witnessed by your team.",
      icon: ShieldCheck,
      specs: ["Dynamic Loadcell Vibration Testing", "72-Hour Continuous Endurance Runs", "Thermal Imaging & Noise Audits (<75 dB)"],
    },
    {
      title: "In-House Automation & PLC Programming Lab",
      desc: "Dedicated automation engineers configure Siemens, Omron, Delta, and Schneider PLC controllers, servo synchronizers, and intuitive touchscreen HMIs.",
      icon: Award,
      specs: ["21 CFR Part 11 Electronic Batch Records", "SCADA / IIoT Tele-Diagnostics Ready", "Custom Multi-Axis Motion Profiles"],
    },
  ];

  const qualityStandards = [
    {
      title: "ISO 9001:2015 Certified Quality Management",
      desc: "Every phase of design, fabrication, assembly, and inspection adheres to strict international QMS standards with complete material traceability mill test certificates (MTC).",
    },
    {
      title: "CE Conformity & Industrial Safety Standards",
      desc: "Our machinery features CE-compliant safety interlocked doors, emergency wire pull stops, low-voltage control circuits, and ergonomic operator positioning.",
    },
    {
      title: "WHO-GMP & Sanitary Cleanability Standards",
      desc: "Food & pharma lines use mirror-finished SS316L contact parts (Ra < 0.4 µm), completely crevice-free continuous orbital welding, and CIP/SIP spray cleanability.",
    },
    {
      title: "Explosion-Proof & ATEX Compliance",
      desc: "For volatile chemicals, solvents, and explosive fine powder atmospheres, we engineer flameproof motors, anti-static belts, and intrinsically safe barriers.",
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
            <span>Manufacturing Excellence • Coimbatore, India</span>
          </div>
          <h1 className="font-display font-extrabold text-3xl sm:text-4xl md:text-6xl tracking-tight text-white mb-6">
            World-Class Infrastructure & <br />
            <span className="bg-gradient-to-r from-blue-400 via-indigo-200 to-white bg-clip-text text-transparent">
              Rigorous Quality Engineering
            </span>
          </h1>
          <p className="text-gray-300 text-base sm:text-lg max-w-3xl leading-relaxed mb-8">
            Behind every Technopac machine is a 50,000 sq ft precision manufacturing plant in Coimbatore, Tamil Nadu, advanced CNC machining technology, and a 25-year commitment to zero-defect engineering.
          </p>

          <div className="flex flex-wrap items-center gap-4 justify-center md:justify-start">
            <Link
              to="/contact"
              className="px-6 py-3.5 rounded-xl font-semibold bg-blue-600 hover:bg-blue-500 text-white shadow-lg hover:shadow-blue-500/30 transition-all flex items-center gap-2"
            >
              Schedule Factory Visit in Coimbatore <ArrowRight size={18} />
            </Link>
            <a
              href={`tel:${TECHNOPAC_COMPANY.contact.phonePrimary}`}
              className="px-6 py-3.5 rounded-xl font-semibold bg-white/10 hover:bg-white/20 backdrop-blur-md border border-white/20 text-white transition-all flex items-center gap-2"
            >
              <PhoneCall size={18} /> Call Plant Coordinator
            </a>
          </div>
        </div>
      </section>

      {/* Infrastructure Highlights */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="text-center max-w-3xl mx-auto mb-14">
          <span className="text-xs font-bold uppercase tracking-widest text-brand-blue">
            Coimbatore Plant Capabilities
          </span>
          <h2 className="font-display font-bold text-2xl sm:text-4xl text-brand-text dark:text-dark-text mt-2 mb-4">
            Built for Heavy-Duty Precision Automation
          </h2>
          <p className="text-gray-600 dark:text-dark-textMuted text-sm sm:text-base">
            From raw stainless steel sheets to running automated turnkey plants, our facility is equipped with every capability necessary to deliver unmatched reliability.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          {infraHighlights.map((item, idx) => (
            <div
              key={idx}
              className="bg-white dark:bg-dark-surface rounded-3xl p-8 border border-gray-200 dark:border-dark-border shadow-sm hover:shadow-lg transition-shadow"
            >
              <div className="w-14 h-14 rounded-2xl bg-blue-50 dark:bg-blue-900/40 text-brand-blue dark:text-blue-400 flex items-center justify-center mb-6">
                <item.icon size={28} />
              </div>
              <h3 className="font-display font-bold text-xl text-brand-text dark:text-dark-text mb-3">
                {item.title}
              </h3>
              <p className="text-sm text-gray-600 dark:text-dark-textMuted leading-relaxed mb-6">
                {item.desc}
              </p>
              <div className="space-y-2 pt-4 border-t border-gray-100 dark:border-dark-border">
                {item.specs.map((spec, i) => (
                  <div key={i} className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-gray-700 dark:text-gray-300">
                    <CheckCircle2 size={16} className="text-brand-blue shrink-0" />
                    <span>{spec}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Quality Policy & Certifications */}
      <section className="bg-gray-50 dark:bg-dark-surface py-16 px-4 sm:px-6 lg:px-8 border-y border-gray-200 dark:border-dark-border">
        <div className="max-w-7xl mx-auto">
          <div className="text-center max-w-3xl mx-auto mb-14">
            <span className="text-xs font-bold uppercase tracking-widest text-brand-blue">
              Zero-Defect Philosophy
            </span>
            <h2 className="font-display font-bold text-2xl sm:text-4xl text-brand-text dark:text-dark-text mt-2 mb-4">
              Quality Assurance & Compliance
            </h2>
            <p className="text-gray-600 dark:text-dark-textMuted text-sm sm:text-base">
              We hold our equipment to the highest international quality benchmarks, ensuring seamless operation for decades.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {qualityStandards.map((std, idx) => (
              <div
                key={idx}
                className="bg-white dark:bg-dark-surface2 p-6 rounded-2xl border border-gray-200 dark:border-dark-border"
              >
                <div className="flex items-start gap-3">
                  <ShieldCheck size={24} className="text-emerald-500 shrink-0 mt-1" />
                  <div>
                    <h3 className="font-display font-bold text-base sm:text-lg text-brand-text dark:text-dark-text mb-2">
                      {std.title}
                    </h3>
                    <p className="text-xs sm:text-sm text-gray-600 dark:text-dark-textMuted leading-relaxed">
                      {std.desc}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Visit Us in Coimbatore CTA */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 text-center">
        <div className="bg-gradient-to-r from-brand-blue to-indigo-900 rounded-3xl p-8 sm:p-12 text-white shadow-xl">
          <h2 className="font-display font-extrabold text-2xl sm:text-4xl mb-4">
            Experience Our Manufacturing Facility in Person
          </h2>
          <p className="text-blue-100 max-w-2xl mx-auto text-sm sm:text-base mb-8">
            We welcome our prospective clients to our Coimbatore plant to inspect ongoing machinery assembly, test product samples on our staging rigs, and meet our senior design engineers.
          </p>
          <div className="flex flex-wrap justify-center gap-4">
            <Link
              to="/contact"
              className="px-8 py-3.5 rounded-xl font-bold bg-white text-brand-blue hover:bg-gray-100 shadow-md transition-all"
            >
              Book a Facility Tour
            </Link>
            <a
              href={`https://wa.me/91${TECHNOPAC_COMPANY.contact.whatsapp}?text=Hello%20Technopac,%20I%20would%20like%20to%20visit%20your%20Coimbatore%20plant.`}
              target="_blank"
              rel="noreferrer"
              className="px-8 py-3.5 rounded-xl font-bold bg-emerald-600 hover:bg-emerald-500 text-white shadow-md transition-all"
            >
              WhatsApp Us (+91 98432 62378)
            </a>
          </div>
        </div>
      </section>
    </div>
  );
}
