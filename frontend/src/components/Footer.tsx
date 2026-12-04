import { Link } from "react-router-dom";
import { Mail, Phone, MapPin, ShieldCheck, ArrowRight, Globe2, Award, Heart } from "lucide-react";
import { TECHNOPAC_COMPANY, MACHINERY_CATEGORIES } from "../data/technopacData";
import BharathMartLogo from "./BharathMartLogo";

export default function Footer() {
  return (
    <footer className="relative bg-[#0B0F1A] text-gray-300 mt-20 border-t border-gray-800 w-full min-w-full overflow-hidden">
      {/* Top Banner: Quick Contact & Certification Strip */}
      <div className="bg-gradient-to-r from-blue-950 via-gray-900 to-indigo-950 border-b border-gray-800/80 py-6 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4 text-xs sm:text-sm">
          <div className="flex flex-wrap items-center justify-center md:justify-start gap-4 sm:gap-8">
            <div className="flex items-center gap-2">
              <ShieldCheck size={18} className="text-emerald-400" />
              <span>ISO 9001:2015 & CE Certified Manufacturing</span>
            </div>
            <div className="flex items-center gap-2">
              <Award size={18} className="text-yellow-400" />
              <span>25+ Years Engineering Heritage (Est. 1999)</span>
            </div>
            <div className="flex items-center gap-2">
              <Globe2 size={18} className="text-blue-400" />
              <span>500+ Automated Plants in 10+ Countries</span>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-gray-400">Head Office Hotline:</span>
            <a href={`tel:${TECHNOPAC_COMPANY.contact.phonePrimary}`} className="font-bold text-white hover:text-blue-400 transition">
              {TECHNOPAC_COMPANY.contact.phonePrimary}
            </a>
          </div>
        </div>
      </div>

      {/* Main Footer Directory */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-10 text-xs sm:text-sm">
        {/* Brand & Corporate Summary (Col 1-4) */}
        <div className="lg:col-span-4 space-y-4">
          <Link to="/" className="inline-flex items-center gap-3 group">
            <BharathMartLogo
              variant="icon"
              height={42}
              className="transition-transform duration-300 group-hover:scale-105"
            />
            <BharathMartLogo variant="full" theme="dark" height={38} />
          </Link>

          <p className="text-gray-400 text-xs sm:text-sm leading-relaxed">
            {TECHNOPAC_COMPANY.subTagline}. Leading manufacturer and exporter of industrial processing machinery, servo filling lines, Vertical Form Fill Seal (VFFS) packing, secondary carton automation, and custom Special Purpose Machines (SPMs).
          </p>

          <div className="p-4 rounded-2xl bg-white/5 border border-white/10 space-y-2 text-xs">
            <div className="font-bold text-white flex items-center gap-1.5">
              <MapPin size={14} className="text-blue-400" /> Coimbatore Headquarters & Works:
            </div>
            <p className="text-gray-400">
              {TECHNOPAC_COMPANY.headquarters.address}, Saravanampatti Post, {TECHNOPAC_COMPANY.headquarters.city} – {TECHNOPAC_COMPANY.headquarters.pincode}, Tamil Nadu, India.
            </p>
          </div>

          <div className="pt-2 text-xs text-gray-400 space-y-1">
            <div>
              <strong>Email:</strong>{" "}
              <a href={`mailto:${TECHNOPAC_COMPANY.contact.emailPrimary}`} className="hover:text-white text-blue-400">
                {TECHNOPAC_COMPANY.contact.emailPrimary}
              </a>
            </div>
            <div>
              <strong>Regional Hubs:</strong> Coimbatore | Hyderabad | Mysuru
            </div>
            <div>
              <strong>Global Network:</strong> China | Sri Lanka | Hong Kong | Kenya
            </div>
          </div>
        </div>

        {/* Machinery Categories (Col 5-7) */}
        <div className="lg:col-span-3 space-y-3">
          <h4 className="text-white font-display font-bold text-sm tracking-wider uppercase border-b border-gray-800 pb-2">
            Machinery Portfolio
          </h4>
          <ul className="space-y-2 text-xs text-gray-400">
            {MACHINERY_CATEGORIES.map((cat) => (
              <li key={cat.id}>
                <Link
                  to={`/category/${cat.slug}`}
                  className="hover:text-blue-400 flex items-center justify-between group py-0.5 transition"
                >
                  <span className="group-hover:translate-x-1 transition-transform">{cat.name}</span>
                  <span className="text-gray-600 group-hover:text-blue-400 text-[10px]">{cat.itemCount} machines</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>

        {/* Turnkey Solutions & Industries (Col 8-10) */}
        <div className="lg:col-span-3 space-y-3">
          <h4 className="text-white font-display font-bold text-sm tracking-wider uppercase border-b border-gray-800 pb-2">
            Turnkey & Industries
          </h4>
          <ul className="space-y-2 text-xs text-gray-400">
            <li>
              <Link to="/turnkey-solutions" className="hover:text-blue-400 block py-0.5 transition font-semibold text-gray-300">
                Complete Turnkey Plants →
              </Link>
            </li>
            <li>
              <Link to="/roi-calculator" className="hover:text-emerald-400 block py-0.5 transition font-semibold text-emerald-400">
                📊 Automation ROI & Payback Calculator →
              </Link>
            </li>
            <li>
              <Link to="/industries" className="hover:text-blue-400 block py-0.5 transition font-semibold text-gray-300">
                Industry Sectors Served →
              </Link>
            </li>
            <li>
              <Link to="/testimonials" className="hover:text-blue-400 block py-0.5 transition font-semibold text-cyan-300">
                Client Testimonials & Case Studies →
              </Link>
            </li>
            <li>
              <Link to="/products?mode=wizard" className="hover:text-cyan-400 block py-0.5 transition font-semibold text-cyan-300">
                ⚙️ 8-Step Machine Finder Wizard →
              </Link>
            </li>
            <li className="pt-2 border-t border-gray-800/60 text-gray-500 text-[11px] uppercase font-bold tracking-wider">
              Specialized Lines:
            </li>
            <li>
              <Link to="/turnkey-solutions" className="hover:text-blue-400 block py-0.5 transition">
                Spices & Food Processing Plants
              </Link>
            </li>
            <li>
              <Link to="/turnkey-solutions" className="hover:text-blue-400 block py-0.5 transition">
                WHO-GMP Pharma Liquid Formulations
              </Link>
            </li>
            <li>
              <Link to="/turnkey-solutions" className="hover:text-blue-400 block py-0.5 transition">
                Chemical & Fertilizer 50kg Bagging
              </Link>
            </li>
            <li>
              <Link to="/turnkey-solutions" className="hover:text-blue-400 block py-0.5 transition">
                Coir Pith & Agro Baling Automation
              </Link>
            </li>
            <li>
              <Link to="/quality-infrastructure" className="hover:text-blue-400 block py-0.5 transition">
                Coimbatore Plant & CNC Infrastructure
              </Link>
            </li>
          </ul>
        </div>

        {/* Quick Links & Quotations (Col 11-12) */}
        <div className="lg:col-span-2 space-y-3">
          <h4 className="text-white font-display font-bold text-sm tracking-wider uppercase border-b border-gray-800 pb-2">
            Company & Inquiry
          </h4>
          <ul className="space-y-2 text-xs text-gray-400">
            <li>
              <Link to="/about" className="hover:text-blue-400 block py-0.5 transition">
                About Technopac
              </Link>
            </li>
            <li>
              <Link to="/book-service" className="text-cyan-400 hover:text-cyan-300 block py-0.5 transition font-semibold">
                Book Service & AMC Support
              </Link>
            </li>
            <li>
              <Link to="/careers" className="hover:text-blue-400 block py-0.5 transition">
                Careers & Engineering Openings
              </Link>
            </li>
            <li>
              <Link to="/quality-infrastructure" className="hover:text-blue-400 block py-0.5 transition">
                Quality Policy & FAT
              </Link>
            </li>
            <li>
              <Link to="/app" className="text-cyan-400 hover:text-cyan-300 block py-0.5 transition font-semibold">
                📱 Download Mobile App (APK)
              </Link>
            </li>
            <li>
              <Link to="/contact" className="hover:text-blue-400 block py-0.5 transition">
                Contact & Regional Hubs
              </Link>
            </li>
            <li>
              <Link to="/post-requirement" className="hover:text-blue-400 block py-0.5 transition font-bold text-blue-400">
                Request a Custom Quote
              </Link>
            </li>
            <li>
              <Link to="/faq" className="hover:text-blue-400 block py-0.5 transition">
                Engineering FAQ
              </Link>
            </li>
            <li>
              <Link to="/terms" className="hover:text-blue-400 block py-0.5 transition">
                Warranty & Terms
              </Link>
            </li>
            <li>
              <Link to="/privacy" className="hover:text-blue-400 block py-0.5 transition">
                Privacy Policy
              </Link>
            </li>
          </ul>

          <div className="pt-4">
            <Link
              to="/post-requirement"
              className="w-full py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs flex items-center justify-center gap-1.5 shadow-md transition"
            >
              Get Instant RFQ <ArrowRight size={14} />
            </Link>
          </div>
        </div>
      </div>

      {/* Bottom Copyright Strip */}
      <div className="border-t border-gray-900 bg-black/60 py-6 px-4 text-center text-xs text-gray-500">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
          <div>
            © {new Date().getFullYear()} <strong>BharathMart</strong> • Powered by{" "}
            <strong>Technopac SP Automation & Packaging Machines</strong>. All rights reserved.
          </div>
          <div className="flex items-center gap-2 text-gray-400">
            <span className="text-[#FF9900] font-semibold">India Manufactures • Bharat Connects</span>
            <span>•</span>
            <span>Coimbatore, India</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
