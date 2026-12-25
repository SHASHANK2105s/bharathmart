import { Link } from "react-router-dom";
import { CheckCircle2, ArrowRight, Factory, Globe2, Award, Users, PhoneCall, Sparkles } from "lucide-react";
import { TECHNOPAC_COMPANY } from "../data/technopacCompany";
import { LogisticsBackground } from "../components/backgrounds/MarketplaceBackgrounds";
import { useSeo } from "../utils/useSeo";

export default function About() {
  useSeo({
    title: "About BharathMart & Flagship OEM Engineering",
    description: "Learn how BharathMart unifies Indian B2B procurement, B2C shopping, and certified engineering services alongside Technopac Automation.",
    canonical: "/about",
  });
  const coreValues = [
    {
      title: "Thinking Beyond Boundaries",
      desc: "We look beyond standard machinery templates to engineer custom automation lines that solve intricate manufacturing and packing bottlenecks.",
    },
    {
      title: "Zero-Compromise Sanitary Design",
      desc: "Engineered with food-grade SS304/SS316L, crevice-free continuous welding, and hygienic cleanability tailored for international audit compliance.",
    },
    {
      title: "End-to-End Turnkey Responsibility",
      desc: "From raw intake, pulverizing, and blending to high-speed VFFS, secondary cartoning, and robotic palletizing — we own the complete lifecycle.",
    },
    {
      title: "Lifetime Field Support & Spares",
      desc: "Dedicated service engineers based in Coimbatore, Hyderabad, and Mysuru, supported by international partner networks for fast spares dispatch.",
    },
  ];

  return (
    <div className="w-full min-w-full">
      {/* Hero Banner */}
      <section className="relative overflow-hidden bg-[#091426] text-white py-16 md:py-24 px-4 sm:px-6 lg:px-8">
        <LogisticsBackground priority="high" overlay="navy" />
        <div className="max-w-7xl mx-auto relative z-10 text-center md:text-left">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/10 backdrop-blur-md border border-white/20 text-blue-200 text-xs sm:text-sm font-medium mb-4">
            <Sparkles size={16} className="text-yellow-400" />
            <span>BharathMart Flagship Engineering Partner • Est. 1999</span>
          </div>
          <h1 className="font-display font-extrabold text-3xl sm:text-4xl md:text-6xl tracking-tight text-white mb-6">
            About BharathMart &amp;{" "}
            <span className="bg-gradient-to-r from-blue-400 via-indigo-200 to-white bg-clip-text text-transparent">
              Technopac OEM Engineering
            </span>
          </h1>
          <p className="text-gray-300 text-base sm:text-lg max-w-3xl leading-relaxed mb-8">
            BharathMart connects verified Indian manufacturers, retail brands, and certified industrial technicians nationwide — anchored by our flagship Coimbatore engineering partner, Technopac Automation.
          </p>

          <div className="flex flex-wrap items-center gap-4 justify-center md:justify-start">
            <Link
              to="/turnkey-solutions"
              className="px-6 py-3.5 rounded-xl font-semibold bg-blue-600 hover:bg-blue-500 text-white shadow-lg hover:shadow-blue-500/30 transition-all flex items-center gap-2"
            >
              Explore Turnkey Projects <ArrowRight size={18} />
            </Link>
            <Link
              to="/contact"
              className="px-6 py-3.5 rounded-xl font-semibold bg-white/10 hover:bg-white/20 backdrop-blur-md border border-white/20 text-white transition-all flex items-center gap-2"
            >
              Contact Head Office in Coimbatore
            </Link>
          </div>

          {/* Key Company Numbers */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-12 pt-8 border-t border-white/10">
            <div>
              <div className="font-display font-bold text-3xl sm:text-4xl text-white">25+</div>
              <div className="text-xs sm:text-sm text-gray-300 mt-1">Years in Industry</div>
            </div>
            <div>
              <div className="font-display font-bold text-3xl sm:text-4xl text-blue-400">500+</div>
              <div className="text-xs sm:text-sm text-gray-300 mt-1">Automated Installations</div>
            </div>
            <div>
              <div className="font-display font-bold text-3xl sm:text-4xl text-yellow-400">40+</div>
              <div className="text-xs sm:text-sm text-gray-300 mt-1">Global Blue-Chip Clients</div>
            </div>
            <div>
              <div className="font-display font-bold text-3xl sm:text-4xl text-emerald-400">10+</div>
              <div className="text-xs sm:text-sm text-gray-300 mt-1">Countries Exported</div>
            </div>
          </div>
        </div>
      </section>

      {/* Corporate Profile Story */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
          <div>
            <span className="text-xs font-bold uppercase tracking-widest text-brand-blue">
              Our Journey & Vision
            </span>
            <h2 className="font-display font-bold text-2xl sm:text-4xl text-brand-text dark:text-dark-text mt-2 mb-6">
              Thinking Beyond Boundaries in Industrial Automation
            </h2>
            <div className="space-y-4 text-sm sm:text-base text-gray-600 dark:text-dark-textMuted leading-relaxed">
              <p>
                Founded in Coimbatore — India's premier engineering and manufacturing cluster — Technopac was established with a singular mission: to deliver rugged, precision-engineered processing and packaging machinery capable of matching the highest global standards at unmatched lifetime value.
              </p>
              <p>
                What began as specialized machinery manufacturing has evolved into a premier turnkey engineering enterprise. Today, our Coimbatore facility spans over 50,000 sq ft of high-bay manufacturing, equipped with multi-axis CNC fiber laser cutting, precision press brakes, orbital welding, and automated staging bays.
              </p>
              <p>
                Our solutions power processing plants across India, China, Sri Lanka, Hong Kong, Kenya, and beyond. Trusted by multinational corporations such as Nestlé, ITC, Procter & Gamble, and Unilever, we continue to push the boundaries of high-speed automation.
              </p>
            </div>

            <div className="mt-8 pt-6 border-t border-gray-100 dark:border-dark-border grid grid-cols-2 gap-4">
              <div className="flex items-center gap-3">
                <Award size={24} className="text-brand-blue shrink-0" />
                <span className="text-xs sm:text-sm font-semibold text-gray-800 dark:text-gray-200">
                  ISO 9001:2015 Certified
                </span>
              </div>
              <div className="flex items-center gap-3">
                <Factory size={24} className="text-brand-blue shrink-0" />
                <span className="text-xs sm:text-sm font-semibold text-gray-800 dark:text-gray-200">
                  50,000 Sq. Ft. Facility
                </span>
              </div>
            </div>
          </div>

          <div className="relative">
            <div className="rounded-3xl overflow-hidden shadow-2xl border border-gray-200 dark:border-dark-border">
              <img
                src="/media/categories/machinery.jpg"
                alt="Technopac Coimbatore Manufacturing Facility"
                className="w-full h-80 sm:h-96 object-cover"
              />
            </div>
            <div className="absolute -bottom-6 -left-6 bg-brand-blue text-white p-6 rounded-2xl shadow-xl max-w-xs hidden sm:block">
              <div className="text-2xl font-bold font-display">Coimbatore, India</div>
              <p className="text-xs text-blue-100 mt-1">
                Sf. No. 10/2B, V.K.V Kumaraguru Nagar, Saravanampatti Post – Global Manufacturing Headquarters
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Core Engineering Values */}
      <section className="bg-gray-50 dark:bg-dark-surface py-16 px-4 sm:px-6 lg:px-8 border-y border-gray-200 dark:border-dark-border">
        <div className="max-w-7xl mx-auto">
          <div className="text-center max-w-3xl mx-auto mb-14">
            <span className="text-xs font-bold uppercase tracking-widest text-brand-blue">
              Why Global Manufacturers Choose Technopac
            </span>
            <h2 className="font-display font-bold text-2xl sm:text-4xl text-brand-text dark:text-dark-text mt-2 mb-4">
              Engineered for Uptime, Yield, and Longevity
            </h2>
            <p className="text-gray-600 dark:text-dark-textMuted text-sm sm:text-base">
              Every system is backed by our proven engineering philosophy, zero-defect quality mindset, and comprehensive lifecycle support.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            {coreValues.map((val, idx) => (
              <div
                key={idx}
                className="bg-white dark:bg-dark-surface2 p-6 rounded-2xl border border-gray-200 dark:border-dark-border shadow-xs hover:shadow-md transition-shadow"
              >
                <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-900/40 text-brand-blue dark:text-blue-400 flex items-center justify-center font-bold text-sm mb-4">
                  0{idx + 1}
                </div>
                <h3 className="font-display font-bold text-base text-brand-text dark:text-dark-text mb-2">
                  {val.title}
                </h3>
                <p className="text-xs sm:text-sm text-gray-600 dark:text-dark-textMuted leading-relaxed">
                  {val.desc}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Technopac Evolution: From Foundation to Automation */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="text-center max-w-3xl mx-auto mb-14">
          <span className="text-xs font-bold uppercase tracking-widest text-emerald-500">
            Chronology of Excellence
          </span>
          <h2 className="font-display font-bold text-2xl sm:text-4xl text-slate-900 dark:text-white mt-2 mb-4">
            Technopac Evolution: From Foundation to Automation
          </h2>
          <p className="text-gray-600 dark:text-gray-400 text-sm sm:text-base">
            From our founding workshop in Coimbatore to an ISO 9001:2015 certified turnkey packaging automation campus exporting worldwide.
          </p>
        </div>

        <div className="relative border-l-2 border-emerald-500/30 ml-4 md:ml-32 space-y-12">
          {[
            {
              year: "1999",
              title: "Foundation & Engineering Roots",
              desc: "Established in Saravanampatti, Coimbatore. Commenced specialized machinery service, precision tooling, and engineering component manufacturing for regional textile and agro mills.",
              tag: "Coimbatore Genesis",
            },
            {
              year: "2005",
              title: "Sealing & Standard Machines Division",
              desc: "Engineered and launched our proprietary range of continuous band sealing machines, heavy-duty impulse bag sealers, and stainless steel sanitary conveyors.",
              tag: "Standard Equipment",
            },
            {
              year: "2012",
              title: "Servo Auger Fillers & Powder Processing",
              desc: "Pioneered in-house brushless direct-drive servo auger fillers (TP-AF-SERVO) and double helical ribbon blenders (TP-RB-1000L) achieving ±0.5% dosing precision for food and pharma.",
              tag: "Servo Innovation",
            },
            {
              year: "2018",
              title: "High-Speed Bottling Lines & Turnkey Pharma",
              desc: "Scaled into complete automated liquid bottling loops (unscrambling, rotary filling, ROPP capping, induction sealing, labeling) compliant with WHO-GMP and 21 CFR Part 11 standards.",
              tag: "Pharma Turnkey",
            },
            {
              year: "2024+",
              title: "Continuous Motion VFFS & Robotic Case Packers",
              desc: "Introduced continuous motion collar-type VFFS machines (120 bpm) and 4-axis robotic delta case packers with AI vision inspection, serving Fortune 500 multinationals across 10+ countries.",
              tag: "Industry 4.0 Robotics",
            },
          ].map((item, i) => (
            <div key={i} className="relative pl-8 md:pl-12 group">
              <div className="absolute -left-[9px] top-1.5 w-4 h-4 rounded-full bg-emerald-500 border-4 border-white dark:border-slate-900 group-hover:scale-125 transition-transform" />
              <div className="flex flex-col sm:flex-row sm:items-baseline gap-2 mb-1">
                <span className="font-display font-extrabold text-2xl text-emerald-600 dark:text-emerald-400">
                  {item.year}
                </span>
                <span className="text-xs font-bold uppercase tracking-wider text-gray-500 bg-gray-100 dark:bg-slate-800 px-2.5 py-0.5 rounded-full">
                  {item.tag}
                </span>
              </div>
              <h3 className="font-display font-bold text-lg text-slate-900 dark:text-white mt-1">
                {item.title}
              </h3>
              <p className="text-sm text-gray-600 dark:text-gray-300 mt-1.5 max-w-2xl leading-relaxed">
                {item.desc}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Global Network: India & International */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="text-center max-w-3xl mx-auto mb-12">
          <span className="text-xs font-bold uppercase tracking-widest text-brand-blue">
            Our Geographic Reach
          </span>
          <h2 className="font-display font-bold text-2xl sm:text-4xl text-brand-text dark:text-dark-text mt-2 mb-4">
            Headquartered in India, Trusted Worldwide
          </h2>
          <p className="text-gray-600 dark:text-dark-textMuted text-sm sm:text-base">
            From regional technical support centers across Southern India to international partner offices, we ensure rapid spare parts delivery and prompt engineering service.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          {/* India Hubs */}
          <div className="bg-white dark:bg-dark-surface rounded-2xl p-6 sm:p-8 border border-gray-200 dark:border-dark-border shadow-sm">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-900/40 text-brand-blue flex items-center justify-center">
                <Factory size={20} />
              </div>
              <h3 className="font-display font-bold text-lg text-brand-text dark:text-dark-text">
                India Operations & Manufacturing
              </h3>
            </div>
            <div className="space-y-4 text-xs sm:text-sm text-gray-600 dark:text-dark-textMuted">
              <div className="p-3.5 rounded-xl bg-gray-50 dark:bg-dark-surface2">
                <span className="font-bold text-brand-blue block mb-1">
                  Coimbatore, Tamil Nadu (Global HQ & Factory)
                </span>
                <span>
                  {TECHNOPAC_COMPANY.headquarters.address}, Saravanampatti – {TECHNOPAC_COMPANY.headquarters.pincode}
                </span>
              </div>
              <div className="p-3.5 rounded-xl bg-gray-50 dark:bg-dark-surface2">
                <span className="font-bold text-gray-800 dark:text-gray-200 block mb-1">
                  Hyderabad, Telangana (Regional Service & Sales Hub)
                </span>
                <span>Prompt service coverage for Telangana, Andhra Pradesh, and Central India.</span>
              </div>
              <div className="p-3.5 rounded-xl bg-gray-50 dark:bg-dark-surface2">
                <span className="font-bold text-gray-800 dark:text-gray-200 block mb-1">
                  Mysuru, Karnataka (Technical Engineering Support)
                </span>
                <span>Field engineering deployment for Karnataka food, pharma, and FMCG manufacturing hubs.</span>
              </div>
            </div>
          </div>

          {/* International Partner Network */}
          <div className="bg-white dark:bg-dark-surface rounded-2xl p-6 sm:p-8 border border-gray-200 dark:border-dark-border shadow-sm">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-900/40 text-brand-blue flex items-center justify-center">
                <Globe2 size={20} />
              </div>
              <h3 className="font-display font-bold text-lg text-brand-text dark:text-dark-text">
                International Partners & Export Network
              </h3>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs sm:text-sm">
              {TECHNOPAC_COMPANY.globalPresence.map((loc, i) => (
                <div key={i} className="p-3.5 rounded-xl bg-gray-50 dark:bg-dark-surface2">
                  <span className="font-bold text-brand-blue block mb-1">{loc.country}</span>
                  <span className="text-gray-500 dark:text-dark-textMuted text-xs">{loc.role}</span>
                </div>
              ))}
            </div>
            <div className="mt-6 p-4 rounded-xl bg-blue-50/50 dark:bg-blue-900/20 border border-blue-100 dark:border-dark-border">
              <p className="text-xs text-brand-blue dark:text-blue-300">
                Direct export support including sea-worthy fumigated wooden crating, container load balancing, CE compliance, and on-site overseas commissioning teams.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Client Showcase */}
      <section className="bg-gray-50 dark:bg-dark-surface py-16 px-4 border-t border-gray-200 dark:border-dark-border text-center">
        <div className="max-w-7xl mx-auto">
          <p className="text-xs font-bold uppercase tracking-widest text-gray-500 dark:text-gray-400 mb-6">
            Trusted by Enterprise Leaders Across India and Overseas
          </p>
          <div className="flex flex-wrap justify-center items-center gap-8 sm:gap-12 opacity-80">
            {TECHNOPAC_COMPANY.keyClients.map((client) => (
              <span key={client} className="font-display font-bold text-base sm:text-lg text-gray-800 dark:text-gray-200">
                {client}
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 text-center">
        <div className="bg-gradient-to-r from-brand-blue to-indigo-900 rounded-3xl p-8 sm:p-12 text-white shadow-xl">
          <h2 className="font-display font-extrabold text-2xl sm:text-4xl mb-4">
            Partner with Technopac for Your Next Automation Project
          </h2>
          <p className="text-blue-100 max-w-2xl mx-auto text-sm sm:text-base mb-8">
            Our Coimbatore design and engineering team is ready to analyze your packaging specifications, audit your existing lines, and deliver a high-yield solution.
          </p>
          <div className="flex flex-wrap justify-center gap-4">
            <Link
              to="/contact"
              className="px-8 py-3.5 rounded-xl font-bold bg-white text-brand-blue hover:bg-gray-100 shadow-md transition-all"
            >
              Get in Touch with Our Team
            </Link>
            <a
              href={`tel:${TECHNOPAC_COMPANY.contact.phonePrimary}`}
              className="px-8 py-3.5 rounded-xl font-bold bg-white/10 hover:bg-white/20 backdrop-blur-md border border-white/20 text-white transition-all flex items-center gap-2"
            >
              <PhoneCall size={18} /> Call {TECHNOPAC_COMPANY.contact.phonePrimary}
            </a>
          </div>
        </div>
      </section>
    </div>
  );
}
