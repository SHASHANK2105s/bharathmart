import { useState } from "react";
import { Link } from "react-router-dom";
import {
  Briefcase,
  MapPin,
  Clock,
  CheckCircle2,
  Send,
  Users,
  Award,
  Sparkles,
  Phone,
  Mail,
  ChevronRight,
} from "lucide-react";
import { TECHNOPAC_COMPANY } from "../data/technopacCompany";
import { api } from "../api/client";
import { useSeo } from "../utils/useSeo";

interface JobOpening {
  id: string;
  title: string;
  department: string;
  location: string;
  experience: string;
  openings: number;
  type: string;
  description: string;
  responsibilities: string[];
  qualifications: string[];
}

const JOBS: JobOpening[] = [
  {
    id: "tig-mig-welder",
    title: "TIG & MIG Specialist Welder (SS304 / SS316 Sanitary Piping)",
    department: "Plant Fabrication & Welding",
    location: "Saravanampatti, Coimbatore (Main Complex)",
    experience: "2 – 6 Years in Industrial Machinery / Food Equipment",
    openings: 4,
    type: "Full-Time (Immediate Opening)",
    description: "Looking for skilled TIG and MIG welders experienced in precision stainless steel fabrication, food-grade sanitary tube welding, and heavy machine chassis construction.",
    responsibilities: [
      "Argon gas shielded TIG welding on SS304 and SS316L sheets and sanitary pipes",
      "MIG welding on heavy structural carbon steel and machine chassis",
      "Read technical fabrication drawings, cut-lists, and weld symbols",
      "Post-weld mirror finishing, grinding, and passivating for pharmaceutical cleanroom standards"
    ],
    qualifications: [
      "ITI / Diploma in Welder / Fitter trade or equivalent verified hands-on experience",
      "Expertise in root-pass Argon welding without porosity or distortion",
      "Prior experience in packaging machines, dairy, or chemical equipment manufacturing preferred"
    ]
  },
  {
    id: "cnc-laser-operator",
    title: "CNC Fiber Laser & Press Brake Machine Operator",
    department: "Precision Machining & Sheet Metal",
    location: "Saravanampatti, Coimbatore",
    experience: "2 – 5 Years",
    openings: 2,
    type: "Full-Time",
    description: "Operate modern 6kW CNC fiber laser cutting machine and multi-axis CNC hydraulic press brake for high-tolerance machine components.",
    responsibilities: [
      "Load sheet metal nesting programs and optimize laser cutting parameters (CypCut/Friendess)",
      "Set up tooling, punch, and die sets on CNC press brake for multi-bend machine panels",
      "Inspect dimensional accuracy with vernier calipers, micrometers, and height gauges",
      "Perform daily preventative maintenance and optics cleaning"
    ],
    qualifications: [
      "Diploma in Mechanical / ITI Machinist or Tool & Die Making",
      "Solid knowledge of sheet metal bend deductions and material grades (SS304, MS, Aluminum)"
    ]
  },
  {
    id: "plc-automation-engineer",
    title: "PLC & Motion Control Automation Engineer",
    department: "Electrical & Systems Engineering",
    location: "Coimbatore (Domestic & International Client FAT Staging)",
    experience: "3 – 7 Years",
    openings: 2,
    type: "Full-Time",
    description: "Develop PLC logic, servo motion profiling, and touchscreen HMI interfaces for high-speed VFFS packaging machines and automated liquid bottling lines.",
    responsibilities: [
      "Program Siemens S7-1200/1500 (TIA Portal), Omron NJ/NX, and Delta motion controllers",
      "Commission multi-axis servo pull-down belts and rotary cross-sealing jaw electronic gearing",
      "Integrate Modbus TCP/IP, PROFINET, and IIoT remote diagnostic routers",
      "Lead on-site Factory Acceptance Testing (FAT) with enterprise corporate clients"
    ],
    qualifications: [
      "B.E. / B.Tech in Electrical, Electronics, or Mechatronics Engineering",
      "Proven track record programming packaging machines or SPMs"
    ]
  },
  {
    id: "technical-sales-executive",
    title: "Senior Technical Sales & Machinery Applications Engineer",
    department: "Corporate Business Development",
    location: "Coimbatore / Hyderabad / Mysuru Regional Hubs",
    experience: "4 – 8 Years in Capital Goods / Packaging Machines",
    openings: 3,
    type: "Full-Time",
    description: "Drive enterprise B2B sales for Technopac's industrial packaging lines, interacting directly with VP Operations and Plant Heads across Food, Pharma, and Chemical sectors.",
    responsibilities: [
      "Translate client production requirements into comprehensive technical proposals and machinery layouts",
      "Demonstrate VFFS, Auger Fillers, and Turnkey Plants at Coimbatore demo center",
      "Negotiate multi-crore equipment contracts and finalize commercial milestone terms",
      "Participate in national trade expos (PackEx, FoodTech, PackPlus)"
    ],
    qualifications: [
      "B.Tech / B.E. Mechanical / Packaging Technology + MBA preferred",
      "Strong relationship network with FMCG and food processing companies in South India"
    ]
  }
];

