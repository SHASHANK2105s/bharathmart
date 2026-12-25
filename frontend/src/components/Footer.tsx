import { Link } from "react-router-dom";
import { Mail, MapPin, ArrowRight, Phone, ShieldCheck, Receipt, Truck, CheckCircle2 } from "lucide-react";
import { TECHNOPAC_COMPANY, MACHINERY_CATEGORIES } from "../data/technopacCompany";
import BharathMartLogo from "./BharathMartLogo";

export default function Footer() {
  return (
    <footer className="relative bg-gradient-to-br from-[#0B1220] via-[#10182C] to-[#0B1220] text-slate-300 mt-14 rounded-t-3xl border-t border-white/15 shadow-[0_-14px_44px_rgba(31,36,48,0.18)] w-full min-w-full overflow-hidden">
      {/* Subtle Tricolour Crest Accent Line */}
      <div
        className="h-1 w-full bg-gradient-to-r from-[#FF9933] via-white to-[#138808]"
        aria-hidden="true"
      />
      {/* Institutional Commerce Assurance Bar */}
      <div className="border-b border-slate-800/90 bg-[#0F172A]/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          {[
            { Icon: ShieldCheck, title: "Verified KYB & TrustSeal", sub: "GSTIN & OEM factory audits", color: "text-emerald-400" },
            { Icon: Receipt, title: "100% GST Input Tax Ready", sub: "Automated tax invoices & B2B POs", color: "text-blue-400" },
            { Icon: CheckCircle2, title: "Milestone Escrow & SLA", sub: "Protected product & service payments", color: "text-orange-400" },
            { Icon: Truck, title: "Pan-India Dispatch Grid", sub: "Live courier & export port tracking", color: "text-cyan-400" },
          ].map(({ Icon, title, sub, color }) => (
            <div key={title} className="flex items-center gap-3 rounded-xl bg-white/[0.03] border border-slate-800/80 px-3.5 py-2.5">
              <span className={`w-8 h-8 rounded-lg bg-slate-900 border border-slate-700/80 flex items-center justify-center shrink-0 ${color}`}>
                <Icon size={16} />
              </span>
              <div className="min-w-0">
                <p className="font-semibold text-white truncate">{title}</p>
                <p className="text-[11px] text-slate-400 truncate">{sub}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Main Footer Directory */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-8 text-xs sm:text-sm">
        {/* Brand & Corporate Summary (Col 1-4) */}
        <div className="lg:col-span-4 space-y-4">
          <Link to="/" className="inline-flex items-center gap-3 group">
            <BharathMartLogo variant="icon" height={38} />
            <BharathMartLogo variant="full" theme="dark" height={34} />
          </Link>

          <p className="text-slate-400 text-xs leading-relaxed">
            India&apos;s unified commercial marketplace for B2C retail, bulk B2B industrial procurement, machinery OEMs, and certified technical services.
          </p>

          <div className="p-3.5 rounded-xl bg-white/5 border border-slate-800 space-y-1.5 text-xs">
            <div className="font-semibold text-white flex items-center gap-1.5">
              <MapPin size={14} className="text-orange-400 shrink-0" />
              <span>Coimbatore Headquarters</span>
            </div>
            <p className="text-slate-400 leading-relaxed">
              {TECHNOPAC_COMPANY.headquarters.address}, {TECHNOPAC_COMPANY.headquarters.city} – {TECHNOPAC_COMPANY.headquarters.pincode}, Tamil Nadu, India.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-400 pt-1">
            <a href={`tel:${TECHNOPAC_COMPANY.contact.phonePrimary}`} className="inline-flex items-center gap-1.5 hover:text-white text-slate-200 font-medium">
              <Phone size={13} className="text-orange-400" /> {TECHNOPAC_COMPANY.contact.phonePrimary}
            </a>
            <a href={`mailto:${TECHNOPAC_COMPANY.contact.emailPrimary}`} className="inline-flex items-center gap-1.5 hover:text-white text-blue-400">
              <Mail size={13} /> {TECHNOPAC_COMPANY.contact.emailPrimary}
            </a>
          </div>
        </div>

        {/* Marketplace Destinations (Col 5-7) */}
        <div className="lg:col-span-3 space-y-3">
          <h4 className="text-white font-display font-bold text-xs tracking-wider uppercase border-b border-slate-800 pb-2">
            Marketplace
          </h4>
          <ul className="space-y-2 text-xs text-slate-400">
            <li>
              <Link to="/products?mode=B2C" className="hover:text-white transition">Shop Retail Products (B2C)</Link>
            </li>
            <li>
              <Link to="/products?mode=B2B" className="hover:text-white transition">Buy in Bulk &amp; Machinery (B2B)</Link>
            </li>
            <li>
              <Link to="/suppliers" className="hover:text-white transition">Verified Suppliers Directory</Link>
            </li>
            <li>
              <Link to="/services" className="hover:text-orange-400 text-orange-300 font-medium transition">Engineering &amp; Installation Services</Link>
            </li>
            <li>
              <Link to="/deals" className="hover:text-white transition">Today&apos;s Deals &amp; Clearance</Link>
            </li>
            <li>
              <Link to="/compare" className="hover:text-white transition">Product Comparison Matrix</Link>
            </li>
            <li>
              <Link to="/sell" className="hover:text-white transition">Sell Products &amp; Services</Link>
            </li>
            <li>
              <Link to="/associates" className="hover:text-white transition">Associates &amp; Creators Program</Link>
            </li>
            <li>
              <Link to="/fleet-portal" className="hover:text-white transition">Delivery Fleet &amp; Relay Carriers</Link>
            </li>
            <li>
              <Link to="/developer-portal" className="hover:text-white transition">SP-API &amp; Developer Portal</Link>
            </li>
            <li>
              <Link to="/track-order" className="hover:text-white transition">Track Shipment / Order</Link>
            </li>
          </ul>
        </div>

        {/* Categories & Turnkey (Col 8-10) */}
        <div className="lg:col-span-3 space-y-3">
          <h4 className="text-white font-display font-bold text-xs tracking-wider uppercase border-b border-slate-800 pb-2">
            Categories &amp; Solutions
          </h4>
          <ul className="space-y-2 text-xs text-slate-400">
            {MACHINERY_CATEGORIES.slice(0, 5).map((cat) => (
              <li key={cat.id}>
                <Link to={`/category/${cat.slug}`} className="hover:text-white flex items-center justify-between transition">
                  <span className="truncate">{cat.name}</span>
                  <span className="text-slate-500 text-[11px]">{cat.itemCount}</span>
                </Link>
              </li>
            ))}
            <li>
              <Link to="/turnkey-solutions" className="hover:text-blue-400 font-medium text-slate-300 transition">
                Turnkey Plants &amp; Lines →
              </Link>
            </li>
            <li>
              <Link to="/roi-calculator" className="hover:text-emerald-400 font-medium text-slate-300 transition">
                Automation ROI Calculator →
              </Link>
            </li>
            <li>
              <Link to="/industries" className="hover:text-white transition">
                Industries Served
              </Link>
            </li>
          </ul>
        </div>

        {/* Support & Company (Col 11-12) */}
        <div className="lg:col-span-2 space-y-3">
          <h4 className="text-white font-display font-bold text-xs tracking-wider uppercase border-b border-slate-800 pb-2">
            Support &amp; Legal
          </h4>
          <ul className="space-y-2 text-xs text-slate-400">
            <li>
              <Link to="/book-service" className="hover:text-white transition">OEM Service &amp; AMC Desk</Link>
            </li>
            <li>
              <Link to="/support" className="hover:text-white transition">Buyer &amp; Seller Support</Link>
            </li>
            <li>
              <Link to="/faq" className="hover:text-white transition">Marketplace FAQ</Link>
            </li>
            <li>
              <Link to="/about" className="hover:text-white transition">About BharathMart</Link>
            </li>
            <li>
              <Link to="/quality-infrastructure" className="hover:text-white transition">Quality &amp; Infrastructure</Link>
            </li>
            <li>
              <Link to="/app" className="hover:text-blue-400 font-medium text-blue-300 transition">Download Mobile App</Link>
            </li>
            <li>
              <Link to="/terms" className="hover:text-white transition">Terms &amp; Disclosures</Link>
            </li>
            <li>
              <Link to="/privacy" className="hover:text-white transition">Privacy Policy</Link>
            </li>
          </ul>

          <div className="pt-2">
            <Link
              to="/post-requirement"
              className="w-full py-2.5 px-3 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white font-semibold text-xs flex items-center justify-center gap-1.5 shadow-sm transition-colors"
            >
              Post B2B RFQ <ArrowRight size={14} />
            </Link>
          </div>
        </div>
      </div>

      {/* Bottom Copyright Strip with mobile-bottom-nav safe clearance */}
      <div className="border-t border-slate-800/80 bg-black/40 py-5 pb-20 md:pb-6 px-4 text-xs text-slate-400">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-center sm:text-left">
          <div>
            © {new Date().getFullYear()} <strong className="text-white">BharathMart</strong> • Powered by Technopac SP Automation. All rights reserved.
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[#FF9933] font-semibold">India Manufactures • BharathMart Connects</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
