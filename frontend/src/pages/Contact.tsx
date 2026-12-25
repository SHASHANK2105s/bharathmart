import { useState, FormEvent } from "react";
import { Mail, Phone, MapPin, Clock, MessageCircle, Send, CheckCircle2, Globe2, Building2, Sparkles, Navigation, ExternalLink, Youtube, Instagram, Facebook } from "lucide-react";
import { TECHNOPAC_COMPANY, MACHINERY_CATEGORIES } from "../data/technopacCompany";
import { api } from "../api/client";
import { ServicesBackground } from "../components/backgrounds/MarketplaceBackgrounds";
import { useSeo } from "../utils/useSeo";

export default function Contact() {
  useSeo({
    title: "Contact BharathMart & Engineering Support",
    description: "Contact BharathMart buyer/seller support or Coimbatore, Hyderabad, and Mysuru OEM engineering hubs for commercial quotes.",
    canonical: "/contact",
  });
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [referenceId, setReferenceId] = useState("");
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    phone: "",
    companyName: "",
    machineryType: "processing-machines",
    targetCapacity: "",
    message: "",
  });

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setSubmitError("");
    try {
      const res = await api.post("/inquiries/public-intake", {
        name: formData.name.trim(),
        company: formData.companyName.trim() || undefined,
        email: formData.email.trim(),
        phone: formData.phone.trim(),
        subject: `${formData.machineryType}${formData.targetCapacity ? ` (${formData.targetCapacity})` : ""}`,
        message: formData.message.trim() || "Engineering & machinery quotation inquiry.",
        source: "CONTACT_US",
      });
      setReferenceId(res.data?.referenceId || "");
      setSubmitted(true);
    } catch (err: any) {
      setSubmitError(err?.response?.data?.error || "Could not submit inquiry. Please verify your contact details and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="w-full min-w-full">
      {/* Hero Banner */}
      <section className="relative overflow-hidden bg-[#0D1B34] text-white py-14 md:py-20 px-4 sm:px-6 lg:px-8">
        <ServicesBackground priority="high" overlay="navy" />
        <div className="max-w-7xl mx-auto relative z-10 text-center md:text-left">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/10 backdrop-blur-md border border-white/20 text-blue-200 text-xs sm:text-sm font-medium mb-4">
            <Sparkles size={16} className="text-yellow-400" />
            <span>BharathMart &amp; Flagship OEM Engineering Desk</span>
          </div>
          <h1 className="font-display font-extrabold text-3xl sm:text-4xl md:text-6xl tracking-tight text-white mb-4">
            Contact BharathMart &amp; <br />
            <span className="bg-gradient-to-r from-blue-400 via-indigo-200 to-white bg-clip-text text-transparent">
              OEM Engineering Solutions
            </span>
          </h1>
          <p className="text-gray-300 text-base sm:text-lg max-w-3xl leading-relaxed">
            Reach BharathMart support, marketplace compliance, or our flagship Technopac engineering works in Coimbatore, Hyderabad, and Mysuru for quotations and turnkey assessments.
          </p>
        </div>
      </section>

      {/* Main Content: Info & Interactive Form */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
          {/* Left Column: Direct Contact & Office Directory */}
          <div className="lg:col-span-5 space-y-6">
            {/* Primary Coimbatore HQ Card */}
            <div className="bg-white dark:bg-dark-surface rounded-3xl p-6 sm:p-8 border border-gray-200 dark:border-dark-border shadow-md">
              <div className="flex items-center gap-2.5 text-brand-blue font-bold text-xs uppercase tracking-wider mb-2">
                <Building2 size={16} /> Global Headquarters & Factory (H.O)
              </div>
              <h2 className="font-display font-bold text-xl text-brand-text dark:text-dark-text mb-4">
                Coimbatore, Tamil Nadu, India
              </h2>

              <div className="space-y-4 text-xs sm:text-sm">
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-900/40 text-brand-blue flex items-center justify-center shrink-0 mt-0.5">
                    <MapPin size={16} />
                  </div>
                  <div>
                    <span className="font-bold text-gray-800 dark:text-gray-200 block mb-0.5">Address</span>
                    <span className="text-gray-600 dark:text-dark-textMuted leading-relaxed">
                      {TECHNOPAC_COMPANY.headquarters.address}, {TECHNOPAC_COMPANY.headquarters.city} – {TECHNOPAC_COMPANY.headquarters.pincode}, {TECHNOPAC_COMPANY.headquarters.state}, {TECHNOPAC_COMPANY.headquarters.country}.
                    </span>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-900/40 text-brand-blue flex items-center justify-center shrink-0 mt-0.5">
                    <Phone size={16} />
                  </div>
                  <div>
                    <span className="font-bold text-gray-800 dark:text-gray-200 block mb-0.5">Telephone & Hotline</span>
                    <div className="space-y-1">
                      <a href={`tel:${TECHNOPAC_COMPANY.contact.phonePrimary}`} className="text-brand-blue hover:underline block font-semibold">
                        {TECHNOPAC_COMPANY.contact.phonePrimary} (Primary)
                      </a>
                      <a href={`tel:${TECHNOPAC_COMPANY.contact.phoneSecondary}`} className="text-gray-600 dark:text-dark-textMuted hover:underline block">
                        {TECHNOPAC_COMPANY.contact.phoneSecondary} / {TECHNOPAC_COMPANY.contact.phoneTertiary}
                      </a>
                    </div>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-900/40 text-brand-blue flex items-center justify-center shrink-0 mt-0.5">
                    <Mail size={16} />
                  </div>
                  <div>
                    <span className="font-bold text-gray-800 dark:text-gray-200 block mb-0.5">Email Communications</span>
                    <div className="space-y-0.5">
                      <a href={`mailto:${TECHNOPAC_COMPANY.contact.emailPrimary}`} className="text-brand-blue hover:underline block font-semibold">
                        {TECHNOPAC_COMPANY.contact.emailPrimary}
                      </a>
                      <a href={`mailto:${TECHNOPAC_COMPANY.contact.emailSales}`} className="text-gray-600 dark:text-dark-textMuted hover:underline block">
                        {TECHNOPAC_COMPANY.contact.emailSales}
                      </a>
                      <a href={`mailto:${TECHNOPAC_COMPANY.contact.emailAdmin}`} className="text-gray-600 dark:text-dark-textMuted hover:underline block">
                        {TECHNOPAC_COMPANY.contact.emailAdmin}
                      </a>
                    </div>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-900/40 text-brand-blue flex items-center justify-center shrink-0 mt-0.5">
                    <Clock size={16} />
                  </div>
                  <div>
                    <span className="font-bold text-gray-800 dark:text-gray-200 block mb-0.5">Operating Hours</span>
                    <span className="text-gray-600 dark:text-dark-textMuted">
                      {TECHNOPAC_COMPANY.contact.workingHours}
                    </span>
                  </div>
                </div>
              </div>

              {/* Direct WhatsApp Action Button */}
              <div className="mt-6 pt-6 border-t border-gray-100 dark:border-dark-border space-y-3">
                <a
                  href={`https://wa.me/91${TECHNOPAC_COMPANY.contact.whatsapp}?text=Hello%20Technopac,%20I%20am%20inquiring%20about%20packaging%20machinery.`}
                  target="_blank"
                  rel="noreferrer"
                  className="w-full py-3 px-4 rounded-xl bg-[#25D366] hover:bg-[#20ba5a] text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-sm transition-all"
                >
                  <MessageCircle size={18} /> Chat on WhatsApp (+91 98432 62378)
                </a>

                {/* Social Channels */}
                <div className="flex items-center justify-center gap-3 pt-2">
                  <a
                    href={TECHNOPAC_COMPANY.socialLinks.youtube}
                    target="_blank"
                    rel="noreferrer"
                    className="p-2.5 rounded-xl bg-red-50 text-red-600 hover:bg-red-100 dark:bg-red-950/40 transition-all"
                    title="Technopac Official YouTube"
                  >
                    <Youtube size={18} />
                  </a>
                  <a
                    href={TECHNOPAC_COMPANY.socialLinks.instagram}
                    target="_blank"
                    rel="noreferrer"
                    className="p-2.5 rounded-xl bg-pink-50 text-pink-600 hover:bg-pink-100 dark:bg-pink-950/40 transition-all"
                    title="Technopac Official Instagram"
                  >
                    <Instagram size={18} />
                  </a>
                  <a
                    href={TECHNOPAC_COMPANY.socialLinks.facebook}
                    target="_blank"
                    rel="noreferrer"
                    className="p-2.5 rounded-xl bg-blue-50 text-blue-600 hover:bg-blue-100 dark:bg-blue-950/40 transition-all"
                    title="Technopac Official Facebook"
                  >
                    <Facebook size={18} />
                  </a>
                </div>
              </div>
            </div>

            {/* Regional Offices Directory */}
            <div className="bg-gray-50 dark:bg-dark-surface rounded-3xl p-6 sm:p-8 border border-gray-200 dark:border-dark-border">
              <div className="flex items-center gap-2 text-brand-blue font-bold text-xs uppercase tracking-wider mb-2">
                <Globe2 size={16} /> Regional Hubs & Global Presence
              </div>
              <h3 className="font-display font-bold text-lg text-brand-text dark:text-dark-text mb-4">
                Domestic Offices & International Network
              </h3>

              <div className="space-y-4 text-xs sm:text-sm">
                {TECHNOPAC_COMPANY.regionalOffices.map((office) => (
                  <div key={office.id} className="p-4 rounded-2xl bg-white dark:bg-dark-surface2 border border-gray-200 dark:border-dark-border">
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-bold text-gray-800 dark:text-gray-200">{office.city}</span>
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-50 text-brand-blue dark:bg-blue-900/40">
                        {office.type}
                      </span>
                    </div>
                    <p className="text-gray-600 dark:text-dark-textMuted text-xs mb-2 leading-relaxed">
                      {office.address}
                    </p>
                    {office.mapsUrl && (
                      <a
                        href={office.mapsUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-semibold text-brand-blue hover:underline"
                      >
                        <Navigation size={12} /> View on Google Maps <ExternalLink size={12} />
                      </a>
                    )}
                  </div>
                ))}

                <div className="pt-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-dark-textMuted block mb-3">
                    International Partner Entities:
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {TECHNOPAC_COMPANY.internationalPresence.map((glob, i) => (
                      <div key={i} className="p-3 rounded-xl bg-white dark:bg-dark-surface2 border border-gray-200 dark:border-dark-border text-xs">
                        <span className="font-bold text-gray-800 dark:text-gray-200 block">{glob.country}</span>
                        <span className="text-gray-500 dark:text-dark-textMuted block text-[11px] truncate">{glob.name}</span>
                        <span className="text-brand-blue text-[11px] font-mono mt-0.5 block">{glob.contact}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: Interactive Machine Requirement / RFQ Form */}
          <div className="lg:col-span-7 bg-white dark:bg-dark-surface rounded-3xl p-6 sm:p-10 border border-gray-200 dark:border-dark-border shadow-xl">
            <span className="text-xs font-bold uppercase tracking-widest text-brand-blue">
              Online Quotation & Technical Inquiry
            </span>
            <h2 className="font-display font-bold text-2xl sm:text-3xl text-brand-text dark:text-dark-text mt-1 mb-2">
              Request Machinery Specifications & Pricing
            </h2>
            <p className="text-xs sm:text-sm text-gray-600 dark:text-dark-textMuted mb-8">
              Tell us about your product, desired container or pouch style, and target throughput. Our design engineers will review your requirement and provide a detailed quotation.
            </p>

            {submitted ? (
              <div className="p-8 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-center space-y-4">
                <CheckCircle2 size={48} className="text-emerald-500 mx-auto" />
                <h3 className="font-display font-bold text-xl text-emerald-900 dark:text-emerald-200">
                  Inquiry Submitted Successfully!
                </h3>
                <p className="text-sm text-emerald-800 dark:text-emerald-300 max-w-md mx-auto leading-relaxed">
                  Thank you, <strong>{formData.name || "valued client"}</strong>. Your technical packaging inquiry{referenceId ? ` (${referenceId})` : ""} has been assigned to our Coimbatore engineering desk. A specialist will contact you within 24 hours.
                </p>
                <div className="pt-2">
                  <button
                    onClick={() => setSubmitted(false)}
                    className="px-6 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white transition-all"
                  >
                    Send Another Inquiry
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-5">
                {submitError && (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
                    {submitError}
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 dark:text-gray-300 mb-1.5">
                      Your Full Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={formData.name}
                      onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                      placeholder="e.g. Rajesh Kumar"
                      className="w-full px-4 py-3 rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-surface2 text-sm text-brand-text dark:text-dark-text outline-none focus:border-brand-blue focus:ring-1 focus:ring-brand-blue"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 dark:text-gray-300 mb-1.5">
                      Company / Organization *
                    </label>
                    <input
                      type="text"
                      required
                      value={formData.companyName}
                      onChange={(e) => setFormData({ ...formData, companyName: e.target.value })}
                      placeholder="e.g. Apex Agro Foods Ltd."
                      className="w-full px-4 py-3 rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-surface2 text-sm text-brand-text dark:text-dark-text outline-none focus:border-brand-blue focus:ring-1 focus:ring-brand-blue"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 dark:text-gray-300 mb-1.5">
                      Email Address *
                    </label>
                    <input
                      type="email"
                      required
                      value={formData.email}
                      onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                      placeholder="you@company.com"
                      className="w-full px-4 py-3 rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-surface2 text-sm text-brand-text dark:text-dark-text outline-none focus:border-brand-blue focus:ring-1 focus:ring-brand-blue"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 dark:text-gray-300 mb-1.5">
                      Phone / Mobile Number *
                    </label>
                    <input
                      type="tel"
                      required
                      value={formData.phone}
                      onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                      placeholder="+91 98765 43210"
                      className="w-full px-4 py-3 rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-surface2 text-sm text-brand-text dark:text-dark-text outline-none focus:border-brand-blue focus:ring-1 focus:ring-brand-blue"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 dark:text-gray-300 mb-1.5">
                      Machinery Category of Interest
                    </label>
                    <select
                      value={formData.machineryType}
                      onChange={(e) => setFormData({ ...formData, machineryType: e.target.value })}
                      className="w-full px-4 py-3 rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-surface2 text-sm text-brand-text dark:text-dark-text outline-none focus:border-brand-blue"
                    >
                      {MACHINERY_CATEGORIES.map((cat) => (
                        <option key={cat.id} value={cat.slug}>
                          {cat.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 dark:text-gray-300 mb-1.5">
                      Target Capacity / Speed
                    </label>
                    <input
                      type="text"
                      value={formData.targetCapacity}
                      onChange={(e) => setFormData({ ...formData, targetCapacity: e.target.value })}
                      placeholder="e.g. 60-90 packs/min or 1000L"
                      className="w-full px-4 py-3 rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-surface2 text-sm text-brand-text dark:text-dark-text outline-none focus:border-brand-blue focus:ring-1 focus:ring-brand-blue"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 dark:text-gray-300 mb-1.5">
                    Product Details & Special Specifications
                  </label>
                  <textarea
                    rows={4}
                    value={formData.message}
                    onChange={(e) => setFormData({ ...formData, message: e.target.value })}
                    placeholder="Describe your product (powder, liquid, granule), bulk density, packaging pouch type/size, material grade (SS304/SS316), and any automation integration requirements."
                    className="w-full px-4 py-3 rounded-xl border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-surface2 text-sm text-brand-text dark:text-dark-text outline-none focus:border-brand-blue focus:ring-1 focus:ring-brand-blue"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-4 px-6 rounded-xl font-bold bg-brand-blue hover:bg-blue-700 text-white shadow-lg hover:shadow-blue-600/30 transition-all flex items-center justify-center gap-2 text-sm sm:text-base disabled:opacity-60"
                >
                  <Send size={18} /> {submitting ? "Submitting Requirement..." : "Submit Requirement for Technical Review"}
                </button>

                <p className="text-[11px] text-gray-500 dark:text-dark-textMuted text-center">
                  Guaranteed confidentiality. We regularly sign Non-Disclosure Agreements (NDAs) for proprietary industrial formulations and line layouts.
                </p>
              </form>
            )}
          </div>
        </div>
      </section>

      {/* Interactive Google Maps Embeds Section (Coimbatore H.O & Mysuru) */}
      <section className="bg-gray-50 dark:bg-dark-surface py-16 px-4 sm:px-6 lg:px-8 border-t border-gray-200 dark:border-dark-border">
        <div className="max-w-7xl mx-auto">
          <div className="text-center max-w-3xl mx-auto mb-10">
            <span className="text-xs font-bold uppercase tracking-widest text-brand-blue">
              Factory & Engineering Hub Locations
            </span>
            <h2 className="font-display font-bold text-2xl sm:text-3xl text-brand-text dark:text-dark-text mt-1">
              Visit Our Manufacturing Facilities
            </h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            {/* Coimbatore H.O Map */}
            <div className="bg-white dark:bg-dark-surface2 rounded-3xl overflow-hidden border border-gray-200 dark:border-dark-border shadow-md">
              <div className="p-5 border-b border-gray-100 dark:border-dark-border flex items-center justify-between">
                <div>
                  <h4 className="font-bold text-sm text-brand-text dark:text-dark-text">Coimbatore Head Office & Factory</h4>
                  <p className="text-xs text-gray-500">Saravanampatti Post, Coimbatore – 641035</p>
                </div>
                <a
                  href="https://maps.google.com/?q=SP+AUTOMATION+AND+PACKAGING+MACHINE+TECHNOPAC+Coimbatore"
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-50 text-brand-blue hover:bg-blue-100 dark:bg-blue-900/40 flex items-center gap-1"
                >
                  <Navigation size={12} /> Directions
                </a>
              </div>
              <div className="aspect-[16/9] min-h-[300px]">
                <iframe
                  src={TECHNOPAC_COMPANY.headquarters.mapEmbedUrl}
                  width="100%"
                  height="100%"
                  style={{ border: 0 }}
                  allowFullScreen
                  loading="lazy"
                  referrerPolicy="no-referrer-when-downgrade"
                  title="Coimbatore Facility Map"
                />
              </div>
            </div>

            {/* Mysuru Office Map */}
            <div className="bg-white dark:bg-dark-surface2 rounded-3xl overflow-hidden border border-gray-200 dark:border-dark-border shadow-md">
              <div className="p-5 border-b border-gray-100 dark:border-dark-border flex items-center justify-between">
                <div>
                  <h4 className="font-bold text-sm text-brand-text dark:text-dark-text">Mysuru Regional Engineering Hub</h4>
                  <p className="text-xs text-gray-500">Hebbal Industrial Area, Mysuru – 570018</p>
                </div>
                <a
                  href="https://maps.app.goo.gl/zvKaPfFxAwadveFAA"
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-50 text-brand-blue hover:bg-blue-100 dark:bg-blue-900/40 flex items-center gap-1"
                >
                  <Navigation size={12} /> Directions
                </a>
              </div>
              <div className="aspect-[16/9] min-h-[300px]">
                <iframe
                  src={TECHNOPAC_COMPANY.regionalOffices[1]?.mapEmbedUrl || TECHNOPAC_COMPANY.headquarters.mapEmbedUrl}
                  width="100%"
                  height="100%"
                  style={{ border: 0 }}
                  allowFullScreen
                  loading="lazy"
                  referrerPolicy="no-referrer-when-downgrade"
                  title="Mysuru Facility Map"
                />
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