export default function Careers() {
  useSeo({
    title: "Careers & Engineering Openings",
    description: "Explore engineering, CNC machining, automation PLC, and B2B industrial sales careers with BharathMart & flagship OEM partners.",
    canonical: "/careers",
  });
  const [selectedJob, setSelectedJob] = useState<JobOpening | null>(null);
  const [applied, setApplied] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [applyError, setApplyError] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [experienceYears, setExperienceYears] = useState("");

  async function handleApply(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setApplyError("");
    try {
      await api.post("/inquiries/public-intake", {
        source: "CAREERS_APPLICATION",
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim(),
        jobId: selectedJob?.id || "general",
        subject: selectedJob?.title || "General Engineering Application",
        experience: experienceYears.trim() || undefined,
        message: `Application for ${selectedJob?.title || "Open Positions"}${experienceYears ? ` (Experience: ${experienceYears})` : ""}`,
      });
      setApplied(true);
    } catch (err: any) {
      setApplyError(err?.response?.data?.error || "Could not submit application. Please check all fields.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="max-w-7xl mx-auto px-4 py-10 animate-fadeIn">
      {/* Breadcrumb & Hero */}
      <div className="mb-8">
        <div className="flex items-center gap-2 text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">
          <Link to="/" className="hover:text-emerald-500">Home</Link>
          <span>/</span>
          <span className="text-emerald-500">Careers at Technopac</span>
        </div>
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-gray-200 dark:border-slate-800 pb-6">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-xs font-bold uppercase tracking-wider mb-3">
              <Briefcase size={14} /> Build The Future Of Industrial Automation
            </div>
            <h1 className="text-2xl sm:text-3xl md:text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              Careers & Engineering Opportunities
            </h1>
            <p className="text-xs sm:text-sm md:text-base text-gray-600 dark:text-gray-400 mt-2 max-w-2xl">
              Join Technopac’s precision engineering campus in Coimbatore. Work alongside veteran packaging automation architects fabricating world-class machinery exported across 10+ countries.
            </p>
          </div>
          <div className="flex items-center gap-3 w-full md:w-auto">
            <a
              href={`https://wa.me/91${TECHNOPAC_COMPANY.contact.whatsapp}?text=${encodeURIComponent("Hello Technopac HR, I am inquiring about career opportunities at the Coimbatore plant.")}`}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full md:w-auto px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-sm transition-all active:scale-95 text-center"
            >
              💬 <span className="hidden xs:inline">WhatsApp </span>HR Desk: +91 {TECHNOPAC_COMPANY.contact.whatsapp}
            </a>
          </div>
        </div>
      </div>

      {/* Workplace Highlights */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-10">
        {[
          { title: "25+ Years Legacy", desc: "Stable engineering leader since 1999", icon: "🏆" },
          { title: "50,000 Sq. Ft. Complex", desc: "Modern CNC laser & cleanroom bays", icon: "🏭" },
          { title: "Global Exposure", desc: "FAT commissioning across 10+ nations", icon: "🌐" },
          { title: "Top Industry Compensation", desc: "EPF, ESI, performance bonuses & meals", icon: "💼" },
        ].map((item, i) => (
          <div key={i} className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 shadow-sm">
            <span className="text-2xl mb-1 block">{item.icon}</span>
            <h4 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider">{item.title}</h4>
            <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">{item.desc}</p>
          </div>
        ))}
      </div>

      {/* Main Job Listings */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 space-y-4">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white mb-4 flex items-center justify-between">
            <span>Current Open Positions ({JOBS.length})</span>
            <span className="text-xs font-semibold text-emerald-500 bg-emerald-500/10 px-2.5 py-1 rounded-full">
              Location: Coimbatore Plant
            </span>
          </h2>

          {JOBS.map((job) => (
            <div
              key={job.id}
              className={`p-6 rounded-2xl border transition-all ${
                selectedJob?.id === job.id
                  ? "border-emerald-500 bg-emerald-500/5 ring-2 ring-emerald-500/20"
                  : "border-gray-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-gray-300 dark:hover:border-slate-700"
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div>
                  <span className="text-[10px] font-extrabold uppercase tracking-widest text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2.5 py-0.5 rounded-full inline-block mb-2">
                    {job.department}
                  </span>
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white">{job.title}</h3>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-gray-500 dark:text-gray-400 mt-2">
                    <span className="flex items-center gap-1"><MapPin size={13} className="text-gray-400" /> {job.location}</span>
                    <span className="flex items-center gap-1"><Clock size={13} className="text-gray-400" /> {job.experience}</span>
                    <span className="font-semibold text-emerald-500">{job.openings} Openings</span>
                  </div>
                </div>
                <button
                  onClick={() => {
                    setSelectedJob(job);
                    setApplied(false);
                  }}
                  className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white font-bold text-xs shrink-0 self-start w-full sm:w-auto text-center mt-2 sm:mt-0 transition-all active:scale-95"
                >
                  View Details & Apply ➔
                </button>
              </div>

              <p className="text-xs text-gray-600 dark:text-gray-300 mt-3 leading-relaxed">
                {job.description}
              </p>
            </div>
          ))}
        </div>

        {/* Application Desk Panel */}
        <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm self-start sticky top-24">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-500 mb-2">
            <Send size={15} /> Quick Direct Application
          </div>
          <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
            {selectedJob ? selectedJob.title : "Apply for Open Positions"}
          </h3>
          {selectedJob && (
            <div className="my-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs space-y-2">
              <div>
                <p className="font-bold text-slate-800 dark:text-slate-200 mb-1">Key Responsibilities</p>
                <ul className="list-disc pl-4 space-y-0.5 text-slate-600 dark:text-slate-300">
                  {selectedJob.responsibilities.map((r, idx) => <li key={idx}>{r}</li>)}
                </ul>
              </div>
              <div>
                <p className="font-bold text-slate-800 dark:text-slate-200 mb-1">Qualifications</p>
                <ul className="list-disc pl-4 space-y-0.5 text-slate-600 dark:text-slate-300">
                  {selectedJob.qualifications.map((q, idx) => <li key={idx}>{q}</li>)}
                </ul>
              </div>
            </div>
          )}
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 mb-4">
            Submit your resume directly to Technopac Human Resources Desk.
          </p>
          {applyError && (
            <div className="mb-3 p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs">
              {applyError}
            </div>
          )}

          {applied ? (
            <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-center animate-fadeIn">
              <CheckCircle2 size={32} className="text-emerald-500 mx-auto mb-2" />
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">Application Received!</h4>
              <p className="text-xs text-gray-600 dark:text-gray-300 mt-1">
                Thank you, <strong>{name}</strong>. Our Coimbatore HR team will contact you at <strong>{phone}</strong> for the next round of interview.
              </p>
            </div>
          ) : (
            <form onSubmit={handleApply} className="space-y-3.5">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-700 dark:text-gray-300 mb-1">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Your full name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-xs text-slate-800 dark:text-white outline-none focus:border-emerald-500 transition-colors"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-700 dark:text-gray-300 mb-1">
                  Mobile Number *
                </label>
                <input
                  type="tel"
                  required
                  placeholder="+91 98432 XXXXX"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-xs text-slate-800 dark:text-white outline-none focus:border-emerald-500 transition-colors"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-700 dark:text-gray-300 mb-1">
                  Email Address *
                </label>
                <input
                  type="email"
                  required
                  placeholder="your.email@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-xs text-slate-800 dark:text-white outline-none focus:border-emerald-500 transition-colors"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-700 dark:text-gray-300 mb-1">
                  Years of Relevant Experience *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. 3.5 Years"
                  value={experienceYears}
                  onChange={(e) => setExperienceYears(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-xs text-slate-800 dark:text-white outline-none focus:border-emerald-500 transition-colors"
                />
              </div>

              <button
                type="submit"
                className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-md shadow-emerald-600/20 transition-all cursor-pointer mt-2"
              >
                <Send size={14} /> Submit Application to HR ➔
              </button>

              <div className="pt-3 border-t border-gray-100 dark:border-slate-800 text-[11px] text-gray-500 dark:text-gray-400 space-y-1">
                <div>Direct HR Email: <strong className="text-slate-700 dark:text-slate-300">admin@technopac.net</strong></div>
                <div>Walk-in Interview Desk: <strong className="text-slate-700 dark:text-slate-300">Saravanampatti, Coimbatore</strong></div>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
